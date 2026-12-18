import { Button } from "../../components/ui/actions";
import { Input, Select, Checkbox } from "../../components/ui/forms";
import { Alert } from "../../components/feedback/states";
import { Link } from "react-router-dom";
import { mode, careApi } from "./api";
import { useCare } from "./context";
import { useWorkspace } from "../families/context";
import { useFamilyList } from "../families/hooks";
import { More, ReadError } from "../families/ui";

import { modeLabels } from "./schedule-model";
import type { Draft } from "./schedule-model";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function ScheduleFields({
  draft,
  onChange,
  disabled,
  legend,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  disabled: boolean;
  legend: string;
}) {
  const { parent } = useCare();
  const update = (changes: Partial<Draft>) => onChange({ ...draft, ...changes });
  return (
    <fieldset className="stack" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="care-grid">
        <Select
          label="Recurrence"
          value={draft.recurrence}
          onChange={(e) =>
            update({ recurrence: e.target.value === "WEEKLY" ? "WEEKLY" : "DAILY", days: [] })
          }
        >
          <option value="DAILY">Daily</option>
          <option value="WEEKLY">Selected weekdays</option>
        </Select>
        <Input
          label="Time zone"
          value={draft.timezone}
          onChange={(e) => update({ timezone: e.target.value })}
          hint="IANA time zone for all times on this schedule"
        />
        <Input
          label="Start date"
          type="date"
          value={draft.startDate}
          onChange={(e) => update({ startDate: e.target.value })}
        />
        <Input
          label="End date (optional)"
          type="date"
          value={draft.endDate}
          onChange={(e) => update({ endDate: e.target.value })}
        />
      </div>
      {draft.recurrence === "WEEKLY" && (
        <fieldset className="cluster">
          <legend>Weekdays</legend>
          {weekdays.map((label, index) => (
            <Checkbox
              key={label}
              label={label}
              checked={draft.days.includes(index + 1)}
              onChange={(e) =>
                update({
                  days: e.target.checked
                    ? [...draft.days, index + 1]
                    : draft.days.filter((day) => day !== index + 1),
                })
              }
            />
          ))}
        </fieldset>
      )}
      <fieldset className="stack">
        <legend>Local reminder times</legend>
        {draft.times.map((time, index) => (
          <div className="cluster" key={index}>
            <Input
              label={"Reminder time " + (index + 1)}
              type="time"
              value={time}
              onChange={(e) =>
                update({
                  times: draft.times.map((item, i) => (i === index ? e.target.value : item)),
                })
              }
            />
            {draft.times.length > 1 && (
              <Button
                variant="secondary"
                onClick={() => update({ times: draft.times.filter((_, i) => i !== index) })}
              >
                Remove time {index + 1}
              </Button>
            )}
          </div>
        ))}
        <Button
          variant="secondary"
          disabled={draft.times.length >= 24}
          onClick={() => update({ times: [...draft.times, ""] })}
        >
          Add reminder time
        </Button>
      </fieldset>
      <Select
        label="Reminder mode"
        value={draft.mode}
        onChange={(e) =>
          update({
            mode: mode.parse(e.target.value),
            repeat: false,
            repeatMinutes: "10",
            grace: 30,
            recipients: [],
          })
        }
      >
        {mode.options.map((item) => (
          <option key={item} value={item}>
            {modeLabels[item]}
          </option>
        ))}
      </Select>
      <p>
        {draft.mode === "GENTLE"
          ? "One reminder with an optional response."
          : draft.mode === "CONFIRMATION_REQUESTED"
            ? "Requests a response within 30 minutes."
            : "Offers one follow-up round if a response is still outstanding at the grace deadline."}
      </p>
      {draft.mode === "FAMILY_FOLLOWUP" && (
        <>
          <Select
            label="Grace period"
            value={draft.grace}
            onChange={(e) => update({ grace: Number(e.target.value) })}
          >
            {[15, 30, 60, 120].map((min) => (
              <option key={min} value={min}>
                {min} minutes
              </option>
            ))}
          </Select>
          <Recipients
            parentId={parent.id}
            value={draft.recipients}
            change={(recipients) => update({ recipients })}
          />
        </>
      )}
      {draft.mode !== "GENTLE" && (
        <Checkbox
          label="Repeat once automatically"
          checked={draft.repeat}
          onChange={(e) => update({ repeat: e.target.checked })}
        />
      )}
      {draft.repeat && draft.mode !== "GENTLE" && (
        <Input
          label="Repeat after (minutes)"
          type="number"
          min={1}
          max={(draft.mode === "FAMILY_FOLLOWUP" ? draft.grace : 30) - 1}
          value={draft.repeatMinutes}
          onChange={(e) => update({ repeatMinutes: e.target.value })}
        />
      )}
    </fieldset>
  );
}

function Recipients({
  parentId,
  value,
  change,
}: {
  parentId: string;
  value: string[];
  change: (value: string[]) => void;
}) {
  const { key, parent } = useCare();
  const { href } = useWorkspace();
  const list = useFamilyList(
    [...key, "recipients"],
    (cursor, signal) => careApi.recipients(parentId, cursor, signal),
    parent.canManageMedications,
  );
  const unavailable =
    list.isSuccess && !list.hasNextPage
      ? value.filter((id) => !list.rows.some((member) => member.memberId === id))
      : [];
  return (
    <fieldset className="stack">
      <legend>Follow-up recipients</legend>
      {list.isPending && <p>Checking eligible recipients…</p>}
      {list.isError && <ReadError error={list.error} retry={() => void list.refetch()} />}
      {list.isSuccess && list.rows.length === 0 && (
        <p>
          No family members have the required sharing permissions. The Parent can grant access
          individually.
        </p>
      )}
      {list.isSuccess &&
        list.rows.map((member) => (
          <Checkbox
            key={member.memberId}
            label={member.displayName ?? "Family member " + member.memberId.slice(0, 8)}
            checked={value.includes(member.memberId)}
            onChange={(e) =>
              change(
                e.target.checked
                  ? [...value, member.memberId]
                  : value.filter((id) => id !== member.memberId),
              )
            }
          />
        ))}
      <More
        shown={list.hasNextPage}
        busy={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
      {unavailable.length > 0 && (
        <Alert tone="warning" title="Some selected recipients are no longer available">
          <Button
            variant="secondary"
            onClick={() => change(value.filter((id) => !unavailable.includes(id)))}
          >
            Remove unavailable recipients
          </Button>
        </Alert>
      )}
      <Link to={href("/parents/" + parentId)}>View Parent sharing options</Link>
    </fieldset>
  );
}
