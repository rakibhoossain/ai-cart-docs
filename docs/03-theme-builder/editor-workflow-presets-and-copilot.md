---
id: editor-workflow-presets-and-copilot
title: Visual Theme Editor Workflow, Saved Presets, Personalization & Copilot v2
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
summary: Real-time Visual Theme Editor postMessage sync, Shopify-style 1-way scroll sync, Undo/Redo, Saved Section Presets, Section Personalization & A/B experiments, Custom CSS, and Storefront Copilot v2.
keywords:
  - theme editor
  - live preview
  - scroll sync
  - section presets
  - personalization gate
  - custom css
  - copilot
  - a/b experiments
last_verified: "2026-12-17"
---

# Visual Theme Editor Workflow, Saved Presets, Personalization & Copilot v2

## Overview

The Visual Theme Editor (`/store/[shopId]/theme-editor`) embeds the live storefront inside a responsive preview viewport connected over a typed bidirectional `postMessage` bridge (`editor-protocol.ts`), paired with instant setting sync, Undo/Redo snapshots, reusable **My Library** section presets, audience/schedule personalization, A/B experiments, CodeMirror CSS editing, and **Storefront Copilot v2**.

## Core Business Logic & Rules

### Real-Time Editor Bridge & Shopify-Style 1-Way Scroll Sync
- **Zero-button field sync**: `ComponentSetting` watches React Hook Form mutations via `useWatch` and streams changes immediately into `EDITOR_LIVE_PATCH` / `EDITOR_LIVE_STYLE_PATCH` / `AICART_THEME_EDITOR_LIVE_UPDATE` messages to the iframe while queuing a debounced background save (`flushDirtyGroup`).
- **1-Way Scroll Sync (Shopify-style)**:
  - **Iframe -> Sidebar (`PREVIEW_SCROLL_SPY`)**: Scrolling inside the storefront preview reports visible section IDs to highlight them in the sidebar outline and gently scrolls the sidebar row into view (`scrollIntoView({ block: "nearest", behavior: "smooth" })`) — **only when the pointer is not hovering over the sidebar** (`!isSidebarHoveredRef.current`), so browsing the sidebar never jumps unexpectedly.
  - **Click -> Iframe (`EDITOR_SYNC_SELECTION`)**: Clicking any section or block in the sidebar scrolls the preview iframe smoothly to that element (compensating for sticky headers and suppressing `PREVIEW_SCROLL_SPY` echo until `scrollend` or user interaction). Manually scrolling the sidebar never triggers forced iframe jumps.
- **Undo / Redo & On-Canvas Controls**: Structural changes push snapshots (`pushLayoutSnapshot`) for instant undo/redo. Hovering over storefront sections in edit mode exposes inline quick actions (`move_up`, `move_down`, `duplicate`, `copy_style`, `paste_style`, `toggle_hide`, `delete`, `save_preset`, `ask_ai`), drag-and-drop section reordering (`PREVIEW_REORDER_SECTION`), and double-click inline text editing (`PREVIEW_INLINE_TEXT_EDIT`).

### Saved Section Presets ("My Library"), Custom CSS & Personalization
- **Saved Section Presets (`ShopSectionPresetService`)**: Merchants can save any customized section (settings, child blocks, `NodeStyle`, `custom_css`) to their shop library (`POST /admin/shop/{shopId}/layouts/section-presets`) and re-insert it on any compatible page template.
- **CSS & Custom HTML**:
  - **Global `styles.custom_css`** loads cleanly via `/api/theme-css` + `<ThemeCustomCssLoader />`.
  - **Section-scoped `custom_css`** (wrapped by `<SectionFrame>` across Header, Template, and Footer; edited with lazy-loaded CodeMirror 6 `<CssCodeEditor />` supporting theme CSS variable autocomplete and brace validation) isolates custom styles cleanly per section. Custom CSS is intentionally hidden at the Block level.
  - **`_custom_html` block**: Accepts HTML sanitized through `sanitizeStorefrontHtml` / `sanitizeCustomHtmlSnippet` to block unsafe scripts.
