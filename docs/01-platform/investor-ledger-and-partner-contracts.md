---
id: investor-ledger-and-partner-contracts
title: Investor Module, Double-Entry Ledger & Partner Contracts
category: 01-platform
audience:
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /investors
  - /investors/periods
  - /investors/reports
  - /accounting
  - /contracts
  - /investor/earnings
  - /investor/payouts
storefront_routes: []
summary: Architecture guide to the GAAP-aligned append-only double-entry General Ledger (1010-6990), 6-point reconciliation engine, /accounting charts and Balance Sheet, Paid vs Promotional voucher accounting, REVENUE_SHARE and NET_PROFIT_SHARE investor waterfalls, self-hosted TinyMCE rich HTML Contract Editor, private PDF vault, and minimal executive dual-signature flow.
keywords:
  - double-entry ledger
  - investor
  - revenue share
  - net profit share
  - reconciliation
  - balance sheet
  - vouchers
  - contract editor
  - holdback
last_verified: "2026-12-20"
---

# Investor Module, Double-Entry Ledger & Partner Contracts

`ai-cart-subscription` enforces a GAAP-aligned, append-only double-entry General Ledger (`migrations/048_double_entry_ledger_and_investor_module.sql` through `migrations/054_gaap_vouchers_fx_and_audit_accounts.sql`) powering multi-currency invoicing, paid & promotional cash vouchers, revenue-share royalties, net-profit equity distributions, referral commissions, operating expenses, and unified digital/wet-signed partner contracts.

---

## 1. Chart of Accounts (`1010–6990`)

| Code Range | Account Type | Key Accounts |
| :--- | :--- | :--- |
| `1010–1200` | `ASSET` | `1010` Stripe Clearing, `1020` Bank Clearing, `1030` MFS Clearing, `1100` AR, `1200` Partner Clawback Receivable |
| `2100–2500` | `LIABILITY` | `2100` Cash-Backed Tenant Wallet, `2110` Non-Cash Proration/Gift Reserve, `2120` Unredeemed Paid Voucher Liability, `2200` Sales Tax/VAT Payable, `2310/2320` Referral Pending/Available, `2410/2420` Investor Pending/Available, `2500` Accrued OpEx Payable |
| `3100–3200` | `EQUITY` | `3100` Retained Earnings / Treasury, `3200` Owner Draws / Founder Dividends |
| `4100–4910` | `REVENUE` | `4100` Tariff Plans, `4200` Order Commissions, `4300` Add-Ons, `4400` App Subscriptions, `4500` Manual, `4510` Voucher Breakage Revenue, `4520` FX Conversion Fee Revenue, `4900` Refunds Contra-Rev, `4910` Non-Cash Credits Contra-Rev |
| `5100–5300` | `COGS` | `5100` Gateway Fees, `5200` Referral Expense, `5300` Investor Royalty Expense |
| `6100–6990` | `EXPENSE` | `6100` Hosting, `6200` AI/APIs, `6300` Payroll, `6400` Retainers, `6500` Marketing, `6600` Legal/Tax, `6900` Other OpEx, `6990` FX Rounding Adjustment (≤ 2 cents plug) |

### Double-Entry Journal Matrix

