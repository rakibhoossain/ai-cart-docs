---
id: orders-fulfillment-couriers-and-returns
title: Orders, Manual Fulfillment, Courier Integrations, Returns, and Refunds
category: 05-orders-marketing
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/orders
  - /store/[shopId]/settings/courier
storefront_routes:
  - /[locale]/(shop)/orders/[id]
  - /[locale]/(shop)/orders/[id]/pay
  - /[locale]/(shop)/account/orders
summary: Documents Hivezar order lifecycle states, manual order creation, multi-courier shipment dispatch and webhooks, customer returns, and refunds including gift-card/wallet restoration.
keywords:
  - orders
  - fulfillment
  - couriers
  - pathao
  - redx
  - steadfast
  - dhl
  - ups
  - returns
  - refunds
last_verified: "2026-12-17"
---

## Overview

Hivezar manages post-purchase order orchestration across `AdminOrderResource`, `AdminOrderFulfillmentResource`, `AdminCourierResource`, `AdminReturnResource`, `AdminRefundResource`, and storefront `OrderResource`.

Orders record immutable integer-cent pricing snapshots (`subtotal_cents`, `shipping_cents`, `tax_cents`, `discount_cents`, `total_cents`) and currency metadata (`currency_code`), receive sequential invoice numbers via `ShopOrderSequence`, dispatch outbound `order.*` webhooks, and integrate with both regional and global shipping couriers.

## Core Business Logic & Rules

### Order Creation, Sequences & Statuses
- **Online & Manual Orders**: Live orders originate from cart checkout (`CartConversionService`), draft order conversion (`DraftOrderService`), or manual dashboard creation (`AdminOrderService` at `/orders/new`).
- **Sequential Invoice Numbering**: Every live order consumes the next `ShopOrderSequence` counter cleanly per shop (`DraftOrder` quotes do not consume sequence numbers until converted).
- **Fulfillment Lifecycle (`FulfillmentStatusEnum`)**:
  `UNFULFILLED`, `PARTIALLY_FULFILLED`, `FULFILLED`, `IN_PROGRESS`, `ON_HOLD`, `DELIVERED`, `RETURNED`, `PARTIALLY_RETURNED`, `CANCELED`, `PARTIALLY_REFUNDED`, and `NOT_REQUIRED` (used automatically for digital-only items).
- **Digital Auto-Issuance**: When an order becomes `PAID`, `OrderService` generates `DigitalDeliveryGrant` access tokens for digital/hybrid items and issues per-unit gift card codes (`issueGiftCardsForPaidOrder`) for gift-card products.

### Courier Integrations (`CourierAdapter` & `AdminCourierResource`)
Hivezar includes 10 built-in courier adapters under `org.aicart.courier.adapter`:
- **International & European Couriers**: `DHL`, `UPS`, `GLS`, `Swiss Post`, `Packeta` (`Pactic` pickup point resolution via `/carts/pickup-points/pactic/{courierId}`), and `Shipcloud`.
- **Bangladesh Domestic Couriers**: `Pathao`, `RedX`, and `Steadfast`.
Capability interfaces split courier functionality cleanly following ISP: `ShipmentProvider`, `ChargeCalculatorProvider`, `LocationHierarchyProvider` (`stores`, `cities`, `zones`, `areas`), `PickupPointProvider`, and `PickupStoreProvider`.
- Merchants dispatch shipments via `POST /admin/shop/{shopId}/couriers/orders/{orderId}/courier/{courierId}/shipment`, inspect multi-warehouse parcel splits (`/orders/{orderId}/parcel-summary`), cancel tracking (`/tracking/{trackingId}/cancel`), and receive real-time courier status updates via `CourierWebhookResource` (`/courier-webhook/{shopId}/{provider}`).

### Returns (`ReturnStatusEnum`) & Refunds (`AdminRefundResource`)
- **Returns**: Handled under `/admin/shop/{shopId}/orders/{orderId}/returns` and storefront `/orders/{orderId}/returns` (plus `/orders/{orderId}/return-link`), transitioning through `REQUESTED`, `IN_PROGRESS`, `CLOSED`, and `CANCELLED`.
- **Refunds**: Created and processed under `/admin/shop/{shopId}/orders/{orderId}/refunds` (`/refundable-payments` inspects refundable payment captures). Refunding orders paid partially or fully by `GiftCard` restores credited balance back to the originating gift card via `GiftCardService`; wallet and card gateway refunds credit back to the originating customer wallet or gateway payment intent.

### Guest Tracking, Invoicing & Payment Links
- Storefront `OrderResource` provides order tracking (`GET /orders/track`), order lookup (`GET /orders/{orderId}`), and unified hosted payment endpoints (`/orders/{orderId}/payment-methods`, `/create-payment-intent`, `/confirm-payment`) supporting either an authenticated customer JWT or a valid HMAC `?token=...` guest access link.
- Merchants can email Hivezar-branded PDF/HTML payment invoices (`POST /admin/shop/{shopId}/orders/{orderId}/invoice/send`) or click **Copy Payment Link** directly from `PaymentSummaryCard` on the order details page.

## Merchant Configuration

1. **View & Manage Orders**: Navigate to `/store/[shopId]/orders` to filter orders, review payment logs (`AdminOrderLogResource`), fulfill items from assigned warehouses, print invoices, initiate returns/refunds, or create manual orders.
2. **Connect Couriers**: Open **Settings > Courier** (`/store/[shopId]/settings/courier`) to activate DHL, UPS, GLS, Packeta, Pactic, Shipcloud, Swiss Post, Pathao, RedX, or Steadfast credentials and sync city/zone/pickup locations.

## Customer Experience

- Authenticated customers inspect past orders, tracking numbers, return requests, digital download links, and "Buy Again" buttons under `/[locale]/(shop)/account/orders`.
- Guest shoppers access their order status, invoice payment link (`/[locale]/(shop)/orders/[id]/pay?token=...`), return portal, or digital download portal (`/[locale]/(shop)/orders/[id]/downloads?token=...`) via tokenized links sent in Hivezar-branded confirmation emails.

## Limits, Constraints & Edge Cases

- **Unpaid order expiration vs. net terms**: `UnpaidOrderExpirationScheduler` cancels expired unpaid orders automatically unless `order.payment_due_at` is set to a future date.
- **Invalid guest tokens**: Passing a malformed or expired `?token=...` query parameter on `/orders/{orderId}` or `/orders/{orderId}/downloads` rejects the request cleanly with `400`/`403` (`business.*` i18n keys) without leaking order PII.
- **COD restrictions**: Orders created from carts containing digital/hybrid products or gift cards disallow COD (`CodAdapter`) at checkout.

## FAQ & Troubleshooting

- **Why didn't a `Fulfillment` shipment create on Pathao/Steadfast/DHL?**  
  Ensure courier credentials are active in `/store/[shopId]/settings/courier`, the destination city/zone/area hierarchy is resolved cleanly (for Bangladesh domestic carriers), and `parcel-summary` shows valid item weights.
- **What happens to order fulfillment status for a purely digital order?**  
  Once paid, digital orders automatically resolve to `FulfillmentStatusEnum.NOT_REQUIRED` rather than remaining stuck in `UNFULFILLED`.
- **How are split-tender gift card + card refunds handled?**  
  Gift card tender is restored back onto the `GiftCard` ledger (`GiftCardTransaction`), while external card payment captures are refunded through the corresponding `PaymentGatewayAdapter`.
