# CareCircle implementation status

## Executive summary

- **Last updated** — December 20, 2026
- **Current phase** — Phase 1 MVP, Step 6.7 Final Frontend Acceptance and Android Stabilization
- **Repository** — `Mann-tech13/alert-care`

CareCircle helps families coordinate medication reminders. Parents control medical sharing and report their own doses.

| Area                            | Current status                                                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Backend implementation          | All five functional backend milestones are complete.                                                                         |
| Local backend acceptance        | **PASS.** The backend is ready for independent developer exploration.                                                        |
| Production deployment readiness | **NOT VERIFIED.** Live integration, operational, privacy, and dependency gates remain open.                                  |
| Web frontend                    | Core WEB Admin, Parent and Caregiver workflows are implemented. Local WEB acceptance passed.                                 |
| Android client                  | The Capacitor client and local debug APK are implemented. Live Firebase delivery and physical-device acceptance remain open. |

The [PRD](prd.md) and [finalized decisions](DECISIONS.md) govern product scope. Repository instructions, local setup, API contracts, and the developer walkthrough are maintained in [AGENTS.md](../AGENTS.md), [README.md](../README.md), [API design](api-design.md), and [Backend handover](BACKEND_HANDOVER.md).

## Milestone 1 — Project foundation

| Step                   | Completed implementation                                                                                                                                                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1 Monorepo           | Private npm workspace root with `apps/*`, `packages/*`, a shared lockfile, Node.js 24 configuration, editor settings, and Git exclusions for local secrets and generated files. `packages/` reserves space for shared code and currently contains a placeholder. |
| 1.2 Frontend scaffold  | React, Vite, strict TypeScript, Tailwind CSS, and React Router. The responsive home screen shows checking, connected, and unavailable states and provides a retry action.                                                                                        |
| 1.3 Backend scaffold   | Modular NestJS and TypeScript, application bootstrap, global `/api/v1` prefix, HealthModule, and Jest unit and HTTP E2E setup. The default API port is 3000.                                                                                                     |
| 1.4 Repository tooling | Concurrent or independent development processes, workspace builds and lint, root Jest and Prettier commands, and environment examples. ESLint and strict TypeScript apply to the application workspaces.                                                         |
| 1.5 Connectivity       | Vite proxies `/api` from port 5173 to the backend at port 3000. The frontend calls `GET /api/v1/health` with an abortable fetch and validates the response shape.                                                                                                |

## Milestone 2 — Database and infrastructure

| Step                            | Completed implementation                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1 PostgreSQL                  | Docker Compose service with configurable host port, named persistent volume, and health check. Root scripts start, stop, inspect, and read logs from PostgreSQL.                                                                                                                                                                                                                    |
| 2.2 Configuration               | Startup validation for typed environment values. Docker Compose and the backend use separate environment files. Explicit environment values take precedence over backend file defaults.                                                                                                                                                                                             |
| 2.3 Prisma                      | Prisma ORM 7 with the PostgreSQL driver adapter and application-managed connection lifecycle. Scripts generate and validate the client, inspect migration status, and deploy approved migrations. Liveness reports process health and readiness checks PostgreSQL.                                                                                                                  |
| 2.4 Identity                    | Added users, OTP challenges, and sessions. Subsequent authentication migrations added admission ledgers, Android credentials, and refresh history.                                                                                                                                                                                                                                  |
| 2.5 Family and consent          | Added workspaces, memberships and roles, invitations and roles, Parent profiles, individual access requests and grants, and consent history. Composite tenant keys protect ownership relationships. A partial unique index permits one active Parent profile per user globally. A follow-up migration removed a redundant Parent profile key.                                       |
| 2.6–2.6.1 Scheduling            | Added medications, schedules, distinct wall-clock times, selected follow-up recipients, dose occurrences, and response events. Constraints enforce recurrence and reminder configuration, schedule ownership, unique occurrence instants, and valid deadlines. A hardening migration tightened array nullability, local-time bounds, and deadline validation.                       |
| 2.7 Notifications and jobs      | Added alert intents, notification attempts, device installations, preferences, dispatch jobs, audit events, and idempotency records. Unique keys support deduplication. Partial indexes support due job and lease queries. Database checks and triggers protect job state, idempotency transitions, and historical notification attempt identity during device rebinding.           |
| 2.8–2.8.1 Seed and verification | Added opt-in, deterministic synthetic development fixtures with target checks and preservation of unrelated data. Fixtures use inert session and notification credentials. Verified schema constraints and concurrency, including device ownership changes racing with notification attempt insertion. PostgreSQL integration suites require a separate loopback `*_test` database. |

