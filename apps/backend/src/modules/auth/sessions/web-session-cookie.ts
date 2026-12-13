import type { CookieOptions } from "express";
import type { NodeEnvironment } from "../../../config/environment.schema";

type WebSessionCookiePolicy = {
  name: "__Host-carecircle_session" | "carecircle_session_dev";
  options: Pick<CookieOptions, "httpOnly" | "secure" | "sameSite" | "path" | "expires">;
};

export function webSessionCookiePolicy(
  nodeEnv: NodeEnvironment,
  sessionExpiresAt: Date,
): WebSessionCookiePolicy | null {
  // HTTP Expires has second precision. Round down and use the fixed database deadline.
  // Express converts maxAge from milliseconds and replaces expires using its own current time.
  const expiresAtMs = Math.floor(sessionExpiresAt.getTime() / 1000) * 1000;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return null;
  }
  const secure = nodeEnv === "production";
  return {
    name: secure ? "__Host-carecircle_session" : "carecircle_session_dev",
    options: { httpOnly: true, secure, sameSite: "lax", path: "/", expires: new Date(expiresAtMs) },
  };
}
