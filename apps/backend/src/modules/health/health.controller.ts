import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { SkipResponseEnvelope } from "../../common/decorators/skip-response-envelope.decorator";
import { PrismaService } from "../../database/prisma.service";
import { AuthAccess } from "../auth/authentication.guard";

@Controller("health")
@AuthAccess("public")
@SkipResponseEnvelope()
@ApiTags("Health")
export class HealthController {
  constructor(private readonly prismaService: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "Check API liveness" })
  @ApiResponse({
    status: 200,
    description: "The API process is responsive.",
    schema: {
      type: "object",
      required: ["status", "service"],
      properties: {
        status: { type: "string", enum: ["ok"] },
        service: { type: "string", example: "carecircle-api" },
      },
    },
  })
  getHealth(): { status: "ok"; service: "carecircle-api" } {
    return {
      status: "ok",
      service: "carecircle-api",
    };
  }

  @Get("ready")
  @ApiOperation({ summary: "Check API and database readiness" })
  @ApiResponse({
    status: 200,
    description: "The API and database are ready.",
    schema: {
      type: "object",
      required: ["status", "service", "dependencies"],
      properties: {
        status: { type: "string", enum: ["ok"] },
        service: { type: "string", example: "carecircle-api" },
        dependencies: {
          type: "object",
          required: ["database"],
          properties: { database: { type: "string", enum: ["ok"] } },
        },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: "The database is unavailable.",
    schema: {
      type: "object",
      required: ["error", "meta"],
      properties: {
        error: {
          type: "object",
          required: ["code", "message", "details"],
          properties: {
            code: { type: "string", example: "TEMPORARILY_UNAVAILABLE" },
            message: { type: "string", example: "Service temporarily unavailable" },
            details: { type: "array", items: { type: "object" } },
          },
        },
        meta: {
          type: "object",
          required: ["requestId"],
          properties: { requestId: { type: "string", format: "uuid" } },
        },
      },
    },
  })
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
