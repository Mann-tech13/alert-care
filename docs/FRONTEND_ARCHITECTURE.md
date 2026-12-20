# CareCircle frontend foundation

Steps 6.1 and 6.2 provide the design system, application shells, WEB email OTP, session recovery, authenticated onboarding, profile editing, and owned-session management. Step 6.3 adds family workspaces, membership and roles, invitations, Parent profiles, and individual consent.

## Structure

| Directory              | Responsibility                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`                 | Router, route error handling, QueryClient defaults, and cache keys                                                                           |
| `pages/`               | Public entry, connectivity indicator, and fallback pages                                                                                     |
| `components/ui/`       | Buttons and icon buttons, native inputs and selectors, checkbox, radio group, switch, card, badge, avatar, page header, and status indicator |
| `components/layout/`   | Public shell and Admin, Parent, and Caregiver role shells                                                                                    |
| `components/feedback/` | Alert, toast, spinner, skeleton, empty and error states, dialog, and confirmation dialog                                                     |
| `lib/`                 | Validated public configuration and the typed API client                                                                                      |
| `services/`            | Endpoint adapters, currently the unwrapped health endpoint                                                                                   |
| `styles/`              | Central semantic tokens and shared styling                                                                                                   |
| `features/auth/`       | WEB auth API schemas, in-memory CSRF and challenge state, session provider, forms and onboarding entry points                                |
| `features/families/`   | Workspace context, family and membership screens, invitation flows, Parent profiles, and consent                                             |
| `dev/`                 | Lazy development showcase and its stylesheet                                                                                                 |

Keep reusable controls separate from workflow logic. Add feature directories when those workflows begin. Use the [screen mapping](design/SCREEN_MAPPING.md) for proposed route names. The role shells accept a workspace, the current role, all available roles, and a link builder. Context pills demonstrate placement. Mobile navigation uses a safe-area-aware bottom bar, with a desktop sidebar from 1024px and larger Parent body text. Backend authorization remains authoritative.

## Visual tokens

`styles/global.css` defines one light theme, exposes selected values to Tailwind, and bundles Inter Variable through Fontsource. The canvas, white cards, navy text, indigo selection, outline icons, and rounded geometry follow Stitch. Primary action text and fill use machine-theme indigo `#4140D1`. The narrative `#5B5CEB` remains the brand token. Readable secondary text uses `#566176`, and controls use a stronger `#767586` boundary while card borders retain `#E5E8F0`. Semantic text and light backgrounds support status labels and icons. Buttons and choice labels target at least 48px.

The public entry uses a local Lucide icon composition in place of the unavailable Stitch image. Desktop layout, focus rings, feedback patterns, and button boundaries are adaptations of the mobile references. Screenshots and comparison results are in the [visual verification record](design/verification/6.1/README.md).

## API and query usage

The API client supports schema-validated `json`, `page`, `raw`, and `empty` responses. Pass a Zod payload schema for each readable endpoint. Forward TanStack Query's signal and include stable filters in the query key when adding lists. For example:

```ts
const result = await api.json("/me", profileSchema, { signal });
const profile = result.data;
```

Request defaults are credentialed same-origin WEB fetch, JSON, and a 15-second timeout. The browser manages the HttpOnly cookie. Pass `csrfBootstrap: "preauth"` or `"session"` to the matching bootstrap request and `csrfProof` to mutations. Pass `idempotencyKey` when the backend contract requires it. HTTP failures expose status, backend error code and details, request ID, and Retry-After. Transport failures distinguish network errors, timeouts, and invalid responses. Caller cancellation propagates separately. A transport factory boundary is reserved for the future native client.

Query defaults use a 30-second stale time and at most one retry for network errors, timeouts, and HTTP 502/503/504. Mutation retries are disabled. Start keys with the public, user, or user/workspace prefix exported from `app/query.ts`. Await `clearProtectedQueries` when leaving a workspace or handling logout or loss of authorization. The query cache lives in memory.

## WEB authentication and onboarding

