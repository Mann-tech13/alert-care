import { Injectable } from "@nestjs/common";
import { ApplicationError } from "../../../common/errors/application-error";
import { API_ERROR_CODES } from "../../../common/errors/error-codes";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { PrismaService } from "../../../database/prisma.service";
import { Prisma } from "../../../generated/prisma/client";
import { OtpVerificationService } from "../otp/otp-verification.service";
import { invalidOtpError } from "../otp/otp-verification.types";
import type { LoginDto, SessionPlatform } from "./login.dto";
import { assertUnusedRefreshDigest, lockRefreshDigests } from "./refresh-digest-store";
import {
  ANDROID_ACCESS_TTL_SECONDS,
  ANDROID_SESSION_TTL_SECONDS,
  WEB_SESSION_TTL_SECONDS,
  digestSessionCredential,
  generateSessionCredential,
} from "./session-credentials";

export type IssuedSession = { sessionId: string; user: { id: string }; expiresAt: Date } & (
  | { platform: "WEB"; sessionToken: string }
  | { platform: "ANDROID"; accessToken: string; accessExpiresAt: Date; refreshToken: string }
);

@Injectable()
export class SessionIssuanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly verification: OtpVerificationService,
    private readonly logger: StructuredLogger,
    private readonly requestContext: RequestContextStore,
  ) {}

  /** The transaction result reaches the caller only after Prisma commits it. */
  async issueFromOtp(input: LoginDto, trustedClientIp: string): Promise<IssuedSession> {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.keys(input).some(
        (key) => !["email", "challengeId", "code", "platform"].includes(key),
      ) ||
      (input.platform !== "WEB" && input.platform !== "ANDROID")
    ) {
      throw new ApplicationError({
        code: API_ERROR_CODES.INVALID_INPUT,
        status: 400,
        publicMessage: "Invalid login input.",
      });
    }

    const { email, challengeId, code, platform } = input;
    const admission = await this.verification.admit({ email, challengeId, code }, trustedClientIp);
    let issued: IssuedSession | null;
    try {
      issued = await this.prisma.$transaction(
        async (transaction) => {
          const result = await this.verification.verifyInTransaction(transaction, admission);
          return result.verified
            ? this.createInTransaction(transaction, result.userId, platform)
            : null;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 2000,
          timeout: 5000,
        },
      );
    } catch {
      const requestId = this.requestContext.getRequestId();
      this.logger.error({
        event: "auth.login.transaction_failed",
        category: "transaction_failure",
        platform,
        ...(requestId && { requestId }),
      });
      throw new ApplicationError({
        code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
        status: 503,
        publicMessage: "Session issuance is temporarily unavailable.",
      });
    }

    if (!issued) {
      throw invalidOtpError();
    }
    return issued;
  }

  private async createInTransaction(
    transaction: Prisma.TransactionClient,
    userId: string,
    platform: SessionPlatform,
  ): Promise<IssuedSession> {
    // Verification already holds this user lock. Keep the issuance eligibility check explicit.
    const [user] = await transaction.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "users"
      WHERE "id" = ${userId}::uuid AND "status" = 'ACTIVE' AND "email_verified_at" IS NOT NULL
      FOR UPDATE
    `;
    if (!user) {
      throw new Error("Verified user is unavailable for session issuance.");
    }
    const [{ issuedAt }] = await transaction.$queryRaw<{ issuedAt: Date }[]>`
      SELECT clock_timestamp() AS "issuedAt"
    `;
    const ttl = platform === "WEB" ? WEB_SESSION_TTL_SECONDS : ANDROID_SESSION_TTL_SECONDS;
    const expiresAt = new Date(issuedAt.getTime() + ttl * 1000);
    const data = {
      userId,
      platform,
      expiresAt,
      createdAt: issuedAt,
      updatedAt: issuedAt,
      lastSeenAt: issuedAt,
    };

    if (platform === "WEB") {
      const sessionToken = generateSessionCredential("webSession");
      const { id: sessionId } = await transaction.session.create({
        data: { ...data, tokenDigest: digestSessionCredential("webSession", sessionToken) },
        select: { id: true },
      });
      return { sessionId, user: { id: user.id }, platform, expiresAt, sessionToken };
    }

    const accessToken = generateSessionCredential("androidAccess");
    const refreshToken = generateSessionCredential("androidRefresh");
    const refreshTokenDigest = digestSessionCredential("androidRefresh", refreshToken);
    await lockRefreshDigests(transaction, refreshTokenDigest);
    await assertUnusedRefreshDigest(transaction, refreshTokenDigest);
    const accessExpiresAt = new Date(issuedAt.getTime() + ANDROID_ACCESS_TTL_SECONDS * 1000);
    const { id: sessionId } = await transaction.session.create({
      data: {
        ...data,
        accessExpiresAt,
        tokenDigest: digestSessionCredential("androidAccess", accessToken),
        refreshTokenDigest,
      },
      select: { id: true },
    });
    return {
      sessionId,
      user: { id: user.id },
      platform,
      expiresAt,
      accessToken,
      accessExpiresAt,
      refreshToken,
    };
  }
}
