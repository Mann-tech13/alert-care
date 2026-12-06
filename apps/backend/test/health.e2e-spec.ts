import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { PrismaService } from "../src/database/prisma.service";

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
    })
      .overrideProvider(PrismaService)
      .useValue(prismaService)
      .compile();

    app = moduleRef.createNestApplication();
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
    await request(app.getHttpServer()).get("/api/v1/health").expect(200).expect({
      status: "ok",
      service: "carecircle-api",
    });
  });

  it("GET /api/v1/health/ready returns 200 when the database is reachable", async () => {
    prismaService.checkConnection.mockResolvedValue(undefined);

    await request(app.getHttpServer())
      .get("/api/v1/health/ready")
      .expect(200)
      .expect({
        status: "ok",
        service: "carecircle-api",
        dependencies: { database: "ok" },
      });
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
      meta: { requestId: expect.any(String) },
    });
    expect(response.headers["x-request-id"]).toEqual(expect.any(String));
    expect(JSON.stringify(response.body)).not.toContain("private connection details");
  });

  it("keeps liveness independent when readiness fails", async () => {
    prismaService.checkConnection.mockRejectedValue(new Error("database unavailable"));

    await request(app.getHttpServer())
      .get("/api/v1/health")
      .expect(200)
      .expect({ status: "ok", service: "carecircle-api" });
  });
});
