# GiftCompass – find the perfect gift

GiftCompass is a gift-shopping website for Saudi Arabia. A shopper describes the person they are buying for, by answering a short questionnaire or by sharing TikTok content the person posts or reposts. GiftCompass then recommends **real products from Saudi retailers and brands**, with a reason for each one. Shoppers can keep a wishlist and a cart, save the people they shop for, and buy each gift on the retailer's own website.

It grew out of the CS4083 NLP course project. The NLP research (negation-aware parsing, TF-IDF, BM25, Sentence-BERT, the hybrid ranker and its evaluation) still powers the recommendations. The research write-up lives in [`docs/PHASE3_REPORT.md`](docs/PHASE3_REPORT.md) and in an admin-only `/research` page, not on the public site.

| | |
|---|---|
| Run locally | `npm install` once, then `node server.js` → <http://localhost:3000> |
| Stack | Node.js 18+ (standard `http` server, no framework); plain HTML/CSS/JS single-page front end with server-rendered SEO metadata; SQLite (sql.js) with migrations; Transformers.js (Sentence-BERT all-MiniLM-L6-v2); wink-nlp |
| Products | 128 real products from 12 retailers (Jarir, Sephora, FACES, Nike, Decathlon, Swarovski, Bateel, Rituals, Bath & Body Works, Qavashop, ZGames, Newtech). Name, brand, image, SAR price, description, link and availability signal were read from the retailer's own site on 7 Dec 2026 |
| Accounts | Registration, sign-in, sign-out, scrypt password hashing, HttpOnly session cookies, CSRF checks, rate limiting, password change, email password reset (when SMTP is configured), account and data deletion |
| Tests | `npm test`: 37 automated tests (engine, NLP incl. Arabic negation, recommender, full HTTP API), plus a Playwright browser run (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#5-testing)) |
| Deploy | Dockerfile + `railway.json` (health check `/api/health`, persistent volume at `/data`). Step-by-step guide, custom domain and Google Search Console: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |

---

## 1. Run locally

```bash
cd GiftCompass-MVP
npm install          # once
node server.js       # or: npm start
```

Open <http://localhost:3000>, create an account and choose **Find the Perfect Gift**.

- On the first start, the server downloads the sentence encoder (about 90 MB, from the Hugging Face Hub) into `models/`. If it cannot be downloaded, recommendations fall back to keyword ranking (BM25). Customers see no difference in the interface.
- Configuration is through environment variables; see [`.env.example`](.env.example). Nothing is required for local use.
- `ADMIN_EMAILS=you@example.com node server.js` makes that account an admin. Admins can open `/research`, which shows the dataset statistics, the experiment tables and a side-by-side comparison of the methods.

| Command | What it does |
|---|---|
| `npm test` | Runs all automated tests (uses an in-memory database) |
| `npm run evaluate` | Re-runs the five NLP experiments on the frozen research catalogue. Writes `docs/results/` and `data/eval/tuned_params.json` |
| `npm run build:products` | Rebuilds `data/products.json` (the shop catalogue) from the verified retailer records in `data/sources/` |
| `npm run build:catalog` | Rebuilds the frozen Phase 3 research catalogue in `data/research/` |
| `npm run check:encoder` | Checks that the Node encoder reproduces the Phase 2 Sentence-BERT probe values |

## 2. The customer experience

| Page | What it does |
|---|---|
| `/` Home | Hero, gift categories, occasions, featured brand products, how it works, call to action |
| `/discover-gifts` | Browse the whole catalogue: search, filter by price, category, brand and retailer, and sort |
| `/gifts/:id` | Product page: image, price, retailer, the date the price was checked, **Buy from retailer**, wishlist, cart, similar gifts, and Product structured data |
| `/how-it-works`, `/about`, `/privacy`, `/terms` | Information pages |
| `/register`, `/sign-in`, `/forgot-password`, `/reset-password` | Accounts |
| `/app` Dashboard | Welcome, saved people, recent recommendations, wishlist, cart, account |
| `/app/discover` | *How would you like to discover the perfect gift?* Start Questionnaire, or Analyze Interests |
| `/app/questionnaire` | Seven steps with a progress bar, Back, a review screen with Edit links, and an option to save the person. It asks who the gift is for (name, relationship, age, gender), the occasion (12 options including Eid, Ramadan and Mother's Day), the budget (SAR bands or custom), interests (17 plus Other), a free-text "Tell us more about what this person likes", and preferences (practical or sentimental, experiences or products, luxury or affordable, already owned, dislikes, things to avoid, ideas they mentioned) |
| `/app/tiktok` | 1) Input: pasted captions (including reposts the shopper can see), public video links, a TikTok data-export file, or Sign in with TikTok. Then consent. 2) Review: the interests found, each with its evidence and a confidence score. You can switch any off or add more, and edit wishes and dislikes. 3) Gift questions, then recommendations |
| `/app/results` | Top matches and more ideas, each with a reason. Filter by price, category, brand and retailer; sort by best match or price. Save to the wishlist, add to the cart, or View Product |
| `/app/wishlist`, `/app/cart` | Both are stored in the database. The cart is grouped by retailer, lets you change quantities, and has **Buy from retailer** links. GiftCompass never takes payment |
| `/app/recipients`, `/app/history`, `/app/account` | Saved people, past recommendations and analyses, profile, password, data deletion, account deletion |

