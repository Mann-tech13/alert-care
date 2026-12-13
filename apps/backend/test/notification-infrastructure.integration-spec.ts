import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseDotEnv } from "dotenv";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { RequestContextStore } from "../src/common/context/request-context";
import { StructuredLogger } from "../src/common/logging/structured-logger";
import type { PrismaService } from "../src/database/prisma.service";
import type { AuthenticatedSessionContext } from "../src/modules/auth/sessions/authenticated-session-context";
import { SessionRevocationService } from "../src/modules/auth/sessions/session-revocation.service";
import {
  AlertIntentStatus,
  AlertKind,
  AlertSubjectType,
  BackgroundJobState,
  BackgroundJobType,
  DeviceInstallationStatus,
  DoseOccurrenceStatus,
  MedicationScheduleStatus,
  MedicationStatus,
  NotificationAttemptStatus,
  RecurrenceType,
  ReminderMode,
  WorkspaceStatus,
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

const testDatabaseUrl = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL);
const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: testDatabaseUrl,
  }),
});

async function waitForLockWait(observer: Client, waitingPid: number): Promise<void> {
  const deadline = Date.now() + 3_000;

  while (Date.now() < deadline) {
    const result = await observer.query<{ wait_event_type: string | null }>(
      "SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1",
      [waitingPid],
    );
    if (result.rows[0]?.wait_event_type === "Lock") {
      return;
    }

    await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 25));
  }

  throw new Error(`PostgreSQL connection ${waitingPid} did not enter a lock wait`);
}

async function beginBoundedTransaction(client: Client): Promise<void> {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '4s'");
  await client.query("SET LOCAL statement_timeout = '8s'");
}

type Tenant = {
  userId: string;
  workspaceId: string;
  memberId: string;
  parentId: string;
  medicationId: string;
  scheduleId: string;
};

type Occurrence = {
  id: string;
  scheduledAtUtc: Date;
};

