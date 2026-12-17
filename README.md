# Hivezar (`ai-cart`) Knowledge Base & AI Agent Documentation

Pure-Markdown documentation, [`llms.txt`](https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms.txt) index, focused Theme Builder corpus, and pre-chunked RAG bundles describing Hivezar's commerce platform, business rules, merchant dashboard workflows, storefront behavior, and microservice contracts.

Designed directly for:
- **External AI Agents & Assistants**: Give your AI agent the `llms.txt` URL so it can accurately explain Hivezar features, limits, workflows, and troubleshooting steps.
- **Support Chatbots (RAG)**: Ingest `rag/chunks.jsonl` and `rag/manifest.json` into any vector/hybrid search index with route-aware metadata filtering.

---

## AI & RAG Entrypoints

- **AI Agent Index (`llms.txt`)**:  
  `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms.txt`
- **Focused Theme Builder v8 Corpus (`llms-theme-builder.txt`)**:  
  `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms-theme-builder.txt`
- **Full Documentation Bundle (`llms-full.txt`)**:  
  `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/llms-full.txt`
- **RAG Vector Chunks (`rag/chunks.jsonl`)**:  
  `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/rag/chunks.jsonl`
- **RAG Manifest (`rag/manifest.json`)**:  
  `https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main/rag/manifest.json`

---

## Documentation Domains

| Domain | Scope |
| --- | --- |
| `docs/01-platform/` | Microservice topology, multi-tenant PostgreSQL RLS, shops, custom domains, `.well-known`, team invitations, plans, quotas & R2 storage buckets |
| `docs/02-catalog/` | Products, variants, taxonomy, smart collections, multi-warehouse inventory, digital downloads, pre-orders, waitlist alerts, Q&A & i18n |
| `docs/03-theme-builder/` | 5-layer Theme Engine, Copilot v2, editor scroll sync, Global settings, sticky bar + chat coordination, SEO/JSON-LD/RTL + live **63 sections** & **56 blocks** schemas |
| `docs/04-checkout-payments/` | Cart drawer & checkout, 6 payment gateways + express wallets, digital gift cards & store credit wallet, markets/rounding, shipping & 249-country Go Tax Engine |
| `docs/05-orders-marketing/` | Orders, 10 courier integrations, returns & refunds, Draft Orders (B2B quotes), discounts, abandoned cart recovery, customer segments & lifecycle flows |
| `docs/06-apps-developers/` | Shopify-style Apps Marketplace (`size_chart`, `product_options`, `product_qa`), cross-service entitlements, outbound HMAC webhooks & scoped `hzk_live_*` API keys |
| `docs/07-ai-support-guide/` | Chatbot & AI-agent integration, chunk schema, route-aware RAG filtering & prompt grounding |

---

## Maintaining & Rebuilding

Requires Node.js `>= 20.0.0` with **zero npm dependencies**.

```bash
# 1. Pull live Theme Builder section (63) & block (56) schemas from ../ai-cart-dashboard
npm run sync:theme

# 2. Validate frontmatter, relative links, PII rules & regenerate llms*.txt + rag/*
npm run build

# 3. Convenience: sync theme schemas + build bundles in one command
npm run sync-and-build

# 4. CI drift check (fails if generated llms*.txt or rag/* are out of date)
npm run validate
```

To point generated links in `llms.txt` and `rag/chunks.jsonl` to a different branch or fork, pass `DOCS_BASE_URL`:

```bash
DOCS_BASE_URL="https://raw.githubusercontent.com/<org>/ai-cart-docs/<branch>" npm run build
```
