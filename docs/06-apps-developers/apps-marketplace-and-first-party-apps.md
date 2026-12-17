---
id: apps-marketplace-and-first-party-apps
title: Merchant Apps Marketplace and First-Party Apps Architecture
category: 06-apps-developers
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings/apps
  - /store/[shopId]/apps/[slug]
  - /store/[shopId]/products
storefront_routes:
  - /[locale]/(shop)/products/[slug]
summary: Details Hivezar's Shopify-style first-party Apps Marketplace (size_chart, product_options, product_qa), cross-service billing separation between Go ai-cart-subscription and Quarkus snapshots, extension points, and @RequireApp entitlement guards.
keywords:
  - apps marketplace
  - shop_apps
  - app_catalog
  - size_chart
  - product_options
  - product_qa
  - AppEntitlementService
  - RequireApp
  - ai-cart-subscription
last_verified: "2026-12-17"
---

## Overview

Hivezar's **Apps Marketplace** (`/store/[shopId]/settings/apps`) allows merchants to activate modular first-party vertical extensions (`apps` ecosystem) only when needed—keeping core stores clean while giving niche merchants (fashion, custom goods, electronics) dedicated tools.

By architectural design, **subscription billing, app tariffs, and multi-currency `app_plan_prices` live in `ai-cart-subscription` (Go)**, while **`ai-cart-api` (Quarkus) stores fast runtime snapshot tables (`apps`, `shop_app_snapshots`, `shop_apps`)** and enforces entitlements locally on every admin and storefront request.

## Core Business Logic & Rules

### Cross-Service Ownership (`ai-cart-subscription` vs. `ai-cart-api`)
- **`ai-cart-subscription` (Go Billing SSOT)**:
  - Owns `app_catalog`, `app_plans`, and `app_plan_prices` (supporting multi-currency pricing just like core platform plans/add-ons).
  - Handles paid app trial tracking, checkout/subscription activation, cancellation, and synchronization hooks to `ai-cart-api`.
- **`ai-cart-api` (Quarkus Runtime Snapshots under `org.aicart.apps.*`)**:
  - `apps`: Catalog metadata (`code`, `name`, `has_admin_menu`, `slug`, `extension_points`, pricing summary snapshot).
  - `shop_apps`: Tracks per-shop app activation state (`ACTIVE` / `INACTIVE`), per-shop configuration JSON, installation timestamps, and subscription status (`TRIALING`, `ACTIVE`, `CANCELLED`).
  - `shop_app_snapshots`: Fast synchronized entitlement snapshot.
- **Navigation Routing Contract (`has_admin_menu` + `slug`)**:
  - Apps with `has_admin_menu = true` dynamically appear in the dashboard sidebar **Apps** section, routing to **`/store/[shopId]/apps/{slug}`** (e.g., `/store/[shopId]/apps/size-chart`, `/apps/product-options`, `/apps/product-qa`).
  - Utility apps without a standalone admin page (`has_admin_menu = false`) still appear under `/store/[shopId]/settings/apps` for activation and inline configuration without cluttering sidebar navigation.

### Entitlement Enforcement (`AppEntitlementService` & `@RequireApp`)
- **Backend Guards**: Every app backend resource (`org.aicart.apps.sizechart`, `org.aicart.apps.productoptions`, `org.aicart.apps.productqa`) enforces `@RequireApp("{app_code}")`. Calls for unactivated apps fail deterministically with HTTP `403`.
- **Admin App Management Endpoints (`AdminAppMarketplaceResource` at `/admin/shop/{shopId}/apps`)**:
  - `GET /catalog`: Lists all available apps, pricing/trial status, and active state for the shop.
  - `POST /{code}/install`: Activates free/included apps immediately.
  - `POST /{code}/deactivate`: Deactivates an app without destroying saved merchant data (re-installing restores configuration).
  - `PUT /{code}/config`: Updates app-specific configuration.
  - `POST /{code}/subscribe` & `POST /{code}/cancel-subscription`: Coordinates paid app plan billing with `ai-cart-subscription`.

### First-Party Built-In Apps
1. **Size Chart (`size_chart`)** — Package `org.aicart.apps.sizechart`:
   - Route: `/store/[shopId]/apps/size-chart`.
   - Allows apparel/footwear merchants to create reusable, localized size tables (measurements, units, rows, columns, guides) shared across products or categories instead of hardcoding HTML inside descriptions or theme blocks.
   - Endpoints: `/admin/shop/{shopId}/apps/size-chart/charts` (+ `/assignments`, `/translations`, `/resolve-product/{productId}`) and storefront `GET /store/apps/size-chart/resolve`.
   - *Design rule*: The legacy `_size_chart` / `_size_guide` theme block was intentionally removed from Theme Builder; size charts render dynamically on the PDP only when the `size_chart` app is active and assigned.
2. **Product Personalization & Custom Options (`product_options`)** — Package `org.aicart.apps.productoptions`:
   - Route: `/store/[shopId]/apps/product-options`.
   - Manages custom option sets (`sets`), text inputs, engravings, file/monogram options, and option upcharges outside core variant combinations (`StorefrontProductOptionsResource` `/store/apps/product-options/resolve`).
3. **Product Q&A (`product_qa`)** — Package `org.aicart.apps.productqa`:
   - Route: `/store/[shopId]/apps/product-qa`.
   - Allows shoppers to ask product questions on the PDP (`StorefrontProductQAResource`) and merchants to moderate, edit, and publish answers. Published Q&A automatically populates `FAQPage` JSON-LD structured data on the PDP.

## Merchant Configuration

1. Go to **Settings > Apps** (`/store/[shopId]/settings/apps`).
2. Browse the Apps Marketplace catalog, inspect multi-currency plan pricing (or free inclusion), and click **Install / Activate**.
3. If the app provides an admin workspace (`has_admin_menu = true`), open it directly from the left sidebar **Apps** group (`/store/[shopId]/apps/{slug}`) to create size charts, option sets, or moderate Q&A.

## Customer Experience

- Active storefront app widgets load **only** for shops where the app is enabled—zero extra JS/API overhead on shops that do not use them:
  - `size_chart`: Displays a **Size Guide** modal trigger next to size selectors on matching products.
  - `product_options`: Renders custom option inputs cleanly above **Add to Cart**.
  - `product_qa`: Displays searchable **Customer Questions & Answers** on the PDP.

## Limits, Constraints & Edge Cases

- **Java package convention**: All Quarkus app modules live cleanly under lowercase single-word subpackages in `org.aicart.apps.{appname}` without underscores (`sizechart`, `productoptions`, `productqa`), while SQL/API codes use snake_case (`size_chart`, `product_options`, `product_qa`) and UI routes use kebab-case slugs (`size-chart`, `product-options`, `product-qa`).
- **Non-destructive deactivation**: Deactivating an app hides its storefront widgets and sidebar link immediately, while preserving `app_*` database records under shop RLS (`NOBYPASSRLS`) if the merchant re-enables it later.

## FAQ & Troubleshooting

- **Why am I getting `403 Forbidden` calling `/store/apps/size-chart/resolve`?**  
  The `size_chart` app is not currently `ACTIVE` for that `X-Shop-Id`. Activate it under `/store/[shopId]/settings/apps`.
- **Why isn't `Size Chart` listed as a Theme Builder block anymore?**  
  Reusable shared size charts belong to the `size_chart` first-party app rather than duplicating static table blocks per product template.
- **Where are paid app subscription prices stored?**  
  Multi-currency app plan pricing (`app_plan_prices`) and billing invoices are managed by Go `ai-cart-subscription`; Quarkus reads synchronized `shop_app_snapshots`.
