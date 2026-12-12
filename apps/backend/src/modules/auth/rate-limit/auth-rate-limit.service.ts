import {
  OTP_EMAIL_COOLDOWN_MS,
  OTP_EMAIL_LIMIT,
  OTP_IP_LIMIT,
  OTP_RATE_LIMIT_WINDOW_MS,
} from "../otp/otp.constants";

export interface OtpRateLimitInput {
  now: Date;
  emailRequestTimes: readonly Date[];
  ipRequestTimes: readonly Date[];
}

export type OtpRateLimitDecision =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function evaluateOtpRateLimits(input: OtpRateLimitInput): OtpRateLimitDecision {
  const nowMs = input.now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new TypeError("Rate-limit reference time must be valid");
  }

  const emailTimes = withinWindow(input.emailRequestTimes, nowMs);
  const ipTimes = withinWindow(input.ipRequestTimes, nowMs);
  const latestEmailRequest = emailTimes[emailTimes.length - 1];
  const emailLimited = emailTimes.length >= OTP_EMAIL_LIMIT;
  const ipLimited = ipTimes.length >= OTP_IP_LIMIT;
  const cooldownLimited =
    latestEmailRequest !== undefined &&
    latestEmailRequest.getTime() > nowMs - OTP_EMAIL_COOLDOWN_MS;

  if (!emailLimited && !ipLimited && !cooldownLimited) {
    return { allowed: true };
  }

  const nextEligibleAt: number[] = [];
  if (emailLimited) {
    nextEligibleAt.push(
      emailTimes[emailTimes.length - OTP_EMAIL_LIMIT].getTime() + OTP_RATE_LIMIT_WINDOW_MS,
    );
  }
  if (ipLimited) {
    nextEligibleAt.push(
      ipTimes[ipTimes.length - OTP_IP_LIMIT].getTime() + OTP_RATE_LIMIT_WINDOW_MS,
    );
  }
  if (cooldownLimited && latestEmailRequest) {
    nextEligibleAt.push(latestEmailRequest.getTime() + OTP_EMAIL_COOLDOWN_MS);
  }

  const latestConstraintTime = Math.max(...nextEligibleAt);
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((latestConstraintTime - nowMs) / 1_000)),
  };
}

function withinWindow(times: readonly Date[], nowMs: number): Date[] {
  const lowerBoundary = nowMs - OTP_RATE_LIMIT_WINDOW_MS;
  const filtered = times.filter((time) => {
    const timeMs = time.getTime();
    if (!Number.isFinite(timeMs)) {
      throw new TypeError("Rate-limit event time must be valid");
    }
    return timeMs > lowerBoundary && timeMs <= nowMs;
  });
  return filtered.sort((left, right) => left.getTime() - right.getTime());
}
