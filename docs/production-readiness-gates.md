# INFINITY SHEETS production readiness gates

## Implemented in this branch
- PostgreSQL account, verified-email, Google identity, opaque session, subscription, invoice, webhook idempotency, encrypted-object, consent and audit schemas.
- Email OTP and Google OAuth server routes with server-side verification.
- HttpOnly session cookie, double-submit CSRF, origin checks, security headers and rate limits.
- Server-derived Free / ULTRA / ULTRA PLUS entitlements.
- Flutterwave checkout and independently verified, idempotent webhook activation behind disabled-by-default configuration.
- Encrypted-envelope storage endpoint; client-side Argon2id/XChaCha20-Poly1305 vault module and explicit non-destructive legacy-export encryption helper.
- Advertising slot disabled until approval configuration is explicitly enabled.

## Not yet production-enabled
- Billing interval is unconfirmed; paid checkout remains disabled until the product owner chooses monthly or annual and the displayed price/renewal terms are updated accordingly.
- No Flutterwave merchant KYC, written SaaS/product approval, live credentials, webhook endpoint deployment or live settlement test has been evidenced.
- No Google OAuth client or transactional email provider credentials have been provisioned.
- No production PostgreSQL deployment, backups, migrations runner, monitoring, alerting, secrets manager or hosting deployment has been performed.
- Ads provider approval has not been obtained. No provider SDK or third-party ad script is injected. The API only exposes a disabled-by-default placement descriptor.
- Existing local browser workspace is not yet wired into the new vault flow or cloud sync. Migration must be explicitly user initiated, encrypted locally, verified by decrypting locally, backed up, and must preserve the original plaintext copy until the user explicitly confirms deletion.
- Client-side key material must be held only in memory during use; do not place it in localStorage, IndexedDB, analytics, logs, or URLs. Review browser memory/persistence and XSS exposure before launch.
- Subscription renewals, provider refunds, chargebacks/disputes, cancellation self-service and reconciliation worker remain required before paid launch.
- Independent cryptographic review and a formal penetration test remain mandatory before production E2EE/security claims.

## Required validation
1. Apply the SQL migration to a disposable PostgreSQL instance and run integration tests for OTP replay/expiry/attempt lockout, OAuth state/nonce, session revocation, CSRF, plan tampering, webhook spoofing, duplicate/delayed payments and amount/currency mismatches.
2. Run frontend tests on current Chrome, Firefox, Safari and Edge, plus Android Chrome/Firefox and iOS Safari; test offline/PWA, storage quotas, private browsing, file import/export and keyboard/touch accessibility.
3. Inspect network traffic and database rows to prove no plaintext workspace content or raw DEKs are transmitted/stored.
4. Exercise password reset/account recovery separately from vault recovery; account authentication alone must never decrypt.
5. Conduct dependency/SCA, secret scanning, SAST, DAST, CSP/XSS and independent cryptographic review.
6. Deploy only after production secrets, email, OAuth, database, merchant approval, interval confirmation, monitoring and rollback procedures are in place.
