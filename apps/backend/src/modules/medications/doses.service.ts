import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { DoseOccurrence, Prisma } from "../../generated/prisma/client";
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
import type { DoseQuery, DoseResponseDto } from "./medication.dto";
import { MedicationsService, requireVersion } from "./medications.service";
import { careNow, cancelAlerts } from "./schedule-engine";
import { DAY, localClock } from "./schedule-clock";

export function currentDoseStatus(dose: DoseOccurrence, now: Date) {
  if (!["SCHEDULED", "DUE", "UNCONFIRMED"].includes(dose.status)) return dose.status;
  if (now < dose.scheduledAtUtc) return "SCHEDULED";
  return now >= dose.confirmationDeadline ? "UNCONFIRMED" : "DUE";
}
const viewDose = (dose: DoseOccurrence, now: Date) => ({
  ...dose,
  localDate: dose.localDate.toISOString().slice(0, 10),
  status: currentDoseStatus(dose, now),
  responseRequested: !gentle(dose),
});
function gentle(dose: DoseOccurrence) {
  const policy = dose.policySnapshot;
  return (
    typeof policy === "object" &&
    policy !== null &&
    !Array.isArray(policy) &&
    policy.mode === "GENTLE"
  );
}

export function isInResponseWindow(scheduledAt: Date, now: Date) {
  const elapsed = now.getTime() - scheduledAt.getTime();
  return elapsed >= 0 && elapsed <= 7 * DAY;
}

