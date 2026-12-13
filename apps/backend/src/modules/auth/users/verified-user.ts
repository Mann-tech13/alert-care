import { randomUUID } from "node:crypto";
import type { Prisma, UserStatus } from "../../../generated/prisma/client";

export async function resolveVerifiedUser(
  transaction: Prisma.TransactionClient,
  email: string,
  verifiedAt: Date,
): Promise<string | null> {
  await transaction.$executeRaw`
    INSERT INTO "users" ("id", "email", "email_verified_at", "created_at", "updated_at")
    VALUES (${randomUUID()}::uuid, ${email}::citext, ${verifiedAt}, ${verifiedAt}, ${verifiedAt})
    ON CONFLICT ("email") DO NOTHING
  `;
  const [user] = await transaction.$queryRaw<
    { id: string; status: UserStatus; emailVerifiedAt: Date | null }[]
  >`
    SELECT "id", "status", "email_verified_at" AS "emailVerifiedAt"
    FROM "users" WHERE "email" = ${email}::citext FOR UPDATE
  `;
  if (!user) {
    throw new Error("Verified user could not be resolved");
  }
  if (user.status !== "ACTIVE") {
    return null;
  }
  if (user.emailVerifiedAt === null) {
    await transaction.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: verifiedAt, updatedAt: verifiedAt },
    });
  }
  return user.id;
}
