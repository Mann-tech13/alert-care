import type { Request } from "express";
import { ApplicationError } from "../../common/errors/application-error";
import { API_ERROR_CODES } from "../../common/errors/error-codes";

export function authRequired(): ApplicationError {
  return new ApplicationError({
    code: API_ERROR_CODES.UNAUTHENTICATED,
    status: 401,
    publicMessage: "Authentication required.",
  });
}

export function forbiddenTransport(): ApplicationError {
  return new ApplicationError({
    code: API_ERROR_CODES.FORBIDDEN_ROLE,
    status: 403,
    publicMessage: "Request origin or proof is invalid.",
  });
}

export function singleHeader(request: Request, name: string): string | undefined {
  let value: string | undefined;
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    if (request.rawHeaders[i].toLowerCase() !== name) continue;
    if (value !== undefined || !request.rawHeaders[i + 1]) throw authRequired();
    value = request.rawHeaders[i + 1];
  }
  return value;
}

export function cookieValue(request: Request, name: string): string | undefined {
  let value: string | undefined;
  for (const part of (singleHeader(request, "cookie") ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
    const candidate = part.slice(separator + 1).trim();
    if (value !== undefined || !candidate) throw authRequired();
    value = candidate;
  }
  return value;
}

export function isNativeTransport(request: Request): boolean {
  const transport = singleHeader(request, "x-carecircle-transport");
  if (transport === undefined) return false;
  if (
    transport !== "android" ||
    request.headers.origin !== undefined ||
    request.headers.cookie !== undefined ||
    Object.keys(request.headers).some((name) => name.startsWith("sec-fetch-"))
  ) {
    throw forbiddenTransport();
  }
  return true;
}

export function isMutation(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method);
}
