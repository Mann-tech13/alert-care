import { Injectable } from "@nestjs/common";
import type { EmailDeliveryResult, EmailProvider } from "./email.types";

@Injectable()
export class DisabledEmailProvider implements EmailProvider {
  readonly providerName = "disabled" as const;

  async send(): Promise<EmailDeliveryResult> {
    return { outcome: "disabled" };
  }
}
