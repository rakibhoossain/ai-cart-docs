---
id: billing-calculations-and-lifecycle-reference
title: Complete Billing System, Calculations, Onboarding Flows & Period Close Reference
category: 01-platform
audience:
  - ai-agent
  - developer
  - support-chatbot
  - finance-team
dashboard_routes:
  - /account/billing
  - /account/billing/invoices
  - /account/billing/pay
  - /account/kyc
  - /subscriptions
  - /invoices
  - /accounting
  - /investors
  - /investors/contracts
  - /investors/periods
  - /investors/reports
  - /payouts
storefront_routes: []
summary: Exhaustive team-verifiable reference covering every Hivezar billing formula, integer-cent rounding rule, worked numerical examples, user registration, referral onboarding, store provisioning with deferred KYC, proration, order commissions, vouchers/coupons, holdbacks/clawbacks, /investors/periods audited profit distribution close, and 6-point GAAP reconciliation.
keywords:
  - billing calculations
  - proration formula
  - order commission formula
  - investors periods
  - period close
  - net profit share
  - dividend waterfall
  - treasury reserve
  - user registration
  - referral onboarding
  - store provisioning
  - deferred kyc
  - holdback
  - clawback
  - gaap reconciliation
last_verified: "2026-12-21"
---

# Complete Billing System, Calculations, Onboarding Flows & Period Close Reference

This document is the single source of truth for engineers, QA, finance, and AI agents verifying Hivezar's billing math, state transitions, onboarding lifecycles, and audited investor period closes (`/investors/periods`). Every formula below matches the production Go (`ai-cart-subscription`) and Quarkus (`ai-cart-api`) code directly.

---

## 1. Architecture & Money Precision Rules

| Layer | Repository | Responsibility |
| :--- | :--- | :--- |
| **Control Plane (Billing SSOT)** | `ai-cart-subscription` (Go + PostgreSQL) | Subscriptions, plans/prices, invoices, wallet credit buckets, vouchers, coupons, Stripe Checkout/Webhooks, KYC dossiers, partner contracts, double-entry ledger (`1010–6990`), payouts, and `/investors/periods`. |
| **Data Plane (Commerce Engine)** | `ai-cart-api` (Quarkus + PostgreSQL) | Users, tenants, memberships, shops, RabbitMQ shop provisioning, live `TenantUsageCounter`, `TenantSubscriptionSnapshot` cache, order consumption reporting, and internal admin APIs. |
| **Merchant Dashboard** | `ai-cart-dashboard` (Next.js) | Self-serve signup, onboarding password setup, store creation, billing overview, invoices, checkout/pay, and KYC submission. |
| **Platform Billing Admin** | `ai-cart-subscription/web-admin` (React + Vite) | Tenant/shop governance, invoices, manual payments, vouchers, coupons, accounting ledger, partner contracts, payouts, `/investors/periods`, and `/investors/reports`. |

### Canonical Integer-Cent & FX Helpers

All money is stored and computed in **integer minor units** (ISO-4217 exponent: `0` for `JPY`/`KRW`, `2` for `USD`/`EUR`/`GBP`/`BDT`, `3` for `KWD`/`BHD`/`OMR`). Read, display, invoice, email, and payment paths **never** fall back to `"USD"` when currency is absent.

| Helper (Source) | Exact Formula | Rounding |
| :--- | :--- | :--- |
| `ComputeBaseCents(amountCents, currency, rate)` (`ledger_repository.go`) | If `currency == "USD"` or `rate <= 0`: `amountCents`; else `round(amountCents / rate)` | Nearest integer (`math.Round`) |
| `baseToCurrencyCents(baseCents, rate)` (`investor_service.go`) | `round(baseCents * rate)` | Nearest integer (`math.Round`) |
| `applyBps(baseCents, bps)` (`distribution_service.go`) | If `baseCents <= 0` or `bps <= 0`: `0`; else `(baseCents * bps + 5000) / 10000` | Exact integer half-up (`100 bps = 1%`) |
| Wallet/Voucher Cross-Currency FX Fee (`credit_service.go` / `voucher_service.go`) | `grossTo = round((fromCents / fromRate) * toRate)`<br>`fee = round(grossTo * exchangeFeePct / 100)` (default `1%`)<br>`netTo = grossTo - fee` | Fee credited to `GL 4520`; ≤ 2¢ rounding drift balanced to `GL 6990` |

