import type { CreateEmailOptions, CreateEmailRequestOptions, CreateEmailResponse } from "resend";
import type { EmailDeliveryResult, EmailMessage, EmailProvider } from "./email.types";

export interface ResendEmailClient {
  emails: {
    send(
      payload: CreateEmailOptions,
      requestOptions?: CreateEmailRequestOptions,
    ): Promise<CreateEmailResponse>;
  };
}

export class ResendEmailProvider implements EmailProvider {
  readonly providerName = "resend" as const;

  constructor(
    private readonly resend: ResendEmailClient,
    private readonly from: string,
    private readonly timeoutMs: number,
  ) {}

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      const response = await this.resend.emails.send(
        {
          from: this.from,
          to: message.recipientEmail,
          subject: message.subject,
          text: message.text,
          html: message.html,
        },
        {
          signal,
          ...(message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : {}),
        },
      );

      if (response.error) {
        const statusCode = response.error.statusCode;
        if (typeof statusCode === "number" && statusCode >= 400 && statusCode < 500) {
          return { outcome: "rejected", reason: "provider_rejected" };
        }
        return {
          outcome: "ambiguous",
          reason: signal.aborted
            ? "timeout"
            : statusCode === null
              ? "transport_error"
              : "provider_error",
        };
      }

      if (!response.data || typeof response.data.id !== "string" || response.data.id.length === 0) {
        return { outcome: "ambiguous", reason: "provider_error" };
      }

      return { outcome: "accepted", deliveryId: response.data.id };
    } catch {
      return {
        outcome: "ambiguous",
        reason: signal.aborted ? "timeout" : "transport_error",
      };
    }
  }
}
