# GiftCompass – AI gift shop for Saudi Arabia

GiftCompass is an online gift **retailer**. It buys and holds its own stock, sells it directly, takes payment on its own checkout, wraps each gift and ships it to the customer or the recipient. There are no affiliate links, referral links, redirects to other shops, external checkouts or commissions.

What makes it different is the AI gift finder. Shoppers describe the person they are buying for, either with a questionnaire or, **with that person's consent**, through TikTok interests the person chooses to share. GiftCompass then recommends products from **its own catalogue** and explains each pick. Products that are out of stock are never recommended as available.

The NLP from the CS4083 course project still powers the recommendations: negation-aware parsing in English and Arabic, BM25, Sentence-BERT and a hybrid ranker. The research write-up is in [`docs/PHASE3_REPORT.md`](docs/PHASE3_REPORT.md) and in an admin-only `/research` page.

| | |
|---|---|
| Run locally | `npm install` once, then `PAYMENT_PROVIDER=test node server.js` → <http://localhost:3000> |
| Stack | Node.js 18+ standard `http` server, no framework. A plain HTML/CSS/JS single-page app with server-rendered SEO metadata. SQLite (sql.js) with versioned migrations. Transformers.js (Sentence-BERT) and wink-nlp. |
| Store | Catalogue with stock levels, a cart, gift wrapping and cards, and a checkout with Saudi address and phone formats and 15% VAT. Payments run through Moyasar (Mada, Visa, Mastercard and Apple Pay on Moyasar's hosted page) and are confirmed by the server, never by the browser. Orders carry status history, shipping and tracking, and a tax invoice. Includes promotions and Silver/Gold/Platinum membership. |
| TikTok | A consent-request system. The buyer asks, the recipient grants or declines, and the recipient picks what to share. Requests go out in-app, or as an anonymous invitation by email, SMS or WhatsApp. The recipient can revoke the request or delete the data at any time. The buyer never sees raw TikTok data. Buying a gift never requires consent. |
| Languages | English and Arabic, with full right-to-left layout. Admin screens are English only. |
| Tests | `npm test` runs 55 automated tests, and `scripts/e2e.js` runs a browser walk-through on desktop, in Arabic and on mobile. |
| Deploy | A Dockerfile and `railway.json`, with a health check at `/api/health` and a persistent volume at `/data`. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) and [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md). |

---

## Demo mode (the public deployment)

The public Railway deployment runs in **demo mode**, which the Dockerfile turns on with `ENV GC_DEMO=1`. Demo mode does the following (implemented in `src/demo.js`):

- **Stock.** Every product gets *demonstration* stock once. It is recorded in the inventory history as `demo_seed`, and products that sell down are topped up again (`demo_restock`). Stock that an admin has changed is never overwritten.
- **Payments.** Checkout uses the built-in simulated payment provider: visitors pick "Simulate successful payment" or "Simulate failed payment". No card is asked for and no money moves. Every such order is flagged as a demo/test order, and a banner on every page says so.
- **Email.** Order and status emails are logged as `simulated` under Admin → Messages; nothing is delivered.
- **Demo admin.** A shared admin account, `admin@giftcompass.example`, can manage products, prices, stock, orders, customers, shipping, wrapping, membership and promotions. Only the password's scrypt hash is in the repository. For this account, customers' emails, phone numbers and street addresses are masked, and it cannot change its password, delete itself, or open customers' invoices.

To run GiftCompass as a real shop, set `GC_DEMO=0` and configure real provider keys (see `.env.example`).

## 1. Run locally

```bash
cd GiftCompass-MVP
npm install
PAYMENT_PROVIDER=test ADMIN_EMAILS=you@example.com EMAIL_TRANSPORT=outbox node server.js
```

- `PAYMENT_PROVIDER=test` turns on the **sandbox** payment provider, so you can place orders without real money. Sandbox orders are clearly marked TEST everywhere. Sandbox payments are refused when `NODE_ENV=production`, unless you also set `ALLOW_TEST_PAYMENTS=1`.
- If `PAYMENT_PROVIDER` is not set, checkout tells shoppers that online payment isn't set up yet. It does not pretend that an order went through.
- `ADMIN_EMAILS` gives those accounts the admin dashboard at `/admin`. Register with that email address.
- `EMAIL_TRANSPORT=outbox` writes every email to `data/outbox/` instead of sending it. This is useful for trying the consent invitations.
- New products start at **stock 0**. To make a product buyable, receive stock under **Admin → Inventory**.
- All settings are listed in [`.env.example`](.env.example).

| Command | What it does |
|---|---|
| `npm test` | All automated tests. They use an in-memory database and mocked providers. |
| `node scripts/e2e.js` | Playwright browser walk-through. Start a sandbox server first; the command is at the top of the script. |
| `npm run evaluate` | Re-runs the NLP experiments on the frozen research catalogue. |
| `npm run build:products` | Rebuilds `data/products.json`, which is used to seed the store catalogue. |

## 2. Pages

