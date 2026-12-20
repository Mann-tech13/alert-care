import { useState } from "react";
import { Link } from "react-router-dom";
import { keys } from "../../app/query";
import { Button } from "../../components/ui/actions";
import { Card, PageHeader } from "../../components/ui/display";
import { Alert, Skeleton } from "../../components/feedback/states";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { useAuth } from "../../features/auth/context";
import { useFamilyList, useFamilyWrite } from "../../features/families/hooks";
import { More, ReadError, WriteError } from "../../features/families/ui";
import { bridge } from "./bridge";
import { deviceApi } from "./notifications";
import { useAndroidDevice } from "./runtime-state";

export function DeviceSettings() {
  const auth = useAuth();
  if (auth.state.status !== "authenticated") return null;
  return <Installations key={auth.state.profile.user.id} userId={auth.state.profile.user.id} />;
}

function Installations({ userId }: { userId: string }) {
  const native = useAndroidDevice();
  const query = useFamilyList([...keys.user(userId), "android-devices"], deviceApi.list);
  const write = useFamilyWrite();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [failure, setFailure] = useState(false);
  const state = native.state;
  async function action(run: () => Promise<void>) {
    setFailure(false);
    try {
      await run();
      await native.reconcile();
    } catch {
      setFailure(true);
    }
  }
  return (
    <div className="stack">
      <Link to="/settings">Back to account settings</Link>
      <PageHeader
        title="Android notifications and devices"
        description="Allow notifications so reminders can appear on this device. You can still use CareCircle without them."
      />
      {failure && <Alert tone="error" title="Android settings are unavailable" />}
      {native.unavailable && (
        <Alert tone="warning" title="Could not confirm this installation’s registration">
          <Button variant="secondary" onClick={() => void native.reconcile()}>
            Retry registration
          </Button>
        </Alert>
      )}
      {state ? (
        <Card className="stack">
          <h2>This device</h2>
          <p>
            System permission{" "}
            {state.permission === "GRANTED"
              ? "granted"
              : state.permission === "DENIED"
                ? "denied"
                : "not requested"}
            .
          </p>
          <p>
            {!state.configured
              ? "Firebase is unavailable in this build."
              : state.deactivated
                ? "This installation is deactivated."
                : state.tokenAvailable && native.currentId
                  ? "Registration confirmed."
                  : "Push registration is unavailable."}
          </p>
          {state.permission === "NOT_REQUESTED" && (
            <Button onClick={() => void action(() => bridge.requestNotifications())}>
              Allow notifications
            </Button>
          )}
          {state.permission !== "NOT_REQUESTED" && (
            <Button
              variant="secondary"
              onClick={() => void action(() => bridge.openNotificationSettings())}
            >
              Open system notification settings
            </Button>
          )}
          {state.deactivated && (
            <Button
              onClick={() =>
                void action(() => bridge.deactivateRegistration({ deactivated: false }))
              }
            >
              Enable this installation
            </Button>
          )}
          <Link to="/settings/notifications">Account sound and vibration preferences</Link>
        </Card>
      ) : (
        <Skeleton label="Checking this device" />
      )}
      <h2>Registered installations</h2>
      {query.isError && <ReadError error={query.error} retry={() => void query.refetch()} />}
      {query.isSuccess && !query.rows.length && <p>No registered installations.</p>}
      {query.rows.map((row, index) => (
        <Card className="stack" key={row.id}>
          <h3>
            {row.id === native.currentId
              ? "This installation"
              : "Android installation " + (index + 1)}
          </h3>
          <p>
            {row.status === "ACTIVE" ? "Active" : "Inactive"} · Last seen{" "}
            {new Date(row.lastSeenAt).toLocaleString()}
          </p>
          {row.status === "ACTIVE" && (
            <Button variant="secondary" disabled={write.busy} onClick={() => setConfirm(row.id)}>
              Deactivate installation
            </Button>
          )}
        </Card>
      ))}
      <More
        shown={query.hasNextPage}
        busy={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      />
      <WriteError error={write.error} />
      <ConfirmationDialog
        open={Boolean(confirm)}
        title="Deactivate this installation?"
        description="CareCircle will stop sending new push notifications to this installation."
        confirmLabel="Deactivate"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const id = confirm;
          setConfirm(null);
          if (!id) return;
          void write.run(({ signal }) => deviceApi.deactivate(id, signal), {
            after: async () => {
              if (id === native.currentId) {
                await bridge.deactivateRegistration({ deactivated: true });
                await native.reconcile();
              }
            },
          });
        }}
      />
    </div>
  );
}
