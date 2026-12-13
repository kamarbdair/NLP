# Deploying GiftCompass

GiftCompass is a single Node.js process. It needs persistent storage for two things: the SQLite database file and the sentence-encoder cache. The repository contains a `Dockerfile` and a `railway.json`, so any Docker host works. The steps below are for **Railway**.

## 1. Railway (recommended)

1. Sign in at <https://railway.com> with GitHub. A Hobby plan or trial is needed for an always-on service with a volume.
2. **New Project → Deploy from GitHub repo**, then choose the repository.
3. **Leave Settings → Source → Root Directory empty** (the repository root). The repository root holds a `railway.json` and a `Dockerfile` that build the app from the `GiftCompass-MVP/` folder. They give Railway the Docker build, the start command `node server.js`, the health check `/api/health` and the restart policy. If no `railway.json` or `Dockerfile` is visible from the configured root, Railway falls back to its Railpack auto-detector, which cannot find a `package.json` at the top of this repository and fails with `Script start.sh not found` / `Railpack could not determine how to build the app`. (Setting the Root Directory to `GiftCompass-MVP` also works: that folder has its own `Dockerfile` and `railway.json` producing the same image.) In **Settings → Build**, the builder should show **Dockerfile**, not Railpack.
4. **Add a volume.** Right-click the service, choose **Attach volume**, and set the mount path to `/data`. The database (`/data/giftcompass.db`) and the model cache (`/data/models`) live there, so accounts, wishlists and carts survive redeploys and restarts.
5. **Variables** (service → Variables):

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `GC_DB_PATH` | `/data/giftcompass.db` (already set in the Dockerfile) |
   | `GC_MODEL_DIR` | `/data/models` (already set in the Dockerfile) |
   | `BASE_URL` | the public URL, e.g. `https://giftcompass-production.up.railway.app` (update it after step 6) |
   | `ADMIN_EMAILS` | your email, for the `/admin` dashboard (and `/research`) |
   | `GC_SECRET_KEY` | 32+ random characters (`openssl rand -base64 48`). Required in production; keep it stable |
   | `CONTACT_EMAIL` | the customer-service address shown in the policies and emails |
   | `PAYMENT_PROVIDER`, `MOYASAR_SECRET_KEY`, `MOYASAR_WEBHOOK_SECRET` | payments; see section 4 |
   | `SMTP_*` + `MAIL_FROM`, or `RESEND_API_KEY` + `MAIL_FROM` | order emails, consent invitations, password reset |
   | `TWILIO_*` or `UNIFONIC_*` | optional, SMS invitations |
   | `WHATSAPP_*` | optional, WhatsApp invitations (needs Meta opt-in compliance) |
   | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | optional, recipient-side Sign in with TikTok |
   | `GOOGLE_SITE_VERIFICATION` | optional, the content value of Search Console's HTML-tag method |

   Every variable is described in [`.env.example`](../.env.example).    Railway sets `PORT` itself, and the server listens on `0.0.0.0:$PORT`. Never put secrets in the repository.
6. **Settings → Networking → Generate Domain.** This gives the site a free HTTPS subdomain (`*.up.railway.app`). Copy it into `BASE_URL` and redeploy.
7. **Check it.** Open `https://<domain>/api/health`. It should show `"ok":true` and `"persistent":true`. The encoder status goes from `loading` to `ready` once the model has downloaded on the first boot. Then sign in as the admin, open `/admin` and read the **Needs attention** box: it lists what is still missing (payment keys, secret key, email, stock, cost prices, starter settings). Work through [`LAUNCH_CHECKLIST.md`](LAUNCH_CHECKLIST.md) before taking real orders.

**Logs.** Each request is logged as one JSON line (method, path, status, duration), and server errors are logged at `error` level. Find them under Railway → Deployments → View logs.

**Migrations.** The database schema is versioned in `src/db.js` (the `meta.schema_version` table), and pending migrations run automatically at start-up.

**Backups.** Download `/data/giftcompass.db` from the volume, or copy it with `railway run`. The file is plain SQLite.

## 2. Custom domain

GiftCompass cannot buy a domain for you. Domains are bought from a registrar, such as Namecheap, Cloudflare Registrar, GoDaddy or a `.sa` registrar through SaudiNIC. After you buy one:

1. In Railway, go to **Settings → Networking → Custom Domain** and enter `www.yourdomain.com`, or the bare domain.
2. Railway shows a DNS record. At your registrar, add the **CNAME** `www` → `<value Railway shows>`. For a bare (apex) domain, use your DNS provider's CNAME-flattening, ALIAS or ANAME record. Cloudflare supports this.
3. Wait for DNS to propagate. Railway then issues the HTTPS certificate automatically.
4. Change `BASE_URL` to `https://www.yourdomain.com` and redeploy, so that canonical URLs, the sitemap and Open Graph tags use the new domain.

## 3. Google Search Console

