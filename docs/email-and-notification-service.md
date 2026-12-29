# INFINITY SHEETS email and notification service

## Purpose

Use a server-side mail service for essential account messages and separately consented programme newsletters. Never send mail directly from the browser with a provider secret.

## Message categories

### 1. Essential account messages
Triggered by verified server-side events:
- Welcome message after a new account is successfully created.
- Email verification code when requested.
- Security notice for important account events, such as a new sign-in or credential/security change, where supported.
- Account recovery instructions that do not expose encryption keys.

These are service messages, not marketing consent. Keep them limited to account operation and security.

### 2. Subscription messages
Triggered only by authoritative subscription/payment events:
- Subscription activated after payment has been independently verified.
- Payment confirmation/receipt with plan, amount, currency, transaction reference and billing period where available.
- Renewal reminder before the end of a paid period, where applicable.
- Subscription cancellation, failed renewal, expiry or entitlement change.
- Gift-card redemption confirmation.

Never send a “subscription active” email merely because a user uploaded a receipt or returned from a payment page. The payment verification service must emit the activation event.

### 3. INFINITY programme newsletter
- Optional, separate, explicit opt-in.
- The signup checkbox is unchecked by default and is not required to create an account or subscribe to ULTRA PLUS.
- Store consent timestamp, source, policy/version and current subscription status.
- Use confirmed opt-in where practical.
- Every newsletter includes a working unsubscribe link and a preference centre.
- Unsubscribe immediately suppresses future marketing sends. It does not disable essential security or billing messages.
- Never add users from imported contacts or account creation without consent.

## Signup integration

The registration screen has an optional newsletter checkbox. If selected, after account verification it calls:

`POST /api/marketing/newsletter/subscribe`

Example request:
```json
{
  "email": "person@example.com",
  "consent": "true",
  "source": "account_registration"
}
```

The API must validate the authenticated session and email ownership, record consent, and return a non-sensitive status. If newsletter signup fails, account creation must still succeed. Users can manage consent later in account settings.

## Suggested backend events and templates

| Event | Recipient | Template |
|---|---|---|
| account.created | Account email | Welcome to INFINITY SHEETS |
| auth.code_requested | Account email | Your verification code |
| subscription.activated | Account email | ULTRA PLUS is active |
| payment.verified | Account email | Payment confirmation |
| subscription.renewal_due | Account email | Renewal reminder |
| subscription.cancelled | Account email | Subscription cancelled |
| subscription.expired | Account email | ULTRA PLUS access ended |
| newsletter.confirmed | Opted-in email | Confirm your programme subscription |
| newsletter.campaign | Opted-in audience | Programme update |

## Security, privacy and deliverability

- Use an authenticated server-side email provider integration; keep credentials in backend secrets, never Vite environment variables prefixed with `VITE_`.
- Verify sending domain with SPF, DKIM and DMARC; use a dedicated transactional sender and a separate marketing stream/audience.
- Queue sends, retry transient failures with limits, deduplicate event IDs and record delivery/bounce/complaint status.
- Rate-limit verification messages and protect against email enumeration.
- Keep templates minimal. Never include spreadsheet cells, document contents, notes, filenames, encryption keys, recovery phrases, or private workspace links with bearer access.
- Email providers can see recipient addresses and message contents. Therefore emails must contain only necessary account/billing information and generic notifications; never private workspace content.
- Restrict staff access to mail logs and retain only what is necessary.
- Provide notification preferences and comply with applicable anti-spam and data-protection requirements.

## Example welcome email

Subject: Welcome to INFINITY SHEETS

Your INFINITY SHEETS account is ready.

You can start using the Free workspace immediately. Your spreadsheets, documents, notes and files remain under your control.

ULTRA PLUS is optional and adds advanced productivity capabilities when you choose to subscribe.

Open INFINITY SHEETS to continue.

## Example subscription email

Subject: Your ULTRA PLUS subscription is active

Your ULTRA PLUS subscription has been activated after payment verification.

Plan: ULTRA PLUS
Status: Active
Subscription reference: [reference]
Billing period: [period]

Your premium entitlements are now available. Your Free workspace remains part of your account.

## Newsletter positioning

The newsletter should provide real value: practical spreadsheet and document tutorials, useful templates, product release notes, productivity workflows and programme announcements. Do not use false urgency, misleading savings claims or repeated upgrade pressure.
