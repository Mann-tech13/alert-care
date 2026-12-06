export type SeedTarget = "development" | "test";

export interface SeedConfiguration {
  target: SeedTarget;
  databaseUrl: string;
  databaseName: string;
  testDatabaseUrl?: string;
}

export interface ConnectedDatabaseIdentity {
  databaseName: string;
  serverAddress: string | null;
  serverPort: number | null;
}

export class SeedSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedSafetyError";
  }
}

const localHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const testDatabaseNames = new Set(["carecircle_test", "carecircle_migration_verify"]);

export function validateSeedConfiguration(input: {
  target: string | undefined;
  nodeEnvironment: string | undefined;
  databaseUrl: string | undefined;
  testDatabaseUrl: string | undefined;
}): SeedConfiguration {
  if (input.nodeEnvironment === "production") {
    throw new SeedSafetyError("Seeding is disabled in production.");
  }

  if (input.target !== "development" && input.target !== "test") {
    throw new SeedSafetyError("Set CARE_CIRCLE_SEED_TARGET to development or test explicitly.");
  }

  if (!input.databaseUrl) {
    throw new SeedSafetyError("DATABASE_URL is required for seeding.");
  }

  let url: URL;
  try {
    url = new URL(input.databaseUrl);
  } catch {
    throw new SeedSafetyError("DATABASE_URL must be a valid local PostgreSQL URL.");
  }

  if (
    (url.protocol !== "postgresql:" && url.protocol !== "postgres:") ||
    !localHosts.has(url.hostname.toLowerCase()) ||
    url.port !== "5432" ||
    !url.username ||
    !url.password
  ) {
    throw new SeedSafetyError(
      "Seeding only allows authenticated PostgreSQL TCP connections to local port 5432.",
    );
  }

  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!databaseName || databaseName.includes("/")) {
    throw new SeedSafetyError("DATABASE_URL must identify one allowed local database.");
  }

  if (input.target === "development") {
    if (input.nodeEnvironment === "test" || databaseName !== "carecircle") {
      throw new SeedSafetyError(
        "Development seeding is restricted to the local carecircle database.",
      );
    }

    return {
      target: input.target,
      databaseUrl: input.databaseUrl,
      databaseName,
      testDatabaseUrl: input.testDatabaseUrl,
    };
  }

  if (input.nodeEnvironment !== "test") {
    throw new SeedSafetyError("Test seeding requires NODE_ENV=test.");
  }

  if (!input.testDatabaseUrl || input.testDatabaseUrl !== input.databaseUrl) {
    throw new SeedSafetyError(
      "Test seeding requires DATABASE_URL to match the explicit TEST_DATABASE_URL.",
    );
  }

  let testUrl: URL;
  try {
    testUrl = new URL(input.testDatabaseUrl);
  } catch {
    throw new SeedSafetyError("TEST_DATABASE_URL must be a valid local PostgreSQL URL.");
  }

  if (
    !localHosts.has(testUrl.hostname.toLowerCase()) ||
    testUrl.port !== "5432" ||
    !testDatabaseNames.has(databaseName) ||
    decodeURIComponent(testUrl.pathname.slice(1)) !== databaseName
  ) {
    throw new SeedSafetyError(
      "Test seeding is restricted to the approved isolated local test databases.",
    );
  }

  return {
    target: input.target,
    databaseUrl: input.databaseUrl,
    databaseName,
    testDatabaseUrl: input.testDatabaseUrl,
  };
}

export function validateConnectedDatabase(
  target: SeedTarget,
  identity: ConnectedDatabaseIdentity,
): void {
  const allowedDatabaseNames =
    target === "development" ? new Set(["carecircle"]) : testDatabaseNames;

  if (
    !allowedDatabaseNames.has(identity.databaseName) ||
    identity.serverPort !== 5432 ||
    !identity.serverAddress ||
    !isPrivateDatabaseAddress(identity.serverAddress)
  ) {
    throw new SeedSafetyError(
      "Connected PostgreSQL identity does not match the approved local seed target.",
    );
  }
}

function isPrivateDatabaseAddress(address: string): boolean {
  const hostAddress = address.split("/")[0].toLowerCase();
  if (
    hostAddress === "::1" ||
    hostAddress.startsWith("fc") ||
    hostAddress.startsWith("fd") ||
    hostAddress.startsWith("fe80:")
  ) {
    return true;
  }

  const octets = hostAddress.split(".").map((octet) => Number(octet));
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }

  return (
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}