1. Go to <https://search.google.com/search-console> → **Add property** → **URL prefix** → `https://<your domain>/`.
2. Choose **HTML tag**, copy the `content="…"` value into the `GOOGLE_SITE_VERIFICATION` variable, redeploy, and click **Verify**. Alternatively, use the **Domain** property with a DNS TXT record at your registrar.
3. Go to **Sitemaps** and submit `sitemap.xml`. The sitemap is generated from the live catalogue and lists the public pages and every `/gifts/…` product page.
4. Go to **URL inspection**, enter the home page, and click **Request indexing**.

Google decides whether and when to index a site. Indexing usually takes days to weeks for a new domain, and it is not guaranteed. The site is set up for search engines in these ways:

- Every page gets a server-rendered `<title>`, meta description, canonical link, Open Graph and Twitter tags, and visible text, so crawlers do not need JavaScript.
- Pages carry JSON-LD: `Organization` and `WebSite` on every page, and `Product` and `Offer` on product pages.
- URLs are descriptive (`/discover-gifts`, `/gifts/<retailer-sku>`).
- `robots.txt` keeps private pages (`/app`, `/api`, `/admin`, `/research`, `/consent`, `/checkout`, `/pay`) out of the index.
- Pages are responsive and the fonts are self-hosted.

## 4. Payments (Moyasar)

1. Open a Moyasar merchant account (<https://moyasar.com>). Activating live payments requires the business documents Moyasar asks for (commercial registration, bank account, and so on).
2. In the Moyasar dashboard, copy the **secret key**. Use `sk_test_…` first: Moyasar's test cards work and no money moves. Orders paid this way are marked as test orders.
3. Add a **webhook**. Set the URL to `https://<domain>/api/payments/moyasar/webhook`, and choose a secret token for it. Set the same value as `MOYASAR_WEBHOOK_SECRET`.
4. Set `PAYMENT_PROVIDER=moyasar` and `MOYASAR_SECRET_KEY` on Railway, and redeploy.
5. Place a test order with a Moyasar test card. Check that:
   - the order becomes **Paid** only after Moyasar confirms it;
   - the stock is committed;
   - a refund from Admin → Orders shows up in Moyasar.
6. Switch to the `sk_live_…` key only after that test passes.

Mada, Visa, Mastercard and Apple Pay are offered on Moyasar's hosted page, according to what is enabled on the Moyasar account. Apple Pay also needs domain verification in the Moyasar dashboard. GiftCompass never sees or stores card numbers.

The built-in **sandbox** provider (`PAYMENT_PROVIDER=test`) is for development and staging. It is refused when `NODE_ENV=production`, unless `ALLOW_TEST_PAYMENTS=1` is set.

## 5. Email, SMS and WhatsApp

- **Email.** Set `SMTP_HOST/PORT/USER/PASS` with `MAIL_FROM`, or set `RESEND_API_KEY` with `MAIL_FROM`. The sending domain must be verified with that provider (SPF and DKIM). Admin → Messages logs every message and whether it was sent or failed.
- **SMS.** Use Twilio or Unifonic. Sending SMS in Saudi Arabia needs a sender ID registered with the CST.
- **WhatsApp.**
  - Uses the Meta WhatsApp Business Cloud API, with an approved template that has one body parameter (the link).
  - Meta requires that the recipient has opted in to messages from your business. An invitation sent to a friend's number usually does not meet that rule.
  - For that reason, WhatsApp stays off until `WHATSAPP_OPTIN_CONFIRMED=1`, which you should set only once you are sure your process complies.
- **No provider configured.** Any channel without a provider is not offered to buyers; the in-app channel always works. Nothing is reported as sent unless the provider accepted it.

## 6. Sign in with TikTok (recipient side)

Register an app at <https://developers.tiktok.com> and add Login Kit and the Display API with the scopes `user.info.basic` and `video.list`. Set the redirect URI to `https://<domain>/auth/tiktok/callback`, then add `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and `TIKTOK_REDIRECT_URI` to the variables. TikTok reviews apps before they can be used by the public. This button is shown only to a **recipient** who has granted a consent request. The buyer never signs in to someone else's TikTok. Until the app is approved and configured, the button is hidden. Recipients can still share interests, captions, public links or a data-export file.

## 7. Testing

- `npm test` runs 50 tests. Use `GC_EMBEDDINGS=off npm test` to skip the model download. The tests cover:
  - accounts, sessions, CSRF and isolation between accounts;
  - the NLP, including Arabic negation, and the recommender with stock awareness;
  - Saudi phone and address validation;
  - checkout totals, VAT, idempotency, oversell protection, reservation expiry and concurrent orders;
  - the sandbox and mocked Moyasar payment flows: webhook signature, amount mismatch, duplicate events, payments not configured;
  - order statuses, refunds and restocking;
  - membership tiers, promo versus member discount;
  - account deletion with anonymised tax records;
  - the consent flows (in-app; email with single-use and expiring links; revoke, delete, opt-out; TikTok OAuth with a mocked TikTok);
  - admin access control.
- `scripts/e2e.js` is a Playwright walk-through: public pages, then register, receive stock, buy with gift wrapping and the sandbox payment, and view the order; then the account pages, all 13 admin tabs, Arabic and RTL, and mobile. The command to start a throwaway sandbox server is at the top of the file. Never run it against production.
