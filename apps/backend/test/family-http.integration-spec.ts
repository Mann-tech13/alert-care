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
import {
  copyToArrayBufferBytes,
  createRateLimitDigest,
  deriveRateLimitKey,
} from "../src/modules/auth/otp/otp.crypto";
import type { EmailProvider } from "../src/modules/email/email.types";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";
import { NotificationWorker } from "../src/modules/notifications/notification-worker";
import {
  PUSH_PROVIDER,
  type PushMessage,
  type PushOutcome,
} from "../src/modules/notifications/push-provider";

const databaseUrl = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const oldEnvironment = { ...process.env };
const accounts: string[] = [];
const workspaces: string[] = [];
const delivered = new Map<string, string>();
const otpCodes = new Map<string, string>();
const otpKey = Buffer.alloc(32, 0x71);
const mockEmail: EmailProvider = {
  providerName: "mock",
  send(message) {
    const invitation = message.text.match(/cci1_[A-Za-z0-9_-]{43}/)?.[0];
    const otp = message.text.match(/\b[0-9]{6}\b/)?.[0];
    if (invitation) delivered.set(message.recipientEmail, invitation);
    else if (otp) otpCodes.set(message.recipientEmail, otp);
    return Promise.resolve({ outcome: "accepted", deliveryId: "fixture" });
  },
};
let app: INestApplication;
let server: Server;
let db: PrismaService;
const pushes: PushMessage[] = [];
let pushOutcome: PushOutcome = { status: "PROVIDER_ACCEPTED", messageId: "fixture" };
let duringSend: (() => Promise<void>) | undefined;
const mockPush = {
  async send(message: PushMessage) {
    pushes.push(message);
    await duringSend?.();
    return pushOutcome;
  },
};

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
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "test-placeholder",
    EMAIL_FROM_ADDRESS: "carecircle@example.test",
    AUTH_OTP_HMAC_KEY: otpKey.toString("base64url"),
    TRUSTED_PROXY_IPS: "",
    AUTH_CSRF_HMAC_KEY: Buffer.alloc(32, 0x72).toString("base64url"),
    FCM_TOKEN_ENCRYPTION_KEY: "91".repeat(32),
    FCM_TOKEN_HMAC_KEY: "92".repeat(32),
  });
  const { AppModule } = await import("../src/app.module");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EMAIL_PROVIDER)
    .useValue(mockEmail)
    .overrideProvider(PUSH_PROVIDER)
    .useValue(mockPush)
    .compile();
  app = module.createNestApplication({ logger: false });
  const requestIds = app.get(RequestIdMiddleware);
  app.use(requestIds.use.bind(requestIds));
  app.setGlobalPrefix("api/v1");
  await app.init();
  server = app.getHttpServer() as Server;
  db = app.get(PrismaService);
});

