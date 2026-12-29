# INFINITY SHEETS — Subscription Pricing and Payment Architecture

## Approved price points

| Edition | Price |
|---|---:|
| Free | USD 0 |
| ULTRA | USD 5 |
| ULTRA PLUS | USD 10 |

The amounts above are approved product prices. The billing interval must be explicitly confirmed and displayed before checkout is enabled. Do not silently assume monthly or annual billing. The checkout must disclose the amount, interval, renewal behaviour, applicable taxes, currency conversion, provider fees (where passed to the customer), cancellation, refunds and support contact.

ULTRA and ULTRA PLUS are ad-free while the relevant entitlement is active. A payment does not unlock features until the server verifies it and records the entitlement. A screenshot or customer-submitted transaction reference alone is not proof of payment.

## Payment rails and provider strategy

Use a provider abstraction so the application can add and replace payment providers without changing entitlement logic. Store provider transaction IDs, invoice IDs, amount, currency, payment status, timestamps and a minimal audit trail. Never store card numbers or security codes.

### 1. Primary collection provider: Flutterwave (subject to merchant approval)

Flutterwave is the recommended first integration for the Nigerian operating business because its published Nigeria offering supports local bank transfers and international card payments. Its current published Nigerian pricing lists 2% for local transactions and 4.8% for international card transactions; verify the live merchant quote, taxes, settlement currency and any negotiated fees before launch.

The Flutterwave help centre states that its pay-with-bank-transfer collection method is available to merchants in Nigeria, Ghana, Egypt and Kenya. It is not a universal local-bank-transfer rail for every country.

Flutterwave's current stablecoin documentation describes receiving USDT into a merchant stablecoin wallet. The published receiving support includes USDT on Polygon; receiving networks must be checked using the live Stablecoin Capabilities API after merchant KYC. Do not assume that a network supported for sending is also supported for receiving. Enable USDT only after the account is approved and the live capabilities endpoint returns the relevant inbound currency, network and address.

Flutterwave's stablecoin wallet is not the same as a card checkout. Build a separate USDT payment intent and reconciliation path. The server must validate the exact token, network, destination wallet, amount, transaction hash, confirmation/finality status and invoice association before activating a subscription. Never rely on a screenshot or a client-side success message.

### 2. International bank-transfer collection: WorldFirst evaluation

Evaluate a WorldFirst World Account as a supplementary multi-currency receiving and treasury account for an eligible Nigerian business. WorldFirst's official documentation lists Nigeria among supported onboarding markets and describes local collection accounts in a range of currencies, plus global SWIFT collection for eligible account types. It also lists payouts to many countries and currencies.

This is not a promise of local bank transfer in every country, nor a replacement for a payment gateway. Account and currency availability depend on the business's registration country, account type, verification and WorldFirst's approval. Confirm the exact receiving account currencies, payer eligibility, permitted third-party customer receipts, SWIFT availability, fees, settlement and integration options directly with WorldFirst before publishing bank details.

For countries without a supported local collection rail, offer an international wire/SWIFT invoice only where the receiving account supports it. Display payer-specific bank instructions and a unique invoice/reference. Reconcile incoming funds against bank/provider records before granting an entitlement. Clearly disclose intermediary-bank charges and possible FX differences.

### 3. Apple Gift Cards

Do not offer Apple Gift Cards as a direct payment method on the current web/PWA checkout. Apple Account balance is intended for eligible Apple purchases, App Store purchases and subscriptions to apps distributed through the App Store; it is not a general merchant settlement method for an unrelated website subscription.

A future native iOS app could evaluate Apple's in-app purchase/subscription system, subject to App Store rules, regional availability, Apple's fees and review. That is a separate platform billing integration, not direct Apple Gift Card redemption by INFINITY SHEETS. Do not ask customers to send gift-card codes, photos or account credentials to staff. This creates fraud, chargeback, account-security and reconciliation risks.

## Checkout and entitlement lifecycle

1. The authenticated customer selects ULTRA or ULTRA PLUS.
2. The server creates a pending invoice/payment intent using the approved price and confirmed billing interval. The client cannot set its own amount or entitlement.
3. The customer selects an enabled payment rail. Unsupported rails or countries are not shown as available.
4. Provider redirects, callbacks and webhooks are treated as untrusted until their signatures and transaction details are verified server-side.
5. Verify invoice ID, provider account, expected amount, currency, payment status, duplicate event/idempotency key and, for USDT, token contract, chain, destination, amount and transaction finality.
6. Record the payment and issue the matching server-side entitlement only after successful verification.
7. Send a receipt/activation email without including workbook content, formulas, notes, encryption keys or recovery material.
8. Support renewal, failed renewal, grace period, cancellation, refund, chargeback/dispute and expiry. Revoke paid entitlements when required by the verified subscription state, but never delete or encrypt-lock a user's existing files.
9. Reconcile provider settlement reports and bank statements against the internal ledger on a scheduled basis. Keep an auditable record of manual review and adjustments.

## Required payment data model

- Customer/account ID
- Internal invoice ID and immutable order reference
- Edition (ultra or ultra_plus)
- Approved price and billing interval
- Currency and tax/fee breakdown
- Provider and provider transaction/payment-intent ID
- Payment rail and country
- Payment state (pending, processing, paid, failed, expired, refunded, disputed)
- Created, verified, settled, renewal and expiry timestamps
- Idempotency key and webhook verification result
- For USDT: chain/network, token contract, destination wallet, transaction hash, token amount and confirmation state
- Reconciliation and manual-review audit events

Do not store payment credentials, full card details, gift-card redemption codes, or unnecessary identity documents in the application database.

## Launch gates

- Confirm billing interval and tax treatment before enabling checkout.
- Complete Flutterwave business KYC and obtain written confirmation that software/SaaS subscriptions, local bank transfer, international cards and stablecoin receiving are enabled for this merchant account.
- Test successful, failed, duplicate, delayed, refunded and disputed payment events in sandbox and production with low-value transactions.
- Confirm Flutterwave's live inbound USDT network/address and webhook/notification verification procedure before displaying a deposit address.
- Complete WorldFirst onboarding and written confirmation of customer-payment collection rules before using it for subscription invoices.
- Implement server-side invoice creation, webhook signature verification, idempotency, entitlement ledger, cancellation/refund handling and reconciliation.
- Keep Apple Gift Cards disabled unless a compliant App Store in-app purchase product is later launched.
- Do not enable paid plans on the production UI until all relevant launch gates pass.
