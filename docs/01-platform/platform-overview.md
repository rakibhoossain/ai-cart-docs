---
id: platform-overview
title: Hivezar Platform Architecture & Multi-Tenancy Overview
category: 01-platform
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]
  - /store/[shopId]/settings
storefront_routes:
  - /[locale]
summary: Overview of Hivezar's polyglot microservices architecture, strict tenant/shop PostgreSQL Row-Level Security isolation, integer-cent monetary processing, and zero-fallback currency contract.
keywords:
  - architecture
  - multi-tenancy
  - row-level security
  - integer cents
  - currency rules
  - microservices
  - quarkus
  - next.js
  - golang
last_verified: "2026-12-17"
---

# Hivezar Platform Architecture & Multi-Tenancy Overview

## Overview

Hivezar (AI Cart) is a global multi-tenant e-commerce SaaS platform composed of specialized services working together so merchants can manage multiple stores, currencies, tax jurisdictions, custom storefronts, and first-party apps from one unified admin dashboard.

- **`ai-cart-api` (Quarkus 4 / Java 25 / Hibernate 8)**: Core commerce REST API, multi-tenant business logic, checkout/order orchestration, email rendering, and Redis-backed caching.
- **`ai-cart-dashboard` (Next.js 16)**: Merchant admin dashboard, Visual Theme Editor (`schema_version = 8`), Storefront Copilot, Apps Marketplace, and analytics workspace.
- **`ai-cart` (Next.js 16 Storefront)**: Customer-facing multi-locale (`en`, `ar`, `bn`, `de`) SSR/cached storefront (`cacheComponents`, RTL-ready, Redis ISR/cache handler).
- **`ai-cart-tax-service` (Go `:8085` HTTP / `:8086` gRPC / `:8087` MCP)**: Embedded-SQLite 249-country Tax Engine serving as Single Source of Truth (SSOT) for VAT/GST/Sales Tax calculations and TIN validation.
- **`ai-cart-subscription` (Go)**: Billing control plane owning subscription plans, multi-currency pricing (`plan_prices`, `addon_prices`, `app_plan_prices`), invoices, and transactional outbox snapshot syncs to Quarkus.
- **`ai-cart-media-process` (Go)**: Media processing and Cloudflare R2 presigning microservice managing both public CDN assets and private storage (`PRIVATE_BUCKET_NAME=storage`).

## Core Business Logic & Rules

### Tenant & Shop Data Isolation (PostgreSQL RLS)
- **Strict isolation**: Over 60 shop-scoped PostgreSQL tables enforce `ROW LEVEL SECURITY` (`FORCE ROW LEVEL SECURITY`) with a non-superuser application database role (`NOBYPASSRLS`).
- **Dual context binding**: Every request binds the tenant/shop context inside `TenantTransactionInterceptor` before Hibernate queries execute.
- **Hibernate 8 `@Filter` safety**: Queries explicitly scope by scalar foreign-key columns (`shopId`, `marketId`, `layoutDraftSessionId`) rather than nullable entity associations so outer/optional rows are never silently dropped.

### Monetary Precision & Zero Hardcoded Currency Fallback
- **Integer cents everywhere**: Every monetary column and API DTO field uses integer minor units (`*_cents`, `BIGINT`/`int64`) — never floating-point numbers.
- **No `"USD"` fallback on runtime paths**: Across `ai-cart-api`, `ai-cart`, `ai-cart-dashboard`, and `ai-cart-tax-service`, reads, storefront cards, invoices, emails, feeds, courier manifests, and payment endpoints never silently substitute `"USD"` when currency is absent. Display helpers render plain decimal figures without a currency symbol/code, and payment/settlement endpoints reject missing or mismatched currencies with validation errors.
- *(Exception: Initial workspace signup/onboarding may default to a starter currency only if omitted during tenant creation, because merchants configure their primary currency and markets immediately afterward.)*

### Localized Domain Errors
- Backend errors throw `BusinessException` with dot-separated i18n keys translated across `messages.properties` (English), `messages_bn.properties` (Bengali), and `messages_de.properties` (German), localized using the request's `Content-Language` / `Accept-Language` header.

## Merchant Configuration

- **General Shop Settings** (`/store/[shopId]/settings`): Configure store identity, logo, primary language, SEO indexing flags (`seo_noindex`, `seo_nofollow`), cart drawer conversion rules, back-in-stock minimum threshold, and wallet FX conversion fee (`wallet_conversion_fee_bps`).
- **Team & Workspaces**: Merchants can belong to multiple shops under their tenant workspace and switch stores cleanly inside the dashboard without re-authenticating.

## Customer Experience

- Storefronts resolve automatically from incoming host headers (`X-Host`, custom domain, or subdomain) via Redis-cached `StoreFront` metadata.
- Customers browse in their selected locale (`en`, `ar`, `bn`, `de`) and market currency, with full RTL direction support (`dir="rtl"`) when viewing Arabic locales.

## Limits, Constraints & Edge Cases

- **Never mix public and private files**: Public storefront images, theme CSS, and `.well-known` files live in the public CDN bucket; invoices, customer digital product downloads, KYC documents, and manual payment proofs live strictly in the private bucket (`storage`) and are served only via short-lived presigned URLs.
- **Cross-shop token rejection**: Customer JWTs, checkout carts, download tokens, and API keys are strictly scoped to `shop_id`; reusing a token across shops fails with HTTP `403` or `404`.

## FAQ & Troubleshooting

**Q: Why does a store display numbers without a `$` or currency code in an edge test?**  
A: By design, Hivezar enforces zero `"USD"` currency fallback. Ensure the active Market (`markets`) or Shop has a valid `currency_code` assigned, and every item price resolves in that market's currency.

**Q: Can one merchant account run multiple storefronts with different currencies and themes?**  
A: Yes. Each `Shop` under a `Tenant` has its own domains, markets, products, orders, installed apps, active theme (`layout_settings.theme_id`), and isolated RLS boundary.
