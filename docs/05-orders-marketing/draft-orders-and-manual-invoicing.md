---
id: draft-orders-and-manual-invoicing
title: Draft Orders (B2B Quotes) and Unified Hosted Invoice Payment
category: 05-orders-marketing
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/orders/drafts
  - /store/[shopId]/orders
storefront_routes:
  - /[locale]/(shop)/quotes/[token]
  - /[locale]/(shop)/orders/[id]/pay
summary: Covers Hivezar Draft Orders for B2B wholesale, phone, WhatsApp, and social DM quotes—supporting custom non-catalog line items, tax exemptions, Net-N payment terms, idempotent order conversion, and guest-safe pay links.
keywords:
  - draft orders
  - b2b quotes
  - custom line items
  - tax_exempt
  - payment_due_at
  - DraftOrderService
  - quotes token
  - manual invoice
last_verified: "2026-12-17"
---

## Overview

While `/orders/new` (`AdminOrderService`) creates an immediate live `Order`, `/store/[shopId]/orders/drafts` adds a dedicated **Draft Order** quote layer (`draft_orders` and `draft_order_items`) designed for B2B negotiations, custom wholesale deals, WhatsApp/Instagram DM orders, and Net-7 / Net-30 invoiced sales.

Draft Orders do **not** burn sequential `ShopOrderSequence` invoice numbers, pollute live `orders` revenue analytics, fire `order.created` webhooks, or permanently lock inventory until converted into a real `Order`.

## Core Business Logic & Rules

### Draft Lifecycle & Data Model (`DraftOrder` & `DraftOrderItem`)
- **Statuses**: `OPEN`, `INVOICE_SENT`, `COMPLETED`, and `CANCELLED`.
- **Custom Non-Catalog Line Items**: `DraftOrderItem` supports both catalog product/variant links (`product_id`, `variant_id`) and freeform **custom line items** (`is_custom_item = true`, custom `title`, `sku`, `custom_unit_price_cents`, `tax_category_code`)—which convert cleanly onto `order_items` when paid.
- **Quotes Without Inventory Pollution**: Stock is not deducted permanently while a draft sits in `OPEN` or `INVOICE_SENT`; merchants can optionally set an expiring hold (`reserve_inventory_until`).
- **Tax Calculation & Exemptions (`DraftOrderCalculationService`)**: Reuses `GoTaxCalculationBridgeService` (`ai-cart-tax-service`) and `OrderFinancialCalculator` so draft tax previews match live checkout to the exact integer cent—while honoring per-draft `tax_exempt = true` overrides for VAT-exempt B2B deals.
- **Payment Terms (`payment_due_at`)**: Supports configurable due dates via shadcn Calendar. When converted to an `Order`, `payment_due_at` transfers to `orders.payment_due_at` so `UnpaidOrderExpirationScheduler` does **not** prematurely cancel Net-7 / Net-30 invoices after 24 hours.

### Idempotent Conversion & Unified Payment Flow
- **Admin Actions (`AdminDraftOrderResource` at `/admin/shop/{shopId}/draft-orders`)**:
  - `POST /{draftId}/send-invoice`: Sends Hivezar-branded `payment_invoice.html` email with a signed guest quote URL (`/quotes/{paymentToken}`) and sets status to `INVOICE_SENT`.
  - `GET /{draftId}/payment-link`: Returns the shareable hosted quote/payment link for quick copying into WhatsApp or email.
  - `POST /{draftId}/convert`: Manually converts the draft to an awaiting-payment live `Order`.
  - `POST /{draftId}/mark-paid`: Confirms offline cash/bank transfer, converts the draft to an `Order` idempotently, and records manual payment capture.
- **Storefront Quote Portal (`StorefrontDraftOrderResource` at `/store/draft-orders`)**:
  - `GET /store/draft-orders/{paymentToken}` returns the public quote summary.
  - `POST /store/draft-orders/{paymentToken}/proceed-to-payment` acquires a pessimistic lock (`SELECT ... FOR UPDATE`), assigns the next `ShopOrderSequence` invoice number, resolves or creates the `Customer`, deducts variant stock, marks the draft `COMPLETED` with `converted_order_id`, emits `draft_order.completed`, and returns `{ order_id, pay_url }` pointing straight to **`/[locale]/(shop)/orders/[id]/pay?token=...`**.
  - Repeating `proceed-to-payment` or clicking **Convert** twice is strictly **idempotent**: it returns the existing `converted_order_id` instead of creating duplicate orders.

## Merchant Configuration

1. Open **Orders > Drafts** (`/store/[shopId]/orders/drafts`) and click **Create Draft Order**.
2. Add catalog variants via the shared variant selector modal and/or add **Custom Items** with arbitrary price and tax code.
3. Configure optional **Discount** (with reason), **Shipping Method Label & Fee**, **Customer Email & Shipping Address**, **`Tax Exempt`**, **Reserve Inventory Until**, and **`Payment Due Date`**.
4. Either click **Send Invoice**, **Copy Payment Link**, or **Mark as Paid**.

## Customer Experience

- A buyer receiving a quote link clicks **`/[locale]/(shop)/quotes/[token]`**, reviews itemized pricing, taxes, payment due date, and notes (supplying shipping details if omitted on the draft), and clicks **Proceed to Payment**.
- Hivezar seamlessly converts the quote and redirects into the unified **`/[locale]/(shop)/orders/[id]/pay?token=...`** payment page supporting Stripe, PayPal, SSLCommerz, Revolut, Wallet, or configured Express Wallets without requiring account creation.

## Limits, Constraints & Edge Cases

- **No currency fallback**: `draft_orders.currency_code` is `NOT NULL` and strictly pinned to the selected market/shop currency—never defaulting to `"USD"`.
- **Expired stock check on conversion**: Because `OPEN` drafts do not hold inventory indefinitely, if catalog stock runs out before the buyer pays, `convertToOrder` rejects conversion cleanly with a stock validation error rather than overselling.
- **Single payment UI**: Quote checkouts never spawn a separate payment component; all gateway processing happens through `/orders/[id]/pay?token=...`.

## FAQ & Troubleshooting

- **What is the difference between Creating an Order (`/orders/new`) and a Draft Order (`/orders/drafts`)?**  
  `/orders/new` immediately creates a live `Order` (allocating an invoice sequence number and impacting active orders/inventory). `/orders/drafts` creates a preliminary quote with optional custom non-catalog items, tax exemption, and future due dates that converts to a real `Order` only when paid or explicitly converted.
- **Can a buyer click the quote payment link twice?**  
  Yes. `DraftOrderService.convertToOrder` uses row locking so repeated clicks return the already-created `Order` and resume payment on `/orders/[id]/pay?token=...`.
- **Will Hivezar auto-cancel an unpaid Net-30 Draft Order?**  
  Unconverted `OPEN`/`INVOICE_SENT` drafts are never cancelled by `UnpaidOrderExpirationScheduler`, and once converted, `orders.payment_due_at` shields the invoice from 24-hour expiration until after the configured due date passes.
