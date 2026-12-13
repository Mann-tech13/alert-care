import { randomBytes, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { RequestContextStore } from "../src/common/context/request-context";
import { StructuredLogger } from "../src/common/logging/structured-logger";
import { PrismaService } from "../src/database/prisma.service";
import {
  advisoryLockId,
  copyToArrayBufferBytes,
  createOtpDigest,
  createRateLimitDigest,
  deriveRateLimitKey,
} from "../src/modules/auth/otp/otp.crypto";
import { OtpVerificationService } from "../src/modules/auth/otp/otp-verification.service";
import { requireVerifiedUser } from "../src/modules/auth/otp/otp-verification.types";
import { OtpService } from "../src/modules/auth/otp/otp.service";
import { OtpDeliveryUnavailableError } from "../src/modules/auth/otp/otp.types";
import { digestSessionCredential } from "../src/modules/auth/sessions/session-credentials";
import { SessionIssuanceService } from "../src/modules/auth/sessions/session-issuance.service";
import { EmailService } from "../src/modules/email/email.service";
import type { EmailDeliveryResult } from "../src/modules/email/email.types";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";

const otpKey = Buffer.alloc(32, 36);
const rateKey = deriveRateLimitKey(otpKey);
const config = {
  nodeEnv: "test" as const,
  port: 3000,
  databaseUrl: assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL),
  corsOrigins: [],
  emailProvider: "disabled" as const,
  emailFromName: "CareCircle",
  emailTimeoutMs: 10000,
};
const first = new PrismaService(config);
const second = new PrismaService(config);
const logger = new StructuredLogger();
const context = new RequestContextStore();
const authConfig = new ConfigService({ authOtpHmacKey: otpKey });
const services = [first, second].map(
  (client) => new OtpVerificationService(client, logger, context, authConfig),
);
const code = "012345";

