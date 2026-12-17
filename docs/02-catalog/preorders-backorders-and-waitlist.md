---
id: preorders-backorders-and-waitlist
title: Pre-Orders, Backorders & Back-in-Stock Waitlist
category: 02-catalog
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/products
  - /store/[shopId]/inventory/waitlist
  - /store/[shopId]/settings
storefront_routes:
  - /[locale]/products/[slug]
  - /[locale]/restock/unsubscribe
summary: How Pre-Order release dates/localized notes, Backorder stock policies, and the Back-in-Stock Notify-Me waitlist with automated restock alerts work.
keywords:
  - pre-order
  - backorder
  - back-in-stock
  - waitlist
  - notify me
  - restock alert
  - localized preorder notes
last_verified: "2026-12-17"
---

# Pre-Orders, Backorders & Back-in-Stock Waitlist

## Overview

When physical inventory hits `0`, Hivezar gives merchants three conversion-preserving paths: **Pre-Orders** (upcoming release date + note), **Backorders** (continue selling while awaiting replenishment), or **Back-in-Stock Waitlist** ("Notify Me When Available" with automatic email alerts when stock returns).

## Core Business Logic & Rules

### Pre-Order & Backorder Policy (`StockAvailabilityPolicy`)
- Each variant stores `allow_backorder` (`boolean`), `preorder_release_at` (`TIMESTAMPTZ`), and `preorder_note` (`VARCHAR(240)`).
- **Localized Pre-Order Notes**: Per-language translations of `preorder_note` are stored on `product_translations.variant_preorder_notes` (`JSONB` keyed by variant ID, non-null default `'{}'::jsonb`) and resolved dynamically on storefront responses according to the shopper's active locale.
- **Purchasability**: Variants with `stock <= 0` remain purchasable (`PREORDER` or `BACKORDER`) through add-to-cart, checkout stock validation, and order placement, while normal `stock <= 0` variants without pre-order or backorder return `OUT_OF_STOCK` and reject cart additions (`400`).

### Back-in-Stock Waitlist (`BackInStockSubscriptionService`, `BackInStockNotificationDispatcher`)
- **Deduplicated Pending Subscriptions**: `back_in_stock_subscriptions` enforces a partial unique index `ux_bis_pending_shop_variant_email` on `(shop_id, variant_id, lower(email)) WHERE status = 'PENDING'`, preventing duplicate pending entries while allowing shoppers to subscribe again after a previous alert was sent.
- **Already-in-Stock Guard**: Subscribing to a variant with `available > 0` throws `business.stock.already.available`.
- **Automatic Restock Threshold Policy (`RestockNotificationPolicy`)**:
  - Inventory increases across adjustment, return restock, and cancellation stock release fire `VariantRestockedEvent` after transaction commit (`AFTER_SUCCESS`).
  - Notifications dispatch only when `previousAvailable <= 0` and `newAvailable >= shop.restock_alert_min_quantity` (default `1`), avoiding false-positive blasts from single accidental adjustments.
- **Atomic Claiming**: `BackInStockNotificationDispatcher` claims `PENDING` subscribers atomically (`FOR UPDATE SKIP LOCKED`), marks them `NOTIFIED` with `notified_at`, and sends localized `back_in_stock_alert` emails priced in each subscriber's `market_id` + `locale`.
- **1-Click Unsubscribe**: Every alert email and subscription carries a unique `unsubscribe_token` handled at `GET/POST /store/back-in-stock/unsubscribe` and `/[locale]/restock/unsubscribe`.

## Merchant Configuration

- **Configure Pre-Order / Backorder** (`/store/[shopId]/products`): Toggle **Allow Backorder**, set **Pre-Order Release Date & Time** (`<DateTimeInput clearable />`), and enter default + translated **Pre-Order Notes**.
- **Waitlist Demand Insights** (`/store/[shopId]/inventory/waitlist`): Monitor most-requested out-of-stock SKUs, filter `PENDING` vs. `NOTIFIED` requests, view recoverable revenue in shop currency integer cents, or remove entries.
- **Restock Minimum Threshold** (`/store/[shopId]/settings`): Set `restock_alert_min_quantity` (minimum stock units required before automated restock alerts trigger).

## Customer Experience

- **Pre-Order / Backorder**: Product page, Quick View, Sticky Cart Bar, and Cart lines show `Pre-order` (with formatted `preorder_release_at`) or `Backorder` badges, localized `preorder_note`, and `"Pre-Order Now"` / `"Backorder Now"` CTA text.
- **Notify Me When Available**: Selecting an `OUT_OF_STOCK` variant automatically replaces the buy button with `<BackInStockForm />` (pre-filled for signed-in customers; inline validated email field for guests without fake PII placeholders).

## Limits, Constraints & Edge Cases

- Rate limiting protects public `/store/back-in-stock/subscribe` endpoints per shop/IP/email against spam.
- Waitlist emails format variant prices strictly in the subscriber's recorded market currency (never falling back to `"USD"`).

## FAQ & Troubleshooting

**Q: Why didn't restocking 1 returned unit email my 50 waitlist subscribers?**  
A: Check `restock_alert_min_quantity` in General Shop Settings (`/store/[shopId]/settings`). If configured to a higher threshold (e.g. `5`), restock alerts intentionally wait until stock meets or exceeds that minimum.

**Q: Do shoppers get emailed twice if two admins adjust inventory at the same second?**  
A: No. `FOR UPDATE SKIP LOCKED` claims rows atomically and `VariantRestockedEvent` runs strictly `AFTER_SUCCESS`.
