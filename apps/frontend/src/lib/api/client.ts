import { z } from "zod";
import { config } from "../config";

const meta = z.object({ requestId: z.string() });
const success = z.object({ data: z.unknown().nonoptional(), meta });
const page = z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() });
const paginated = success.extend({ data: z.array(z.unknown()), page });
const errorDetail = z.object({
  field: z.string().optional(),
  code: z.string().optional(),
  message: z.string(),
});
const failure = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.array(errorDetail) }),
  meta,
});
export type ApiResult<T> = { data: T; meta: z.infer<typeof meta> };
export type ApiPage<T> = ApiResult<T[]> & { page: z.infer<typeof page> };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
    readonly details: readonly z.infer<typeof errorDetail>[] = [],
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class TransportError extends Error {
  constructor(
    readonly kind: "network" | "timeout" | "invalid-response",
    options?: ErrorOptions,
  ) {
    super(
      {
        network: "Could not connect to CareCircle.",
        timeout: "The request timed out.",
        "invalid-response": "CareCircle returned an unexpected response.",
      }[kind],
      options,
    );
    this.name = "TransportError";
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  csrfProof?: string;
  csrfBootstrap?: "preauth" | "session";
  idempotencyKey?: string;
};
type Transport = (url: string, init: RequestInit) => Promise<Response>;
const webTransport: Transport = (url, init) =>
  fetch(url, { ...init, credentials: "include", redirect: "error" });

export function createApiClient(transport: Transport = webTransport) {
  async function request(
    path: string,
    options: RequestOptions = {},
    empty = false,
  ): Promise<unknown> {
    if (!path.startsWith("/") || path.startsWith("//") || /[\\\r\n]/.test(path))
      throw new TypeError("Expected an API-relative path.");
    const url = config.apiBaseUrl + path;
    if (!new URL(url, "https://api.invalid").pathname.startsWith(config.apiBaseUrl + "/"))
      throw new TypeError("Expected a path below the API base URL.");
    options.signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 15_000);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const headers = new Headers({ Accept: "application/json" });
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (options.csrfProof) headers.set("X-CSRF-Proof", options.csrfProof);
    if (options.csrfBootstrap) headers.set("X-CSRF-Bootstrap", options.csrfBootstrap);
    if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);
    let response: Response;
    let payload: unknown;
    try {
      response = await transport(url, {
        method: options.method ?? "GET",
        headers,
        signal,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
      if (response.status !== 204) {
        const body = await response.text();
        try {
          payload = JSON.parse(body);
        } catch {
          payload = undefined;
        }
      }
    } catch (cause) {
      if (signal.aborted) {
        if (signal.reason === timeout.reason) throw new TransportError("timeout", { cause });
        throw signal.reason;
      }
      throw new TransportError("network", { cause });
    }
    if (!response.ok) {
      const result = failure.safeParse(payload);
      const requestId = response.headers.get("X-Request-Id") ?? undefined;
      const retry = response.headers.get("Retry-After") ?? undefined;
      if (!result.success)
        throw new ApiError(
          "The request could not be completed.",
          response.status,
          "HTTP_ERROR",
          requestId,
          [],
          retry,
        );
      const {
        error,
        meta: { requestId: id },
      } = result.data;
      throw new ApiError(error.message, response.status, error.code, id, error.details, retry);
    }
    if (empty ? response.status !== 204 : payload === undefined)
      throw new TransportError("invalid-response");
    return payload;
  }
  function decode<T>(schema: z.ZodType<T>, value: unknown): T {
    const result = schema.safeParse(value);
    if (!result.success) throw new TransportError("invalid-response");
    return result.data;
  }
  return {
    async json<T>(
      path: string,
      schema: z.ZodType<T>,
      options?: RequestOptions,
    ): Promise<ApiResult<T>> {
      const result = decode(success, await request(path, options));
      return { ...result, data: decode(schema, result.data) };
    },
    async page<T>(
      path: string,
      schema: z.ZodType<T>,
      options?: RequestOptions,
    ): Promise<ApiPage<T>> {
      const result = decode(paginated, await request(path, options));
      return { ...result, data: decode(z.array(schema), result.data) };
    },
    async empty(path: string, options?: RequestOptions): Promise<void> {
      await request(path, options, true);
    },
    async raw<T>(path: string, schema: z.ZodType<T>, options?: RequestOptions): Promise<T> {
      return decode(schema, await request(path, options));
    },
  };
}

export const api = createApiClient(
  import.meta.env.MODE === "android"
    ? async (url, init) =>
        (await import("../../platform/android/transport")).androidSession.request(url, init)
    : webTransport,
);
