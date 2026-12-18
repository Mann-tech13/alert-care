import { z } from "zod";
import type { Schedule, ScheduleInput, ReminderMode } from "./api";

export type Draft = {
  timezone: string;
  startDate: string;
  endDate: string;
  days: number[];
  recurrence: "DAILY" | "WEEKLY";
  times: string[];
  mode: ReminderMode;
  grace: number;
  repeat: boolean;
  repeatMinutes: string;
  recipients: string[];
};
export const modeLabels = {
  GENTLE: "Gentle",
  CONFIRMATION_REQUESTED: "Confirmation requested",
  FAMILY_FOLLOWUP: "Family follow-up",
};
export function scheduleDraft(timezone: string, schedule?: Schedule): Draft {
  return {
    timezone: schedule?.timezone ?? timezone,
    startDate: schedule?.startDate ?? "",
    endDate: schedule?.endDate ?? "",
    recurrence: schedule?.recurrence.type ?? "DAILY",
    days: schedule?.recurrence.daysOfWeek ?? [],
    times: schedule?.localTimes ?? ["09:00"],
    mode: schedule?.mode ?? "GENTLE",
    grace: schedule?.graceMinutes ?? 30,
    repeat: schedule?.repeatEnabled ?? false,
    repeatMinutes: String(schedule?.repeatMinutes ?? 10),
    recipients: schedule?.followupMemberIds ?? [],
  };
}

export function scheduleInput(data: Draft): { value: ScheduleInput } | { error: string } {
  const times = z
    .array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/))
    .min(1)
    .max(24);
  if (!times.safeParse(data.times).success || new Set(data.times).size !== data.times.length)
    return { error: "Enter distinct, valid reminder times." };
  if (data.recurrence === "WEEKLY" && !data.days.length)
    return { error: "Select at least one weekday." };
  const date = z.iso.date();
  if (
    !date.safeParse(data.startDate).success ||
    (data.endDate && (!date.safeParse(data.endDate).success || data.endDate < data.startDate))
  )
    return { error: "Enter a start date and an optional end date on or after it." };
  try {
    if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(data.timezone)) throw new RangeError();
    new Intl.DateTimeFormat("en", { timeZone: data.timezone });
  } catch {
    return { error: "Enter a valid IANA time zone, such as Asia/Kolkata." };
  }
  const followup = data.mode === "FAMILY_FOLLOWUP";
  if (followup && (!data.recipients.length || data.recipients.length > 50))
    return { error: "Select between one and 50 eligible follow-up recipients." };
  if (followup && ![15, 30, 60, 120].includes(data.grace))
    return { error: "Select an approved grace period." };
  const repeat = data.mode !== "GENTLE" && data.repeat;
  const minutes = Number(data.repeatMinutes || "10");
  if (
    repeat &&
    (!Number.isInteger(minutes) || minutes < 1 || minutes >= (followup ? data.grace : 30))
  )
    return { error: "The repeat must occur before the confirmation deadline." };
  return {
    value: {
      timezone: data.timezone,
      localTimes: [...data.times].sort(),
      startDate: data.startDate,
      ...(data.endDate ? { endDate: data.endDate } : {}),
      recurrence: {
        type: data.recurrence,
        ...(data.recurrence === "WEEKLY" ? { daysOfWeek: [...data.days].sort() } : {}),
      },
      mode: data.mode,
      ...(followup
        ? { followupMemberIds: [...data.recipients].sort(), graceMinutes: data.grace }
        : {}),
      ...(repeat ? { repeatEnabled: true, repeatMinutes: minutes } : {}),
    },
  };
}
