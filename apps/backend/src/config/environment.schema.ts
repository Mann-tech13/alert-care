import { z } from "zod";
import { isIP } from "node:net";

export type NodeEnvironment = "development" | "test" | "production";

export interface EnvironmentConfig {
  nodeEnv: NodeEnvironment;
  port: number;
  databaseUrl: string;
  corsOrigins: string[];
  emailProvider: "disabled" | "resend";
  resendApiKey?: string;
  emailFromAddress?: string;
  emailFromName: string;
  emailTimeoutMs: number;
  authOtpHmacKey?: Buffer;
  authCsrfHmacKey?: Buffer;
  trustedProxyIps?: string[];
}

const postgresUrlSchema = z
  .string({
    error: "DATABASE_URL is required",
  })
  .min(1, "DATABASE_URL is required")
  .url("DATABASE_URL must be a valid PostgreSQL connection URL")
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "postgresql:" || protocol === "postgres:";
    } catch {
      return false;
    }
  }, "DATABASE_URL must use the postgresql or postgres protocol");

const portSchema = z.preprocess(
  (value) => (value === undefined || value === "" ? 3000 : value),
  z.coerce
    .number({
      error: "PORT must be a valid integer between 1 and 65535",
    })
    .int("PORT must be a valid integer between 1 and 65535")
    .min(1, "PORT must be between 1 and 65535")
    .max(65535, "PORT must be between 1 and 65535"),
);

const nodeEnvironmentSchema = z
  .enum(["development", "test", "production"], {
    error: "NODE_ENV must be one of: development, test, or production",
  })
  .default("development");

const emailProviderSchema = z.enum(["disabled", "resend"]).optional();
const emailTimeoutSchema = z.preprocess(
  (value) => (value === undefined || value === "" ? 10_000 : value),
  z.coerce
    .number({
      error: "EMAIL_TIMEOUT_MS must be an integer from 1000 through 60000",
    })
    .int("EMAIL_TIMEOUT_MS must be an integer from 1000 through 60000")
    .min(1000, "EMAIL_TIMEOUT_MS must be from 1000 through 60000")
    .max(60000, "EMAIL_TIMEOUT_MS must be from 1000 through 60000"),
);
const optionalEmailValue = (schema: z.ZodType<string>) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    schema.optional(),
  );
const optionalOtpHmacKey = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().optional(),
);

const rawEnvironmentSchema = z.object({
  NODE_ENV: nodeEnvironmentSchema,
  PORT: portSchema,
  DATABASE_URL: postgresUrlSchema,
  CORS_ORIGINS: z.string().optional(),
  EMAIL_PROVIDER: emailProviderSchema,
  RESEND_DEBUG: z.string().optional(),
  RESEND_API_KEY: optionalEmailValue(z.string().trim().min(1)),
  EMAIL_FROM_ADDRESS: optionalEmailValue(z.string().trim().email()),
  EMAIL_FROM_NAME: optionalEmailValue(
    z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine(
        (value) => !/[<>,"\\\r\n]/.test(value),
        "EMAIL_FROM_NAME contains unsupported characters",
      ),
  ),
  EMAIL_TIMEOUT_MS: emailTimeoutSchema,
  AUTH_OTP_HMAC_KEY: optionalOtpHmacKey,
  AUTH_CSRF_HMAC_KEY: optionalOtpHmacKey,
  TRUSTED_PROXY_IPS: z.string().optional(),
});

function decodeOtpHmacKey(value: string): Buffer | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return undefined;
  }
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value || decoded.byteLength < 32) {
    return undefined;
  }
  return decoded;
}

export type RawEnvironment = z.input<typeof rawEnvironmentSchema>;

