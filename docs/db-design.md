# CareCircle — Database design v2.0
14 November 2026 | PostgreSQL + Prisma | Logical schema specification

## Conventions
UUID PKs; timestamptz for UTC instants, date for local dates, time without timezone for local schedule times, IANA timezone string. All tables have id UUID PK unless composite key specified; created_at and updated_at on mutable rows. Required fields NOT NULL unless marked nullable (?). Tenant-owned records carry workspace_id; composite foreign keys (workspace_id, referenced_id) target UNIQUE(workspace_id,id) to prevent cross-tenant links. Prisma migrations with reviewed SQL for partial indexes/check constraints. Restrict deletes by default; controlled retention/anonymization only. Normalize email with citext unique (enable extension) or normalized unique column. No raw secrets.

## Schema catalog
| Table | Fields beyond common columns | Constraints / notes |
|---|---|---|
| users | email, email_verified_at?, display_name?, status | UNIQUE email; ACTIVE/DISABLED |
| auth_challenges | email, code_digest, expires_at, consumed_at?, attempt_count | keyed digest, attempts >=0; index email/created_at |
| sessions | user_id, platform, token_digest, refresh_family_id?, prior_token_digest?, expires_at, revoked_at?, last_seen_at | unique token digest; rotation reuse detection may use separate token history rows |
| family_workspaces | name, created_by, status | ACTIVE/INACTIVE |
| workspace_members | workspace_id, user_id, status, joined_at, removed_at? | UNIQUE workspace/user; ACTIVE/REMOVED |
| workspace_member_roles | workspace_id, member_id, role | UNIQUE member/role; ADMIN/PARENT/CAREGIVER |
| workspace_invitations | workspace_id, email, invited_by, token_digest, status, expires_at, accepted_at?, declined_at?, revoked_at? | unique digest; partial unique pending workspace/email; expire stale pending before resend/new |
| workspace_invitation_roles | workspace_id, invitation_id, role | UNIQUE invitation/role |
| parent_profiles | workspace_id, member_id, user_id, timezone, status, activated_at, deactivated_at? | unique workspace/user; partial unique user_id WHERE status=ACTIVE; member must match user |
| profile_access_requests | workspace_id, parent_id, requester_member_id, requested_scopes, status, decided_at? | one pending per parent/requester; scopes validated |
| profile_access_grants | workspace_id, parent_id, grantee_member_id, scopes, status, granted_by, granted_at, revoked_at? | one current grant per parent/member; ACTIVE/REVOKED; role dependencies |
| consent_records | workspace_id, parent_id, grant_id?, recipient_member_id?, actor_user_id, event_type, scopes_snapshot, policy_version, occurred_at | append-only; grant/modify/revoke events |
| medications | workspace_id, parent_id, name, dose_instructions, notes?, status, version | ACTIVE/PAUSED/ARCHIVED; version >=1 |
| medication_schedules | workspace_id, medication_id, recurrence_type, weekdays, timezone, start_date, end_date?, mode, grace_minutes?, repeat_enabled, repeat_minutes?, status, version | date bounds, recurrence validation, allowed grace, repeat before deadline |
| medication_schedule_times | workspace_id, schedule_id, local_time | UNIQUE schedule/time |
| schedule_followup_recipients | workspace_id, schedule_id, member_id | UNIQUE schedule/member; eligible grant at activation and dispatch |
| dose_occurrences | workspace_id, parent_id, schedule_id, scheduled_at_utc, local_date, timezone, schedule_version, version, status, confirmation_deadline, medication_snapshot JSONB, policy_snapshot JSONB | UNIQUE schedule/instant; parent/schedule ownership consistent |
| dose_response_events | workspace_id, occurrence_id, actor_user_id, action, previous_status?, client_occurred_at?, occurred_at, idempotency_key | immutable; UNIQUE occurrence/actor/key |
| alert_intents | workspace_id, subject_type, subject_id, recipient_user_id, kind, due_at, expires_at, dedupe_key, occurrence_version, status, read_at? | unique dedupe_key; subject_type DOSE in MVP; enforce DOSE FK via typed reference; one logical alert per purpose/recipient/revision |
| notification_attempts | workspace_id, alert_intent_id, installation_id, attempt_no, status, provider_message_id?, error_code?, started_at, finished_at? | UNIQUE alert/installation/attempt_no; preserve attempt history |
| device_installations | installation_key, user_id, session_id, platform, fcm_token?, permission_status, status, last_seen_at | unique installation key, partial unique non-null token; ACTIVE/INACTIVE; token protected |
| notification_preferences | user_id, sound_enabled, vibration_enabled | UNIQUE user; OS applies actual channel settings |
| background_jobs | job_type, dedupe_key, payload JSONB, due_at, state, attempt_count, claim_token?, lease_until?, last_error?, completed_at? | unique dedupe_key; claimable due and lease indexes |
| audit_events | workspace_id?, actor_user_id?, action, entity_type, entity_id?, request_id?, metadata, occurred_at | append-only; avoid secrets/health content in generic audit metadata |
| idempotency_records | actor_user_id, operation, key, request_hash, result_reference?, status, expires_at | UNIQUE actor/operation/key; no unnecessary sensitive response copies |

