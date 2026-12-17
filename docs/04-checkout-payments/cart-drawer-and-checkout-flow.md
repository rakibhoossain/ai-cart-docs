---
id: cart-drawer-and-checkout-flow
title: Cart Drawer, Stock Reservations, and Checkout Flow
category: 04-checkout-payments
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings
  - /store/[shopId]/discounts
storefront_routes:
  - /[locale]/(shop)/checkout
  - /[locale]/(shop)/orders/[id]
summary: Covers the storefront cart drawer conversion features, server-side financial calculation, optimistic locking resilience, inventory reservation, and full checkout validation flow.
keywords:
  - cart drawer
  - checkout
  - free shipping bar
  - gift wrap
  - order notes
  - upsells
  - cart merge
  - optimistic lock
last_verified: "2026-12-17"
---

## Overview

Hivezar's cart and checkout engine combines a high-converting slide-out cart drawer on the storefront with a transactional server-side checkout pipeline in `ai-cart-api`. Per-shop checkout and drawer preferences live in the normalized `shop_checkout_settings` table (entity `ShopCheckoutSettings`), rather than crowding the core `shops` table.

Every monetary total (line subtotals, gift wrap fees, discounts, shipping, tax, gift card redemptions, wallet credit, and gateway fees) is computed strictly in **integer cents** in the active cart/market currency with zero hardcoded `"USD"` fallbacks.

## Core Business Logic & Rules

### Cart Drawer Settings (`ShopCheckoutSettings`)
The normalized `shop_checkout_settings` record controls cart drawer conversion widgets per shop:
- `cart_show_shipping_bar` (`boolean`, default `true`): Enables the free-shipping progress bar inside the cart drawer and cart summary.
- `cart_free_shipping_threshold_cents` (`bigint`, nullable): Optional explicit threshold in integer cents; when `null`, `DefaultFreeShippingThresholdResolver` derives eligibility dynamically from active `ShippingProfile` / `ShippingRate` rules.
- `cart_enable_order_notes` (`boolean`, default `true`): Allows shoppers to save special delivery instructions or gift notes directly on the cart.
- `cart_enable_gift_wrap` (`boolean`, default `false`): Enables an optional gift-wrap checkbox.
- `cart_gift_wrap_fee_cents` (`bigint`, default `0`): Flat fee added in integer cents by `GiftWrapFeeSyncService` when gift wrap is toggled on.
- `cart_upsell_collection_id` (`uuid`, nullable): Collection ID whose in-stock products render in the drawer upsell strip (`GET /carts/cart/{cartId}/upsells`).

### Cart Lifecycle & Endpoints (`CartResource`)
Key storefront cart endpoints under `/carts`:
- `GET /carts/cart/{cartId}` and item mutations (`POST`, `PATCH /carts/cart/{cartId}/update-quantity/{itemId}`, `DELETE /carts/cart/{cartId}/delete/{itemId}`).
- `PATCH /carts/cart/{cartId}/extras`: Persists customer order notes and gift-wrap selection, triggering `GiftWrapFeeSyncService`.
- `PATCH /carts/cart/{cartId}/contact`: Captures buyer email during checkout before payment (which also feeds eligible carts into `AbandonedCartDetectorService`).
- `POST /carts/merge` and `POST /carts/cart/{cartId}/merge-guest`: Merges a guest `cart_session` cart into an authenticated customer account upon login.
- `GET /carts/cart/{cartId}/next-goals` and `GET /carts/cart/{cartId}/discount-goals/{discountId}/eligible-products`: Powers progressive discount threshold bars inside the cart drawer.
- `POST /carts/cart/{cartId}/apply-coupon`, `DELETE /carts/cart/{cartId}/remove-coupon`, and `POST /carts/cart/{cartId}/apply-discount`: Evaluates coupon and automatic discount eligibility.
- `POST /carts/cart/{cartId}/validate-checkout`: Final pre-payment stock, shipping, payment method, and pricing sanity check.
- `POST /carts/cart/{cartId}/create-payment-intent` and `POST /carts/cart/{cartId}/confirm`: Initiates gateway payment intents or completes order placement via `CartConversionService`.

