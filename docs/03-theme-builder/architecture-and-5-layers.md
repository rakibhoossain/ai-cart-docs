---
id: architecture-and-5-layers
title: Theme Engine 5-Layer Architecture, 18 Page Templates & 108-Theme Catalog (v8)
category: 03-theme-builder
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/themes
  - /store/[shopId]/theme-editor
  - /store/[shopId]/pages
storefront_routes:
  - /[locale]
  - /[locale]/products/[slug]
  - /[locale]/collections
  - /[locale]/search
summary: Complete 5-layer Storefront Theme Engine architecture, 18 editable page templates, locked/singleton core sections, 16 setting types, non-destructive theme switching, and the 108-theme PostgreSQL v8 catalog.
keywords:
  - theme engine
  - 5 layers
  - page templates
  - locked sections
  - singleton
  - schema_version 8
  - theme switching
  - 108 themes
  - horizon
last_verified: "2026-12-17"
---

# Theme Engine 5-Layer Architecture, 18 Page Templates & 108-Theme Catalog (v8)

## Overview

In Hivezar, a Storefront Theme (`schema_version = 8`) is a complete 5-layer blueprint stored in PostgreSQL (`public.themes`) and synchronized across `ai-cart-api`, `ai-cart-dashboard`, and `ai-cart`. Rather than embedding raw JSON files on the backend classpath, themes are compiled into `ai-cart-infra/api/themes-seed.sql` (108 differentiated themes across 12 industry verticals × 9 design archetypes) and served via paginated API projections with infinite scroll in the Theme Marketplace.

## Core Business Logic & Rules

### The 5 Theme Layers
1. **Layer 1 — Design Tokens (`styles.light` / `styles.dark`)**: Color tokens (`background`, `foreground`, `card`, `primary`, `secondary`, `muted`, `accent`, `border`), fonts chosen exclusively from our **35 self-hosted CDN fonts** (`fontSans`, `fontSerif`, `fontMono`, including `Noto Sans Arabic`), `heading_font`, `heading_weight`, `heading_transform`, `radius`, `letter_spacing`, shadow scale, `cookie_banner` style, and `custom_css`.
2. **Layer 2 — Global Component Variants (`ui_chrome`, `product_card`, `cards`)**: Global styling presets for buttons (`default`, `pill`, `sharp`, `outline-minimal`), section spacing rhythm (`compact`, `comfortable`, `spacious`), `<StorefrontCard>` appearance (`cards`: `radius`, `border`, `shadow`, `padding`, `image_fit`, `hover_effect`), and product card configuration (`card_style`, `card_density`, `aspect_ratio`, `image_fit`, `image_padding`, `text_alignment`, `title_lines`, `badge_style`, `show_stock_badge`, `add_to_cart_style`, swatches, vendor, ratings, review count, key specs, wishlist, quick view, compare, `columns_desktop`/`columns_mobile`).
3. **Layer 3 — Structural Group Blueprints (`headerSections`, `footerSections`)**:
   - **Header Group**: `announcement_bar`, `mini_header`, `site_header`, `category_nav_bar`.
   - **Footer Group**: `service_highlight`, `footer`, `footer_utility`, `divider`, `mobile_bottom_nav`.
4. **Layer 4 — Page Template Blueprints (18 Editable Page Types)**:
   - **Core (1)**: `index`
   - **Catalog (10)**: `product`*, `collections_index`, `collection`*, `categories_index`, `category`*, `types_index`, `type`*, `brands_index`, `brand`*, `search`
   - **Content (3)**: `blog`, `article`*, `contact`
   - **Custom Pages (`pages` group)**: Per-slug `page:<slug>` (shared default blueprint key `"page"` in catalog; stored per `page_slug` in `layout_groups`)
   - **System (3)**: `customers_login`, `customers_register`, `404`
   - `*` Single-entity templates (`product`, `collection`, `category`, `type`, `brand`, `article`) are automatically hidden from the Theme Editor selector and previewed via their first active published slug (`GET /admin/shop/{shopId}/layouts/page-types`) when a store has zero published items for that entity.
   - **Backend Lazy Hydration**: When `LayoutGroupService.getPageLayouts` finds no saved `TEMPLATE` layout for an editable `PageType` (or `page:<slug>`), it checks generic `page` fallback first and then hydrates default sections via `ThemeContentMigrationService.hydrateDefaultTemplateSections`.
