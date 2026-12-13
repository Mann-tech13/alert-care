import { ConsoleLogger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { RequestIdMiddleware } from "./common/middleware/request-id.middleware";
import { setupSwaggerDocumentation } from "./common/swagger/swagger.config";
import { EnvironmentConfig } from "./config/environment.schema";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new ConsoleLogger({ json: true }),
  });
  const configService = app.get(ConfigService);
  const proxyIps = configService.get<string[]>("trustedProxyIps") ?? [];
  app.set("trust proxy", proxyIps.length ? proxyIps : false);
  const environment = {
    nodeEnv: configService.getOrThrow<EnvironmentConfig["nodeEnv"]>("nodeEnv"),
    port: configService.getOrThrow<number>("port"),
    corsOrigins: configService.getOrThrow<string[]>("corsOrigins"),
  };

  const requestIdMiddleware = app.get(RequestIdMiddleware);
  app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
  app.enableCors({
    origin: environment.corsOrigins,
    credentials: true,
    exposedHeaders: ["X-Request-Id", "Retry-After"],
  });
  app.enableShutdownHooks();
  app.setGlobalPrefix("api/v1");
  setupSwaggerDocumentation(app, environment.nodeEnv);
  await app.listen(environment.port);
}

void bootstrap();
