---
id: billing-invoices-kyc-and-referrals
title: Billing V2 Invoices, Deferred KYC, Unified Settlement & Referral Commissions
category: 01-platform
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /account/billing
  - /account/billing/invoices
  - /account/billing/transactions
  - /account/billing/pay
  - /account/kyc
storefront_routes: []
summary: Complete operational guide to Hivezar Billing V2 invoice categories and statuses, dunning isolation, unified post-paid fulfillment, deferred KYC lifecycle, multi-currency wallet/voucher/manual/Stripe settlement, and tariff-only referral commissions.
keywords:
  - invoices
  - dunning
  - inkaso
  - reminder
  - kyc
  - referral commission
  - wallet
  - voucher
  - manual payment
  - stripe
last_verified: "2026-12-20"
---

# Billing V2 Invoices, Deferred KYC, Unified Settlement & Referral Commissions

## Invoice Categories & Strict Separation

Every invoice carries an explicit `invoice_category` column:

| Category | Description | Eligible for Referral Commission? |
|---|---|---|
| `TARIFF_PLAN` | Recurring plan renewals, upgrades, and downgrades | **Yes** (`max(0, total_cents - tax_cents)`) |
| `ORDER_COMMISSION` | Separate metered commission cycle invoice | No (`0%`) |
| `ADDON` | Quota add-on packages (one-time or recurring) | No (`0%`) |
| `APP_SUBSCRIPTION` | Paid first-party app subscriptions | No (`0%`) |
| `WALLET_TOPUP` | Prepaid credit wallet top-ups | No (`0%`) |
| `MANUAL` | Admin-issued manual charges | No (`0%`) |

## Invoice Status Lifecycle

- `DRAFT`: Voluntary prepay checkouts (`PLAN_UPGRADE`, `INSTANT_ADDON`, `APP_SUBSCRIPTION`, `CREDIT_TOP_UP`) are created as `DRAFT` with `dunning_eligible = false` and **are payable directly** by the merchant via Wallet, Voucher, Stripe, or Manual Payment. Admin-created `MANUAL_CHARGE` `DRAFT` invoices are **not** payable until finalized to `OPEN`.
- `OPEN`: Finalized and payable.
- `PAST_DUE`: Overdue past `due_date`.
- `REMINDER`: Dunning reminder stage sent (`dunning_eligible = true` only).
- `INKASO`: Day-14 overdue stage — applies `BILLING_INKASO` hold into `tenant_enforcement_holds` (`dunning_eligible = true` only).
- `PAID`: Settled and immutable (`cash_paid_cents + credit_applied_cents`). Triggers fulfillment and tariff-only referral commission accrual.
- `VOID` / `UNCOLLECTIBLE`: Closed without payment; not payable.
- `REFUNDED`: Refunded invoice state (reverses referral commission proportionally when applicable).

## Dunning Isolation

Only committed obligations (`dunning_eligible = true`: `SUBSCRIPTION_CYCLE`, `ORDER_COMMISSION_CYCLE`, `ADDON_RENEWAL`, `APP_RENEWAL`, `OVERDRAFT_RECOVERY`, `MANUAL_CHARGE`) ever progress through `PAST_DUE -> REMINDER -> INKASO`. Abandoned voluntary checkouts (`PLAN_UPGRADE`, `INSTANT_ADDON`, `APP_SUBSCRIPTION`, `CREDIT_TOP_UP`) never suspend a live store.

## Unified Settlement & Payment Channels

