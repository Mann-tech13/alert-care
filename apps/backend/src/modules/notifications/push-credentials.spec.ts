import { ConfigService } from "@nestjs/config";
import { PushCredentials } from "./push-credentials";

describe("notification token storage", () => {
  const config = { FCM_TOKEN_ENCRYPTION_KEY: "a1".repeat(32), FCM_TOKEN_HMAC_KEY: "a2".repeat(32) };
  const credentials = new PushCredentials(new ConfigService(config));

  it("randomizes authenticated ciphertext while preserving the keyed lookup", () => {
    const first = credentials.protect("test-registration-token");
    const second = credentials.protect("test-registration-token");
    expect(first.fcmTokenCiphertext).not.toEqual(second.fcmTokenCiphertext);
    expect(first.fcmTokenHmac).toEqual(second.fcmTokenHmac);
    expect(credentials.open(first.fcmTokenCiphertext)).toBe("test-registration-token");
    first.fcmTokenCiphertext[29] ^= 1;
    expect(() => credentials.open(first.fcmTokenCiphertext)).toThrow();
  });

  it("rejects identical encryption and HMAC keys", () => {
    expect(
      () =>
        new PushCredentials(
          new ConfigService({ ...config, FCM_TOKEN_HMAC_KEY: config.FCM_TOKEN_ENCRYPTION_KEY }),
        ),
    ).toThrow();
  });
});
