import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { seedFixtures, SeedConflictError } from "./seed-fixtures";
import {
  SeedSafetyError,
  validateConnectedDatabase,
  validateSeedConfiguration,
} from "./seed-safety";

const requiredMigrations = [
  "20261206082534_init_identity_auth",
  "20261206093603_add_family_membership_consent",
  "20261206112237_remove_redundant_parent_profile_key",
  "20261206120507_add_medication_scheduling_doses",
  "20261206122635_harden_medication_schedule_constraints",
  "20261206185628_add_alert_notification_infrastructure",
] as const;

function databaseErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return undefined;
}

async function seed(): Promise<void> {
  loadDotEnv({ path: resolve(__dirname, "../../.env"), override: false, quiet: true });

  const configuration = validateSeedConfiguration({
    target: process.env.CARE_CIRCLE_SEED_TARGET,
    nodeEnvironment: process.env.NODE_ENV,
    databaseUrl: process.env.DATABASE_URL,
    testDatabaseUrl: process.env.TEST_DATABASE_URL,
  });

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: configuration.databaseUrl }),
  });

  try {
    const identities = await prisma.$queryRaw<
      Array<{ databaseName: string; serverAddress: string | null; serverPort: number | null }>
    >`
      SELECT current_database() AS "databaseName",
             inet_server_addr()::text AS "serverAddress",
             inet_server_port() AS "serverPort"
    `;
    const identity = identities[0];
    if (!identity || identity.databaseName !== configuration.databaseName) {
      throw new SeedSafetyError(
        "Connected PostgreSQL database does not match the configured seed target.",
      );
    }
    validateConnectedDatabase(configuration.target, identity);

    const migrations = await prisma.$queryRaw<Array<{ migration_name: string }>>`
      SELECT migration_name
      FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    `;
    const appliedMigrations = new Set(migrations.map(({ migration_name }) => migration_name));
    if (requiredMigrations.some((migration) => !appliedMigrations.has(migration))) {
      throw new SeedSafetyError("Required database migrations are missing; refusing to seed.");
    }

    const summary = await prisma.$transaction((tx) => seedFixtures(tx), {
      maxWait: 5_000,
      timeout: 30_000,
    });

    console.info(
      `Seed completed for the verified ${configuration.target} target: ` +
        `created=${summary.created}, preserved=${summary.preserved}, ` +
        `modified-preserved=${summary.modified}` +
        (summary.modified === 0 ? "." : ` in ${Object.keys(summary.modifiedByTable).join(", ")}.`),
    );
  } finally {
    await prisma.$disconnect();
  }
}

function reportSeedFailure(error: unknown): void {
  if (error instanceof SeedConflictError) {
    console.error(error.message);
  } else if (error instanceof SeedSafetyError) {
    console.error(error.message);
  } else {
    const code = databaseErrorCode(error);
    const category = code ?? (error instanceof Error ? error.name : "UnknownError");
    console.error(`Seed failed (${category}); the seed transaction was not committed.`);
  }
  process.exitCode = 1;
}

if (require.main === module) {
  void seed().catch(reportSeedFailure);
}
