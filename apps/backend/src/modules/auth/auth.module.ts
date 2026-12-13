import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { EmailModule } from "../email/email.module";
import { OtpService } from "./otp/otp.service";
import { OtpVerificationService } from "./otp/otp-verification.service";

@Module({
  imports: [DatabaseModule, EmailModule],
  providers: [OtpService, OtpVerificationService],
  exports: [OtpService, OtpVerificationService],
})
export class AuthModule {}
