# CareCircle — REST API design v2.0

14 November 2026 | NestJS | Phase 1 REST contract

## Protocol

All paths below relative to /api/v1; JSON UTF-8 over HTTPS, UUID strings, UTC ISO-8601 timestamps, local dates YYYY-MM-DD, local time HH:mm, IANA timezone. Success {data,meta:{requestId}}; list {data:[],page:{nextCursor,hasMore},meta:{requestId}}; error {error:{code,message,details:[]},meta:{requestId}}. Health exception GET /health returns {status:"ok",service:"carecircle-api"}. Cursor opaque, stable order by time/id; limit default 20, max 100. Idempotency-Key required for activation, invitation create/accept/resend, responses and other non-repeatable mutations; same key and same body replays result subject to authorization, conflicting body 409. expectedVersion integer for medication/schedule/response edits. X-Request-Id response. Reject unknown DTO fields. Session transport and credential format are unresolved; see architecture.

## Endpoint catalog

Authorization shorthand: A=active Admin; P=own Parent profile; V=own or active Admin/Caregiver with VIEW; M=Admin with MANAGE for target profile. Membership alone never grants medical access. All IDs resolved server-side; cross-tenant/nonvisible resources return 404. Roles additive; no self-management of own medication schedule under conservative baseline.

| Method/path                                | Who              | Request / result                                                                 |
| ------------------------------------------ | ---------------- | -------------------------------------------------------------------------------- |
| GET /health                                | Public           | liveness without the normal response envelope                                    |
| GET /health/ready                          | Public           | PostgreSQL readiness without the normal success envelope                         |
| GET /auth/csrf                             | Browser          | bootstrap pre-authentication or session proof                                    |
| POST /auth/otp/request                     | Public           | email → 202 generic response + challengeId                                       |
| POST /auth/otp/verify                      | Public           | email, challengeId, code, platform → web cookie or Android credentials           |
| POST /auth/refresh                         | Android refresh  | refreshToken → rotate and return replacement credentials                         |
| POST /auth/logout                          | Session          | revoke current and device association                                            |
| GET /me                                    | Session          | user, memberships, roles, activeParentId                                         |
| PATCH /me                                  | Session          | displayName → user                                                               |
| GET /auth/sessions                         | Session          | paginated active owned sessions with current-session indicator                   |
| DELETE /auth/sessions/:sessionId           | Session          | revoke another owned session and deactivate its devices                          |
| POST /workspaces                           | Session          | name → workspace + Admin membership                                              |
| GET /workspaces                            | Session          | accessible workspace list                                                        |
| GET /workspaces/:id                        | Member           | workspace details                                                                |
| PATCH /workspaces/:id                      | A                | update family name                                                               |
| GET /workspaces/:id/members                | Member           | minimal identity, roles, membership                                              |
| GET /workspaces/:id/members/:memberId      | Member           | minimal active member identity and roles                                         |
| PATCH /workspaces/:id/members/:memberId    | A                | roles[] → membership; last Admin guard                                           |
| DELETE /workspaces/:id/members/:memberId   | A/self           | remove/leave, deactivate Parent as needed                                        |
| GET /workspaces/:id/invitations            | A                | list statuses                                                                    |
| POST /workspaces/:id/invitations           | A                | email, roles[] → pending invitation                                              |
| POST /invitations/preview                  | Verified invitee | token in body → safe invitation details                                          |
| POST /invitations/accept                   | Verified invitee | token → atomic membership and role assignment                                    |
| POST /invitations/decline                  | Verified invitee | token → declined                                                                 |
| GET /invitations/:id                       | A                | detail                                                                           |
| POST /invitations/:id/resend               | A                | rotate token, new expiry, request email                                          |
| POST /invitations/:id/cancel               | A                | revoke pending invitation                                                        |
| GET /workspaces/:id/parents                | Member           | minimal roster; medical details only for V                                       |
| GET /parents/:id                           | V                | profile and caller-specific `canManageMedications`                               |
| GET /parents/:id/follow-up-recipients      | M                | paginated eligible recipients with `memberId` and `displayName` only             |
| GET /parents/:id/access-grants             | P                | current grants                                                                   |
| POST /parents/:id/access-grants            | P                | memberId, scopes → grant + consent                                               |
| PATCH /parents/:id/access-grants/:grantId  | P                | scopes → updated grant                                                           |
| DELETE /parents/:id/access-grants/:grantId | P                | revoke                                                                           |
| GET /parents/:id/consent                   | P                | consent history/current grants                                                   |
| POST /parents/:id/consent/revoke           | P                | revoke all sharing                                                               |
| POST /parents/:id/access-requests          | A                | scopes → pending (parent roster identity only)                                   |
| GET /parents/:id/access-requests           | P/requester      | incoming to own profile or own outgoing requests for the profile                 |
| GET /access-requests                       | Session          | own outgoing requests                                                            |
| POST /access-requests/:id/approve          | P                | scopes subset → grant                                                            |
| POST /access-requests/:id/decline          | P                | decision                                                                         |
| POST /access-requests/:id/cancel           | requester        | cancel own pending request                                                       |
| POST /parents/:id/medications              | M                | atomic medication and schedules → 201                                            |
| GET /parents/:id/medications               | V                | status filters/list                                                              |
| GET /medications/:id                       | V                | medication details and schedules                                                 |
| PATCH /medications/:id                     | M                | name/instructions/notes, expectedVersion                                         |
| POST /medications/:id/pause                | M                | expectedVersion → status                                                         |
| POST /medications/:id/resume               | M                | expectedVersion → status                                                         |
| POST /medications/:id/archive              | M                | expectedVersion → status                                                         |
| POST /medications/:id/schedules            | M                | schedule DTO → new schedule (existing medication only)                           |
| GET /workspaces/:id/schedules              | Member           | only V schedules                                                                 |
| GET /schedules/:id                         | V                | configuration                                                                    |
| PATCH /schedules/:id                       | M                | schedule DTO, expectedVersion                                                    |
| POST /schedules/:id/pause                  | M                | expectedVersion                                                                  |
| POST /schedules/:id/resume                 | M                | expectedVersion                                                                  |
| POST /schedules/:id/archive                | M                | expectedVersion                                                                  |
| GET /parents/:id/doses                     | V                | from/to local dates, status, cursor                                              |
| GET /doses/:id                             | V                | snapshot, current status, events, version                                        |
| POST /doses/:id/responses                  | P                | action, expectedVersion, clientOccurredAt? → projection                          |
| GET /parents/:id/dashboard                 | V                | date → counts, attention, next doses                                             |
| GET /workspaces/:id/dashboard              | Member           | authorized profile summaries, date per profile                                   |
| GET /parents/:id/alerts                    | V                | relevant permitted alert history                                                 |
| GET /me/notifications                      | Session          | own authorized feed                                                              |
| PATCH /me/notifications/:id/read           | recipient        | mark in-app read                                                                 |
| POST /devices                              | Session          | installationKey, fcmToken?, permissionStatus, platform=ANDROID → current binding |
| GET /devices                               | Session          | own device metadata (no token)                                                   |
| DELETE /devices/:id                        | owner            | deactivate                                                                       |
| GET /me/notification-preferences           | Session          | sound/vibration                                                                  |
| PATCH /me/notification-preferences         | Session          | soundEnabled, vibrationEnabled (no global mute)                                  |