All payment channels settle cleanly with row-level locking and idempotency:
- **Wallet Credit**: Uppercase currency-normalized accounts with `SELECT` before `INSERT ... ON CONFLICT DO NOTHING`. Cannot settle `CREDIT_TOP_UP` invoices with wallet funds.
- **Cash Vouchers (Paid vs Promotional — GAAP `migrations/054`)**:
  - **Paid Prepaid Vouchers** (`is_promotional = false`, `payment_channel` = `BANK` | `MFS` | `STRIPE`): Issuing a paid batch atomically posts `VOUCHER_BATCH_ISSUED` (`DR Cash 1010/1020/1030` / `CR 2120 Unredeemed Paid Voucher Liability`) at the server-resolved `currency_rate` and links `journal_entry_id`.
  - **Promotional / Goodwill Vouchers** (`is_promotional = true`): Zero cash received and zero `GL 2120` entry. Redeeming into a wallet credits `non_cash_balance_cents` (`GL 2110` / `GL 4910`), never generating cash-backed partner commissions.
  - **Direct Invoice Settlement (`ApplyVoucherToInvoice`)**: Cross-currency paid vouchers post `VOUCHER_FX_CONVERSION` (`DR 2120` voucher currency / `CR 2120` invoice currency / `CR 4520 FX Conversion Fee Revenue` for the 1% fee, balanced via `6990` if needed) before `OnInvoicePaid` settles `DR 2120` (`VOUCHER_PAID`) or `DR 4910` (`VOUCHER_PROMO`).
  - **Wallet Redemption (`RedeemCode`)**: Paid vouchers move liability from `GL 2120` to `GL 2100 Deferred Cash Wallet` (booking any 1% cross-currency fee to `GL 4520`).
  - **Revocation & Breakage**: `RevokeVoucher` defaults to recognizing forfeited paid balance as **Voucher Breakage Revenue** (`DR 2120` / `CR 4510`), or posts a cash refund (`CR Cash`) when `refund_to_cash = true`. `ExpireVouchersAndPostBreakage` sweeps expired paid vouchers to `GL 4510`. Vouchers with a `journal_entry_id` cannot be hard-deleted.
  - 128-bit CSPRNG codes (40 chars), fail-closed FX conversion on cross-currency redemption, tenant ownership checks (`issued_for_tenant_id`).
- **Manual Bank / MFS Payments**: Same-tenant ownership guard, FX fee charged strictly when `srcCurrency != dstCurrency`, server-computed `original_currency_cents`, partial unique index preventing duplicate `PENDING_APPROVAL` rows per invoice, atomic `WHERE status = 'PENDING_APPROVAL'` guard on review, and strict private R2 receipt prefix validation (`tenants/{tenantId}/payments/manual/`).
- **Stripe Checkout & Webhooks**: ISO-4217 minor-unit conversion (`ToStripeMinorUnits`), open-session reuse with deterministic `IdempotencyKey`, fail-closed signature verification outside dev/test, `MarkProcessed` called strictly after commit (transient errors return HTTP `500` so Stripe retries), and automatic handling of `invoice.payment_action_required`, `customer.subscription.deleted`, and `charge.dispute.created`.
- **Admin Mark-Paid**: Immutable `PAID` guard, automatic post-paid fulfillment for `CREDIT_TOP_UP`, `OVERDRAFT_RECOVERY`, `INSTANT_ADDON`, and `APP_SUBSCRIPTION`, and scoped auto-unblock of `BILLING_INKASO` only when dues clear.

## Deferred KYC Lifecycle

- Pure trial users (0 stores, 0 purchases) start with `kyc_required = false` and `kyc_deadline_at = NULL`, and `GetTenantBillingAlert` suppresses both `KYC_REQUIRED` and `KYC_EXPIRED` alerts until `kyc_required = true`.
- Creating the first store (via `POST /api/v1/internal/tenants/{tenantId}/kyc-required`), purchasing a paid plan/upgrade, buying an add-on, enabling Stripe Auto-Pay, or creating a wallet top-up invoice monotonically sets `kyc_required = true` (`MarkKYCRequired`) and starts a single 20-day grace window.
- Auto-archival on Day 20 explicitly **excludes** `kyc_status = 'PENDING'` (submissions awaiting admin review).
- Both `ReviewKYC` and `UpdateKYCByAdmin` emit `KYC_VERIFIED` outbox events when status transitions to `APPROVED`.
- Quarkus auto-restores **only** shops held by `KYC_EXPIRED` when KYC is verified.

## Referral Commission Ledger

