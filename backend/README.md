# INFINITY SHEETS API

Node 22+ / PostgreSQL 15+. Apply `migrations/001_initial.sql` before starting.

## Local run
1. Copy `.env.example` to `.env`; configure PostgreSQL, APP_ORIGIN, OTP_SECRET and a mail transport.
2. Install dependencies with `npm install` from this directory.
3. Apply the migration using your database migration runner or `psql "$DATABASE_URL" -f migrations/001_initial.sql`.
4. Start with `npm start`; health check is `GET /api/health`.

Production requires HTTPS at the reverse proxy, a managed PostgreSQL service with TLS, strong unique secrets, a configured transactional email provider, exact APP_ORIGIN, secure cookie support and operational backups. Do not expose database credentials or provider secrets to the Vite frontend.

## Authentication
Email codes are one-use, ten-minute, HMAC-hashed, attempt-limited and rate-limited. Google OAuth uses state, nonce, server-side code exchange and Google JWKS ID-token validation. Sessions are opaque random tokens stored only as hashes in PostgreSQL and sent in HttpOnly Secure cookies. Mutating authenticated routes require the double-submit CSRF header.

## Editions
The server is authoritative: Free, ULTRA and ULTRA PLUS. Current approved price points are USD 0 / 5 / 10. The billing interval is intentionally unset and paid checkout refuses to run until the owner confirms it. Subscription state, not a browser flag, determines entitlements.

## Payments
Flutterwave checkout is implemented behind configuration. Webhook signature is checked, then the transaction is independently verified against Flutterwave's API and matched to invoice reference, amount and currency before an idempotent subscription activation. Do not enable production payments until merchant KYC, SaaS approval, webhook URL and low-value live reconciliation are complete. Refunds, disputes and settlement reconciliation still require provider-specific operational handling before launch.

## E2EE storage
The workspace API accepts only versioned encrypted envelopes; it has no plaintext document endpoint and stores no unwrapped key. Client-side encryption and migration are a separate frontend library. Never upload legacy plaintext as a fallback.

## Advertising
The session-start ad slot is disabled unless written provider approval is recorded in deployment configuration. The endpoint does not accept workspace data and only returns a placement descriptor. A provider SDK should be integrated only after publisher approval, consent review and testing; no third-party ad script is injected into decrypted editor contexts.

## Container deployment
Build from the repository root with `docker build -f backend/Dockerfile -t infinity-sheets-api backend`. Supply the required environment variables through the hosting platform's secret manager; never bake them into the image. Apply the database migration once using a controlled release job: `docker run --rm --env-file backend/.env infinity-sheets-api node src/migrate.mjs`. Then deploy the API container behind an HTTPS reverse proxy and set APP_ORIGIN to the exact frontend origin. Configure health checks against `/api/health`, database backups, monitoring, and rollback before accepting users.

Production browser sessions use secure cross-origin cookies and CORS credentials. Host the frontend and API on the same registrable site (for example, app.example.com and api.example.com), or reverse-proxy the API under the frontend site. Do not rely on third-party cookies from a GitHub Pages origin for production authentication; browser privacy controls may block them.
