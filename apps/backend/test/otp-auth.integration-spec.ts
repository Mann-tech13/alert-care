import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../src/database/prisma.service";
import { EmailService } from "../src/modules/email/email.service";
import type {
  EmailDeliveryResult,
  EmailMessage,
  EmailProvider,
} from "../src/modules/email/email.types";
import { RequestContextStore } from "../src/common/context/request-context";
import { StructuredLogger } from "../src/common/logging/structured-logger";
import { OtpService } from "../src/modules/auth/otp/otp.service";
import {
  advisoryLockId,
  copyToArrayBufferBytes,
  createOtpDigest,
  createRateLimitDigest,
  deriveRateLimitKey,
} from "../src/modules/auth/otp/otp.crypto";
import {
  OtpRateLimitExceededError,
  OtpInfrastructureUnavailableError,
} from "../src/modules/auth/otp/otp.types";
import { canonicalizeClientIp } from "../src/modules/auth/rate-limit/client-ip";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";

const connectionString = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const otpHmacKey = Buffer.alloc(32, 0x71);
const rateLimitKey = deriveRateLimitKey(otpHmacKey);
const defaultIp = "192.0.2.75";
class MockEmailProvider implements EmailProvider {
  readonly providerName = "mock" as const;
  readonly messages: EmailMessage[] = [];
  result: EmailDeliveryResult = { outcome: "accepted", deliveryId: "mock-provider-id" };
  onSend?: () => Promise<EmailDeliveryResult>;

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    this.messages.push({ ...message });
    return this.onSend ? this.onSend() : this.result;
  }
}

const config = {
  nodeEnv: "test" as const,
  port: 3000,
  databaseUrl: connectionString,
  corsOrigins: ["http://localhost:5173"],
  emailProvider: "resend" as const,
  emailFromName: "CareCircle",
  emailTimeoutMs: 10_000,
  authOtpHmacKey: otpHmacKey,
};

const firstPrisma = new PrismaService(config);
const secondPrisma = new PrismaService(config);
const logger = new StructuredLogger();
const requestContext = new RequestContextStore();
const firstProvider = new MockEmailProvider();
const secondProvider = new MockEmailProvider();
const firstEmailService = new EmailService(firstProvider, logger, requestContext);
const secondEmailService = new EmailService(secondProvider, logger, requestContext);
const configService = new ConfigService({
  authOtpHmacKey: otpHmacKey,
  emailProvider: "resend",
});
const firstOtpService = new OtpService(
  firstPrisma,
  firstEmailService,
  logger,
  requestContext,
  configService,
);
const secondOtpService = new OtpService(
  secondPrisma,
  secondEmailService,
  logger,
  requestContext,
  configService,
);
const challengeIds: string[] = [];

