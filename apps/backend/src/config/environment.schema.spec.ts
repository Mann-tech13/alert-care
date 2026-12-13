import { environmentSchema } from "./environment.schema";

const syntheticOtpKey = Buffer.alloc(32, 0x5a).toString("base64url");
const syntheticCsrfKey = Buffer.alloc(32, 0x24).toString("base64url");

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
      expect(result.data.emailProvider).toBe("disabled");
      expect(result.data.emailFromName).toBe("CareCircle");
      expect(result.data.emailTimeoutMs).toBe(10_000);
    }
  });

  it("requires Resend credentials and sender when Resend delivery is enabled", () => {
    const base = {
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      EMAIL_PROVIDER: "resend",
    };

    expect(parse(base).success).toBe(false);
    expect(
      parse({
        ...base,
        RESEND_API_KEY: "re_test_placeholder",
        EMAIL_FROM_ADDRESS: "no-reply@example.com",
      }).success,
    ).toBe(true);
  });

  it("accepts the local disabled-provider environment example without credentials", () => {
    const result = parse({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      EMAIL_PROVIDER: "disabled",
      RESEND_API_KEY: "",
      EMAIL_FROM_ADDRESS: "",
      EMAIL_FROM_NAME: "CareCircle",
      EMAIL_TIMEOUT_MS: "10000",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.resendApiKey).toBeUndefined();
      expect(result.data.emailFromAddress).toBeUndefined();
    }
  });

  it("requires production Resend delivery and refuses disabled or mock providers", () => {
    const production = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      CORS_ORIGINS: "https://app.example.com",
      RESEND_API_KEY: "re_test_placeholder",
      EMAIL_FROM_ADDRESS: "no-reply@example.com",
      AUTH_OTP_HMAC_KEY: syntheticOtpKey,
      AUTH_CSRF_HMAC_KEY: syntheticCsrfKey,
    };

    expect(parse(production).success).toBe(true);
    expect(parse({ ...production, EMAIL_PROVIDER: "disabled" }).success).toBe(false);
    expect(parse({ ...production, EMAIL_PROVIDER: "mock" }).success).toBe(false);
  });

  it("decodes a dedicated OTP key and rejects malformed or undersized encodings safely", () => {
    const base = {
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      AUTH_OTP_HMAC_KEY: syntheticOtpKey,
    };
    const valid = parse(base);

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.authOtpHmacKey).toEqual(Buffer.alloc(32, 0x5a));
    }

    for (const invalidKey of [
      "contains-secret-sentinel!",
      Buffer.alloc(31, 1).toString("base64url"),
    ]) {
      const result = parse({ ...base, AUTH_OTP_HMAC_KEY: invalidKey });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(JSON.stringify(result.error.issues)).not.toContain(invalidKey);
      }
    }
  });

  it("requires an OTP key in production but permits local authentication to remain disabled", () => {
    const production = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      CORS_ORIGINS: "https://app.example.com",
      RESEND_API_KEY: "re_test_placeholder",
      EMAIL_FROM_ADDRESS: "no-reply@example.com",
      AUTH_CSRF_HMAC_KEY: syntheticCsrfKey,
    };

    expect(parse(production).success).toBe(false);
    expect(parse({ ...production, AUTH_OTP_HMAC_KEY: syntheticOtpKey }).success).toBe(true);
    expect(
      parse({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      }).success,
    ).toBe(true);
  });

  it("rejects invalid sender addresses and unbounded email timeouts", () => {
    const base = {
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test_placeholder",
      EMAIL_FROM_ADDRESS: "no-reply@example.com",
    };

    expect(parse({ ...base, EMAIL_FROM_ADDRESS: "invalid-address" }).success).toBe(false);
    for (const timeout of ["999", "60001", "not-a-number", "1000.5"]) {
      expect(parse({ ...base, EMAIL_TIMEOUT_MS: timeout }).success).toBe(false);
    }
    expect(parse({ ...base, EMAIL_TIMEOUT_MS: "1000" }).success).toBe(true);
  });

  it("prevents Resend debug logging from exposing provider error details", () => {
    const result = parse({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://carecircle:local-placeholder@127.0.0.1:5432/carecircle",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test_placeholder",
      EMAIL_FROM_ADDRESS: "no-reply@example.com",
      RESEND_DEBUG: "true",
    });

    expect(result.success).toBe(false);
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
      RESEND_API_KEY: "re_test_placeholder",
      EMAIL_FROM_ADDRESS: "no-reply@example.com",
      AUTH_OTP_HMAC_KEY: syntheticOtpKey,
      AUTH_CSRF_HMAC_KEY: syntheticCsrfKey,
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

  it("requires a distinct CSRF key in production and validates trusted proxy addresses", () => {
    const input = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://carecircle:placeholder@localhost/carecircle",
      CORS_ORIGINS: "https://app.example.com",
      RESEND_API_KEY: "re_test_placeholder",
      EMAIL_FROM_ADDRESS: "no-reply@example.com",
      AUTH_OTP_HMAC_KEY: syntheticOtpKey,
    };
    expect(parse(input).success).toBe(false);
    expect(parse({ ...input, AUTH_CSRF_HMAC_KEY: syntheticOtpKey }).success).toBe(false);
    const valid = parse({
      ...input,
      AUTH_CSRF_HMAC_KEY: syntheticCsrfKey,
      TRUSTED_PROXY_IPS: "127.0.0.1,::1",
    });
    expect(valid.success && valid.data.trustedProxyIps).toEqual(["127.0.0.1", "::1"]);
    expect(
      parse({ ...input, AUTH_CSRF_HMAC_KEY: syntheticCsrfKey, TRUSTED_PROXY_IPS: "0.0.0.0/0" })
        .success,
    ).toBe(false);
  });
});
