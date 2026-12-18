import { createContext, useContext } from "react";
import type { Parent } from "../families/api";
import { ApiError } from "../../lib/api/client";

export const CareContext = createContext<{
  parent: Parent;
  key: readonly unknown[];
  href: (path?: string) => string;
} | null>(null);
export function useCare() {
  const value = useContext(CareContext);
  if (!value) throw Error("Parent care context is required.");
  return value;
}
export async function authorized<T>(read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
    throw error;
  }
}
