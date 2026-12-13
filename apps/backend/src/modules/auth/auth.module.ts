import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { DatabaseModule } from "../../database/database.module";
import { EmailModule } from "../email/email.module";
import { OtpService } from "./otp/otp.service";
import { OtpVerificationService } from "./otp/otp-verification.service";
import { SessionIssuanceService } from "./sessions/session-issuance.service";
import { SessionRefreshService } from "./sessions/session-refresh.service";
import { SessionRevocationService } from "./sessions/session-revocation.service";
import { AuthController, AuthProfileController } from "./auth.controller";
import { AuthAccountService } from "./auth-account.service";
import { AuthenticationGuard } from "./authentication.guard";
import { CsrfService } from "./csrf.service";
import { RefreshRateLimitService } from "./rate-limit/refresh-rate-limit.service";

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [AuthController, AuthProfileController],
  providers: [
    { provide: APP_GUARD, useClass: AuthenticationGuard },
    AuthAccountService,
    CsrfService,
    RefreshRateLimitService,
    OtpService,
    OtpVerificationService,
    SessionIssuanceService,
    SessionRefreshService,
    SessionRevocationService,
  ],
  exports: [OtpService, OtpVerificationService],
})
export class AuthModule {}
