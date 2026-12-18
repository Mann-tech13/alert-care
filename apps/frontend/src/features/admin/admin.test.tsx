import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryClient, keys } from "../../app/query";
import { appRoutes } from "../../app/router";
import { scheduleDraft, scheduleInput } from "./schedule-model";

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
const role = ["ADMIN"];
const dateScope = { workspaceId, parentId };
const workspace = { id: workspaceId, name: "Demo Family", memberId, roles: role };
const parent = {
  id: parentId,
  ...dateScope,
  userId: id(7),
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
          activeParentId: null,
        });
      if (call.path === root) return ok(workspace);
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

it("renders actual workspace dashboard counts and selects an authorized Parent", async () => {
  const { user } = open(root + "/admin");
  await screen.findByText("Total scheduled");
  expect(screen.getByText("8")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Parent profile"), parentId);
  await screen.findByRole("heading", { name: "Demo Parent" });
  await screen.findByRole("link", { name: "Add medication" });
});

it("shows VIEW-only access and removes nested private data after consent loss", async () => {
  capability = false;
  const { client } = open(care + "/medications");
  await screen.findByText("Demo instructions");
  expect(screen.queryByText("Add medication")).toBeNull();
  visible = false;
  await client.invalidateQueries({ queryKey: keys.workspace(adminId, workspaceId) });
  await screen.findByText("Parent access unavailable");
  expect(screen.queryByText("Demo instructions")).toBeNull();
  expect(
    client.getQueriesData({
      queryKey: [...keys.workspace(adminId, workspaceId), "role", "ADMIN", "care", parentId],
    }),
  ).toHaveLength(0);
});

it("does not render management actions for a Parent who is also an Admin", async () => {
  respond = (call) =>
    call.path === parentPath
      ? ok({ ...parent, userId: adminId, canManageMedications: true })
      : undefined;
  open(care + "/medications");
  await screen.findByText("Demo instructions");
  expect(screen.queryByText("Add medication")).toBeNull();
});

it("reviews then activates the medication and initial schedules in one CSRF-protected request", async () => {
  const { user } = open(care + "/medications/new");
  await user.type(await screen.findByLabelText("Medication name"), "Demo medication");
  await user.type(screen.getByLabelText("Dose instructions"), "Demo instructions");
  await user.type(screen.getByLabelText("Start date"), date);
  await user.click(screen.getByRole("button", { name: "Review medication and schedules" }));
  await screen.findByText("Review and activate");
  expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Activate medication" }));
  await screen.findByRole("heading", { name: "Demo medication" });
  const [write, ...others] = calls.filter((call) => call.method === "POST");
  expect(others).toHaveLength(0);
  expect(write.path).toBe(parentPath + "/medications");
  expect(write.headers.has("x-csrf-proof")).toBe(true);
  expect(write.headers.has("idempotency-key")).toBe(true);
  expect(write.body).toMatchObject({
    schedules: [
      { mode: "GENTLE", timezone: "Asia/Kolkata", startDate: date, localTimes: ["09:00"] },
    ],
  });
});

it("lists only server-approved recipients and clears incompatible mode values", async () => {
  const { user } = open(care + "/medications/new");
  await user.selectOptions(await screen.findByLabelText("Reminder mode"), "FAMILY_FOLLOWUP");
  await user.click(await screen.findByLabelText("Approved recipient"));
  expect(calls.some((call) => call.path.includes("/access-grants"))).toBe(false);
  await user.selectOptions(screen.getByLabelText("Reminder mode"), "GENTLE");
  expect(screen.queryByLabelText("Approved recipient")).toBeNull();
  await user.selectOptions(screen.getByLabelText("Reminder mode"), "FAMILY_FOLLOWUP");
  expect(((await screen.findByLabelText("Approved recipient")) as HTMLInputElement).checked).toBe(
    false,
  );
});

it("renders historical snapshots and neutral gentle no-response without Admin response controls", async () => {
  respond = (call) =>
    call.path.startsWith(parentPath + "/doses?")
      ? page([
          {
            ...dateScope,
            id: id(10),
            scheduleId,
            scheduledAtUtc: instant,
            timezone: "Asia/Kolkata",
            status: "UNCONFIRMED",
            responseRequested: false,
            medicationSnapshot: {
              id: medicationId,
              name: "Historical medication",
              doseInstructions: "Old instructions",
              notes: null,
            },
          },
        ])
      : undefined;
  open(care + "/doses");
  await screen.findByText("Historical medication");
  expect(screen.getByText("No confirmation requested")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /taken|skipped/i })).toBeNull();
});

