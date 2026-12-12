import { ConfigService } from "@nestjs/config";
import { EnvironmentConfig } from "./environment.schema";

export const backendConfigProvider = {
  provide: "BACKEND_CONFIG",
  inject: [ConfigService],
  useFactory: (configService: ConfigService): EnvironmentConfig => ({
    nodeEnv: configService.getOrThrow<EnvironmentConfig["nodeEnv"]>("nodeEnv"),
    port: configService.getOrThrow<number>("port"),
    databaseUrl: configService.getOrThrow<string>("databaseUrl"),
    corsOrigins: configService.getOrThrow<string[]>("corsOrigins"),
    emailProvider: configService.getOrThrow<EnvironmentConfig["emailProvider"]>("emailProvider"),
    resendApiKey: configService.get<EnvironmentConfig["resendApiKey"]>("resendApiKey"),
    emailFromAddress: configService.get<EnvironmentConfig["emailFromAddress"]>("emailFromAddress"),
    emailFromName: configService.getOrThrow<string>("emailFromName"),
    emailTimeoutMs: configService.getOrThrow<number>("emailTimeoutMs"),
    authOtpHmacKey: configService.get<EnvironmentConfig["authOtpHmacKey"]>("authOtpHmacKey"),
  }),
};
