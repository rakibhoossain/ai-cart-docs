---
id: plans-billing-and-quotas
title: Subscription Plans, Multi-Currency Tariffs, Storage Buckets & Resource Quotas
category: 01-platform
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /account/billing
  - /account/kyc
  - /store/[shopId]/settings
  - /store/[shopId]/settings/apps
  - /store/[shopId]/media
storefront_routes:
  - /store-unavailable
summary: Billing System V2 architecture across ai-cart-subscription (Go) and ai-cart-api (Quarkus), multi-currency plan and addon pricing, composable multi-reason tenant/shop holds, ISO-4217 minor-unit math, byte-exact storage quotas, and public vs. private Cloudflare R2 storage buckets.
keywords:
  - subscriptions
  - billing v2
  - tariffs
  - multi-currency
  - storage quota
  - private bucket
  - enforcement holds
  - kyc
  - r2
last_verified: "2026-12-20"
---

# Subscription Plans, Multi-Currency Tariffs, Storage Buckets & Resource Quotas

## Overview

Hivezar strictly separates **commercial subscription billing** (`ai-cart-subscription` in Go) from **runtime commerce enforcement** (`ai-cart-api` in Quarkus via read-side snapshot tables). Under Billing System V2, access control, invoicing, deferred KYC, and quota enforcement follow fail-closed multi-tenant guarantees.

## Core Business Logic & Rules

### Control Plane (`ai-cart-subscription`) vs. Data Plane (`ai-cart-api`)
- **`ai-cart-subscription` (Control Plane)** owns:
  - Plans, tariffs, addons, and app catalogs (`app_catalog`, `app_plans`, `plan_prices`, `addon_prices`, `app_plan_prices`).
  - **Strict same-currency onboarding**: New tenants select their currency from active tariff currencies and receive the lowest-price active plan in that exact currency (no USD fallback; returns `422` if missing).
  - **Tenant currency lock**: Organization currency cannot be changed (`409 business.tenant.currency.locked`) once a subscription snapshot or billing history exists.
  - **Separated invoice categories**: `TARIFF_PLAN`, `ORDER_COMMISSION`, `ADDON`, `APP_SUBSCRIPTION`, `WALLET_TOPUP`, and `MANUAL`.
  - **Dual-mode billing**: `LOCAL` vs. `STRIPE_SUBSCRIPTION` (mutually exclusive — the Go renewal worker filters `WHERE billing_mode = 'LOCAL'`).
  - **Transactional Outbox Sync**: State transitions push signed snapshots over `@InternalSecurity` into Quarkus `public.tenant_subscription_snapshots` and `public.shop_app_snapshots`.
- **`ai-cart-api` (Data Plane)** reads those local snapshots with zero network hops during normal requests via `TenantQuotaService` and `AccessEnforcementService`.

### Composable Multi-Reason Holds (Tenant & Shop)
- **Tenant holds (`tenant_enforcement_holds`)**: `BILLING_INKASO`, `SUBSCRIPTION_EXPIRED`, `KYC_EXPIRED`, `ADMIN_SUSPENDED`, `FRAUD_HOLD`, `CHARGEBACK_HOLD`.
  - Derived precedence: `HARD_SUSPENDED` > `BILLING_FROZEN` > `KYC_RESTRICTED` > `ACTIVE`.
  - Auto-lift is strictly scoped: paying an `INKASO` invoice lifts **only** `BILLING_INKASO` and never clears manual `ADMIN_SUSPENDED`, `FRAUD_HOLD`, or `CHARGEBACK_HOLD`.
- **Shop holds (`shop_enforcement_holds`)**: `MERCHANT_PAUSED`, `KYC_EXPIRED`, `ADMIN_SUSPENDED`.
  - Derived `shops.access_status`: `ADMIN_SUSPENDED` > `KYC_ARCHIVED` > `PAUSED` > `ACTIVE`.
  - `KYC_VERIFIED` auto-restores **only** shops held for `KYC_EXPIRED`, never touching `ADMIN_SUSPENDED` or `MERCHANT_PAUSED` shops.
