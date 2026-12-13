import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { PrismaService } from "../src/database/prisma.service";
import { RequestIdMiddleware } from "../src/common/middleware/request-id.middleware";
import { EMAIL_PROVIDER } from "../src/modules/email/email.types";
import type { EmailDeliveryResult, EmailProvider } from "../src/modules/email/email.types";
import {
  copyToArrayBufferBytes,
  createRateLimitDigest,
  deriveRateLimitKey,
} from "../src/modules/auth/otp/otp.crypto";
import {
  digestSessionCredential,
  generateSessionCredential,
} from "../src/modules/auth/sessions/session-credentials";
import { RefreshRateLimitService } from "../src/modules/auth/rate-limit/refresh-rate-limit.service";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";

const databaseUrl = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const origin = "http://localhost:5173";
const otpKey = Buffer.alloc(32, 0x63);
const csrfKey = Buffer.alloc(32, 0x29);
const rateKey = deriveRateLimitKey(otpKey);
const ip = "127.0.0.1";
const refreshIpDigest = copyToArrayBufferBytes(createRateLimitDigest(rateKey, "refresh-ip", ip));
const verificationIpDigest = copyToArrayBufferBytes(
  createRateLimitDigest(rateKey, "verification-ip", ip),
);
const emails: string[] = [];
const codes = new Map<string, string>();
let emailOutcome: EmailDeliveryResult = { outcome: "accepted", deliveryId: "fixture" };
const mockEmail: EmailProvider = {
  providerName: "mock",
  send(message) {
    codes.set(message.recipientEmail, message.text.match(/\b[0-9]{6}\b/)?.[0] ?? "");
    return Promise.resolve(emailOutcome);
  },
};

let app: INestApplication;
let server: Server;
let db: PrismaService;
let otherDb: PrismaService;
const originalEnv = { ...process.env };

function email(): string {
  const address = `auth-http-${randomUUID()}@example.test`;
  emails.push(address);
  return address;
}

function data<T>(response: { body: unknown }): T {
  return (response.body as { data: T }).data;
}

function firstCookie(headers: Record<string, unknown>): string {
  const value = headers["set-cookie"];
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== "string") throw new Error("Expected a Set-Cookie header.");
  return first;
}

function native() {
  return { "X-CareCircle-Transport": "android" };
}

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: origin,
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "test-placeholder",
    EMAIL_FROM_ADDRESS: "carecircle@example.test",
    RESEND_DEBUG: "false",
    AUTH_OTP_HMAC_KEY: otpKey.toString("base64url"),
    AUTH_CSRF_HMAC_KEY: csrfKey.toString("base64url"),
    TRUSTED_PROXY_IPS: "",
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
  otherDb = new PrismaService({
    nodeEnv: "test",
    databaseUrl,
    port: 3000,
    corsOrigins: [origin],
    emailProvider: "disabled",
    emailFromName: "CareCircle",
    emailTimeoutMs: 10000,
  });
});

afterAll(async () => {
  try {
    if (db) {
      const sessions = { user: { email: { in: emails } } };
      await db.deviceInstallation.deleteMany({ where: { session: sessions } });
      await db.sessionRefreshTokenHistory.deleteMany({ where: { session: sessions } });
      await db.session.deleteMany({ where: sessions });
      await db.user.deleteMany({ where: { email: { in: emails } } });
      await db.authChallenge.deleteMany({ where: { email: { in: emails } } });
      await db.otpVerificationEvent.deleteMany({ where: { clientIpDigest: verificationIpDigest } });
      await db.refreshRateLimitEvent.deleteMany({ where: { clientIpDigest: refreshIpDigest } });
    }
  } finally {
    await otherDb?.$disconnect();
    await app?.close();
    process.env = originalEnv;
  }
});