| Event Type | Debit (DR) | Credit (CR) | Notes |
| :--- | :--- | :--- | :--- |
| `INVOICE_SETTLED` | `1010`/`1020`/`1030` (Cash), `2100` (Wallet), `2120` (Paid Voucher), `4910` (Non-Cash Promo) | `4100–4500` (Net Rev), `2200` (VAT/Tax) | Mixed-channel settlement supported |
| `WALLET_TOPUP_PAID` | `1010`/`1020`/`1030` | `2100` | Zero partner commission accruals |
| `WALLET_FX_CONVERSION` | `2100` (source currency) | `2100` (target currency), `4520` (1% FX fee) | Balanced via `6990` for ≤ 2¢ drift |
| `VOUCHER_BATCH_ISSUED` | `1010`/`1020`/`1030` | `2120` | Paid batches only (`is_promotional = false`) |
| `VOUCHER_FX_CONVERSION` | `2120` (voucher currency) | `2120` (invoice currency), `4520` (1% FX fee) | Cross-currency direct invoice payment |
| `VOUCHER_REDEEMED_TO_WALLET` | `2120` | `2100`, `4520` (if cross-currency) | Transfers voucher float to cash-backed wallet |
| `VOUCHER_REVOKED` / `VOUCHER_EXPIRED_BREAKAGE` | `2120` | `4510` (breakage) or `1010/1020/1030` (cash refund) | Releases unredeemed paid liability |
| `INVOICE_REFUND_CREDIT_NOTE` | `4900` (net), `2200` (prorated VAT) | `1010/1020/1030` (cash) or `2100` (`RefundToWallet`) | Enforces 14-day lock unless late dispute |
| `REFERRAL_ACCRUED_PENDING` / `INVESTOR_ROYALTY_PENDING` | `5200` / `5300` | `2310` / `2410` | Held for `14 + 5 = 19` days |
| `REFERRAL_MATURED_AVAILABLE` / `INVESTOR_MATURED_AVAILABLE` | `2310` / `2410` | `2320` / `2420` | Auto-offsets clawbacks (`1200`) |
| `REFERRAL_PAYOUT_PAID` / `INVESTOR_PAYOUT_PAID` | `2320` / `2420` | `1020` / `1030` | Uses frozen payout claim snapshot & FX rate |
| `OPERATING_EXPENSE_RECORDED` | `6100–6900` | `1020` (paid) or `2500` (accrued AP) | Server-authoritative FX rate |
| `OPERATING_EXPENSE_PAID` | `2500` | `1010`/`1020`/`1030` | Settles accrued AP via `POST /admin/expenses/{id}/pay` |
| `PLATFORM_OWNER_WITHDRAWAL` | `3200` | `1020`/`1030` | `OWNER_DRAW` / `PROFIT_DISTRIBUTION` only |
| `PLATFORM_OPERATING_WITHDRAWAL` | `6100/6200/6500/6600/6900` | `1020`/`1030` | Operational treasury withdrawals |

### Multi-Currency Money & Liability Flow

```mermaid
flowchart LR
    M["Merchant Payments (USD / EUR / BDT / GBP)"] --> C["Cash Clearing (1010 / 1020 / 1030)"]
    C --> V["Paid Voucher Reserve (2120)"]
    C --> W["Cash Wallet (2100)"]
    V --> W
    V --> B["Breakage Rev (4510)"]
    V --> FX["FX Fee Rev (4520)"]
    W --> FX
    C --> R["Net Revenue (4100-4500) + VAT (2200)"]
    W --> R
    V --> R
    R --> H["Holdback Payables (2310 / 2410)"]
    H -->|"19 days"| P["Available Payables (2320 / 2420)"]
    P --> O["Multi-Currency Partner Payouts (Bank / Wise / MFS)"]
```

### Strict Ledger Invariants
- **Append-Only Immutability**: PostgreSQL `BEFORE UPDATE OR DELETE` triggers block mutations on `ledger_journal_entries`, `ledger_postings`, and `partner_contract_acceptances`.
- **Deferred Balance Trigger**: Every commit asserts `SUM(base_debit_cents) == SUM(base_credit_cents)` (and `SUM(debit_cents) == SUM(credit_cents)` on single-currency entries).
- **Idempotency**: `UNIQUE (event_type, source_table, source_id, revision)` prevents duplicate postings on webhook/scheduler retries.
- **Zero Hardcoded `'USD'` Fallback**: All amounts store integer cents alongside explicit ISO-4217 currency and frozen `currency_rate`.

---

## 2. Two-Tier Investor Waterfall

1. **`REVENUE_SHARE` (First-Party Licensor / Regional / White-Label)**: Per-category rates in basis points (`0–10000`), optional `expense_deduction_mode` (`GROSS_NET_OF_TAX` or `NET_OF_REFERRALS`), optional `royalty_buyout_cap_cents` (auto-transitions `ACTIVE -> CAPPED`), optional `monthly_retainer_cents`, and optional `allow_tenant_visibility` (`false` default — merchant PII is anonymized as `INV-REF-<hash>`). Active `REVENUE_SHARE` + max active `REFERRAL_COMMISSION` bps per category cannot exceed `10000` (100%).
2. **`NET_PROFIT_SHARE` (Seed / Equity Investors — `/investors/periods`)**: Periodic (`MONTHLY`, `QUARTERLY`, `SEMI_ANNUAL`, `ANNUAL`) distributions declared through **Period Close & Dividends** (`/investors/periods`, `POST /admin/investors/periods/preview` & `/approve`). Calculated strictly from the GL Trial Balance after deducting refunds (`4900`), non-cash credits (`4910`), gateway fees (`5100`), referrals (`5200`), royalties (`5300`), and operating expenses (`6100–6990`), subject to the cumulative `min_treasury_reserve_cents` floor across liquid clearing cash (`1010 + 1020 + 1030`). Owner draws (`3200`) never reduce Net Profit. Locking a period blocks overlapping windows, posts `DR 3100 Retained Earnings / CR 2420 Investor Available Payable`, and creates immediately withdrawable `PROFIT_DISTRIBUTION` rows converted to each contract's `settlement_currency`.

