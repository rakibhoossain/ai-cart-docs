---
id: global-settings-chrome-and-cards
title: Global Theme Settings, Header/Footer Chrome Variants, Cards & Sticky Cart Bar
category: 03-theme-builder
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/theme-editor
storefront_routes:
  - /[locale]
  - /[locale]/products/[slug]
summary: Reference for global Theme Styles (Color Schemes, fonts, button styles, Product Card & StorefrontCard settings), 4 header/footer layouts, 4 selectable language switcher variants, and Sticky Cart Bar coordination.
keywords:
  - global settings
  - color schemes
  - product card
  - storefront card
  - mini header
  - language switcher
  - button style
  - sticky cart bar
  - support bubble
last_verified: "2026-12-17"
---

# Global Theme Settings, Header/Footer Chrome Variants, Cards & Sticky Cart Bar

## Overview

Global styling and persistent storefront chrome ensure brand consistency across every page, product grid, header bar, and floating conversion bar without per-section styling drift or overlapping controls.

## Core Business Logic & Rules

### Global Theme Styles (`apply-theme.ts` & `globals.css`)
- **Color Modes & Reusable `ColorScheme`s**: Themes define full `light` and `dark` token sets plus named `color_schemes` assignable per section via `SectionFrame`. Header bars (`mini_header`, `announcement_bar`) defer to `SectionFrame` palette tokens whenever an explicit `section.style.colorScheme` is assigned.
- **Typography & 35 Self-Hosted CDN Fonts (`apply-theme.ts` & `cdn-fonts.ts`)**: Theme fonts load on demand from `https://cdn.hivezar.com/fonts/<slug>/font.css` via `apply-theme.ts` (`CDN_HOSTED_FONTS`, `getThemeFontPreloadUrls`, `ReactDOM.preload`) + `ThemeFontLoader` (`adoptedStyleSheets`) so unused font families never bloat initial load, never make external Google Fonts network calls, and never trigger inline `<style>` hydration mismatches. Arabic (`Noto Sans Arabic`) preloads `-arabic-<weight>-normal.woff2` subsets cleanly alongside `latin` and `latin-ext`.
- **UI Chrome Button Styles (`ui_chrome.button_style`)**:
  - `"default"`: Standard theme primary solid buttons.
  - `"pill"`: Full rounded pill geometry.
  - `"sharp"`: Zero corner radius architectural buttons.
  - `"outline-minimal"`: Minimal bordered transparent primary-variant buttons wired via `--button-default-*` CSS variables in `apply-theme.ts` and unlayered CSS in `globals.css` without mutating built-in shadcn primitives (`src/components/ui/*.tsx`).
- **Global Cards (`cards.*`) & Product Cards (`product_card.*`)**:
  - **`cards`** governs every `<StorefrontCard>` surface across the storefront (`radius`, `border`, `shadow`, `padding`, `image_fit`, `hover_effect` via `--card-radius`, `--card-border-width`, `--card-shadow`, `--card-padding`, `--card-image-fit`, `--card-hover-transform`, `--card-hover-shadow`, `--card-media-hover-scale`). Applies consistently across category grids, collection/newsletter banners, `split_hero` and `editorial_cards` banner layouts, featured blogs, service highlights, video reels, testimonials, pricing tiers, reviews, Q&A, auth/contact panels, and primitive icon/stat cards.
  - **`product_card`** governs storewide product tiles: `card_style` (`minimal`, `bordered`, `elevated`, `editorial-overlay`), `card_density` (`compact`, `comfortable`, `spacious`), `aspect_ratio` (`square`, `portrait`, `tall_portrait`, `landscape`, `natural`), `image_fit`, `image_padding`, `text_alignment`, `title_lines` (`1`, `2`, `3`), `badge_style` (`percentage`, `text`, `none`), `show_stock_badge` (`none`, `out_of_stock_only`, `low_and_out`, `always`), `add_to_cart_style` (`icon_on_hover`, `icon_always`, `button_bottom`, `quantity_stepper`, `none`), `columns_desktop` (2–6), `columns_mobile` (1–2), and booleans `show_secondary_image_on_hover`, `show_vendor`, `show_rating`, `show_review_count`, `show_color_swatches`, `show_key_specs`, `show_wishlist`, `show_quick_view`, `show_compare`.

### 35 Self-Hosted CDN Fonts (`fonts-cdn/dist/fonts`)
All 35 families below are available in the Theme Editor font picker and enforced by Storefront Copilot v2:
- **Sans-Serif (16)**: `Inter`, `Plus Jakarta Sans`, `DM Sans`, `Geist`, `Outfit`, `Montserrat`, `Poppins`, `Open Sans`, `Roboto`, `Quicksand`, `Manrope`, `Work Sans`, `Space Grotesk`, `Oxanium`, `Antic`, `Noto Sans Arabic`
- **Display (2)**: `Syne`, `Cinzel`
- **Serif (8)**: `Lora`, `Merriweather`, `Playfair Display`, `Source Serif 4`, `Libre Baskerville`, `Cormorant Garamond`, `Instrument Serif`, `Crimson Pro`
- **Monospace (8)**: `JetBrains Mono`, `Fira Code`, `IBM Plex Mono`, `Source Code Pro`, `Space Mono`, `Roboto Mono`, `Ubuntu Mono`, `Geist Mono`
- **Handwriting (1)**: `Architects Daughter`

