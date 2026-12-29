# INFINITY SHEETS API

Node 22+ / PostgreSQL 15+. Apply the migrations with `npm run migrate` before starting.

## Local run
1. Copy `.env.example` to `.env`; configure PostgreSQL, APP_ORIGIN, OTP_SECRET and a mail transport.
2. Install dependencies with `npm install` from this directory.
3. Apply both ordered migrations with `npm run migrate`.
4. Start with `npm start`; health check is `GET /api/health`.

Production requires HTTPS at the reverse proxy, a managed PostgreSQL service with TLS, strong unique secrets, a configured transactional email provider, exact APP_ORIGIN, secure cookie support and operational backups. Do not expose database credentials or provider secrets to the Vite frontend.

## Authentication
Email codes are one-use, ten-minute, HMAC-hashed, attempt-limited and rate-limited. Google OAuth uses state, nonce, server-side code exchange and Google JWKS ID-token validation. Sessions are opaque random tokens stored only as hashes in PostgreSQL and sent in HttpOnly Secure cookies. Mutating authenticated routes require the CSRF header.

## Editions
The approved prices are Free USD 0, ULTRA USD 5/month and ULTRA PLUS USD 10/month. The server is authoritative: subscription state, not a browser flag, determines entitlements. Paid checkout must display the monthly renewal terms before payment.

## Payments
- Flutterwave is the card and bank-transfer provider. Checkout remains unavailable until merchant KYC, SaaS acceptance, production credentials, webhook deployment and low-value live reconciliation are complete. Its webhook signature is checked and the transaction is independently verified against Flutterwave's API, invoice reference, amount and currency before an idempotent entitlement activation.
- Trust Wallet is a separate manual USDT payment method. Configure the exact supported network, USDT token contract and public receiving address only after confirming the wallet can receive that token on that network. The customer must be shown the network, token, exact amount, unique invoice reference and a clear notice that manual verification may take several minutes. A submitted transaction hash or screenshot is not proof. Staff must independently verify the transaction on the correct chain, including token contract, destination, amount, confirmations/finality and invoice association, then record an auditable manual approval before activation. Never expose wallet seed phrases or private keys; never request them from a customer.
- Do not activate entitlements based solely on client claims, screenshots or transaction hashes. Keep each rail disabled until its operational controls and reconciliation process are tested.


### Manual USDT operations
- Customer: call `GET /api/billing/usdt/networks`, create an invoice with `POST /api/billing/usdt/invoices` (plan + network ID), then submit the transaction hash to `POST /api/billing/usdt/invoices/:invoiceId/submit`. The invoice response contains the exact network, asset identifier, amount and receiving address. A submission does not activate a plan.
- Operator: set `USDT_REVIEWER_EMAILS` to a comma-separated allowlist of verified account emails and `USDT_NETWORKS_JSON` to a deployment-secret JSON array. Keep it empty until each network's asset identifier, receiving address and test transfer are confirmed. Do not commit real addresses to this repository.
- Review queue: `GET /api/admin/usdt/reviews`. Approve or reject with `POST /api/admin/usdt/reviews/:invoiceId/decision`, authenticated with CSRF. Approval requires explicit successful-chain, network, asset, destination, exact amount, and confirmation-count attestations plus reviewer notes. The API enforces the configured confirmation threshold, rejects duplicate transaction hashes per network, records reviewer/time/notes and activates the monthly subscription in one database transaction.
- The review API records an operator attestation; it does not independently query blockchain RPCs. The reviewer must inspect the correct chain explorer/RPC and independently verify transaction success, token/asset identifier, destination, exact received amount and finality before approving. Treat the submitted hash as an untrusted locator only.
- Network entries require `id`, `label`, `address`, `asset_id`, `confirmations`, `explorer_tx_url` (with `{tx}`) and `enabled: true`. The public example intentionally sets `USDT_NETWORKS_JSON=[]`. Never enable a chain until its exact asset identifier is validated. Tether's issuer list does not currently show native USD₮ contracts for every EVM network users may call "USDT"; distinguish issuer-issued tokens from bridged/wrapped assets.

## E2EE storage
The workspace API accepts only versioned encrypted envelopes; it has no plaintext document endpoint and stores no unwrapped key. Never upload legacy plaintext as a fallback.

## Advertising
The session-start ad slot is disabled unless written provider approval is recorded in deployment configuration. The endpoint does not accept workspace data. Integrate a provider SDK only after approval, consent review and privacy testing; do not inject third-party ad scripts into decrypted editor contexts.

## Container deployment
Build from the repository root with `docker build -f backend/Dockerfile -t infinity-sheets .`. The multi-stage image builds the Vite frontend and serves it from the API process, keeping the app and authentication cookies on one origin. Supply secrets through the hosting platform's secret manager; never bake them into the image. Apply migrations as a pre-deploy command. Configure health checks, database backups, monitoring and rollback before accepting users.

## Railway deployment (single origin)
1. Create a Railway project and add a PostgreSQL service. Keep its database private; do not enable public TCP access for the application.
2. Add a service from this GitHub repository. Keep the repository root as the build context and set the Dockerfile path to `backend/Dockerfile`. Do not set the service root directory to `/backend`, because the image also builds the frontend from the repository root.
3. Set the service pre-deploy command to `node src/migrate.mjs`. The Docker image's default command starts the API after the migrations succeed. Set the health-check path to `/api/health`.
4. Configure these variables in Railway's service settings:
   - `NODE_ENV=production`
   - `APP_ORIGIN=https://<the-service-public-hostname>` (exact origin, no trailing slash)
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}` (use the actual PostgreSQL service name in the reference)
   - `PGSSL=require` for Railway's TLS-enabled PostgreSQL service
   - `SESSION_SECRET` and `OTP_SECRET`: two different, randomly generated secrets, each at least 32 characters
   - `MAIL_FROM`: a sender address verified by the email provider
   - `RESEND_API_KEY`: Resend API key; this uses HTTPS rather than SMTP
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI=https://<the-service-public-hostname>/api/auth/google/callback` after Google OAuth is configured
5. Generate a Railway public HTTPS domain for the application service. Use that exact URL for `APP_ORIGIN` and the Google OAuth redirect URI. The app and API are served together, so the frontend needs no `VITE_API_BASE_URL` override and the installable app can use the Railway hostname without a purchased application domain.
6. Configure a verified email sender domain in Resend before allowing email verification for customers. Resend's test sender is only suitable for limited testing. Do not claim customer email verification works until a real inbox delivery and one-time-code login have passed.
7. Enable scheduled PostgreSQL backups and verify a restore before storing customer data. Keep billing and USDT rails disabled until their separate production checks are complete.

Railway's default PostgreSQL service supports TLS; use `PGSSL=require` for encryption. For certificate and hostname validation, set `PGSSL=verify-full` and supply the database service CA in `PGSSL_CA`. Never set `PGSSL=disable` in production.

Google OAuth credentials, Resend sender verification, Railway project access and secret values must be supplied/configured by the account owner. Never paste secrets into chat or commit them to GitHub.
