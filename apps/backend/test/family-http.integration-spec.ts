import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { RequestIdMiddleware } from "../src/common/middleware/request-id.middleware";
import { PrismaService } from "../src/database/prisma.service";
import {
  digestSessionCredential,
  generateSessionCredential,
} from "../src/modules/auth/sessions/session-credentials";
import { EMAIL_PROVIDER } from "../src/modules/email/email.types";
import type { EmailProvider } from "../src/modules/email/email.types";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";

const databaseUrl = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const oldEnvironment = { ...process.env };
const accounts: string[] = [];
const workspaces: string[] = [];
const delivered = new Map<string, string>();
const mockEmail: EmailProvider = {
  providerName: "mock",
  send(message) {
    delivered.set(message.recipientEmail, message.text.match(/cci1_[A-Za-z0-9_-]{43}/)?.[0] ?? "");
    return Promise.resolve({ outcome: "accepted", deliveryId: "fixture" });
  },
};
let app: INestApplication;
let server: Server;
let db: PrismaService;

type Actor = { email: string; headers: Record<string, string> };
const data = <T>(result: { body: unknown }) => (result.body as { data: T }).data;
const post = (actor: Actor, path: string) =>
  request(server)
    .post("/api/v1" + path)
    .set(actor.headers);
const get = (actor: Actor, path: string) =>
  request(server)
    .get("/api/v1" + path)
    .set(actor.headers);
const patch = (actor: Actor, path: string) =>
  request(server)
    .patch("/api/v1" + path)
    .set(actor.headers);
const remove = (actor: Actor, path: string) =>
  request(server)
    .delete("/api/v1" + path)
    .set(actor.headers);

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: "http://localhost:5173",
    EMAIL_PROVIDER: "disabled",
    AUTH_OTP_HMAC_KEY: Buffer.alloc(32, 0x71).toString("base64url"),
    AUTH_CSRF_HMAC_KEY: Buffer.alloc(32, 0x72).toString("base64url"),
  });
  const { AppModule } = await import("../src/app.module");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EMAIL_PROVIDER)
    .useValue(mockEmail)
    .compile();
  app = module.createNestApplication({ logger: false });
  const requestIds = app.get(RequestIdMiddleware);
  app.use(requestIds.use.bind(requestIds));
  app.setGlobalPrefix("api/v1");
  await app.init();
  server = app.getHttpServer() as Server;
  db = app.get(PrismaService);
});

afterAll(async () => {
  try {
    if (!db) return;
    const workspaceId = { in: workspaces };
    const userId = { in: accounts };
    await db.idempotencyRecord.deleteMany({ where: { actorUserId: userId } });
    await db.auditEvent.deleteMany({ where: { workspaceId } });
    await db.consentRecord.deleteMany({ where: { workspaceId } });
    await db.profileAccessGrant.deleteMany({ where: { workspaceId } });
    await db.profileAccessRequest.deleteMany({ where: { workspaceId } });
    await db.parentProfile.deleteMany({ where: { workspaceId } });
    await db.workspaceInvitationRole.deleteMany({ where: { workspaceId } });
    await db.workspaceInvitation.deleteMany({ where: { workspaceId } });
    await db.workspaceMemberRole.deleteMany({ where: { workspaceId } });
    await db.workspaceMember.deleteMany({ where: { workspaceId } });
    await db.familyWorkspace.deleteMany({ where: { id: workspaceId } });
    await db.session.deleteMany({ where: { userId } });
    await db.user.deleteMany({ where: { id: userId } });
  } finally {
    await app?.close();
    process.env = oldEnvironment;
  }
});

async function account(): Promise<Actor> {
  const email = `family-http-${randomUUID()}@example.test`;
  const now = new Date();
  const row = await db.user.create({
    data: { email, displayName: "Test Family Member", emailVerifiedAt: now },
  });
  accounts.push(row.id);
  const access = generateSessionCredential("androidAccess");
  const expiresAt = new Date(now.getTime() + 60 * 60_000);
  await db.session.create({
    data: {
      userId: row.id,
      platform: "ANDROID",
      lastSeenAt: now,
      expiresAt,
      accessExpiresAt: expiresAt,
      tokenDigest: digestSessionCredential("androidAccess", access),
      refreshTokenDigest: digestSessionCredential(
        "androidRefresh",
        generateSessionCredential("androidRefresh"),
      ),
    },
  });
  return {
    email,
    headers: { "X-CareCircle-Transport": "android", Authorization: `Bearer ${access}` },
  };
}

