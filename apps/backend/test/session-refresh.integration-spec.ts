import { randomBytes, randomUUID } from "node:crypto";
import { RequestContextStore } from "../src/common/context/request-context";
import { StructuredLogger } from "../src/common/logging/structured-logger";
import { PrismaService } from "../src/database/prisma.service";
import type { Prisma } from "../src/generated/prisma/client";
import type { AuthenticatedSessionContext } from "../src/modules/auth/sessions/authenticated-session-context";
import * as sessionCredentials from "../src/modules/auth/sessions/session-credentials";
import {
  digestSessionCredential,
  generateSessionCredential,
} from "../src/modules/auth/sessions/session-credentials";
import { SessionRefreshService } from "../src/modules/auth/sessions/session-refresh.service";
import { SessionRevocationService } from "../src/modules/auth/sessions/session-revocation.service";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";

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
const refresher = (client = first) => new SessionRefreshService(client, logger, context);
const revoker = (client = first) => new SessionRevocationService(client, logger, context);
const digestRefresh = (token: string) => digestSessionCredential("androidRefresh", token);
const userIds: string[] = [];
const sessionIds: string[] = [];

function actor(session: {
  id: string;
  userId: string;
  platform: string;
}): AuthenticatedSessionContext {
  return {
    userId: session.userId,
    sessionId: session.id,
    platform: session.platform,
  } as AuthenticatedSessionContext;
}

async function webSession(userId: string) {
  const session = await first.session.create({
    data: {
      userId,
      platform: "WEB",
      expiresAt: new Date(Date.now() + 86400_000),
      tokenDigest: digestSessionCredential("webSession", generateSessionCredential("webSession")),
      lastSeenAt: new Date(),
    },
  });
  sessionIds.push(session.id);
  return session;
}

async function user(status: "ACTIVE" | "DISABLED" = "ACTIVE", verified = true) {
  const row = await first.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      emailVerifiedAt: verified ? new Date() : null,
      status,
    },
  });
  userIds.push(row.id);
  return row;
}

async function fixture(
  userId: string,
  state: { expiresAt?: Date; accessExpiresAt?: Date; revokedAt?: Date } = {},
) {
  const refreshToken = generateSessionCredential("androidRefresh");
  const accessToken = generateSessionCredential("androidAccess");
  const expiresAt = state.expiresAt ?? new Date(Date.now() + 86400_000);
  const session = await first.session.create({
    data: {
      userId,
      platform: "ANDROID",
      expiresAt,
      accessExpiresAt: state.accessExpiresAt ?? expiresAt,
      tokenDigest: digestSessionCredential("androidAccess", accessToken),
      refreshTokenDigest: digestRefresh(refreshToken),
      revokedAt: state.revokedAt,
      lastSeenAt: new Date(),
    },
  });
  sessionIds.push(session.id);
  const device = await first.deviceInstallation.create({
    data: {
      userId,
      sessionId: session.id,
      installationKey: randomUUID(),
      platform: "ANDROID",
      status: "ACTIVE",
      permissionStatus: "GRANTED",
      lastSeenAt: new Date(),
    },
  });
  return { session, device, refreshToken, accessToken };
}

async function waitForBlockedClients(tx: Prisma.TransactionClient, count: number) {
  const deadline = Date.now() + 1000;
  while (Date.now() < deadline) {
    await tx.$queryRaw`SELECT pg_stat_clear_snapshot()::text`;
    const [{ blocked }] = await tx.$queryRaw<{ blocked: number }[]>`
      WITH RECURSIVE waiters(pid) AS (
        SELECT pg_backend_pid()
        UNION
        SELECT a.pid FROM pg_stat_activity a
        JOIN waiters w ON w.pid = ANY(pg_blocking_pids(a.pid))
      )
      SELECT (count(*) - 1)::int AS blocked FROM waiters
    `;
    if (blocked >= count) return;
  }
  throw new Error("Expected refresh connections to wait for the user lock.");
}

