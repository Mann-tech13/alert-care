import { IsString, IsUUID, Length, Matches } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";
import { RequestOtpDto } from "./request-otp.dto";

export const OTP_ASCII_DIGITS = /^[0-9]+$/;

export class VerifyOtpDto extends RequestOtpDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID("4")
  challengeId!: string;

  @ApiProperty({ pattern: "^[0-9]{6}$", writeOnly: true })
  @IsString()
  @Length(6, 6)
  @Matches(OTP_ASCII_DIGITS)
  code!: string;
}
