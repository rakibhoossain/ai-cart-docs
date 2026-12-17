---
id: shops-domains-and-well-known
title: Shops, Custom Domains & Global .well-known File Hosting
category: 01-platform
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/settings/domains
  - /store/[shopId]/settings/payment
  - /store/[shopId]/settings/routing
storefront_routes:
  - /.well-known/[...slug]
  - /favicon.ico
  - /robots.txt
  - /sitemap.xml
summary: How custom domains, DNS health verification, subdomain routing, and direct R2-backed .well-known verification file serving (including Apple Pay domain association) work.
keywords:
  - custom domains
  - dns verification
  - well-known
  - apple pay domain association
  - file storage
  - cdn
last_verified: "2026-12-17"
---

# Shops, Custom Domains & Global `.well-known` File Hosting

## Overview

Every Hivezar storefront receives an instant platform subdomain (`<handle>.hivezar.com` / local `.aicart.localhost`) upon provisioning and supports unlimited custom apex and subdomain bindings, canonical host routing, dynamic favicon/logo delivery, and raw `/.well-known/*` verification file hosting for Apple Pay, Android Asset Links, Universal Links, and `security.txt`.

## Core Business Logic & Rules

### Domain Resolution & Verification (`DomainHealthChecker`)
- Incoming storefront requests identify the target shop by matching the normalized `Host` header against `shops` allowed hosts (`shop_domains` table + platform subdomain).
- DNS checks verify `A` / `CNAME` records and SSL readiness before marking a custom domain verified for canonical redirects.
- **Canonical Routing**: When a verified primary custom domain is enabled, storefront middleware (`ai-cart/src/proxy.ts`) redirects secondary aliases to the canonical host — **except** paths exempt from canonical and locale redirects (notably `/.well-known/*`, `/api/*`, and `/llms.txt`).

### Global `/.well-known/*` R2 Architecture (`WellKnownFileService`)
Instead of storing domain-verification text blobs in database columns on `shop_domains` or building single-purpose endpoints, Hivezar stores `.well-known` files cleanly in R2:
- **Storage path convention**: `shops/{shopId}/well-known/{originalFileName}` (preserving the exact uploaded filename without adding extra extensions — e.g. `apple-developer-merchantid-domain-association`, `assetlinks.json`, `apple-app-site-association`, `security.txt`).
- **Unified `FileStorage` ownership & quota**: Each uploaded `.well-known` file is recorded in `file_storage` with `file_type = 'well_known'`, enforces a `65,536` byte (`64 KB`) single-file cap, counts toward the tenant's storage quota in `TenantQuotaService`, and is hidden from default Media Library gallery listings (`MediaRepository` excludes `well_known` by default).
- **Direct Next.js Catch-All Delivery (`/.well-known/[...slug]/route.ts`)**:
  - `proxy.ts` bypasses both locale prefixing (`/en/...`) and canonical redirects for all `/.well-known/*` requests so Apple/Google domain verifiers never hit a `307` or `308` redirect.
  - The storefront route resolves `x-shop-id`, validates slug segments (blocking path traversal), fetches `${BUCKET_CDN}/shops/${shopId}/well-known/${slug.join('/')}` directly from R2 CDN without hitting Quarkus on every verification poll, and returns **`HTTP 200 OK`** with `Content-Type: text/plain` or `application/json`, `X-Content-Type-Options: nosniff`, and strict sandbox CSP headers.

## Merchant Configuration

- **Connect a Custom Domain** (`/store/[shopId]/settings/domains`): Add your domain, copy the displayed DNS `CNAME` / `A` target, click **Verify DNS**, and optionally mark it as the primary canonical domain.
- **Upload Apple Pay Domain Association** (`/store/[shopId]/settings/payment`):
  - Edit an active Stripe or PayPal payment method (upload control appears in **Edit** mode when Apple Pay is enabled).
  - Upload the domain-association file (`POST /admin/shop/{shopId}/payment-methods/{id}/apple-pay-domain-file`), which persists the reference (`apple_pay_domain_association_file_id` and CDN URL) inside `payment_methods.configuration`. Deleting the file removes the `FileStorage` row, decrements tenant storage usage, and deletes the R2 object.

## Customer Experience

- Domain verifiers and wallets (Apple Pay on Safari, Google App Links, Universal Links) receive a fast `HTTP 200 OK` response directly from `https://<your-domain>/.well-known/<filename>`.
- Browsers load the shop's configured favicon via `/favicon.ico` and crawlers follow `/robots.txt` and `/sitemap.xml` dynamically scoped to the shop.

## Limits, Constraints & Edge Cases

- `.well-known` uploads are capped at **64 KB (`65,536` bytes)** and require active tenant storage quota.
- The Apple Pay domain-association upload control is available on **Edit** of a configured payment method (not initial creation) so gateway keys and Apple Pay toggle are established first.
- If `shops.seo_noindex = true`, `/robots.txt` disallows indexing and `/llms.txt` returns `404 Not Found`.

## FAQ & Troubleshooting

**Q: Why does Apple Pay domain verification fail with a 307 redirect?**  
A: Domain verifiers reject HTTP redirects on `/.well-known/apple-developer-merchantid-domain-association`. Ensure requests hit the verified domain directly and confirm the file was uploaded inside the active Stripe/PayPal payment method settings so `shops/{shopId}/well-known/apple-developer-merchantid-domain-association` exists on R2.

**Q: Do `.well-known` files clutter my Media Library?**  
A: No. They use `file_type = "well_known"`, which is excluded from standard Media Library listings while still counting accurately toward tenant storage quota.
