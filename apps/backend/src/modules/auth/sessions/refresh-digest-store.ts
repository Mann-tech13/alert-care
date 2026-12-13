import type { Prisma } from "../../../generated/prisma/client";

export type RefreshOwner = { sessionId: string; userId: string; historical: boolean };

export async function findRefreshOwner(
  transaction: Prisma.TransactionClient,
  digest: string,
): Promise<RefreshOwner | undefined> {
  const owners = await transaction.$queryRaw<RefreshOwner[]>`
    SELECT "id" AS "sessionId", "user_id" AS "userId", false AS "historical"
    FROM "sessions"
    WHERE "platform" = 'ANDROID' AND "refresh_token_digest" = ${digest}
    UNION ALL
    SELECT s."id", s."user_id", true
    FROM "session_refresh_token_history" h
    JOIN "sessions" s ON s."id" = h."session_id" AND s."platform" = h."session_platform"
    WHERE h."token_digest" = ${digest}
  `;
  if (owners.length > 1) {
    throw new Error("Ambiguous refresh credential ownership.");
  }
  return owners[0];
}

/** Call after user and session locks, before writing either refresh digest store. */
export async function lockRefreshDigests(
  transaction: Prisma.TransactionClient,
  ...digests: string[]
): Promise<void> {
  // The two-int advisory lock space is separate from the bigint keys used by OTP.
  const keys = [...new Set(digests.map((digest) => digest.slice(0, 16)))].sort();
  for (const key of keys) {
    const bytes = Buffer.from(key, "hex");
    await transaction.$queryRaw`
      SELECT pg_advisory_xact_lock(${bytes.readInt32BE(0)}::int, ${bytes.readInt32BE(4)}::int)::text
    `;
  }
}

export async function assertUnusedRefreshDigest(
  transaction: Prisma.TransactionClient,
  digest: string,
): Promise<void> {
  if (await findRefreshOwner(transaction, digest)) {
    throw new Error("Refresh credential digest already exists.");
  }
}
