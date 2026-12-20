import { z } from "zod";
import { api } from "../../lib/api/client";
import { careApi } from "../../features/admin/api";
import type { Profile } from "../../features/auth/api";

const device = z.object({
  id: z.uuid(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  permissionStatus: z.string(),
  lastSeenAt: z.string(),
});
export const deviceApi = {
  list: (cursor?: string, signal?: AbortSignal) =>
    api.page(
      "/devices?" + new URLSearchParams({ limit: "20", ...(cursor ? { cursor } : {}) }),
      device,
      { signal },
    ),
  register: (body: unknown, signal: AbortSignal) =>
    api.json("/devices", device, { method: "POST", body, signal }).then((result) => result.data),
  deactivate: (id: string, signal: AbortSignal) =>
    api.json("/devices/" + encodeURIComponent(id), device, { method: "DELETE", signal }),
};
export const alertId = (input: unknown) => z.uuid().safeParse(input).data;

export async function registeredDevice(id: string, signal: AbortSignal) {
  let cursor: string | undefined;
  for (let index = 0; index < 5; index++) {
    const page = await deviceApi.list(cursor, signal);
    const row = page.data.find((device) => device.id === id);
    if (row) return row;
    if (!page.page.hasMore || !page.page.nextCursor || page.page.nextCursor === cursor) break;
    cursor = page.page.nextCursor;
  }
  return undefined;
}

export async function notificationDestination(
  input: unknown,
  profile: Profile,
  signal: AbortSignal,
) {
  const id = alertId(input);
  if (!id) return "/alerts";
  let cursor: string | undefined;
  for (let index = 0; index < 5; index++) {
    const page = await careApi.notifications(cursor, signal);
    const row = page.data.find((item) => item.id === id);
    if (row) {
      const membership = profile.memberships.find(
        (member) => member.workspaceId === row.workspaceId,
      );
      if (!membership) return "/alerts";
      const dose = await careApi.dose(row.subjectId, signal);
      if (dose.workspaceId !== row.workspaceId) return "/alerts";
      const root = "/workspaces/" + encodeURIComponent(row.workspaceId);
      if (membership.roles.includes("PARENT") && profile.activeParentId === dose.parentId)
        return root + "/history/" + encodeURIComponent(dose.id) + "?role=PARENT";
      const role = membership.roles.includes("CAREGIVER")
        ? "CAREGIVER"
        : membership.roles.includes("ADMIN")
          ? "ADMIN"
          : null;
      return role
        ? root +
            "/parents/" +
            encodeURIComponent(dose.parentId) +
            "/care/doses/" +
            encodeURIComponent(dose.id) +
            "?role=" +
            role
        : "/alerts";
    }
    if (!page.page.hasMore || !page.page.nextCursor || page.page.nextCursor === cursor) break;
    cursor = page.page.nextCursor;
  }
  return "/alerts";
}
