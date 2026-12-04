import { z } from "zod";

export type NodeEnvironment = "development" | "test" | "production";

export interface EnvironmentConfig {
  nodeEnv: NodeEnvironment;
  port: number;
  databaseUrl: string;
  corsOrigins: string[];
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

const rawEnvironmentSchema = z.object({
  NODE_ENV: nodeEnvironmentSchema,
  PORT: portSchema,
  DATABASE_URL: postgresUrlSchema,
  CORS_ORIGINS: z.string().optional(),
});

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
          message: `CORS_ORIGINS contains an invalid origin: ${origin}`,
        });
        continue;
      }

      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.pathname !== "/" ||
        url.search !== "" ||
        url.hash !== "" ||
        url.username !== "" ||
        url.password !== ""
      ) {
        context.addIssue({
          code: "custom",
          path: ["CORS_ORIGINS"],
          message: `CORS_ORIGINS contains an invalid origin: ${origin}`,
        });
      }
    }
  })
  .transform((environment): EnvironmentConfig => {
    const explicitOrigins = parseCorsOrigins(environment.CORS_ORIGINS);
    return {
      nodeEnv: environment.NODE_ENV,
      port: environment.PORT,
      databaseUrl: environment.DATABASE_URL,
      corsOrigins: explicitOrigins.length > 0 ? explicitOrigins : ["http://localhost:5173"],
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
