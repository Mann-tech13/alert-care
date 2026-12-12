import { renderOtpEmail } from "./otp-email.template";

describe("renderOtpEmail", () => {
  it("renders a readable plain-text and HTML verification email", () => {
    const email = renderOtpEmail({ otpCode: "008421", expiresInMinutes: 5 });

    expect(email.subject).toBe("Your CareCircle verification code");
    expect(email.text).toContain("008421");
    expect(email.text).toContain("expires in 5 minutes");
    expect(email.html).toContain("<strong>008421</strong>");
    expect(email.html).toContain("expires in 5 minutes");
    expect(email.html).toContain("CareCircle");
  });

  it.each(["12345", "1234567", "<script>"])(
    "rejects an invalid OTP code without rendering it: %s",
    (otpCode) => {
      expect(() => renderOtpEmail({ otpCode, expiresInMinutes: 5 })).toThrow(
        "Invalid OTP email content",
      );
    },
  );

  it("rejects a non-positive or fractional expiry duration", () => {
    expect(() => renderOtpEmail({ otpCode: "123456", expiresInMinutes: 0 })).toThrow(
      "Invalid OTP email content",
    );
    expect(() => renderOtpEmail({ otpCode: "123456", expiresInMinutes: 1.5 })).toThrow(
      "Invalid OTP email content",
    );
  });
});
