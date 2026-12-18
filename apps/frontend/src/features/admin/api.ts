import { z } from "zod";
import { api } from "../../lib/api/client";
import type { Proof } from "../families/api";

const id = z.uuid();
export const medicationStatus = z.enum(["ACTIVE", "PAUSED", "ARCHIVED"]);
export const doseStatus = z.enum([
  "SCHEDULED",
  "DUE",
  "UNCONFIRMED",
  "TAKEN_REPORTED",
  "SKIPPED_REPORTED",
  "CANCELLED",
]);
export const mode = z.enum(["GENTLE", "CONFIRMATION_REQUESTED", "FAMILY_FOLLOWUP"]);
export const scheduleSchema = z.object({
  id,
  workspaceId: id,
  parentId: id,
  medicationId: id,
  version: z.number(),
  status: z.enum(["ACTIVE", "PAUSED", "ENDED", "ARCHIVED"]),
  timezone: z.string(),
  localTimes: z.array(z.string()),
  startDate: z.string(),
  endDate: z.string().nullable(),
  recurrence: z.object({ type: z.enum(["DAILY", "WEEKLY"]), daysOfWeek: z.array(z.number()) }),
  mode,
  graceMinutes: z.number().nullable(),
  repeatEnabled: z.boolean(),
  repeatMinutes: z.number().nullable(),
  followupMemberIds: z.array(id),
  requiresFollowupRecipients: z.boolean(),
});
export const medicationSchema = z.object({
  id,
  workspaceId: id,
  parentId: id,
  version: z.number(),
  status: medicationStatus,
  name: z.string(),
  doseInstructions: z.string(),
  notes: z.string().nullable(),
  schedules: z.array(scheduleSchema),
});
const doseSchema = z.object({
  id,
  workspaceId: id,
  parentId: id,
  scheduleId: id,
  scheduledAtUtc: z.string(),
  timezone: z.string(),
  status: doseStatus,
  responseRequested: z.boolean(),
  version: z.number().int().positive().optional(),
  policySnapshot: z
    .object({
      mode,
      graceMinutes: z.number(),
      repeatEnabled: z.boolean(),
      repeatMinutes: z.number().nullable(),
    })
    .optional(),
  medicationSnapshot: z.object({
    id,
    name: z.string(),
    doseInstructions: z.string(),
    notes: z.string().nullable(),
  }),
});
const doseDetail = doseSchema.extend({
  events: z.array(z.object({ id, action: z.enum(["TAKEN", "SKIPPED"]), occurredAt: z.string() })),
});
const summary = z.object({
  parentId: id,
  date: z.string(),
  timezone: z.string(),
  counts: z.object({
    total: z.number(),
    upcoming: z.number(),
    due: z.number(),
    takenReported: z.number(),
    skippedReported: z.number(),
    unconfirmed: z.number(),
    noResponseRequested: z.number(),
  }),
  needsAttention: z.array(doseSchema),
  upcomingDoses: z.array(doseSchema),
  doses: z.array(doseSchema).default([]),
});
const workspaceDashboard = z.object({ workspaceId: id, parents: z.array(summary) });
const alertSchema = z.object({
  id,
  workspaceId: id,
  subjectId: id,
  kind: z.enum(["INITIAL", "REPEAT", "FAMILY_FOLLOWUP"]),
  dueAt: z.string(),
  expiresAt: z.string(),
  status: z.enum([
    "PENDING",
    "PROCESSING",
    "RETRY_PENDING",
    "SENT",
    "FAILED",
    "CANCELLED",
    "EXPIRED",
  ]),
  readAt: z.string().nullable(),
  attempts: z.array(z.object({ id, status: z.string(), attemptNo: z.number() })),
});
const recipient = z.object({ memberId: id, displayName: z.string().nullable() });
export type Dose = z.infer<typeof doseSchema>;
export type DoseAction = "TAKEN" | "SKIPPED";
const doseResponse = z.object({
  doseId: id,
  status: z.enum(["TAKEN_REPORTED", "SKIPPED_REPORTED"]),
  version: z.number().int(),
  eventId: id,
  occurredAt: z.string(),
});
const preferences = z.object({ soundEnabled: z.boolean(), vibrationEnabled: z.boolean() });
export type Preferences = z.infer<typeof preferences>;
export type Schedule = z.infer<typeof scheduleSchema>;
export type Medication = z.infer<typeof medicationSchema>;
export type ReminderMode = z.infer<typeof mode>;
export type Lifecycle = "pause" | "resume" | "archive";
export type ScheduleInput = {
  timezone: string;
  localTimes: string[];
  startDate: string;
  endDate?: string;
  recurrence: { type: "DAILY" | "WEEKLY"; daysOfWeek?: number[] };
  mode: ReminderMode;
  graceMinutes?: number;
  repeatEnabled?: boolean;
  repeatMinutes?: number;
  followupMemberIds?: string[];
};
const parent = (id: string) => "/parents/" + encodeURIComponent(id);
const workspace = (id: string) => "/workspaces/" + encodeURIComponent(id);
const medication = (id: string) => "/medications/" + encodeURIComponent(id);
const schedule = (id: string) => "/schedules/" + encodeURIComponent(id);
function read<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal) {
  return api.json(path, schema, { signal }).then((r) => r.data);
}
function list<T>(
  path: string,
  schema: z.ZodType<T>,
  cursor?: string,
  signal?: AbortSignal,
  filters: Record<string, string> = {},
) {
  const params = new URLSearchParams({ limit: "20" });
  if (cursor) params.set("cursor", cursor);
  for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
  return api.page(path + "?" + params, schema, { signal });
}
function write<T>(
  path: string,
  schema: z.ZodType<T>,
  method: "POST" | "PATCH",
  proof: Proof,
  body?: unknown,
) {
  return api.json(path, schema, { ...proof, method, body }).then((r) => r.data);
}
export const careApi = {
  respond: (id: string, body: { action: DoseAction; expectedVersion: number }, proof: Proof) =>
    write("/doses/" + encodeURIComponent(id) + "/responses", doseResponse, "POST", proof, body),
  preferences: (signal?: AbortSignal) => read("/me/notification-preferences", preferences, signal),
  savePreferences: (value: Preferences, proof: Proof) =>
    write("/me/notification-preferences", preferences, "PATCH", proof, value),
  workspaceDashboard: (id: string, signal?: AbortSignal) =>
    read(workspace(id) + "/dashboard", workspaceDashboard, signal),
  dashboard: (id: string, signal?: AbortSignal) => read(parent(id) + "/dashboard", summary, signal),
  medications: (id: string, status: string, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/medications", medicationSchema, cursor, signal, { status }),
  medication: (id: string, signal?: AbortSignal) => read(medication(id), medicationSchema, signal),
  createMedication: (id: string, body: unknown, proof: Proof) =>
    write(parent(id) + "/medications", medicationSchema, "POST", proof, body),
  editMedication: (id: string, body: unknown, proof: Proof) =>
    write(medication(id), medicationSchema, "PATCH", proof, body),
  medicationAction: (id: string, action: Lifecycle, version: number, proof: Proof) =>
    write(medication(id) + "/" + action, medicationSchema, "POST", proof, {
      expectedVersion: version,
    }),
  schedules: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(workspace(id) + "/schedules", scheduleSchema, cursor, signal),
  schedule: (id: string, signal?: AbortSignal) => read(schedule(id), scheduleSchema, signal),
  createSchedule: (id: string, body: ScheduleInput, proof: Proof) =>
    write(medication(id) + "/schedules", scheduleSchema, "POST", proof, body),
  editSchedule: (id: string, body: ScheduleInput, version: number, proof: Proof) =>
    write(schedule(id), scheduleSchema, "PATCH", proof, { ...body, expectedVersion: version }),
  scheduleAction: (id: string, action: Lifecycle, version: number, proof: Proof) =>
    write(schedule(id) + "/" + action, scheduleSchema, "POST", proof, { expectedVersion: version }),
  recipients: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/follow-up-recipients", recipient, cursor, signal),
  doses: (id: string, filters: Record<string, string>, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/doses", doseSchema, cursor, signal, filters),
  dose: (id: string, signal?: AbortSignal) =>
    read("/doses/" + encodeURIComponent(id), doseDetail, signal),
  alerts: (id: string, cursor?: string, signal?: AbortSignal) =>
    list(parent(id) + "/alerts", alertSchema, cursor, signal),
  notifications: (cursor?: string, signal?: AbortSignal) =>
    list("/me/notifications", alertSchema, cursor, signal),
  markRead: (id: string, proof: Proof) =>
    write(
      "/me/notifications/" + encodeURIComponent(id) + "/read",
      z.object({ id: z.uuid(), readAt: z.string() }),
      "PATCH",
      proof,
    ),
};
