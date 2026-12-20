import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { keys } from "../../app/query";
import { Badge, Card, PageHeader } from "../../components/ui/display";
import { Input } from "../../components/ui/forms";
import { Button } from "../../components/ui/actions";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { Alert, EmptyState, ErrorState, Skeleton, Toast } from "../../components/feedback/states";
import { listSessions, nameSchema, revokeSession, statusIs, updateName } from "./api";
import type { Profile, Session } from "./api";
import { useAuth } from "./context";
import { AuthFeedback } from "./feedback";
import { description } from "./errors";
import { nativeBuild } from "../../platform/mode";
import { LocalSignOut } from "./LocalSignOut";

export function AccountSettings() {
  const { state } = useAuth();
  if (state.status !== "authenticated") return null;
  return <ProfileForm key={state.profile.user.id} profile={state.profile} />;
}

function ProfileForm({ profile }: { profile: Profile }) {
  const auth = useAuth();
  const { user } = profile;
  const form = useForm<{ displayName: string }>({
    defaultValues: { displayName: user.displayName ?? "" },
  });
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const active = useRef(false);
  async function save(value: string) {
    if (active.current) return;
    const parsed = nameSchema.safeParse(value);
    if (!parsed.success) {
      form.setError(
        "displayName",
        { message: parsed.error.issues[0].message },
        { shouldFocus: true },
      );
      return;
    }
    active.current = true;
    setError(null);
    setNotice("");
    try {
      const result = await auth.sessionMutation((proof, signal) =>
        updateName(parsed.data || null, proof, signal),
      );
      form.reset({ displayName: result.data.user.displayName ?? "" });
      setNotice("Display name saved.");
      void auth.refresh().catch(() => undefined);
    } catch (error) {
      setError(error);
    } finally {
      active.current = false;
    }
  }
  async function signOut() {
    if (active.current) return;
    active.current = true;
    setSigningOut(true);
    setConfirm(false);
    setError(null);
    setNotice("");
    try {
      await auth.logout();
    } catch (error) {
      setError(new SignOutUnconfirmed(error));
    } finally {
      active.current = false;
      setSigningOut(false);
    }
  }
  return (
    <>
      <PageHeader title="Account settings" description="Manage your profile and active sessions." />
      {error instanceof SignOutUnconfirmed ? (
        <Alert title="Sign-out could not be confirmed" tone="error">
          {description(error.cause, "Try signing out again.")}
          {nativeBuild && <LocalSignOut />}
        </Alert>
      ) : (
        error !== null && (
          <AuthFeedback error={error} fallback="CareCircle could not save your profile." />
        )
      )}
      <Card>
        <form
          className="stack"
          noValidate
          onSubmit={form.handleSubmit((values) => save(values.displayName))}
        >
          <Input label="Verified email" readOnly value={user.email} type="email" />
          <Input
            label="Display name"
            autoComplete="name"
            error={form.formState.errors.displayName?.message}
            {...form.register("displayName")}
          />
          <Button type="submit" loading={form.formState.isSubmitting} disabled={signingOut}>
            Save display name
          </Button>
        </form>
      </Card>
      <Link className="button button-secondary" to="/settings/sessions">
        View active sessions
      </Link>
      <Link className="button button-secondary" to="/settings/notifications">
        Notification preferences
      </Link>
      {nativeBuild && (
        <Link className="button button-secondary" to="/settings/devices">
          Android notifications and devices
        </Link>
      )}
      <Button
        variant="danger"
        loading={signingOut}
        disabled={form.formState.isSubmitting}
        onClick={() => setConfirm(true)}
      >
        Sign out
      </Button>
      <ConfirmationDialog
        open={confirm}
        title="Sign out of this device?"
        description="You will need a new email code to sign in again."
        confirmLabel="Sign out"
        onClose={() => setConfirm(false)}
        onConfirm={() => void signOut()}
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice("")} />}
    </>
  );
}
class SignOutUnconfirmed extends Error {
  constructor(cause: unknown) {
    super("Sign-out could not be confirmed", { cause });
  }
}

export function SessionsPage() {
  const { state } = useAuth();
  if (state.status !== "authenticated") return null;
  return <SessionList key={state.profile.user.id} userId={state.profile.user.id} />;
}

function SessionList({ userId }: { userId: string }) {
  const auth = useAuth();
  const client = useQueryClient();
  const queryKey = [...keys.user(userId), "sessions"];
  const [selected, setSelected] = useState<Session | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const active = useRef(false);
  const query = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await listSessions(pageParam, signal);
      } catch (error) {
        if (statusIs(error, 401)) void auth.invalidated();
        throw error;
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) =>
      page.page.hasMore ? (page.page.nextCursor ?? undefined) : undefined,
  });
  async function revoke() {
    if (!selected || selected.current || active.current) return;
    const id = selected.id;
    active.current = true;
    setRevoking(true);
    setSelected(null);
    setError(null);
    try {
      await auth.sessionMutation((proof, signal) => revokeSession(id, proof, signal));
      await client.resetQueries({ queryKey });
      setNotice("Session revoked.");
    } catch (error) {
      setError(error);
    } finally {
      active.current = false;
      setRevoking(false);
    }
  }
  const sessions = query.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <>
      <PageHeader
        title="Active sessions"
        description="Review where you are signed in and revoke sessions you no longer use."
      />
      {error !== null && (
        <AuthFeedback error={error} fallback="The session could not be revoked." />
      )}
      {query.isPending ? (
        <Skeleton label="Loading active sessions" />
      ) : query.isError ? (
        <ErrorState
          title="Sessions unavailable"
          description={description(query.error, "Try loading your sessions again.")}
          action={
            <Button loading={query.isFetching} onClick={() => void query.refetch()}>
              Retry
            </Button>
          }
        />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No active sessions"
          description="Your active sessions will appear here."
        />
      ) : (
        <div className="stack">
          {sessions.map((session) => (
            <Card key={session.id} className="stack">
              <div className="cluster">
                <h3>{session.platform === "WEB" ? "Web session" : "Android session"}</h3>
                {session.current && <Badge tone="info">Current session</Badge>}
              </div>
              <p>
                Signed in {formatDate(session.createdAt)}. Expires {formatDate(session.expiresAt)}.
              </p>
              {session.current ? (
                <Link className="button button-secondary" to="/settings">
                  Go to sign out
                </Link>
              ) : (
                <Button
                  variant="secondary"
                  disabled={revoking}
                  onClick={() => setSelected(session)}
                >
                  Revoke session
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
      {query.hasNextPage && !query.isError && (
        <Button loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          More sessions
        </Button>
      )}
      <ConfirmationDialog
        open={selected !== null}
        title="Revoke this session?"
        description="CareCircle will sign out this session."
        confirmLabel="Revoke session"
        onClose={() => setSelected(null)}
        onConfirm={() => void revoke()}
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice("")} />}
    </>
  );
}
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "an unknown date" : dateFormat.format(date);
}
