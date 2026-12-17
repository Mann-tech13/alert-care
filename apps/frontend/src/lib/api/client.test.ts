import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApiClient } from "./client";

const data = { name: "Sample" };
const meta = { requestId: "request-1" };
const schema = z.object({ name: z.string() });

describe("API transport", () => {
  it("rejects paths that escape the API base before calling the transport", async () => {
    const transport = vi.fn();
    await expect(createApiClient(transport).json("/../other", schema)).rejects.toThrow(TypeError);
    expect(transport).not.toHaveBeenCalled();
  });
  it("unwraps a success envelope and forwards CSRF metadata", async () => {
    const transport = vi.fn(async () => Response.json({ data, meta }));
    const api = createApiClient(transport);
    await expect(
      api.json("/example", schema, {
        method: "POST",
        body: data,
        csrfProof: "proof",
        idempotencyKey: "key",
      }),
    ).resolves.toEqual({ data, meta });
    const init = (transport.mock.calls as unknown as [string, RequestInit][])[0][1];
    expect((init.headers as Headers).get("X-CSRF-Proof")).toBe("proof");
    expect((init.headers as Headers).get("Idempotency-Key")).toBe("key");
    expect(init.body).toBe(JSON.stringify(data));
  });
  it("preserves cursor metadata", async () => {
    const page = { nextCursor: "next", hasMore: true };
    const api = createApiClient(async () => Response.json({ data: [data], page, meta }));
    await expect(api.page("/example", schema)).resolves.toEqual({ data: [data], page, meta });
  });
  it("retains application errors and request IDs", async () => {
    const error = { code: "RATE_LIMITED", message: "Try later", details: [] };
    const api = createApiClient(async () =>
      Response.json({ error, meta }, { status: 429, headers: { "Retry-After": "30" } }),
    );
    await expect(api.json("/example", schema)).rejects.toMatchObject({
      ...error,
      status: 429,
      requestId: "request-1",
      retryAfter: "30",
    });
  });
  it("handles 204 and unwrapped payloads", async () => {
    await expect(
      createApiClient(async () => new Response(null, { status: 204 })).empty("/example"),
    ).resolves.toBeUndefined();
    await expect(
      createApiClient(async () => Response.json(data)).raw("/health", schema),
    ).resolves.toEqual(data);
  });
  it("rejects malformed successful responses", async () => {
    await expect(
      createApiClient(async () => Response.json({ data: null, meta })).json("/example", schema),
    ).rejects.toMatchObject({ kind: "invalid-response" });
  });
  it("classifies network failures", async () => {
    await expect(
      createApiClient(async () => {
        throw new TypeError("offline");
      }).json("/example", schema),
    ).rejects.toMatchObject({ kind: "network" });
  });
  const waitForAbort = (_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init.signal!;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  it("propagates caller cancellation", async () => {
    const abort = new AbortController();
    const pending = createApiClient(waitForAbort).json("/example", schema, {
      signal: abort.signal,
    });
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
  it("classifies a timeout separately from caller cancellation", async () => {
    await expect(
      createApiClient(waitForAbort).json("/example", schema, { timeoutMs: 10 }),
    ).rejects.toMatchObject({ kind: "timeout" });
  });
  it("keeps WEB cookie transport credentialed", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(data));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await createApiClient().raw("/health", schema);
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/health",
        expect.objectContaining({ credentials: "include", redirect: "error" }),
      );
      const headers = fetchMock.mock.calls[0][1]?.headers as Headers;
      expect(headers.has("X-CareCircle-Transport")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
