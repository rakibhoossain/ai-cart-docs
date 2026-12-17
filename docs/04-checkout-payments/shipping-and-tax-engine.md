---
id: shipping-and-tax-engine
title: Shipping Profiles, Delivery Estimates, and the 249-Country Go Tax Engine
category: 04-checkout-payments
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings/shipping
  - /store/[shopId]/settings/taxes
  - /store/[shopId]/locations
storefront_routes:
  - /[locale]/(shop)/checkout
summary: Explains Hivezar's shipping profiles, zones, localized rates with delivery day estimates, multi-location parcel routing, and the dedicated 249-country Go tax calculation microservice.
keywords:
  - shipping profiles
  - shipping zones
  - min_delivery_days
  - max_delivery_days
  - go tax engine
  - tax calculation
  - vat validation
  - tax_code
  - txcd
last_verified: "2026-12-17"
---

## Overview

Hivezar divides fulfillment calculation into two dedicated subsystems:
1. **Shipping Engine (`ai-cart-api`)**: Manages `ShippingProfile`, `ShippingZone`, `ShippingRate` (with localized translations and estimated delivery day ranges), `WarehouseLocation`, and `OrderParcelCalculatorService` (`ADMIN` order routing).
2. **Go Tax Engine (`ai-cart-tax-service`)**: Dedicated high-performance Go microservice listening on `:8085` (REST HTTP), `:8086` (gRPC), and `:8087` (MCP) acting as the **Single Source of Truth (SSOT)** for all tax rules, rates, category crosswalks, and VAT/GST/TIN ID validation across **249 ISO countries**.

`ai-cart-api` delegates all checkout, cart, and draft-order tax calculations to Go via `GoTaxEngineClient` / `GoTaxCalculationBridgeService`, keeping calculation calls outside DB write locks.

## Core Business Logic & Rules

### Shipping Profiles, Zones & Estimated Delivery (`ShippingRate`)
- **Shipping Profiles (`/store/[shopId]/settings/shipping`)**: Merchants can define a general store shipping profile plus custom product-specific profiles (`AdminShippingProfileResource` / `AdminShippingProductResource`) so fragile, heavy, or free-shipping items use dedicated rules.
- **Shipping Zones & Localized Rates**: Each profile contains geographic `ShippingZone` entries and `ShippingRate` rules (weight-based, price-based, flat, or courier-calculated), plus per-locale rate titles via `ShippingRateTranslation`.
- **Delivery Estimates**: Each `ShippingRate` includes `min_delivery_days` and `max_delivery_days` (`0..365`, validated in integer days). Checkout and shipping rate pickers display formatted delivery windows (e.g., `2-4 business days`) without inventing arbitrary dates.
- **Multi-Location Parcel Calculation (`OrderParcelCalculatorService`)**: Splits or routes fulfillment across configured `WarehouseLocation` sites based on stock availability and shop routing rules (`/store/[shopId]/settings/routing`).

### Go Tax Engine (`ai-cart-tax-service`) — SSOT Rules
- **249 Countries & Verification Status**: Tracks `249` ISO countries/jurisdictions (`145 LIVE_API_VERIFIED`, `104 PENDING_AUTHORITY_IMPORT`) backed by a 2-stage collector/processor SQLite pipeline—zero manual seed hacks.
- **Tax Categories & Crosswalks**: Supports **685** `STRIPE_TXCD` codes and **3,219** `AVATAX` codes joined by **197** official taxonomy crosswalks (`GET /api/v1/tax/categories`). Products and `DraftOrderItem` rows link via `tax_code` (`txcd_*`).
- **Strategy Math (`POST /api/v1/tax/calculate`)**:
  - Supports **inclusive** vs. **exclusive** tax calculation modes aligned with `Market.TaxDisplayMode`.
  - Executes multi-jurisdiction math strategies: `NORMAL` (additive rates), `HARMONIZED` (combined HST/national+regional), and `COMPOUNDED` (tax on tax, such as Quebec/provincial compounding).
  - Applies **Hamilton largest-remainder reconciliation** in integer cents so summed line-item and shipping taxes match the order total tax to the exact cent with zero rounding drift.
- **Tax ID Validation (`115` Countries + EC VIES)**: Validates merchant and B2B buyer VAT/GST/TIN numbers format-by-format across 115 countries, with live **EC VIES** lookup for EU reverse-charge eligibility.
- **Tax Overrides & Exemptions**: Shop tax settings (`/store/[shopId]/settings/taxes`), `product_exemptions`, and `DraftOrder.tax_exempt` feed into calculation inputs while still passing through the Go Tax Engine bridge for consistent auditing.

## Merchant Configuration

1. **Shipping Setup** (`/store/[shopId]/settings/shipping`):
   - Create/edit shipping profiles and assign specific products if needed.
   - Add zones by country/region and create shipping rates with price, conditions, translations, and `min_delivery_days` / `max_delivery_days`.
2. **Locations & Routing** (`/store/[shopId]/locations`, `/store/[shopId]/settings/routing`):
   - Configure warehouse addresses and order fulfillment priority rules.
3. **Tax Setup** (`/store/[shopId]/settings/taxes`):
   - Manage tax registrations (validated against the 115-country / VIES validator), tax display behavior, and regional overrides referencing the `/api/v1/tax/tree` country hierarchy.

## Customer Experience

- When entering a shipping address at `/[locale]/(shop)/checkout` or inside Express Checkout wallets, Hivezar resolves matching `ShippingZone` rates across required warehouses, displays rate names in the shopper's active locale alongside estimated delivery days (`min_delivery_days`–`max_delivery_days`), and calculates exact destination tax (`subtotal`, `shipping`, and `tax_lines`) via `ai-cart-tax-service`.
- For B2B buyers supplying a valid EU VAT number or exempt draft quote, eligible tax rates drop appropriately with audit trails preserved on the order's `tax_lines`.

## Limits, Constraints & Edge Cases

- **Estimated delivery bounds**: `min_delivery_days` and `max_delivery_days` accept `0..365` (`max >= min` when both are provided).
- **Digital-only carts**: Skip shipping rate selection (`requiresShipping == false`), while still evaluating destination tax on digital goods using billing/market jurisdiction via `ai-cart-tax-service`.
- **gRPC -> HTTP Resilience**: `ai-cart-api` attempts gRPC (`:8086`) first and falls back to REST HTTP (`:8085`) automatically if gRPC transport is temporarily unavailable, without holding JPA DB transactions open during network I/O.

## FAQ & Troubleshooting

- **Why do I see `[gRPC] Tax engine unreachable, falling back to REST` in Quarkus logs?**  
  Ensure `ai-cart-tax-service` is running on both `:8085` (REST) and `:8086` (gRPC). When gRPC is down or firewalled, `ai-cart-api` falls back to HTTP `:8085` if `:8085` is up; if both are unreachable, tax calculation fails rather than silently returning fake taxes.
- **How are penny/cent rounding mismatches avoided between line items and order tax total?**  
  `ai-cart-tax-service` applies **Hamilton's largest-remainder method** across line items in integer cents so sum of line tax cents always equals invoice tax cents.
- **Why does shipping not appear for a product at checkout?**  
  Verify the product is either `DIGITAL` (intentionally shipping-free) or assigned to a `ShippingProfile` that has an active `ShippingZone` covering the shopper's shipping country and cart weight/price range.
