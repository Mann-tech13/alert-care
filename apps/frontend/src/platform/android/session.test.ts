import { describe, expect, it, vi } from "vitest";
import { createNativeSession } from "./session";

const epoch = Date.parse("2026-12-19T00:00:00.000Z");
const token = (prefix: string, fill: string) => prefix + fill.repeat(43);
const first = {
  platform: "ANDROID",
  sessionId: "d753cbe1-f75b-49cb-83a1-18869d790b23",
  accessToken: token("cca1_", "A"),
  refreshToken: token("ccr1_", "A"),
  accessExpiresAt: new Date(epoch + 60000).toISOString(),
  expiresAt: new Date(epoch + 86400000).toISOString(),
};
const replacement = {
  ...first,
  accessToken: token("cca1_", "E"),
  refreshToken: token("ccr1_", "E"),
  accessExpiresAt: new Date(epoch + 900000).toISOString(),
};
const ok = () => Response.json({ data: {}, meta: { requestId: "test" } });
const rotateOk = () => Response.json({ data: replacement });
const read = { method: "GET" };
function fixture(stored: string | undefined = JSON.stringify(first), online = () => true) {
  let time = epoch;
  const vault = {
    load: vi.fn(async () => stored),
    replace: vi.fn(async (value: string) => {
      stored = value;
    }),
    clear: vi.fn(async () => {
      stored = undefined;
    }),
  };
  const send = vi.fn<(url: string, init: RequestInit, token?: string) => Promise<Response>>(
    async () => ok(),
  );
  const session = createNativeSession(vault, send, () => time, online);
  return {
    vault,
    send,
    session,
    advance: (ms: number) => {
      time += ms;
    },
    record: () => stored,
  };
}
describe("Android credential coordinator", () => {
  it("restores the protected record and passes only the access credential to a protected read", async () => {
    const { session, send } = fixture();
    expect((await session.request("/api/v1/me", read)).status).toBe(200);
    expect(send).toHaveBeenCalledWith("/api/v1/me", read, first.accessToken);
    await session.request("/api/v1/auth/otp/request", { method: "POST" });
    expect(send.mock.calls[1]).toHaveLength(2);
  });
  it("persists issued credentials before allowing authenticated requests", async () => {
    const { session, record } = fixture();
    await session.establish(first);
    expect(JSON.parse(record() ?? "")).toMatchObject({
      refreshToken: first.refreshToken,
      accessToken: first.accessToken,
    });
  });
  it("coalesces simultaneous access-expiry reads and persists rotation before releasing them", async () => {
    const { session, send, advance, record, vault } = fixture();
    advance(61000);
    send.mockImplementation(async (url) => {
      if (url.endsWith("/refresh")) {
        expect(record()).toBe("refresh-in-progress");
        return rotateOk();
      }
      expect(JSON.parse(record() ?? "").refreshToken).toBe(replacement.refreshToken);
      return ok();
    });
    await Promise.all([
      session.request("/api/v1/me", read),
      session.request("/api/v1/workspaces", read),
    ]);
    expect(send.mock.calls.filter(([url]) => url.endsWith("/refresh"))).toHaveLength(1);
    expect(vault.replace).toHaveBeenCalledTimes(2);
  });
  it("preserves the saved session when refresh is needed while offline", async () => {
    const { session, send, advance, record, vault } = fixture(undefined, () => false);
    advance(61000);
    await expect(session.request("/api/v1/me", read)).rejects.toThrow(
      "Android network unavailable",
    );
    expect(send).not.toHaveBeenCalled();
    expect(vault.replace).not.toHaveBeenCalled();
    expect(record()).toBe(JSON.stringify(first));
  });
  it("blocks blind refresh retry after an ambiguous outcome", async () => {
    const { session, send, advance, record } = fixture();
    advance(61000);
    send.mockRejectedValue(new TypeError("network"));
    expect((await session.request("/api/v1/me", read)).status).toBe(401);
    expect((await session.request("/api/v1/me", read)).status).toBe(401);
    expect(send).toHaveBeenCalledTimes(1);
    expect(record()).toBeUndefined();
  });
  it("discards an unresolved refresh marker on restart without sending a refresh", async () => {
    const { session, send, record } = fixture("refresh-in-progress");
    expect((await session.request("/api/v1/me", read)).status).toBe(401);
    expect(send).not.toHaveBeenCalled();
    expect(record()).toBeUndefined();
  });
  it("does not restore a late rotation after local sign-out", async () => {
    const { session, send, advance, record } = fixture();
    advance(61000);
    let resolve: (value: Response) => void = () => undefined;
    send.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = session.request("/api/v1/me", read);
    const observed = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await session.invalidate();
    resolve(rotateOk());
    await observed;
    expect(record()).toBeUndefined();
  });
  it("discards the state if the server rotated but the replacement could not be persisted", async () => {
    const { session, send, vault, advance, record } = fixture();
    advance(61000);
    send.mockImplementation(async () => rotateOk());
    vault.replace
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Keystore error"));
    expect((await session.request("/api/v1/me", read)).status).toBe(401);
    expect(record()).toBeUndefined();
  });
  it("backs off from a confirmed refresh admission limit while preserving the existing record", async () => {
    const { session, send, advance, record } = fixture();
    advance(61000);
    send.mockImplementation(
      async () => new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
    );
    const result = await session.request("/api/v1/me", read);
    expect(result.status).toBe(429);
    expect(result.headers.get("Retry-After")).toBe("20");
    expect((await session.request("/api/v1/me", read)).status).toBe(429);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(record() ?? "").refreshToken).toBe(first.refreshToken);
  });
  it("never replays a mutation even when its access recovered after a rejection", async () => {
    const { session, send } = fixture();
    send
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockImplementationOnce(async () => rotateOk());
    expect(
      (
        await session.request("/api/v1/doses/x/responses", {
          method: "POST",
          headers: { "Idempotency-Key": "same" },
        })
      ).status,
    ).toBe(409);
    expect(send.mock.calls.map((call) => call[0])).toEqual([
      "/api/v1/doses/x/responses",
      "/api/v1/auth/refresh",
    ]);
  });
  it("never refreshes on authorization denial", async () => {
    const { session, send } = fixture();
    send.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await session.request("/api/v1/me", read)).status).toBe(403);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("clears authoritative revocation and retains credentials on a transient read failure", async () => {
    const { session, send, record } = fixture();
    send
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(session.request("/api/v1/me", read)).rejects.toThrow("network");
    expect(record()).toBeDefined();
    expect((await session.request("/api/v1/me", read)).status).toBe(401);
    expect(record()).toBeUndefined();
  });
});
