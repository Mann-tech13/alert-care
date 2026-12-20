import { bridge, assertNative } from "./bridge";
import { createNativeSession } from "./session";

async function send(path: string, init: RequestInit, accessToken?: string) {
  assertNative();
  init.signal?.throwIfAborted();
  const key = new Headers(init.headers).get("Idempotency-Key") ?? undefined;
  const response = await bridge.request({
    path,
    method: init.method ?? "GET",
    body: typeof init.body === "string" ? init.body : undefined,
    accessToken,
    idempotencyKey: key,
  });
  init.signal?.throwIfAborted();
  const headers = new Headers({ "Content-Type": "application/json" });
  if (response.requestId) headers.set("X-Request-Id", response.requestId);
  if (response.retryAfter) headers.set("Retry-After", response.retryAfter);
  return new Response(response.status === 204 ? null : response.body, {
    status: response.status,
    headers,
  });
}

export const androidSession = createNativeSession(
  {
    async load() {
      assertNative();
      return (await bridge.loadSession()).record;
    },
    async replace(record) {
      await bridge.replaceSession({ record });
    },
    async clear() {
      await bridge.clearSession();
      await bridge.clearNotifications().catch(() => undefined);
    },
  },
  send,
  Date.now,
  () => navigator.onLine,
);
