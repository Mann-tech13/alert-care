# CareCircle release readiness

**Production readiness — NOT VERIFIED.** The Phase 1 release requires staging evidence and a separate deployment decision. See the [local acceptance report](FINAL_ACCEPTANCE.md).

The matched Firebase configuration, authorized test device, and Resend test setup are currently unavailable. Live delivery requires explicit controlled-test approval once those prerequisites are in place.

## Release blockers

| Area                     | Required evidence                                                                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android distribution     | Choose the final app identifier and signing custody. For Google Play, verify the current target API and allow enough time to validate the Capacitor, AGP and SDK combination on the supported device matrix.                  |
| Local product acceptance | Close the Android and cross-platform runtime coverage gaps in the acceptance report. Complete the authorized physical-device, notification, and assistive-technology scenarios.                                               |
| Providers                | Observe delivery on an authorized Android device using the isolated Firebase project and observe receipt at an approved Resend inbox. Retain separate records for provider acceptance and observed receipt.                   |
| Dependencies             | Validate an approved Prisma-compatible remediation for the Effect advisory. The current audit reports three high entries from this dependency chain. Investigate the PostgreSQL driver warning before a major driver upgrade. |
| Operations and privacy   | Verify staging HTTPS, proxy identity, backup restore, key rotation, monitoring, consent and privacy documentation, retention and account data handling, and pilot operating procedures.                                       |

For ordinary phone apps submitted to Google Play, the currently published target API requirement is 36. The local debug APK targets 35. Recheck the intended distribution channel at release planning. [Google Play target API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)

## Deployment and secrets

- Serve the WEB bundle and same-origin `/api/v1` via HTTPS. Validate Secure and HttpOnly cookie behavior, CORS origins, signed CSRF, trusted-proxy addresses, and the rate limiter's resolved client IP behind the actual proxy. Configure an explicit Android HTTPS origin at build time and verify it against staging.
- Run the NestJS API and always-on reminder worker as separate processes with health checks and alerts. Give each environment separate database credentials and restrict PostgreSQL to private access. Validate migrations and checksums, connection limits, and worker claims, revalidation, and expiry against staging. Verify restore with both data and required encryption keys available.
- Store database authentication, OTP and CSRF HMAC keys, FCM token encryption and digest keys, the Resend key, and server-side Firebase credentials in the server's secret manager. Keep production signing credentials under separate custody. Exercise key rotation and document how it affects outstanding sessions, OTPs, and stored FCM tokens.
- Use a separate Firebase test project. Register the test package, place matching Android client configuration in the ignored `apps/frontend/android/app/google-services.json`, and configure the backend's existing Firebase HTTP v1 provider for the same project. In the isolated worker environment use `PUSH_PROVIDER=firebase`, a private file path in `GOOGLE_APPLICATION_CREDENTIALS`, and distinct `FCM_TOKEN_ENCRYPTION_KEY` and `FCM_TOKEN_HMAC_KEY`. Identify explicit test installations and synthetic accounts before authorizing controlled delivery. [Android handover](ANDROID_HANDOVER.md)
- Configure an authorized Resend sender and verified domain, private provider key, and an explicitly approved test inbox. Confirm actual OTP and invitation receipt and appropriate expiry through the existing flows.

## Pilot checklist

1. Approve staging architecture, provider tests, package identity, signing custody, and physical-device access.
2. Close required acceptance gates and approve security remediation or document a risk decision supported by evidence.
3. Verify automated backups, restore drills, recovery ownership, database retention, access logs, consent history, account export and deletion procedures, and privacy documentation.
4. Monitor API latency and errors, readiness, OTP outcomes, worker uptime and backlog, dispatch lag, token churn and provider failures through redacted telemetry.
5. Complete the isolated staging walkthrough and verify release rollback and support procedures before exposing the pilot to real users.
