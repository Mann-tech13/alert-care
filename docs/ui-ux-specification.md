# CareCircle — UI implementation delta v2.0

Use finalized Stitch batches as visual references; remove any Remind Later/Snooze control, DEFERRED state, unscheduled logging, chat and in-app calling. Parent dose cards have Taken and Skipped only; completed cards permit correction within seven days. Admin Home bell and attention cards; Parent Today individual cards; caregiver Home and alerts. Maintain indigo light mobile-first design. Admin tabs Home/Schedule/Family/Settings; Parent Today/History/Profile; Caregiver Home/Alerts/Settings. Role/workspace switching clears prior protected data.

| Screen group                                | API mapping                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------- |
| Welcome/email/OTP                           | auth/otp/request, auth/otp/verify                                             |
| Create/join family                          | workspaces, invitations/preview, invitations/accept                           |
| Admin Home / Parent Overview                | workspace and parent dashboard                                                |
| Family management/invite/status             | members, invitations, resend/cancel                                           |
| Medication list/detail/edit                 | parent medications, medication and schedule detail/patch/pause/resume/archive |
| Add medication/setup/review                 | frontend draft; one POST parent medications on activation                     |
| Parent Today/dose detail/history/correction | parent doses, dose detail, POST responses                                     |
| Alert Center/Caregiver Home                 | me/notifications, mark read, dashboard                                        |
| Settings/account                            | me, sessions, devices                                                         |
| Consent/access management                   | parent grants, requests, consent                                              |
| Notifications/device status                 | devices, preferences, Android OS settings                                     |
| Permission denied/offline recovery          | revalidate authorization, clear cache; retry same idempotency key             |

All screens need loading, empty, error, saving and conflict states as applicable. Never show server success until acknowledgement; no automatic offline synchronization. Generic lock-screen copy. Gentle unanswered neutral. No clinical adherence score. Device settings reflect actual OS permission; do not invent global mute. This is a delta and API mapping, not a replacement for the visual Stitch assets or a pixel-level design specification.
