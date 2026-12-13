import { Injectable } from "@nestjs/common";
import { isUUID } from "class-validator";
import { ApplicationError } from "../../common/errors/application-error";
import { API_ERROR_CODES } from "../../common/errors/error-codes";
import { PaginatedResult } from "../../common/types/api-response.types";
import { PrismaService } from "../../database/prisma.service";
import { authRequired } from "./auth-transport";
import type { SessionListQuery } from "./auth-http.dto";
import type { AuthenticatedSessionContext } from "./sessions/authenticated-session-context";

const safeUser = { id: true, email: true, displayName: true, emailVerifiedAt: true } as const;

@Injectable()
export class AuthAccountService {
  constructor(private readonly prisma: PrismaService) {}

  async profile(userId: string) {
    const record = await this.prisma.user.findFirst({
      where: { id: userId, status: "ACTIVE", emailVerifiedAt: { not: null } },
      select: {
        ...safeUser,
        memberships: {
          where: { status: "ACTIVE", workspace: { status: "ACTIVE" } },
          orderBy: { id: "asc" },
          select: {
            id: true,
            workspaceId: true,
            roles: { orderBy: { role: "asc" }, select: { role: true } },
            parentProfiles: { where: { status: "ACTIVE" }, select: { id: true } },
          },
        },
      },
    });
    if (!record) throw authRequired();
    const { memberships, ...user } = record;
    return {
      user,
      memberships: memberships.map(({ id, workspaceId, roles }) => ({
        id,
        workspaceId,
        roles: roles.map(({ role }) => role),
      })),
      activeParentId: memberships.flatMap(({ parentProfiles }) => parentProfiles)[0]?.id ?? null,
    };
  }

  async updateDisplayName(userId: string, displayName: string | null) {
    const updated = await this.prisma.user.updateManyAndReturn({
      where: { id: userId, status: "ACTIVE", emailVerifiedAt: { not: null } },
      data: { displayName },
      select: safeUser,
    });
    if (!updated[0]) throw authRequired();
    return { user: updated[0] };
  }

  async sessions(actor: AuthenticatedSessionContext, query: SessionListQuery) {
    const limit = query.limit ? Number(query.limit) : 20;
    const cursor = query.cursor ? Buffer.from(query.cursor, "base64url").toString("ascii") : null;
    if (cursor && (!isUUID(cursor) || Buffer.from(cursor).toString("base64url") !== query.cursor)) {
      throw new ApplicationError({
        code: API_ERROR_CODES.INVALID_INPUT,
        status: 400,
        publicMessage: "Invalid session cursor.",
      });
    }
    const rows = await this.prisma.$queryRaw<
      { id: string; platform: string; createdAt: Date; expiresAt: Date; lastSeenAt: Date }[]
    >`
      SELECT s."id", s."platform", s."created_at" AS "createdAt",
             s."expires_at" AS "expiresAt", s."last_seen_at" AS "lastSeenAt"
      FROM "sessions" s
      WHERE s."user_id" = ${actor.userId}::uuid AND s."revoked_at" IS NULL
        AND s."expires_at" > statement_timestamp()
        AND (${cursor}::uuid IS NULL OR (s."created_at", s."id") < (
          SELECT a."created_at", a."id" FROM "sessions" a
          WHERE a."id" = ${cursor}::uuid AND a."user_id" = ${actor.userId}::uuid
        ))
      ORDER BY s."created_at" DESC, s."id" DESC LIMIT ${limit + 1}
    `;
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return new PaginatedResult(
      page.map((row) => ({ ...row, current: row.id === actor.sessionId })),
      {
        hasMore,
        nextCursor: hasMore ? Buffer.from(page[page.length - 1].id).toString("base64url") : null,
      },
    );
  }
}