describe("alert, notification, job, audit, and idempotency schema integration", () => {
  const ids = {
    attempts: [] as string[],
    alerts: [] as string[],
    audits: [] as string[],
    devices: [] as string[],
    idempotencyRecords: [] as string[],
    jobs: [] as string[],
    occurrences: [] as string[],
    parents: [] as string[],
    preferences: [] as string[],
    schedules: [] as string[],
    sessions: [] as string[],
    medications: [] as string[],
    members: [] as string[],
    workspaces: [] as string[],
    users: [] as string[],
  };

  afterEach(async () => {
    if (ids.attempts.length) {
      await prisma.notificationAttempt.deleteMany({
        where: { id: { in: ids.attempts.splice(0) } },
      });
    }
    if (ids.jobs.length) {
      await prisma.backgroundJob.deleteMany({ where: { id: { in: ids.jobs.splice(0) } } });
    }
    if (ids.idempotencyRecords.length) {
      await prisma.idempotencyRecord.deleteMany({
        where: { id: { in: ids.idempotencyRecords.splice(0) } },
      });
    }
    if (ids.audits.length) {
      await prisma.auditEvent.deleteMany({ where: { id: { in: ids.audits.splice(0) } } });
    }
    if (ids.alerts.length) {
      await prisma.alertIntent.deleteMany({ where: { id: { in: ids.alerts.splice(0) } } });
    }
    if (ids.devices.length) {
      await prisma.deviceInstallation.deleteMany({ where: { id: { in: ids.devices.splice(0) } } });
    }
    if (ids.preferences.length) {
      await prisma.notificationPreference.deleteMany({
        where: { id: { in: ids.preferences.splice(0) } },
      });
    }
    if (ids.occurrences.length) {
      await prisma.doseOccurrence.deleteMany({
        where: { id: { in: ids.occurrences.splice(0) } },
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
      await prisma.parentProfile.deleteMany({ where: { id: { in: ids.parents.splice(0) } } });
    }
    if (ids.members.length) {
      await prisma.workspaceMember.deleteMany({ where: { id: { in: ids.members.splice(0) } } });
    }
    if (ids.workspaces.length) {
      await prisma.familyWorkspace.deleteMany({
        where: { id: { in: ids.workspaces.splice(0) } },
      });
    }
    if (ids.sessions.length) {
      await prisma.session.deleteMany({ where: { id: { in: ids.sessions.splice(0) } } });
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
      data: { email: `notification-${randomUUID()}@example.test` },
    });
    ids.users.push(user.id);
    return user.id;
  }

  async function createTenant(): Promise<Tenant> {
    const userId = await createUser();
    const workspace = await prisma.familyWorkspace.create({
      data: { name: `Notification workspace ${randomUUID()}`, createdBy: userId },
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
        timezone: "UTC",
      },
    });
    ids.parents.push(parent.id);
    const medication = await prisma.medication.create({
      data: {
        workspaceId: workspace.id,
        parentId: parent.id,
        name: `Medication ${randomUUID()}`,
        doseInstructions: "Integration fixture",
        status: MedicationStatus.ACTIVE,
        version: 1,
      },
    });
    ids.medications.push(medication.id);
    const schedule = await prisma.medicationSchedule.create({
      data: {
        workspaceId: workspace.id,
        medicationId: medication.id,
        parentId: parent.id,
        recurrenceType: RecurrenceType.DAILY,
        weekdays: [],
        timezone: "UTC",
        startDate: new Date("2030-12-31T00:00:00.000Z"),
        mode: ReminderMode.GENTLE,
        repeatEnabled: false,
        status: MedicationScheduleStatus.ACTIVE,
        version: 1,
      },
    });
    ids.schedules.push(schedule.id);
    return {
      userId,
      workspaceId: workspace.id,
      memberId: member.id,
      parentId: parent.id,
      medicationId: medication.id,
      scheduleId: schedule.id,
    };
  }

  async function createOccurrence(tenant: Tenant, offset = 0): Promise<Occurrence> {
    const scheduledAtUtc = new Date(Date.UTC(2031, 0, 1, 12 + offset));
    const occurrence = await prisma.doseOccurrence.create({
      data: {
        workspaceId: tenant.workspaceId,
        parentId: tenant.parentId,
        scheduleId: tenant.scheduleId,
        scheduledAtUtc,
        localDate: new Date("2031-01-01T00:00:00.000Z"),
        timezone: "UTC",
        scheduleVersion: 1,
        version: 1,
        status: DoseOccurrenceStatus.SCHEDULED,
        confirmationDeadline: new Date(scheduledAtUtc.getTime() + 30 * 60 * 1000),
        medicationSnapshot: { name: "Fixture medication" },
        policySnapshot: { mode: "GENTLE" },
      },
    });
    ids.occurrences.push(occurrence.id);
    return { id: occurrence.id, scheduledAtUtc };
  }

  async function createAlert(
    tenant: Tenant,
    occurrence: Occurrence,
    overrides: {
      kind?: AlertKind;
      status?: AlertIntentStatus;
      occurrenceVersion?: number;
      dedupeKey?: string;
      dueAt?: Date;
      expiresAt?: Date;
    } = {},
  ) {
    const dueAt = overrides.dueAt ?? occurrence.scheduledAtUtc;
    const alert = await prisma.alertIntent.create({
      data: {
        workspaceId: tenant.workspaceId,
        subjectType: AlertSubjectType.DOSE,
        subjectId: occurrence.id,
        recipientUserId: tenant.userId,
        kind: overrides.kind ?? AlertKind.INITIAL,
        dueAt,
        expiresAt: overrides.expiresAt ?? new Date(dueAt.getTime() + 60 * 60 * 1000),
        dedupeKey: overrides.dedupeKey ?? `alert:${randomUUID()}`,
        occurrenceVersion: overrides.occurrenceVersion ?? 1,
        status: overrides.status ?? AlertIntentStatus.PENDING,
      },
    });
    ids.alerts.push(alert.id);
    return alert;
  }

  async function createSession(userId: string) {
    const session = await prisma.session.create({
      data: {
        userId,
        platform: "ANDROID",
        tokenDigest: randomBytes(32).toString("hex"),
        refreshTokenDigest: randomBytes(32).toString("hex"),
        accessExpiresAt: new Date("2032-01-01T00:00:00.000Z"),
        expiresAt: new Date("2032-01-01T00:00:00.000Z"),
        lastSeenAt: new Date(),
      },
    });
    ids.sessions.push(session.id);
    return session;
  }

  async function createDevice(
    userId: string,
    sessionId: string,
    overrides: {
      installationKey?: string;
      status?: DeviceInstallationStatus;
      fcmTokenCiphertext?: Uint8Array<ArrayBuffer>;
      fcmTokenHmac?: Uint8Array<ArrayBuffer>;
    } = {},
  ) {
    const device = await prisma.deviceInstallation.create({
      data: {
        installationKey: overrides.installationKey ?? `installation:${randomUUID()}`,
        userId,
        sessionId,
        platform: "ANDROID",
        permissionStatus: "GRANTED",
        status: overrides.status ?? DeviceInstallationStatus.ACTIVE,
        lastSeenAt: new Date(),
        ...(overrides.fcmTokenCiphertext
          ? { fcmTokenCiphertext: overrides.fcmTokenCiphertext }
          : {}),
        ...(overrides.fcmTokenHmac ? { fcmTokenHmac: overrides.fcmTokenHmac } : {}),
      },
    });
    ids.devices.push(device.id);
    return device;
  }

  async function createJob(
    tenant: Tenant,
    alertIntentId: string,
    overrides: {
      state?: BackgroundJobState;
      attemptCount?: number;
      claimToken?: string | null;
      leaseUntil?: Date | null;
    } = {},
  ) {
    const state = overrides.state ?? BackgroundJobState.PENDING;
    const job = await prisma.backgroundJob.create({
      data: {
        workspaceId: tenant.workspaceId,
        alertIntentId,
        jobType: BackgroundJobType.DISPATCH_ALERT,
        dedupeKey: `DISPATCH_ALERT:${alertIntentId}`,
        dueAt: new Date("2031-01-01T12:00:00.000Z"),
        state,
        attemptCount: overrides.attemptCount ?? 0,
        claimToken:
          overrides.claimToken ?? (state === BackgroundJobState.PROCESSING ? randomUUID() : null),
        leaseUntil:
          overrides.leaseUntil ??
          (state === BackgroundJobState.PROCESSING ? new Date("2020-01-01T00:00:00.000Z") : null),
      },
    });
    ids.jobs.push(job.id);
    return job;
  }

  async function createAttempt(
    tenant: Tenant,
    alertIntentId: string,
    installationId: string,
    attemptNo: number,
    status: NotificationAttemptStatus,
  ) {
    const startedAt = new Date(Date.UTC(2031, 0, 1, 12, attemptNo));
    const attempt = await prisma.notificationAttempt.create({
      data: {
        workspaceId: tenant.workspaceId,
        alertIntentId,
        installationId,
        recipientUserId: tenant.userId,
        attemptNo,
        status,
        startedAt,
        finishedAt:
          status === NotificationAttemptStatus.CREATED
            ? null
            : new Date(startedAt.getTime() + 1000),
      },
    });
    ids.attempts.push(attempt.id);
    return attempt;
  }

  it("enforces alert identity, expiry, version, tenant references, and retained revisions", async () => {
    const tenant = await createTenant();
    const otherTenant = await createTenant();
    const kinds = [AlertKind.INITIAL, AlertKind.REPEAT, AlertKind.FAMILY_FOLLOWUP];
    const statuses = Object.values(AlertIntentStatus);
    const alerts = [];

    for (let index = 0; index < statuses.length; index += 1) {
      const occurrence = await createOccurrence(tenant, index);
      alerts.push(
        await createAlert(tenant, occurrence, {
          kind: kinds[index % kinds.length],
          status: statuses[index],
        }),
      );
    }

    expect(alerts.map(({ status }) => status)).toEqual(statuses);
    expect(alerts.map(({ kind }) => kind)).toEqual(
      statuses.map((_, index) => kinds[index % kinds.length]),
    );
    expect(alerts[0].expiresAt.getTime() - alerts[0].dueAt.getTime()).toBe(60 * 60 * 1000);

    await expect(
      createAlert(tenant, { id: alerts[0].subjectId, scheduledAtUtc: alerts[0].dueAt }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      createAlert(
        tenant,
        { id: alerts[1].subjectId, scheduledAtUtc: alerts[1].dueAt },
        {
          dedupeKey: alerts[0].dedupeKey,
        },
      ),
    ).rejects.toMatchObject({ code: "P2002" });

    const revisionTwo = await createAlert(
      tenant,
      { id: alerts[0].subjectId, scheduledAtUtc: alerts[0].dueAt },
      { occurrenceVersion: 2 },
    );
    await prisma.doseOccurrence.update({
      where: { id: alerts[0].subjectId },
      data: { version: 2 },
    });
    await expect(
      prisma.alertIntent.findUnique({ where: { id: alerts[0].id } }),
    ).resolves.toMatchObject({ occurrenceVersion: 1 });
    expect(revisionTwo.occurrenceVersion).toBe(2);

    const invalidVersionOccurrence = await createOccurrence(tenant, 20);
    const invalidVersionId = randomUUID();
    ids.alerts.push(invalidVersionId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "alert_intents"
          ("id", "workspace_id", "subject_type", "subject_id", "recipient_user_id", "kind",
           "due_at", "expires_at", "dedupe_key", "occurrence_version", "status")
        VALUES
          (${invalidVersionId}::uuid, ${tenant.workspaceId}::uuid, 'DOSE', ${invalidVersionOccurrence.id}::uuid,
           ${tenant.userId}::uuid, 'INITIAL', ${invalidVersionOccurrence.scheduledAtUtc}::timestamptz,
           ${new Date(invalidVersionOccurrence.scheduledAtUtc.getTime() + 60 * 60 * 1000)}::timestamptz,
           ${`invalid-version:${randomUUID()}`}, 0, 'PENDING')
      `,
    ).rejects.toThrow();

    const invalidExpiryOccurrence = await createOccurrence(tenant, 21);
    const invalidExpiryId = randomUUID();
    ids.alerts.push(invalidExpiryId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "alert_intents"
          ("id", "workspace_id", "subject_type", "subject_id", "recipient_user_id", "kind",
           "due_at", "expires_at", "dedupe_key", "occurrence_version", "status")
        VALUES
          (${invalidExpiryId}::uuid, ${tenant.workspaceId}::uuid, 'DOSE', ${invalidExpiryOccurrence.id}::uuid,
           ${tenant.userId}::uuid, 'INITIAL', ${invalidExpiryOccurrence.scheduledAtUtc}::timestamptz,
           ${new Date(invalidExpiryOccurrence.scheduledAtUtc.getTime() + 59 * 60 * 1000)}::timestamptz,
           ${`invalid-expiry:${randomUUID()}`}, 1, 'PENDING')
      `,
    ).rejects.toThrow();

    const otherOccurrence = await createOccurrence(otherTenant);
    const crossWorkspaceId = randomUUID();
    ids.alerts.push(crossWorkspaceId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "alert_intents"
          ("id", "workspace_id", "subject_type", "subject_id", "recipient_user_id", "kind",
           "due_at", "expires_at", "dedupe_key", "occurrence_version", "status")
        VALUES
          (${crossWorkspaceId}::uuid, ${tenant.workspaceId}::uuid, 'DOSE', ${otherOccurrence.id}::uuid,
           ${tenant.userId}::uuid, 'INITIAL', ${otherOccurrence.scheduledAtUtc}::timestamptz,
           ${new Date(otherOccurrence.scheduledAtUtc.getTime() + 60 * 60 * 1000)}::timestamptz,
           ${`cross-workspace:${randomUUID()}`}, 1, 'PENDING')
      `,
    ).rejects.toThrow();
  });

  it("enforces installation ownership, token uniqueness, and explicit preferences", async () => {
    const userId = await createUser();
    const sessionOne = await createSession(userId);
    const sessionTwo = await createSession(userId);
    const first = await createDevice(userId, sessionOne.id);
    const second = await createDevice(userId, sessionTwo.id);
    const inactive = await createDevice(userId, sessionOne.id, {
      status: DeviceInstallationStatus.INACTIVE,
    });
    expect(first.fcmTokenHmac).toBeNull();
    expect(second.fcmTokenHmac).toBeNull();
    expect(inactive.status).toBe(DeviceInstallationStatus.INACTIVE);
    expect(
      await prisma.deviceInstallation.count({
        where: { userId, status: DeviceInstallationStatus.ACTIVE },
      }),
    ).toBe(2);

    await expect(
      createDevice(userId, sessionOne.id, { installationKey: first.installationKey }),
    ).rejects.toMatchObject({ code: "P2002" });

    const otherUserId = await createUser();
    const otherSession = await createSession(otherUserId);
    await expect(createDevice(userId, otherSession.id)).rejects.toMatchObject({ code: "P2003" });

    const digest = new Uint8Array(randomBytes(32));
    await createDevice(userId, sessionOne.id, {
      fcmTokenCiphertext: new Uint8Array(randomBytes(48)),
      fcmTokenHmac: digest,
    });
    await expect(
      createDevice(userId, sessionTwo.id, {
        fcmTokenCiphertext: new Uint8Array(randomBytes(48)),
        fcmTokenHmac: digest,
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    const invalidTokenPairId = randomUUID();
    ids.devices.push(invalidTokenPairId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "device_installations"
          ("id", "installation_key", "user_id", "session_id", "platform",
           "fcm_token_ciphertext", "permission_status", "status", "last_seen_at")
        VALUES
          (${invalidTokenPairId}::uuid, ${`token-pair:${randomUUID()}`}, ${userId}::uuid,
           ${sessionOne.id}::uuid, 'ANDROID', ${randomBytes(48)}, 'GRANTED', 'ACTIVE', ${new Date()}::timestamptz)
      `,
    ).rejects.toThrow();

    const invalidHmacOnlyPairId = randomUUID();
    ids.devices.push(invalidHmacOnlyPairId);
    await expect(
      prisma.$executeRaw`
      INSERT INTO "device_installations"
        ("id", "installation_key", "user_id", "session_id", "platform",
         "fcm_token_hmac", "permission_status", "status", "last_seen_at")
      VALUES
        (${invalidHmacOnlyPairId}::uuid, ${`token-pair:${randomUUID()}`}, ${userId}::uuid,
         ${sessionOne.id}::uuid, 'ANDROID', ${randomBytes(32)}, 'GRANTED', 'ACTIVE', ${new Date()}::timestamptz)
      `,
    ).rejects.toThrow();

    const preference = await prisma.notificationPreference.create({
      data: { userId, soundEnabled: false, vibrationEnabled: true },
    });
    ids.preferences.push(preference.id);
    expect(preference.soundEnabled).toBe(false);
    expect(preference.vibrationEnabled).toBe(true);
    await expect(
      prisma.notificationPreference.create({
        data: { userId, soundEnabled: true, vibrationEnabled: false },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.notificationPreference.create({
        data: {
          userId: randomUUID(),
          soundEnabled: true,
          vibrationEnabled: true,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    const missingBooleansUserId = await createUser();
    const missingBooleansPreferenceId = randomUUID();
    ids.preferences.push(missingBooleansPreferenceId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "notification_preferences" ("id", "user_id")
        VALUES (${missingBooleansPreferenceId}::uuid, ${missingBooleansUserId}::uuid)
      `,
    ).rejects.toThrow();
  });

  it("serializes attempt insertion and device-owner reassignment in either transaction order", async () => {
    const tenant = await createTenant();
    const otherUserId = await createUser();
    const originalSession = await createSession(tenant.userId);
    const otherSession = await createSession(otherUserId);
    const installation = await createDevice(tenant.userId, originalSession.id);
    const occurrence = await createOccurrence(tenant);
    const alert = await createAlert(tenant, occurrence);
    const ownerConnection = new Client({ connectionString: testDatabaseUrl });
    const attemptConnection = new Client({ connectionString: testDatabaseUrl });
    let ownerTransactionOpen = false;
    let attemptTransactionOpen = false;

    const insertAttemptSql = `
      INSERT INTO "notification_attempts"
        ("id", "workspace_id", "alert_intent_id", "installation_id", "recipient_user_id",
         "attempt_no", "status", "started_at")
      VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, 'CREATED', $7::timestamptz)
    `;
    const insertAttempt = (id: string, attemptNo: number) =>
      attemptConnection.query(insertAttemptSql, [
        id,
        tenant.workspaceId,
        alert.id,
        installation.id,
        tenant.userId,
        attemptNo,
        new Date(),
      ]);
    const reassignToOtherUser = (client: Client) =>
      client.query(
        `UPDATE "device_installations"
         SET "user_id" = $1::uuid, "session_id" = $2::uuid, "updated_at" = CURRENT_TIMESTAMP
         WHERE "id" = $3::uuid`,
        [otherUserId, otherSession.id, installation.id],
      );

    const rejectedAttemptId = randomUUID();
    const historicalAttemptId = randomUUID();
    ids.attempts.push(rejectedAttemptId, historicalAttemptId);

    await Promise.all([ownerConnection.connect(), attemptConnection.connect()]);
    try {
      const ownerPid = (
        await ownerConnection.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
      ).rows[0].pid;
      const attemptPid = (
        await attemptConnection.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
      ).rows[0].pid;

      await beginBoundedTransaction(ownerConnection);
      ownerTransactionOpen = true;
      await reassignToOtherUser(ownerConnection);

      await beginBoundedTransaction(attemptConnection);
      attemptTransactionOpen = true;
      let insertionError: unknown;
      const waitingInsert = insertAttempt(rejectedAttemptId, 90).then(
        () => undefined,
        (error: unknown) => {
          insertionError = error;
        },
      );
      await waitForLockWait(ownerConnection, attemptPid);
      await ownerConnection.query("COMMIT");
      ownerTransactionOpen = false;
      await waitingInsert;
      expect(insertionError).toMatchObject({
        constraint: "notification_attempts_installation_recipient_check",
      });
      await attemptConnection.query("ROLLBACK");
      attemptTransactionOpen = false;

      await prisma.deviceInstallation.update({
        where: { id: installation.id },
        data: { userId: tenant.userId, sessionId: originalSession.id },
      });

      await beginBoundedTransaction(attemptConnection);
      attemptTransactionOpen = true;
      await insertAttempt(historicalAttemptId, 91);

      await beginBoundedTransaction(ownerConnection);
      ownerTransactionOpen = true;
      let reassignmentError: unknown;
      const waitingReassignment = reassignToOtherUser(ownerConnection).then(
        () => undefined,
        (error: unknown) => {
          reassignmentError = error;
        },
      );
      await waitForLockWait(attemptConnection, ownerPid);
      await attemptConnection.query("COMMIT");
      attemptTransactionOpen = false;
      await waitingReassignment;
      expect(reassignmentError).toBeUndefined();
      await ownerConnection.query("COMMIT");
      ownerTransactionOpen = false;

      await expect(
        prisma.deviceInstallation.findUniqueOrThrow({ where: { id: installation.id } }),
      ).resolves.toMatchObject({ userId: otherUserId, sessionId: otherSession.id });
      await expect(
        prisma.notificationAttempt.findUniqueOrThrow({
          where: { id: historicalAttemptId },
        }),
      ).resolves.toMatchObject({
        installationId: installation.id,
        recipientUserId: tenant.userId,
        alertIntentId: alert.id,
      });
      await expect(
        ownerConnection.query(
          `UPDATE "notification_attempts"
           SET "recipient_user_id" = $1::uuid
           WHERE "id" = $2::uuid`,
          [otherUserId, historicalAttemptId],
        ),
      ).rejects.toMatchObject({ constraint: "notification_attempts_identity_immutable" });
    } finally {
      if (attemptTransactionOpen) {
        await attemptConnection.query("ROLLBACK").catch(() => undefined);
      }
      if (ownerTransactionOpen) {
        await ownerConnection.query("ROLLBACK").catch(() => undefined);
      }
      await Promise.all([
        ownerConnection.end().catch(() => undefined),
        attemptConnection.end().catch(() => undefined),
      ]);
    }
  });

  it("preserves notification attempt records when logout deactivates an installation", async () => {
    const tenant = await createTenant();
    await prisma.user.update({
      where: { id: tenant.userId },
      data: { emailVerifiedAt: new Date() },
    });
    const session = await createSession(tenant.userId);
    const installation = await createDevice(tenant.userId, session.id);
    const occurrence = await createOccurrence(tenant);
    const alert = await createAlert(tenant, occurrence);
    const attempt = await createAttempt(
      tenant,
      alert.id,
      installation.id,
      1,
      NotificationAttemptStatus.CREATED,
    );
    const service = new SessionRevocationService(
      prisma as unknown as PrismaService,
      new StructuredLogger(),
      new RequestContextStore(),
    );
    await service.logout({
      userId: tenant.userId,
      sessionId: session.id,
      platform: "ANDROID",
    } as AuthenticatedSessionContext);
    expect(
      await prisma.deviceInstallation.findUnique({ where: { id: installation.id } }),
    ).toMatchObject({ status: "INACTIVE", sessionId: session.id, userId: tenant.userId });
    expect(await prisma.notificationAttempt.findUnique({ where: { id: attempt.id } })).toEqual(
      attempt,
    );
  });

  it("preserves attempt recipient snapshots across device rebinds and validates attempt history", async () => {
    const tenant = await createTenant();
    const otherTenant = await createTenant();
    const otherUserId = await createUser();
    const session = await createSession(tenant.userId);
    const otherSession = await createSession(otherUserId);
    const installation = await createDevice(tenant.userId, session.id);
    const otherInstallation = await createDevice(otherUserId, otherSession.id);
    const occurrence = await createOccurrence(tenant);
    const alert = await createAlert(tenant, occurrence);

    const attemptStatuses = Object.values(NotificationAttemptStatus);
    const attempts = [];
    for (let index = 0; index < attemptStatuses.length; index += 1) {
      attempts.push(
        await createAttempt(tenant, alert.id, installation.id, index + 1, attemptStatuses[index]),
      );
    }
    expect(attempts.map(({ status }) => status)).toEqual(attemptStatuses);

    await expect(
      createAttempt(tenant, alert.id, installation.id, 1, NotificationAttemptStatus.CREATED),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      createAttempt(tenant, alert.id, otherInstallation.id, 10, NotificationAttemptStatus.CREATED),
    ).rejects.toThrow();
    await expect(
      prisma.deviceInstallation.delete({ where: { id: installation.id } }),
    ).rejects.toThrow();
    await expect(prisma.alertIntent.delete({ where: { id: alert.id } })).rejects.toThrow();

    const invalidAttemptId = randomUUID();
    ids.attempts.push(invalidAttemptId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "notification_attempts"
          ("id", "workspace_id", "alert_intent_id", "installation_id", "recipient_user_id",
           "attempt_no", "status", "started_at")
        VALUES
          (${invalidAttemptId}::uuid, ${tenant.workspaceId}::uuid, ${alert.id}::uuid,
           ${installation.id}::uuid, ${tenant.userId}::uuid, 0, 'CREATED', ${new Date()}::timestamptz)
      `,
    ).rejects.toThrow();

    const invalidTimestampId = randomUUID();
    ids.attempts.push(invalidTimestampId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "notification_attempts"
          ("id", "workspace_id", "alert_intent_id", "installation_id", "recipient_user_id",
           "attempt_no", "status", "started_at", "finished_at")
        VALUES
          (${invalidTimestampId}::uuid, ${tenant.workspaceId}::uuid, ${alert.id}::uuid,
           ${installation.id}::uuid, ${tenant.userId}::uuid, 99, 'UNKNOWN',
           ${new Date("2031-01-01T12:00:00.000Z")}::timestamptz,
           ${new Date("2031-01-01T11:59:59.000Z")}::timestamptz)
      `,
    ).rejects.toThrow();

    const crossWorkspaceAttemptId = randomUUID();
    ids.attempts.push(crossWorkspaceAttemptId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "notification_attempts"
          ("id", "workspace_id", "alert_intent_id", "installation_id", "recipient_user_id",
           "attempt_no", "status", "started_at")
        VALUES
          (${crossWorkspaceAttemptId}::uuid, ${otherTenant.workspaceId}::uuid, ${alert.id}::uuid,
           ${installation.id}::uuid, ${tenant.userId}::uuid, 20, 'CREATED', ${new Date()}::timestamptz)
      `,
    ).rejects.toThrow();

    await prisma.deviceInstallation.update({
      where: { id: installation.id },
      data: { userId: otherUserId, sessionId: otherSession.id },
    });
    await expect(
      prisma.notificationAttempt.update({
        where: { id: attempts[0].id },
        data: { recipientUserId: otherUserId },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.notificationAttempt.findMany({ where: { alertIntentId: alert.id } }),
    ).resolves.toHaveLength(attemptStatuses.length);

    const updatedAttempt = await prisma.notificationAttempt.update({
      where: { id: attempts[0].id },
      data: {
        status: NotificationAttemptStatus.UNKNOWN,
        finishedAt: new Date(attempts[0].startedAt.getTime() + 2000),
      },
    });
    expect(updatedAttempt.recipientUserId).toBe(tenant.userId);
    expect(updatedAttempt.installationId).toBe(installation.id);
  });

  it("enforces dispatch job uniqueness, deterministic dedupe, lease fencing, and payload shape", async () => {
    const tenant = await createTenant();
    const otherTenant = await createTenant();
    const states = Object.values(BackgroundJobState);
    const jobs = [];
    let firstAlertId = "";
    let processingJobId = "";

    for (let index = 0; index < states.length; index += 1) {
      const occurrence = await createOccurrence(tenant, index);
      const alert = await createAlert(tenant, occurrence);
      if (index === 0) {
        firstAlertId = alert.id;
        const jobId = randomUUID();
        ids.jobs.push(jobId);
        const rows = await prisma.$queryRaw<Array<{ payload: unknown }>>`
          INSERT INTO "background_jobs"
            ("id", "workspace_id", "alert_intent_id", "job_type", "dedupe_key",
             "due_at", "state", "attempt_count")
          VALUES
            (${jobId}::uuid, ${tenant.workspaceId}::uuid, ${alert.id}::uuid, 'DISPATCH_ALERT',
             ${`DISPATCH_ALERT:${alert.id}`}, ${alert.dueAt}::timestamptz, 'PENDING', 0)
          RETURNING "payload"
        `;
        expect(rows[0].payload).toEqual({});
        jobs.push(await prisma.backgroundJob.findUniqueOrThrow({ where: { id: jobId } }));
      } else {
        const job = await createJob(tenant, alert.id, {
          state: states[index],
          attemptCount: index,
        });
        jobs.push(job);
        if (states[index] === BackgroundJobState.PROCESSING) {
          processingJobId = job.id;
          expect(job.leaseUntil?.getTime()).toBeLessThan(Date.now());
        }
      }
    }

    expect(jobs.map(({ state }) => state)).toEqual(states);
    await expect(prisma.alertIntent.delete({ where: { id: firstAlertId } })).rejects.toThrow();
    await expect(createJob(tenant, firstAlertId)).rejects.toMatchObject({ code: "P2002" });

    const retryJob = await prisma.backgroundJob.update({
      where: { id: processingJobId },
      data: {
        state: BackgroundJobState.RETRY_PENDING,
        claimToken: null,
        leaseUntil: null,
      },
    });
    expect(retryJob.claimToken).toBeNull();
    expect(retryJob.leaseUntil).toBeNull();
    const completedJob = await prisma.backgroundJob.update({
      where: { id: processingJobId },
      data: {
        state: BackgroundJobState.COMPLETED,
        completedAt: new Date(),
        attemptCount: retryJob.attemptCount + 1,
      },
    });
    expect(completedJob.completedAt).not.toBeNull();

    const wrongWorkspaceAlert = await createAlert(otherTenant, await createOccurrence(otherTenant));
    await expect(
      prisma.backgroundJob.create({
        data: {
          workspaceId: tenant.workspaceId,
          alertIntentId: wrongWorkspaceAlert.id,
          jobType: BackgroundJobType.DISPATCH_ALERT,
          dedupeKey: `DISPATCH_ALERT:${wrongWorkspaceAlert.id}`,
          dueAt: wrongWorkspaceAlert.dueAt,
          state: BackgroundJobState.PENDING,
          attemptCount: 0,
        },
      }),
    ).rejects.toThrow();

    const claimToken = randomUUID();
    const firstClaimAlert = await createAlert(tenant, await createOccurrence(tenant, 18));
    const secondClaimAlert = await createAlert(tenant, await createOccurrence(tenant, 19));
    await createJob(tenant, firstClaimAlert.id, {
      state: BackgroundJobState.PROCESSING,
      claimToken,
    });
    await expect(
      createJob(tenant, secondClaimAlert.id, {
        state: BackgroundJobState.PROCESSING,
        claimToken,
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    const invalidCountAlert = await createAlert(tenant, await createOccurrence(tenant, 20));
    const invalidCountId = randomUUID();
    ids.jobs.push(invalidCountId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "background_jobs"
          ("id", "workspace_id", "alert_intent_id", "job_type", "dedupe_key",
           "due_at", "state", "attempt_count")
        VALUES
          (${invalidCountId}::uuid, ${tenant.workspaceId}::uuid, ${invalidCountAlert.id}::uuid,
           'DISPATCH_ALERT', ${`DISPATCH_ALERT:${invalidCountAlert.id}`},
           ${invalidCountAlert.dueAt}::timestamptz, 'PENDING', -1)
      `,
    ).rejects.toThrow();

    const invalidDedupeAlert = await createAlert(tenant, await createOccurrence(tenant, 23));
    const invalidDedupeId = randomUUID();
    ids.jobs.push(invalidDedupeId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "background_jobs"
          ("id", "workspace_id", "alert_intent_id", "job_type", "dedupe_key",
           "due_at", "state", "attempt_count")
        VALUES
          (${invalidDedupeId}::uuid, ${tenant.workspaceId}::uuid, ${invalidDedupeAlert.id}::uuid,
           'DISPATCH_ALERT', ${`wrong:${invalidDedupeAlert.id}`},
           ${invalidDedupeAlert.dueAt}::timestamptz, 'PENDING', 0)
      `,
    ).rejects.toThrow();

    const invalidLeaseAlert = await createAlert(tenant, await createOccurrence(tenant, 21));
    const invalidLeaseId = randomUUID();
    ids.jobs.push(invalidLeaseId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "background_jobs"
          ("id", "workspace_id", "alert_intent_id", "job_type", "dedupe_key",
           "due_at", "state", "attempt_count")
        VALUES
          (${invalidLeaseId}::uuid, ${tenant.workspaceId}::uuid, ${invalidLeaseAlert.id}::uuid,
           'DISPATCH_ALERT', ${`DISPATCH_ALERT:${invalidLeaseAlert.id}`},
           ${invalidLeaseAlert.dueAt}::timestamptz, 'PROCESSING', 0)
      `,
    ).rejects.toThrow();

    const invalidPendingLeaseAlert = await createAlert(tenant, await createOccurrence(tenant, 24));
    const invalidPendingLeaseId = randomUUID();
    ids.jobs.push(invalidPendingLeaseId);
    await expect(
      prisma.$executeRaw`
      INSERT INTO "background_jobs"
        ("id", "workspace_id", "alert_intent_id", "job_type", "dedupe_key",
         "due_at", "state", "attempt_count", "claim_token", "lease_until")
      VALUES
        (${invalidPendingLeaseId}::uuid, ${tenant.workspaceId}::uuid, ${invalidPendingLeaseAlert.id}::uuid,
         'DISPATCH_ALERT', ${`DISPATCH_ALERT:${invalidPendingLeaseAlert.id}`},
         ${invalidPendingLeaseAlert.dueAt}::timestamptz, 'PENDING', 0,
         ${randomUUID()}::uuid, ${new Date("2031-01-01T13:00:00.000Z")}::timestamptz)
      `,
    ).rejects.toThrow();

    const invalidPayloadAlert = await createAlert(tenant, await createOccurrence(tenant, 22));
    const invalidPayloadId = randomUUID();
    ids.jobs.push(invalidPayloadId);
    await expect(
      prisma.$executeRaw`
        INSERT INTO "background_jobs"
          ("id", "workspace_id", "alert_intent_id", "job_type", "dedupe_key",
           "payload", "due_at", "state", "attempt_count")
        VALUES
          (${invalidPayloadId}::uuid, ${tenant.workspaceId}::uuid, ${invalidPayloadAlert.id}::uuid,
           'DISPATCH_ALERT', ${`DISPATCH_ALERT:${invalidPayloadAlert.id}`},
           '[]'::jsonb, ${invalidPayloadAlert.dueAt}::timestamptz, 'PENDING', 0)
      `,
    ).rejects.toThrow();
  });

  it("stores workspace and system audit events and enforces idempotency identity and transitions", async () => {
    const tenant = await createTenant();
    const otherUserId = await createUser();
    const workspaceAudit = await prisma.auditEvent.create({
      data: {
        workspaceId: tenant.workspaceId,
        actorUserId: tenant.userId,
        action: "INTEGRATION_EVENT",
        entityType: "test",
        entityId: randomUUID(),
        requestId: randomUUID(),
        metadata: { source: "integration-test" },
      },
    });
    ids.audits.push(workspaceAudit.id);
    const actorlessAudit = await prisma.auditEvent.create({
      data: {
        workspaceId: tenant.workspaceId,
        action: "SYSTEM_WORKSPACE_EVENT",
        entityType: "test",
        metadata: {},
      },
    });
    ids.audits.push(actorlessAudit.id);
    const systemAudit = await prisma.auditEvent.create({
      data: {
        action: "SYSTEM_EVENT",
        entityType: "test",
        metadata: { source: "system" },
      },
    });
    ids.audits.push(systemAudit.id);
    expect(workspaceAudit.occurredAt).toBeInstanceOf(Date);
    expect(actorlessAudit.actorUserId).toBeNull();
    expect(systemAudit.workspaceId).toBeNull();
    await prisma.familyWorkspace.update({
      where: { id: tenant.workspaceId },
      data: { status: WorkspaceStatus.INACTIVE },
    });
    await expect(
      prisma.auditEvent.findUnique({ where: { id: workspaceAudit.id } }),
    ).resolves.toMatchObject({ workspaceId: tenant.workspaceId });

    const expiresAt = new Date("2031-01-10T00:00:00.000Z");
    const record = await prisma.idempotencyRecord.create({
      data: {
        actorUserId: tenant.userId,
        operation: "CREATE_TEST_RESOURCE",
        key: `key-${randomUUID()}`,
        requestHash: `hash-${randomUUID()}`,
        expiresAt,
      },
    });
    ids.idempotencyRecords.push(record.id);
    expect(record.status).toBe("IN_PROGRESS");
    expect(record.expiresAt.toISOString()).toBe(expiresAt.toISOString());

    await expect(
      prisma.idempotencyRecord.create({
        data: {
          actorUserId: tenant.userId,
          operation: record.operation,
          key: record.key,
          requestHash: "different-request-hash",
          expiresAt,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    const otherActorRecord = await prisma.idempotencyRecord.create({
      data: {
        actorUserId: otherUserId,
        operation: record.operation,
        key: record.key,
        requestHash: record.requestHash,
        expiresAt,
      },
    });
    ids.idempotencyRecords.push(otherActorRecord.id);
    const otherOperationRecord = await prisma.idempotencyRecord.create({
      data: {
        actorUserId: tenant.userId,
        operation: `${record.operation}_OTHER`,
        key: record.key,
        requestHash: record.requestHash,
        expiresAt,
      },
    });
    ids.idempotencyRecords.push(otherOperationRecord.id);

    await prisma.$executeRaw`
      UPDATE "idempotency_records"
      SET "status" = 'FAILED'
      WHERE "id" = ${record.id}::uuid
    `;
    await prisma.$executeRaw`
      UPDATE "idempotency_records"
      SET "status" = 'IN_PROGRESS'
      WHERE "id" = ${record.id}::uuid
    `;
    await expect(
      prisma.$executeRaw`
        UPDATE "idempotency_records"
        SET "request_hash" = 'changed-hash'
        WHERE "id" = ${record.id}::uuid
      `,
    ).rejects.toThrow();
    await prisma.$executeRaw`
      UPDATE "idempotency_records"
      SET "status" = 'COMPLETED', "result_reference" = ${randomUUID()}
      WHERE "id" = ${record.id}::uuid
    `;
    await expect(
      prisma.$executeRaw`
        UPDATE "idempotency_records"
        SET "status" = 'FAILED'
        WHERE "id" = ${record.id}::uuid
      `,
    ).rejects.toThrow();
  });
});
