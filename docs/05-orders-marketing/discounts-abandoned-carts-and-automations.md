---
id: discounts-abandoned-carts-and-automations
title: Discounts, Abandoned Cart Recovery, Customer Segments, and Lifecycle Emails
category: 05-orders-marketing
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/discounts
  - /store/[shopId]/orders/abandoned-carts
  - /store/[shopId]/customers
  - /store/[shopId]/customers/segments
  - /store/[shopId]/customers/automations
  - /store/[shopId]/analytics
storefront_routes:
  - /[locale]/(shop)/carts/recover/[token]
  - /[locale]/(shop)/checkout
summary: Explains Hivezar promotional discounts, 3-step abandoned cart recovery automation, rule-based customer segments, GDPR-compliant lifecycle email flows, and store analytics.
keywords:
  - discounts
  - coupons
  - abandoned cart recovery
  - customer segments
  - lifecycle automations
  - post-purchase review
  - win-back
  - gdpr unsubscribe
last_verified: "2026-12-17"
---

## Overview

Hivezar pairs native promotional discounting with built-in retention automation (`ai-cart-api`), allowing merchants to recover lost checkouts, segment buyers dynamically, and run automated lifecycle email flows—all rendered in Hivezar-branded responsive Qute templates with GDPR one-click opt-out support.

## Core Business Logic & Rules

### Discounts & Coupons (`AdminDiscountResource` & `CartResource`)
- Merchants configure promo codes and automatic discounts under `/store/[shopId]/discounts` (`/admin/shop/{shopId}/product/discounts`), scoping rules to specific collections, product variants, and markets.
- Storefront carts evaluate promo codes (`POST /carts/cart/{cartId}/apply-coupon`) and progressive spending/quantity goals (`GET /carts/cart/{cartId}/next-goals`), highlighting eligible products (`/discount-goals/{discountId}/eligible-products`) directly inside the cart drawer.

### Abandoned Cart & Checkout Recovery (`org.aicart.cart.recovery`)
- **Configuration (`abandoned_cart_configs` via `/admin/shop/{shopId}/marketing/abandoned-carts`)**:
  - `enabled` (boolean toggle), `step1_delay_minutes` (default `60`), `step2_delay_minutes` (default `1440` = 24h), `step3_delay_minutes` (default `4320` = 72h), optional `discount_code`, and `include_free_shipping` flag.
- **Detection (`AbandonedCartDetectorService`)**: Triggers when checkout contact capture (`PATCH /carts/cart/{cartId}/contact`) records a customer email or when an authenticated customer's cart sits idle past threshold without order conversion.
- **Execution (`AbandonedCartScheduler` & `RecoveryStepStrategy`)**:
  - Uses `FOR UPDATE SKIP LOCKED` across `abandoned_cart_recoveries` (`SCHEDULED`, `IN_PROGRESS`, `RECOVERED`, `EXPIRED`, `UNSUBSCRIBED`, `SKIPPED_OUT_OF_STOCK`) so clustered instances never send duplicate emails.
  - Before dispatching any step, verifies that (a) the cart has not already converted to an order, (b) the recipient has not unsubscribed, and (c) at least one cart item still has sellable stock (`CartStockValidationService`). Out-of-stock carts transition cleanly to `SKIPPED_OUT_OF_STOCK`.
- **1-Click Recovery (`StorefrontCartRecoveryResource`)**:
  - `GET /store/carts/recover/{token}` restores items into the active session cart using `AbandonedCartRestoreService`, re-validates live stock & prices, applies the configured recovery incentive code automatically, and redirects to `/[locale]/(shop)/checkout`. When checkout completes, `recovered_order_id` and recovery revenue KPIs update automatically.
  - `GET /store/carts/recovery-unsubscribe/{token}` immediately opts the shopper out (`UNSUBSCRIBED`).