For every exact formula, rounding rule, worked numerical example, and onboarding/provisioning flowchart (registration, referral onboarding, store creation, deferred KYC, proration, order commissions, vouchers, holdbacks, and `/investors/periods`), see [Complete Billing System, Calculations, Onboarding Flows & Period Close Reference](./billing-calculations-and-lifecycle-reference.md).

---

## 3. Unified Onboarding, Self-Hosted TinyMCE Contract Editor & PDF Vault

- **3 Pre-Filled Legal HTML Templates** (`partner_contract_templates`, upgraded by `migrations/049_professional_html_contract_templates.sql`): `revenue_share_v1`, `net_profit_share_v1`, and `referral_commission_v1`. Each template uses structured legal HTML (document header, metadata grid, numbered Articles, Schedule A table, callouts, waterfall table, and formal 2-column signature grid) with **date-only fields** (`{{effective_from}}`, `{{effective_to}}`, `{{execution_date}}` — zero `UTC` suffixes in templates, PDF letterhead `Date Issued`, or Certificate `Date Signed`). Admins can customize defaults or restore factory originals.
- **Self-Hosted TinyMCE `<ContractRichTextEditor />`** (`web-admin`): Uses `tinymce` (`^8.11.0`) + `@tinymce/tinymce-react` (`^6.3.1`) self-hosted from `/tinymce/tinymce.min.js` (`licenseKey="gpl"`, copied by `postinstall.mjs` into `public/tinymce/` and gitignored). Supports `Edit | Split | Preview | Compare vs v1` views, theme-synced `oxide-dark` / `oxide` toolbar skins, crisp literal-ink `.contract-paper` A4 preview (safe in both Light and Dark modes), categorized `{{variable}}` chip inserter, `DOMPurify` client-side preview sanitization, unresolved-token send blocker, and live Gotenberg draft PDF preview (`POST /api/v1/admin/contracts/preview-pdf`).
- **Deterministic PDF Parity & Server-Side Sanitization**: Backend interpolates HTML templates with HTML-escaped variable values and enforces strict allowlist sanitization via `internal/pdf/sanitize_html.go` (`golang.org/x/net/html` — stripping unsafe elements/attributes/URLs/CSS and converting `<!-- pagebreak -->` to `<div class="page-break"></div>`). Legacy Markdown contracts remain supported via pure-Go `github.com/yuin/goldmark` (`extension.GFM`). Draft previews carry a `DRAFT — NOT FOR EXECUTION` watermark; sent and executed documents omit it.
- **Hybrid Execution Flow**:
  1. `DRAFT` → Admin edits terms/rates, optionally uploads PDFs, clicks **Send for Signature** (interpolates, sanitizes, and freezes `rendered_terms_markdown` & `terms_sha256`).
  2. Partner downloads sign-ready Agreement PDF, optionally uploads wet/externally signed `PARTNER_SIGNED_PDF` (mandatory when `require_signed_pdf_upload = true`; validated `%PDF-` magic header, max 15 MB, server SHA-256).
  3. Partner submits ESIGN/eIDAS digital confirmation (`POST /api/v1/partner/contracts/{id}/accept`). SHA-256 mismatch returns **`409 Conflict`**; missing required signed PDF returns **`422 Unprocessable Entity`**.
  4. Optional `require_admin_countersign` routes through `PENDING_COUNTERSIGN` → `SUPERADMIN` countersign.
  5. Final activation supersedes any parent version (`v1 -> SUPERSEDED`, preserving historical earnings), generates and archives the immutable **`EXECUTED_CERTIFICATE`** PDF as structured HTML with full SHA-256 manifest and signer `Date Signed` audit trail (no `UTC`).
