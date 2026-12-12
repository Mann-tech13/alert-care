import { ConsoleLogger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module";
import { RequestIdMiddleware } from "./common/middleware/request-id.middleware";
import { setupSwaggerDocumentation } from "./common/swagger/swagger.config";
import { EnvironmentConfig } from "./config/environment.schema";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: new ConsoleLogger({ json: true }),
  });
  const configService = app.get(ConfigService);
  const environment = {
    nodeEnv: configService.getOrThrow<EnvironmentConfig["nodeEnv"]>("nodeEnv"),
    port: configService.getOrThrow<number>("port"),
    databaseUrl: configService.getOrThrow<string>("databaseUrl"),
    corsOrigins: configService.getOrThrow<string[]>("corsOrigins"),
  };

  const requestIdMiddleware = app.get(RequestIdMiddleware);
  app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
  app.enableCors({
    origin: environment.corsOrigins,
    credentials: true,
    exposedHeaders: ["X-Request-Id"],
  });
  app.enableShutdownHooks();
  app.setGlobalPrefix("api/v1");
  setupSwaggerDocumentation(app);
  await app.listen(environment.port);
}

void bootstrap();
