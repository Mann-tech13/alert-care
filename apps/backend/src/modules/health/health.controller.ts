import { Controller, Get, Res, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { PrismaService } from "../../database/prisma.service";

@Controller("health")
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
  async getReadiness(@Res({ passthrough: true }) response: Pick<Response, "setHeader">): Promise<{
    status: "ok";
    service: "carecircle-api";
    dependencies: { database: "ok" };
  }> {
    try {
      await this.prismaService.checkConnection();
    } catch {
      const requestId = randomUUID();
      response.setHeader("X-Request-Id", requestId);
      throw new ServiceUnavailableException({
        error: {
          code: "TEMPORARILY_UNAVAILABLE",
          message: "Service temporarily unavailable",
          details: [],
        },
        meta: { requestId },
      });
    }

    return {
      status: "ok",
      service: "carecircle-api",
      dependencies: { database: "ok" },
    };
  }
}
