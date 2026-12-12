import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { RequestContextStore } from "../../common/context/request-context";
import { StructuredLogger } from "../../common/logging/structured-logger";
import { DisabledEmailProvider } from "./disabled-email.provider";
import { EmailModule } from "./email.module";
import { EmailService } from "./email.service";
import type { SendOtpEmailInput } from "./email.service";
import { ResendEmailProvider } from "./email.provider";
import { EMAIL_PROVIDER } from "./email.types";
import type { EmailDeliveryResult, EmailMessage, EmailProvider } from "./email.types";

class ConfigurableMockEmailProvider implements EmailProvider {
  readonly providerName = "mock" as const;
  readonly sentMessages: EmailMessage[] = [];
  result: EmailDeliveryResult = { outcome: "accepted", deliveryId: "mock-delivery-id" };
  error?: Error;

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    this.sentMessages.push({ ...message });
    if (this.error) {
      throw this.error;
    }
    return this.result;
  }
}

describe("EmailService", () => {
  const input: SendOtpEmailInput = {
    recipientEmail: "sensitive-recipient@example.com",
    otpCode: "008421",
    expiresInMinutes: 5,
    idempotencyKey: "email-delivery-key",
  };
  let provider: ConfigurableMockEmailProvider;
  let logger: StructuredLogger;
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let requestContext: RequestContextStore;
  let service: EmailService;

  beforeEach(() => {
    provider = new ConfigurableMockEmailProvider();
    logger = new StructuredLogger();
    infoSpy = jest.spyOn(logger, "info").mockImplementation(() => undefined);
    warnSpy = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
    errorSpy = jest.spyOn(logger, "error").mockImplementation(() => undefined);
    requestContext = new RequestContextStore();
    service = new EmailService(provider, logger, requestContext);
  });

  it("sends a rendered message and returns provider acceptance with request context", async () => {
    const result = await requestContext.run("request-123", () => service.sendOtp(input));

    expect(result).toEqual({ outcome: "accepted", deliveryId: "mock-delivery-id" });
    expect(provider.sentMessages).toHaveLength(1);
    expect(provider.sentMessages[0]).toMatchObject({
      recipientEmail: input.recipientEmail,
      subject: "Your CareCircle verification code",
      idempotencyKey: input.idempotencyKey,
    });
    expect(provider.sentMessages[0].text).toContain(input.otpCode);
    expect(infoSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "email.delivery.outcome",
        provider: "mock",
        outcome: "accepted",
        requestId: "request-123",
      }),
    );
  });

  it.each<EmailDeliveryResult>([
    { outcome: "rejected", reason: "provider_rejected" },
    { outcome: "ambiguous", reason: "timeout" },
    { outcome: "disabled" },
  ])("returns and logs the non-success outcome %#", async (result) => {
    provider.result = result;

    await expect(service.sendOtp(input)).resolves.toEqual(result);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "email.delivery.outcome",
        outcome: result.outcome,
      }),
    );
  });

  it("maps provider exceptions to an ambiguous outcome without exposing error details", async () => {
    provider.error = new Error("provider-secret-sentinel");

    await expect(service.sendOtp(input)).resolves.toEqual({
      outcome: "ambiguous",
      reason: "provider_error",
    });

    const loggedFields = JSON.stringify([
      ...infoSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]);
    expect(loggedFields).not.toMatch(
      /sensitive-recipient@example\.com|008421|email-delivery-key|provider-secret-sentinel/,
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "ambiguous",
        reason: "provider_error",
      }),
    );
  });

  it("rejects invalid addresses, OTPs, and idempotency keys before calling a provider", async () => {
    for (const invalidInput of [
      { ...input, recipientEmail: "not-an-email" },
      { ...input, otpCode: "secret-code" },
      { ...input, idempotencyKey: "" },
    ]) {
      await expect(service.sendOtp(invalidInput)).rejects.toThrow("Invalid OTP email request");
    }

    expect(provider.sentMessages).toHaveLength(0);
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("provides a Nest module whose disabled provider never reports success", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              emailProvider: "disabled",
              emailFromName: "CareCircle",
              emailTimeoutMs: 10_000,
            }),
          ],
        }),
        EmailModule,
      ],
    })
      .overrideProvider(StructuredLogger)
      .useValue(logger)
      .compile();

    try {
      expect(moduleRef.get(EMAIL_PROVIDER)).toBeInstanceOf(DisabledEmailProvider);
      const emailService = moduleRef.get(EmailService);
      await expect(emailService.sendOtp(input)).resolves.toEqual({ outcome: "disabled" });
    } finally {
      await moduleRef.close();
    }
  });

  it("constructs the Resend adapter from validated configuration without sending", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              emailProvider: "resend",
              resendApiKey: "re_test_placeholder",
              emailFromAddress: "no-reply@example.com",
              emailFromName: "CareCircle",
              emailTimeoutMs: 10_000,
            }),
          ],
        }),
        EmailModule,
      ],
    })
      .overrideProvider(StructuredLogger)
      .useValue(logger)
      .compile();

    try {
      expect(moduleRef.get(EMAIL_PROVIDER)).toBeInstanceOf(ResendEmailProvider);
    } finally {
      await moduleRef.close();
    }
  });
});
