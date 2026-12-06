import { createHash } from "node:crypto";
import type { Prisma } from "../generated/prisma/client";
import {
  AccessGrantStatus,
  AccessRequestStatus,
  AccessScope,
  AlertIntentStatus,
  AlertKind,
  AlertSubjectType,
  BackgroundJobState,
  BackgroundJobType,
  DeviceInstallationStatus,
  DoseOccurrenceStatus,
  DoseResponseAction,
  IdempotencyRecordStatus,
  InvitationStatus,
  MedicationScheduleStatus,
  MedicationStatus,
  NotificationAttemptStatus,
  ParentProfileStatus,
  RecurrenceType,
  ReminderMode,
  UserStatus,
  WorkspaceMemberStatus,
  WorkspaceRole,
  WorkspaceStatus,
} from "../generated/prisma/enums";

const fixtureId = (value: number): string =>
  `00000000-0000-4000-8000-${value.toString(16).padStart(12, "0")}`;

export const seedFixtureIds = {
  users: {
    parentAlpha: fixtureId(101),
    parentBeta: fixtureId(102),
    caregiver: fixtureId(103),
    adminAlpha: fixtureId(104),
    adminBeta: fixtureId(105),
    caregiverBeta: fixtureId(106),
    inactiveParent: fixtureId(107),
  },
  workspaces: {
    alpha: fixtureId(201),
    beta: fixtureId(202),
  },
  members: {
    parentAlpha: fixtureId(301),
    caregiverAlpha: fixtureId(302),
    adminAlpha: fixtureId(303),
    inactiveParentAlpha: fixtureId(304),
    parentBeta: fixtureId(305),
    caregiverBeta: fixtureId(306),
    adminBeta: fixtureId(307),
    caregiverBeta2: fixtureId(308),
  },
  parents: {
    alpha: fixtureId(401),
    beta: fixtureId(402),
    inactiveAlpha: fixtureId(403),
  },
  invitations: {
    pending: fixtureId(501),
    accepted: fixtureId(502),
    expired: fixtureId(503),
    revoked: fixtureId(504),
    declined: fixtureId(505),
  },
  invitationRoles: {
    pending: fixtureId(511),
    accepted: fixtureId(512),
    expired: fixtureId(513),
    revoked: fixtureId(514),
    declined: fixtureId(515),
  },
  accessRequests: {
    pending: fixtureId(601),
    approved: fixtureId(602),
  },
  grants: {
    alphaCaregiver: fixtureId(611),
    betaCaregiver: fixtureId(612),
    revokedInactiveParent: fixtureId(613),
  },
  consentRecords: {
    granted: fixtureId(621),
    revoked: fixtureId(622),
  },
  medications: {
    alphaDaily: fixtureId(701),
    alphaFollowup: fixtureId(702),
    betaPaused: fixtureId(703),
    inactiveArchived: fixtureId(704),
  },
  schedules: {
    alphaDaily: fixtureId(711),
    alphaFollowup: fixtureId(712),
    betaPaused: fixtureId(713),
    inactiveArchived: fixtureId(714),
  },
  scheduleTimes: {
    alphaMorning: fixtureId(721),
    alphaEvening: fixtureId(722),
    followup: fixtureId(723),
    betaPaused: fixtureId(724),
    archived: fixtureId(725),
  },
  followupRecipient: fixtureId(731),
  occurrences: {
    correctedHistorical: fixtureId(801),
    takenHistorical: fixtureId(802),
    futureDaily: fixtureId(803),
    futureFollowup: fixtureId(804),
  },
  responseEvents: {
    takenThenCorrected: fixtureId(811),
    correction: fixtureId(812),
    takenHistorical: fixtureId(813),
  },
  sessions: {
    caregiverAlpha: fixtureId(901),
    caregiverBeta: fixtureId(902),
    caregiverBeta2: fixtureId(903),
  },
  devices: {
    caregiverAlpha: fixtureId(911),
    caregiverBeta: fixtureId(912),
    caregiverBeta2: fixtureId(913),
  },
  preferences: {
    parentAlpha: fixtureId(921),
    parentBeta: fixtureId(922),
    caregiver: fixtureId(923),
    adminAlpha: fixtureId(924),
    adminBeta: fixtureId(925),
    caregiverBeta: fixtureId(926),
    inactiveParent: fixtureId(927),
  },
  alerts: {
    pending: fixtureId(1001),
    processing: fixtureId(1002),
    retryPending: fixtureId(1003),
    sent: fixtureId(1004),
    failed: fixtureId(1005),
    cancelled: fixtureId(1006),
    expired: fixtureId(1007),
  },
  jobs: {
    pending: fixtureId(1011),
    processing: fixtureId(1012),
    retryPending: fixtureId(1013),
    completed: fixtureId(1014),
    failed: fixtureId(1015),
    cancelled: fixtureId(1016),
    expired: fixtureId(1017),
  },
  attempts: {
    failedBeforeAccepted: fixtureId(1021),
    accepted: fixtureId(1022),
    failed: fixtureId(1023),
    unknown: fixtureId(1024),
    created: fixtureId(1025),
  },
  auditEvents: {
    workspace: fixtureId(1101),
    system: fixtureId(1102),
  },
  idempotencyRecord: fixtureId(1111),
} as const;

const createdAt = new Date("2026-01-01T00:00:00.000Z");
const historicalAt = new Date("2026-01-15T02:30:00.000Z");
const recentHistoricalAt = new Date("2026-12-01T02:30:00.000Z");
const futureDailyAt = new Date("2099-01-15T02:30:00.000Z");
const futureFollowupAt = new Date("2099-01-19T03:30:00.000Z");
const farFuture = new Date("2099-12-31T23:59:00.000Z");
const expiredAt = new Date("2025-01-01T00:00:00.000Z");
const policyVersion = "synthetic-fixture-v1";
const unissuedInvitationDigests: Record<string, string> = {
  [seedFixtureIds.invitations.pending]:
    "6925e2e4757f89a92f1b290321ab966a45037fb45ba36bea8fe9d026c5a4f0d6",
  [seedFixtureIds.invitations.accepted]:
    "7a8faa16d27e44fcc9058f911632c11aa0801510292ccbf046fcc8441f2e6c0b",
  [seedFixtureIds.invitations.expired]:
    "dc683caab34b2e03a4c55731aff5319b05fe5d33477cff3c3777c20f266e3231",
  [seedFixtureIds.invitations.revoked]:
    "25aa27cb09c4e074c1c769f297a17cdc6111a8a9efa577b41151fa55669f8112",
  [seedFixtureIds.invitations.declined]:
    "3071d8fac2e3b6d9180010bf5b96a782a4d3b15fa8ddeed2e98f036074384bcc",
};
const unissuedSessionDigests: Record<string, string> = {
  [seedFixtureIds.sessions.caregiverAlpha]:
    "d71848033fb87fcc438dc9db3e586ac83d5deb34ef8e8c507f47ac67cb89f24b",
  [seedFixtureIds.sessions.caregiverBeta]:
    "8648528a6a078db81386bb5770b22497af3584f847a7d50f645c6d6a8d2e3958",
  [seedFixtureIds.sessions.caregiverBeta2]:
    "d79901fdeb0ccdb46aa87cc29d3aaeefaa12c52977bdbb48669e15fbee20d7e8",
};