@Injectable()
export class DosesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: ParentAccessService,
    private readonly medications: MedicationsService,
  ) {}

  async withParent<T>(
    actor: string,
    id: string,
    run: (
      tx: Prisma.TransactionClient,
      parent: Awaited<ReturnType<ParentAccessService["requireScope"]>>,
      now: Date,
    ) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      const ref = await this.access.requireScope(tx, actor, id, "VIEW");
      await lockWorkspace(tx, ref.workspaceId);
      const parent = await this.access.requireScope(tx, actor, id, "VIEW");
      return run(tx, parent, await careNow(tx));
    });
  }

  private async withDose<T>(
    actor: string,
    id: string,
    run: (
      tx: Prisma.TransactionClient,
      dose: DoseOccurrence,
      now: Date,
      owner: string,
    ) => Promise<T>,
  ) {
    const ref = await this.db.doseOccurrence.findUnique({
      where: { id },
      select: { parentId: true },
    });
    if (!ref) throw familyError(404, "Dose not found.");
    return this.withParent(actor, ref.parentId, async (tx, parent, now) =>
      run(tx, await tx.doseOccurrence.findUniqueOrThrow({ where: { id } }), now, parent.userId),
    );
  }

  list(actor: string, parentId: string, query: DoseQuery) {
    return this.withParent(actor, parentId, async (tx, _parent, now) => {
      if (query.from && query.to && query.from > query.to)
        throw familyError(400, "Invalid date range.");
      const timed = ["SCHEDULED", "DUE", "UNCONFIRMED"].includes(query.status ?? "");
      const where: Prisma.DoseOccurrenceWhereInput = {
        parentId,
        localDate: {
          gte: query.from ? new Date(query.from) : undefined,
          lte: query.to ? new Date(query.to) : undefined,
        },
        status: timed
          ? { in: ["SCHEDULED", "DUE", "UNCONFIRMED"] }
          : (query.status ?? { not: "CANCELLED" }),
        ...(query.status === "SCHEDULED" ? { scheduledAtUtc: { gt: now } } : {}),
        ...(query.status === "DUE"
          ? { scheduledAtUtc: { lte: now }, confirmationDeadline: { gt: now } }
          : {}),
        ...(query.status === "UNCONFIRMED" ? { confirmationDeadline: { lte: now } } : {}),
      };
      const args = pageArgs(query);
      await verifyCursor(args, (id) =>
        tx.doseOccurrence.findFirst({ where: { ...where, id }, select: { id: true } }),
      );
      const rows = await tx.doseOccurrence.findMany({
        ...args,
        where,
        orderBy: [{ scheduledAtUtc: "desc" }, { id: "desc" }],
      });
      return page(rows, args.take, (row) => viewDose(row, now));
    });
  }

  get(actor: string, id: string) {
    return this.withDose(actor, id, async (tx, dose, now) => ({
      ...viewDose(dose, now),
      events: await tx.doseResponseEvent.findMany({
        where: { occurrenceId: id },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          action: true,
          previousStatus: true,
          clientOccurredAt: true,
          occurredAt: true,
        },
      }),
    }));
  }

  respond(actor: string, id: string, dto: DoseResponseDto, key?: string) {
    return this.withDose(actor, id, async (tx, dose, now, owner) => {
      if (owner !== actor) throw familyError(403, "Only the Parent may report a dose.");
      const idem = await idempotency(tx, actor, "dose:response", key, [id, dto]);
      const status = dto.action === "TAKEN" ? "TAKEN_REPORTED" : "SKIPPED_REPORTED";
      if (idem.previous) {
        const { eventId, version } = JSON.parse(idem.previous) as {
          eventId: string;
          version: number;
        };
        const event = await tx.doseResponseEvent.findUniqueOrThrow({ where: { id: eventId } });
        return { doseId: id, status, version, eventId, occurredAt: event.occurredAt };
      }
      if (dose.status === "CANCELLED" || !isInResponseWindow(dose.scheduledAtUtc, now))
        throw familyError(422, "Dose is outside the response window.", "OUTSIDE_RESPONSE_WINDOW");
      let version = dose.version;
      let event;
      if (dose.status === status) {
        event = await tx.doseResponseEvent.findFirstOrThrow({
          where: { occurrenceId: id, action: dto.action },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        });
      } else {
        requireVersion(dose.version, dto.expectedVersion);
        event = await tx.doseResponseEvent.create({
          data: {
            workspaceId: dose.workspaceId,
            occurrenceId: id,
            actorUserId: actor,
            action: dto.action,
            previousStatus: currentDoseStatus(dose, now),
            occurredAt: now,
            clientOccurredAt: dto.clientOccurredAt ? new Date(dto.clientOccurredAt) : undefined,
            idempotencyKey: key!,
          },
        });
        version += 1;
        await tx.doseOccurrence.update({ where: { id }, data: { status, version } });
        await cancelAlerts(tx, { subjectId: id });
      }
      await idem.complete(JSON.stringify({ eventId: event.id, version }));
      return { doseId: id, status, version, eventId: event.id, occurredAt: event.occurredAt };
    });
  }

  private async summary(
    tx: Prisma.TransactionClient,
    parent: { id: string; timezone: string },
    now: Date,
    requested?: string,
  ) {
    const { id: parentId, timezone } = parent;
    const clock = localClock(timezone);
    const date = requested ?? clock.date(now.getTime());
    const midnightUtc = Date.parse(date + "T00:00:00Z");
    const candidates = await tx.doseOccurrence.findMany({
      where: {
        parentId,
        scheduledAtUtc: { gte: new Date(midnightUtc - DAY), lt: new Date(midnightUtc + 2 * DAY) },
        status: { not: "CANCELLED" },
      },
      orderBy: [{ scheduledAtUtc: "asc" }, { id: "asc" }],
    });
    const rows = candidates.filter((dose) => clock.date(dose.scheduledAtUtc.getTime()) === date);
    const counts = {
      total: rows.length,
      upcoming: 0,
      due: 0,
      takenReported: 0,
      skippedReported: 0,
      unconfirmed: 0,
      noResponseRequested: 0,
    };
    const needsAttention = [];
    for (const dose of rows) {
      switch (currentDoseStatus(dose, now)) {
        case "SCHEDULED":
          counts.upcoming++;
          break;
        case "DUE":
          counts.due++;
          break;
        case "TAKEN_REPORTED":
          counts.takenReported++;
          break;
        case "SKIPPED_REPORTED":
          counts.skippedReported++;
          needsAttention.push(viewDose(dose, now));
          break;
        case "UNCONFIRMED":
          if (gentle(dose)) counts.noResponseRequested++;
          else {
            counts.unconfirmed++;
            needsAttention.push(viewDose(dose, now));
          }
      }
    }
    const upcoming = await tx.doseOccurrence.findMany({
      where: { parentId, status: "SCHEDULED", scheduledAtUtc: { gt: now } },
      take: 20,
      orderBy: [{ scheduledAtUtc: "asc" }, { id: "asc" }],
    });
    return {
      parentId,
      date,
      timezone,
      counts,
      needsAttention,
      upcomingDoses: upcoming.map((dose) => viewDose(dose, now)),
      doses: rows.map((dose) => viewDose(dose, now)),
    };
  }

  dashboard(actor: string, parentId: string, date?: string) {
    return this.withParent(actor, parentId, (tx, parent, now) =>
      this.summary(tx, parent, now, date),
    );
  }
  workspaceDashboard(actor: string, workspaceId: string, date?: string) {
    return this.db.$transaction(async (tx) => {
      await membership(tx, workspaceId, actor);
      await lockWorkspace(tx, workspaceId);
      const now = await careNow(tx);
      const parents = await this.medications.visibleParents(tx, actor, workspaceId);
      const summaries = [];
      for (const parent of parents) summaries.push(await this.summary(tx, parent, now, date));
      return { workspaceId, parents: summaries };
    });
  }
}