async function workspace(admin: Actor) {
  const row = data<{ id: string; memberId: string; roles: string[] }>(
    await post(admin, "/workspaces").send({ name: "Test Family" }).expect(201),
  );
  workspaces.push(row.id);
  expect(row.roles).toEqual(["ADMIN"]);
  return row;
}

async function invite(
  admin: Actor,
  workspaceId: string,
  invitee: Actor,
  roles: string[],
  key = randomUUID(),
) {
  return data<{ id: string; expiresAt: string }>(
    await post(admin, `/workspaces/${workspaceId}/invitations`)
      .set("Idempotency-Key", key)
      .send({ email: invitee.email.toUpperCase(), roles })
      .expect(201),
  );
}

async function accept(invitee: Actor, key = randomUUID()) {
  return data<{ memberId: string }>(
    await post(invitee, "/invitations/accept")
      .set("Idempotency-Key", key)
      .send({ token: delivered.get(invitee.email) })
      .expect(201),
  );
}

it("creates an isolated workspace, rotates and consumes an invitation, and creates a unique Parent profile", async () => {
  const admin = await account(),
    parent = await account(),
    stranger = await account();
  const family = await workspace(admin);
  const secondFamily = await workspace(admin);
  await get(stranger, `/workspaces/${family.id}`).expect(404);
  expect(data<unknown[]>(await get(stranger, "/workspaces").expect(200))).toEqual([]);
  const key = randomUUID();
  const invitation = await invite(admin, family.id, parent, ["PARENT", "CAREGIVER"], key);
  const oldToken = delivered.get(parent.email);
  expect(oldToken).toMatch(/^cci1_/);
  expect((await invite(admin, family.id, parent, ["CAREGIVER", "PARENT"], key)).id).toBe(
    invitation.id,
  );
  expect(delivered.get(parent.email)).toBe(oldToken);
  await post(stranger, "/invitations/preview").send({ token: oldToken }).expect(404);
  await post(admin, `/invitations/${invitation.id}/resend`)
    .set("Idempotency-Key", randomUUID())
    .expect(201);
  expect(delivered.get(parent.email)).not.toBe(oldToken);
  await post(parent, "/invitations/preview").send({ token: oldToken }).expect(404);
  const acceptKey = randomUUID();
  const member = await accept(parent, acceptKey);
  expect(await accept(parent, acceptKey)).toEqual(member);
  await post(parent, "/invitations/accept")
    .set("Idempotency-Key", randomUUID())
    .send({ token: delivered.get(parent.email) })
    .expect(410);
  const roster = data<{ id: string; memberId: string }[]>(
    await get(admin, `/workspaces/${family.id}/parents`).expect(200),
  );
  expect(roster).toEqual([expect.objectContaining({ memberId: member.memberId })]);
  await get(admin, `/parents/${roster[0].id}`).expect(403);
  await get(stranger, `/parents/${roster[0].id}`).expect(404);
  const secondInvitation = await invite(admin, secondFamily.id, parent, ["PARENT"]);
  await post(parent, "/invitations/accept")
    .set("Idempotency-Key", randomUUID())
    .send({ token: delivered.get(parent.email) })
    .expect(409);
  expect(
    await db.workspaceInvitation.findUnique({ where: { id: secondInvitation.id } }),
  ).toMatchObject({ status: "PENDING" });
  await get(parent, `/workspaces/${secondFamily.id}`).expect(404);
  await patch(admin, `/workspaces/${family.id}`).send({ name: "Renamed Family" }).expect(200);
  expect(
    data<{ roles: string[] }>(
      await get(parent, `/workspaces/${family.id}/members/${member.memberId}`).expect(200),
    ).roles,
  ).toEqual(["PARENT", "CAREGIVER"]);
});

