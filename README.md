# CareCircle

CareCircle helps families coordinate medication reminders remotely, with Parents controlling medical sharing and reporting their own doses. It is a reminder and coordination product, not a clinical monitoring or emergency service.

## Development

See the [Phase 1 local acceptance report](docs/FINAL_ACCEPTANCE.md) and [release-readiness assessment](docs/RELEASE_READINESS.md) for verified workflows and deployment prerequisites.

Use Node.js 24 and npm 11 or later.

### Install

```sh
npm ci
```

Copy the application environment examples before starting locally:

```sh
copy apps\frontend\.env.example apps\frontend\.env
copy apps\backend\.env.example apps\backend\.env
copy .env.example .env
```

Actual `.env` files are ignored by Git. The frontend environment example defines its API base URL and application name placeholders.

### Backend environment configuration

Create the backend environment file locally before starting the backend:

```sh
copy apps\backend\.env.example apps\backend\.env
```

Replace the placeholder database URL with the local development value. The root `.env` used by Docker Compose is separate and should not be used as the backend application environment file.

Backend configuration variables:

- `NODE_ENV`: `development`, `test`, or `production`; defaults to `development`.
- `PORT`: integer from `1` through `65535`; defaults to `3000`.
- `DATABASE_URL`: required PostgreSQL connection URL using `postgresql://` or `postgres://`.
- `CORS_ORIGINS`: comma-separated HTTP or HTTPS origins. Local development defaults to `http://localhost:5173`; production requires an explicit list.
- `EMAIL_PROVIDER`: `disabled` or `resend`; defaults to `disabled` outside production and `resend` in production.
- `RESEND_API_KEY`: required when `EMAIL_PROVIDER=resend`. Keep it secret; never print it in logs or diagnostics.
- `EMAIL_FROM_ADDRESS`: validated sender address, required when using Resend.
- `EMAIL_FROM_NAME`: sender display name; defaults to `CareCircle`.
- `EMAIL_TIMEOUT_MS`: Resend request timeout from 1000 to 60000 milliseconds; defaults to `10000`.
- `AUTH_OTP_HMAC_KEY`: optional outside production while OTP infrastructure is disabled; production requires canonical unpadded base64url encoding of at least 32 cryptographically random bytes.

Externally supplied environment variables take precedence over `apps/backend/.env`. The backend validates configuration at startup and exits before listening if values are missing or invalid. Production requires Resend and valid sender credentials; the disabled provider is not permitted there. Validation errors identify variable names and safe descriptions without printing database URLs, password values, or email credentials.

