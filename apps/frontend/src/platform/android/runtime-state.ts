import { createContext, useContext } from "react";

export type DeviceState = {
  configured: boolean;
  permission: "GRANTED" | "DENIED" | "NOT_REQUESTED";
  settingsRequired: boolean;
  deactivated: boolean;
  tokenAvailable: boolean;
};
export const DeviceContext = createContext<{
  state: DeviceState | null;
  currentId: string | null;
  unavailable: boolean;
  reconcile: () => Promise<void>;
}>({ state: null, currentId: null, unavailable: false, reconcile: async () => undefined });
export function useAndroidDevice() {
  return useContext(DeviceContext);
}
