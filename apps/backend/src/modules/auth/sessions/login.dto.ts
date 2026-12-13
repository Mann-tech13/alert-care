import { IsIn } from "class-validator";
import { VerifyOtpDto } from "../otp/dto/verify-otp.dto";

const sessionPlatforms = ["WEB", "ANDROID"] as const;

export type SessionPlatform = (typeof sessionPlatforms)[number];

export class LoginDto extends VerifyOtpDto {
  @IsIn(sessionPlatforms)
  platform!: SessionPlatform;
}
