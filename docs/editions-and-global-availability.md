# INFINITY SHEETS — Editions and Global Availability

## Commercial principle

INFINITY SHEETS is available as a useful Free workspace. ULTRA and ULTRA PLUS are optional upgrades for users whose work benefits from additional capability. We sell productivity and capacity, never privacy, ownership of existing files, or access to a user's own work.

Do not publish a price or accept payment for a feature until that feature is implemented, tested on supported devices, described accurately, and enforced by server-authoritative entitlements.

## Edition design

| Capability | Free | ULTRA | ULTRA PLUS |
|---|---|---|---|
| Core spreadsheet editing, sheets, formatting and core formulas | Included | Included | Included |
| CSV/XLSX import and export | Included | Included | Included |
| Documents, rich-text notes and basic file workspace | Included | Included | Included |
| Local/offline workspace | Included | Included | Included |
| Advanced statistical formula pack | Not included | Planned for first paid tier | Included |
| Live worksheet statistics and summaries | Not included | Planned for first paid tier | Included |
| Advanced workbook analysis, cross-sheet insights and richer visual reporting | Not included | Not included | Planned |
| Expanded reusable document templates and production workflows | Not included | Selected premium templates planned | Expanded library planned |
| Larger published workspace limits | Standard published limits | Higher limits planned | Highest published limits planned |
| Encrypted cloud sync across devices | Not included until E2EE service exists | Not included until E2EE service exists | Planned after E2EE implementation and review |
| Secure sharing and collaboration | Not included until key-sharing design is ready | Not included until key-sharing design is ready | Planned after key-sharing design and backend enforcement |
| Priority support | Standard support policy | Enhanced support target | Priority support target |

### Important feature-status note

The current premium branch implements ten additional statistical functions and live worksheet analysis behind an ULTRA PLUS entitlement. The proposed three-edition commercial structure places these capabilities in ULTRA as the first paid tier, with ULTRA PLUS receiving them as part of its higher tier.

Before subscriptions launch, update the entitlement model, UI labels, formula gates and tests so that the released product matches this table. Until that migration is complete, the existing branch implementation must continue to be described as ULTRA PLUS-gated. Do not imply that ULTRA is already available.

Advanced insights, premium document workflows, larger limits, cloud sync, sharing and collaboration are roadmap items. They must remain labelled planned until implemented and tested. Publish exact storage, workbook, file-size, device and support limits before charging.

## Why upgrade?

- **Free:** A dependable office workspace for everyday spreadsheets, documents, notes and local files.
- **ULTRA:** For individuals and professionals who need deeper spreadsheet calculations and instant worksheet summaries.
- **ULTRA PLUS:** For heavier workflows that benefit from advanced analysis, richer production tools, larger capacity and—when released—secure connected workspaces and collaboration.

The upgrade decision should be easy to understand: users pay because the additional tools save time, expand what they can accomplish or support more demanding work. Never degrade Free to manufacture pressure to subscribe.

## Worldwide and cross-device availability

The product target is worldwide access through a responsive, browser-based Progressive Web App. Users should be able to work from supported modern browsers on phones, tablets and computers, independent of device brand or operating system.

- Prioritise responsive touch and keyboard interfaces for mobile, tablet and desktop.
- Support installation as a PWA where the browser and operating system provide that capability.
- Keep core local editing usable offline after the app has been loaded and cached, subject to browser storage and platform limits.
- Test supported browser/OS combinations and publish a compatibility list; do not promise literally every device or obsolete browser.
- Design for internationalisation: locale-aware dates, numbers, currencies, time zones, accessible language expansion and translated UI as supported.
- Design payment flows for multiple countries and currencies, with clear taxes, conversion fees, renewal terms and cancellation rules.
- State that access may be limited by applicable law, sanctions, local network availability, browser support or payment-provider coverage. Do not promise unrestricted availability in every jurisdiction.

### Current limitations

The app is currently a browser-based PWA with local browser storage. Local data is not automatically available on another device. Encrypted cloud sync and cross-device account storage are planned, not live. Offline availability depends on the app having been loaded/cached and on the browser retaining its local storage.

## Privacy applies to every edition

End-to-end encryption, user-controlled keys and recovery, and transparent privacy controls are product-wide requirements for Free, ULTRA and ULTRA PLUS. A subscription must never be required to keep private files private. Email verification authenticates account access; it does not decrypt workspace content.

## Launch gate

Before taking subscription payments:

1. Implement and test the exact tier entitlements on the server; the client display alone is not an access-control boundary.
2. Complete the ULTRA/ULTRA PLUS entitlement migration and add tests for every tier.
3. Verify each paid feature on supported mobile and desktop browsers.
4. Publish exact limits, prices, billing currency, taxes/fees, renewal, cancellation, refund and support terms.
5. Ensure cancellation or expiry never deletes a user's local files or blocks reasonable access to their own data.
6. Do not sell roadmap features as if they are available.
