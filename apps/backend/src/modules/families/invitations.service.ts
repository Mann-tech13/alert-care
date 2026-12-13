import { Injectable } from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma, WorkspaceRole } from "../../generated/prisma/client";
import { EmailService } from "../email/email.service";
import { activateParent } from "./family-lifecycle";
import {
  familyError,
  lockWorkspace,
  membership,
  memberRoles,
  page,
  pageArgs,
  verifyCursor,
} from "./family-policy";
import type { FamilyPageQuery, InvitationDto } from "./family.dto";

const invitationSelect = {
  id: true,
  workspaceId: true,
  email: true,
  status: true,
  expiresAt: true,
  createdAt: true,
  roles: { select: { role: true }, orderBy: { role: "asc" } },
} as const;
type SafeInvitation = Prisma.WorkspaceInvitationGetPayload<{ select: typeof invitationSelect }>;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const invitationToken = () => "cci1_" + randomBytes(32).toString("base64url");
const week = 7 * 24 * 60 * 60 * 1000;

function invitationDigest(token: string) {
  const encoded = token.slice(5);
  if (
    !/^cci1_[A-Za-z0-9_-]{43}$/.test(token) ||
    token.length !== 48 ||
    Buffer.from(encoded, "base64url").toString("base64url") !== encoded
  ) {
    throw familyError(400, "Invalid invitation credential.");
  }
  return sha256(token);
}

function safe(row: SafeInvitation) {
  return {
    ...row,
    roles: row.roles.map(({ role }) => role),
    status: row.status === "PENDING" && row.expiresAt <= new Date() ? "EXPIRED" : row.status,
  };
}

async function databaseTime(tx: Prisma.TransactionClient) {
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return now;
}