- **Tariff-only eligibility**: Partners earn strictly on paid `TARIFF_PLAN` invoices (`eligible = max(0, total_cents - tax_cents)`), using half-up integer rounding.
- **Zero rate preserved**: A `0%` contract rate is strictly preserved (never overwritten with a default percentage).
- **Frozen USD settlement ledger**: Both `referral_commissions` and `referral_payout_claims` persist frozen `usd_amount_cents` calculated at accrual/claim time using fail-closed FX rates. Approving, rejecting, or settling non-USD claims always debits/refunds the frozen `usd_amount_cents` value.
- **Strict partner tenant isolation**: Referral partner queries filter strictly by `referral_id` before status filters or pagination.

## Dual-Mode Native Stripe Subscriptions (Auto-Pay)

Merchants with a paid tariff plan can seamlessly switch between **Manual / Local Billing** (`LOCAL`) and **Automatic Card Billing** (`STRIPE_SUBSCRIPTION`):

- **Strict Mutual Exclusion**: The Go renewal worker (`ListDueForBilling`) filters `AND (billing_mode = 'LOCAL' OR billing_mode IS NULL)`, guaranteeing a Stripe-managed subscription is never double-billed by the local scheduler.
- **Zero Double-Charge on Activation**: When enabling Auto-Pay mid-cycle (restricted to `ACTIVE` paid plans), `CreateSubscriptionCheckoutSession` sets `subscription_data.billing_cycle_anchor = current_period_end` and `subscription_data.proration_behavior = "none"` whenever the remaining paid period fits within 1 full billing interval. Per Stripe Checkout docs, this avoids any `"Free trial"` label, generates no `$0` initial invoice, creates the Stripe Subscription immediately as `active`, finishes Checkout with `payment_status = "no_payment_required"`, and charges the full amount automatically on `current_period_end`. Only when more than 1 full billing interval remains does it fall back to `subscription_data.trial_end = current_period_end`. Both paths attach `custom_text.submit` explaining that no charge occurs today and automatic renewal begins on that date.
- **Dynamic Payment Methods**: One-time invoice and wallet top-up Checkout Sessions omit `payment_method_types` so Stripe dynamically surfaces eligible payment methods configured in the Stripe Dashboard.
- **Stripe Tax Support (Optional / Config-Driven)**:
  - Controlled via `STRIPE_AUTOMATIC_TAX_ENABLED` (default `false`), `STRIPE_TAX_CODE` (canonical `txcd_` code, e.g. `txcd_10103001` for SaaS business use), `STRIPE_TAX_BEHAVIOR` (`exclusive` or `inclusive`), and `STRIPE_TAX_ID_COLLECTION_ENABLED` (default `true`, enables B2B VAT reverse charge).
  - Applies `automatic_tax: { enabled: true }`, `tax_id_collection: { enabled: true }`, and `customer_update: { address: "auto", name: "auto" }` (on subscription checkouts) to `CreateSubscriptionCheckoutSession` and `CreateInvoiceCheckoutSession`, and tags on-demand Stripe Products/Prices with `tax_code` / `tax_behavior`.
  - Wallet top-up sessions (`CreateCreditCheckoutSession`) intentionally omit `automatic_tax` to avoid double-taxing stored-value deposits.
  - **Prerequisite before enabling `STRIPE_AUTOMATIC_TAX_ENABLED=true`**: Set the account's **head office address** under Stripe Dashboard > **Tax** > **Settings** (so `status` changes from `pending` to `active`) and add active **Tax Registrations** for every jurisdiction where you are legally obligated to collect tax. Without an active registration, Stripe collects zero tax silently.
