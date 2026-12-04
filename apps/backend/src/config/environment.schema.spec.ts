import { environmentSchema } from "./environment.schema";

function parse(input: Record<string, unknown>) {
  return environmentSchema.safeParse(input);
}

describe("environmentSchema", () => {
  it("accepts valid configuration", () => {
    const result = parse({
      NODE_ENV: "development",
      PORT: "3000",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      CORS_ORIGINS: "http://localhost:5173",
    });

    expect(result.success).toBe(true);
  });

  it("provides default values", () => {
    const result = parse({
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.nodeEnv).toBe("development");
      expect(result.data.port).toBe(3000);
      expect(result.data.corsOrigins).toEqual(["http://localhost:5173"]);
    }
  });

  it("rejects missing DATABASE_URL", () => {
    const result = parse({});

    expect(result.success).toBe(false);
  });

  it("rejects invalid PostgreSQL URLs", () => {
    const result = parse({
      DATABASE_URL: "mysql://carecircle@example.com/carecircle",
    });

    expect(result.success).toBe(false);
  });

  it("rejects unsupported NODE_ENV", () => {
    const result = parse({
      NODE_ENV: "staging",
      DATABASE_URL: "postgres://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid ports", () => {
    for (const port of ["0", "65536", "not-a-port"]) {
      const result = parse({
        PORT: port,
        DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      });

      expect(result.success).toBe(false);
    }
  });

  it("rejects invalid CORS origins", () => {
    const result = parse({
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      CORS_ORIGINS: "ftp://example.com",
    });

    expect(result.success).toBe(false);
  });

  it("accepts multiple valid CORS origins", () => {
    const result = parse({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      CORS_ORIGINS: "https://app.example.com,https://admin.example.com",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.corsOrigins).toEqual([
        "https://app.example.com",
        "https://admin.example.com",
      ]);
    }
  });

  it("requires explicit production CORS configuration", () => {
    const result = parse({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
    });

    expect(result.success).toBe(false);
  });
});
