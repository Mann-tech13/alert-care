import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

export const REQUEST_ID_LOCAL = "careCircleRequestId";

export class RequestIdMiddleware {
  use(_request: Request, response: Response, next: NextFunction): void {
    const requestId = randomUUID();
    response.locals[REQUEST_ID_LOCAL] = requestId;
    response.setHeader("X-Request-Id", requestId);
    next();
  }
}

export function getRequestId(response: Response): string {
  const requestId: unknown = response.locals[REQUEST_ID_LOCAL];
  if (typeof requestId !== "string" || !isRequestId(requestId)) {
    throw new Error("Request ID middleware did not initialize a valid request ID");
  }

  return requestId;
}

function isRequestId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
