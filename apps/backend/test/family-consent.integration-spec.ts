import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseDotEnv } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  AccessGrantStatus,
  AccessRequestStatus,
  AccessScope,
  InvitationStatus,
  ParentProfileStatus,
  WorkspaceRole,
} from "../src/generated/prisma/enums";

function assertIsolatedTestDatabase(testDatabaseUrl: string | undefined): string {
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated local test database");
  }

  const testUrl = new URL(testDatabaseUrl);
  const testDatabaseName = decodeURIComponent(testUrl.pathname.slice(1));
  if (!testDatabaseName.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL database name must end with _test");
  }

  const backendEnvPath = resolve(__dirname, "../.env");
  try {
    const developmentUrl = parseDotEnv(readFileSync(backendEnvPath, "utf8")).DATABASE_URL;
    if (developmentUrl) {
      const development = new URL(developmentUrl);
      if (
        development.hostname === testUrl.hostname &&
        development.port === testUrl.port &&
        development.pathname === testUrl.pathname
      ) {
        throw new Error("TEST_DATABASE_URL must not point to the development database");
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("TEST_DATABASE_URL")) {
      throw error;
    }
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  return testDatabaseUrl;
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL),
  }),
});

describe("family, membership, and consent schema integration", () => {
  const ids = {
    consentRecords: [] as string[],
    accessGrants: [] as string[],
    accessRequests: [] as string[],
    parentProfiles: [] as string[],
    invitationRoles: [] as string[],
    invitations: [] as string[],
    memberRoles: [] as string[],
    members: [] as string[],
    workspaces: [] as string[],
    users: [] as string[],
  };

  afterEach(async () => {
    if (ids.consentRecords.length) {
      await prisma.consentRecord.deleteMany({
        where: { id: { in: ids.consentRecords.splice(0) } },
      });
    }
    if (ids.accessGrants.length) {
      await prisma.profileAccessGrant.deleteMany({
        where: { id: { in: ids.accessGrants.splice(0) } },
      });
    }
    if (ids.accessRequests.length) {
      await prisma.profileAccessRequest.deleteMany({
        where: { id: { in: ids.accessRequests.splice(0) } },
      });
    }
    if (ids.parentProfiles.length) {
      await prisma.parentProfile.deleteMany({
        where: { id: { in: ids.parentProfiles.splice(0) } },
      });
    }
    if (ids.invitationRoles.length) {
      await prisma.workspaceInvitationRole.deleteMany({
        where: { id: { in: ids.invitationRoles.splice(0) } },
      });
    }
    if (ids.invitations.length) {
      await prisma.workspaceInvitation.deleteMany({
        where: { id: { in: ids.invitations.splice(0) } },
      });
    }
    if (ids.memberRoles.length) {
      await prisma.workspaceMemberRole.deleteMany({
        where: { id: { in: ids.memberRoles.splice(0) } },
      });
    }
    if (ids.members.length) {
      await prisma.workspaceMember.deleteMany({
        where: { id: { in: ids.members.splice(0) } },
      });
    }
    if (ids.workspaces.length) {
      await prisma.familyWorkspace.deleteMany({
        where: { id: { in: ids.workspaces.splice(0) } },
      });
    }
    if (ids.users.length) {
      await prisma.user.deleteMany({ where: { id: { in: ids.users.splice(0) } } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function createUser(): Promise<string> {
    const user = await prisma.user.create({
      data: { email: `family-${randomUUID()}@example.test` },
    });
    ids.users.push(user.id);
    return user.id;
  }

  async function createWorkspace(createdBy: string) {
    const workspace = await prisma.familyWorkspace.create({
      data: { name: `Workspace ${randomUUID()}`, createdBy },
    });
    ids.workspaces.push(workspace.id);
    return workspace;
  }

  async function createMember(workspaceId: string, userId: string) {
    const member = await prisma.workspaceMember.create({
      data: { workspaceId, userId },
    });
    ids.members.push(member.id);
    return member;
  }

  async function createParentProfile(
    workspaceId: string,
    memberId: string,
    userId: string,
  ) {
    const profile = await prisma.parentProfile.create({
      data: { workspaceId, memberId, userId, timezone: "Asia/Kolkata" },
    });
    ids.parentProfiles.push(profile.id);
    return profile;
  }

  async function createInvitation(
    workspaceId: string,
    invitedBy: string,
    email = `invite-${randomUUID()}@example.test`,
    expiresAt = new Date(Date.now() + 60_000),
  ) {
    const invitation = await prisma.workspaceInvitation.create({
      data: {
        workspaceId,
        email,
        invitedBy,
        tokenDigest: `digest-${randomUUID()}`,
        expiresAt,
      },
    });
    ids.invitations.push(invitation.id);
    return invitation;
  }

  async function createAccessRequest(
    workspaceId: string,
    parentId: string,
    requesterMemberId: string,
  ) {
    const request = await prisma.profileAccessRequest.create({
      data: {
        workspaceId,
        parentId,
        requesterMemberId,
        requestedScopes: [AccessScope.VIEW],
      },
    });
    ids.accessRequests.push(request.id);
    return request;
  }

  async function createAccessGrant(
    workspaceId: string,
    parentId: string,
    granteeMemberId: string,
    grantedByUserId: string,
  ) {
    const grant = await prisma.profileAccessGrant.create({
      data: {
        workspaceId,
        parentId,
        granteeMemberId,
        grantedByUserId,
        scopes: [AccessScope.VIEW],
      },
    });
    ids.accessGrants.push(grant.id);
    return grant;
  }

  it("supports multiple workspaces and roles while rejecting duplicate memberships and roles", async () => {
    const userId = await createUser();
    const workspaceA = await createWorkspace(userId);
    const workspaceB = await createWorkspace(userId);
    const memberA = await createMember(workspaceA.id, userId);
    await createMember(workspaceB.id, userId);

    await expect(
      prisma.workspaceMember.create({
        data: { workspaceId: workspaceA.id, userId },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    const adminRole = await prisma.workspaceMemberRole.create({
      data: { workspaceId: workspaceA.id, memberId: memberA.id, role: WorkspaceRole.ADMIN },
    });
    ids.memberRoles.push(adminRole.id);
    const parentRole = await prisma.workspaceMemberRole.create({
      data: { workspaceId: workspaceA.id, memberId: memberA.id, role: WorkspaceRole.PARENT },
    });
    ids.memberRoles.push(parentRole.id);

    await expect(
      prisma.workspaceMemberRole.create({
        data: { workspaceId: workspaceA.id, memberId: memberA.id, role: WorkspaceRole.ADMIN },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.workspaceMember.count({ where: { userId } }),
    ).resolves.toBe(2);
  });

  it("enforces invitation digest, pending-email, and role uniqueness without expiring by time", async () => {
    const creatorUserId = await createUser();
    const workspace = await createWorkspace(creatorUserId);
    const creator = await createMember(workspace.id, creatorUserId);
    const email = `invite-${randomUUID()}@example.test`;
    const expiredPending = await createInvitation(
      workspace.id,
      creator.userId,
      email,
      new Date(Date.now() - 60_000),
    );

    const adminRole = await prisma.workspaceInvitationRole.create({
      data: {
        workspaceId: workspace.id,
        invitationId: expiredPending.id,
        role: WorkspaceRole.ADMIN,
      },
    });
    ids.invitationRoles.push(adminRole.id);
    const caregiverRole = await prisma.workspaceInvitationRole.create({
      data: {
        workspaceId: workspace.id,
        invitationId: expiredPending.id,
        role: WorkspaceRole.CAREGIVER,
      },
    });
    ids.invitationRoles.push(caregiverRole.id);

    await expect(
      prisma.workspaceInvitation.create({
        data: {
          workspaceId: workspace.id,
          email: email.toUpperCase(),
          invitedBy: creator.userId,
          tokenDigest: `digest-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.workspaceInvitationRole.create({
        data: {
          workspaceId: workspace.id,
          invitationId: expiredPending.id,
          role: WorkspaceRole.ADMIN,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.workspaceInvitation.create({
        data: {
          workspaceId: workspace.id,
          email: `other-${randomUUID()}@example.test`,
          invitedBy: creator.userId,
          tokenDigest: expiredPending.tokenDigest,
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    await prisma.workspaceInvitation.update({
      where: { id: expiredPending.id },
      data: { status: InvitationStatus.EXPIRED },
    });
    const replacement = await createInvitation(workspace.id, creator.userId, email);
    expect(replacement.acceptedAt).toBeNull();
    expect(replacement.declinedAt).toBeNull();
    expect(replacement.revokedAt).toBeNull();
  });

  it("enforces parent identity consistency and one active parent profile globally", async () => {
    const parentUserId = await createUser();
    const anotherUserId = await createUser();
    const workspaceA = await createWorkspace(parentUserId);
    const workspaceB = await createWorkspace(anotherUserId);
    const memberA = await createMember(workspaceA.id, parentUserId);
    const memberB = await createMember(workspaceB.id, parentUserId);
    const activeProfile = await createParentProfile(workspaceA.id, memberA.id, parentUserId);

    await expect(
      createParentProfile(workspaceB.id, memberB.id, parentUserId),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.parentProfile.create({
        data: {
          workspaceId: workspaceA.id,
          memberId: memberA.id,
          userId: anotherUserId,
          timezone: "Asia/Kolkata",
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.parentProfile.create({
        data: {
          workspaceId: workspaceB.id,
          memberId: memberA.id,
          userId: parentUserId,
          timezone: "Asia/Kolkata",
          status: ParentProfileStatus.INACTIVE,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    await prisma.parentProfile.update({
      where: { id: activeProfile.id },
      data: {
        status: ParentProfileStatus.INACTIVE,
        deactivatedAt: new Date(),
      },
    });
    const replacement = await createParentProfile(workspaceB.id, memberB.id, parentUserId);
    expect(replacement.status).toBe(ParentProfileStatus.ACTIVE);
  });

  it("rejects duplicate pending requests and cross-workspace request references", async () => {
    const parentUserId = await createUser();
    const requesterUserId = await createUser();
    const workspaceA = await createWorkspace(parentUserId);
    const workspaceB = await createWorkspace(requesterUserId);
    const parentMember = await createMember(workspaceA.id, parentUserId);
    const requesterA = await createMember(workspaceA.id, requesterUserId);
    const requesterB = await createMember(workspaceB.id, requesterUserId);
    const parent = await createParentProfile(workspaceA.id, parentMember.id, parentUserId);

    const pending = await createAccessRequest(workspaceA.id, parent.id, requesterA.id);
    await expect(
      createAccessRequest(workspaceA.id, parent.id, requesterA.id),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.profileAccessRequest.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parent.id,
          requesterMemberId: requesterB.id,
          requestedScopes: [AccessScope.VIEW],
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.profileAccessRequest.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parent.id,
          requesterMemberId: requesterA.id,
          requestedScopes: [AccessScope.MANAGE],
        },
      }),
    ).rejects.toThrow();

    await prisma.profileAccessRequest.update({
      where: { id: pending.id },
      data: { status: AccessRequestStatus.DECLINED, decidedAt: new Date() },
    });
    const renewed = await createAccessRequest(workspaceA.id, parent.id, requesterA.id);
    expect(renewed.status).toBe(AccessRequestStatus.PENDING);
  });

  it("rejects duplicate current grants, invalid scopes, and cross-workspace grantees", async () => {
    const parentUserId = await createUser();
    const grantorUserId = await createUser();
    const granteeUserId = await createUser();
    const workspaceA = await createWorkspace(parentUserId);
    const workspaceB = await createWorkspace(granteeUserId);
    const parentMember = await createMember(workspaceA.id, parentUserId);
    const grantor = await createMember(workspaceA.id, grantorUserId);
    const granteeA = await createMember(workspaceA.id, granteeUserId);
    const granteeB = await createMember(workspaceB.id, granteeUserId);
    const parent = await createParentProfile(workspaceA.id, parentMember.id, parentUserId);

    const activeGrant = await createAccessGrant(
      workspaceA.id,
      parent.id,
      granteeA.id,
      grantor.userId,
    );
    await expect(
      createAccessGrant(workspaceA.id, parent.id, granteeA.id, grantor.userId),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.profileAccessGrant.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parent.id,
          granteeMemberId: granteeB.id,
          grantedByUserId: grantor.userId,
          scopes: [AccessScope.VIEW],
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.profileAccessGrant.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parent.id,
          granteeMemberId: granteeA.id,
          grantedByUserId: grantor.userId,
          scopes: [AccessScope.FOLLOWUP],
        },
      }),
    ).rejects.toThrow();

    const revokedAt = new Date();
    await prisma.profileAccessGrant.update({
      where: { id: activeGrant.id },
      data: { status: AccessGrantStatus.REVOKED, revokedAt },
    });
    await expect(
      prisma.profileAccessGrant.findUnique({ where: { id: activeGrant.id } }),
    ).resolves.toMatchObject({
      status: AccessGrantStatus.REVOKED,
      revokedAt,
    });
    const replacement = await createAccessGrant(
      workspaceA.id,
      parent.id,
      granteeA.id,
      grantor.userId,
    );
    expect(replacement.status).toBe(AccessGrantStatus.ACTIVE);
  });

  it("preserves consent history after revocation and rejects cross-workspace references", async () => {
    const parentUserId = await createUser();
    const recipientUserId = await createUser();
    const otherParentUserId = await createUser();
    const workspaceA = await createWorkspace(parentUserId);
    const workspaceB = await createWorkspace(otherParentUserId);
    const parentMemberA = await createMember(workspaceA.id, parentUserId);
    const recipientA = await createMember(workspaceA.id, recipientUserId);
    const parentMemberB = await createMember(workspaceB.id, otherParentUserId);
    const recipientB = await createMember(workspaceB.id, recipientUserId);
    const parentA = await createParentProfile(workspaceA.id, parentMemberA.id, parentUserId);
    const parentB = await createParentProfile(workspaceB.id, parentMemberB.id, otherParentUserId);
    const grantA = await createAccessGrant(
      workspaceA.id,
      parentA.id,
      recipientA.id,
      parentUserId,
    );
    const grantB = await createAccessGrant(
      workspaceB.id,
      parentB.id,
      recipientB.id,
      otherParentUserId,
    );
    const consent = await prisma.consentRecord.create({
      data: {
        workspaceId: workspaceA.id,
        parentId: parentA.id,
        grantId: grantA.id,
        recipientMemberId: recipientA.id,
        actorUserId: parentUserId,
        eventType: "GRANT",
        scopesSnapshot: [AccessScope.VIEW],
        policyVersion: "v1",
      },
    });
    ids.consentRecords.push(consent.id);

    await prisma.profileAccessGrant.update({
      where: { id: grantA.id },
      data: { status: AccessGrantStatus.REVOKED, revokedAt: new Date() },
    });
    await expect(
      prisma.consentRecord.findUnique({ where: { id: consent.id } }),
    ).resolves.toMatchObject({ id: consent.id, grantId: grantA.id });
    const standaloneConsent = await prisma.consentRecord.create({
      data: {
        workspaceId: workspaceA.id,
        parentId: parentA.id,
        actorUserId: parentUserId,
        eventType: "REVOKE",
        scopesSnapshot: [AccessScope.VIEW],
        policyVersion: "v1",
      },
    });
    ids.consentRecords.push(standaloneConsent.id);
    expect(standaloneConsent.grantId).toBeNull();
    expect(standaloneConsent.recipientMemberId).toBeNull();
    expect(grantB.id).not.toBe(grantA.id);

    await expect(
      prisma.consentRecord.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parentB.id,
          actorUserId: parentUserId,
          eventType: "GRANT",
          scopesSnapshot: [AccessScope.VIEW],
          policyVersion: "v1",
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.consentRecord.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parentA.id,
          grantId: grantB.id,
          actorUserId: parentUserId,
          eventType: "GRANT",
          scopesSnapshot: [AccessScope.VIEW],
          policyVersion: "v1",
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.consentRecord.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parentA.id,
          recipientMemberId: recipientB.id,
          actorUserId: parentUserId,
          eventType: "GRANT",
          scopesSnapshot: [AccessScope.VIEW],
          policyVersion: "v1",
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.consentRecord.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parentA.id,
          actorUserId: otherParentUserId,
          eventType: "GRANT",
          scopesSnapshot: [AccessScope.VIEW],
          policyVersion: "v1",
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.consentRecord.create({
        data: {
          workspaceId: workspaceA.id,
          parentId: parentA.id,
          actorUserId: parentUserId,
          eventType: "GRANT",
          scopesSnapshot: [AccessScope.MANAGE],
          policyVersion: "v1",
        },
      }),
    ).rejects.toThrow();
  });

  it("prevents cross-workspace member-role and invitation-role assignments", async () => {
    const creatorAId = await createUser();
    const creatorBId = await createUser();
    const workspaceA = await createWorkspace(creatorAId);
    const workspaceB = await createWorkspace(creatorBId);
    const memberA = await createMember(workspaceA.id, creatorAId);
    const memberB = await createMember(workspaceB.id, creatorBId);
    const invitationA = await createInvitation(workspaceA.id, memberA.userId);
    const invitationB = await createInvitation(workspaceB.id, memberB.userId);

    await expect(
      prisma.workspaceMemberRole.create({
        data: {
          workspaceId: workspaceA.id,
          memberId: memberB.id,
          role: WorkspaceRole.ADMIN,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.workspaceInvitationRole.create({
        data: {
          workspaceId: workspaceA.id,
          invitationId: invitationB.id,
          role: WorkspaceRole.PARENT,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    expect(invitationA.workspaceId).toBe(workspaceA.id);
  });
});
