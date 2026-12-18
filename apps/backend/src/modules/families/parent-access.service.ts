import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { AccessScope, Prisma, ProfileAccessRequest } from "../../generated/prisma/client";
import type { FamilyPageQuery } from "./family.dto";
import { changeGrant, recordConsent } from "./family-lifecycle";
import {
  eligibleScopes,
  familyError,
  hasRole,
  lockWorkspace,
  membership,
  memberRoles,
  page,
  pageArgs,
  validateScopes,
  verifyCursor,
} from "./family-policy";

function notFound() {
  return familyError(404, "Parent resource not found.");
}
const parentSelect = {
  id: true,
  workspaceId: true,
  memberId: true,
  userId: true,
  timezone: true,
  user: { select: { displayName: true } },
} as const;

function followupEligibility(parent: { id: string; workspaceId: string; userId: string }) {
  return {
    workspaceId: parent.workspaceId,
    userId: { not: parent.userId },
    status: "ACTIVE",
    workspace: { status: "ACTIVE" },
    user: { status: "ACTIVE" },
    roles: { some: { role: { in: ["ADMIN", "CAREGIVER"] } } },
    receivedAccessGrants: {
      some: {
        workspaceId: parent.workspaceId,
        parentId: parent.id,
        status: "ACTIVE",
        scopes: { hasEvery: ["VIEW", "FOLLOWUP"] },
      },
    },
  } satisfies Prisma.WorkspaceMemberWhereInput;
}

async function parentContext(
  tx: Prisma.TransactionClient,
  actor: string,
  parentId: string,
  lock: boolean,
) {
  const row = await tx.parentProfile.findFirst({
    where: {
      id: parentId,
      status: "ACTIVE",
      workspace: {
        status: "ACTIVE",
        members: { some: { userId: actor, status: "ACTIVE", user: { status: "ACTIVE" } } },
      },
    },
    select: { workspaceId: true },
  });
  if (!row) throw notFound();
  if (lock) await lockWorkspace(tx, row.workspaceId);
  const parent = await tx.parentProfile.findFirst({
    where: {
      id: parentId,
      workspaceId: row.workspaceId,
      status: "ACTIVE",
      member: { status: "ACTIVE", roles: { some: { role: "PARENT" } } },
      user: { status: "ACTIVE" },
    },
    select: parentSelect,
  });
  if (!parent) throw notFound();
  const member = await membership(tx, parent.workspaceId, actor);
  return { parent, member };
}

function requireParent(actor: string, parent: { userId: string }) {
  if (actor !== parent.userId) throw notFound();
}

async function eligibleTarget(
  tx: Prisma.TransactionClient,
  parent: { workspaceId: string; memberId: string },
  memberId: string,
  scopes: AccessScope[],
) {
  const target = await tx.workspaceMember.findFirst({
    where: {
      id: memberId,
      workspaceId: parent.workspaceId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
    },
    include: memberRoles,
  });
  if (!target || memberId === parent.memberId) throw notFound();
  validateScopes(target, scopes);
}

@Injectable()
export class ParentAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async roster(actor: string, workspaceId: string, query: FamilyPageQuery) {
    await membership(this.prisma, workspaceId, actor);
    const args = pageArgs(query);
    const where = {
      workspaceId,
      status: "ACTIVE",
      member: { status: "ACTIVE", roles: { some: { role: "PARENT" } } },
      user: { status: "ACTIVE" },
    } as const;
    await verifyCursor(args, (id) =>
      this.prisma.parentProfile.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    const rows = await this.prisma.parentProfile.findMany({
      ...args,
      where,
      select: { id: true, memberId: true, user: { select: { displayName: true } } },
    });
    return page(rows, args.take, ({ user, ...row }) => ({ ...row, displayName: user.displayName }));
  }

  private async allowsScope(
    tx: Prisma.TransactionClient,
    actor: string,
    { parent, member }: Awaited<ReturnType<typeof parentContext>>,
    scope: AccessScope,
  ) {
    if (parent.userId === actor) return scope === "VIEW";
    if (scope === "FOLLOWUP") {
      return Boolean(
        await tx.workspaceMember.findFirst({
          where: { ...followupEligibility(parent), id: member.id },
          select: { id: true },
        }),
      );
    }
    if (!eligibleScopes(member, ["VIEW", scope]).includes(scope)) return false;
    const grant = await tx.profileAccessGrant.findFirst({
      where: {
        workspaceId: parent.workspaceId,
        parentId: parent.id,
        granteeMemberId: member.id,
        status: "ACTIVE",
        scopes: { hasEvery: ["VIEW", scope] },
      },
    });
    return Boolean(grant);
  }

