# CareCircle — Technical Implementation Handover

**Document:** IMPLEMENTATION_STATUS.md  
**Project:** CareCircle  
**Repository:** Mann-tech13/alert-care  
**Product phase:** Phase 1 — MVP  
**Current milestone:** Milestone 5 — Medication, reminders, and notification engine

**Last verified milestone:** 5 — Local Phase 1 backend acceptance passed

**Next gate:** Independent developer exploration. Frontend feature implementation remains paused pending explicit authorization.

**Last updated:** December 14, 2026

Step 3.4.3 verification supersedes the historical notes below. The developer approved `20261213100000_add_otp_verification_events`. All 63 PostgreSQL integration tests passed on `carecircle_test` before the same migration was deployed to `carecircle`. Both local databases report eight applied migrations with matching checksums and 26 application tables. The backend also passed 126 unit tests and 29 E2E tests. OTP request and verification handling remain internal. Public authentication routes and session issuance await Step 3.5.1.

---

The approved `20261213120000_add_session_credentials` migration was applied to `carecircle_test` first, where all 65 PostgreSQL integration tests passed, then to `carecircle`. Both databases report nine applied migrations and 26 application tables. The existing development users, sessions, and device installation records were verified unchanged. Internal login admits verification once before starting the transaction that consumes the OTP, resolves the user, and issues the session. Credentials are released after commit. The internal cookie policy is implemented and the CSRF proposal is recorded in the architecture. Public routes, cookie transport, CSRF enforcement, rotation, and guards remain pending.

Final Step 3.5.1 verification passed 153 unit, 39 E2E, and 71 PostgreSQL integration tests. Both builds, lint, formatting, Prisma validation and generation, both database migration histories, and live health, development Swagger, frontend proxy, and production route-absence checks passed. The production-only dependency audit still reports three high-severity package records.

The approved `20261213140000_add_session_refresh_token_history` migration was applied to `carecircle_test` first. All 72 PostgreSQL integration tests passed before the same migration was applied to `carecircle`. Both databases report ten applied migrations with matching checksums and 27 application tables. Existing development user, session, and device rows were verified unchanged. Rotation, replay detection, logout, and revocation services remain pending.

Step 3.5.2B implements internal Android refresh rotation and historical replay revocation. The login and refresh services share the refresh-digest lock and collision checks. Step 3.5.2C adds current-session logout, owned-session revocation, and the Express cookie-clearing policy. Final verification passed 170 unit, 39 E2E, and 95 PostgreSQL integration tests. Development and production smoke checks confirmed health, development Swagger, the frontend proxy, and public route isolation. Public routes, guards, and CSRF enforcement remain pending. The history migration was neither changed nor reapplied during final verification.

Step 3.5.3 adds authoritative session guards, browser Origin and signed CSRF validation, native Android transport, public OTP, refresh, logout, session management, and profile APIs. The approved `20261213160000_add_refresh_rate_limit_events` migration passed isolated PostgreSQL verification before deployment to development. Both databases report 11 matching migrations and 28 application tables. Existing development users, sessions, and devices were verified unchanged. Final checks passed 171 unit, 35 E2E, and 100 PostgreSQL integration tests, both builds, lint, formatting, Prisma validation and generation, and live health, development Swagger, production Swagger disablement, and frontend proxy smoke checks. The E2E route inventory reflects public auth exposure. The production-only audit still reports three high-severity package records.

Milestone 4 implements authenticated workspace and member management, invitations, verified Parent activation and deactivation, and individual access requests, grants, and consent history. It uses the same 11 migrations and 28 application tables. Final verification passed 171 unit, 35 E2E, and 106 PostgreSQL integration tests. The family HTTP integration suite verifies tenant isolation, the last-Admin race, verified invitation acceptance and rotation, one active Parent across workspaces, individual consent and revocation, and browser CSRF. The change from 39 to 35 authentication E2E cases in Step 3.5.3 replaced five assertions that newly implemented routes were absent with a protected-route assertion. The PostgreSQL HTTP authentication suite verifies the implemented flows and security behavior.

Milestone 5 adds medication and schedule endpoints, rolling dose generation, Parent-only dose responses and corrections, authorization-filtered dashboards and alert history, Android installation and preference endpoints, and a separate PostgreSQL-backed dispatch worker. It uses the existing schema. See the API catalog for endpoints and the README for worker commands and Firebase configuration.

Verification passed 177 unit tests, 35 backend E2E tests, and 107 isolated PostgreSQL integration tests (319 total). The integration workflow covers atomic activation, concurrent dispatch, expired lease recovery, device fanout, retries, responses and corrections, consent revocation, and Parent departure. Both builds, lint, formatting, Prisma validation and generation, live health and readiness, development Swagger, production Swagger disablement, the frontend health proxy, worker startup and graceful shutdown, and Git whitespace checks passed. Both databases have 11 migrations with matching checksums and 28 application tables. The development snapshot matched across verification and the test fixtures were removed. The dependency audit reported 19 moderate and 3 high records across all dependencies, including 3 high records in the production tree.

Final Phase 1 local acceptance passed with a fresh 177 unit, 35 E2E, and 107 PostgreSQL integration tests. The connected workflow now starts with OTP registration for the Admin, Parent, and Caregiver, uses an Admin access request and Parent approval, and covers schedule archive, response cancellation, and device credential clearing. Swagger and the Postman collection match all 68 HTTP operations. The API now flags an active family follow-up schedule after its final eligible selected recipient is removed.

The backend is ready for independent developer exploration. Live email, Firebase provider acceptance, and actual Android delivery were not verified. No real email or push was sent. Production proxy checks, metadata retention, key rotation, dependency remediation, and Prisma compatibility with the next PostgreSQL driver major version remain release gates. See the [backend handover guide](BACKEND_HANDOVER.md).

# 1. Instructions for the AI Agent

You are working on CareCircle, an existing application under active development. This is not a greenfield project.

Before implementing anything, inspect the existing repository, architecture, database schema, migrations, tests and documentation.

The following documents are the primary sources of truth:

- `AGENTS.md`
- `docs/prd.md`
- `docs/system-architecture.md`
- `docs/db-design.md`
- `docs/api-design.md`
- `docs/ui-ux-specification.md`
- `docs/DECISIONS.md`
- `README.md`

This handover describes the implementation history and last reported project state. The actual repository must be inspected to confirm the latest implementation.

## Mandatory development rules

- Preserve existing functionality.
- Follow the finalized product decisions.
- Do not introduce unnecessary dependencies or infrastructure.
- Do not modify previously applied database migrations.
- Do not reset development databases.
- Do not execute destructive database operations without approval.
- Do not expose secrets or sensitive information in logs.
- Do not silently change API contracts.
- Request approval before introducing significant architectural changes.
- Preserve unrelated uncommitted changes.
- Implement features incrementally.
- Run relevant automated tests after each implementation.
- Do not automatically commit or push changes.
- Do not proceed to the next implementation step without developer approval.

## Mandatory backend-first development policy

The developer explicitly requires the entire Phase 1 backend to be completed before frontend feature implementation begins.

After completing Milestone 5:

1. Perform complete backend acceptance testing.
2. Prepare a backend handover.
3. Provide API documentation and a Postman collection.
4. Provide local backend and worker setup instructions.
5. Provide end-to-end testing scenarios.
6. Report security concerns and known limitations.
7. Announce that backend implementation is complete.
8. Pause development for the developer to independently explore the backend.
9. Wait for explicit approval before starting frontend features.

Existing frontend scaffolding and connectivity smoke tests are permitted.

Frontend feature implementation is not permitted until this checkpoint is approved.

---

# 2. Product Overview

CareCircle is a family medication reminder and coordination application designed primarily for Indian families.

The primary use case is adult children living in a different city who want to help their parents manage medication schedules and receive appropriate updates.

The application enables authorized family members to:

- Create family workspaces.
- Invite family members.
- Assign multiple roles.
- Request access to a parent's medication information.
- Obtain explicit parental consent.
- Create medication schedules.
- Deliver scheduled medication reminders.
- Track reported medication responses.
- Receive authorized follow-up notifications.
- View medication history and exceptions.

The application is not a clinical monitoring or medical diagnosis system.

Medication confirmation is self-reported. A reported Taken status does not independently prove medication consumption.

An unanswered reminder must not automatically be classified as a missed medication.

## Phase 1 scope

Phase 1 focuses on medication reminders, responses and family coordination.

The architecture should support future general-purpose family reminders without implementing those features prematurely.

