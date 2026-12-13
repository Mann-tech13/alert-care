import { ApplicationError } from "../../common/errors/application-error";
import { PaginatedResult } from "../../common/types/api-response.types";
import type { AccessScope, Prisma, WorkspaceRole } from "../../generated/prisma/client";
import { isUUID } from "class-validator";
import type { ApiErrorCode } from "../../common/errors/error-codes";

const defaultCodes: Readonly<Partial<Record<number, ApiErrorCode>>> = {
  400: "INVALID_INPUT",
  403: "FORBIDDEN_ROLE",
  404: "NOT_FOUND",
  409: "CONFLICT",
  503: "TEMPORARILY_UNAVAILABLE",
};
export function familyError(
  status: number,
  message: string,
  code?: ApiErrorCode,
): ApplicationError {
  return new ApplicationError({
    status,
    code: code ?? defaultCodes[status] ?? "HTTP_ERROR",
    publicMessage: message,
  });
}

export async function lockWorkspace(tx: Prisma.TransactionClient, workspaceId: string) {
  await tx.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM family_workspaces WHERE id = ${workspaceId}::uuid AND status = 'ACTIVE' FOR UPDATE`;
  if (!rows.length) throw familyError(404, "Workspace not found.");
}

export const memberRoles = { roles: { select: { role: true }, orderBy: { role: "asc" } } } as const;
export type MemberWithRoles = Prisma.WorkspaceMemberGetPayload<{ include: typeof memberRoles }>;

export async function membership(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId: string,
  admin = false,
) {
  const result = await tx.workspaceMember.findFirst({
    where: {
      workspaceId,
      userId,
      status: "ACTIVE",
      workspace: { status: "ACTIVE" },
      user: { status: "ACTIVE" },
    },
    include: memberRoles,
  });
  if (!result) throw familyError(404, "Workspace not found.");
  if (admin && !hasRole(result, "ADMIN")) throw familyError(403, "Administrator role required.");
  return result;
}

export function hasRole(member: MemberWithRoles, role: WorkspaceRole): boolean {
  return member.roles.some((entry) => entry.role === role);
}

export function eligibleScopes(
  member: MemberWithRoles,
  scopes: readonly AccessScope[],
): AccessScope[] {
  const admin = hasRole(member, "ADMIN");
  if (!scopes.includes("VIEW") || (!admin && !hasRole(member, "CAREGIVER"))) return [];
  return scopes.filter((scope) => scope !== "MANAGE" || admin);
}

export function validateScopes(member: MemberWithRoles, scopes: AccessScope[]) {
  if (!scopes.includes("VIEW")) throw familyError(400, "VIEW is required.");
  if (eligibleScopes(member, scopes).length !== scopes.length)
    throw familyError(403, "Role does not permit the requested scopes.");
}

export function pageArgs(query: { limit?: string; cursor?: string }) {
  const limit = Number(query.limit ?? 20);
  const cursor = query.cursor && Buffer.from(query.cursor, "base64url").toString("ascii");
  if (
    query.cursor &&
    (!cursor || !isUUID(cursor) || Buffer.from(cursor).toString("base64url") !== query.cursor)
  ) {
    throw familyError(400, "Invalid cursor.");
  }
  return {
    take: limit + 1,
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  };
}

export function page<T extends { id: string }, R>(rows: T[], take: number, map: (row: T) => R) {
  const limit = take - 1;
  const hasMore = rows.length > limit;
  return new PaginatedResult(rows.slice(0, limit).map(map), {
    hasMore,
    nextCursor: hasMore ? Buffer.from(rows[limit - 1].id).toString("base64url") : null,
  });
}

export async function verifyCursor(
  args: { cursor?: { id: string } },
  lookup: (id: string) => Promise<{ id: string } | null>,
) {
  if (args.cursor && !(await lookup(args.cursor.id))) throw familyError(400, "Invalid cursor.");
}
