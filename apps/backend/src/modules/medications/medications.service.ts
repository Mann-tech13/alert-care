import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { MedicationStatus, Prisma } from "../../generated/prisma/client";
import { idempotency } from "../families/invitations.service";
import {
  familyError,
  lockWorkspace,
  membership,
  page,
  pageArgs,
  verifyCursor,
} from "../families/family-policy";
import { ParentAccessService } from "../families/parent-access.service";
import type { FamilyPageQuery } from "../families/family.dto";
import type {
  MedicationCreateDto,
  MedicationQuery,
  MedicationUpdateDto,
  ScheduleDto,
  ScheduleUpdateDto,
} from "./medication.dto";
import { careNow, cancelAlerts, cancelFuture, generateSchedule } from "./schedule-engine";
import { localClock } from "./schedule-clock";

const scheduleInclude = {
  times: { orderBy: { localTime: "asc" } },
  followupRecipients: { orderBy: { memberId: "asc" } },
} as const;
const medicationInclude = {
  schedules: { include: scheduleInclude, orderBy: { id: "asc" } },
} as const;
type Schedule = Prisma.MedicationScheduleGetPayload<{ include: typeof scheduleInclude }>;

function publicSchedule({
  times,
  followupRecipients,
  startDate,
  endDate,
  recurrenceType,
  weekdays,
  ...row
}: Schedule) {
  return {
    ...row,
    startDate: startDate.toISOString().slice(0, 10),
    endDate: endDate?.toISOString().slice(0, 10) ?? null,
    recurrence: { type: recurrenceType, daysOfWeek: weekdays },
    localTimes: times.map(({ localTime }) => localTime.toISOString().slice(11, 16)),
    followupMemberIds: followupRecipients.map(({ memberId }) => memberId),
    requiresFollowupRecipients:
      row.status === "ACTIVE" && row.mode === "FAMILY_FOLLOWUP" && followupRecipients.length === 0,
  };
}
const publicMedication = ({
  schedules,
  ...row
}: Prisma.MedicationGetPayload<{ include: typeof medicationInclude }>) => ({
  ...row,
  schedules: schedules.map(publicSchedule),
});

export function requireVersion(version: number, expected: number) {
  if (version !== expected)
    throw familyError(409, "Resource version has changed.", "VERSION_CONFLICT");
}
function transition(current: string, next: MedicationStatus) {
  if (current === "ARCHIVED" || current === next || (current === "ENDED" && next !== "ARCHIVED"))
    throw familyError(400, "Invalid lifecycle transition.", "INVALID_TRANSITION");
}