| Route                                                                         | Behavior                                                                                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `/`, `/welcome`                                                               | Public entry and backend health.                                                                                          |
| `/sign-in`, `/sign-in/verify`                                                 | Request or verify a code. Existing sessions continue to an allowlisted internal path.                                     |
| `/onboarding/family`                                                          | Paginated current memberships and role labels, with separate unavailable and empty states.                                |
| `/onboarding/family/create`, `/onboarding/family/join`, `/invitations/accept` | Family creation, personal invitation preview and decision, and optional invitation link handoff.                          |
| `/settings`, `/settings/sessions`                                             | Verified email, display-name editing, active sessions, revocation of another owned session, and current-session sign-out. |

The provider resolves `GET /me` at startup and distinguishes loading, authenticated, unauthenticated, and session verification unavailable. A 401 is authoritative. A transport failure offers a retry and keeps protected views hidden. Return paths are allowlisted without query strings or fragments.

The auth API gets pre-auth or session proofs via `GET /auth/csrf`. It holds the proof and challenge in memory, gets the session proof before the first authenticated mutation, and renews it near expiry or on the next explicit attempt after rejection. OTP calls use `POST /auth/otp/request` and `POST /auth/otp/verify` with platform WEB. The browser manages the HttpOnly session cookie. Challenge expiry and the resend cooldown are advisory. HTTP 429 honors Retry-After. An ambiguous verification checks `GET /me` before offering another attempt.

Protected queries use user and workspace cache prefixes. On logout or authoritative invalidation the provider cancels in-flight protected work and removes protected queries and proof state. An identity change clears the old account cache before exposing the new profile. An unconfirmed logout offers recovery. Router scroll positions may use session storage.

## WEB family workspaces and consent

Workspace routes are nested under `/workspaces/:workspaceId`. The route fetches the current membership and uses its roles to validate the selected presentation context. The active workspace and role live in the route. The backend makes authorization decisions for every API operation.

| Screen                   | Route suffix                                                                          | Backend operations                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Onboarding and workspace | Workspace root, `/admin`, `/caregiver`                                                | `GET/POST /workspaces`, `GET /workspaces/:id`                                                                                                                 |
| Family and members       | `/family`, `/family/members/:memberId`                                                | `PATCH /workspaces/:id`, `GET /workspaces/:id/members`, and `GET/PATCH/DELETE /workspaces/:id/members/:memberId`                                              |
| Admin invitations        | `/family/invitations`, `/family/invitations/new`, `/family/invitations/:invitationId` | `GET/POST /workspaces/:id/invitations`, `GET /invitations/:id`, and `POST /invitations/:id/resend` or `/cancel`                                               |
| Invitation recipient     | `/onboarding/family/join` (account route)                                             | `POST /invitations/preview`, `/accept`, or `/decline`                                                                                                         |
| Parent profiles          | `/parents`, `/parents/:parentId`, `/my-parent`                                        | `GET /workspaces/:id/parents` and `GET /parents/:id`                                                                                                          |
| Access requests          | `/parents/:parentId`, `/access-requests`, and Parent access settings                  | `GET /access-requests`, `GET/POST /parents/:id/access-requests`, and `POST /access-requests/:id/approve`, `/decline`, or `/cancel`                            |
| Parent access settings   | `/parents/:parentId/access`                                                           | `GET/POST /parents/:id/access-grants`, `PATCH/DELETE /parents/:id/access-grants/:grantId`, `GET /parents/:id/consent`, and `POST /parents/:id/consent/revoke` |

Invitations are personal and require the recipient’s verified email. The current backend email includes a token for pasting. The optional `/invitations/accept#token=…` handoff strips the fragment before navigating to sign-in or preview and keeps the token only in memory. Reloading after the handoff requires opening the original link again or pasting the token. Invitation creation, resend, and acceptance use idempotency keys. Confirmation dialogs cover declines, cancellations, removal, leaving, and consent revocation.

Membership role assignment or invitation acceptance activates the single eligible Parent profile. Removing the Parent role or membership uses the backend’s departure workflow. Workspace membership grants access to the minimal Parent roster. Full Parent details require ownership or VIEW consent. An Admin can request access on their own behalf. Parents can approve an eligible subset, decline, grant access directly to eligible individuals, edit active grants, revoke access, and review consent history. MANAGE requires VIEW and an Admin role. FOLLOWUP requires VIEW and an Admin or Caregiver role.

