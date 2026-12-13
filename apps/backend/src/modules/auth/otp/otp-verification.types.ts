import { ApplicationError } from "../../../common/errors/application-error";
import { API_ERROR_CODES } from "../../../common/errors/error-codes";

export type OtpVerificationResult = { verified: true; userId: string } | { verified: false };

export function requireVerifiedUser(result: OtpVerificationResult): string {
  if (!result.verified) {
    throw new ApplicationError({
      code: API_ERROR_CODES.UNAUTHENTICATED,
      status: 401,
      publicMessage: "Invalid or expired verification code.",
    });
  }
  return result.userId;
}

export class OtpVerificationRateLimitError extends ApplicationError {
  constructor(readonly retryAfterSeconds: number) {
    super({
      code: API_ERROR_CODES.RATE_LIMITED,
      status: 429,
      publicMessage: "Too many verification requests. Try again later.",
    });
  }
}
