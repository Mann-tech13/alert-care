import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { EmailModule } from "../email/email.module";
import { OtpService } from "./otp/otp.service";

@Module({
  imports: [DatabaseModule, EmailModule],
  providers: [OtpService],
  exports: [OtpService],
})
export class AuthModule {}
