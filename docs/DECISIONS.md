# Approved Phase 1 decisions

- npm workspaces; multiple workspace roles; one active Parent profile globally; Parent individually grants access; all active Android installations; Skipped status only; fixed follow-up deadline; manual retry without durable offline queue; seven-day historical response/correction window; no unscheduled dose logging; web dashboard only/native Android push; authorized Admin schedule management.
- Daily/selected weekdays; 30-minute default grace; one optional automatic repeat; 60-minute alert expiry; atomic activation; Parent departure deactivates/stops reminders/retains permitted history; explicit approved recipients; sound/vibration without global mute; English translation-ready; dose counts/exceptions only.
- Latest scope change: no snooze in Phase 1, supersedes earlier three-snooze approval.
- MedicationSchedule stores denormalized parent_id for composite parent-ownership enforcement; CONFIRMATION_REQUESTED uses a 30-minute confirmation deadline after scheduled_at_utc.
- Step 2.7: FCM token values are stored as application-layer authenticated ciphertext plus a keyed HMAC digest for deterministic uniqueness. Device installation ownership may be rebound; notification attempts preserve an immutable recipient_user_id snapshot, validated against the alert and current installation owner on insertion.
- Step 2.7: Background jobs in this migration are limited to DISPATCH_ALERT, require the alert/workspace reference, are unique per alert, and use `DISPATCH_ALERT:{alertIntentId}` as their dedupe key. Maintenance job subjects are deferred.
- Step 2.7: Idempotency statuses are IN_PROGRESS, COMPLETED, and FAILED. Allowed transitions are IN_PROGRESS → COMPLETED/FAILED and FAILED → IN_PROGRESS with the same request hash; COMPLETED is terminal. Terminal records are retained for at least seven days from completion/failure by future services.
- Step 2.7: Notification preference booleans are required on insert and have no database defaults.
- Step 3.4.1: OTPs are six-digit numeric codes, expire after five minutes, and allow five verification attempts per challenge. Successful verification automatically registers a new user.
- Step 3.4.1: OTP resend has a 60-second cooldown; creating a replacement challenge invalidates the previous challenge. Hourly limits apply per normalized email and per source IP.
- Step 3.4.1: OTP request returns a `challengeId` with a generic response that does not reveal whether the email belongs to an account.
- Step 3.4.1: Resend is the production email provider. Automated tests inject a mock provider; mock delivery is not a production configuration option.
- Step 3.4.2: Allow five admitted OTP requests per normalized email and twenty per canonical source IP in a rolling hour, plus a 60-second per-email cooldown. The rolling-window lower boundary is exclusive; a request is eligible exactly at the cooldown boundary if both hourly limits also permit it. PostgreSQL challenge rows persist admitted-request accounting, including expired, consumed, invalidated, and delivery-failed challenges. Throttled requests are not counted and do not replace an existing challenge.
- Step 3.4.2: Evaluate OTP rate limits and replace challenges atomically in PostgreSQL using `READ COMMITTED` and sorted, namespaced transaction-scoped advisory locks. Use the database clock after lock acquisition. No Redis or process-local counters are used.
- Step 3.4.2: Bind six-digit codes to challenge UUID and normalized email with versioned HMAC-SHA256. `AUTH_OTP_HMAC_KEY` is a dedicated canonical unpadded base64url secret containing at least 32 random bytes; production requires it. Derive a separately domain-separated HMAC key for IP fingerprints and store no raw IP. No key-rotation framework is included.
- Step 3.4.2: Keep successful consumption in `consumed_at` and replacement/delivery invalidation in `invalidated_at`. Definitive rejection or disabled delivery invalidates only its own challenge; ambiguous delivery preserves the challenge and is not retried. Failed delivery still counts as an admitted request.
- Step 3.4.2: OTP request and verification remain unavailable through public routes until secure verification and session issuance are implemented. The future request contract is `202` with generic content and `challengeId`; throttling maps to `429 RATE_LIMITED` and `Retry-After`. Delivery-failure HTTP semantics must be approved before exposing the route.
- Step 3.4.2: Retain challenge/request records for at least the complete rolling-hour window. A 24-hour cleanup retention period is a proposal only; no retention duration or cleanup job is approved or implemented.

- Step 3.4.3: OTP consumption is atomic and single-use. Persist incorrect attempts before returning an authentication error. Invalidate the challenge on the fifth incorrect attempt. Invalid, expired, consumed, invalidated, and exhausted challenges share one generic authentication rejection.
- Step 3.4.3: Disabled accounts receive the same generic rejection. A correct OTP for a disabled account invalidates the exact challenge and leaves the account unchanged.
- Step 3.4.3: Verification has a separate PostgreSQL-backed limit of 30 admitted submissions per canonical IP per rolling 15 minutes. Structurally valid submissions count regardless of authentication outcome, including when no challenge exists.
- Step 3.4.3: Verification and verified user resolution must participate in a caller-owned transaction. Step 3.5.1 will commit session issuance, user resolution, and successful challenge consumption together. Authentication endpoints remain internal until secure session issuance is ready.

