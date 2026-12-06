import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module";
import { RequestIdMiddleware } from "./common/middleware/request-id.middleware";
import { EnvironmentConfig } from "./config/environment.schema";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const environment = {
    nodeEnv: configService.getOrThrow<EnvironmentConfig["nodeEnv"]>("nodeEnv"),
    port: configService.getOrThrow<number>("port"),
    databaseUrl: configService.getOrThrow<string>("databaseUrl"),
    corsOrigins: configService.getOrThrow<string[]>("corsOrigins"),
  };

  const requestIdMiddleware = new RequestIdMiddleware();
  app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
  app.enableCors({
    origin: environment.corsOrigins,
    credentials: true,
  });
  app.enableShutdownHooks();
  app.setGlobalPrefix("api/v1");
  await app.listen(environment.port);
}

void bootstrap();
