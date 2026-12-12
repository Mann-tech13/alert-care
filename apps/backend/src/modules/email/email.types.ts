export type EmailProviderName = "disabled" | "resend" | "mock";

export type EmailDeliveryResult =
  | { outcome: "accepted"; deliveryId: string }
  | { outcome: "rejected"; reason: "provider_rejected" }
  | { outcome: "ambiguous"; reason: "timeout" | "transport_error" | "provider_error" }
  | { outcome: "disabled" };

export interface EmailMessage {
  recipientEmail: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
}

export interface EmailProvider {
  readonly providerName: EmailProviderName;
  send(message: EmailMessage): Promise<EmailDeliveryResult>;
}

export const EMAIL_PROVIDER = Symbol("EMAIL_PROVIDER");