afterEach(async () => {
  const ids = sessionIds.splice(0);
  await first.deviceInstallation.deleteMany({ where: { sessionId: { in: ids } } });
  await first.sessionRefreshTokenHistory.deleteMany({ where: { sessionId: { in: ids } } });
  await first.session.deleteMany({ where: { id: { in: ids } } });
  await first.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
});

afterAll(async () => {
  await Promise.all([first.$disconnect(), second.$disconnect()]);
});

it("rotates both credentials, retains the old refresh digest, and accepts expired access", async () => {
  const account = await user();
  const original = await fixture(account.id, { accessExpiresAt: new Date(0) });
  const result = await refresher().refresh({ refreshToken: original.refreshToken });
  const persisted = await first.session.findUniqueOrThrow({ where: { id: original.session.id } });
  const history = await first.sessionRefreshTokenHistory.findUniqueOrThrow({
    where: { tokenDigest: digestRefresh(original.refreshToken) },
  });
  expect(result).toEqual({
    sessionId: original.session.id,
    platform: "ANDROID",
    expiresAt: original.session.expiresAt,
    accessExpiresAt: persisted.accessExpiresAt,
    accessToken: expect.any(String),
    refreshToken: expect.any(String),
  });
  expect(result.accessToken).not.toBe(original.accessToken);
  expect(result.refreshToken).not.toBe(original.refreshToken);
  expect(result.accessToken.slice(5)).not.toBe(result.refreshToken.slice(5));
  expect(persisted.tokenDigest).toBe(digestSessionCredential("androidAccess", result.accessToken));
  expect(persisted.tokenDigest).not.toBe(original.session.tokenDigest);
  expect(persisted.refreshTokenDigest).toBe(digestRefresh(result.refreshToken));
  expect(persisted.expiresAt).toEqual(original.session.expiresAt);
  expect(history.sessionId).toBe(original.session.id);
  expect(result.accessExpiresAt.getTime() - history.rotatedAt.getTime()).toBe(900_000);
  const serialized = JSON.stringify({ persisted, history });
  for (const credential of [
    result.accessToken,
    result.refreshToken,
    original.refreshToken,
    original.accessToken,
  ]) {
    expect(serialized).not.toContain(credential);
  }
  expect(await first.session.count({ where: { userId: account.id } })).toBe(1);
});

