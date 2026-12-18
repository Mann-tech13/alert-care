import { useLayoutEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useParams } from "react-router-dom";
import { Card, PageHeader, Badge } from "../../components/ui/display";
import { Select } from "../../components/ui/forms";
import { Skeleton } from "../../components/feedback/states";
import { familyApi } from "../families/api";
import { useWorkspace } from "../families/context";
import { useFamilyList, useFamilyQuery } from "../families/hooks";
import { More, ReadError, Section } from "../families/ui";
import { FamilyHome } from "../families/FamilyPages";
import { PendingFamilyArea } from "../families/WorkspaceLayout";
import { careApi } from "./api";
import type { Dose } from "./api";
import { authorized, CareContext, useCare } from "./context";
import "./care.css";

export function CareWorkspaceHome() {
  const { role } = useWorkspace();
  return role !== "PARENT" ? <AdminDashboard /> : <FamilyHome />;
}

export function AdminDashboard() {
  const { workspace, key, role, href } = useWorkspace();
  const summary = useFamilyQuery(
    [...key, "dashboard"],
    (signal) => careApi.workspaceDashboard(workspace.id, signal),
    role !== "PARENT",
  );
  if (role === "PARENT") return <PageHeader title="Care overview unavailable" />;
  return (
    <div className="stack">
      <PageHeader title={workspace.name} description="Today’s care overview" />
      <ParentPicker />
      {summary.isFetching && <Skeleton label="Loading family dashboard" />}
      {summary.isError && <ReadError error={summary.error} retry={() => void summary.refetch()} />}
      {!summary.isFetching && summary.isSuccess && (
        <>
          {summary.data.parents.length === 0 && (
            <p>No Parent dashboards are available. Select a Parent to check your access.</p>
          )}
          {summary.data.parents.map((parent) => (
            <Card className="stack" key={parent.parentId}>
              <Link to={href("/parents/" + parent.parentId + "/care")}>Open Parent dashboard</Link>
              <p>
                {parent.date} · {parent.timezone}
              </p>
              <Counts counts={parent.counts} />
            </Card>
          ))}
        </>
      )}
      <div className="cluster">
        <Link className="button button-secondary" to={href("/schedules")}>
          Family schedule
        </Link>
        <Link className="button button-secondary" to={href("/alerts")}>
          Notifications
        </Link>
      </div>
    </div>
  );
}

function ParentPicker({ active = "" }: { active?: string }) {
  const { key, workspace, href } = useWorkspace();
  const roster = useFamilyList([...key, "parents"], (cursor, signal) =>
    familyApi.parents(workspace.id, cursor, signal),
  );
  const navigate = useNavigate();
  return (
    <div className="stack">
      {roster.isPending && <Skeleton label="Loading Parent profiles" />}
      {roster.isError && <ReadError error={roster.error} retry={() => void roster.refetch()} />}
      {roster.isSuccess && (
        <Select
          label="Parent profile"
          value={active}
          onChange={(e) => {
            if (e.target.value) void navigate(href("/parents/" + e.target.value + "/care"));
          }}
        >
          <option value="">Select a Parent</option>
          {active && !roster.rows.some((parent) => parent.id === active) && (
            <option value={active}>Selected Parent</option>
          )}
          {roster.rows.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.displayName ?? "Family member " + parent.id.slice(0, 8)}
            </option>
          ))}
        </Select>
      )}
      <More
        shown={roster.hasNextPage}
        busy={roster.isFetchingNextPage}
        onClick={() => void roster.fetchNextPage()}
      />
    </div>
  );
}

export function CareLayout() {
  const { parentId = "" } = useParams();
  const { role } = useWorkspace();
  if (role === "PARENT") return <PageHeader title="Care overview unavailable" />;
  return <SelectedParent key={parentId} parentId={parentId} />;
}

function SelectedParent({ parentId }: { parentId: string }) {
  const { key, workspace, profile, href, role } = useWorkspace();
  const query = useFamilyQuery([...key, "care-access", parentId], (signal) =>
    authorized(async () => {
      const parent = await familyApi.parent(parentId, signal);
      return parent.workspaceId === workspace.id ? parent : null;
    }),
  );
  const childKey = [...key, "care", parentId];
  const client = useQueryClient();
  const stableScope = JSON.stringify(childKey);
  useLayoutEffect(
    () => () => {
      const filter = { queryKey: JSON.parse(stableScope) as unknown[] };
      void client.cancelQueries(filter);
      client.removeQueries(filter);
    },
    [client, stableScope],
  );
  const parent = query.isSuccess ? query.data : null;
  useLayoutEffect(() => {
    if (!query.isSuccess || query.data) return;
    const filter = { queryKey: JSON.parse(stableScope) as unknown[] };
    void client.cancelQueries(filter);
    client.removeQueries(filter);
  }, [client, stableScope, query.isSuccess, query.data]);
  const base = "/parents/" + parentId + "/care";
  return (
    <div className="stack">
      <ParentPicker active={parentId} />
      {query.isPending && <Skeleton label="Checking Parent permission" />}
      {query.isError && <ReadError error={query.error} retry={() => void query.refetch()} />}
      {query.isSuccess && !parent && (
        <Card className="stack">
          <PageHeader
            title="Parent access unavailable"
            description="Open the Parent profile to check access or request permission."
          />
          <Link to={href("/parents/" + parentId)}>Open Parent profile</Link>
        </Card>
      )}
      {parent && (
        <CareContext.Provider
          value={{
            parent: {
              ...parent,
              canManageMedications:
                role === "ADMIN" &&
                !query.isFetching &&
                parent.canManageMedications &&
                parent.userId !== profile.user.id,
            },
            key: childKey,
            href: (part = "") => href(base + part),
          }}
        >
          <nav aria-label="Parent care" className="cluster">
            <Link to={href(base)}>Overview</Link>
            <Link to={href(base + "/medications")}>Medications</Link>
            <Link to={href(base + "/doses")}>Doses</Link>
            <Link to={href(base + "/alerts")}>Parent alerts</Link>
          </nav>
          <Outlet />
        </CareContext.Provider>
      )}
    </div>
  );
}