| Area | Pages |
|---|---|
| Public | `/` home, `/gift-finder`, `/shop` and `/shop/:department` (search, filters, sort, in-stock only), `/categories`, `/gifts/:id` product page, `/membership`, `/about`, `/how-it-works`, `/delivery`, `/privacy`, `/terms` |
| Account | `/register`, `/sign-in`, password reset, `/verify-email` |
| Shopping | `/app/cart`, `/app/checkout`, `/checkout/return`, `/app/orders` and `/app/orders/:number` (tracking timeline, invoice, cancel unpaid order), `/app/wishlist` |
| AI gift finder | `/app/questionnaire`, `/app/results`, `/app/gift-finder/tiktok` (ask someone for consent), `/app/consent/:id` |
| Account area | `/app` dashboard, `/app/membership` (digital card), `/app/addresses`, `/app/notifications`, `/app/account` (profile, language, marketing opt-in, password, data and account deletion) |
| Recipient | `/consent/:token` (invitation, no account needed), `/consent/manage/:token` (revoke or delete later), and the in-app inbox under notifications |
| Admin | `/admin/{overview, products, inventory, orders, customers, membership, shipping, wrapping, promotions, analytics, consent, settings, messages}` |

## 3. How the store works

- **Money.** All amounts are stored as whole halalas, and prices include 15% VAT. An order keeps a snapshot of its items, prices, wrap, shipping fee, discount and VAT. The tax invoice is at `/api/orders/:number/invoice`. The ZATCA QR code is added only once a VAT number is configured under Admin → Settings.
- **Stock.**
  - Placing an order *reserves* the stock.
  - A verified payment *commits* the reservation.
  - A declined or expired payment, or a cancelled order, *releases* it.
  - Overselling is blocked inside a database transaction.
  - Every stock change is written to an inventory history with its reason.
- **Payments.**
  - With Moyasar, the server creates a hosted invoice and sends the shopper to Moyasar's payment page.
  - An order is marked paid only when the **server** confirms it with Moyasar: through the signed webhook at `/api/payments/moyasar/webhook`, or by fetching the invoice when the shopper returns.
  - The amount and currency must match the order exactly.
  - Card numbers never reach GiftCompass.
  - Checkout is idempotent, so a double click never creates two orders.
- **Shipping.**
  - Shipping zones (cities, fee, free-delivery threshold, delivery estimate) and carriers are managed in the admin.
  - Tracking numbers are entered by hand, and a tracking link is built from the carrier's URL template.
  - There is no live SPL, Aramex or SMSA API integration yet; see the integration table in the launch checklist.
- **Membership.**
  - Silver, Gold and Platinum tiers are based on spend from *delivered* orders in the last 12 months, and refunds count against that spend.
  - The member discount and a promo code never stack: the customer gets whichever is larger.
  - Admins can override a customer's tier.

## 4. TikTok consent system

1. The buyer opens **AI Gift Finder → Ask with TikTok consent**. They identify the recipient by GiftCompass member ID, email address or phone number, then choose an in-app, email, SMS or WhatsApp invitation, a budget, and whether to stay anonymous (anonymous is the default). The buyer must confirm that they are allowed to contact this person.
2. The recipient gets an in-app notification ("Someone has a surprise planned for you!"), or an anonymous invitation link that expires and can be used only once. The recipient doesn't need an account.
3. If the recipient grants access, they choose what to share: interests, a few captions, public video links, a TikTok data-export file, or **Sign in with TikTok**. Sign in with TikTok uses official Login Kit OAuth with the scopes `user.info.basic` and `video.list`. Its tokens are AES-256-GCM encrypted, used once, then revoked and deleted. The recipient reviews the interests found before anything is used.
4. The buyer sees **only** the derived interest categories and the gift recommendations. They never see captions, videos, usernames or contact details.
5. The recipient can revoke at any time, delete everything, or opt out of all future requests.

Reposts are **not** available through any official TikTok API for this purpose: the Display API returns only the user's own public videos, and the Research API is restricted to academic research. GiftCompass therefore never claims to analyse reposts. Instead, recipients can paste or upload content they choose themselves.

Contact details used for invitations are kept only as a keyed HMAC fingerprint, which is used to stop repeat or opted-out invitations. Invitation tokens are stored as SHA-256 hashes.

## 5. Architecture

```
browser ── SPA (public/app.js core + i18n.js + store.js pages) ──► JSON API (server.js + src/routes-shop.js)
  src/auth.js       accounts, sessions, CSRF, rate limits          src/store.js     products, stock, cart, zones, wraps, tiers, promos
  src/orders.js     checkout, orders, invoices, refunds            src/payments.js  Moyasar + sandbox provider, webhooks
  src/consent.js    consent requests, invitations, TikTok OAuth   src/messaging.js email (SMTP/Resend/outbox), SMS (Twilio/Unifonic), WhatsApp (Meta)
  src/notify.js     in-app notifications + order emails            src/secrets.js   HMAC + AES-256-GCM using GC_SECRET_KEY
  src/recommender.js, engine.js, analyzer.js, nlp/*  the AI gift finder (unchanged research pipeline)
  src/db.js         SQLite + migrations, atomic writes, transactions
```

Security measures:
- scrypt password hashing and HttpOnly SameSite cookies.
- CSRF protection: JSON content type plus an Origin check.
- A strict CSP with `script-src 'self'`.
- Rate limits on sign-in, sign-up, password reset and consent requests (per buyer per day).
- Ownership checks on every order, address and consent route.
- Admin routes require the admin role and return 403 otherwise.

## 6. Data

- `data/products.json` seeds the store catalogue: names, brands, images, descriptions and annotations. **Selling prices, cost prices, stock and status live in the database** and are managed under Admin → Products / Inventory. The catalogue API never exposes supplier or cost fields.
- `data/research/` holds the frozen research catalogue, which is used only for evaluation.

These are never committed: `node_modules/`, `models/`, `data/giftcompass.db` (customer data), `data/outbox/` and `.env` (secrets).