## Explicitly excluded from Phase 1

- Reminder snoozing or Remind Later.
- Unscheduled medication logging.
- Prescription scanning.
- AI-based medical recommendations.
- Medical diagnosis.
- WhatsApp notifications.
- SMS notifications.
- Browser push notifications.
- iOS application.
- File uploads and S3 storage.
- Chat and calling functionality.
- Clinical adherence scoring.
- Complex microservices infrastructure.

---

# 3. Technology Stack

| Layer                         | Technology                            |
| ----------------------------- | ------------------------------------- |
| Repository                    | npm workspaces monorepo               |
| Language                      | TypeScript                            |
| Runtime                       | Node.js 24 LTS                        |
| Backend                       | NestJS 11                             |
| Frontend                      | React and Vite                        |
| Styling                       | Tailwind CSS                          |
| Routing                       | React Router                          |
| Icons                         | Lucide React                          |
| Database                      | PostgreSQL 17                         |
| ORM                           | Prisma 7                              |
| Database driver               | PostgreSQL adapter and pg             |
| Environment validation        | Zod                                   |
| Request DTO validation        | class-validator and class-transformer |
| API documentation             | Swagger / OpenAPI                     |
| Email delivery                | Resend                                |
| Authentication                | Passwordless email OTP                |
| Mobile application            | Planned Capacitor Android application |
| Push notifications            | Planned Firebase Cloud Messaging      |
| Background processing         | Planned PostgreSQL-backed worker      |
| Testing                       | Jest and PostgreSQL integration tests |
| Local database infrastructure | Docker Compose                        |
| Code quality                  | ESLint and Prettier                   |

## Last reported runtime versions

- Node.js: 24.23.0
- npm: 11.21.3
- PostgreSQL: 17.12
- Prisma: 7.10.1
- NestJS common/core: 11.2.12
- @nestjs/swagger: 11.4.8
- Resend SDK: 6.44.0

Verify these versions against the current package files and lockfile.

---

# 4. Architecture Overview

CareCircle uses a modular monolith architecture.

The backend API and future background worker will run as separate processes while sharing the same repository, database and relevant domain services.

Logical architecture:

```text
React Web Application
Capacitor Android Application
             |
             v
        NestJS API
             |
    ---------------------
    |                   |
Domain Modules     Email Provider
    |                   |
    v                   v
PostgreSQL            Resend
    |
    v
Background Worker (planned)
    |
    v
Firebase Cloud Messaging (planned)
```

## Architecture principles

- PostgreSQL is the authoritative data store.
- Backend services own business rules.
- Clients do not determine authorization.
- Medication schedules are evaluated server-side.
- Notifications are generated server-side.
- Android notifications will use FCM.
- The web application will provide dashboard-based alerts.
- External network calls must not occur inside database transactions.
- Multi-tenant access must be enforced consistently.
- Background processing must support retries, idempotency and concurrency protection.

## Infrastructure intentionally avoided

- Redis.
- BullMQ.
- Kafka.
- RabbitMQ.
- Kubernetes.
- S3.
- Independent microservices.

These technologies should only be introduced if a demonstrated requirement justifies them.

---

# 5. Repository Structure

The repository follows an npm workspaces structure.

```text
alert-care/
├── AGENTS.md
├── README.md
├── package.json
├── package-lock.json
├── compose.yaml
├── .env.example
├── .gitignore
├── .editorconfig
├── .nvmrc
├── apps/
│   ├── frontend/
│   │   ├── package.json
│   │   ├── vite.config.ts
│   │   └── src/
│   │       ├── assets/
│   │       ├── components/
│   │       ├── features/
│   │       ├── hooks/
│   │       ├── layouts/
│   │       ├── pages/
│   │       ├── routes/
│   │       ├── services/
│   │       ├── styles/
│   │       └── utils/
│   └── backend/
│       ├── package.json
│       ├── prisma.config.ts
│       ├── .env.example
│       ├── prisma/
│       │   ├── schema.prisma
│       │   └── migrations/
│       ├── src/
│       │   ├── main.ts
│       │   ├── app.module.ts
│       │   ├── common/
│       │   ├── config/
│       │   ├── database/
│       │   ├── generated/
│       │   └── modules/
│       │       ├── health/
│       │       └── email/
│       └── test/
├── packages/
│   └── shared/
└── docs/
    ├── prd.md
    ├── system-architecture.md
    ├── db-design.md
    ├── api-design.md
    ├── ui-ux-specification.md
    └── DECISIONS.md
```

This is a logical overview, not a guaranteed exhaustive current directory listing.

The AuthModule is planned for Step 3.4.2 and should not be assumed to exist until repository inspection confirms it.

---

# 6. Overall Implementation Status

| Milestone / Step | Description                                     | Status                                        |
| ---------------- | ----------------------------------------------- | --------------------------------------------- |
| Milestone 1      | Project foundation                              | Completed                                     |
| 2.1              | PostgreSQL and Docker                           | Completed                                     |
| 2.2              | Backend environment configuration               | Completed                                     |
| 2.3              | Prisma integration                              | Completed                                     |
| 2.4              | Identity and authentication schema              | Completed                                     |
| 2.5              | Family membership and consent schema            | Completed                                     |
| 2.6              | Medication scheduling and dose schema           | Completed                                     |
| 2.6.1            | Medication constraint hardening                 | Completed                                     |
| 2.7              | Alert and notification infrastructure schema    | Completed                                     |
| 2.8              | Development seed infrastructure                 | Completed                                     |
| 2.8.1            | Database integrity and concurrency verification | Completed                                     |
| 3.1              | Standard API responses and exceptions           | Completed                                     |
| 3.2              | DTO validation, request context and logging     | Completed                                     |
| 3.3              | Swagger and OpenAPI                             | Completed                                     |
| 3.4.1            | Email infrastructure and Resend                 | Completed                                     |
| 3.4.2            | OTP generation, persistence and rate limiting   | Implemented and verified on local PostgreSQL  |
| 3.4.3            | Atomic OTP verification                         | Implemented and verified on local PostgreSQL  |
| 3.5.1            | Session issuance                                | Implemented internally                        |
| 3.5.2            | Refresh rotation and logout                     | Implemented and verified internally           |
| 3.5.3            | Authentication guards                           | Implemented and verified                      |
| Milestone 4      | Family management and consent services          | Implemented and verified                      |
| Milestone 5      | Medication and notification engine              | Automated and local smoke verification passed |
| Backend handover | Developer exploration checkpoint                | Mandatory                                     |
| Milestone 6      | Frontend, Android and deployment                | Blocked pending approval                      |

Completed means accepted at the completion-report level, not independently audited in this handover.

---

# 7. Milestone 1 — Project Foundation

## Step 1.1 — Monorepo initialization

Established the npm workspaces repository.

Implemented:

- Private root package.
- Frontend and backend workspaces.
- Shared package directory.
- Single root package-lock.json.
- Node.js version configuration.
- Git ignore rules.
- Editor configuration.
- Root project documentation.
- Agent development instructions.

The repository is intended to support multiple applications without maintaining separate dependency lockfiles.

## Step 1.2 — Frontend foundation

Created the React and Vite frontend with TypeScript.

Established:

- Strict TypeScript configuration.
- Tailwind CSS.
- React Router.
- Lucide React.
- ESLint.
- Feature-oriented folder structure.
- Responsive placeholder application.
- Mobile-first design foundation.

Initial design direction:

| Token          | Value   |
| -------------- | ------- |
| Primary        | #5B5CEB |
| Background     | #F7F8FC |
| Surface        | #FFFFFF |
| Primary text   | #182238 |
| Secondary text | #737D91 |
| Border         | #E5E8F0 |

The UI direction is modern, light, indigo-themed and accessible to elderly users.

No actual authentication, family, medication or notification frontend features have been implemented.

## Step 1.3 — Backend foundation

Created the NestJS backend.

Implemented:

- TypeScript backend application.
- Root AppModule.
- Application bootstrap.
- Global API prefix `/api/v1`.
- Initial HealthModule.
- Initial liveness endpoint.
- Backend development scripts.
- Jest unit and E2E test foundation.

Default backend port: 3000.

## Step 1.4 — Repository tooling

Configured root-level development and verification commands.

Common commands include:

```bash
npm run dev
npm run dev:frontend
npm run dev:backend
npm run build
npm run lint
npm run test
npm run format
npm run format:check
```

Inspect the actual root package.json for the complete current command list.

Configured:

