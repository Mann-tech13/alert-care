export interface RequestOtpInput {
  email: string;
  clientIp: string;
}

export interface RequestOtpResult {
  challengeId: string;
  message: string;
  retryAfterSeconds: number;
}

export class OtpRequestInputError extends Error {
  constructor() {
    super("Invalid OTP request input");
    this.name = OtpRequestInputError.name;
  }
}

export class OtpInfrastructureUnavailableError extends Error {
  constructor() {
    super("OTP request service is unavailable");
    this.name = OtpInfrastructureUnavailableError.name;
  }
}

export class OtpRateLimitExceededError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("OTP request rate limit exceeded");
    this.name = OtpRateLimitExceededError.name;
  }
}

export class OtpDeliveryUnavailableError extends Error {
  constructor(readonly rejectedReceipt?: RequestOtpResult) {
    super("OTP delivery is unavailable");
    this.name = OtpDeliveryUnavailableError.name;
  }
}

export class OtpChallengeFinalizationError extends Error {
  constructor() {
    super("OTP challenge could not be finalized");
    this.name = OtpChallengeFinalizationError.name;
  }
}
