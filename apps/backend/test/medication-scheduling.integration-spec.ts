import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseDotEnv } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  DoseOccurrenceStatus,
  DoseResponseAction,
  MedicationScheduleStatus,
  MedicationStatus,
  RecurrenceType,
  ReminderMode,
} from "../src/generated/prisma/enums";

function assertIsolatedTestDatabase(testDatabaseUrl: string | undefined): string {
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated local test database");
  }

  const testUrl = new URL(testDatabaseUrl);
  const testDatabaseName = decodeURIComponent(testUrl.pathname.slice(1));
  if (!testDatabaseName.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL database name must end in _test");
  }

  const backendEnvPath = resolve(__dirname, "../.env");
  try {
    const developmentUrl = parseDotEnv(readFileSync(backendEnvPath, "utf8")).DATABASE_URL;
    if (developmentUrl) {
      const development = new URL(developmentUrl);
      if (
        development.hostname === testUrl.hostname &&
        development.port === testUrl.port &&
        development.pathname === testUrl.pathname
      ) {
        throw new Error("TEST_DATABASE_URL must not point to the development database");
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("TEST_DATABASE_URL")) {
      throw error;
    }
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  return testDatabaseUrl;
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL),
  }),
});

type Tenant = {
  userId: string;
  workspaceId: string;
  memberId: string;
  parentId: string;
};

type ScheduleOverrides = {
  recurrenceType?: RecurrenceType;
  weekdays?: number[];
  timezone?: string;
  startDate?: Date;
  endDate?: Date | null;
  mode?: ReminderMode;
  graceMinutes?: number | null;
  repeatEnabled?: boolean;
  repeatMinutes?: number | null;
  status?: MedicationScheduleStatus;
  version?: number;
};

