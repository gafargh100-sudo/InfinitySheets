# ULTRA PLUS subscription and entitlement contract

## Product boundary

The existing spreadsheet, document, notes and basic file-management experience is the Free edition. New subscriber features must not silently reduce or disable those Free capabilities.

ULTRA PLUS is an additional subscription entitlement. The browser must never grant it from a local setting, query parameter, receipt image, email address, or client-side storage value.

## Session response

`GET /api/auth/session` must return a response in this shape after validating the server-managed session:

```json
{
  "authenticated": true,
  "user": { "email": "person@example.com" },
  "plan": "ultra_plus",
  "subscription": { "status": "active" },
  "entitlements": { "ultra_plus": true }
}
```

For a Free account, return `"plan": "free"`, `"subscription": null`, and `"ultra_plus": false`. For expired, cancelled, pending, or otherwise unverified subscriptions, the entitlement must be false. Only an authenticated account with an active subscription and a server-issued true entitlement unlocks premium functionality.

The frontend deliberately fails closed if the endpoint is unavailable or the response is incomplete. The client-side formula option is a UI execution gate, not a security boundary for server-held data or services. Any future API that performs premium work must independently check the authenticated account's entitlement.

## Initial premium feature set

### Available in this frontend increment
- ULTRA PLUS workspace and subscription status display.
- Statistical formula pack: `COUNT`, `SUMSQ`, `STDEV`, `STDEVP`, `VAR`, `VARP`, `LARGE`, `SMALL`, `GEOMEAN`, and `HARMEAN`.
- Formula engine returns `#PREMIUM!` for these functions without a verified ULTRA PLUS entitlement.
- Live worksheet analysis: numeric-cell count, sum, average, median, minimum, maximum and population standard deviation for the active sheet.

### Further premium work
- Further advanced data analysis and workbook insights beyond the initial live statistical summary.
- Expanded document production and export workflows.
- Enhanced file workspace capabilities.
- Account-backed cloud storage and cross-device sync.
- Controlled workspace sharing and collaboration.

Do not label roadmap items as available until their implementation and server-side entitlement checks are complete.

## Subscription lifecycle and payment verification

- Subscription records are owned by the backend and linked to an authenticated account.
- The backend records plan, status, start/end dates, renewal/cancellation state, payment method, transaction/reference, and audit history.
- Intended payment channels include cryptocurrency, bank transfer and INFINITY-issued gift cards. A channel is not live until its verification and reconciliation process is implemented.
- A user-uploaded receipt or transaction screenshot is not proof of payment. Bank transfers and crypto transactions must be independently verified; gift cards must be validated against the server-side issuance and redemption ledger.
- Never activate an entitlement from a browser callback or client-submitted `paid: true` value.
- When a subscription expires or is cancelled, ULTRA PLUS entitlement is revoked and the account retains the Free edition and its Free-level work.
- Grace periods for mandatory application updates are a separate policy from subscription status. The update policy may allow seven days by default, then lock editing until a supported update is verified while preserving read and export access.

## Security requirements

- Session cookies: HttpOnly, Secure, SameSite with CSRF protection for state-changing requests.
- Rate-limit authentication, gift-card redemption and payment verification workflows.
- Audit entitlement grants, revocations, manual payment reviews and administrative changes.
- Never expose payment secrets, OAuth client secrets, or privileged API keys in the Vite client bundle.
- Treat the frontend as an untrusted client. Premium API routes must verify entitlement on every request.
