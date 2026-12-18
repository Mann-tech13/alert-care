import { useLayoutEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useParams } from "react-router-dom";
import { keys } from "../../app/query";
import { Card, PageHeader } from "../../components/ui/display";
import { Skeleton } from "../../components/feedback/states";
import { useAuth } from "../auth/context";
import { familyApi } from "../families/api";
import { useWorkspace } from "../families/context";
import { useFamilyQuery } from "../families/hooks";
import { ReadError, Section } from "../families/ui";
import { careApi } from "../admin/api";
import { authorized, CareContext, useCare } from "../admin/context";
import { DoseCard } from "../admin/AdminDashboard";
import { Doses } from "../admin/Monitoring";
import { DoseResponse } from "./DoseResponse";
import { responseHint } from "./response-window";
import "./parent.css";

export function ParentAlias() {
  const { state } = useAuth();
  const { area = "today", doseId } = useParams();
  if (state.status !== "authenticated") return null;
  const { activeParentId, memberships } = state.profile;
  return activeParentId ? (
    <ResolveProfile
      parentId={activeParentId}
      workspaces={memberships
        .filter((row) => row.roles.includes("PARENT"))
        .map((row) => row.workspaceId)}
      suffix={
        doseId
          ? "/history/" + doseId
          : area === "history"
            ? "/history"
            : area === "profile"
              ? "/my-parent"
              : "/today"
      }
    />
  ) : (
    <Unavailable />
  );
}

function ResolveProfile({
  parentId,
  workspaces,
  suffix,
}: {
  parentId: string;
  workspaces: string[];
  suffix: string;
}) {
  const auth = useAuth();
  const read = useFamilyQuery(
    [
      ...keys.user(auth.state.status === "authenticated" ? auth.state.profile.user.id : ""),
      "parent-entry",
      parentId,
    ],
    (signal) => authorized(() => familyApi.parent(parentId, signal)),
  );
  if (read.isPending) return <Skeleton label="Finding your Parent profile" />;
  if (read.isError) return <ReadError error={read.error} retry={() => void read.refetch()} />;
  if (
    !read.data ||
    !workspaces.includes(read.data.workspaceId) ||
    auth.state.status !== "authenticated" ||
    read.data.userId !== auth.state.profile.user.id
  )
    return <Unavailable />;
  return <Navigate replace to={"/workspaces/" + read.data.workspaceId + suffix + "?role=PARENT"} />;
}

export function ParentLayout() {
  const { profile, role, workspace } = useWorkspace();
  if (role !== "PARENT" || !profile.activeParentId) return <Unavailable />;
  return (
    <OwnParent
      key={profile.activeParentId}
      parentId={profile.activeParentId}
      userId={profile.user.id}
      workspaceId={workspace.id}
    />
  );
}
function Unavailable() {
  return (
    <PageHeader
      title="Parent profile unavailable"
      description="An active Parent membership in this family is required."
    />
  );
}
function OwnParent({
  parentId,
  userId,
  workspaceId,
}: {
  parentId: string;
  userId: string;
  workspaceId: string;
}) {
  const { href } = useWorkspace();
  const client = useQueryClient();
  const key = [...keys.workspace(userId, workspaceId), "role", "PARENT", "own-care", parentId];
  const read = useFamilyQuery([...key, "access"], (signal) =>
    authorized(async () => {
      const parent = await familyApi.parent(parentId, signal);
      return parent.userId === userId && parent.workspaceId === workspaceId
        ? { ...parent, canManageMedications: false }
        : null;
    }),
  );
  const denied = read.isSuccess && !read.data;
  useLayoutEffect(() => {
    if (!denied) return;
    const filter = {
      queryKey: [...keys.workspace(userId, workspaceId), "role", "PARENT", "own-care", parentId],
      predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey.at(-1) !== "access",
    };
    void client.cancelQueries(filter);
    client.removeQueries(filter);
  }, [client, denied, parentId, userId, workspaceId]);
  if (read.isPending) return <Skeleton label="Loading your Parent profile" />;
  if (!read.data)
    return read.isError ? (
      <ReadError error={read.error} retry={() => void read.refetch()} />
    ) : (
      <Unavailable />
    );
  return (
    <CareContext.Provider
      value={{
        parent: read.data,
        key,
        href: (path = "") => href(path.replace(/^\/doses(?=\/|$)/, "/history")),
      }}
    >
      <div className="stack parent-care">
        {read.isError && <p role="status">CareCircle could not refresh your Parent profile.</p>}
        <Outlet />
      </div>
    </CareContext.Provider>
  );
}
export function ParentToday() {
  const { parent, key, href } = useCare();
  const read = useFamilyQuery([...key, "dashboard"], (signal) =>
    authorized(() => careApi.dashboard(parent.id, signal)),
  );
  if (read.isPending) return <Skeleton label="Loading today’s medications" />;
  if (read.isError) return <ReadError error={read.error} retry={() => void read.refetch()} />;
  if (!read.data) return <Unavailable />;
  const { date, timezone, doses, upcomingDoses } = read.data;
  const today = new Set(doses.map((dose) => dose.id));
  const due = doses.filter((dose) => dose.status === "DUE");
  const earlier = doses.filter((dose) => dose.status !== "SCHEDULED" && dose.status !== "DUE");
  const upcoming = [
    ...doses.filter((dose) => dose.status === "SCHEDULED"),
    ...upcomingDoses.filter((dose) => !today.has(dose.id)),
  ];
  return (
    <>
      <PageHeader
        title="Today"
        description={date + " · " + timezone}
        actions={<Link to={href("/history")}>Medication history</Link>}
      />
      <Section title="Due now">
        {!due.length && <p>No doses are currently due.</p>}
        {due.map((dose) => (
          <DoseCard key={dose.id} dose={dose} review />
        ))}
      </Section>
      {earlier.length > 0 && (
        <Section title="Earlier doses today">
          {earlier.map((dose) => (
            <DoseCard key={dose.id} dose={dose} />
          ))}
        </Section>
      )}
      <Section title="Upcoming medications">
        {!upcoming.length && <p>No later medications are currently scheduled.</p>}
        {upcoming.map((dose) => (
          <DoseCard key={dose.id} dose={dose} />
        ))}
      </Section>
    </>
  );
}

