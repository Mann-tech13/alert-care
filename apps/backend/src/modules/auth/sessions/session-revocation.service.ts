import { Injectable } from "@nestjs/common";
import { isUUID } from "class-validator";
import { RequestContextStore } from "../../../common/context/request-context";
import { ApplicationError } from "../../../common/errors/application-error";
import { API_ERROR_CODES } from "../../../common/errors/error-codes";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { PrismaService } from "../../../database/prisma.service";
import { Prisma } from "../../../generated/prisma/client";
import type { UserStatus } from "../../../generated/prisma/client";
import type { AuthenticatedSessionContext } from "./authenticated-session-context";
import { revokeLockedSession } from "./locked-session-revocation";

type LockedSession = {
  id: string;
  userId: string;
  platform: string;
  expiresAt: Date;
  accessExpiresAt: Date | null;
  revokedAt: Date | null;
};

@Injectable()
export class SessionRevocationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLogger,
    private readonly requestContext: RequestContextStore,
  ) {}

  logout(context: AuthenticatedSessionContext): Promise<void> {
    return this.revoke(context);
  }

  async revokeOtherSession(
    context: AuthenticatedSessionContext,
    targetSessionId: string,
  ): Promise<void> {
    if (typeof targetSessionId !== "string" || !isUUID(targetSessionId)) {
      throw new ApplicationError({
        code: API_ERROR_CODES.INVALID_INPUT,
        status: 400,
        publicMessage: "Invalid session identifier.",
      });
    }
    return this.revoke(context, targetSessionId.toLowerCase());
  }

  private async revoke(context: AuthenticatedSessionContext, remoteTarget?: string): Promise<void> {
    const { userId, platform } = context;
    const actorSessionId = context.sessionId.toLowerCase();
    const targetSessionId = remoteTarget ?? actorSessionId;
    let outcome: "revoked" | "unauthenticated" | "not_found";
    try {
      outcome = await this.prisma.$transaction(
        async (transaction) => {
          await transaction.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
          const [user] = await transaction.$queryRaw<
            { status: UserStatus; verifiedAt: Date | null }[]
          >`
          SELECT "status", "email_verified_at" AS "verifiedAt"
          FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE
        `;
          if (user?.status !== "ACTIVE" || !user.verifiedAt) return "unauthenticated";

          const sessions = await transaction.$queryRaw<LockedSession[]>`
          SELECT "id", "user_id" AS "userId", "platform", "expires_at" AS "expiresAt",
                 "access_expires_at" AS "accessExpiresAt", "revoked_at" AS "revokedAt"
          FROM "sessions"
          WHERE "user_id" = ${userId}::uuid
            AND "id" IN (${actorSessionId}::uuid, ${targetSessionId}::uuid)
          ORDER BY "id" FOR UPDATE
        `;
          const [{ now }] = await transaction.$queryRaw<
            { now: Date }[]
          >`SELECT clock_timestamp() AS "now"`;
          const actor = sessions.find((session) => session.id === actorSessionId);
          if (
            !actor ||
            actor.platform !== platform ||
            actor.revokedAt ||
            actor.expiresAt <= now ||
            (actor.platform === "ANDROID" &&
              (!actor.accessExpiresAt || actor.accessExpiresAt <= now))
          ) {
            return "unauthenticated";
          }
          const target = sessions.find((session) => session.id === targetSessionId);
          if (!target || (remoteTarget && target.id === actor.id)) return "not_found";

          await revokeLockedSession(transaction, target, now);
          return "revoked";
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
        event: "auth.session.revocation_failed",
        category: "transaction_failure",
        ...(requestId && { requestId }),
      });
      throw new ApplicationError({
        code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
        status: 503,
        publicMessage: "Session revocation is temporarily unavailable.",
      });
    }
    if (outcome === "unauthenticated") {
      throw new ApplicationError({
        code: API_ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        publicMessage: "Authentication required.",
      });
    }
    if (outcome === "not_found") {
      throw new ApplicationError({
        code: API_ERROR_CODES.NOT_FOUND,
        status: 404,
        publicMessage: "Session not found.",
      });
    }
  }
}
