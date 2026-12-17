---
id: inventory-warehouses-and-stock
title: Multi-Warehouse Inventory, Cart Reservations & Stock Concurrency
category: 02-catalog
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/locations
  - /store/[shopId]/inventory
storefront_routes:
  - /[locale]/checkout
summary: Multi-warehouse stock allocation, checkout inventory reservation windows, automatic warehouse reallocation, and concurrent oversell protection returning HTTP 409 issue details.
keywords:
  - inventory
  - warehouses
  - locations
  - stock validation
  - reservations
  - concurrency
  - oversell protection
last_verified: "2026-12-17"
---

# Multi-Warehouse Inventory, Cart Reservations & Stock Concurrency

## Overview

Hivezar tracks inventory per `WarehouseLocation` (`shopId`-scoped) and protects merchants from overselling during flash sales and concurrent checkouts through checkout-time stock validation, soft inventory reservations, automatic warehouse reallocation, and atomic database locking during order confirmation.

## Core Business Logic & Rules

### Warehouse Allocation & Stock Policy
- Inventory is stored per variant across active `WarehouseLocation` records (`/store/[shopId]/locations`).
- **Availability evaluation (`StockAvailabilityPolicy`)**: Evaluates each variant into clean, non-overlapping states:
  - `DIGITAL` — digital/hybrid items bypassing physical stock gates where configured.
  - `IN_STOCK` — positive available quantity (`sellableStock > 0`).
  - `PREORDER` — zero physical stock allowed when `preorder_release_at` is active.
  - `BACKORDER` — zero physical stock allowed when `allow_backorder = true`.
  - `OUT_OF_STOCK` — unpurchasable (`sellableStock <= 0` without preorder/backorder).

### Checkout Stock Validation & Warehouse Reallocation (`CartStockValidationService`)
- Entering `/checkout` (`GET /carts/cart/{cartId}?checkout=yes`) and creating a payment intent run full stock validation across cart items.
- **Reallocation**: If a previously selected warehouse loses stock, the engine attempts to reallocate available units from another eligible warehouse in the shop and reports `reallocated_warehouses = true`.
- **Reservations**: Active checkout and express-checkout sessions acquire time-limited stock reservations (`reservation_expires_at`), preventing parallel shoppers from claiming the final unit while someone completes payment. Releasing/cancelling express sessions (`/express-cancel`) frees reservations cleanly.
- **HTTP `409 Conflict` Issue Payload**: When requested quantities exceed available inventory, checkout returns structured item-level issues (`cart_item_id`, `product_id`, `variant_id`, `requested_quantity`, `available_quantity`, `status`: `OUT_OF_STOCK` or `INSUFFICIENT_STOCK`) so the storefront displays 1-click **"Update to {available}"** or **"Remove"** buttons inside both Cart Line Items and Checkout.

### Optimistic Locking Resilience
- High-concurrency cart updates (adding items while background tax calculation persists `tax_lines`) are protected against JPA `@Version` optimistic lock conflicts; storefront fetchers retry `409` cart reads cleanly so shoppers never see phantom empty-cart flashes.

## Merchant Configuration

- **Warehouses / Locations** (`/store/[shopId]/locations`): Create and configure fulfillment warehouses and their addresses (also used for origin-based US tax sourcing and shipping profiles).
- **Inventory Management** (`/store/[shopId]/inventory`): View and adjust per-variant stock quantities across locations. Upward stock transitions automatically emit `VariantRestockedEvent` after transaction commit to notify Back-in-Stock waitlist subscribers.

## Customer Experience

- In-stock quantities cap quantity steppers on product cards (`ProductCardBottomAction`) and cart line items.
- If another buyer purchases the last unit right before payment, Checkout highlights the affected item with inline `"Only X left in stock"` / `"Out of stock"` remediation buttons instead of a generic error.

## Limits, Constraints & Edge Cases

- **Unlisted/Draft or 0-stock Physical Variants**: Attempting `POST /carts` with an out-of-stock physical variant (when `allow_backorder = false` and not pre-order) rejects immediately with HTTP `400`.
- **Mixed Physical + Digital Carts**: Physical lines enforce warehouse stock and reservations; digital lines pass through seamlessly.

## FAQ & Troubleshooting

**Q: Why did a customer get a 409 conflict right before paying?**  
A: Another customer claimed or purchased the remaining units in that warehouse while the cart sat idle or after its reservation window expired. The checkout UI displays exact `available_quantity` adjustment actions so the customer can reduce quantity or remove the sold-out item and pay immediately.

**Q: How does stock return if a pending Express Checkout session is closed?**  
A: Calling `POST /carts/cart/{id}/express-cancel` (or letting the reservation TTL expire) releases held units back into sellable inventory.