it("runs the medication, reminder, response, and consent workflow", async () => {
  const admin = await otpAccount(),
    parent = await otpAccount(),
    caregiver = await otpAccount(),
    outsider = await account();
  const family = await workspace(admin);
  await invite(admin, family.id, parent, ["PARENT", "ADMIN"]);
  const parentMember = await accept(parent);
  await invite(admin, family.id, caregiver, ["CAREGIVER"]);
  const recipient = await accept(caregiver);
  const [profile] = data<{ id: string }[]>(
    await get(parent, `/workspaces/${family.id}/parents`).expect(200),
  );
  const path = `/parents/${profile.id}`;
  const config = {
    localTimes: ["03:30"],
    recurrence: { type: "DAILY" },
    startDate: "2020-01-01",
    timezone: "Asia/Kolkata",
    mode: "FAMILY_FOLLOWUP",
    repeatEnabled: true,
    followupMemberIds: [recipient.memberId],
  };
  const body = {
    name: "Sensitive medication",
    doseInstructions: "Sensitive instructions",
    schedules: [config],
  };
  const key = randomUUID();
  const create = (actor: Actor) =>
    post(actor, path + "/medications")
      .set("Idempotency-Key", key)
      .send(body);
  await create(parent).expect(403);
  await create(outsider).expect(404);
  await create(admin).expect(403);
  expect(await db.medication.count({ where: { parentId: profile.id } })).toBe(0);
  const access = data<{ id: string }>(
    await post(admin, path + "/access-requests")
      .send({ scopes: ["VIEW", "MANAGE"] })
      .expect(201),
  );
  await post(parent, `/access-requests/${access.id}/approve`)
    .send({ scopes: ["VIEW", "MANAGE"] })
    .expect(201);
  await create(admin).expect(403);
  const grant = data<{ id: string }>(
    await post(parent, path + "/access-grants")
      .send({ memberId: recipient.memberId, scopes: ["VIEW", "FOLLOWUP"] })
      .expect(201),
  );
  const [first, replay] = await Promise.all([create(admin).expect(201), create(admin).expect(201)]);
  const med = data<{ id: string; schedules: { id: string; repeatMinutes: number }[] }>(first);
  expect(data<typeof med>(replay).id).toBe(med.id);
  expect(med.schedules[0].repeatMinutes).toBe(10);
  const scheduleId = med.schedules[0].id;
  const list = () =>
    db.doseOccurrence.findMany({
      where: { scheduleId, status: "SCHEDULED", scheduledAtUtc: { gt: new Date() } },
      orderBy: { scheduledAtUtc: "asc" },
    });
  const doses = await list();
  expect([13, 14]).toContain(doses.length);
  expect(
    doses.every(
      (dose) =>
        dose.scheduledAtUtc.getUTCHours() === 22 && dose.scheduledAtUtc.getUTCMinutes() === 0,
    ),
  ).toBe(true);
  expect(await db.backgroundJob.count({ where: { workspaceId: family.id } })).toBe(
    doses.length * 3,
  );
  await get(outsider, `/medications/${med.id}`).expect(404);
  const register = (actor: Actor, installationKey: string, fcmToken: string) =>
    post(actor, "/devices").send({
      installationKey,
      platform: "ANDROID",
      permissionStatus: "GRANTED",
      fcmToken,
    });
  const installationKey = randomUUID(),
    fcmToken = "fixture-" + randomUUID();
  const device = data<{ id: string }>(
    await register(parent, installationKey, fcmToken).expect(200),
  );
  await register(outsider, installationKey, "owned-by-another").expect(409);
  await register(parent, randomUUID(), "fixture-" + randomUUID()).expect(200);
  await register(caregiver, randomUUID(), "fixture-" + randomUUID()).expect(200);
  const stored = await db.deviceInstallation.findUniqueOrThrow({ where: { id: device.id } });
  expect(Buffer.from(stored.fcmTokenCiphertext!).includes(Buffer.from(fcmToken))).toBe(false);
  expect(stored.fcmTokenHmac).toHaveLength(32);
  expect(JSON.stringify((await get(parent, "/devices").expect(200)).body)).not.toContain(
    "fcmToken",
  );
  await patch(parent, "/me/notification-preferences")
    .send({ soundEnabled: false, vibrationEnabled: true })
    .expect(200);
  const worker = app.get(NotificationWorker);
  await worker.extendHorizon();
  expect(await list()).toHaveLength(doses.length);

  const moveDose = (id: string, at: Date) =>
    db.doseOccurrence.update({
      where: { id },
      data: {
        scheduledAtUtc: at,
        confirmationDeadline: new Date(at.getTime() + 30 * 60_000),
      },
    });
  async function due(id: string, kind: "INITIAL" | "FAMILY_FOLLOWUP", expired = false) {
    const at = new Date(Date.now() - (expired ? 61 * 60_000 : 1_000));
    const alert = await db.alertIntent.findFirstOrThrow({ where: { subjectId: id, kind } });
    await db.alertIntent.update({
      where: { id: alert.id },
      data: { dueAt: at, expiresAt: new Date(at.getTime() + 60 * 60_000) },
    });
    await db.backgroundJob.update({ where: { alertIntentId: alert.id }, data: { dueAt: at } });
    return alert.id;
  }

  await moveDose(doses[0].id, new Date(Date.now() - 60_000));
  const initial = await due(doses[0].id, "INITIAL");
  expect((await Promise.all([worker.runOnce(), worker.runOnce()])).filter(Boolean)).toHaveLength(1);
  expect(pushes).toHaveLength(2);
  expect(
    pushes.every(
      (message) => message.alertId === initial && !message.soundEnabled && message.vibrationEnabled,
    ),
  ).toBe(true);
  expect(JSON.stringify(pushes)).not.toContain("Sensitive");
  expect((await db.alertIntent.findUniqueOrThrow({ where: { id: initial } })).status).toBe("SENT");
  const responsePath = `/doses/${doses[0].id}/responses`;
  const respond = (
    actor: Actor,
    action: string,
    expectedVersion: number,
    idempotencyKey = randomUUID(),
  ) =>
    post(actor, responsePath)
      .set("Idempotency-Key", idempotencyKey)
      .send({ action, expectedVersion });
  await respond(admin, "SKIPPED", 1).expect(403);
  const responseKey = randomUUID();
  const skipped = data<{ version: number; eventId: string }>(
    await respond(parent, "SKIPPED", 1, responseKey).expect(200),
  );
  expect(
    data<typeof skipped>(await respond(parent, "SKIPPED", 1, responseKey).expect(200)),
  ).toEqual(skipped);
  expect(data<typeof skipped>(await respond(parent, "SKIPPED", 1).expect(200))).toEqual(skipped);
  await respond(parent, "TAKEN", 1).expect(409);
  await respond(parent, "TAKEN", skipped.version).expect(200);
  await moveDose(doses[5].id, new Date(Date.now() - 180_000));
  await post(parent, `/doses/${doses[5].id}/responses`)
    .set("Idempotency-Key", randomUUID())
    .send({ action: "TAKEN", expectedVersion: 1 })
    .expect(200);
  expect(
    await db.alertIntent.count({
      where: {
        subjectId: doses[5].id,
        kind: "FAMILY_FOLLOWUP",
        status: "CANCELLED",
      },
    }),
  ).toBe(1);
  expect(await db.doseResponseEvent.count({ where: { occurrenceId: doses[0].id } })).toBe(2);
  expect(
    await db.alertIntent.count({
      where: {
        subjectId: doses[0].id,
        kind: { in: ["REPEAT", "FAMILY_FOLLOWUP"] },
        status: "CANCELLED",
      },
    }),
  ).toBe(2);
  await get(caregiver, `/doses/${doses[0].id}`).expect(200);
  await get(caregiver, `/workspaces/${family.id}/dashboard`).expect(200);
  await get(outsider, `/workspaces/${family.id}/dashboard`).expect(404);
  await patch(parent, `/me/notifications/${initial}/read`).expect(200);
  await patch(caregiver, `/me/notifications/${initial}/read`).expect(404);
  await moveDose(doses[0].id, new Date(Date.now() - 7 * 24 * 60 * 60_000 - 1000));
  await respond(parent, "SKIPPED", 3).expect(422);

  await moveDose(doses[1].id, new Date(Date.now() - 31 * 60_000));
  const follow = await due(doses[1].id, "FAMILY_FOLLOWUP");
  await db.backgroundJob.update({
    where: { alertIntentId: follow },
    data: {
      state: "PROCESSING",
      claimToken: randomUUID(),
      leaseUntil: new Date(Date.now() - 1000),
    },
  });
  pushOutcome = { status: "UNKNOWN", code: "AMBIGUOUS" };
  expect(await worker.runOnce()).toBe(true);
  expect((await db.alertIntent.findUniqueOrThrow({ where: { id: follow } })).status).toBe(
    "RETRY_PENDING",
  );
  const retry = () =>
    db.backgroundJob.update({
      where: { alertIntentId: follow },
      data: { dueAt: new Date(Date.now() - 1000) },
    });
  await retry();
  expect(await worker.runOnce()).toBe(true);
  await retry();
  pushOutcome = { status: "PROVIDER_ACCEPTED", messageId: "fixture" };
  expect(await worker.runOnce()).toBe(true);
  expect(await db.notificationAttempt.count({ where: { alertIntentId: follow } })).toBe(3);
  expect((await db.alertIntent.findUniqueOrThrow({ where: { id: follow } })).status).toBe("SENT");
  const expired = await due(doses[2].id, "INITIAL", true);
  expect(await worker.runOnce()).toBe(true);
  expect((await db.alertIntent.findUniqueOrThrow({ where: { id: expired } })).status).toBe(
    "EXPIRED",
  );
  const suppressed = await due(doses[3].id, "FAMILY_FOLLOWUP");
  await remove(parent, path + "/access-grants/" + grant.id).expect(200);
  expect((await db.alertIntent.findUniqueOrThrow({ where: { id: suppressed } })).status).toBe(
    "CANCELLED",
  );
  expect(await db.scheduleFollowupRecipient.count({ where: { scheduleId } })).toBe(0);
  expect(
    data<{ requiresFollowupRecipients: boolean }>(
      await get(admin, `/schedules/${scheduleId}`).expect(200),
    ).requiresFollowupRecipients,
  ).toBe(true);
  await get(caregiver, `/doses/${doses[0].id}`).expect(403);

  await moveDose(doses[4].id, new Date(Date.now() - 120_000));
  const fenced = await due(doses[4].id, "INITIAL");
  duringSend = async () => {
    duringSend = undefined;
    await db.backgroundJob.update({
      where: { alertIntentId: fenced },
      data: { leaseUntil: new Date(Date.now() - 1_000) },
    });
  };
  expect(await worker.runOnce()).toBe(true);
  expect(
    await db.notificationAttempt.count({ where: { alertIntentId: fenced, status: "CREATED" } }),
  ).toBe(1);
  pushOutcome = { status: "FAILED", code: "PERMANENT" };
  expect(await worker.runOnce()).toBe(true);
  expect(
    await db.notificationAttempt.count({ where: { alertIntentId: fenced, status: "UNKNOWN" } }),
  ).toBe(1);
  expect(
    await db.notificationAttempt.count({
      where: { alertIntentId: fenced, errorCode: "PERMANENT" },
    }),
  ).toBe(2);
  expect((await db.alertIntent.findUniqueOrThrow({ where: { id: fenced } })).status).toBe("FAILED");
  expect(await worker.runOnce()).toBe(false);
  pushOutcome = { status: "PROVIDER_ACCEPTED", messageId: "fixture" };

  await patch(admin, `/medications/${med.id}`)
    .send({ expectedVersion: 1, name: "Updated medication" })
    .expect(200);
  expect(
    (await list()).every(
      (dose) => (dose.medicationSnapshot as { name: string }).name === "Updated medication",
    ),
  ).toBe(true);
  expect(
    (await db.doseOccurrence.findUniqueOrThrow({ where: { id: doses[0].id } })).medicationSnapshot,
  ).toMatchObject({ name: "Sensitive medication" });

  const schedulePath = `/schedules/${scheduleId}`;
  await post(admin, schedulePath + "/pause")
    .send({ expectedVersion: 1 })
    .expect(200);
  expect(await list()).toHaveLength(0);
  await patch(admin, schedulePath)
    .send({
      expectedVersion: 2,
      mode: "GENTLE",
      recurrence: { type: "WEEKLY", daysOfWeek: [1, 3, 5] },
      startDate: "2020-01-01",
      localTimes: ["09:00"],
    })
    .expect(200);
  await post(admin, schedulePath + "/resume")
    .send({ expectedVersion: 3 })
    .expect(200);
  expect([5, 6]).toContain((await list()).length);
  expect(
    await db.alertIntent.count({
      where: {
        occurrence: { scheduleId },
        kind: { not: "INITIAL" },
        status: { notIn: ["CANCELLED", "SENT", "FAILED", "EXPIRED"] },
      },
    }),
  ).toBe(0);
  const confirmation = data<{ id: string }>(
    await post(admin, `/medications/${med.id}/schedules`)
      .set("Idempotency-Key", randomUUID())
      .send({
        ...config,
        mode: "CONFIRMATION_REQUESTED",
        followupMemberIds: [],
      })
      .expect(201),
  );
  expect(
    await db.alertIntent.count({
      where: { occurrence: { scheduleId: confirmation.id }, kind: "REPEAT" },
    }),
  ).toBe(doses.length);
  expect(
    await db.alertIntent.count({
      where: { occurrence: { scheduleId: confirmation.id }, kind: "FAMILY_FOLLOWUP" },
    }),
  ).toBe(0);
  await post(admin, `/schedules/${confirmation.id}/archive`)
    .send({ expectedVersion: 1 })
    .expect(200);
  await post(admin, `/schedules/${confirmation.id}/resume`)
    .send({ expectedVersion: 2 })
    .expect(400);
  expect(
    await db.doseOccurrence.count({ where: { scheduleId: confirmation.id, status: "SCHEDULED" } }),
  ).toBe(0);
  await post(parent, "/auth/logout").expect(204);
  await register(parent, installationKey, fcmToken).expect(401);
  expect((await db.deviceInstallation.findUniqueOrThrow({ where: { id: device.id } })).status).toBe(
    "INACTIVE",
  );
  expect(
    await db.deviceInstallation.findUniqueOrThrow({
      where: { id: device.id },
      select: { fcmTokenCiphertext: true, fcmTokenHmac: true },
    }),
  ).toEqual({ fcmTokenCiphertext: null, fcmTokenHmac: null });
  const previousAttempts = await db.notificationAttempt.count({
    where: { installationId: device.id, recipientUserId: stored.userId },
  });
  expect(
    data<{ id: string }>(await register(outsider, installationKey, fcmToken).expect(200)).id,
  ).toBe(device.id);
  expect(
    await db.notificationAttempt.count({
      where: { installationId: device.id, recipientUserId: stored.userId },
    }),
  ).toBe(previousAttempts);
  await remove(admin, `/workspaces/${family.id}/members/${parentMember.memberId}`).expect(200);
  expect(await list()).toHaveLength(0);
  expect(await db.doseResponseEvent.count({ where: { occurrenceId: doses[0].id } })).toBe(2);
}, 45_000);

