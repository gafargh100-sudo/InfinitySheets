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
Build from the repository root with `docker build -f backend/Dockerfile -t infinity-sheets-api backend`. Supply secrets through the hosting platform's secret manager; never bake them into the image. Apply the migration once using a controlled release job, then deploy behind an HTTPS reverse proxy. Configure health checks, database backups, monitoring and rollback before accepting users.

Host frontend and API on the same registrable site (for example, app.example.com and api.example.com), or reverse-proxy the API under the frontend site. Do not rely on third-party cookies from GitHub Pages for production authentication.
