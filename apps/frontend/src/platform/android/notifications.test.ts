import { beforeEach, expect, it, vi } from "vitest";
import { careApi } from "../../features/admin/api";
import type { Profile } from "../../features/auth/api";
import { notificationDestination } from "./notifications";

vi.mock("../../features/admin/api", () => ({ careApi: { notifications: vi.fn(), dose: vi.fn() } }));
const id = (last: string) => "9cbb7995-40b0-458a-bd5c-4cd18f60784" + last;
const profile: Profile = {
  user: {
    id: id("1"),
    email: "synthetic@example.test",
    emailVerifiedAt: "2026-12-19",
    displayName: null,
  },
  memberships: [{ id: id("2"), workspaceId: id("3"), roles: ["PARENT", "CAREGIVER"] }],
  activeParentId: id("4"),
};
const signal = new AbortController().signal;
beforeEach(() => {
  vi.clearAllMocks();
});
function owned() {
  vi.mocked(careApi.notifications).mockResolvedValue({
    data: [
      {
        id: id("5"),
        workspaceId: id("3"),
        subjectId: id("6"),
        kind: "INITIAL",
        dueAt: "",
        expiresAt: "",
        status: "SENT",
        attempts: [],
        readAt: null,
      },
    ],
    meta: { requestId: "fixture" },
    page: { hasMore: false, nextCursor: null },
  });
}
function authorizedDose(parentId = id("4")) {
  vi.mocked(careApi.dose).mockResolvedValue({
    id: id("6"),
    workspaceId: id("3"),
    parentId,
    scheduleId: id("7"),
    scheduledAtUtc: "",
    timezone: "UTC",
    status: "DUE",
    responseRequested: true,
    medicationSnapshot: { id: id("8"), name: "Fixture", doseInstructions: "Fixture", notes: null },
    events: [],
  });
}
it("ignores an external URL and does not query an untrusted target", async () => {
  expect(await notificationDestination("https://example.test", profile, signal)).toBe("/alerts");
  expect(careApi.notifications).not.toHaveBeenCalled();
});
it("opens a verified, owned Parent dose", async () => {
  owned();
  authorizedDose();
  expect(await notificationDestination(id("5"), profile, signal)).toBe(
    "/workspaces/" + id("3") + "/history/" + id("6") + "?role=PARENT",
  );
});
it("uses the permission-gated Caregiver route for another authorized Parent", async () => {
  owned();
  authorizedDose(id("9"));
  expect(await notificationDestination(id("5"), profile, signal)).toBe(
    "/workspaces/" + id("3") + "/parents/" + id("9") + "/care/doses/" + id("6") + "?role=CAREGIVER",
  );
});
it("does not fetch a dose for an alert outside current membership", async () => {
  owned();
  expect(await notificationDestination(id("5"), { ...profile, memberships: [] }, signal)).toBe(
    "/alerts",
  );
  expect(careApi.dose).not.toHaveBeenCalled();
});
