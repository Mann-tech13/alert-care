import type {
  Prisma,
  ProfileAccessGrant,
  AccessScope,
  WorkspaceRole,
} from "../../generated/prisma/client";
import { eligibleScopes, familyError, hasRole, memberRoles } from "./family-policy";
import type { MemberWithRoles } from "./family-policy";

export async function activateParent(tx: Prisma.TransactionClient, member: MemberWithRoles) {
  const [identity] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users WHERE id = ${member.userId}::uuid
      AND status = 'ACTIVE' AND email_verified_at IS NOT NULL FOR UPDATE
  `;
  if (!identity) throw familyError(403, "Parent identity must be active and verified.");
  const active = await tx.parentProfile.findFirst({
    where: { userId: member.userId, status: "ACTIVE" },
  });
  if (active && active.workspaceId !== member.workspaceId) {
    throw familyError(409, "A Parent profile is already active.", "PARENT_PROFILE_ALREADY_ACTIVE");
  }
  if (active) return active;
  return tx.parentProfile.upsert({
    where: { workspaceId_userId: { workspaceId: member.workspaceId, userId: member.userId } },
    create: {
      workspaceId: member.workspaceId,
      userId: member.userId,
      memberId: member.id,
      timezone: "Asia/Kolkata",
    },
    update: { status: "ACTIVE", activatedAt: new Date(), deactivatedAt: null },
  });
}

export async function recordConsent(
  tx: Prisma.TransactionClient,
  actor: string,
  grant: ProfileAccessGrant,
  eventType: "GRANTED" | "MODIFIED" | "REVOKED",
) {
  await tx.consentRecord.create({
    data: {
      actorUserId: actor,
      workspaceId: grant.workspaceId,
      parentId: grant.parentId,
      grantId: grant.id,
      recipientMemberId: grant.granteeMemberId,
      eventType,
      scopesSnapshot: grant.scopes,
      policyVersion: "2.0",
    },
  });
}

export async function changeGrant(
  tx: Prisma.TransactionClient,
  actor: string,
  grant: ProfileAccessGrant,
  scopes: AccessScope[],
) {
  const now = new Date();
  const changed = await tx.profileAccessGrant.update({
    where: { id: grant.id },
    data: scopes.length ? { scopes } : { status: "REVOKED", revokedAt: now },
  });
  await recordConsent(tx, actor, changed, scopes.length ? "MODIFIED" : "REVOKED");
  if (!scopes.includes("FOLLOWUP")) {
    await tx.scheduleFollowupRecipient.deleteMany({
      where: {
        workspaceId: grant.workspaceId,
        memberId: grant.granteeMemberId,
        schedule: { parentId: grant.parentId },
      },
    });
    const intents = {
      workspaceId: grant.workspaceId,
      recipientUserId: (
        await tx.workspaceMember.findUniqueOrThrow({
          where: { id: grant.granteeMemberId },
          select: { userId: true },
        })
      ).userId,
      kind: "FAMILY_FOLLOWUP" as const,
      occurrence: { parentId: grant.parentId },
    };
    await cancelAlerts(tx, intents);
  }
  return changed;
}

export async function updateMembership(
  tx: Prisma.TransactionClient,
  actor: string,
  member: MemberWithRoles,
  roles: WorkspaceRole[],
) {
  if (hasRole(member, "ADMIN") && !roles.includes("ADMIN")) {
    const remaining = await tx.workspaceMember.count({
      where: {
        workspaceId: member.workspaceId,
        id: { not: member.id },
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        roles: { some: { role: "ADMIN" } },
      },
    });
    if (!remaining)
      throw familyError(409, "A workspace must retain an active administrator.", "LAST_ADMIN");
  }

  if (roles.length) {
    await tx.workspaceMemberRole.deleteMany({
      where: { memberId: member.id, role: { notIn: roles } },
    });
    await tx.workspaceMemberRole.createMany({
      data: roles.map((role) => ({ workspaceId: member.workspaceId, memberId: member.id, role })),
      skipDuplicates: true,
    });
  } else {
    await tx.workspaceMember.update({
      where: { id: member.id },
      data: { status: "REMOVED", removedAt: new Date() },
    });
  }
  const updated = await tx.workspaceMember.findUniqueOrThrow({
    where: { id: member.id },
    include: memberRoles,
  });
  await tx.auditEvent.create({
    data: {
      workspaceId: member.workspaceId,
      actorUserId: actor,
      action: roles.length ? "WORKSPACE_ROLES_UPDATED" : "WORKSPACE_MEMBER_REMOVED",
      entityType: "WORKSPACE_MEMBER",
      entityId: member.id,
      metadata: { previousRoles: member.roles.map(({ role }) => role), roles },
    },
  });
  if (roles.includes("PARENT")) {
    await activateParent(tx, updated);
  } else if (hasRole(member, "PARENT")) {
    const now = new Date();
    const profiles = await tx.parentProfile.updateManyAndReturn({
      where: { memberId: member.id, workspaceId: member.workspaceId, status: "ACTIVE" },
      data: { status: "INACTIVE", deactivatedAt: now },
      select: { id: true },
    });
    for (const { id: parentId } of profiles) {
      await cancelFuture(tx, { parentId }, await careNow(tx));
      await cancelAlerts(tx, { occurrence: { parentId } });
      await tx.medicationSchedule.updateMany({
        where: { parentId, status: "ACTIVE" },
        data: { status: "PAUSED", version: { increment: 1 } },
      });
      const grants = await tx.profileAccessGrant.findMany({
        where: { parentId, status: "ACTIVE" },
      });
      for (const grant of grants) await changeGrant(tx, actor, grant, []);
      await tx.profileAccessRequest.updateMany({
        where: { parentId, status: "PENDING" },
        data: { status: "CANCELLED", decidedAt: now },
      });
    }
  }

  const grants = await tx.profileAccessGrant.findMany({
    where: { workspaceId: member.workspaceId, granteeMemberId: member.id, status: "ACTIVE" },
  });
  for (const grant of grants) {
    const allowed = roles.length ? eligibleScopes(updated, grant.scopes) : [];
    if (allowed.length !== grant.scopes.length) await changeGrant(tx, actor, grant, allowed);
  }
  const requests = await tx.profileAccessRequest.findMany({
    where: { requesterMemberId: member.id, status: "PENDING" },
  });
  for (const request of requests) {
    if (
      !roles.includes("ADMIN") ||
      eligibleScopes(updated, request.requestedScopes).length !== request.requestedScopes.length
    ) {
      await tx.profileAccessRequest.update({
        where: { id: request.id },
        data: { status: "CANCELLED", decidedAt: new Date() },
      });
    }
  }
  return updated;
}
import { cancelAlerts, cancelFuture, careNow } from "../medications/schedule-engine";
