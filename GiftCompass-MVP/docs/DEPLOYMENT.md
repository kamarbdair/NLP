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

## 4. Sign in with TikTok (Login Kit + Display API)

Checked against TikTok for Developers documentation in December 2026. Until all variables below are set, the button stays disabled and the other three TikTok Analyzer methods (captions, video links, data file) work as before.

**What it can read.** With `user.info.basic` the display name and avatar; with `video.list` the title and description of the account's own **public** video posts (GiftCompass reads the newest 60); with `user.info.profile`, if you choose to request it, the bio. TikTok's APIs give no access to likes, reposts, favourites, watch history, follows, private videos or messages. TikTok's Data Portability API (activity data) only covers users in the EEA and UK and needs separate approval, so it is not used.

**How it works.** `/auth/tiktok/login` (signed-in users only) creates a random single-use `state` (10 minutes), stores it server-side against the GiftCompass account and in an HttpOnly `gc_tt_state` cookie, and redirects to `https://www.tiktok.com/v2/auth/authorize/`. `/auth/tiktok/callback` checks the state against the cookie and the account, exchanges the code at `https://open.tiktokapis.com/v2/oauth/token/`, and stores the tokens in the `tiktok_accounts` table encrypted with AES-256-GCM. Access tokens last 2 hours and are refreshed automatically; refresh tokens last 180 days and change on every refresh, and each new one is written to disk immediately. When you click Analyze, the server reads the profile (`GET /v2/user/info/`) and the public videos (`POST /v2/video/list/`) using only the scopes the person granted, and sends the text to the interest engine. The text is not stored. Disconnect, *Delete my data* and account deletion revoke the token at TikTok (`/v2/oauth/revoke/`) and delete it. Tokens and the client secret never reach the browser.

### 4.1 TikTok Developer Portal (manual)
1. Create a developer account at <https://developers.tiktok.com> (an organization is recommended). Go to **Manage apps → Connect an app**.
2. **App details:** your own name and icon (1024×1024 PNG or JPG; no TikTok logo), a category, and a description (users see it on the consent screen). Terms of Service URL `https://<domain>/terms`, Privacy Policy URL `https://<domain>/privacy`. Platform **Web**, with the website URL `https://<domain>/`.
3. **Products:** add **Login Kit**. In its settings, add the redirect URI `https://<domain>/auth/tiktok/callback` (https, exact, no query string or `#`; up to 10 URIs, so you can add a staging domain as well). Add **Display API** if the portal lists `video.list` under it.
4. **Scopes:** `user.info.basic` and `video.list`. Add `user.info.profile` only if you also set it in `TIKTOK_SCOPES` and will justify it in review. Remove anything else.
5. **Sandbox (testing before review):** switch the app to **Sandbox**, create a sandbox, configure the same products, scopes and redirect URI, and **Apply changes**. Under **Sandbox settings → Target users**, add up to 10 TikTok accounts you can log in to. Only those accounts can sign in while you use Sandbox credentials. Each sandbox has its own client key and secret.
6. **Production (for everyone):**
   - **URL properties:** verify the Terms, Privacy and website URLs. For URL-prefix verification, put the signature file's name and contents in `TIKTOK_VERIFICATION_FILE` / `TIKTOK_VERIFICATION_CONTENT` and redeploy.
   - **App review:** in the **App review** section, explain how each product and scope is used, then upload a demo video. The video must be recorded with the Sandbox on the same domain and show the full flow: Continue with TikTok, consent, connected account, analysis, recommendations, disconnect.
   - **Submit for review.** TikTok decides whether and when to approve; it says it does not approve apps that are still in development or testing.
   - **After approval,** replace the Sandbox key and secret on Railway with the production ones.

### 4.2 Railway variables (service → Variables)
| Variable | Value |
|---|---|
| `TIKTOK_CLIENT_KEY` | Client key (Sandbox or Production) |
| `TIKTOK_CLIENT_SECRET` | Client secret (Sandbox or Production) |
| `TIKTOK_REDIRECT_URI` | `https://<domain>/auth/tiktok/callback`, identical to the portal. The server rejects any other path, a trailing slash, a query string or a fragment |
| `TIKTOK_SCOPES` | `user.info.basic,video.list` (only scopes enabled on the app) |
| `TIKTOK_TOKEN_KEY` | output of `openssl rand -base64 32`; keep it stable, because changing it disconnects every account |
| `BASE_URL` | `https://<domain>` |

Tokens are stored in the SQLite database on the `/data` volume.

**Checking the configuration.** At start-up the server logs one line: `Sign in with TikTok: on` (with the scopes and redirect URI), `Sign in with TikTok: off (no TIKTOK_* variables set)`, or, at error level, `Sign in with TikTok: off, configuration incomplete` with the names of the variables that are set and what is wrong. Key, secret and token-key values are never logged. After a test sign-in, the logs should show `tiktok callback` with `"status":"connected"`. Every request to TikTok times out after 8 seconds; a timeout shows as `token_exchange_failed` (detail `timeout`) at sign-in, or as "TikTok did not respond in time" when analysing.

## 5. Testing

- `npm test`: 53 tests. They cover accounts and sessions, CSRF, protected routes, recommendations, the cart and wishlist, isolation between accounts, the TikTok analyzer (consent, English and Arabic negation, raw text never stored), Sign in with TikTok (state/CSRF checks, token exchange, encrypted storage, refresh and rotation, scope handling, revocation, 8-second timeouts, redirect-URI validation, start-up configuration logging; run against a local stand-in for TikTok, so a real Sandbox sign-in is still needed), admin-only research, the SEO endpoints and error handling.
- **Browser end-to-end test** (Playwright, desktop and iPhone 13 viewport). It runs through: the home page, browsing and filtering, a product page, registration, the full questionnaire with validation and Edit, results within the budget, the wishlist and cart, the TikTok analyzer, the dashboard, history and saved people, sign-out and the route guard, and mobile layout and menu. The script is in `scripts/e2e.js`. Run it with `BASE=http://localhost:3000 node scripts/e2e.js` against a running server; it needs the `playwright` package.
