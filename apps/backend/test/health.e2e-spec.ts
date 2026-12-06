import {
  BadRequestException,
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
  Post,
  Redirect,
  ServiceUnavailableException,
  StreamableFile,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { ApplicationError } from "../src/common/errors/application-error";
import { API_ERROR_CODES } from "../src/common/errors/error-codes";
import { RequestIdMiddleware } from "../src/common/middleware/request-id.middleware";
import { PaginatedResult, ApiResponseEnvelope } from "../src/common/types/api-response.types";
import { PrismaService } from "../src/database/prisma.service";
import { SkipResponseEnvelope } from "../src/common/decorators/skip-response-envelope.decorator";

@Controller("response-tests")
class ResponseTestController {
  @Get("ordinary")
  getOrdinary(): { value: string } {
    return { value: "ordinary" };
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
  };
  const prismaService = {
    checkConnection: jest.fn(),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.PORT = "3000";
    process.env.DATABASE_URL = "postgresql://carecircle:test-placeholder@127.0.0.1:5432/carecircle";
    process.env.CORS_ORIGINS = "http://localhost:5173";

    const { AppModule } = await import("../src/app.module");
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ResponseTestController],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaService)
      .compile();

    app = moduleRef.createNestApplication();
    const requestIdMiddleware = new RequestIdMiddleware();
    app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
    app.enableCors({ origin: "http://localhost:5173", credentials: true });
    app.setGlobalPrefix("api/v1");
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
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