function parseCorsOrigins(value: string | undefined): string[] {
  if (!value || value.trim() === "") {
    return [];
  }

  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export const environmentSchema = rawEnvironmentSchema
  .superRefine((environment, context) => {
    const csrfKey = environment.AUTH_CSRF_HMAC_KEY
      ? decodeOtpHmacKey(environment.AUTH_CSRF_HMAC_KEY)
      : undefined;
    if (
      (!csrfKey && (environment.NODE_ENV === "production" || environment.AUTH_CSRF_HMAC_KEY)) ||
      (csrfKey &&
        csrfKey.equals(decodeOtpHmacKey(environment.AUTH_OTP_HMAC_KEY ?? "") ?? Buffer.alloc(0)))
    ) {
      context.addIssue({
        code: "custom",
        path: ["AUTH_CSRF_HMAC_KEY"],
        message:
          "Use a dedicated canonical unpadded base64url key containing at least 32 random bytes",
      });
    }
    if (
      parseCorsOrigins(environment.TRUSTED_PROXY_IPS).some((ip) => !isIP(ip) || ip.includes("%"))
    ) {
      context.addIssue({
        code: "custom",
        path: ["TRUSTED_PROXY_IPS"],
        message: "Use a comma-separated list of explicit IP addresses",
      });
    }
    if (
      environment.NODE_ENV === "production" &&
      (!environment.CORS_ORIGINS || environment.CORS_ORIGINS.trim() === "")
    ) {
      context.addIssue({
        code: "custom",
        path: ["CORS_ORIGINS"],
        message: "CORS_ORIGINS is required with explicit allowed origins in production",
      });
    }

    const origins = parseCorsOrigins(environment.CORS_ORIGINS);
    for (const origin of origins) {
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        context.addIssue({
          code: "custom",
          path: ["CORS_ORIGINS"],
          message: "CORS_ORIGINS contains an invalid origin",
        });
        continue;
      }

      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        (environment.NODE_ENV === "production" && url.protocol !== "https:") ||
        url.origin !== origin ||
        url.pathname !== "/" ||
        url.search !== "" ||
        url.hash !== "" ||
        url.username !== "" ||
        url.password !== ""
      ) {
        context.addIssue({
          code: "custom",
          path: ["CORS_ORIGINS"],
          message: "CORS_ORIGINS contains an invalid origin",
        });
      }
    }

    const emailProvider =
      environment.EMAIL_PROVIDER ?? (environment.NODE_ENV === "production" ? "resend" : "disabled");
    if (environment.NODE_ENV === "production" && emailProvider !== "resend") {
      context.addIssue({
        code: "custom",
        path: ["EMAIL_PROVIDER"],
        message: "Production requires EMAIL_PROVIDER=resend",
      });
    }

    if (emailProvider === "resend") {
      if (!environment.RESEND_API_KEY) {
        context.addIssue({
          code: "custom",
          path: ["RESEND_API_KEY"],
          message: "RESEND_API_KEY is required when EMAIL_PROVIDER=resend",
        });
      }
      if (!environment.EMAIL_FROM_ADDRESS) {
        context.addIssue({
          code: "custom",
          path: ["EMAIL_FROM_ADDRESS"],
          message: "EMAIL_FROM_ADDRESS is required when EMAIL_PROVIDER=resend",
        });
      }
      if (environment.RESEND_DEBUG === "true") {
        context.addIssue({
          code: "custom",
          path: ["RESEND_DEBUG"],
          message: "RESEND_DEBUG=true is not allowed when Resend delivery is enabled",
        });
      }
    }

    if (environment.NODE_ENV === "production" && !environment.AUTH_OTP_HMAC_KEY) {
      context.addIssue({
        code: "custom",
        path: ["AUTH_OTP_HMAC_KEY"],
        message: "AUTH_OTP_HMAC_KEY is required in production",
      });
    }

    if (
      environment.AUTH_OTP_HMAC_KEY !== undefined &&
      decodeOtpHmacKey(environment.AUTH_OTP_HMAC_KEY) === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["AUTH_OTP_HMAC_KEY"],
        message:
          "AUTH_OTP_HMAC_KEY must be canonical unpadded base64url encoding of at least 32 bytes",
      });
    }
  })
  .transform((environment): EnvironmentConfig => {
    const explicitOrigins = parseCorsOrigins(environment.CORS_ORIGINS);
    return {
      nodeEnv: environment.NODE_ENV,
      port: environment.PORT,
      databaseUrl: environment.DATABASE_URL,
      corsOrigins: explicitOrigins.length > 0 ? explicitOrigins : ["http://localhost:5173"],
      emailProvider:
        environment.EMAIL_PROVIDER ??
        (environment.NODE_ENV === "production" ? "resend" : "disabled"),
      resendApiKey: environment.RESEND_API_KEY,
      emailFromAddress: environment.EMAIL_FROM_ADDRESS,
      emailFromName: environment.EMAIL_FROM_NAME ?? "CareCircle",
      emailTimeoutMs: environment.EMAIL_TIMEOUT_MS,
      authOtpHmacKey: environment.AUTH_OTP_HMAC_KEY
        ? decodeOtpHmacKey(environment.AUTH_OTP_HMAC_KEY)
        : undefined,
      authCsrfHmacKey: environment.AUTH_CSRF_HMAC_KEY
        ? decodeOtpHmacKey(environment.AUTH_CSRF_HMAC_KEY)
        : undefined,
      trustedProxyIps: parseCorsOrigins(environment.TRUSTED_PROXY_IPS),
    };
  });

export function validateEnvironment(input: Record<string, unknown>): EnvironmentConfig {
  const result = environmentSchema.safeParse(input);
  if (!result.success) {
    throw new Error(formatEnvironmentErrors(result.error));
  }

  return result.data;
}

export function formatEnvironmentErrors(error: z.ZodError): string {
  const messages = error.issues.map((issue) => {
    const variable = typeof issue.path[0] === "string" ? issue.path[0] : "ENVIRONMENT";
    return `${variable}: ${issue.message}`;
  });

  return `Invalid environment configuration:\n${messages
    .map((message) => `- ${message}`)
    .join("\n")}`;
}
