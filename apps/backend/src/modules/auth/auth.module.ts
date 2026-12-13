import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { EmailModule } from "../email/email.module";
import { OtpService } from "./otp/otp.service";
import { OtpVerificationService } from "./otp/otp-verification.service";
import { SessionIssuanceService } from "./sessions/session-issuance.service";
import { SessionRefreshService } from "./sessions/session-refresh.service";
import { SessionRevocationService } from "./sessions/session-revocation.service";

@Module({
  imports: [DatabaseModule, EmailModule],
  providers: [
    OtpService,
    OtpVerificationService,
    SessionIssuanceService,
    SessionRefreshService,
    SessionRevocationService,
  ],
  exports: [OtpService, OtpVerificationService],
})
export class AuthModule {}
