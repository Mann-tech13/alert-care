import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appRoutes } from "../../app/router";
import { createQueryClient, keys } from "../../app/query";
import { allowedScopes, validScopes } from "./api";

const id = (tail: number) => "37b1ec07-20df-4fb5-9678-" + String(tail).padStart(12, "0");
const [actor, memberId, workspaceId, otherId, parentId, requesterId, requestId, invitationId] =
  Array.from({ length: 8 }, (_, i) => id(i + 1));
const root = "/workspaces/" + workspaceId;
const date = "2026-12-18T10:00:00.000Z";
const token = "cci1_" + "A".repeat(43);
const meta = { requestId: "family-test" };
const envelope = (data: unknown) => Response.json({ data, meta });
const paged = (data: unknown[]) =>
  Response.json({ data, meta, page: { hasMore: false, nextCursor: null } });
const failure = (status: number, code = "HTTP_ERROR") =>
  Response.json({ error: { code, message: "Request failed.", details: [] }, meta }, { status });
const first = { id: workspaceId, name: "Demo Family", memberId, roles: ["ADMIN", "CAREGIVER"] };
const second = { id: otherId, name: "Another Family", memberId: id(10), roles: ["CAREGIVER"] };
const requester = {
  id: requesterId,
  userId: id(11),
  displayName: "Demo Admin",
  roles: ["ADMIN"],
  status: "ACTIVE",
};
const requested = {
  id: requestId,
  workspaceId,
  parentId,
  requesterMemberId: requesterId,
  requestedScopes: ["VIEW", "MANAGE"],
  status: "PENDING",
  createdAt: date,
};
type Call = { path: string; method: string; headers: Headers; body: unknown };
type Responder = (request: Call) => Response | Promise<Response> | undefined;
let respond: Responder;
let calls: Call[];
let owner: boolean;
let families: (typeof first)[];
let routers: ReturnType<typeof createMemoryRouter>[];

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal("crypto", { randomUUID: () => id(20) });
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
  owner = false;
  families = [{ ...first }, second];
  calls = [];
  routers = [];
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
      const result = await respond(call);
      if (result) return result;
      if (call.path === "/me")
        return envelope({
          user: {
            id: actor,
            email: "member@example.test",
            displayName: "Demo Member",
            emailVerifiedAt: date,
          },
          memberships: families.map((w) => ({ id: w.memberId, workspaceId: w.id, roles: w.roles })),
          activeParentId: owner ? parentId : null,
        });
      if (call.path === "/auth/csrf")
        return envelope({ proof: String(Date.now() + 120000) + "." + "A".repeat(43) });
      if (call.path.startsWith("/workspaces?")) return paged(families);
      const workspace = families.find((row) => call.path === "/workspaces/" + row.id);
      if (workspace) return envelope(workspace);
      if (call.path.startsWith(root + "/members?")) return paged([requester]);
      if (call.path === root + "/members/" + requesterId) return envelope(requester);
      if (call.path.startsWith(root + "/parents?"))
        return paged([{ id: parentId, memberId, displayName: "Demo Parent" }]);
      if (call.path === "/parents/" + parentId)
        return owner
          ? envelope({
              id: parentId,
              memberId,
              userId: actor,
              workspaceId,
              displayName: "Demo Parent",
              timezone: "UTC",
            })
          : failure(403, "CONSENT_REQUIRED");
      if (call.path.includes("?limit=")) return paged([]);
      return failure(404);
    }),
  );
});
afterEach(() => {
  cleanup();
  routers.forEach((router) => router.dispose());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(path: string) {
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  routers.push(router);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router, user: userEvent.setup() };
}

describe("family routes", () => {
  it("validates and submits the trimmed family name with session CSRF", async () => {
    respond = (call) =>
      call.path === "/workspaces" && call.method === "POST" ? envelope(first) : undefined;
    const { user } = open("/onboarding/family/create");
    await user.click(await screen.findByRole("button", { name: "Create family" }));
    expect(await screen.findByText("Enter a family name.")).toBeTruthy();
    expect(calls.some((call) => call.method === "POST")).toBe(false);
    await user.type(screen.getByLabelText("Family name"), " Demo Family ");
    await user.click(screen.getByRole("button", { name: "Create family" }));
    expect(await screen.findByRole("heading", { name: "Demo Family" })).toBeTruthy();
    const write = calls.find((call) => call.method === "POST");
    expect(write?.body).toEqual({ name: "Demo Family" });
    expect(write?.headers.has("x-csrf-proof")).toBe(true);
  });

  it("switches server-provided roles and families and removes old scoped queries", async () => {
    const { user, client } = open(root + "/family?role=ADMIN");
    expect(await screen.findByRole("heading", { name: "Demo Admin" })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Active role"), "CAREGIVER");
    expect(await screen.findByRole("heading", { name: "Demo Family" })).toBeTruthy();
    await waitFor(() =>
      expect(
        client.getQueriesData({
          queryKey: [...keys.workspace(actor, workspaceId), "role", "ADMIN"],
        }),
      ).toHaveLength(0),
    );
    await user.selectOptions(screen.getByLabelText("Active family"), otherId);
    expect(await screen.findByRole("heading", { name: "Another Family" })).toBeTruthy();
    await waitFor(() =>
      expect(client.getQueriesData({ queryKey: keys.workspace(actor, workspaceId) })).toHaveLength(
        0,
      ),
    );
    const select = screen.getByLabelText("Active role") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual(["CAREGIVER"]);
  });

  it("presents the last-active-Admin conflict after confirmed leave", async () => {
    respond = (call) =>
      call.path === root + "/members/" + memberId
        ? call.method === "DELETE"
          ? failure(409, "LAST_ADMIN")
          : envelope({ ...requester, id: memberId })
        : undefined;
    const { user } = open(root + "/family/members/" + memberId);
    await user.click(await screen.findByRole("button", { name: "Leave family" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Leave family" }),
    );
    expect(await screen.findByText("This family needs at least one active Admin.")).toBeTruthy();
  });

  it("accepts a previewed personal invitation and removes the token from navigation", async () => {
    respond = (call) => {
      if (call.path === "/invitations/preview")
        return envelope({
          id: invitationId,
          workspace: first,
          roles: ["CAREGIVER"],
          expiresAt: date,
        });
      if (call.path === "/invitations/accept")
        return envelope({ workspaceId, memberId, status: "ACCEPTED" });
    };
    const { user, router } = open("/invitations/accept?token=" + token);
    await user.click(await screen.findByRole("button", { name: "Preview invitation" }));
    expect(router.state.location.search).toBe("");
    expect(calls.find((call) => call.path === "/invitations/preview")?.body).toEqual({ token });
    await user.click(await screen.findByRole("button", { name: "Accept invitation" }));
    expect(await screen.findByRole("heading", { name: "Demo Family" })).toBeTruthy();
    expect(
      calls.find((call) => call.path === "/invitations/accept")?.headers.has("idempotency-key"),
    ).toBe(true);
  });

  it.each([
    [404, "Invitation unavailable"],
    [410, "This invitation has expired. Ask the family Admin to resend it."],
  ] as const)("handles a rejected invitation preview (%i)", async (status, text) => {
    respond = (call) =>
      call.path === "/invitations/preview" ? failure(status, "INVITATION_EXPIRED") : undefined;
    const { user } = open("/invitations/accept#token=" + token);
    await user.click(await screen.findByRole("button", { name: "Preview invitation" }));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull();
  });

  it("allows only the Parent to approve an eligible subset of the requested scopes", async () => {
    owner = true;
    families = [{ ...first, roles: ["PARENT"] }];
    let pending = true;
    respond = (call) => {
      if (call.path.startsWith("/parents/" + parentId + "/access-requests?"))
        return paged([{ ...requested, status: pending ? "PENDING" : "APPROVED" }]);
      if (call.path === "/access-requests/" + requestId + "/approve") {
        pending = false;
        return envelope({ request: { ...requested, status: "APPROVED" } });
      }
    };
    const { user } = open(root + "/parents/" + parentId + "/access");
    const submit = (await screen.findByRole("button", {
      name: "Approve access",
    })) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const approval = within(await screen.findByRole("group", { name: "Approve permissions" }));
    expect(approval.queryByLabelText("Receive family follow-up alerts")).toBeNull();
    await user.click(approval.getByLabelText("View medication reminders and reported responses"));
    await user.click(submit);
    await waitFor(() =>
      expect(calls.find((call) => call.path.endsWith("/approve"))?.body).toEqual({
        scopes: ["VIEW"],
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Approve access" })).toBeNull(),
    );
  });

  it("shows the minimal permission state and submits an Admin request without exposing profile details", async () => {
    respond = (call) =>
      call.path === "/parents/" + parentId + "/access-requests" ? envelope(requested) : undefined;
    const { user } = open(root + "/parents/" + parentId + "?role=ADMIN");
    expect(await screen.findByText(/must grant View permission/)).toBeTruthy();
    expect(screen.queryByText(/Time zone/)).toBeNull();
    await user.click(
      await screen.findByLabelText("View medication reminders and reported responses"),
    );
    await user.click(screen.getByRole("button", { name: "Send access request" }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === "POST")?.body).toEqual({ scopes: ["VIEW"] }),
    );
  });

  it("drops an obsolete member response after switching family", async () => {
    let complete: (response: Response) => void = () => undefined;
    let signal: AbortSignal | null = null;
    respond = (call) =>
      call.path.startsWith(root + "/members?")
        ? new Promise<Response>((resolve) => {
            complete = resolve;
          })
        : undefined;
    const { user, client } = open(root + "/family");
    await screen.findByRole("heading", { name: "Your family" });
    const mock = fetch as ReturnType<typeof vi.fn>;
    await waitFor(() => {
      const request = mock.mock.calls.find(([url]) => String(url).includes(root + "/members?"));
      signal = request?.[1].signal ?? null;
      expect(signal).not.toBeNull();
    });
    await user.selectOptions(screen.getByLabelText("Active family"), otherId);
    await screen.findByRole("heading", { name: "Another Family" });
    complete(paged([requester]));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    expect(screen.queryByText("Demo Admin")).toBeNull();
    expect(client.getQueriesData({ queryKey: keys.workspace(actor, workspaceId) })).toHaveLength(0);
  });

  it("replaces cached Parent details after View permission is revoked", async () => {
    let allowed = true;
    const path = "/parents/" + parentId;
    respond = (call) =>
      call.path === path
        ? allowed
          ? envelope({
              id: parentId,
              memberId,
              userId: id(22),
              workspaceId,
              displayName: "Demo Parent",
              timezone: "UTC",
            })
          : failure(403, "CONSENT_REQUIRED")
        : undefined;
    const { client } = open(root + path + "?role=CAREGIVER");
    await screen.findByText(/Time zone UTC/);
    allowed = false;
    await client.invalidateQueries({ queryKey: keys.workspace(actor, workspaceId) });
    await screen.findByText(/must grant View permission/);
    expect(screen.queryByText(/Time zone/)).toBeNull();
    expect(
      client.getQueryData([
        ...keys.workspace(actor, workspaceId),
        "role",
        "CAREGIVER",
        "parent",
        parentId,
      ]),
    ).toEqual({ denied: true });
  });

  it("confirms invitation decline without granting membership", async () => {
    respond = (call) => {
      if (call.path === "/invitations/preview")
        return envelope({
          id: invitationId,
          workspace: first,
          roles: ["CAREGIVER"],
          expiresAt: date,
        });
      if (call.path === "/invitations/decline") return envelope({ status: "DECLINED" });
    };
    const { user, router } = open("/invitations/accept#token=" + token);
    await user.click(await screen.findByRole("button", { name: "Preview invitation" }));
    await user.click(await screen.findByRole("button", { name: "Decline invitation" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Decline invitation" }),
    );
    await screen.findByText("Invitation declined");
    expect(calls.find((call) => call.path === "/invitations/decline")?.body).toEqual({ token });
    expect(calls.some((call) => call.path === "/invitations/accept")).toBe(false);
    expect(router.state.location.pathname).toBe("/onboarding/family/join");
  });

  it("cancels an outgoing request and revalidates its state", async () => {
    let status = "PENDING";
    respond = (call) => {
      if (call.path.startsWith("/access-requests?"))
        return paged([
          { ...requested, status },
          { ...requested, id: id(30), workspaceId: otherId },
        ]);
      if (call.path.endsWith("/cancel")) {
        status = "CANCELLED";
        return envelope({ request: { ...requested, status } });
      }
    };
    const { user, client } = open(root + "/access-requests");
    await user.click(await screen.findByRole("button", { name: "Cancel request" }));
    await screen.findByText(/Cancelled/);
    expect(screen.queryByRole("button", { name: "Cancel request" })).toBeNull();
    expect(
      JSON.stringify(
        client.getQueriesData({
          queryKey: [...keys.workspace(actor, workspaceId), "role", "ADMIN", "outgoing"],
        }),
      ),
    ).not.toContain(id(30));
  });

  it("creates a multi-role invitation and shows the confirmed pending status", async () => {
    const item = {
      id: invitationId,
      workspaceId,
      email: "guest@example.test",
      roles: ["PARENT", "CAREGIVER"],
      status: "PENDING",
      expiresAt: date,
      createdAt: date,
    };
    respond = (call) =>
      call.path === root + "/invitations" || call.path === "/invitations/" + invitationId
        ? envelope(item)
        : undefined;
    const { user } = open(root + "/family/invitations/new");
    await user.type(await screen.findByLabelText("Email address"), item.email);
    await user.click(screen.getByLabelText("Parent"));
    await user.click(screen.getByLabelText("Caregiver"));
    await user.click(screen.getByRole("button", { name: "Send invitation" }));
    await screen.findByRole("heading", { name: "Invitation status" });
    expect(screen.getByText("Pending")).toBeTruthy();
    const create = calls.find((call) => call.path === root + "/invitations");
    expect(create?.body).toEqual({ email: item.email, roles: item.roles });
    expect(create?.headers.has("idempotency-key")).toBe(true);
  });

  it("updates roles from the API response and clears management data on membership loss", async () => {
    let roles = ["ADMIN"];
    let removed = false;
    respond = (call) => {
      if (call.path === root && removed) return failure(404);
      if (call.path !== root + "/members/" + requesterId) return;
      if (call.method === "PATCH") roles = (call.body as { roles: string[] }).roles;
      return envelope({ ...requester, roles });
    };
    const { user, client } = open(root + "/family/members/" + requesterId);
    await user.click(await screen.findByLabelText("Caregiver"));
    await user.click(screen.getByRole("button", { name: "Save roles" }));
    await waitFor(() => expect(roles).toEqual(["ADMIN", "CAREGIVER"]));
    removed = true;
    await client.invalidateQueries({ queryKey: keys.workspace(actor, workspaceId) });
    await screen.findByRole("heading", { name: "Family membership unavailable" });
    expect(screen.queryByText("Demo Admin")).toBeNull();
    await waitFor(() =>
      expect(
        client.getQueriesData({
          queryKey: [...keys.workspace(actor, workspaceId), "role", "ADMIN"],
        }),
      ).toHaveLength(0),
    );
  });

  it("confirms declining an incoming request and refreshes the decision", async () => {
    owner = true;
    families = [{ ...first, roles: ["PARENT"] }];
    let status = "PENDING";
    respond = (call) => {
      if (call.path.startsWith("/parents/" + parentId + "/access-requests?"))
        return paged([{ ...requested, status }]);
      if (call.path === "/access-requests/" + requestId + "/decline") {
        status = "DECLINED";
        return envelope({ request: { ...requested, status } });
      }
    };
    const { user } = open(root + "/parents/" + parentId + "/access");
    await user.click(await screen.findByRole("button", { name: "Decline request" }));
    expect(calls.some((call) => call.path.endsWith("/decline"))).toBe(false);
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Decline request" }),
    );
    await screen.findByText(/Declined/);
    expect(screen.queryByRole("button", { name: "Approve access" })).toBeNull();
  });

  it("refreshes active grants and consent history after a confirmed revocation", async () => {
    owner = true;
    families = [{ ...first, roles: ["PARENT"] }];
    const grant = {
      id: id(31),
      parentId,
      granteeMemberId: requesterId,
      scopes: ["VIEW"],
      status: "ACTIVE",
    };
    let active = true;
    const parent = "/parents/" + parentId;
    respond = (call) => {
      if (call.path.startsWith(parent + "/access-grants?")) return paged(active ? [grant] : []);
      if (call.path.startsWith(parent + "/consent?"))
        return paged(
          active
            ? []
            : [
                {
                  id: id(32),
                  recipientMemberId: requesterId,
                  eventType: "REVOKED",
                  scopesSnapshot: ["VIEW"],
                  occurredAt: date,
                },
              ],
        );
      if (call.path === parent + "/access-grants/" + grant.id && call.method === "DELETE") {
        active = false;
        return envelope({ ...grant, status: "REVOKED" });
      }
    };
    const { user } = open(root + parent + "/access");
    await user.click(await screen.findByRole("button", { name: "Revoke access" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Revoke access" }),
    );
    await screen.findByText("No family members have active access.");
    await screen.findByRole("heading", { name: "Access revoked" });
  });

  it("checks scope dependencies for Admin, Caregiver and Parent roles", () => {
    expect(validScopes(["MANAGE"], allowedScopes(["ADMIN"]))).toBe(false);
    expect(validScopes(["VIEW", "MANAGE"], allowedScopes(["CAREGIVER"]))).toBe(false);
    expect(validScopes(["VIEW", "FOLLOWUP"], allowedScopes(["CAREGIVER"]))).toBe(true);
    expect(validScopes(["VIEW"], allowedScopes(["PARENT"]))).toBe(false);
  });
});
