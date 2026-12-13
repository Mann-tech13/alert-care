# CareCircle — REST API design v2.0

14 November 2026 | NestJS | contract baseline (not implemented)

## Protocol

All paths below relative to /api/v1; JSON UTF-8 over HTTPS, UUID strings, UTC ISO-8601 timestamps, local dates YYYY-MM-DD, local time HH:mm, IANA timezone. Success {data,meta:{requestId}}; list {data:[],page:{nextCursor,hasMore},meta:{requestId}}; error {error:{code,message,details:[]},meta:{requestId}}. Health exception GET /health returns {status:"ok",service:"carecircle-api"}. Cursor opaque, stable order by time/id; limit default 20, max 100. Idempotency-Key required for activation, invitation create/accept/resend, responses and other non-repeatable mutations; same key and same body replays result subject to authorization, conflicting body 409. expectedVersion integer for medication/schedule/response edits. X-Request-Id response. Reject unknown DTO fields. Session transport and credential format are unresolved; see architecture.

## Endpoint catalog

Authorization shorthand: A=active Admin; P=own Parent profile; V=own or active Admin/Caregiver with VIEW; M=Admin with MANAGE for target profile. Membership alone never grants medical access. All IDs resolved server-side; cross-tenant/nonvisible resources return 404. Roles additive; no self-management of own medication schedule under conservative baseline.

| Method/path                                | Who                | Request / result                                                                 |
| ------------------------------------------ | ------------------ | -------------------------------------------------------------------------------- |
| POST /auth/otp/request                     | Public             | email → 202 generic response + challengeId; no account-existence disclosure      |
| POST /auth/otp/verify                      | Public             | email, challengeId, code, platform → user + session (transport unresolved)       |
| POST /auth/session/refresh                 | Refresh credential | rotate; return session (credential format unresolved)                            |
| POST /auth/logout                          | Session            | revoke current and device association                                            |
| GET /me                                    | Session            | user, memberships, roles, activeParentId                                         |
| PATCH /me                                  | Session            | displayName → user                                                               |
| GET /me/sessions                           | Session            | own session metadata                                                             |
| DELETE /me/sessions/:id                    | Session            | revoke own session and devices                                                   |
| POST /workspaces                           | Session            | name → workspace + Admin membership                                              |
| GET /workspaces                            | Session            | accessible workspace list                                                        |
| GET /workspaces/:id                        | Member             | workspace details                                                                |
| GET /workspaces/:id/members                | Member             | minimal identity, roles, membership                                              |
| PATCH /workspaces/:id/members/:memberId    | A                  | roles[] → membership; last Admin guard                                           |
| DELETE /workspaces/:id/members/:memberId   | A/self             | remove/leave, deactivate Parent as needed                                        |
| GET /workspaces/:id/invitations            | A                  | list statuses                                                                    |
| POST /workspaces/:id/invitations           | A                  | email, roles[] → pending invitation                                              |
| POST /invitations/preview                  | Verified invitee   | token in body → safe invitation details                                          |
| POST /invitations/accept                   | Verified invitee   | token → atomic membership and role assignment                                    |
| POST /invitations/decline                  | Verified invitee   | token → declined                                                                 |
| GET /invitations/:id                       | A                  | detail                                                                           |
| POST /invitations/:id/resend               | A                  | rotate token, new expiry, request email                                          |
| POST /invitations/:id/cancel               | A                  | revoke pending invitation                                                        |
| GET /workspaces/:id/parents                | Member             | minimal roster; medical details only for V                                       |
| GET /parents/:id                           | V                  | profile                                                                          |
| GET /parents/:id/access-grants             | P                  | current grants                                                                   |
| POST /parents/:id/access-grants            | P                  | memberId, scopes → grant + consent                                               |
| PATCH /parents/:id/access-grants/:grantId  | P                  | scopes → updated grant                                                           |
| DELETE /parents/:id/access-grants/:grantId | P                  | revoke                                                                           |
| GET /parents/:id/consent                   | P                  | consent history/current grants                                                   |
| POST /parents/:id/consent/revoke           | P                  | revoke all sharing                                                               |
| POST /parents/:id/access-requests          | eligible member    | scopes → pending (parent roster identity only)                                   |
| GET /parents/:id/access-requests           | P                  | requests                                                                         |
| POST /access-requests/:id/approve          | P                  | scopes subset → grant                                                            |
| POST /access-requests/:id/decline          | P                  | decision                                                                         |
| POST /parents/:id/medications              | M                  | atomic medication and schedules → 201                                            |
| GET /parents/:id/medications               | V                  | status filters/list                                                              |
| GET /medications/:id                       | V                  | medication details and schedules                                                 |
| PATCH /medications/:id                     | M                  | name/instructions/notes, expectedVersion                                         |
| POST /medications/:id/pause                | M                  | expectedVersion → status                                                         |
| POST /medications/:id/resume               | M                  | expectedVersion → status                                                         |
| POST /medications/:id/archive              | M                  | expectedVersion → status                                                         |
| POST /medications/:id/schedules            | M                  | schedule DTO → new schedule (existing medication only)                           |
| GET /workspaces/:id/schedules              | Member             | only V schedules                                                                 |
| GET /schedules/:id                         | V                  | configuration                                                                    |
| PATCH /schedules/:id                       | M                  | schedule DTO, expectedVersion                                                    |
| POST /schedules/:id/pause                  | M                  | expectedVersion                                                                  |
| POST /schedules/:id/resume                 | M                  | expectedVersion                                                                  |
| POST /schedules/:id/archive                | M                  | expectedVersion                                                                  |
| GET /parents/:id/doses                     | V                  | from/to local dates, status, cursor                                              |
| GET /doses/:id                             | V                  | snapshot, current status, events, version                                        |
| POST /doses/:id/responses                  | P                  | action, expectedVersion, clientOccurredAt? → projection                          |
| GET /parents/:id/dashboard                 | V                  | date → counts, attention, next doses                                             |
| GET /workspaces/:id/dashboard              | Member             | authorized profile summaries, date per profile                                   |
| GET /parents/:id/alerts                    | V                  | relevant permitted alert history                                                 |
| GET /me/notifications                      | Session            | own authorized feed                                                              |
| PATCH /me/notifications/:id/read           | recipient          | mark in-app read                                                                 |
| POST /devices                              | Session            | installationKey, fcmToken?, permissionStatus, platform=ANDROID → current binding |
| GET /devices                               | Session            | own device metadata (no token)                                                   |
| DELETE /devices/:id                        | owner              | deactivate                                                                       |
| GET /me/notification-preferences           | Session            | sound/vibration                                                                  |
| PATCH /me/notification-preferences         | Session            | soundEnabled, vibrationEnabled (no global mute)                                  |

