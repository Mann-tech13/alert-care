import { randomInt, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { BackgroundJob, Prisma } from "../../generated/prisma/client";
import { careNow, generateSchedule, pendingAlerts } from "../medications/schedule-engine";
import { PushCredentials } from "./push-credentials";
import { PUSH_PROVIDER, type PushOutcome, type PushProvider } from "./push-provider";

const MAX_ATTEMPTS = 3;
const workerInclude = {
  alertIntent: {
    include: {
      occurrence: {
        include: {
          schedule: { include: { medication: true, followupRecipients: true } },
          parent: { include: { member: { include: { roles: true } }, user: true } },
        },
      },
      recipientMember: { include: { roles: true, user: true } },
    },
  },
} as const;
type Work = Prisma.BackgroundJobGetPayload<{ include: typeof workerInclude }>;

@Injectable()
export class NotificationWorker {
  constructor(
    private readonly db: PrismaService,
    private readonly credentials: PushCredentials,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider | null,
  ) {}

  async extendHorizon() {
    let cursor: string | undefined;
    for (;;) {
      const rows: { id: string; workspaceId: string }[] = await this.db.medicationSchedule.findMany(
        {
          where: {
            status: "ACTIVE",
            medication: { status: "ACTIVE", parent: { status: "ACTIVE" } },
            workspace: { status: "ACTIVE" },
            id: cursor ? { gt: cursor } : undefined,
          },
          select: { id: true, workspaceId: true },
          orderBy: { id: "asc" },
          take: 100,
        },
      );
      if (!rows.length) break;
      for (const { id, workspaceId } of rows) {
        await this.db.$transaction(
          async (tx) => {
            if (await this.lockWorkspace(tx, workspaceId))
              await generateSchedule(tx, id, await careNow(tx));
          },
          { timeout: 30_000 },
        );
      }
      cursor = rows.at(-1)?.id;
    }
  }

  private async lockWorkspace(tx: Prisma.TransactionClient, workspaceId: string) {
    const rows = await tx.$queryRaw<
      { status: string }[]
    >`SELECT status FROM family_workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
    return rows[0]?.status === "ACTIVE";
  }

  private async claim() {
    const token = randomUUID();
    const [job] = await this.db.$queryRaw<
      { id: string; workspaceId: string; claimToken: string }[]
    >`
      WITH candidate AS (
        SELECT id FROM background_jobs
        WHERE (state IN ('PENDING','RETRY_PENDING') AND due_at <= clock_timestamp())
           OR (state = 'PROCESSING' AND lease_until <= clock_timestamp())
        ORDER BY due_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE background_jobs j SET state = 'PROCESSING', claim_token = ${token}::uuid,
        lease_until = clock_timestamp() + interval '45 seconds', attempt_count = attempt_count + 1,
        updated_at = clock_timestamp()
      FROM candidate WHERE j.id = candidate.id
      RETURNING j.id, j.workspace_id AS "workspaceId", j.claim_token AS "claimToken"`;
    return job;
  }

  private async fenced(
    tx: Prisma.TransactionClient,
    job: Pick<BackgroundJob, "id" | "claimToken">,
  ) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM background_jobs WHERE id = ${job.id}::uuid AND claim_token = ${job.claimToken}::uuid
      AND state = 'PROCESSING' AND lease_until > clock_timestamp() FOR UPDATE`;
    if (!rows.length) return null;
    return tx.backgroundJob.findUniqueOrThrow({ where: { id: job.id }, include: workerInclude });
  }

  private async eligible(tx: Prisma.TransactionClient, job: Work) {
    const alert = job.alertIntent;
    const { occurrence: dose, recipientMember: recipient } = alert;
    const parent = dose.parent;
    if (
      !pendingAlerts.some((status) => status === alert.status) ||
      dose.version !== alert.occurrenceVersion ||
      !["SCHEDULED", "DUE", "UNCONFIRMED"].includes(dose.status) ||
      dose.schedule.status !== "ACTIVE" ||
      dose.schedule.medication.status !== "ACTIVE" ||
      parent.status !== "ACTIVE" ||
      parent.member.status !== "ACTIVE" ||
      parent.user.status !== "ACTIVE" ||
      !parent.member.roles.some(({ role }) => role === "PARENT") ||
      recipient.status !== "ACTIVE" ||
      recipient.user.status !== "ACTIVE"
    )
      return false;
    if (alert.kind !== "FAMILY_FOLLOWUP") return parent.userId === recipient.userId;
    if (
      !recipient.roles.some(({ role }) => role === "ADMIN" || role === "CAREGIVER") ||
      !dose.schedule.followupRecipients.some(({ memberId }) => memberId === recipient.id)
    )
      return false;
    return Boolean(
      await tx.profileAccessGrant.findFirst({
        where: {
          parentId: parent.id,
          workspaceId: job.workspaceId,
          granteeMemberId: recipient.id,
          status: "ACTIVE",
          scopes: { hasEvery: ["VIEW", "FOLLOWUP"] },
        },
        select: { id: true },
      }),
    );
  }

  private async finish(
    tx: Prisma.TransactionClient,
    job: Work,
    now: Date,
    alertStatus: "CANCELLED" | "EXPIRED" | "SENT" | "FAILED" | "RETRY_PENDING",
    retryAt?: Date,
  ) {
    await tx.backgroundJob.update({
      where: { id: job.id },
      data: {
        state:
          alertStatus === "RETRY_PENDING"
            ? "RETRY_PENDING"
            : alertStatus === "CANCELLED"
              ? "CANCELLED"
              : alertStatus === "FAILED"
                ? "FAILED"
                : "COMPLETED",
        claimToken: null,
        leaseUntil: null,
        completedAt: retryAt ? null : now,
        dueAt: retryAt,
      },
    });
    if (pendingAlerts.some((status) => status === job.alertIntent.status))
      await tx.alertIntent.update({
        where: { id: job.alertIntentId },
        data: { status: alertStatus },
      });
  }

  async runOnce() {
    if (!this.provider) return false;
    const claim = await this.claim();
    if (!claim) return false;
    const processed = new Set<string>();
    for (;;) {
      const next = await this.db.$transaction(async (tx) => {
        const workspaceActive = await this.lockWorkspace(tx, claim.workspaceId);
        const job = await this.fenced(tx, claim);
        if (!job) return null;
        const now = await careNow(tx);
        const { alertIntent: alert } = job;
        // A recovered claim cannot know whether an interrupted send reached the provider.
        await tx.notificationAttempt.updateMany({
          where: { alertIntentId: alert.id, status: "CREATED" },
          data: { status: "UNKNOWN", errorCode: "AMBIGUOUS", finishedAt: now },
        });
        if (now >= alert.expiresAt) {
          await this.finish(tx, job, now, "EXPIRED");
          return null;
        }
        if (
          !workspaceActive ||
          !(await this.eligible(tx, job)) ||
          now < alert.occurrence.scheduledAtUtc ||
          (alert.kind === "FAMILY_FOLLOWUP" && now < alert.occurrence.confirmationDeadline) ||
          (alert.kind === "REPEAT" && now >= alert.occurrence.confirmationDeadline)
        ) {
          await this.finish(tx, job, now, "CANCELLED");
          return null;
        }
        const devices = await tx.deviceInstallation.findMany({
          where: {
            userId: alert.recipientUserId,
            status: "ACTIVE",
            platform: "ANDROID",
            permissionStatus: "GRANTED",
            fcmTokenCiphertext: { not: null },
            session: { platform: "ANDROID", revokedAt: null, expiresAt: { gt: now } },
          },
          orderBy: { id: "asc" },
        });
        const attempts = await tx.notificationAttempt.findMany({
          where: { alertIntentId: alert.id },
          orderBy: { attemptNo: "desc" },
        });
        let retry = false;
        for (const device of devices) {
          const previous = attempts.find((item) => item.installationId === device.id);
          if (
            previous &&
            (previous.status === "PROVIDER_ACCEPTED" ||
              previous.attemptNo >= MAX_ATTEMPTS ||
              previous.errorCode === "PERMANENT" ||
              previous.errorCode === "INVALID_TOKEN")
          )
            continue;
          if (processed.has(device.id)) {
            retry = true;
            continue;
          }
          const attempt = await tx.notificationAttempt.create({
            data: {
              workspaceId: job.workspaceId,
              alertIntentId: alert.id,
              installationId: device.id,
              recipientUserId: alert.recipientUserId,
              attemptNo: (previous?.attemptNo ?? 0) + 1,
              status: "CREATED",
              startedAt: now,
            },
          });
          await tx.alertIntent.update({ where: { id: alert.id }, data: { status: "PROCESSING" } });
          await tx.backgroundJob.update({
            where: { id: job.id },
            data: { leaseUntil: new Date(now.getTime() + 45_000) },
          });
          const prefs = await tx.notificationPreference.findUnique({
            where: { userId: alert.recipientUserId },
          });
          const policy = alert.occurrence.policySnapshot;
          const mode =
            policy && typeof policy === "object" && !Array.isArray(policy) ? policy.mode : null;
          return {
            attempt,
            device,
            alertId: alert.id,
            expiresAt: alert.expiresAt,
            responseRequested: alert.kind !== "FAMILY_FOLLOWUP" && mode !== "GENTLE",
            soundEnabled: prefs?.soundEnabled ?? true,
            vibrationEnabled: prefs?.vibrationEnabled ?? true,
          };
        }
        const retryAt = new Date(
          now.getTime() +
            60_000 * 2 ** Math.min(2, Math.max(0, job.attemptCount - 1)) +
            randomInt(5_000),
        );
        if (retry && retryAt < alert.expiresAt)
          await this.finish(tx, job, now, "RETRY_PENDING", retryAt);
        else
          await this.finish(
            tx,
            job,
            now,
            attempts.some((item) => item.status === "PROVIDER_ACCEPTED") ? "SENT" : "FAILED",
          );
        return null;
      });
      if (!next) break;
      processed.add(next.device.id);
      let outcome: PushOutcome;
      try {
        const token = this.credentials.open(next.device.fcmTokenCiphertext!);
        outcome = await this.provider.send({
          token,
          alertId: next.alertId,
          expiresAt: next.expiresAt,
          responseRequested: next.responseRequested,
          soundEnabled: next.soundEnabled,
          vibrationEnabled: next.vibrationEnabled,
        });
      } catch {
        outcome = { status: "UNKNOWN", code: "AMBIGUOUS" };
      }
      await this.db.$transaction(async (tx) => {
        await this.lockWorkspace(tx, claim.workspaceId);
        const job = await this.fenced(tx, claim);
        if (!job) return;
        const finishedAt = await careNow(tx);
        await tx.notificationAttempt.updateMany({
          where: { id: next.attempt.id, status: "CREATED" },
          data: {
            status: outcome.status,
            finishedAt,
            ...(outcome.status === "PROVIDER_ACCEPTED"
              ? { providerMessageId: outcome.messageId }
              : { errorCode: outcome.code }),
          },
        });
        if (outcome.status === "FAILED" && outcome.code === "INVALID_TOKEN")
          await tx.deviceInstallation.updateMany({
            where: {
              id: next.device.id,
              userId: next.device.userId,
              sessionId: next.device.sessionId,
              fcmTokenHmac: { equals: next.device.fcmTokenHmac },
            },
            data: { fcmTokenHmac: null, fcmTokenCiphertext: null },
          });
      });
    }
    return true;
  }
}
