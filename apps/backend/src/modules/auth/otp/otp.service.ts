import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "../../../generated/prisma/client";
import { PrismaService } from "../../../database/prisma.service";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { EmailService } from "../../email/email.service";
import type { EmailDeliveryResult } from "../../email/email.types";
import {
  OTP_EMAIL_COOLDOWN_MS,
  OTP_EXPIRES_IN_MINUTES,
  OTP_GENERIC_MESSAGE,
  OTP_TTL_MS,
} from "./otp.constants";
import {
  advisoryLockId,
  copyToArrayBufferBytes,
  createOtpDigest,
  createRateLimitDigest,
  deriveRateLimitKey,
  generateOtpChallengeId,
  generateOtpCode,
} from "./otp.crypto";
import { normalizeOtpEmail } from "./otp-normalization";
import {
  OtpChallengeFinalizationError,
  OtpDeliveryUnavailableError,
  OtpInfrastructureUnavailableError,
  OtpRateLimitExceededError,
  OtpRequestInputError,
} from "./otp.types";
import type { RequestOtpInput, RequestOtpResult } from "./otp.types";
import { canonicalizeClientIp } from "../rate-limit/client-ip";
import { evaluateOtpRateLimits } from "../rate-limit/auth-rate-limit.service";

const TRANSACTION_MAX_WAIT_MS = 2_000;
const TRANSACTION_TIMEOUT_MS = 5_000;

interface PersistedOtpChallenge {
  challengeId: string;
  otpCode: string;
}