- Step 3.5.1: Authentication credentials are opaque, PostgreSQL-backed tokens with 256 bits of cryptographically secure randomness. Persist only SHA-256 token digests.
- Step 3.5.1: Web sessions use an HttpOnly cookie with SameSite=Lax and Secure in production. Web authentication requires CSRF protection. The absolute web session lifetime is 30 days.
- Step 3.5.1: Android access tokens last 15 minutes and Android refresh sessions have a 30-day absolute lifetime. Multiple independent device sessions are allowed. Sliding expiry, idle timeout, a session count cap, and automatic revocation of other devices are outside this step.
- Step 3.5.1: Schema changes require separate developer approval. Public authentication endpoints remain disabled until session rotation and authentication guards are implemented.
- Step 3.5.1 implementation convention: Prefix opaque web, Android access, and Android refresh credentials with `ccw1_`, `cca1_`, and `ccr1_`, respectively. Each suffix is canonical unpadded base64url encoding of 32 independently generated random bytes. Hash the complete credential, including its purpose prefix, to lowercase SHA-256 hex. A verifier must check the expected prefix and use the corresponding platform and digest column.
- Step 3.5.1 cookie policy: Production uses `__Host-carecircle_session` and local HTTP uses `carecircle_session_dev`. Both are host-only, HttpOnly, SameSite=Lax, and scoped to `/`. Production always sets Secure. Use an absolute Expires value rounded down to the database deadline's UTC second. CSRF enforcement and its design approvals remain a public exposure gate.

- Step 3.5.2: Rotate Android access and refresh credentials atomically. The previous access credential is invalidated immediately. Refresh credentials are strictly single-use, and concurrent reuse of a rotated credential triggers replay revocation.
- Step 3.5.2: Retain every rotated refresh digest through the session's original 30-day absolute deadline. Replay revokes only the affected session and its credential family. Rotation preserves that deadline.
- Step 3.5.2: Ordinary logout revokes only the current session. Authenticated users may revoke their own other sessions. Session revocation atomically deactivates associated device installations and preserves session and installation history.
- Step 3.5.2: Database changes require separate approval. Authentication routes remain internal until Step 3.5.3.

- Step 3.5.3: Global authentication checks PostgreSQL on every protected request. Web uses the host-only HttpOnly session cookie over same-origin production HTTPS. Android uses explicit native cookie-free transport and a purpose-checked Bearer access credential on protected routes. Profile writes are limited to display name and session listing is restricted to owned active sessions.
- Step 3.5.3: Browser mutations require an exact allowed Origin and a signed CSRF proof. A pre-authentication proof binds to an HttpOnly nonce for 15 minutes. Authenticated proofs bind to the session for up to 60 minutes, capped at session expiry. Proofs are reusable within their binding and lifetime. The CSRF key is independent. Express trusts only explicitly configured proxy addresses.
- Step 3.5.3: Refresh admission uses an independent PostgreSQL ledger for 60 requests per trusted IP per rolling 15 minutes. Store only a keyed IP digest, timestamp, and ID. Admission commits separately from rotation. Admitted OTP provider acceptance, definitive rejection, and ambiguity share the same HTTP 202 receipt.
- Step 3.5.3: Logout, owned-session revocation, and replay deactivation clear both stored notification credential fields in the revocation transaction. Installation records and attempt history are preserved.

## Proposed implementation defaults requiring verification, not separate user approvals

Trusted proxy topology, IPv6 subnet grouping, specific OTP record-retention duration and cleanup, detailed key rotation operations, and session credential details remain unresolved. Privacy retention/erasure/export, exact hosting, Android versions and load limits remain release gates.

## Milestone 5 finalized decisions

- Skip nonexistent local times during daylight-saving transitions. Use the earlier instant when a local time occurs twice.
- Allow at most three total delivery attempts per installation, including the first attempt, bounded by alert expiry. Definitive permanent failures are terminal.
- An identical recorded response is a no-op. An eligible opposite response appends an event within the inclusive seven-day correction window.
- Generate occurrences using a rolling 14-day horizon.
- An enabled automatic repeat defaults to ten minutes when unspecified and must precede the confirmation deadline.
- A Parent may never manage their own medication schedule, including when they also hold the Admin role.
- Step 6.4 adds a caller-specific `canManageMedications` field to authorized Parent detail and a paginated follow-up recipient list for callers with current medication-management authorization. The list contains only member IDs and display names. Schedule writes recheck eligibility, and the full grant and consent history APIs remain Parent-only.
