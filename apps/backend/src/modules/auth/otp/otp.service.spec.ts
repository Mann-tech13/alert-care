import { ConfigService } from "@nestjs/config";
import type { Prisma } from "../../../generated/prisma/client";
import { PrismaService } from "../../../database/prisma.service";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { EmailService } from "../../email/email.service";
import type { EmailDeliveryResult } from "../../email/email.types";
import { OtpService } from "./otp.service";
import {
  OtpChallengeFinalizationError,
  OtpDeliveryUnavailableError,
  OtpInfrastructureUnavailableError,
  OtpRateLimitExceededError,
} from "./otp.types";

const syntheticKey = Buffer.alloc(32, 0x31);
const email = "otp-sentinel@example.test";
const clientIp = "192.0.2.31";
const referenceTime = new Date("2026-12-07T12:00:00.000Z");

interface ServiceHarness {
  service: OtpService;
  prisma: {
    $transaction: jest.Mock;
    $executeRaw: jest.Mock;
    $queryRaw: jest.Mock;
    authChallenge: {
      updateMany: jest.Mock;
    };
  };
  transaction: {
    $executeRaw: jest.Mock;
    $queryRaw: jest.Mock;
    authChallenge: {
      updateMany: jest.Mock;
      create: jest.Mock;
    };
  };
  emailService: {
    sendOtp: jest.Mock;
  };
  logger: StructuredLogger;
  loggedFields: jest.SpyInstance[];
  isCommitted: () => boolean;
}

