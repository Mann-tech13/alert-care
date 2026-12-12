import { PrismaService } from "./prisma.service";
import type { EnvironmentConfig } from "../config/environment.schema";

const config: EnvironmentConfig = {
  nodeEnv: "test",
  port: 3000,
  databaseUrl: "postgresql://carecircle:test-placeholder@127.0.0.1:5432/carecircle",
  corsOrigins: ["http://localhost:5173"],
  emailProvider: "disabled",
  emailFromName: "CareCircle",
  emailTimeoutMs: 10_000,
  authOtpHmacKey: undefined,
};

class SlowPrismaService extends PrismaService {
  protected override async queryReadiness(): Promise<void> {
    await new Promise<void>(() => undefined);
  }
}

describe(PrismaService.name, () => {
  it("constructs one client without requiring an immediate database connection", () => {
    expect(() => new PrismaService(config)).not.toThrow();
  });

  it("disconnects the client during module shutdown", async () => {
    const service = new PrismaService(config);
    const disconnect = jest.spyOn(service, "$disconnect").mockResolvedValue(undefined);

    await service.onModuleDestroy();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("fails a readiness check when the query exceeds its timeout", async () => {
    const service = new SlowPrismaService(config);

    await expect(service.checkConnection(5)).rejects.toThrow("Database readiness check timed out");
    await service.$disconnect();
  });
});