The authentication and profile routes above are implemented. Browser flows use the host-only HttpOnly cookie. Android uses explicit native transport with `X-CareCircle-Transport: android`, no ambient cookies or browser request metadata, and a Bearer access token for protected operations. The client supplies the Android refresh credential in the JSON body of `POST /auth/refresh`. Sensitive responses use `Cache-Control: no-store`.

### OTP request contract

`POST /auth/otp/request` accepts only `{ "email": "person@example.com" }`. The service trims surrounding whitespace and lowercases the address; it preserves plus-address tags and applies no provider-specific alias normalization. The HTTP adapter uses Express client IP with the explicitly configured trusted proxy policy; request bodies cannot specify an IP, OTP, or challenge ID.

The `202 Accepted` response is wrapped in the standard success envelope:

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

It is account-independent and does not promise inbox delivery. The approved code is six numeric digits, valid for five minutes, with a maximum of five verification attempts. New admitted requests invalidate the previous eligible challenge. Limits are five requests per normalized email and twenty per canonical source IP in a rolling hour, plus a 60-second per-email cooldown. Database event timestamps at or before `database_now - 1 hour` are outside the window; exactly 60 seconds after the last admitted request is eligible if both hourly limits permit. The throttled contract is HTTP 429 with `RATE_LIMITED`, a generic message, and an integer `Retry-After` header computed from the earliest time when all applicable limits permit another request. The authentication controller sets the header explicitly.

