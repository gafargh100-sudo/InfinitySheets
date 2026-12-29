# INFINITY SHEETS authentication API contract

The registration UI is a client for a separate trusted API. It does not create accounts locally and does not treat a browser-only flag as proof of identity.

Set `VITE_API_BASE_URL` to the HTTPS origin of the deployed API before enabling account registration for production users.

## Email verification

### POST /api/auth/email/send-code

Request JSON:

```json
{ "email": "person@example.com" }
```

Return a generic success response whether or not the address already has an account, to reduce account enumeration:

```json
{ "message": "If this address can receive a code, we have sent one." }
```

The server should generate a cryptographically random six-digit code, store only a secure hash, expire it after a short period (recommended 10 minutes), enforce resend and attempt limits, and deliver it through a configured transactional email provider.

### POST /api/auth/email/verify-code

Request JSON:

```json
{ "email": "person@example.com", "code": "123456" }
```

On success, verify the code once, create or retrieve the account, and set a server-managed session cookie. Response:

```json
{ "verified": true }
```

Use an HttpOnly, Secure, SameSite cookie with appropriate CSRF protection. Never return or store a long-lived session secret in localStorage.

## Google sign-in

### GET /api/auth/google

Start the Google OAuth 2.0 authorization-code flow. The backend must validate state and nonce, exchange the authorization code server-side, verify the ID token (issuer, audience, signature, expiry), safely link identities, then establish the same server-managed session and redirect to the configured application URL.

Google client secrets must remain on the server. Do not place them in Vite variables prefixed with `VITE_`.

## Session and account lifecycle

A follow-up implementation should add:

- `GET /api/auth/session` to return the authenticated user's safe profile and current entitlements.
- `POST /api/auth/logout` to revoke the session.
- Account linking rules that prevent email/Google identity collisions.
- Server-side rate limits, audit events, abuse monitoring and session revocation.

## Deployment status

The current GitHub Pages frontend has no authentication backend configured. Without `VITE_API_BASE_URL`, the UI intentionally reports that account services are not connected and does not claim to send a code or authenticate anyone. Google OAuth and email delivery become live only after the API and provider credentials are deployed and tested.


## Newsletter consent endpoint

`POST /api/marketing/newsletter/subscribe` is separate from authentication and subscription purchase. Require an authenticated session with a verified email and an explicit consent value. Record consent time, source, policy version and status. Support a signed, single-use unsubscribe token or authenticated preference-centre action. Do not infer consent from account creation or ULTRA PLUS payment. A newsletter failure must never block account creation.

## Mail event integration

The backend emits idempotent events for account creation, verification, subscription activation after verified payment, renewal, cancellation and expiry. A mail worker consumes those events and sends the appropriate transactional template. Newsletter campaigns use a separate consent-filtered audience. Never include private workspace data or encryption material in any email.
