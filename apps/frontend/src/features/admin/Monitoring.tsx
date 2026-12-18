import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button } from "../../components/ui/actions";
import { Input, Select } from "../../components/ui/forms";
import { Card, PageHeader, Badge } from "../../components/ui/display";
import { Skeleton, Alert } from "../../components/feedback/states";
import { keys } from "../../app/query";
import { useAuth } from "../auth/context";
import { useFamilyList, useFamilyQuery, useFamilyWrite } from "../families/hooks";
import { useWorkspace } from "../families/context";
import type { FamilyRole } from "../families/api";
import { More, ReadError, WriteError } from "../families/ui";

import { careApi, doseStatus } from "./api";
import { authorized, useCare } from "./context";
import { DoseCard } from "./AdminDashboard";

const statusText = {
  SCHEDULED: "Scheduled",
  DUE: "Due",
  UNCONFIRMED: "Unconfirmed",
  TAKEN_REPORTED: "Reported Taken",
  SKIPPED_REPORTED: "Reported Skipped",
  CANCELLED: "Cancelled",
};
export function Doses({ parentHistory = false }: { parentHistory?: boolean }) {
  const { parent, key } = useCare();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const rangeInvalid = Boolean(from && to && from > to);
  const filters = { from, to, status };
  const results = useFamilyList(
    [...key, "doses", filters],
    (cursor, signal) => careApi.doses(parent.id, filters, cursor, signal),
    !rangeInvalid,
  );
  return (
    <div className="stack">
      <PageHeader
        title={parentHistory ? "Medication history" : "Dose monitoring"}
        description="Review scheduled doses and reported responses."
      />
      <div className="care-grid">
        <Input
          label="From date"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Input label="To date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <Select label="Dose status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All active and reported doses</option>
          {doseStatus.options.map((option) => (
            <option value={option} key={option}>
              {statusText[option]}
            </option>
          ))}
        </Select>
      </div>
      {rangeInvalid ? (
        <Alert tone="error" title="The end date must be on or after the start date" />
      ) : (
        <>
          {results.isPending && <Skeleton label="Loading doses" />}
          {results.isError && (
            <ReadError error={results.error} retry={() => void results.refetch()} />
          )}
          {results.isSuccess && !results.rows.length && <p>No doses match these filters.</p>}
          {results.rows.map((dose) => (
            <DoseCard key={dose.id} dose={dose} />
          ))}
          <More
            shown={results.hasNextPage}
            busy={results.isFetchingNextPage}
            onClick={() => void results.fetchNextPage()}
          />
        </>
      )}
    </div>
  );
}

export function DoseDetails() {
  const { doseId = "" } = useParams();
  const { parent, key, href } = useCare();
  const read = useFamilyQuery([...key, "dose", doseId], (signal) =>
    authorized(async () => {
      const dose = await careApi.dose(doseId, signal);
      return dose.parentId === parent.id && dose.workspaceId === parent.workspaceId ? dose : null;
    }),
  );
  if (read.isPending) return <Skeleton label="Loading dose details" />;
  if (read.isError) return <ReadError error={read.error} retry={() => void read.refetch()} />;
  const dose = read.data;
  if (!dose) return <PageHeader title="Dose unavailable" />;
  return (
    <div className="stack">
      <Link to={href("/doses")}>Back to dose monitoring</Link>
      <PageHeader title="Dose details" />
      <DoseCard dose={dose} />
      <Card className="stack">
        <h2>Instructions recorded for this dose</h2>
        <p>{dose.medicationSnapshot.doseInstructions}</p>
        {dose.medicationSnapshot.notes && <p>{dose.medicationSnapshot.notes}</p>}
      </Card>
      <div className="cluster">
        <Link to={href("/medications/" + dose.medicationSnapshot.id)}>Open medication</Link>
        <Link to={href("/schedules/" + dose.scheduleId)}>Open schedule</Link>
      </div>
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
    </div>
  );
}
const alertLabels = {
  PENDING: "Pending",
  PROCESSING: "Processing",
  RETRY_PENDING: "Retry pending",
  SENT: "Provider accepted",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};