it("performs the web lifecycle with bound CSRF proofs and cookie-only credentials", async () => {
  const address = email();
  const agent = request.agent(server);
  const bootstrap = await agent
    .get("/api/v1/auth/csrf")
    .set("X-CSRF-Bootstrap", "preauth")
    .expect(200);
  const pre = data<{ proof: string }>(bootstrap).proof;
  const browser = { Origin: origin, "X-CSRF-Proof": pre };
  expect(bootstrap.headers["cache-control"]).toBe("no-store");
  await agent
    .post("/api/v1/auth/otp/request")
    .set("Origin", origin)
    .send({ email: address })
    .expect(403);
  await agent
    .post("/api/v1/auth/otp/request")
    .set("X-CSRF-Proof", pre)
    .send({ email: address })
    .expect(403);
  await agent
    .post("/api/v1/auth/otp/request")
    .set({ Origin: origin, "X-CSRF-Proof": pre + "x" })
    .send({ email: address })
    .expect(403);
  await agent
    .post("/api/v1/auth/otp/request")
    .set({ ...browser, Origin: "https://other.example.test" })
    .send({ email: address })
    .expect(403);
  const admitted = await agent
    .post("/api/v1/auth/otp/request")
    .set(browser)
    .send({ email: address })
    .expect(202);
  const challengeId = data<{ challengeId: string }>(admitted).challengeId;
  const verify = { email: address, challengeId, code: codes.get(address) };
  await agent
    .post("/api/v1/auth/otp/verify")
    .set({ ...native(), Origin: origin })
    .send({ ...verify, platform: "ANDROID" })
    .expect(403);
  await agent
    .post("/api/v1/auth/otp/verify")
    .set(browser)
    .send({ ...verify, platform: "ANDROID" })
    .expect(403);
  const loggedIn = await agent
    .post("/api/v1/auth/otp/verify")
    .set(browser)
    .send({ ...verify, platform: "WEB" })
    .expect(200);
  const webCookie = firstCookie(loggedIn.headers);
  expect(webCookie).toMatch(/^carecircle_session_dev=ccw1_.*HttpOnly.*SameSite=Lax/);
  expect(loggedIn.text).not.toContain("ccw1_");
  expect(loggedIn.text).not.toContain("tokenDigest");
  const me = await agent.get("/api/v1/me").expect(200);
  expect(data<{ user: { email: string } }>(me).user.email).toBe(address);
  await agent
    .patch("/api/v1/me")
    .set("Origin", origin)
    .send({ displayName: "No proof" })
    .expect(403);
  const sessionProof = data<{ proof: string }>(
    await agent.get("/api/v1/auth/csrf").set("X-CSRF-Bootstrap", "session").expect(200),
  ).proof;
  const mutation = { Origin: origin, "X-CSRF-Proof": sessionProof };
  await agent
    .patch("/api/v1/me")
    .set(mutation)
    .send({ displayName: " Alice ", email: "other@example.test" })
    .expect(400);
  await agent.patch("/api/v1/me").set(mutation).send({ displayName: " Alice " }).expect(200);
  const listing = await agent.get("/api/v1/auth/sessions?limit=1").expect(200);
  expect(data<{ current: boolean }[]>(listing)).toEqual([
    expect.objectContaining({ current: true, platform: "WEB" }),
  ]);
  const logout = await agent.post("/api/v1/auth/logout").set(mutation).expect(204);
  expect(firstCookie(logout.headers)).toContain("Expires=Thu, 01 Jan 1970");
  await request(server).get("/api/v1/me").set("Cookie", webCookie.split(";")[0]).expect(401);
});

async function androidLogin(address: string) {
  const admitted = await request(server)
    .post("/api/v1/auth/otp/request")
    .set(native())
    .send({ email: address })
    .expect(202);
  return data<{
    user: { id: string };
    sessionId: string;
    accessToken: string;
    refreshToken: string;
  }>(
    await request(server)
      .post("/api/v1/auth/otp/verify")
      .set(native())
      .send({
        email: address,
        challengeId: data<{ challengeId: string }>(admitted).challengeId,
        code: codes.get(address),
        platform: "ANDROID",
      })
      .expect(200)
      .expect((response) => {
        expect(response.headers["set-cookie"]).toBeUndefined();
      }),
  );
}

it("performs native login, rotation, own-session listing, and logout without browser authentication", async () => {
  const loggedIn = await androidLogin(email());
  const current = { ...native(), Authorization: `Bearer ${loggedIn.accessToken}` };
  await request(server).get("/api/v1/me").set(current).expect(200);
  await request(server)
    .get("/api/v1/me")
    .set({ ...current, Cookie: "unrelated=1" })
    .expect(403);
  await request(server)
    .get("/api/v1/me")
    .set({ Authorization: `Bearer ${loggedIn.refreshToken}`, ...native() })
    .expect(401);
  const oldExpiry = await db.session.findUniqueOrThrow({
    where: { id: loggedIn.sessionId },
    select: { expiresAt: true },
  });
  const refreshed = data<{
    accessToken: string;
    refreshToken: string;
    sessionId: string;
    expiresAt: string;
  }>(
    await request(server)
      .post("/api/v1/auth/refresh")
      .set(native())
      .send({ refreshToken: loggedIn.refreshToken })
      .expect(200),
  );
  expect(refreshed.sessionId).toBe(loggedIn.sessionId);
  expect(refreshed.expiresAt).toBe(oldExpiry.expiresAt.toISOString());
  await request(server).get("/api/v1/me").set(current).expect(401);
  const updated = { ...native(), Authorization: `Bearer ${refreshed.accessToken}` };
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 60_000);
  const foreignUser = await db.user.create({ data: { email: email(), emailVerifiedAt: now } });
  const fixture = (userId: string) =>
    db.session.create({
      data: {
        userId,
        platform: "WEB",
        expiresAt,
        lastSeenAt: now,
        tokenDigest: digestSessionCredential("webSession", generateSessionCredential("webSession")),
      },
    });
  const owned = await fixture(loggedIn.user.id);
  const foreign = await fixture(foreignUser.id);
  const firstPage = await request(server)
    .get("/api/v1/auth/sessions?limit=1")
    .set(updated)
    .expect(200);
  const { page } = firstPage.body as { page: { nextCursor: string; hasMore: boolean } };
  expect(page.hasMore).toBe(true);
  const next = await request(server)
    .get("/api/v1/auth/sessions")
    .query({ cursor: page.nextCursor })
    .set(updated)
    .expect(200);
  expect(
    [...data<{ id: string }[]>(firstPage), ...data<{ id: string }[]>(next)].map(({ id }) => id),
  ).toEqual(expect.arrayContaining([owned.id, loggedIn.sessionId]));
  expect(next.text).not.toContain(foreign.id);
  for (const target of [randomUUID(), foreign.id]) {
    await request(server).delete(`/api/v1/auth/sessions/${target}`).set(updated).expect(404);
  }
  await request(server).delete(`/api/v1/auth/sessions/${owned.id}`).set(updated).expect(204);
  expect(await db.session.findUnique({ where: { id: owned.id } })).toMatchObject({
    revokedAt: expect.any(Date),
  });
  await request(server).post("/api/v1/auth/logout").set(updated).expect(204);
  await request(server).get("/api/v1/me").set(updated).expect(401);
});

