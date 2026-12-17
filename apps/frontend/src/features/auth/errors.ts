import { ApiError, TransportError } from "../../lib/api/client";

export function description(error: unknown, fallback: string) {
  if (error instanceof TransportError) {
    if (error.kind === "timeout")
      return "The request timed out. Check your connection and try again.";
    if (error.kind === "network")
      return "CareCircle could not connect. Check your internet connection and try again.";
  }
  if (error instanceof ApiError) {
    if (error.status === 403)
      return error.code === "FORBIDDEN_ROLE"
        ? "CareCircle could not verify this request. Try again to get a new security proof."
        : "You do not have permission to perform this action.";
    if (error.status === 429) return "Too many attempts. Wait before trying again.";
    if (error.status === 503) return "CareCircle is temporarily unavailable. Try again later.";
  }
  return fallback;
}
export function retryDeadline(error: unknown, now = Date.now()) {
  if (!(error instanceof ApiError) || error.status !== 429) return 0;
  const header = error.retryAfter;
  if (header && /^\d+$/.test(header)) return now + Math.max(1, Number(header)) * 1000;
  const date = header ? Date.parse(header) : NaN;
  return date > now ? date : now + 60_000;
}