it("validates distinct times, ISO weekdays, inclusive dates, zones, grace and repeat deadlines", () => {
  const draft = { ...scheduleDraft("America/New_York"), startDate: date, endDate: date };
  expect(scheduleInput({ ...draft, times: ["09:00", "09:00"] })).toHaveProperty("error");
  expect(scheduleInput({ ...draft, recurrence: "WEEKLY", days: [] })).toHaveProperty("error");
  expect(scheduleInput({ ...draft, endDate: "2026-12-17" })).toHaveProperty("error");
  expect(scheduleInput({ ...draft, timezone: "Invalid/Zone" })).toHaveProperty("error");
  const followup = {
    ...draft,
    mode: "FAMILY_FOLLOWUP" as const,
    recipients: [id(9)],
    grace: 15,
    repeat: true,
  };
  expect(scheduleInput({ ...followup, recipients: [] })).toHaveProperty("error");
  expect(scheduleInput({ ...followup, grace: 25 })).toHaveProperty("error");
  expect(scheduleInput({ ...followup, repeatMinutes: "15" })).toHaveProperty("error");
  expect(
    scheduleInput({
      ...followup,
      repeatMinutes: "",
      recurrence: "WEEKLY",
      days: [5, 1],
      times: ["21:00", "09:00"],
    }),
  ).toMatchObject({
    value: {
      timezone: "America/New_York",
      endDate: date,
      localTimes: ["09:00", "21:00"],
      recurrence: { type: "WEEKLY", daysOfWeek: [1, 5] },
      graceMinutes: 15,
      repeatMinutes: 10,
    },
  });
  expect(scheduleInput({ ...followup, mode: "GENTLE" })).toEqual({
    value: {
      timezone: "America/New_York",
      localTimes: ["09:00"],
      startDate: date,
      endDate: date,
      recurrence: { type: "DAILY" },
      mode: "GENTLE",
    },
  });
});

it("marks only the owned notification as read and checks linked access", async () => {
  let readAt: string | null = null;
  const notification = "/me/notifications/" + id(11) + "/read";
  respond = (call) => {
    if (call.path.startsWith("/me/notifications?"))
      return page([
        {
          id: id(11),
          workspaceId,
          subjectId: id(12),
          kind: "FAMILY_FOLLOWUP",
          dueAt: instant,
          expiresAt: instant,
          status: "SENT",
          readAt,
          attempts: [],
        },
      ]);
    if (call.path === notification) {
      readAt = instant;
      return ok({ id: id(11), readAt });
    }
  };
  const { user } = open(root + "/alerts");
  await screen.findByText("Provider accepted");
  await user.click(screen.getByRole("button", { name: "Details" }));
  await screen.findByText("The linked dose is unavailable to your account.");
  await user.click(screen.getByRole("button", { name: "Mark as read" }));
  await screen.findByText("Read");
  await waitFor(() =>
    expect(calls.find((call) => call.path === notification)?.method).toBe("PATCH"),
  );
});
it("requires explicit review of a new medication version and preserves the editor draft", async () => {
  let current = medication;
  respond = (call) => {
    if (call.path !== "/medications/" + medicationId) return;
    if (call.method === "PATCH") {
      const submitted = call.body as { name: string; expectedVersion: number };
      if (submitted.expectedVersion === 1) {
        current = { ...medication, name: "Concurrent edit", version: 2 };
        return Response.json(
          {
            error: {
              code: "VERSION_CONFLICT",
              message: "Resource version has changed.",
              details: [],
            },
            meta: { requestId: "mock" },
          },
          { status: 409 },
        );
      }
      current = { ...current, name: submitted.name, version: 3 };
    }
    return ok(current);
  };
  const { user } = open(care + "/medications/" + medicationId + "/edit");
  const name = (await screen.findByLabelText("Medication name")) as HTMLInputElement;
  await user.clear(name);
  await user.type(name, "My draft");
  await user.click(screen.getByRole("button", { name: "Save medication" }));
  await screen.findByText("The server version has changed");
  expect(name.value).toBe("My draft");
  expect(
    (screen.getByRole("button", { name: "Save medication" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  await user.click(screen.getByRole("button", { name: "Keep my draft for this version" }));
  await user.click(screen.getByRole("button", { name: "Save medication" }));
  await screen.findByRole("heading", { name: "My draft" });
  expect(
    calls
      .filter((call) => call.method === "PATCH")
      .map((call) => (call.body as { expectedVersion: number }).expectedVersion),
  ).toEqual([1, 2]);
});

it("reconciles unconfirmed activation before an explicit same-key retry", async () => {
  let attempts = 0;
  respond = (call) => {
    if (call.method !== "POST" || call.path !== parentPath + "/medications") return;
    return ++attempts === 1 ? denied(503) : ok(medication);
  };
  const { user } = open(care + "/medications/new");
  await user.type(await screen.findByLabelText("Medication name"), "Demo medication");
  await user.type(screen.getByLabelText("Dose instructions"), "Demo instructions");
  await user.type(screen.getByLabelText("Start date"), date);
  await user.click(screen.getByRole("button", { name: "Review medication and schedules" }));
  await user.click(screen.getByRole("button", { name: "Activate medication" }));
  await screen.findByText(/Activation is unconfirmed/);
  expect(attempts).toBe(1);
  expect(calls.some((call) => call.path.startsWith(parentPath + "/medications?"))).toBe(true);
  await user.click(screen.getByRole("button", { name: "Activate medication" }));
  await screen.findByRole("heading", { name: "Demo medication" });
  const writes = calls.filter((call) => call.method === "POST");
  expect(writes).toHaveLength(2);
  expect(writes[0].headers.get("idempotency-key")).toBe(writes[1].headers.get("idempotency-key"));
});
