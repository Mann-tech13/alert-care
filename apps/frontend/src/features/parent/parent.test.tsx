import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryClient, keys } from "../../app/query";
import { appRoutes } from "../../app/router";
import { responseHint } from "./response-window";

const id = (n: number) => "972bc359-357e-45bc-82a1-" + String(n).padStart(12, "0");
const workspaceId = id(1),
  adminId = id(2),
  parentId = id(3),
  memberId = id(4),
  medicationId = id(5),
  scheduleId = id(6);
const root = "/workspaces/" + workspaceId;
const care = root + "/parents/" + parentId + "/care";
const parentPath = "/parents/" + parentId;
const date = "2026-12-18";
const instant = date + "T10:00:00Z";
let role = ["PARENT"];
const dateScope = { workspaceId, parentId };
const workspace = { id: workspaceId, name: "Demo Family", memberId, roles: role };
const parent = {
  id: parentId,
  ...dateScope,
  userId: adminId,
  memberId: id(8),
  displayName: "Demo Parent",
  timezone: "Asia/Kolkata",
};
const schedule = {
  ...dateScope,
  id: scheduleId,
  medicationId,
  version: 1,
  status: "ACTIVE",
  timezone: "Asia/Kolkata",
  localTimes: ["09:00"],
  startDate: date,
  endDate: null,
  recurrence: { type: "DAILY", daysOfWeek: [] },
  mode: "GENTLE",
  graceMinutes: null,
  repeatEnabled: false,
  repeatMinutes: null,
  followupMemberIds: [],
  requiresFollowupRecipients: false,
};
const medication = {
  ...dateScope,
  id: medicationId,
  version: 1,
  status: "ACTIVE",
  name: "Demo medication",
  doseInstructions: "Demo instructions",
  notes: null,
  schedules: [schedule],
};
const counts = {
  total: 8,
  upcoming: 2,
  due: 1,
  takenReported: 1,
  skippedReported: 1,
  unconfirmed: 1,
  noResponseRequested: 2,
};
const summary = {
  parentId,
  date,
  timezone: "Asia/Kolkata",
  counts,
  needsAttention: [],
  upcomingDoses: [],
};
const page = (data: unknown[]) =>
  Response.json({ data, page: { hasMore: false, nextCursor: null }, meta: { requestId: "mock" } });
const ok = (data: unknown) => Response.json({ data, meta: { requestId: "mock" } });
const denied = (status: number) =>
  Response.json(
    {
      error: { code: "CONSENT_REQUIRED", message: "Permission required.", details: [] },
      meta: { requestId: "mock" },
    },
    { status },
  );
type Call = { path: string; method: string; headers: Headers; body: unknown };
let calls: Call[];
let respond: (call: Call) => Response | undefined;
let capability: boolean;
let visible: boolean;
let router: ReturnType<typeof createMemoryRouter>;
beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  let counter = 31;
  vi.stubGlobal("crypto", { randomUUID: () => id(counter++) });
  calls = [];
  role = ["PARENT"];
  capability = true;
  visible = true;
  respond = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const call = {
        path: url.replace(/^\/api\/v1/, ""),
        method: init.method ?? "GET",
        headers: new Headers(init.headers),
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const override = respond(call);
      if (override) return override;
      if (call.path === "/auth/csrf")
        return ok({ proof: String(Date.now() + 120000) + "." + "A".repeat(43) });
      if (call.path === "/me")
        return ok({
          user: {
            id: adminId,
            email: "demo@example.test",
            displayName: "Demo Admin",
            emailVerifiedAt: instant,
          },
          memberships: [{ id: memberId, workspaceId, roles: role }],
          activeParentId: parentId,
        });
      if (call.path === root) return ok({ ...workspace, roles: role });
      if (call.path.startsWith("/workspaces?")) return page([workspace]);
      if (call.path.startsWith(root + "/parents?")) return page([parent]);
      if (call.path === root + "/dashboard") return ok({ workspaceId, parents: [summary] });
      if (call.path === parentPath)
        return visible ? ok({ ...parent, canManageMedications: capability }) : denied(403);
      if (call.path === parentPath + "/dashboard") return visible ? ok(summary) : denied(403);
      if (call.path.startsWith(parentPath + "/medications?"))
        return visible ? page([medication]) : denied(403);
      if (call.path === "/medications/" + medicationId) return ok(medication);
      if (call.path === parentPath + "/medications" && call.method === "POST")
        return ok(medication);
      if (call.path.startsWith(parentPath + "/follow-up-recipients?"))
        return page([{ memberId: id(9), displayName: "Approved recipient" }]);
      return denied(404);
    }),
  );
});
afterEach(() => {
  cleanup();
  router?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function open(path: string) {
  const client = createQueryClient();
  router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), client };
}