### Digital vs. Physical Fulfillment Classification
`CartShippingRequirementService` determines shipping requirements dynamically:
- `requiresShipping(cart)` returns `false` only when the cart is non-empty and **every** item has `fulfillment_type = DIGITAL` (skipping shipping address & courier selection).
- `hasDigitalOrPrepaidOnlyItems(cart)` returns `true` if **any** item is `DIGITAL`, `HYBRID`, or `is_gift_card = true`. Whenever this is true, offline **Cash on Delivery (COD)** is automatically excluded from available checkout payment methods—even for mixed carts containing both physical and digital items.

### Concurrency & External Tax Calls
External tax gRPC/HTTP calls to `ai-cart-tax-service` run **outside** long-held database lock windows, and cart tax/total updates handle `@Version` optimistic lock contention gracefully so rapid add-to-cart and drawer interactions never leave the UI out of sync with the database.

## Merchant Configuration

1. Open **Settings** in the merchant dashboard (`/store/[shopId]/settings`) to configure **Cart Drawer & Checkout Settings**:
   - Toggle **Show Free Shipping Bar** and optionally enter a **Free Shipping Threshold**.
   - Toggle **Enable Order Notes**.
   - Toggle **Enable Gift Wrap** and set the **Gift Wrap Fee** using the currency-aware `PriceInput` (stored as integer cents).
   - Select an **Upsell Collection** to display cross-sell items inside the cart drawer.
2. Configure Shipping Profiles and Payment Methods before launching checkout so shipping rates and payment options appear cleanly at `/checkout`.

## Customer Experience

- Clicking **Add to Cart** on a product card or product page opens the slide-out cart drawer immediately so the customer can inspect quantity, free-shipping progress, gift wrap toggle, order note input, and upsell recommendations without a blocking toast covering the **Proceed to Checkout** button. Toast notifications are reserved for actions where the drawer does not open.
- If a product has multiple variants (`needsVariantSelectionModal`), storefront quick-add opens a variant selector dialog rather than silently adding the first SKU.
- On `/[locale]/(shop)/checkout`:
  1. Shopper enters contact email (or signs in—guest cart automatically merges).
  2. Physical/hybrid carts collect shipping address and select a shipping rate (`POST /carts/cart/{cartId}/delivery-methods`). Digital-only carts skip shipping selection.
  3. Shopper optionally applies coupon codes, a digital gift card, or store credit wallet balance.
  4. Shopper selects an eligible payment method (or completes Express Checkout) and confirms order creation.

## Limits, Constraints & Edge Cases

- **Mixed physical + digital carts**: Shipping address and shipping rates *are* required (for the physical items), while **COD is disabled** (because of the digital/gift-card item).
- **Optimistic stock reservations**: Checkout holds warehouse allocations during confirmation; if stock drops before final payment confirmation, `CartStockValidationService` returns `HTTP 409` with line-level stock adjustments so the UI refreshes rather than overselling.
- **Zero currency fallback**: `cart_free_shipping_threshold_cents` and `cart_gift_wrap_fee_cents` inherit the active shop/market currency. Missing currency formatting falls back to a plain decimal number, never `"USD"`.
- **Buy Again**: `POST /carts/cart/buy-again/{orderId}` reloads items from a past order into the current cart while re-checking live stock and current catalog prices.

## FAQ & Troubleshooting

- **Why is Cash on Delivery missing at checkout?**  
  Verify whether any item in the cart is `DIGITAL`, `HYBRID`, or a Gift Card (`is_gift_card = true`), or whether the active `ShippingRate` / `Courier` restricts COD. Digital or prepaid-only items force online prepaid payment methods.
- **Why did the cart drawer appear empty right after adding an item?**  
  Check browser cookies/headers for `cart-session` / `X-Shop-Id` / `X-Market-Id` mismatch or inspect Quarkus logs for optimistic lock (`StaleObjectStateException`) or Go Tax Engine connectivity (`:8085` / `:8086`).
- **Why didn't the free shipping bar use my custom amount?**  
  If `cart_free_shipping_threshold_cents` is set to a positive integer in `shop_checkout_settings`, it overrides automatic rate resolution; clearing it delegates threshold detection back to `DefaultFreeShippingThresholdResolver`.