- **Minimal Executive Signature Block**: Both rendered PDFs (`internal/pdf/contract_renderer.go`) and `web-admin` previews (`ContractSignatureBlock.tsx`) use a clean, two-column executive signature block displaying only the signatory line / company signature image (`PNG`/`SVG`), name, title/entity (when distinct), and date — free of internal status pills, IP addresses, or duplicated Article 1 party addresses.
- **Unique Amendment Versioning**: Creating consecutive amendments (`CreateAmendment`) scans existing `-V<N>` suffixes via `AllocateNextAmendmentVersion` so repeated drafts increment cleanly (`-V2`, `-V3`, ...) without `SQLSTATE 23505` key collisions.
- **No Signature, No Accrual**: `DRAFT`, `PENDING_SIGNATURE`, and `PENDING_COUNTERSIGN` contracts always accrue zero earnings.

---

## 4. 6-Point GAAP Reconciliation Engine, `/accounting` Analytics & RBAC

`GET /api/v1/admin/accounting/reconciliation` verifies:
1. Trial Balance (`SUM(DEBIT) == SUM(CREDIT)`)
2. Accounting Equation (`Assets == Liabilities + Equity + Net Income`)
3. Partner Sub-Ledger Parity (`GL 2310/2320/2410/2420` vs `admin_users` pending/available counters & independent GL-backed referral commissions minus clawback offsets minus paid `referral_payout_claims` with `journal_entry_id`)
4. Wallet Liability Parity (`balance_cents == cash_backed_balance_cents + non_cash_balance_cents` across all `credit_accounts` and `GL 2100 >= 0`)
5. Sales Tax Liability Parity (`GL 2200` vs GL-posted invoices minus issued credit notes)
6. Unredeemed Paid Voucher Float Parity (`GL 2120` vs base-USD sum of remaining balances across all GL-backed `PAID` `ACTIVE`/`PARTIALLY_REDEEMED` vouchers)

### `/accounting` Business Analytics, Balance Sheet & Export
- **`GET /api/v1/admin/accounting/analytics?from=&to=&granularity=day|month`**: Returns `pnl`, `gross_margin_pct`, `net_margin_pct`, `timeseries`, `revenue_by_stream` (`4100–4520`), `opex_by_category`, `cash_by_channel` (`1010/1020/1030`), `currency_exposure`, and a cumulative `balance_sheet` computing:
  - `total_liquid_cash_cents = GL 1010 + GL 1020 + GL 1030`
  - `total_obligations_cents = GL 2100 + GL 2120 + GL 2200 + GL 2310 + GL 2320 + GL 2410 + GL 2420 + GL 2500`
  - `free_distributable_cash_cents = total_liquid_cash_cents - total_obligations_cents`
- **Dashboard Tabs**: `Overview & Charts` (default, custom responsive SVG charts), `Balance Sheet`, `6-Point Reconciliation`, `Journal Ledger` (includes voucher/FX/AP event filters), `Trial Balance & P&L`, and `Operating Expenses` (with inline **Mark Paid** button on `ACCRUED AP` rows).
- **Full Paginated Export**: `GET /api/v1/admin/accounting/export?format=csv|json` paginates up to `50,000` journal entries via `ListAllJournalEntries` (no hardcoded 200-row cap).

**Strict RBAC Isolation**: `INVESTOR` JWTs can access only `/api/v1/investor/*`, `/api/v1/partner/contracts/*`, `/api/v1/partner/payout-accounts/*`, `/api/v1/admin/auth/me`, and `/api/v1/admin/currencies`. Any access to `/admin/tenants`, `/admin/shops`, `/admin/invoices`, `/admin/users`, or `/admin/expenses` returns **`403 Forbidden`**.

---

## 5. Multi-Currency End-to-End Simulator