it("serializes last-Admin demotion and preserves membership and role history", async () => {
  const a = await account(),
    b = await account();
  const family = await workspace(a);
  await invite(a, family.id, b, ["ADMIN", "CAREGIVER"]);
  const bMember = await accept(b);
  const results = await Promise.all([
    patch(a, `/workspaces/${family.id}/members/${family.memberId}`).send({ roles: ["CAREGIVER"] }),
    patch(b, `/workspaces/${family.id}/members/${bMember.memberId}`).send({ roles: ["CAREGIVER"] }),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(
    await db.workspaceMember.count({
      where: { workspaceId: family.id, status: "ACTIVE", roles: { some: { role: "ADMIN" } } },
    }),
  ).toBe(1);
  expect(
    await db.auditEvent.count({
      where: { workspaceId: family.id, action: "WORKSPACE_ROLES_UPDATED" },
    }),
  ).toBe(1);
});

it("keeps consent individual and revokes it when scopes or membership are lost", async () => {
  const admin = await account(),
    parent = await account(),
    caregiver = await account(),
    stranger = await account();
  const family = await workspace(admin);
  await invite(admin, family.id, parent, ["PARENT"]);
  const parentMember = await accept(parent);
  await invite(admin, family.id, caregiver, ["CAREGIVER"]);
  const caregiverMember = await accept(caregiver);
  const [profile] = data<{ id: string }[]>(
    await get(parent, `/workspaces/${family.id}/parents`).expect(200),
  );
  const path = `/parents/${profile.id}`;
  await get(admin, path).expect(403);
  await post(admin, path + "/access-requests")
    .send({ scopes: ["MANAGE"] })
    .expect(400);
  const access = data<{ id: string }>(
    await post(admin, path + "/access-requests")
      .send({ scopes: ["VIEW", "MANAGE"] })
      .expect(201),
  );
  await post(caregiver, `/access-requests/${access.id}/approve`)
    .send({ scopes: ["VIEW"] })
    .expect(404);
  await post(parent, `/access-requests/${access.id}/approve`)
    .send({ scopes: ["VIEW", "FOLLOWUP"] })
    .expect(400);
  const { grant } = data<{ grant: { id: string } }>(
    await post(parent, `/access-requests/${access.id}/approve`)
      .send({ scopes: ["VIEW"] })
      .expect(201),
  );
  expect(grant.id).toBeDefined();
  await get(admin, path).expect(200);
  await get(caregiver, path).expect(403);
  await get(stranger, path).expect(404);
  await post(parent, path + "/access-grants")
    .send({ memberId: caregiverMember.memberId, scopes: ["VIEW", "MANAGE"] })
    .expect(403);
  const caregiverGrant = data<{ id: string }>(
    await post(parent, path + "/access-grants")
      .send({
        memberId: caregiverMember.memberId,
        scopes: ["VIEW", "FOLLOWUP"],
      })
      .expect(201),
  );
  await patch(parent, path + "/access-grants/" + caregiverGrant.id)
    .send({ scopes: ["VIEW"] })
    .expect(200);
  await get(caregiver, path).expect(200);
  await remove(admin, `/workspaces/${family.id}/members/${caregiverMember.memberId}`).expect(200);
  await get(caregiver, path).expect(404);
  await remove(parent, path + "/access-grants/" + grant.id).expect(200);
  await get(admin, path).expect(403);
  const history = data<{ eventType: string }[]>(await get(parent, path + "/consent").expect(200));
  expect(history.map(({ eventType }) => eventType).sort()).toEqual([
    "GRANTED",
    "GRANTED",
    "MODIFIED",
    "REVOKED",
    "REVOKED",
  ]);
  await remove(parent, `/workspaces/${family.id}/members/${parentMember.memberId}`).expect(200);
  expect(await db.parentProfile.findUnique({ where: { id: profile.id } })).toMatchObject({
    status: "INACTIVE",
  });
  expect(await db.consentRecord.count({ where: { parentId: profile.id } })).toBe(5);
});

it("rejects expired or cancelled codes and allows a Parent to decline a request", async () => {
  const admin = await account(),
    parent = await account(),
    invited = await account();
  const family = await workspace(admin);
  const invitation = await invite(admin, family.id, invited, ["CAREGIVER"]);
  await db.workspaceInvitation.update({
    where: { id: invitation.id },
    data: { expiresAt: new Date(0) },
  });
  await post(invited, "/invitations/accept")
    .set("Idempotency-Key", randomUUID())
    .send({ token: delivered.get(invited.email) })
    .expect(410);
  const replacement = await invite(admin, family.id, invited, ["CAREGIVER"]);
  await post(admin, `/invitations/${replacement.id}/cancel`).expect(201);
  await post(invited, "/invitations/accept")
    .set("Idempotency-Key", randomUUID())
    .send({ token: delivered.get(invited.email) })
    .expect(410);
  await invite(admin, family.id, parent, ["PARENT"]);
  await accept(parent);
  const [roster] = data<{ id: string }[]>(
    await get(parent, `/workspaces/${family.id}/parents`).expect(200),
  );
  const req = data<{ id: string }>(
    await post(admin, `/parents/${roster.id}/access-requests`)
      .send({ scopes: ["VIEW"] })
      .expect(201),
  );
  await post(parent, `/access-requests/${req.id}/decline`).expect(201);
  expect(await db.profileAccessRequest.findUnique({ where: { id: req.id } })).toMatchObject({
    status: "DECLINED",
  });
  expect(await db.profileAccessGrant.count({ where: { parentId: roster.id } })).toBe(0);
  const cancelled = data<{ id: string }>(
    await post(admin, `/parents/${roster.id}/access-requests`)
      .send({ scopes: ["VIEW"] })
      .expect(201),
  );
  expect(data<{ id: string }[]>(await get(admin, "/access-requests").expect(200))).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: cancelled.id })]),
  );
  await post(parent, `/access-requests/${cancelled.id}/cancel`).expect(404);
  await post(admin, `/access-requests/${cancelled.id}/cancel`).expect(201);
  expect(await db.profileAccessRequest.findUnique({ where: { id: cancelled.id } })).toMatchObject({
    status: "CANCELLED",
  });
});