- **Automatic Sync on Plan Change & Cancellation**: Whenever a `STRIPE_SUBSCRIPTION` tenant upgrades/downgrades (`AssignOrUpgradePlan`, `ApplyPaidPlanUpgrade`), `SyncStripeSubscriptionPlanChange` updates the Stripe Subscription item in-place with `proration_behavior = "none"` and aligns `trial_end` to the new `current_period_end` (Hivezar remains SSOT for mid-cycle proration and payment). Switching to a free plan or changing currency cancels the Stripe Subscription and reverts `billing_mode` to `LOCAL`. `CancelSubscription` and `ToggleAutoRenew` sync `cancel_at_period_end` directly to Stripe.
- **Merchant Endpoints (Quarkus `/admin/subscription/*` proxied to Go `/tenant/subscription/*`)**:
  - `GET /admin/subscription/commission-estimate`: Returns live accrued order commission breakdown for the current paywall cycle (cycle dates, net GMV, total/cancelled/billable order counts, percentage fee, fixed fee, trial exemption, and estimated total due) backed by Go `GET /tenant/subscription/paywall-cycle`.
  - `GET /admin/subscription/billing-mode`: Returns live `billing_mode`, `stripe_subscription_status`, `canceled_at`, `current_period_end`, and `billing_cycle`.
  - `POST /admin/subscription/stripe-checkout`: Creates a Stripe Checkout Session in `mode=subscription` and returns `{ session_id, checkout_url }`.
  - `POST /admin/subscription/switch-to-local`: Cancels the linked Stripe Subscription (at period end by default, or immediately when `cancel_immediately: true`) and returns control to `LOCAL` billing.
  - `POST /admin/subscription/stripe-portal`: Opens a Stripe Billing Portal session (`{ url }`) for card management and invoice history.
- **Production Stripe Webhook Events Checklist (`POST /api/v1/webhooks/stripe`)**:
  Subscribe **only** to the **17** events the backend actively processes (skip unrelated events such as `billing_portal.session.created`):

| Group | Event | Purpose |
|---|---|---|
| Checkout | `checkout.session.completed` | Fulfill paid one-time invoices/top-ups and link `mode=subscription` checkouts (including `no_payment_required` with `billing_cycle_anchor` + `proration_behavior="none"`) |
| Checkout | `checkout.session.async_payment_succeeded` | Delayed payment method success fulfillment |
| Checkout | `checkout.session.async_payment_failed` | Enqueue `STRIPE_ASYNC_PAYMENT_FAILED` alert |
| Subscriptions | `customer.subscription.created` | Link `stripe_subscription_id` & `billing_mode = STRIPE_SUBSCRIPTION` immediately |
| Subscriptions | `customer.subscription.updated` | Sync status, period dates (without shortening paid periods), and `cancel_at_period_end` (including Billing Portal reactivation) |
| Subscriptions | `customer.subscription.paused` | Sync `paused` subscription status |
| Subscriptions | `customer.subscription.resumed` | Sync resumed `active` subscription status |
| Subscriptions | `customer.subscription.deleted` | Revert `billing_mode` to `LOCAL`, clear `stripe_subscription_id`, enqueue `STRIPE_SUBSCRIPTION_DELETED` |
| Invoices | `invoice.created` | Mirror draft Stripe `TARIFF_PLAN` invoice and sync same-currency wallet balance before finalization |
| Invoices | `invoice.finalized` | Idempotently upsert mirrored `OPEN` `TARIFF_PLAN` invoice |
| Invoices | `invoice.finalization_failed` | Enqueue `STRIPE_INVOICE_FINALIZATION_FAILED` alert with `last_finalization_error` |
| Invoices | `invoice.paid` | Mark mirrored invoice `PAID`, clear eligible billing holds, enqueue `SUBSCRIPTION_RENEWED` |
| Invoices | `invoice.payment_failed` | Mark mirrored renewal invoice `PAST_DUE` |
| Invoices | `invoice.payment_action_required` | Enqueue `STRIPE_3DS_REQUIRED` alert with `hosted_invoice_url` |
| Risk & Refunds | `charge.refunded` | Update `refunded_cents` and record a `credit_notes` row |
| Risk & Refunds | `charge.dispute.created` | Resolve linked invoice/tenant via `PaymentIntent` and enqueue `STRIPE_DISPUTE_CREATED` |
| Risk & Refunds | `radar.early_fraud_warning.created` | Resolve linked invoice/tenant via `PaymentIntent` and enqueue `STRIPE_EARLY_FRAUD_WARNING` |

