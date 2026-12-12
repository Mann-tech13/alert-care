import {
  advisoryLockId,
  compareOtpDigests,
  createOtpDigest,
  createRateLimitDigest,
  deriveRateLimitKey,
  formatOtpCode,
  generateOtpChallengeId,
  generateOtpCode,
} from "./otp.crypto";

const key = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const fixedInput = {
  key,
  challengeId: "8a86d160-f3a6-42ea-88d2-855b8ba19e66",
  normalizedEmail: "person@example.test",
  otpCode: "008421",
};

describe("OTP cryptography", () => {
  it("generates secure six-character numeric codes and preserves leading zeroes", () => {
    expect(generateOtpCode()).toMatch(/^\d{6}$/);
    expect(formatOtpCode(42)).toBe("000042");
    expect(() => formatOtpCode(1_000_000)).toThrow(RangeError);
  });

  it("generates UUID challenge identifiers", () => {
    expect(generateOtpChallengeId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it("generates a deterministic domain-separated HMAC digest", () => {
    expect(createOtpDigest(fixedInput)).toBe(
      "af34b75904e32ce2f2583aa3f8cc2ab595adfac56211cb5c4625c6d6f804238f",
    );
  });

  it.each([
    { ...fixedInput, challengeId: "8a86d160-f3a6-42ea-88d2-855b8ba19e67" },
    { ...fixedInput, normalizedEmail: "other@example.test" },
    { ...fixedInput, key: Buffer.alloc(32, 1) },
  ])("binds the digest to its challenge, email, and key", (input) => {
    expect(createOtpDigest(input)).not.toBe(createOtpDigest(fixedInput));
  });

  it("compares only canonical SHA-256 hex digests using a fixed-length comparison", () => {
    const digest = createOtpDigest(fixedInput);

    expect(compareOtpDigests(digest, digest)).toBe(true);
    expect(compareOtpDigests(digest, `${digest.slice(0, 62)}zz`)).toBe(false);
    expect(compareOtpDigests(digest, "short")).toBe(false);
    expect(compareOtpDigests("not-a-digest", digest)).toBe(false);
  });

  it("rejects malformed OTPs and weak keys", () => {
    expect(() => createOtpDigest({ ...fixedInput, otpCode: "8421" })).toThrow(TypeError);
    expect(() => createOtpDigest({ ...fixedInput, key: Buffer.alloc(31) })).toThrow(TypeError);
  });

  it("derives domain-separated privacy-preserving rate-limit identifiers", () => {
    const derivedKey = deriveRateLimitKey(key);
    const emailDigest = createRateLimitDigest(derivedKey, "email", "person@example.test");
    const ipDigest = createRateLimitDigest(derivedKey, "ip", "192.0.2.7");

    expect(emailDigest).toHaveLength(32);
    expect(ipDigest).toHaveLength(32);
    expect(emailDigest).not.toEqual(ipDigest);
    expect(typeof advisoryLockId(emailDigest)).toBe("bigint");
  });
});