it("checks the current account and access deadline on every authenticated request", async () => {
  const signedIn = await androidLogin(email());
  const headers = { ...native(), Authorization: `Bearer ${signedIn.accessToken}` };
  await request(server).get("/api/v1/me").set(headers).expect(200);
  await db.user.update({ where: { id: signedIn.user.id }, data: { status: "DISABLED" } });
  await request(server).get("/api/v1/me").set(headers).expect(401);
  await db.user.update({ where: { id: signedIn.user.id }, data: { status: "ACTIVE" } });
  await db.session.update({
    where: { id: signedIn.sessionId },
    data: { accessExpiresAt: new Date(0) },
  });
  await request(server).get("/api/v1/me").set(headers).expect(401);
});

it("returns a generic receipt for definitive rejection and ignores untrusted forwarding headers", async () => {
  const address = email();
  emailOutcome = { outcome: "rejected", reason: "provider_rejected" };
  try {
    const receipt = await request(server)
      .post("/api/v1/auth/otp/request")
      .set({ ...native(), "X-Forwarded-For": "198.51.100.9" })
      .send({ email: address })
      .expect(202);
    expect(receipt.text).not.toMatch(/provider|rejected/);
    const challenge = await db.authChallenge.findUniqueOrThrow({
      where: { id: data<{ challengeId: string }>(receipt).challengeId },
    });
    expect(challenge.invalidatedAt).toBeInstanceOf(Date);
    expect(challenge.clientIpDigest).toEqual(
      copyToArrayBufferBytes(createRateLimitDigest(rateKey, "ip", ip)),
    );
    await request(server)
      .post("/api/v1/auth/otp/request")
      .set(native())
      .send({ email: address })
      .expect(429)
      .expect("Retry-After", /^\d+$/);
  } finally {
    emailOutcome = { outcome: "accepted", deliveryId: "fixture" };
  }
});

it("shares a rolling refresh limit across independent instances and retains admission on failed refresh", async () => {
  await db.refreshRateLimitEvent.deleteMany({ where: { clientIpDigest: refreshIpDigest } });
  await db.$executeRaw`
    INSERT INTO "refresh_rate_limit_events" ("id", "client_ip_digest", "admitted_at")
    SELECT gen_random_uuid(), ${refreshIpDigest}, statement_timestamp() - interval '1 second'
    FROM generate_series(1, 59)
  `;
  const second = new RefreshRateLimitService(
    otherDb,
    new ConfigService({ authOtpHmacKey: otpKey }),
  );
  const results = await Promise.allSettled([
    app.get(RefreshRateLimitService).admit(ip),
    second.admit("::ffff:127.0.0.1"),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(await db.refreshRateLimitEvent.count({ where: { clientIpDigest: refreshIpDigest } })).toBe(
    60,
  );
  const refreshToken = generateSessionCredential("androidRefresh");
  await request(server)
    .post("/api/v1/auth/refresh")
    .set({ ...native(), "X-Forwarded-For": "198.51.100.19" })
    .send({ refreshToken })
    .expect(429)
    .expect("Retry-After", /^\d+$/);
  await db.$executeRaw`
    UPDATE "refresh_rate_limit_events" SET "admitted_at" = statement_timestamp() - interval '15 minutes'
    WHERE "client_ip_digest" = ${refreshIpDigest}
  `;
  await request(server)
    .post("/api/v1/auth/refresh")
    .set(native())
    .send({ refreshToken })
    .expect(401);
  expect(await db.refreshRateLimitEvent.count({ where: { clientIpDigest: refreshIpDigest } })).toBe(
    61,
  );
});
