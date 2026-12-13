import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { resolve } from "node:path";
import { validateEnvironment } from "./config/environment.schema";
import { CommonModule } from "./common/common.module";
import { GlobalExceptionFilter } from "./common/filters/global-exception.filter";
import { ResponseEnvelopeInterceptor } from "./common/interceptors/response-envelope.interceptor";
import { HealthModule } from "./modules/health/health.module";
import { createGlobalValidationPipe } from "./common/pipes/global-validation.pipe";
import { EmailModule } from "./modules/email/email.module";
import { AuthModule } from "./modules/auth/auth.module";
import { FamiliesModule } from "./modules/families/families.module";
import { MedicationsModule } from "./modules/medications/medications.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";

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
    CommonModule,
    HealthModule,
    EmailModule,
    AuthModule,
    FamiliesModule,
    MedicationsModule,
    NotificationsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    {
      provide: APP_PIPE,
      useFactory: createGlobalValidationPipe,
    },
  ],
})
export class AppModule {}
