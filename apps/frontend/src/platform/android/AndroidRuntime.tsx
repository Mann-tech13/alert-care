import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { keys } from "../../app/query";
import { useAuth } from "../../features/auth/context";
import { bridge } from "./bridge";
import { alertId, deviceApi, notificationDestination, registeredDevice } from "./notifications";
import { DeviceContext } from "./runtime-state";
import type { DeviceState } from "./runtime-state";

export default function AndroidRuntime({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const actor = auth.state.status === "authenticated" ? auth.state.profile.user.id : null;
  const actions = useRef({ auth, navigate, client });
  const pendingTap = useRef<string | null>(null);
  const seen = useRef(new Set<string>());
  actions.current = { auth, navigate, client };
  const run = useRef<() => Promise<void>>(async () => undefined);
  const [state, setState] = useState<DeviceState | null>(null);
  const [registration, setRegistration] = useState<{ actor: string; id: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [displayedActor, setDisplayedActor] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const cancellations: (() => void)[] = [];
    async function listen(
      event: "foreground" | "pushChanged" | "notificationTap",
      callback: () => void,
    ) {
      const listener = await bridge.addListener(event, callback);
      if (active) cancellations.push(() => void listener.remove());
      else await listener.remove();
    }
    async function receive() {
      const id = alertId((await bridge.takeNotification()).alertId);
      if (!active || !id || seen.current.has(id)) return;
      pendingTap.current = id;
      await run.current();
      if (pendingTap.current === id) await run.current();
    }
    void Promise.all([
      listen("notificationTap", () => void receive().catch(() => undefined)),
      listen("pushChanged", () => void run.current()),
      listen("foreground", () => {
        void run.current();
      }),
    ])
      .then(receive)
      .catch(() => undefined);
    return () => {
      active = false;
      cancellations.forEach((stop) => stop());
    };
  }, []);

  useEffect(() => {
    if (!actor) return;
    const controller = new AbortController();
    const handled = seen.current;
    let registered = "";
    let work: Promise<void> | null = null;
    async function sync() {
      const scope = controller.signal;
      const { auth, navigate, client } = actions.current;
      try {
        const profile = await auth.refresh();
        scope.throwIfAborted();
        if (profile?.user.id !== actor) return;
        void client.invalidateQueries({ queryKey: keys.user(actor) });
        if (pendingTap.current) {
          const tap = pendingTap.current;
          pendingTap.current = null;
          if (handled.size >= 32) handled.clear();
          handled.add(tap);
          const destination = await notificationDestination(tap, profile, scope).catch(
            () => "/alerts",
          );
          scope.throwIfAborted();
          void navigate(destination);
        }
        const native = await bridge.notificationsState({ includeToken: true });
        scope.throwIfAborted();
        const { installationKey, permission, configured, settingsRequired, token } = native;
        let { deactivated } = native;
        if (!deactivated && native.registeredUser === actor && native.registeredId) {
          const registered = await registeredDevice(native.registeredId, scope);
          scope.throwIfAborted();
          if (!registered || registered.status !== "ACTIVE") {
            deactivated = true;
            await bridge.deactivateRegistration({ deactivated: true });
            scope.throwIfAborted();
          }
        }
        setDisplayedActor(actor);
        setState({
          configured,
          permission,
          settingsRequired,
          deactivated,
          tokenAvailable: Boolean(token),
        });
        const body = {
          installationKey,
          platform: "ANDROID",
          permissionStatus: permission,
          ...(token
            ? { fcmToken: token }
            : permission !== "GRANTED" || !configured
              ? { fcmToken: null }
              : {}),
        };
        const signature = JSON.stringify(body);
        if (!deactivated && signature !== registered) {
          const result = await auth.sessionMutation((_proof, signal) =>
            deviceApi.register(body, AbortSignal.any([signal, scope])),
          );
          scope.throwIfAborted();
          await bridge.rememberRegistration({ id: result.id, userId: actor });
          scope.throwIfAborted();
          registered = signature;
          setRegistration({ actor, id: result.id });
          await client.invalidateQueries({ queryKey: [...keys.user(actor), "android-devices"] });
        } else if (deactivated) {
          registered = "";
          setRegistration(null);
        }
        setUnavailable(false);
      } catch (error) {
        if (!scope.aborted && !(error instanceof DOMException && error.name === "AbortError"))
          setUnavailable(true);
      }
    }
    const reconcile = () =>
      (work ??= sync().finally(() => {
        work = null;
      }));
    run.current = reconcile;
    void reconcile();
    return () => {
      controller.abort();
      run.current = async () => undefined;
      pendingTap.current = null;
      handled.clear();
    };
  }, [actor]);

  return (
    <DeviceContext.Provider
      value={{
        state: actor && actor === displayedActor ? state : null,
        currentId: registration?.actor === actor ? registration.id : null,
        unavailable: Boolean(actor && unavailable),
        reconcile: () => run.current(),
      }}
    >
      {children}
    </DeviceContext.Provider>
  );
}
