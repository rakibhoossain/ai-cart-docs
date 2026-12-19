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
last_verified: "2026-12-19"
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
- **Cash Vouchers**: 128-bit CSPRNG codes (40 chars), fail-closed FX conversion on cross-currency redemption, tenant ownership checks (`issued_for_tenant_id`).
- **Manual Bank / MFS Payments**: Same-tenant ownership guard, FX fee charged strictly when `srcCurrency != dstCurrency`, server-computed `original_currency_cents`, partial unique index preventing duplicate `PENDING_APPROVAL` rows per invoice, atomic `WHERE status = 'PENDING_APPROVAL'` guard on review, and strict private R2 receipt prefix validation (`tenants/{tenantId}/payments/manual/`).
- **Stripe Checkout & Webhooks**: ISO-4217 minor-unit conversion (`ToStripeMinorUnits`), open-session reuse with deterministic `IdempotencyKey`, fail-closed signature verification outside dev/test, `MarkProcessed` called strictly after commit (transient errors return HTTP `500` so Stripe retries), and automatic handling of `invoice.payment_action_required`, `customer.subscription.deleted`, and `charge.dispute.created`.
- **Admin Mark-Paid**: Immutable `PAID` guard, automatic post-paid fulfillment for `CREDIT_TOP_UP`, `OVERDRAFT_RECOVERY`, `INSTANT_ADDON`, and `APP_SUBSCRIPTION`, and scoped auto-unblock of `BILLING_INKASO` only when dues clear.

## Deferred KYC Lifecycle

- Pure trial users (0 stores, 0 purchases) start with `kyc_required = false` and `kyc_deadline_at = NULL`.
- Creating the first store or making the first purchase sets `kyc_required = true` and starts a single 20-day grace window.
- Auto-archival on Day 20 explicitly **excludes** `kyc_status = 'PENDING'` (submissions awaiting admin review).
- Both `ReviewKYC` and `UpdateKYCByAdmin` emit `KYC_VERIFIED` outbox events when status transitions to `APPROVED`.
- Quarkus auto-restores **only** shops held by `KYC_EXPIRED` when KYC is verified.

## Referral Commission Ledger

- **Tariff-only eligibility**: Partners earn strictly on paid `TARIFF_PLAN` invoices (`eligible = max(0, total_cents - tax_cents)`), using half-up integer rounding.
- **Zero rate preserved**: A `0%` contract rate is strictly preserved (never overwritten with a default percentage).
- **Frozen USD settlement ledger**: Both `referral_commissions` and `referral_payout_claims` persist frozen `usd_amount_cents` calculated at accrual/claim time using fail-closed FX rates. Approving, rejecting, or settling non-USD claims always debits/refunds the frozen `usd_amount_cents` value.
- **Strict partner tenant isolation**: Referral partner queries filter strictly by `referral_id` before status filters or pagination.