it("fails closed if a replacement would preserve the previous access credential", async () => {
  const original = await fixture((await user()).id);
  const generate = jest
    .spyOn(sessionCredentials, "generateSessionCredential")
    .mockReturnValueOnce(original.accessToken);
  try {
    await expect(
      refresher().refresh({ refreshToken: original.refreshToken }),
    ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
  } finally {
    generate.mockRestore();
  }
  expect(await first.session.findUnique({ where: { id: original.session.id } })).toEqual(
    original.session,
  );
  expect(
    await first.sessionRefreshTokenHistory.count({ where: { sessionId: original.session.id } }),
  ).toBe(0);
});

it("caps access expiry at the original absolute deadline", async () => {
  const original = await fixture((await user()).id, { expiresAt: new Date(Date.now() + 60_000) });
  const result = await refresher().refresh({ refreshToken: original.refreshToken });
  expect(result.accessExpiresAt).toEqual(original.session.expiresAt);
  expect(result.expiresAt).toEqual(original.session.expiresAt);
});

it("rejects unknown, expired, revoked, disabled and unverified credentials without mutation", async () => {
  const active = await user();
  const fixtures = [
    await fixture(active.id),
    await fixture(active.id, { expiresAt: new Date(0) }),
    await fixture(active.id, { revokedAt: new Date() }),
    await fixture((await user("DISABLED")).id),
    await fixture((await user("ACTIVE", false)).id),
  ];
  for (const refreshToken of [
    generateSessionCredential("androidRefresh"),
    ...fixtures.slice(1).map((entry) => entry.refreshToken),
  ]) {
    await expect(refresher().refresh({ refreshToken })).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  }
  for (const { session, device } of fixtures) {
    expect(await first.session.findUnique({ where: { id: session.id } })).toEqual(session);
    expect(await first.deviceInstallation.findUnique({ where: { id: device.id } })).toEqual(device);
  }
  expect(
    await first.sessionRefreshTokenHistory.count({ where: { sessionId: { in: sessionIds } } }),
  ).toBe(0);
});

it.each([1, 3])(
  "revokes only the replayed session after %s rotations and preserves history and device binding",
  async (rotations) => {
    const account = await user();
    const original = await fixture(account.id);
    const unrelated = await fixture(account.id);
    let token = original.refreshToken;
    for (let i = 0; i < rotations; i++)
      token = (await refresher().refresh({ refreshToken: token })).refreshToken;
    const history = await first.sessionRefreshTokenHistory.findMany({
      where: { sessionId: original.session.id },
      orderBy: { tokenDigest: "asc" },
    });
    expect(history).toHaveLength(rotations);
    await expect(
      refresher().refresh({ refreshToken: original.refreshToken }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    const revoked = await first.session.findUniqueOrThrow({ where: { id: original.session.id } });
    expect(revoked.revokedAt).toBeInstanceOf(Date);
    expect(
      await first.deviceInstallation.findUnique({ where: { id: original.device.id } }),
    ).toMatchObject({
      status: "INACTIVE",
      sessionId: original.session.id,
      userId: account.id,
    });
    expect(await first.session.findUnique({ where: { id: unrelated.session.id } })).toEqual(
      unrelated.session,
    );
    expect(
      await first.deviceInstallation.findUnique({ where: { id: unrelated.device.id } }),
    ).toEqual(unrelated.device);
    expect(
      await first.sessionRefreshTokenHistory.findMany({
        where: { sessionId: original.session.id },
        orderBy: { tokenDigest: "asc" },
      }),
    ).toEqual(history);
    await expect(refresher().refresh({ refreshToken: token })).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    expect(await first.session.findUnique({ where: { id: revoked.id } })).toEqual(revoked);
  },
);

it("recognizes a stale current lookup as replay under concurrent use across two clients", async () => {
  const account = await user();
  const original = await fixture(account.id);
  let outcomes: Promise<PromiseSettledResult<unknown>[]> | undefined;
  await first.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${account.id}::uuid FOR UPDATE`;
    outcomes = Promise.allSettled([
      refresher(first).refresh({ refreshToken: original.refreshToken }),
      refresher(second).refresh({ refreshToken: original.refreshToken }),
    ]);
    await waitForBlockedClients(tx, 2);
  });
  const results = await outcomes;
  expect(results?.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results).toContainEqual(
    expect.objectContaining({
      status: "rejected",
      reason: expect.objectContaining({ code: "UNAUTHENTICATED" }),
    }),
  );
  expect(await first.session.findUnique({ where: { id: original.session.id } })).toMatchObject({
    revokedAt: expect.any(Date),
  });
  expect(
    await first.deviceInstallation.findUnique({ where: { id: original.device.id } }),
  ).toMatchObject({ status: "INACTIVE" });
  expect(
    await first.sessionRefreshTokenHistory.count({ where: { sessionId: original.session.id } }),
  ).toBe(1);
});

it("rechecks the absolute deadline after waiting for the user lock", async () => {
  const account = await user();
  const original = await fixture(account.id);
  let pending: Promise<unknown> | undefined;
  await first.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${account.id}::uuid FOR UPDATE`;
    pending = refresher(second)
      .refresh({ refreshToken: original.refreshToken })
      .catch((error: unknown) => error);
    await waitForBlockedClients(tx, 1);
    await tx.$executeRaw`
      UPDATE "sessions" SET "expires_at" = statement_timestamp(), "access_expires_at" = statement_timestamp()
      WHERE "id" = ${original.session.id}::uuid
    `;
  });
  expect(await pending).toMatchObject({ code: "UNAUTHENTICATED" });
  expect(await first.session.findUnique({ where: { id: original.session.id } })).toMatchObject({
    refreshTokenDigest: digestRefresh(original.refreshToken),
    revokedAt: null,
  });
  expect(
    await first.sessionRefreshTokenHistory.count({ where: { sessionId: original.session.id } }),
  ).toBe(0);
});

it("rolls back session and history mutations when rotation fails after updating the session", async () => {
  const original = await fixture((await user()).id);
  const failing = first.$extends({
    query: {
      session: {
        async update({ args, query }) {
          await query(args);
          throw new Error("forced rotation failure");
        },
      },
    },
  });
  await expect(
    refresher(failing as unknown as PrismaService).refresh({ refreshToken: original.refreshToken }),
  ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
  expect(await first.session.findUnique({ where: { id: original.session.id } })).toEqual(
    original.session,
  );
  expect(
    await first.sessionRefreshTokenHistory.count({ where: { sessionId: original.session.id } }),
  ).toBe(0);
});

it("rolls back revocation and device status when replay deactivation fails", async () => {
  const original = await fixture((await user()).id);
  const deviceBefore = await first.deviceInstallation.update({
    where: { id: original.device.id },
    data: {
      fcmTokenHmac: Uint8Array.from(randomBytes(32)),
      fcmTokenCiphertext: Uint8Array.from([1, 2, 3]),
    },
  });
  await refresher().refresh({ refreshToken: original.refreshToken });
  const rotated = await first.session.findUnique({ where: { id: original.session.id } });
  const failing = first.$extends({
    query: {
      deviceInstallation: {
        async updateMany({ args, query }) {
          await query(args);
          throw new Error("forced deactivation failure");
        },
      },
    },
  });
  await expect(
    refresher(failing as unknown as PrismaService).refresh({ refreshToken: original.refreshToken }),
  ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
  expect(await first.session.findUnique({ where: { id: original.session.id } })).toEqual(rotated);
  expect(await first.deviceInstallation.findUnique({ where: { id: original.device.id } })).toEqual(
    deviceBefore,
  );
  expect(
    await first.sessionRefreshTokenHistory.count({ where: { sessionId: original.session.id } }),
  ).toBe(1);
  await expect(refresher().refresh({ refreshToken: original.refreshToken })).rejects.toMatchObject({
    code: "UNAUTHENTICATED",
  });
  expect(
    await first.deviceInstallation.findUnique({ where: { id: original.device.id } }),
  ).toMatchObject({ status: "INACTIVE", fcmTokenHmac: null, fcmTokenCiphertext: null });
});

it("fails closed on ambiguous ownership without revoking either session", async () => {
  const account = await user();
  const original = await fixture(account.id);
  const other = await fixture(account.id);
  await first.sessionRefreshTokenHistory.create({
    data: {
      sessionId: other.session.id,
      tokenDigest: digestRefresh(original.refreshToken),
      rotatedAt: new Date(),
    },
  });
  await expect(refresher().refresh({ refreshToken: original.refreshToken })).rejects.toMatchObject({
    code: "TEMPORARILY_UNAVAILABLE",
  });
  expect(await first.session.findUnique({ where: { id: original.session.id } })).toEqual(
    original.session,
  );
  expect(await first.session.findUnique({ where: { id: other.session.id } })).toEqual(
    other.session,
  );
});

it("logs out only the authenticated web session", async () => {
  const account = await user();
  const current = await webSession(account.id);
  const unrelated = await fixture(account.id);
  await revoker().logout(actor(current));
  expect(await first.session.findUnique({ where: { id: current.id } })).toMatchObject({
    revokedAt: expect.any(Date),
  });
  expect(await first.session.findUnique({ where: { id: unrelated.session.id } })).toEqual(
    unrelated.session,
  );
  expect(await first.deviceInstallation.findUnique({ where: { id: unrelated.device.id } })).toEqual(
    unrelated.device,
  );
  await expect(revoker().logout(actor(current))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("logs out Android, preserves refresh history and installations, and clears notification credentials", async () => {
  const account = await user();
  const current = await fixture(account.id);
  const unrelated = await fixture(account.id);
  const rotated = await refresher().refresh({ refreshToken: current.refreshToken });
  const history = await first.sessionRefreshTokenHistory.findUnique({
    where: { tokenDigest: digestRefresh(current.refreshToken) },
  });
  const fcmTokenHmac = Uint8Array.from(randomBytes(32));
  const fcmTokenCiphertext = Uint8Array.from(Buffer.from("synthetic-encrypted-device-token"));
  await first.deviceInstallation.update({
    where: { id: current.device.id },
    data: { fcmTokenHmac, fcmTokenCiphertext },
  });
  await revoker().logout(actor(current.session));
  const revoked = await first.session.findUniqueOrThrow({ where: { id: current.session.id } });
  expect(revoked.revokedAt).toBeInstanceOf(Date);
  expect(
    await first.deviceInstallation.findUnique({ where: { id: current.device.id } }),
  ).toMatchObject({
    status: "INACTIVE",
    userId: account.id,
    sessionId: current.session.id,
    fcmTokenHmac: null,
    fcmTokenCiphertext: null,
  });
  expect(await first.deviceInstallation.findUnique({ where: { id: unrelated.device.id } })).toEqual(
    unrelated.device,
  );
  expect(
    await first.sessionRefreshTokenHistory.findUnique({
      where: { tokenDigest: digestRefresh(current.refreshToken) },
    }),
  ).toEqual(history);
  for (const token of [rotated.refreshToken, current.refreshToken]) {
    await expect(refresher().refresh({ refreshToken: token })).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  }
  expect(await first.session.findUnique({ where: { id: current.session.id } })).toEqual(revoked);
});

it("revokes owned targets across platforms without distinguishing missing and cross-user sessions", async () => {
  const account = await user();
  const current = await fixture(account.id);
  const targetWeb = await webSession(account.id);
  const targetAndroid = await fixture(account.id);
  const foreign = await fixture((await user()).id);
  const service = revoker();
  for (const id of [foreign.session.id, randomUUID(), current.session.id]) {
    await expect(service.revokeOtherSession(actor(current.session), id)).rejects.toMatchObject({
      code: "NOT_FOUND",
      publicMessage: "Session not found.",
      details: [],
    });
  }
  for (const target of [targetWeb, targetAndroid.session]) {
    await service.revokeOtherSession(actor(current.session), target.id);
    expect(await first.session.findUnique({ where: { id: target.id } })).toMatchObject({
      revokedAt: expect.any(Date),
    });
  }
  expect(await first.session.findUnique({ where: { id: foreign.session.id } })).toEqual(
    foreign.session,
  );
  expect(await first.session.findUnique({ where: { id: current.session.id } })).toEqual(
    current.session,
  );
  expect(
    await first.deviceInstallation.findUnique({ where: { id: targetAndroid.device.id } }),
  ).toMatchObject({ status: "INACTIVE" });
});

it("reconciles an already revoked target without changing its timestamp or deactivating a reassigned installation", async () => {
  const account = await user();
  const current = await fixture(account.id);
  const target = await fixture(account.id);
  const moved = await fixture(account.id);
  await first.deviceInstallation.update({
    where: { id: moved.device.id },
    data: { sessionId: target.session.id },
  });
  await first.deviceInstallation.update({
    where: { id: moved.device.id },
    data: { sessionId: current.session.id },
  });
  const reassigned = await first.deviceInstallation.findUnique({ where: { id: moved.device.id } });
  const revokedAt = new Date("2026-01-01T00:00:00Z");
  await first.session.update({ where: { id: target.session.id }, data: { revokedAt } });
  for (let i = 0; i < 2; i++)
    await revoker().revokeOtherSession(actor(current.session), target.session.id);
  expect(await first.session.findUnique({ where: { id: target.session.id } })).toMatchObject({
    revokedAt,
  });
  expect(
    await first.deviceInstallation.findUnique({ where: { id: target.device.id } }),
  ).toMatchObject({ status: "INACTIVE" });
  expect(await first.deviceInstallation.findUnique({ where: { id: moved.device.id } })).toEqual(
    reassigned,
  );
});

it("rejects stale, mismatched and disabled actor contexts inside the transaction", async () => {
  const account = await user();
  const valid = await fixture(account.id);
  const expiredAccess = await fixture(account.id, { accessExpiresAt: new Date(0) });
  const revoked = await fixture(account.id, { revokedAt: new Date() });
  const disabled = await fixture((await user("DISABLED")).id);
  const foreign = await fixture((await user()).id);
  for (const attemptedActor of [
    actor(expiredAccess.session),
    actor(revoked.session),
    actor(disabled.session),
    actor({ ...valid.session, platform: "WEB" }),
    actor({ ...foreign.session, userId: account.id }),
  ]) {
    await expect(
      revoker().revokeOtherSession(attemptedActor, valid.session.id),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  }
  expect(await first.session.findUnique({ where: { id: valid.session.id } })).toEqual(
    valid.session,
  );
});

it.each(["Session", "DeviceInstallation"] as const)(
  "rolls back revocation if the %s mutation fails",
  async (failingModel) => {
    const current = await fixture((await user()).id);
    const failing = first.$extends({
      query: {
        $allModels: {
          async updateMany({ model, args, query }) {
            const result = await query(args);
            if (model === failingModel) throw new Error("forced revocation failure");
            return result;
          },
        },
      },
    });
    await expect(
      revoker(failing as unknown as PrismaService).logout(actor(current.session)),
    ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
    expect(await first.session.findUnique({ where: { id: current.session.id } })).toEqual(
      current.session,
    );
    expect(await first.deviceInstallation.findUnique({ where: { id: current.device.id } })).toEqual(
      current.device,
    );
  },
);

it.each(["remote revocation", "logout"] as const)(
  "serializes refresh with %s without restoring the session",
  async (operation) => {
    const account = await user();
    const current = await webSession(account.id);
    const target = await fixture(account.id);
    let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await first.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${account.id}::uuid FOR UPDATE`;
      pending = Promise.allSettled([
        refresher(second).refresh({ refreshToken: target.refreshToken }),
        operation === "logout"
          ? revoker(first).logout(actor(target.session))
          : revoker(first).revokeOtherSession(actor(current), target.session.id),
      ]);
      await waitForBlockedClients(tx, 2);
    });
    const results = await pending;
    expect(results?.[1].status).toBe("fulfilled");
    const refresh = results?.[0];
    if (refresh?.status === "rejected") {
      expect(refresh.reason).toMatchObject({ code: "UNAUTHENTICATED" });
    }
    const after = await first.session.findUniqueOrThrow({ where: { id: target.session.id } });
    expect(after.revokedAt).toBeInstanceOf(Date);
    expect(
      await first.deviceInstallation.findUnique({ where: { id: target.device.id } }),
    ).toMatchObject({ status: "INACTIVE" });
    expect(
      await first.sessionRefreshTokenHistory.count({ where: { sessionId: target.session.id } }),
    ).toBe(refresh?.status === "fulfilled" ? 1 : 0);
  },
);

it("serializes concurrent remote revocations and makes repeated logout ineligible", async () => {
  const account = await user();
  const current = await webSession(account.id);
  const target = await fixture(account.id);
  await Promise.all([
    revoker(first).revokeOtherSession(actor(current), target.session.id),
    revoker(second).revokeOtherSession(actor(current), target.session.id),
  ]);
  const after = await first.session.findUniqueOrThrow({ where: { id: target.session.id } });
  expect(after.revokedAt).toBeInstanceOf(Date);
  await expect(revoker().logout(actor(target.session))).rejects.toMatchObject({
    code: "UNAUTHENTICATED",
  });
  expect(await first.session.findUnique({ where: { id: target.session.id } })).toEqual(after);
});

it("serializes concurrent logout so only one request authenticates", async () => {
  const target = await fixture((await user()).id);
  const results = await Promise.allSettled([
    revoker(first).logout(actor(target.session)),
    revoker(second).logout(actor(target.session)),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results).toContainEqual(
    expect.objectContaining({
      status: "rejected",
      reason: expect.objectContaining({ code: "UNAUTHENTICATED" }),
    }),
  );
  expect(
    await first.deviceInstallation.findUnique({ where: { id: target.device.id } }),
  ).toMatchObject({ status: "INACTIVE" });
});
