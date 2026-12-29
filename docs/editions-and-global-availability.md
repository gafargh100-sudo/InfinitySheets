# INFINITY SHEETS — Editions, Advertising and Global Availability

## Commercial principle

INFINITY SHEETS is a worldwide, cross-device workspace with three editions: Free, ULTRA and ULTRA PLUS. Free is supported by advertising. Subscribers receive an ad-free experience. ULTRA and ULTRA PLUS must offer progressively stronger productivity value.

We sell useful capability and saved time, never privacy, ownership of existing files, or access to a user's own work.

Do not publish a price or accept payment for a feature until it is implemented, tested on supported devices, described accurately, and enforced by server-authoritative entitlements.

## Edition design

| Capability | Free | ULTRA | ULTRA PLUS |
|---|---|---|---|
| Core spreadsheets, documents, notes and basic file workspace | Included | Included | Included |
| CSV/XLSX import and export | Included | Included | Included |
| Browser-local and supported offline work | Included | Included | Included |
| Ads | One at the start of each new use session | None | None |
| Advanced statistical formulas and live worksheet analysis | Core set | Included | Included |
| Productivity tools and workflow shortcuts | Core | Expanded | Advanced |
| Mathematical assistance and formula explanations | Not included | Limited assistance planned | Advanced assistance planned |
| Complex task planning and completion assistance | Not included | Basic assistance planned | Strongest assistance planned |
| Advanced workbook analysis and cross-sheet insights | Not included | Selected tools | Expanded tools planned |
| Higher workspace limits | Standard | Higher, planned | Highest, planned |
| Encrypted cloud sync | Not available until E2EE service exists | Not available until E2EE service exists | Planned after E2EE implementation and review |
| Secure sharing and collaboration | Not available until key-sharing design is ready | Not available until key-sharing design is ready | Planned after key-sharing design and backend enforcement |

## Free advertising policy

Free remains a useful product. Ads are the funding model for users who do not subscribe.

- Present one ad before each new use session begins.
- An active session must not be interrupted by repeated ads. Do not require another ad before opening a different file, editing, calculating, navigating or saving.
- If the ad inventory is unavailable, the network is offline, or the ad provider fails, allow the user to continue. An ad outage must not lock a user's work.
- Clearly label ads and provide reporting controls for inappropriate ads.
- Do not use document text, spreadsheet values, formulas, notes, filenames, encryption keys or other private workspace content for ad selection or targeting.
- Ad SDKs must not receive private workspace data. Collect only the minimum permitted advertising and measurement data, with applicable consent and regional privacy controls.
- Never let an ad alter, upload, delete or access user files.
- ULTRA and ULTRA PLUS are completely ad-free while their subscriptions are active.

The ad gate must be implemented with a trusted ad provider and tested on mobile and desktop. Do not simulate ad views or credit revenue for an ad that was not actually served and recorded by the provider.

## ULTRA — stronger everyday productivity

ULTRA is for users who need substantially more than the Free workspace, without the highest level of assistance.

- Everything in Free, with no advertisements.
- Advanced statistical formulas and live worksheet analysis.
- Expanded productivity tools, shortcuts and workflow automation.
- Enhanced workbook analysis and higher published limits as implemented.
- Limited formula and task assistance may be introduced after implementation and testing.

## ULTRA PLUS — mathematics and complex-work acceleration

ULTRA PLUS is the highest-capability edition. It should help users solve mathematical problems, handle complex and difficult tasks, and finish work more swiftly.

- Everything in ULTRA, with no advertisements.
- Strong mathematical assistance to build, explain, verify and apply complex formulas and calculations.
- Advanced analysis for complicated workbooks and multi-step problems.
- Assistance that can break down demanding tasks, guide the user through them and help complete supported work inside the workspace.
- More powerful automation and advanced productivity workflows.
- Higher published limits and priority capabilities where explicitly defined.

ULTRA PLUS must be meaningfully more capable than ULTRA. AI and advanced-assistance features must be real, tested and transparently scoped. Never promise perfect answers, unlimited use or guaranteed task completion.

## Current implementation status

- The Free workspace is implemented.
- Ten additional statistical formulas and live worksheet analysis exist in the premium feature branch, currently gated as ULTRA PLUS. The proposed three-tier model assigns these to ULTRA; entitlement, formula-gating, UI and tests must be migrated before launch.
- AI mathematical assistance and complex-task completion are not implemented or live.
- Production advertising, subscription billing and verified payment entitlements are not implemented.
- Advanced automation, higher limits, encrypted cloud sync and collaboration remain roadmap items until implemented and tested.
- The current app uses browser-local storage. Workspace content does not automatically sync to other devices.

## Worldwide and cross-device availability

The product target is worldwide access through a responsive, browser-based Progressive Web App. Users should be able to work from supported modern browsers on phones, tablets and computers, independent of device brand or operating system.

- Prioritise responsive touch and keyboard interfaces for mobile, tablet and desktop.
- Support PWA installation where the browser and operating system allow it.
- Keep core local editing usable offline after the app has been loaded and cached, subject to browser storage and platform limits.
- Test supported browser/OS combinations and publish a compatibility list; do not promise literally every device or obsolete browser.
- Design for internationalisation: locale-aware dates, numbers, currencies, time zones, accessible language expansion and translated UI as supported.
- Design payment flows for multiple countries and currencies, with clear taxes, conversion fees, renewal terms and cancellation rules.
- Account for applicable law, sanctions, local network availability, browser support and payment-provider coverage. Do not promise unrestricted availability in every jurisdiction.

### Current limitations

The app is currently a browser-based PWA with local browser storage. Local data is not automatically available on another device. Encrypted cloud sync and cross-device account storage are planned, not live. Offline availability depends on the app having been loaded/cached and on the browser retaining its local storage.

## Privacy applies to every edition

End-to-end encryption, user-controlled keys and recovery, and transparent privacy controls are product-wide requirements for Free, ULTRA and ULTRA PLUS. A subscription must never be required to keep private files private. Email verification authenticates account access; it does not decrypt workspace content. Advertising must not inspect private workspace content.

## Launch gates

Before subscriptions or advertising are activated:

1. Implement and test server-authoritative entitlements for Free, ULTRA and ULTRA PLUS.
2. Migrate the existing formula pack from its current ULTRA PLUS gate to ULTRA and add tier-specific tests.
3. Implement an ad provider integration with session-level frequency control, reporting, consent and failure handling.
4. Ensure subscribers receive no ads and that ad outages never block access to Free work.
5. Verify each paid feature on supported mobile and desktop browsers.
6. Implement and test AI mathematical and complex-task assistance before advertising it.
7. Publish exact limits, prices, billing currencies, taxes/fees, renewal, cancellation, refund and support terms.
8. Ensure cancellation or expiry never deletes a user's local files or blocks reasonable access to their own data.
9. Do not sell roadmap features as if they are available.