Run `make simulate-billing` inside `ai-cart-subscription` (local DBs only) to verify the full billing & GAAP accounting stack from scratch across **USD, EUR, BDT, and GBP**:
- HTML contract templates, dual-signature execution, consecutive `-V2`/`-V3` amendments, and signed PDF enforcement.
- All 5 invoice categories (`TARIFF_PLAN`, `ORDER_COMMISSION`, `ADDON`, `APP_SUBSCRIPTION`, `WALLET_TOPUP`).
- Paid EUR vouchers (cross-currency direct invoice payment, wallet redemption with 1% FX fee, breakage revocation to `GL 4510`) and promotional USD vouchers + admin `GIFT` (`non_cash_balance_cents`).
- Wallet FX conversion (`USD -> GBP` to `GL 4520`), EUR partial refund with VAT & `settlement_cents` proration, `RefundToWallet` atomic credit, Day-14 lock + multi-invoice same-tenant late chargebacks.
- Accrued EUR expense settlement (`MarkExpensePaid`), Owner Draw (`GL 3200`), audited quarterly period close (`SIM-Q4-2026`), BDT MFS referral payout, USD Wire & EUR Wise investor payouts, **6/6 GAAP reconciliation (`Var = 0`)**, balanced Balance Sheet, and CSV export.
- Clean up simulator-only records anytime with `make simulate-billing-reset`.
- Wipe **all** local transactional financial data (invoices, payments, vouchers, credits, expenses, withdrawals, commissions, earnings, payouts, ledger postings) while preserving users, plans, settings, templates, and contracts:
  `make reset-financial-data ARGS="--confirm-local-reset"` (strictly refuses non-local DB hosts and asserts 6/6 post-reset GAAP reconciliation).

### Transparent Partner Reports (`/investors/reports`)
- **`GET /api/v1/admin/investors/reports?from=&to=&format=json|csv|pdf`** (`SUPERADMIN` / `MANAGER` only): Shows total earnings (`4100–4520`), refunds/non-cash deductions (`4900`/`4910`), gateway fees (`5100`), referral share (`5200`), investor royalties (`5300`), profit distributions, operating expenses (`6100–6900`), and exact **Platform Retained Net**, alongside monthly trend charts, category share splits, holdback pipeline, per-partner contract breakdown, CSV export, and executive A4 PDF statement export (`RenderPartnerTransparencyPDF`).
- **`/investors/contracts`**: Displays contract term start/end dates, activation date, capital & buyout cap, governance badges, and a quick link to `/investors/reports`. Every contract editor field includes an interactive `<FieldHelpTooltip />` explaining its accounting/legal behavior.
- **`/users`**: Actions column uses a compact `MoreVertical` dropdown menu preserving root/superadmin hierarchy guards and partner contract shortcuts.

### Live FX Revaluation, Clearing Matcher & Automated Voucher Breakage
- **`GET /api/v1/admin/accounting/fx-revaluation`**: Marks open non-USD liability balances (`2100–2500`) to market using **live Quarkus USD exchange rates** (fail-closed if unavailable), reporting book USD vs market USD and unrealized FX gain/loss per currency.
- **`POST /api/v1/admin/accounting/clearing-reconcile`**: Matches external Stripe (`1010`), Bank (`1020`), or MFS (`1030`) settlement lines against GL clearing postings within ±3 days on exact currency, direction, and amount. Available in the `/accounting` **FX & Clearing** tab.
- **Automated Voucher Breakage Cron**: `scheduler.RunVoucherBreakageJob` (advisory lock `424246`) runs automatically alongside billing/dunning/maturation jobs to transition expired paid vouchers to `EXPIRED` and post `DR 2120 / CR 4510` breakage revenue.

---

## 5. Payout Destinations, Immutable Claim Snapshots & Server-Authoritative FX (`migrations/050`)

- **Saved Payout Destinations API (`/api/v1/partner/payout-accounts`)**: Accessible to `INVESTOR`, `REFERRAL`, and `SUPERADMIN`. Supports `GET /`, `PUT /`, `POST /`, and `DELETE /{accountId}`. Persists validated multi-account lists (`BANK_TRANSFER`, `WIRE`, `MFS` [`BKASH|NAGAD|ROCKET|UPAY`], `WISE`, `PAYPAL`, `CRYPTO_USDT` [`TRC20|ERC20|BEP20`]) inside `admin_users.payout_details` JSONB.
- **Claim-Time Immutable Snapshots**: Both `investor_payout_claims` and `referral_payout_claims` require a configured payout destination account on submission and store `payout_account_id`, `payout_details_snapshot` (JSONB), and `partner_notes` separately from Finance's outgoing `payout_reference` (wire/MFS TX ID) and `admin_notes`.
- **Zero Client-Supplied FX Rates & Contract Locking**:
  - Investor withdrawals lock `currency` strictly to the owned `ACTIVE`/`CAPPED` contract's `settlement_currency`, enforce `min_payout_cents`, reject foreign `contract_id` (IDOR), subtract open claims and clawback deficits, and compute `base_amount_cents` strictly from server-side `RateResolver.GetRateOrFail`.
  - Referral withdrawals lock to active `REFERRAL_COMMISSION` contract currency (when present), enforce `min_payout_cents` and `referral_clawback_cents`, and post balanced `REFERRAL_PAYOUT_PAID` (`DR 2320 / CR 1020|1030`) journal entries.
  - Platform owner withdrawals reject invalid/missing currencies (preventing `1.0/0.0` underflow bypass) and post balanced `PLATFORM_OWNER_WITHDRAWAL` (`DR 3200 / CR 1020|1030`) journal entries.
  - Operating expenses (`POST /api/v1/admin/expenses`) reject unknown categories and ignore client-supplied `currency_rate` in favor of authoritative server FX rates.