- **Cross-stack enforcement**:
  - Storefront (`ai-cart`): Returns branded HTTP **`503 Service Unavailable`** (`/store-unavailable`) with `Retry-After: 3600`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex, nofollow`. `/robots.txt` returns `Disallow: /`. Unknown domains still return `404`.
  - Public APIs, cart `confirmOrder`, draft quotes, hosted order payments, API keys, and outbound webhooks are blocked/paused while a store or tenant is unavailable.
  - Merchant dashboard writes return `403 business.store.read_only` under account holds (reads remain allowed; `MERCHANT_PAUSED` still permits merchant preparation writes).
  - Self-recovery uploads (`KYC`, `MANUAL_PAYMENT`) through `/admin/media/presign-tenant` remain exempt from block/quota checks so blocked merchants can resolve holds.

### ISO-4217 Minor-Unit Money Math
All monetary values are stored in integer minor units with ISO-4217 exponent awareness (`0` decimals for `JPY`/`KRW`/`VND`/`CLP`, `3` decimals for `KWD`/`BHD`/`OMR`/`JOD`/`TND`, `2` decimals default) across Go (`internal/pkg/money`), `web-admin`, and `ai-cart-dashboard`. No read, display, email, invoice, or payment path ever defaults missing currency to `"USD"`.

### Public vs. Private Cloudflare R2 Storage & Byte-Exact Quota Tracking
1. **Public CDN Bucket (`assets`)**: Public product images, theme assets, CSS, fonts, and `.well-known` verification files.
2. **Private Bucket (`PRIVATE_BUCKET_NAME=storage`)**: `DigitalAsset`, `TENANT_DOCUMENT` (KYC), `INVOICE_*` PDFs, and `MANUAL_PAYMENT` proofs. Served exclusively via short-lived presigned URLs.
3. **Byte-Exact Quota Accounting (`TenantQuotaService`)**:
   - Tracks `storage_used_bytes` (exact `BIGINT`) alongside `storage_used_mb` across both `file_storage` and `digital_assets`.
   - Enforces `trialEndsAt` and `currentPeriodEnd` in `isSubscriptionActive`.
   - Caps add-on consumption independently (`available = max(0, monthlyLimit - monthlyUsed) + max(0, addonLimit - addonUsed)`) so overflow never shrinks next month's base allowance.
   - Uses atomic `INSERT ... ON CONFLICT (tenant_id) DO NOTHING` for counter creation and keyset-paginated batches of 100 in `reconcileAllTenants`.
   - Excludes archived shops (`archived_at IS NULL`) from active shop count.

## Merchant Configuration

- **Billing Overview** (`/account/billing`): Displays current plan with status badge and accurate `/mo` or `/yr` suffix (or explicit **No Active Plan** when no tariff exists — never `"Free Trial"`, `"Free Plan"`, or fake `∞` quotas), multi-currency-grouped overdue invoices including `REMINDER` and `INKASO`, order commission card with live **Estimate** breakdown dialog (`GET /admin/subscription/commission-estimate`), Auto-Pay mode control (with `Scheduled` badge when deferred), active add-ons, credit wallet balances, and direct payment actions.
- **KYC Verification** (`/account/kyc`): Deferred for pure trial users (`kyc_required = false`, `kyc_deadline_at = NULL`, zero KYC banners). Creating the first store (`POST /internal/tenants/{tenantId}/kyc-required`) or initiating the first paid plan, add-on, or wallet top-up purchase monotonically sets `kyc_required = true` and starts a single 20-day grace window. Pending reviews (`PENDING`) pause auto-archival.

## Limits, Constraints & Edge Cases

- **No-Active-Plan State**: Add-on purchase triggers are disabled when no active tariff exists, and quotas show `0` rather than `∞` (unlimited sentinel `-1` applies only to active plans).
- **Downgrade Quota Enforcement & Pay-Before-Activate**: Plan changes validate live `TenantUsageCounter` metrics against target plan limits (`subscription.downgrade.quota_exceeded` blocks downgrades whenever shops, products, storage, or any other capped resource exceeds the lower tier). Upgrades requiring payment beyond wallet balance stay on the current plan via a `DRAFT` checkout invoice (`target_plan_id`) and activate only once settled. Proration credit is strictly capped to the net actually-paid tariff amount on the current cycle.
- **Order Commission Accuracy & Live Estimate**: `getTenantConsumption` computes billable volume strictly in contracted `commission_currency` / `sub.currencyCode` (fail-closed if missing/invalid FX) across placed orders in the `created_at` `[start, end)` window regardless of payment status (excluding cancelled orders unless `include_cancelled_orders = true`), subtracting refunds and gift card redemptions (`gift_card_paid_cents`). Merchants can inspect live current-cycle accrued fees via `GET /admin/subscription/commission-estimate` (backed by Go `GET /tenant/subscription/paywall-cycle`).
- **Single-File Limit**: Media uploads enforce `MediaService.MAX_SINGLE_FILE_BYTES`; `.well-known` files cap at `65,536` bytes.
- **Self-Recovery Uploads**: `KYC` and `MANUAL_PAYMENT` presigns require strict tenant key prefixes (`tenants/{tenantId}/payments/manual/`) and reject raw HTTP URLs.

## FAQ & Troubleshooting

**Q: Why did my store return HTTP 503 instead of 404?**  
A: An active hold (billing `INKASO`, expired subscription, expired KYC, admin suspension, or merchant pause) returns SEO-safe `503 Service Unavailable` with `Retry-After: 3600` and `noindex` so search engines do not permanently de-index your domain.

**Q: Why did paying my overdue invoice not lift my store suspension?**  
A: Paying an overdue `INKASO` invoice automatically lifts only `BILLING_INKASO`. If an independent `ADMIN_SUSPENDED`, `FRAUD_HOLD`, `CHARGEBACK_HOLD`, or `KYC_EXPIRED` hold is also active, it must be resolved separately via KYC approval or Support.