afterAll(async () => {
  try {
    if (!db) return;
    const workspaceId = { in: workspaces };
    const userId = { in: accounts };
    await db.backgroundJob.deleteMany({ where: { workspaceId } });
    await db.notificationAttempt.deleteMany({ where: { workspaceId } });
    await db.alertIntent.deleteMany({ where: { workspaceId } });
    await db.doseResponseEvent.deleteMany({ where: { workspaceId } });
    await db.doseOccurrence.deleteMany({ where: { workspaceId } });
    await db.scheduleFollowupRecipient.deleteMany({ where: { workspaceId } });
    await db.medicationScheduleTime.deleteMany({ where: { workspaceId } });
    await db.medicationSchedule.deleteMany({ where: { workspaceId } });
    await db.medication.deleteMany({ where: { workspaceId } });
    await db.deviceInstallation.deleteMany({ where: { userId } });
    await db.notificationPreference.deleteMany({ where: { userId } });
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
    await db.authChallenge.deleteMany({ where: { email: { in: [...otpCodes.keys()] } } });
    await db.otpVerificationEvent.deleteMany({
      where: {
        clientIpDigest: copyToArrayBufferBytes(
          createRateLimitDigest(deriveRateLimitKey(otpKey), "verification-ip", "127.0.0.1"),
        ),
      },
    });
  } finally {
    await app?.close();
    process.env = oldEnvironment;
  }
});