Provider acceptance, ambiguity, and definitive rejection all receive the same generic HTTP 202 receipt. Definitive rejection invalidates the corresponding challenge. Ambiguous outcomes preserve it without retry. Failed sends still count toward the rate limit. Disabled delivery, database outages, and failures to finalize invalidation return a sanitized 503.

### OTP verification contract

`POST /auth/otp/verify` accepts `email`, a UUID v4 `challengeId`, a six-character ASCII digit string `code`, and a `platform` value for Step 3.5.1 session handling. The platform must match the accepted transport. The transport supplies trusted IP separately. Malformed input maps to `400 INVALID_INPUT` before rate-limit admission. Structurally valid submissions, including unknown challenge IDs, count toward the independent 30-per-IP rolling 15-minute limit. Throttling maps to `429 RATE_LIMITED` with integer `Retry-After`.

All authentication rejections map to `401 UNAUTHENTICATED` with the message `Invalid or expired verification code.` and empty details. Remaining attempts, challenge state, and account eligibility stay internal. Infrastructure failures use `503 TEMPORARILY_UNAVAILABLE`.

Web login sends the credential exclusively through the host-only HttpOnly cookie. JSON returns safe user and session metadata. Browser clients bootstrap with `X-CSRF-Bootstrap: preauth` for OTP or `X-CSRF-Bootstrap: session` for an authenticated proof. Mutations require the exact approved Origin and `X-CSRF-Proof` for the appropriate purpose.

Android refresh uses the native transport and accepts only `{ "refreshToken": "ccr1_…" }`. Replacement credentials return after commit. The original absolute deadline is preserved. The independent IP limit is 60 submissions per rolling 15 minutes with `429 RATE_LIMITED` and `Retry-After`. Unknown, expired, revoked, and replayed credentials share a generic authentication rejection.

Logout and owned-session revocation return 204 after the database commits. Web logout clears the cookie, and an already revoked credential receives 401. Unknown and inaccessible remote targets share 404. The session listing defaults to 20 results, accepts a limit of 1–100 and an owner-bound opaque cursor, and includes a current-session flag. Account profile updates accept only `displayName`, including null to clear it.

### Milestone 4 family and consent contracts

The workspace, invitation, Parent roster, access request, grant, and consent routes in the catalog are implemented. Collections use cursor pagination with a default of 20 and maximum of 100. Cursors are checked against the authorized collection. Naming updates accept only `name`. Membership updates accept a nonempty array of distinct workspace roles. Members can leave by deleting their own active membership.

Invitations expire after seven days. Create, accept, and resend require an `Idempotency-Key`. Resend rotates the emailed credential. Preview, acceptance, and decline accept it in the JSON body and require a matching verified account. Responses never include the emailed credential or digest. An idempotent replay returns the existing resource under current authorization and sends no extra email. Email is attempted after commit. Pending invitation status is independent of delivery, and an Admin can explicitly resend.

