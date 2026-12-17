# Step 6.3 visual and connected verification

## Design comparison

Family onboarding uses the create and join choices from [Family Setup](../../stitch/onboarding/family-setup/screenshot.jpg). Rounded member cards, avatars, role badges, and the active Family tab follow [Family Management](../../stitch/family/family-management/screenshot.png). The invite form and status screen follow [Invite Family Member](../../stitch/family/invite-family-member/screenshot.png) and [Invitation Status & Management](../../stitch/family/invitation-status-management/screenshot.png). The application has a separate invitation queue with real status and expiry. Prototype totals and inbox-delivery claims are omitted.

The join screen uses the membership portion of [Accept Invitation & Consent](../../stitch/family/accept-invitation-consent/screenshot.png). The Parent manages access after joining. [Parent Access Management](../../stitch/family/parent-access-management/screenshot.png) informs the cards and scope lists. The implementation uses the supported request, grant, edit, revoke, and history operations. The Admin request form and the family and role selectors adapt those same patterns. Desktop uses the existing sidebar at 1024px and above.

| Screen         | 390px                                                               | 1440px                      |
| -------------- | ------------------------------------------------------------------- | --------------------------- |
| Family members | [Mobile](family-390.png)                                            | [Desktop](family-1440.png)  |
| Parent consent | [Mobile](consent-390.png) · [Grant details](consent-grants-390.png) | [Desktop](consent-1440.png) |

## Acceptance evidence

- **PASS — Connected browser.** Headless Chrome used separate browser contexts for Admin, Parent, and Caregiver accounts against the actual NestJS API, Vite proxy, migrated `carecircle_test`, and an in-memory email override. The Admin created and switched between two families. Parent and Caregiver each signed in, previewed and accepted their invitation, and received their roles. The Parent profile activated through membership.
- **PASS — Consent and isolation.** The Admin requested VIEW and MANAGE. The Parent approved VIEW alone. The Admin could read the Parent details, the unapproved Caregiver could not, and the Admin lost the detail view after the Parent revoked access and the Admin tab was activated. Automated coverage checks that the denied response replaces cached private detail. The Admin updated a Caregiver membership to include both roles, the Caregiver switched roles, and member removal blocked re-entry. The sole Admin could not leave. A fresh account in the signed-out browser context had no access to the prior account’s families.
- **PASS — Responsive and keyboard checks.** Family and consent screens had no horizontal overflow at 360, 390, 768, 1024, or 1440 CSS pixels. Visible buttons and native text/select controls met a 44px minimum in these checks. Confirmation set initial focus on Cancel. Escape closed the dialog and restored trigger focus. Screenshots use synthetic data and omit credentials. A comprehensive assistive-technology review remains unverified.
- **PASS — Environment isolation.** The WEB cookie was HttpOnly and SameSite=Lax. CSRF-protected writes succeeded through the proxy. The production preview rejected the development showcase route. Both databases retained 11 matching migration checksums and 28 application tables. Before and after snapshots matched, including the removal of the synthetic test fixtures.
- **NOT VERIFIED — External email delivery.** The browser exercised mock delivery only. The current email contains a personal token for pasting. Link handoff was tested with a fragment and carries the token in memory across sign-in.

The browser test did not use real caregiver information, email delivery, or push services. Test invitation tokens and OTPs remained in memory.
