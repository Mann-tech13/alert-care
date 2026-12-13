import { setTimeout as delay } from "node:timers/promises";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { PrismaService } from "./database/prisma.service";
import { NotificationWorker } from "./modules/notifications/notification-worker";

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ["log", "warn", "error"],
  });
  const worker = app.get(NotificationWorker);
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let nextGeneration = 0;
  try {
    await app.get(PrismaService).checkConnection();
    console.log("CareCircle notification worker started.");
    while (!shutdown.signal.aborted) {
      try {
        if (Date.now() >= nextGeneration) {
          nextGeneration = Date.now() + 5 * 60_000;
          await worker.extendHorizon();
        }
        if (shutdown.signal.aborted) break;
        if (await worker.runOnce()) continue;
      } catch {
        console.error("CareCircle worker iteration failed.");
      }
      await delay(1000, undefined, { signal: shutdown.signal }).catch(() => undefined);
    }
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await app.close();
    console.log("CareCircle notification worker stopped.");
  }
}
void main().catch(() => {
  console.error("CareCircle notification worker failed to start or stop.");
  process.exitCode = 1;
});
