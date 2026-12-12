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
- Step 3.4.1: Resend is the production email provider. Automated tests inject a mock provider; mock delivery is not a production configuration option. Authentication is implemented incrementally, and this step does not implement OTP generation/verification or persistence.

## Proposed implementation defaults requiring verification, not separate user approvals

10-minute automatic repeat; 14-day rolling horizon; three delivery attempts; DST skip nonexistent/earlier ambiguous; same-action response no-op; no management of own schedule even when both Parent/Admin. Confirm these before implementing affected modules. OTP rate-limit persistence and throttled-response behavior, trusted proxy configuration, cryptographic key management, and session credential details remain unresolved. Privacy retention/erasure/export, exact hosting, Android versions and load limits remain release gates.
