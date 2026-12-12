import type { NextFunction, Request, Response } from "express";
import { EventEmitter } from "node:events";
import { RequestContextStore } from "../context/request-context";
import { StructuredLogger } from "../logging/structured-logger";
import { REQUEST_ID_LOCAL, RequestIdMiddleware } from "./request-id.middleware";

describe(RequestIdMiddleware.name, () => {
  const context = new RequestContextStore();
  const loggerInfo = jest.fn();
  const logger = {
    info: loggerInfo,
    warn: jest.fn(),
    error: jest.fn(),
  } as unknown as StructuredLogger;
  const middleware = new RequestIdMiddleware(context, logger);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("generates a UUID and propagates it to response metadata storage and headers", () => {
    const { request, response, next } = createRequest("incoming-id");

    middleware.use(request, response, next);

    const requestId = response.locals[REQUEST_ID_LOCAL] as string;
    expect(requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(requestId).not.toBe("incoming-id");
    expect(response.setHeader).toHaveBeenCalledWith("X-Request-Id", requestId);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each(["not a UUID", "unsafe/id", "x".repeat(512)])(
    "replaces malformed, unsafe, or oversized client request IDs",
    (incomingRequestId) => {
      const { request, response, next } = createRequest(incomingRequestId);

      middleware.use(request, response, next);

      const requestId = response.locals[REQUEST_ID_LOCAL] as string;
      expect(requestId).not.toBe(incomingRequestId);
      expect(requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(next).toHaveBeenCalledTimes(1);
    },
  );

  it("logs only a route template and logs completion once", () => {
    const { request, response, next, events } = createRequest("incoming-id");
    request.method = "GET";
    request.route = { path: "/users/:userId" } as Request["route"];
    response.statusCode = 200;

    middleware.use(request, response, next);
    events.emit("finish");
    events.emit("close");

    expect(loggerInfo).toHaveBeenCalledTimes(1);
    expect(loggerInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "http.request.completed",
        method: "GET",
        route: "/users/:userId",
        statusCode: 200,
      }),
    );
    expect(JSON.stringify(loggerInfo.mock.calls)).not.toContain("incoming-id");
  });

  it("logs an aborted response without including the requested URL", () => {
    const { request, response, next, events } = createRequest("incoming-id");
    request.method = "GET";
    request.url = "/users/private-value";

    middleware.use(request, response, next);
    events.emit("close");

    expect(loggerInfo).toHaveBeenCalledTimes(1);
    expect(loggerInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "http.request.aborted",
        route: "unmatched",
      }),
    );
    expect(JSON.stringify(loggerInfo.mock.calls)).not.toContain("private-value");
  });

  it("does not log completion if finish arrives after an abort", () => {
    const { request, response, next, events } = createRequest("incoming-id");
    request.method = "GET";

    middleware.use(request, response, next);
    events.emit("close");
    events.emit("finish");

    expect(loggerInfo).toHaveBeenCalledTimes(1);
    expect(loggerInfo).toHaveBeenCalledWith(
      expect.objectContaining({ event: "http.request.aborted" }),
    );
  });

  it("isolates request context between asynchronous operations", async () => {
    const observed = await Promise.all(
      ["request-one", "request-two"].map(
        (requestId) =>
          new Promise<string | undefined>((resolve) => {
            context.run(requestId, () => {
              setImmediate(() => resolve(context.getRequestId()));
            });
          }),
      ),
    );

    expect(observed).toEqual(["request-one", "request-two"]);
  });
});

function createRequest(incomingRequestId: string): {
  request: Request;
  response: Response;
  next: NextFunction;
  events: EventEmitter;
} {
  const events = new EventEmitter();
  const request = {
    headers: { "x-request-id": incomingRequestId },
  } as unknown as Request;
  const response = {
    locals: {},
    setHeader: jest.fn(),
    statusCode: 200,
    once: events.once.bind(events),
  } as unknown as Response;
  const next = jest.fn() as NextFunction;
  return { request, response, next, events };
}
