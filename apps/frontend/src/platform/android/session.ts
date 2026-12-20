import { z } from "zod";

const base = z.object({
  sessionId: z.uuid(),
  expiresAt: z.iso.datetime(),
  accessExpiresAt: z.iso.datetime(),
  accessToken: z.string().regex(/^cca1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/),
  refreshToken: z.string().regex(/^ccr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/),
});
export const androidIssued = base.extend({ platform: z.literal("ANDROID") });
type Credentials = z.infer<typeof base>;
type Send = (url: string, init: RequestInit, accessToken?: string) => Promise<Response>;
type Vault = {
  load(): Promise<string | undefined>;
  replace(record: string): Promise<void>;
  clear(): Promise<void>;
};
const rotating = "refresh-in-progress";
const missing = () =>
  Response.json(
    {
      error: { code: "UNAUTHENTICATED", message: "Sign in again to continue.", details: [] },
      meta: { requestId: "local" },
    },
    { status: 401 },
  );
const anonymous = new Set([
  "/api/v1/auth/otp/request",
  "/api/v1/auth/otp/verify",
  "/api/v1/health",
  "/api/v1/health/ready",
]);

export function createNativeSession(vault: Vault, send: Send, now = Date.now, online = () => true) {
  let generation = 0;
  let credentials: Credentials | undefined;
  let startup: Promise<void> | undefined;
  let flight: Promise<Response | undefined> | undefined;
  let throttledUntil = 0;
  let writes = Promise.resolve();
  const persist = (operation: () => Promise<void>) => {
    const result = writes.then(operation);
    writes = result.catch(() => undefined);
    return result;
  };
  function assertCurrent(epoch: number, signal?: AbortSignal | null) {
    signal?.throwIfAborted();
    if (epoch !== generation) throw new DOMException("Session changed.", "AbortError");
  }
  function invalidate() {
    generation++;
    credentials = undefined;
    throttledUntil = 0;
    flight = undefined;
    startup = Promise.resolve();
    return persist(() => vault.clear());
  }
  function initialize() {
    const epoch = generation;
    return (startup ??= (async () => {
      const raw = await vault.load();
      assertCurrent(epoch);
      if (!raw) return;
      if (raw === rotating) {
        await invalidate();
        return;
      }
      let decoded: unknown;
      try {
        decoded = JSON.parse(raw);
      } catch {
        /* Treat a corrupt record as invalid. */
      }
      const parsed = base.safeParse(decoded);
      if (
        !parsed.success ||
        Date.parse(parsed.data.accessExpiresAt) > Date.parse(parsed.data.expiresAt)
      ) {
        await invalidate();
        return;
      }
      credentials = parsed.data;
    })().catch((error) => {
      if (epoch === generation) startup = undefined;
      throw error;
    }));
  }
  async function establish(value: unknown, signal?: AbortSignal) {
    const approved = androidIssued.parse(value);
    const next = base.parse(approved);
    await invalidate();
    const epoch = generation;
    try {
      assertCurrent(epoch, signal);
      await persist(async () => {
        assertCurrent(epoch, signal);
        await vault.replace(JSON.stringify(next));
      });
      assertCurrent(epoch, signal);
      credentials = next;
    } catch (error) {
      if (epoch === generation) {
        try {
          await send(
            "/api/v1/auth/logout",
            {
              method: "POST",
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(3000),
            },
            next.accessToken,
          );
        } catch {
          /* Cleanup is best effort. */
        }
        if (epoch === generation) await invalidate();
      }
      throw error;
    }
  }
  function rotate() {
    if (flight) return flight;
    const previous = credentials,
      epoch = generation;
    if (!previous) return Promise.resolve(missing());
    if (!online()) return Promise.reject(new Error("Android network unavailable."));
    if (throttledUntil > now())
      return Promise.resolve(
        new Response(null, {
          status: 429,
          headers: { "Retry-After": String(Math.ceil((throttledUntil - now()) / 1000)) },
        }),
      );
    const active = (async () => {
      await persist(async () => {
        assertCurrent(epoch);
        await vault.replace(rotating);
      });
      assertCurrent(epoch);
      try {
        const response = await send("/api/v1/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: previous.refreshToken }),
          signal: AbortSignal.timeout(15000),
        });
        assertCurrent(epoch);
        if (response.status === 429) {
          const retry = Number(response.headers.get("Retry-After"));
          throttledUntil = now() + 1000 * (Number.isFinite(retry) && retry > 0 ? retry : 60);
          await persist(async () => {
            assertCurrent(epoch);
            await vault.replace(JSON.stringify(previous));
          });
          assertCurrent(epoch);
          return response;
        }
        if (!response.ok) {
          await invalidate();
          return missing();
        }
        const decoded = await response.json();
        const replacement = androidIssued.parse(decoded.data);
        if (
          replacement.sessionId !== previous.sessionId ||
          replacement.expiresAt !== previous.expiresAt ||
          replacement.refreshToken === previous.refreshToken ||
          Date.parse(replacement.accessExpiresAt) > Date.parse(previous.expiresAt)
        )
          throw Error("Invalid rotated session.");
        await persist(async () => {
          assertCurrent(epoch);
          await vault.replace(JSON.stringify(base.parse(replacement)));
        });
        assertCurrent(epoch);
        credentials = base.parse(replacement);
        throttledUntil = 0;
        return undefined;
      } catch (error) {
        if (epoch !== generation) throw error;
        await invalidate();
        return missing();
      }
    })();
    flight = active;
    void active
      .finally(() => {
        if (flight === active) flight = undefined;
      })
      .catch(() => undefined);
    return active;
  }
  async function request(url: string, init: RequestInit) {
    const path = url.split("?")[0];
    if (anonymous.has(path)) return send(url, init);
    await initialize();
    const epoch = generation;
    if (!credentials) return missing();
    let refreshed = false;
    if (flight || Date.parse(credentials.accessExpiresAt) - now() < 15000) {
      const rejected = await rotate();
      if (rejected) return rejected.clone();
      assertCurrent(epoch, init.signal);
      refreshed = true;
    }
    assertCurrent(epoch, init.signal);
    const used = credentials?.accessToken;
    if (!used) return missing();
    let response = await send(url, init, used);
    assertCurrent(epoch, init.signal);
    if (response.status === 401 && !refreshed) {
      const rejected = used === credentials?.accessToken ? await rotate() : await flight;
      if (rejected) return rejected.clone();
      assertCurrent(epoch, init.signal);
      if (init.method === "GET" && credentials)
        response = await send(url, init, credentials.accessToken);
      else
        return Response.json(
          {
            error: {
              code: "SESSION_REVALIDATED",
              message: "Session refreshed. Review the current state and try the action again.",
              details: [],
            },
            meta: { requestId: "local" },
          },
          { status: 409 },
        );
      assertCurrent(epoch, init.signal);
    }
    if (response.status === 401 || (path === "/api/v1/auth/logout" && response.ok))
      await invalidate();
    return response;
  }
  return { request, establish, invalidate };
}
