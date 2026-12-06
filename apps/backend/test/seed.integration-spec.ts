import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { Prisma } from "../src/generated/prisma/client";
import { seedFixtures, SeedConflictError, seedFixtureIds } from "../src/database/seed-fixtures";
import { assertIsolatedTestDatabase } from "./helpers/isolated-test-database";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL),
  }),
});

class RollbackSeedTransaction extends Error {}

async function runAndRollback(
  work: (tx: Prisma.TransactionClient) => Promise<void>,
): Promise<void> {
  let rolledBack = false;
  try {
    await prisma.$transaction(
      async (tx) => {
        await work(tx);
        throw new RollbackSeedTransaction();
      },
      { timeout: 30_000 },
    );
  } catch (error) {
    if (error instanceof RollbackSeedTransaction) {
      rolledBack = true;
    } else {
      throw error;
    }
  }
  expect(rolledBack).toBe(true);
}

describe("synthetic database seed integration", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a consistent fixture chain, is repeatable, and preserves modified and unrelated rows", async () => {
    const unrelated = await prisma.user.create({
      data: {
        email: `seed-unrelated-${randomUUID()}@example.test`,
        displayName: "Unrelated integration fixture",
      },
    });
    const seedUserBefore = await prisma.user.findUnique({
      where: { id: seedFixtureIds.users.parentAlpha },
    });

    try {
      await runAndRollback(async (tx) => {
        const first = await seedFixtures(tx);
        expect(first.created + first.preserved).toBeGreaterThan(0);
        expect(
          await tx.user.count({ where: { id: { in: Object.values(seedFixtureIds.users) } } }),
        ).toBe(Object.keys(seedFixtureIds.users).length);

        const futureOccurrence = await tx.doseOccurrence.findUniqueOrThrow({
          where: { id: seedFixtureIds.occurrences.futureFollowup },
          include: { schedule: true },
        });
        expect(futureOccurrence.workspaceId).toBe(futureOccurrence.schedule.workspaceId);
        expect(futureOccurrence.parentId).toBe(futureOccurrence.schedule.parentId);

        const persistedChain = await tx.$queryRaw<Array<{ attemptId: string }>>`
          SELECT notification_attempt."id"::text AS "attemptId"
          FROM "users" AS parent_user
          JOIN "family_workspaces" AS workspace
            ON workspace."id" = ${seedFixtureIds.workspaces.alpha}::uuid
          JOIN "workspace_members" AS parent_member
            ON parent_member."workspace_id" = workspace."id"
           AND parent_member."user_id" = parent_user."id"
          JOIN "parent_profiles" AS parent_profile
            ON parent_profile."workspace_id" = workspace."id"
           AND parent_profile."member_id" = parent_member."id"
           AND parent_profile."user_id" = parent_user."id"
          JOIN "consent_records" AS consent
            ON consent."workspace_id" = workspace."id"
           AND consent."parent_id" = parent_profile."id"
          JOIN "medications" AS medication
            ON medication."workspace_id" = workspace."id"
           AND medication."parent_id" = parent_profile."id"
          JOIN "medication_schedules" AS schedule
            ON schedule."workspace_id" = workspace."id"
           AND schedule."medication_id" = medication."id"
           AND schedule."parent_id" = parent_profile."id"
          JOIN "dose_occurrences" AS occurrence
            ON occurrence."workspace_id" = workspace."id"
           AND occurrence."schedule_id" = schedule."id"
           AND occurrence."parent_id" = parent_profile."id"
          JOIN "alert_intents" AS alert
            ON alert."workspace_id" = occurrence."workspace_id"
           AND alert."subject_id" = occurrence."id"
          JOIN "background_jobs" AS job
            ON job."workspace_id" = alert."workspace_id"
           AND job."alert_intent_id" = alert."id"
          JOIN "notification_attempts" AS notification_attempt
            ON notification_attempt."workspace_id" = alert."workspace_id"
           AND notification_attempt."alert_intent_id" = alert."id"
           AND notification_attempt."recipient_user_id" = alert."recipient_user_id"
          JOIN "device_installations" AS installation
            ON installation."id" = notification_attempt."installation_id"
           AND installation."user_id" = notification_attempt."recipient_user_id"
          WHERE parent_user."id" = ${seedFixtureIds.users.parentAlpha}::uuid
            AND consent."id" = ${seedFixtureIds.consentRecords.granted}::uuid
            AND notification_attempt."id" = ${seedFixtureIds.attempts.accepted}::uuid
          LIMIT 1
        `;
        expect(persistedChain).toHaveLength(1);
        expect(persistedChain[0].attemptId).toBe(seedFixtureIds.attempts.accepted);

        const installations = await tx.deviceInstallation.findMany({
          where: { id: { in: Object.values(seedFixtureIds.devices) } },
        });
        expect(installations).toHaveLength(3);
        expect(
          installations.every(
            (installation) =>
              installation.status === "INACTIVE" &&
              installation.fcmTokenCiphertext === null &&
              installation.fcmTokenHmac === null,
          ),
        ).toBe(true);

        const sessions = await tx.session.findMany({
          where: { id: { in: Object.values(seedFixtureIds.sessions) } },
        });
        expect(
          sessions.every(
            (session) =>
              session.revokedAt !== null &&
              session.expiresAt.getTime() <= session.revokedAt.getTime(),
          ),
        ).toBe(true);

        const jobs = await tx.backgroundJob.findMany({
          where: { id: { in: Object.values(seedFixtureIds.jobs) } },
        });
        expect(jobs).toHaveLength(7);
        expect(
          jobs
            .filter((job) => job.state === "PROCESSING")
            .every(
              (job) =>
                job.claimToken !== null &&
                job.leaseUntil !== null &&
                job.leaseUntil.getTime() > Date.now(),
            ),
        ).toBe(true);
        expect(
          jobs
            .filter((job) => job.state !== "PROCESSING")
            .every((job) => job.claimToken === null && job.leaseUntil === null),
        ).toBe(true);
        expect(
          jobs
            .filter((job) => job.state === "PENDING" || job.state === "RETRY_PENDING")
            .every((job) => job.dueAt.getTime() > Date.now()),
        ).toBe(true);
        const seededAttempts = await tx.notificationAttempt.findMany({
          where: { id: { in: Object.values(seedFixtureIds.attempts) } },
        });
        expect(seededAttempts).toHaveLength(Object.keys(seedFixtureIds.attempts).length);
        expect(seededAttempts.every((attempt) => attempt.providerMessageId === null)).toBe(true);

        const unrelatedDuringSeed = await tx.user.findUniqueOrThrow({
          where: { id: unrelated.id },
        });
        expect(unrelatedDuringSeed.displayName).toBe("Unrelated integration fixture");

        const second = await seedFixtures(tx);
        expect(second.created).toBe(0);
        expect(second.preserved).toBeGreaterThan(0);

        await tx.user.update({
          where: { id: seedFixtureIds.users.parentAlpha },
          data: { displayName: "User-edited synthetic fixture" },
        });
        const third = await seedFixtures(tx);
        expect(third.created).toBe(0);
        expect(third.modified).toBeGreaterThan(0);
        const preserved = await tx.user.findUniqueOrThrow({
          where: { id: seedFixtureIds.users.parentAlpha },
        });
        expect(preserved.displayName).toBe("User-edited synthetic fixture");
      });

      const seedUserAfter = await prisma.user.findUnique({
        where: { id: seedFixtureIds.users.parentAlpha },
      });
      if (seedUserBefore) {
        expect(seedUserAfter).toMatchObject({
          email: seedUserBefore.email,
          displayName: seedUserBefore.displayName,
        });
      } else {
        expect(seedUserAfter).toBeNull();
      }

      const unrelatedAfter = await prisma.user.findUniqueOrThrow({
        where: { id: unrelated.id },
      });
      expect(unrelatedAfter.displayName).toBe("Unrelated integration fixture");
    } finally {
      await prisma.user.delete({ where: { id: unrelated.id } });
    }
  });

  it("aborts on a stable seed ID that has a conflicting identity", async () => {
    const seedUserBefore = await prisma.user.findUnique({
      where: { id: seedFixtureIds.users.parentAlpha },
    });

    await runAndRollback(async (tx) => {
      if (seedUserBefore) {
        await tx.user.update({
          where: { id: seedFixtureIds.users.parentAlpha },
          data: { email: `temporary-conflict-${randomUUID()}@example.test` },
        });
      } else {
        await tx.user.create({
          data: {
            id: seedFixtureIds.users.parentAlpha,
            email: `temporary-conflict-${randomUUID()}@example.test`,
          },
        });
      }

      await expect(seedFixtures(tx)).rejects.toBeInstanceOf(SeedConflictError);
    });

    const seedUserAfter = await prisma.user.findUnique({
      where: { id: seedFixtureIds.users.parentAlpha },
    });
    expect(seedUserAfter?.email ?? null).toBe(seedUserBefore?.email ?? null);
  });

  it("rolls back earlier fixture inserts when a later identity conflict aborts seeding", async () => {
    const fixtureUserIds = Object.values(seedFixtureIds.users);
    expect(await prisma.user.count({ where: { id: { in: fixtureUserIds } } })).toBe(0);

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id: seedFixtureIds.users.adminBeta,
            email: `conflict-${randomUUID()}@example.test`,
          },
        });
        await seedFixtures(tx);
      }),
    ).rejects.toBeInstanceOf(SeedConflictError);

    expect(await prisma.user.count({ where: { id: { in: fixtureUserIds } } })).toBe(0);
    expect(
      await prisma.familyWorkspace.count({
        where: { id: { in: Object.values(seedFixtureIds.workspaces) } },
      }),
    ).toBe(0);
  });
});