@Injectable()
export class OtpService {
  private readonly otpHmacKey?: Buffer;
  private readonly rateLimitKey?: Buffer;
  private readonly emailProvider: "disabled" | "resend";

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly logger: StructuredLogger,
    private readonly requestContext: RequestContextStore,
    @Inject(ConfigService) configService: ConfigService,
  ) {
    this.otpHmacKey = configService.get<Buffer>("authOtpHmacKey");
    this.rateLimitKey = this.otpHmacKey ? deriveRateLimitKey(this.otpHmacKey) : undefined;
    this.emailProvider = configService.get<"disabled" | "resend">("emailProvider") ?? "disabled";
  }

  async requestOtp(input: RequestOtpInput): Promise<RequestOtpResult> {
    let email: string;
    let clientIp: string;
    try {
      email = normalizeOtpEmail(input.email);
      clientIp = canonicalizeClientIp(input.clientIp);
    } catch {
      throw new OtpRequestInputError();
    }

    const otpHmacKey = this.otpHmacKey;
    const rateLimitKey = this.rateLimitKey;
    if (!otpHmacKey || !rateLimitKey || this.emailProvider === "disabled") {
      throw new OtpInfrastructureUnavailableError();
    }

    const emailDigest = createRateLimitDigest(rateLimitKey, "email", email);
    const ipDigest = createRateLimitDigest(rateLimitKey, "ip", clientIp);
    let persistedChallenge: PersistedOtpChallenge;

    try {
      persistedChallenge = await this.prisma.$transaction(
        async (transaction) => {
          await transaction.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
          const locks = [advisoryLockId(emailDigest), advisoryLockId(ipDigest)].sort(compareBigInt);
          for (const lockId of locks) {
            await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${lockId})::text AS "locked"`;
          }

          const [{ referenceTime }] = await transaction.$queryRaw<
            Array<{ referenceTime: Date }>
          >`SELECT clock_timestamp() AS "referenceTime"`;
          const [emailEvents, ipEvents] = await Promise.all([
            this.getEmailRequestTimes(transaction, email, referenceTime),
            this.getIpRequestTimes(transaction, ipDigest, referenceTime),
          ]);
          const limit = evaluateOtpRateLimits({
            now: referenceTime,
            emailRequestTimes: emailEvents,
            ipRequestTimes: ipEvents,
          });
          if (!limit.allowed) {
            throw new OtpRateLimitExceededError(limit.retryAfterSeconds);
          }

          const challengeId = generateOtpChallengeId();
          const otpCode = generateOtpCode();
          const codeDigest = createOtpDigest({
            key: otpHmacKey,
            challengeId,
            normalizedEmail: email,
            otpCode,
          });
          const expiresAt = new Date(referenceTime.getTime() + OTP_TTL_MS);

          await transaction.authChallenge.updateMany({
            where: {
              email,
              expiresAt: { gt: referenceTime },
              consumedAt: null,
              invalidatedAt: null,
            },
            data: {
              invalidatedAt: referenceTime,
              updatedAt: referenceTime,
            },
          });
          await transaction.authChallenge.create({
            data: {
              id: challengeId,
              email,
              codeDigest,
              expiresAt,
              clientIpDigest: copyToArrayBufferBytes(ipDigest),
              attemptCount: 0,
              createdAt: referenceTime,
              updatedAt: referenceTime,
            },
          });

          return { challengeId, otpCode };
        },
        {
          maxWait: TRANSACTION_MAX_WAIT_MS,
          timeout: TRANSACTION_TIMEOUT_MS,
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        },
      );
    } catch (error) {
      if (error instanceof OtpRateLimitExceededError) {
        throw error;
      }
      this.logSafeError("auth.otp.challenge_transaction_failed", "database_failure", error);
      throw new OtpInfrastructureUnavailableError();
    }

    const delivery = await this.deliverOtp(email, persistedChallenge);
    const receipt = {
      challengeId: persistedChallenge.challengeId,
      message: OTP_GENERIC_MESSAGE,
      retryAfterSeconds: OTP_EMAIL_COOLDOWN_MS / 1_000,
    };
    if (delivery.outcome === "rejected" || delivery.outcome === "disabled") {
      try {
        await this.invalidateExactChallenge(persistedChallenge.challengeId);
      } catch (error) {
        this.logSafeError("auth.otp.challenge_invalidation_failed", "database_failure", error);
        throw new OtpChallengeFinalizationError();
      }
      throw new OtpDeliveryUnavailableError(delivery.outcome === "rejected" ? receipt : undefined);
    }

    return receipt;
  }

  private async getEmailRequestTimes(
    transaction: Prisma.TransactionClient,
    email: string,
    referenceTime: Date,
  ): Promise<Date[]> {
    const [result] = await transaction.$queryRaw<Array<{ requestTimes: Date[] | null }>>`
      SELECT array_agg("created_at" ORDER BY "created_at") AS "requestTimes"
      FROM "auth_challenges"
      WHERE "email" = ${email}::citext
        AND "created_at" > ${referenceTime}::timestamptz - interval '1 hour'
        AND "created_at" <= ${referenceTime}
    `;
    return result.requestTimes ?? [];
  }

  private async getIpRequestTimes(
    transaction: Prisma.TransactionClient,
    ipDigest: Buffer,
    referenceTime: Date,
  ): Promise<Date[]> {
    const [result] = await transaction.$queryRaw<Array<{ requestTimes: Date[] | null }>>`
      SELECT array_agg("created_at" ORDER BY "created_at") AS "requestTimes"
      FROM "auth_challenges"
      WHERE "client_ip_digest" = ${ipDigest}
        AND "created_at" > ${referenceTime}::timestamptz - interval '1 hour'
        AND "created_at" <= ${referenceTime}
    `;
    return result.requestTimes ?? [];
  }

  private async deliverOtp(
    email: string,
    challenge: PersistedOtpChallenge,
  ): Promise<EmailDeliveryResult> {
    try {
      return await this.emailService.sendOtp({
        recipientEmail: email,
        otpCode: challenge.otpCode,
        expiresInMinutes: OTP_EXPIRES_IN_MINUTES,
        idempotencyKey: `carecircle-otp:${challenge.challengeId}`,
      });
    } catch {
      return { outcome: "ambiguous", reason: "provider_error" };
    }
  }

  private async invalidateExactChallenge(challengeId: string): Promise<void> {
    const updated = await this.prisma.$executeRaw`
      UPDATE "auth_challenges"
      SET "invalidated_at" = clock_timestamp(),
          "updated_at" = clock_timestamp()
      WHERE "id" = ${challengeId}::uuid
        AND "consumed_at" IS NULL
        AND "invalidated_at" IS NULL
    `;
    if (updated > 0) {
      return;
    }

    const [existing] = await this.prisma.$queryRaw<
      Array<{
        consumedAt: Date | null;
        invalidatedAt: Date | null;
        expiresAt: Date;
        databaseTime: Date;
      }>
    >`
      SELECT "consumed_at" AS "consumedAt",
             "invalidated_at" AS "invalidatedAt",
             "expires_at" AS "expiresAt",
             clock_timestamp() AS "databaseTime"
      FROM "auth_challenges"
      WHERE "id" = ${challengeId}::uuid
    `;
    if (
      !existing ||
      existing.consumedAt !== null ||
      existing.invalidatedAt !== null ||
      existing.expiresAt <= existing.databaseTime
    ) {
      return;
    }
    throw new Error("Challenge remains eligible after failed invalidation");
  }

  private logSafeError(event: string, category: string, error: unknown): void {
    const exceptionType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.constructor.name)
        ? error.constructor.name
        : "UnknownError";
    const requestId = this.requestContext.getRequestId();
    this.logger.error({
      event,
      category,
      exceptionType,
      ...(requestId ? { requestId } : {}),
    });
  }
}

function compareBigInt(left: bigint, right: bigint): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
