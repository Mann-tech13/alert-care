import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Head,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  INestApplication,
  NotFoundException,
  Param,
  Post,
  Redirect,
  ServiceUnavailableException,
  StreamableFile,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Type } from "class-transformer";
import { IsEmail, IsString, MinLength, ValidateNested } from "class-validator";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { ApplicationError } from "../src/common/errors/application-error";
import { API_ERROR_CODES } from "../src/common/errors/error-codes";
import { RequestContextStore } from "../src/common/context/request-context";
import { StructuredLogger } from "../src/common/logging/structured-logger";
import { RequestIdMiddleware } from "../src/common/middleware/request-id.middleware";
import { setupSwaggerDocumentation } from "../src/common/swagger/swagger.config";
import { PaginatedResult, ApiResponseEnvelope } from "../src/common/types/api-response.types";
import { PrismaService } from "../src/database/prisma.service";
import { SkipResponseEnvelope } from "../src/common/decorators/skip-response-envelope.decorator";
import { AuthAccess } from "../src/modules/auth/authentication.guard";

class ValidationEntryDto {
  @IsString()
  name!: string;
}

class ValidationDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(32)
  password!: string;

  @ValidateNested({ each: true })
  @Type(() => ValidationEntryDto)
  entries!: ValidationEntryDto[];
}

@Controller("response-tests")
@AuthAccess("public")
class ResponseTestController {
  constructor(private readonly requestContext: RequestContextStore) {}

  @Get("ordinary")
  getOrdinary(): { value: string } {
    return { value: "ordinary" };
  }

  @Get("context/:speed")
  async getContext(@Param("speed") speed: string): Promise<{ requestId: string | undefined }> {
    await new Promise((resolve) => setTimeout(resolve, speed === "slow" ? 20 : 1));
    return { requestId: this.requestContext.getRequestId() };
  }

  @Get("users/:userId")
  getUser(): { found: boolean } {
    return { found: true };
  }

  @Post("validate")
  validate(@Body() body: ValidationDto): ValidationDto {
    return body;
  }

  @Get("array")
  getArray(): number[] {
    return [1, 2];
  }

  @Get("null")
  getNull(): null {
    return null;
  }

  @Get("page")
  getPage(): PaginatedResult<{ id: string }> {
    return new PaginatedResult([{ id: "one" }], {
      nextCursor: null,
      hasMore: false,
    });
  }

  @Get("envelope-lookalike")
  getEnvelopeLookalike(): { data: string; meta: { requestId: string } } {
    return {
      data: "ordinary-object",
      meta: { requestId: "not-an-api-envelope-instance" },
    };
  }

  @Get("already-enveloped")
  getAlreadyEnveloped(): ApiResponseEnvelope<{ id: string }> {
    return new ApiResponseEnvelope(
      { id: "one" },
      { requestId: "controller-request-id-is-not-trusted" },
    );
  }

  @Post("created")
  @Header("X-Controller-Header", "preserved")
  create(): { created: boolean } {
    return { created: true };
  }

  @Get("no-content")
  @HttpCode(HttpStatus.NO_CONTENT)
  getNoContent(): { mustNotBeSent: boolean } {
    return { mustNotBeSent: true };
  }

  @Head("head")
  head(): { mustNotBeSent: boolean } {
    return { mustNotBeSent: true };
  }

  @Get("redirect")
  @SkipResponseEnvelope()
  @Redirect("/api/v1/response-tests/ordinary", HttpStatus.FOUND)
  redirect(): void {}

  @Get("file")
  @Header("Content-Type", "application/octet-stream")
  getFile(): StreamableFile {
    return new StreamableFile(Buffer.from("file-content"));
  }

  @Get("bad-request")
  badRequest(): never {
    throw new BadRequestException("private exception text");
  }

  @Get("unauthorized")
  unauthorized(): never {
    throw new UnauthorizedException("private exception text");
  }

  @Get("forbidden")
  forbidden(): never {
    throw new ForbiddenException("private exception text");
  }

  @Get("not-found")
  notFound(): never {
    throw new NotFoundException("private exception text");
  }

  @Get("conflict")
  conflict(): never {
    throw new ConflictException("private exception text");
  }