const countLabels = {
  total: "Total scheduled",
  upcoming: "Upcoming",
  due: "Due",
  takenReported: "Reported Taken",
  skippedReported: "Reported Skipped",
  unconfirmed: "Unconfirmed",
  noResponseRequested: "No confirmation requested",
};
function Counts({ counts }: { counts: Record<keyof typeof countLabels, number> }) {
  return (
    <dl className="care-counts">
      {Object.entries(countLabels).map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{counts[key as keyof typeof counts]}</dd>
        </div>
      ))}
    </dl>
  );
}
const statusLabels = {
  SCHEDULED: "Scheduled",
  DUE: "Due",
  UNCONFIRMED: "Unconfirmed",
  TAKEN_REPORTED: "Reported Taken",
  SKIPPED_REPORTED: "Reported Skipped",
  CANCELLED: "Cancelled",
};
export function DoseCard({ dose, review = false }: { dose: Dose; review?: boolean }) {
  const { href } = useCare();
  const when = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: dose.timezone,
  }).format(new Date(dose.scheduledAtUtc));
  return (
    <Card className="stack">
      <h3>
        <Link to={href("/doses/" + dose.id)}>{dose.medicationSnapshot.name}</Link>
      </h3>
      <p>
        {when} · {dose.timezone}
      </p>
      <p>{dose.medicationSnapshot.doseInstructions}</p>
      <Badge tone="neutral">
        {dose.status === "UNCONFIRMED" && !dose.responseRequested
          ? "No confirmation requested"
          : statusLabels[dose.status]}
      </Badge>
      {review && (
        <Link className="button button-primary" to={href("/doses/" + dose.id)}>
          Review dose
        </Link>
      )}
    </Card>
  );
}

export function ParentDashboard() {
  const { parent, key, href } = useCare();
  const summary = useFamilyQuery([...key, "dashboard"], (signal) =>
    authorized(() => careApi.dashboard(parent.id, signal)),
  );
  return (
    <div className="stack">
      <PageHeader
        title={parent.displayName ?? "Parent overview"}
        description={
          parent.canManageMedications ? "Medication management access" : "Read-only care access"
        }
      />
      <div className="cluster">
        <Link className="button button-secondary" to={href("/medications")}>
          View medications
        </Link>
        {parent.canManageMedications && (
          <Link className="button button-primary" to={href("/medications/new")}>
            Add medication
          </Link>
        )}
      </div>
      {summary.isFetching && <Skeleton label="Loading Parent dashboard" />}
      {summary.isError && <ReadError error={summary.error} retry={() => void summary.refetch()} />}
      {summary.isSuccess &&
        !summary.isFetching &&
        (summary.data ? (
          <>
            <p>
              {summary.data.date} · {summary.data.timezone}
            </p>
            <Counts counts={summary.data.counts} />
            <Section title="Needs attention">
              {summary.data.needsAttention.length ? (
                summary.data.needsAttention.map((dose) => <DoseCard key={dose.id} dose={dose} />)
              ) : (
                <p>No exceptions recorded today.</p>
              )}
            </Section>
            <Section title="Upcoming doses">
              {summary.data.upcomingDoses.length ? (
                summary.data.upcomingDoses.map((dose) => <DoseCard key={dose.id} dose={dose} />)
              ) : (
                <p>No upcoming doses.</p>
              )}
            </Section>
          </>
        ) : (
          <p>Parent dashboard unavailable.</p>
        ))}
    </div>
  );
}

export function FamilySchedule() {
  const { role } = useWorkspace();
  return role !== "PARENT" ? <ScheduleList /> : <PendingFamilyArea />;
}
function ScheduleList() {
  const { workspace, key, href } = useWorkspace();
  const schedules = useFamilyList([...key, "schedules"], (cursor, signal) =>
    careApi.schedules(workspace.id, cursor, signal),
  );
  return (
    <div className="stack">
      <PageHeader title="Family schedule" />
      <ParentPicker />
      {schedules.isFetching && !schedules.isFetchingNextPage && (
        <Skeleton label="Loading schedules" />
      )}
      {schedules.isError && (
        <ReadError error={schedules.error} retry={() => void schedules.refetch()} />
      )}
      {schedules.isSuccess && !schedules.isFetching && schedules.rows.length === 0 && (
        <p>No schedules are available.</p>
      )}
      {(!schedules.isFetching || schedules.isFetchingNextPage) &&
        schedules.rows.map((s) => (
          <Card className="stack" key={s.id}>
            <h3>
              <Link to={href("/parents/" + s.parentId + "/care/schedules/" + s.id)}>
                {s.localTimes.join(", ")}
              </Link>
            </h3>
            <p>
              {s.timezone} · {s.status}
            </p>
            {s.requiresFollowupRecipients && <p>Select an approved follow-up recipient.</p>}
          </Card>
        ))}
      <More
        shown={schedules.hasNextPage}
        busy={schedules.isFetchingNextPage}
        onClick={() => void schedules.fetchNextPage()}
      />
    </div>
  );
}
