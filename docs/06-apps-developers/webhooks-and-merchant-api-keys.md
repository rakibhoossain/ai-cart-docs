---
id: webhooks-and-merchant-api-keys
title: Outbound Webhooks, Signature Verification, and Scoped API Keys
category: 06-apps-developers
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings/integrations
storefront_routes: []
summary: Explains Hivezar outbound webhook subscriptions, HMAC-SHA256 signing (X-Hivezar-Signature), SSRF protection, retry backoff, delivery inspection, and scoped Bearer API keys (hzk_live_*).
keywords:
  - webhooks
  - X-Hivezar-Signature
  - WebhookPayloadSigner
  - SSRF protection
  - api keys
  - hzk_live_
  - ApiKeyScopeMapper
  - AdminWebhookResource
last_verified: "2026-12-17"
---

## Overview

Hivezar enables agencies, ERP/WMS connectors, Zapier/Make/n8n workflows, and custom automation pipelines to integrate securely via **Outbound Webhooks** (`AdminWebhookResource`) and **Scoped API Keys** (`AdminApiKeyResource`), both managed under **Settings > Integrations** (`/store/[shopId]/settings/integrations`).

## Core Business Logic & Rules

### Outbound Webhooks (`org.aicart.webhook`)
- **Supported Event Topics (`WebhookTopic.ALL_TOPICS`)**:
  - `order.created`
  - `order.paid`
  - `order.fulfilled`
  - `order.cancelled`
  - `order.refunded`
  - `product.created`
  - `product.updated`
  - `inventory.updated`
  - `customer.created`
  - `draft_order.completed`
- **Post-Commit Dispatch**: `DomainWebhookEventListener` captures domain events cleanly after transaction commit (`AFTER_SUCCESS`), writing `webhook_deliveries` rows without slowing checkout or order APIs.
- **HMAC-SHA256 Signature Headers (`WebhookPayloadSigner` & `WebhookDispatchService`)**:
  Every HTTP POST delivery (`User-Agent: Hivezar-Webhooks/1.0`, `10s` request timeout) sends:
  - `X-Hivezar-Signature`: formatted as `t=<epoch>,v1=<hex>`, where `<hex>` is `HMAC_SHA256(secret, "<epoch>." + rawBody)` encoded as lowercase hex.
  - `X-Hivezar-Topic`: e.g., `order.paid`.
  - `X-Hivezar-Delivery-Id`: UUID of the `webhook_deliveries` row (use for receiver idempotency!).
  - `X-Hivezar-Shop-Id`: UUID of the shop.
- **SSRF Defense**: Webhook target URLs are validated by `SsrfUrlValidator` at subscription creation, subscription edit, **and** immediately before outbound HTTP dispatch (preventing DNS rebinding attacks against `127.0.0.1`, private RFC1918 networks, link-local, or cloud metadata IPs like `169.254.169.254`).
- **Retry Backoff & Auto-Disable**: Non-2xx responses retry with exponential backoff (`PENDING` / `RETRYING` -> `DELIVERED` or `FAILED`). Consecutive failures increment `failure_streak` and automatically pause unhealthy endpoints (`disabled_at`).
- **Inspection & Replay (`AdminWebhookResource` at `/admin/shop/{shopId}/webhooks`)**: Merchants can inspect delivery logs (`/{id}/deliveries`), trigger test payloads (`/{id}/test`), and replay failed deliveries (`/deliveries/{deliveryId}/retry`).

### Scoped Merchant API Keys (`org.aicart.apikey`)
- **Token Format (`ShopApiKeyService`)**: Raw keys carry the prefix `hzk_live_` and are shown **once** upon creation (`CreateShopApiKeyResponseDTO`). Only the truncated `key_prefix` and cryptographic hash (`key_hash`) are stored in `shop_api_keys`.
- **Supported Scopes (`ApiKeyScopeMapper.ALL_SCOPES`)**:
  - `orders:read` -> `ORDER_VIEW`
  - `orders:write` -> `ORDER_EDIT`, `ORDER_FULFILL`, `ORDER_REFUND`
  - `products:read` -> `PRODUCT_VIEW`
  - `products:write` -> `PRODUCT_DELETE`
  - `customers:read` -> `CUSTOMER_VIEW`
  - `inventory:write` -> `INVENTORY_EDIT`
  - `webhooks:write` -> `SETTINGS_EDIT`
- **Authentication & Isolation (`ApiKeyAuthenticationMechanism` at `@Priority(2000)`)**:
  - Clients authenticate using `Authorization: Bearer hzk_live_<token>`.
  - Intercepts requests ahead of standard JWT authentication, resolves the active unrevoked/unexpired key on a worker thread, assigns role `USER_MEMBER` (never `USER_OWNER`), binds `SHOP_ID` & `TENANT_ID` so PostgreSQL RLS (`NOBYPASSRLS`) remains strictly enforced, and attaches mapped fine-grained permissions.

## Merchant Configuration

1. Navigate to **Settings > Integrations** (`/store/[shopId]/settings/integrations`).
2. **Webhooks Tab**:
   - Click **Add Webhook**, provide a name, public HTTPS destination URL, and check desired event topics.
   - Reveal and store the signing secret (`t=<epoch>,v1=<hex>` verification) in your receiving server.
   - Use **Send Test Event** and inspect HTTP response codes/latency in the **Delivery Log Inspector**; click **Retry** on any failed delivery.
3. **API Keys Tab**:
   - Click **Create API Key**, choose a descriptive name, select least-privilege scopes (e.g., `orders:read`, `inventory:write`), and pick an optional expiration date using the shadcn Calendar.
   - Copy the `hzk_live_...` token immediately from the one-time reveal modal (cannot be viewed again later) and revoke compromised keys anytime.

## Customer Experience

Webhooks and API Keys are strictly merchant/back-office developer integrations and do not expose UI routes to storefront shoppers.

## Limits, Constraints & Edge Cases

- **Never share owner privileges**: API keys always authenticate as `USER_MEMBER` limited to explicitly granted scopes and a single `shop_id`. Owner-only operations (billing, shop deletion, team ownership transfer) cannot be invoked with an API key.
- **No escaped angle brackets inside localized i18n strings**: Message descriptions referencing `t=<epoch>,v1=<hex>` use safe ICU formatting so Next.js `next-intl` never throws `INVALID_MESSAGE: UNCLOSED_TAG`.
- **Signature timestamp tolerance**: Receivers should compute `HMAC_SHA256(secret, t + "." + rawRequestBody)`, compare against `v1` in constant time, and reject stale `t` timestamps (e.g., older than 5 minutes) to prevent replay attacks.

## FAQ & Troubleshooting

- **How do I verify `X-Hivezar-Signature` in Node.js?**  
  Parse `t` and `v1` from `X-Hivezar-Signature` (`t=<epoch>,v1=<hex>`), compute `crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')`, and compare with `crypto.timingSafeEqual`.
- **Why did my webhook delivery fail with `Blocked outbound webhook URL by SSRF policy`?**  
  `SsrfUrlValidator` blocks loopback (`127.0.0.1`, `localhost`), private IPv4/IPv6 ranges, and metadata endpoints. Point webhooks to a valid public HTTPS endpoint.
- **I lost my `hzk_live_...` API key—can support recover it?**  
  No. Raw keys are hashed immediately on creation. Revoke the lost key and generate a new API key in `/store/[shopId]/settings/integrations`.