Workspace and role changes cancel and remove the previous scope. Family reads revalidate on mount and focus. Protected Parent details are hidden while revalidating and an authoritative denial replaces previously cached detail. Mutations refresh affected queries and never replay automatically. Where a backend response is ambiguous, review the refreshed state before taking further action. Schedule, dose, dashboard, and alert experiences remain future work.

## WEB Admin care

The Admin home loads the workspace dashboard, and the Parent selector uses the minimal family roster. A selected Parent loads their own dashboard and authorized care views. Counts, attention items, upcoming doses, and recorded status come from the server. Gentle no-response is neutral. An unconfirmed dose is shown as unconfirmed.

Under `/workspaces/:workspaceId`, the Admin route inventory is:

| Route suffix                                                                                                              | Integrated API operations                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root and `/admin`                                                                                                         | `GET /workspaces/:id/dashboard` and Parent roster                                                                                                                                                                                                    |
| `/parents/:parentId/care`                                                                                                 | `GET /parents/:id` and `GET /parents/:id/dashboard`                                                                                                                                                                                                  |
| `/medications`, `/medications/new`, `/medications/:medicationId`, and `/medications/:medicationId/edit` under Parent care | List and atomically create with `GET/POST /parents/:id/medications`. Inspect and edit with `GET/PATCH /medications/:id`. Pause, resume and archive use the corresponding `POST` actions.                                                             |
| `/schedules` at workspace level and `/schedules/:scheduleId` or `/edit` under Parent care                                 | List authorized schedules with `GET /workspaces/:id/schedules`. Add from medication detail with `POST /medications/:id/schedules`. Inspect and edit with `GET/PATCH /schedules/:id`. Pause, resume and archive use the corresponding `POST` actions. |
| `/doses` and `/doses/:doseId` under Parent care                                                                           | `GET /parents/:id/doses` with local-date and status filters, and `GET /doses/:id` for an occurrence snapshot and response history                                                                                                                    |
| `/alerts` under Parent care                                                                                               | `GET /parents/:id/alerts`                                                                                                                                                                                                                            |
| `/alerts` at workspace or account level                                                                                   | `GET /me/notifications`, `PATCH /me/notifications/:id/read`, and an authorization-checked linked dose read                                                                                                                                           |

`canManageMedications` on Parent detail is calculated from current membership, activity, role and consent. VIEW-only recipients can read permitted data, and the Parent’s own profile remains ineligible for management. The recipient picker uses the paginated `GET /parents/:id/follow-up-recipients` result. It contains only the member ID and display name for eligible recipients. Missing recipients must be removed explicitly by the editor. The backend revalidates each selection during every schedule write.

Schedules support daily or selected ISO weekdays, distinct local reminder times, an IANA zone, and inclusive dates. The form keeps date-only values as strings and uses the Parent’s zone for new schedules. Dose displays use the occurrence’s recorded zone and instructions. The server generates occurrences and owns DST handling. Gentle reminders offer optional response. Confirmation requested uses a 30-minute window. Family follow-up uses 15, 30, 60, or 120 minutes and explicit individual recipients. Confirmation and family follow-up can repeat once before the applicable deadline, with ten minutes as the default.

Versioned edits and lifecycle actions refresh affected queries. After conflict, the editor displays the current version and requires a review step before resubmission. Create operations preserve their idempotency key when the payload stays the same. Requests use session CSRF and mutations do not retry automatically. Medication and schedule activation, reconciliation and historical retention follow the existing backend.

Sensitive detail keys add Parent and resource identity to the account, workspace and role scopes. Leaving a Parent or receiving an authoritative access denial clears the affected scope. Protected reads revalidate on mount and browser focus. Permission changes in another browser appear on the next revalidation. Notifications use per-item unread status and distinguish provider acceptance from in-app read.

The router lazy-loads sign-in, the Admin dashboard, medication and schedule screens, and monitoring. See the [Step 6.4 verification record](design/verification/6.4/README.md) for build measurements and responsive checks.

## WEB Parent and Caregiver