> **Convention:** Exchange rates are **USD-based**: `1.00 USD = rate × currency` (for example, `EUR = 0.92`, `BDT = 120.0`, `GBP = 0.79`). Therefore `EUR 92.00` (`9200` cents) converts to `9200 / 0.92 = 10000` cents (`USD 100.00`).

---

## 2. End-to-End Onboarding & Store Provisioning Lifecycles

```mermaid
flowchart TD
    A["Self-Serve Signup<br/>POST /auth/register"] --> B["Commit User(ACTIVE, emailVerifiedAt=null)<br/>Tenant(currencyCode) + TenantMember(OWNER)"]
    B --> C["Send Email Verification Link"]
    B --> D["Post-Commit Go Callback<br/>POST /api/v1/internal/tenants/onboard"]

    R["Referral Partner Provisioning<br/>POST /admin/tenants/provision"] --> R1["Commit User(INVITED, password=null, emailVerifiedAt=null)<br/>Tenant(referralId, 72h token) + TenantMember(OWNER)"]
    R1 --> R2["Send Setup-Password Email (72h single-use)"]
    R1 --> D
    R2 --> R3["Merchant Submits Password<br/>completeOnboarding(token, password)"]
    R3 --> R4["User -> ACTIVE, Token Revoked<br/>emailVerifiedAt stays NULL<br/>Verification Email Sent"]
    R3 --> R5["Backfill Go Onboarding if Snapshot Missing"]

    D --> D1["Assign Lowest-Priced Active Trial Plan<br/>in EXACT Tenant Currency (trial_period_days > 0)<br/>kyc_required = false, kyc_deadline_at = NULL"]
    D1 --> S["First Store Creation<br/>POST /admin/shop"]
    S --> S1["Assert Active Sub & shopCount < shopLimit<br/>Create Shop + Default Market + ShopSettings"]
    S1 --> S2["Enqueue RabbitMQ Provisioning<br/>Watchdog fails runs > 10 min"]
    S1 --> S3["POST /api/v1/internal/tenants/{id}/kyc-required<br/>reason = SHOP_CREATED (20-day grace window)"]
```

### 2.1 Self-Serve User Registration (`POST /auth/register` → `UserRegistration.java`)
1. Validates strong password, unique lowercased email, and `supportedCurrencyService.isSupportedCurrency(currencyCode)` (rejects unsupported currencies with field validation error `subscription.currency.unsupported`).
2. Commits inside `QuarkusTransaction.requiringNew()` **before** calling Go so the remote callback sees the committed `Tenant` row:
   - `User`: `status = ACTIVE`, `emailVerifiedAt = null`, hashed password.
   - `Tenant`: `status = ACTIVE`, `currencyCode` (normalized 3-letter uppercase), `ownerUser = user`, `kycDeadlineAt = null`.
   - `TenantMember`: `role = OWNER`, `status = ACTIVE`.
   - Dispatches email verification mail via `UserEmailVerification`.
3. Calls `TenantSubscriptionInitiator.initiateTenantSubscription(tenantId, email, name, currencyCode)` → Go `POST /api/v1/internal/tenants/onboard`:
   - Rejects missing currency (`400`, `SUBSCRIPTION_CURRENCY_REQUIRED`).
   - Queries `planRepo.ListActiveByCurrency(ctx, currency)` — **never** falls back to another currency.
   - Assigns the lowest-priced active non-grandfathered plan with `trial_period_days > 0` as `TRIALING`, leaving `kyc_required = false` and `kyc_deadline_at = NULL`.
   - Idempotent: repeat calls for an existing subscription do not create duplicates.

