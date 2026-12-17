import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient, keys } from "../../app/query";
import { appRoutes } from "../../app/router";
import { safeReturnTo } from "./navigation";
import { createProofStore } from "./api";
import { ApiError } from "../../lib/api/client";
import { retryDeadline } from "./errors";

const userId = "37b1ec07-20df-4fb5-9678-297bff6f1460";
const sessionId = "bc548486-1257-4332-b37a-fbd1e8885293";
const otherId = "bc548486-1257-4332-b37a-fbd1e8885294";
const challengeId = "37b1ec07-20df-4fb5-9678-297bff6f1461";
const replacementId = "37b1ec07-20df-4fb5-9678-297bff6f1462";
const workspaceId = "37b1ec07-20df-4fb5-9678-297bff6f1463";
const memberId = "37b1ec07-20df-4fb5-9678-297bff6f1464";
const email = "example@example.test";
const date = "2026-12-14T10:00:00.000Z";
const meta = { requestId: "request-123" };
const envelope = (data: unknown) => Response.json({ data, meta });
const fail = (status: number, headers?: HeadersInit) =>
  Response.json(
    { error: { code: "HTTP_ERROR", message: "Request failed.", details: [] }, meta },
    { status, headers },
  );
type Call = { path: string; method: string; headers: Headers; body: unknown };
let calls: Call[];
let handler: (call: Call) => Response | Promise<Response>;
let authenticated: boolean;
let requestCount: number;
let profileEmail: string;
let profileId: string;
let displayName: string | null;
let memberships: { id: string; workspaceId: string; roles: string[] }[];
let sessions: {
  id: string;
  platform: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}[];
const workspaces = () =>
  memberships.map((m) => ({
    id: m.workspaceId,
    name: "Sample family",
    memberId: m.id,
    roles: m.roles,
  }));
const user = () => ({ id: profileId, email: profileEmail, displayName, emailVerifiedAt: date });
const profile = () => ({ user: user(), memberships, activeParentId: null });
const instantProof = () => envelope({ proof: String(Date.now() + 120_000) + "." + "A".repeat(43) });
const page = (data: unknown[]) =>
  Response.json({ data, page: { hasMore: false, nextCursor: null }, meta });
function defaultHandler(call: Call) {
  if (call.path === "/auth/csrf") return instantProof();
  if (call.path === "/auth/otp/request")
    return envelope({
      challengeId: ++requestCount === 1 ? challengeId : replacementId,
      message: "Check your email.",
    });
  if (call.path === "/auth/otp/verify") {
    authenticated = true;
    return envelope({ sessionId, user: { id: userId }, platform: "WEB", expiresAt: date });
  }
  if (call.path === "/me" && call.method === "GET")
    return authenticated ? envelope(profile()) : fail(401);
  if (call.path === "/me" && call.method === "PATCH") {
    displayName = (call.body as { displayName: string | null }).displayName;
    return envelope({ user: user() });
  }
  if (call.path === "/auth/logout") {
    authenticated = false;
    return new Response(null, { status: 204 });
  }
  if (call.path.startsWith("/auth/sessions?")) return page(sessions);
  if (call.path.startsWith("/auth/sessions/")) {
    sessions = sessions.filter((s) => s.id !== call.path.split("/").at(-1));
    return new Response(null, { status: 204 });
  }
  if (call.path.startsWith("/workspaces?")) return page(workspaces());
  throw Error("Unexpected request.");
}
let routers: ReturnType<typeof createMemoryRouter>[];
const realNow = Date.now;
beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  calls = [];
  authenticated = false;
  requestCount = 0;
  profileEmail = email;
  profileId = userId;
  displayName = "Sample User";
  memberships = [];
  routers = [];
  sessions = [
    {
      id: sessionId,
      platform: "WEB",
      createdAt: date,
      lastSeenAt: date,
      expiresAt: date,
      current: true,
    },
    {
      id: otherId,
      platform: "ANDROID",
      createdAt: date,
      lastSeenAt: date,
      expiresAt: date,
      current: false,
    },
  ];
  handler = defaultHandler;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      const call = {
        path: path.replace(/^\/api\/v1/, ""),
        method: init.method ?? "GET",
        headers: new Headers(init.headers),
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      return handler(call);
    }),
  );
  if (!HTMLDialogElement.prototype.showModal)
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    });
  if (!HTMLDialogElement.prototype.close)
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    });
});
afterEach(() => {
  cleanup();
  for (const router of routers) router.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function mount(path = "/sign-in", state?: unknown) {
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes, { initialEntries: [{ pathname: path, state }] });
  routers.push(router);
  const rendered = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client, rendered };
}
async function requestCode(value = " Example@Example.Test ") {
  await screen.findByRole("heading", { name: "Sign in" });
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value } });
  await userEvent.click(screen.getByRole("button", { name: "Send verification code" }));
}
async function enterCode() {
  const field = await screen.findByLabelText("Six-digit code");
  fireEvent.paste(field, { clipboardData: { getData: () => "123 456" } });
  expect((field as HTMLInputElement).value).toBe("123456");
  await userEvent.click(screen.getByRole("button", { name: "Verify and continue" }));
}

