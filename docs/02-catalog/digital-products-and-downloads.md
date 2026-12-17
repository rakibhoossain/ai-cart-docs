---
id: digital-products-and-downloads
title: Digital Products, Private R2 Storage & Signed Order Downloads
category: 02-catalog
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/products
  - /store/[shopId]/orders
storefront_routes:
  - /[locale]/orders/[id]/downloads
  - /[locale]/account/downloads
summary: End-to-end lifecycle of DIGITAL and HYBRID products, private R2 bucket isolation, atomic download quota/expiry enforcement, order-scoped email links, and admin grant management.
keywords:
  - digital products
  - digital downloads
  - digital_assets
  - digital_download_grants
  - private bucket
  - signed url
  - cod blocked
last_verified: "2026-12-17"
---

# Digital Products, Private R2 Storage & Signed Order Downloads

## Overview

Hivezar natively supports **Digital** (`DIGITAL`) and **Hybrid** (`HYBRID` — physical product bundled with downloadable files) products. Digital files are uploaded directly to a private Cloudflare R2 bucket (`PRIVATE_BUCKET_NAME=storage`), never exposed on any public CDN URL, and unlocked automatically once payment completes via tokenized, quota-enforced short-lived signed links.

## Core Business Logic & Rules

### Fulfillment Types & Checkout Behavior
- **`PHYSICAL`**: Standard physical shipping, inventory, and COD eligibility.
- **`DIGITAL`**: Bypasses physical warehouse stock caps; **if all items in a cart are `DIGITAL`, `CartShippingRequirementService` sets `requires_shipping = false`**, skipping shipping address and shipping rate selection during checkout.
- **`HYBRID`**: Requires shipping for the physical item while also issuing digital download grants once paid.
- **Cash on Delivery (COD) Restriction**: COD is automatically excluded (`CartShippingRequirementService.isCodAllowed`) and cleared if previously selected whenever a cart contains `DIGITAL`, `HYBRID`, or Gift Card items, preventing uncollectible/unpaid fulfillment leaks.

### Private Bucket Storage & Quota (`DigitalAssetDeliveryService`)
- Presign upload (`POST /admin/shop/{shopId}/digital-assets/product/{productId}/presign`) stores assets under `shops/{shopId}/digital-assets/{assetId}/...` inside the **private R2 bucket** (`PRIVATE_BUCKET_NAME=storage`).
- Registration (`POST /admin/shop/{shopId}/digital-assets`) validates file size (`<= MediaService.MAX_SINGLE_FILE_BYTES`), checks and increments `TenantQuotaService` storage quota, and persists per-asset limits (`max_downloads` nullable integer, `expiry_days` nullable integer).
- Deleting a digital asset deletes both the database row, decrements tenant storage usage, and removes the R2 object from the private bucket.

### Automatic Grant Issuance & Dual Download Resolution
Once an order reaches `PaymentStatusEnum.PAID`:
1. **`issueGrantsForPaidOrder(order)`** idempotently creates `digital_download_grants` rows (unique per `order_item_id + digital_asset_id`) with a 256-bit cryptographically random hex `download_token`, copied `max_downloads`, and calculated `expires_at`.
2. Sends `digital_downloads_ready` (HTML + TXT) email linking every file directly to **`/orders/{order.id}/downloads?token={downloadToken}`** (supporting both guest buyers and logged-in buyers seamlessly).
3. **Two Clean Resolution Endpoints** sharing `consumeGrant(...)` with `PESSIMISTIC_WRITE` row locking:
   - **Order-Scoped Email Resolution (`POST /orders/{orderId}/downloads/{token}/resolve`)**: Matches `shopId + orderId + downloadToken`, enabling 1-click guest and customer downloads directly from email without requiring sign-in or leaking unrelated customer orders. Mismatched `orderId` returns HTTP `404`.
   - **Authenticated Customer Library (`GET /customer/downloads` & `POST /customer/downloads/{token}/resolve`)**: Strictly scoped to authenticated customers whose `grant.customerId` matches their JWT subject (`403 Forbidden` otherwise).
4. **Atomic Enforcement (`consumeGrant`)**: Checks `order.paymentStatus == PAID`, `!grant.revoked`, `expiresAt > now` (if set), and `downloadsUsed < maxDownloads` (if set), then increments `downloadsUsed += 1`, updates `lastDownloadedAt`, and returns a **short-lived (300-second) signed R2 GET URL**.

## Merchant Configuration

- **Attach Digital Files** (`/store/[shopId]/products`): Set Product Fulfillment Type to `Digital` or `Hybrid`, upload one or more files (optionally pinned to a specific variant), and set optional **Max Downloads** and **Expiry Days**.
- **Manage Order Download Grants** (`/store/[shopId]/orders`): On Order Detail, inspect `downloads_used`, revoke/unrevoke access, reset download counters, regenerate tokens, or re-enable expired grants.

## Customer Experience

- **Email Link (`/orders/[id]/downloads?token=...`)**: Works immediately for both guest checkout buyers and signed-in customers in 1 click, displaying the resolved file name, live usage badge (`used / max downloads used` or `Unlimited`), and expiration date. Signed-in customers also see a `"View all downloads"` shortcut to `/account/downloads`.
- **Customer Account Library (`/account/downloads`)**: Signed-in shoppers view all paid digital purchases in one place. Opening `/account/downloads?token=...` highlights the matching file card and resolves via the authenticated endpoint.

## Limits, Constraints & Edge Cases

- **Unpaid Draft / Manual Orders**: Grants are never issued or downloadable until `paymentStatus == PAID` (`business.digital.download.unpaid`).
- **Concurrent Requests**: `LockModeType.PESSIMISTIC_WRITE` on `digital_download_grants` prevents concurrent clicks from bypassing `max_downloads`.
- **Variant-pinned vs. Product-wide Assets**: Assets with `variant_id = null` apply to all variants of the product; assets with a specific `variant_id` unlock only when that variant is purchased.

## FAQ & Troubleshooting

**Q: Why is Cash on Delivery missing at checkout for an ebook?**  
A: Hivezar disables COD automatically whenever a cart includes `DIGITAL`, `HYBRID`, or Gift Card items so digital entitlements cannot be granted on unpaid cash orders.

**Q: A customer hit their download limit or lost their link — how do I help them?**  
A: Open their order in `/store/[shopId]/orders`, locate Digital Download Grants, and click **Reset Usage** (or extend expiry / regenerate token). Remember regenerating a token invalidates the old URL.
