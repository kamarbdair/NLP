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
   | `ADMIN_EMAILS` | your email, if you want access to `/research` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | optional, to turn on password-reset emails |
   | `GOOGLE_SITE_VERIFICATION` | optional, the content value of Search Console's HTML-tag method |

   Railway sets `PORT` itself, and the server listens on `0.0.0.0:$PORT`. Never put secrets in the repository.
6. **Settings → Networking → Generate Domain.** This gives the site a free HTTPS subdomain (`*.up.railway.app`). Copy it into `BASE_URL` and redeploy.
7. **Check it.** Open `https://<domain>/api/health`. It should show `"ok":true` and `"persistent":true`. The encoder status goes from `loading` to `ready` once the model has downloaded on the first boot. Then register an account, run a questionnaire, add to the cart, redeploy, and confirm that the cart is still there.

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
- `robots.txt` keeps private pages (`/app`, `/api`, `/research`) out of the index.
- Pages are responsive and the fonts are self-hosted.

## 4. Optional: Sign in with TikTok

Register an app at <https://developers.tiktok.com> and add Login Kit and the Display API with the scopes `user.info.basic` and `video.list`. Set the redirect URI to `https://<domain>/auth/tiktok/callback`, then add `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and `TIKTOK_REDIRECT_URI` to the variables. TikTok reviews apps before they can be used by the public. Until the app is approved and configured, the button on the TikTok page is disabled, and the other three input methods work as normal.

## 5. Testing

- `npm test`: 37 tests. They cover accounts and sessions, CSRF, protected routes, recommendations, the cart and wishlist, isolation between accounts, the TikTok analyzer (consent, English and Arabic negation, raw text never stored), admin-only research, the SEO endpoints and error handling.
- **Browser end-to-end test** (Playwright, desktop and iPhone 13 viewport). It runs through: the home page, browsing and filtering, a product page, registration, the full questionnaire with validation and Edit, results within the budget, the wishlist and cart, the TikTok analyzer, the dashboard, history and saved people, sign-out and the route guard, and mobile layout and menu. The script is in `scripts/e2e.js`. Run it with `BASE=http://localhost:3000 node scripts/e2e.js` against a running server; it needs the `playwright` package.