- **Webhook Mirroring & Object-Graph Resolution**:
  - Handlers resolve linked tenant subscriptions via `stripe_subscription_id` (and linked invoices via `PaymentIntent.ID`) first, falling back to `metadata` only for initial linking.
  - `invoice.created` mirrors the draft Stripe `TARIFF_PLAN` invoice first, then automatically syncs any available same-currency wallet credit onto the Stripe customer balance (`customerbalancetransaction`) before finalization.
  - `invoice.finalized` idempotently upserts the mirrored `OPEN` `TARIFF_PLAN` invoice keyed by `stripe_invoice_id`.
  - `invoice.paid` marks the mirrored invoice `PAID`, activates `billing_mode = 'STRIPE_SUBSCRIPTION'` with `stripe_subscription_status = 'active'`, clears eligible billing holds, and enqueues `SUBSCRIPTION_RENEWED` (with monthly usage reset).
  - `invoice.payment_failed` marks the mirrored renewal invoice `PAST_DUE`.
  - `customer.subscription.deleted` flips `billing_mode` back to `LOCAL`, clears `stripe_subscription_id`, and enqueues `STRIPE_SUBSCRIPTION_DELETED`.
  - `charge.refunded` updates `refunded_cents` on the linked invoice and issues a `credit_notes` row.
- **Out-of-Band Settlement Sync (`STRIPE_MARK_PAID_OUT_OF_BAND`)**: Whenever a mirrored Stripe invoice (`stripe_invoice_id IS NOT NULL`) is settled outside Stripe — via Wallet Credit, Cash Voucher auto-settlement, Manual Bank/MFS approval, or Admin Mark-Paid — the backend enqueues a `STRIPE_INVOICE` / `STRIPE_MARK_PAID_OUT_OF_BAND` outbox event. The outbox dispatcher calls Stripe `invoices.Pay(id, { paid_out_of_band: true })` to halt Smart Retries cleanly.
- **Stripe Checkout Session Contract & Price Invalidation**: `POST /tenant/invoices/{id}/stripe-session` and `POST /tenant/credit/stripe-session` return `{ session_id, checkout_url }` (matched verbatim in Quarkus `GoInvoicesDTO.GoStripeSessionResponseDTO`). Before reusing an open Stripe Checkout Session, `CreateInvoiceCheckoutSession` checks `existing.AmountTotal == stripeUnitAmount` and expires stale open sessions when a partial credit/payment reduces `amount_due_cents`. Tariff products and recurring prices are created **on demand** by `EnsureStripePriceForPlan`, and `UpsertPlanPrice` automatically clears `stripe_monthly_price_id` / `stripe_yearly_price_id` whenever `base_price_cents` changes so the next checkout creates a fresh Stripe Price.

## Invoice Monetary Accounting & Partial Settlement

All backend services, PDF/HTML invoices, `web-admin`, and the merchant dashboard follow one canonical accounting identity (in integer cents):

- `total_cents = subtotal_cents - discount_cents + tax_cents`
- `amount_paid_cents = cash_paid_cents + credit_applied_cents`
- `amount_due_cents = max(0, total_cents - credit_applied_cents - cash_paid_cents)`

During plan upgrades or renewals, any available same-currency wallet balance is automatically deducted (`credit_applied_cents`) and recorded in `credit_transactions` (`INVOICE_APPLICATION`). The invoice preserves its full `total_cents` while `amount_due_cents` reflects only the remaining balance owed. `UpdateCreditApplied` always keeps `amount_paid_cents = cash_paid_cents + credit_applied_cents` synchronized. All invoice tables show `total_cents` alongside a `Due: ...` sub-line when partially settled, and the checkout screen (`/account/billing/pay`), detail sheet, PDF/HTML renderer, and `web-admin` preview always separate **Wallet Credit Applied**, **Cash / Card Paid** (never double-counting wallet credit inside Cash Paid), and **Balance Due**.

## Plan Upgrades, Pay-Before-Activate & Safe Downgrades

