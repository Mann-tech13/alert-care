import { Capacitor, registerPlugin } from "@capacitor/core";
import type { PluginListenerHandle } from "@capacitor/core";

type Bridge = {
  request(options: {
    path: string;
    method: string;
    body?: string;
    accessToken?: string;
    idempotencyKey?: string;
  }): Promise<{ status: number; body: string; requestId?: string; retryAfter?: string }>;
  loadSession(): Promise<{ record?: string }>;
  replaceSession(options: { record: string }): Promise<void>;
  clearSession(): Promise<void>;
  notificationsState(options: { includeToken: boolean }): Promise<{
    installationKey: string;
    permission: "GRANTED" | "DENIED" | "NOT_REQUESTED";
    settingsRequired: boolean;
    configured: boolean;
    token?: string;
    deactivated: boolean;
    registeredId?: string;
    registeredUser?: string;
  }>;
  rememberRegistration(options: { id: string; userId: string }): Promise<void>;
  requestNotifications(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  clearNotifications(): Promise<void>;
  deactivateRegistration(options: { deactivated: boolean }): Promise<void>;
  takeNotification(): Promise<{ alertId?: string }>;
  addListener(
    event: "foreground" | "pushChanged" | "notificationTap",
    listener: () => void,
  ): Promise<PluginListenerHandle>;
};
export const bridge = registerPlugin<Bridge>("CareCircleNative");
export function assertNative() {
  if (Capacitor.getPlatform() !== "android" || !Capacitor.isNativePlatform())
    throw Error("Android runtime required.");
}
