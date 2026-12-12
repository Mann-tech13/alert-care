import type { CreateEmailOptions, CreateEmailRequestOptions, CreateEmailResponse } from "resend";
import { ResendEmailProvider } from "./email.provider";
import type { ResendEmailClient } from "./email.provider";
import type { EmailMessage } from "./email.types";

describe("ResendEmailProvider", () => {
  const message: EmailMessage = {
    recipientEmail: "recipient@example.com",
    subject: "Verification",
    text: "Plain text",
    html: "<p>HTML</p>",
    idempotencyKey: "stable-delivery-key",
  };
  let response: CreateEmailResponse;
  let sendCount: number;
  let captured:
    | {
        payload: CreateEmailOptions;
        requestOptions: CreateEmailRequestOptions | undefined;
      }
    | undefined;
  let client: ResendEmailClient;

  beforeEach(() => {
    response = { data: { id: "resend-email-id" }, error: null, headers: null };
    sendCount = 0;
    captured = undefined;
    client = {
      emails: {
        send: async (payload, requestOptions) => {
          sendCount += 1;
          captured = { payload, requestOptions };
          return response;
        },
      },
    };
  });

  it("sends with configured sender, idempotency key, and a cancellable timeout signal", async () => {
    const provider = new ResendEmailProvider(client, "CareCircle <no-reply@example.com>", 1000);

    await expect(provider.send(message)).resolves.toEqual({
      outcome: "accepted",
      deliveryId: "resend-email-id",
    });
    expect(sendCount).toBe(1);
    expect(captured?.payload).toMatchObject({
      from: "CareCircle <no-reply@example.com>",
      to: message.recipientEmail,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    expect(captured?.requestOptions?.idempotencyKey).toBe("stable-delivery-key");
    expect(captured?.requestOptions?.signal).toBeInstanceOf(AbortSignal);
  });

  it("classifies a definitive provider rejection without exposing provider details", async () => {
    response = {
      data: null,
      error: {
        message: "provider-secret-sentinel",
        statusCode: 422,
        name: "validation_error",
      },
      headers: null,
    };
    const provider = new ResendEmailProvider(client, "CareCircle <no-reply@example.com>", 1000);

    await expect(provider.send(message)).resolves.toEqual({
      outcome: "rejected",
      reason: "provider_rejected",
    });
  });

  it.each([null, 503])("classifies status %s as ambiguous", async (statusCode) => {
    response = {
      data: null,
      error: {
        message: "provider-secret-sentinel",
        statusCode,
        name: "application_error",
      },
      headers: null,
    };
    const provider = new ResendEmailProvider(client, "CareCircle <no-reply@example.com>", 1000);

    await expect(provider.send(message)).resolves.toMatchObject({ outcome: "ambiguous" });
  });

  it("treats a timed-out request as ambiguous and does not retry it", async () => {
    let receivedSignal: AbortSignal | undefined;
    client = {
      emails: {
        send: (_payload, requestOptions) =>
          new Promise((_resolve, reject) => {
            sendCount += 1;
            receivedSignal = requestOptions?.signal;
            receivedSignal?.addEventListener("abort", () => reject(new Error("request aborted")), {
              once: true,
            });
          }),
      },
    };
    const provider = new ResendEmailProvider(client, "CareCircle <no-reply@example.com>", 5);

    await expect(provider.send(message)).resolves.toEqual({
      outcome: "ambiguous",
      reason: "timeout",
    });
    expect(receivedSignal?.aborted).toBe(true);
    expect(sendCount).toBe(1);
  });

  it("maps transport exceptions to an ambiguous result", async () => {
    client = {
      emails: {
        send: async () => {
          throw new Error("provider-secret-sentinel");
        },
      },
    };
    const provider = new ResendEmailProvider(client, "CareCircle <no-reply@example.com>", 1000);

    await expect(provider.send(message)).resolves.toEqual({
      outcome: "ambiguous",
      reason: "transport_error",
    });
  });
});