- Concurrent frontend/backend development.
- Repository-wide formatting.
- Workspace-level scripts.
- Environment example files.
- Ignored local secret-bearing environment files.

## Step 1.5 — Frontend/backend connectivity

Configured the Vite development proxy.

```text
Frontend: localhost:5173
Backend:  localhost:3000
API:      /api/v1
```

The frontend uses a native fetch-based health check.

Supported UI states:

- Checking connection.
- Backend connected.
- Backend unavailable.
- Retry.

The frontend avoids hardcoding backend deployment URLs in individual components.

This remains a connectivity smoke test rather than a completed product UI.

---

# 8. Milestone 2 — Infrastructure and Database

## Step 2.1 — PostgreSQL and Docker Compose

Implemented local PostgreSQL infrastructure.

Configuration includes:

- PostgreSQL 17 Alpine image.
- Container name: carecircle-postgres.
- Persistent named Docker volume.
- Localhost-only database port binding.
- Environment-based database credentials.
- PostgreSQL health check.
- Restart policy.

Default development database: `carecircle`.

Root database commands:

```bash
npm run db:up
npm run db:down
npm run db:logs
npm run db:status
```

Database credentials must remain in ignored local environment files.

The Docker volume must not be removed during routine development.

## Step 2.2 — Typed backend environment configuration

Implemented centralized configuration using NestJS ConfigModule and Zod.

Important files:

```text
apps/backend/src/config/
├── environment.schema.ts
├── environment.schema.spec.ts
└── backend.config.ts
```

Initial environment variables include:

- NODE_ENV
- PORT
- DATABASE_URL
- CORS_ORIGINS

Implemented:

- Startup configuration validation.
- Typed configuration access.
- PostgreSQL URL validation.
- Explicit CORS allowlist.
- Credential-compatible CORS configuration.
- Production configuration safeguards.
- Safe startup failure when required configuration is missing.

Later steps extended this configuration for Swagger and email delivery.

Actual current environment variable names must be verified from the repository.

## Step 2.3 — Prisma integration

Installed and configured Prisma 7.

Implemented:

- Prisma CLI.
- Prisma Client.
- PostgreSQL driver adapter.
- PrismaService.
- DatabaseModule.
- Centralized database client lifecycle.
- Graceful application shutdown.
- Safe database readiness checks.

Important files:

```text
apps/backend/prisma.config.ts
apps/backend/prisma/schema.prisma
apps/backend/src/database/database.module.ts
apps/backend/src/database/prisma.service.ts
apps/backend/src/database/prisma.service.spec.ts
```

Generated Prisma Client files are not intended to be manually edited.

### Health endpoints

GET `/api/v1/health`

- Liveness endpoint.
- Does not depend on database connectivity.

GET `/api/v1/health/ready`

- Readiness endpoint.
- Verifies PostgreSQL connectivity.
- Returns HTTP 200 when ready.
- Returns HTTP 503 when the database is unavailable.

Database readiness failure is sanitized and bounded.

## Step 2.4 — Identity and authentication schema

Created the first identity-related database migration.

Tables:

1. users
2. auth_challenges
3. sessions

Migration:

```text
20261206082534_init_identity_auth
```

### users

Stores user identity information.

Logical fields include:

- UUID primary key.
- Normalized unique email.
- Email verification timestamp.
- Optional display name.
- Account status.
- Creation and update timestamps.

Supported account statuses include ACTIVE and DISABLED.

There is no global Admin, Parent or Caregiver role on the user record.

Roles belong to family workspace membership.

### auth_challenges

Stores authentication challenges.

Logical fields include:

- UUID primary key.
- Normalized email.
- Code digest.
- Expiry timestamp.
- Consumption timestamp.
- Verification attempt count.
- Creation timestamp.

Authentication challenges can exist before a user account exists.

Plaintext OTPs must never be stored.

The existing schema predates the final PostgreSQL-backed IP rate-limiting decision. Step 3.4.2 must inspect and extend it if necessary.

### sessions

Stores authentication session information.

Logical fields include:

- UUID primary key.
- User reference.
- Platform.
- Token digest.
- Expiry timestamp.
- Revocation timestamp.
- Last-seen timestamp.
- Refresh-related metadata where supported.

Actual session issuance and refresh logic remain unimplemented.

## Step 2.5 — Family membership and consent schema

Created nine family-related tables.

Migration:

```text
20261206093603_add_family_membership_consent
```

Tables:

1. family_workspaces
2. workspace_members
3. workspace_member_roles
4. workspace_invitations
5. workspace_invitation_roles
6. parent_profiles
7. profile_access_requests
8. profile_access_grants
9. consent_records

### Family workspaces

A workspace represents a family group.

Contains:

- Workspace identity.
- Name.
- Creator.
- Workspace status.

### Workspace membership

Connects users to family workspaces.

Important constraints:

- A user has at most one membership record per workspace.
- Membership status determines active participation.
- Roles are stored separately.

### Workspace roles

Supported roles:

- ADMIN
- PARENT
- CAREGIVER

A user may have multiple roles within a workspace.

Roles do not automatically grant access to a parent's medication information.

### Workspace invitations

Supports email-based family invitations.

Includes:

- Workspace.
- Invited email.
- Inviter.
- Invitation token digest.
- Expiry.
- Invitation status.
- Acceptance, decline or revocation metadata.

Invitation roles are stored separately.

Pending invitation uniqueness is enforced through a partial unique index.

### Parent profiles

A parent profile belongs to a specific user and workspace membership.

Important constraint:

A user may have only one active Parent profile globally.

This is enforced using a PostgreSQL partial unique index.

### Profile access requests

Represents requests to access a parent's information.

Supported scopes:

- VIEW
- MANAGE
- FOLLOWUP

### Profile access grants

Represents explicit parent-approved access.

Rules:

- VIEW allows authorized information access.
- MANAGE requires VIEW and an eligible Admin role.
- FOLLOWUP requires VIEW and an eligible Admin or Caregiver role.
- Access is granted to individual members.
- Admin role alone does not grant access to medication information.
- A parent must explicitly approve each recipient.

Database constraints enforce scope-array integrity, including rejection of invalid duplicates and missing VIEW dependencies.

Service-level role and authorization enforcement remains pending.

### Consent records

Retains consent-related events and scope snapshots.

Consent history is intended to be append-only through service-level enforcement.

### Tenant isolation

Family tables use composite foreign keys where required to prevent cross-workspace references.

Deletion behavior is restrictive to preserve important history.

### Follow-up migration

Removed a redundant parent profile unique index.

```text
20261206112237_remove_redundant_parent_profile_key
```

The original applied migration was preserved.

## Step 2.6 — Medication scheduling and dose schema

Created six medication-related tables.

Migration:

```text
20261206120507_add_medication_scheduling_doses
```

Tables:

1. medications
2. medication_schedules
3. medication_schedule_times
4. schedule_followup_recipients
5. dose_occurrences
6. dose_response_events

### medications

Stores medication information.

Logical fields:

- Workspace ID.
- Parent profile ID.
- Medication name.
- Dose instructions.
- Optional notes.
- Medication status.
- Version.
- Timestamps.

Statuses:

- ACTIVE
- PAUSED
- ARCHIVED

### medication_schedules

Stores recurrence and reminder policy.

Logical fields:

- Workspace ID.
- Medication ID.
- Parent profile ID.
- Recurrence type.
- Selected weekdays.
- IANA timezone.
- Start date.
- Optional end date.
- Reminder mode.
- Grace period.
- Repeat configuration.
- Schedule status.
- Version.

Supported recurrence:

- DAILY
- WEEKLY

WEEKLY supports selected ISO weekdays.

Supported reminder modes:

- GENTLE
- CONFIRMATION_REQUESTED
- FAMILY_FOLLOWUP

Supported schedule statuses:

- ACTIVE
- PAUSED
- ENDED
- ARCHIVED

The parent ID is included to support composite tenant and ownership integrity.

### medication_schedule_times

Stores one or more local wall-clock reminder times per schedule.

Local times are stored separately from UTC dose occurrences.

Minute-level precision is enforced.

### schedule_followup_recipients

Stores the selected family members who may receive follow-up notifications.

Recipients must eventually be validated against active membership, role eligibility and parent-approved FOLLOWUP access.

### dose_occurrences

Represents individual scheduled medication occurrences.

Logical fields include:

- Workspace ID.
- Parent profile ID.
- Schedule ID.
- Scheduled UTC timestamp.
- Local calendar date.
- Timezone.
- Schedule version.
- Occurrence version.
- Status.
- Confirmation deadline.
- Medication snapshot.
- Policy snapshot.

