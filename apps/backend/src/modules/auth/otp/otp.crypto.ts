import { createHmac, hkdfSync, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { OTP_CODE_LENGTH, OTP_CODE_SPACE } from "./otp.constants";

const OTP_DOMAIN = "carecircle.auth.otp.v1";
const RATE_LIMIT_SALT = Buffer.from("carecircle.auth.rate-limit.v1", "utf8");
const RATE_LIMIT_INFO = Buffer.from("identifier-hmac-key", "utf8");

export interface OtpDigestInput {
  key: Buffer;
  challengeId: string;
  normalizedEmail: string;
  otpCode: string;
}

export function generateOtpCode(): string {
  return formatOtpCode(randomInt(0, OTP_CODE_SPACE));
}

export function formatOtpCode(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value >= OTP_CODE_SPACE) {
    throw new RangeError("OTP value must be an integer from zero through 999999");
  }
  return value.toString().padStart(OTP_CODE_LENGTH, "0");
}

export function generateOtpChallengeId(): string {
  return randomUUID();
}

export function createOtpDigest(input: OtpDigestInput): string {
  assertOtpKey(input.key);
  if (!/^\d{6}$/.test(input.otpCode)) {
    throw new TypeError("OTP code must contain exactly six numeric characters");
  }

  const payload = JSON.stringify([
    OTP_DOMAIN,
    input.challengeId,
    input.normalizedEmail,
    input.otpCode,
  ]);
  return createHmac("sha256", input.key).update(payload, "utf8").digest("hex");
}

export function compareOtpDigests(expected: string, candidate: string): boolean {
  if (!isSha256HexDigest(expected) || !isSha256HexDigest(candidate)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(candidate, "hex"));
}

export function deriveRateLimitKey(otpKey: Buffer): Buffer {
  assertOtpKey(otpKey);
  return Buffer.from(hkdfSync("sha256", otpKey, RATE_LIMIT_SALT, RATE_LIMIT_INFO, 32));
}

export function createRateLimitDigest(
  rateLimitKey: Buffer,
  namespace: "email" | "ip" | "verification-ip" | "refresh-ip",
  canonicalValue: string,
): Buffer {
  if (rateLimitKey.byteLength < 32) {
    throw new TypeError("Rate-limit key must contain at least 32 bytes");
  }
  return createHmac("sha256", rateLimitKey)
    .update(`carecircle.auth.rate-limit.${namespace}.v1\0`, "utf8")
    .update(canonicalValue, "utf8")
    .digest();
}

export function advisoryLockId(digest: Buffer): bigint {
  if (digest.byteLength !== 32) {
    throw new TypeError("Rate-limit digest must contain 32 bytes");
  }
  return digest.readBigInt64BE(0);
}

export function copyToArrayBufferBytes(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
  copy.set(value);
  return copy;
}

function assertOtpKey(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.byteLength < 32) {
    throw new TypeError("OTP HMAC key must contain at least 32 bytes");
  }
}

function isSha256HexDigest(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}
