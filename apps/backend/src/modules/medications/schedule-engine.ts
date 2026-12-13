import { randomUUID } from "node:crypto";
import type { AlertKind, Prisma } from "../../generated/prisma/client";
import { DAY, HORIZON_DAYS, localClock, MINUTE } from "./schedule-clock";

export const pendingAlerts = ["PENDING", "PROCESSING", "RETRY_PENDING"] as const;

export async function careNow(tx: Prisma.TransactionClient) {
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return now;
}

export async function cancelAlerts(
  tx: Prisma.TransactionClient,
  where: Prisma.AlertIntentWhereInput,
) {
  const now = await careNow(tx);
  const alerts = await tx.alertIntent.updateManyAndReturn({
    where: { AND: [where, { status: { in: [...pendingAlerts] } }] },
    data: { status: "CANCELLED" },
    select: { id: true },
  });
  await tx.backgroundJob.updateMany({
    where: { alertIntentId: { in: alerts.map(({ id }) => id) }, state: { in: [...pendingAlerts] } },
    data: { state: "CANCELLED", claimToken: null, leaseUntil: null, completedAt: now },
  });
  await tx.notificationAttempt.updateMany({
    where: { alertIntentId: { in: alerts.map(({ id }) => id) }, status: "CREATED" },
    data: { status: "UNKNOWN", errorCode: "AMBIGUOUS", finishedAt: now },
  });
}

export async function cancelFuture(
  tx: Prisma.TransactionClient,
  where: Prisma.DoseOccurrenceWhereInput,
  now: Date,
) {
  const doses = await tx.doseOccurrence.updateManyAndReturn({
    where: { AND: [where, { scheduledAtUtc: { gt: now }, status: "SCHEDULED" }] },
    data: { status: "CANCELLED", version: { increment: 1 } },
    select: { id: true },
  });
  await cancelAlerts(tx, { subjectId: { in: doses.map(({ id }) => id) } });
}

const generationInclude = {
  medication: { include: { parent: true } },
  times: true,
  followupRecipients: { include: { member: true } },
} satisfies Prisma.MedicationScheduleInclude;

export async function generateSchedule(
  tx: Prisma.TransactionClient,
  scheduleId: string,
  now: Date,
) {
  const schedule = await tx.medicationSchedule.findFirst({
    where: {
      id: scheduleId,
      status: "ACTIVE",
      medication: {
        status: "ACTIVE",
        parent: {
          status: "ACTIVE",
          member: { status: "ACTIVE", roles: { some: { role: "PARENT" } } },
          user: { status: "ACTIVE" },
        },
      },
    },
    include: generationInclude,
  });
  if (!schedule) return;
  const { workspaceId, parentId, medication, mode, repeatMinutes } = schedule;
  const graceMinutes = schedule.graceMinutes ?? 30;
  const clock = localClock(schedule.timezone);
  const firstDay = Date.parse(clock.date(now.getTime()) + "T00:00:00Z");
  const recipients =
    schedule.mode === "FAMILY_FOLLOWUP"
      ? await tx.profileAccessGrant.findMany({
          where: {
            workspaceId,
            parentId,
            status: "ACTIVE",
            scopes: { hasEvery: ["VIEW", "FOLLOWUP"] },
            granteeMemberId: { in: schedule.followupRecipients.map(({ memberId }) => memberId) },
            grantee: {
              status: "ACTIVE",
              user: { status: "ACTIVE" },
              roles: { some: { role: { in: ["ADMIN", "CAREGIVER"] } } },
            },
          },
          select: { grantee: { select: { userId: true } } },
        })
      : [];
  const existing = await tx.doseOccurrence.findMany({
    where: {
      scheduleId,
      scheduledAtUtc: { gte: now, lt: new Date(firstDay + (HORIZON_DAYS + 1) * DAY) },
    },
    select: { id: true, scheduledAtUtc: true, status: true, scheduleVersion: true, version: true },
  });
  const byInstant = new Map(existing.map((row) => [row.scheduledAtUtc.getTime(), row]));
  const occurrences: Prisma.DoseOccurrenceCreateManyInput[] = [];
  const intents: Prisma.AlertIntentCreateManyInput[] = [];
  const jobs: Prisma.BackgroundJobCreateManyInput[] = [];
  for (let day = firstDay; day < firstDay + HORIZON_DAYS * DAY; day += DAY) {
    if (
      day < schedule.startDate.getTime() ||
      (schedule.endDate && day > schedule.endDate.getTime())
    )
      continue;
    const date = new Date(day);
    if (schedule.recurrenceType === "WEEKLY" && !schedule.weekdays.includes(date.getUTCDay() || 7))
      continue;
    for (const { localTime } of schedule.times) {
      const instant = clock.instant(
        date.toISOString().slice(0, 10),
        localTime.toISOString().slice(11, 16),
      );
      if (!instant || instant < now) continue;
      const old = byInstant.get(instant.getTime());
      if (old && old.status !== "CANCELLED") continue;
      const snapshot = {
        timezone: schedule.timezone,
        localDate: date,
        status: "SCHEDULED" as const,
        scheduleVersion: schedule.version,
        confirmationDeadline: new Date(instant.getTime() + graceMinutes * MINUTE),
        medicationSnapshot: {
          id: medication.id,
          name: medication.name,
          doseInstructions: medication.doseInstructions,
          notes: medication.notes,
        },
        policySnapshot: {
          mode,
          graceMinutes,
          repeatEnabled: schedule.repeatEnabled,
          repeatMinutes,
        },
      };
      const doseId = old?.id ?? randomUUID();
      const version = (old?.version ?? 0) + 1;
      if (old)
        await tx.doseOccurrence.update({ where: { id: doseId }, data: { ...snapshot, version } });
      else
        occurrences.push({
          id: doseId,
          ...snapshot,
          workspaceId,
          parentId,
          scheduleId,
          scheduledAtUtc: instant,
          version,
        });
      const alerts: { kind: AlertKind; recipientUserId: string; dueAt: Date }[] = [
        { kind: "INITIAL", recipientUserId: medication.parent.userId, dueAt: instant },
      ];
      if (schedule.repeatEnabled && repeatMinutes)
        alerts.push({
          kind: "REPEAT",
          recipientUserId: medication.parent.userId,
          dueAt: new Date(instant.getTime() + repeatMinutes * MINUTE),
        });
      for (const { grantee } of recipients)
        alerts.push({
          kind: "FAMILY_FOLLOWUP",
          recipientUserId: grantee.userId,
          dueAt: snapshot.confirmationDeadline,
        });
      for (const { kind, recipientUserId, dueAt } of alerts) {
        const id = randomUUID();
        const dedupeKey = [doseId, version, kind, recipientUserId].join(":");
        intents.push({
          id,
          workspaceId,
          subjectType: "DOSE",
          subjectId: doseId,
          kind,
          recipientUserId,
          dueAt,
          expiresAt: new Date(dueAt.getTime() + 60 * MINUTE),
          occurrenceVersion: version,
          dedupeKey,
          status: "PENDING",
        });
        jobs.push({
          workspaceId,
          alertIntentId: id,
          jobType: "DISPATCH_ALERT",
          dedupeKey: "DISPATCH_ALERT:" + id,
          dueAt,
          state: "PENDING",
          attemptCount: 0,
        });
      }
    }
  }
  if (occurrences.length) await tx.doseOccurrence.createMany({ data: occurrences });
  for (let i = 0; i < intents.length; i += 500) {
    await tx.alertIntent.createMany({ data: intents.slice(i, i + 500) });
    await tx.backgroundJob.createMany({ data: jobs.slice(i, i + 500) });
  }
}