- **Pay-Before-Activate (`InitiateTenantPlanChange`)**: When a merchant requests a plan change whose `payable_amount_cents > 0` exceeds their same-currency wallet balance, the backend creates a voluntary `DRAFT` `PLAN_UPGRADE` invoice with `target_plan_id` and `target_billing_cycle` (`dunning_eligible = false`), leaves the active plan and wallet untouched, and redirects the merchant to `/account/billing/pay?invoice_id=...`. Once paid through **any** channel (Wallet Credit, Voucher, Stripe Checkout, Manual Bank/MFS approval, or Admin Mark-Paid), `ApplyPaidPlanUpgrade` atomically and idempotently activates the new plan (`metadata.upgrade_applied = true`).
- **Unpaid Tariff Guard (`SUBSCRIPTION_UNPAID_INVOICE`)**: Merchants cannot switch plans while any finalized `TARIFF_PLAN` invoice remains unpaid (`OPEN`, `PAST_DUE`, `REMINDER`, or `INKASO` with `amount_due_cents > 0`).
- **Paid-Only Proration Cap**: `CalculatePlanChangeProration` caps the proratable base to the net **actually paid** amount on the current cycle (`GetCurrentCyclePaidTariffBase`: `base_plan_amount_cents - discount_cents - refunded_cents`, or `0` if unpaid), eliminating any possibility of minting free wallet credit from an unpaid upgrade.
- **Authoritative Live-Usage Downgrade Guard (`subscription.downgrade.quota_exceeded`)**: Quarkus `SubscriptionService.previewUpgrade` and `upgrade` compare all live `TenantUsageCounter` metrics (shops, products, markets, categories, collections, brands, warehouses, discounts, pages, blogs, and exact `storageUsedBytes` vs `storageLimitMb + addonStorageMb`) against the target plan limits (`-1` = unlimited). Exceeded resources block both the API request and the Dashboard `PlanSelectionDialog` button.

---

## 14 + 5 = 19-Day Refund Holdback, Wallet Buckets & Referral Contracts

- **Double-Entry Holdback Window**: Configurable in `platform_billing_settings` (`invoice_refund_lock_days = 14`, `payout_settlement_buffer_days = 5`). Accrued referral commissions (strictly on `TARIFF_PLAN` invoices only) and investor revenue-share royalties start in **`PENDING`** (`GL 2310`/`2410`). Full refunds before maturation cancel the entry (`0` payout); partial refunds reduce both `earned_cents`, `base_earned_cents`, and `settlement_cents` proportionally and prorate `tax_cents` against `total_cents`.
- **14-Day Invoice Lock & Per-Invoice Clawback Cap**: Routine edits to `PAID` invoices past the 14-day refund window return **`409 Conflict`**. Adjustments must go through the formal **Credit Note** endpoint (`POST /api/v1/admin/invoices/{id}/refund`), which posts a late-dispute **`CLAWBACK`** (`GL 1200`) if earnings have already matured or been claimed. Referral clawback caps join strictly on `credit_notes.invoice_id` so multiple disputed invoices on the same tenant never cross-cap one another.
- **Wallet Liability Buckets (`credit_accounts`)**: `balance_cents == cash_backed_balance_cents + non_cash_balance_cents`. Downgrade proration credits (`PRORATION_CREDIT`), admin gifts (`GIFT` → `CreditTxAdminAdjustment`), and promotional vouchers land in **`non_cash_balance_cents`** and are consumed **first**. Only cash paid + cash-backed wallet credit (minus `tax_cents` and `cash_refunded_cents`) count toward commission/royalty eligible bases. Wallet cross-currency conversions (`ConvertCredit`) post `WALLET_FX_CONVERSION` (`DR 2100 / CR 2100 + CR 4520`), and `RefundToWallet: true` atomically credits `cash_backed_balance_cents` and `GL 2100` (blocked on `WALLET_TOPUP` invoices).
- **Unified Referral Contracts (`REFERRAL_COMMISSION`)**: Every referral partner must hold an `ACTIVE` `REFERRAL_COMMISSION` contract before `ClaimProfit` can reserve funds (locked to `settlement_currency` and `min_payout_cents`). Marking a claim `PAID` re-checks for post-claim clawback deficits (`referral_clawback_cents > unclaimed_earnings_cents`) inside the transaction and transitions matured `referral_commissions` rows to `CLAIMED`. All balances are audited via the **6-Point GAAP Reconciliation Engine**.

See [Investor Module, Double-Entry Ledger & Partner Contracts](./investor-ledger-and-partner-contracts.md) for the complete Chart of Accounts, double-entry journal matrix, 6-point reconciliation checks, `/accounting` charts, contract templates, and minimal dual-signature flow.