it("keeps workspace creation behind the global authentication and browser CSRF checks", async () => {
  await request(server).post("/api/v1/workspaces").send({ name: "Unauthenticated" }).expect(401);
  const browser = await account();
  const user = await db.user.findUniqueOrThrow({ where: { email: browser.email } });
  const token = generateSessionCredential("webSession");
  await db.session.create({
    data: {
      userId: user.id,
      platform: "WEB",
      lastSeenAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      tokenDigest: digestSessionCredential("webSession", token),
    },
  });
  const cookie = "carecircle_session_dev=" + token;
  await request(server)
    .post("/api/v1/workspaces")
    .set("Cookie", cookie)
    .send({ name: "No CSRF" })
    .expect(403);
  const proof = data<{ proof: string }>(
    await request(server)
      .get("/api/v1/auth/csrf")
      .set({ Cookie: cookie, "X-CSRF-Bootstrap": "session" })
      .expect(200),
  ).proof;
  const member = data<{ id: string }>(
    await request(server)
      .post("/api/v1/workspaces")
      .set({ Cookie: cookie, Origin: "http://localhost:5173", "X-CSRF-Proof": proof })
      .send({ name: "Authenticated" })
      .expect(201),
  );
  workspaces.push(member.id);
});

it("serializes Parent acceptance across workspaces without consuming the losing invitation", async () => {
  const admin = await account(),
    parent = await account();
  const a = await workspace(admin),
    b = await workspace(admin);
  const first = await invite(admin, a.id, parent, ["PARENT"]);
  const tokenA = delivered.get(parent.email);
  const second = await invite(admin, b.id, parent, ["PARENT"]);
  const tokenB = delivered.get(parent.email);
  const results = await Promise.all(
    [tokenA, tokenB].map((token) =>
      post(parent, "/invitations/accept").set("Idempotency-Key", randomUUID()).send({ token }),
    ),
  );
  expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
  const parentUser = await db.user.findUniqueOrThrow({ where: { email: parent.email } });
  expect(await db.parentProfile.count({ where: { userId: parentUser.id, status: "ACTIVE" } })).toBe(
    1,
  );
  expect(
    await db.workspaceMember.count({ where: { userId: parentUser.id, status: "ACTIVE" } }),
  ).toBe(1);
  expect(
    await db.workspaceInvitation.count({
      where: { id: { in: [first.id, second.id] }, status: "PENDING" },
    }),
  ).toBe(1);
});