5. **Layer 5 — Sections & Blocks Schema Graph**:
   - Compiled via `npm run generate:themes` into `schema-graph.generated.ts` (**63 sections** across 4 header, 55 template, and 6 footer assignments, plus **56 blocks**; see [Sections Reference](./sections-reference.md) and [Blocks Reference](./blocks-reference.md)).
   - Every setting uses one of **16 field types**: `text`, `inline_richtext`, `inline_html`, `range`, `select`, `checkbox`, `url`, `media_image`, `media_video`, `color_scheme`, `phone`, `email`, `navigation_menu`, `product_collection`, `logo`, and `header`.

### Locked & Singleton Core Sections + Breadcrumbs
- Core template sections (`product_main_gallery_info`, `catalog_directory_grid`, `catalog_product_listing`, `blog_listing`, `blog_article_content`, `cms_page_content`, `auth_template`, `contact_template`, `not_found`) are **`locked: true, singleton: true`**: merchants can style and reorder them relative to promotional sections, but cannot hide or delete them (enforced across dashboard sidebar, storefront overlay, and Copilot validator).
- `page_breadcrumb` is an independent **`singleton: true`** (non-locked) section for clean separation between page titles and breadcrumbs.

### Non-Destructive Theme Switching & Initial Provisioning
- New stores are provisioned from the `horizon` theme (`Theme.findBySlug("horizon")`), creating initial `PUBLISHED` `LayoutThemeSetting` and `LayoutGroup` records connected to the shop's starter collections, menus, and media.
- Applying another theme (`POST /admin/shop/{shopId}/layouts/session/{sessionUUID}/apply-theme/{themeId}`) generates globally unique section/block UUIDs (`hydrateBlueprintSections`), updates `layout_settings.theme_id`, and **preserves the merchant's existing uploaded media IDs, custom copy, navigation menus, and collection bindings** wherever matching section/block slots exist.
- Switching or upgrading DB themes via `themes-seed.sql` uses non-destructive `ON CONFLICT (slug) DO UPDATE` so existing shops' `layout_settings.theme_id` foreign keys remain intact.

## Merchant Configuration

- **Browse & Switch Themes** (`/store/[shopId]/themes`): Search by keyword, filter by DB facets (`vertical`, `archetype`, `featured`), sort, infinite-scroll paginated cards (`12` per page via TanStack Query `useInfiniteQuery`), inspect light/dark `thumbnail_url` and wireframe `preview_meta`, and preview or apply non-destructively in a draft session.
- **Customize Layout & Templates** (`/store/[shopId]/theme-editor`): Edit any of the 18 page templates, add/reorder/clone sections, configure blocks, and publish draft sessions (`session-publish/{sessionUUID}`).

## Customer Experience

- Storefronts load published `header`, `template`, and `footer` section trees, preloading only the fonts required by the active theme (`ReactDOM.preload` + `useInsertionEffect` `adoptedStyleSheets`) and flushing edge-to-edge card media (`StorefrontCard`).

## Limits, Constraints & Edge Cases

- **Range `step` alignment**: Numeric `range` settings enforce `min + k * step` strictly via Zod (`buildRangeSchema`), Copilot `layout-validator.ts`, and theme catalog CI checks (e.g. `banner.desktop_height` requires multiples of `5` between `15` and `100`, and `banner.overlay_opacity` requires multiples of `5` between `0` and `85`).
- **`banner` 12-layout rules**: `banner` supports **12 layouts** (`five`, `two`, `three`, `four`, `one`, `bento`, `asymmetric`, `six`, `two_col_equal`, `four_col`, `split_hero`, `editorial_cards`), 9-point `content_alignment`, `grid_gap`, `mobile_layout`, `mobile_content_placement`, `overlay_type` + `overlay_opacity`, `text_tone`, `content_surface`, `heading_tag`, `heading_size`, `priority_loading`, plus per-block `focal_point`, `tag_style`, `text_tone_override`, HLS video playback, and up to 2 `_banner_button` CTAs (`link`, `variant`, `size`). Single-block `banner` sections must use `"five"`, `"split_hero"`, or `"editorial_cards"`.
- **Zero classpath theme JSONs**: `ThemeRepository` lists lightweight `ThemeSummaryDTO` rows (`thumbnail_url` + `preview_meta`, omitting heavy `default_layouts`).

## FAQ & Troubleshooting

**Q: Will switching themes delete my uploaded banners, menus, or custom collection links?**  
A: No. `ThemeContentMigrationService` performs non-destructive content preservation on matching slots while updating design tokens and section layouts into an editable draft session before you publish.

**Q: Why is `Product Page` missing from my Theme Editor page dropdown on a brand-new empty store?**  
A: Single-entity templates (`product`, `collection`, `category`, `type`, `brand`, `article`) appear in the selector once at least one published item of that entity exists so the preview always has a real slug to render.