### Dynamic Customer Segments (`AdminCustomerSegmentResource`)
- Routes: `/store/[shopId]/customers/segments` backed by `/admin/shop/{shopId}/customers/segments` (`/preview`, `/{segmentId}/export`).
- `CustomerSegmentCriteriaTranslator` compiles typed `SegmentRuleDTO` filters strictly into parameterized SQL predicates (zero arbitrary raw SQL interpolation) across:
  - Total Spend (in integer cents, market currency-aware)
  - Order Count
  - Last Order Days Ago
  - Market / Country
  - Marketing Opt-In status (`marketing_opt_in`)
  - Customer Tier
- Merchants can preview matching customer counts live and export segment CSVs.

### Lifecycle Email Automations (`AdminLifecycleAutomationResource`)
- Routes: `/store/[shopId]/customers/automations` backed by `/admin/shop/{shopId}/customers/automations` (`/{flowType}`, `/logs`).
- Implemented via `LifecycleTriggerStrategy` implementations:
  - `POST_PURCHASE_REVIEW`: Sent *N* days (default `7`) after order fulfillment/delivery linking back to verified-buyer product reviews.
  - `WIN_BACK`: Sent when a prior buyer goes *N* days (default `60`) without ordering, optionally attaching an incentive discount (`discount_id`).
  - `VIP_TIER_UPGRADE`: Sent when a customer reaches a higher Customer Tier milestone.
  - `WELCOME_FOLLOWUP`: Post-registration engagement follow-up.
- **Deduplication & Privacy**:
  - `lifecycle_automation_logs` enforces a unique idempotency constraint on `(shop_id, automation_id, customer_id, reference_id)` so a customer never receives duplicate flow emails for the same trigger.
  - Respects `marketing_opt_in`, includes `List-Unsubscribe` headers, and wires `/store/marketing/unsubscribe/{token}` (`StorefrontLifecycleUnsubscribeResource`).

## Merchant Configuration

1. **Discounts**: Configure promo codes or automatic tiered discounts at `/store/[shopId]/discounts`.
2. **Abandoned Carts**: Enable recovery at `/store/[shopId]/orders/abandoned-carts`, customize Step 1/2/3 delays and optional coupon incentive, and monitor recovery rate % and recovered revenue.
3. **Customer Segments**: Build dynamic audience rules at `/store/[shopId]/customers/segments`, check live preview counts, and export targeted CSV lists.
4. **Lifecycle Flows**: Enable automated Post-Purchase Review, Win-Back, VIP Tier Upgrade, or Welcome flows at `/store/[shopId]/customers/automations`, set delay days and optional subject overrides, and inspect send logs.

## Customer Experience

- Shoppers entering an email during checkout who leave before completing payment receive branded reminder emails in their active storefront locale (`en`, `bn`, `de`, `ar`) displaying saved product cards and a high-contrast **"Resume Checkout"** CTA leading to `/[locale]/(shop)/carts/recover/[token]`.
- Every promotional and lifecycle email includes a single-click unsubscribe link honoring opt-out preferences immediately without requiring login.

## Limits, Constraints & Edge Cases

- **Opt-out enforcement**: Promotional lifecycle flows (`WIN_BACK`, etc.) skip customers with `marketing_opt_in = false` or prior recovery opt-out.
- **No PII placeholders**: All email/segment filter inputs use localized labels—never fake sample PII emails or phone numbers.
- **Zero currency fallback**: Recovery email subtotals and segment spend metrics format amounts strictly in the original cart/shop currency in integer cents.

## FAQ & Troubleshooting

- **Why didn't an abandoned cart email send after Step 1 delay elapsed?**  
  Confirm (1) `enabled = true` in `/orders/abandoned-carts`, (2) the cart captured a valid `email` (`recovery_email`), (3) the cart has not already converted into an order, and (4) at least one item in the cart still has sellable stock.
- **Can a customer receive two Win-Back or Review emails for the same order?**  
  No. `lifecycle_automation_logs` enforces a database unique constraint on `(shop_id, automation_id, customer_id, reference_id)`.
- **How are Abandoned Cart metrics calculated in the dashboard?**  
  `AdminAbandonedCartResource` aggregates sent counts, `RECOVERED` order counts, recovery conversion rate percentage, and recovered order revenue in the shop's currency.