@Injectable()
export class MedicationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: ParentAccessService,
  ) {}

  private async config(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    parentId: string,
    dto: ScheduleDto,
  ) {
    const timezone = dto.timezone ?? "Asia/Kolkata";
    try {
      if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(timezone)) throw new RangeError();
      localClock(timezone);
    } catch {
      throw familyError(422, "Invalid schedule timezone.", "INVALID_RECURRENCE");
    }
    const {
      localTimes,
      mode,
      recurrence,
      endDate,
      startDate,
      followupMemberIds = [],
      repeatEnabled = false,
    } = dto;
    const weekdays = recurrence.daysOfWeek ?? [];
    const graceMinutes = mode === "FAMILY_FOLLOWUP" ? (dto.graceMinutes ?? 30) : null;
    const repeatMinutes = repeatEnabled ? (dto.repeatMinutes ?? 10) : null;
    if (
      (endDate && endDate < startDate) ||
      (recurrence.type === "WEEKLY") !== Boolean(weekdays.length) ||
      (mode === "FAMILY_FOLLOWUP") !== Boolean(followupMemberIds.length) ||
      (mode !== "FAMILY_FOLLOWUP" && dto.graceMinutes !== undefined) ||
      (mode === "GENTLE" && repeatEnabled) ||
      (!repeatEnabled && dto.repeatMinutes !== undefined) ||
      (repeatMinutes !== null && repeatMinutes >= (graceMinutes ?? 30))
    )
      throw familyError(422, "Invalid schedule configuration.", "INVALID_RECURRENCE");
    for (const memberId of followupMemberIds) {
      const member = await tx.workspaceMember.findFirst({
        where: { id: memberId, workspaceId, status: "ACTIVE" },
      });
      if (!member) throw familyError(403, "Follow-up permission required.", "CONSENT_REQUIRED");
      await this.access.requireScope(tx, member.userId, parentId, "FOLLOWUP");
    }
    return {
      timezone,
      recurrenceType: recurrence.type,
      weekdays,
      startDate: new Date(startDate),
      endDate: endDate ? new Date(endDate) : null,
      mode,
      graceMinutes,
      repeatMinutes,
      repeatEnabled,
      times: localTimes.map((time) => ({
        workspaceId,
        localTime: new Date("1970-01-01T" + time + ":00Z"),
      })),
      recipients: followupMemberIds.map((memberId) => ({ workspaceId, memberId })),
    };
  }

  private async saveScheduleRelations(
    tx: Prisma.TransactionClient,
    scheduleId: string,
    times: Omit<Prisma.MedicationScheduleTimeCreateManyInput, "scheduleId">[],
    recipients: Omit<Prisma.ScheduleFollowupRecipientCreateManyInput, "scheduleId">[],
  ) {
    await tx.medicationScheduleTime.createMany({
      data: times.map((time) => ({ ...time, scheduleId })),
    });
    if (recipients.length)
      await tx.scheduleFollowupRecipient.createMany({
        data: recipients.map((recipient) => ({ ...recipient, scheduleId })),
      });
  }

  private async addSchedule(
    tx: Prisma.TransactionClient,
    medication: { id: string; workspaceId: string; parentId: string },
    dto: ScheduleDto,
    now: Date,
  ) {
    const { id: medicationId, workspaceId, parentId } = medication;
    const { times, recipients, ...config } = await this.config(tx, workspaceId, parentId, dto);
    const schedule = await tx.medicationSchedule.create({
      data: { ...config, medicationId, workspaceId, parentId, status: "ACTIVE", version: 1 },
    });
    await this.saveScheduleRelations(tx, schedule.id, times, recipients);
    await generateSchedule(tx, schedule.id, now);
    return publicSchedule(
      await tx.medicationSchedule.findUniqueOrThrow({
        where: { id: schedule.id },
        include: scheduleInclude,
      }),
    );
  }

  async create(actor: string, parentId: string, body: MedicationCreateDto, key?: string) {
    return this.db.$transaction(
      async (tx) => {
        const parent = await this.access.requireScope(tx, actor, parentId, "MANAGE");
        await lockWorkspace(tx, parent.workspaceId);
        await this.access.requireScope(tx, actor, parentId, "MANAGE");
        const idem = await idempotency(tx, actor, "medication:create", key, [parentId, body]);
        if (idem.previous)
          return publicMedication(
            await tx.medication.findUniqueOrThrow({
              where: { id: idem.previous },
              include: medicationInclude,
            }),
          );
        const { schedules, ...data } = body;
        const row = await tx.medication.create({
          data: {
            ...data,
            parentId,
            workspaceId: parent.workspaceId,
            status: "ACTIVE",
            version: 1,
          },
        });
        const now = await careNow(tx);
        const created = [];
        for (const schedule of schedules)
          created.push(await this.addSchedule(tx, row, schedule, now));
        await idem.complete(row.id);
        return { ...row, schedules: created };
      },
      { timeout: 30_000 },
    );
  }

  async list(actor: string, parentId: string, query: MedicationQuery) {
    return this.db.$transaction(async (tx) => {
      const parent = await this.access.requireScope(tx, actor, parentId, "VIEW");
      await lockWorkspace(tx, parent.workspaceId);
      await this.access.requireScope(tx, actor, parentId, "VIEW");
      const where = { parentId, status: query.status };
      const args = pageArgs(query);
      await verifyCursor(args, (id) =>
        tx.medication.findFirst({ where: { ...where, id }, select: { id: true } }),
      );
      const rows = await tx.medication.findMany({ ...args, where, include: medicationInclude });
      return page(rows, args.take, publicMedication);
    });
  }

  private async medication(
    tx: Prisma.TransactionClient,
    actor: string,
    id: string,
    scope: "VIEW" | "MANAGE",
  ) {
    const ref = await tx.medication.findUnique({
      where: { id },
      select: { workspaceId: true, parentId: true },
    });
    if (!ref) throw familyError(404, "Medication not found.");
    await membership(tx, ref.workspaceId, actor);
    await lockWorkspace(tx, ref.workspaceId);
    await this.access.requireScope(tx, actor, ref.parentId, scope);
    return tx.medication.findUniqueOrThrow({ where: { id }, include: medicationInclude });
  }

  get(actor: string, id: string) {
    return this.db.$transaction(async (tx) =>
      publicMedication(await this.medication(tx, actor, id, "VIEW")),
    );
  }

  update(actor: string, id: string, dto: MedicationUpdateDto, status?: MedicationStatus) {
    return this.db.$transaction(
      async (tx) => {
        const medication = await this.medication(tx, actor, id, "MANAGE");
        const { expectedVersion, ...details } = dto;
        requireVersion(medication.version, expectedVersion);
        if (status) transition(medication.status, status);
        else if (medication.status === "ARCHIVED")
          throw familyError(400, "Medication is archived.", "INVALID_TRANSITION");
        const now = await careNow(tx);
        const row = await tx.medication.update({
          where: { id },
          data: { ...details, status, version: { increment: 1 } },
          include: medicationInclude,
        });
        const ids = row.schedules.map((schedule) => schedule.id);
        await cancelFuture(tx, { scheduleId: { in: ids } }, now);
        if (status) {
          if (status !== "ACTIVE")
            await cancelAlerts(tx, { occurrence: { scheduleId: { in: ids } } });
          if (status === "ARCHIVED")
            await tx.medicationSchedule.updateMany({
              where: { id: { in: ids }, status: { not: "ARCHIVED" } },
              data: { status: "ARCHIVED", version: { increment: 1 } },
            });
        }
        if (row.status === "ACTIVE")
          for (const scheduleId of ids) await generateSchedule(tx, scheduleId, now);
        return publicMedication(
          await tx.medication.findUniqueOrThrow({ where: { id }, include: medicationInclude }),
        );
      },
      { timeout: 30_000 },
    );
  }

  createSchedule(actor: string, id: string, dto: ScheduleDto, key?: string) {
    return this.db.$transaction(
      async (tx) => {
        const med = await this.medication(tx, actor, id, "MANAGE");
        const idem = await idempotency(tx, actor, "schedule:create", key, [id, dto]);
        if (idem.previous)
          return publicSchedule(
            await tx.medicationSchedule.findUniqueOrThrow({
              where: { id: idem.previous },
              include: scheduleInclude,
            }),
          );
        if (med.status !== "ACTIVE")
          throw familyError(400, "Medication must be active.", "INVALID_TRANSITION");
        const schedule = await this.addSchedule(tx, med, dto, await careNow(tx));
        await idem.complete(schedule.id);
        return schedule;
      },
      { timeout: 30_000 },
    );
  }

  private async schedule(
    tx: Prisma.TransactionClient,
    actor: string,
    id: string,
    scope: "VIEW" | "MANAGE",
  ) {
    const ref = await tx.medicationSchedule.findUnique({
      where: { id },
      select: { medicationId: true },
    });
    if (!ref) throw familyError(404, "Schedule not found.");
    const med = await this.medication(tx, actor, ref.medicationId, scope);
    return med.schedules.find((schedule) => schedule.id === id)!;
  }

  getSchedule(actor: string, id: string) {
    return this.db.$transaction(async (tx) =>
      publicSchedule(await this.schedule(tx, actor, id, "VIEW")),
    );
  }

  updateSchedule(
    actor: string,
    id: string,
    dto: ScheduleUpdateDto | { expectedVersion: number },
    status?: MedicationStatus,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const schedule = await this.schedule(tx, actor, id, "MANAGE");
        requireVersion(schedule.version, dto.expectedVersion);
        if (status) transition(schedule.status, status);
        else if (schedule.status === "ARCHIVED" || schedule.status === "ENDED")
          throw familyError(400, "Schedule cannot be edited.", "INVALID_TRANSITION");
        const now = await careNow(tx);
        let config = {};
        if ("recurrence" in dto) {
          const { times, recipients, ...fields } = await this.config(
            tx,
            schedule.workspaceId,
            schedule.parentId,
            dto,
          );
          config = fields;
          await tx.medicationScheduleTime.deleteMany({ where: { scheduleId: id } });
          await tx.scheduleFollowupRecipient.deleteMany({ where: { scheduleId: id } });
          await this.saveScheduleRelations(tx, id, times, recipients);
        }
        const row = await tx.medicationSchedule.update({
          where: { id },
          data: { ...config, status, version: { increment: 1 } },
          include: scheduleInclude,
        });
        await cancelFuture(tx, { scheduleId: id }, now);
        if (row.status === "ACTIVE") await generateSchedule(tx, id, now);
        else {
          await cancelAlerts(tx, { occurrence: { scheduleId: id } });
        }
        return publicSchedule(row);
      },
      { timeout: 30_000 },
    );
  }

  async visibleParents(tx: Prisma.TransactionClient, actor: string, workspaceId: string) {
    const member = await membership(tx, workspaceId, actor);
    const roleAllowsGrant = member.roles.some(
      ({ role }) => role === "ADMIN" || role === "CAREGIVER",
    );
    return tx.parentProfile.findMany({
      where: {
        workspaceId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        member: { status: "ACTIVE", roles: { some: { role: "PARENT" } } },
        OR: [
          { userId: actor },
          ...(roleAllowsGrant
            ? [
                {
                  accessGrants: {
                    some: {
                      granteeMemberId: member.id,
                      status: "ACTIVE" as const,
                      scopes: { has: "VIEW" as const },
                    },
                  },
                },
              ]
            : []),
        ],
      },
    });
  }

  workspaceSchedules(actor: string, workspaceId: string, query: FamilyPageQuery) {
    return this.db.$transaction(async (tx) => {
      await membership(tx, workspaceId, actor);
      await lockWorkspace(tx, workspaceId);
      const parents = await this.visibleParents(tx, actor, workspaceId);
      const where = { workspaceId, parentId: { in: parents.map(({ id }) => id) } };
      const args = pageArgs(query);
      await verifyCursor(args, (id) =>
        tx.medicationSchedule.findFirst({ where: { ...where, id }, select: { id: true } }),
      );
      return page(
        await tx.medicationSchedule.findMany({ ...args, where, include: scheduleInclude }),
        args.take,
        publicSchedule,
      );
    });
  }
}
