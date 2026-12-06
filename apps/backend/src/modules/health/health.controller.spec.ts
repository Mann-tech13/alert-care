import { Test } from "@nestjs/testing";
import { PrismaService } from "../../database/prisma.service";
import { HealthController } from "./health.controller";

describe(HealthController.name, () => {
  let controller: HealthController;
  const prismaService = {
    checkConnection: jest.fn(),
  };

  beforeEach(async () => {
    prismaService.checkConnection.mockReset();
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: PrismaService, useValue: prismaService }],
    }).compile();

    controller = moduleRef.get(HealthController);
  });

  it("returns the documented liveness response", () => {
    expect(controller.getHealth()).toStrictEqual({
      status: "ok",
      service: "carecircle-api",
    });
  });

  it("reports database readiness when the connection check succeeds", async () => {
    prismaService.checkConnection.mockResolvedValue(undefined);

    await expect(controller.getReadiness()).resolves.toEqual({
      status: "ok",
      service: "carecircle-api",
      dependencies: { database: "ok" },
    });
  });

  it("returns a generic unavailable error when the connection check fails", async () => {
    prismaService.checkConnection.mockRejectedValue(new Error("private connection details"));

    await expect(controller.getReadiness()).rejects.toMatchObject({ status: 503 });
  });
});
