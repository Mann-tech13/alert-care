import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { normalizeOtpEmail } from "./otp-normalization";

describe("OTP request email normalization", () => {
  it("trims and lowercases email while preserving plus aliases", async () => {
    const dto = plainToInstance(RequestOtpDto, {
      email: "  Care.Circle+alerts@Example.Test  ",
    });

    expect(dto.email).toBe("care.circle+alerts@example.test");
    expect(await validate(dto)).toHaveLength(0);
    expect(normalizeOtpEmail(dto.email)).toBe("care.circle+alerts@example.test");
  });

  it.each([null, ["person@example.test"], { address: "person@example.test" }, "not-an-email"])(
    "rejects invalid email input",
    (email) => {
      expect(() => normalizeOtpEmail(email)).toThrow("Invalid OTP request input");
    },
  );

  it("rejects unknown request properties through the DTO whitelist contract", async () => {
    const dto = plainToInstance(RequestOtpDto, {
      email: "person@example.test",
      clientIp: "192.0.2.1",
      otpCode: "123456",
      challengeId: "8a86d160-f3a6-42ea-88d2-855b8ba19e66",
    });

    expect(await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).toHaveLength(3);
  });
});
