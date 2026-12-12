import { Inject, Injectable } from "@nestjs/common";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import { RequestContextStore } from "../../common/context/request-context";
import { StructuredLogger } from "../../common/logging/structured-logger";
import { EMAIL_PROVIDER } from "./email.types";
import type { EmailDeliveryResult, EmailProvider } from "./email.types";
import { renderOtpEmail } from "./otp-email.template";

const otpEmailInputSchema = z
  .object({
    recipientEmail: z.string().email().max(254),
    otpCode: z.string().regex(/^\d{6}$/),
    expiresInMinutes: z.number().int().positive(),
    idempotencyKey: z.string().min(1).max(256).optional(),
  })
  .strict();

export interface SendOtpEmailInput {
  recipientEmail: string;
  otpCode: string;
  expiresInMinutes: number;
  idempotencyKey?: string;
}

@Injectable()
export class EmailService {
  constructor(
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider,
    private readonly logger: StructuredLogger,
    private readonly requestContext: RequestContextStore,
  ) {}

  async sendOtp(input: SendOtpEmailInput): Promise<EmailDeliveryResult> {
    const parsedInput = otpEmailInputSchema.safeParse(input);
    if (!parsedInput.success) {
      throw new TypeError("Invalid OTP email request");
    }

    const rendered = renderOtpEmail(parsedInput.data);
    const startedAt = performance.now();
    let result: EmailDeliveryResult;

    try {
      result = await this.provider.send({
        recipientEmail: parsedInput.data.recipientEmail,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        ...(parsedInput.data.idempotencyKey
          ? { idempotencyKey: parsedInput.data.idempotencyKey }
          : {}),
      });
    } catch {
      result = { outcome: "ambiguous", reason: "provider_error" };
    }

    this.logOutcome(result, Math.round(performance.now() - startedAt));
    return result;
  }

  private logOutcome(result: EmailDeliveryResult, durationMs: number): void {
    const fields: Record<string, string | number> = {
      event: "email.delivery.outcome",
      provider: this.provider.providerName,
      outcome: result.outcome,
      durationMs,
    };
    const requestId = this.requestContext.getRequestId();
    if (requestId) {
      fields.requestId = requestId;
    }
    if ("reason" in result) {
      fields.reason = result.reason;
    }

    if (result.outcome === "accepted") {
      this.logger.info(fields);
    } else {
      this.logger.warn(fields);
    }
  }
}
