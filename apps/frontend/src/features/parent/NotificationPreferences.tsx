import { useState } from "react";
import { Link } from "react-router-dom";
import { keys } from "../../app/query";
import { Button } from "../../components/ui/actions";
import { Switch } from "../../components/ui/forms";
import { Card, PageHeader } from "../../components/ui/display";
import { Alert, Skeleton } from "../../components/feedback/states";
import { useAuth } from "../auth/context";
import { useFamilyQuery, useFamilyWrite } from "../families/hooks";
import { ReadError, WriteError } from "../families/ui";
import { careApi } from "../admin/api";
import type { Preferences } from "../admin/api";
import { nativeBuild } from "../../platform/mode";

export function NotificationPreferences() {
  const { state } = useAuth();
  if (state.status !== "authenticated") return null;
  return <PreferenceForm key={state.profile.user.id} userId={state.profile.user.id} />;
}
function PreferenceForm({ userId }: { userId: string }) {
  const query = useFamilyQuery(
    [...keys.user(userId), "notification-preferences"],
    careApi.preferences,
  );
  const write = useFamilyWrite();
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [saved, setSaved] = useState(false);
  const value = draft ?? query.data;
  return (
    <div className="stack">
      <Link to="/settings">Back to account settings</Link>
      <PageHeader
        title="Notification preferences"
        description={
          nativeBuild
            ? "These preferences select a reminder channel. Android system settings can override sound and vibration."
            : "CareCircle saves these account preferences for Android. Web reminders appear in CareCircle."
        }
      />
      {query.isPending && <Skeleton label="Loading notification preferences" />}
      {query.isError && <ReadError error={query.error} retry={() => void query.refetch()} />}
      <WriteError error={write.error} />
      {saved && <Alert title="Notification preferences saved" tone="success" />}
      {query.isSuccess && value && (
        <Card>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!draft) return;
              void write.run((proof) => careApi.savePreferences(draft, proof), {
                reconcile: async () => {
                  const latest = await careApi.preferences();
                  return latest.soundEnabled === draft.soundEnabled &&
                    latest.vibrationEnabled === draft.vibrationEnabled
                    ? latest
                    : undefined;
                },
                after: async () => {
                  await query.refetch();
                  setDraft(null);
                  setSaved(true);
                },
              });
            }}
          >
            <Switch
              label="Sound"
              checked={value.soundEnabled}
              disabled={write.busy}
              onChange={(event) => {
                setSaved(false);
                setDraft({ ...value, soundEnabled: event.target.checked });
              }}
            />
            <Switch
              label="Vibration"
              checked={value.vibrationEnabled}
              disabled={write.busy}
              onChange={(event) => {
                setSaved(false);
                setDraft({ ...value, vibrationEnabled: event.target.checked });
              }}
            />
            <Button type="submit" loading={write.busy} disabled={!draft || saved}>
              Save preferences
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