The authentication rows in the catalog describe future routes. As of Step 3.4.3, OTP request, OTP verification, and session issuance/refresh endpoints remain absent and return 404. Public exposure requires secure session issuance and approved delivery-failure HTTP semantics.

### Future OTP request contract

`POST /auth/otp/request` accepts only `{ "email": "person@example.com" }`. The service trims surrounding whitespace and lowercases the address; it preserves plus-address tags and applies no provider-specific alias normalization. The future transport adapter must supply a trusted, canonical client IP from infrastructure; request bodies cannot specify an IP, OTP, or challenge ID.

The future `202 Accepted` response is wrapped in the standard success envelope:

```json
{
  "data": {
    "challengeId": "uuid",
    "message": "If eligible, an OTP will be sent to your email.",
    "retryAfterSeconds": 60
  },
  "meta": { "requestId": "uuid" }
}
```

It is account-independent and does not promise inbox delivery. The approved code is six numeric digits, valid for five minutes, with a maximum of five future verification attempts. New admitted requests invalidate the previous eligible challenge. Limits are five requests per normalized email and twenty per canonical source IP in a rolling hour, plus a 60-second per-email cooldown. Database event timestamps at or before `database_now - 1 hour` are outside the window; exactly 60 seconds after the last admitted request is eligible if both hourly limits permit. The throttled contract is HTTP 429 with `RATE_LIMITED`, a generic message, and an integer `Retry-After` header computed from the earliest time when all applicable limits permit another request. The current global exception filter does not set `Retry-After`; the future controller must do so explicitly.

Provider acceptance is not delivery confirmation. Definitive rejection/disabled delivery invalidates only the matching challenge; ambiguous outcomes preserve it without retry. Rate-limit accounting persists for failed sends. Public response behavior for definitive provider failures remains unapproved; do not expose the endpoint until the behavior is decided.

### Future OTP verification contract

`POST /auth/otp/verify` will accept `email`, a UUID v4 `challengeId`, a six-character ASCII digit string `code`, and a `platform` value for Step 3.5.1 session handling. The internal verification DTO covers the first three fields. The transport supplies trusted IP separately. Malformed input maps to `400 INVALID_INPUT` before rate-limit admission. Structurally valid submissions, including unknown challenge IDs, count toward the independent 30-per-IP rolling 15-minute limit. Throttling maps to `429 RATE_LIMITED` with integer `Retry-After`.

