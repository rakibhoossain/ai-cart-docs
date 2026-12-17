---
id: markets-multi-currency-and-pricing
title: Markets, Multi-Currency Catalogs, Price Rounding, and B2B Pricing
category: 04-checkout-payments
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/markets
  - /store/[shopId]/catalogs
  - /store/[shopId]/settings/tiers
storefront_routes:
  - /[locale]/(shop)
summary: Covers Hivezar Markets (country/language/currency mapping), dynamic vs. manual exchange rates, MarketPriceRounding, tax display modes, B2B catalogs, and customer tier pricing.
keywords:
  - markets
  - multi-currency
  - MarketPriceRounding
  - rounding_method
  - TaxDisplayMode
  - catalogs
  - exchange_rate_type
  - customer tiers
  - zero usd fallback
last_verified: "2026-12-17"
---

## Overview

Hivezar is built from the ground up for cross-border global commerce. **Markets** (`/store/[shopId]/markets`) partition a merchant's target countries into localized buying experiences—each with its own currency, exchange rate policy, psychological price rounding, tax display mode, allowed languages, and optional minimum/maximum order bounds.

**Catalogs** (`/store/[shopId]/catalogs`) and **Customer Tiers** (`/store/[shopId]/settings/tiers`) layer wholesale, B2B, and VIP pricing overrides directly onto Market pricing without duplicating products.

## Core Business Logic & Rules

### Market Entity & Resolution (`Market` / `MarketCacheDTO`)
Every storefront request includes `X-Shop-Id` and `X-Market-Id` headers (resolved from domain/country/cookie selection, with `Market.findDefaultMarket(shopId)` choosing the active default market when none is selected):
- **Currency & Exchange Rate**:
  - `currency_code`: Required FK to `Currency` (never defaults silently to `"USD"` on storefront reads or invoices).
  - `exchange_rate_type`: `DYNAMIC` (uses live platform `Currency.currencyRate`) or `MANUAL` (uses a merchant-pinned `exchange_rate` with 6-decimal precision).
- **Order Value Guardrails**: Optional `min_amount_cents` and `max_amount_cents` constrain order placement for a specific market.
- **Tax Display Mode (`Market.TaxDisplayMode`)**:
  - `DYNAMIC_BY_COUNTRY`: Automatically shows VAT-inclusive or tax-exclusive pricing based on destination country tax policy (`ai-cart-tax-service`).
  - `INCLUDED_IN_PRICE`: Prices displayed include VAT/GST.
  - `ADD_AT_CHECKOUT`: Base prices shown exclusive of tax; tax is calculated and added at checkout.

### Psychological Price Rounding (`MarketPriceRounding`)
`MarketPriceRounding` provides unified rounding across `Market`, `MarketCacheDTO`, native SQL product listing CTEs (`generateSqlExpression`), and `VariantPriceDTO`:
- **Rounding methods (`Market.RoundingMethod`)**: `ROUND` (`HALF_UP`), `CEIL` (`CEILING`), `FLOOR` (`FLOOR`).
- **Rounding increment (`rounding_increment`)**: Expressed in major currency units (e.g., `0.05`, `0.50`, `1.00`, `5.00`) and converted to minor-unit cents (`increment * 100`) before calculation.
- **Safety floor**: Positive paid prices are never allowed to round down to `0` (`result > 0 ? result : priceCents`), preventing accidental free-checkout exploits under `FLOOR` rounding.
- **Manual Catalog Protection**: `MarketPriceRounding.applyToVariantPrice` explicitly **skips rounding** when `catalogPriceType == MANUAL`, preserving merchant-exact custom price lists.
- **Compare-at Sanity Guard**: If rounding reduces `comparePriceCents` to less than or equal to the rounded `priceCents`, `comparePriceCents` is suppressed (`0L`) so bogus strikethrough discounts are never rendered.

### Catalogs & Customer Tiers
- **Catalogs (`/store/[shopId]/catalogs`)**: Override pricing (`CatalogProduct.PriceType`) either by percentage adjustment or `MANUAL` fixed integer-cent price per SKU for targeted markets or customer groups.
- **Customer Tiers (`/store/[shopId]/settings/tiers`)**: Reward returning or VIP shoppers with tier-level discounts and milestone perks tied to lifetime spend (`total_spent_cents`, converted cleanly via currency rate in `CustomerMapper` and `CustomerTierService`).

## Merchant Configuration

1. Open **Markets** (`/store/[shopId]/markets`) to create regional or currency markets (e.g., North America, EU Eurozone, Bangladesh `BDT`).
2. Assign countries, enabled languages, target currency, and `exchange_rate_type` (`DYNAMIC` vs `MANUAL`).
3. Configure **Price Rounding** (`ROUND`, `CEIL`, `FLOOR` + increment like `0.50` or `1.00`) and **Tax Display Mode**.
4. Optionally create wholesale/VIP overrides under **Catalogs** (`/store/[shopId]/catalogs`) and **Customer Tiers** (`/store/[shopId]/settings/tiers`).

## Customer Experience

- Shoppers switch country, language, and currency through the storefront header/footer switcher (4 configurable header variants and footer selector; RTL automatically activates for Arabic `ar-*` locales).
- All displayed prices, compare-at badges, cart drawer progress bars, checkout totals, emails, and PDF invoices format amounts in the **selected market currency** using locale-aware number formatting (`Intl.NumberFormat`).
- If currency metadata is ever missing in a degraded read state, Hivezar formats a plain decimal number without fabricating `"USD"`.

## Limits, Constraints & Edge Cases

- **No silent `"USD"` fallback**: Strictly prohibited across `ai-cart-api`, `ai-cart`, and `ai-cart-dashboard` on display, checkout, invoice, email, log, feed, courier, and settlement paths. Only initial tenant onboarding may default to `"USD"` if omitted during merchant signup.
- **Integer-cent invariant**: All converted prices, market minimums/maximums, and catalog overrides remain `long` integer cents inside financial engines.
- **SQL ↔ Java parity**: Native product filter/sort SQL queries execute a matching rounding expression so faceted price-slider filters match the rounded card prices customers see.

## FAQ & Troubleshooting

- **Why didn't Market rounding change prices in my wholesale B2B Catalog?**  
  Items using `CatalogProduct.PriceType.MANUAL` bypass automatic `MarketPriceRounding` intentionally so exact contracted B2B prices remain untouched.
- **Why did the compare-at price disappear after turning on price rounding?**  
  When `rounding_method` causes `comparePriceCents` to round to the same value or lower than `priceCents`, `MarketPriceRounding` automatically hides the compare-at price (`0`) to avoid invalid discount labels.
- **How are prices kept consistent if FX rates change mid-session?**  
  Switching markets updates `X-Market-Id` and triggers cart context synchronization (`CartContextSyncService`) so cart line items, shipping rates, and tax calculations convert cleanly before payment intent creation.