describe("OTP challenge persistence and rate limits", () => {
  let rollbackObjectsCreated = false;

  afterEach(async () => {
    firstProvider.result = { outcome: "accepted", deliveryId: "mock-provider-id" };
    firstProvider.onSend = undefined;
    firstProvider.messages.splice(0);
    secondProvider.result = { outcome: "accepted", deliveryId: "mock-provider-id" };
    secondProvider.onSend = undefined;
    secondProvider.messages.splice(0);
    if (challengeIds.length > 0) {
      await firstPrisma.authChallenge.deleteMany({ where: { id: { in: challengeIds.splice(0) } } });
    }
    if (rollbackObjectsCreated) {
      await dropRollbackTrigger();
      rollbackObjectsCreated = false;
    }
  });

  afterAll(async () => {
    await Promise.all([firstPrisma.$disconnect(), secondPrisma.$disconnect()]);
  });

  it("persists one five-minute challenge with a keyed digest and creates no user or session", async () => {
    const email = uniqueEmail();
    const [usersBefore, sessionsBefore] = await Promise.all([
      firstPrisma.user.count(),
      firstPrisma.session.count(),
    ]);

    const result = await firstOtpService.requestOtp({
      email: ` ${email.toUpperCase()} `,
      clientIp: defaultIp,
    });
    challengeIds.push(result.challengeId);
    const challenge = await firstPrisma.authChallenge.findUniqueOrThrow({
      where: { id: result.challengeId },
    });
    const sent = firstProvider.messages[0];
    const otpCode = extractOtpCode(sent.text);

    expect(challenge.email).toBe(email);
    expect(challenge.codeDigest).not.toBe(otpCode);
    expect(challenge.codeDigest).toBe(
      createOtpDigest({
        key: otpHmacKey,
        challengeId: challenge.id,
        normalizedEmail: email,
        otpCode,
      }),
    );
    expect(challenge.expiresAt.getTime() - challenge.createdAt.getTime()).toBe(300_000);
    expect(challenge.attemptCount).toBe(0);
    expect(challenge.consumedAt).toBeNull();
    expect(challenge.invalidatedAt).toBeNull();
    expect(challenge.clientIpDigest).toEqual(
      copyToArrayBufferBytes(
        createRateLimitDigest(rateLimitKey, "ip", canonicalizeClientIp(defaultIp)),
      ),
    );
    expect(sent.idempotencyKey).toBe(`carecircle-otp:${challenge.id}`);
    expect(result).not.toHaveProperty("otpCode");
    await expect(firstPrisma.user.count()).resolves.toBe(usersBefore);
    await expect(firstPrisma.session.count()).resolves.toBe(sessionsBefore);
  });

  it("enforces cooldown, permits after the boundary, and invalidates the prior challenge", async () => {
    const email = uniqueEmail();
    const first = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(first.challengeId);

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toMatchObject({
      retryAfterSeconds: 60,
    });
    expect(
      (await firstPrisma.authChallenge.findUniqueOrThrow({ where: { id: first.challengeId } }))
        .invalidatedAt,
    ).toBeNull();

    const oldCreationTime = new Date(Date.now() - 61_000);
    await firstPrisma.authChallenge.update({
      where: { id: first.challengeId },
      data: { createdAt: oldCreationTime },
    });
    const second = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(second.challengeId);

    expect(
      (await firstPrisma.authChallenge.findUniqueOrThrow({ where: { id: first.challengeId } }))
        .invalidatedAt,
    ).not.toBeNull();
  });

  it("counts consumed, invalidated, and expired challenge events toward the email limit", async () => {
    const email = uniqueEmail();
    const createdAtTimes = [-300_000, -240_000, -180_000, -120_000, -61_000];
    for (let index = 0; index < createdAtTimes.length; index += 1) {
      const createdAt = new Date(Date.now() + createdAtTimes[index]);
      await createHistoricalChallenge({
        email,
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 1_000),
        consumedAt: index === 3 ? new Date(createdAt.getTime() + 500) : null,
        invalidatedAt: index === 2 ? new Date(createdAt.getTime() + 500) : null,
      });
    }

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toBeInstanceOf(
      OtpRateLimitExceededError,
    );
    expect(firstProvider.messages).toHaveLength(0);
  });

  it("admits five rolling-hour email requests and blocks the sixth", async () => {
    const email = uniqueEmail();
    for (const offset of [-244_000, -183_000, -122_000, -61_000]) {
      await createHistoricalChallenge({
        email,
        createdAt: new Date(Date.now() + offset),
      });
    }

    const fifth = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(fifth.challengeId);
    await firstPrisma.authChallenge.update({
      where: { id: fifth.challengeId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toBeInstanceOf(
      OtpRateLimitExceededError,
    );
    expect(await firstPrisma.authChallenge.count({ where: { email } })).toBe(5);
  });

  it("does not invalidate an existing challenge when the replacement request is throttled", async () => {
    const email = uniqueEmail();
    const existing = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(existing.challengeId);
    for (const offset of [-244_000, -183_000, -122_000, -61_000]) {
      await createHistoricalChallenge({
        email,
        createdAt: new Date(Date.now() + offset),
      });
    }

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toBeInstanceOf(
      OtpRateLimitExceededError,
    );
    expect(
      (await firstPrisma.authChallenge.findUniqueOrThrow({ where: { id: existing.challengeId } }))
        .invalidatedAt,
    ).toBeNull();
  });

  it("allows the twentieth request per IP across emails and rejects the twenty-first", async () => {
    const ip = "198.51.100.27";
    const digest = clientIpDigest(ip);
    for (let index = 0; index < 19; index += 1) {
      await createHistoricalChallenge({
        email: uniqueEmail(),
        createdAt: new Date(Date.now() - 3_000_000 + index * 100_000),
        clientIpDigest: digest,
      });
    }

    const twentieth = await firstOtpService.requestOtp({ email: uniqueEmail(), clientIp: ip });
    challengeIds.push(twentieth.challengeId);
    await expect(
      secondOtpService.requestOtp({ email: uniqueEmail(), clientIp: ip }),
    ).rejects.toBeInstanceOf(OtpRateLimitExceededError);
    expect(
      await firstPrisma.authChallenge.count({
        where: { clientIpDigest: copyToArrayBufferBytes(digest) },
      }),
    ).toBe(20);
  });

  it("restores eligibility after all events fall outside the rolling hour", async () => {
    const email = uniqueEmail();
    const oldTimestamp = new Date(Date.now() - 3_601_000);
    for (let index = 0; index < 5; index += 1) {
      await createHistoricalChallenge({
        email,
        createdAt: new Date(oldTimestamp.getTime() + index * 10),
        clientIpDigest: clientIpDigest(defaultIp),
      });
    }

    const result = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(result.challengeId);
    expect(result.challengeId).toBeDefined();
  });

  it.each<EmailDeliveryResult>([
    { outcome: "rejected", reason: "provider_rejected" },
    { outcome: "disabled" },
  ])("invalidates only the challenge for definitive delivery outcome %s", async (outcome) => {
    const email = uniqueEmail();
    firstProvider.result = outcome;

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toThrow(
      "OTP delivery is unavailable",
    );
    const challengeId = extractChallengeId(firstProvider.messages[0].idempotencyKey);
    challengeIds.push(challengeId);
    expect(
      (await firstPrisma.authChallenge.findUniqueOrThrow({ where: { id: challengeId } }))
        .invalidatedAt,
    ).not.toBeNull();

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toBeInstanceOf(
      OtpRateLimitExceededError,
    );
  });

  it("preserves a challenge after an ambiguous email outcome", async () => {
    const email = uniqueEmail();
    firstProvider.result = { outcome: "ambiguous", reason: "timeout" };
    const result = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(result.challengeId);

    expect(
      (await firstPrisma.authChallenge.findUniqueOrThrow({ where: { id: result.challengeId } }))
        .invalidatedAt,
    ).toBeNull();
  });

  it("does not let a delayed older rejection invalidate its replacement", async () => {
    const email = uniqueEmail();
    let resolveOlderDelivery!: (result: EmailDeliveryResult) => void;
    const olderDelivery = new Promise<EmailDeliveryResult>((resolve) => {
      resolveOlderDelivery = resolve;
    });
    firstProvider.onSend = () => olderDelivery;
    const olderRequest = firstOtpService.requestOtp({ email, clientIp: defaultIp });

    const firstSendDeadline = Date.now() + 2_000;
    while (firstProvider.messages.length === 0 && Date.now() < firstSendDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(firstProvider.messages).toHaveLength(1);
    const olderId = extractChallengeId(firstProvider.messages[0].idempotencyKey);
    challengeIds.push(olderId);
    await firstPrisma.authChallenge.update({
      where: { id: olderId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });

    firstProvider.onSend = undefined;
    const replacement = await secondOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(replacement.challengeId);
    resolveOlderDelivery({ outcome: "rejected", reason: "provider_rejected" });
    await expect(olderRequest).rejects.toThrow("OTP delivery is unavailable");

    expect(
      (
        await firstPrisma.authChallenge.findUniqueOrThrow({
          where: { id: replacement.challengeId },
        })
      ).invalidatedAt,
    ).toBeNull();
  });

  it("rolls back replacement invalidation when challenge insertion fails", async () => {
    const email = `rollback-${randomUUID()}@example.test`;
    const old = await firstOtpService.requestOtp({ email, clientIp: defaultIp });
    challengeIds.push(old.challengeId);
    await firstPrisma.authChallenge.update({
      where: { id: old.challengeId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    rollbackObjectsCreated = true;
    await createRollbackTrigger();

    await expect(firstOtpService.requestOtp({ email, clientIp: defaultIp })).rejects.toBeInstanceOf(
      OtpInfrastructureUnavailableError,
    );

    expect(
      (await firstPrisma.authChallenge.findUniqueOrThrow({ where: { id: old.challengeId } }))
        .invalidatedAt,
    ).toBeNull();
    expect(firstProvider.messages).toHaveLength(1);
  });

  it("serializes concurrent same-email requests across independent PostgreSQL clients", async () => {
    const email = uniqueEmail();
    for (const offset of [-244_000, -183_000, -122_000, -61_000]) {
      await createHistoricalChallenge({
        email,
        createdAt: new Date(Date.now() + offset),
      });
    }
    const firstLock = advisoryLockId(createRateLimitDigest(rateLimitKey, "email", email));
    const ipLock = advisoryLockId(createRateLimitDigest(rateLimitKey, "ip", defaultIp));
    const outcomes = await runBehindAdvisoryLocks(
      [firstLock, ipLock],
      [
        () => firstOtpService.requestOtp({ email, clientIp: defaultIp }),
        () => secondOtpService.requestOtp({ email, clientIp: defaultIp }),
      ],
    );

    const successful = outcomes.filter(
      (outcome): outcome is PromiseFulfilledResult<Awaited<ReturnType<OtpService["requestOtp"]>>> =>
        outcome.status === "fulfilled",
    );
    const throttled = outcomes.filter(
      (outcome) =>
        outcome.status === "rejected" && outcome.reason instanceof OtpRateLimitExceededError,
    );
    expect(successful).toHaveLength(1);
    expect(throttled).toHaveLength(1);
    challengeIds.push(successful[0].value.challengeId);
    expect(await firstPrisma.authChallenge.count({ where: { email } })).toBe(5);
  }, 15_000);

  it("serializes concurrent requests sharing the IP limit across distinct emails", async () => {
    const ip = "203.0.113.61";
    const digest = clientIpDigest(ip);
    for (let index = 0; index < 19; index += 1) {
      await createHistoricalChallenge({
        email: uniqueEmail(),
        createdAt: new Date(Date.now() - 3_000_000 + index * 100_000),
        clientIpDigest: digest,
      });
    }

    const firstEmail = uniqueEmail();
    const secondEmail = uniqueEmail();
    const ipLock = advisoryLockId(digest);
    const outcomes = await runBehindAdvisoryLocks(
      [ipLock],
      [
        () => firstOtpService.requestOtp({ email: firstEmail, clientIp: ip }),
        () => secondOtpService.requestOtp({ email: secondEmail, clientIp: ip }),
      ],
    );
    const successful = outcomes.filter(
      (outcome): outcome is PromiseFulfilledResult<Awaited<ReturnType<OtpService["requestOtp"]>>> =>
        outcome.status === "fulfilled",
    );
    const throttled = outcomes.filter(
      (outcome) =>
        outcome.status === "rejected" && outcome.reason instanceof OtpRateLimitExceededError,
    );
    expect(successful).toHaveLength(1);
    expect(throttled).toHaveLength(1);
    challengeIds.push(successful[0].value.challengeId);
    expect(
      await firstPrisma.authChallenge.count({
        where: { clientIpDigest: copyToArrayBufferBytes(digest) },
      }),
    ).toBe(20);
  }, 15_000);
});

async function createHistoricalChallenge(input: {
  email: string;
  createdAt: Date;
  expiresAt?: Date;
  consumedAt?: Date | null;
  invalidatedAt?: Date | null;
  clientIpDigest?: Uint8Array;
}): Promise<string> {
  const id = randomUUID();
  const created = await firstPrisma.authChallenge.create({
    data: {
      id,
      email: input.email,
      codeDigest: `synthetic-digest-${id}`,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
      expiresAt: input.expiresAt ?? new Date(input.createdAt.getTime() + 300_000),
      consumedAt: input.consumedAt ?? null,
      invalidatedAt: input.invalidatedAt ?? null,
      clientIpDigest: copyToArrayBufferBytes(input.clientIpDigest ?? clientIpDigest(defaultIp)),
      attemptCount: 0,
    },
  });
  challengeIds.push(created.id);
  return created.id;
}

function clientIpDigest(ip: string): Buffer {
  return createRateLimitDigest(rateLimitKey, "ip", canonicalizeClientIp(ip));
}

function uniqueEmail(): string {
  return `otp-${randomUUID()}@example.test`;
}

function extractOtpCode(content: string): string {
  const match = content.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error("Mock OTP email did not contain a six-digit code");
  }
  return match[1];
}

function extractChallengeId(idempotencyKey: string | undefined): string {
  const match = idempotencyKey?.match(/^carecircle-otp:([0-9a-f-]{36})$/i);
  if (!match) {
    throw new Error("Mock email has an invalid challenge idempotency key");
  }
  return match[1];
}

async function createRollbackTrigger(): Promise<void> {
  await firstPrisma.$executeRaw`
    CREATE OR REPLACE FUNCTION "test_only_otp_insert_failure"()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $test$
    BEGIN
      IF NEW."email"::text LIKE 'rollback-%@example.test' THEN
        RAISE EXCEPTION 'synthetic test insertion failure';
      END IF;
      RETURN NEW;
    END;
    $test$
  `;
  await firstPrisma.$executeRaw`
    CREATE TRIGGER "test_only_otp_insert_failure_trigger"
    BEFORE INSERT ON "auth_challenges"
    FOR EACH ROW EXECUTE FUNCTION "test_only_otp_insert_failure"()
  `;
}

async function dropRollbackTrigger(): Promise<void> {
  await firstPrisma.$executeRaw`
    DROP TRIGGER IF EXISTS "test_only_otp_insert_failure_trigger"
    ON "auth_challenges"
  `;
  await firstPrisma.$executeRaw`
    DROP FUNCTION IF EXISTS "test_only_otp_insert_failure"()
  `;
}

async function runBehindAdvisoryLocks<T>(
  lockIds: readonly bigint[],
  requests: readonly (() => Promise<T>)[],
): Promise<PromiseSettledResult<T>[]> {
  const uniqueLocks = [...new Set(lockIds)].sort(compareBigInt);
  let releaseLocks!: () => void;
  let announceLocksHeld!: () => void;
  const lockRelease = new Promise<void>((resolve) => {
    releaseLocks = resolve;
  });
  const locksHeld = new Promise<void>((resolve) => {
    announceLocksHeld = resolve;
  });
  const holder = firstPrisma.$transaction(
    async (transaction) => {
      for (const lockId of uniqueLocks) {
        await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${lockId})::text AS "locked"`;
      }
      announceLocksHeld();
      await lockRelease;
    },
    { maxWait: 2_000, timeout: 10_000 },
  );
  await locksHeld;

  const pending = requests.map((request) => request());
  let waitError: unknown;
  try {
    await waitForAdvisoryWaiters(uniqueLocks, requests.length);
  } catch (error) {
    waitError = error;
  } finally {
    releaseLocks();
  }
  await holder;
  const outcomes = await Promise.allSettled(pending);
  if (waitError) {
    throw waitError;
  }
  return outcomes;
}

async function waitForAdvisoryWaiters(lockIds: readonly bigint[], expected: number): Promise<void> {
  const targetLocks = new Set(lockIds.map((id) => BigInt.asUintN(64, id).toString()));
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    const waitingLocks = await firstPrisma.$queryRaw<Array<{ classId: bigint; objectId: bigint }>>`
      SELECT "classid"::bigint AS "classId", "objid"::bigint AS "objectId"
      FROM pg_locks
      WHERE "locktype" = 'advisory'
        AND NOT "granted"
        AND "pid" <> pg_backend_pid()
    `;
    const waiting = waitingLocks.filter((lock) => {
      const key = BigInt.asUintN(
        64,
        (BigInt(lock.classId) << 32n) | BigInt(lock.objectId),
      ).toString();
      return targetLocks.has(key);
    });
    if (waiting.length >= expected) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Concurrent OTP transactions did not reach the expected advisory locks");
}

function compareBigInt(left: bigint, right: bigint): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