  @Get("unprocessable")
  unprocessable(): never {
    throw new UnprocessableEntityException("private exception text");
  }

  @Get("rate-limited")
  rateLimited(): never {
    throw new HttpException("private exception text", HttpStatus.TOO_MANY_REQUESTS);
  }

  @Get("unavailable")
  unavailable(): never {
    throw new ServiceUnavailableException("private exception text");
  }

  @Get("internal")
  internal(): never {
    throw new Error("SQL statement and private secret");
  }

  @Get("application-error")
  applicationError(): never {
    throw new ApplicationError({
      code: API_ERROR_CODES.INVALID_INPUT,
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      publicMessage: "The request is invalid",
      details: [{ field: "name", code: "REQUIRED", message: "This field is required" }],
    });
  }
}

describe("Health endpoint (e2e)", () => {
  let app: INestApplication;
  const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
    DATABASE_URL: process.env.DATABASE_URL,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM_ADDRESS: process.env.EMAIL_FROM_ADDRESS,
    EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME,
    EMAIL_TIMEOUT_MS: process.env.EMAIL_TIMEOUT_MS,
    RESEND_DEBUG: process.env.RESEND_DEBUG,
    AUTH_OTP_HMAC_KEY: process.env.AUTH_OTP_HMAC_KEY,
  };
  const prismaService = {
    checkConnection: jest.fn(),
  };
  const structuredLogger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.PORT = "3000";
    process.env.DATABASE_URL = "postgresql://carecircle:test-placeholder@127.0.0.1:5432/carecircle";
    process.env.CORS_ORIGINS = "http://localhost:5173";
    process.env.EMAIL_PROVIDER = "disabled";
    process.env.RESEND_API_KEY = "re_test_placeholder";
    process.env.EMAIL_FROM_ADDRESS = "no-reply@example.com";
    process.env.EMAIL_FROM_NAME = "CareCircle";
    process.env.EMAIL_TIMEOUT_MS = "10000";
    process.env.RESEND_DEBUG = "false";
    process.env.AUTH_OTP_HMAC_KEY = Buffer.alloc(32, 0x42).toString("base64url");

    const { AppModule } = await import("../src/app.module");
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ResponseTestController],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaService)
      .overrideProvider(StructuredLogger)
      .useValue(structuredLogger)
      .compile();

    app = moduleRef.createNestApplication();
    const requestIdMiddleware = app.get(RequestIdMiddleware);
    app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
    app.enableCors({
      origin: "http://localhost:5173",
      credentials: true,
      exposedHeaders: ["X-Request-Id"],
    });
    app.setGlobalPrefix("api/v1");
    setupSwaggerDocumentation(app, "test");
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    for (const [name, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  it("GET /api/v1/health returns the liveness response", async () => {
    const response = await request(app.getHttpServer()).get("/api/v1/health").expect(200);
    expect(response.body).toEqual({ status: "ok", service: "carecircle-api" });
    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
  });

  it("serves Swagger UI and OpenAPI JSON outside the versioned API prefix", async () => {
    const ui = await request(app.getHttpServer()).get("/api/docs").expect(200);
    expect(ui.headers["content-type"]).toContain("text/html");
    expect(ui.text).toContain("swagger-ui");

    const response = await request(app.getHttpServer()).get("/api/docs-json").expect(200);
    expect(response.body.info).toMatchObject({
      title: "CareCircle API",
      description: "CareCircle family medication reminder and coordination API.",
      version: "1.0.0",
    });

    expect(response.body.servers).toEqual([{ url: "/", description: "Current host" }]);
    expect(response.body.tags).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Health" })]),
    );
    expect(response.body.paths).toHaveProperty("/api/v1/health");
    expect(response.body.paths).toHaveProperty("/api/v1/health/ready");
    expect(response.body.paths).not.toHaveProperty("/api/v1/api/v1/health");
    expect(response.body.paths["/api/v1/health/ready"].get.responses).toHaveProperty("503");
    expect(
      response.body.paths["/api/v1/health"].get.responses["200"].content["application/json"].schema
        .required,
    ).toEqual(["status", "service"]);
    expect(
      response.body.paths["/api/v1/health/ready"].get.responses["200"].content["application/json"]
        .schema.required,
    ).toEqual(["status", "service", "dependencies"]);
    expect(
      response.body.paths["/api/v1/health/ready"].get.responses["503"].content["application/json"]
        .schema.required,
    ).toEqual(["error", "meta"]);
    expect(response.body.paths).not.toHaveProperty("/api/docs-yaml");
  });

  it.each([
    ["post", "/auth/login"],
    ["post", "/auth/session"],
    ["post", "/auth/session/issue"],
    ["post", "/auth/session/refresh"],
    ["get", "/me/sessions"],
    ["delete", "/me/sessions/123e4567-e89b-42d3-a456-426614174000"],
  ] as const)("keeps %s %s unavailable", async (method, path) => {
    const response = await request(app.getHttpServer())[method](`/api/v1${path}`).expect(404);
    expect(response.headers).not.toHaveProperty("set-cookie");
  });

  it("requires authentication on protected account endpoints", async () => {
    for (const path of ["/api/v1/me", "/api/v1/auth/sessions"]) {
      const result = await request(app.getHttpServer()).get(path).expect(401);
      expect(result.headers["cache-control"]).toBe("no-store");
    }
  });

  it("does not register Swagger UI, JSON, or YAML routes in production", async () => {
    const moduleRef = await Test.createTestingModule({}).compile();
    const productionApp = moduleRef.createNestApplication();
    productionApp.setGlobalPrefix("api/v1");
    setupSwaggerDocumentation(productionApp, "production");
    await productionApp.init();

    try {
      await request(productionApp.getHttpServer()).get("/api/docs").expect(404);
      await request(productionApp.getHttpServer()).get("/api/docs-json").expect(404);
      await request(productionApp.getHttpServer()).get("/api/docs-yaml").expect(404);
    } finally {
      await productionApp.close();
    }
  });

  it("isolates request IDs across concurrent asynchronous requests", async () => {
    const [slow, fast] = await Promise.all([
      request(app.getHttpServer()).get("/api/v1/response-tests/context/slow").expect(200),
      request(app.getHttpServer()).get("/api/v1/response-tests/context/fast").expect(200),
    ]);

    expect(slow.body.data.requestId).toBe(slow.headers["x-request-id"]);
    expect(fast.body.data.requestId).toBe(fast.headers["x-request-id"]);
    expect(slow.body.data.requestId).not.toBe(fast.body.data.requestId);
    const requestLogs = structuredLogger.info.mock.calls.map(([fields]) => fields);
    expect(requestLogs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "http.request.completed",
          requestId: slow.headers["x-request-id"],
        }),
        expect.objectContaining({
          event: "http.request.completed",
          requestId: fast.headers["x-request-id"],
        }),
      ]),
    );
  });

  it("rejects unknown and invalid nested DTO fields without exposing submitted values", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/v1/response-tests/validate")
      .send({
        email: "not-an-email-private-value",
        password: "short-password-secret",
        entries: [{ name: 7 }, { name: "valid", extra: "nested-secret" }],
        unexpectedSecret: "unknown-secret-value",
      })
      .expect(400);

    expect(response.body.error.code).toBe("INVALID_INPUT");
    expect(response.body.error.message).toBe("Invalid input");
    expect(response.body.error.details).toEqual([
      { field: "email", code: "INVALID_VALUE", message: "Invalid value" },
      { field: "entries[0].name", code: "INVALID_VALUE", message: "Invalid value" },
      { field: "entries[1].extra", code: "UNKNOWN_FIELD", message: "Unknown field" },
      { field: "password", code: "INVALID_VALUE", message: "Invalid value" },
      { field: "unexpectedSecret", code: "UNKNOWN_FIELD", message: "Unknown field" },
    ]);
    expect(JSON.stringify(response.body)).not.toMatch(
      /private-value|password-secret|nested-secret|unknown-secret-value/i,
    );
    const loggedFields = [
      ...structuredLogger.info.mock.calls,
      ...structuredLogger.warn.mock.calls,
      ...structuredLogger.error.mock.calls,
    ];
    expect(JSON.stringify(loggedFields)).not.toMatch(
      /private-value|password-secret|nested-secret|unknown-secret-value/i,
    );
  });

  it("does not implicitly convert DTO values", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/v1/response-tests/validate")
      .send({
        email: "person@example.com",
        password: "this-is-a-long-enough-password-string",
        entries: "not-array",
      })
      .expect(400);

    expect(response.body.error.code).toBe("INVALID_INPUT");
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "entries", code: "INVALID_VALUE" }),
      ]),
    );
  });

  it("GET /api/v1/health/ready returns 200 when the database is reachable", async () => {
    prismaService.checkConnection.mockResolvedValue(undefined);

    const response = await request(app.getHttpServer()).get("/api/v1/health/ready").expect(200);
    expect(response.body).toEqual({
      status: "ok",
      service: "carecircle-api",
      dependencies: { database: "ok" },
    });
    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
  });

  it("GET /api/v1/health/ready returns a sanitized 503 on database failure", async () => {
    prismaService.checkConnection.mockRejectedValue(new Error("private connection details"));

    const response = await request(app.getHttpServer()).get("/api/v1/health/ready").expect(503);

    expect(response.body).toEqual({
      error: {
        code: "TEMPORARILY_UNAVAILABLE",
        message: "Service temporarily unavailable",
        details: [],
      },
      meta: { requestId: response.headers["x-request-id"] },
    });
    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
    expect(JSON.stringify(response.body)).not.toContain("private connection details");
  });

  it("keeps liveness independent when readiness fails", async () => {
    prismaService.checkConnection.mockRejectedValue(new Error("database unavailable"));

    await request(app.getHttpServer())
      .get("/api/v1/health")
      .expect(200)
      .expect({ status: "ok", service: "carecircle-api" });
  });

  it("wraps ordinary, array, null, and explicitly paginated success responses", async () => {
    const ordinary = await request(app.getHttpServer())
      .get("/api/v1/response-tests/ordinary")
      .expect(200);
    expect(ordinary.body).toEqual({
      data: { value: "ordinary" },
      meta: { requestId: ordinary.headers["x-request-id"] },
    });

    const array = await request(app.getHttpServer())
      .get("/api/v1/response-tests/array")
      .expect(200);
    expect(array.body.data).toEqual([1, 2]);

    const nullResponse = await request(app.getHttpServer())
      .get("/api/v1/response-tests/null")
      .expect(200);
    expect(nullResponse.body.data).toBeNull();

    const page = await request(app.getHttpServer()).get("/api/v1/response-tests/page").expect(200);
    expect(page.body).toEqual({
      data: [{ id: "one" }],
      page: { nextCursor: null, hasMore: false },
      meta: { requestId: page.headers["x-request-id"] },
    });
  });

  it("does not mistake similarly shaped objects for explicit envelopes", async () => {
    const lookalike = await request(app.getHttpServer())
      .get("/api/v1/response-tests/envelope-lookalike")
      .expect(200);
    expect(lookalike.body).toEqual({
      data: {
        data: "ordinary-object",
        meta: { requestId: "not-an-api-envelope-instance" },
      },
      meta: { requestId: lookalike.headers["x-request-id"] },
    });

    const envelope = await request(app.getHttpServer())
      .get("/api/v1/response-tests/already-enveloped")
      .expect(200);
    expect(envelope.body).toEqual({
      data: { id: "one" },
      meta: { requestId: envelope.headers["x-request-id"] },
    });
  });

  it("preserves HTTP 201, controller headers, and request identifiers", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/v1/response-tests/created")
      .expect(201);

    expect(response.headers["x-controller-header"]).toBe("preserved");
    expect(response.body).toEqual({
      data: { created: true },
      meta: { requestId: response.headers["x-request-id"] },
    });
  });

  it("does not send bodies for 204 or HEAD responses", async () => {
    const noContent = await request(app.getHttpServer())
      .get("/api/v1/response-tests/no-content")
      .expect(204);
    expect(noContent.text ?? "").toBe("");
    expect(noContent.headers["x-request-id"]).toMatch(UUID_PATTERN);

    const head = await request(app.getHttpServer()).head("/api/v1/response-tests/head").expect(200);
    expect(head.text ?? "").toBe("");
    expect(head.headers["x-request-id"]).toMatch(UUID_PATTERN);
  });

  it("preserves redirect and file responses", async () => {
    const redirect = await request(app.getHttpServer())
      .get("/api/v1/response-tests/redirect")
      .expect(302);
    expect(redirect.headers.location).toBe("/api/v1/response-tests/ordinary");

    const file = await request(app.getHttpServer()).get("/api/v1/response-tests/file").expect(200);
    expect(file.headers["content-type"]).toContain("application/octet-stream");
    expect(file.body).toEqual(Buffer.from("file-content"));
  });

  it.each([
    ["/response-tests/bad-request", 400, "INVALID_INPUT", "Invalid input"],
    ["/response-tests/unauthorized", 401, "UNAUTHENTICATED", "Authentication required"],
    ["/response-tests/forbidden", 403, "FORBIDDEN_ROLE", "Forbidden"],
    ["/response-tests/not-found", 404, "NOT_FOUND", "Resource not found"],
    ["/response-tests/conflict", 409, "CONFLICT", "Conflict"],
    ["/response-tests/unprocessable", 422, "INVALID_INPUT", "Invalid input"],
    ["/response-tests/rate-limited", 429, "RATE_LIMITED", "Too many requests"],
    [
      "/response-tests/unavailable",
      503,
      "TEMPORARILY_UNAVAILABLE",
      "Service temporarily unavailable",
    ],
  ])("returns a safe error envelope for %s", async (path, status, code, message) => {
    const response = await request(app.getHttpServer()).get(`/api/v1${path}`).expect(status);

    expect(response.body).toEqual({
      error: { code, message, details: [] },
      meta: { requestId: response.headers["x-request-id"] },
    });
    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
    expect(JSON.stringify(response.body)).not.toContain("private exception text");
  });

  it("sanitizes unexpected runtime errors", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/response-tests/internal")
      .expect(500);

    expect(response.body).toEqual({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "Internal server error",
        details: [],
      },
      meta: { requestId: response.headers["x-request-id"] },
    });
    expect(JSON.stringify(response.body)).not.toMatch(/SQL statement|private secret|stack/i);
  });

  it("returns explicitly supplied safe application error details", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/response-tests/application-error")
      .expect(422);

    expect(response.body).toEqual({
      error: {
        code: "INVALID_INPUT",
        message: "The request is invalid",
        details: [{ field: "name", code: "REQUIRED", message: "This field is required" }],
      },
      meta: { requestId: response.headers["x-request-id"] },
    });
  });

  it("ignores and replaces client-supplied request IDs", async () => {
    for (const suppliedId of [
      "not a UUID",
      "unsafe/id",
      "x".repeat(512),
      "00000000-0000-4000-8000-000000000000",
    ]) {
      const response = await request(app.getHttpServer())
        .get("/api/v1/response-tests/ordinary")
        .set("X-Request-Id", suppliedId)
        .expect(200);

      expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
      expect(response.headers["x-request-id"]).not.toBe(suppliedId);
      expect(response.body.meta.requestId).toBe(response.headers["x-request-id"]);
    }
  });

  it("adds a request ID to CORS preflight responses", async () => {
    const response = await request(app.getHttpServer())
      .options("/api/v1/health")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "GET")
      .expect(204);

    expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
    expect(response.text ?? "").toBe("");
  });

  it("exposes the request ID header to allowed CORS clients", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/response-tests/users/private-route-value")
      .set("Origin", "http://localhost:5173")
      .expect(200);

    expect(response.headers["access-control-expose-headers"]).toContain("X-Request-Id");
    expect(structuredLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "http.request.completed",
        method: "GET",
        route: "/api/v1/response-tests/users/:userId",
      }),
    );
    expect(JSON.stringify(structuredLogger.info.mock.calls)).not.toContain("private-route-value");
  });

  it("logs an unmatched 404 without recording the requested URL", async () => {
    await request(app.getHttpServer()).get("/api/v1/unmatched-private-route").expect(404);

    expect(structuredLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "http.request.completed",
        route: "unmatched",
        statusCode: 404,
      }),
    );
    expect(JSON.stringify(structuredLogger.info.mock.calls)).not.toContain(
      "unmatched-private-route",
    );
  });
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