describe("WEB authentication", () => {
  it("validates email before sending a request", async () => {
    mount();
    await requestCode("bad");
    await screen.findByText("Enter a valid email address.");
    expect(calls.some((c) => c.path.includes("/otp/"))).toBe(false);
  });
  it("normalizes email, uses pre-auth CSRF, accepts OTP paste, and opens onboarding", async () => {
    mount();
    await requestCode();
    await enterCode();
    await screen.findByText("Choose how to get started");
    expect(calls.find((c) => c.path === "/auth/csrf")?.headers.get("X-CSRF-Bootstrap")).toBe(
      "preauth",
    );
    expect(calls.find((c) => c.path === "/auth/otp/request")?.body).toEqual({ email });
    expect(calls.find((c) => c.path === "/auth/otp/verify")?.body).toEqual({
      email,
      challengeId,
      code: "123456",
      platform: "WEB",
    });
    expect(
      calls.find((c) => c.path === "/auth/otp/verify")?.headers.get("X-CSRF-Proof"),
    ).toBeTruthy();
  });
  it("keeps the form on a failed request and reports Retry-After", async () => {
    handler = (c) =>
      c.path === "/auth/otp/request" ? fail(429, { "Retry-After": "75" }) : defaultHandler(c);
    mount();
    await requestCode();
    await screen.findByText("Too many attempts. Wait before trying again.");
    expect(
      (screen.getByRole("button", { name: "Send verification code" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
  it("deduplicates submits while a challenge request is pending", async () => {
    let resolve!: (response: Response) => void;
    handler = (c) =>
      c.path === "/auth/otp/request"
        ? new Promise((r) => {
            resolve = r;
          })
        : defaultHandler(c);
    mount();
    await requestCode();
    const button = screen.getByRole("button", { name: /Send verification code/ });
    await userEvent.click(button);
    expect(calls.filter((c) => c.path === "/auth/otp/request")).toHaveLength(1);
    resolve(envelope({ challengeId, message: "Check your email." }));
    await screen.findByRole("heading", { name: "Check your email" });
  });
  it("reports invalid codes and clears input when the challenge is replaced", async () => {
    handler = (c) => (c.path === "/auth/otp/verify" ? fail(401) : defaultHandler(c));
    mount();
    await requestCode();
    await enterCode();
    await screen.findByText("That code is invalid or expired. Check it or request a new code.");
    expect((screen.getByRole("button", { name: /Resend in/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + 62_000);
    await userEvent.click(
      await screen.findByRole("button", { name: "Resend code" }, { timeout: 2200 }),
    );
    await waitFor(() =>
      expect((screen.getByLabelText("Six-digit code") as HTMLInputElement).value).toBe(""),
    );
    await enterCode();
    await waitFor(() =>
      expect(calls.filter((c) => c.path === "/auth/otp/verify").at(-1)?.body).toMatchObject({
        challengeId: replacementId,
      }),
    );
  });
  it("checks the current session after an ambiguous verification without replaying the code", async () => {
    handler = (c) => {
      if (c.path === "/auth/otp/verify") {
        authenticated = true;
        throw new TypeError("Network lost");
      }
      return defaultHandler(c);
    };
    mount();
    await requestCode();
    await enterCode();
    await screen.findByText("Choose how to get started");
    expect(calls.filter((c) => c.path === "/auth/otp/verify")).toHaveLength(1);
  });
  it("holds protected content on bootstrap failure and restores the existing session on retry", async () => {
    handler = (c) => {
      if (c.path === "/me") throw new TypeError("Offline");
      return defaultHandler(c);
    };
    mount("/settings");
    await screen.findByRole("heading", { name: "Session verification unavailable" });
    expect(screen.queryByLabelText("Verified email")).toBeNull();
    authenticated = true;
    handler = defaultHandler;
    await userEvent.click(screen.getByRole("button", { name: "Retry session check" }));
    expect(((await screen.findByLabelText("Verified email")) as HTMLInputElement).value).toBe(
      email,
    );
  });
  it("restores sessions with a fresh provider and handles authoritative expiry", async () => {
    authenticated = true;
    const first = mount("/settings");
    await screen.findByLabelText("Verified email");
    first.rendered.unmount();
    authenticated = false;
    mount("/settings");
    await screen.findByRole("heading", { name: "Sign in" });
    expect(screen.queryByLabelText("Verified email")).toBeNull();
  });
  it("shows real workspace names and all returned roles", async () => {
    authenticated = true;
    memberships = [{ id: memberId, workspaceId, roles: ["PARENT", "CAREGIVER"] }];
    mount("/onboarding/family");
    await screen.findByRole("heading", { name: "Sample family" });
    expect(screen.getByText("Parent")).toBeTruthy();
    expect(screen.getByText("Caregiver")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue" }).getAttribute("href")).toBe(
      "/workspaces/" + workspaceId,
    );
  });

  it("distinguishes a membership lookup failure from an empty workspace list", async () => {
    authenticated = true;
    handler = (c) => (c.path.startsWith("/workspaces?") ? fail(503) : defaultHandler(c));
    mount("/onboarding/family");
    await screen.findByRole(
      "heading",
      { name: "Family memberships unavailable" },
      { timeout: 2500 },
    );
    expect(screen.queryByText("Choose how to get started")).toBeNull();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("clears protected state when an existing session is authoritatively rejected", async () => {
    authenticated = true;
    handler = (c) => (c.path.startsWith("/auth/sessions?") ? fail(401) : defaultHandler(c));
    const { client } = mount("/settings/sessions");
    const key = [...keys.user(userId), "private"];
    client.setQueryData(key, "private");
    await screen.findByRole("heading", { name: "Sign in" });
    await screen.findByText("Your session ended");
    expect(client.getQueryData(key)).toBeUndefined();
  });

  it("reports an unconfirmed sign-out when the original session is still active", async () => {
    authenticated = true;
    handler = (c) => {
      if (c.path === "/auth/logout") throw new TypeError("Network lost");
      return defaultHandler(c);
    };
    mount("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await userEvent.click(screen.getByRole("dialog").querySelector("button.button-danger")!);
    await screen.findByText("Sign-out could not be confirmed");
    expect(screen.getByLabelText("Verified email")).toBeTruthy();
    expect(calls.filter((c) => c.path === "/auth/logout")).toHaveLength(1);
  });
  it("renews a rejected session proof only on explicit retry and saves the name", async () => {
    authenticated = true;
    let writes = 0;
    handler = (c) =>
      c.path === "/me" && c.method === "PATCH" && ++writes === 1
        ? Response.json(
            {
              error: {
                code: "FORBIDDEN_ROLE",
                message: "Request origin or proof is invalid.",
                details: [],
              },
              meta,
            },
            { status: 403 },
          )
        : defaultHandler(c);
    mount("/settings");
    fireEvent.change(await screen.findByLabelText("Display name"), {
      target: { value: "Updated Name" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save display name" }));
    await screen.findByText(
      "CareCircle could not verify this request. Try again to get a new security proof.",
    );
    expect(writes).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: "Save display name" }));
    await screen.findByText("Display name saved.");
    expect(displayName).toBe("Updated Name");
    expect(calls.filter((c) => c.headers.get("X-CSRF-Bootstrap") === "session")).toHaveLength(2);
  });
  it("lists the current session and revokes another with confirmation", async () => {
    authenticated = true;
    mount("/settings/sessions");
    await screen.findByText("Current session");
    await userEvent.click(screen.getByRole("button", { name: "Revoke session" }));
    await userEvent.click(screen.getByRole("dialog").querySelector("button.button-danger")!);
    await screen.findByText("Session revoked.");
    expect(calls.some((c) => c.path === "/auth/sessions/" + otherId && c.method === "DELETE")).toBe(
      true,
    );
    expect(
      calls.some((c) => c.path === "/auth/sessions/" + sessionId && c.method === "DELETE"),
    ).toBe(false);
  });
  it("removes cached and late protected data after logout, then signs in as another user", async () => {
    authenticated = true;
    const { client } = mount("/settings");
    await screen.findByLabelText("Verified email");
    const key = [...keys.user(userId), "private"];
    let complete!: (value: string) => void;
    const late = client
      .fetchQuery({
        queryKey: key,
        queryFn: () =>
          new Promise<string>((resolve) => {
            complete = resolve;
          }),
      })
      .catch(() => undefined);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await userEvent.click(screen.getByRole("dialog").querySelector("button.button-danger")!);
    await screen.findByRole("heading", { name: "Sign in" });
    complete("old-account");
    await late;
    expect(client.getQueryData(key)).toBeUndefined();
    profileEmail = "second@example.test";
    profileId = "37b1ec07-20df-4fb5-9678-297bff6f1465";
    displayName = null;
    await requestCode(profileEmail);
    await enterCode();
    expect(((await screen.findByLabelText("Verified email")) as HTMLInputElement).value).toBe(
      profileEmail,
    );
  });
});

it("accepts only known internal return paths", () => {
  expect(safeReturnTo("/settings/sessions")).toBe("/settings/sessions");
  for (const value of [
    "https://example.test",
    "//example.test",
    "/\\example.test",
    "/settings?token=secret",
    "/dev",
    "/%2fexample.test",
  ])
    expect(safeReturnTo(value)).toBe("/onboarding/family");
});
it("parses numeric and date Retry-After values", () => {
  const clock = realNow();
  expect(retryDeadline(new ApiError("Wait", 429, "RATE", undefined, [], "75"), clock)).toBe(
    clock + 75_000,
  );
  const header = new Date(clock + 120_000).toUTCString();
  expect(retryDeadline(new ApiError("Wait", 429, "RATE", undefined, [], header), clock)).toBe(
    Date.parse(header),
  );
});
it("reacquires CSRF proofs after expiry without mixing binding types", async () => {
  const store = createProofStore();
  await store.get("preauth");
  await store.get("preauth");
  await store.get("session");
  expect(calls).toHaveLength(2);
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + 125_000);
  await store.get("session");
  expect(calls.map((c) => c.headers.get("X-CSRF-Bootstrap"))).toEqual([
    "preauth",
    "session",
    "session",
  ]);
});