Generate a local OTP key with Node.js, then keep it only in an ignored local environment file or a secret manager:

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url') + '\n')"
```

Never commit or log the generated value. Development and test may omit the key only while OTP infrastructure remains disabled; the internal service refuses to persist a challenge without it. Production startup fails closed if it is missing or malformed. Changing this key invalidates outstanding OTP digests; because the IP rate-limit key is derived with HKDF and a distinct context, changing it also resets IP fingerprints. Keep the key stable for at least the one-hour rate-limit window and five-minute challenge lifetime. No key-rotation framework is implemented.

### Docker PostgreSQL prerequisites

Install Docker Desktop and confirm that Docker Compose is available:

```sh
docker compose version
```

The local PostgreSQL infrastructure requires Docker on the host. React and NestJS continue to run natively through npm.

Create the root `.env` from `.env.example`, then replace the placeholder password with a local-only password. Do not commit the resulting `.env`.

### Start PostgreSQL

```sh
npm run db:up
npm run db:status
```

To follow database logs:

```sh
npm run db:logs
```

To stop the database while preserving its data:

```sh
npm run db:down
```

Local database details:

- Host: `127.0.0.1`
- Port: `5432` by default, configurable with `POSTGRES_PORT`
- Database: `carecircle`
- User: `carecircle`
- Container: `carecircle-postgres`

For example, connect from a host tool with `psql -h 127.0.0.1 -p 5432 -U carecircle -d carecircle`.

PostgreSQL data is stored in the named Docker volume `carecircle_postgres_data`. `npm run db:down` stops and removes the Compose containers but retains this volume and all data. Do not manually remove the volume unless you intentionally want to destroy local database state.

If port 5432 is already in use, set `POSTGRES_PORT` to another available local port in the root `.env`, for example `5433`, then run `npm run db:down` and `npm run db:up`. Update host connection commands to use the selected port. If Docker reports that the container name is already in use, stop the existing container or Compose project rather than deleting the data volume.

### Prisma and database readiness

The backend uses Prisma ORM 7 with the PostgreSQL `pg` driver adapter. Copy `apps\backend\.env.example` to `apps\backend\.env` and set `DATABASE_URL` to the local PostgreSQL connection. This application environment is separate from the root `.env` consumed by Docker Compose. Externally supplied environment variables take precedence over values in the backend `.env`.

After installing dependencies, generate the Prisma Client and validate its schema:

```sh
npm run db:generate
npm run db:validate
npm run build
```

The generated client is intentionally ignored by Git and regenerated from `apps/backend/prisma/schema.prisma`. Prisma CLI configuration loads `apps/backend/.env` from the configuration file's location, including when invoked through the root scripts. `npm run db:studio` starts Prisma Studio when a local PostgreSQL connection is configured.

Prisma models and migrations are versioned in `apps/backend/prisma`. Generating the client or validating the schema does not apply database changes.

#### Create and apply migrations

Create a draft migration without applying it:

```sh
npm run db:migrate:create --workspace=@carecircle/backend -- --name add_medication_scheduling_doses
```

Use a descriptive name for each migration, for example `add_medication_scheduling_doses`. Inspect the generated SQL at `apps/backend/prisma/migrations/<timestamp>_<migration_name>/migration.sql`. Review created tables, enum and extension objects, defaults, indexes, constraints, foreign keys, and any destructive statements before applying it. If Prisma reports drift or unexpected existing objects, stop and investigate rather than resetting or pushing the schema.

`prisma migrate dev --create-only` requires an interactive terminal. From a non-interactive shell, Prisma's supported schema-diff workflow can render a draft without applying it (create the migration directory first):

```sh
npx prisma migrate diff --config apps/backend/prisma.config.ts --from-schema <previous-schema.prisma> --to-schema apps/backend/prisma/schema.prisma --script --output apps/backend/prisma/migrations/<timestamp>_<migration_name>/migration.sql
```

This command only renders SQL; it does not apply or mark the migration as applied. Review the SQL and add any required database-only constraints before deployment.

Apply reviewed migrations to the configured local development database, regenerate the client, and inspect migration status:

```sh
npm run db:migrate:deploy --workspace=@carecircle/backend
npm run db:generate
npm run db:migrate:status --workspace=@carecircle/backend
```

These commands use `apps/backend/.env` unless an externally supplied `DATABASE_URL` overrides it. Confirm the target database before running migration commands. Do not use `prisma db push` or `prisma migrate reset`.

The identity schema uses PostgreSQL `citext` for case-insensitive email uniqueness on users and authentication challenges. Comparisons are case-insensitive, but the database does not trim whitespace or canonicalize stored email strings; application input handling must do that consistently. Challenge attempts are constrained to `0..5`. Authentication challenges store a separate nullable `invalidated_at` lifecycle timestamp (successful consumption remains `consumed_at`) and a required 32-byte HMAC digest of the canonical client IP; raw IP addresses are not stored. Challenge expiration and session expiration/revocation are stored data; the database does not automatically expire challenges, revoke sessions, or enforce authentication policy.

#### Family, membership, and consent integrity

Tenant-owned relations use composite foreign keys containing `workspace_id`, with target unique keys on the referenced workspace and row identifiers. Parent profiles additionally reference `(workspace_id, member_id, user_id)` so their membership and user cannot disagree. Invitation creators, grant issuers, and consent actors reference a membership in the same workspace. Deletes are restrictive; membership/profile/grant lifecycle changes are represented by status and timestamps so historical rows remain.

The migration adds partial unique indexes for one pending invitation per workspace and case-insensitive email, one active parent profile per user globally, one pending access request per parent/requester, and one active grant per parent/grantee. An expired invitation that remains `PENDING` still occupies its unique key; no time-dependent `NOW()` predicate is used. A future invitation service must transition it to `EXPIRED` before a replacement can be created.

Access scopes are the PostgreSQL enum `VIEW`, `MANAGE`, and `FOLLOWUP`, stored as arrays. Database CHECK constraints reject empty request/grant scopes, null/duplicate scope entries, and `MANAGE` or `FOLLOWUP` without `VIEW`. Consent scope snapshots have the same valid-value, duplicate, and implication checks but may be empty. Whether a member's role permits a scope, active membership/profile status, parent approval, and last-active-Admin protection are cross-row business invariants for future transactional services; they are not inferred from a membership or role record alone. The last-active-Admin guard must serialize on the workspace row.

`consent_records` has restrictive foreign keys and no update/delete trigger. Append-only behavior is therefore an application persistence contract, not a database-enforced immutability guarantee. `event_type` remains text because the finalized database design names grant/modify/revoke events but does not define a closed event enum.

#### Medication, schedules, and dose history

The medication migration adds six tables: `medications`, `medication_schedules`, `medication_schedule_times`, `schedule_followup_recipients`, `dose_occurrences`, and `dose_response_events`. All tenant-owned links use restrictive composite foreign keys. `medication_schedules.parent_id` intentionally repeats the medication's parent ID so the database can enforce the complete workspace → parent → medication → schedule → occurrence ownership chain. Composite unique keys and foreign keys reject a schedule whose parent differs from its medication and an occurrence whose parent differs from its schedule.

Schedules store ISO weekdays as integer arrays from 1 (Monday) through 7 (Sunday). `DAILY` requires an empty array; `WEEKLY` requires one or more distinct valid days. The corrective migration makes `weekdays` `NOT NULL`: PostgreSQL CHECK constraints accept `UNKNOWN`, so the original recurrence CHECK alone allowed NULL arrays. It preserves that CHECK, which also rejects NULL elements, duplicates, and invalid weekday values. Prisma migrations do not model this custom array-column nullability; retain the SQL constraint when creating future migrations. SQL checks also enforce date ordering, positive versions, reminder-mode consistency, grace choices, and repeat timing. `GENTLE` does not permit repeat or grace settings. `CONFIRMATION_REQUESTED` has a 30-minute confirmation window; an enabled repeat must be positive and precede it. `FAMILY_FOLLOWUP` requires grace of 15, 30, 60, or 120 minutes, and any repeat must precede that grace deadline. The database does not default the repeat interval; an enabled repeat must provide `repeat_minutes`. The approved 30-minute family grace default is a creation-policy default for a future service, not a database default.

Local schedule times use PostgreSQL `TIME(0)` and are not UTC instants. The database rejects seconds and `24:00:00`, so stored values match the API's `HH:mm` wall-clock time representation. Local dates use PostgreSQL `DATE`; scheduled instants and deadlines use `TIMESTAMPTZ`. The database requires `confirmation_deadline >= scheduled_at_utc`; this ordering check does not enforce a particular deadline duration. Prisma represents PostgreSQL `DATE` and `TIME` through JavaScript `Date` values: future services must preserve the calendar/time components explicitly and must not apply machine-local timezone conversion to them. IANA timezone validity, daylight-saving handling, no-catch-up rules, occurrence generation, schedule reconciliation, and snapshot construction belong to future scheduling services.

Follow-up recipients are constrained to a schedule and member in the same workspace, with one row per schedule/member. Membership status, eligible role, active parent-specific consent, `VIEW` plus `FOLLOWUP` scopes, reminder-mode eligibility, and consent revocation must be rechecked transactionally at activation and dispatch. No membership or Admin role alone grants permission to send follow-ups.

Occurrences preserve schedule/version values, UTC and local date/time context, status, a required confirmation deadline, and JSONB medication/policy snapshots. Unique `(schedule_id, scheduled_at_utc)` prevents duplicate occurrence identities. Dose response events allow `TAKEN` and `SKIPPED`, retain optional previous status and client time, and use an occurrence/actor/idempotency-key unique constraint so corrections can create later events. Foreign keys restrict deletion, but no trigger prevents direct event updates/deletes; append-only response history is an application persistence contract. Actor authorization, the seven-day response/correction window, expected-version checks, valid state transitions, and atomic event/projection writes remain service responsibilities.

#### Alerts, notifications, jobs, audit, and idempotency

The Step 2.7 migration adds only `alert_intents`, `notification_attempts`, `device_installations`, `notification_preferences`, `background_jobs`, `audit_events`, and `idempotency_records`, plus the `(user_id,id)` unique key on `sessions` needed for the device/session composite foreign key. Alert intents reference a dose occurrence and a member in the same workspace. Their database checks require a positive occurrence version and expiry exactly 60 minutes after `due_at`; service code still controls alert lifecycle, recipient eligibility, consent, delivery, and authorization.

Device installations bind a user to a session owned by that same user. Token values are stored as application-layer authenticated ciphertext in `fcm_token_ciphertext` and a separate keyed HMAC digest in `fcm_token_hmac`; plaintext tokens and cryptographic keys are not stored. A partial unique index on non-null HMAC digests provides deterministic token uniqueness, and a check requires ciphertext and digest to be either both null or both present. Key management and rotation remain deployment/service responsibilities. Installation reassignment is allowed. Each notification attempt keeps an immutable `recipient_user_id` snapshot, is checked against the alert recipient and current installation owner on insertion, and remains valid after a later installation rebind. Attempt numbers must be positive; `CREATED` requires no `finished_at`, while the other attempt states require `finished_at >= started_at`. Database triggers preserve attempt identity fields; provider delivery outcomes and retry policy remain service responsibilities.

Notification preference booleans are both required on insert and have no database defaults. The OS remains responsible for actual sound/vibration channel behavior.

Background jobs are limited to `DISPATCH_ALERT` in this migration. Each job requires a workspace and alert reference, is unique per alert, and must use `DISPATCH_ALERT:{alertIntentId}` as its dedupe key. The JSONB payload defaults to `{}` and must be an object. Attempt counts cannot be negative. `PROCESSING` requires a unique claim token and lease deadline; other states require both fields to be null. Expired leases are stored values, not automatically recovered by the database. Job claiming, fencing, retries, and dispatch remain future worker responsibilities; maintenance job types are not included.

Audit events support optional workspace and actor references, including system events with neither. Foreign keys restrict deletion of referenced users/workspaces. Audit metadata must not contain secrets, medication details, or other sensitive health content; database JSONB does not sanitize values. Like consent and dose-response history, append-only audit behavior is a future service contract: this migration does not prevent direct SQL updates or deletes.

Idempotency records are unique by `(actor_user_id, operation, key)`. New rows start `IN_PROGRESS`; a database trigger permits transitions to `COMPLETED` or `FAILED`, and retry from `FAILED` to `IN_PROGRESS` only while the request hash remains unchanged. `COMPLETED` cannot transition to another status. The trigger does not implement same-key replay/conflict responses, transaction atomicity, crash recovery, or retention. Future services must retain terminal records for at least seven days from completion/failure; the database does not calculate or enforce that duration.

Several checks and triggers above are custom PostgreSQL SQL and are not represented in Prisma schema syntax. Preserve them in future migrations and verify them against real PostgreSQL; do not rely on Prisma Client validation as a substitute.

Additional indexes support medication lookup by workspace/parent/status, schedule lookup by workspace/medication/status, occurrence lookup by workspace/parent/time and workspace/status/time, and response history by workspace/occurrence/recording time. Local-time and recipient uniqueness indexes also cover their schedule lookup prefixes; no extra duplicate lookup indexes are needed.

#### Safe synthetic database seeding

Seeding is an explicit command; builds, application startup, and migration commands never seed data. The runner requires `CARE_CIRCLE_SEED_TARGET` and refuses production, non-loopback hosts, unexpected database names, and a connected PostgreSQL identity that does not match the configured URL. Development seeding is limited to `carecircle`. Test seeding requires `NODE_ENV=test`, an explicit `TEST_DATABASE_URL` matching `DATABASE_URL`, and either `carecircle_test` or the dedicated migration-verification database.

Run the deterministic synthetic fixtures against the already-migrated local development database:

```powershell
$env:CARE_CIRCLE_SEED_TARGET = "development"
npm run db:seed
Remove-Item Env:CARE_CIRCLE_SEED_TARGET
```

For an isolated test database, set its URL locally without echoing it, and use the explicit test path:

```powershell
$env:NODE_ENV = "test"
$env:TEST_DATABASE_URL = 'postgresql://<url-encoded-user>:<url-encoded-password>@127.0.0.1:5432/carecircle_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
$env:CARE_CIRCLE_SEED_TARGET = "test"
npm run db:seed
Remove-Item Env:CARE_CIRCLE_SEED_TARGET
Remove-Item Env:DATABASE_URL
Remove-Item Env:TEST_DATABASE_URL
Remove-Item Env:NODE_ENV
```

The seed command builds the backend and invokes Prisma 7's configured `migrations.seed` command. It does not create, migrate, reset, or clean a database. The fixtures use stable UUIDs and fixed timestamps; all emails and care data are synthetic. Session and invitation rows contain only non-usable placeholder digests, sessions are expired and revoked, device installations are inactive with no FCM token values, and no external delivery provider is called. Pending demo jobs are scheduled for the distant fixture date.

Each seed run is a single transaction. Missing fixture rows are created; unrelated rows are untouched. Existing rows are never updated. Rows with the same stable ID and unchanged identity are preserved, and modified mutable fixture data is reported as `modified-preserved`; an identity or unique-key conflict aborts the transaction with a sanitized error. There is intentionally no seed reset or cleanup command. Do not edit seeded demo records unless you intend to retain those edits across later seed runs.

#### Verify migrations on a fresh local database

Use only a new, dedicated scratch database. First check whether `carecircle_migration_verify` already exists:

```sh
docker compose exec -T postgres psql -U carecircle -d carecircle -At -c "SELECT datname FROM pg_database WHERE datname = 'carecircle_migration_verify';"
```

If it exists, stop; do not reuse, reset, or drop it. If absent, create it explicitly:

```sh
docker compose exec -T postgres psql -U carecircle -d carecircle -v ON_ERROR_STOP=1 -c "CREATE DATABASE carecircle_migration_verify;"
```

Set `DATABASE_URL` in the current shell to the local `127.0.0.1:5432` URL for `carecircle_migration_verify` without printing it, then run:

```sh
npm run db:migrate:deploy --workspace=@carecircle/backend
npm run db:migrate:status --workspace=@carecircle/backend
```

Inspect the scratch database's tables, constraints, indexes, enum values, functions, and triggers against `carecircle`. Both should have 28 application tables plus Prisma's `_prisma_migrations` table after Step 3.5.3. Never remove the scratch database unless you created it during the current verification, have rechecked its exact name and identity, and confirmed no other process is using it. Never drop or reset `carecircle`, `carecircle_test`, or the Docker volume.

#### Isolated database integration tests

Integration tests require a dedicated PostgreSQL database and an explicit `TEST_DATABASE_URL`. Create a separate local database (for example `carecircle_test`) once; never point this URL at the developer database. The test runner refuses database names that do not end in `_test` and rejects a URL matching the configured development database. The tests only remove rows by IDs they created.

PowerShell example (replace placeholders locally; do not commit credentials):

```powershell
$env:TEST_DATABASE_URL = 'postgresql://<url-encoded-user>:<url-encoded-password>@127.0.0.1:5432/carecircle_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:migrate:deploy --workspace=@carecircle/backend
Remove-Item Env:DATABASE_URL
npm run test:integration --workspace=@carecircle/backend
Remove-Item Env:TEST_DATABASE_URL
```

The temporary `DATABASE_URL` override ensures migrations target the test database; integration tests connect only through `TEST_DATABASE_URL`. If using another shell, set the same two variables for the migration command, then run the test command with `TEST_DATABASE_URL` set. Do not run integration tests against the development database.

The integration command runs identity, family/consent, medication/scheduling/dose, and alert/notification/job/audit/idempotency suites. The family suite verifies composite tenant foreign keys, partial uniqueness, role links, parent/member identity matching, scope checks, revocation history, and targeted cleanup. The medication suite verifies local-date/time persistence, lifecycle and row-local checks, raw-SQL rejection of NULL weekday arrays/elements, 24:00 times, and reversed deadline ordering, schedule uniqueness, tenant and parent ownership, snapshots, response history, and targeted cleanup. The Step 2.7 suite verifies alert states and expiry, recipient/tenant references, token storage and uniqueness, session ownership, attempt snapshots and timestamps, preference requirements, job lease/dedupe checks, audit event forms, idempotency uniqueness/transitions, and targeted cleanup. After Step 2.7 the expected development schema has 25 application tables, plus `_prisma_migrations`.

`GET /api/v1/health` is a liveness check and does not query PostgreSQL. `GET /api/v1/health/ready` executes `SELECT 1` and returns HTTP 200 when PostgreSQL is reachable or a generic HTTP 503 error when it is unavailable or times out. The readiness response does not include credentials or internal database errors.

The Prisma PostgreSQL pool is bounded to five connections, with a 2-second connection/query timeout and a readiness deadline. If readiness fails, confirm Docker reports the database as healthy, verify the backend `DATABASE_URL` uses the correct host port and credentials, and restart the backend.

### Run

Start both the React and NestJS applications:

```sh
npm run dev
```

Start one application at a time:

```sh
npm run dev:frontend
npm run dev:backend
```

The frontend runs at `http://localhost:5173`; the backend runs at `http://localhost:3000`.

