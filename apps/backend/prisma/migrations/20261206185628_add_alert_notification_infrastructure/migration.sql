-- CreateEnum
CREATE TYPE "alert_subject_type" AS ENUM ('DOSE');

-- CreateEnum
CREATE TYPE "alert_kind" AS ENUM ('INITIAL', 'REPEAT', 'FAMILY_FOLLOWUP');

-- CreateEnum
CREATE TYPE "alert_intent_status" AS ENUM ('PENDING', 'PROCESSING', 'RETRY_PENDING', 'SENT', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "notification_attempt_status" AS ENUM ('CREATED', 'PROVIDER_ACCEPTED', 'FAILED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "device_installation_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "background_job_type" AS ENUM ('DISPATCH_ALERT');

-- CreateEnum
CREATE TYPE "background_job_state" AS ENUM ('PENDING', 'PROCESSING', 'RETRY_PENDING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "idempotency_record_status" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "alert_intents" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "subject_type" "alert_subject_type" NOT NULL,
    "subject_id" UUID NOT NULL,
    "recipient_user_id" UUID NOT NULL,
    "kind" "alert_kind" NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "occurrence_version" INTEGER NOT NULL,
    "status" "alert_intent_status" NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_attempts" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "alert_intent_id" UUID NOT NULL,
    "installation_id" UUID NOT NULL,
    "recipient_user_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "status" "notification_attempt_status" NOT NULL,
    "provider_message_id" TEXT,
    "error_code" TEXT,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "finished_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_installations" (
    "id" UUID NOT NULL,
    "installation_key" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "fcm_token_ciphertext" BYTEA,
    "fcm_token_hmac" BYTEA,
    "permission_status" TEXT NOT NULL,
    "status" "device_installation_status" NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sound_enabled" BOOLEAN NOT NULL,
    "vibration_enabled" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "alert_intent_id" UUID NOT NULL,
    "job_type" "background_job_type" NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "state" "background_job_state" NOT NULL,
    "attempt_count" INTEGER NOT NULL,
    "claim_token" UUID,
    "lease_until" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "workspace_id" UUID,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "request_id" TEXT,
    "metadata" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "result_reference" TEXT,
    "status" "idempotency_record_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "alert_intents_dedupe_key_key" ON "alert_intents"("dedupe_key");

-- CreateIndex
CREATE INDEX "alert_intents_dispatch_status_due_idx" ON "alert_intents"("status", "due_at", "id");

-- CreateIndex
CREATE INDEX "alert_intents_expiry_status_expires_idx" ON "alert_intents"("expires_at", "id") WHERE ("status" IN ('PENDING', 'PROCESSING', 'RETRY_PENDING'));

-- CreateIndex
CREATE INDEX "alert_intents_workspace_recipient_history_idx" ON "alert_intents"("workspace_id", "recipient_user_id", "due_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "alert_intents_workspace_id_key" ON "alert_intents"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "alert_intents_workspace_id_recipient_key" ON "alert_intents"("workspace_id", "id", "recipient_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "alert_intents_logical_delivery_key" ON "alert_intents"("workspace_id", "subject_type", "subject_id", "recipient_user_id", "kind", "occurrence_version");

-- CreateIndex
CREATE UNIQUE INDEX "notification_attempts_alert_installation_no_key" ON "notification_attempts"("workspace_id", "alert_intent_id", "installation_id", "attempt_no");

-- CreateIndex
CREATE UNIQUE INDEX "device_installations_installation_key_key" ON "device_installations"("installation_key");

-- CreateIndex
CREATE INDEX "device_installations_user_status_idx" ON "device_installations"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "device_installations_fcm_token_hmac_key" ON "device_installations"("fcm_token_hmac") WHERE ("fcm_token_hmac" IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_user_id_key" ON "notification_preferences"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_alert_intent_id_key" ON "background_jobs"("alert_intent_id");

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_dedupe_key_key" ON "background_jobs"("dedupe_key");

-- CreateIndex
CREATE INDEX "background_jobs_due_state_idx" ON "background_jobs"("due_at", "id") WHERE ("state" IN ('PENDING', 'RETRY_PENDING'));

-- CreateIndex
CREATE INDEX "background_jobs_processing_lease_idx" ON "background_jobs"("lease_until", "id") WHERE ("state" = 'PROCESSING');

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_claim_token_key" ON "background_jobs"("claim_token") WHERE ("claim_token" IS NOT NULL);

-- CreateIndex
CREATE INDEX "audit_events_workspace_history_idx" ON "audit_events"("workspace_id", "occurred_at", "id");

-- CreateIndex
CREATE INDEX "idempotency_records_expiry_idx" ON "idempotency_records"("expires_at") WHERE ("status" IN ('COMPLETED', 'FAILED'));

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_actor_operation_key" ON "idempotency_records"("actor_user_id", "operation", "key");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_user_id_id_key" ON "sessions"("user_id", "id");

-- AddForeignKey
ALTER TABLE "alert_intents" ADD CONSTRAINT "alert_intents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_intents" ADD CONSTRAINT "alert_intents_workspace_id_subject_id_fkey" FOREIGN KEY ("workspace_id", "subject_id") REFERENCES "dose_occurrences"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_intents" ADD CONSTRAINT "alert_intents_workspace_id_recipient_user_id_fkey" FOREIGN KEY ("workspace_id", "recipient_user_id") REFERENCES "workspace_members"("workspace_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_workspace_id_alert_intent_id_recipie_fkey" FOREIGN KEY ("workspace_id", "alert_intent_id", "recipient_user_id") REFERENCES "alert_intents"("workspace_id", "id", "recipient_user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "device_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_installations" ADD CONSTRAINT "device_installations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_installations" ADD CONSTRAINT "device_installations_user_id_session_id_fkey" FOREIGN KEY ("user_id", "session_id") REFERENCES "sessions"("user_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_workspace_id_alert_intent_id_fkey" FOREIGN KEY ("workspace_id", "alert_intent_id") REFERENCES "alert_intents"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep alert expiry aligned with the approved 60-minute window and reject invalid revisions.
ALTER TABLE "alert_intents"
    ADD CONSTRAINT "alert_intents_occurrence_version_positive_check" CHECK ("occurrence_version" > 0),
    ADD CONSTRAINT "alert_intents_expiry_window_check" CHECK (EXTRACT(EPOCH FROM ("expires_at" - "due_at")) = 3600);

ALTER TABLE "notification_attempts"
    ADD CONSTRAINT "notification_attempts_attempt_no_positive_check" CHECK ("attempt_no" > 0),
    ADD CONSTRAINT "notification_attempts_status_finished_at_check" CHECK (
        ("status" = 'CREATED' AND "finished_at" IS NULL)
        OR (
            "status" IN ('PROVIDER_ACCEPTED', 'FAILED', 'UNKNOWN')
            AND "finished_at" IS NOT NULL
            AND "finished_at" >= "started_at"
        )
    );

ALTER TABLE "device_installations"
    ADD CONSTRAINT "device_installations_fcm_token_pair_check" CHECK (
        ("fcm_token_ciphertext" IS NULL) = ("fcm_token_hmac" IS NULL)
    );

ALTER TABLE "background_jobs"
    ADD CONSTRAINT "background_jobs_attempt_count_nonnegative_check" CHECK ("attempt_count" >= 0),
    ADD CONSTRAINT "background_jobs_processing_lease_check" CHECK (
        (
            "state" = 'PROCESSING'
            AND "claim_token" IS NOT NULL
            AND "lease_until" IS NOT NULL
        )
        OR (
            "state" <> 'PROCESSING'
            AND "claim_token" IS NULL
            AND "lease_until" IS NULL
        )
    ),
    ADD CONSTRAINT "background_jobs_dedupe_key_check" CHECK (
        "dedupe_key" = 'DISPATCH_ALERT:' || "alert_intent_id"::text
    ),
    ADD CONSTRAINT "background_jobs_payload_object_check" CHECK (jsonb_typeof("payload") = 'object');

CREATE FUNCTION "validate_notification_attempt_identity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    installation_owner UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW."workspace_id" IS DISTINCT FROM OLD."workspace_id"
            OR NEW."alert_intent_id" IS DISTINCT FROM OLD."alert_intent_id"
            OR NEW."installation_id" IS DISTINCT FROM OLD."installation_id"
            OR NEW."recipient_user_id" IS DISTINCT FROM OLD."recipient_user_id"
            OR NEW."attempt_no" IS DISTINCT FROM OLD."attempt_no"
            OR NEW."started_at" IS DISTINCT FROM OLD."started_at"
            OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
            RAISE EXCEPTION 'Notification attempt identity is immutable'
                USING ERRCODE = '23514',
                    CONSTRAINT = 'notification_attempts_identity_immutable';
        END IF;
        RETURN NEW;
    END IF;

    SELECT "user_id"
    INTO installation_owner
    FROM "device_installations"
    WHERE "id" = NEW."installation_id"
    FOR SHARE;

    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    IF installation_owner IS DISTINCT FROM NEW."recipient_user_id" THEN
        RAISE EXCEPTION 'Notification attempt recipient must match installation owner'
            USING ERRCODE = '23514',
                CONSTRAINT = 'notification_attempts_installation_recipient_check';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "notification_attempts_identity_guard"
BEFORE INSERT OR UPDATE ON "notification_attempts"
FOR EACH ROW
EXECUTE FUNCTION "validate_notification_attempt_identity"();

CREATE FUNCTION "validate_idempotency_record_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."status" <> 'IN_PROGRESS' THEN
            RAISE EXCEPTION 'Idempotency records must start IN_PROGRESS'
                USING ERRCODE = '23514',
                    CONSTRAINT = 'idempotency_records_initial_status_check';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."request_hash" IS DISTINCT FROM OLD."request_hash" THEN
        RAISE EXCEPTION 'Idempotency request hash is immutable'
            USING ERRCODE = '23514',
                CONSTRAINT = 'idempotency_records_request_hash_immutable';
    END IF;

    IF NEW."status" = OLD."status"
        OR (OLD."status" = 'IN_PROGRESS' AND NEW."status" IN ('COMPLETED', 'FAILED'))
        OR (OLD."status" = 'FAILED' AND NEW."status" = 'IN_PROGRESS') THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Invalid idempotency status transition'
        USING ERRCODE = '23514',
            CONSTRAINT = 'idempotency_records_status_transition_check';
END;
$$;

CREATE TRIGGER "idempotency_records_transition_guard"
BEFORE INSERT OR UPDATE ON "idempotency_records"
FOR EACH ROW
EXECUTE FUNCTION "validate_idempotency_record_transition"();
