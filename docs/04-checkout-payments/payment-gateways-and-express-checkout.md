---
id: payment-gateways-and-express-checkout
title: Payment Gateways, Express Checkout, and Gateway Fees
category: 04-checkout-payments
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings/payment
storefront_routes:
  - /[locale]/(shop)/checkout
  - /[locale]/(shop)/orders/[id]/pay
summary: Details Hivezar's supported payment gateway adapters, per-market payment fees, express wallet checkout (Apple Pay, Google Pay, Stripe Link, PayPal Express), and unified hosted order payment links.
keywords:
  - stripe
  - paypal
  - sslcommerz
  - revolut
  - cod
  - wallet
  - express checkout
  - apple pay
  - google pay
  - market payment fee
last_verified: "2026-12-17"
---

## Overview

Hivezar abstracts payment providers behind `PaymentGatewayAdapter` implementations in `ai-cart-api`. Merchants configure credentials, enabled wallets, domain verification files, and optional per-market surcharges at `/store/[shopId]/settings/payment`.

Storefront checkout, PDP express buy buttons, cart drawer express buttons, and hosted order/draft-quote payment links (`/orders/[id]/pay?token=...`) all share the same underlying payment intent, verification, and fee calculation services.

## Core Business Logic & Rules

### Supported Payment Providers
`ai-cart-api` implements six `PaymentGatewayAdapter` providers:
- **Stripe** (`StripeAdapter`): Card payments (`PaymentElement`), Express Checkout (`PaymentRequestButton` / `ExpressCheckoutElement` for Apple Pay, Google Pay, and Stripe Link), and webhook confirmation. Supports Stripe automatic/manual intent capture and refunds.
- **PayPal** (`PayPalAdapter`): Standard checkout and PayPal Express wallet flows, order capture, webhook validation (`PayPalWebhookHandler`), and refunds.
- **SSLCommerz** (`SSLCommerzAdapter`): Regional gateway primarily serving Bangladesh (`BDT`) and international cards/mobile banking via `SSLCommerzWebhookHandler`.
- **Revolut** (`RevolutAdapter`): Revolut Pay / card acquiring adapter.
- **Customer Wallet** (`WalletAdapter`): Internal multi-currency store credit ledger (`CustomerWallet` / `WalletTransaction`) usable as standalone payment or split tender alongside an external gateway.
- **Cash on Delivery (COD)** (`CodAdapter`): Offline pay-on-delivery option. Automatically hidden whenever `CartShippingRequirementService.hasDigitalOrPrepaidOnlyItems(cart)` is `true` (digital products, hybrid products, or gift cards).

### Per-Market Payment Method Fees (`MarketPaymentMethodFee`)
- Merchants can attach fixed (`cents`) or percentage surcharges per `Market` and `PaymentMethod`.
- Switching payment methods at checkout (`POST /carts/cart/{cartId}/update-payment-method`) recalculates gateway-specific fees while strictly preserving non-gateway fees (such as shipping and gift wrap).

### Express Checkout Architecture (`ExpressCheckoutQuoteService`)
Express wallets (Apple Pay, Google Pay, Stripe Link, PayPal Express) execute via dedicated endpoints in `CartResource`:
- `POST /carts/express-session`: Supports instant **Buy Now** directly from a product detail page (`product_id` + `variant_id`) without altering the shopper's main cart prematurely, locking short-lived stock reservations and returning initial totals + intent client secret.
- `POST /carts/cart/{cartId}/express-session`: Launches express checkout from the cart drawer or `/checkout`.
- `POST /carts/cart/{cartId}/express-quote`: Called dynamically inside the wallet sheet whenever the shopper changes shipping address or shipping option (`ExpressCheckoutQuoteRequest`). Recalculates tax via Go Tax Engine (`:8086` gRPC / `:8085` HTTP) and shipping rates in integer cents **outside** database transactions, returning live `ExpressShippingOptionDTO` options and updated gateway intent amounts.
- `POST /carts/cart/{cartId}/express-cancel`: Cleanly releases express-session reservations and cancels dangling intents if the shopper dismisses the wallet sheet.

### Unified Hosted Order Payment (`/orders/[id]/pay`)
Existing unpaid orders, manual orders, and converted Draft Orders share `OrderResource` payment endpoints:
- `GET /orders/{orderId}/payment-methods`
- `POST /orders/{orderId}/create-payment-intent`
- `POST /orders/{orderId}/confirm-payment`
Both authenticated customers (`JWT`) and guests with a valid signed HMAC payment query parameter (`?token=...`) can pay securely without mandatory account login.

## Merchant Configuration

1. Go to **Settings > Payment** (`/store/[shopId]/settings/payment`).
2. Add a payment provider (`Stripe`, `PayPal`, `SSLCommerz`, `Revolut`, `COD`, etc.) with API credentials.
3. **Edit** the saved payment method to configure advanced options (hidden during initial creation and shown dynamically when applicable):
   - Toggle **Apple Pay** / **Google Pay** / **Stripe Link** or **PayPal Express**.
   - Upload Apple Pay domain association file (stored in R2 under `shops/{shopId}/well-known/{originalFileName}` and tracked as `FileStorage` with `file_type = "well_known"`).
   - Configure per-market payment fees (`MarketPaymentMethodFee`).

## Customer Experience

- On `/[locale]/(shop)/products/[slug]`, `/cart` drawer, and `/[locale]/(shop)/checkout`:
  - Eligible devices/browsers display **Apple Pay**, **Google Pay**, **Link**, or **PayPal Express** buttons.
  - Selecting or switching shipping addresses inside Apple Pay / Google Pay updates shipping rates and taxes in real time before final biometric/wallet confirmation.
- For manual invoices or draft quotes, clicking the emailed **"Pay Now"** button opens `/[locale]/(shop)/orders/[id]/pay?token=...` directly with all enabled store payment gateways.

## Limits, Constraints & Edge Cases

- **Apple Pay domain verification requires Edit mode**: Well-known association file upload is only exposed when **editing** an existing payment method, after the provider record exists.
- **No `"USD"` fallback on payment intents**: Gateway amounts and currency codes strictly come from the resolved `Market` / `Order` currency. If a provider does not support the active market currency (e.g., an unsupported currency passed to a regional gateway), gateway validation rejects the method rather than silently substituting `"USD"`.
- **Unpaid order auto-expiration vs. payment terms**: `UnpaidOrderExpirationScheduler` cancels stale unpaid orders unless `order.payment_due_at` is set to a future timestamp (such as Net-7 / Net-30 draft quotes).
- **Split tender order**: When Wallet credit or Gift Card balance partially covers an order, the remaining net balance (`amountDueCents`) is passed to the selected online payment gateway.

## FAQ & Troubleshooting

- **Why is Apple Pay not showing on my custom domain?**  
  Ensure: (1) Apple Pay is enabled on the edited Stripe payment method, (2) the domain association file was uploaded via Payment Settings (not hardcoded in `shop_domains`), and (3) `https://<your-domain>/.well-known/apple-developer-merchantid-domain-association` returns `HTTP 200 OK`.
- **Why does PayPal/Stripe card field load after an initial step?**  
  Gateway client secrets/payment elements mount only after `create-payment-intent` validates cart stock, calculates taxes/fees, and confirms a non-zero remaining balance after wallet/gift-card deductions.
- **Can a customer pay with Wallet + Card on the same order?**  
  Yes. Wallet balance or gift card credit can cover part of the order total, and the selected card/Express gateway collects the remaining balance.
