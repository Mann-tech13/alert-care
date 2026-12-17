import { Link, Navigate, Outlet, useLocation, useParams } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Mail, Users } from "lucide-react";
import { PublicLayout } from "../../components/layout/shells";
import { Button } from "../../components/ui/actions";
import { Badge, Card, PageHeader } from "../../components/ui/display";
import { ErrorState, Skeleton } from "../../components/feedback/states";
import { keys } from "../../app/query";
import { listWorkspaces, statusIs } from "./api";
import { useAuth } from "./context";
import { description } from "./errors";
import { safeReturnTo } from "./navigation";
import "./auth.css";

export function SessionGate({ protectedRoute = false }: { protectedRoute?: boolean }) {
  const auth = useAuth();
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);
  if (auth.state.status === "initializing")
    return (
      <PublicLayout>
        <PageHeader title="Checking your session" />
        <Skeleton label="Checking session" />
      </PublicLayout>
    );
  if (auth.state.status === "unavailable")
    return (
      <PublicLayout>
        <PageHeader title="Session verification unavailable" />
        <ErrorState
          title={
            auth.state.logoutUnconfirmed
              ? "Sign-out could not be confirmed"
              : "Could not check your session"
          }
          description={description(auth.state.error, "Try checking your session again.")}
          action={
            <Button
              loading={retrying}
              onClick={async () => {
                setRetrying(true);
                try {
                  await auth.refresh();
                } catch {
                  /* Recovery stays available. */
                } finally {
                  setRetrying(false);
                }
              }}
            >
              Retry session check
            </Button>
          }
        />
      </PublicLayout>
    );
  if (protectedRoute && auth.state.status === "unauthenticated")
    return <Navigate replace to="/sign-in" state={{ returnTo: safeReturnTo(location.pathname) }} />;
  return <Outlet />;
}

export function AccountLayout() {
  const location = useLocation();
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focus.current?.focus();
  }, [location.pathname]);
  return (
    <PublicLayout>
      <div className="auth-flow" ref={focus} tabIndex={-1}>
        <nav className="cluster account-links" aria-label="Account navigation">
          <Link className="button button-ghost" to="/onboarding/family">
            Family setup
          </Link>
          <Link className="button button-ghost" to="/settings">
            Account
          </Link>
        </nav>
        <Outlet />
      </div>
    </PublicLayout>
  );
}

const labels = { ADMIN: "Admin", PARENT: "Parent", CAREGIVER: "Caregiver" } as const;
export function Onboarding() {
  const auth = useAuth();
  if (auth.state.status !== "authenticated") return null;
  return <WorkspaceChoices userId={auth.state.profile.user.id} />;
}

function WorkspaceChoices({ userId }: { userId: string }) {
  const { invalidated } = useAuth();
  const query = useInfiniteQuery({
    queryKey: [...keys.user(userId), "workspaces"],
    queryFn: async ({ signal, pageParam }) => {
      try {
        return await listWorkspaces(pageParam, signal);
      } catch (error) {
        if (statusIs(error, 401)) void invalidated();
        throw error;
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) =>
      page.page.hasMore ? (page.page.nextCursor ?? undefined) : undefined,
  });
  const memberships = query.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <>
      <PageHeader
        title="Let's get your family connected"
        description="Create a family space, join through an invitation, or open a workspace you already belong to."
      />
      {query.isPending ? (
        <Skeleton label="Loading family workspaces" />
      ) : query.isError ? (
        <ErrorState
          title="Family memberships unavailable"
          description={description(query.error, "CareCircle could not load your memberships.")}
          action={
            <Button
              variant="secondary"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Retry
            </Button>
          }
        />
      ) : (
        <section className="stack" aria-label="Your family workspaces">
          <h2>
            {memberships.length === 0
              ? "Choose how to get started"
              : memberships.length === 1 && !query.hasNextPage
                ? "Your family workspace"
                : "Your family workspaces"}
          </h2>
          {memberships.map((workspace) => (
            <Card key={workspace.id} className="onboarding-card">
              <span className="summary-icon">
                <Check size={21} aria-hidden="true" />
              </span>
              <div className="stack">
                <h3>{workspace.name}</h3>
                <div className="cluster">
                  {workspace.roles.map((role) => (
                    <Badge key={role} tone="info">
                      {labels[role]}
                    </Badge>
                  ))}
                </div>
                <Link className="button button-secondary" to={"/workspaces/" + workspace.id}>
                  Continue <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </div>
            </Card>
          ))}
          {query.hasNextPage && (
            <Button
              variant="secondary"
              loading={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              More workspaces
            </Button>
          )}
        </section>
      )}
      <div className="stack">
        <Link className="onboarding-option" to="/onboarding/family/create">
          <Users aria-hidden="true" />
          <span>
            <strong>Create a family space</strong>
            <small>Start a workspace for your family.</small>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
        <Link className="onboarding-option" to="/onboarding/family/join">
          <Mail aria-hidden="true" />
          <span>
            <strong>Join an existing family</strong>
            <small>Continue with a family invitation.</small>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}

export function PendingEntry({ kind }: { kind: "create" | "join" | "workspace" | "area" }) {
  const auth = useAuth();
  const location = useLocation();
  const { workspaceId, area } = useParams();
  if (location.search || location.hash) return <Navigate replace to={location.pathname} />;
  if (auth.state.status !== "authenticated") return null;
  const membership = auth.state.profile.memberships.find(
    (member) => member.workspaceId === workspaceId,
  );
  const role = area === "admin" ? "ADMIN" : area === "caregiver" ? "CAREGIVER" : null;
  if (
    (workspaceId && !membership) ||
    (role && !membership?.roles.includes(role)) ||
    (location.pathname === "/parent/today" && !auth.state.profile.activeParentId)
  )
    return (
      <>
        <PageHeader
          title="Access unavailable"
          description="This area is outside your current family membership or role."
        />
        <Link className="button button-secondary" to="/onboarding/family">
          Back to family setup
        </Link>
      </>
    );
  const content = {
    create: ["Create a family space", "Family creation opens in Step 6.3."],
    join: [
      "Join an existing family",
      "Invitation acceptance opens in Step 6.3. Keep the original email link to continue when it is available.",
    ],
    workspace: [
      "Family workspace",
      "Your membership is active. Workspace features open in a later step.",
    ],
    area: ["CareCircle workspace", "This area opens when its feature is available."],
  }[kind];
  return (
    <>
      <PageHeader title={content[0]} description={content[1]} />
      {membership && (
        <div className="cluster">
          {membership.roles.map((item) => (
            <Badge key={item} tone="info">
              {labels[item]}
            </Badge>
          ))}
        </div>
      )}
      <Link className="button button-secondary" to="/onboarding/family">
        Back to family setup
      </Link>
    </>
  );
}
