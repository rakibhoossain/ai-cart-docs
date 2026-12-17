---
id: products-variants-and-taxonomy
title: Products, Variants, Taxonomy & Smart Collections
category: 02-catalog
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/products
  - /store/[shopId]/collections
  - /store/[shopId]/categories
  - /store/[shopId]/brands
  - /store/[shopId]/products/types
  - /store/[shopId]/attributes
  - /store/[shopId]/products/tags
storefront_routes:
  - /[locale]/products/[slug]
  - /[locale]/collections
  - /[locale]/collections/[slug]
  - /[locale]/categories
  - /[locale]/brands
  - /[locale]/types
  - /[locale]/search
summary: How products, variants, hierarchical product types, attribute specifications, manual and smart collections, and storefront dynamic faceted filtering work.
keywords:
  - products
  - variants
  - taxonomy
  - categories
  - brands
  - product types
  - smart collections
  - facets
  - search
last_verified: "2026-12-17"
---

# Products, Variants, Taxonomy & Smart Collections

## Overview

Hivezar organizes store catalogs using Shopify-grade product modeling: multi-variant SKUs, hierarchical product types (`ProductType.parent`), structured specification attributes with units and filter gates (`Attribute.specGroup`, `unit`, `sortOrder`), brands, categories (mapped to Stripe `txcd_*` tax codes), and both manual and rule-based Smart Collections.

## Core Business Logic & Rules

### Products, Variants & Pricing
- **Integer-cent pricing**: Variants store `price_cents` and optional `compare_price_cents`. When `compare_price_cents > price_cents`, storefronts calculate percentage or fixed savings badges (`ComparePriceBadge`) respecting global `product_card.badge_style`.
- **Single- vs. Multi-variant behavior**:
  - Product cards check `needsVariantSelectionModal` — if a product has multiple attribute combinations and the shopper hasn't selected one on the card, clicking Add to Cart opens Quick View instead of guessing a variant.
- **Line-item custom properties**: Orders and cart items support optional `properties` JSON maps (with canonical `properties_hash` deduplication) populated by custom Product Options apps so distinct custom configurations remain separate cart lines.

### Hierarchical Product Types, Specs & Categories
- **`ProductType` hierarchy**: Product types support parent/child trees so storefront `/types` directories and breadcrumb trails reflect nested merchandising structures cleanly.
- **Structured Attribute Specifications**: Attributes define `spec_group`, measurement `unit`, and `sort_order`. Product specifications are grouped cleanly for PDP spec tables (`groupAndFormatProductSpecifications`) and power numeric range filters (`spec_min_*` / `spec_max_*`) and attribute facet chips in catalog sidebars.
- **Category Tax Codes**: Each `Category` stores an official Stripe product tax code (`txcd_*`) consumed by the Go Tax Engine during checkout.

### Smart Collections & Catalog Caching
- **Rule-based Smart Collections**: `SmartCollectionQueryBuilder` compiles dynamic attribute, category, brand, price, tag, and stock predicates so qualifying products automatically enter or leave collections.
- **Event-driven Cache Synchronization**: Updating products invalidates `CacheScope.PRODUCT_CATALOG` and triggers single-product cache/search index syncs (`ProductCacheSyncService`) and Redis cache invalidation.
- **Predictive Storefront Search**: `/catalog/suggest` powers live debounced predictive search (`SearchInput`) and `/search` hosts full catalog filtering + `SearchResultsPage` JSON-LD.

## Merchant Configuration

- **Products** (`/store/[shopId]/products`): Create physical, digital, hybrid, or gift card products; configure variants, SKUs, media, tax category, brand, product type, secondary categories, tags, and SEO fields.
- **Collections, Categories, Brands, Types & Attributes** (`/store/[shopId]/collections`, `/categories`, `/brands`, `/products/types`, `/attributes`): Manage taxonomy trees, attribute filter visibility, and smart collection matching conditions.

## Customer Experience

- **Storefront Directory & Filtering**: Shoppers filter collections, categories, brands, product types, and search results by price range, availability, categories, brands, tags, and attribute/spec facets with clean responsive drawer filters on mobile and collapsible sidebars on desktop.
- **Quick View & URL Routing**: Visiting legacy `/products` permanently redirects to `/collections`, while individual PDPs live at `/[locale]/products/[slug]` (supporting `?sku=` pre-selection).

## Limits, Constraints & Edge Cases

- **Batch Fetching (`POST /product/batch`)**: Theme Builder conversion sections (`recently_viewed_products`, `bundle_builder`) fetch at most **24** product IDs or slugs per batch request (`StorefrontBatchProductRequestDTO`).
- **Soft-deleted Slug Reuse**: Category/collection/product unique slug constraints use partial indexes (`WHERE deleted_at IS NULL`) so deleted slugs can be safely reused.

## FAQ & Troubleshooting

**Q: Why does clicking "Add to Cart" on some product cards open a Quick View dialog instead of adding directly?**  
A: When a product has multiple selectable variants (`needsVariantSelectionModal`), Hivezar prompts the customer via Quick View to pick their variant rather than adding an arbitrary default SKU.

**Q: How are grouped technical specs rendered on product pages?**  
A: Assign `spec_group`, `unit`, and `sort_order` to attributes in `/store/[shopId]/attributes`; the storefront groups them automatically inside `ProductSpecsAccordionSection` / PDP tables.