async function otpAccount(): Promise<Actor> {
  const email = `family-otp-${randomUUID()}@example.test`;
  const headers: Record<string, string> = { "X-CareCircle-Transport": "android" };
  const { challengeId } = data<{ challengeId: string }>(
    await post({ email, headers }, "/auth/otp/request").send({ email }).expect(202),
  );
  const { accessToken } = data<{ accessToken: string }>(
    await post({ email, headers }, "/auth/otp/verify")
      .send({ email, challengeId, code: otpCodes.get(email), platform: "ANDROID" })
      .expect(200),
  );
  const row = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  accounts.push(row.id);
  return { email, headers: { ...headers, Authorization: `Bearer ${accessToken}` } };
}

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

it("returns effective medication capability and only currently eligible follow-up recipients", async () => {
  const [admin, parent, caregiver, viewer, outsider] = await Promise.all(
    Array.from({ length: 5 }, () => account()),
  );
  const family = await workspace(admin);
  const other = await workspace(outsider);
  await invite(admin, family.id, parent, ["PARENT", "ADMIN"]);
  const parentMember = await accept(parent);
  await invite(admin, family.id, caregiver, ["CAREGIVER"]);
  const caregiverMember = await accept(caregiver);
  await invite(admin, family.id, viewer, ["ADMIN"]);
  const viewerMember = await accept(viewer);
  const [profile] = data<{ id: string }[]>(
    await get(parent, `/workspaces/${family.id}/parents`).expect(200),
  );
  const path = `/parents/${profile.id}`;
  const recipients = path + "/follow-up-recipients";
  const grant = (memberId: string, scopes: string[]) =>
    post(parent, path + "/access-grants").send({ memberId, scopes });
  const capability = async (actor: Actor, expected: boolean) =>
    expect(data(await get(actor, path).expect(200))).toMatchObject({
      canManageMedications: expected,
    });
  await capability(parent, false);
  await get(parent, recipients).expect(403);
  await get(outsider, path).expect(404);
  await get(outsider, recipients).expect(404);
  await grant(other.memberId, ["VIEW", "FOLLOWUP"]).expect(404);
  await get(admin, path).expect(403);
  const adminGrant = data<{ id: string }>(
    await grant(family.memberId, ["VIEW", "MANAGE"]).expect(201),
  );
  await capability(admin, true);
  expect(data(await get(admin, recipients).expect(200))).toEqual([]);
  await get(admin, path + "/access-grants").expect(404);
  await get(admin, recipients + "?limit=0").expect(400);
  await get(admin, recipients + "?cursor=invalid").expect(400);
  await grant(viewerMember.memberId, ["VIEW", "FOLLOWUP"]).expect(201);
  await capability(viewer, false);
  await get(viewer, recipients).expect(403);
  await grant(caregiverMember.memberId, ["FOLLOWUP"]).expect(400);
  const caregiverGrant = data<{ id: string }>(
    await grant(caregiverMember.memberId, ["VIEW", "FOLLOWUP"]).expect(201),
  );
  await capability(caregiver, false);
  await get(caregiver, recipients).expect(403);
  const first = await get(admin, recipients + "?limit=1").expect(200);
  const nextCursor = (first.body as { page: { nextCursor: string } }).page.nextCursor;
  const second = await get(admin, recipients + "?limit=1&cursor=" + nextCursor).expect(200);
  expect([...data<object[]>(first), ...data<object[]>(second)]).toEqual([
    { memberId: viewerMember.memberId, displayName: "Test Family Member" },
    { memberId: caregiverMember.memberId, displayName: "Test Family Member" },
  ]);
  expect(data(await get(admin, recipients + "?limit=1").expect(200))).toEqual(data(first));
  await patch(parent, path + "/access-grants/" + caregiverGrant.id)
    .send({ scopes: ["VIEW"] })
    .expect(200);
  await post(admin, path + "/medications")
    .set("Idempotency-Key", randomUUID())
    .send({
      name: "Selection snapshot test",
      doseInstructions: "Fixture",
      schedules: [
        {
          startDate: "2020-01-01",
          localTimes: ["09:00"],
          recurrence: { type: "DAILY" },
          mode: "FAMILY_FOLLOWUP",
          followupMemberIds: [caregiverMember.memberId],
        },
      ],
    })
    .expect(403);
  await patch(parent, `/workspaces/${family.id}/members/${viewerMember.memberId}`)
    .send({ roles: ["CAREGIVER"] })
    .expect(200);
  await remove(admin, `/workspaces/${family.id}/members/${viewerMember.memberId}`).expect(200);
  expect(data(await get(admin, recipients).expect(200))).toEqual([]);
  await patch(parent, path + "/access-grants/" + adminGrant.id)
    .send({ scopes: ["VIEW"] })
    .expect(200);
  await capability(admin, false);
  await patch(parent, path + "/access-grants/" + adminGrant.id)
    .send({ scopes: ["VIEW", "MANAGE"] })
    .expect(200);
  await patch(parent, `/workspaces/${family.id}/members/${family.memberId}`)
    .send({ roles: ["CAREGIVER"] })
    .expect(200);
  await capability(admin, false);
  await remove(parent, path + "/access-grants/" + adminGrant.id).expect(200);
  await get(admin, path).expect(403);
  await patch(parent, `/workspaces/${family.id}/members/${parentMember.memberId}`)
    .send({ roles: ["ADMIN"] })
    .expect(200);
  await get(parent, path).expect(404);
});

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