export interface SeedSummary {
  created: number;
  preserved: number;
  modified: number;
  modifiedByTable: Record<string, number>;
}

export class SeedConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedConflictError";
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function sameDate(left: Date | null, right: Date | null): boolean {
  return left?.getTime() === right?.getTime();
}

function sameArray<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }

  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }

  return JSON.stringify(value) ?? "null";
}

function databaseErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return undefined;
}

async function ensureSeedRow<T>(
  summary: SeedSummary,
  table: string,
  id: string,
  findExisting: () => Promise<T | null>,
  create: () => Promise<T>,
  matchesIdentity: (row: T) => boolean,
  matchesFixture: (row: T) => boolean,
): Promise<{ row: T; created: boolean }> {
  const existing = await findExisting();
  if (existing) {
    if (!matchesIdentity(existing)) {
      throw new SeedConflictError(`Existing ${table} row conflicts with seed identity ${id}.`);
    }

    summary.preserved += 1;
    if (!matchesFixture(existing)) {
      summary.modified += 1;
      summary.modifiedByTable[table] = (summary.modifiedByTable[table] ?? 0) + 1;
    }
    return { row: existing, created: false };
  }

  try {
    const row = await create();
    summary.created += 1;
    return { row, created: true };
  } catch (error) {
    if (databaseErrorCode(error) === "P2002") {
      throw new SeedConflictError(
        `A unique ${table} identity conflicts with seed row ${id}; no rows were committed.`,
      );
    }
    throw error;
  }
}

function localTime(value: string): Date {
  return new Date(`1970-01-01T${value}:00.000Z`);
}

