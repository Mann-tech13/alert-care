import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseDotEnv } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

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

const connectionString = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

describe("identity schema integration", () => {
  const userIds: string[] = [];
  const challengeIds: string[] = [];
  const sessionIds: string[] = [];

  afterEach(async () => {
    if (sessionIds.length > 0) {
      const ids = sessionIds.splice(0);
      await prisma.sessionRefreshTokenHistory.deleteMany({ where: { sessionId: { in: ids } } });
      await prisma.session.deleteMany({ where: { id: { in: ids } } });
    }
    if (challengeIds.length > 0) {
      await prisma.authChallenge.deleteMany({
        where: { id: { in: challengeIds.splice(0) } },
      });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function createUser(email = `identity-${randomUUID()}@example.test`): Promise<string> {
    const user = await prisma.user.create({ data: { email } });
    userIds.push(user.id);
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.displayName).toBeNull();
    expect(user.status).toBe("ACTIVE");
    return user.id;
  }

  it("creates a user and rejects email identities that differ only by case", async () => {
    const email = `identity-${randomUUID()}@example.test`;
    const user = await prisma.user.create({ data: { email } });
    userIds.push(user.id);

    await expect(
      prisma.user.create({ data: { email: email.toUpperCase() } }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.user.findUnique({ where: { email: email.toUpperCase() } }),
    ).resolves.toMatchObject({
      id: user.id,
    });
  });

  it("stores an expired, unregistered email challenge and rejects negative attempts", async () => {
    const email = `challenge-${randomUUID()}@example.test`;
    const expiresAt = new Date(Date.now() - 60_000);
    const challenge = await prisma.authChallenge.create({
      data: {
        email,
        codeDigest: `keyed-digest-${randomUUID()}`,
        expiresAt,
        clientIpDigest: Buffer.alloc(32, 1),
      },
    });
    challengeIds.push(challenge.id);

    expect(challenge.email).toBe(email);
    expect(challenge.expiresAt.toISOString()).toBe(expiresAt.toISOString());
    expect(challenge.attemptCount).toBe(0);
    expect(challenge.consumedAt).toBeNull();
    await expect(
      prisma.authChallenge.create({
        data: {
          email: `negative-${randomUUID()}@example.test`,
          codeDigest: `keyed-digest-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 60_000),
          attemptCount: -1,
          clientIpDigest: Buffer.alloc(32, 1),
        },
      }),
    ).rejects.toThrow();
  });

  it("enforces challenge attempt, IP digest, and lifecycle integrity checks", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const base = {
      codeDigest: `keyed-digest-${randomUUID()}`,
      expiresAt,
      clientIpDigest: Buffer.alloc(32, 2),
    };

    await expect(
      prisma.authChallenge.create({
        data: {
          ...base,
          email: `too-many-attempts-${randomUUID()}@example.test`,
          attemptCount: 6,
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.authChallenge.create({
        data: {
          ...base,
          email: `short-ip-digest-${randomUUID()}@example.test`,
          clientIpDigest: Buffer.alloc(31, 2),
        },
      }),
    ).rejects.toThrow();

    const consumedAt = new Date();
    await expect(
      prisma.authChallenge.create({
        data: {
          ...base,
          email: `double-terminal-state-${randomUUID()}@example.test`,
          consumedAt,
          invalidatedAt: consumedAt,
        },
      }),
    ).rejects.toThrow();
  });

  it("creates multiple sessions, persists expiry and revocation timestamps, and rejects duplicate token digests", async () => {
    const userId = await createUser();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60_000);
    const revokedAt = new Date(now.getTime() - 1_000);
    const tokenDigest = randomBytes(32).toString("hex");
    const refreshTokenDigest = randomBytes(32).toString("hex");
    const first = await prisma.session.create({
      data: {
        userId,
        platform: "WEB",
        tokenDigest,
        expiresAt,
        lastSeenAt: now,
        revokedAt,
      },
    });
    sessionIds.push(first.id);

    const second = await prisma.session.create({
      data: {
        userId,
        platform: "ANDROID",
        tokenDigest: randomBytes(32).toString("hex"),
        refreshTokenDigest,
        accessExpiresAt: expiresAt,
        expiresAt,
        lastSeenAt: now,
      },
    });
    sessionIds.push(second.id);

    expect(first.expiresAt.toISOString()).toBe(expiresAt.toISOString());
    expect(first.revokedAt?.toISOString()).toBe(revokedAt.toISOString());
    expect(second.revokedAt).toBeNull();
    expect(await prisma.session.count({ where: { userId } })).toBe(2);
    await expect(
      prisma.session.create({
        data: {
          userId,
          platform: "WEB",
          tokenDigest,
          expiresAt,
          lastSeenAt: now,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.session.create({
        data: {
          userId,
          platform: "ANDROID",
          tokenDigest: randomBytes(32).toString("hex"),
          refreshTokenDigest,
          accessExpiresAt: expiresAt,
          expiresAt,
          lastSeenAt: now,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    const anotherWeb = await prisma.session.create({
      data: {
        userId,
        platform: "WEB",
        tokenDigest: randomBytes(32).toString("hex"),
        expiresAt,
        lastSeenAt: now,
      },
    });
    sessionIds.push(anotherWeb.id);
    expect(anotherWeb.refreshTokenDigest).toBeNull();
  });

  it("rejects invalid platform and credential combinations in PostgreSQL", async () => {
    const userId = await createUser();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60_000);
    const lateAccessExpiry = new Date(expiresAt.getTime() + 1);
    const token = randomBytes(32).toString("hex");
    const refresh = randomBytes(32).toString("hex");
    const invalidRows = [
      { platform: "web", token, refresh: null, access: null },
      { platform: "WEB", token: "invalid", refresh: null, access: null },
      { platform: "WEB", token, refresh, access: null },
      { platform: "WEB", token, refresh: null, access: expiresAt },
      { platform: "ANDROID", token, refresh: null, access: null },
      { platform: "ANDROID", token, refresh: null, access: expiresAt },
      { platform: "ANDROID", token, refresh, access: null },
      { platform: "ANDROID", token, refresh: token, access: expiresAt },
      { platform: "ANDROID", token, refresh: "invalid", access: expiresAt },
      { platform: "ANDROID", token, refresh, access: lateAccessExpiry },
    ];
    for (const row of invalidRows) {
      const id = randomUUID();
      sessionIds.push(id);
      const constraint =
        row.token === "invalid"
          ? "sessions_token_digest_format_check"
          : "sessions_platform_credentials_check";
      await expect(prisma.$executeRaw`
        INSERT INTO "sessions"
          ("id", "user_id", "platform", "token_digest", "refresh_token_digest", "access_expires_at", "expires_at", "last_seen_at")
        VALUES (${id}::uuid, ${userId}::uuid, ${row.platform}, ${row.token}, ${row.refresh}, ${row.access}, ${expiresAt}, ${now})
      `).rejects.toMatchObject({
        code: "P2010",
        meta: { driverAdapterError: { message: expect.stringContaining(constraint) } },
      });
    }
  });

  it("preserves revoked Android sessions without credentials and prevents reactivation", async () => {
    const userId = await createUser();
    const expiredAt = new Date("2020-01-01T00:00:00Z");
    const session = await prisma.session.create({
      data: {
        userId,
        platform: "ANDROID",
        tokenDigest: randomBytes(32).toString("hex"),
        expiresAt: expiredAt,
        revokedAt: expiredAt,
        lastSeenAt: expiredAt,
      },
    });
    sessionIds.push(session.id);
    await expect(prisma.$executeRaw`
      UPDATE "sessions" SET "revoked_at" = NULL WHERE "id" = ${session.id}::uuid
    `).rejects.toMatchObject({
      code: "P2010",
      meta: {
        driverAdapterError: {
          message: expect.stringContaining("sessions_platform_credentials_check"),
        },
      },
    });
    expect(await prisma.session.findUnique({ where: { id: session.id } })).toEqual(session);
  });

  it("stores multiple uniquely hashed refresh generations and restricts their session relationship", async () => {
    const userId = await createUser();
    const rotatedAt = new Date();
    const expiresAt = new Date(rotatedAt.getTime() + 60_000);
    const base = { userId, expiresAt, lastSeenAt: rotatedAt };
    const android = await prisma.session.create({
      data: {
        ...base,
        platform: "ANDROID",
        tokenDigest: randomBytes(32).toString("hex"),
        refreshTokenDigest: randomBytes(32).toString("hex"),
        accessExpiresAt: expiresAt,
      },
    });
    sessionIds.push(android.id);
    const web = await prisma.session.create({
      data: { ...base, platform: "WEB", tokenDigest: randomBytes(32).toString("hex") },
    });
    sessionIds.push(web.id);

    const first = {
      sessionId: android.id,
      rotatedAt,
      tokenDigest: randomBytes(32).toString("hex"),
    };
    const second = {
      ...first,
      rotatedAt: new Date(rotatedAt.getTime() + 1000),
      tokenDigest: randomBytes(32).toString("hex"),
    };
    await prisma.sessionRefreshTokenHistory.createMany({ data: [first, second] });
    expect(
      await prisma.sessionRefreshTokenHistory.findMany({
        where: { sessionId: android.id },
        orderBy: { rotatedAt: "asc" },
      }),
    ).toEqual([first, second].map((entry) => ({ ...entry, sessionPlatform: "ANDROID" })));
    await expect(
      prisma.sessionRefreshTokenHistory.findUnique({
        where: { tokenDigest: first.tokenDigest },
      }),
    ).resolves.toMatchObject({ sessionId: android.id });
    await expect(prisma.sessionRefreshTokenHistory.create({ data: first })).rejects.toMatchObject({
      code: "P2002",
    });

    const next = { ...first, tokenDigest: randomBytes(32).toString("hex") };
    for (const sessionId of [web.id, randomUUID()]) {
      await expect(
        prisma.sessionRefreshTokenHistory.create({ data: { ...next, sessionId } }),
      ).rejects.toMatchObject({ code: "P2003" });
    }
    for (const [sessionPlatform, tokenDigest, constraint] of [
      ["ANDROID", "malformed", "session_refresh_token_history_digest_format_check"],
      ["WEB", next.tokenDigest, "session_refresh_token_history_android_check"],
    ]) {
      await expect(prisma.$executeRaw`
        INSERT INTO "session_refresh_token_history"
          ("token_digest", "session_id", "session_platform", "rotated_at")
        VALUES (${tokenDigest}, ${android.id}::uuid, ${sessionPlatform}, ${rotatedAt})
      `).rejects.toMatchObject({
        code: "P2010",
        meta: { driverAdapterError: { message: expect.stringContaining(constraint) } },
      });
    }
    await expect(prisma.session.delete({ where: { id: android.id } })).rejects.toMatchObject({
      code: "P2003",
    });
    await expect(
      prisma.session.update({
        where: { id: android.id },
        data: { platform: "WEB", refreshTokenDigest: null, accessExpiresAt: null },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("rejects sessions that reference a nonexistent user", async () => {
    await expect(
      prisma.session.create({
        data: {
          userId: randomUUID(),
          platform: "WEB",
          tokenDigest: randomBytes(32).toString("hex"),
          expiresAt: new Date(Date.now() + 60_000),
          lastSeenAt: new Date(),
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });
});