Supported statuses:

- SCHEDULED
- DUE
- UNCONFIRMED
- TAKEN_REPORTED
- SKIPPED_REPORTED
- CANCELLED

Unique schedule and scheduled UTC timestamp prevents duplicate occurrence creation.

Snapshots retain historical medication and policy information.

### dose_response_events

Stores medication response history.

Supported response actions:

- TAKEN
- SKIPPED

Includes:

- Workspace.
- Dose occurrence.
- Actor.
- Response action.
- Previous status where applicable.
- Client occurrence timestamp where supplied.
- Server occurrence timestamp.
- Idempotency key.

Responses are intended to be append-only.

Historical corrections are represented by additional response events rather than deleting prior responses.

### Reminder policy constraints

GENTLE:

- Single reminder.
- No automatic repeat.
- No family follow-up.

CONFIRMATION_REQUESTED:

- Requests a response.
- Optional single repeat.
- Approved 30-minute confirmation window.
- No family follow-up.

FAMILY_FOLLOWUP:

- Configurable grace period.
- Allowed grace periods: 15, 30, 60 or 120 minutes.
- Default grace period: 30 minutes.
- Optional single repeat.
- One authorized follow-up round.

Repeat timing must be earlier than the applicable confirmation or grace deadline.

No snooze functionality exists in Phase 1.

## Step 2.6.1 — Medication constraint hardening

Added a targeted migration to close database integrity gaps.

Migration:

```text
20261206122635_harden_medication_schedule_constraints
```

Changes:

- Made weekdays explicitly NOT NULL.
- Prevented local time value 24:00:00.
- Prevented confirmation deadlines earlier than scheduled UTC timestamps.

Added raw SQL regression tests.

Existing valid data was preserved.

## Step 2.7 — Alert and notification infrastructure schema

Created seven additional tables.

Migration:

```text
20261206185628_add_alert_notification_infrastructure
```

Tables:

1. alert_intents
2. notification_attempts
3. device_installations
4. notification_preferences
5. background_jobs
6. audit_events
7. idempotency_records

### alert_intents

Represents logical notifications independently from provider delivery attempts.

Logical fields include:

- Workspace.
- Subject type.
- Subject ID.
- Recipient user.
- Alert kind.
- Due timestamp.
- Expiry timestamp.
- Dedupe key.
- Occurrence version.
- Status.
- Optional read timestamp.

Phase 1 subject type:

- DOSE

Alert kinds:

- INITIAL
- REPEAT
- FAMILY_FOLLOWUP

Statuses:

- PENDING
- PROCESSING
- RETRY_PENDING
- SENT
- FAILED
- CANCELLED
- EXPIRED

Alert expiry is exactly 60 minutes after the alert's due timestamp.

The SENT status represents provider acceptance under the eventual delivery policy, not confirmed device receipt or user acknowledgement.

### notification_attempts

Stores individual delivery attempts.

Logical fields:

- Workspace.
- Alert intent.
- Device installation.
- Recipient user snapshot.
- Attempt number.
- Status.
- Optional provider message ID.
- Optional sanitized error code.
- Start and finish timestamps.

Statuses:

- CREATED
- PROVIDER_ACCEPTED
- FAILED
- UNKNOWN

Unique alert, installation and attempt number prevents duplicate attempt identities.

Database triggers enforce recipient and device ownership integrity.

Historical attempt identity is immutable.

### device_installations

Stores registered device installations.

Logical fields include:

- Installation key.
- User ID.
- Session ID.
- Platform.
- FCM token ciphertext.
- Keyed token digest.
- Permission status.
- Installation status.
- Last-seen timestamp.

Important rules:

- Multiple active Android devices are supported.
- All eligible active devices should receive notifications.
- Session ownership must match installation ownership.
- Non-null token digests are unique.
- Multiple null token digests are allowed.
- Token encryption and cryptographic key management remain service-level implementation work.

### notification_preferences

Stores explicit user notification preferences.

Supported preferences:

- Sound enabled.
- Vibration enabled.

No global in-app mute, quiet-hours policy or snooze feature is planned for Phase 1.

### background_jobs

Provides durable PostgreSQL-backed background processing infrastructure.

Logical fields:

- Job type.
- Dedupe key.
- Payload.
- Due timestamp.
- State.
- Attempt count.
- Claim token.
- Lease expiry.
- Last error.
- Completion timestamp.

Planned initial job type:

- DISPATCH_ALERT

Job states:

- PENDING
- PROCESSING
- RETRY_PENDING
- COMPLETED
- FAILED
- CANCELLED

Database constraints enforce:

- Deterministic job deduplication.
- Nonnegative attempt counts.
- Valid payload shape.
- Claim and lease consistency.
- Alert reference integrity.

Future worker implementation is expected to use:

- FOR UPDATE SKIP LOCKED.
- Bounded leases.
- Claim-token fencing.
- Retry handling.
- Expired lease recovery.
- Current-state authorization rechecks.

No background worker has been implemented yet.

### audit_events

Stores security and business audit events.

Logical fields include:

- Optional workspace.
- Optional actor.
- Action.
- Entity type.
- Entity ID.
- Request ID.
- Metadata.
- Occurrence timestamp.

Audit events must not contain secrets, raw request bodies or unnecessary medical information.

Append-only service enforcement remains pending.

### idempotency_records

Provides infrastructure for idempotent business operations.

Logical fields:

- Actor.
- Operation.
- Idempotency key.
- Request hash.
- Status.
- Optional result reference.
- Expiry timestamp.

Unique actor, operation and key prevents duplicate operation identity.

Database constraints enforce important identity and transition rules.

Actual idempotency service implementation remains pending.

## Step 2.8 — Development seed infrastructure

Implemented deterministic and repeatable database seeding.

Important files include:

```text
apps/backend/src/database/seed.ts
apps/backend/src/database/seed-fixtures.ts
apps/backend/src/database/seed-safety.ts
apps/backend/src/database/seed-safety.spec.ts
apps/backend/test/seed.integration-spec.ts
```

Seed behavior:

- Creates a consistent synthetic fixture chain.
- Uses stable identifiers.
- Preserves existing unrelated records.
- Preserves modified seed records.
- Rejects conflicting identities.
- Executes transactionally.
- Does not automatically reset databases.
- Does not automatically run during application startup.
- Rejects unexpected database targets.

The last verified development database contained 102 synthetic fixture records across the application tables.

Safety properties:

- No real credentials.
- No usable session credentials.
- Sessions are expired or revoked.
- Device fixtures are inactive.
- No usable FCM tokens.
- Notification jobs are not immediately dispatchable.
- Synthetic token digests do not have intentionally published usable preimages.

Seed execution requires explicit configuration.

## Step 2.8.1 — Database integrity verification

Performed final database integrity and concurrency checks.

Verified databases:

- carecircle
- carecircle_test
- carecircle_migration_verify

Last verified inventory:

| Database object               | Count |
| ----------------------------- | ----: |
| Application tables            |    25 |
| Applied migrations            |     6 |
| Foreign keys                  |    51 |
| Validated check constraints   |    24 |
| Invalid indexes               |     0 |
| Unvalidated constraints       |     0 |
| Application trigger functions |     2 |
| Application triggers          |     2 |

The 25 application tables exclude Prisma's internal migration tracking table.

Verified concurrency between:

- Notification attempt insertion.
- Device installation ownership reassignment.

A PostgreSQL locking strategy ensures that stale notification recipient identities cannot be inserted after conflicting ownership changes.

Historical notification attempt ownership remains preserved.

The scratch migration verification database was retained.

Milestone 2 completed with 52 passing automated tests.

---

# 9. Complete Database Table Inventory

|   # | Table                        | Domain              |
| --: | ---------------------------- | ------------------- |
|   1 | users                        | Identity            |
|   2 | auth_challenges              | Authentication      |
|   3 | sessions                     | Authentication      |
|   4 | family_workspaces            | Family              |
|   5 | workspace_members            | Family              |
|   6 | workspace_member_roles       | Authorization       |
|   7 | workspace_invitations        | Invitations         |
|   8 | workspace_invitation_roles   | Invitations         |
|   9 | parent_profiles              | Parent management   |
|  10 | profile_access_requests      | Consent             |
|  11 | profile_access_grants        | Consent             |
|  12 | consent_records              | Consent history     |
|  13 | medications                  | Medication          |
|  14 | medication_schedules         | Scheduling          |
|  15 | medication_schedule_times    | Scheduling          |
|  16 | schedule_followup_recipients | Follow-up           |
|  17 | dose_occurrences             | Medication tracking |
|  18 | dose_response_events         | Response history    |
|  19 | alert_intents                | Alerts              |
|  20 | notification_attempts        | Delivery            |
|  21 | device_installations         | Devices             |
|  22 | notification_preferences     | Preferences         |
|  23 | background_jobs              | Worker              |
|  24 | audit_events                 | Audit               |
|  25 | idempotency_records          | Idempotency         |

