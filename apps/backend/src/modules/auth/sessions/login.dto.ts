import { IsIn } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";
import { VerifyOtpDto } from "../otp/dto/verify-otp.dto";

const sessionPlatforms = ["WEB", "ANDROID"] as const;

export type SessionPlatform = (typeof sessionPlatforms)[number];

export class LoginDto extends VerifyOtpDto {
  @ApiProperty({ enum: sessionPlatforms })
  @IsIn(sessionPlatforms)
  platform!: SessionPlatform;
}
