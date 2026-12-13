import { webSessionClearCookiePolicy, webSessionCookiePolicy } from "./web-session-cookie";

describe("web session cookie policy", () => {
  const now = new Date("2026-12-13T12:00:00.250Z");
  const sessionExpiresAt = new Date("2026-12-13T12:00:58.975Z");

  beforeEach(() => {
    jest.useFakeTimers({ now });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ["production", "__Host-carecircle_session", true],
    ["development", "carecircle_session_dev", false],
  ] as const)(
    "matches the %s cookie scope for Express clearCookie",
    (environment, name, secure) => {
      const clearing = webSessionClearCookiePolicy(environment);
      expect(clearing).toEqual({
        name,
        options: { httpOnly: true, secure, sameSite: "lax", path: "/" },
      });
      expect(webSessionCookiePolicy(environment, sessionExpiresAt)).toMatchObject(clearing);
    },
  );

  it("uses a secure host-only cookie at the root path in production", () => {
    expect(webSessionCookiePolicy("production", sessionExpiresAt)).toEqual({
      name: "__Host-carecircle_session",
      options: {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        expires: new Date("2026-12-13T12:00:58.000Z"),
      },
    });
  });

  it.each(["development", "test"] as const)(
    "uses a separate cookie name for local %s",
    (environment) => {
      expect(webSessionCookiePolicy(environment, sessionExpiresAt)).toMatchObject({
        name: "carecircle_session_dev",
        options: { httpOnly: true, secure: false, sameSite: "lax", path: "/" },
      });
      expect(webSessionCookiePolicy(environment, sessionExpiresAt)?.options).not.toHaveProperty(
        "domain",
      );
    },
  );

  it("keeps the same absolute expiry even when serialization happens later", () => {
    const initial = webSessionCookiePolicy("production", sessionExpiresAt);
    jest.advanceTimersByTime(57_000);
    const late = webSessionCookiePolicy("production", sessionExpiresAt);
    if (!late?.options.expires) throw new Error("Expected a cookie expiry");
    expect(late).toEqual(initial);
    expect(late.options.expires.getTime()).toBeLessThanOrEqual(sessionExpiresAt.getTime());
    expect(late.options.expires.getTime() - Date.now()).toBe(750);
    expect(late.options).not.toHaveProperty("maxAge");
  });

  it.each([-1, 0, 749])(
    "declines expiry within or before the current HTTP second (%s ms)",
    (offset) => {
      expect(webSessionCookiePolicy("production", new Date(now.getTime() + offset))).toBeNull();
    },
  );

  it("declines an invalid deadline", () => {
    expect(webSessionCookiePolicy("production", new Date(NaN))).toBeNull();
  });
});