export async function idempotency(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  operation: string,
  key: string | undefined,
  input: unknown,
) {
  if (!key || !/^[A-Za-z0-9._:-]{1,128}$/.test(key) || key.length > 128 || key.trim() !== key) {
    throw familyError(400, "A valid Idempotency-Key is required.");
  }
  const requestHash = sha256(JSON.stringify(input));
  const lock = sha256(JSON.stringify(["family-idempotency", actorUserId, operation, key])).slice(
    0,
    16,
  );
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${Buffer.from(lock, "hex").readBigInt64BE()}::bigint)::text`;
  const where = { actorUserId_operation_key: { actorUserId, operation, key } };
  const existing = await tx.idempotencyRecord.findUnique({ where });
  if (
    existing &&
    (existing.requestHash !== requestHash ||
      existing.status !== "COMPLETED" ||
      !existing.resultReference)
  ) {
    throw familyError(
      409,
      "Idempotency key conflicts with an existing request.",
      "IDEMPOTENCY_CONFLICT",
    );
  }
  return {
    previous: existing?.resultReference,
    async complete(resultReference: string) {
      const row = await tx.idempotencyRecord.create({
        data: { actorUserId, operation, key, requestHash, expiresAt: new Date(Date.now() + week) },
      });
      await tx.idempotencyRecord.update({
        where: { id: row.id },
        data: { resultReference, status: "COMPLETED", expiresAt: new Date(Date.now() + week) },
      });
    },
  };
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  async list(actor: string, workspaceId: string, query: FamilyPageQuery) {
    await membership(this.prisma, workspaceId, actor, true);
    const args = pageArgs(query);
    await verifyCursor(args, (id) =>
      this.prisma.workspaceInvitation.findFirst({
        where: { workspaceId, id },
        select: { id: true },
      }),
    );
    const rows = await this.prisma.workspaceInvitation.findMany({
      ...args,
      where: { workspaceId },
      select: invitationSelect,
    });
    return page(rows, args.take, safe);
  }

  async get(actor: string, id: string) {
    const row = await this.prisma.workspaceInvitation.findFirst({
      where: {
        id,
        workspace: {
          status: "ACTIVE",
          members: {
            some: {
              userId: actor,
              status: "ACTIVE",
              roles: { some: { role: "ADMIN" } },
            },
          },
        },
      },
      select: invitationSelect,
    });
    if (!row) throw familyError(404, "Invitation not found.");
    return safe(row);
  }

  async create(actor: string, workspaceId: string, input: InvitationDto, key?: string) {
    const roles = [...input.roles].sort();
    const result = await this.prisma.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      await membership(tx, workspaceId, actor, true);
      const idem = await idempotency(tx, actor, "invite:create", key, [
        workspaceId,
        input.email,
        roles,
      ]);
      if (idem.previous)
        return {
          row: await tx.workspaceInvitation.findUniqueOrThrow({
            where: { id: idem.previous },
            select: invitationSelect,
          }),
        };
      const active = await tx.workspaceMember.findFirst({
        where: { workspaceId, status: "ACTIVE", user: { email: input.email } },
      });
      if (active) throw familyError(409, "This person is already a member.", "ALREADY_MEMBER");
      const now = await databaseTime(tx);
      await this.expirePending(tx, workspaceId, input.email, now);
      if (
        await tx.workspaceInvitation.findFirst({
          where: { workspaceId, email: input.email, status: "PENDING" },
        })
      ) {
        throw familyError(409, "An invitation is already pending.", "DUPLICATE_INVITATION");
      }
      const token = invitationToken();
      const created = await tx.workspaceInvitation.create({
        data: {
          workspaceId,
          email: input.email,
          invitedBy: actor,
          tokenDigest: sha256(token),
          expiresAt: new Date(now.getTime() + week),
          roles: { create: roles.map((role) => ({ role })) },
        },
        select: invitationSelect,
      });
      await idem.complete(created.id);
      return { row: created, token };
    });
    if (result.token) await this.email.sendInvitation(result.row.email, result.token, randomUUID());
    return safe(result.row);
  }

  async resend(actor: string, id: string, key?: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const row = await this.adminInvitation(tx, actor, id);
      const idem = await idempotency(tx, actor, "invite:resend", key, [id]);
      if (idem.previous) return { row };
      if (row.status !== "PENDING" && row.status !== "EXPIRED") {
        throw familyError(410, "Invitation is unavailable.", "INVITATION_USED");
      }
      if (
        await tx.workspaceMember.findFirst({
          where: { workspaceId: row.workspaceId, status: "ACTIVE", user: { email: row.email } },
        })
      ) {
        throw familyError(409, "This person is already a member.", "ALREADY_MEMBER");
      }
      const now = await databaseTime(tx);
      await this.expirePending(tx, row.workspaceId, row.email, now);
      if (
        await tx.workspaceInvitation.findFirst({
          where: {
            workspaceId: row.workspaceId,
            email: row.email,
            status: "PENDING",
            id: { not: id },
          },
        })
      ) {
        throw familyError(409, "An invitation is already pending.", "DUPLICATE_INVITATION");
      }
      const token = invitationToken();
      const updated = await tx.workspaceInvitation.update({
        where: { id },
        data: {
          tokenDigest: sha256(token),
          status: "PENDING",
          expiresAt: new Date(now.getTime() + week),
        },
        select: invitationSelect,
      });
      await idem.complete(id);
      return { row: updated, token };
    });
    if (result.token) await this.email.sendInvitation(result.row.email, result.token, randomUUID());
    return safe(result.row);
  }

  cancel(actor: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.adminInvitation(tx, actor, id);
      this.requirePending(row, await databaseTime(tx));
      return safe(
        await tx.workspaceInvitation.update({
          where: { id },
          data: { status: "REVOKED", revokedAt: new Date() },
          select: invitationSelect,
        }),
      );
    });
  }

  async preview(actor: string, token: string) {
    return this.prisma.$transaction(async (tx) => {
      const { row } = await this.inviteeInvitation(tx, actor, token);
      this.requirePending(row, await databaseTime(tx));
      const workspace = await tx.familyWorkspace.findUniqueOrThrow({
        where: { id: row.workspaceId },
        select: { id: true, name: true },
      });
      return {
        id: row.id,
        workspace,
        expiresAt: row.expiresAt,
        roles: row.roles.map(({ role }) => role),
      };
    });
  }

  async decide(actor: string, token: string, accept: boolean, key?: string) {
    return this.prisma.$transaction(async (tx) => {
      const { row, digest } = await this.inviteeInvitation(tx, actor, token);
      const idem = accept
        ? await idempotency(tx, actor, "invite:accept", key, [digest])
        : undefined;
      if (idem?.previous) {
        const active = await membership(tx, row.workspaceId, actor);
        if (active.id !== idem.previous) throw familyError(404, "Invitation not found.");
        return { workspaceId: row.workspaceId, memberId: active.id, status: "ACCEPTED" };
      }
      const now = await databaseTime(tx);
      this.requirePending(row, now);
      if (!accept) {
        await tx.workspaceInvitation.update({
          where: { id: row.id },
          data: { status: "DECLINED", declinedAt: now },
        });
        return { status: "DECLINED" };
      }
      const existing = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: row.workspaceId, userId: actor } },
      });
      if (existing?.status === "ACTIVE")
        throw familyError(409, "You are already a member.", "ALREADY_MEMBER");
      const member = await tx.workspaceMember.upsert({
        where: { workspaceId_userId: { workspaceId: row.workspaceId, userId: actor } },
        create: { workspaceId: row.workspaceId, userId: actor },
        update: { joinedAt: now, status: "ACTIVE", removedAt: null },
      });
      const roles: WorkspaceRole[] = row.roles.map(({ role }) => role);
      if (!roles.length) throw familyError(409, "Invitation has no assigned roles.");
      await tx.workspaceMemberRole.deleteMany({ where: { memberId: member.id } });
      await tx.workspaceMemberRole.createMany({
        data: roles.map((role) => ({ workspaceId: row.workspaceId, memberId: member.id, role })),
      });
      if (roles.includes("PARENT")) {
        await activateParent(
          tx,
          await tx.workspaceMember.findUniqueOrThrow({
            where: { id: member.id },
            include: memberRoles,
          }),
        );
      }
      await tx.workspaceInvitation.update({
        where: { id: row.id },
        data: { status: "ACCEPTED", acceptedAt: now },
      });
      await idem?.complete(member.id);
      return { workspaceId: row.workspaceId, memberId: member.id, status: "ACCEPTED" };
    });
  }

  private async adminInvitation(tx: Prisma.TransactionClient, actor: string, id: string) {
    const row = await tx.workspaceInvitation.findFirst({
      where: {
        id,
        workspace: {
          status: "ACTIVE",
          members: {
            some: {
              userId: actor,
              status: "ACTIVE",
              roles: { some: { role: "ADMIN" } },
            },
          },
        },
      },
      select: { workspaceId: true },
    });
    if (!row) throw familyError(404, "Invitation not found.");
    await lockWorkspace(tx, row.workspaceId);
    await membership(tx, row.workspaceId, actor, true);
    return tx.workspaceInvitation.findUniqueOrThrow({ where: { id }, select: invitationSelect });
  }

  private async inviteeInvitation(tx: Prisma.TransactionClient, actor: string, token: string) {
    const digest = invitationDigest(token);
    const candidate = await tx.workspaceInvitation.findUnique({
      where: { tokenDigest: digest },
      select: { workspaceId: true },
    });
    if (!candidate) throw familyError(404, "Invitation not found.");
    await lockWorkspace(tx, candidate.workspaceId);
    const [user] = await tx.$queryRaw<{ email: string }[]>`
      SELECT email::text FROM users WHERE id = ${actor}::uuid
        AND status = 'ACTIVE' AND email_verified_at IS NOT NULL FOR UPDATE
    `;
    const row =
      user &&
      (await tx.workspaceInvitation.findFirst({
        where: { workspaceId: candidate.workspaceId, tokenDigest: digest, email: user.email },
        select: invitationSelect,
      }));
    if (!row) throw familyError(404, "Invitation not found.");
    return { row, digest };
  }

  private expirePending(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    email: string,
    now: Date,
  ) {
    return tx.workspaceInvitation.updateMany({
      where: { workspaceId, email, status: "PENDING", expiresAt: { lte: now } },
      data: { status: "EXPIRED" },
    });
  }

  private requirePending(row: SafeInvitation, now: Date) {
    if (row.status === "EXPIRED" || (row.status === "PENDING" && row.expiresAt <= now)) {
      throw familyError(410, "Invitation has expired.", "INVITATION_EXPIRED");
    }
    if (row.status !== "PENDING")
      throw familyError(410, "Invitation is unavailable.", "INVITATION_USED");
  }
}
