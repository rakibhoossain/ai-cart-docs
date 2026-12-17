---
id: reviews-qa-and-localization
title: Product Reviews, Q&A Moderation & Catalog Localization
category: 02-catalog
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/products/reviews
  - /store/[shopId]/apps/product-qa
  - /store/[shopId]/settings/apps
storefront_routes:
  - /[locale]/products/[slug]
summary: Verified customer reviews, Product Q&A moderation and FAQPage schema parity, and database-level multi-language localization rules across storefront and dashboard.
keywords:
  - reviews
  - ratings
  - product qa
  - faq schema
  - localization
  - translations
  - next-intl
  - i18n
last_verified: "2026-12-17"
---

# Product Reviews, Q&A Moderation & Catalog Localization

## Overview

Hivezar builds social proof and global accessibility directly into the platform via **Verified Product Reviews**, a **Product Q&A** moderation workflow (`product_qa` app), and full **Database + UI Localization** (`en`, `ar`, `bn`, `de` on storefronts; `en`, `bn`, `de` in dashboard).

## Core Business Logic & Rules

### Product Reviews & Rating Aggregation
- Products track `average_rating` and `review_count` directly on `products` for fast grid card rendering, filtering, and SEO `AggregateRating` JSON-LD output.
- Reviews support verified-buyer badges and merchant moderation in `/store/[shopId]/products/reviews`.

### Product Q&A (`product_qa` App & `ProductQaSection`)
- Shoppers submit product questions via `POST /store/products/{productId}/questions` and read approved Q&As via `GET /store/products/{productId}/questions`.
- **App Gating**: Product Q&A is exposed under the `product_qa` app (`/store/[shopId]/apps/product-qa` when enabled in `/settings/apps`). Storefront `ProductQaSection` checks active app status before rendering on PDPs.
- **SEO Parity**: Published Product Q&As emit structured `FAQPage` JSON-LD (`generateFaqSchema` / PDP JSON-LD) synchronized with visible accordion/card Q&As.

### Strict Multi-Locale Architecture (`next-intl` v4 + DB Translations)
- **Supported Storefront Locales**: `en` (LTR), `ar` (RTL), `bn` (LTR), `de` (LTR), routed under `/[locale]` with region-aware market variants (e.g., `en-BD`, `ar-SA`).
- **Database Entity Translations**: Catalog entities (`products` -> `product_translations` including `name`, `description`, `meta_title`, `meta_description`, `attributes`, `variant_preorder_notes`), categories, collections, menus, and layout sections persist per-locale translations separately from base records.
- **Strict Namespace Scoping**: Next.js App Router layouts and pages select only required namespaces (`pickMessages(...)`) so client hydration payloads remain minimal.
- **Zero-Fallback Localization Parity**: Both `ai-cart` (`check_i18n_keys.py` across `en`, `ar`, `bn`, `de`) and `ai-cart-dashboard` (`npm run test:i18n` across `en`, `bn`, `de`) plus Quarkus `I18nBundleParityTest` enforce 100% key balance across all message bundles.

## Merchant Configuration

- **Moderate Reviews** (`/store/[shopId]/products/reviews`): Approve, reply to, or hide submitted customer reviews.
- **Manage Product Q&A** (`/store/[shopId]/apps/product-qa`): Enable the Product Q&A app in `/store/[shopId]/settings/apps`, then answer and publish shopper questions.
- **Translate Catalog Items**: Open any product, category, collection, navigation menu, or page layout translation panel to localize copy per enabled store language.

## Customer Experience

- Product cards and PDPs display localized titles, descriptions, pre-order notes, rating stars (`average_rating`, `review_count`), and approved Q&As automatically for the active storefront locale.
- Arabic (`ar*`) locales automatically switch `DirectionProvider` and root HTML `<dir="rtl">`, mirroring carousels, icons, drawers, and spacing seamlessly via Tailwind logical utilities.

## Limits, Constraints & Edge Cases

- Dashboard `PageSeoPanel` keeps uncustomized SEO inputs blank instead of prefilling dashboard-language text, preventing accidental overwrite of non-English storefront SEO defaults with English/German dashboard UI copy.

## FAQ & Troubleshooting

**Q: Why is the Product Q&A section not showing on product pages?**  
A: Verify that the `product_qa` app is installed and enabled in `/store/[shopId]/settings/apps`, and that the `product` template in Theme Editor includes the `product_qa` section with answered/published questions.

**Q: How are Bengali or Arabic product descriptions rendered without mixing languages?**  
A: Storefront catalog queries resolve `product_translations` matching the request's active `language_code` and fall back only to the shop's primary catalog record when a translation row does not exist yet.
