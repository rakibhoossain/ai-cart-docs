---
id: seo-jsonld-rtl-and-llms
title: Storefront SEO, JSON-LD Parity, Global RTL & AI Discovery (/llms.txt)
category: 03-theme-builder
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings
  - /store/[shopId]/theme-editor
storefront_routes:
  - /llms.txt
  - /robots.txt
  - /sitemap.xml
summary: How PageSeoPanel defaults, global shops.seo_noindex/nofollow, metadata/JSON-LD parity, storefront /llms.txt markdown discovery, and global RTL logical CSS work.
keywords:
  - seo
  - json-ld
  - noindex
  - robots.txt
  - sitemap
  - rtl
  - arabic
  - llms.txt
last_verified: "2026-12-17"
---

# Storefront SEO, JSON-LD Parity, Global RTL & AI Discovery (`/llms.txt`)

## Overview

Every Hivezar storefront ships built-in technical SEO, structured Schema.org JSON-LD matching visible page content, dynamic XML sitemaps, `robots.txt` visibility controls, global bidirectional RTL layout support, and a machine-readable `/llms.txt` endpoint for AI shopping assistants.

## Core Business Logic & Rules

### SEO Metadata, Global Noindex & JSON-LD Parity
- **SOLID SEO Defaults (`PageSeoPanel`)**: Backend `PageTypeDTO` provides localized `default_seo_title` and `default_seo_description` hints shown purely as input placeholders and live SERP previews. Form inputs stay blank until customized so saving layout changes never freezes default copy in the merchant's dashboard language.
- **Global Search Visibility (`shops.seo_noindex` / `shops.seo_nofollow`)**: Controlled in Shop Settings (`StoreSeoVisibilityCard`) and enforced uniformly across `metadata-builder.ts` (`robots` meta tags), `robots.txt/route.ts`, and `/llms.txt`.
- **HTML Stripping & JSON-LD Parity (`stripHtmlToText`, `src/lib/seo/json-ld.ts`)**:
  - Product, Collection, Category, Blog, Contact, Search, and WebPage templates emit matching Schema.org JSON-LD (`Product`, `CollectionPage`, `Blog`, `ContactPage`, `SearchResultsPage`, `WebPage`, `BreadcrumbList`, `FAQPage`).
  - Rich-text descriptions are sanitized via `stripHtmlToText` so meta descriptions and JSON-LD fields never contain raw HTML markup.

### Storefront AI-Commerce Discovery (`/llms.txt`)
- Served dynamically at `GET /llms.txt` (`ai-cart/src/app/llms.txt/route.ts`) with `Content-Type: text/markdown; charset=utf-8` and CDN cache headers (`max-age=300, s-maxage=600`).
- Automatically returns **`404 Not Found`** with `X-Robots-Tag: noindex, nofollow` if the store has `seo_noindex = true`.
- Aggregates live storefront name, tagline, description, collections (with product counts), categories, top 40 catalog products (priced in actual variant/header currency — zero `"USD"` fallback), and published CMS pages via `buildLlmsTxtMarkdown`.
- Bypassed in `proxy.ts` so `/llms.txt` resolves cleanly at the domain root without forced locale redirection.

### Global RTL (`dir="rtl"`) & Logical CSS
- Root storefront and dashboard layouts wrap trees in `<DirectionProvider direction={dir}>` (`isRtlLocale(locale)` sets `"rtl"` for `ar*` locales and `"ltr"` otherwise).
- All Tailwind layouts use CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `rtl:rotate-180`), and right-side sheets (`CartSheet`, `WishlistSheet`, `EligibleProductsDrawer`) flip smoothly to `side="left"` in RTL.

## Merchant Configuration

- **Storewide Indexing Control** (`/store/[shopId]/settings`): Toggle search-engine indexing (`seo_noindex` / `seo_nofollow`) for staging or private stores.
- **Per-Template SEO** (`/store/[shopId]/theme-editor` -> **Page SEO** tab): Customize title, meta description, and canonical tags for Home, Collections, Categories, Brands, Types, Blog, Contact, and CMS pages.

## Customer Experience

- Search engines, social scrapers, screen readers, and AI shopping agents receive clean localized HTML, accurate structured data, properly mirrored RTL layouts in Arabic, and a structured `/llms.txt` store index.

## Limits, Constraints & Edge Cases

- Custom pages (`page:<slug>`) and single-entity pages (`product`, `collection`, `blog/[slug]`) each carry `noindex` automatically if disabled or draft.
- When `firstVariant.price.currency_code` and `x-currency` are both unavailable, `/llms.txt` omits currency codes rather than guessing `"USD"`.

## FAQ & Troubleshooting

**Q: Why is `/llms.txt` returning 404 on my staging store?**  
A: Stores with `seo_noindex = true` intentionally return `404 Not Found` on `/llms.txt` (and `Disallow: /` in `/robots.txt`) to keep private or pre-launch catalogs out of crawlers and AI indexes.

**Q: How do Arabic storefronts mirror icons and drawers?**  
A: `ar` locales set `dir="rtl"` via `DirectionProvider`, use logical spacing classes (`ms-*`/`pe-*`), flip directional arrows with `rtl:rotate-180`, and switch slide-out `CartSheet` / `WishlistSheet` drawers to `side="left"`.
