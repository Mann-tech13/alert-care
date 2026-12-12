import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { Resend } from "resend";
import { CommonModule } from "../../common/common.module";
import type { EnvironmentConfig } from "../../config/environment.schema";
import { DisabledEmailProvider } from "./disabled-email.provider";
import { EMAIL_PROVIDER } from "./email.types";
import { EmailService } from "./email.service";
import { ResendEmailProvider } from "./email.provider";
import type { EmailProvider } from "./email.types";

@Module({
  imports: [ConfigModule, CommonModule],
  providers: [
    EmailService,
    {
      provide: EMAIL_PROVIDER,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): EmailProvider => {
        const provider =
          configService.getOrThrow<EnvironmentConfig["emailProvider"]>("emailProvider");
        if (provider === "disabled") {
          return new DisabledEmailProvider();
        }

        const resend = new Resend(configService.getOrThrow<string>("resendApiKey"));
        const fromName = configService.getOrThrow<string>("emailFromName");
        const fromAddress = configService.getOrThrow<string>("emailFromAddress");
        const timeoutMs = configService.getOrThrow<number>("emailTimeoutMs");
        return new ResendEmailProvider(
          { emails: resend.emails },
          `${fromName} <${fromAddress}>`,
          timeoutMs,
        );
      },
    },
  ],
  exports: [EmailService],
})
export class EmailModule {}