The Milestone 2 baseline was six migrations and 25 application tables. Final backend acceptance recorded 11 applied migrations and 28 application tables in both `carecircle` and `carecircle_test`, excluding Prisma's internal tracking table. The committed schema contains 28 models.

| Migration                                               | Purpose                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| `20261206082534_init_identity_auth`                     | Users, challenges, and sessions                             |
| `20261206093603_add_family_membership_consent`          | Family membership and consent                               |
| `20261206112237_remove_redundant_parent_profile_key`    | Parent key cleanup                                          |
| `20261206120507_add_medication_scheduling_doses`        | Medication scheduling and dose history                      |
| `20261206122635_harden_medication_schedule_constraints` | Schedule and dose constraints                               |
| `20261206185628_add_alert_notification_infrastructure`  | Alerts, delivery, jobs, audit, and idempotency              |
| `20261207100000_add_otp_rate_limit_metadata`            | Challenge invalidation and keyed request admission metadata |
| `20261213100000_add_otp_verification_events`            | Independent verification admission ledger                   |
| `20261213120000_add_session_credentials`                | Android access deadline and refresh digest                  |
| `20261213140000_add_session_refresh_token_history`      | Retired Android refresh digests                             |
| `20261213160000_add_refresh_rate_limit_events`          | Independent refresh admission ledger                        |

