# INFINITY SHEETS production readiness gates

## Implemented in this branch
- PostgreSQL account, verified-email, Google identity, opaque session, subscription, invoice, webhook idempotency, encrypted-object, consent and audit schemas.
- Email OTP and Google OAuth server routes with server-side verification.
- HttpOnly session cookie, CSRF, origin checks, security headers and rate limits.
- Server-derived Free / ULTRA / ULTRA PLUS entitlements.
- Flutterwave checkout and independently verified, idempotent webhook activation behind disabled-by-default configuration.
- Manual USDT invoice and transaction-submission flow, restricted reviewer queue, approval/rejection decisions, duplicate-hash protection, audit trail and atomic subscription activation.
- USDT review API records explicit operator attestations; it does not independently query blockchain RPCs.
- Encrypted-envelope storage API; client-side scrypt/XChaCha20-Poly1305 vault module and explicit non-destructive legacy-export encryption helper.
- Advertising slot disabled until written provider approval is recorded.

## Owner-approved commercial configuration
- Free: USD 0.
- ULTRA: USD 5 per month.
- ULTRA PLUS: USD 10 per month.
- Flutterwave is designated for card and bank-transfer payments.
- Trust Wallet is designated for manual USDT collection. The customer-facing notice must say verification may take several minutes and access is activated only after manual on-chain verification.

## Not yet production-enabled
- Flutterwave merchant KYC, written SaaS/product approval, live credentials, webhook deployment and live settlement test are not evidenced.
- `USDT_NETWORKS_JSON` is intentionally empty. No USDT deposit route is live until each network's exact token/asset identifier, receiving address, wallet support and low-value test transfer are independently verified. Distinguish issuer-issued USDT from bridged or wrapped assets.
- USDT approval requires an authorised reviewer to independently inspect the correct chain explorer/RPC and attest to success, asset, destination, amount and finality. The API does not perform on-chain verification itself.
- No Google OAuth client or transactional email provider credentials have been provisioned.
- No production PostgreSQL deployment, backups, migrations runner, monitoring, alerting, secrets manager or hosting deployment has been performed.
- Ads provider approval has not been obtained. No provider SDK or third-party ad script is injected.
- Normal editor workbooks, documents and notes now support explicit opt-in encrypted cloud autosave and user-selected restore after vault unlock. Encryption occurs in the browser before upload; original local browser data is preserved. This is not real-time collaboration and does not yet provide cross-device concurrent-edit conflict resolution or automatic merge.
- Client-side key material must be held only in memory during use; do not place it in localStorage, IndexedDB, analytics, logs, or URLs. Review browser memory/persistence and XSS exposure before launch.
- Subscription renewals, provider refunds, chargebacks/disputes, cancellation self-service and reconciliation worker remain required before paid launch.
- Independent cryptographic review and a formal penetration test remain mandatory before production E2EE/security claims.

## Required validation
1. Apply SQL migrations to a disposable PostgreSQL instance and run integration tests for authentication, session revocation, CSRF, plan tampering, payment webhook spoofing, duplicate/delayed payments, amount/currency mismatches, encrypted-object ownership, and account isolation. Run frontend vault encryption, tamper-rejection, encrypted save/restore and API-failure tests.
2. Test manual USDT review against a real low-value test transfer only after the selected network and exact token contract are verified; check destination, amount, confirmations/finality and invoice before auditable operator approval.
3. Run frontend tests on current Chrome, Firefox, Safari and Edge, plus Android Chrome/Firefox and iOS Safari; test offline/PWA, storage quotas, private browsing, file import/export and keyboard/touch accessibility.
4. Inspect network traffic and database rows to prove no plaintext workspace content or raw data-encryption keys are transmitted or stored.
5. Exercise account recovery separately from vault recovery; authentication alone must never decrypt.
6. Conduct dependency/SCA, secret scanning, SAST, DAST, CSP/XSS and independent cryptographic review.
7. Deploy only after production secrets, email, OAuth, database, merchant/provider approvals, monitoring and rollback procedures are in place.