**What GiftCompass does not do.** It does not sell products, process payments or store card details, and it does not simulate checkout. It does not invent prices, stock or delivery times. It does not read a TikTok account from a username, and it does not scrape TikTok.

## 3. Architecture

```
browser ── History-API SPA (public/app.js) ──► JSON API (server.js)
                                                 ├── src/auth.js      accounts, sessions, CSRF, rate limits, password reset
                                                 ├── src/db.js        SQLite (sql.js) + migrations, file written atomically
                                                 ├── src/recommender.js hybrid ranking (rules + overlap + Sentence-BERT, MMR)
                                                 ├── src/engine.js    questionnaire validation + rule score
                                                 ├── src/analyzer.js  TikTok NLP pipeline (EN + AR)
                                                 ├── src/tiktok.js    oEmbed, data-export parser, Login Kit
                                                 └── src/catalog.js   products + lexical index + embeddings
server-rendered: <title>, meta description, canonical, Open Graph/Twitter, JSON-LD, robots.txt, sitemap.xml
```

How the NLP pipeline works:

1. **Clean the text.** Remove URLs and @mentions, turn emojis into words, and split hashtags into words.
2. **Handle negation.** The English parser is ported from Phase 2. A rule-based Arabic parser (`src/nlp/arabic-negation.js`) covers MSA and Gulf, Levantine and Egyptian forms such as لا، ما، مش، مو، اكره. Things the person dislikes become hard filters.
3. **Classify interests.** A hybrid of a lexicon and Sentence-BERT zero-shot classification. Each interest comes with its evidence and a confidence score.
4. **Extract keywords.** TF-IDF terms and hashtags.
5. **Rank products.** The score is β·(α·SBERT + (1−α)·overlap) + (1−β)·rule score, with an MMR diversity re-rank. Budget, things to avoid, items already owned and gender are hard constraints.

### Main API

| Route | Notes |
|---|---|
| `GET /api/health` | Status of the database, catalogue and encoder (used by the host's health check) |
| `POST /api/auth/register \| login \| logout \| forgot \| reset`, `GET /api/auth/me` | Accounts |
| `GET /api/products`, `GET /api/products/:id` | Catalogue. Filters: `q`, `category`, `brand`, `retailer`, `interest`, `min`, `max`, `sort` |
| `POST /api/recommend` | Sign-in required. Questionnaire or TikTok profile in, ranked products out. Saves the search and, optionally, the person |
| `POST /api/tiktok/analyze` | Sign-in required, `consent:true` required. The text is never stored |
| `GET/POST/DELETE /api/wishlist`, `/api/cart`, `/api/recipients` | Customer data |
| `GET /api/dashboard`, `/api/history`; `DELETE /api/my-data`, `/api/account` | Dashboard and privacy |
| `/api/research/*` | Admin only |

Errors are returned as `{ok:false, errors:[…]}` with status 400, 401, 403, 404, 405, 409, 413, 422, 429 or 503.

## 4. Data

- **Shop catalogue** (`data/products.json`): real products only. Each one has a name, brand, image, retailer, SAR price, description, product URL, category and `priceCheckedOn`. The raw records read from each retailer's website are in `data/sources/*_raw.json`. Products that were out of stock or whose pages had disappeared were left out. There is no retailer API or partnership, so prices can change. Every page shows the date each price was checked and tells shoppers to confirm on the retailer's site. Delivery is not shown, because no retailer exposes it.
- **Research catalogue** (`data/research/catalog_phase3.json`): the frozen 79-item catalogue used in Phase 3. It is kept so that the evaluation results stay reproducible. Customers never see it.
- **Annotations**: the interest, occasion and relationship tags on each product are project-team annotations (`scripts/build-products.js`).

## 5. Project structure

```
GiftCompass-MVP/
├── server.js  Dockerfile  railway.json  .env.example
├── src/            auth, db, catalog, engine, recommender, analyzer, tiktok, nlp/*
├── public/         index.html, app.js, styles.css, fonts/, logo, favicon, og-image
├── data/           products.json, sources/ (verified retailer records), research/, eval/, annotations/
├── scripts/        build-products.js, build-catalog.js, evaluate.js, check-encoder.js
├── test/           node:test suites
└── docs/           DEPLOYMENT.md, PHASE3_REPORT.md, results/, phase2/, screenshots/, archive-mvp-v0.2/
```

These are never committed: `node_modules/`, `models/`, `data/giftcompass.db` (customer data) and `.env` (secrets).