All authentication rejections map to `401 UNAUTHENTICATED` with the message `Invalid or expired verification code.` and empty details. Remaining attempts, challenge state, and account eligibility stay internal. Infrastructure failures use `503 TEMPORARILY_UNAVAILABLE`.

For future web login, send the session credential exclusively through the host-only HttpOnly cookie. Successful JSON may contain safe user and session metadata. Future web OTP request and verification, authenticated mutations, logout, and revocation require the Origin and CSRF checks under review in the architecture. The cookie policy exists internally. Transport and CSRF middleware remain pending.

Android refresh exists as an internal operation. It accepts only the purpose-prefixed refresh credential. It returns replacement credentials after commit and preserves the original absolute deadline. Unknown, expired, revoked, and replayed credentials share the same generic authentication rejection. Public refresh transport, abuse controls, and access-token guards remain pending.

Logout and owned-session revocation exist internally. Future transport must obtain actor identity from the validated authentication context and accept only the remote target identifier from request data. Missing and inaccessible remote targets share a generic not-found response. Web logout can use the internal Express clear-cookie policy after database revocation. Repeated logout behavior for an already revoked credential and public CSRF enforcement remain pending.

## Critical DTO examples

POST /parents/:id/medications (Idempotency-Key required)

```json
{
  "name": "Medication A",
  "doseInstructions": "As prescribed",
  "schedules": [
    {
      "localTimes": ["09:00", "21:00"],
      "timezone": "Asia/Kolkata",
      "recurrence": { "type": "DAILY" },
      "startDate": "2026-11-15",
      "mode": "FAMILY_FOLLOWUP",
      "graceMinutes": 30,
      "repeatEnabled": true,
      "repeatMinutes": 10,
      "followupMemberIds": ["<member UUID>"]
    }
  ]
}
```

Response 201 data includes medication id/status/version and schedule ids/versions. Validate nonempty unique times, valid timezone, inclusive endDate >= startDate, DAILY or WEEKLY with ISO daysOfWeek, no past catch-up. FAMILY_FOLLOWUP requires one or more eligible explicitly selected recipients; grace 15/30/60/120. Other modes reject recipients/grace. GENTLE rejects automatic repeat. Repeat max one, proposed default 10min, before confirmation deadline. Atomic failure leaves no partial medication.

POST /doses/:id/responses (Idempotency-Key required)

```json
{ "action": "TAKEN", "expectedVersion": 2, "clientOccurredAt": "2026-11-15T03:35:00Z" }
```

200 data includes doseId, status TAKEN_REPORTED, version, eventId, occurredAt. SKIPPED also valid; no snooze action. Correction uses same endpoint with opposite action and current version; same already-recorded action is a no-op (proposed). Server time controls eligibility from scheduled instant through seven days; client time informational only. Reject future/cancelled/expired responses. On timeout retry same key; 409 version conflict fetch latest state. Both responses cancel pending repeats/follow-ups. Previously attempted alerts preserved.

Dashboard: data {date,timezone,counts:{total,upcoming,due,takenReported,skippedReported,unconfirmed,noResponseRequested},needsAttention:[],upcomingDoses:[]} with mutually exclusive buckets, cancelled excluded, deferred absent. Workspace summaries use each parent's local date/timezone; no unauthorized counts, no adherence scores. Gentle unanswered neutral. Alert feed exposes provider acceptance/attempt history only where authorized; no delivery guarantee.

## Errors and security

400 INVALID_INPUT, INVALID_TRANSITION; 401 UNAUTHENTICATED, SESSION_EXPIRED; 403 FORBIDDEN_ROLE, FORBIDDEN_PROFILE, CONSENT_REQUIRED; 404 NOT_FOUND; 409 VERSION_CONFLICT, IDEMPOTENCY_CONFLICT, ALREADY_MEMBER, PARENT_PROFILE_ALREADY_ACTIVE, LAST_ADMIN, DUPLICATE_INVITATION; 410 INVITATION_EXPIRED, INVITATION_USED; 422 INVALID_RECURRENCE, OUTSIDE_RESPONSE_WINDOW; 429 RATE_LIMITED, OTP_ATTEMPTS_EXCEEDED; 503 TEMPORARILY_UNAVAILABLE. OTP throttle errors use a generic account-independent message and `Retry-After`; no raw provider outcomes, tokens, codes, email addresses, or IP addresses are logged. Use strict DTOs and request size caps; bind cursors to filters and authorization. Generate OpenAPI from decorators; contract tests plus real PostgreSQL authorization/concurrency tests. Limits and security parameters require validation before public launch.