This inventory represents the last verified state before Step 3.4.2.

Do not assume that Step 3.4.2 database changes have already been approved or applied.

---

# 10. Milestone 3 — Backend Foundation and Authentication

## Step 3.1 — Standard API responses and exception handling

Implemented consistent API response contracts.

### Standard success response

```json
{
  "data": {},
  "meta": {
    "requestId": "uuid"
  }
}
```

### Paginated response

```json
{
  "data": [],
  "page": {
    "nextCursor": null,
    "hasMore": false
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Pagination uses an explicit representation rather than guessing based on arbitrary object properties.

### Standard error response

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Safe public error message",
    "details": []
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

### Response interceptor

Implemented global response wrapping.

Responsibilities:

- Wrap ordinary controller results.
- Preserve the standard response contract.
- Support explicitly represented paginated responses.
- Avoid double wrapping.
- Preserve HTTP response semantics.
- Support explicit response-envelope opt-out.

Health endpoints retain their direct response contracts for compatibility.

### Application errors

Introduced a reusable application error abstraction.

Responsibilities:

- Stable application error codes.
- Appropriate HTTP status.
- Safe public message.
- Optional structured details.

### Global exception filter

Implemented centralized exception handling.

Responsibilities:

- Handle known application errors.
- Handle NestJS HTTP exceptions.
- Preserve appropriate HTTP status codes.
- Sanitize unexpected failures.
- Avoid exposing stack traces.
- Avoid exposing SQL errors.
- Avoid exposing Prisma internals.
- Avoid exposing credentials or environment values.

Unexpected failures use a generic server error response.

### Request identifiers

Implemented request identification using server-generated UUIDs.

The request ID is associated with:

- X-Request-Id response header.
- Response metadata.
- Request context.
- Structured logs.

Do not treat request IDs as authentication credentials.

Step 3.1 completed with 92 reported passing tests.

## Step 3.2 — Request validation, context and structured logging

Implemented global request DTO validation.

Dependencies added:

- class-validator
- class-transformer

Important files:

```text
global-validation.pipe.ts
validation-exception.factory.ts
request-context.ts
structured-logger.ts
```

### DTO validation

Configured strict validation behavior.

Requirements implemented:

- Reject unknown fields.
- Disable implicit type conversion.
- Use explicit transformations where required.
- Return bounded validation details.
- Sort validation details deterministically.
- Use static safe validation messages.
- Avoid echoing sensitive rejected values.

### Request context

Implemented request-scoped AsyncLocalStorage.

Allows services to access request context without manually passing request IDs through every function.

Concurrent requests must remain isolated.

### Structured logging

Implemented structured JSON logging.

Supports:

- Request correlation.
- Safe HTTP completion logs.
- Safe HTTP abort logs.
- Operation duration.
- HTTP status information.
- Sanitized diagnostic information.

Sensitive values must not be logged.

### Subsequent race-condition correction

Step 3.3 identified a case where a response could emit close followed by finish, producing both abort and completion logs.

The middleware was corrected to prevent duplicate terminal request logging.

A regression test was added.

### CORS

Allowed cross-origin clients can access X-Request-Id.

### Verification

Step 3.2 completed with:

- 45 unit tests.
- 26 E2E tests.
- 29 PostgreSQL integration tests.
- 100 total passing tests.

## Step 3.3 — Swagger and OpenAPI

Installed @nestjs/swagger 11.4.8.

Implemented documentation endpoints:

```text
GET /api/docs
GET /api/docs-json
```

Swagger documentation:

- Uses relative server URL `/`.
- Includes `/api/v1` exactly once in API paths.
- Documents implemented health endpoints.
- Does not advertise nonexistent authentication or domain endpoints.
- Describes health response contracts.
- Documents request identifiers.

Important files:

```text
swagger.config.ts
health.controller.ts
main.ts
health.e2e-spec.ts
README.md
```

### Production security

The initial Swagger setup required a follow-up correction.

Step 3.4.1 resolved the production exposure issue.

Swagger UI, JSON and YAML documentation are disabled in production.

The exact enablement configuration should be inspected before changing it.

### Remaining documentation verification

Reusable OpenAPI response schemas for future ordinary and paginated domain responses were not explicitly verified in the reviewed completion reports.

The agent should inspect existing schemas and avoid assuming that a complete reusable documentation abstraction already exists.

### Verification

Step 3.3 completed with:

- 46 unit tests.
- 27 E2E tests.
- 29 PostgreSQL integration tests.
- 102 total passing tests.

No database schema or migration changes were introduced.

## Step 3.4.1 — Email provider abstraction and Resend integration

Implemented the email delivery infrastructure required by passwordless authentication.

Installed official Resend SDK 6.44.0.

### Email architecture

```text
Future AuthModule
        |
        v
   EmailService
        |
        v
 EmailProvider interface
        |
        +--> Resend provider
        |
        +--> Test-only mock provider
```

Authentication services should depend on EmailService or provider-independent contracts rather than directly using the Resend SDK.

### Email provider abstraction

Supports provider-independent email delivery.

The reported implementation distinguishes:

- Accepted.
- Rejected.
- Ambiguous.
- Disabled.

Provider acceptance does not prove inbox delivery.

### Resend adapter

Implemented:

- Reusable Resend client.
- Typed configuration.
- Configured sender identity.
- Plain-text email support.
- HTML email support.
- Provider error mapping.
- Bounded timeout handling.
- Cancellation support.
- Provider idempotency support.
- Sanitized diagnostics.

Do not automatically retry an ambiguous send result.

The provider may already have accepted the message.

### EmailService

Provides reusable OTP email delivery functionality.

Responsibilities:

- Accept supplied OTP information.
- Preserve leading zeros.
- Construct the OTP email.
- Delegate to the configured provider.
- Return a typed delivery outcome.
- Preserve safe request correlation.

EmailService does not generate OTPs.

EmailService does not access authentication tables.

### OTP email template

Implemented accessible plain-text and HTML verification emails.

Template characteristics:

- CareCircle branding.
- Six-digit verification code.
- Five-minute expiry information.
- Warning against sharing the code.
- Instructions to ignore unsolicited messages.
- No medication information.
- No family information.
- No unnecessary tracking or external images.

### Environment configuration

Typed email configuration was added.

The proposed variable names included:

- EMAIL_PROVIDER
- RESEND_API_KEY
- EMAIL_FROM_ADDRESS
- EMAIL_FROM_NAME
- EMAIL_TIMEOUT_MS

Inspect the actual environment schema for the final names, defaults and accepted values.

Production configuration must fail closed rather than silently using disabled or mock email delivery.

Automated tests do not require real Resend credentials.

### Mock provider

Implemented a test-only mock email provider.

Supports isolated testing of delivery outcomes and email content without external network requests.

The mock must not be selectable as a production provider.

### Sensitive information restrictions

Never log:

- OTP codes.
- Recipient email addresses.
- Email bodies.
- Resend API keys.
- Raw provider errors.
- Authorization headers.
- Session credentials.

### Actual delivery status

Live Resend email delivery has not been verified.

Mocked integration tests passed.

A real sender, valid credentials and an explicitly authorized recipient are required for a live smoke test.

### Verification

Step 3.4.1 completed with:

- 70 unit tests.
- 28 E2E tests.
- 29 PostgreSQL integration tests.
- 127 total passing tests.

No database schema changes.

No authentication endpoints.

No session issuance.

---

# 11. Step 3.4.2 — Current Approved Implementation Scope

**Status: Approved and implementation prompt issued. Completion has not been verified.**

This section describes what the next implementation must achieve. It must not be interpreted as already implemented functionality.

## Objective

Implement secure OTP generation, challenge persistence, challenge replacement and PostgreSQL-backed rolling rate limiting.

Integrate these operations with the existing EmailService.

Keep authentication operations internal until secure session issuance is ready.

## Approved authentication policies

| Policy                        | Decision                                |
| ----------------------------- | --------------------------------------- |
| Authentication method         | Passwordless email OTP                  |
| OTP length                    | 6 numeric digits                        |
| OTP representation            | String                                  |
| OTP expiry                    | 5 minutes                               |
| Maximum verification attempts | 5 per challenge                         |
| Registration                  | Automatic after successful verification |
| Resend cooldown               | 60 seconds                              |
| Previous challenge            | Invalidate on replacement               |
| Email rate limit              | 5 admitted requests per rolling hour    |
| IP rate limit                 | 20 admitted requests per rolling hour   |
| Rate-limit storage            | PostgreSQL                              |
| OTP storage                   | HMAC-SHA256 keyed digest                |
| Email provider                | Resend                                  |
| Test delivery                 | Mock provider                           |
| Challenge identifier          | Return challengeId                      |
| Rate-limit response           | HTTP 429 with Retry-After               |
| Definitive delivery rejection | Invalidate exact challenge              |
| Ambiguous delivery            | Preserve challenge until expiry         |
| Public endpoint exposure      | Disabled until session issuance         |
| Database changes              | Explicit approval required              |

## Mandatory migration approval checkpoint

The existing auth_challenges schema was created before durable IP-based rate limiting was finalized.

The agent must inspect:

- Actual Prisma model.
- Existing SQL migrations.
- Existing challenge constraints.
- Existing indexes.
- Existing seed fixtures.
- Existing lifecycle semantics.

Potential additional schema requirements include:

- Privacy-preserving IP digest.
- Explicit invalidation timestamp or lifecycle metadata.
- Rate-limit accounting indexes.
- Dedicated rate-limit event table, if justified.

These are candidate designs only.

If schema changes are necessary, provide:

1. Existing schema limitations.
2. Proposed Prisma model changes.
3. Exact proposed SQL migration.
4. Index and constraint rationale.
5. Concurrency strategy.
6. Existing-data compatibility.
7. Seed compatibility.
8. Retention implications.
9. Proposed final table count.
10. Proposed final migration count.

Stop and request approval before modifying Prisma schema or creating or applying migration files.

## Proposed authentication module

```text
apps/backend/src/modules/auth/
├── auth.module.ts
├── otp/
│   ├── otp.service.ts
│   ├── otp.crypto.ts
│   ├── otp.constants.ts
│   ├── otp.types.ts
│   └── otp-challenge.repository.ts
├── rate-limit/
│   ├── auth-rate-limit.service.ts
│   └── auth-rate-limit.repository.ts
└── dto/
    └── request-otp.dto.ts
