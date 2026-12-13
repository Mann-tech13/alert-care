import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { familyError } from "../families/family-policy";

@Injectable()
export class PushCredentials {
  private readonly encryption?: Buffer;
  private readonly digest?: Buffer;

  constructor(config: ConfigService) {
    const read = (name: string) => {
      const value = config.get<string>(name);
      if (!value) return undefined;
      if (!/^[0-9a-f]{64}$/i.test(value))
        throw new Error(name + " must be a 32-byte hexadecimal key.");
      return Buffer.from(value, "hex");
    };
    this.encryption = read("FCM_TOKEN_ENCRYPTION_KEY");
    this.digest = read("FCM_TOKEN_HMAC_KEY");
    if (
      Boolean(this.encryption) !== Boolean(this.digest) ||
      (this.encryption && this.digest && this.encryption.equals(this.digest))
    )
      throw new Error("Configure two distinct FCM token keys.");
    if (config.get("PUSH_PROVIDER") === "firebase" && !this.encryption)
      throw new Error("Firebase requires FCM token keys.");
  }

  protect(token: string) {
    if (!this.encryption || !this.digest)
      throw familyError(503, "Push registration is unavailable.");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryption, iv);
    const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return {
      fcmTokenCiphertext: Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), encrypted]),
      fcmTokenHmac: createHmac("sha256", this.digest).update(token).digest(),
    };
  }

  open(value: Uint8Array) {
    if (!this.encryption || value[0] !== 1 || value.length <= 29)
      throw new Error("Invalid push credential.");
    const decipher = createDecipheriv("aes-256-gcm", this.encryption, value.subarray(1, 13));
    decipher.setAuthTag(value.subarray(13, 29));
    return Buffer.concat([decipher.update(value.subarray(29)), decipher.final()]).toString("utf8");
  }
}
