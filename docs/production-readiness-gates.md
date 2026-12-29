# INFINITY SHEETS production readiness gates

## Implemented in this branch
- PostgreSQL account, verified-email, Google identity, opaque session, subscription, invoice, webhook idempotency, encrypted-object, consent and audit schemas.
- Email OTP and Google OAuth server routes with server-side verification.
- HttpOnly session cookie, CSRF, origin checks, security headers and rate limits.
- Server-derived Free / ULTRA / ULTRA PLUS entitlements.
- Flutterwave checkout and independently verified, idempotent webhook activation behind disabled-by-default configuration.
- Encrypted-envelope storage endpoint; client-side scrypt/XChaCha20-Poly1305 vault module and explicit non-destructive legacy-export encryption helper.
- Advertising slot disabled until written approval is recorded.

## Owner-approved commercial configuration
- Free: USD 0.
- ULTRA: USD 5 per month.
- ULTRA PLUS: USD 10 per month.
- Flutterwave is designated for card and bank-transfer payments.
- Trust Wallet is designated for manual USDT collection. The customer-facing notice must say verification may take several minutes and access is activated only after manual on-chain verification.

## Not yet production-enabled
- Flutterwave merchant KYC, written SaaS/product approval, live credentials, webhook deployment and live settlement test are not evidenced.
- Trust Wallet receiving address, exact USDT network/token contract, customer invoice/deposit flow, operator review console and audited approval workflow are not yet configured or implemented. Do not publish a wallet address or accept deposits until these are complete.
- No Google OAuth client or transactional email provider credentials have been provisioned.
- No production PostgreSQL deployment, backups, migrations runner, monitoring, alerting, secrets manager or hosting deployment has been performed.
- Ads provider approval has not been obtained. No provider SDK or third-party ad script is injected.
- Existing local browser workspace is not yet wired into the new vault flow or cloud sync. Migration must be explicitly user initiated, encrypted locally, verified by decrypting locally, backed up, and must preserve the original plaintext copy until the user explicitly confirms deletion.
- Client-side key material must be held only in memory during use; do not place it in localStorage, IndexedDB, analytics, logs, or URLs. Review browser memory/persistence and XSS exposure before launch.
- Subscription renewals, provider refunds, chargebacks/disputes, cancellation self-service and reconciliation worker remain required before paid launch.
- Independent cryptographic review and a formal penetration test remain mandatory before production E2EE/security claims.

## Required validation
1. Apply the SQL migration to a disposable PostgreSQL instance and run integration tests for OTP replay/expiry/attempt lockout, OAuth state/nonce, session revocation, CSRF, plan tampering, webhook spoofing, duplicate/delayed payments and amount/currency mismatches.
2. Test manual USDT review against a test transaction: verify the chain, token contract, destination, amount, confirmations/finality and invoice before auditable operator approval; test duplicate hashes and wrong-network submissions.
3. Run frontend tests on current Chrome, Firefox, Safari and Edge, plus Android Chrome/Firefox and iOS Safari; test offline/PWA, storage quotas, private browsing, file import/export and keyboard/touch accessibility.
4. Inspect network traffic and database rows to prove no plaintext workspace content or raw DEKs are transmitted/stored.
5. Exercise account recovery separately from vault recovery; authentication alone must never decrypt.
6. Conduct dependency/SCA, secret scanning, SAST, DAST, CSP/XSS and independent cryptographic review.
7. Deploy only after production secrets, email, OAuth, database, merchant/provider approvals, monitoring and rollback procedures are in place.