- **Unified Dashboard UX (`web-admin`)**: `<DataTable toolbar={...} />` embeds `<FilterToolbar />` inside the table card header (matching `/manual-payments`), `/contracts` renders a 12-column split layout (`5/12` controls/vault/signing + `7/12` sticky `.contract-paper` A4 preview), and Admin `/payouts` displays copyable `PayoutDestinationCard` snapshots for Finance dispatch.

---

## 6. Multi-Contract Integrity, GL-Backed Treasury & Migration `055`

- **Single Active Referral & Safe Amendments (`migrations/055`)**:
  - `chk_partner_role_contract_type` guarantees `REFERRAL` users hold only `REFERRAL_COMMISSION` and `INVESTOR` users hold only `REVENUE_SHARE` / `NET_PROFIT_SHARE`.
  - `uq_one_active_referral_contract` enforces at most one `ACTIVE` `REFERRAL_COMMISSION` contract per partner; `uq_one_live_child_amendment` and `pg_advisory_xact_lock('partner_contract_activation')` prevent sibling amendments from double-activating or exceeding `10,000 bps` caps.
  - `UpdateAdminUser` blocks role switches (`409 Conflict`) whenever active/pending contracts or unsettled partner balances remain.
  - `referral_payout_claims.contract_id` links referral payouts to the originating contract and passes `ContractID` on `GL 2320` postings.
- **Per-Contract Investor Balances & Clawback Isolation**:
  - `GET /api/v1/investor/dashboard` returns `contract_balances[]` with per-contract `pending_cents`, `available_cents`, `open_claims_cents`, `clawback_cents`, and `withdrawable_cents` in each contract's own `settlement_currency`.
  - `CreatePayoutClaim` / `ProcessPayoutClaim` enforce strict per-contract withdrawable limits (preventing cross-contract currency bypass or draining another contract's earnings), scope `CLAIMED` updates to `contract_id`, and allow withdrawing residual matured earnings from `PAUSED`/`SUPERSEDED`/`TERMINATED` contracts.
  - `MaturePendingDistributions` scopes automatic `GL 1200` clawback offsets strictly to the originating `contract_id`.
  - `GetPartnerTransparencyReport` computes per-contract `AvailableBaseCents = MAX(0, matured - clawback - paid)` (eliminating partial-payout double counting), aggregates `REFERRAL` rows per `contract_id`, date-filters category shares, and exposes `cumulative_royalty_settlement_cents` for matching-currency buyout cap progress.
- **GL-Backed Platform Treasury & Money-Flow Closure**:
  - `GetTreasurySummary` / `GetTreasurySummaryTx` compute `available_treasury_cents` directly from the GL (matching `BalanceSheet.FreeDistributableCashCents` cent-for-cent), and `CreatePlatformWithdrawal` locks `pg_advisory_xact_lock('platform_treasury_withdrawal')` and rejects withdrawals when `available_treasury_cents <= 0`.
  - `invoices.paid_voucher_applied_cents` separates `GL 2120` Paid Voucher settlements from `GL 2100` Cash-Backed Wallet settlements across mixed-channel invoices and Reconciliation Check #6.
  - `Check #4` (`WALLET_BUCKET_PARITY`) verifies exact per-currency `credit_accounts.cash_backed_balance_cents == GL 2100` minor units.
  - `<FieldHelpTooltip />` documents complex accounting behavior across `VouchersPage` (Paid Prepaid `GL 2120` vs Promotional Goodwill Non-Cash), `PayoutsPage`, `DistributionPeriodsPage`, `AccountingLedgerPage`, `FXAndClearingPanel`, `RefundInvoiceModal`, `CouponsPage`, `PlansPage`, `BillingSettingsPage`, `TenantDetailModal`, and `TenantCreditConvertModal`.
