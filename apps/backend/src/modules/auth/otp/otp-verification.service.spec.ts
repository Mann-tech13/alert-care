import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { createGlobalValidationPipe } from "../../../common/pipes/global-validation.pipe";
import type { PrismaService } from "../../../database/prisma.service";
import { VerifyOtpDto } from "./dto/verify-otp.dto";
import { OtpVerificationService } from "./otp-verification.service";
import { requireVerifiedUser } from "./otp-verification.types";

const valid = { email: " Test+OTP@Example.test ", challengeId: randomUUID(), code: "012345" };
const pipe = createGlobalValidationPipe();
const validate = (input: unknown) =>
  pipe.transform(input, { type: "body", metatype: VerifyOtpDto });

describe("OTP verification input and error boundaries", () => {
  const transaction = jest.fn();
  const logger = new StructuredLogger();
  const logError = jest.spyOn(logger, "error").mockImplementation(() => undefined);
  const service = (key?: Buffer) =>
    new OtpVerificationService(
      { $transaction: transaction } as unknown as PrismaService,
      logger,
      new RequestContextStore(),
      new ConfigService({ authOtpHmacKey: key }),
    );

  beforeEach(() => {
    transaction.mockReset();
    logError.mockClear();
  });

  it("normalizes the email and preserves leading zeros", async () => {
    await expect(validate(valid)).resolves.toMatchObject({
      ...valid,
      email: "test+otp@example.test",
    });
  });

  it.each([
    { code: 123456 },
    { code: "12345" },
    { code: "１２３４５６" },
    { code: "123456\n" },
    { code: " 12345" },
    { challengeId: "invalid" },
    { email: "invalid" },
    { clientIp: "192.0.2.1" },
  ])("rejects malformed or extra request fields (%j)", async (override) => {
    const input = { ...valid, ...override };
    await expect(validate(input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      service(Buffer.alloc(32)).admit(input as typeof valid, "192.0.2.1"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a missing or invalid transport IP before admission", async () => {
    for (const ip of [undefined, "invalid"]) {
      await expect(service(Buffer.alloc(32)).admit(valid, ip as string)).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it("fails closed without a key and sanitizes database failures without retrying", async () => {
    await expect(service().admit(valid, "192.0.2.1")).rejects.toMatchObject({
      code: "TEMPORARILY_UNAVAILABLE",
    });
    expect(transaction).not.toHaveBeenCalled();
    const sensitive = [
      valid.email,
      valid.code,
      valid.challengeId,
      "192.0.2.1",
      "sql-parameter-sentinel",
    ];
    transaction.mockRejectedValue(new Error(sensitive.join(" ")));
    const error = await service(Buffer.alloc(32))
      .admit(valid, "192.0.2.1")
      .catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      code: "TEMPORARILY_UNAVAILABLE",
      publicMessage: "Verification is temporarily unavailable.",
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    const exposed = JSON.stringify({ log: logError.mock.calls, error });
    for (const value of sensitive) expect(exposed).not.toContain(value);
  });

  it("maps rejection to a generic authentication error without challenge details", () => {
    expect(() => requireVerifiedUser({ verified: false })).toThrow(
      "Invalid or expired verification code.",
    );
    try {
      requireVerifiedUser({ verified: false });
    } catch (error) {
      expect(error).toMatchObject({ code: "UNAUTHENTICATED", details: [] });
    }
  });

  it("ceil-rounds the next eligible time and excludes the exact lower boundary", async () => {
    const now = new Date("2026-12-13T10:15:00.000Z");
    const admittedAt = new Date("2026-12-13T10:00:01.001Z");
    const tx = {
      $executeRaw: jest.fn(),
      $queryRaw: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ now }]),
      otpVerificationEvent: {
        findMany: jest.fn().mockResolvedValue(Array.from({ length: 30 }, () => ({ admittedAt }))),
        create: jest.fn(),
      },
    };
    transaction.mockImplementation((run: (client: typeof tx) => Promise<unknown>) => run(tx));
    await expect(service(Buffer.alloc(32)).admit(valid, "192.0.2.1")).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryAfterSeconds: 2,
    });
    expect(tx.otpVerificationEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 30,
        where: expect.objectContaining({
          admittedAt: { gt: new Date("2026-12-13T10:00:00.000Z"), lte: now },
        }),
      }),
    );
    expect(tx.otpVerificationEvent.create).not.toHaveBeenCalled();
  });
});