describe("atomic OTP verification", () => {
  let email: string;
  let ip: string;
  let digest: Uint8Array<ArrayBuffer>;
  let ids: string[];

  beforeEach(() => {
    email = `${randomUUID()}+otp@example.test`;
    const ipSuffix = randomBytes(4);
    ip = `2001:db8:${ipSuffix.readUInt16BE(0).toString(16)}:${ipSuffix.readUInt16BE(2).toString(16)}::1`;
    digest = copyToArrayBufferBytes(createRateLimitDigest(rateKey, "verification-ip", ip));
    ids = [];
  });

  afterEach(async () => {
    await first.authChallenge.deleteMany({ where: { id: { in: ids } } });
    await first.session.deleteMany({ where: { user: { email } } });
    await first.user.deleteMany({ where: { email } });
    await first.otpVerificationEvent.deleteMany({ where: { clientIpDigest: digest } });
  });

  afterAll(async () => {
    await Promise.all([first.$disconnect(), second.$disconnect()]);
  });

  async function challenge(
    state: {
      expiresAt?: Date;
      invalidatedAt?: Date;
      consumedAt?: Date;
      attemptCount?: number;
      codeDigest?: string;
    } = {},
  ) {
    const id = randomUUID();
    ids.push(id);
    return first.authChallenge.create({
      data: {
        id,
        email,
        codeDigest: createOtpDigest({
          key: otpKey,
          challengeId: id,
          normalizedEmail: email,
          otpCode: code,
        }),
        expiresAt: new Date(Date.now() + 300_000),
        clientIpDigest: copyToArrayBufferBytes(createRateLimitDigest(rateKey, "ip", ip)),
        ...state,
      },
    });
  }

  async function verify(id: string, supplied = code, clientIndex = 0, suppliedEmail = email) {
    const service = services[clientIndex];
    const client = clientIndex === 0 ? first : second;
    const admitted = await service.admit(
      { email: suppliedEmail, challengeId: id, code: supplied },
      ip,
    );
    return client.$transaction((tx) => service.verifyInTransaction(tx, admitted));
  }

  it("issues one session per OTP under concurrent login and preserves independent sessions", async () => {
    const webIssuer = new SessionIssuanceService(first, services[0], logger, context);
    const androidIssuer = new SessionIssuanceService(second, services[1], logger, context);
    const webChallenge = await challenge();
    const input = { email, challengeId: webChallenge.id, code };
    const outcomes = await Promise.allSettled([
      webIssuer.issueFromOtp({ ...input, platform: "WEB" }, ip),
      androidIssuer.issueFromOtp({ ...input, platform: "WEB" }, ip),
    ]);
    const issued = outcomes.flatMap((outcome) =>
      outcome.status === "fulfilled" ? [outcome.value] : [],
    );
    expect(issued).toHaveLength(1);
    const web = issued[0];
    if (web.platform !== "WEB") throw new Error("Expected web issuance");
    const webRow = await first.session.findUniqueOrThrow({ where: { id: web.sessionId } });
    expect(webRow).toMatchObject({
      tokenDigest: digestSessionCredential("webSession", web.sessionToken),
      refreshTokenDigest: null,
      accessExpiresAt: null,
      revokedAt: null,
    });
    expect(webRow.expiresAt.getTime() - webRow.createdAt.getTime()).toBe(2_592_000_000);

    const androidChallenge = await challenge();
    const android = await androidIssuer.issueFromOtp(
      { email, challengeId: androidChallenge.id, code, platform: "ANDROID" },
      ip,
    );
    if (android.platform !== "ANDROID") throw new Error("Expected Android issuance");
    expect(android.user.id).toBe(web.user.id);
    expect(android.sessionId).not.toBe(web.sessionId);
    const androidRow = await first.session.findUniqueOrThrow({ where: { id: android.sessionId } });
    expect(androidRow).toMatchObject({
      tokenDigest: digestSessionCredential("androidAccess", android.accessToken),
      refreshTokenDigest: digestSessionCredential("androidRefresh", android.refreshToken),
      accessExpiresAt: android.accessExpiresAt,
      expiresAt: android.expiresAt,
      revokedAt: null,
    });
    expect(android.accessExpiresAt.getTime() - androidRow.createdAt.getTime()).toBe(900_000);
    expect(android.expiresAt.getTime() - androidRow.createdAt.getTime()).toBe(2_592_000_000);
    expect(await first.session.findUnique({ where: { id: web.sessionId } })).toEqual(webRow);
    const originalUser = await first.user.findUniqueOrThrow({ where: { id: web.user.id } });
    const extraWeb = await challenge();
    const extraAndroid = await challenge();
    const additional = await Promise.all([
      webIssuer.issueFromOtp({ email, challengeId: extraWeb.id, code, platform: "WEB" }, ip),
      androidIssuer.issueFromOtp(
        { email, challengeId: extraAndroid.id, code, platform: "ANDROID" },
        ip,
      ),
    ]);
    expect(additional.map((result) => result.user)).toEqual([web.user, web.user]);
    const sessions = await first.session.findMany({ where: { userId: web.user.id } });
    expect(sessions).toHaveLength(4);
    expect(sessions.filter((row) => row.platform === "WEB")).toHaveLength(2);
    expect(sessions.filter((row) => row.platform === "ANDROID")).toHaveLength(2);
    expect(new Set(sessions.map((row) => row.tokenDigest)).size).toBe(4);
    expect(sessions.every((row) => row.revokedAt === null)).toBe(true);
    expect(await first.user.findUnique({ where: { id: web.user.id } })).toEqual(originalUser);
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(5);
  });

  it.each([false, true])(
    "rolls back the login when session insertion fails (existing user: %s)",
    async (existing) => {
      const user = existing ? await first.user.create({ data: { email } }) : null;
      const row = await challenge();
      const failing = first.$extends({
        query: {
          session: {
            create({ args, query }) {
              // Force the database digest check to reject the insert inside the login transaction.
              return query({ ...args, data: { ...args.data, tokenDigest: "invalid" } });
            },
          },
        },
      });
      const issuer = new SessionIssuanceService(
        failing as unknown as PrismaService,
        services[0],
        logger,
        context,
      );
      await expect(
        issuer.issueFromOtp({ email, challengeId: row.id, code, platform: "WEB" }, ip),
      ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
      expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
      expect(await first.user.findUnique({ where: { email } })).toEqual(user);
      expect(await first.session.count({ where: { user: { email } } })).toBe(0);
      expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(1);
      const retry = new SessionIssuanceService(first, services[0], logger, context);
      await expect(
        retry.issueFromOtp({ email, challengeId: row.id, code, platform: "WEB" }, ip),
      ).resolves.toMatchObject({ platform: "WEB" });
      expect(await first.user.findUnique({ where: { email } })).toMatchObject({
        ...(user && { id: user.id }),
        emailVerifiedAt: expect.any(Date),
      });
    },
  );

  it("commits the fifth incorrect attempt and rejects terminal or unknown OTPs without creating sessions", async () => {
    const issuer = new SessionIssuanceService(first, services[0], logger, context);
    const attempt = async (challengeId: string, submittedCode = code) => {
      await expect(
        issuer.issueFromOtp({ email, challengeId, code: submittedCode, platform: "WEB" }, ip),
      ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    };
    const wrong = await challenge({ attemptCount: 4 });
    await attempt(wrong.id, "999999");
    expect(await first.authChallenge.findUnique({ where: { id: wrong.id } })).toMatchObject({
      attemptCount: 5,
      invalidatedAt: expect.any(Date),
      consumedAt: null,
    });
    const consumed = await challenge({ consumedAt: new Date(0) });
    const expired = await challenge({ expiresAt: new Date(0) });
    for (const id of [wrong.id, consumed.id, expired.id, randomUUID()]) await attempt(id);
    expect(await first.user.findUnique({ where: { email } })).toBeNull();
    expect(await first.session.count({ where: { user: { email } } })).toBe(0);
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(5);
  });

  it("commits disabled-account invalidation without creating a session", async () => {
    const user = await first.user.create({ data: { email, status: "DISABLED" } });
    const row = await challenge();
    const issuer = new SessionIssuanceService(first, services[0], logger, context);
    await expect(
      issuer.issueFromOtp({ email, challengeId: row.id, code, platform: "ANDROID" }, ip),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await first.user.findUnique({ where: { email } })).toEqual(user);
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toMatchObject({
      invalidatedAt: expect.any(Date),
      consumedAt: null,
    });
    expect(await first.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(1);
  });

  it("leaves a valid challenge unused when verification admission is throttled", async () => {
    const row = await challenge();
    const issuer = new SessionIssuanceService(first, services[0], logger, context);
    await first.$executeRaw`
      INSERT INTO "otp_verification_events" ("id", "client_ip_digest", "admitted_at")
      SELECT gen_random_uuid(), ${digest}, date_trunc('milliseconds', clock_timestamp()) - interval '1 second'
      FROM generate_series(1, 30)
    `;
    await expect(
      issuer.issueFromOtp({ email, challengeId: row.id, code, platform: "WEB" }, ip),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: expect.any(Number) });
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
    expect(await first.session.count({ where: { user: { email } } })).toBe(0);
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(30);
  });

  it("registers a normalized, verified user and consumes once without creating a session", async () => {
    const row = await challenge();
    const results = await Promise.all([
      verify(row.id, code, 0, ` ${email.toUpperCase()} `),
      verify(row.id, code, 1),
    ]);
    expect(results.filter((r) => r.verified)).toHaveLength(1);
    const user = await first.user.findUniqueOrThrow({ where: { email } });
    expect(results).toContainEqual({ verified: true, userId: user.id });
    expect(user).toMatchObject({
      email,
      status: "ACTIVE",
      displayName: null,
      emailVerifiedAt: expect.any(Date),
    });
    expect(await first.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toMatchObject({
      consumedAt: expect.any(Date),
      invalidatedAt: null,
    });
    expect(await verify(row.id)).toEqual({ verified: false });
  });

  it.each([true, false])(
    "preserves an existing active user's identity and fields (verified=%s)",
    async (alreadyVerified) => {
      const user = await first.user.create({
        data: {
          email,
          displayName: "Existing name",
          emailVerifiedAt: alreadyVerified ? new Date("2026-01-01") : null,
        },
      });
      const row = await challenge();
      expect(await verify(row.id)).toEqual({ verified: true, userId: user.id });
      const after = await first.user.findUniqueOrThrow({ where: { email } });
      expect(after.displayName).toBe(user.displayName);
      expect(after.emailVerifiedAt).toEqual(
        alreadyVerified ? user.emailVerifiedAt : expect.any(Date),
      );
      if (alreadyVerified) expect(after).toEqual(user);
    },
  );

  it("leaves disabled users unchanged and invalidates their correctly matched challenge", async () => {
    const user = await first.user.create({ data: { email, status: "DISABLED" } });
    const row = await challenge();
    const result = await verify(row.id);
    expect(() => requireVerifiedUser(result)).toThrow("Invalid or expired verification code.");
    expect(await first.user.findUnique({ where: { email } })).toEqual(user);
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toMatchObject({
      invalidatedAt: expect.any(Date),
      consumedAt: null,
      attemptCount: 0,
    });
  });

  it("commits wrong attempts, serializes concurrent increments and invalidates on the fifth", async () => {
    const row = await challenge();
    const result = await verify(row.id, "123456");
    expect(() => requireVerifiedUser(result)).toThrow("Invalid or expired verification code.");
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toMatchObject({
      attemptCount: 1,
      invalidatedAt: null,
    });
    await Promise.all(Array.from({ length: 3 }, (_, index) => verify(row.id, "123456", index % 2)));
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toMatchObject({
      attemptCount: 4,
      invalidatedAt: null,
    });
    await Promise.all([verify(row.id, "123456"), verify(row.id, "123456", 1)]);
    const terminal = await first.authChallenge.findUnique({ where: { id: row.id } });
    expect(terminal).toMatchObject({
      attemptCount: 5,
      invalidatedAt: expect.any(Date),
      consumedAt: null,
    });
    expect(await verify(row.id)).toEqual({ verified: false });
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(terminal);
    expect(await first.user.findUnique({ where: { email } })).toBeNull();
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(7);
  });

  it.each([
    { expiresAt: new Date(0) },
    { consumedAt: new Date(0) },
    { invalidatedAt: new Date(0) },
    { attemptCount: 5 },
  ])("rejects ineligible challenges without mutation (%j)", async (state) => {
    const row = await challenge(state);
    expect(await verify(row.id)).toEqual({ verified: false });
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
  });

  it("counts nonexistent and mismatched challenges without changing another email's challenge", async () => {
    const row = await challenge();
    expect(await verify(row.id, code, 0, "other@example.test")).toEqual({ verified: false });
    expect(await verify(randomUUID())).toEqual({ verified: false });
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(2);
  });

  it("serializes concurrent correct and incorrect submissions", async () => {
    const row = await challenge({ attemptCount: 4 });
    const [correct, incorrect] = await Promise.all([verify(row.id), verify(row.id, "123456", 1)]);
    expect(incorrect).toEqual({ verified: false });
    const final = await first.authChallenge.findUniqueOrThrow({ where: { id: row.id } });
    if (correct.verified) {
      expect(final).toMatchObject({
        attemptCount: 4,
        consumedAt: expect.any(Date),
        invalidatedAt: null,
      });
    } else {
      expect(final).toMatchObject({
        attemptCount: 5,
        consumedAt: null,
        invalidatedAt: expect.any(Date),
      });
      expect(await first.user.findUnique({ where: { email } })).toBeNull();
    }
  });

  it("resolves one user when distinct eligible challenges reach registration concurrently", async () => {
    const initial = await challenge();
    const other = await challenge();
    const web = new SessionIssuanceService(first, services[0], logger, context);
    const android = new SessionIssuanceService(second, services[1], logger, context);
    const [a, b] = await Promise.all([
      web.issueFromOtp({ email, challengeId: initial.id, code, platform: "WEB" }, ip),
      android.issueFromOtp({ email, challengeId: other.id, code, platform: "ANDROID" }, ip),
    ]);
    expect(a.user).toEqual(b.user);
    expect(a.sessionId).not.toBe(b.sessionId);
    expect(await first.user.count({ where: { email } })).toBe(1);
  });

  it("coordinates replacement with verification and confines delayed rejection to the older challenge", async () => {
    let settleOld!: (result: EmailDeliveryResult) => void;
    const oldDelivery = new Promise<EmailDeliveryResult>((resolve) => {
      settleOld = resolve;
    });
    let notifyOld!: () => void;
    const oldStarted = new Promise<void>((resolve) => {
      notifyOld = resolve;
    });
    const requestConfig = new ConfigService({ authOtpHmacKey: otpKey, emailProvider: "resend" });
    let oldCode = "";
    const oldService = new OtpService(
      first,
      new EmailService(
        {
          providerName: "mock",
          send(message) {
            oldCode = message.text.match(/\b[0-9]{6}\b/)?.[0] ?? "";
            notifyOld();
            return oldDelivery;
          },
        },
        logger,
        context,
      ),
      logger,
      context,
      requestConfig,
    );
    let replacementCode = "";
    const replacementService = new OtpService(
      second,
      new EmailService(
        {
          providerName: "mock",
          send(message) {
            replacementCode = message.text.match(/\b[0-9]{6}\b/)?.[0] ?? "";
            return Promise.resolve({ outcome: "accepted", deliveryId: "fixture" });
          },
        },
        logger,
        context,
      ),
      logger,
      context,
      requestConfig,
    );
    const oldRequest = oldService
      .requestOtp({ email, clientIp: ip })
      .catch((error: unknown) => error);
    try {
      await Promise.race([
        oldStarted,
        oldRequest.then(() => {
          throw new Error("Expected delivery start");
        }),
      ]);
      const older = await first.authChallenge.findFirstOrThrow({ where: { email } });
      ids.push(older.id);
      await first.$executeRaw`UPDATE "auth_challenges" SET "created_at" = clock_timestamp() - interval '61 seconds' WHERE "id" = ${older.id}::uuid`;
      const issuer = new SessionIssuanceService(first, services[0], logger, context);
      const rejectedLogin = expect(
        issuer.issueFromOtp(
          {
            email,
            challengeId: older.id,
            code: oldCode === "123456" ? "654321" : "123456",
            platform: "WEB",
          },
          ip,
        ),
      ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      const [, replacement] = await Promise.all([
        rejectedLogin,
        replacementService.requestOtp({ email, clientIp: ip }),
      ]);
      ids.push(replacement.challengeId);
      expect(await first.authChallenge.findUnique({ where: { id: older.id } })).toMatchObject({
        invalidatedAt: expect.any(Date),
      });
      settleOld({ outcome: "rejected", reason: "provider_rejected" });
      expect(await oldRequest).toBeInstanceOf(OtpDeliveryUnavailableError);
      await expect(
        issuer.issueFromOtp(
          { email, challengeId: replacement.challengeId, code: replacementCode, platform: "WEB" },
          ip,
        ),
      ).resolves.toMatchObject({ platform: "WEB" });
      expect(await first.session.count({ where: { user: { email } } })).toBe(1);
    } finally {
      settleOld({ outcome: "rejected", reason: "provider_rejected" });
      await oldRequest;
    }
  });

  it("rejects malformed stored digests without leaking them", async () => {
    const row = await challenge({ codeDigest: "invalid-storage-sentinel" });
    expect(await verify(row.id)).toEqual({ verified: false });
    expect(await first.user.findUnique({ where: { email } })).toBeNull();
  });

  it("admits thirty across clients, shares a canonical IP bucket, and expires old events", async () => {
    const row = await challenge();
    const input = { email, challengeId: randomUUID(), code };
    const results = [];
    for (let batch = 0; batch < 4; batch++) {
      results.push(
        ...(await Promise.allSettled(
          Array.from({ length: 8 }, (_, i) =>
            services[i % 2].admit(input, i % 2 === 0 ? ip : ip.toUpperCase()),
          ),
        )),
      );
    }
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(30);
    for (const result of results.filter((r) => r.status === "rejected")) {
      expect(result.reason).toMatchObject({
        code: "RATE_LIMITED",
        retryAfterSeconds: expect.any(Number),
      });
      expect((result.reason as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(0);
    }
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(30);
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
    await first.$executeRaw`UPDATE "otp_verification_events" SET "admitted_at" = clock_timestamp() - interval '15 minutes' WHERE "client_ip_digest" = ${digest}`;
    expect(await services[0].admit(input, ip)).toEqual({ id: expect.any(String) });
  });

  it("keeps OTP request and verification quotas independent on the same canonical IP", async () => {
    const row = await challenge();
    const requestDigest = copyToArrayBufferBytes(createRateLimitDigest(rateKey, "ip", ip));
    const requestIds = Array.from({ length: 19 }, () => randomUUID());
    ids.push(...requestIds);
    await first.authChallenge.createMany({
      data: requestIds.map((id) => ({
        id,
        email: `${id}@example.test`,
        codeDigest: row.codeDigest,
        expiresAt: row.expiresAt,
        clientIpDigest: requestDigest,
      })),
    });
    const send = jest.fn<Promise<EmailDeliveryResult>, []>();
    const requests = new OtpService(
      first,
      new EmailService({ providerName: "mock", send }, logger, context),
      logger,
      context,
      new ConfigService({ authOtpHmacKey: otpKey, emailProvider: "resend" }),
    );
    await expect(requests.requestOtp({ email, clientIp: ip })).rejects.toMatchObject({
      name: "OtpRateLimitExceededError",
    });
    expect(send).not.toHaveBeenCalled();
    expect(await verify(row.id)).toMatchObject({ verified: true });
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(1);
  });

  it("rolls back consumption and user creation when a future login transaction fails", async () => {
    const row = await challenge();
    const admitted = await services[0].admit({ email, challengeId: row.id, code }, ip);
    await expect(
      first.$transaction(async (tx) => {
        const userId = requireVerifiedUser(await services[0].verifyInTransaction(tx, admitted));
        expect(await tx.user.findUnique({ where: { id: userId } })).toMatchObject({ email });
        expect(await tx.authChallenge.findUnique({ where: { id: row.id } })).toMatchObject({
          consumedAt: expect.any(Date),
        });
        throw new Error("simulated future session failure");
      }),
    ).rejects.toThrow("simulated future session failure");
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
    expect(await first.user.findUnique({ where: { email } })).toBeNull();
    expect(
      await first.otpVerificationEvent.findUnique({ where: { id: admitted.id } }),
    ).not.toBeNull();
    expect(await verify(row.id)).toMatchObject({ verified: true });
  });

  it("rolls back verification metadata changes on an existing user", async () => {
    const user = await first.user.create({ data: { email, displayName: "Existing user" } });
    const row = await challenge();
    const admission = await services[0].admit({ email, challengeId: row.id, code }, ip);
    await expect(
      first.$transaction(async (tx) => {
        expect(requireVerifiedUser(await services[0].verifyInTransaction(tx, admission))).toBe(
          user.id,
        );
        throw new Error("future login failed");
      }),
    ).rejects.toThrow("future login failed");
    expect(await first.user.findUnique({ where: { email } })).toEqual(user);
    expect(await first.authChallenge.findUnique({ where: { id: row.id } })).toEqual(row);
    expect(await first.otpVerificationEvent.count({ where: { clientIpDigest: digest } })).toBe(1);
  });

  it("rechecks expiry after acquiring the shared email lock", async () => {
    const row = await challenge();
    const admission = await services[1].admit({ email, challengeId: row.id, code }, ip);
    const lockId = advisoryLockId(createRateLimitDigest(rateKey, "email", email));
    let pending: Promise<unknown> | undefined;
    await first.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${lockId})::text`;
      let markStarted!: (pid: number) => void;
      const started = new Promise<number>((resolve) => {
        markStarted = resolve;
      });
      pending = second.$transaction(async (verification) => {
        const [{ pid }] = await verification.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`;
        markStarted(pid);
        return services[1].verifyInTransaction(verification, admission);
      });
      const pid = await started;
      let blocked = false;
      const deadline = Date.now() + 1000;
      while (!blocked && Date.now() < deadline) {
        [{ blocked }] = await tx.$queryRaw<{ blocked: boolean }[]>`
          SELECT pg_backend_pid() = ANY(pg_blocking_pids(${pid}::int)) AS blocked
        `;
      }
      expect(blocked).toBe(true);
      await tx.$executeRaw`UPDATE "auth_challenges" SET "expires_at" = clock_timestamp() WHERE "id" = ${row.id}::uuid`;
    });
    await expect(pending).resolves.toEqual({ verified: false });
  });
});