  async requireScope(
    tx: Prisma.TransactionClient,
    actor: string,
    parentId: string,
    scope: AccessScope,
  ) {
    const context = await parentContext(tx, actor, parentId, false);
    if (!(await this.allowsScope(tx, actor, context, scope)))
      throw familyError(403, "Parent permission required.", "CONSENT_REQUIRED");
    return context.parent;
  }

  async get(actor: string, parentId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const context = await parentContext(tx, actor, parentId, false);
        if (!(await this.allowsScope(tx, actor, context, "VIEW")))
          throw familyError(403, "Parent permission required.", "CONSENT_REQUIRED");
        const { user, ...parent } = context.parent;
        return {
          ...parent,
          displayName: user.displayName,
          canManageMedications: await this.allowsScope(tx, actor, context, "MANAGE"),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  followupRecipients(actor: string, parentId: string, query: FamilyPageQuery) {
    return this.prisma.$transaction(
      async (tx) => {
        const parent = await this.requireScope(tx, actor, parentId, "MANAGE");
        const args = pageArgs(query);
        const where = followupEligibility(parent);
        await verifyCursor(args, (id) =>
          tx.workspaceMember.findFirst({ where: { ...where, id }, select: { id: true } }),
        );
        const rows = await tx.workspaceMember.findMany({
          ...args,
          where,
          select: { id: true, user: { select: { displayName: true } } },
        });
        return page(rows, args.take, ({ id, user }) => ({
          memberId: id,
          displayName: user.displayName,
        }));
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async grants(actor: string, parentId: string, query: FamilyPageQuery) {
    const { parent } = await parentContext(this.prisma, actor, parentId, false);
    requireParent(actor, parent);
    const args = pageArgs(query);
    const where = { parentId, status: "ACTIVE" } as const;
    await verifyCursor(args, (id) =>
      this.prisma.profileAccessGrant.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    return page(
      await this.prisma.profileAccessGrant.findMany({
        ...args,
        where,
      }),
      args.take,
      (row) => row,
    );
  }

  async consent(actor: string, parentId: string, query: FamilyPageQuery) {
    const { parent } = await parentContext(this.prisma, actor, parentId, false);
    requireParent(actor, parent);
    const args = pageArgs(query);
    await verifyCursor(args, (id) =>
      this.prisma.consentRecord.findFirst({ where: { parentId, id }, select: { id: true } }),
    );
    return page(
      await this.prisma.consentRecord.findMany({
        ...args,
        where: { parentId },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      }),
      args.take,
      (row) => row,
    );
  }

  grant(actor: string, parentId: string, memberId: string, scopes: AccessScope[]) {
    return this.prisma.$transaction(async (tx) => {
      const { parent } = await parentContext(tx, actor, parentId, true);
      requireParent(actor, parent);
      return this.createGrant(tx, actor, parent, memberId, scopes);
    });
  }

  updateGrant(actor: string, parentId: string, grantId: string, scopes: AccessScope[]) {
    return this.prisma.$transaction(async (tx) => {
      const { parent } = await parentContext(tx, actor, parentId, true);
      requireParent(actor, parent);
      const grant = await tx.profileAccessGrant.findFirst({
        where: { id: grantId, parentId, workspaceId: parent.workspaceId, status: "ACTIVE" },
      });
      if (!grant) throw notFound();
      if (scopes.length) {
        await eligibleTarget(tx, parent, grant.granteeMemberId, scopes);
        if (
          scopes.length === grant.scopes.length &&
          scopes.every((scope) => grant.scopes.includes(scope))
        )
          return grant;
      }
      return changeGrant(tx, actor, grant, scopes);
    });
  }

  revokeAll(actor: string, parentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { parent } = await parentContext(tx, actor, parentId, true);
      requireParent(actor, parent);
      const grants = await tx.profileAccessGrant.findMany({
        where: { parentId, workspaceId: parent.workspaceId, status: "ACTIVE" },
      });
      for (const grant of grants) await changeGrant(tx, actor, grant, []);
      return { revokedCount: grants.length };
    });
  }

  request(actor: string, parentId: string, scopes: AccessScope[]) {
    return this.prisma.$transaction(async (tx) => {
      const { parent, member } = await parentContext(tx, actor, parentId, true);
      if (actor === parent.userId || !hasRole(member, "ADMIN"))
        throw familyError(403, "Administrator role required to request access.");
      validateScopes(member, scopes);
      if (
        await tx.profileAccessRequest.findFirst({
          where: { parentId, requesterMemberId: member.id, status: "PENDING" },
        })
      ) {
        throw familyError(409, "An access request is already pending.");
      }
      return tx.profileAccessRequest.create({
        data: {
          workspaceId: parent.workspaceId,
          parentId,
          requesterMemberId: member.id,
          requestedScopes: scopes,
        },
      });
    });
  }

  async requests(actor: string, parentId: string, query: FamilyPageQuery) {
    const { parent, member } = await parentContext(this.prisma, actor, parentId, false);
    const args = pageArgs(query);
    const where = { parentId, ...(parent.userId !== actor && { requesterMemberId: member.id }) };
    await verifyCursor(args, (id) =>
      this.prisma.profileAccessRequest.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    return page(
      await this.prisma.profileAccessRequest.findMany({
        ...args,
        where,
      }),
      args.take,
      (row) => row,
    );
  }

  async outgoing(actor: string, query: FamilyPageQuery) {
    const args = pageArgs(query);
    const where = {
      requester: { userId: actor, status: "ACTIVE" },
      workspace: { status: "ACTIVE" },
      parent: { status: "ACTIVE" },
    } as const;
    await verifyCursor(args, (id) =>
      this.prisma.profileAccessRequest.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    return page(
      await this.prisma.profileAccessRequest.findMany({
        ...args,
        where,
      }),
      args.take,
      (row) => row,
    );
  }

  decide(
    actor: string,
    requestId: string,
    decision: "APPROVED" | "DECLINED" | "CANCELLED",
    scopes: AccessScope[] = [],
  ) {
    return this.prisma.$transaction(async (tx) => {
      const initial = await tx.profileAccessRequest.findUnique({
        where: { id: requestId },
        select: { parentId: true },
      });
      if (!initial) throw notFound();
      const { parent, member } = await parentContext(tx, actor, initial.parentId, true);
      const request = await tx.profileAccessRequest.findUniqueOrThrow({ where: { id: requestId } });
      if (decision === "CANCELLED") {
        if (request.requesterMemberId !== member.id) throw notFound();
      } else requireParent(actor, parent);
      if (request.status !== "PENDING")
        throw familyError(409, "Access request has already been decided.");
      let grant;
      if (decision === "APPROVED") {
        this.validateApprovedScopes(request, scopes);
        grant = await this.createGrant(tx, actor, parent, request.requesterMemberId, scopes);
      }
      const updated = await tx.profileAccessRequest.update({
        where: { id: requestId },
        data: { status: decision, decidedAt: new Date() },
      });
      return { request: updated, ...(grant && { grant }) };
    });
  }

  private validateApprovedScopes(request: ProfileAccessRequest, scopes: AccessScope[]) {
    if (scopes.some((scope) => !request.requestedScopes.includes(scope))) {
      throw familyError(400, "Approved scopes must be part of the request.");
    }
  }

  private async createGrant(
    tx: Prisma.TransactionClient,
    actor: string,
    parent: { id: string; workspaceId: string; memberId: string },
    memberId: string,
    scopes: AccessScope[],
  ) {
    await eligibleTarget(tx, parent, memberId, scopes);
    const existing = await tx.profileAccessGrant.findFirst({
      where: {
        workspaceId: parent.workspaceId,
        parentId: parent.id,
        granteeMemberId: memberId,
        status: "ACTIVE",
      },
    });
    if (existing) throw familyError(409, "An active grant already exists.");
    const grant = await tx.profileAccessGrant.create({
      data: {
        workspaceId: parent.workspaceId,
        parentId: parent.id,
        granteeMemberId: memberId,
        grantedByUserId: actor,
        scopes,
      },
    });
    await recordConsent(tx, actor, grant, "GRANTED");
    return grant;
  }
}
