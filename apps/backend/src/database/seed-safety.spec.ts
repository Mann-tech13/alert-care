import { validateConnectedDatabase, validateSeedConfiguration } from "./seed-safety";

const developmentUrl = "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle";
const testUrl = "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle_test";

describe("seed safety configuration", () => {
  it("requires an explicit development target and allows only the local development database", () => {
    expect(
      validateSeedConfiguration({
        target: "development",
        nodeEnvironment: "development",
        databaseUrl: developmentUrl,
        testDatabaseUrl: testUrl,
      }),
    ).toMatchObject({ target: "development", databaseName: "carecircle" });

    expect(() =>
      validateSeedConfiguration({
        target: undefined,
        nodeEnvironment: "development",
        databaseUrl: developmentUrl,
        testDatabaseUrl: undefined,
      }),
    ).toThrow("Set CARE_CIRCLE_SEED_TARGET");

    expect(() =>
      validateSeedConfiguration({
        target: "development",
        nodeEnvironment: "production",
        databaseUrl: developmentUrl,
        testDatabaseUrl: undefined,
      }),
    ).toThrow("disabled in production");

    expect(() =>
      validateSeedConfiguration({
        target: "development",
        nodeEnvironment: "development",
        databaseUrl: testUrl,
        testDatabaseUrl: testUrl,
      }),
    ).toThrow("local carecircle database");
  });

  it("requires the explicit test path and an approved isolated database", () => {
    expect(
      validateSeedConfiguration({
        target: "test",
        nodeEnvironment: "test",
        databaseUrl: testUrl,
        testDatabaseUrl: testUrl,
      }),
    ).toMatchObject({ target: "test", databaseName: "carecircle_test" });

    const scratchUrl =
      "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle_migration_verify";
    expect(
      validateSeedConfiguration({
        target: "test",
        nodeEnvironment: "test",
        databaseUrl: scratchUrl,
        testDatabaseUrl: scratchUrl,
      }),
    ).toMatchObject({ target: "test", databaseName: "carecircle_migration_verify" });

    expect(() =>
      validateSeedConfiguration({
        target: "test",
        nodeEnvironment: "development",
        databaseUrl: testUrl,
        testDatabaseUrl: testUrl,
      }),
    ).toThrow("NODE_ENV=test");

    expect(() =>
      validateSeedConfiguration({
        target: "test",
        nodeEnvironment: "test",
        databaseUrl: developmentUrl,
        testDatabaseUrl: developmentUrl,
      }),
    ).toThrow("approved isolated local test databases");

    expect(() =>
      validateSeedConfiguration({
        target: "test",
        nodeEnvironment: "test",
        databaseUrl: testUrl,
        testDatabaseUrl: undefined,
      }),
    ).toThrow("explicit TEST_DATABASE_URL");
  });

  it("rejects remote hosts and non-default ports before connecting", () => {
    expect(() =>
      validateSeedConfiguration({
        target: "development",
        nodeEnvironment: "development",
        databaseUrl: "postgresql://user:pass@db.example.test:5432/carecircle",
        testDatabaseUrl: undefined,
      }),
    ).toThrow("local port 5432");

    expect(() =>
      validateSeedConfiguration({
        target: "development",
        nodeEnvironment: "development",
        databaseUrl: "postgresql://user:pass@127.0.0.1:5433/carecircle",
        testDatabaseUrl: undefined,
      }),
    ).toThrow("local port 5432");
  });

  it("checks the connected database name, server address, and PostgreSQL port", () => {
    expect(() =>
      validateConnectedDatabase("development", {
        databaseName: "carecircle",
        serverAddress: "172.18.0.2/32",
        serverPort: 5432,
      }),
    ).not.toThrow();

    expect(() =>
      validateConnectedDatabase("development", {
        databaseName: "carecircle_test",
        serverAddress: "172.20.0.2",
        serverPort: 5432,
      }),
    ).toThrow("Connected PostgreSQL identity");

    expect(() =>
      validateConnectedDatabase("test", {
        databaseName: "carecircle_test",
        serverAddress: "203.0.113.8",
        serverPort: 5432,
      }),
    ).toThrow("Connected PostgreSQL identity");
  });
});
