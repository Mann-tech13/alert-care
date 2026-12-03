import { Test } from "@nestjs/testing";
import { HealthController } from "./health.controller";

describe(HealthController.name, () => {
  let controller: HealthController;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile();

    controller = moduleRef.get(HealthController);
  });

  it("returns the documented liveness response", () => {
    expect(controller.getHealth()).toStrictEqual({
      status: "ok",
      service: "carecircle-api",
    });
  });
});