export function ParentHistory() {
  return <Doses parentHistory />;
}

export function ParentDose() {
  const { doseId = "" } = useParams();
  const { parent, key, href } = useCare();
  const read = useFamilyQuery([...key, "dose", doseId], (signal) =>
    authorized(async () => {
      const dose = await careApi.dose(doseId, signal);
      return dose.parentId === parent.id && dose.workspaceId === parent.workspaceId ? dose : null;
    }),
  );
  if (read.isPending) return <Skeleton label="Loading dose" />;
  if (!read.data)
    return read.isError ? (
      <ReadError error={read.error} retry={() => void read.refetch()} />
    ) : (
      <PageHeader title="Dose unavailable" />
    );
  const dose = read.data;
  const modes = {
    GENTLE: "Gentle reminder",
    CONFIRMATION_REQUESTED: "Confirmation requested",
    FAMILY_FOLLOWUP: "Family follow-up",
  };
  return (
    <>
      <Link to={href("/history")}>Back to history</Link>
      <PageHeader title={dose.medicationSnapshot.name} />
      <DoseCard dose={dose} />
      {dose.policySnapshot && (
        <p>
          {modes[dose.policySnapshot.mode]}
          {dose.responseRequested
            ? " · " + dose.policySnapshot.graceMinutes + " minute confirmation window"
            : ""}
        </p>
      )}
      <DoseResponse
        dose={dose}
        refresh={async () => {
          const result = await read.refetch();
          if (result.isError) throw result.error;
          return result.data ?? null;
        }}
        readUnavailable={read.isError}
      />
      {!responseHint(dose) && (
        <p>
          {dose.status === "SCHEDULED"
            ? "You can respond when this dose is due."
            : dose.status === "CANCELLED"
              ? "This dose was cancelled."
              : "This dose is read-only outside its seven-day response window."}
        </p>
      )}
      <Card className="stack">
        <h2>Response history</h2>
        {dose.events.length === 0 && <p>No responses recorded.</p>}
        {dose.events.map((event) => (
          <p key={event.id}>
            {event.action === "TAKEN" ? "Reported Taken" : "Reported Skipped"} ·{" "}
            {new Intl.DateTimeFormat(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: dose.timezone,
            }).format(new Date(event.occurredAt))}{" "}
            · {dose.timezone}
          </p>
        ))}
      </Card>
    </>
  );
}

export function ParentProfile() {
  const { parent, href } = useCare();
  const { workspace } = useWorkspace();
  return (
    <>
      <PageHeader
        title="My Parent profile"
        description={parent.displayName ?? "Your CareCircle profile"}
      />
      <Card className="stack">
        <h2>{workspace.name}</h2>
        <p>Active Parent · {parent.timezone}</p>
        <Link className="button button-secondary" to={href("/parents/" + parent.id + "/access")}>
          Manage shared access
        </Link>
      </Card>
      <div className="stack">
        <Link className="button button-secondary" to="/settings">
          Edit account profile or sign out
        </Link>
        <Link className="button button-secondary" to="/settings/sessions">
          Active sessions
        </Link>
        <Link className="button button-secondary" to="/settings/notifications">
          Notification preferences
        </Link>
        <Link className="button button-secondary" to={href("/alerts")}>
          Notifications
        </Link>
      </div>
    </>
  );
}
