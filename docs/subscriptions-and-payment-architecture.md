# INFINITY SHEETS — Subscription Pricing and Payment Architecture

## Approved prices and billing interval

| Edition | Price |
|---|---:|
| Free | USD 0 |
| ULTRA | USD 5/month |
| ULTRA PLUS | USD 10/month |

The billing interval is monthly. Checkout must clearly disclose the plan, monthly amount, renewal date/behaviour, applicable taxes, currency conversion, provider fees where charged to the customer, cancellation, refund terms and support contact.

ULTRA and ULTRA PLUS are ad-free while the entitlement is active. Payment never unlocks an edition until the server has verified and recorded it. Screenshots and customer-submitted transaction hashes are not proof by themselves.

## Approved payment routing

### 1. Flutterwave — bank transfer and card

Flutterwave is the designated provider for bank-transfer and card collection. Keep both methods subject to merchant KYC, written approval for SaaS subscriptions, production credentials, webhook setup and successful low-value live reconciliation.

The server must create the invoice and amount. Verify webhook signature and independently retrieve the transaction from Flutterwave; match provider reference, invoice, exact amount and currency; reject duplicates; then activate the monthly subscription idempotently. Never accept a browser redirect or client-side success as proof.

### 2. Trust Wallet — manual USDT payment

Trust Wallet is the designated wallet for direct USDT payments. This is a manual-review rail, not an automated payment gateway.

Before enabling it, configure and verify all of the following:
- The exact USDT network the receiving wallet supports.
- The correct USDT token contract for that network.
- The public receiving address copied directly from Trust Wallet and independently checked.
- A unique invoice reference and exact amount for each payment.
- A documented operator procedure for checking the transaction on the relevant chain explorer.

The checkout must display the network and token prominently, the exact amount, receiving address, invoice reference and this notice: **“USDT payments are verified manually. Verification may take several minutes. Your subscription activates only after we confirm the transaction.”**

The customer may submit a transaction hash to help locate the transfer, but the hash is not proof. The operator must independently verify the correct chain, token contract, destination address, amount, successful transaction status and sufficient confirmations/finality, then record the reviewer, timestamp, invoice, transaction hash and evidence reference in an auditable ledger before activating the subscription.

Never request or store Trust Wallet seed phrases, recovery phrases, private keys, wallet passwords or signing access. Never put a private key in server configuration. A public receiving address is the only wallet address data needed by the customer-facing checkout.

Do not publish a receiving address or accept deposits until the owner has supplied and confirmed the public address and network, the token contract has been checked, and a test transfer has been reconciled. Wrong-network transfers may be unrecoverable.

## Checkout and entitlement lifecycle

1. The authenticated customer selects ULTRA or ULTRA PLUS.
2. The server creates an immutable pending invoice using the approved monthly price. The client cannot choose the amount or entitlement.
3. The customer selects Flutterwave card/bank transfer or manual Trust Wallet USDT, where enabled.
4. Treat redirects, callbacks, screenshots and submitted transaction hashes as untrusted.
5. Verify Flutterwave payments through signed webhooks and provider-side transaction lookup. Verify Trust Wallet USDT manually against the actual blockchain transaction and invoice.
6. Record the verified payment and reviewer/provider evidence; only then issue the matching server-side entitlement.
7. Send a receipt/activation email without workbook content, formulas, notes, encryption keys or recovery material.
8. Support renewal, failed renewal, grace period, cancellation, refund, dispute and expiry. Never delete or encrypt-lock existing user files when a subscription ends.
9. Reconcile provider settlement reports and bank records against the internal ledger. Keep auditable manual-review records.

## Required payment data

- Customer/account ID, invoice ID and immutable reference.
- Edition, approved monthly price, currency and tax/fee breakdown.
- Provider, payment rail, provider transaction ID or blockchain transaction hash.
- Payment state (pending, under_review, paid, failed, expired, refunded, disputed).
- For USDT: network, token contract, destination address, amount, transaction hash and confirmation/finality state.
- Created, submitted, reviewed, verified, settled, renewal and expiry timestamps.
- Reviewer identity and audit record for every manual approval or rejection.
- Idempotency key and webhook verification result for Flutterwave.

Do not store card details, wallet secrets, seed phrases, private keys or unnecessary identity documents.

## Launch gates

- Configure monthly subscription terms, tax treatment and renewal/cancellation disclosures.
- Complete Flutterwave KYC and written approval for SaaS subscriptions, bank transfer and card payments; configure credentials/webhooks and test low-value transactions.
- Confirm the Trust Wallet public receiving address and exact USDT network/token contract; run and reconcile a test transfer.
- Implement a restricted operator review workflow, dual-control or second-person review for exceptional/high-value cases, immutable audit events and duplicate-transaction rejection.
- Test successful, failed, delayed, duplicate, wrong-network, wrong-token, wrong-destination, underpaid and overpaid cases.
- Implement renewal, refunds, disputes, cancellation and reconciliation before enabling recurring paid plans.
- Do not enable either payment rail until its specific launch gates pass.