### WEB authentication and onboarding

Open `http://localhost:5173/sign-in` for the email-code workflow. WEB authentication uses the same-origin Vite proxy and requires the backend OTP and CSRF keys and an enabled email provider. The isolated mock-provider workflow verifies sign-in without sending real email. See the [frontend architecture](docs/FRONTEND_ARCHITECTURE.md#web-authentication-and-onboarding) for routes, session behavior, and account settings.

After sign-in, use **Family setup** to create, join, or open a family. The active family and role selectors use your current memberships. Admins can manage members and send personal invitations. Invitees sign in with the invited address and paste the token from the email. Parents manage individual permissions and consent history from their Parent profile. See the [family and consent route inventory](docs/FRONTEND_ARCHITECTURE.md#web-family-workspaces-and-consent).

### Verify frontend/backend connectivity

Admins can open **Home** for their authorized family dashboard, select a Parent, and open the Parent’s medication, dose, and alert views. With current MANAGE consent, they can review and activate a medication with its initial schedules or manage existing schedules. **Schedule** opens the family schedule, and the header bell opens owned notifications. [Admin workflow, API routes, and verification](docs/FRONTEND_ARCHITECTURE.md#web-admin-care)

Parents use **Today**, **History**, and **Profile** in their active family. Caregivers can open authorized Parent dashboards and use **Alerts** for owned follow-ups. Sound and vibration are account preferences under **Settings**. A dose response that loses connectivity stays unconfirmed until CareCircle can verify it or the Parent explicitly retries it. [Parent and Caregiver workflows](docs/FRONTEND_ARCHITECTURE.md#web-parent-and-caregiver)

For Android, configure JDK 21 and SDK 35 and run `npm run android:debug -w @carecircle/frontend`. This builds the Android-mode React assets and the development APK. [Windows setup, emulator connectivity, Firebase, and verification](docs/ANDROID_HANDOVER.md)

Start both applications with `npm run dev`, then open `http://localhost:5173`. The welcome page checks `GET /api/v1/health` and shows one of these states:

- **Checking connection**
- **Backend connected**
- **Backend unavailable**

Stop the backend briefly to verify the unavailable state, then use **Retry** after restarting it. HTTP failures and network failures are both shown as unavailable.

The frontend API base is a relative same-origin path configured with `VITE_API_BASE_URL`. Both local and production WEB use `/api/v1` by default. Vite forwards local API requests to port 3000. Production hosting must route that path to the backend on the same HTTPS origin. Keep credentials out of `VITE_*` variables.

The development-only design system is available at `http://localhost:5173/__dev/design-system`. It contains reusable controls and Admin, Parent, and Caregiver layout previews. See the [frontend architecture](docs/FRONTEND_ARCHITECTURE.md) for the API client, query conventions, visual verification, and design references.

This check verifies API liveness only. It does not establish PostgreSQL or notification-service health.

### API responses and errors

Successful API responses use `{ "data": ..., "meta": { "requestId": "..." } }`. Paginated handlers return a `PaginatedResult` with the result array and `{ nextCursor, hasMore }`; the global interceptor adds request metadata. Do not construct pagination by returning an object that merely has `data` or `page` properties.

The global exception filter returns `{ "error": { "code": "...", "message": "...", "details": [] }, "meta": { "requestId": "..." } }`. Use `ApplicationError` for expected application failures with a stable code, HTTP status, safe public message, and optional safe structured details. Do not pass database messages, credentials, tokens, medication details, or other sensitive values into public errors. Unexpected exceptions are logged with only a request ID and exception type and return a generic `INTERNAL_SERVER_ERROR`. Generic HTTP status fallbacks are `CONFLICT` for 409 and `HTTP_ERROR` for other unmapped HTTP exceptions; documented status codes are used where available.

The backend generates a UUID request ID for every request and returns it in `X-Request-Id` and response metadata. Client-supplied request IDs are not trusted or accepted; they are ignored and replaced. The request ID is propagated through the asynchronous request context for downstream services and is exposed to allowed browser origins through CORS.

DTOs must use `class-validator` decorators. The global validation pipe transforms DTO instances without implicit type conversion, rejects unknown fields, and returns `INVALID_INPUT` with at most 20 sorted field details. Detail messages are static and never include submitted values or raw validator messages. HTTP routes should use typed DTO classes rather than broad `Object` or untyped body parameters.

Backend logging uses structured JSON. HTTP completion and abort events contain only the generated request ID, a recognized HTTP method, the registered route template (or `unmatched`), status code, and monotonic duration. Request URLs, query strings, headers, request bodies, credentials, tokens, and medication details are not logged. Unexpected exception diagnostics include only request ID and a sanitized exception type; public error responses remain sanitized.

### Email and internal OTP module

The backend exports an injectable `EmailService` backed by Resend in production and a disabled provider in local development unless configured otherwise. It renders and sends supplied OTP and family invitation credentials. Authentication and invitation services own credential generation, safety checks, and persistence.

The OTP template includes plain-text and HTML bodies with the supplied expiry duration. Automated tests inject a configurable in-memory mock; mock delivery cannot be selected through runtime environment configuration, and tests never call Resend. No live provider request was made during this implementation.

Delivery results distinguish `accepted` (Resend accepted the API request, not proof of inbox delivery), `rejected` (a definitive provider 4xx rejection), `ambiguous` (timeout, transport failure, or provider error), and `disabled` (no send was attempted). The Resend SDK supports request cancellation signals and idempotency keys; the service forwards a caller-supplied key and does not retry. A timeout aborts the local request, but the provider may already have accepted the email, so an ambiguous result must not be represented as success or automatically retried.

Email diagnostics allowlist only provider name, outcome/reason, duration, and request ID. Recipient addresses, OTP values, subject/body, API keys, raw SDK responses, and provider error text are not logged. The disabled provider reports `disabled`, never `accepted`.

The Resend SDK's `RESEND_DEBUG=true` mode is rejected when Resend is selected because it can log raw provider errors. Do not enable provider debug logging in application environments.

The internal `AuthModule` supports OTP requests and transaction-aware verification. The request service generates six-digit codes with `crypto.randomInt`, stores a versioned HMAC-SHA256 digest bound to challenge ID and normalized email, and keeps the plaintext code transient for the provider call. Email is trimmed and lowercased while preserving plus tags. The request DTO accepts only email. Future HTTP adapters must derive the client IP from trusted infrastructure.

The approved limits are five admitted requests per normalized email per rolling hour, twenty per canonical client IP per rolling hour, and a 60-second email cooldown. PostgreSQL challenge rows are the admitted-request ledger; consumed, invalidated, expired, and delivery-failed challenges continue to count inside the rolling window. Rejected/throttled attempts create no row. Email and IP identifiers use separate HMAC domains derived from the OTP key. A transaction at `READ COMMITTED` acquires namespaced transaction-scoped advisory locks in deterministic sorted order, evaluates all limits using PostgreSQL `clock_timestamp()`, invalidates prior eligible challenges, and inserts the replacement. Lock and transaction waits are bounded. The one-hour lower boundary is exclusive: an event exactly one hour old no longer counts; the cooldown permits a request exactly 60 seconds after the last admitted request when other limits allow it.

The OTP request endpoint returns a generic 202 with challengeId and retryAfterSeconds for accepted, ambiguous, and definitively rejected delivery. Infrastructure and finalization failures return sanitized 503. Throttling returns HTTP 429 with an integer Retry-After.

Verification admits at most 30 structurally valid submissions per canonical IP in a rolling 15-minute window. Admission commits independently. A READ COMMITTED transaction resolves the verified user, consumes the OTP, and issues the session. Typed authentication rejections return after commit so failed-attempt accounting persists.

Synchronous email delivery retains failure windows. A crash after challenge commit can leave an unsent challenge valid for up to five minutes. Provider acceptance followed by timeout is ambiguous. A failed rejection invalidation can leave the challenge usable until expiry. An older delivery callback can only target its own challenge. See the [architecture](docs/system-architecture.md#identity-and-authorization) for verification locks, transaction boundaries, and retention constraints.

Challenge rows must remain for the full rolling-hour window. A 24-hour bounded retention period for expired/terminal challenge rows is proposed, not approved; no cleanup job exists. Privacy retention and cleanup coordination remain open. Repeated rejected requests do not create database rows; infrastructure-level abuse controls for those requests remain a separate deployment concern.

The internal web cookie policy uses `__Host-carecircle_session` on production HTTPS and `carecircle_session_dev` on local HTTP. It uses the database session's absolute deadline, HttpOnly, SameSite=Lax, and path `/`, with no Domain attribute. Production always sets Secure. Browser Origin checks and CSRF proofs are enforced as described in the [architecture](docs/system-architecture.md#web-cookie-policy-and-csrf).

### Testing authentication locally

Configure the existing OTP and Resend settings and set a separate `AUTH_CSRF_HMAC_KEY` using the same secure key-generation command as the OTP key. Leave `TRUSTED_PROXY_IPS` empty unless traffic passes through explicitly trusted proxies that overwrite forwarding headers. Production requires HTTPS and an exact same-origin browser allowlist entry. Automated tests use mock email and the isolated PostgreSQL database.

For web testing, open the local Vite app and run these requests in its browser console. The browser keeps the HttpOnly session cookie, and the code keeps the CSRF proof in memory.

```js
const call = (path, options = {}) =>
  fetch("/api/v1" + path, { credentials: "same-origin", ...options });
const bootstrap = async (mode) =>
  (await (await call("/auth/csrf", { headers: { "X-CSRF-Bootstrap": mode } })).json()).data.proof;
const otpProof = await bootstrap("preauth");
const email = prompt("Email address");
const otpHeaders = { "Content-Type": "application/json", "X-CSRF-Proof": otpProof };
const receipt = await (
  await call("/auth/otp/request", {
    method: "POST",
    headers: otpHeaders,
    body: JSON.stringify({ email }),
  })
).json();
await call("/auth/otp/verify", {
  method: "POST",
  headers: otpHeaders,
  body: JSON.stringify({
    email,
    challengeId: receipt.data.challengeId,
    code: prompt("OTP"),
    platform: "WEB",
  }),
});
const proof = await bootstrap("session");
await call("/me", {
  method: "PATCH",
  headers: { "Content-Type": "application/json", "X-CSRF-Proof": proof },
  body: JSON.stringify({ displayName: "Example Name" }),
});
await call("/auth/sessions");
await call("/auth/logout", { method: "POST", headers: { "X-CSRF-Proof": proof } });
```

For Android testing, use a native HTTP client or a Node.js REPL. Send `X-CareCircle-Transport: android` without browser headers or cookies. Request OTP with `POST /auth/otp/request` and JSON `{"email":"person@example.com"}`. Submit `POST /auth/otp/verify` with `email`, `challengeId`, the six-digit `code` as a string, and `platform: "ANDROID"`. Keep the response credentials private. Send `Authorization: Bearer <accessToken>` on `GET /me`, `GET /auth/sessions`, and `POST /auth/logout`. Send `POST /auth/refresh` with JSON `{"refreshToken":"<refreshToken>"}` and no Authorization header. For example, in a Node.js REPL after assigning the current refresh credential to `refreshToken` in memory:

```js
const refreshed = await fetch("http://localhost:3000/api/v1/auth/refresh", {
  method: "POST",
  headers: { "X-CareCircle-Transport": "android", "Content-Type": "application/json" },
  body: JSON.stringify({ refreshToken }),
});
const credentials = (await refreshed.json()).data; // Keep these in memory.
```

Serialize Android refresh calls. If a refresh response is lost after commit, sign in again instead of retrying the old credential. Verified local behavior does not replace deployment checks for trusted ingress, HTTPS, production email, signing-key rotation, authentication metadata cleanup, or dependency remediation.

### Testing family membership and consent

Use two or more authenticated accounts. The following examples assume the native authentication flow above and an access credential held in `ACCESS_TOKEN`. Browser writes require the session CSRF proof.

```sh
curl -H "X-CareCircle-Transport: android" -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" -d '{"name":"My Family"}' \
  http://localhost:3000/api/v1/workspaces

curl -H "X-CareCircle-Transport: android" -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" -H "Idempotency-Key: create-parent-invite-1" \
  -d '{"email":"parent@example.com","roles":["PARENT"]}' \
  http://localhost:3000/api/v1/workspaces/WORKSPACE_ID/invitations
```

Sign in as the verified invitee and use `POST /api/v1/invitations/accept` with the emailed credential in `token` and a new `Idempotency-Key`. The Admin can then find the Parent ID in `GET /api/v1/workspaces/WORKSPACE_ID/parents` and submit `{"scopes":["VIEW"]}` to `POST /api/v1/parents/PARENT_ID/access-requests`. Sign in as the Parent, retrieve the request ID, and approve that same scope with `POST /api/v1/access-requests/REQUEST_ID/approve`. The Admin can now read `GET /api/v1/parents/PARENT_ID`. As the Parent, revoke the grant and repeat the Admin read to verify access is denied. Use mock delivery and the isolated PostgreSQL test harness for automated runs.

### Swagger and OpenAPI

In development and test, the interactive Swagger UI is available at `/api/docs`, with the machine-readable OpenAPI JSON at `/api/docs-json`. Both routes are outside the `/api/v1` global prefix; documented API operation paths include `/api/v1` exactly once. The OpenAPI document uses `/` as a relative server URL, so it follows the current host without embedding a deployment hostname. Documentation routes, including alternate YAML output, are not registered in production. The UI and JSON are generated from Nest route and Swagger decorators; implemented health, authentication, and profile routes appear.

Use the response-envelope opt-out for endpoints that intentionally return a non-API body, such as health checks, redirects, or file/stream responses:

```ts
@SkipResponseEnvelope()
@Get("health")
getHealth() {
  return { status: "ok" };
}
```

`GET /api/v1/health` and `GET /api/v1/health/ready` retain their direct success bodies for frontend compatibility. Liveness does not depend on PostgreSQL; readiness returns 503 when its database check fails. Both still receive the request ID header. HEAD, 204, redirect, and streaming/file responses are not wrapped.

### Build

```sh
npm run build
```

This delegates builds to all configured npm workspaces.

### Lint and format

```sh
npm run lint
npm run format:check
npm run format
```

`format` writes Prettier formatting to the workspace. `format:check` reports files that are not formatted.

### Test

```sh
npm run test
```

The root test command runs the NestJS backend Jest suite. Run the frontend's Vitest and React Testing Library suite and TypeScript checks using these commands.

```sh
npm run test --workspace=@carecircle/frontend
npm run typecheck --workspace=@carecircle/frontend
```

### Backend API and reminder worker

Run the API and worker in separate terminals. The worker uses the same backend environment and PostgreSQL database as the API.

```sh
npm run dev:backend
npm run build --workspace=@carecircle/backend
npm run start:worker --workspace=@carecircle/backend
```

For a built API, use `npm run start:prod --workspace=@carecircle/backend`. Stop the worker with Ctrl+C. It extends the occurrence horizon every five minutes and polls for due dispatch jobs about once a second while idle.

Push delivery defaults to `PUSH_PROVIDER=disabled`. The worker can extend schedules in this mode and leaves dispatch jobs queued. Use `PUSH_PROVIDER=mock` only with disposable test data because mock acceptance is written to the database. To enable Firebase, set `PUSH_PROVIDER=firebase` and set `GOOGLE_APPLICATION_CREDENTIALS` to the path of a service-account JSON file outside the repository. Grant that account permission to send messages for the Firebase project. Set `FCM_TOKEN_ENCRYPTION_KEY` and `FCM_TOKEN_HMAC_KEY` to distinct random 32-byte values encoded as 64 hex characters. Use the same keys in both processes and keep them separate from authentication secrets.

Run E2E tests with `npm run test:e2e --workspace=@carecircle/backend -- --runInBand`. Run PostgreSQL integration tests with `npm run test:integration --workspace=@carecircle/backend` after setting `TEST_DATABASE_URL` to the migrated local `carecircle_test` database. The HTTP workflow uses mock email and push providers and cleans up its own fixtures.

Android clients will need four OS channels named `carecircle_sound_vibrate`, `carecircle_sound_steady`, `carecircle_silent_vibrate`, and `carecircle_silent_steady`. Firebase may accept a push without delivering it. An uncertain provider response or an interrupted lease can result in a duplicate push. Device delivery and channel behavior require live Android acceptance testing.

## Repository structure

```text
apps/       Frontend and backend application workspaces
packages/   Shared package workspaces
docs/       Finalized project specifications and engineering guidance
```

Read the [PRD](docs/prd.md), [architecture](docs/system-architecture.md), [database design](docs/db-design.md), [API design](docs/api-design.md), [UI specification](docs/ui-ux-specification.md), [decisions](docs/DECISIONS.md), and [engineering instructions](docs/AGENTS.md) before implementation.
