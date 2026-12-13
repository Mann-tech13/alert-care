import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { EmailModule } from "../email/email.module";
import { OtpService } from "./otp/otp.service";
import { OtpVerificationService } from "./otp/otp-verification.service";
import { SessionIssuanceService } from "./sessions/session-issuance.service";

@Module({
  imports: [DatabaseModule, EmailModule],
  providers: [OtpService, OtpVerificationService, SessionIssuanceService],
  exports: [OtpService, OtpVerificationService],
})
export class AuthModule {}
