import { z } from "zod";
import { api } from "../../lib/api/client";

const id = z.uuid();
export const roleSchema = z.enum(["ADMIN", "PARENT", "CAREGIVER"]);
export const scopeSchema = z.enum(["VIEW", "MANAGE", "FOLLOWUP"]);
export type FamilyRole = z.infer<typeof roleSchema>;
export type Scope = z.infer<typeof scopeSchema>;
export const roleLabels = { ADMIN: "Admin", PARENT: "Parent", CAREGIVER: "Caregiver" } as const;
export const permissionLabels = {
  VIEW: "View medication reminders and reported responses",
  MANAGE: "Manage medication schedules",
  FOLLOWUP: "Receive family follow-up alerts",
} as const;
export const nameSchema = z
  .string()
  .trim()
  .min(1, "Enter a family name.")
  .max(100, "Use no more than 100 characters.")
  .refine((v) => !/\p{Cc}/u.test(v), "Remove control characters from the name.");
export const tokenSchema = z
  .string()
  .trim()
  .regex(/^cci1_[A-Za-z0-9_-]{43}$/, "Enter the invitation token from your email.");
export const workspaceSchema = z.object({
  id,
  name: z.string(),
  memberId: id,
  roles: z.array(roleSchema),
});
export type Workspace = z.infer<typeof workspaceSchema>;
const memberSchema = z.object({
  id,
  userId: id,
  displayName: z.string().nullable(),
  roles: z.array(roleSchema),
  status: z.string(),
});
export type Member = z.infer<typeof memberSchema>;
const invitationSchema = z.object({
  id,
  workspaceId: id,
  email: z.string(),
  roles: z.array(roleSchema),
  status: z.enum(["PENDING", "ACCEPTED", "EXPIRED", "REVOKED", "DECLINED"]),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invitation = z.infer<typeof invitationSchema>;
const previewSchema = z.object({
  id,
  workspace: z.object({ id, name: z.string() }),
  roles: z.array(roleSchema),
  expiresAt: z.string(),
});
const acceptedSchema = z.object({ workspaceId: id, memberId: id, status: z.literal("ACCEPTED") });
const rosterSchema = z.object({ id, memberId: id, displayName: z.string().nullable() });
const parentSchema = rosterSchema.extend({
  workspaceId: id,
  userId: id,
  timezone: z.string(),
  canManageMedications: z.boolean().default(false),
});
export type Parent = z.infer<typeof parentSchema>;
const requestSchema = z.object({
  id,
  workspaceId: id,
  parentId: id,
  requesterMemberId: id,
  requestedScopes: z.array(scopeSchema),
  status: z.enum(["PENDING", "APPROVED", "DECLINED", "CANCELLED"]),
  createdAt: z.string(),
});
export type AccessRequest = z.infer<typeof requestSchema>;
const grantSchema = z.object({
  id,
  parentId: id,
  granteeMemberId: id,
  scopes: z.array(scopeSchema),
  status: z.string(),
});
export type Grant = z.infer<typeof grantSchema>;
const historySchema = z.object({
  id,
  recipientMemberId: id.nullable(),
  eventType: z.string(),
  scopesSnapshot: z.array(scopeSchema),
  occurredAt: z.string(),
});

const work = (workspaceId: string) => "/workspaces/" + encodeURIComponent(workspaceId);
const parent = (parentId: string) => "/parents/" + encodeURIComponent(parentId);
const inv = (invitationId: string) => "/invitations/" + encodeURIComponent(invitationId);
const access = (requestId: string) => "/access-requests/" + encodeURIComponent(requestId);
function read<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal) {
  return api.json(path, schema, { signal }).then((result) => result.data);
}
function list<T>(path: string, schema: z.ZodType<T>, cursor?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ limit: "20" });
  if (cursor) params.set("cursor", cursor);
  return api.page(path + "?" + params, schema, { signal });
}
export type Proof = { csrfProof: string; signal: AbortSignal; idempotencyKey?: string };
function write<T>(
  path: string,
  schema: z.ZodType<T>,
  method: "POST" | "DELETE" | "PATCH",
  proof: Proof,
  body?: unknown,
) {
  return api.json(path, schema, { ...proof, method, body }).then((result) => result.data);
}
export const familyApi = {
  workspaces: (cursor?: string, signal?: AbortSignal) =>
    list("/workspaces", workspaceSchema, cursor, signal),
  workspace: (id: string, signal?: AbortSignal) => read(work(id), workspaceSchema, signal),
  create: (name: string, proof: Proof) =>
    write("/workspaces", workspaceSchema, "POST", proof, { name }),
  rename: (id: string, name: string, proof: Proof) =>
    write(work(id), z.object({ name: z.string() }), "PATCH", proof, { name }),
  members: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(work(id) + "/members", memberSchema, cursor, signal),
  member: (id: string, memberId: string, signal?: AbortSignal) =>
    read(work(id) + "/members/" + encodeURIComponent(memberId), memberSchema, signal),
  updateMember: (id: string, memberId: string, roles: FamilyRole[], proof: Proof) =>
    write(work(id) + "/members/" + encodeURIComponent(memberId), z.unknown(), "PATCH", proof, {
      roles,
    }),
  removeMember: (id: string, memberId: string, proof: Proof) =>
    write(work(id) + "/members/" + encodeURIComponent(memberId), z.unknown(), "DELETE", proof),
  invitations: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(work(id) + "/invitations", invitationSchema, cursor, signal),
  invitation: (id: string, signal?: AbortSignal) => read(inv(id), invitationSchema, signal),
  invite: (id: string, email: string, roles: FamilyRole[], proof: Proof) =>
    write(work(id) + "/invitations", invitationSchema, "POST", proof, { email, roles }),
  invitationAction: (id: string, action: "resend" | "cancel", proof: Proof) =>
    write(inv(id) + "/" + action, invitationSchema, "POST", proof),
  preview: (token: string, proof: Proof) =>
    write("/invitations/preview", previewSchema, "POST", proof, { token }),
  accept: (token: string, proof: Proof) =>
    write("/invitations/accept", acceptedSchema, "POST", proof, { token }),
  decline: (token: string, proof: Proof) =>
    write("/invitations/decline", z.object({ status: z.literal("DECLINED") }), "POST", proof, {
      token,
    }),
  parents: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(work(id) + "/parents", rosterSchema, cursor, signal),
  parent: (id: string, signal?: AbortSignal) => read(parent(id), parentSchema, signal),
  requests: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/access-requests", requestSchema, cursor, signal),
  outgoing: (cursor?: string, signal?: AbortSignal) =>
    list("/access-requests", requestSchema, cursor, signal),
  request: (id: string, scopes: Scope[], proof: Proof) =>
    write(parent(id) + "/access-requests", requestSchema, "POST", proof, { scopes }),
  decide: (id: string, action: "approve" | "decline" | "cancel", proof: Proof, scopes?: Scope[]) =>
    write(
      access(id) + "/" + action,
      z.object({ request: requestSchema }),
      "POST",
      proof,
      scopes ? { scopes } : undefined,
    ),
  grants: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/access-grants", grantSchema, cursor, signal),
  grant: (id: string, memberId: string, scopes: Scope[], proof: Proof) =>
    write(parent(id) + "/access-grants", grantSchema, "POST", proof, { memberId, scopes }),
  updateGrant: (id: string, grantId: string, scopes: Scope[], proof: Proof) =>
    write(
      parent(id) + "/access-grants/" + encodeURIComponent(grantId),
      grantSchema,
      "PATCH",
      proof,
      { scopes },
    ),
  revokeGrant: (id: string, grantId: string, proof: Proof) =>
    write(
      parent(id) + "/access-grants/" + encodeURIComponent(grantId),
      grantSchema,
      "DELETE",
      proof,
    ),
  revokeAll: (id: string, proof: Proof) =>
    write(parent(id) + "/consent/revoke", z.object({ revokedCount: z.number() }), "POST", proof),
  consent: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/consent", historySchema, cursor, signal),
};

export function allowedScopes(roles: readonly FamilyRole[]): Scope[] {
  return roles.includes("ADMIN")
    ? ["VIEW", "MANAGE", "FOLLOWUP"]
    : roles.includes("CAREGIVER")
      ? ["VIEW", "FOLLOWUP"]
      : [];
}
export function validScopes(scopes: Scope[], allowed: Scope[]) {
  return scopes.includes("VIEW") && scopes.every((scope) => allowed.includes(scope));
}
export const formatDate = (value: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
