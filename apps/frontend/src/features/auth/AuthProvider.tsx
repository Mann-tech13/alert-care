import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { clearProtectedQueries } from "../../app/query";
import { TransportError } from "../../lib/api/client";
import {
  createProofStore,
  getProfile,
  logoutRequest,
  requestOtp,
  statusIs,
  verifyOtp,
} from "./api";
import type { Profile } from "./api";
import { AuthContext } from "./context";
import type { AuthState, Challenge } from "./context";

const sessionKey = ["auth", "profile"] as const;
export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [proofs] = useState(createProofStore);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [invitation, setInvitation] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [logoutUnconfirmed, setLogoutUnconfirmed] = useState(false);
  const identity = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  function abortPending() {
    pending.current?.abort();
    pending.current = null;
  }
  async function load(signal: AbortSignal) {
    const profile = await getProfile(signal);
    signal.throwIfAborted();
    const next = profile?.user.id ?? null;
    if (identity.current !== next) {
      if (identity.current) setInvitation(null);
      if (identity.current && !next) setExpired(true);
      identity.current = next;
      abortPending();
      proofs.clear();
      if (next) setChallenge(null);
      await clearProtectedQueries(client);
      signal.throwIfAborted();
    }
    return profile;
  }
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => load(signal),
    retry: false,
    staleTime: 0,
  });

  async function refresh() {
    await client.cancelQueries({ queryKey: sessionKey });
    const result = await query.refetch();
    if (result.isError) throw result.error;
    return result.data ?? null;
  }

  async function invalidated() {
    abortPending();
    proofs.clear();
    setChallenge(null);
    setInvitation(null);
    setExpired(true);
    identity.current = null;
    if (import.meta.env.MODE === "android") {
      await (await import("../../platform/android/transport")).androidSession.invalidate();
    }
    await client.cancelQueries({ queryKey: sessionKey });
    client.setQueryData<Profile | null>(sessionKey, null);
    await clearProtectedQueries(client);
  }

  async function exclusive<T>(action: (signal: AbortSignal) => Promise<T>) {
    if (pending.current)
      throw new DOMException("Another account action is in progress", "AbortError");
    const controller = new AbortController();
    pending.current = controller;
    try {
      return await action(controller.signal);
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  async function sessionMutation<T>(action: (proof: string, signal: AbortSignal) => Promise<T>) {
    try {
      return await exclusive(async (signal) => {
        const proof = await proofs.get("session", signal);
        const result = await action(proof, signal);
        signal.throwIfAborted();
        return result;
      });
    } catch (error) {
      if (statusIs(error, 403)) proofs.clear();
      if (statusIs(error, 401)) await invalidated();
      throw error;
    }
  }

  async function requestCode(email: string) {
    try {
      await exclusive(async (signal) => {
        const proof = await proofs.get("preauth", signal);
        const receipt = await requestOtp(email, proof, signal);
        signal.throwIfAborted();
        setChallenge({ email, id: receipt.challengeId, issuedAt: Date.now() });
      });
    } catch (error) {
      if (statusIs(error, 403)) proofs.clear();
      throw error;
    }
  }

  async function verifyCode(code: string) {
    if (!challenge) return;
    try {
      await exclusive(async (signal) => {
        const proof = await proofs.get("preauth", signal);
        await verifyOtp(challenge.email, challenge.id, code, proof, signal);
      });
    } catch (error) {
      if (statusIs(error, 403)) proofs.clear();
      if (!(error instanceof TransportError) && !statusIs(error, 503)) throw error;
      if (await refresh()) return;
      throw error;
    }
    proofs.clear();
    if (!(await refresh())) throw new TransportError("invalid-response");
  }

  async function logout() {
    setLogoutUnconfirmed(false);
    try {
      await sessionMutation(logoutRequest);
    } catch (error) {
      if (statusIs(error, 401)) return;
      if (import.meta.env.MODE === "android") {
        setLogoutUnconfirmed(true);
        throw error;
      }
      if (!(error instanceof TransportError) && !statusIs(error, 503)) throw error;
      setLogoutUnconfirmed(true);
      if (await refresh()) {
        setLogoutUnconfirmed(false);
        throw error;
      }
    }
    await invalidated();
    setLogoutUnconfirmed(false);
    setExpired(false);
  }

  async function localLogout() {
    await invalidated();
    setLogoutUnconfirmed(false);
    setExpired(false);
  }

  const state: AuthState = query.isError
    ? { status: "unavailable", error: query.error, logoutUnconfirmed }
    : query.data === undefined
      ? { status: "initializing" }
      : query.data
        ? { status: "authenticated", profile: query.data }
        : { status: "unauthenticated", expired };

  return (
    <AuthContext.Provider
      value={{
        state,
        challenge,
        invitation,
        setInvitation,
        clearChallenge: () => setChallenge(null),
        refresh,
        requestCode,
        verifyCode,
        logout,
        localLogout: import.meta.env.MODE === "android" ? localLogout : undefined,
        sessionMutation,
        invalidated,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
