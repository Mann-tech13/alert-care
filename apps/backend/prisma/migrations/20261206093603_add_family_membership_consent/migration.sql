-- CreateEnum
CREATE TYPE "workspace_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "workspace_member_status" AS ENUM ('ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "workspace_role" AS ENUM ('ADMIN', 'PARENT', 'CAREGIVER');

-- CreateEnum
CREATE TYPE "invitation_status" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED', 'DECLINED');

-- CreateEnum
CREATE TYPE "parent_profile_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "access_request_status" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "access_grant_status" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "access_scope" AS ENUM ('VIEW', 'MANAGE', 'FOLLOWUP');

-- CreateTable
CREATE TABLE "family_workspaces" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "status" "workspace_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_members" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "workspace_member_status" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_member_roles" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "role" "workspace_role" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_member_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_invitations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "invited_by" UUID NOT NULL,
    "token_digest" TEXT NOT NULL,
    "status" "invitation_status" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "declined_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_invitation_roles" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "role" "workspace_role" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_invitation_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parent_profiles" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "timezone" TEXT NOT NULL,
    "status" "parent_profile_status" NOT NULL DEFAULT 'ACTIVE',
    "activated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_access_requests" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "requester_member_id" UUID NOT NULL,
    "requested_scopes" "access_scope"[],
    "status" "access_request_status" NOT NULL DEFAULT 'PENDING',
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_access_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_access_grants" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "grantee_member_id" UUID NOT NULL,
    "scopes" "access_scope"[],
    "status" "access_grant_status" NOT NULL DEFAULT 'ACTIVE',
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "grant_id" UUID,
    "recipient_member_id" UUID,
    "actor_user_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "scopes_snapshot" "access_scope"[],
    "policy_version" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workspace_members_user_status_idx" ON "workspace_members"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_members_workspace_user_key" ON "workspace_members"("workspace_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_members_workspace_id_key" ON "workspace_members"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_members_workspace_id_user_key" ON "workspace_members"("workspace_id", "id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_member_roles_member_role_key" ON "workspace_member_roles"("workspace_id", "member_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invitations_token_digest_key" ON "workspace_invitations"("token_digest");

-- CreateIndex
CREATE INDEX "workspace_invitations_workspace_status_expires_idx" ON "workspace_invitations"("workspace_id", "status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invitations_workspace_id_key" ON "workspace_invitations"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invitations_pending_email_key" ON "workspace_invitations"("workspace_id", "email") WHERE ("status" = 'PENDING');

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invitation_roles_invitation_role_key" ON "workspace_invitation_roles"("workspace_id", "invitation_id", "role");

-- CreateIndex
CREATE INDEX "parent_profiles_workspace_status_idx" ON "parent_profiles"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "parent_profiles_workspace_user_key" ON "parent_profiles"("workspace_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "parent_profiles_workspace_id_key" ON "parent_profiles"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "parent_profiles_workspace_id_user_key" ON "parent_profiles"("workspace_id", "id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "parent_profiles_one_active_per_user_key" ON "parent_profiles"("user_id") WHERE ("status" = 'ACTIVE');

-- CreateIndex
CREATE UNIQUE INDEX "profile_access_requests_pending_parent_requester_key" ON "profile_access_requests"("workspace_id", "parent_id", "requester_member_id") WHERE ("status" = 'PENDING');

-- CreateIndex
CREATE INDEX "profile_access_grants_parent_member_status_idx" ON "profile_access_grants"("parent_id", "grantee_member_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "profile_access_grants_workspace_parent_id_key" ON "profile_access_grants"("workspace_id", "parent_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_access_grants_current_parent_member_key" ON "profile_access_grants"("workspace_id", "parent_id", "grantee_member_id") WHERE ("status" = 'ACTIVE');

-- AddForeignKey
ALTER TABLE "family_workspaces" ADD CONSTRAINT "family_workspaces_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_member_roles" ADD CONSTRAINT "workspace_member_roles_workspace_id_member_id_fkey" FOREIGN KEY ("workspace_id", "member_id") REFERENCES "workspace_members"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_workspace_id_invited_by_fkey" FOREIGN KEY ("workspace_id", "invited_by") REFERENCES "workspace_members"("workspace_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_invitation_roles" ADD CONSTRAINT "workspace_invitation_roles_workspace_id_invitation_id_fkey" FOREIGN KEY ("workspace_id", "invitation_id") REFERENCES "workspace_invitations"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_profiles" ADD CONSTRAINT "parent_profiles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_profiles" ADD CONSTRAINT "parent_profiles_workspace_id_member_id_user_id_fkey" FOREIGN KEY ("workspace_id", "member_id", "user_id") REFERENCES "workspace_members"("workspace_id", "id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_profiles" ADD CONSTRAINT "parent_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_requests" ADD CONSTRAINT "profile_access_requests_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_requests" ADD CONSTRAINT "profile_access_requests_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "parent_profiles"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_requests" ADD CONSTRAINT "profile_access_requests_workspace_id_requester_member_id_fkey" FOREIGN KEY ("workspace_id", "requester_member_id") REFERENCES "workspace_members"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_grants" ADD CONSTRAINT "profile_access_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_grants" ADD CONSTRAINT "profile_access_grants_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "parent_profiles"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_grants" ADD CONSTRAINT "profile_access_grants_workspace_id_grantee_member_id_fkey" FOREIGN KEY ("workspace_id", "grantee_member_id") REFERENCES "workspace_members"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_access_grants" ADD CONSTRAINT "profile_access_grants_workspace_id_granted_by_fkey" FOREIGN KEY ("workspace_id", "granted_by") REFERENCES "workspace_members"("workspace_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "family_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "parent_profiles"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_workspace_id_parent_id_grant_id_fkey" FOREIGN KEY ("workspace_id", "parent_id", "grant_id") REFERENCES "profile_access_grants"("workspace_id", "parent_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_workspace_id_recipient_member_id_fkey" FOREIGN KEY ("workspace_id", "recipient_member_id") REFERENCES "workspace_members"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_workspace_id_actor_user_id_fkey" FOREIGN KEY ("workspace_id", "actor_user_id") REFERENCES "workspace_members"("workspace_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma does not represent CHECK constraints for scope arrays.
ALTER TABLE "profile_access_requests"
ADD CONSTRAINT "profile_access_requests_requested_scopes_check"
CHECK (
    cardinality("requested_scopes") > 0
    AND array_position("requested_scopes", NULL::"access_scope") IS NULL
    AND cardinality("requested_scopes") =
        (CASE WHEN 'VIEW'::"access_scope" = ANY("requested_scopes") THEN 1 ELSE 0 END
         + CASE WHEN 'MANAGE'::"access_scope" = ANY("requested_scopes") THEN 1 ELSE 0 END
         + CASE WHEN 'FOLLOWUP'::"access_scope" = ANY("requested_scopes") THEN 1 ELSE 0 END)
    AND (NOT ('MANAGE'::"access_scope" = ANY("requested_scopes"))
         OR 'VIEW'::"access_scope" = ANY("requested_scopes"))
    AND (NOT ('FOLLOWUP'::"access_scope" = ANY("requested_scopes"))
         OR 'VIEW'::"access_scope" = ANY("requested_scopes"))
);

ALTER TABLE "profile_access_grants"
ADD CONSTRAINT "profile_access_grants_scopes_check"
CHECK (
    cardinality("scopes") > 0
    AND array_position("scopes", NULL::"access_scope") IS NULL
    AND cardinality("scopes") =
        (CASE WHEN 'VIEW'::"access_scope" = ANY("scopes") THEN 1 ELSE 0 END
         + CASE WHEN 'MANAGE'::"access_scope" = ANY("scopes") THEN 1 ELSE 0 END
         + CASE WHEN 'FOLLOWUP'::"access_scope" = ANY("scopes") THEN 1 ELSE 0 END)
    AND (NOT ('MANAGE'::"access_scope" = ANY("scopes"))
         OR 'VIEW'::"access_scope" = ANY("scopes"))
    AND (NOT ('FOLLOWUP'::"access_scope" = ANY("scopes"))
         OR 'VIEW'::"access_scope" = ANY("scopes"))
);

ALTER TABLE "consent_records"
ADD CONSTRAINT "consent_records_scopes_snapshot_check"
CHECK (
    array_position("scopes_snapshot", NULL::"access_scope") IS NULL
    AND cardinality("scopes_snapshot") =
        (CASE WHEN 'VIEW'::"access_scope" = ANY("scopes_snapshot") THEN 1 ELSE 0 END
         + CASE WHEN 'MANAGE'::"access_scope" = ANY("scopes_snapshot") THEN 1 ELSE 0 END
         + CASE WHEN 'FOLLOWUP'::"access_scope" = ANY("scopes_snapshot") THEN 1 ELSE 0 END)
    AND (NOT ('MANAGE'::"access_scope" = ANY("scopes_snapshot"))
         OR 'VIEW'::"access_scope" = ANY("scopes_snapshot"))
    AND (NOT ('FOLLOWUP'::"access_scope" = ANY("scopes_snapshot"))
         OR 'VIEW'::"access_scope" = ANY("scopes_snapshot"))
);