const own = root + "/history/" + id(20);
const dose = {
  id: id(20),
  workspaceId,
  parentId,
  scheduleId,
  version: 3,
  scheduledAtUtc: new Date(Date.now() - 60000).toISOString(),
  timezone: "Asia/Kolkata",
  status: "DUE" as const,
  responseRequested: true,
  medicationSnapshot: {
    id: medicationId,
    name: "Historical medication",
    doseInstructions: "Snapshot instructions",
    notes: null,
  },
  events: [],
};
function modalSupport() {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    },
  });
}
function fixture(status = "DUE") {
  let version = 3;
  let action = "";
  let attempts = 0;
  let ambiguous = false;
  respond = (call) => {
    if (call.path === parentPath + "/dashboard")
      return ok({ ...summary, doses: [{ ...dose, status, version }], upcomingDoses: [] });
    if (call.path === "/doses/" + dose.id)
      return visible
        ? ok({
            ...dose,
            status,
            version,
            events: action ? [{ id: id(34), action, occurredAt: instant }] : [],
          })
        : denied(403);
    if (call.path === "/doses/" + dose.id + "/responses") {
      attempts++;
      const body = call.body as { action: string; expectedVersion: number };
      if (body.expectedVersion !== version)
        return Response.json(
          {
            error: { code: "VERSION_CONFLICT", message: "Changed", details: [] },
            meta: { requestId: "mock" },
          },
          { status: 409 },
        );
      if (ambiguous && attempts === 1) return denied(503);
      action = body.action;
      status = action === "TAKEN" ? "TAKEN_REPORTED" : "SKIPPED_REPORTED";
      return ok({
        doseId: dose.id,
        status,
        version: ++version,
        eventId: id(34),
        occurredAt: instant,
      });
    }
  };
  return {
    get attempts() {
      return attempts;
    },
    set ambiguous(value: boolean) {
      ambiguous = value;
    },
    changeVersion() {
      version++;
    },
  };
}

it("shows server Today snapshots and due status", async () => {
  fixture();
  open(root + "/today");
  await screen.findByRole("heading", { name: "Today" });
  expect(screen.getByText("Snapshot instructions")).toBeTruthy();
  expect(screen.getByText("Due")).toBeTruthy();
});

it.each(["Taken", "Skipped"])(
  "records %s with a version, idempotency key and CSRF proof",
  async (action) => {
    modalSupport();
    const server = fixture();
    const { user } = open(own);
    await user.click(await screen.findByRole("button", { name: "Report " + action }));
    await user.click(screen.getByRole("button", { name: "Confirm " + action }));
    await screen.findByText("CareCircle confirmed your response.");
    expect(server.attempts).toBe(1);
    const write = calls.find((call) => call.path.endsWith("/responses"));
    expect(write?.body).toEqual({ action: action.toUpperCase(), expectedVersion: 3 });
    expect(write?.headers.has("idempotency-key")).toBe(true);
    expect(write?.headers.has("x-csrf-proof")).toBe(true);
  },
);

