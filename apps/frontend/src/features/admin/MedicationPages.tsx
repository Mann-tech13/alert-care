import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";
import { Alert, Skeleton } from "../../components/feedback/states";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { Button } from "../../components/ui/actions";
import { Card, PageHeader, Badge } from "../../components/ui/display";
import { Input, Textarea, Select } from "../../components/ui/forms";
import { ApiError } from "../../lib/api/client";
import { isAmbiguous, useFamilyList, useFamilyQuery, useFamilyWrite } from "../families/hooks";
import { More, ReadError, WriteError } from "../families/ui";
import { careApi, medicationStatus } from "./api";
import type { Medication, Schedule, Lifecycle, ScheduleInput } from "./api";
import { authorized, useCare } from "./context";
import { ScheduleFields } from "./ScheduleFields";
import { scheduleDraft, scheduleInput, modeLabels } from "./schedule-model";

const labels = { ACTIVE: "Active", PAUSED: "Paused", ARCHIVED: "Archived", ENDED: "Ended" };
const medicationFields = z.object({
  name: z.string().trim().min(1, "Enter the medication name.").max(150),
  doseInstructions: z.string().trim().min(1, "Enter the dose instructions.").max(1000),
  notes: z.string().trim().max(1000),
});
type Fields = z.infer<typeof medicationFields>;
const blank: Fields = { name: "", doseInstructions: "", notes: "" };