### Header & Footer Chrome + Language Switcher Variants
- **4 `site_header` layouts**: `inline-left`, `inline-center`, `stacked`, `centered-stacked`, supporting `sticky_mode` (`always`, `on_scroll_up`, `none`), `transparent_on_home`, 4 Mega Menu modes (`dropdown`, `columns`, `visual_grid`, `tabbed_sidebar`), optional `show_cart_total`, `category_nav_bar`, and `mini_header`.
- **4 Selectable Language/Market Switcher Variants (`language_switcher_style`)**: Available across `mini_header`, `site_header`, and `footer_utility` (plus `footer_utility.show_language_switcher` visibility toggle):
  1. `"dropdown"`: Clean shadcn dropdown menu switching active locale directly, plus a `"Change country & currency..."` item opening the full Country/Currency/Language dialog when multiple markets/currencies exist.
  2. `"compact_code"`: Ultra-compact code badge trigger inside the mini header bar with fast dropdown + market modal handoff.
  3. `"pill_modal"`: Full pill trigger (`Country · Language · Currency`) opening the unified Country/Currency/Language modal.
  4. `"outlined_pill"`: Surface-inheriting bordered pill trigger (`border-current/25`, `bg-transparent`).
- **Surface-safe Chrome Hover**: All `mini_header` and `footer_utility` triggers (language switcher, compact `AuthDropdownMenu`, `ThemeToggleButton`) explicitly use `text-inherit hover:text-inherit hover:bg-current/10` so dark or primary-colored header bars never flash dark text or mismatched hover backgrounds.
- **4 `footer` layouts & 2 `footer_utility` alignments**: `multi_column`, `centered_editorial`, `newsletter_top`, `compact_bar`; `split` and `centered`.

### Sticky Add-to-Cart Bar, Mobile Nav & Support Bubble Layering
- **`StickyAddToCartBarClient` (PDP)**:
  - On live storefronts (`!isEditing`), portals directly to `document.body` via `createPortal` so `<SectionFrame>`'s `isolation: isolate` never traps it behind `<SiteFooter>`.
  - Uses `IntersectionObserver` on `<footer>` (`scrolledPast && !isFooterVisible`) to retract cleanly before reaching footer social links or language switchers.
  - Offsets `bottom` above `--storefront-mobile-nav-height` and publishes `--storefront-sticky-bar-height`.
  - In Theme Editor mode (`isEditing`), displays a clear localized preview banner inside the canvas explaining its live fixed behavior.
- **Support Bubble (`StorefrontChatWidget`)**: Dynamically positions at `bottom: calc(1rem + var(--storefront-sticky-bar-height, 0px) + var(--storefront-mobile-nav-height, 0px))` (`z-50`) so it never overlaps Sticky Add-to-Cart CTA buttons, Mobile Bottom Nav, or Footer controls.

## Merchant Configuration

- Open **Settings → Product Card** (or click the Product Card badge directly in live preview) to customize grid appearance storewide.
- Select `mini_header`, `site_header`, or `footer_utility` in the Theme Editor Layout tab to pick your preferred `language_switcher_style`.

## Customer Experience

- Shoppers experience consistent card spacing, instant dropdown language switching or full country/currency selection, and collision-free floating bars on both desktop and mobile viewports.

## Limits, Constraints & Edge Cases

- Built-in shadcn UI primitives in `src/components/ui/*.tsx` are never directly modified for theme overrides; styling hooks run cleanly through CSS custom properties (`--button-*`, `--card-*`) in unlayered CSS after `@layer base` in `globals.css` (winning cleanly over Tailwind v4 `@layer utilities`) and call-site classes.
- `sticky_mode` replaces legacy `sticky_header` booleans across all v8 themes.

## FAQ & Troubleshooting

**Q: Why did changing `cards.hover_effect` or `ui_chrome.button_style = "outline-minimal"` matter across themes?**  
A: All global tokens in `apply-theme.ts` and `globals.css` map 1:1 to storefront card and `[data-slot="button"][data-variant="default"]` CSS variables with zero orphan settings.

**Q: Does the Sticky Cart Bar cover my footer language switcher when someone scrolls to the bottom?**  
A: No. `StickyAddToCartBarClient` portals above `SectionFrame`, observes `<footer>` intersection, retracts automatically as soon as the footer enters the viewport, and pushes the Support Bubble cleanly above itself via CSS custom properties.
