---
id: gift-cards-and-store-credit-wallet
title: Digital Gift Cards and Multi-Currency Customer Wallet
category: 04-checkout-payments
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/gift-cards
  - /store/[shopId]/customers
  - /store/[shopId]/settings
storefront_routes:
  - /[locale]/(shop)/checkout
  - /[locale]/(shop)/account/wallet
summary: Explains digital gift card issuance, checkout redemption, refund restoration, store credit wallet balances, and configurable cross-currency wallet conversion fees.
keywords:
  - gift card
  - store credit
  - wallet
  - wallet_conversion_fee_bps
  - GiftCardService
  - issueGiftCardsForPaidOrder
  - split tender
  - refund restoration
last_verified: "2026-12-17"
---

## Overview

Hivezar separates **Digital Gift Cards** (transferable prepaid codes tied to an order or merchant grant) from the **Customer Wallet** (persistent account-bound multi-currency store credit). Both work as payment tender during checkout, support partial/split tender alongside external gateways, and maintain immutable transaction ledgers.

Cross-currency wallet conversion fee rate is configurable per shop via `ShopCheckoutSettings.walletConversionFeeBps` (stored in basis points `bps`, default `100` = `1.00%`).

## Core Business Logic & Rules

### Digital Gift Cards (`GiftCard` & `GiftCardTransaction`)
- **Code format & hashing**: `GiftCardCodeService` generates high-entropy human-readable codes, storing a masked `last_4` / prefix alongside a salted cryptographic hash so full raw codes are shown only at issuance.
- **Merchant Manual Issuance (`GiftCardService.issueGiftCard`)**: Merchants can issue promotional or paid gift cards from `/store/[shopId]/gift-cards` with an explicit initial value (entered in the shop's currency using `<PriceInput />`), optional recipient email, recipient name, personal note, and optional expiration date.
- **Storefront Gift Card Product Purchase (`OrderService.issueGiftCardsForPaidOrder`)**:
  - Products flagged `is_gift_card = true` skip physical shipping (`requires_shipping = false`) and exclude COD (`hasDigitalOrPrepaidOnlyItems`).
  - Once the order transitions to `PAID`, `OrderService.issueGiftCardsForPaidOrder` iterates `item.quantity` times per gift-card line item and issues **one digital gift card per purchased unit** valued at `item.priceCents` in the order's currency (`currencyCode`), emailing the code(s) to `order.email` using the Hivezar-branded Qute template.
  - *Note on recipient customization*: Currently, storefront PDP gift-card purchases deliver issued codes to `order.email` (the buyer's checkout email). Separate recipient email delivery and scheduled send dates exist on merchant-issued gift cards in `GiftCardService`.
- **Checkout Application & Split Tender (`CartResource`)**:
  - `POST /carts/cart/{cartId}/gift-card/apply` validates balance, active status, expiration, and currency compatibility, attaching the gift card deduction to the cart (`DELETE /carts/cart/{cartId}/gift-card` removes it).
  - Deductions are recorded atomically with row-level locks (`GiftCardTransaction`) during order confirmation so concurrent checkouts cannot double-spend a card's balance.
- **Refund Restoration**: When an order paid partially or fully via gift card is refunded (`AdminRefundResource`), `GiftCardService` restores the refunded gift-card portion back onto the originating `GiftCard` ledger rather than forcing manual cash payout.
- **Redeeming a Gift Card to Customer Wallet (`redeemToWallet`)**: Signed-in customers can redeem an active gift card directly into their personal `CustomerWallet`, marking the gift card depleted (`0` remaining balance) and crediting the wallet ledger.

### Multi-Currency Customer Wallet & Conversion Fee
- **Single-balance / multi-currency ledger**: A customer's wallet holds balances by currency (`CustomerWallet`). If the wallet's currency matches the checkout or target currency, redemption is `1:1` with `0` conversion fee.
- **Cross-currency conversion (`ShopCheckoutSettings.walletConversionFeeBps`)**:
  - Stored in `shop_checkout_settings.wallet_conversion_fee_bps` (`0..2500` bps, i.e., `0.00%` to `25.00%`; default `100` = `1.00%`).
  - When converting credit between currencies (or redeeming a gift card in a different currency via `GiftCardService.redeemToWallet`), `ai-cart-api` converts using active shop `Currency` exchange rates and applies the configured fee factor (`10000 - walletConversionFeeBps` / `10000` with `RoundingMode.HALF_UP`) cleanly in integer cents.

## Merchant Configuration

1. **Manage Gift Cards** at `/store/[shopId]/gift-cards`:
   - View active, disabled, depleted, and expired gift cards alongside full audit transactions.
   - Click **Issue Gift Card** to create a code with an integer-cent value (`<PriceInput />` locked to the shop/market currency), optional expiry date, and recipient details.
   - Disable or re-enable compromised gift cards at any time.
2. **Sell Gift Cards as Products**: Create a product under `/store/[shopId]/products` marked as a Gift Card product (`is_gift_card = true`) with variants representing denominations (e.g., `25`, `50`, `100`).
3. **Configure Wallet Conversion Fee**: In **Settings** (`/store/[shopId]/settings`), adjust **Wallet Currency Conversion Fee (bps)** between `0` (`0%`) and `2500` (`25%`).

## Customer Experience

- **At Checkout (`/checkout`)**:
  - Customers can check balance / apply a gift card code alongside coupon discounts.
  - Logged-in customers can also toggle **Apply Wallet Balance** to pay part or all of the order with store credit.
- **In Account Portal (`/[locale]/(shop)/account/wallet`)**:
  - Customers view wallet balances, credit/debit history (refunds, loyalty credits, redemptions), and can convert an unredeemed gift card code permanently into their account wallet.

## Limits, Constraints & Edge Cases

- **Conversion fee bounds**: `wallet_conversion_fee_bps` is strictly clamped between `0` bps (`0%`) and `2500` bps (`25%`).
- **Prepaid-only rule**: Purchasing a gift card product cannot be paid via Cash on Delivery (`COD`).
- **Multi-unit gift card orders**: Buying quantity `3` of a 50-unit gift card product generates **3 distinct gift card codes** (each worth `50` in minor units = `5000` cents), not one `150` card.
- **Expiration & Disabled Cards**: Applying an expired or merchant-disabled gift card returns a localized `BusinessException` error without leaking partial balance details to unauthorized callers.

## FAQ & Troubleshooting

- **Can a gift card be combined with a promotional discount code?**  
  Yes. Promotional discounts reduce the order subtotal/shipping first, and gift card credit acts as payment tender toward the remaining payable total.
- **If a customer buys 2 gift cards on the storefront for friends, where are the codes sent?**  
  `OrderService.issueGiftCardsForPaidOrder` currently sends all issued codes to `order.email` (the purchaser's checkout email) once payment is captured; the buyer can forward individual codes, or merchants can issue direct recipient-addressed cards from `/store/[shopId]/gift-cards`.
- **Why was a slightly smaller amount credited when converting wallet USD/EUR/BDT?**  
  Cross-currency wallet conversions deduct the shop's configured `walletConversionFeeBps` (default `100` bps = `1%`) on top of the active `Currency.currencyRate` conversion.
