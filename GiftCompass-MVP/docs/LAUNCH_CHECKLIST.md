# GiftCompass launch checklist

> **Current state:** the public Railway deployment runs in **demo mode** (`GC_DEMO=1`, see README). It has demonstration stock, simulated payments, simulated email and a shared demo admin. Everything below is what is still needed to switch from that demo to real trading (`GC_DEMO=0`).

This list covers what must be in place before GiftCompass takes real orders. The admin overview (`/admin`) shows a live **Needs attention** box for most of these items.

## 1. Integration status (13 December 2026)

"Working" means it was tested end to end in this codebase. "Partial" means the code and tests are done, but the live provider has not been exercised, because that needs the owner's account and keys. "Missing" means it is not built.

| Area | Status | What exists | What is needed to make it fully operational |
|---|---|---|---|
| Payment | **Partial** | A Moyasar adapter: hosted invoice, server-side verification, a signed webhook, amount and currency matching, refunds, and duplicate-event protection. Tested against a mocked Moyasar API. A sandbox provider for staging. | A Moyasar merchant account, `MOYASAR_SECRET_KEY` and `MOYASAR_WEBHOOK_SECRET` set, and the webhook URL registered. Then one real test-card transaction and one refund in Moyasar test mode, and Apple Pay domain verification. Tap and HyperPay are not implemented: Moyasar alone covers Mada, Visa, Mastercard and Apple Pay. |
| Email | **Partial** | An SMTP adapter (nodemailer) and a Resend adapter. The outbox transport is tested: order confirmation, status emails, consent invitations, password reset and email verification. A message log in the admin. | SMTP credentials or `RESEND_API_KEY`, plus `MAIL_FROM` on a domain verified with SPF and DKIM. Send one real email and check that it lands in the inbox. SendGrid isn't needed (SMTP works with SendGrid if preferred). |
| WhatsApp | **Partial (off by default)** | A Meta WhatsApp Cloud API template sender. | A Meta Business account, a verified number, an approved template with one link parameter, and `WHATSAPP_*`. Meta requires the recipient's opt-in to business messages; set `WHATSAPP_OPTIN_CONFIRMED=1` only once your process complies. |
| SMS | **Partial** | Twilio and Unifonic adapters. | A provider account, credentials, and a sender ID registered with the CST for Saudi numbers. Send one real SMS. |
| TikTok | **Partial** | A consent system with official Login Kit OAuth for the recipient. Scopes are `user.info.basic` and `video.list`. Tokens are encrypted, used once, revoked and deleted. Tested with a mocked TikTok. | A TikTok developer app approved for Login Kit and the Display API, with redirect `https://<domain>/auth/tiktok/callback`, and `TIKTOK_*` set. **Reposts are not available** through any official API open to this use case. The Research API is limited to academic research. |
| Shipping | **Partial** | Zones (cities, fees, free-delivery threshold, estimates), carriers with tracking-URL templates, manual tracking numbers, order status emails. | No SPL, Aramex or SMSA API integration: these need business contracts and API credentials, which weren't available. Labels and pickups are created in the carrier's own portal, and the tracking number is entered in Admin → Orders. |
| Database | **Working** | SQLite on a persistent volume, versioned migrations (an upgrade from the live schema was tested), transactions, atomic writes. | Regular backups of `/data/giftcompass.db`. Plan a move to a managed database (e.g. Postgres) before high volume, because SQLite is a single file in a single process. |
| Analytics | **Partial** | Internal analytics from real data: revenue net of refunds, orders, average order value, conversion, abandoned checkouts, margins (once cost prices are entered), best sellers, low stock, and consent funnel numbers. | No external analytics (e.g. GA4 or Plausible). If added, update the privacy policy and CSP, and get cookie consent. |
| Auth | **Working** | Email and password (scrypt), sessions, CSRF, rate limits, password reset (needs email), email verification, account and data deletion. | — |

## 2. Business and legal

- [ ] Commercial registration (CR) number, VAT registration number, legal name and address entered under **Admin → Settings**. The invoice adds the ZATCA QR code only once a valid VAT number is set.
- [ ] ZATCA phase 2 (Fatoora) e-invoicing integration. **Not built.** Required for VAT-registered businesses in their assigned wave. GiftCompass currently produces a simplified tax invoice with a phase-1 QR code.
- [ ] Have the privacy policy and terms (`src/legal.js`) reviewed by a Saudi lawyer for PDPL and e-commerce law compliance, and set `CONTACT_EMAIL`.
- [ ] Maroof or Saudi Business Center registration of the store, if applicable.

## 3. Catalogue and stock

- [ ] Product images are still **hotlinked from the original brands' CDNs**. Replace them with photos GiftCompass owns, or has permission to use, before launch.
- [ ] Every product starts at **stock 0**. Receive the real stock under Admin → Inventory.
- [ ] Enter **cost prices** so that margins can be calculated, and review every selling price (the seed prices came from public retail prices).
- [ ] Review the starter wrapping options, shipping zones and fees, membership tiers and thresholds.

## 4. Configuration

- [ ] `NODE_ENV=production`, `BASE_URL`, `GC_SECRET_KEY` (32+ random characters, stored only in the host's secret store), `ADMIN_EMAILS`.
- [ ] `PAYMENT_PROVIDER=moyasar` with test keys; place a test order; refund it; then switch to the live keys.
- [ ] Do not set `ALLOW_TEST_PAYMENTS` in production.
- [ ] Email provider configured; send a test invitation to yourself.
- [ ] The volume is mounted at `/data`, and `/api/health` shows `"persistent":true`.

## 5. Known limitations

- **Client IP and rate limiting.** `src/auth.js` uses the left-most `X-Forwarded-For` value for per-IP rate limits. A client can spoof that header, so before launch it should use the address added by the platform's own proxy (on Railway, the right-most entry).
- **Admin language.** Admin screens are in English only. The customer-facing store is in English and Arabic.
- **Abandoned orders.** Orders left unpaid release their stock after the reservation window. Nothing emails the customer a reminder.
