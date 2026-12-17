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
  - /store/[shopId]/settings
  - /store/[shopId]/settings/apps
  - /store/[shopId]/media
storefront_routes: []
summary: Segregated billing architecture in ai-cart-subscription, multi-currency plan and addon pricing, public vs. private Cloudflare R2 storage buckets, and unified TenantQuotaService enforcement.
keywords:
  - subscriptions
  - billing
  - tariffs
  - multi-currency
  - storage quota
  - private bucket
  - r2
last_verified: "2026-12-17"
---

# Subscription Plans, Multi-Currency Tariffs, Storage Buckets & Resource Quotas

## Overview

Hivezar strictly separates **commercial subscription billing** (handled by `ai-cart-subscription` in Go) from **runtime commerce enforcement** (handled by `ai-cart-api` via read-side snapshot tables). Every tenant has resource quotas (storage, AI tokens, products, staff, etc.) enforced synchronously against PostgreSQL usage counters.

## Core Business Logic & Rules

### Control Plane (`ai-cart-subscription`) vs. Data Plane (`ai-cart-api`)
- **`ai-cart-subscription` (Control Plane)** owns:
  - Plans, tariffs, addons, and app catalogs (`app_catalog`, `app_plans`, `plan_prices`, `addon_prices`, `app_plan_prices`).
  - **Multi-currency pricing**: Base prices are never embedded on plan/addon master rows; instead, 1-to-many currency price rows store `(plan_id, currency)` in integer `price_cents` (no silent `"USD"` fallback).
  - Customer invoices, KYC verification documents, credits, coupons, and Stripe/manual subscription renewals.
  - **Transactional Outbox Sync**: State transitions push signed snapshots over `@InternalSecurity` into Quarkus `public.tenant_subscription_snapshots` and `public.shop_app_snapshots`.
- **`ai-cart-api` (Data Plane)** reads those local snapshots with zero network hops during normal requests via `TenantQuotaService`.

### Public vs. Private Cloudflare R2 Storage & Quota Tracking
Hivezar uses two distinct R2 buckets:
1. **Public CDN Bucket (`assets`)**: Stores public product photography, theme thumbnails, CSS, fonts, and `.well-known` verification files (`file_storage` rows).
2. **Private Bucket (`PRIVATE_BUCKET_NAME=storage`)**: Stores sensitive files that must **never** be publicly downloadable via CDN URL:
   - `DigitalAsset` (`digital_assets`) — purchased downloadable files.
   - `TENANT_DOCUMENT` — merchant KYC verification files.
   - `INVOICE_*` — generated invoice PDFs.
   - `MANUAL_PAYMENT` — customer bank transfer / manual payment proof uploads.
- **Short-Lived Presigned Downloads**: Files in the private bucket are served exclusively through authorized presigned download URLs generated on demand by `ai-cart-media-process` (for example, `POST /admin/media/presign-tenant-download` in `ai-cart-api` with 120-second URL expiry and strict tenant/shop key prefix validation).
- **Unified Quota Accounting (`TenantQuotaService`)**: Storage consumption reconciles across **both** `file_storage` (including `well_known` entries) and `digital_assets`. Both uploads check `assertCanUseStorage(tenantId, sizeBytes)` before confirming creation and decrement storage cleanly on deletion.

## Merchant Configuration

- **Subscription & Billing**: Workspace Owners manage plan upgrades, currency selection, invoices, KYC uploads, and addons from billing/subscription settings.
- **Storage Management** (`/store/[shopId]/media`, `/store/[shopId]/products`): Deleting unused media assets or digital assets immediately frees quota in `TenantUsageCounter`.

## Customer Experience

Customers never interact with tenant billing; however, their digital downloads and payment receipts inherit the private-bucket security model (temporary signed URLs rather than leakable static CDN paths).

## Limits, Constraints & Edge Cases

- **Blocked or Suspended Snapshots**: When `tenant_subscription_snapshots.is_blocked = true` or `status IN ('SUSPENDED', 'CANCELLED', 'EXPIRED')`, `TenantQuotaService` blocks write/consumption operations with localized errors (`business.subscription.blocked` / `business.subscription.required`).
- **Single-File Limit**: Media uploads enforce `MediaService.MAX_SINGLE_FILE_BYTES`, while `.well-known` files cap at `65,536` bytes.
- **Strict Key Prefix Enforcement**: Private presign endpoints reject raw HTTP/HTTPS CDN URLs and cross-tenant keys with HTTP `400 Bad Request`.

## FAQ & Troubleshooting

**Q: Can I leak my digital download PDFs or KYC files by guessing the public CDN URL?**  
A: No. Digital assets, invoices, KYC documents, and manual payment proofs are stored exclusively in the private `storage` bucket (`PRIVATE_BUCKET_NAME=storage`), unreachable from the public CDN domain, and require server-validated short-lived R2 signatures.

**Q: Does deleting a product's digital file free up my plan storage quota?**  
A: Yes. `DigitalAssetDeliveryService.deleteAsset` decrements `TenantUsageCounter` via `tenantQuotaService.decrementStorage(...)` and deletes the R2 key from the private bucket.
