import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import type { EnvironmentConfig } from "../config/environment.schema";

const DATABASE_TIMEOUT_MS = 2_000;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject("BACKEND_CONFIG") config: EnvironmentConfig) {
    super({
      adapter: new PrismaPg({
        connectionString: config.databaseUrl,
        connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
        idleTimeoutMillis: 10_000,
        max: 5,
        query_timeout: DATABASE_TIMEOUT_MS,
        statement_timeout: DATABASE_TIMEOUT_MS,
      }),
    });
  }

  protected async queryReadiness(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }

  async checkConnection(timeoutMs = DATABASE_TIMEOUT_MS): Promise<void> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = setTimeout(
        () => reject(new Error("Database readiness check timed out")),
        timeoutMs,
      );
    });

    try {
      await Promise.race([this.queryReadiness(), timeoutPromise]);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
