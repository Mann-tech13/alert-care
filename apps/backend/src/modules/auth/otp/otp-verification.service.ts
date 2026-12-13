import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { isUUID } from "class-validator";
import { ApplicationError } from "../../../common/errors/application-error";
import { API_ERROR_CODES } from "../../../common/errors/error-codes";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { PrismaService } from "../../../database/prisma.service";
import { Prisma } from "../../../generated/prisma/client";
import { canonicalizeClientIp } from "../rate-limit/client-ip";
import { resolveVerifiedUser } from "../users/verified-user";
import { OTP_ASCII_DIGITS } from "./dto/verify-otp.dto";
import type { VerifyOtpDto } from "./dto/verify-otp.dto";
import { normalizeOtpEmail } from "./otp-normalization";
import {
  advisoryLockId,
  compareOtpDigests,
  copyToArrayBufferBytes,
  createOtpDigest,
  createRateLimitDigest,
  deriveRateLimitKey,
} from "./otp.crypto";
import { OtpVerificationRateLimitError } from "./otp-verification.types";
import type { OtpVerificationResult } from "./otp-verification.types";

const LIMIT = 30;
const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const DUMMY_DIGEST = "0".repeat(64);

// The plaintext code stays in process memory and never appears on an admission receipt.
export type OtpVerificationAdmission = { readonly id: string };
type VerificationInput = Pick<VerifyOtpDto, "email" | "challengeId" | "code">;

@Injectable()
export class OtpVerificationService {
  private readonly otpKey?: Buffer;
  private readonly rateLimitKey?: Buffer;
  private readonly inputs = new WeakMap<OtpVerificationAdmission, VerificationInput>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLogger,
    private readonly requestContext: RequestContextStore,
    config: ConfigService,
  ) {
    this.otpKey = config.get<Buffer>("authOtpHmacKey");
    this.rateLimitKey = this.otpKey && deriveRateLimitKey(this.otpKey);
  }

  async admit(body: VerificationInput, trustedClientIp: string): Promise<OtpVerificationAdmission> {
    let input: VerificationInput;
    let clientIp: string;
    try {
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).some((key) => !["email", "challengeId", "code"].includes(key)) ||
        typeof body.challengeId !== "string" ||
        !isUUID(body.challengeId, "4") ||
        typeof body.code !== "string" ||
        body.code.length !== 6 ||
        !OTP_ASCII_DIGITS.test(body.code)
      ) {
        throw new Error();
      }
      input = {
        email: normalizeOtpEmail(body.email),
        challengeId: body.challengeId.toLowerCase(),
        code: body.code,
      };
      clientIp = canonicalizeClientIp(trustedClientIp);
    } catch {
      throw new ApplicationError({
        code: API_ERROR_CODES.INVALID_INPUT,
        status: 400,
        publicMessage: "Invalid verification input.",
      });
    }

    if (!this.rateLimitKey) {
      throw this.unavailable("configuration_unavailable");
    }
    const digest = createRateLimitDigest(this.rateLimitKey, "verification-ip", clientIp);
    const clientIpDigest = copyToArrayBufferBytes(digest);
    try {
      const admission = await this.prisma.$transaction(
        async (transaction) => {
          await this.lock(transaction, digest);
          const [{ now }] = await transaction.$queryRaw<{ now: Date }[]>`
            SELECT date_trunc('milliseconds', clock_timestamp()) AS "now"
          `;
          const boundary = new Date(now.getTime() - WINDOW_MS);
          const events = await transaction.otpVerificationEvent.findMany({
            where: { clientIpDigest, admittedAt: { gt: boundary, lte: now } },
            orderBy: { admittedAt: "desc" },
            take: LIMIT,
            select: { admittedAt: true },
          });
          const blockingEvent = events[LIMIT - 1];
          if (blockingEvent) {
            throw new OtpVerificationRateLimitError(
              Math.max(
                1,
                Math.ceil((blockingEvent.admittedAt.getTime() - boundary.getTime()) / 1000),
              ),
            );
          }
          return transaction.otpVerificationEvent.create({
            data: { clientIpDigest, admittedAt: now },
            select: { id: true },
          });
        },
        {
          maxWait: 2000,
          timeout: 5000,
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        },
      );
      this.inputs.set(admission, input);
      return admission;
    } catch (error) {
      if (error instanceof OtpVerificationRateLimitError) {
        throw error;
      }
      throw this.unavailable("admission_failed");
    }
  }

  /** Return rejection to the transaction owner. Translate it only after commit. */
  async verifyInTransaction(
    transaction: Prisma.TransactionClient,
    admission: OtpVerificationAdmission,
  ): Promise<OtpVerificationResult> {
    const input = this.inputs.get(admission);
    if (!input || !this.otpKey || !this.rateLimitKey) {
      throw this.unavailable("admission_unavailable");
    }
    this.inputs.delete(admission);
    try {
      await this.lock(transaction, createRateLimitDigest(this.rateLimitKey, "email", input.email));
      await transaction.$queryRaw`
        SELECT "id" FROM "auth_challenges"
        WHERE "id" = ${input.challengeId}::uuid AND "email" = ${input.email}::citext FOR UPDATE
      `;
      const [challenge] = await transaction.$queryRaw<
        { codeDigest: string; attemptCount: number; now: Date }[]
      >`
        WITH reference AS MATERIALIZED (SELECT clock_timestamp() AS "now")
        SELECT "code_digest" AS "codeDigest", "attempt_count" AS "attemptCount", reference."now"
        FROM "auth_challenges" CROSS JOIN reference
        WHERE "id" = ${input.challengeId}::uuid AND "email" = ${input.email}::citext
          AND "expires_at" > reference."now" AND "consumed_at" IS NULL
          AND "invalidated_at" IS NULL AND "attempt_count" < ${MAX_ATTEMPTS}
      `;
      const expected = createOtpDigest({
        key: this.otpKey,
        challengeId: input.challengeId,
        normalizedEmail: input.email,
        otpCode: input.code,
      });
      const stored = challenge?.codeDigest;
      const validDigest =
        typeof stored === "string" && /^[a-f0-9]{64}$/i.test(stored) && stored.length === 64;
      const matches = compareOtpDigests(expected, validDigest ? stored : DUMMY_DIGEST);
      if (!challenge) {
        return { verified: false };
      }
      if (!validDigest || !matches) {
        const attempts = challenge.attemptCount + 1;
        await transaction.authChallenge.update({
          where: { id: input.challengeId },
          data: {
            attemptCount: attempts,
            invalidatedAt: attempts === MAX_ATTEMPTS ? challenge.now : null,
            updatedAt: challenge.now,
          },
        });
        return { verified: false };
      }

      const userId = await resolveVerifiedUser(transaction, input.email, challenge.now);
      await transaction.authChallenge.update({
        where: { id: input.challengeId },
        data: userId
          ? { consumedAt: challenge.now, updatedAt: challenge.now }
          : { invalidatedAt: challenge.now, updatedAt: challenge.now },
      });
      return userId ? { verified: true, userId } : { verified: false };
    } catch {
      throw this.unavailable("verification_failed");
    }
  }

  private async lock(transaction: Prisma.TransactionClient, digest: Buffer): Promise<void> {
    await transaction.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
    await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${advisoryLockId(digest)})::text`;
  }

  private unavailable(category: string): ApplicationError {
    const requestId = this.requestContext.getRequestId();
    this.logger.error({
      event: "auth.otp.verification_unavailable",
      category,
      ...(requestId && { requestId }),
    });
    return new ApplicationError({
      code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
      status: 503,
      publicMessage: "Verification is temporarily unavailable.",
    });
  }
}
