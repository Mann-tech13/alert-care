import { Injectable } from "@nestjs/common";
import { performance } from "node:perf_hooks";
import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { RequestContextStore } from "../context/request-context";
import { StructuredLogger } from "../logging/structured-logger";

export const REQUEST_ID_LOCAL = "careCircleRequestId";

@Injectable()
export class RequestIdMiddleware {
  constructor(
    private readonly requestContext: RequestContextStore,
    private readonly logger: StructuredLogger,
  ) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const requestId = randomUUID();
    response.locals[REQUEST_ID_LOCAL] = requestId;
    response.setHeader("X-Request-Id", requestId);
    const startedAt = performance.now();
    let completed = false;

    response.once("finish", () => {
      if (!completed) {
        completed = true;
        this.logRequest(request, response, requestId, startedAt, "completed");
      }
    });
    response.once("close", () => {
      if (!completed) {
        completed = true;
        this.logRequest(request, response, requestId, startedAt, "aborted");
      }
    });

    this.requestContext.run(requestId, next);
  }

  private logRequest(
    request: Request,
    response: Response,
    requestId: string,
    startedAt: number,
    outcome: "completed" | "aborted",
  ): void {
    const method = safeMethod(request.method);
    const route = safeRoute(request.route?.path);

    this.logger.info({
      event: `http.request.${outcome}`,
      requestId,
      method,
      route,
      statusCode: response.statusCode,
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
    });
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

function safeMethod(method: string): string {
  const normalized = method.toUpperCase();
  return ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(normalized)
    ? normalized
    : "OTHER";
}

function safeRoute(route: string | string[] | undefined): string {
  if (typeof route !== "string" || route.length > 160 || !route.startsWith("/")) {
    return "unmatched";
  }
  return route;
}
