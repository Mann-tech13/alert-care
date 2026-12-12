import { z } from "zod";
import { OtpRequestInputError } from "./otp.types";

const emailSchema = z.string().trim().toLowerCase().email().max(254);

export function normalizeOtpEmail(value: unknown): string {
  const parsed = emailSchema.safeParse(value);
  if (!parsed.success) {
    throw new OtpRequestInputError();
  }
  return parsed.data;
}