- **Audience & Schedule Personalization (`SectionPersonalizationGate`) & Spacing**:
  - Every section `NodeStyle` supports `desktop`/`mobile` device visibility, `audience` (`"all"`, `"guests"`, `"signed_in"`), and ISO `schedule_start` / `schedule_end` campaign windows (`DateTimeInput`) evaluated dynamically on the storefront.
  - **Vertical Section Spacing (`padding_top` / `padding_bottom`)**: Storefront template/footer spacing renders `calc(var(--spacing) * padding)` (`1` unit = `0.25rem` / `4px`; `0` flush for top hero sections beneath headers, `6–10` standard gaps). Never add empty `divider` sections purely for spacing.
  - **A/B Section Experiments**: Sections can hold experiment variants (`SectionExperimentDTO`) using deterministic visitor bucketing and conversion attribution (`experiment-allocation.ts`).

### Storefront Copilot v2 (`storefront-agent`)
- **4 Intent Tiers (`classifyStorefrontIntent`)**: Routes prompts cleanly for speed and token efficiency:
  1. `style_tweak`: Direct `patch_theme_tokens` + `generate_color_palette` CSS variable patches (`0ms` live apply), grounded in `fontSans` / `fontSerif` / `fontMono` tokens from `use-storefront-copilot.tsx`.
  2. `full_retheme`: Deterministic 6-seed palette expansion (`expandSixSeedPalette`, zero extra LLM calls).
  3. `surgical_edit`: Scoped single-section/block context (`patch_section`, `patch_block`, `patch_theme_tokens`, `design_page_seo`).
  4. `page_architect`: Full page/section structure (`mutate_structure`, `design_full_page_layout`) grounded in real collections, menus, and media (`formatStoreAssetIndex`), including all 12 `banner` layouts, `cards.*`, and `product_card.*`.
- **Self-Hosted Font Enforcement & Self-Healing Validation (`theme-style-validator.ts` & `layout-validator.ts`)**: Copilot prompts list all **35 self-hosted CDN fonts** (`CURATED_CDN_FONT_NAMES`), and `sanitizeHostedFontStack` sanitizes any hallucinated/unhosted LLM font back to verified CDN or system fallbacks. `layout-validator.ts` rejects disallowed page sections, enforces block `limit` caps, permits single-block banners for `"five"`, `"split_hero"`, and `"editorial_cards"`, auto-nests misplaced Level-1 blocks into compatible containers, clamps and snaps `range` values to `step`, sanitizes CSS/HTML, and respects `locked: true` sections.
- Protected by `PERMISSION.THEME_EDIT` and subscription AI token quotas (`validateSubscriptionAndUsage`).

## Merchant Configuration

- Use **Layout** tab to inspect Header, Template, Footer sections, open **Saved Presets (My Library)**, or click **Save Preset** on any customized section.
- Use **Settings** tab for global tokens (`Colors`, `Typography`, `Product Card`, `Buttons & Spacing`, `Cookie Banner`, `Global Custom CSS`) or switch to the **Copilot** panel for natural-language edits with 1-click Undo.
- Use **Page SEO** tab (`page-seo`) to override per-template SEO metadata.

## Customer Experience

- Published changes invalidate `LAYOUT_AND_THEME` caches and take effect immediately on live storefronts without disrupting draft editor sessions (`LayoutDraftSession`).

## Limits, Constraints & Edge Cases

- Locked core sections cannot be deleted or hidden via UI or Copilot.
- Selecting Product Card elements directly on the live storefront canvas (`PREVIEW_GLOBAL_SETTINGS_CLICKED`) jumps straight to **Settings → Product Card**.

## FAQ & Troubleshooting

**Q: Why doesn't scrolling the left section list jump the storefront preview anymore?**  
A: Hivezar uses Shopify-style 1-way scroll sync: scrolling the preview highlights the visible section in the sidebar (unless your mouse is inside the sidebar), while clicking a section or block in the sidebar smoothly scrolls the preview to it without fighting manual sidebar browsing.

**Q: How do I schedule a seasonal flash-sale banner only for signed-in VIPs?**  
A: Select the section, open its **Style** inspector tab, set **Audience** to `"signed_in"`, and pick **Campaign Schedule** start/end timestamps using the Date & Time picker.
