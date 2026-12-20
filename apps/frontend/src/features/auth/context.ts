import { createContext, useContext } from "react";
import type { Profile } from "./api";

export type Challenge = { email: string; id: string; issuedAt: number };
export type AuthState =
  | { status: "initializing" }
  | { status: "unavailable"; error: unknown; logoutUnconfirmed: boolean }
  | { status: "unauthenticated"; expired: boolean }
  | { status: "authenticated"; profile: Profile };

export type AuthActions = {
  state: AuthState;
  challenge: Challenge | null;
  invitation: string | null;
  setInvitation: (token: string | null) => void;
  clearChallenge: () => void;
  refresh: () => Promise<Profile | null>;
  requestCode: (email: string) => Promise<void>;
  verifyCode: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  localLogout?: () => Promise<void>;
  sessionMutation: <T>(action: (proof: string, signal: AbortSignal) => Promise<T>) => Promise<T>;
  invalidated: () => Promise<void>;
};
export const AuthContext = createContext<AuthActions | null>(null);
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw Error("Authentication requires AuthProvider.");
  return context;
}