describe("medication, schedule, and dose schema integration", () => {
  const ids = {
    events: [] as string[],
    occurrences: [] as string[],
    recipients: [] as string[],
    scheduleTimes: [] as string[],
    schedules: [] as string[],
    medications: [] as string[],
    parents: [] as string[],
    members: [] as string[],
    workspaces: [] as string[],
    users: [] as string[],
  };

  afterEach(async () => {
    if (ids.events.length) {
      await prisma.doseResponseEvent.deleteMany({
        where: { id: { in: ids.events.splice(0) } },
      });
    }
    if (ids.occurrences.length) {
      await prisma.doseOccurrence.deleteMany({
        where: { id: { in: ids.occurrences.splice(0) } },
      });
    }
    if (ids.recipients.length) {
      await prisma.scheduleFollowupRecipient.deleteMany({
        where: { id: { in: ids.recipients.splice(0) } },
      });
    }
    if (ids.scheduleTimes.length) {
      await prisma.medicationScheduleTime.deleteMany({
        where: { id: { in: ids.scheduleTimes.splice(0) } },
      });
    }
    if (ids.schedules.length) {
      await prisma.medicationSchedule.deleteMany({
        where: { id: { in: ids.schedules.splice(0) } },
      });
    }
    if (ids.medications.length) {
      await prisma.medication.deleteMany({
        where: { id: { in: ids.medications.splice(0) } },
      });
    }
    if (ids.parents.length) {
      await prisma.parentProfile.deleteMany({
        where: { id: { in: ids.parents.splice(0) } },
      });
    }
    if (ids.members.length) {
      await prisma.workspaceMember.deleteMany({
        where: { id: { in: ids.members.splice(0) } },
      });
    }
    if (ids.workspaces.length) {
      await prisma.familyWorkspace.deleteMany({
        where: { id: { in: ids.workspaces.splice(0) } },
      });
    }
    if (ids.users.length) {
      await prisma.user.deleteMany({ where: { id: { in: ids.users.splice(0) } } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function createUser(): Promise<string> {
    const user = await prisma.user.create({
      data: { email: `medication-${randomUUID()}@example.test` },
    });
    ids.users.push(user.id);
    return user.id;
  }

  async function createTenant(): Promise<Tenant> {
    const userId = await createUser();
    const workspace = await prisma.familyWorkspace.create({
      data: { name: `Workspace ${randomUUID()}`, createdBy: userId },
    });
    ids.workspaces.push(workspace.id);
    const member = await prisma.workspaceMember.create({
      data: { workspaceId: workspace.id, userId },
    });
    ids.members.push(member.id);
    const parent = await prisma.parentProfile.create({
      data: {
        workspaceId: workspace.id,
        memberId: member.id,
        userId,
        timezone: "Asia/Kolkata",
      },
    });
    ids.parents.push(parent.id);
    return { userId, workspaceId: workspace.id, memberId: member.id, parentId: parent.id };
  }

  async function createMember(workspaceId: string): Promise<{ id: string; userId: string }> {
    const userId = await createUser();
    const member = await prisma.workspaceMember.create({
      data: { workspaceId, userId },
    });
    ids.members.push(member.id);
    return member;
  }

  async function createParentInWorkspace(workspaceId: string): Promise<string> {
    const member = await createMember(workspaceId);
    const parent = await prisma.parentProfile.create({
      data: {
        workspaceId,
        memberId: member.id,
        userId: member.userId,
        timezone: "Asia/Kolkata",
      },
    });
    ids.parents.push(parent.id);
    return parent.id;
  }

  async function createMedication(
    tenant: Tenant,
    overrides: {
      parentId?: string;
      workspaceId?: string;
      status?: MedicationStatus;
      version?: number;
    } = {},
  ) {
    const medication = await prisma.medication.create({
      data: {
        workspaceId: overrides.workspaceId ?? tenant.workspaceId,
        parentId: overrides.parentId ?? tenant.parentId,
        name: `Medication ${randomUUID()}`,
        doseInstructions: "As prescribed",
        notes: "Integration fixture",
        status: overrides.status ?? MedicationStatus.ACTIVE,
        version: overrides.version ?? 1,
      },
    });
    ids.medications.push(medication.id);
    return medication;
  }

  async function createSchedule(
    workspaceId: string,
    medicationId: string,
    parentId: string,
    overrides: ScheduleOverrides = {},
  ) {
    const schedule = await prisma.medicationSchedule.create({
      data: {
        workspaceId,
        medicationId,
        parentId,
        recurrenceType: overrides.recurrenceType ?? RecurrenceType.DAILY,
        weekdays: overrides.weekdays ?? [],
        timezone: overrides.timezone ?? "Asia/Kolkata",
        startDate: overrides.startDate ?? new Date("2026-12-06T00:00:00.000Z"),
        endDate: overrides.endDate,
        mode: overrides.mode ?? ReminderMode.GENTLE,
        graceMinutes: overrides.graceMinutes ?? null,
        repeatEnabled: overrides.repeatEnabled ?? false,
        repeatMinutes: overrides.repeatMinutes ?? null,
        status: overrides.status ?? MedicationScheduleStatus.ACTIVE,
        version: overrides.version ?? 1,
      },
    });
    ids.schedules.push(schedule.id);
    return schedule;
  }

  async function createOccurrence(
    workspaceId: string,
    parentId: string,
    scheduleId: string,
    overrides: {
      scheduleVersion?: number;
      version?: number;
      scheduledAtUtc?: Date;
      status?: DoseOccurrenceStatus;
    } = {},
  ) {
    const occurrence = await prisma.doseOccurrence.create({
      data: {
        workspaceId,
        parentId,
        scheduleId,
        scheduledAtUtc: overrides.scheduledAtUtc ?? new Date("2026-12-07T04:30:00.000Z"),
        localDate: new Date("2026-12-07T00:00:00.000Z"),
        timezone: "Asia/Kolkata",
        scheduleVersion: overrides.scheduleVersion ?? 1,
        version: overrides.version ?? 1,
        status: overrides.status ?? DoseOccurrenceStatus.SCHEDULED,
        confirmationDeadline: new Date("2026-12-07T05:00:00.000Z"),
        medicationSnapshot: {
          name: "Snapshot medication",
          doseInstructions: "Snapshot instructions",
        },
        policySnapshot: { mode: "GENTLE", repeatEnabled: false },
      },
    });
    ids.occurrences.push(occurrence.id);
    return occurrence;
  }

  it("stores medication lifecycle states and enforces parent ownership and positive versions", async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();

    for (const status of [
      MedicationStatus.ACTIVE,
      MedicationStatus.PAUSED,
      MedicationStatus.ARCHIVED,
    ]) {
      await createMedication(tenantA, { status });
    }

    await expect(
      prisma.medication.create({
        data: {
          workspaceId: tenantA.workspaceId,
          parentId: tenantB.parentId,
          name: "Cross-workspace",
          doseInstructions: "As prescribed",
          status: MedicationStatus.ACTIVE,
          version: 1,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    await expect(
      prisma.medication.create({
        data: {
          workspaceId: tenantA.workspaceId,
          parentId: tenantA.parentId,
          name: "Invalid version",
          doseInstructions: "As prescribed",
          status: MedicationStatus.ACTIVE,
          version: 0,
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.medication.findMany({ where: { workspaceId: tenantA.workspaceId } }),
    ).resolves.toHaveLength(3);
  });

  it("enforces recurrence, date, reminder, and repeat configuration checks", async () => {
    const tenant = await createTenant();
    const medication = await createMedication(tenant);
    const differentParentInSameWorkspace = await createParentInWorkspace(tenant.workspaceId);

    await expect(
      createSchedule(tenant.workspaceId, medication.id, differentParentInSameWorkspace),
    ).rejects.toMatchObject({ code: "P2003" });

    const daily = await createSchedule(tenant.workspaceId, medication.id, tenant.parentId, {
      timezone: "Asia/Kolkata",
    });
    const weekly = await createSchedule(tenant.workspaceId, medication.id, tenant.parentId, {
      recurrenceType: RecurrenceType.WEEKLY,
      weekdays: [1, 3, 7],
    });
    const confirmationSchedule = await createSchedule(
      tenant.workspaceId,
      medication.id,
      tenant.parentId,
      {
        mode: ReminderMode.CONFIRMATION_REQUESTED,
        repeatEnabled: true,
        repeatMinutes: 29,
      },
    );
    const followupSchedule = await createSchedule(
      tenant.workspaceId,
      medication.id,
      tenant.parentId,
      {
        mode: ReminderMode.FAMILY_FOLLOWUP,
        graceMinutes: 30,
        repeatEnabled: true,
        repeatMinutes: 10,
      },
    );
    const otherScheduleStatuses = [
      MedicationScheduleStatus.PAUSED,
      MedicationScheduleStatus.ENDED,
      MedicationScheduleStatus.ARCHIVED,
    ];
    for (const status of otherScheduleStatuses) {
      await createSchedule(tenant.workspaceId, medication.id, tenant.parentId, { status });
    }

    expect(daily.weekdays).toEqual([]);
    expect(weekly.weekdays).toEqual([1, 3, 7]);
    expect(daily.timezone).toBe("Asia/Kolkata");
    expect(daily.startDate.toISOString().slice(0, 10)).toBe("2026-12-06");
    expect(confirmationSchedule.repeatMinutes).toBe(29);
    expect(followupSchedule.graceMinutes).toBe(30);

    const invalidSchedules: ScheduleOverrides[] = [
      { endDate: new Date("2026-12-05T00:00:00.000Z") },
      { recurrenceType: RecurrenceType.WEEKLY, weekdays: [] },
      { recurrenceType: RecurrenceType.WEEKLY, weekdays: [1, 1] },
      { recurrenceType: RecurrenceType.WEEKLY, weekdays: [0] },
      { recurrenceType: RecurrenceType.DAILY, weekdays: [1] },
      { version: 0 },
      { mode: ReminderMode.GENTLE, repeatEnabled: true, repeatMinutes: 10 },
      {
        mode: ReminderMode.CONFIRMATION_REQUESTED,
        repeatEnabled: true,
        repeatMinutes: 30,
      },
      {
        mode: ReminderMode.FAMILY_FOLLOWUP,
        graceMinutes: 45,
      },
      {
        mode: ReminderMode.FAMILY_FOLLOWUP,
        graceMinutes: 30,
        repeatEnabled: true,
        repeatMinutes: 30,
      },
      {
        mode: ReminderMode.CONFIRMATION_REQUESTED,
        graceMinutes: 30,
      },
    ];

    for (const overrides of invalidSchedules) {
      await expect(
        createSchedule(tenant.workspaceId, medication.id, tenant.parentId, overrides),
      ).rejects.toThrow();
    }
  });

  it("enforces recurrence weekday constraints for NULL arrays and elements in PostgreSQL", async () => {
    const tenant = await createTenant();
    const medication = await createMedication(tenant);
    const daily = await createSchedule(tenant.workspaceId, medication.id, tenant.parentId);
    const weekly = await createSchedule(tenant.workspaceId, medication.id, tenant.parentId, {
      recurrenceType: RecurrenceType.WEEKLY,
      weekdays: [1, 3, 7],
    });

    expect(daily.weekdays).toEqual([]);
    expect(weekly.weekdays).toEqual([1, 3, 7]);

    const invalidWeekdayArrays: Array<{
      recurrenceType: RecurrenceType;
      weekdays: Array<number | null> | null;
    }> = [
      { recurrenceType: RecurrenceType.DAILY, weekdays: null },
      { recurrenceType: RecurrenceType.WEEKLY, weekdays: null },
      { recurrenceType: RecurrenceType.DAILY, weekdays: [null] },
      { recurrenceType: RecurrenceType.WEEKLY, weekdays: [1, null] },
    ];

    for (const { recurrenceType, weekdays } of invalidWeekdayArrays) {
      const scheduleId = randomUUID();
      ids.schedules.push(scheduleId);

      await expect(
        prisma.$executeRaw`
          INSERT INTO "medication_schedules" (
            "id", "workspace_id", "medication_id", "parent_id", "recurrence_type",
            "weekdays", "timezone", "start_date", "mode", "grace_minutes",
            "repeat_enabled", "repeat_minutes", "status", "version"
          ) VALUES (
            ${scheduleId}::uuid,
            ${tenant.workspaceId}::uuid,
            ${medication.id}::uuid,
            ${tenant.parentId}::uuid,
            ${recurrenceType}::"recurrence_type",
            ${weekdays}::integer[],
            'Asia/Kolkata',
            DATE '2026-12-06',
            'GENTLE',
            NULL,
            false,
            NULL,
            'ACTIVE',
            1
          )
        `,
      ).rejects.toThrow();
    }
  });

  it("rejects 24:00 local times and deadlines before scheduled instants", async () => {
    const tenant = await createTenant();
    const medication = await createMedication(tenant);
    const schedule = await createSchedule(tenant.workspaceId, medication.id, tenant.parentId);

    const scheduleTimeId = randomUUID();
    ids.scheduleTimes.push(scheduleTimeId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "medication_schedule_times" ("id", "workspace_id", "schedule_id", "local_time")
        VALUES (
          ${scheduleTimeId}::uuid,
          ${tenant.workspaceId}::uuid,
          ${schedule.id}::uuid,
          TIME '24:00:00'
        )
      `,
    ).rejects.toThrow();

    const occurrenceId = randomUUID();
    ids.occurrences.push(occurrenceId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "dose_occurrences" (
          "id", "workspace_id", "parent_id", "schedule_id", "scheduled_at_utc",
          "local_date", "timezone", "schedule_version", "version", "status",
          "confirmation_deadline", "medication_snapshot", "policy_snapshot"
        ) VALUES (
          ${occurrenceId}::uuid,
          ${tenant.workspaceId}::uuid,
          ${tenant.parentId}::uuid,
          ${schedule.id}::uuid,
          TIMESTAMPTZ '2026-12-07 04:30:00+00',
          DATE '2026-12-07',
          'Asia/Kolkata',
          1,
          1,
          'SCHEDULED',
          TIMESTAMPTZ '2026-12-07 04:29:59+00',
          '{"name":"Boundary test","doseInstructions":"As prescribed"}'::jsonb,
          '{"mode":"GENTLE"}'::jsonb
        )
      `,
    ).rejects.toThrow();
  });

  it("rejects cross-workspace medication references from schedules", async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const medicationB = await createMedication(tenantB);

    await expect(
      createSchedule(tenantA.workspaceId, medicationB.id, tenantB.parentId),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("stores distinct local times and rejects duplicates and cross-workspace schedules", async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const medicationA = await createMedication(tenantA);
    const medicationB = await createMedication(tenantB);
    const scheduleA = await createSchedule(tenantA.workspaceId, medicationA.id, tenantA.parentId);
    const scheduleB = await createSchedule(tenantB.workspaceId, medicationB.id, tenantB.parentId);

    const nine = new Date("1970-01-01T09:00:00.000Z");
    const twentyOneThirty = new Date("1970-01-01T21:30:00.000Z");
    const first = await prisma.medicationScheduleTime.create({
      data: { workspaceId: tenantA.workspaceId, scheduleId: scheduleA.id, localTime: nine },
    });
    ids.scheduleTimes.push(first.id);
    const second = await prisma.medicationScheduleTime.create({
      data: {
        workspaceId: tenantA.workspaceId,
        scheduleId: scheduleA.id,
        localTime: twentyOneThirty,
      },
    });
    ids.scheduleTimes.push(second.id);

    const persisted = await prisma.medicationScheduleTime.findMany({
      where: { workspaceId: tenantA.workspaceId, scheduleId: scheduleA.id },
      orderBy: { localTime: "asc" },
    });
    expect(persisted).toHaveLength(2);
    expect(persisted[0].localTime.toISOString().slice(11, 16)).toBe("09:00");
    expect(persisted[1].localTime.toISOString().slice(11, 16)).toBe("21:30");

    await expect(
      prisma.medicationScheduleTime.create({
        data: {
          workspaceId: tenantA.workspaceId,
          scheduleId: scheduleA.id,
          localTime: nine,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.medicationScheduleTime.create({
        data: {
          workspaceId: tenantA.workspaceId,
          scheduleId: scheduleB.id,
          localTime: nine,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.medicationScheduleTime.create({
        data: {
          workspaceId: tenantA.workspaceId,
          scheduleId: scheduleA.id,
          localTime: new Date("1970-01-01T09:00:30.000Z"),
        },
      }),
    ).rejects.toThrow();
  });

  it("stores distinct follow-up recipients and rejects duplicate or cross-workspace links", async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const medicationA = await createMedication(tenantA);
    const medicationB = await createMedication(tenantB);
    const scheduleA = await createSchedule(tenantA.workspaceId, medicationA.id, tenantA.parentId, {
      mode: ReminderMode.FAMILY_FOLLOWUP,
      graceMinutes: 30,
    });
    const scheduleB = await createSchedule(tenantB.workspaceId, medicationB.id, tenantB.parentId, {
      mode: ReminderMode.FAMILY_FOLLOWUP,
      graceMinutes: 30,
    });
    const secondMemberA = await createMember(tenantA.workspaceId);

    for (const memberId of [tenantA.memberId, secondMemberA.id]) {
      const recipient = await prisma.scheduleFollowupRecipient.create({
        data: { workspaceId: tenantA.workspaceId, scheduleId: scheduleA.id, memberId },
      });
      ids.recipients.push(recipient.id);
    }

    await expect(
      prisma.scheduleFollowupRecipient.create({
        data: {
          workspaceId: tenantA.workspaceId,
          scheduleId: scheduleA.id,
          memberId: tenantA.memberId,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.scheduleFollowupRecipient.create({
        data: {
          workspaceId: tenantA.workspaceId,
          scheduleId: scheduleA.id,
          memberId: tenantB.memberId,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.scheduleFollowupRecipient.create({
        data: {
          workspaceId: tenantA.workspaceId,
          scheduleId: scheduleB.id,
          memberId: tenantA.memberId,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("persists occurrence dates, versions, JSON snapshots, and unique schedule instants", async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const medication = await createMedication(tenantA);
    const schedule = await createSchedule(tenantA.workspaceId, medication.id, tenantA.parentId);
    const otherParentInWorkspace = await createParentInWorkspace(tenantA.workspaceId);
    const occurrence = await createOccurrence(tenantA.workspaceId, tenantA.parentId, schedule.id, {
      scheduleVersion: 4,
      version: 2,
    });

    expect(occurrence.scheduledAtUtc.toISOString()).toBe("2026-12-07T04:30:00.000Z");
    expect(occurrence.localDate.toISOString().slice(0, 10)).toBe("2026-12-07");
    expect(occurrence.scheduleVersion).toBe(4);
    expect(occurrence.version).toBe(2);
    expect(occurrence.medicationSnapshot).toMatchObject({
      name: "Snapshot medication",
    });
    expect(occurrence.policySnapshot).toMatchObject({ mode: "GENTLE" });

    const remainingStatuses = [
      DoseOccurrenceStatus.DUE,
      DoseOccurrenceStatus.UNCONFIRMED,
      DoseOccurrenceStatus.TAKEN_REPORTED,
      DoseOccurrenceStatus.SKIPPED_REPORTED,
      DoseOccurrenceStatus.CANCELLED,
    ];
    for (const [index, status] of remainingStatuses.entries()) {
      await createOccurrence(tenantA.workspaceId, tenantA.parentId, schedule.id, {
        status,
        scheduledAtUtc: new Date(`2026-12-07T04:${31 + index}:00.000Z`),
      });
    }

    await expect(
      createOccurrence(tenantA.workspaceId, tenantA.parentId, schedule.id),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      createOccurrence(tenantA.workspaceId, tenantA.parentId, schedule.id, {
        scheduleVersion: 0,
      }),
    ).rejects.toThrow();
    await expect(
      createOccurrence(tenantA.workspaceId, tenantA.parentId, schedule.id, { version: 0 }),
    ).rejects.toThrow();
    await expect(
      createOccurrence(tenantA.workspaceId, otherParentInWorkspace, schedule.id, {
        scheduledAtUtc: new Date("2026-12-07T04:40:00.000Z"),
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      createOccurrence(tenantA.workspaceId, tenantB.parentId, schedule.id, {
        scheduledAtUtc: new Date("2026-12-07T04:41:00.000Z"),
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    const medicationB = await createMedication(tenantB);
    const scheduleB = await createSchedule(tenantB.workspaceId, medicationB.id, tenantB.parentId);
    await expect(
      createOccurrence(tenantA.workspaceId, tenantA.parentId, scheduleB.id),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("preserves TAKEN and SKIPPED response history without cascade deletion", async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    const medicationA = await createMedication(tenantA);
    const scheduleA = await createSchedule(tenantA.workspaceId, medicationA.id, tenantA.parentId);
    const occurrence = await createOccurrence(tenantA.workspaceId, tenantA.parentId, scheduleA.id);

    const taken = await prisma.doseResponseEvent.create({
      data: {
        workspaceId: tenantA.workspaceId,
        occurrenceId: occurrence.id,
        actorUserId: tenantA.userId,
        action: DoseResponseAction.TAKEN,
        previousStatus: DoseOccurrenceStatus.DUE,
        idempotencyKey: `response-${randomUUID()}`,
      },
    });
    ids.events.push(taken.id);

    const skippedIdempotencyKey = `response-${randomUUID()}`;
    const skipped = await prisma.doseResponseEvent.create({
      data: {
        workspaceId: tenantA.workspaceId,
        occurrenceId: occurrence.id,
        actorUserId: tenantA.userId,
        action: DoseResponseAction.SKIPPED,
        previousStatus: DoseOccurrenceStatus.TAKEN_REPORTED,
        idempotencyKey: skippedIdempotencyKey,
      },
    });
    ids.events.push(skipped.id);

    await expect(
      prisma.doseResponseEvent.create({
        data: {
          workspaceId: tenantA.workspaceId,
          occurrenceId: occurrence.id,
          actorUserId: tenantA.userId,
          action: DoseResponseAction.SKIPPED,
          idempotencyKey: skippedIdempotencyKey,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    await expect(
      prisma.doseResponseEvent.create({
        data: {
          workspaceId: tenantB.workspaceId,
          occurrenceId: occurrence.id,
          actorUserId: tenantB.userId,
          action: DoseResponseAction.TAKEN,
          idempotencyKey: `cross-${randomUUID()}`,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    await prisma.doseOccurrence.update({
      where: { id: occurrence.id },
      data: { status: DoseOccurrenceStatus.TAKEN_REPORTED, version: 2 },
    });
    await expect(prisma.doseOccurrence.delete({ where: { id: occurrence.id } })).rejects.toThrow();

    const history = await prisma.doseResponseEvent.findMany({
      where: { occurrenceId: occurrence.id },
      orderBy: { occurredAt: "asc" },
    });
    expect(history).toHaveLength(2);
    expect(history.map((event) => event.action)).toEqual([
      DoseResponseAction.TAKEN,
      DoseResponseAction.SKIPPED,
    ]);
  });
});