```

This structure is a recommendation and may be adapted to repository conventions.

Do not create a public AuthController in Step 3.4.2.

## Secure OTP generation

Use Node.js cryptographic randomness.

```typescript
import { randomInt } from "node:crypto";

const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
```

Requirements:

- Uniform six-digit numeric OTP.
- Preserve leading zeros.
- Never use Math.random.
- Never persist plaintext OTPs.
- Never return plaintext OTPs from the service result.
- Never log OTPs.

## OTP digest

Use HMAC-SHA256 with a dedicated secret.

Bind the digest to:

- Versioned OTP-specific domain separator.
- Challenge UUID.
- Normalized email.
- OTP value.

Use unambiguous canonical encoding.

The same OTP must produce different digests when challenge identity differs.

Provide timing-safe digest comparison utilities for future verification.

Actual verification logic belongs to Step 3.4.3.

## Cryptographic configuration

Proposed environment variable:

```text
AUTH_OTP_HMAC_KEY
```

Requirements:

- At least 32 random decoded bytes.
- Strict encoding validation.
- Dedicated key.
- No hardcoded production fallback.
- No reuse of database or Resend credentials.
- No secret values in logs or startup errors.
- Explicit synthetic keys for tests.

The IP digest key strategy remains unresolved.

A separate key or securely domain-separated derived key must be evaluated.

## Email normalization

Requirements:

- Trim surrounding whitespace.
- Lowercase consistently with existing user identity rules.
- Validate email syntax.
- Preserve plus-address tags.
- Do not apply provider-specific alias normalization.
- Reject invalid types and unknown DTO fields.

Use the normalized email consistently for persistence, rate limiting, digest generation and delivery.

## Trusted client IP

The internal service receives a trusted IP from a future transport adapter.

Requirements:

- Validate IPv4 and IPv6.
- Canonicalize equivalent address representations.
- Handle IPv4-mapped IPv6 consistently.
- Do not accept client IP from request bodies.
- Do not trust arbitrary X-Forwarded-For values.
- Do not globally enable Express trust proxy without deployment-specific configuration.
- Avoid storing raw IP addresses.

Trusted proxy configuration and IPv6 subnet policy remain open.

## PostgreSQL-backed rolling rate limiting

Enforce:

- Five admitted requests per normalized email per rolling hour.
- Twenty admitted requests per canonical IP per rolling hour.
- Minimum 60 seconds between admitted requests for the same email.

Important rules:

- Use rolling windows, not calendar-hour buckets.
- Persist admitted request accounting.
- Failed email delivery still counts.
- Expired challenges still count inside the window.
- Invalidated challenges still count inside the window.
- Consumed challenges still count inside the window.
- Throttled requests do not count as admitted requests.
- Throttled requests must not invalidate existing challenges.
- Rate limits must survive application restarts.
- Rate limits must remain correct across multiple API instances.

Compute Retry-After from the actual next eligible request time.

When multiple limits apply, determine when all applicable limits would permit another request.

## Concurrency requirements

The following must be protected atomically:

- Concurrent requests targeting the same email.
- Concurrent requests targeting different emails from the same IP.
- Rate-limit checks.
- Previous challenge invalidation.
- New challenge creation.
- Rate-limit accounting.

Possible implementation mechanisms:

- Transaction-scoped advisory locks.
- Explicit row locks.
- Serializable transactions with bounded retries.

The final locking mechanism is not yet approved or verified.

If advisory locks are used:

- Acquire locks in a consistent global order.
- Use transaction-scoped locks.
- Separate email and IP lock namespaces.
- Ensure queries observe committed state after lock acquisition.
- Bound lock waiting.
- Explain collision behavior.

## OTP request lifecycle

```text
Internal requestOtp operation
            |
            v
Validate email and trusted IP
            |
            v
Begin PostgreSQL transaction
            |
            v
Acquire concurrency protection
            |
            v
Evaluate email/IP limits and cooldown
            |
            +--> Throttled: return typed rate-limit error
            |
            v
Generate challenge ID and OTP
            |
            v
Generate HMAC digest
            |
            v
Invalidate previous eligible challenge
            |
            v
Persist new challenge and accounting
            |
            v
Commit transaction
            |
            v
Call EmailService outside transaction
            |
            v
Handle provider delivery outcome
            |
            v