it("shows an unconfirmed submission and requires an explicit same-key retry", async () => {
  modalSupport();
  const server = fixture();
  server.ambiguous = true;
  const { user } = open(own);
  await user.click(await screen.findByRole("button", { name: "Report Taken" }));
  await user.click(screen.getByRole("button", { name: "Confirm Taken" }));
  await screen.findByText("Response not yet confirmed");
  const retry = await screen.findByRole("button", { name: "Check and retry Taken" });
  await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false));
  window.dispatchEvent(new Event("online"));
  expect(server.attempts).toBe(1);
  await user.click(retry);
  await screen.findByText("CareCircle confirmed your response.");
  const writes = calls.filter((call) => call.path.endsWith("/responses"));
  expect(writes[0].headers.get("idempotency-key")).toBe(writes[1].headers.get("idempotency-key"));
  expect(localStorage.length).toBe(0);
});

it("blocks overriding a newer response until the Parent reviews the refreshed version", async () => {
  modalSupport();
  const server = fixture();
  const { user } = open(own);
  await user.click(await screen.findByRole("button", { name: "Report Taken" }));
  server.changeVersion();
  await user.click(screen.getByRole("button", { name: "Confirm Taken" }));
  await screen.findByText(/Another response changed this dose/);
  expect(server.attempts).toBe(1);
  expect(screen.queryByText("CareCircle confirmed your response.")).toBeNull();
});

it("does not offer cancelled responses and uses an inclusive seven-day presentation hint", async () => {
  fixture("CANCELLED");
  open(own);
  await screen.findByText("This dose was cancelled.");
  expect(screen.queryByRole("button", { name: "Report Taken" })).toBeNull();
  const scheduled = Date.parse(dose.scheduledAtUtc);
  expect(responseHint(dose, scheduled + 7 * 86400000)).toBe(true);
  expect(responseHint(dose, scheduled + 7 * 86400000 + 1)).toBe(false);
});

it("loads server notification preferences and saves both supported switches", async () => {
  respond = (call) =>
    call.path === "/me/notification-preferences"
      ? ok(call.body ?? { soundEnabled: true, vibrationEnabled: true })
      : undefined;
  const { user } = open("/settings/notifications");
  await user.click(await screen.findByRole("switch", { name: "Sound" }));
  await user.click(screen.getByRole("switch", { name: "Vibration" }));
  await user.click(screen.getByRole("button", { name: "Save preferences" }));
  await screen.findByText("Notification preferences saved");
  expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({
    soundEnabled: false,
    vibrationEnabled: false,
  });
});
it("keeps a dual-role user read-only in their Caregiver context and clears private cache on revocation", async () => {
  role = ["ADMIN", "CAREGIVER"];
  respond = (call) =>
    call.path === parentPath
      ? visible
        ? ok({ ...parent, userId: id(7), canManageMedications: true })
        : denied(403)
      : undefined;
  const { client } = open(care + "/medications?role=CAREGIVER");
  await screen.findByText("Demo instructions");
  expect(screen.queryByRole("link", { name: "Add medication" })).toBeNull();
  visible = false;
  await client.invalidateQueries({ queryKey: keys.workspace(adminId, workspaceId) });
  await screen.findByText("Parent access unavailable");
  expect(screen.queryByText("Demo instructions")).toBeNull();
  expect(
    client.getQueriesData({
      queryKey: [...keys.workspace(adminId, workspaceId), "role", "CAREGIVER", "care", parentId],
    }),
  ).toHaveLength(0);
});

it("keeps an unconfirmed preference draft after the save fails", async () => {
  respond = (call) =>
    call.path === "/me/notification-preferences"
      ? call.method === "PATCH"
        ? denied(422)
        : ok({ soundEnabled: true, vibrationEnabled: true })
      : undefined;
  const { user } = open("/settings/notifications");
  const option = (await screen.findByRole("switch", { name: "Sound" })) as HTMLInputElement;
  await user.click(option);
  await user.click(screen.getByRole("button", { name: "Save preferences" }));
  await screen.findByRole("alert");
  expect(option.checked).toBe(false);
  expect(screen.queryByText("Notification preferences saved")).toBeNull();
});
