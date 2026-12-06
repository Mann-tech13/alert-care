import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseDotEnv } from "dotenv";

export function assertIsolatedTestDatabase(testDatabaseUrl: string | undefined): string {
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated local test database");
  }

  const testUrl = new URL(testDatabaseUrl);
  if (
    !["127.0.0.1", "localhost", "::1"].includes(testUrl.hostname.toLowerCase()) ||
    testUrl.port !== "5432" ||
    !decodeURIComponent(testUrl.pathname.slice(1)).endsWith("_test")
  ) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated local *_test database");
  }

  const backendEnvPath = resolve(__dirname, "../../.env");
  try {
    const developmentUrlValue = parseDotEnv(readFileSync(backendEnvPath, "utf8")).DATABASE_URL;
    if (developmentUrlValue) {
      const developmentUrl = new URL(developmentUrlValue);
      if (
        developmentUrl.hostname === testUrl.hostname &&
        developmentUrl.port === testUrl.port &&
        developmentUrl.pathname === testUrl.pathname
      ) {
        throw new Error("TEST_DATABASE_URL must not point to the development database");
      }
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "TEST_DATABASE_URL must not point to the development database"
    ) {
      throw error;
    }
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "ENOENT"
    ) {
      throw error;
    }
  }

  return testDatabaseUrl;
}
