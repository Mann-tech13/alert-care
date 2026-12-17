import { createContext, useContext } from "react";
import type { Profile } from "../auth/api";
import type { Workspace, FamilyRole } from "./api";

export const WorkspaceContext = createContext<{
  workspace: Workspace;
  role: FamilyRole;
  profile: Profile;
  key: readonly unknown[];
  href: (part?: string) => string;
} | null>(null);
export function useWorkspace() {
  const result = useContext(WorkspaceContext);
  if (!result) throw Error("Workspace context is required.");
  return result;
}