export function MedicationList() {
  const { parent, key, href } = useCare();
  const [status, setStatus] = useState("");
  const list = useFamilyList([...key, "medications", status], (cursor, signal) =>
    careApi.medications(parent.id, status, cursor, signal),
  );
  return (
    <div className="stack">
      <PageHeader
        title="Medications"
        description={parent.displayName ?? "Selected Parent"}
        actions={
          parent.canManageMedications && (
            <Link className="button button-primary" to={href("/medications/new")}>
              Add medication
            </Link>
          )
        }
      />
      <Select label="Medication status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {medicationStatus.options.map((item) => (
          <option key={item} value={item}>
            {labels[item]}
          </option>
        ))}
      </Select>
      {list.isPending && <Skeleton label="Loading medications" />}
      {list.isError && <ReadError error={list.error} retry={() => void list.refetch()} />}
      {list.isSuccess && !list.rows.length && <p>No medications match this selection.</p>}
      {list.rows.map((item) => (
        <Card className="stack" key={item.id}>
          <h2>
            <Link to={href("/medications/" + item.id)}>{item.name}</Link>
          </h2>
          <p>{item.doseInstructions}</p>
          <Badge tone="neutral">{labels[item.status]}</Badge>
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

function useMedication(id: string) {
  const { key, parent } = useCare();
  return useFamilyQuery([...key, "medication", id], (signal) =>
    authorized(async () => {
      const item = await careApi.medication(id, signal);
      return item.parentId === parent.id && item.workspaceId === parent.workspaceId ? item : null;
    }),
  );
}
function useSchedule(id: string) {
  const { key, parent } = useCare();
  return useFamilyQuery([...key, "schedule", id], (signal) =>
    authorized(async () => {
      const item = await careApi.schedule(id, signal);
      return item.parentId === parent.id && item.workspaceId === parent.workspaceId ? item : null;
    }),
  );
}
function unavailable(title: string) {
  return <PageHeader title={title + " unavailable"} />;
}
export function MedicationDetail() {
  const { medicationId = "" } = useParams();
  const query = useMedication(medicationId);
  const { parent, href } = useCare();
  if (query.isPending) return <Skeleton label="Loading medication" />;
  if (query.isError) return <ReadError error={query.error} retry={() => void query.refetch()} />;
  const item = query.data;
  if (!item) return unavailable("Medication");
  const editable = parent.canManageMedications && item.status !== "ARCHIVED";
  const base = "/medications/" + item.id;
  return (
    <div className="stack">
      <Link to={href("/medications")}>Back to medications</Link>
      <PageHeader title={item.name} />
      <Badge tone="neutral">{labels[item.status]}</Badge>
      <Card className="stack">
        <h2>Dose instructions</h2>
        <p>{item.doseInstructions}</p>
        {item.notes && (
          <>
            <h2>Notes</h2>
            <p>{item.notes}</p>
          </>
        )}
      </Card>
      {editable && (
        <div className="cluster">
          <Link className="button button-secondary" to={href(base + "/edit")}>
            Edit medication
          </Link>
          <LifecycleButtons resource="medication" item={item} />
        </div>
      )}
      <div className="cluster">
        <h2>Schedules</h2>
        {editable && (
          <Link className="button button-primary" to={href(base + "/schedules/new")}>
            Add schedule
          </Link>
        )}
      </div>
      {!item.schedules.length && <p>No schedules are available.</p>}
      {item.schedules.map((schedule) => (
        <Card key={schedule.id}>
          <Link to={href("/schedules/" + schedule.id)}>
            {schedule.localTimes.join(", ")} · {modeLabels[schedule.mode]}
          </Link>
          <p>
            {schedule.timezone} · {labels[schedule.status]}
          </p>
          {schedule.requiresFollowupRecipients && <p>Approved follow-up recipients required.</p>}
        </Card>
      ))}
    </div>
  );
}
export function ScheduleDetail() {
  const { scheduleId = "" } = useParams();
  const query = useSchedule(scheduleId);
  const { parent, href } = useCare();
  if (query.isPending) return <Skeleton label="Loading schedule" />;
  if (query.isError) return <ReadError error={query.error} retry={() => void query.refetch()} />;
  const item = query.data;
  if (!item) return unavailable("Schedule");
  return (
    <div className="stack">
      <Link to={href("/medications/" + item.medicationId)}>Open medication</Link>
      <PageHeader title="Schedule" />
      <Badge tone="neutral">{labels[item.status]}</Badge>
      <ScheduleSummary schedule={item} />
      {item.requiresFollowupRecipients && (
        <Alert tone="warning" title="Approved follow-up recipients required">
          Family follow-up is unavailable until eligible recipients are selected.
        </Alert>
      )}
      {parent.canManageMedications && item.status !== "ARCHIVED" && (
        <div className="cluster">
          {item.status !== "ENDED" && (
            <Link className="button button-secondary" to={href("/schedules/" + item.id + "/edit")}>
              Edit schedule
            </Link>
          )}
          <LifecycleButtons resource="schedule" item={item} />
        </div>
      )}
    </div>
  );
}
function ScheduleSummary({ schedule }: { schedule: Schedule | ScheduleInput }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (
    <Card className="stack">
      <h3>{modeLabels[schedule.mode]}</h3>
      <p>
        {schedule.localTimes.join(", ")} · {schedule.timezone}
      </p>
      <p>
        {schedule.recurrence.type === "DAILY"
          ? "Daily"
          : schedule.recurrence.daysOfWeek?.map((day) => days[day - 1]).join(", ")}
      </p>
      <p>
        {schedule.startDate}
        {schedule.endDate ? " through " + schedule.endDate : " onward"}
      </p>
      {schedule.graceMinutes && <p>Grace period {schedule.graceMinutes} minutes</p>}
      {schedule.repeatEnabled && <p>Repeat once after {schedule.repeatMinutes ?? 10} minutes</p>}
      {schedule.followupMemberIds && schedule.followupMemberIds.length > 0 && (
        <p>{schedule.followupMemberIds.length} selected follow-up recipients</p>
      )}
    </Card>
  );
}
function LifecycleButtons({
  resource,
  item,
}: {
  resource: "medication" | "schedule";
  item: Medication | Schedule;
}) {
  const { parent } = useCare();
  const write = useFamilyWrite(parent.workspaceId);
  const [choice, setChoice] = useState<{ action: Lifecycle; version: number } | null>(null);
  const actions: Lifecycle[] =
    item.status === "ACTIVE"
      ? ["pause", "archive"]
      : item.status === "PAUSED"
        ? ["resume", "archive"]
        : ["archive"];
  const effects = {
    pause: "Future reminders are cancelled. Existing dose history is retained.",
    resume: "Scheduling resumes for eligible future times.",
    archive:
      "Future reminders stop and archived items cannot be restored. Existing dose history is retained.",
  };
  return (
    <>
      <div className="cluster">
        {actions.map((action) => (
          <Button
            key={action}
            variant={action === "archive" ? "danger" : "secondary"}
            disabled={write.busy}
            onClick={() => setChoice({ action, version: item.version })}
          >
            {action[0].toUpperCase() + action.slice(1)}
          </Button>
        ))}
      </div>
      <WriteError error={write.error} />
      <ConfirmationDialog
        open={Boolean(choice)}
        title={
          choice
            ? choice.action[0].toUpperCase() + choice.action.slice(1) + " " + resource + "?"
            : "Confirm change"
        }
        description={choice ? effects[choice.action] : ""}
        confirmLabel="Confirm change"
        onClose={() => setChoice(null)}
        onConfirm={() => {
          if (!choice) return;
          setChoice(null);
          const read = resource === "medication" ? careApi.medication : careApi.schedule;
          const mutate =
            resource === "medication" ? careApi.medicationAction : careApi.scheduleAction;
          const expected = { pause: "PAUSED", resume: "ACTIVE", archive: "ARCHIVED" }[
            choice.action
          ];
          void write.run((proof) => mutate(item.id, choice.action, choice.version, proof), {
            reconcile: async () => {
              const latest = await read(item.id);
              return latest.status === expected ? latest : undefined;
            },
          });
        }}
      />
    </>
  );
}

export function CreateMedication() {
  const { href } = useCare();
  return <MedicationEditor back={href("/medications")} />;
}
export function EditMedication() {
  const { medicationId = "" } = useParams();
  const { href } = useCare();
  const query = useMedication(medicationId);
  if (query.isPending) return <Skeleton label="Loading medication" />;
  if (query.isError) return <ReadError error={query.error} retry={() => void query.refetch()} />;
  if (!query.data || query.data.status === "ARCHIVED") return unavailable("Medication editing");
  return (
    <MedicationEditor
      key={medicationId}
      item={query.data}
      back={href("/medications/" + medicationId)}
    />
  );
}
function MedicationEditor({ item, back }: { item?: Medication; back: string }) {
  const { parent, href } = useCare();
  const write = useFamilyWrite(parent.workspaceId);
  const navigate = useNavigate();
  const form = useForm<Fields>({
    defaultValues: item
      ? { name: item.name, doseInstructions: item.doseInstructions, notes: item.notes ?? "" }
      : blank,
  });
  const [drafts, setDrafts] = useState(() => [scheduleDraft(parent.timezone)]);
  const [review, setReview] = useState<{ fields: Fields; schedules: ScheduleInput[] } | null>(null);
  const [validation, setValidation] = useState("");
  const [version, setVersion] = useState(item?.version);
  const conflict = Boolean(item && version !== item.version);
  return (
    <div className="stack">
      <Link to={back}>Back to medications</Link>
      <PageHeader title={item ? "Edit medication" : "Add medication"} />
      {!parent.canManageMedications && (
        <Alert tone="warning" title="Medication management permission required" />
      )}
      <WriteError error={write.error} />
      {conflict && item && (
        <Conflict
          version={item.version}
          description={item.name + " · " + item.doseInstructions}
          onConfirm={() => setVersion(item.version)}
        />
      )}
      {!review ? (
        <form
          className="stack care-form"
          noValidate
          onSubmit={form.handleSubmit((values) => {
            if (!parent.canManageMedications || conflict || write.busy) return;
            const input = medicationFields.safeParse(values);
            if (!input.success) {
              for (const issue of input.error.issues)
                form.setError(issue.path[0] as keyof Fields, { message: issue.message });
              return;
            }
            setValidation("");
            if (item) {
              void write.run(
                (proof) =>
                  careApi.editMedication(
                    item.id,
                    { ...input.data, notes: input.data.notes || null, expectedVersion: version },
                    proof,
                  ),
                {
                  reconcile: async () => {
                    const latest = await careApi.medication(item.id);
                    return latest.name === input.data.name &&
                      latest.doseInstructions === input.data.doseInstructions &&
                      (latest.notes ?? "") === input.data.notes
                      ? latest
                      : undefined;
                  },
                  after: () => navigate(back),
                },
              );
              return;
            }
            const schedules: ScheduleInput[] = [];
            for (const [index, draft] of drafts.entries()) {
              const parsed = scheduleInput(draft);
              if ("error" in parsed) {
                setValidation("Schedule " + (index + 1) + ". " + parsed.error);
                return;
              }
              schedules.push(parsed.value);
            }
            setReview({ fields: input.data, schedules });
          })}
        >
          <fieldset className="stack" disabled={!parent.canManageMedications || write.busy}>
            <Input
              label="Medication name"
              maxLength={150}
              error={form.formState.errors.name?.message}
              {...form.register("name")}
            />
            <Textarea
              label="Dose instructions"
              maxLength={1000}
              error={form.formState.errors.doseInstructions?.message}
              {...form.register("doseInstructions")}
            />
            <Textarea
              label="Notes (optional)"
              maxLength={1000}
              error={form.formState.errors.notes?.message}
              {...form.register("notes")}
            />
          </fieldset>
          {!item && (
            <>
              {drafts.map((draft, index) => (
                <Card className="stack" key={index}>
                  <ScheduleFields
                    legend={"Schedule " + (index + 1)}
                    draft={draft}
                    onChange={(next) =>
                      setDrafts((rows) => rows.map((row, i) => (i === index ? next : row)))
                    }
                    disabled={!parent.canManageMedications || write.busy}
                  />
                  {drafts.length > 1 && (
                    <Button
                      variant="secondary"
                      disabled={write.busy || !parent.canManageMedications}
                      onClick={() => setDrafts((rows) => rows.filter((_, i) => i !== index))}
                    >
                      Remove schedule {index + 1}
                    </Button>
                  )}
                </Card>
              ))}
              <Button
                variant="secondary"
                disabled={drafts.length >= 10 || !parent.canManageMedications}
                onClick={() => setDrafts((rows) => [...rows, scheduleDraft(parent.timezone)])}
              >
                Add another schedule
              </Button>
            </>
          )}
          {validation && <Alert title={validation} tone="error" />}
          <Button
            type="submit"
            loading={write.busy}
            disabled={!parent.canManageMedications || conflict}
          >
            {item ? "Save medication" : "Review medication and schedules"}
          </Button>
        </form>
      ) : (
        <section className="stack">
          <h2>Review and activate</h2>
          <Card className="stack">
            <h3>{review.fields.name}</h3>
            <p>{review.fields.doseInstructions}</p>
            {review.fields.notes && <p>{review.fields.notes}</p>}
          </Card>
          {review.schedules.map((schedule, index) => (
            <ScheduleSummary key={index} schedule={schedule} />
          ))}
          {isAmbiguous(write.error) && (
            <p>Activation is unconfirmed. Trying again here checks the same activation request.</p>
          )}
          <div className="cluster">
            <Button variant="secondary" disabled={write.busy} onClick={() => setReview(null)}>
              Back to editing
            </Button>
            <Button
              disabled={!parent.canManageMedications}
              loading={write.busy}
              onClick={() => {
                const body = { ...review.fields, schedules: review.schedules };
                void write.run((proof) => careApi.createMedication(parent.id, body, proof), {
                  intent: JSON.stringify(body),
                  reconcile: async () => {
                    await careApi.medications(parent.id, "");
                    // This list cannot identify the result of a particular idempotent request.
                    return undefined;
                  },
                  after: (result) => navigate(href("/medications/" + result.id), { replace: true }),
                });
              }}
            >
              Activate medication
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function Conflict({
  version,
  description,
  onConfirm,
}: {
  version: number;
  description: string;
  onConfirm: () => void;
}) {
  return (
    <Alert tone="warning" title="The server version has changed">
      <p>
        Current version {version}. {description}
      </p>
      <Button variant="secondary" onClick={onConfirm}>
        Keep my draft for this version
      </Button>
    </Alert>
  );
}
export function CreateSchedule() {
  const { medicationId = "" } = useParams();
  const query = useMedication(medicationId);
  if (query.isPending) return <Skeleton label="Loading medication" />;
  if (query.isError) return <ReadError error={query.error} retry={() => void query.refetch()} />;
  if (!query.data || query.data.status === "ARCHIVED") return unavailable("Schedule creation");
  return <ScheduleEditor key={medicationId} medicationId={medicationId} />;
}
export function EditSchedule() {
  const { scheduleId = "" } = useParams();
  const query = useSchedule(scheduleId);
  if (query.isPending) return <Skeleton label="Loading schedule" />;
  if (query.isError) return <ReadError error={query.error} retry={() => void query.refetch()} />;
  if (!query.data || ["ARCHIVED", "ENDED"].includes(query.data.status))
    return unavailable("Schedule editing");
  return (
    <ScheduleEditor key={scheduleId} item={query.data} medicationId={query.data.medicationId} />
  );
}
function ScheduleEditor({ item, medicationId }: { item?: Schedule; medicationId: string }) {
  const { parent, href } = useCare();
  const navigate = useNavigate();
  const write = useFamilyWrite(parent.workspaceId);
  const [draft, setDraft] = useState(() => scheduleDraft(parent.timezone, item));
  const [validation, setValidation] = useState("");
  const [version, setVersion] = useState(item?.version ?? 0);
  const conflict = Boolean(item && version !== item.version);
  const back = href(item ? "/schedules/" + item.id : "/medications/" + medicationId);
  return (
    <div className="stack">
      <Link to={back}>Back to {item ? "schedule" : "medication"}</Link>
      <PageHeader title={item ? "Edit schedule" : "Add schedule"} />
      {!parent.canManageMedications && (
        <Alert tone="warning" title="Medication management permission required" />
      )}
      {conflict && item && (
        <Conflict
          version={item.version}
          description={
            item.localTimes.join(", ") + " · " + item.timezone + " · " + modeLabels[item.mode]
          }
          onConfirm={() => setVersion(item.version)}
        />
      )}
      <WriteError error={write.error} />
      {write.error instanceof ApiError && write.error.code === "CONSENT_REQUIRED" && (
        <p>Review current access and follow-up recipients before retrying.</p>
      )}
      <form
        className="stack care-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!parent.canManageMedications || conflict) return;
          const parsed = scheduleInput(draft);
          if ("error" in parsed) {
            setValidation(parsed.error);
            return;
          }
          setValidation("");
          void write.run(
            (proof) =>
              item
                ? careApi.editSchedule(item.id, parsed.value, version, proof)
                : careApi.createSchedule(medicationId, parsed.value, proof),
            {
              intent: item ? undefined : JSON.stringify(parsed.value),
              reconcile: async () => {
                if (!item) {
                  await careApi.medication(medicationId);
                  return undefined;
                }
                const latest = await careApi.schedule(item.id);
                const saved = scheduleInput(scheduleDraft(latest.timezone, latest));
                return "value" in saved &&
                  latest.version > version &&
                  JSON.stringify(saved.value) === JSON.stringify(parsed.value)
                  ? latest
                  : undefined;
              },
              after: (result) => navigate(href("/schedules/" + result.id), { replace: !item }),
            },
          );
        }}
      >
        <Card>
          <ScheduleFields
            legend="Schedule configuration"
            draft={draft}
            onChange={setDraft}
            disabled={!parent.canManageMedications || write.busy}
          />
        </Card>
        {validation && <Alert tone="error" title={validation} />}
        <Button
          type="submit"
          loading={write.busy}
          disabled={!parent.canManageMedications || conflict}
        >
          {item ? "Save schedule" : "Create schedule"}
        </Button>
      </form>
    </div>
  );
}