An active workspace member can see the minimal Parent roster. Parent detail requires ownership or an active individual VIEW grant. Admins submit access requests, and a Parent can directly grant eligible Caregivers access. Parents can approve a subset of requested scopes, decline, update grants, or revoke sharing. Consent history is available to the owning active Parent and is preserved in storage after deactivation.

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

Response 201 data includes medication id/status/version and schedule ids/versions. Validate nonempty unique times, valid timezone, inclusive endDate >= startDate, DAILY or WEEKLY with ISO daysOfWeek, and no past catch-up. FAMILY_FOLLOWUP requires one or more eligible explicitly selected recipients and accepts grace values of 15, 30, 60, or 120 minutes (default 30). Other modes reject recipients and grace. GENTLE rejects automatic repeat. When enabled, the single repeat defaults to ten minutes and must precede the confirmation deadline. Atomic failure leaves no partial medication. Adding a schedule to an existing medication also requires an Idempotency-Key.

POST /doses/:id/responses (Idempotency-Key required)

```json
{ "action": "TAKEN", "expectedVersion": 2, "clientOccurredAt": "2026-11-15T03:35:00Z" }
```

200 data includes doseId, status, version, eventId, and occurredAt. Submit TAKEN or SKIPPED. A correction uses the same endpoint with the opposite action and current version. The same already-recorded action is a no-op. Database time controls eligibility from the scheduled instant through seven days, inclusive. Client time is informational. Retry a timeout with the same key and fetch the current state after a version conflict. Both responses cancel pending reminders and follow-ups. Previously attempted alerts are preserved.

Android installation registration uses the authenticated Android session and a randomly generated app installation key. Repeat `POST /devices` with the same key to update permission or rotate the token. Permission values are `NOT_REQUESTED`, `GRANTED`, and `DENIED`. Omit the token to retain the credential on the same granted binding, or send null to clear it. A binding can move to another session of the same account. On account switch, log out or deactivate the old binding before registering the installation with the new account. Device responses contain safe metadata only.

An active `FAMILY_FOLLOWUP` schedule returns `requiresFollowupRecipients: true` after its last eligible selected recipient is removed. An Admin with MANAGE permission can select new recipients who each have current FOLLOWUP consent.

Dashboard: data {date,timezone,counts:{total,upcoming,due,takenReported,skippedReported,unconfirmed,noResponseRequested},needsAttention:[],upcomingDoses:[]} with mutually exclusive buckets, cancelled excluded, deferred absent. Workspace summaries use each parent's local date/timezone; no unauthorized counts, no adherence scores. Gentle unanswered neutral. Alert feed exposes provider acceptance/attempt history only where authorized; no delivery guarantee.

## Errors and security

400 INVALID_INPUT, INVALID_TRANSITION; 401 UNAUTHENTICATED, SESSION_EXPIRED; 403 FORBIDDEN_ROLE, FORBIDDEN_PROFILE, CONSENT_REQUIRED; 404 NOT_FOUND; 409 VERSION_CONFLICT, IDEMPOTENCY_CONFLICT, ALREADY_MEMBER, PARENT_PROFILE_ALREADY_ACTIVE, LAST_ADMIN, DUPLICATE_INVITATION; 410 INVITATION_EXPIRED, INVITATION_USED; 422 INVALID_RECURRENCE, OUTSIDE_RESPONSE_WINDOW; 429 RATE_LIMITED, OTP_ATTEMPTS_EXCEEDED; 503 TEMPORARILY_UNAVAILABLE. OTP throttle errors use a generic account-independent message and `Retry-After`; no raw provider outcomes, tokens, codes, email addresses, or IP addresses are logged. Use strict DTOs and request size caps; bind cursors to filters and authorization. Generate OpenAPI from decorators; contract tests plus real PostgreSQL authorization/concurrency tests. Limits and security parameters require validation before public launch.