const alertKinds = {
  INITIAL: "Initial reminder",
  REPEAT: "Repeat reminder",
  FAMILY_FOLLOWUP: "Family follow-up",
};
export function ParentAlerts() {
  const { parent, key, href } = useCare();
  const list = useFamilyList([...key, "alerts"], (cursor, signal) =>
    careApi.alerts(parent.id, cursor, signal),
  );
  return (
    <div className="stack">
      <PageHeader title="Parent alerts" />
      {list.isPending && <Skeleton label="Loading Parent alerts" />}
      {list.isError && <ReadError error={list.error} retry={() => void list.refetch()} />}
      {list.isSuccess && !list.rows.length && <p>No alerts are available.</p>}
      {list.rows.map((alert) => (
        <Card className="stack" key={alert.id}>
          <h2>{alertKinds[alert.kind]}</h2>
          <Badge tone="neutral">{alertLabels[alert.status]}</Badge>
          <p>Due {new Date(alert.dueAt).toLocaleString()} (local browser time)</p>
          {alert.attempts.length > 0 && <p>Recorded delivery attempts: {alert.attempts.length}</p>}
          <Link to={href("/doses/" + alert.subjectId)}>Open associated dose</Link>
        </Card>
      ))}
      <More
        shown={list.hasNextPage}
        busy={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
    </div>
  );
}

export function WorkspaceNotifications() {
  const { workspace, role } = useWorkspace();
  return <Notifications workspaceId={workspace.id} role={role} />;
}
export function Notifications({ workspaceId, role }: { workspaceId?: string; role?: FamilyRole }) {
  const auth = useAuth();
  if (auth.state.status !== "authenticated") return null;
  return <PersonalFeed userId={auth.state.profile.user.id} workspaceId={workspaceId} role={role} />;
}
function PersonalFeed({
  userId,
  workspaceId,
  role,
}: {
  userId: string;
  workspaceId?: string;
  role?: FamilyRole;
}) {
  const key = workspaceId
    ? [...keys.workspace(userId, workspaceId), "role", role]
    : keys.user(userId);
  const list = useFamilyList([...key, "personal-notifications"], async (cursor, signal) => {
    const result = await careApi.notifications(cursor, signal);
    return workspaceId
      ? { ...result, data: result.data.filter((row) => row.workspaceId === workspaceId) }
      : result;
  });
  const write = useFamilyWrite(workspaceId);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="stack">
      <PageHeader
        title="Notifications"
        description="Your in-app reminders and family follow-ups."
      />
      {list.isPending && <Skeleton label="Loading notifications" />}
      {list.isError && <ReadError error={list.error} retry={() => void list.refetch()} />}
      {list.isSuccess && !list.rows.length && <p>No notifications in the loaded results.</p>}
      <WriteError error={write.error} />
      {list.rows.map((alert) => (
        <Card className="stack" key={alert.id}>
          <h2>{alertKinds[alert.kind]}</h2>
          <div className="cluster">
            <Badge tone="neutral">{alertLabels[alert.status]}</Badge>
            <Badge tone={alert.readAt ? "neutral" : "info"}>
              {alert.readAt ? "Read" : "Unread"}
            </Badge>
          </div>
          <p>Due {new Date(alert.dueAt).toLocaleString()} (local browser time)</p>
          <div className="cluster">
            <Button
              variant="secondary"
              aria-expanded={open === alert.id}
              onClick={() => setOpen(open === alert.id ? null : alert.id)}
            >
              Details
            </Button>
            {!alert.readAt && (
              <Button
                variant="secondary"
                disabled={write.busy}
                onClick={() => void write.run((proof) => careApi.markRead(alert.id, proof))}
              >
                Mark as read
              </Button>
            )}
          </div>
          {open === alert.id && (
            <NotificationDose
              id={alert.subjectId}
              expectedWorkspace={alert.workspaceId}
              queryKey={[...key, "notification-dose", alert.id]}
              role={role}
            />
          )}
        </Card>
      ))}
      <More
        shown={list.hasNextPage}
        busy={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
    </div>
  );
}
function NotificationDose({
  id,
  expectedWorkspace,
  queryKey,
  role,
}: {
  id: string;
  expectedWorkspace: string;
  queryKey: readonly unknown[];
  role?: FamilyRole;
}) {
  const { state } = useAuth();
  const entry = useFamilyQuery(queryKey, (signal) =>
    authorized(async () => {
      const dose = await careApi.dose(id, signal);
      return dose.workspaceId === expectedWorkspace ? dose : null;
    }),
  );
  if (entry.isFetching) return <Skeleton label="Checking access to the linked dose" />;
  if (entry.isError) return <ReadError error={entry.error} retry={() => void entry.refetch()} />;
  if (!entry.data) return <p>The linked dose is unavailable to your account.</p>;
  const dose = entry.data;
  const own = state.status === "authenticated" && state.profile.activeParentId === dose.parentId;
  return (
    <div className="stack">
      <p>{dose.medicationSnapshot.name}</p>
      <Link
        to={
          "/workspaces/" +
          dose.workspaceId +
          (own
            ? "/history/" + dose.id + "?role=PARENT"
            : "/parents/" +
              dose.parentId +
              "/care/doses/" +
              dose.id +
              (role ? "?role=" + role : ""))
        }
      >
        Open dose details
      </Link>
    </div>
  );
}
