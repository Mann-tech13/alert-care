import { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { firstValueFrom, of } from "rxjs";
import { Readable } from "node:stream";
import { StreamableFile } from "@nestjs/common";
import type { Request, Response } from "express";
import { SKIP_RESPONSE_ENVELOPE } from "../decorators/skip-response-envelope.decorator";
import { REQUEST_ID_LOCAL } from "../middleware/request-id.middleware";
import { ApiResponseEnvelope, PaginatedResult } from "../types/api-response.types";
import { ResponseEnvelopeInterceptor } from "./response-envelope.interceptor";

const REQUEST_ID = "c06c0e0a-30f8-41b8-8ee8-d38c2ffb5a10";

describe(ResponseEnvelopeInterceptor.name, () => {
  const interceptor = new ResponseEnvelopeInterceptor(new Reflector());

  it("wraps ordinary results and includes the request ID", async () => {
    const result = await runInterceptor(interceptor, { answer: 42 });

    expect(result).toEqual({
      data: { answer: 42 },
      meta: { requestId: REQUEST_ID },
    });
  });

  it("preserves arrays, null, and objects that resemble response envelopes", async () => {
    await expect(runInterceptor(interceptor, [1, 2])).resolves.toEqual({
      data: [1, 2],
      meta: { requestId: REQUEST_ID },
    });
    await expect(runInterceptor(interceptor, null)).resolves.toEqual({
      data: null,
      meta: { requestId: REQUEST_ID },
    });
    await expect(
      runInterceptor(interceptor, { data: ["ordinary"], page: { hasMore: true } }),
    ).resolves.toEqual({
      data: { data: ["ordinary"], page: { hasMore: true } },
      meta: { requestId: REQUEST_ID },
    });
  });

  it("wraps explicitly paginated results with the documented page shape", async () => {
    const result = new PaginatedResult([{ id: "one" }], {
      nextCursor: null,
      hasMore: false,
    });

    await expect(runInterceptor(interceptor, result)).resolves.toEqual({
      data: [{ id: "one" }],
      page: { nextCursor: null, hasMore: false },
      meta: { requestId: REQUEST_ID },
    });
  });

  it("does not wrap an explicitly identified API response a second time", async () => {
    const result = new ApiResponseEnvelope(
      { id: "one" },
      { requestId: "untrusted-controller-value" },
    );

    await expect(runInterceptor(interceptor, result)).resolves.toEqual({
      data: { id: "one" },
      meta: { requestId: REQUEST_ID },
    });
  });

  it("does not envelope 204, HEAD, redirects, file responses, or streams", async () => {
    const response204 = createResponse({ statusCode: 204 });
    await expect(
      runInterceptor(interceptor, { body: true }, { response: response204 }),
    ).resolves.toEqual({ body: true });

    await expect(runInterceptor(interceptor, { body: true }, { method: "HEAD" })).resolves.toEqual({
      body: true,
    });
    await expect(
      runInterceptor(interceptor, "redirect", {
        response: createResponse({ statusCode: 302 }),
      }),
    ).resolves.toBe("redirect");
    await expect(
      runInterceptor(interceptor, new StreamableFile(Buffer.from("file"))),
    ).resolves.toBeInstanceOf(StreamableFile);

    const stream = Readable.from(["stream"]);
    await expect(runInterceptor(interceptor, stream)).resolves.toBe(stream);
  });

  it("respects response-envelope opt-out metadata", async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(SKIP_RESPONSE_ENVELOPE, true, handler);

    await expect(runInterceptor(interceptor, { status: "ok" }, { handler })).resolves.toEqual({
      status: "ok",
    });
  });

  it("leaves the selected status and existing headers untouched", async () => {
    const response = createResponse({ statusCode: 201 });
    response.setHeader("X-Existing", "preserved");

    await runInterceptor(interceptor, { created: true }, { response });

    expect(response.statusCode).toBe(201);
    expect(response.getHeader("X-Existing")).toBe("preserved");
  });
});

async function runInterceptor(
  interceptor: ResponseEnvelopeInterceptor,
  result: unknown,
  options: {
    method?: string;
    response?: Response;
    handler?: () => unknown;
  } = {},
): Promise<unknown> {
  const request = { method: options.method ?? "GET" } as Request;
  const response = options.response ?? createResponse();
  const handler = options.handler ?? (() => undefined);
  const context = {
    getHandler: () => handler,
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;

  return firstValueFrom(
    interceptor.intercept(context, {
      handle: () => of(result),
    }),
  );
}

function createResponse(overrides: Partial<Response> = {}): Response {
  const headers = new Map<string, number | string | string[]>();
  return {
    locals: { [REQUEST_ID_LOCAL]: REQUEST_ID },
    statusCode: 200,
    headersSent: false,
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    setHeader: (name: string, value: number | string | string[]) => {
      headers.set(name.toLowerCase(), value);
    },
    ...overrides,
  } as Response;
}
