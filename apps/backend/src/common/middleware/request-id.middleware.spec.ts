import type { NextFunction, Request, Response } from "express";
import { REQUEST_ID_LOCAL, RequestIdMiddleware } from "./request-id.middleware";

describe(RequestIdMiddleware.name, () => {
  const middleware = new RequestIdMiddleware();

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
});

function createRequest(incomingRequestId: string): {
  request: Request;
  response: Response;
  next: NextFunction;
} {
  const request = {
    headers: { "x-request-id": incomingRequestId },
  } as unknown as Request;
  const response = {
    locals: {},
    setHeader: jest.fn(),
  } as unknown as Response;
  const next = jest.fn() as NextFunction;
  return { request, response, next };
}
