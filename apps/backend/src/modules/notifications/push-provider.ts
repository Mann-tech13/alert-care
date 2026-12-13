import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { ConfigService } from "@nestjs/config";
import { z } from "zod";

export const PUSH_PROVIDER = Symbol("PUSH_PROVIDER");
export type PushMessage = {
  token: string;
  alertId: string;
  expiresAt: Date;
  responseRequested: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
};
export type PushOutcome =
  | { status: "PROVIDER_ACCEPTED"; messageId: string }
  | {
      status: "FAILED" | "UNKNOWN";
      code: "INVALID_TOKEN" | "PERMANENT" | "TRANSIENT" | "AMBIGUOUS";
    };
export interface PushProvider {
  send(message: PushMessage): Promise<PushOutcome>;
}

export class MockPushProvider implements PushProvider {
  constructor(
    private readonly outcome: PushOutcome = {
      status: "PROVIDER_ACCEPTED",
      messageId: "mock-accepted",
    },
  ) {}
  send(): Promise<PushOutcome> {
    return Promise.resolve(this.outcome);
  }
}

const accountSchema = z.object({
  project_id: z.string().regex(/^[a-z0-9-]{1,100}$/),
  client_email: z.email(),
  private_key: z.string(),
});
const oauthSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
});
const acceptedSchema = z.object({ name: z.string().max(1024).min(1) });
const errorSchema = z.object({
  error: z.object({
    details: z
      .array(z.object({ "@type": z.string(), errorCode: z.string().optional() }))
      .optional(),
  }),
});
const oauthUrl = "https://oauth2.googleapis.com/token";

class FirebasePushProvider implements PushProvider {
  private readonly account: z.infer<typeof accountSchema>;
  private readonly key: KeyObject;
  private cached?: { token: string; expiresAt: number };

  constructor(path: string | undefined) {
    try {
      if (!path) throw new Error();
      this.account = accountSchema.parse(JSON.parse(readFileSync(path, "utf8")));
      this.key = createPrivateKey(this.account.private_key);
      if (this.key.asymmetricKeyType !== "rsa") throw new Error();
    } catch {
      throw new Error(
        "Set GOOGLE_APPLICATION_CREDENTIALS to a valid Firebase service account file.",
      );
    }
  }

  private async accessToken() {
    if (this.cached && this.cached.expiresAt > Date.now() + 60_000) return this.cached.token;
    const iat = Math.floor(Date.now() / 1000);
    const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
    const jwt =
      encode({ alg: "RS256", typ: "JWT" }) +
      "." +
      encode({
        iss: this.account.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: oauthUrl,
        iat,
        exp: iat + 3600,
      });
    const assertion =
      jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), this.key).toString("base64url");
    const response = await fetch(oauthUrl, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!response.ok) throw new Error("OAuth exchange failed.");
    const token = oauthSchema.parse(await response.json());
    this.cached = { token: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
    return this.cached.token;
  }

  async send(message: PushMessage): Promise<PushOutcome> {
    let accessToken: string;
    try {
      accessToken = await this.accessToken();
    } catch {
      return { status: "FAILED", code: "TRANSIENT" };
    }
    const ttl = Math.floor((message.expiresAt.getTime() - Date.now()) / 1000);
    if (ttl < 1) return { status: "FAILED", code: "PERMANENT" };
    try {
      const response = await fetch(
        "https://fcm.googleapis.com/v1/projects/" + this.account.project_id + "/messages:send",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
          body: JSON.stringify({
            message: {
              token: message.token,
              notification: {
                title: "CareCircle",
                body: message.responseRequested
                  ? "Open CareCircle to record a response."
                  : "You have a new CareCircle notification.",
              },
              data: { alertId: message.alertId },
              android: {
                ttl: ttl + "s",
                notification: {
                  channel_id: `carecircle_${message.soundEnabled ? "sound" : "silent"}_${message.vibrationEnabled ? "vibrate" : "steady"}`,
                },
              },
            },
          }),
        },
      );
      if (response.ok)
        return {
          status: "PROVIDER_ACCEPTED",
          messageId: acceptedSchema.parse(await response.json()).name,
        };
      if (response.status === 429 || response.status === 503 || response.status === 500)
        return { status: "FAILED", code: "TRANSIENT" };
      if (response.status >= 500) return { status: "UNKNOWN", code: "AMBIGUOUS" };
      const parsed = errorSchema.safeParse(await response.json().catch(() => null));
      const code =
        parsed.success &&
        parsed.data.error.details?.find(
          (detail) => detail["@type"] === "type.googleapis.com/google.firebase.fcm.v1.FcmError",
        )?.errorCode;
      if (code === "UNREGISTERED" || code === "INVALID_ARGUMENT")
        return { status: "FAILED", code: "INVALID_TOKEN" };
      return { status: "FAILED", code: "PERMANENT" };
    } catch {
      return { status: "UNKNOWN", code: "AMBIGUOUS" };
    }
  }
}

export function createPushProvider(config: ConfigService): PushProvider | null {
  const provider = config.get<string>("PUSH_PROVIDER") ?? "disabled";
  if (provider === "disabled") return null;
  if (provider === "mock" && config.get("nodeEnv") !== "production") return new MockPushProvider();
  if (provider === "firebase")
    return new FirebasePushProvider(config.get<string>("GOOGLE_APPLICATION_CREDENTIALS"));
  throw new Error("Invalid PUSH_PROVIDER.");
}
