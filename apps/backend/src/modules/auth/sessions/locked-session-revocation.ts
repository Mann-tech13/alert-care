import type { Prisma } from "../../../generated/prisma/client";

/** The caller must hold the user row and the matching session row locks. */
export async function revokeLockedSession(
  transaction: Prisma.TransactionClient,
  session: { id: string; userId: string },
  revokedAt: Date,
): Promise<void> {
  await transaction.session.updateMany({
    where: { id: session.id, userId: session.userId, revokedAt: null },
    data: { revokedAt, updatedAt: revokedAt },
  });
  await transaction.deviceInstallation.updateMany({
    where: {
      sessionId: session.id,
      userId: session.userId,
      OR: [
        { status: "ACTIVE" },
        { fcmTokenCiphertext: { not: null } },
        { fcmTokenHmac: { not: null } },
      ],
    },
    data: {
      status: "INACTIVE",
      fcmTokenCiphertext: null,
      fcmTokenHmac: null,
      updatedAt: revokedAt,
    },
  });
}