function createHarness(options?: {
  delivery?: EmailDeliveryResult;
  deliveryError?: Error;
  emailRequestTimes?: Date[];
  ipRequestTimes?: Date[];
  key?: Buffer | null;
  provider?: "disabled" | "resend";
  invalidationError?: Error;
}): ServiceHarness {
  let committed = false;
  const emailRequestTimes = options?.emailRequestTimes ?? [];
  const ipRequestTimes = options?.ipRequestTimes ?? [];
  const transaction = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    $queryRaw: jest.fn().mockImplementation((strings: TemplateStringsArray) => {
      const query = strings.join("");
      if (query.includes('clock_timestamp() AS "referenceTime"')) {
        return Promise.resolve([{ referenceTime }]);
      }
      if (query.includes("array_agg")) {
        return Promise.resolve([
          {
            requestTimes: query.includes('"client_ip_digest"') ? ipRequestTimes : emailRequestTimes,
          },
        ]);
      }
      return Promise.resolve([]);
    }),
    authChallenge: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const prismaMock = {
    $transaction: jest.fn(
      async (
        callback: (transaction: Prisma.TransactionClient) => Promise<unknown>,
      ): Promise<unknown> => {
        const result = await callback(transaction as unknown as Prisma.TransactionClient);
        committed = true;
        return result;
      },
    ),
    $executeRaw: jest.fn().mockImplementation(() => {
      if (options?.invalidationError) {
        return Promise.reject(options.invalidationError);
      }
      return Promise.resolve(1);
    }),
    $queryRaw: jest.fn().mockResolvedValue([]),
    authChallenge: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const emailServiceMock = {
    sendOtp: jest.fn().mockImplementation(() => {
      if (options?.deliveryError) {
        return Promise.reject(options.deliveryError);
      }
      return Promise.resolve(
        options?.delivery ?? { outcome: "accepted", deliveryId: "mock-delivery" },
      );
    }),
  };
  const logger = new StructuredLogger();
  const info = jest.spyOn(logger, "info").mockImplementation(() => undefined);
  const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
  const error = jest.spyOn(logger, "error").mockImplementation(() => undefined);
  const config = new ConfigService({
    authOtpHmacKey: options?.key === null ? undefined : (options?.key ?? syntheticKey),
    emailProvider: options?.provider ?? "resend",
  });
  const service = new OtpService(
    prismaMock as unknown as PrismaService,
    emailServiceMock as unknown as EmailService,
    logger,
    new RequestContextStore(),
    config,
  );

  return {
    service,
    prisma: prismaMock,
    transaction,
    emailService: emailServiceMock,
    logger,
    loggedFields: [info, warn, error],
    isCommitted: () => committed,
  };
}

describe(OtpService.name, () => {
  it("persists before sending and returns no plaintext OTP or provider details", async () => {
    const harness = createHarness();
    harness.emailService.sendOtp.mockImplementation(async (input: { otpCode: string }) => {
      expect(harness.isCommitted()).toBe(true);
      expect(input.otpCode).toMatch(/^\d{6}$/);
      return { outcome: "accepted", deliveryId: "provider-id-sentinel" };
    });

    const result = await harness.service.requestOtp({ email, clientIp });
    const persisted = harness.transaction.authChallenge.create.mock.calls[0][0].data;
    const sent = harness.emailService.sendOtp.mock.calls[0][0];

    expect(result).toEqual({
      challengeId: expect.any(String),
      message: "If eligible, an OTP will be sent to your email.",
      retryAfterSeconds: 60,
    });
    expect(result).not.toHaveProperty("otpCode");
    expect(persisted.codeDigest).not.toBe(sent.otpCode);
    expect(persisted.codeDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(persisted.email).toBe("otp-sentinel@example.test");
    expect(persisted.clientIpDigest).toHaveLength(32);
    expect(persisted.attemptCount).toBe(0);
    expect(persisted.expiresAt.getTime() - persisted.createdAt.getTime()).toBe(300_000);
    expect(sent.idempotencyKey).toBe(`carecircle-otp:${result.challengeId}`);
    expect(sent.idempotencyKey).not.toContain(email);
    expect(JSON.stringify(result)).not.toContain(sent.otpCode);
    const logs = JSON.stringify(harness.loggedFields.map((spy) => spy.mock.calls));
    expect(logs).not.toMatch(
      /otp-sentinel@example\.test|provider-id-sentinel|192\.0\.2\.31|[0-9]{6}/,
    );
  });

  it.each<EmailDeliveryResult>([
    { outcome: "rejected", reason: "provider_rejected" },
    { outcome: "disabled" },
  ])("invalidates only the persisted challenge when delivery is %s", async (delivery) => {
    const harness = createHarness({ delivery });

    await expect(harness.service.requestOtp({ email, clientIp })).rejects.toBeInstanceOf(
      OtpDeliveryUnavailableError,
    );
    const challengeId = harness.transaction.authChallenge.create.mock.calls[0][0].data.id;
    const invalidation = harness.prisma.$executeRaw.mock.calls[0];
    expect(invalidation[1]).toContain(challengeId);
  });

  it("preserves the challenge after an ambiguous provider outcome", async () => {
    const harness = createHarness({
      delivery: { outcome: "ambiguous", reason: "timeout" },
    });

    await expect(harness.service.requestOtp({ email, clientIp })).resolves.toMatchObject({
      message: "If eligible, an OTP will be sent to your email.",
    });
    expect(harness.prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it("treats unexpected email exceptions as ambiguous without logging their details", async () => {
    const harness = createHarness({
      deliveryError: new Error("provider-secret-sentinel otp-secret-sentinel"),
    });

    await expect(harness.service.requestOtp({ email, clientIp })).resolves.toMatchObject({
      challengeId: expect.any(String),
    });
    expect(harness.prisma.$executeRaw).not.toHaveBeenCalled();
    expect(JSON.stringify(harness.loggedFields.map((spy) => spy.mock.calls))).not.toContain(
      "provider-secret-sentinel",
    );
  });

  it("does not persist or send when authentication cryptography or email is disabled", async () => {
    const missingKey = createHarness({ key: null, provider: "disabled" });

    await expect(missingKey.service.requestOtp({ email, clientIp })).rejects.toBeInstanceOf(
      OtpInfrastructureUnavailableError,
    );
    expect(missingKey.prisma.$transaction).not.toHaveBeenCalled();
    expect(missingKey.emailService.sendOtp).not.toHaveBeenCalled();

    const disabledProvider = createHarness({ provider: "disabled" });
    await expect(disabledProvider.service.requestOtp({ email, clientIp })).rejects.toBeInstanceOf(
      OtpInfrastructureUnavailableError,
    );
    expect(disabledProvider.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("does not send email or alter challenges when the transaction is throttled", async () => {
    const harness = createHarness({
      emailRequestTimes: [-300_000, -240_000, -180_000, -120_000, -61_000].map(
        (offset) => new Date(referenceTime.getTime() + offset),
      ),
    });

    await expect(harness.service.requestOtp({ email, clientIp })).rejects.toBeInstanceOf(
      OtpRateLimitExceededError,
    );
    expect(harness.transaction.authChallenge.create).not.toHaveBeenCalled();
    expect(harness.transaction.authChallenge.updateMany).not.toHaveBeenCalled();
    expect(harness.emailService.sendOtp).not.toHaveBeenCalled();
  });

  it("does not send email when challenge persistence fails", async () => {
    const harness = createHarness();
    harness.prisma.$transaction.mockRejectedValue(new Error("database-secret-sentinel"));

    await expect(harness.service.requestOtp({ email, clientIp })).rejects.toBeInstanceOf(
      OtpInfrastructureUnavailableError,
    );
    expect(harness.emailService.sendOtp).not.toHaveBeenCalled();
    expect(JSON.stringify(harness.loggedFields.map((spy) => spy.mock.calls))).not.toContain(
      "database-secret-sentinel",
    );
  });

  it("surfaces failed finalization after definitive rejection without exposing provider errors", async () => {
    const harness = createHarness({
      delivery: { outcome: "rejected", reason: "provider_rejected" },
      invalidationError: new Error("database-secret-sentinel"),
    });

    await expect(harness.service.requestOtp({ email, clientIp })).rejects.toBeInstanceOf(
      OtpChallengeFinalizationError,
    );
    expect(JSON.stringify(harness.loggedFields.map((spy) => spy.mock.calls))).not.toContain(
      "database-secret-sentinel",
    );
  });
});
