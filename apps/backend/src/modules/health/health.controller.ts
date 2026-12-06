import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { SkipResponseEnvelope } from "../../common/decorators/skip-response-envelope.decorator";
import { PrismaService } from "../../database/prisma.service";

@Controller("health")
@SkipResponseEnvelope()
export class HealthController {
  constructor(private readonly prismaService: PrismaService) {}

  @Get()
  getHealth(): { status: "ok"; service: "carecircle-api" } {
    return {
      status: "ok",
      service: "carecircle-api",
    };
  }

  @Get("ready")
  async getReadiness(): Promise<{
    status: "ok";
    service: "carecircle-api";
    dependencies: { database: "ok" };
  }> {
    try {
      await this.prismaService.checkConnection();
    } catch {
      throw new ServiceUnavailableException();
    }

    return {
      status: "ok",
      service: "carecircle-api",
      dependencies: { database: "ok" },
    };
  }
}