## Relationships and enums
User → memberships → roles; workspace → members/parents; Parent → grants/requests/consent and medications; medication → schedules → times/recipients/occurrences; occurrence → response events; alert → attempts → installations; job references typed alert or maintenance subject. Invitation → proposed roles. Parent user_id must equal membership user_id. Grant recipients must belong to same active workspace; parent cannot grant self-management. Role removal strips prohibited scopes; removal revokes grants. Last Admin guard requires workspace row lock.

Roles ADMIN/PARENT/CAREGIVER. Invitation PENDING/ACCEPTED/EXPIRED/REVOKED/DECLINED. Access request PENDING/APPROVED/DECLINED/CANCELLED; scopes VIEW/MANAGE/FOLLOWUP (MANAGE/FOLLOWUP imply VIEW). Medication ACTIVE/PAUSED/ARCHIVED; schedule ACTIVE/PAUSED/ENDED/ARCHIVED. Recurrence DAILY/WEEKLY (ISO weekdays 1–7, unique nonempty for WEEKLY). Mode GENTLE/CONFIRMATION_REQUESTED/FAMILY_FOLLOWUP. Dose SCHEDULED/DUE/UNCONFIRMED/TAKEN_REPORTED/SKIPPED_REPORTED/CANCELLED. Response action TAKEN/SKIPPED; no DEFERRED. Alert kind INITIAL/REPEAT/FAMILY_FOLLOWUP; state PENDING/PROCESSING/RETRY_PENDING/SENT/FAILED/CANCELLED/EXPIRED. Attempt CREATED/PROVIDER_ACCEPTED/FAILED/UNKNOWN. Job PENDING/PROCESSING/RETRY_PENDING/COMPLETED/FAILED/CANCELLED. SENT means provider accepted at least one device attempt after eligible device work settles; retain per-device results for partial failures.

## Indexes and integrity
Index memberships(user_id,status), profiles(workspace_id,status), grants(parent_id,grantee_member_id,status), invitations(workspace_id,status,expires_at), medications(parent_id,status), schedules(medication_id,status), occurrences(parent_id,scheduled_at_utc,id), occurrences(schedule_id,scheduled_at_utc), events(occurrence_id,occurred_at,id), alerts(recipient_user_id,due_at,id), alerts(subject_type,subject_id), attempts(alert_intent_id,installation_id), installations(user_id,status), jobs(due_at,id) WHERE state IN (PENDING,RETRY_PENDING), jobs(lease_until) WHERE state=PROCESSING, audit(workspace_id,occurred_at,id). Add unique/check/FK constraints above; indexes based on query plans. Use typed JSON snapshots with schema validation, not unstructured domain model.

## Transactions
OTP consume + issue session; invitation token consume + membership/roles + optional active Parent profile; grant change + consent event + pending job invalidation; atomic activation + times + recipients + 14-day occurrences + jobs; schedule edit under version lock + reconcile future occurrences/jobs; dose response under row lock + expected version + idempotency + append + projection + cancel pending alerts; parent deactivation/removal + stop scheduling/revoke; job claim & attempt creation use short transactions with fenced lease. Never include external FCM/Resend call inside DB transaction. Token rebinding atomic. Recheck current authorization even on idempotent replay. Conflicting same key/body returns conflict; retention of idempotency keys at least seven days (proposed) plus response event uniqueness.

## State and history
Stable occurrence identity schedule/UTC instant; no duplicate on edit. Only future occurrences reconciled; due/elapsed snapshots preserved. Cancelled future identity can be reactivated if schedule reintroduces it, revision increments. Seven-day response deadline from scheduled instant; no future/cancelled responses; corrections append events; no snooze table or state. Confirmation deadline and expiry fixed. Alert expiry due+60min. Alert delivery state independent of dose. All user-facing queries enforce active workspace/role/grant or authorized self-history policy; no cross-workspace historical exposure. Soft deactivate first, retention/erasure schedule pending privacy review. Migration order identity → family → consent → medication → dose → alert/devices/jobs → audit/idempotency; use real PostgreSQL integration tests for partial uniqueness, tenant FKs, concurrent invites, last admin, duplicate generation, stale claims and revocation.
