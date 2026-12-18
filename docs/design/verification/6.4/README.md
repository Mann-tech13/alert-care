# Step 6.4 Admin care verification

## Stitch comparison and screenshots

| Screen                                | Approved reference                                                                                                                                        | Implementation captures                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Admin dashboard                       | [Admin Dashboard](../../stitch/admin/admin-dashboard/screenshot.jpg) and [Parent Overview](../../stitch/admin/parent-overview/screenshot.png)             | [390px](admin-dashboard-390.png) · [1440px](admin-dashboard-1440.png)                                           |
| Family schedule                       | [Medication Schedule](../../stitch/medications/medication-schedule/screenshot.png)                                                                        | [390px](family-schedule-390.png) · [1440px](family-schedule-1440.png)                                           |
| Create and review medication          | [Add Medication](../../stitch/medications/add-medication/screenshot.jpg) and [Review & Activate](../../stitch/medications/review-activate/screenshot.png) | [390px](medication-form-390.png) · [1440px](medication-form-1440.png)                                           |
| Medication and schedule details       | [Medication Details & Management](../../stitch/medications/medication-details-management/screenshot.png)                                                  | [390px](medication-details-390.png) · [1440px](medication-details-1440.png)                                     |
| Reminder configuration and recipients | [Schedule Configuration](../../stitch/medications/schedule-configuration/screenshot.jpg)                                                                  | [390px](follow-up-390.png) · [Recipients at 390px](follow-up-recipients-390.png) · [1440px](follow-up-1440.png) |
| Dose monitoring                       | [Parent Overview](../../stitch/admin/parent-overview/screenshot.png) and [Medication History](../../stitch/parent/medication-history/screenshot.jpg)      | [390px](dose-monitoring-390.png) · [1440px](dose-monitoring-1440.png)                                           |
| Owned notifications                   | [Alert Center](../../stitch/alerts/alert-center/screenshot.jpg)                                                                                           | [390px](notifications-390.png) · [1440px](notifications-1440.png)                                               |
| Permission required                   | [Access Revoked / Permission Required](../../stitch/shared-states/access-revoked-permission-required/screenshot.png)                                      | [390px](permission-required-390.png) · [1440px](permission-required-1440.png)                                   |

The screens use local Inter, light indigo controls, rounded cards, status badges, and the existing Admin shell. The mobile bottom nav becomes a desktop sidebar. The design adapts the prototype’s single primary contact into explicit selection of multiple currently eligible recipients. Native date, time, recurrence and reminder controls provide keyboard interaction. Medication and schedule drafts share a continuous form with a review step. Dashboard totals, alert status and historical instructions come from the API. Clinical suggestions, adherence calculations, unscheduled logging, and delivery claims from the prototype are excluded.

## Acceptance

- **PASS — Connected Admin workflow.** Headless Chrome used the live Vite proxy and NestJS API, separate authenticated contexts, synthetic data, and mock email. It exercised no consent, VIEW-only consent, MANAGE consent, and both Parent and workspace switching. It created a medication and its two-time initial schedule atomically, added schedules with daily and selected weekday recurrence, preserved their IANA zones, and configured all three reminder modes. It edited, paused and resumed both resource types and confirmed medication archive preserved authorized historical doses.
- **PASS — Consent and monitoring.** The browser listed only approved recipients, exercised recipient revocation and the missing-recipient warning, displayed server-generated doses and a Parent-reported Taken entry, observed the Admin response denial, marked an owned family follow-up notification as read, and verified that removing MANAGE made the interface read-only and removing VIEW hid the Parent’s private information. A mocked frontend regression asserts the affected private cache is removed. PostgreSQL tests confirm stale recipient snapshots cannot authorize a new write.
- **PASS — Responsive smoke checks.** Captured screens were checked at 360, 390, 768, 1024 and 1440 CSS pixels for horizontal overflow, Inter availability and visible button and native control size of at least 44px. The medication and schedule editors, version conflict, and eligibility paths also have automated coverage. Screenshots contain only synthetic data.
- **PASS — Builds, tests and contract inventory.** The frontend passed 66 tests. The backend passed 177 unit, 35 HTTP E2E, and 108 isolated PostgreSQL tests. OpenAPI and Postman matched all 69 method and path pairs. The production preview required sign-in on a protected Admin route and excluded the development showcase. The bundle scan found no private configuration or prototype runtime markers.
- **PASS — Database integrity.** Each database retained 11 matching migration checksums and 28 application tables. Read-only before-and-after snapshots matched. All browser test fixtures were removed. No migrations ran.
- **NOT VERIFIED — External release gates.** Live email, live device push, a comprehensive assistive-technology assessment, and production deployment remain unverified. The browser used an isolated due alert fixture for the read action. The existing PostgreSQL regression suite exercised mock worker delivery.

## Production build

The figures below are equivalent Vite production build outputs in decimal kB. The initial chunk decreased from **511.53 kB (159.67 kB gzip)** to **474.00 kB (145.84 kB gzip)**. The chunk-size warning cleared.

| Lazy chunk                        |    kB | gzip kB |
| --------------------------------- | ----: | ------: |
| Sign-in route                     |  4.70 |    1.95 |
| Admin dashboard                   |  7.52 |    2.48 |
| Medications and schedule pages    | 19.59 |    5.96 |
| Dose monitoring and notifications |  6.99 |    2.46 |
| Shared React Hook Form module     | 35.69 |   12.68 |

The non-mutating audits reported 19 moderate and three high findings overall. The three production findings are `effect`, `@prisma/config`, and `prisma`, tracing to the same Effect advisory. The existing Prisma/PostgreSQL concurrent-query deprecation warning remains.
