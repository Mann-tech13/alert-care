import { Injectable } from "@nestjs/common";
import { RequestContextStore } from "../../../common/context/request-context";
import { ApplicationError } from "../../../common/errors/application-error";
import { API_ERROR_CODES } from "../../../common/errors/error-codes";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { PrismaService } from "../../../database/prisma.service";
import { Prisma } from "../../../generated/prisma/client";
import type { UserStatus } from "../../../generated/prisma/client";
import { revokeLockedSession } from "./locked-session-revocation";
import {
  assertUnusedRefreshDigest,
  findRefreshOwner,
  lockRefreshDigests,
} from "./refresh-digest-store";
import {
  ANDROID_ACCESS_TTL_SECONDS,
  digestSessionCredential,
  generateSessionCredential,
} from "./session-credentials";

export interface RefreshedSession {
  sessionId: string;
  platform: "ANDROID";
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  expiresAt: Date;
}

type RefreshResult = { refreshed: true; session: RefreshedSession } | { refreshed: false };
const rejected = { refreshed: false } as const;

function invalidRefresh(): ApplicationError {
  return new ApplicationError({
    code: API_ERROR_CODES.UNAUTHENTICATED,
    status: 401,
    publicMessage: "Invalid or expired refresh credential.",
  });
}

@Injectable()
export class SessionRefreshService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLogger,
    private readonly requestContext: RequestContextStore,
  ) {}

  async refresh(input: unknown): Promise<RefreshedSession> {
    let digest: string;
    try {
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        !Object.hasOwn(input, "refreshToken") ||
        Reflect.ownKeys(input).length !== 1 ||
        !("refreshToken" in input) ||
        typeof input.refreshToken !== "string"
      ) {
        throw invalidRefresh();
      }
      digest = digestSessionCredential("androidRefresh", input.refreshToken);
    } catch {
      throw invalidRefresh();
    }

    let result: RefreshResult;
    try {
      result = await this.prisma.$transaction(
        (transaction) => this.refreshInTransaction(transaction, digest),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 2000,
          timeout: 5000,
        },
      );
    } catch {
      const requestId = this.requestContext.getRequestId();
      this.logger.error({
        event: "auth.refresh.transaction_failed",
        category: "transaction_failure",
        ...(requestId && { requestId }),
      });
      throw new ApplicationError({
        code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
        status: 503,
        publicMessage: "Session refresh is temporarily unavailable.",
      });
    }
    if (!result.refreshed) throw invalidRefresh();
    return result.session;
  }

  private async refreshInTransaction(
    transaction: Prisma.TransactionClient,
    digest: string,
  ): Promise<RefreshResult> {
    await transaction.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
    const candidate = await findRefreshOwner(transaction, digest);
    if (!candidate) return rejected;

    const [user] = await transaction.$queryRaw<{ status: UserStatus; verifiedAt: Date | null }[]>`
      SELECT "status", "email_verified_at" AS "verifiedAt" FROM "users"
      WHERE "id" = ${candidate.userId}::uuid FOR UPDATE
    `;
    if (!user) return rejected;
    const [locked] = await transaction.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "sessions" WHERE "id" = ${candidate.sessionId}::uuid
        AND "user_id" = ${candidate.userId}::uuid AND "platform" = 'ANDROID' FOR UPDATE
    `;
    if (!locked) return rejected;

    // The credential may have moved from current storage to history while we waited.
    const owner = await findRefreshOwner(transaction, digest);
    if (!owner || owner.sessionId !== candidate.sessionId || owner.userId !== candidate.userId) {
      throw new Error("Refresh credential ownership changed.");
    }
    const session = await transaction.session.findUniqueOrThrow({
      where: { id: owner.sessionId },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        accessExpiresAt: true,
        refreshTokenDigest: true,
        tokenDigest: true,
      },
    });
    if (session.revokedAt) return rejected;

    if (owner.historical) {
      const now = await this.databaseTime(transaction);
      if (now < session.expiresAt) await revokeLockedSession(transaction, session, now);
      return rejected;
    }

    if (
      user.status !== "ACTIVE" ||
      !user.verifiedAt ||
      !session.accessExpiresAt ||
      session.refreshTokenDigest !== digest
    ) {
      return rejected;
    }
    const accessToken = generateSessionCredential("androidAccess");
    const refreshToken = generateSessionCredential("androidRefresh");
    const tokenDigest = digestSessionCredential("androidAccess", accessToken);
    if (tokenDigest === session.tokenDigest) {
      throw new Error("Replacement access credential matches the preceding credential.");
    }
    const refreshTokenDigest = digestSessionCredential("androidRefresh", refreshToken);
    await lockRefreshDigests(transaction, digest, refreshTokenDigest);
    const rotatedAt = await this.databaseTime(transaction);
    if (rotatedAt >= session.expiresAt) return rejected;
    await assertUnusedRefreshDigest(transaction, refreshTokenDigest);

    const accessExpiresAt = new Date(
      Math.min(
        rotatedAt.getTime() + ANDROID_ACCESS_TTL_SECONDS * 1000,
        session.expiresAt.getTime(),
      ),
    );
    await transaction.sessionRefreshTokenHistory.create({
      data: { sessionId: session.id, tokenDigest: digest, rotatedAt },
    });
    await transaction.session.update({
      where: { id: session.id },
      data: {
        tokenDigest,
        refreshTokenDigest,
        accessExpiresAt,
        lastSeenAt: rotatedAt,
        updatedAt: rotatedAt,
      },
    });
    return {
      refreshed: true,
      session: {
        sessionId: session.id,
        platform: "ANDROID",
        accessToken,
        refreshToken,
        accessExpiresAt,
        expiresAt: session.expiresAt,
      },
    };
  }

  private async databaseTime(transaction: Prisma.TransactionClient): Promise<Date> {
    const [{ now }] = await transaction.$queryRaw<
      { now: Date }[]
    >`SELECT clock_timestamp() AS "now"`;
    return now;
  }
}
