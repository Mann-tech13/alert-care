import { createHash, randomBytes } from "node:crypto";

export const WEB_SESSION_TTL_SECONDS = 2_592_000;
export const ANDROID_ACCESS_TTL_SECONDS = 900;
export const ANDROID_SESSION_TTL_SECONDS = 2_592_000;
export const TOKEN_RANDOM_BYTES = 32;

const credentialPrefixes = {
  webSession: "ccw1_",
  androidAccess: "cca1_",
  androidRefresh: "ccr1_",
} as const;

export type SessionCredentialPurpose = keyof typeof credentialPrefixes;

export function generateSessionCredential(purpose: SessionCredentialPurpose): string {
  return credentialPrefixes[purpose] + randomBytes(TOKEN_RANDOM_BYTES).toString("base64url");
}

export function digestSessionCredential(
  purpose: SessionCredentialPurpose,
  credential: string,
): string {
  const prefix = credentialPrefixes[purpose];
  const encoded = credential.slice(prefix.length);
  if (!credential.startsWith(prefix) || !/^[A-Za-z0-9_-]{43}$/.test(encoded)) {
    throw new TypeError("Invalid session credential.");
  }
  const bytes = Buffer.from(encoded, "base64url");
  if (bytes.length !== TOKEN_RANDOM_BYTES || bytes.toString("base64url") !== encoded) {
    throw new TypeError("Invalid session credential.");
  }
  return createHash("sha256").update(credential, "ascii").digest("hex");
}