Return safe internal response
```

The OTP request transaction must not remain open during external email delivery.

## Email outcome handling

| Outcome   | Challenge behavior                                                   |
| --------- | -------------------------------------------------------------------- |
| Accepted  | Preserve challenge eligibility                                       |
| Rejected  | Invalidate the exact associated challenge                            |
| Ambiguous | Preserve until expiry unless independently invalidated               |
| Disabled  | Do not report successful delivery; prevent usable challenge issuance |

Additional requirements:

- Do not invalidate a newer challenge because an older delivery failed.
- Do not restore invalidated challenges.
- Do not extend expiry after provider delay.
- Do not automatically retry ambiguous sends.
- Preserve rate-limit accounting after failure.
- Do not claim exactly-once email delivery.

Residual failure windows must be documented, including process crashes between database commit and email delivery.

## Future OTP request API contract

The future endpoint will be:

```text
POST /api/v1/auth/otp/request
```

Request:

```json
{
  "email": "user@example.com"
}
```

Expected accepted response:

HTTP 202

```json
{
  "data": {
    "challengeId": "uuid",
    "message": "If eligible, an OTP will be sent to your email.",
    "retryAfterSeconds": 60
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Rate-limited responses will use:

- HTTP 429.
- Retry-After header.
- Standard error envelope.
- Account-independent error information.

Exact delivery-failure HTTP semantics remain to be finalized before endpoint exposure.

## Step 3.4.2 testing requirements

Unit tests must cover:

- OTP generation.
- Leading-zero preservation.
- HMAC digest correctness.
- Timing-safe comparison.
- Key validation.
- Email normalization.
- IP canonicalization.
- Rolling-window calculations.
- Cooldown calculations.
- Retry-After calculations.
- Delivery outcome handling.
- Sensitive information exclusion.

PostgreSQL integration tests must cover:

- Challenge creation.
- Exact five-minute expiry.
- Initial zero attempt count.
- Email rate limit.
- IP rate limit.
- Cooldown.
- Rolling-window boundaries.
- Concurrent same-email requests.
- Concurrent same-IP requests across different emails.
- Atomic challenge replacement.
- Transaction rollback.
- Failed delivery accounting.
- Definitive rejection invalidation.
- Ambiguous delivery preservation.
- Delayed older delivery outcomes.
- Preservation of unrelated users and sessions.

Use independent database connections for concurrency verification.

No real emails should be sent by automated tests.

## Step 3.4.2 exclusions

Do not implement:

- Actual OTP verification.
- Verification attempt mutation.
- User registration.
- Session issuance.
- Session refresh.
- Authentication guards.
- Authorization guards.
- Public authentication endpoints.
- JWT authentication.
- Email queues.
- Background workers.
- Frontend authentication screens.

---

# 12. Upcoming Authentication Implementation

## Step 3.4.3 — Atomic OTP verification

Planned responsibilities:

- Validate challenge identity.
- Validate normalized email.
- Validate OTP format.
- Verify HMAC digest.
- Enforce expiry.
- Enforce invalidation.
- Enforce maximum attempts.
- Atomically increment failed attempts.
- Prevent concurrent successful consumption.
- Resolve or create verified user.
- Reject disabled users.
- Preserve account-independent error behavior.

The verification service must ultimately integrate with session issuance so that OTP consumption and successful login cannot produce an insecure or misleading result.

Public verification remains disabled until secure session issuance is available.

## Step 3.5.1 — Session issuance

Planned responsibilities:

- Establish authenticated sessions.
- Generate secure session credentials.
- Store credential digests.
- Distinguish web and Android session handling.
- Enforce expiry and revocation.
- Integrate OTP verification with session creation.

Proposed web design:

- Opaque session credential.
- HttpOnly cookie.
- Secure cookie configuration.
- Appropriate SameSite policy.
- CSRF protection.

Proposed Android design:

- Short-lived access credential.
- Rotating refresh credential.
- OS-backed secure storage.

Exact credential lifetimes, formats and rotation policies require final review.

Do not assume JWT is the finalized authentication mechanism.

## Step 3.5.2 — Session rotation and logout

Internal Android refresh rotation and multi-generation replay detection are implemented, along with current-session logout, owned-session revocation, and cookie-clearing options. Session listing and the public authentication transport remain pending.

## Step 3.5.3 — Authentication guards

Planned responsibilities:

- Authenticate incoming requests.
- Resolve authenticated user context.
- Reject revoked or expired sessions.
- Reject disabled accounts.
- Provide reusable authentication guards.
- Support protected user profile endpoints.

---

# 13. Planned Authentication API Inventory

All routes are relative to `/api/v1`.

| Method | Route                 | Implementation status   |
| ------ | --------------------- | ----------------------- |
| POST   | /auth/otp/request     | Pending public exposure |
| POST   | /auth/otp/verify      | Pending                 |
| POST   | /auth/session/refresh | Pending                 |
| POST   | /auth/logout          | Pending                 |
| GET    | /me                   | Pending                 |
| PATCH  | /me                   | Pending                 |
| GET    | /me/sessions          | Pending                 |
| DELETE | /me/sessions/:id      | Pending                 |

The only implemented application API routes verified at the last completed step are the health and readiness endpoints.

Swagger documentation endpoints are development infrastructure rather than product business APIs.

---

# 14. Finalized Family and Consent Policies

These decisions must be preserved during Milestone 4.

## Roles

- ADMIN
- PARENT
- CAREGIVER

Multiple roles per workspace member are allowed.

A user may participate in multiple family workspaces.

A user may have only one active Parent profile globally.

## Consent

Parent approval is individual and explicit.

Admin role does not automatically grant medication access.

Access scopes:

- VIEW
- MANAGE
- FOLLOWUP

MANAGE requires eligible Admin role and VIEW.

FOLLOWUP requires eligible Admin or Caregiver role and VIEW.

Parents report their own medication responses.

Only authorized Admins manage medication schedules.

## Parent departure

When a parent leaves a family:

- Deactivate the parent profile.
- Stop future reminders.
- Revoke or disable applicable access.
- Retain permitted historical information.

Detailed retention and historical access policies require implementation review.

## Future service-level invariants

The database alone does not implement all authorization rules.

Milestone 4 must enforce:

- Active workspace membership.
- Role eligibility.
- Parent-specific access grants.
- Consent revocation.
- Last active Admin protection.
- Invitation lifecycle.
- Membership removal.
- Scope dependencies.
- Audit history.

---

# 15. Finalized Medication and Notification Policies

These decisions must be preserved during Milestone 5.

## Scheduling

- Daily recurrence.
- Selected weekdays.
- Multiple local reminder times.
- IANA timezone.
- UTC occurrence timestamps.
- Start and end date boundaries.
- Atomic medication and schedule activation.
- Schedule versioning.
- Historical occurrence snapshots.

## Medication responses

Supported actions:

- TAKEN
- SKIPPED

No Remind Later or snooze.

No unscheduled medication logging.

Historical corrections are allowed within seven days.

Offline response submission uses manual retry rather than a durable offline queue.

## Reminder behavior

GENTLE:

- Single reminder.
- No automatic repeat.
- No family escalation.

CONFIRMATION_REQUESTED:

- Requests a medication response.
- Optional single repeat.
- 30-minute confirmation window.
- No family escalation.

FAMILY_FOLLOWUP:

- Configurable grace period.
- Default 30 minutes.
- Optional single repeat.
- Authorized follow-up recipients.
- One follow-up round.

A Skipped response is displayed to authorized family members.

Skipped does not trigger an additional automatic follow-up notification.

Taken and Skipped responses cancel applicable pending repeat and follow-up alerts.

An unanswered confirmation is UNCONFIRMED, not automatically missed.

## Notification delivery

- Server-generated notifications.
- Android native push through planned FCM integration.
- Notify all eligible active registered Android devices.
- Web dashboard alerts only.
- Alert expiry exactly 60 minutes after alert due time.
- Delayed alerts must not be sent after expiry.
- Sound and vibration preferences supported.
- No global in-app mute.
- No snoozing.

Provider acceptance does not guarantee actual delivery.

## Background worker

Planned PostgreSQL-backed worker.

Expected behavior:

- Claim due jobs safely.
- Use leases and fencing tokens.
- Recover expired leases.
- Recheck current consent and medication state.
- Recheck device eligibility.
- Prevent duplicate logical alerts.
- Handle provider failures.
- Avoid external calls inside database transactions.

Exact retry count, scheduling horizon and cleanup retention policies remain subject to review.

---

# 16. Testing Infrastructure

The project uses three primary automated test categories.

## Unit tests

Cover:

- Environment validation.
- Database service behavior.
- Response contracts.
- Exception handling.
- Request identification.
- Request context.
- DTO validation.
- Structured logging.
- Email templates.
- Email provider adapters.
- Email configuration.

## E2E tests

Cover actual NestJS HTTP behavior.

Examples:

- Health endpoints.
- Readiness endpoints.
- Standard API envelopes.
- Request ID correlation.
- Validation errors.
- Error sanitization.
- Concurrent request context isolation.
- CORS request ID exposure.
- Swagger behavior.
- Production Swagger disablement.

## PostgreSQL integration tests

Use the isolated carecircle_test database.

Cover:

- Identity schema.
- Family membership and consent integrity.
- Medication scheduling constraints.
- Notification infrastructure constraints.
- Seed behavior.
- Cross-workspace references.
- Unique and partial unique indexes.
- Notification attempt ownership.
- Transaction concurrency.

Important existing integration test files include:

```text
identity-schema.integration-spec.ts
family-consent.integration-spec.ts
medication-scheduling.integration-spec.ts
notification-infrastructure.integration-spec.ts
seed.integration-spec.ts
```

Integration tests must not accidentally run against the development database.

Missing TEST_DATABASE_URL must cause a safe failure.

## Last verified test counts

| Step  | Unit | E2E | Integration | Total |
| ----- | ---: | --: | ----------: | ----: |
| 2.7   |   15 |   4 |          25 |    44 |
| 2.8   |   19 |   4 |          27 |    50 |
| 2.8.1 |   19 |   4 |          29 |    52 |
| 3.1   |    — |   — |           — |    92 |
| 3.2   |   45 |  26 |          29 |   100 |
| 3.3   |   46 |  27 |          29 |   102 |
| 3.4.1 |   70 |  28 |          29 |   127 |

Step 3.4.2 verification passed 113 unit, 29 E2E, and 44 PostgreSQL integration tests (186 total).

---

# 17. Local Development and Verification

Inspect package.json files before executing commands.

Typical startup:

```bash
npm ci
npm run db:up
npm run dev
```

Backend only:

```bash
npm run dev:backend
```

Frontend only:

```bash
npm run dev:frontend
```

Quality checks:

```bash
npm run build
npm run lint
npm run format:check
npm run test
```

Prisma commands exposed through project scripts include database validation and client generation.

Use the repository's documented commands rather than inventing migration or reset commands.

## Local endpoints

| Service      | URL                                       |
| ------------ | ----------------------------------------- |
| Frontend     | http://localhost:5173                     |
| Backend      | http://localhost:3000                     |
| Liveness     | http://localhost:3000/api/v1/health       |
| Readiness    | http://localhost:3000/api/v1/health/ready |
| Swagger UI   | http://localhost:3000/api/docs            |
| OpenAPI JSON | http://localhost:3000/api/docs-json       |

Swagger availability depends on environment configuration.

## Database safety

Before executing integration tests or migrations:

1. Verify database configuration.
2. Verify actual database identity.
3. Verify migration status.
4. Ensure the target is authorized.
5. Preserve development records.
6. Never reset the development database.

Use carecircle_test for automated PostgreSQL integration testing.

---

# 18. Security Architecture and Outstanding Concerns

## Implemented safeguards

- Typed environment validation.
- Secret-bearing environment files ignored by Git.
- Safe startup configuration errors.
- Explicit CORS allowlist.
- Request ID correlation.
- Strict DTO validation.
- Unknown property rejection.
- Sanitized exception responses.
- Structured logging restrictions.
- PostgreSQL tenant integrity constraints.
- Restrictive foreign key deletion behavior.
- Deterministic seed safety.
- Production Swagger disablement.
- Provider-independent email error handling.
- Test-only mock email delivery.

## Approved but not yet verified

- Dedicated OTP HMAC key.
- Persistent rolling OTP rate limiting.
- Trusted IP canonicalization.
- Atomic challenge replacement.
- Secure OTP verification.
- Session credential issuance.
- Session rotation.
- Authentication guards.
- Authorization services.
- Device token encryption.
- Worker authorization rechecks.

## Dependency audit findings

Last reported npm audit:

- 22 total findings.
- 19 moderate findings.
- 3 high package records.

Moderate findings primarily involve development tooling, including Jest and Nest CLI dependency trees.

High findings involve:

- Effect ReDoS advisory.
- @prisma/config.
- Prisma dependency chain.

The production-only audit still reported three high package records.

The current API reportedly does not invoke the Prisma CLI or affected Effect functionality in the request path. This does not conclusively establish that the vulnerability is unreachable.

Required before production:

- Inspect actual deployment dependency tree.
- Verify whether Prisma CLI is shipped.
- Review advisory reachability.
- Evaluate compatible remediation.
- Repeat production dependency audits.

Do not run npm audit fix --force.

Do not downgrade Prisma solely to satisfy an automated audit recommendation.

## Other outstanding concerns

- Live Resend delivery not verified.
- Reusable OpenAPI response schemas not fully verified.
- Minor line-ending consistency issue previously reported.
- Final OTP schema changes not approved.
- OTP and IP digest key rotation strategy unresolved.
- Authentication metadata retention unresolved.
- Trusted deployment proxy topology unresolved.
- Session credential lifetime and rotation details unresolved.
- Final deployment and production security review pending.

---

# 19. Git and Change Management

The last reviewed reports indicated that some completed Step 3.2, 3.3 and 3.4.1 changes may remain uncommitted.

Inspect actual Git status.

```bash
git status --short
git diff --stat
git diff --check
git diff --cached --stat
```

Suggested logical commit messages:

```text
feat(api): add request validation, context and structured logging

feat(api): configure Swagger and OpenAPI documentation

fix(api): disable Swagger documentation in production

feat(email): add Resend provider and OTP email templates

feat(auth): add secure OTP challenges and persistent rate limiting
```

The final authentication commit is only appropriate after Step 3.4.2 implementation has been completed and reviewed.

Do not assume any suggested commit has already been created.

Do not automatically commit or push.

---

# 20. Remaining Development Roadmap

## Milestone 3 — Authentication

- Complete Step 3.4.2.
- Implement atomic OTP verification.
- Implement web and Android session issuance.
- Implement refresh rotation and revocation.
- Implement authentication guards.
- Implement authenticated user endpoints.
- Perform authentication security verification.

## Milestone 4 — Family Management and Consent

Implement:

- Family workspace creation.
- Workspace membership.
- Multiple workspace roles.
- Invitations.
- Parent profile activation.
- Access requests.
- Access grants.
- Consent approval and revocation.
- Workspace member removal.
- Authorization services.
- Audit events.

## Milestone 5 — Medication and Notification Engine

Implement:

- Medication CRUD.
- Atomic medication and schedule activation.
- Schedule recurrence.
- Timezone-aware occurrence generation.
- Schedule modification and reconciliation.
- Pause, resume and archive operations.
- Medication responses.
- Historical corrections.
- Idempotent operations.
- Alert intent generation.
- PostgreSQL background worker.
- Job leasing and retries.
- Device registration.
- FCM integration.
- Follow-up notifications.
- Dashboard APIs.
- Medication history APIs.
- Notification preference APIs.
- End-to-end backend verification.

## Mandatory Backend Completion Checkpoint

After Milestone 5:

- Verify all planned backend APIs.
- Verify database integrity.
- Verify authentication and authorization.
- Verify concurrent operations.
- Verify real email delivery.
- Verify notification provider integration.
- Verify background worker behavior.
- Review security findings.
- Prepare Postman collection.
- Prepare API documentation.
- Prepare testing guide.
- Prepare architecture walkthrough.
- Prepare local setup instructions.
- Report all known limitations.

Then pause implementation.

The developer must be allowed to independently explore, test and understand the backend.

Do not begin frontend feature implementation until explicit approval.

## Milestone 6 — Frontend, Android and Deployment

Only after backend handover approval:

- Implement frontend design system.
- Implement authentication screens.
- Implement role-aware navigation.
- Implement family management UI.
- Implement consent UI.
- Implement medication management UI.
- Implement parent Today screen.
- Implement medication response flows.
- Implement caregiver and Admin dashboards.
- Implement history and alerts.
- Integrate frontend APIs.
- Package Android application using Capacitor.
- Integrate native Android push notifications.
- Perform release and deployment verification.

---

# 21. Immediate Instructions for the Receiving Agent

The current task is to understand the existing CareCircle implementation and continue Step 3.4.2 only when requested.

Start with a read-only repository inspection.

Report:

1. Current Git branch and worktree status.
2. Current repository structure.
3. Installed dependency versions.
4. Actual environment configuration requirements.
5. Actual database schema.
6. Applied migration inventory.
7. Existing authentication and email implementation.
8. Current automated test inventory.
9. Differences between this handover and the actual repository.
10. Whether Step 3.4.2 has already started.
11. Whether additional authentication schema changes are required.
12. Any blockers or security concerns.

Do not reimplement completed functionality.

Do not assume proposed Step 3.4.2 code exists.

If additional schema changes are required, stop at the migration approval checkpoint.

Do not begin Step 3.4.3 or frontend development.

---

# 22. Current State Summary

CareCircle has a substantial backend foundation.

Completed work includes:

- Monorepo and application scaffolding.
- PostgreSQL infrastructure.
- Prisma integration.
- 25 application tables.
- Six database migrations.
- Deterministic development seeds.
- Tenant integrity constraints.
- Database concurrency verification.
- Standard API response contracts.
- Global exception handling.
- Strict DTO validation.
- Request context.
- Structured logging.
- Swagger documentation.
- Email delivery abstraction.
- Resend integration.
- OTP email templates.
- Mock email provider.
- 127 passing automated tests at the last completed checkpoint.

The current implementation focus is secure authentication infrastructure.

The project has not yet completed authentication, family business services, medication business services, background workers or frontend features.

Database infrastructure for many of these domains already exists, but the presence of a table must not be confused with implemented business functionality.

The next approved step is 3.4.2.

The backend must be completed and handed over before frontend development begins.