Database relationships and operating instructions are in the [database design](db-design.md) and [handover walkthrough](BACKEND_HANDOVER.md#database-walkthrough).

## Milestone 3 — Backend foundation and authentication

- **3.1 Standard responses and errors.** Feature responses use `{data, meta}` or `{data, page, meta}` for cursor pagination. Global exception handling emits `{error, meta}`, sanitizes unexpected failures, and includes the request ID. Health successes and bodyless responses follow their explicit route contracts.
- **3.2 Validation, context, and logging.** A global DTO pipe rejects unknown fields. Request middleware generates or validates a request ID and exposes `X-Request-Id`. Structured request logs record route, status, and duration. General logs exclude credentials and medical details. CORS uses an explicit origin allowlist.
- **3.3 OpenAPI.** Development Swagger exposes the UI and OpenAPI JSON and documents WEB cookie and Android bearer authentication, CSRF, DTOs, pagination, and response envelopes. Production mode disables Swagger.
- **3.4.1 Email.** Added a Resend provider behind the email abstraction. OTP and invitation delivery use the provider, with mocked delivery in automated tests. Startup validates Resend configuration when enabled.
- **3.4.2 OTP issuance and request admission.** Six-digit OTPs expire in five minutes. The service stores a versioned HMAC digest bound to the challenge UUID and normalized email. Sorted PostgreSQL advisory locks serialize admission and replacement. Limits are five requests per email and 20 per trusted source IP per rolling hour, with a 60-second per-email cooldown. Provider rejection invalidates the exact challenge, and ambiguous delivery preserves it. Admitted requests return a generic receipt with the challenge ID.
- **3.4.3 OTP verification.** The separate verification ledger admits 30 valid submissions per source IP per rolling 15 minutes. PostgreSQL serializes consumption and persists incorrect attempts, invalidating the challenge after five. Verified-user resolution participates in the transaction that consumes the challenge.
- **3.5.1 Session issuance.** Successful OTP consumption, verified-user resolution or registration, and session creation commit atomically. Random opaque credentials have purpose-specific prefixes. PostgreSQL stores SHA-256 digests. WEB and Android sessions have a 30-day absolute lifetime, and Android access credentials last 15 minutes.
- **3.5.2 Rotation and revocation.** Android refresh rotates both credentials while preserving the original absolute deadline. Reuse of a retired refresh digest revokes the affected session. Logout, owned-session revocation, and replay deactivate bound installations and clear both stored notification credential fields atomically. Historical session, installation, and attempt rows are retained.
- **3.5.3 Public authentication and profile API.** The global guard checks protected sessions against PostgreSQL and creates the trusted actor context. WEB uses a host-only HttpOnly SameSite=Lax cookie, Secure in production, plus exact Origin and signed CSRF proof checks for mutations. Android uses explicit native transport and a bearer access credential without browser metadata. Refresh admission is capped at 60 requests per trusted IP per rolling 15 minutes. Users can read their profile, update their display name, list active owned sessions, and revoke another owned session.

OTP and session features were built internally before public exposure in Step 3.5.3. The later authentication migrations were exercised in `carecircle_test` before deployment to the local development database. At public exposure, HTTP E2E coverage moved from route-absence assertions to authentication and protected-route checks, with PostgreSQL HTTP tests covering the complete flows.

## Milestone 4 — Family management and consent

- Verified users can create and list workspaces, read workspace details, and update names as Admin. Workspace creation atomically creates the creator's Admin membership.
- Members can have Admin, Parent, and Caregiver roles concurrently. Role changes and removal are serialized under a workspace lock. Last-active-Admin protection prevents concurrent changes from leaving the workspace without an Admin.
- Admins create, list, resend, and cancel invitations. Preview, acceptance, and decline require a verified account with the matching email. Invitations expire after seven days and resend rotates the credential. Acceptance atomically establishes membership, roles, and the Parent profile where applicable.
- Parent activation enforces one active profile per user globally. Loss of the Parent role or workspace departure deactivates the profile. Membership removal revokes related grants, and role changes remove ineligible scopes. Historical rows remain subject to authorized access.
- Admins request individual access. The Parent approves or declines requests and can create, edit, or revoke grants. Grant changes append consent history. VIEW is required alongside MANAGE or FOLLOWUP. MANAGE requires Admin, and FOLLOWUP requires Admin or Caregiver. Membership alone does not grant medical access.
- Shared authorization helpers enforce workspace membership, roles, profile ownership, and current consent. The Parent can view and report their own doses, including when they also hold Admin, and cannot manage their own schedule.

## Milestone 5 — Medications, reminders, and notifications

- **Medication and schedule lifecycle.** Authorized Admins activate medication, schedules, occurrences, alert intents, and jobs in one transaction. The API supports edits, pause, resume, and terminal archive. Version checks and idempotency govern applicable writes. Changes reconcile future occurrences and preserve elapsed snapshots.
- **Occurrence generation.** Daily or selected weekday schedules support multiple distinct local times, IANA timezones, and inclusive date bounds. A 14-local-day horizon is generated in UTC, using the earlier instant on a DST overlap and skipping nonexistent local times. The worker extends the horizon every five minutes. Activation and resume skip elapsed times.
- **Responses and dashboards.** Only the Parent can report Taken or Skipped for their dose through the inclusive seven-day window. An identical action is a no-op. An eligible correction appends a historical event. Responses cancel pending alerts and jobs. Today's doses, upcoming doses, history, and dashboard counts are filtered by current authorization.
- **Reminder modes.** Gentle has one reminder and neutral unanswered status. Confirmation requested has a 30-minute window and an optional repeat. Family follow-up has a configurable 15-, 30-, 60-, or 120-minute grace period, an optional repeat, and one notification round for approved selected recipients. Grace defaults to 30 minutes. An enabled repeat defaults to ten minutes and must precede the deadline. Skipped never triggers escalation. Revocation removes selected recipients and cancels pending work. An active family follow-up schedule with no remaining selected recipients exposes `requiresFollowupRecipients`.
- **Worker and dispatch.** A separate NestJS worker claims PostgreSQL jobs using `FOR UPDATE SKIP LOCKED`. It checks occurrence revision, response state, membership, consent, device eligibility, and session validity. External sends occur outside the transaction. Claim tokens fence completion, and expired leases can be recovered. Each alert expires after 60 minutes. Transient and ambiguous outcomes can be retried up to three total attempts per installation within expiry. Definitive permanent failures are terminal.
- **Device and alert APIs.** Android installation registration binds to the authenticated user and session. Tokens are encrypted with AES-GCM and indexed via a separate keyed HMAC digest. The API exposes safe installation metadata, sound and vibration preferences, authorized alert history, and explicit in-app read state. Firebase HTTP v1 sends a generic payload with an opaque alert ID. Mock providers support isolated verification.

## Step 6.1 — Frontend foundation and design system

Added local Inter, semantic design tokens, reusable controls and feedback, responsive role shells, and public and protected route boundaries. TanStack Query manages in-memory server state. React Hook Form and Zod establish form and validation patterns. The typed WEB API client supports backend envelopes, cancellation, CSRF headers, and credentialed same-origin requests. The public health check reaches the existing API. The component and role showcase is excluded from the production route table and JavaScript bundle.

Local verification covered the components and three role layouts at 360, 390, 768, 1024, and 1440px. Refer to the [frontend architecture](FRONTEND_ARCHITECTURE.md) and [visual verification](design/verification/6.1/README.md) for implemented patterns, captures, and pending feature checks.

Step 6.1 passed 21 frontend tests and all 319 backend regression tests. Both builds, frontend type checking, lint, formatting, and the live health proxy passed. The isolated PostgreSQL run verified 11 migration checksums and 28 application tables on both local databases. Development and test data snapshots matched before and after the suite. The full audit returned 19 moderate and 3 high findings, with 3 high findings in the production dependency tree.

## Step 6.2 — WEB authentication and onboarding

Implemented WEB email OTP sign-in, authoritative session bootstrap and reload, both CSRF proof purposes, protected routing, profile editing, owned-session management, and sign-out. The authenticated family entry lists actual workspace memberships and all eligible roles.

Local verification passed 39 frontend tests and all 319 backend regression tests. Builds, frontend type checking, lint, formatting, and production showcase exclusion passed.

Connected Chrome verification used the actual API, mock email, and isolated PostgreSQL records. It confirmed cookie issuance, CSRF-protected changes, session restoration and revocation, logout, and separate-account sign-in. All 319 backend regression tests passed. Database snapshots matched, and both local databases retained 11 matching migrations and 28 application tables. See [frontend architecture](FRONTEND_ARCHITECTURE.md) and [visual verification](design/verification/6.2/README.md).

## Step 6.3 — WEB family management and consent

Implemented family creation and selection, workspace and role switching, renaming, member roles and departure, verified-email invitations, and Parent profile entry points. The Parent roster uses the minimal membership response. Parent details require ownership or VIEW consent. Admins can submit and cancel individual requests. Parents can approve an eligible subset, decline, grant or edit access, revoke individual or all access, and see consent history.

Family requests use the existing WEB session, CSRF proof, and cursor pagination. Invitation operations use idempotency keys where required. Protected reads are scoped by account, workspace, role, and resource, with refetch on focus and cache eviction on context change. Invitation entry accepts the token provided by the email and supports an in-memory link handoff.

Local connected browser acceptance passed with mock email and isolated PostgreSQL fixtures. Both local databases retained matching migration checksums, and data snapshots matched before and after verification. Step 6.3 required no backend, migration, or dependency changes. [Route and API inventory](FRONTEND_ARCHITECTURE.md#web-family-workspaces-and-consent) · [Browser and visual verification](design/verification/6.3/README.md)

Step 6.3 passed 56 frontend automated tests and all 319 backend regression tests. The dependency audit recorded 19 moderate and three high findings overall, including three production findings for one advisory. Vite reported a large initial JavaScript chunk, and PostgreSQL integration tests reported the existing driver deprecation warning.

## Step 6.4 — WEB Admin experience and medication management

The Admin workspace dashboard and Parent overview use authorized backend summaries. The web workflow supports atomic medication creation, medication and schedule editing and lifecycle changes, reminder configuration, explicit consent-filtered recipients, read-only dose monitoring, Parent alert history, and owned notification read status.

Two approved read contracts support the frontend. Parent detail includes current caller-specific `canManageMedications`, and `GET /parents/:id/follow-up-recipients` returns paginated eligible member IDs and display names to callers with MANAGE. The endpoint and schedule writes share the eligibility predicate. Existing write authorization and Parent-only consent history remain enforced. The API inventory contains 69 operations. No schema or migration changes were needed.

Local acceptance passed 66 frontend and 320 backend tests, including 108 PostgreSQL integration tests. The connected browser used mock email and isolated fixtures. Both local databases retained matching migration checksums and data snapshots. The initial JavaScript chunk decreased from 511.53 kB to 474.00 kB. Parent response entry and correction, the Caregiver dashboard, and native push are assigned to later steps. [Admin routes and implementation](FRONTEND_ARCHITECTURE.md#web-admin-care) · [Verification and screenshots](design/verification/6.4/README.md)

## Step 6.5 — WEB Parent and Caregiver experience

Parent Today displays authorized dose snapshots and server status. Parents can report Taken or Skipped, submit eligible late responses, correct within the seven-day window, and review immutable response history. Ambiguous results and connection failures support reconciliation and explicit same-key retry in the current screen. The Caregiver dashboard and monitoring reuse the authorized care reads with read-only controls. Both roles can read owned notifications and save account sound and vibration preferences.

Local verification passed 75 frontend and 320 backend tests. The connected workflow used isolated data, mock email and mock push. Both local databases retained matching migration checksums and data snapshots. The frontend uses the existing 69 HTTP operations without backend contract changes. Android packaging and native push remain pending. [Route and API inventory](FRONTEND_ARCHITECTURE.md#web-parent-and-caregiver) · [Step 6.5 verification](design/verification/6.5/README.md)

## Step 6.6 — Android integration

The Android build packages the shared React routes in Capacitor. It uses the existing Android OTP and bearer contracts, an Android Keystore-backed credential store, single-flight refresh rotation, and explicit logout reconciliation. Android settings expose notification permission and owned installations. Foreground handling and notification taps use the existing generic Firebase payload and recheck current account access before opening protected routes.

The Android 15 emulator passed mock OTP sign-in, installation registration, process restart, forced token rotation with the original deadline, and logout with server-side revocation. The 91 frontend, 320 backend, and two native tests passed. Live Firebase delivery, physical-device checks, and full Android runtime acceptance remain unverified.

The WEB build retains its cookie and CSRF transport. OpenAPI and Postman still contain 69 HTTP operations. Both local databases retained 11 matching migration checksums and 28 application tables during isolated testing. The Android debug artifact and verification results are recorded in the [Android handover](ANDROID_HANDOVER.md) and [Step 6.6 verification](design/verification/6.6/README.md).

## Step 6.7 — Final frontend acceptance and Android stabilization

Re-ran the frontend and backend regression suites and isolated the Android Kotlin dependency conflict to the generated Cordova instrumentation classpath. Added instrumented credential-store coverage for corrupted records and missing keys. Corrected an API 27-only style resource and made the exact debug cleartext host scope explicit.

See [Phase 1 acceptance](FINAL_ACCEPTANCE.md), [visual verification](design/verification/6.7/README.md), and [production release readiness](RELEASE_READINESS.md) for current evidence and open gates.

## Historical Phase 1 backend acceptance

The figures below are the recorded results of the December 14, 2026 backend acceptance run. This documentation update did not rerun the application suites.

| Verification                    | Recorded result                                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend unit tests              | **PASS**, 177 tests                                                                                                                                                                                                                                                 |
| Backend HTTP E2E                | **PASS**, 35 tests                                                                                                                                                                                                                                                  |
| Isolated PostgreSQL integration | **PASS**, 107 tests                                                                                                                                                                                                                                                 |
| Total                           | **319 passing tests**                                                                                                                                                                                                                                               |
| Build and repository checks     | Both application builds, lint, formatting, and Git whitespace checks passed. These are the historical backend acceptance results.                                                                                                                                   |
| Database                        | Prisma validation and client generation passed. Both database identities, migration status, and checksums were checked. Development snapshots matched and test fixtures were removed.                                                                               |
| Local operation                 | Health, DB readiness, development Swagger, production Swagger disablement, frontend proxy, and worker startup and graceful shutdown passed.                                                                                                                         |
| Connected acceptance            | Mock OTP signup through invitations, consent, activation, dispatch, dose response and correction, archive, Parent departure, and session revocation passed. Coverage includes last-Admin races, tenant boundaries, rollback, expired jobs, and stale worker leases. |
| Handover artifacts              | OpenAPI matched the Postman collection's 68 HTTP operations. The two Postman exports passed structural, script, request body, and blank-secret checks. Desktop import was not verified.                                                                             |

For historical context, Step 3.4.2 recorded 113 unit, 29 E2E, and 44 PostgreSQL tests. Step 3.5.3 recorded 171, 35, and 100 respectively. Milestone 4 increased PostgreSQL coverage to 106 while retaining 171 unit and 35 E2E tests. These counts describe their original checkpoints.

Use the [handover guide and API inventory](BACKEND_HANDOVER.md), [Postman collection](postman/CareCircle.postman_collection.json), and [local Postman environment](postman/CareCircle.local.postman_environment.json) for independent exploration. Local commands are in the [README](../README.md).

## Production release gates and next phase

- **Live delivery — NOT VERIFIED.** Mock email and push acceptance passed. Local acceptance made no live Resend or Firebase calls. Provider acceptance, test inbox receipt, actual Android delivery, and Android channel behavior must each be checked with authorized credentials and devices. An ambiguous push may result in a duplicate notification.
- **Dependencies and driver.** The acceptance audit recorded 19 moderate and 3 high findings overall. Its production tree reported three high records for one Effect advisory through Prisma and `@prisma/config`. No direct use of the affected decoder was found in CareCircle HTTP handlers. Validate a compatible Prisma update before release. The installed PostgreSQL driver queued concurrent calls originating inside Prisma's transaction interpreter during acceptance. Compatibility with `pg` 9 remains open. [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- **Operations and privacy.** Validate the deployed HTTPS proxy topology and trusted IP configuration. Establish secret rotation, authentication metadata cleanup and retention, data privacy and deletion procedures, backup and restore verification, and pilot load and reliability checks. Keep active rate windows and refresh replay records intact through their required deadlines.
- **Development gate.** Production hardening, deployment, pilot release and Phase 2 require separate approval. The agreed Phase 1 exclusions include snooze, durable offline response queues, browser push, local alarms, and unscheduled medication logging.

At the start of this documentation update, committed backend acceptance was present at `13ad74f` and `master` was aligned with `origin/master`.
