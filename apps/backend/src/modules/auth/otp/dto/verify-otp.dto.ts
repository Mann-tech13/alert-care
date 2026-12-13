import { IsString, IsUUID, Length, Matches } from "class-validator";
import { RequestOtpDto } from "./request-otp.dto";

export const OTP_ASCII_DIGITS = /^[0-9]+$/;

export class VerifyOtpDto extends RequestOtpDto {
  @IsUUID("4")
  challengeId!: string;

  @IsString()
  @Length(6, 6)
  @Matches(OTP_ASCII_DIGITS)
  code!: string;
}
