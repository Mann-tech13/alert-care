import { z } from "zod";
import { api, ApiError } from "../../lib/api/client";

const role = z.enum(["ADMIN", "PARENT", "CAREGIVER"]);
const user = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string().nullable(),
  emailVerifiedAt: z.string(),
});
const profile = z.object({
  user,
  memberships: z.array(z.object({ id: z.uuid(), workspaceId: z.uuid(), roles: z.array(role) })),
  activeParentId: z.uuid().nullable(),
});
const session = z.object({
  id: z.uuid(),
  platform: z.enum(["WEB", "ANDROID"]),
  createdAt: z.string(),
  expiresAt: z.string(),
  lastSeenAt: z.string(),
  current: z.boolean(),
});
const workspace = z.object({
  id: z.uuid(),
  name: z.string(),
  memberId: z.uuid(),
  roles: z.array(role),
});
const proofSchema = z.object({ proof: z.string().regex(/^\d{13}\.[A-Za-z0-9_-]{43}$/) });
export type Profile = z.infer<typeof profile>;
export type Session = z.infer<typeof session>;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Enter a valid email address."));
export const codeSchema = z.string().regex(/^[0-9]{6}$/, "Enter the six-digit code.");
export const nameSchema = z
  .string()
  .trim()
  .max(80, "Use 80 characters or fewer.")
  .refine((value) => !/[\p{Cc}]/u.test(value), "Enter a name without control characters.");

export const statusIs = (error: unknown, status: number) =>
  error instanceof ApiError && error.status === status;

export async function getProfile(signal?: AbortSignal) {
  try {
    return (await api.json("/me", profile, { signal })).data;
  } catch (error) {
    if (statusIs(error, 401)) return null;
    throw error;
  }
}

export function createProofStore() {
  const stamps = new Map<"preauth" | "session", { proof: string; expiresAt: number }>();
  let generation = 0;
  return {
    clear() {
      generation++;
      stamps.clear();
    },
    async get(purpose: "preauth" | "session", signal?: AbortSignal) {
      if (import.meta.env.MODE === "android") return "";
      const cached = stamps.get(purpose);
      if (cached && cached.expiresAt > Date.now() + 10_000) return cached.proof;
      const revision = generation;
      const {
        data: { proof },
      } = await api.json("/auth/csrf", proofSchema, { csrfBootstrap: purpose, signal });
      signal?.throwIfAborted();
      if (revision !== generation) throw new DOMException("Authentication changed", "AbortError");
      stamps.set(purpose, { proof, expiresAt: Number(proof.slice(0, 13)) });
      return proof;
    },
  };
}

export async function requestOtp(email: string, csrfProof: string, signal?: AbortSignal) {
  return (
    await api.json("/auth/otp/request", z.object({ challengeId: z.uuid(), message: z.string() }), {
      method: "POST",
      body: { email },
      csrfProof,
      signal,
    })
  ).data;
}
export async function verifyOtp(
  email: string,
  challengeId: string,
  code: string,
  csrfProof: string,
  signal?: AbortSignal,
) {
  if (import.meta.env.MODE === "android") {
    const { androidIssued } = await import("../../platform/android/session");
    const { androidSession } = await import("../../platform/android/transport");
    const result = await api.json("/auth/otp/verify", androidIssued, {
      method: "POST",
      body: { email, challengeId, code, platform: "ANDROID" },
      signal,
    });
    await androidSession.establish(result.data, signal);
    return;
  }
  return api.json(
    "/auth/otp/verify",
    z.object({
      sessionId: z.uuid(),
      platform: z.literal("WEB"),
      expiresAt: z.string(),
      user: z.object({ id: z.uuid() }),
    }),
    { method: "POST", body: { email, challengeId, code, platform: "WEB" }, csrfProof, signal },
  );
}
export function updateName(displayName: string | null, csrfProof: string, signal?: AbortSignal) {
  return api.json("/me", z.object({ user }), {
    method: "PATCH",
    body: { displayName },
    csrfProof,
    signal,
  });
}
export function logoutRequest(csrfProof: string, signal?: AbortSignal) {
  return api.empty("/auth/logout", { method: "POST", csrfProof, signal });
}
export function revokeSession(id: string, csrfProof: string, signal?: AbortSignal) {
  return api.empty("/auth/sessions/" + encodeURIComponent(id), {
    method: "DELETE",
    csrfProof,
    signal,
  });
}
function listPath(path: string, cursor?: string) {
  const query = new URLSearchParams({ limit: "20" });
  if (cursor) query.set("cursor", cursor);
  return path + "?" + query;
}
export const listSessions = (cursor?: string, signal?: AbortSignal) =>
  api.page(listPath("/auth/sessions", cursor), session, { signal });
export const listWorkspaces = (cursor?: string, signal?: AbortSignal) =>
  api.page(listPath("/workspaces", cursor), workspace, { signal });