Parent Today, History, dose detail and profile use `/workspaces/:workspaceId/today`, `/history`, `/history/:doseId`, and `/my-parent`. The `/parent/today`, `/parent/history`, `/parent/profile` and `/parent/doses/:doseId[/correct]` entry routes resolve the active Parent from the current account. The workspace route corroborates ownership and membership with `GET /parents/:id`.

Today groups due, upcoming and earlier doses from `GET /parents/:id/dashboard`. History and detail use `GET /parents/:id/doses` and `GET /doses/:id`, with server filters, pagination and recorded snapshots. Times display in the occurrence’s zone. Gentle no-response remains neutral. Only the owning Parent context offers Taken and Skipped.

The response screen submits `POST /doses/:id/responses` with session CSRF, the last observed version, and an idempotency key per action. The UI uses the exact seven-day interval as a presentation hint. Database time and the response endpoint decide eligibility. Corrections append events. A conflict refreshes the server state and requires a new explicit response. After an ambiguous outcome, the screen checks the recorded dose and lets the Parent explicitly retry the same operation. The draft and key live in memory for the current screen and are discarded on departure or reload. Reconnection never sends a queued write.

Caregivers use `/workspaces/:workspaceId/caregiver` and the shared Parent care routes for authorized read-only summaries, medication and schedule details, dose history and Parent alerts. Current consent determines backend visibility. The role context disables management controls even for a user who also holds Admin and can manage from that separate context. Owned notifications share `GET /me/notifications` and `PATCH /me/notifications/:id/read`. A linked detail is fetched under current permission before it can open. The feed separates provider acceptance from an in-app read.

`/settings/notifications` edits account sound and vibration through `GET/PATCH /me/notification-preferences`. Web uses the in-app feed. Native device behavior is assigned to Step 6.6.

Protected queries stay in memory and use account, workspace, presentation role, Parent ID and relevant resource and filter keys. Scope changes cancel old reads. Authoritative denials clear private data, and reads revalidate on mount and focus. Cross-browser changes take effect when the viewer revalidates. [Verification, visual comparisons and build measurements](design/verification/6.5/README.md)

## Native Android platform

The [Step 6.7 acceptance report](FINAL_ACCEPTANCE.md) records native runtime coverage separately from shared React and backend tests. The [Android handover](ANDROID_HANDOVER.md) provides local build, test, and connectivity commands.

The Android build packages the existing route tree and feature modules in Capacitor. The Vite Android mode supplies a native shell, Android-only device settings, and a native API transport. The WEB build excludes the bridge and retains its cookie and CSRF behavior.

Native startup validates the protected credential record and revalidates `GET /me`. The refresh coordinator serializes rotation and persists the complete encrypted replacement before releasing requests. Confirmed admission throttling honors Retry-After. An ambiguous result or unresolved marker requires fresh authentication. Feature writes keep their original version and idempotency semantics and are never replayed automatically after an ambiguous network outcome.

The Android runtime revalidates on foreground entry and manages the installation and notification permission against the current account. Notification taps resolve an opaque alert ID against the current owned feed before a separate dose read and protected navigation. Platform-level state and device management are separate from the existing WEB and account preference components. [Android handover](ANDROID_HANDOVER.md)

## Development and tests

Use `npm run dev` at the repository root or run API and frontend independently. Visit `http://localhost:5173/__dev/design-system` for the component and role layout previews. Vite proxies `/api` to the local API at port 3000. Production serves the SPA and the API through one HTTPS origin. `VITE_API_BASE_URL` accepts a relative root path such as `/api/v1`, and `VITE_APP_NAME` accepts public branding text. Everything in `VITE_*` is public.

```sh
npm run typecheck --workspace=@carecircle/frontend
npm run test --workspace=@carecircle/frontend
npm run build --workspace=@carecircle/frontend
```

Frontend tests use Vitest, jsdom, and React Testing Library with user-event. TanStack Query manages server state, React Hook Form manages form state, and Zod validates inputs and API payloads. React, Vite, Tailwind, React Router, and Lucide remain the application stack.

For connected authentication and family checks, use the migrated isolated test database and override the backend email provider in a Nest test module. Read test OTPs and invitations from mock email memory. Use separate browser contexts for independent accounts. See the [Step 6.2 verification record](design/verification/6.2/README.md) and the [Step 6.3 verification record](design/verification/6.3/README.md).
