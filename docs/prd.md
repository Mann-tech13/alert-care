# CareCircle — Product requirements v2.0

14 November 2026 | Phase 1 implementation baseline

## Purpose and boundary

A little reminder. A lot of care. CareCircle helps families coordinate medication reminders remotely, particularly adult children and older parents in India. It is an alert-centered coordination product, not a clinical monitoring or emergency service. Generic family task reminders are a possible future vertical, not MVP scope.

## Users and onboarding

Email OTP verifies identity. A user creates a workspace as Admin or accepts an email invitation bound to their verified email. Workspaces support multiple Admins, Parents and Caregivers; users may have several roles and memberships. Only one active Parent profile per user globally. Accepting a Parent role activates that profile atomically; conflicting active profile rejects acceptance without partial membership. Membership and medical sharing are separate choices. Admins request access; Parents individually approve, edit or revoke grants. No delegation or implicit medical access. Parent-only users cannot manage their schedules; a user additionally holding Admin may manage only another profile with MANAGE consent, not their own (conservative implementation rule).

Admin manages membership, invitations and authorized medication configuration. Caregiver views granted information and receives selected follow-ups; Parent reports own doses and controls consent. VIEW permits medication and dose history, MANAGE requires Admin and VIEW, FOLLOWUP requires VIEW and Admin/Caregiver. Roles are additive but ownership and consent checks always apply. Removing membership revokes grants; rejoining requires new consent. Prevent loss of last active Admin. Parent leaving or losing Parent role deactivates profile, stops reminders, preserves history subject to access/retention policy. No automatic transfer of medication data between families. Invitation expires after seven days; resend rotates token; decline/cancel prevents acceptance.

## Medication workflow

Admin selects authorized Parent, enters medication name and instructions, configures schedule and reviews before atomic activation. Draft stays in frontend. Daily or selected ISO weekdays, one or more distinct local times, start date and optional inclusive end date, IANA timezone (default Asia/Kolkata). No interval, alternate-day, as-needed, or unscheduled logging. Admin can edit, pause, resume and archive; archive is terminal. Changes affect future occurrences only; history retains original instructions. No catch-up for times before activation/resume. One card per dose even when times coincide. Schedule management is not medication advice.

## Reminder policy

- GENTLE: one initial reminder, optional Taken/Skipped response; unanswered is neutral “No response requested.”
- CONFIRMATION_REQUESTED: initial reminder, optional one automatic repeat; no family escalation.
- FAMILY_FOLLOWUP: initial reminder, optional one automatic repeat; one family follow-up round at original scheduled time plus grace (15/30/60/120 minutes; default 30). Admin explicitly selects individually approved recipients per schedule. If none remain eligible, do not dispatch; surface configuration issue to authorized Admin.
- Snooze / Remind Later is excluded; no deferred state or user-triggered repeat. Automatic repeat is separate; proposed default 10 minutes after due time, enabled explicitly, before follow-up deadline where applicable.
- Proposed confirmation window for non-follow-up modes: 30 minutes after due time. After window, unanswered is UNCONFIRMED internally; only confirmation-based modes appear as exceptions. No response is never proof of a missed dose.
- Each alert expires 60 minutes after its own due time. Never dispatch obsolete or expired alerts. Native Android FCM to all eligible registered devices; no local alarms, browser push, SMS or WhatsApp. Resend handles OTP and email invitations only. Push acceptance is not delivery/read proof.

## Dose response and history

Only Parent reports Taken or Skipped, from due time through due time + seven days (inclusive); no future or cancelled response. Corrections within same window append immutable events. Current status is a projection. Both responses stop pending repeats and no-response follow-ups. Skipped is visible, no automatic skipped alert. Late response resolves current exception but preserves previously attempted follow-ups. No clinical verification or adherence score. Offline response is not successful until server acknowledges; retain attempted input and idempotency key in current session, allow manual retry; no durable offline queue.

## Screens and behavior

Admin tabs Home, Schedule, Family, Settings; header bell opens own alerts; Home attention cards and permission-filtered summaries. Parent tabs Today, History, Profile; individual dose cards with Taken and Skipped only. Caregiver tabs Home, Alerts, Settings. Role/workspace context switcher for multi-role users. Main flows: welcome, email entry, OTP, create/join family, invitation acceptance and independent consent; Admin Home, Parent Overview, Family list, Medication list/details, add/edit medication, schedule setup, review/activate; Parent Today, dose detail, History, correct response; Alert Center and Caregiver Home; Settings/account, invite and invitation details, access requests/grants, notification settings/device status, access denied, offline/error. No mocking of success before acknowledgement. Strip Snooze, chat, in-app calling and unscheduled logging from Stitch exports. Permission denial clears protected caches. Empty/loading/error/saving/conflict states on each relevant screen.

## UX and preferences

Mobile-first Android plus responsive web dashboard; indigo/light, Inter, rounded cards, 48dp touch targets, 16px body baseline, text alongside color, accessible font scaling. English initially; translation-ready strings. Device sound/vibration through OS-supported notification settings; no global in-app reminder mute. Explain OS denial, connectivity and registration separately. No medical details on lock screen by default. No photos or uploads. Dashboard shows counts and exceptions, excluding cancelled and inaccessible doses; use each parent's timezone, no adherence percentages.

## Acceptance and release gates

Atomic activation and retries do not duplicate medications; multiple times create distinct occurrences; editing leaves elapsed history unchanged; revoked grants and removed members deny future reads/writes and eligible pushes; only Parent can report; skipped stops follow-up; seven-day limit enforced; no snooze endpoint; late pushes fetch latest status; multiple devices share one logical dose; stale alerts expire; offline timeout retries do not duplicate responses. Test OTP limits, invitation races, last Admin guard, cross-tenant authorization, schedule/worker races, correction conflicts, Android foreground/background/terminated, notification denial and token rotation.

Pilot targets (not guarantees): 5–10 families, p95 standard API <500ms excluding providers, healthy due-to-dispatch p95 <30s, monthly backend availability 99.5%. Privacy/legal review, data export/deletion/retention policy, backup restore tests and actual Android reliability validation before public launch. No clinical claims.

## Stack

npm workspaces; React/Vite/TypeScript/Tailwind; Capacitor Android; NestJS modular monolith API and separate worker; PostgreSQL/Prisma; Resend; FCM; managed hosting. No Redis/BullMQ, S3, iOS, microservices, clinical integrations or generic task UI in MVP. Companion v2.0 architecture, database and API specifications define implementation details.
