import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { resolve } from "node:path";
import { validateEnvironment } from "./config/environment.schema";
import { backendConfigProvider } from "./config/backend.config";
import { HealthModule } from "./modules/health/health.module";

const backendEnvPath =
  process.cwd().endsWith("apps\\backend") || process.cwd().endsWith("apps/backend")
    ? resolve(process.cwd(), ".env")
    : resolve(process.cwd(), "apps/backend/.env");

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: backendEnvPath,
      validate: validateEnvironment,
      expandVariables: true,
    }),
    HealthModule,
  ],
  providers: [backendConfigProvider],
})
export class AppModule {}