### 2.2 Referral Partner Store Provisioning & Merchant Onboarding (`TenantProvisioningService.java`)
1. Admin or referral partner submits `POST /admin/tenants/provision` (`store_name`, `owner_name`, `owner_email`, `currency_code`, `language_code`, optional `referral_id` forced to caller's ID for `ROLE_REFERRAL`).
2. Commits `User(status = INVITED, password = null, emailVerifiedAt = null)`, `Tenant(referralId, onboardingToken = 32-byte CSPRNG URL-safe base64, onboardingTokenExpiresAt = now + 72h, onboardingSentAt = now)`, and `TenantMember(OWNER, ACTIVE)`.
3. Sends onboarding invitation mail pointing to `/onboarding/setup-password?token=...&tenant=...`.
4. Calls Go `POST /api/v1/internal/tenants/onboard` with `referral_id`, binding `subscriptions.referred_by_user_id`.
5. **Resend Link (`resendOnboardingLink`)**: Rotates to a fresh 72-hour token (invalidating the previous token). Rejects already-completed tenants.
6. **Complete Onboarding (`completeOnboarding`)**:
   - Rejects blank/invalid/expired tokens and weak passwords (`StrongPasswordValidator`).
   - Sets hashed password, transitions `User.status` → `ACTIVE`, sets `Tenant.onboardingCompletedAt = now`, and **clears `onboardingToken` and `onboardingTokenExpiresAt`** (single-use).
   - **Security invariant:** Does **NOT** set `emailVerifiedAt`. Sharing a setup URL must never bypass inbox verification. If `emailVerifiedAt == null`, it sends a verification email and returns `requires_email_verification: true`.
   - If `TenantSubscriptionSnapshot` is still missing (e.g., Go was temporarily down during provisioning), idempotently retries `initiateTenantSubscription`.

### 2.3 Store Provisioning & Deferred KYC (`ShopService.java` + `ShopProvisioningConsumer` + `MarkKYCRequired`)
1. `POST /admin/shop` validates Bean Validation inputs, ensures tenant subscription exists and is active, and asserts `shopCount < shopLimit` (`TenantQuotaService.assertCanCreateShop` — returns `403` when blocked, expired, missing snapshot, or over quota).
2. Starts the 20-day KYC window on the tenant if `kycSubmitAt == null && kycDeadlineAt == null`:
   - If no snapshot exists yet, calls `initiateTenantSubscription(..., kycDeadlineAt)`.
   - Otherwise calls Go `POST /api/v1/internal/tenants/{tenantId}/kyc-required` (`reason: "SHOP_CREATED"`).
   - Go SQL `MarkKYCRequired` runs `WHERE tenant_id = $1 AND kyc_required = FALSE` (strictly **monotonic** — repeat calls never push or reset an existing deadline).
3. Creates `Shop`, default `Market` (`isDefault = true`, shop currency), `ShopSettings(email = owner.email)`, increments `TenantUsageCounter.shopCount`, and publishes `ShopProvisioningMessageDTO` to RabbitMQ.
4. `ShopProvisioningConsumer` accepts `byte[]`, Vert.x `Buffer`, `JsonObject`, `String`, or DTO payloads. `ShopProvisioningWatchdog` marks `PROVISIONING` shops stale past **10 minutes** as `PROVISIONING_FAILED`.
5. **Alert suppression:** `GetTenantBillingAlert` suppresses both `KYC_REQUIRED` and `KYC_EXPIRED` alerts while `kyc_required == false`. Day-20 auto-archival excludes `kyc_status = 'PENDING'`. Approving KYC emits `KYC_VERIFIED` outbox event and restores **only** shops held by `KYC_EXPIRED`.

---

## 3. Subscription Billing, Proration, Order Commissions, Vouchers & Coupons

### 3.1 Canonical Invoice Accounting Identity
```text
total_cents       = subtotal_cents - discount_cents + tax_cents
amount_paid_cents = cash_paid_cents + credit_applied_cents
amount_due_cents  = max(0, total_cents - credit_applied_cents - cash_paid_cents)
```

### 3.2 Two-Bucket Tenant Wallet (`credit_accounts`)
```text
balance_cents = cash_backed_balance_cents + non_cash_balance_cents
```
- **`cash_backed_balance_cents` (`GL 2100`)**: Wallet top-ups, paid voucher redemptions, and `RefundToWallet: true` refunds.
- **`non_cash_balance_cents` (`GL 2110` / contra-revenue `GL 4910`)**: Downgrade proration credits, admin `GIFT` adjustments, and promotional vouchers.
- **Consumption order:** `non_cash_balance_cents` is always consumed **first** before `cash_backed_balance_cents`, preventing promotional value from generating partner commission payouts.

### 3.3 Mid-Cycle Plan Change Proration (`CalculatePlanChangeProration`)

1. If subscription is new, canceled, expired, or `TRIALING`: `origUnusedCredit = 0`, `targetCost = targetPrice`, `payable = max(0, targetPrice - discountCents)`.
2. For an **active paid** subscription:
   - `totalDuration = current_period_end - current_period_start`
   - `remainingDuration = clamp(current_period_end - now, 0, totalDuration)`
   - **Paid-Only Cap:** `proratableBase = min(oldContractPrice, paidBaseOnCurrentCycle)` (`GetCurrentCyclePaidTariffBase` — prevents minting free wallet credit from an unpaid cycle).
   - `origUnusedCredit = round(proratableBase * remainingDuration / totalDuration)`
   - **Cross-currency:** If `subCurrency != targetCurrency`, `exchangeRate = targetRate / subRate`, `targetUnusedCredit = round(origUnusedCredit * exchangeRate)`.
   - `grossDue = targetPrice - targetUnusedCredit`
   - **Upgrade (`grossDue > 0`):** `applicableDiscount = min(discountCents, grossDue)`, `payable = grossDue - applicableDiscount`, `excessCredit = 0`. If `payable > wallet`, creates a voluntary `DRAFT` `PLAN_UPGRADE` invoice (`dunning_eligible = false`) — plan switches **only after payment** (`ApplyPaidPlanUpgrade`).
   - **Downgrade (`grossDue <= 0`):** Quarkus checks all live `TenantUsageCounter` quotas against target plan limits (`-1` = unlimited) and blocks exceeded downgrades (`403` `subscription.downgrade.quota_exceeded`). On allowed downgrade: `payable = 0`, `excessCredit = targetUnusedCredit - targetPrice` credited to **`non_cash_balance_cents`**.

**Worked Example A (Same-Currency Upgrade):**
- Plan `Starter` ($30.00 = `3000¢`, fully paid) → `Enterprise` ($100.00 = `10000¢`), 15 of 30 days remaining (`50%`), coupon `$10.00` (`1000¢`):
  - `origUnusedCredit = round(3000 * 15 / 30) = 1500¢` ($15.00)
  - `grossDue = 10000 - 1500 = 8500¢` ($85.00)
  - `payable = 8500 - 1000 = 7500¢` ($75.00)

**Worked Example B (Cross-Currency Downgrade):**
- Plan `Enterprise` (`USD 100.00`, fully paid, `15/30` days left) → `Starter` (`EUR 27.60 = 2760¢`), FX `USD = 1.0`, `EUR = 0.92`:
  - `origUnusedCredit = round(10000 * 0.5) = 5000¢` (USD)
  - `exchangeRate = 0.92 / 1.0 = 0.92`
  - `targetUnusedCredit = round(5000 * 0.92) = 4600¢` (EUR 46.00)
  - `grossDue = 2760 - 4600 = -1840¢` → `payable = 0¢`, `excessCredit = 1840¢` (EUR 18.40 → `non_cash_balance_cents`)

### 3.4 Metered Order Commission & Cycle Invoice (`GenerateAndSettleCycleInvoice`)

Order commissions are billed on a separate `ORDER_COMMISSION` invoice (`0%` referral commission) and can absorb negative wallet overdraft debt:
```text
billableOrders            = includeCancelled ? ordersCount : max(0, ordersCount - cancelledOrdersCount)
orderFixedCommissionCents = round(billableOrders * orderFixedFeeCents)
orderCommissionCents      = round(orderVolumeCents * (ratePercentage / 100))
subtotalCents             = max(0, basePlanCents + orderCommissionCents + orderFixedCommissionCents + prorationDeltaCents + overdraftDebtCents)
```
**Worked Example:**
- `ordersCount = 250`, `cancelledOrdersCount = 10`, `includeCancelled = false` → `billableOrders = 240`.
- `orderFixedFeeCents = 15` ($0.15/order) → `orderFixedCommissionCents = 240 * 15 = 3600¢` ($36.00).
- `orderVolumeCents = 1,000,000` ($10,000.00 GMV), `ratePercentage = 2.0%` → `orderCommissionCents = 20,000¢` ($200.00).
- Total metered commission line items = **$236.00**.

### 3.5 Vouchers & Coupons
- **Paid Vouchers (`is_promotional = false`):** Issuing a batch posts `DR Cash (1010/1020/1030) / CR 2120 Unredeemed Paid Voucher Liability`. Redeeming into a wallet transfers `2120 -> 2100` (minus 1% FX fee to `4520` if cross-currency). Direct invoice settlement posts `DR 2120` (and `VOUCHER_FX_CONVERSION` if cross-currency). Revoking (without cash refund) or expiring posts breakage `DR 2120 / CR 4510` (automated cron `RunVoucherBreakageJob`, advisory lock `424246`).
- **Promotional Vouchers (`is_promotional = true`):** Zero `GL 2120` entry. Credits `non_cash_balance_cents` (`GL 4910` on redemption against an invoice) and generates **zero** partner accruals.
- **Coupons:** `PERCENTAGE` (`percent_off_bps`) or `FIXED`, duration `ONCE` / `REPEATING` (`duration_in_months`) / `FOREVER`, scope `TARIFF` / `ADDON` / `BOTH`, `max_redemptions`, `max_redemptions_per_tenant`, `first_time_only`.

### 3.6 Dunning & Dual-Mode Stripe Auto-Pay
- **Dunning (`dunning_eligible = true` only):** `OPEN -> PAST_DUE -> REMINDER -> INKASO` (Day 14 applies `BILLING_INKASO` hold). Voluntary `DRAFT` checkouts (`PLAN_UPGRADE`, `INSTANT_ADDON`, `APP_SUBSCRIPTION`, `CREDIT_TOP_UP`) never suspend a live store.
- **Mutual Exclusion:** `ListDueForBilling` selects only `billing_mode = 'LOCAL' OR billing_mode IS NULL`. Stripe-managed subscriptions (`STRIPE_SUBSCRIPTION`) sync plan changes in-place (`proration_behavior = "none"`), use `billing_cycle_anchor = current_period_end` when enabling mid-cycle within 1 billing interval, and mark invoices settled outside Stripe via `STRIPE_MARK_PAID_OUT_OF_BAND`.

---

## 4. Partner Earnings, Holdbacks, Refunds & Clawbacks

### 4.1 Eligible Cash Revenue Base
```text
eligibleBase = max(0, (cashPaidCents + cashBackedCreditCents) - taxCents - cashRefundedCents)
```
Promotional credits (`4910`), VAT/sales tax (`2200`), and `WALLET_TOPUP` invoices are **always excluded**.

### 4.2 Tier-1 Referral Commission (`REFERRAL_COMMISSION`)
- Eligible **strictly** on paid `TARIFF_PLAN` invoices (`ORDER_COMMISSION`, `ADDON`, `APP_SUBSCRIPTION`, `WALLET_TOPUP`, `MANUAL` always pay `0%`).
- Requires an `ACTIVE`, signed contract (`partner_contract_acceptances` has `PARTNER` signature, plus `COMPANY_COUNTERSIGN` when required), effective at `settledAt`, within `referral_duration_months` (if configured).
- `commCents = applyBps(eligibleBase, tariff_plan_bps)`
- `usdAmountCents = ComputeBaseCents(commCents, invoiceCurrency, invoiceRate)`
- Posts `DR 5200 Referral Expense / CR 2310 Referral Pending Payable`.

### 4.3 Tier-2 Revenue-Share Investors (`REVENUE_SHARE`)
- Active per-category rates (`tariff_plan_bps`, `order_commission_bps`, `addon_bps`, `app_subscription_bps`, `manual_bps`).
- **Combined cap invariant:** Active `REVENUE_SHARE` bps + max active `REFERRAL_COMMISSION` bps per category cannot exceed `10000` (100%).
- When `expense_deduction_mode == 'NET_OF_REFERRALS'`, Tier-1 referral expense on that invoice is subtracted before applying investor bps.
- **Buyout cap (`royalty_buyout_cap_cents`):** When cumulative `base_earned_cents` reaches the cap (converted to base USD), the final earning is trimmed to `remaining` and the contract auto-transitions `ACTIVE -> CAPPED`.
- Posts `DR 5300 Investor Royalty Expense / CR 2410 Investor Pending Payable`.

### 4.4 `14 + 5 = 19`-Day Holdback, Refunds & Late Clawbacks
- Defaults in `platform_billing_settings`: `invoice_refund_lock_days = 14`, `payout_settlement_buffer_days = 5` (`matures_at = settled_at + 19 days`).
- **Day 0–14 (inside lock):**
  - Full refund cancels `PENDING` accruals (`0` payout).
  - Partial refund prorates VAT (`creditNoteTax = round(invTax * refundAmt / invTotal)`), reduces `earned_cents`, `base_earned_cents`, and `settlement_cents` proportionally.
- **After Day 14:** Routine invoice edits return **`409 Conflict`**. Adjustments require formal Credit Notes (`POST /api/v1/admin/invoices/{id}/refund`). If earnings already matured or were paid, the system records a **`CLAWBACK`** (`GL 1200`) capped per invoice (joined on `credit_notes.invoice_id`).
- **Maturation (`19+ days`):** Moves `PENDING -> AVAILABLE` (`DR 2310/2410 / CR 2320/2420`) and auto-offsets any open clawback deficit (`1200`).
- **Payout Claims:** Require a configured payout destination (`BANK_TRANSFER`, `WIRE`, `MFS`, `WISE`, `PAYPAL`, `CRYPTO_USDT`), freeze an immutable JSONB snapshot + server-side `RateResolver.GetRateOrFail` FX rate, lock currency to the active contract's `settlement_currency`, and enforce `min_payout_cents`.

---

## 5. Deep Dive: `/investors/periods` (Period Close & Dividends)

`/investors/periods` (`DistributionPeriodsPage.tsx`, backed by `InvestorService.PreviewDistributionPeriod` and `CreateAndApprovePeriod` in `internal/service/investor_service.go`) is where Finance (`SUPERADMIN` / `MANAGER`) **closes an accounting period** (`MONTHLY`, `QUARTERLY`, `SEMI_ANNUAL`, or `ANNUAL`) and declares audited net-profit dividends for **`NET_PROFIT_SHARE` equity investors**.

Unlike `REVENUE_SHARE` royalties (which accrue automatically per paid invoice and wait 19 days in holdback), `NET_PROFIT_SHARE` dividends are computed **once per closed period from the General Ledger Trial Balance**, strictly after all refunds, fees, commissions, royalties, and operating expenses are deducted.

```mermaid
flowchart LR
    TB["GL Trial Balance<br/>[period_start, period_end] (USD)"] --> NP["Audited Net Profit<br/>GrossRev - 4900 - 4910<br/>- 5100 - 5200 - 5300 - 6100..6990"]
    NP --> C{"Net Profit > 0<br/>& Signed Contract?"}
    C -- No --> Z["Allocation = 0"]
    C -- Yes --> P["ContractPool = applyBps(NetProfit, profit_payout_ratio_bps)<br/>AllocationUSD = applyBps(ContractPool, equity_bps)"]
    P --> F{"remainingCash - AllocationUSD<br/>>= min_treasury_reserve_cents?"}
    F -- No --> B["reserve_floor_blocked = true<br/>Allocation = 0"]
    F -- Yes --> L["Approve & Lock Period<br/>DR 3100 Retained Earnings<br/>CR 2420 Investor Available Payable"]
    L --> E["investor_earnings: PROFIT_DISTRIBUTION<br/>status = AVAILABLE immediately<br/>(converted to settlement_currency via FX)"]
```

### Exact 4-Step Formula

1. **Aggregate GL Trial Balance in Base USD (`[period_start, period_end]`):**
   ```text
   GrossRevenue      = SUM(4100..4520)  // Tariff, OrderComm, Addon, AppSub, Manual, Breakage, FX Fee
   NetRevenue        = GrossRevenue - Refunds(4900) - NonCashCredits(4910)
   NetProfit         = NetRevenue
                       - GatewayFees(5100)
                       - ReferralExpense(5200)
                       - InvestorRoyalties(5300)
                       - OperatingExpenses(6100..6990)
   ```
   > **Important:** Owner Draws / Founder Dividends (`GL 3200`) are equity distributions, **never** expenses — they do **not** reduce `NetProfit`.

2. **Compute Each Active Signed `NET_PROFIT_SHARE` Contract Allocation:**
   Only contracts with `status = 'ACTIVE'` and at least one recorded row in `partner_contract_acceptances` participate:
   ```text
   ContractPool  = applyBps(NetProfit, contract.profit_payout_ratio_bps)
   AllocationUSD = applyBps(ContractPool, contract.equity_bps)
   ```

3. **Apply Cumulative Minimum Treasury Reserve Floor Guardrail:**
   ```text
   remainingCash = GL(1010 Stripe) + GL(1020 Bank) + GL(1030 MFS)   // live USD clearing total
   reserveBase   = contract.min_treasury_reserve_cents converted to USD (if settlement_currency != USD)
   ```
   Contracts are evaluated sequentially:
   - If `reserveBase > 0 && (remainingCash - AllocationUSD) < reserveBase`: the allocation is blocked (`reserve_floor_blocked = true`, `distribution_cents = 0`).
   - Otherwise `remainingCash -= AllocationUSD`.

4. **Atomic Period Lock, GL Posting & Withdrawable Earnings (`CreateAndApprovePeriod`):**
   - Rejects overlapping windows: checks `investor_distribution_periods WHERE status IN ('APPROVED','LOCKED') AND period_start <= $2 AND period_end >= $1`.
   - Posts balanced journal entry `INVESTOR_PROFIT_DISTRIBUTION_DECLARED`:
     - **DR** `3100 Retained Earnings` = `distributable_pool_cents` (USD)
     - **CR** `2420 Investor Available Payable` = each investor's `AllocationUSD` (tagged with `partner_user_id` & `contract_id`).
   - Inserts `investor_distribution_periods` row with `status = 'LOCKED'`.
   - For each allocation `> 0`, converts `AllocationUSD` to `settlement_currency` using live server FX (`baseToCurrencyCents(AllocationUSD, rate)`), inserts `investor_earnings` (`entry_type = 'PROFIT_DISTRIBUTION'`, `status = 'AVAILABLE'` — immediately withdrawable since the period is already audited), and increments `admin_users.investor_available_cents`.

### Worked `/investors/periods` Numerical Example
- Period: `Q4-2026` (`2026-10-01` → `2026-12-31`), USD base.
- GL Activity:
  - Tariff invoice paid: `$10,000.00` (`4100`) + `$1,000.00` VAT (`2200`) → `$11,000.00` cash into `1010`.
  - Hosting expense recorded: `$2,000.00` (`6100`).
  - Owner Draw recorded: `$1,000.00` (`3200`) → **excluded from Net Profit**.
- Result:
  - `GrossRevenue = $10,000.00` (`1,000,000¢`, VAT excluded).
  - `OperatingExpenses = $2,000.00` (`200,000¢`).
  - `NetProfit = $8,000.00` (`800,000¢`).
- Active signed `NET_PROFIT_SHARE` contract: `profit_payout_ratio_bps = 5000` (50%), `equity_bps = 2000` (20%), `settlement_currency = EUR` (rate `0.92`), `min_treasury_reserve_cents = 0`:
  - `ContractPool = applyBps(800,000, 5000) = 400,000¢` (`$4,000.00`).
  - `AllocationUSD = applyBps(400,000, 2000) = 80,000¢` (`$800.00`).
  - `settlement_cents = round(80,000 * 0.92) = 73,600¢` (`€736.00`).
- **If `min_treasury_reserve_cents = €50,000.00`** (`≈ $54,347.83 > remainingCash`): `reserve_floor_blocked = true`, `distribution_cents = 0`, `distributable_pool_cents = 0`.

### `/investors/periods` API Endpoints
| Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/v1/admin/investors/periods` | `SUPERADMIN`, `MANAGER` | List all closed/locked distribution periods. |
| `POST /api/v1/admin/investors/periods/preview` | `SUPERADMIN`, `MANAGER` | Dry-run audited P&L waterfall and per-contract allocations (no DB write). |
| `POST /api/v1/admin/investors/periods/approve` | `SUPERADMIN`, `MANAGER` | Overlap-checked atomic lock, GL posting (`3100 -> 2420`), and `AVAILABLE` dividend issuance. |
| `GET /api/v1/investor/periods` | `INVESTOR` | Read-only view of closed periods for investor transparency. |

---

## 6. 6-Point GAAP Reconciliation & Team Verification Checklist

`GET /api/v1/admin/accounting/reconciliation` asserts **zero variance (`Var = 0`)** on all 6 invariants:

1. **Trial Balance:** `SUM(base_debit_cents) == SUM(base_credit_cents)`
2. **Accounting Equation:** `Assets == Liabilities + Equity + Net Income`
3. **Partner Sub-Ledger Parity:** `GL 2310/2320/2410/2420 == admin_users` pending/available counters (`GL 2320 == unclaimed_earnings_cents + SUM(open referral_payout_claims.usd_amount_cents)`)
4. **Wallet Bucket Parity (Per-Currency):** `balance_cents == cash_backed_balance_cents + non_cash_balance_cents` across all `credit_accounts`, AND exact per-currency `SUM(cash_backed_balance_cents) == GL 2100` net credit (`SUM(CR - DR)` in transaction minor units)
5. **Sales Tax Parity:** `GL 2200 == GL-posted invoice tax - issued credit note tax`
6. **Paid Voucher Float Parity:** `GL 2120 == base-USD sum of remaining balances on active/partially-redeemed GL-backed PAID vouchers + open invoice paid_voucher_applied_cents holds`

**GL-Backed Platform Treasury & Negative Treasury Guard (`/payouts?tab=PLATFORM_TREASURY`):**
```text
total_liquid_cash_cents       = GL(1010) + GL(1020) + GL(1030)
total_obligations_cents       = SUM(GREATEST(0, CR - DR)) per account across 2100, 2120, 2200, 2310, 2320, 2410, 2420, 2500
free_distributable_cash_cents = total_liquid_cash_cents - total_obligations_cents
available_treasury_cents      === free_distributable_cash_cents
```
- `POST /api/v1/admin/revenue/withdrawals` acquires `pg_advisory_xact_lock('platform_treasury_withdrawal')` before calling `GetTreasurySummaryTx` and rejects any withdrawal when `available_treasury_cents <= 0` or `usd_amount > available_treasury_cents` (preventing overdraft into merchant floats, partner payables, or accrued OpEx).
- In `web-admin`, negative `available_treasury_cents` / `net_platform_income_cents` render in red (`rose-400`), display a deficit breakdown banner, and disable both the **Withdraw Platform Revenue** button and **Withdraw Max**.

**Migration `055` Multi-Contract & Money-Flow Hardening:**
- **Role/Type & Uniqueness Constraints:** `CHECK` pairing `REFERRAL -> REFERRAL_COMMISSION` and `INVESTOR -> REVENUE_SHARE | NET_PROFIT_SHARE`; partial unique index enforcing at most one `ACTIVE` `REFERRAL_COMMISSION` contract per user; partial unique index blocking sibling double-activation of child amendments; `UpdateAdminUser` blocks role changes (`409`) while active/pending contracts or unsettled partner balances exist.
- **Per-Contract Investor Isolation:** `CreatePayoutClaim` / `ProcessPayoutClaim` enforce strict per-contract withdrawable balance (`matured - clawback - paid - open_claims`), scope `CLAIMED` updates and `GL 1200` clawback offsets strictly to `contract_id`, and expose `contract_balances[]` on `GET /api/v1/investor/dashboard`.
- **Separate Paid Voucher Liability (`invoices.paid_voucher_applied_cents`):** Debits `GL 2120` strictly for paid voucher applications and `GL 2100` strictly for cash-backed wallet credit on mixed-channel invoices.
- **Strict Cash/FX Integrity:** Stripe `CREDIT_RECHARGE` posts `DR 1010 / CR 2100` (and reverses on refund); non-cash gift wallet conversions never touch `GL 2100` or manufacture `GL 4520` fees; cross-currency wallet payments (`ApplyCrossCurrencyCredit`) post `WALLET_FX_CONVERSION` + `GL 4520`; manual payment approval posts `MANUAL_PAYMENT_FX_FEE` (`DR Cash / CR 4520`); `AssignAddonByAdmin` creates an `INSTANT_ADDON` invoice settled via wallet/GL (`4300`); `CreateManualInvoice(status="PAID")` posts `OnInvoicePaid`; `platform_expenses.payment_channel` ensures paid expense reversals credit/debit the exact clearing account (`1010`/`1020`/`1030`).

### Verification Commands
```bash
# 1. Quarkus registration, referral onboarding & store provisioning tests
cd ai-cart-api && ./mvnw test -Dtest=RegistrationReferralOnboardingAndProvisioningIntegrationTest

# 2. Go unit + integration suite (includes onboarding, deferred KYC & /investors/periods)
cd ai-cart-subscription && make test-go && make test-integration

# 3. Full local multi-currency end-to-end simulator (38 assertions + 6/6 GAAP balanced)
cd ai-cart-subscription && make reset-financial-data ARGS="--confirm-local-reset" && make simulate-billing

# 4. Web-admin lint, tests & build
cd ai-cart-subscription/web-admin && npm run lint && npm test && npm run build
```

See also: [Billing V2 Invoices, Deferred KYC & Referrals](./billing-invoices-kyc-and-referrals.md) and [Investor Module, Double-Entry Ledger & Partner Contracts](./investor-ledger-and-partner-contracts.md).
