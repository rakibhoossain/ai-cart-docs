---
id: chatbot-rag-and-agent-integration
title: AI Agent, llms.txt, and Support Chatbot RAG Integration Guide
category: 07-ai-support-guide
audience:
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/themes
  - /store/[shopId]/chat
storefront_routes:
  - /llms.txt
summary: Explains how external AI assistants and Hivezar's internal merchant support chatbot consume llms.txt, llms-theme-builder.txt, llms-full.txt, rag/chunks.jsonl, and rag/manifest.json for grounded, zero-hallucination answers.
keywords:
  - llms.txt
  - llms-full.txt
  - llms-theme-builder.txt
  - rag
  - chunks.jsonl
  - manifest.json
  - chatbot
  - prompt grounding
last_verified: "2026-12-17"
---

## Overview

This repository (`ai-cart-docs`) is structured natively for both external LLM coding/support agents (via `llms.txt` standards) and vector/hybrid RAG retrieval inside Hivezar's merchant and storefront support chatbots.

All machine-readable outputs are published directly as static UTF-8 text and JSONL artifacts anchored at `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main`.

## Core Business Logic & Rules

### Public Entrypoints & File Roles
- **`llms.txt`** (`https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms.txt`): Compact routing index listing every document's title, raw Markdown URL, category, `summary`, `dashboard_routes`, and `storefront_routes`. Best for agent web-fetch browsing on demand.
- **`llms-theme-builder.txt`** (`https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms-theme-builder.txt`): Focused Theme Builder v8 corpus bundling architecture, editor workflows, global settings, SEO/RTL, plus the auto-generated **63 sections** and **56 blocks** schemas. Ideal context window budget for Storefront Copilot or theme troubleshooting prompts.
- **`llms-full.txt`** (`https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms-full.txt`): Complete single-file concatenation of every documentation page in canonical category order.
- **`rag/chunks.jsonl`** (`https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/rag/chunks.jsonl`): Pre-chunked NDJSON records (split on `##` / `###` boundaries targeting `<= 2600` characters per chunk) ready for vector embedding or BM25 indexing.
- **`rag/manifest.json`** (`https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/rag/manifest.json`): Build inventory containing `content_hash`, chunk counts, document list, and route lookup metadata for incremental delta re-indexing.

### RAG Chunk Schema (`rag/chunks.jsonl`)
Each line in `rag/chunks.jsonl` is a standalone JSON object with deterministic fields:
- `chunk_id`: `<doc_id>#001`, `<doc_id>#002`, etc.
- `doc_id`, `title`, `section_heading`, `category` (`01-platform` .. `07-ai-support-guide`)
- `audience`: Array filtering `merchant`, `ai-agent`, `support-chatbot`, or `developer`
- `dashboard_routes`, `storefront_routes`: Exact Next.js route patterns for contextual route-aware retrieval
- `keywords`: Domain terms for hybrid keyword + vector scoring
- `source_url`: Canonical `https://raw.githubusercontent.com/...` URL for citations
- `content_hash`, `token_estimate`, `content`: SHA-256 content prefix hash for incremental upsert skipping and estimated LLM token count

### Grounding & Guardrails for Support Chatbots
1. **Route-Scoped Filtering**: When a merchant opens support chat from `/store/[shopId]/orders/drafts`, boost or pre-filter `rag/chunks.jsonl` entries where `dashboard_routes` matches the active route.
2. **Audience Filtering**: For shopper-facing widgets, restrict retrieval to chunks tagged `"customer-experience"` or audience `support-chatbot` while hiding internal architecture unless asked by an admin.
3. **Currency & Precision Rules**: Prompt agents must **never invent `"USD"` defaults**, must explain financial rules in minor-unit integer cents/basis points accurately, and must clearly distinguish active features from intentional system boundaries (such as digital orders excluding COD or storefront gift-card orders emailing `order.email`).

### Distinction from Per-Store `/llms.txt`
- **This repository's `/llms.txt`** documents the *Hivezar SaaS platform* (how merchants configure and operate Hivezar).
- **A merchant store's `/llms.txt`** (dynamically generated in `ai-cart` per store custom domain) exposes *that individual store's catalog, categories, collections, pages, and products*—returning `404` when `shops.seo_noindex = true`.

## Merchant Configuration

Merchants do not need to configure `ai-cart-docs` per shop. Support teams and custom AI agents point directly to the public URLs or ingest `rag/chunks.jsonl` into pgvector/Qdrant/Meilisearch. On storefront deployments, merchants control per-store `/llms.txt` visibility via `shops.seo_noindex` in store SEO settings.

## Customer Experience

When integrated into Hivezar support chat or an external LLM assistant, merchants receive accurate step-by-step guidance referencing exact dashboard navigation paths (e.g., **Settings > Payment**, **Orders > Drafts**, **Settings > Apps**) and accurate behavioral explanations for tax, wallet fees, courier errors, digital downloads, and theme settings.

## Limits, Constraints & Edge Cases

- **Drift Prevention (`npm run validate`)**: `scripts/build-ai-docs.mjs --check` validates unique kebab-case IDs, ISO dates (`YYYY-MM-DD`), valid categories, zero fake PII strings, valid relative Markdown links, and zero uncommitted diff drift on generated `llms*.txt` / `rag/*` files.
- **No dynamic runtime secrets**: Static files contain architectural logic, contracts, and public route patterns only—never database credentials, tenant tokens, or customer PII.

## FAQ & Troubleshooting

- **How do I update docs after adding or editing a Theme Builder section or block?**  
  Run `npm run sync-and-build` inside `ai-cart-docs`. `scripts/sync-theme-reference.mjs` parses live `schema-graph.generated.ts` from `ai-cart-dashboard` and regenerates both `sections-reference.md` and `blocks-reference.md`, then `build-ai-docs.mjs` updates `llms*.txt` and `rag/*`.
- **How do incremental RAG sync jobs avoid re-embedding unchanged chunks?**  
  Compare stored `content_hash` values in your vector database against `rag/manifest.json` or each line's `content_hash` in `rag/chunks.jsonl`, re-embedding only inserted or modified `chunk_id` records.
- **Which single URL should I give an AI coding or support agent first?**  
  Start with `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms.txt` (or `llms-theme-builder.txt` for Theme Builder tasks).