export async function seedFixtures(tx: Prisma.TransactionClient): Promise<SeedSummary> {
  const summary: SeedSummary = {
    created: 0,
    preserved: 0,
    modified: 0,
    modifiedByTable: {},
  };
  const ids = seedFixtureIds;
  const users = [
    {
      id: ids.users.parentAlpha,
      email: "demo.parent.alpha@example.test",
      displayName: "Demo Parent Alpha",
    },
    {
      id: ids.users.parentBeta,
      email: "demo.parent.beta@example.test",
      displayName: "Demo Parent Beta",
    },
    {
      id: ids.users.caregiver,
      email: "demo.caregiver@example.test",
      displayName: "Demo Caregiver",
    },
    {
      id: ids.users.adminAlpha,
      email: "demo.admin.alpha@example.test",
      displayName: "Demo Admin Alpha",
    },
    {
      id: ids.users.adminBeta,
      email: "demo.admin.beta@example.test",
      displayName: "Demo Admin Beta",
    },
    {
      id: ids.users.caregiverBeta,
      email: "demo.caregiver.beta@example.test",
      displayName: "Demo Caregiver Beta",
    },
    {
      id: ids.users.inactiveParent,
      email: "demo.parent.inactive@example.test",
      displayName: "Demo Inactive Parent",
    },
  ].map((user) => ({
    ...user,
    emailVerifiedAt: null,
    status: UserStatus.ACTIVE,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const user of users) {
    await ensureSeedRow(
      summary,
      "users",
      user.id,
      () => tx.user.findUnique({ where: { id: user.id } }),
      () => tx.user.create({ data: user }),
      (row) => row.email.toLowerCase() === user.email.toLowerCase(),
      (row) =>
        row.displayName === user.displayName &&
        row.emailVerifiedAt === null &&
        row.status === user.status &&
        sameDate(row.createdAt, user.createdAt) &&
        sameDate(row.updatedAt, user.updatedAt),
    );
  }

  const workspaces = [
    {
      id: ids.workspaces.alpha,
      name: "Synthetic Demo Workspace Alpha",
      createdBy: ids.users.adminAlpha,
      status: WorkspaceStatus.ACTIVE,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: ids.workspaces.beta,
      name: "Synthetic Demo Workspace Beta",
      createdBy: ids.users.adminBeta,
      status: WorkspaceStatus.ACTIVE,
      createdAt,
      updatedAt: createdAt,
    },
  ];

  for (const workspace of workspaces) {
    await ensureSeedRow(
      summary,
      "family_workspaces",
      workspace.id,
      () => tx.familyWorkspace.findUnique({ where: { id: workspace.id } }),
      () => tx.familyWorkspace.create({ data: workspace }),
      (row) => row.createdBy === workspace.createdBy,
      (row) =>
        row.name === workspace.name &&
        row.status === workspace.status &&
        sameDate(row.createdAt, workspace.createdAt) &&
        sameDate(row.updatedAt, workspace.updatedAt),
    );
  }

  const members = [
    {
      id: ids.members.parentAlpha,
      workspaceId: ids.workspaces.alpha,
      userId: ids.users.parentAlpha,
    },
    {
      id: ids.members.caregiverAlpha,
      workspaceId: ids.workspaces.alpha,
      userId: ids.users.caregiver,
    },
    { id: ids.members.adminAlpha, workspaceId: ids.workspaces.alpha, userId: ids.users.adminAlpha },
    {
      id: ids.members.inactiveParentAlpha,
      workspaceId: ids.workspaces.alpha,
      userId: ids.users.inactiveParent,
    },
    { id: ids.members.parentBeta, workspaceId: ids.workspaces.beta, userId: ids.users.parentBeta },
    {
      id: ids.members.caregiverBeta,
      workspaceId: ids.workspaces.beta,
      userId: ids.users.caregiver,
    },
    { id: ids.members.adminBeta, workspaceId: ids.workspaces.beta, userId: ids.users.adminBeta },
    {
      id: ids.members.caregiverBeta2,
      workspaceId: ids.workspaces.beta,
      userId: ids.users.caregiverBeta,
    },
  ].map((member) => ({
    ...member,
    status:
      member.id === ids.members.inactiveParentAlpha
        ? WorkspaceMemberStatus.REMOVED
        : WorkspaceMemberStatus.ACTIVE,
    joinedAt: createdAt,
    removedAt: member.id === ids.members.inactiveParentAlpha ? expiredAt : null,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const member of members) {
    await ensureSeedRow(
      summary,
      "workspace_members",
      member.id,
      () => tx.workspaceMember.findUnique({ where: { id: member.id } }),
      () => tx.workspaceMember.create({ data: member }),
      (row) => row.workspaceId === member.workspaceId && row.userId === member.userId,
      (row) =>
        row.status === member.status &&
        sameDate(row.joinedAt, member.joinedAt) &&
        sameDate(row.removedAt, member.removedAt) &&
        sameDate(row.createdAt, member.createdAt) &&
        sameDate(row.updatedAt, member.updatedAt),
    );
  }

  const roles = [
    {
      id: 1201,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.parentAlpha,
      role: WorkspaceRole.PARENT,
    },
    {
      id: 1202,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.caregiverAlpha,
      role: WorkspaceRole.CAREGIVER,
    },
    {
      id: 1203,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.caregiverAlpha,
      role: WorkspaceRole.ADMIN,
    },
    {
      id: 1204,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.adminAlpha,
      role: WorkspaceRole.ADMIN,
    },
    {
      id: 1205,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.inactiveParentAlpha,
      role: WorkspaceRole.PARENT,
    },
    {
      id: 1206,
      workspaceId: ids.workspaces.beta,
      memberId: ids.members.parentBeta,
      role: WorkspaceRole.PARENT,
    },
    {
      id: 1207,
      workspaceId: ids.workspaces.beta,
      memberId: ids.members.caregiverBeta,
      role: WorkspaceRole.CAREGIVER,
    },
    {
      id: 1208,
      workspaceId: ids.workspaces.beta,
      memberId: ids.members.adminBeta,
      role: WorkspaceRole.ADMIN,
    },
    {
      id: 1209,
      workspaceId: ids.workspaces.beta,
      memberId: ids.members.caregiverBeta2,
      role: WorkspaceRole.CAREGIVER,
    },
  ].map((role) => ({ ...role, id: fixtureId(role.id), createdAt }));

  for (const role of roles) {
    await ensureSeedRow(
      summary,
      "workspace_member_roles",
      role.id,
      () => tx.workspaceMemberRole.findUnique({ where: { id: role.id } }),
      () => tx.workspaceMemberRole.create({ data: role }),
      (row) =>
        row.workspaceId === role.workspaceId &&
        row.memberId === role.memberId &&
        row.role === role.role,
      (row) => sameDate(row.createdAt, role.createdAt),
    );
  }

  const parents = [
    {
      id: ids.parents.alpha,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.parentAlpha,
      userId: ids.users.parentAlpha,
      timezone: "Asia/Kolkata",
      status: ParentProfileStatus.ACTIVE,
      activatedAt: createdAt,
      deactivatedAt: null,
    },
    {
      id: ids.parents.beta,
      workspaceId: ids.workspaces.beta,
      memberId: ids.members.parentBeta,
      userId: ids.users.parentBeta,
      timezone: "Asia/Kolkata",
      status: ParentProfileStatus.ACTIVE,
      activatedAt: createdAt,
      deactivatedAt: null,
    },
    {
      id: ids.parents.inactiveAlpha,
      workspaceId: ids.workspaces.alpha,
      memberId: ids.members.inactiveParentAlpha,
      userId: ids.users.inactiveParent,
      timezone: "UTC",
      status: ParentProfileStatus.INACTIVE,
      activatedAt: createdAt,
      deactivatedAt: expiredAt,
    },
  ].map((parent) => ({ ...parent, createdAt, updatedAt: createdAt }));

  for (const parent of parents) {
    await ensureSeedRow(
      summary,
      "parent_profiles",
      parent.id,
      () => tx.parentProfile.findUnique({ where: { id: parent.id } }),
      () => tx.parentProfile.create({ data: parent }),
      (row) =>
        row.workspaceId === parent.workspaceId &&
        row.memberId === parent.memberId &&
        row.userId === parent.userId,
      (row) =>
        row.timezone === parent.timezone &&
        row.status === parent.status &&
        sameDate(row.activatedAt, parent.activatedAt) &&
        sameDate(row.deactivatedAt, parent.deactivatedAt) &&
        sameDate(row.createdAt, parent.createdAt) &&
        sameDate(row.updatedAt, parent.updatedAt),
    );
  }

  const invitationRows = [
    {
      id: ids.invitations.pending,
      email: "invite.pending@example.test",
      status: InvitationStatus.PENDING,
    },
    {
      id: ids.invitations.accepted,
      email: "invite.accepted@example.test",
      status: InvitationStatus.ACCEPTED,
    },
    {
      id: ids.invitations.expired,
      email: "invite.expired@example.test",
      status: InvitationStatus.EXPIRED,
    },
    {
      id: ids.invitations.revoked,
      email: "invite.revoked@example.test",
      status: InvitationStatus.REVOKED,
    },
    {
      id: ids.invitations.declined,
      email: "invite.declined@example.test",
      status: InvitationStatus.DECLINED,
    },
  ].map((invitation) => ({
    ...invitation,
    workspaceId: ids.workspaces.alpha,
    invitedBy: ids.users.adminAlpha,
    tokenDigest: unissuedInvitationDigests[invitation.id],
    expiresAt: invitation.status === InvitationStatus.PENDING ? farFuture : expiredAt,
    acceptedAt: invitation.status === InvitationStatus.ACCEPTED ? createdAt : null,
    declinedAt: invitation.status === InvitationStatus.DECLINED ? createdAt : null,
    revokedAt: invitation.status === InvitationStatus.REVOKED ? createdAt : null,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const invitation of invitationRows) {
    await ensureSeedRow(
      summary,
      "workspace_invitations",
      invitation.id,
      () => tx.workspaceInvitation.findUnique({ where: { id: invitation.id } }),
      () => tx.workspaceInvitation.create({ data: invitation }),
      (row) =>
        row.workspaceId === invitation.workspaceId &&
        row.email.toLowerCase() === invitation.email.toLowerCase() &&
        row.invitedBy === invitation.invitedBy,
      (row) =>
        row.tokenDigest === invitation.tokenDigest &&
        row.status === invitation.status &&
        sameDate(row.expiresAt, invitation.expiresAt) &&
        sameDate(row.acceptedAt, invitation.acceptedAt) &&
        sameDate(row.declinedAt, invitation.declinedAt) &&
        sameDate(row.revokedAt, invitation.revokedAt) &&
        sameDate(row.createdAt, invitation.createdAt) &&
        sameDate(row.updatedAt, invitation.updatedAt),
    );
  }

  const invitationRoleRows = invitationRows.map((invitation, index) => ({
    id: [
      ids.invitationRoles.pending,
      ids.invitationRoles.accepted,
      ids.invitationRoles.expired,
      ids.invitationRoles.revoked,
      ids.invitationRoles.declined,
    ][index],
    workspaceId: invitation.workspaceId,
    invitationId: invitation.id,
    role: WorkspaceRole.CAREGIVER,
    createdAt,
  }));

  for (const role of invitationRoleRows) {
    await ensureSeedRow(
      summary,
      "workspace_invitation_roles",
      role.id,
      () => tx.workspaceInvitationRole.findUnique({ where: { id: role.id } }),
      () => tx.workspaceInvitationRole.create({ data: role }),
      (row) =>
        row.workspaceId === role.workspaceId &&
        row.invitationId === role.invitationId &&
        row.role === role.role,
      (row) => sameDate(row.createdAt, role.createdAt),
    );
  }

  const accessRequests = [
    {
      id: ids.accessRequests.pending,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      requesterMemberId: ids.members.adminAlpha,
      requestedScopes: [AccessScope.VIEW],
      status: AccessRequestStatus.PENDING,
      decidedAt: null,
    },
    {
      id: ids.accessRequests.approved,
      workspaceId: ids.workspaces.beta,
      parentId: ids.parents.beta,
      requesterMemberId: ids.members.caregiverBeta2,
      requestedScopes: [AccessScope.VIEW, AccessScope.FOLLOWUP],
      status: AccessRequestStatus.APPROVED,
      decidedAt: createdAt,
    },
  ].map((request) => ({ ...request, createdAt, updatedAt: createdAt }));

  for (const request of accessRequests) {
    await ensureSeedRow(
      summary,
      "profile_access_requests",
      request.id,
      () => tx.profileAccessRequest.findUnique({ where: { id: request.id } }),
      () => tx.profileAccessRequest.create({ data: request }),
      (row) =>
        row.workspaceId === request.workspaceId &&
        row.parentId === request.parentId &&
        row.requesterMemberId === request.requesterMemberId,
      (row) =>
        sameArray(row.requestedScopes, request.requestedScopes) &&
        row.status === request.status &&
        sameDate(row.decidedAt, request.decidedAt) &&
        sameDate(row.createdAt, request.createdAt) &&
        sameDate(row.updatedAt, request.updatedAt),
    );
  }

  const grants = [
    {
      id: ids.grants.alphaCaregiver,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      granteeMemberId: ids.members.caregiverAlpha,
      scopes: [AccessScope.VIEW, AccessScope.FOLLOWUP],
      status: AccessGrantStatus.ACTIVE,
      grantedByUserId: ids.users.parentAlpha,
      grantedAt: createdAt,
      revokedAt: null,
    },
    {
      id: ids.grants.betaCaregiver,
      workspaceId: ids.workspaces.beta,
      parentId: ids.parents.beta,
      granteeMemberId: ids.members.caregiverBeta,
      scopes: [AccessScope.VIEW],
      status: AccessGrantStatus.ACTIVE,
      grantedByUserId: ids.users.parentBeta,
      grantedAt: createdAt,
      revokedAt: null,
    },
    {
      id: ids.grants.revokedInactiveParent,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.inactiveAlpha,
      granteeMemberId: ids.members.caregiverAlpha,
      scopes: [AccessScope.VIEW],
      status: AccessGrantStatus.REVOKED,
      grantedByUserId: ids.users.inactiveParent,
      grantedAt: createdAt,
      revokedAt: expiredAt,
    },
  ].map((grant) => ({ ...grant, createdAt, updatedAt: createdAt }));

  for (const grant of grants) {
    await ensureSeedRow(
      summary,
      "profile_access_grants",
      grant.id,
      () => tx.profileAccessGrant.findUnique({ where: { id: grant.id } }),
      () => tx.profileAccessGrant.create({ data: grant }),
      (row) =>
        row.workspaceId === grant.workspaceId &&
        row.parentId === grant.parentId &&
        row.granteeMemberId === grant.granteeMemberId &&
        row.grantedByUserId === grant.grantedByUserId,
      (row) =>
        sameArray(row.scopes, grant.scopes) &&
        row.status === grant.status &&
        sameDate(row.grantedAt, grant.grantedAt) &&
        sameDate(row.revokedAt, grant.revokedAt) &&
        sameDate(row.createdAt, grant.createdAt) &&
        sameDate(row.updatedAt, grant.updatedAt),
    );
  }

  const consentRecords = [
    {
      id: ids.consentRecords.granted,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      grantId: ids.grants.alphaCaregiver,
      recipientMemberId: ids.members.caregiverAlpha,
      actorUserId: ids.users.parentAlpha,
      eventType: "GRANTED",
      scopesSnapshot: [AccessScope.VIEW, AccessScope.FOLLOWUP],
      policyVersion,
      occurredAt: createdAt,
    },
    {
      id: ids.consentRecords.revoked,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.inactiveAlpha,
      grantId: ids.grants.revokedInactiveParent,
      recipientMemberId: ids.members.caregiverAlpha,
      actorUserId: ids.users.inactiveParent,
      eventType: "REVOKED",
      scopesSnapshot: [AccessScope.VIEW],
      policyVersion,
      occurredAt: expiredAt,
    },
  ];

  for (const consent of consentRecords) {
    await ensureSeedRow(
      summary,
      "consent_records",
      consent.id,
      () => tx.consentRecord.findUnique({ where: { id: consent.id } }),
      () => tx.consentRecord.create({ data: consent }),
      (row) =>
        row.workspaceId === consent.workspaceId &&
        row.parentId === consent.parentId &&
        row.grantId === consent.grantId &&
        row.recipientMemberId === consent.recipientMemberId &&
        row.actorUserId === consent.actorUserId,
      (row) =>
        row.eventType === consent.eventType &&
        sameArray(row.scopesSnapshot, consent.scopesSnapshot) &&
        row.policyVersion === consent.policyVersion &&
        sameDate(row.occurredAt, consent.occurredAt),
    );
  }

  const medications = [
    {
      id: ids.medications.alphaDaily,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      name: "Synthetic Medication Alpha",
      status: MedicationStatus.ACTIVE,
    },
    {
      id: ids.medications.alphaFollowup,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      name: "Synthetic Medication Follow-up",
      status: MedicationStatus.ACTIVE,
    },
    {
      id: ids.medications.betaPaused,
      workspaceId: ids.workspaces.beta,
      parentId: ids.parents.beta,
      name: "Synthetic Medication Paused",
      status: MedicationStatus.PAUSED,
    },
    {
      id: ids.medications.inactiveArchived,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.inactiveAlpha,
      name: "Synthetic Medication Archived",
      status: MedicationStatus.ARCHIVED,
    },
  ].map((medication) => ({
    ...medication,
    doseInstructions: "Synthetic fixture only; not a real dose instruction.",
    notes: null,
    version: 1,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const medication of medications) {
    await ensureSeedRow(
      summary,
      "medications",
      medication.id,
      () => tx.medication.findUnique({ where: { id: medication.id } }),
      () => tx.medication.create({ data: medication }),
      (row) => row.workspaceId === medication.workspaceId && row.parentId === medication.parentId,
      (row) =>
        row.name === medication.name &&
        row.doseInstructions === medication.doseInstructions &&
        row.notes === medication.notes &&
        row.status === medication.status &&
        row.version === medication.version &&
        sameDate(row.createdAt, medication.createdAt) &&
        sameDate(row.updatedAt, medication.updatedAt),
    );
  }

  const schedules = [
    {
      id: ids.schedules.alphaDaily,
      workspaceId: ids.workspaces.alpha,
      medicationId: ids.medications.alphaDaily,
      parentId: ids.parents.alpha,
      recurrenceType: RecurrenceType.DAILY,
      weekdays: [],
      timezone: "Asia/Kolkata",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: null,
      mode: ReminderMode.GENTLE,
      graceMinutes: null,
      repeatEnabled: false,
      repeatMinutes: null,
      status: MedicationScheduleStatus.ACTIVE,
      version: 1,
    },
    {
      id: ids.schedules.alphaFollowup,
      workspaceId: ids.workspaces.alpha,
      medicationId: ids.medications.alphaFollowup,
      parentId: ids.parents.alpha,
      recurrenceType: RecurrenceType.WEEKLY,
      weekdays: [1, 3, 5],
      timezone: "Asia/Kolkata",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: null,
      mode: ReminderMode.FAMILY_FOLLOWUP,
      graceMinutes: 30,
      repeatEnabled: true,
      repeatMinutes: 10,
      status: MedicationScheduleStatus.ACTIVE,
      version: 1,
    },
    {
      id: ids.schedules.betaPaused,
      workspaceId: ids.workspaces.beta,
      medicationId: ids.medications.betaPaused,
      parentId: ids.parents.beta,
      recurrenceType: RecurrenceType.DAILY,
      weekdays: [],
      timezone: "Asia/Kolkata",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: null,
      mode: ReminderMode.CONFIRMATION_REQUESTED,
      graceMinutes: null,
      repeatEnabled: true,
      repeatMinutes: 10,
      status: MedicationScheduleStatus.PAUSED,
      version: 2,
    },
    {
      id: ids.schedules.inactiveArchived,
      workspaceId: ids.workspaces.alpha,
      medicationId: ids.medications.inactiveArchived,
      parentId: ids.parents.inactiveAlpha,
      recurrenceType: RecurrenceType.DAILY,
      weekdays: [],
      timezone: "UTC",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: null,
      mode: ReminderMode.GENTLE,
      graceMinutes: null,
      repeatEnabled: false,
      repeatMinutes: null,
      status: MedicationScheduleStatus.ARCHIVED,
      version: 1,
    },
  ].map((schedule) => ({ ...schedule, createdAt, updatedAt: createdAt }));

  for (const schedule of schedules) {
    await ensureSeedRow(
      summary,
      "medication_schedules",
      schedule.id,
      () => tx.medicationSchedule.findUnique({ where: { id: schedule.id } }),
      () => tx.medicationSchedule.create({ data: schedule }),
      (row) =>
        row.workspaceId === schedule.workspaceId &&
        row.medicationId === schedule.medicationId &&
        row.parentId === schedule.parentId,
      (row) =>
        row.recurrenceType === schedule.recurrenceType &&
        sameArray(row.weekdays, schedule.weekdays) &&
        row.timezone === schedule.timezone &&
        sameDate(row.startDate, schedule.startDate) &&
        sameDate(row.endDate, schedule.endDate) &&
        row.mode === schedule.mode &&
        row.graceMinutes === schedule.graceMinutes &&
        row.repeatEnabled === schedule.repeatEnabled &&
        row.repeatMinutes === schedule.repeatMinutes &&
        row.status === schedule.status &&
        row.version === schedule.version &&
        sameDate(row.createdAt, schedule.createdAt) &&
        sameDate(row.updatedAt, schedule.updatedAt),
    );
  }

  const scheduleTimes = [
    {
      id: ids.scheduleTimes.alphaMorning,
      workspaceId: ids.workspaces.alpha,
      scheduleId: ids.schedules.alphaDaily,
      localTime: localTime("08:00"),
    },
    {
      id: ids.scheduleTimes.alphaEvening,
      workspaceId: ids.workspaces.alpha,
      scheduleId: ids.schedules.alphaDaily,
      localTime: localTime("20:00"),
    },
    {
      id: ids.scheduleTimes.followup,
      workspaceId: ids.workspaces.alpha,
      scheduleId: ids.schedules.alphaFollowup,
      localTime: localTime("09:00"),
    },
    {
      id: ids.scheduleTimes.betaPaused,
      workspaceId: ids.workspaces.beta,
      scheduleId: ids.schedules.betaPaused,
      localTime: localTime("12:00"),
    },
    {
      id: ids.scheduleTimes.archived,
      workspaceId: ids.workspaces.alpha,
      scheduleId: ids.schedules.inactiveArchived,
      localTime: localTime("10:00"),
    },
  ].map((time) => ({ ...time, createdAt, updatedAt: createdAt }));

  for (const time of scheduleTimes) {
    await ensureSeedRow(
      summary,
      "medication_schedule_times",
      time.id,
      () => tx.medicationScheduleTime.findUnique({ where: { id: time.id } }),
      () => tx.medicationScheduleTime.create({ data: time }),
      (row) => row.workspaceId === time.workspaceId && row.scheduleId === time.scheduleId,
      (row) =>
        sameDate(row.localTime, time.localTime) &&
        sameDate(row.createdAt, time.createdAt) &&
        sameDate(row.updatedAt, time.updatedAt),
    );
  }

  const followup = {
    id: ids.followupRecipient,
    workspaceId: ids.workspaces.alpha,
    scheduleId: ids.schedules.alphaFollowup,
    memberId: ids.members.caregiverAlpha,
    createdAt,
    updatedAt: createdAt,
  };
  await ensureSeedRow(
    summary,
    "schedule_followup_recipients",
    followup.id,
    () => tx.scheduleFollowupRecipient.findUnique({ where: { id: followup.id } }),
    () => tx.scheduleFollowupRecipient.create({ data: followup }),
    (row) =>
      row.workspaceId === followup.workspaceId &&
      row.scheduleId === followup.scheduleId &&
      row.memberId === followup.memberId,
    (row) =>
      sameDate(row.createdAt, followup.createdAt) && sameDate(row.updatedAt, followup.updatedAt),
  );

  const occurrenceRows = [
    {
      id: ids.occurrences.correctedHistorical,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      scheduleId: ids.schedules.alphaDaily,
      scheduledAtUtc: historicalAt,
      localDate: new Date("2026-01-15T00:00:00.000Z"),
      timezone: "Asia/Kolkata",
      scheduleVersion: 1,
      version: 2,
      status: DoseOccurrenceStatus.SKIPPED_REPORTED,
    },
    {
      id: ids.occurrences.takenHistorical,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      scheduleId: ids.schedules.alphaDaily,
      scheduledAtUtc: recentHistoricalAt,
      localDate: new Date("2026-12-01T00:00:00.000Z"),
      timezone: "Asia/Kolkata",
      scheduleVersion: 1,
      version: 1,
      status: DoseOccurrenceStatus.TAKEN_REPORTED,
    },
    {
      id: ids.occurrences.futureDaily,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      scheduleId: ids.schedules.alphaDaily,
      scheduledAtUtc: futureDailyAt,
      localDate: new Date("2099-01-15T00:00:00.000Z"),
      timezone: "Asia/Kolkata",
      scheduleVersion: 1,
      version: 1,
      status: DoseOccurrenceStatus.SCHEDULED,
    },
    {
      id: ids.occurrences.futureFollowup,
      workspaceId: ids.workspaces.alpha,
      parentId: ids.parents.alpha,
      scheduleId: ids.schedules.alphaFollowup,
      scheduledAtUtc: futureFollowupAt,
      localDate: new Date("2099-01-19T00:00:00.000Z"),
      timezone: "Asia/Kolkata",
      scheduleVersion: 1,
      version: 1,
      status: DoseOccurrenceStatus.SCHEDULED,
    },
  ].map((occurrence) => ({
    ...occurrence,
    confirmationDeadline: new Date(occurrence.scheduledAtUtc.getTime() + 30 * 60 * 1000),
    medicationSnapshot: {
      name: "Synthetic medication fixture",
      doseInstructions: "Not real instructions.",
      version: 1,
    },
    policySnapshot: { fixtureVersion: 1, mode: "SYNTHETIC" },
    createdAt,
    updatedAt: createdAt,
  }));

  for (const occurrence of occurrenceRows) {
    await ensureSeedRow(
      summary,
      "dose_occurrences",
      occurrence.id,
      () => tx.doseOccurrence.findUnique({ where: { id: occurrence.id } }),
      () => tx.doseOccurrence.create({ data: occurrence }),
      (row) =>
        row.workspaceId === occurrence.workspaceId &&
        row.parentId === occurrence.parentId &&
        row.scheduleId === occurrence.scheduleId &&
        sameDate(row.scheduledAtUtc, occurrence.scheduledAtUtc),
      (row) =>
        sameDate(row.localDate, occurrence.localDate) &&
        row.timezone === occurrence.timezone &&
        row.scheduleVersion === occurrence.scheduleVersion &&
        row.version === occurrence.version &&
        row.status === occurrence.status &&
        sameDate(row.confirmationDeadline, occurrence.confirmationDeadline) &&
        canonicalJson(row.medicationSnapshot) === canonicalJson(occurrence.medicationSnapshot) &&
        canonicalJson(row.policySnapshot) === canonicalJson(occurrence.policySnapshot) &&
        sameDate(row.createdAt, occurrence.createdAt) &&
        sameDate(row.updatedAt, occurrence.updatedAt),
    );
  }

  const responseEvents = [
    {
      id: ids.responseEvents.takenThenCorrected,
      occurrenceId: ids.occurrences.correctedHistorical,
      action: DoseResponseAction.TAKEN,
      previousStatus: null,
      occurredAt: new Date("2026-01-15T02:40:00.000Z"),
      idempotencyKey: "seed-response-taken-v1",
    },
    {
      id: ids.responseEvents.correction,
      occurrenceId: ids.occurrences.correctedHistorical,
      action: DoseResponseAction.SKIPPED,
      previousStatus: DoseOccurrenceStatus.TAKEN_REPORTED,
      occurredAt: new Date("2026-01-15T02:50:00.000Z"),
      idempotencyKey: "seed-response-correction-v1",
    },
    {
      id: ids.responseEvents.takenHistorical,
      occurrenceId: ids.occurrences.takenHistorical,
      action: DoseResponseAction.TAKEN,
      previousStatus: null,
      occurredAt: new Date("2026-12-01T02:45:00.000Z"),
      idempotencyKey: "seed-response-recent-v1",
    },
  ].map((event) => ({
    ...event,
    workspaceId: ids.workspaces.alpha,
    actorUserId: ids.users.parentAlpha,
    clientOccurredAt: null,
  }));

  for (const event of responseEvents) {
    await ensureSeedRow(
      summary,
      "dose_response_events",
      event.id,
      () => tx.doseResponseEvent.findUnique({ where: { id: event.id } }),
      () => tx.doseResponseEvent.create({ data: event }),
      (row) =>
        row.workspaceId === event.workspaceId &&
        row.occurrenceId === event.occurrenceId &&
        row.actorUserId === event.actorUserId &&
        row.idempotencyKey === event.idempotencyKey,
      (row) =>
        row.action === event.action &&
        row.previousStatus === event.previousStatus &&
        sameDate(row.clientOccurredAt, event.clientOccurredAt) &&
        sameDate(row.occurredAt, event.occurredAt),
    );
  }

  const sessions = [
    { id: ids.sessions.caregiverAlpha, userId: ids.users.caregiver },
    { id: ids.sessions.caregiverBeta, userId: ids.users.caregiver },
    { id: ids.sessions.caregiverBeta2, userId: ids.users.caregiverBeta },
  ].map((session) => ({
    ...session,
    platform: "ANDROID",
    tokenDigest: unissuedSessionDigests[session.id],
    refreshFamilyId: null,
    priorTokenDigest: null,
    expiresAt: expiredAt,
    revokedAt: expiredAt,
    lastSeenAt: expiredAt,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const session of sessions) {
    await ensureSeedRow(
      summary,
      "sessions",
      session.id,
      () => tx.session.findUnique({ where: { id: session.id } }),
      () => tx.session.create({ data: session }),
      (row) => row.userId === session.userId && row.tokenDigest === session.tokenDigest,
      (row) =>
        row.platform === session.platform &&
        row.refreshFamilyId === null &&
        row.priorTokenDigest === null &&
        sameDate(row.expiresAt, session.expiresAt) &&
        sameDate(row.revokedAt, session.revokedAt) &&
        sameDate(row.lastSeenAt, session.lastSeenAt) &&
        sameDate(row.createdAt, session.createdAt) &&
        sameDate(row.updatedAt, session.updatedAt),
    );
  }

  const devices = [
    {
      id: ids.devices.caregiverAlpha,
      installationKey: "seed-demo-installation-alpha",
      userId: ids.users.caregiver,
      sessionId: ids.sessions.caregiverAlpha,
    },
    {
      id: ids.devices.caregiverBeta,
      installationKey: "seed-demo-installation-beta",
      userId: ids.users.caregiver,
      sessionId: ids.sessions.caregiverBeta,
    },
    {
      id: ids.devices.caregiverBeta2,
      installationKey: "seed-demo-installation-beta-2",
      userId: ids.users.caregiverBeta,
      sessionId: ids.sessions.caregiverBeta2,
    },
  ].map((device) => ({
    ...device,
    platform: "ANDROID",
    permissionStatus: "NOT_REQUESTED",
    status: DeviceInstallationStatus.INACTIVE,
    lastSeenAt: expiredAt,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const device of devices) {
    await ensureSeedRow(
      summary,
      "device_installations",
      device.id,
      () => tx.deviceInstallation.findUnique({ where: { id: device.id } }),
      () => tx.deviceInstallation.create({ data: device }),
      (row) =>
        row.installationKey === device.installationKey &&
        row.userId === device.userId &&
        row.sessionId === device.sessionId,
      (row) =>
        row.platform === device.platform &&
        row.permissionStatus === device.permissionStatus &&
        row.status === device.status &&
        row.fcmTokenCiphertext === null &&
        row.fcmTokenHmac === null &&
        sameDate(row.lastSeenAt, device.lastSeenAt) &&
        sameDate(row.createdAt, device.createdAt) &&
        sameDate(row.updatedAt, device.updatedAt),
    );
  }

  const preferenceRows = [
    {
      id: ids.preferences.parentAlpha,
      userId: ids.users.parentAlpha,
      soundEnabled: true,
      vibrationEnabled: true,
    },
    {
      id: ids.preferences.parentBeta,
      userId: ids.users.parentBeta,
      soundEnabled: false,
      vibrationEnabled: true,
    },
    {
      id: ids.preferences.caregiver,
      userId: ids.users.caregiver,
      soundEnabled: true,
      vibrationEnabled: false,
    },
    {
      id: ids.preferences.adminAlpha,
      userId: ids.users.adminAlpha,
      soundEnabled: true,
      vibrationEnabled: true,
    },
    {
      id: ids.preferences.adminBeta,
      userId: ids.users.adminBeta,
      soundEnabled: false,
      vibrationEnabled: false,
    },
    {
      id: ids.preferences.caregiverBeta,
      userId: ids.users.caregiverBeta,
      soundEnabled: true,
      vibrationEnabled: false,
    },
    {
      id: ids.preferences.inactiveParent,
      userId: ids.users.inactiveParent,
      soundEnabled: false,
      vibrationEnabled: false,
    },
  ].map((preference) => ({ ...preference, createdAt, updatedAt: createdAt }));

  for (const preference of preferenceRows) {
    await ensureSeedRow(
      summary,
      "notification_preferences",
      preference.id,
      () => tx.notificationPreference.findUnique({ where: { id: preference.id } }),
      () => tx.notificationPreference.create({ data: preference }),
      (row) => row.userId === preference.userId,
      (row) =>
        row.soundEnabled === preference.soundEnabled &&
        row.vibrationEnabled === preference.vibrationEnabled &&
        sameDate(row.createdAt, preference.createdAt) &&
        sameDate(row.updatedAt, preference.updatedAt),
    );
  }

  const alertRows = [
    {
      id: ids.alerts.pending,
      occurrenceId: ids.occurrences.futureDaily,
      recipientUserId: ids.users.parentAlpha,
      kind: AlertKind.INITIAL,
      status: AlertIntentStatus.PENDING,
    },
    {
      id: ids.alerts.processing,
      occurrenceId: ids.occurrences.futureDaily,
      recipientUserId: ids.users.parentAlpha,
      kind: AlertKind.REPEAT,
      status: AlertIntentStatus.PROCESSING,
    },
    {
      id: ids.alerts.retryPending,
      occurrenceId: ids.occurrences.futureFollowup,
      recipientUserId: ids.users.caregiver,
      kind: AlertKind.FAMILY_FOLLOWUP,
      status: AlertIntentStatus.RETRY_PENDING,
    },
    {
      id: ids.alerts.sent,
      occurrenceId: ids.occurrences.correctedHistorical,
      recipientUserId: ids.users.caregiver,
      kind: AlertKind.INITIAL,
      status: AlertIntentStatus.SENT,
    },
    {
      id: ids.alerts.failed,
      occurrenceId: ids.occurrences.takenHistorical,
      recipientUserId: ids.users.caregiver,
      kind: AlertKind.INITIAL,
      status: AlertIntentStatus.FAILED,
    },
    {
      id: ids.alerts.cancelled,
      occurrenceId: ids.occurrences.correctedHistorical,
      recipientUserId: ids.users.caregiver,
      kind: AlertKind.REPEAT,
      status: AlertIntentStatus.CANCELLED,
    },
    {
      id: ids.alerts.expired,
      occurrenceId: ids.occurrences.takenHistorical,
      recipientUserId: ids.users.caregiver,
      kind: AlertKind.FAMILY_FOLLOWUP,
      status: AlertIntentStatus.EXPIRED,
    },
  ].map((alert) => {
    const occurrence = occurrenceRows.find((row) => row.id === alert.occurrenceId);
    if (!occurrence) {
      throw new Error("Seed fixture references an unknown occurrence.");
    }
    return {
      id: alert.id,
      workspaceId: ids.workspaces.alpha,
      subjectType: AlertSubjectType.DOSE,
      subjectId: alert.occurrenceId,
      recipientUserId: alert.recipientUserId,
      kind: alert.kind,
      dueAt: occurrence.scheduledAtUtc,
      expiresAt: new Date(occurrence.scheduledAtUtc.getTime() + 60 * 60 * 1000),
      dedupeKey: `seed-fixture:${alert.id}`,
      occurrenceVersion: 1,
      status: alert.status,
      readAt: alert.status === AlertIntentStatus.SENT ? createdAt : null,
      createdAt,
      updatedAt: createdAt,
    };
  });

  for (const alert of alertRows) {
    await ensureSeedRow(
      summary,
      "alert_intents",
      alert.id,
      () => tx.alertIntent.findUnique({ where: { id: alert.id } }),
      () => tx.alertIntent.create({ data: alert }),
      (row) =>
        row.workspaceId === alert.workspaceId &&
        row.subjectType === alert.subjectType &&
        row.subjectId === alert.subjectId &&
        row.recipientUserId === alert.recipientUserId &&
        row.kind === alert.kind &&
        row.occurrenceVersion === alert.occurrenceVersion,
      (row) =>
        sameDate(row.dueAt, alert.dueAt) &&
        sameDate(row.expiresAt, alert.expiresAt) &&
        row.dedupeKey === alert.dedupeKey &&
        row.status === alert.status &&
        sameDate(row.readAt, alert.readAt) &&
        sameDate(row.createdAt, alert.createdAt) &&
        sameDate(row.updatedAt, alert.updatedAt),
    );
  }

  const jobRows = [
    { id: ids.jobs.pending, alertIntentId: ids.alerts.pending, state: BackgroundJobState.PENDING },
    {
      id: ids.jobs.processing,
      alertIntentId: ids.alerts.processing,
      state: BackgroundJobState.PROCESSING,
    },
    {
      id: ids.jobs.retryPending,
      alertIntentId: ids.alerts.retryPending,
      state: BackgroundJobState.RETRY_PENDING,
    },
    { id: ids.jobs.completed, alertIntentId: ids.alerts.sent, state: BackgroundJobState.COMPLETED },
    { id: ids.jobs.failed, alertIntentId: ids.alerts.failed, state: BackgroundJobState.FAILED },
    {
      id: ids.jobs.cancelled,
      alertIntentId: ids.alerts.cancelled,
      state: BackgroundJobState.CANCELLED,
    },
    {
      id: ids.jobs.expired,
      alertIntentId: ids.alerts.expired,
      state: BackgroundJobState.CANCELLED,
    },
  ].map((job) => {
    const alert = alertRows.find((row) => row.id === job.alertIntentId);
    if (!alert) {
      throw new Error("Seed fixture references an unknown alert.");
    }
    return {
      ...job,
      workspaceId: ids.workspaces.alpha,
      jobType: BackgroundJobType.DISPATCH_ALERT,
      dedupeKey: `DISPATCH_ALERT:${job.alertIntentId}`,
      payload: { fixture: true },
      dueAt: alert.dueAt,
      attemptCount: job.state === BackgroundJobState.RETRY_PENDING ? 1 : 0,
      claimToken: job.state === BackgroundJobState.PROCESSING ? fixtureId(1031) : null,
      leaseUntil: job.state === BackgroundJobState.PROCESSING ? farFuture : null,
      lastError: job.state === BackgroundJobState.FAILED ? "synthetic-fixture-failure" : null,
      completedAt:
        job.state === BackgroundJobState.COMPLETED ||
        job.state === BackgroundJobState.FAILED ||
        job.state === BackgroundJobState.CANCELLED
          ? createdAt
          : null,
      createdAt,
      updatedAt: createdAt,
    };
  });

  for (const job of jobRows) {
    await ensureSeedRow(
      summary,
      "background_jobs",
      job.id,
      () => tx.backgroundJob.findUnique({ where: { id: job.id } }),
      () => tx.backgroundJob.create({ data: job }),
      (row) =>
        row.workspaceId === job.workspaceId &&
        row.alertIntentId === job.alertIntentId &&
        row.jobType === job.jobType &&
        row.dedupeKey === job.dedupeKey,
      (row) =>
        canonicalJson(row.payload) === canonicalJson(job.payload) &&
        sameDate(row.dueAt, job.dueAt) &&
        row.state === job.state &&
        row.attemptCount === job.attemptCount &&
        row.claimToken === job.claimToken &&
        sameDate(row.leaseUntil, job.leaseUntil) &&
        row.lastError === job.lastError &&
        sameDate(row.completedAt, job.completedAt) &&
        sameDate(row.createdAt, job.createdAt) &&
        sameDate(row.updatedAt, job.updatedAt),
    );
  }

  const attemptRows = [
    {
      id: ids.attempts.failedBeforeAccepted,
      alertIntentId: ids.alerts.sent,
      attemptNo: 1,
      status: NotificationAttemptStatus.FAILED,
      startedAt: new Date("2026-01-15T02:31:00.000Z"),
      finishedAt: new Date("2026-01-15T02:31:01.000Z"),
      errorCode: "synthetic-transient-failure",
    },
    {
      id: ids.attempts.accepted,
      alertIntentId: ids.alerts.sent,
      attemptNo: 2,
      status: NotificationAttemptStatus.PROVIDER_ACCEPTED,
      startedAt: new Date("2026-01-15T02:32:00.000Z"),
      finishedAt: new Date("2026-01-15T02:32:01.000Z"),
      errorCode: null,
    },
    {
      id: ids.attempts.failed,
      alertIntentId: ids.alerts.failed,
      attemptNo: 1,
      status: NotificationAttemptStatus.FAILED,
      startedAt: new Date("2026-12-01T02:31:00.000Z"),
      finishedAt: new Date("2026-12-01T02:31:01.000Z"),
      errorCode: "synthetic-failure",
    },
    {
      id: ids.attempts.unknown,
      alertIntentId: ids.alerts.cancelled,
      attemptNo: 1,
      status: NotificationAttemptStatus.UNKNOWN,
      startedAt: new Date("2026-01-15T02:33:00.000Z"),
      finishedAt: new Date("2026-01-15T02:33:01.000Z"),
      errorCode: null,
    },
    {
      id: ids.attempts.created,
      alertIntentId: ids.alerts.expired,
      attemptNo: 1,
      status: NotificationAttemptStatus.CREATED,
      startedAt: new Date("2026-12-01T02:34:00.000Z"),
      finishedAt: null,
      errorCode: null,
    },
  ].map((attempt) => ({
    ...attempt,
    workspaceId: ids.workspaces.alpha,
    installationId: ids.devices.caregiverAlpha,
    recipientUserId: ids.users.caregiver,
    providerMessageId: null,
    createdAt,
    updatedAt: createdAt,
  }));

  for (const attempt of attemptRows) {
    await ensureSeedRow(
      summary,
      "notification_attempts",
      attempt.id,
      () => tx.notificationAttempt.findUnique({ where: { id: attempt.id } }),
      () => tx.notificationAttempt.create({ data: attempt }),
      (row) =>
        row.workspaceId === attempt.workspaceId &&
        row.alertIntentId === attempt.alertIntentId &&
        row.installationId === attempt.installationId &&
        row.recipientUserId === attempt.recipientUserId &&
        row.attemptNo === attempt.attemptNo &&
        sameDate(row.startedAt, attempt.startedAt),
      (row) =>
        row.status === attempt.status &&
        row.providerMessageId === attempt.providerMessageId &&
        row.errorCode === attempt.errorCode &&
        sameDate(row.finishedAt, attempt.finishedAt) &&
        sameDate(row.createdAt, attempt.createdAt) &&
        sameDate(row.updatedAt, attempt.updatedAt),
    );
  }

  const auditRows = [
    {
      id: ids.auditEvents.workspace,
      workspaceId: ids.workspaces.alpha,
      actorUserId: ids.users.adminAlpha,
      action: "SEED_FIXTURE_LOADED",
      entityType: "WORKSPACE",
      entityId: ids.workspaces.alpha,
      requestId: "synthetic-seed-request-v1",
      metadata: { fixtureVersion: 1, synthetic: true },
      occurredAt: createdAt,
    },
    {
      id: ids.auditEvents.system,
      workspaceId: null,
      actorUserId: null,
      action: "SEED_FIXTURE_LOADED",
      entityType: "SYSTEM",
      entityId: null,
      requestId: null,
      metadata: { fixtureVersion: 1, synthetic: true },
      occurredAt: createdAt,
    },
  ];

  for (const audit of auditRows) {
    await ensureSeedRow(
      summary,
      "audit_events",
      audit.id,
      () => tx.auditEvent.findUnique({ where: { id: audit.id } }),
      () => tx.auditEvent.create({ data: audit }),
      (row) =>
        row.workspaceId === audit.workspaceId &&
        row.actorUserId === audit.actorUserId &&
        row.action === audit.action &&
        row.entityType === audit.entityType &&
        row.entityId === audit.entityId,
      (row) =>
        row.requestId === audit.requestId &&
        canonicalJson(row.metadata) === canonicalJson(audit.metadata) &&
        sameDate(row.occurredAt, audit.occurredAt),
    );
  }

  const idempotency = {
    id: ids.idempotencyRecord,
    actorUserId: ids.users.adminAlpha,
    operation: "DEMO_FIXTURE_SEED",
    key: "carecircle-seed-v1",
    requestHash: digest("carecircle-synthetic-demo-fixture-v1"),
    resultReference: null,
    status: IdempotencyRecordStatus.IN_PROGRESS,
    expiresAt: farFuture,
    createdAt,
    updatedAt: createdAt,
  };
  const idempotencyResult = await ensureSeedRow(
    summary,
    "idempotency_records",
    idempotency.id,
    () => tx.idempotencyRecord.findUnique({ where: { id: idempotency.id } }),
    () => tx.idempotencyRecord.create({ data: idempotency }),
    (row) =>
      row.actorUserId === idempotency.actorUserId &&
      row.operation === idempotency.operation &&
      row.key === idempotency.key &&
      row.requestHash === idempotency.requestHash,
    (row) =>
      row.status === IdempotencyRecordStatus.COMPLETED &&
      row.resultReference === "seed-fixture-v1" &&
      sameDate(row.expiresAt, idempotency.expiresAt) &&
      sameDate(row.createdAt, idempotency.createdAt),
  );
  if (idempotencyResult.created) {
    await tx.idempotencyRecord.update({
      where: { id: idempotency.id },
      data: {
        status: IdempotencyRecordStatus.COMPLETED,
        resultReference: "seed-fixture-v1",
        updatedAt: createdAt,
      },
    });
  }

  return summary;
}
