-- CreateEnum
CREATE TYPE "medication_status" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "recurrence_type" AS ENUM ('DAILY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "reminder_mode" AS ENUM ('GENTLE', 'CONFIRMATION_REQUESTED', 'FAMILY_FOLLOWUP');

-- CreateEnum
CREATE TYPE "medication_schedule_status" AS ENUM ('ACTIVE', 'PAUSED', 'ENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "dose_occurrence_status" AS ENUM ('SCHEDULED', 'DUE', 'UNCONFIRMED', 'TAKEN_REPORTED', 'SKIPPED_REPORTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "dose_response_action" AS ENUM ('TAKEN', 'SKIPPED');

-- CreateTable
CREATE TABLE "medications" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dose_instructions" TEXT NOT NULL,
    "notes" TEXT,
    "status" "medication_status" NOT NULL,
    "version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medication_schedules" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "medication_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "recurrence_type" "recurrence_type" NOT NULL,
    "weekdays" INTEGER[],
    "timezone" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "mode" "reminder_mode" NOT NULL,
    "grace_minutes" INTEGER,
    "repeat_enabled" BOOLEAN NOT NULL,
    "repeat_minutes" INTEGER,
    "status" "medication_schedule_status" NOT NULL,
    "version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medication_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medication_schedule_times" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "local_time" TIME(0) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medication_schedule_times_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_followup_recipients" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_followup_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dose_occurrences" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "scheduled_at_utc" TIMESTAMPTZ(6) NOT NULL,
    "local_date" DATE NOT NULL,
    "timezone" TEXT NOT NULL,
    "schedule_version" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "dose_occurrence_status" NOT NULL,
    "confirmation_deadline" TIMESTAMPTZ(6) NOT NULL,
    "medication_snapshot" JSONB NOT NULL,
    "policy_snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dose_occurrences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dose_response_events" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "occurrence_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "action" "dose_response_action" NOT NULL,
    "previous_status" "dose_occurrence_status",
    "client_occurred_at" TIMESTAMPTZ(6),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT NOT NULL,

    CONSTRAINT "dose_response_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "medications_workspace_parent_status_idx" ON "medications"("workspace_id", "parent_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "medications_workspace_id_parent_key" ON "medications"("workspace_id", "id", "parent_id");

-- CreateIndex
CREATE INDEX "medication_schedules_workspace_medication_status_idx" ON "medication_schedules"("workspace_id", "medication_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "medication_schedules_workspace_id_key" ON "medication_schedules"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "medication_schedules_workspace_id_parent_key" ON "medication_schedules"("workspace_id", "id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "medication_schedule_times_schedule_time_key" ON "medication_schedule_times"("workspace_id", "schedule_id", "local_time");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_followup_recipients_schedule_member_key" ON "schedule_followup_recipients"("workspace_id", "schedule_id", "member_id");

-- CreateIndex
CREATE INDEX "dose_occurrences_workspace_parent_time_idx" ON "dose_occurrences"("workspace_id", "parent_id", "scheduled_at_utc", "id");

-- CreateIndex
CREATE INDEX "dose_occurrences_workspace_status_time_idx" ON "dose_occurrences"("workspace_id", "status", "scheduled_at_utc");

-- CreateIndex
CREATE UNIQUE INDEX "dose_occurrences_workspace_id_key" ON "dose_occurrences"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dose_occurrences_schedule_instant_key" ON "dose_occurrences"("schedule_id", "scheduled_at_utc");

-- CreateIndex
CREATE INDEX "dose_response_events_workspace_history_idx" ON "dose_response_events"("workspace_id", "occurrence_id", "occurred_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dose_response_events_occurrence_actor_key" ON "dose_response_events"("occurrence_id", "actor_user_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "medications" ADD CONSTRAINT "medications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medications" ADD CONSTRAINT "medications_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "parent_profiles"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_schedules" ADD CONSTRAINT "medication_schedules_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_schedules" ADD CONSTRAINT "medication_schedules_workspace_id_medication_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "medication_id", "parent_id") REFERENCES "medications"("workspace_id", "id", "parent_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_schedule_times" ADD CONSTRAINT "medication_schedule_times_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_schedule_times" ADD CONSTRAINT "medication_schedule_times_workspace_id_schedule_id_fkey" FOREIGN KEY ("workspace_id", "schedule_id") REFERENCES "medication_schedules"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_followup_recipients" ADD CONSTRAINT "schedule_followup_recipients_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_followup_recipients" ADD CONSTRAINT "schedule_followup_recipients_workspace_id_schedule_id_fkey" FOREIGN KEY ("workspace_id", "schedule_id") REFERENCES "medication_schedules"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_followup_recipients" ADD CONSTRAINT "schedule_followup_recipients_workspace_id_member_id_fkey" FOREIGN KEY ("workspace_id", "member_id") REFERENCES "workspace_members"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_occurrences" ADD CONSTRAINT "dose_occurrences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_occurrences" ADD CONSTRAINT "dose_occurrences_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "parent_profiles"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_occurrences" ADD CONSTRAINT "dose_occurrences_workspace_id_schedule_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "schedule_id", "parent_id") REFERENCES "medication_schedules"("workspace_id", "id", "parent_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_response_events" ADD CONSTRAINT "dose_response_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_response_events" ADD CONSTRAINT "dose_response_events_workspace_id_occurrence_id_fkey" FOREIGN KEY ("workspace_id", "occurrence_id") REFERENCES "dose_occurrences"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_response_events" ADD CONSTRAINT "dose_response_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma does not represent row-local CHECK constraints for these scheduling rules.
ALTER TABLE "medications"
ADD CONSTRAINT "medications_version_positive_check"
CHECK ("version" >= 1);

ALTER TABLE "medication_schedules"
ADD CONSTRAINT "medication_schedules_date_range_check"
CHECK ("end_date" IS NULL OR "end_date" >= "start_date");

ALTER TABLE "medication_schedules"
ADD CONSTRAINT "medication_schedules_version_positive_check"
CHECK ("version" >= 1);

ALTER TABLE "medication_schedules"
ADD CONSTRAINT "medication_schedules_weekdays_check"
CHECK (
    (
        "recurrence_type" = 'DAILY'
        AND cardinality("weekdays") = 0
    )
    OR (
        "recurrence_type" = 'WEEKLY'
        AND cardinality("weekdays") BETWEEN 1 AND 7
        AND array_position("weekdays", NULL::integer) IS NULL
        AND "weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::integer[]
        AND cardinality(array_positions("weekdays", 1)) <= 1
        AND cardinality(array_positions("weekdays", 2)) <= 1
        AND cardinality(array_positions("weekdays", 3)) <= 1
        AND cardinality(array_positions("weekdays", 4)) <= 1
        AND cardinality(array_positions("weekdays", 5)) <= 1
        AND cardinality(array_positions("weekdays", 6)) <= 1
        AND cardinality(array_positions("weekdays", 7)) <= 1
    )
);

ALTER TABLE "medication_schedules"
ADD CONSTRAINT "medication_schedules_reminder_configuration_check"
CHECK (
    (
        "mode" = 'GENTLE'
        AND "grace_minutes" IS NULL
        AND NOT "repeat_enabled"
        AND "repeat_minutes" IS NULL
    )
    OR (
        "mode" = 'CONFIRMATION_REQUESTED'
        AND "grace_minutes" IS NULL
        AND (
            (NOT "repeat_enabled" AND "repeat_minutes" IS NULL)
            OR (
                "repeat_enabled"
                AND "repeat_minutes" IS NOT NULL
                AND "repeat_minutes" > 0
                AND "repeat_minutes" < 30
            )
        )
    )
    OR (
        "mode" = 'FAMILY_FOLLOWUP'
        AND "grace_minutes" IS NOT NULL
        AND "grace_minutes" IN (15, 30, 60, 120)
        AND (
            (NOT "repeat_enabled" AND "repeat_minutes" IS NULL)
            OR (
                "repeat_enabled"
                AND "repeat_minutes" IS NOT NULL
                AND "repeat_minutes" > 0
                AND "repeat_minutes" < "grace_minutes"
            )
        )
    )
);

ALTER TABLE "medication_schedule_times"
ADD CONSTRAINT "medication_schedule_times_minute_precision_check"
CHECK (EXTRACT(SECOND FROM "local_time") = 0);

ALTER TABLE "dose_occurrences"
ADD CONSTRAINT "dose_occurrences_versions_positive_check"
CHECK ("schedule_version" >= 1 AND "version" >= 1);
