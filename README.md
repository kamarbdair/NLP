# GiftCompass – NLP-Based Gift Recommendation for Saudi Online Retail

**Course project, CS4083 Natural Language Processing.** Phase 1: literature review and proposal. Phase 2: offline NLP experiments. Phase 3: working prototype, later published as a public website.

| | |
|---|---|
| **Live website** | <https://nlp-production-fb17f7a1.up.railway.app> |
| **Phase 3 research report** | [`GiftCompass-MVP/docs/PHASE3_REPORT.md`](GiftCompass-MVP/docs/PHASE3_REPORT.md) |
| **Experimental results (generated)** | [`GiftCompass-MVP/docs/results/RESULTS.md`](GiftCompass-MVP/docs/results/RESULTS.md) |
| **Phase 2 results summary** | [`GiftCompass-MVP/docs/phase2/PHASE2_RESULTS_SUMMARY.md`](GiftCompass-MVP/docs/phase2/PHASE2_RESULTS_SUMMARY.md) |
| **Deployment guide** | [`GiftCompass-MVP/docs/DEPLOYMENT.md`](GiftCompass-MVP/docs/DEPLOYMENT.md) |
| **Application README** (pages, API, data files) | [`GiftCompass-MVP/README.md`](GiftCompass-MVP/README.md) |

> Every experimental number in this README is copied from `GiftCompass-MVP/docs/results/RESULTS.md`, which `scripts/evaluate.js` generates from the files in `data/`. If the experiments are re-run, that file is authoritative. Test inputs and relevance labels were written by the project team with AI assistance; they are **not** judgements by real gift recipients (see [Limitations](#11-limitations)).

---

## Contents

1. [Project overview](#1-project-overview)
2. [Problem statement](#2-problem-statement)
3. [Objectives](#3-objectives)
4. [NLP methodology](#4-nlp-methodology)
5. [System architecture](#5-system-architecture)
6. [Technologies](#6-technologies)
7. [Data sources](#7-data-sources)
8. [Evaluation](#8-evaluation)
9. [Installation and local use](#9-installation-and-local-use)
10. [Deployment](#10-deployment)
11. [Limitations](#11-limitations)
12. [Repository structure](#12-repository-structure)
13. [Security and privacy](#13-security-and-privacy)

---

## 1. Project overview

GiftCompass helps a shopper in Saudi Arabia choose a gift for **another person**. The shopper describes the recipient in one of two ways:

- **A short questionnaire**: relationship, occasion, age group, budget in SAR, interests, preferences, and a free-text description ("she reads every morning with a pour-over coffee, but no perfume").
- **TikTok content the recipient posts or reposts**: pasted captions, public video links, or a TikTok data-export file.

NLP turns that input into a structured recipient profile (interests, wishes, style cues and dislikes). The profile is matched against a catalogue of **real products from Saudi retailers**, and each suggestion comes with a short explanation. GiftCompass only recommends: purchases happen on the retailer's own website, and the site never takes payment.

The live site has customer accounts, a wishlist, a cart, saved recipients, history, and deletion of data or the whole account. A Terms of Use page and a Privacy Policy describe how the implementation actually handles data.

### Screenshots

The screenshots were taken by the automated Playwright run (`GiftCompass-MVP/scripts/e2e.js`) in a development sandbox that could not reach retailer image servers. Product photos therefore appear as blank placeholders; on the live site they load from the retailers.

| Home page | Recommendations | Mobile |
|---|---|---|
| <img src="GiftCompass-MVP/docs/screenshots/home.png" alt="GiftCompass home page" width="300"> | <img src="GiftCompass-MVP/docs/screenshots/results.png" alt="Recommendation results with explanations and filters" width="300"> | <img src="GiftCompass-MVP/docs/screenshots/m-home.png" alt="Home page on a phone" width="180"> |

## 2. Problem statement

Choosing a gift means predicting what someone else will value, within a budget, for a particular occasion and relationship. Three things make this hard, and they shape the method (Phase 3 report, §1):

- **Proxy input.** The person describing preferences (the giver) is not the person whose preferences matter (the recipient). Retailer recommenders personalise to the account holder's own history, which is the wrong person in a gift purchase.
- **Permanent cold start.** There is no interaction history for the recipient, so collaborative filtering cannot run. The system has to work from text.
- **Short, informal, bilingual text.** Descriptions and TikTok captions are full of hashtags, emojis, slang and negation ("not into perfume"), in English and Arabic. Sentence embeddings blur negation: in the Phase 2 probe, "no perfume" was almost as close to a perfume product (cosine 0.555) as "loves perfume" was (0.586). Dislikes and budgets must therefore act as hard constraints, not soft similarity.

## 3. Objectives

The measurable objectives come from the Phase 1 proposal. The results are from `RESULTS.md`; see [Evaluation](#8-evaluation) for the full tables and caveats.

| # | Objective | Measure | Result |
|---|---|---|---|
| O1 | Extract recipient interests from social-media-style text | Micro-F1 on held-out texts | Hybrid F1 **0.843** on 89 test texts (E1) |
| O2 | Detect dislikes so they can be hard-filtered | Precision / recall / F1 of dislike terms | **1.00** on the 45 Phase 2 profiles; naive baseline 0.421 (E2). This is a consistency check, not a generalisation estimate (see §8) |
| O3 | Rank relevant gifts in the top 4 | NDCG@4, HR@4 against baselines | Hybrid NDCG@4 **0.885**, HR@4 1.00; random baseline 0.116 (E3) |
| O4 | Never break a hard constraint | Violation rate in the top 4 | **0** for every method under the constraint cascade (E3) |
| O5 | Respond fast enough for interactive use | ms per query | About **10.7 ms** per query for the hybrid with Sentence-BERT (E3) |
| O6 | Deliver a working, privacy-respecting prototype | Automated and browser tests | `npm test` (Node built-in test runner) plus a Playwright end-to-end run; see [§9](#9-installation-and-local-use) |

## 4. NLP methodology

Full detail is in the Phase 3 report, §3.4 and §4.

### 4.1 Text preprocessing (`src/nlp/preprocess.js`, ported from Phase 2)
HTML, URL, e-mail and @mention removal; Unicode NFKC normalisation; emoji-to-word conversion; hashtag segmentation (camelCase or dynamic programming over a vocabulary); Arabic normalisation and light prefix stemming; tokenisation; stop-word removal (English, the Phase 2 retail list and social-media filler); POS-aware lemmatisation with wink-nlp. Alphanumeric product tokens such as "v60" or "ps5" are kept.

### 4.2 Recipient-side analysis (`src/analyzer.js`)
1. **Negation handling.** The English negation parser is a port of the Phase 2 parser. A rule-based Arabic parser (`src/nlp/arabic-negation.js`) covers MSA and Gulf, Levantine and Egyptian forms (e.g. لا، ما، مش، مو، اكره). Disliked items become **hard filters**.
2. **Interest classification** over 18 categories: a hybrid of a seed-term lexicon (English and Arabic) and Sentence-BERT zero-shot classification. Each detected interest carries its evidence and a confidence score, and the user can review and edit the result.
3. **Keyword and wish extraction** with TF-IDF terms and hashtags.

### 4.3 Product-side ranking (`src/recommender.js`, `src/engine.js`)
1. **Constraint cascade.** Budget, the avoid list, items already owned, gender and dislikes from the free text are applied as hard filters before any scoring.
2. **Scoring.** score = β·(α·SBERT + (1−α)·overlap) + (1−β)·rule score. SBERT is the cosine similarity between the profile text and the product document. Overlap is keyword overlap. The rule score is the transparent questionnaire score from the original MVP (interests, styles, gift types, personality, occasion and relationship fit).
3. **Diversity.** An MMR re-rank (λ). With the tuned λ = 1 it is switched off.
4. **Explanations** quote the interests and words that matched.

Tuned on the validation split: α = 0.5, β = 0.5, λ = 1.

### 4.4 Encoder
Sentence-BERT `all-MiniLM-L6-v2`, run inside Node with Transformers.js (ONNX). Experiment E5 checks that the Node encoder reproduces the Phase 2 Python probe values: largest difference 0.0004. If the model cannot be loaded, ranking falls back to keyword methods. No text is sent to an external AI service.

## 5. System architecture

```
Browser ── single-page app (public/app.js, History API) ──► JSON API (server.js, Node http)
                                                             ├── src/auth.js        accounts, sessions, CSRF, rate limits, password reset
                                                             ├── src/db.js          SQLite (sql.js) with versioned migrations
                                                             ├── src/recommender.js hybrid ranking: rules + overlap + Sentence-BERT, MMR
                                                             ├── src/engine.js      questionnaire validation and rule score
                                                             ├── src/analyzer.js    TikTok / free-text NLP pipeline (EN + AR)
                                                             ├── src/nlp/*          preprocessing, negation, taxonomy, embeddings
                                                             ├── src/tiktok.js      oEmbed reader, data-export parser, Login Kit
                                                             ├── src/catalog.js     products, lexical index (TF-IDF, BM25), embeddings
                                                             └── src/legal.js       Terms of Use and Privacy Policy text
Server-rendered for every public page: <title>, meta description, canonical link, Open Graph,
JSON-LD, robots.txt and sitemap.xml, so pages can be read without JavaScript.
```

- **Single process.** One Node.js server serves the static front end, the HTML shell with server-rendered metadata, and the JSON API. There is no framework.
- **Persistence.** One SQLite file, written atomically and kept on a persistent volume in production. The sentence-encoder weights are cached on the same volume.
- **Research area.** Dataset statistics, the experiment tables and a live method comparison are available to admin accounts at `/research`. They are not shown on the public site.

## 6. Technologies

| Area | Technology |
|---|---|
| Runtime | Node.js ≥ 18.17 (`package.json` `engines`); the Docker image uses Node 22 |
| Server | Node's built-in `http` module, no framework |
| Front end | Plain HTML, CSS and JavaScript single-page app; self-hosted fonts |
| Database | SQLite through [sql.js](https://github.com/sql-js/sql.js) |
| NLP | [wink-nlp](https://winkjs.org/wink-nlp/) with `wink-eng-lite-web-model` (tokenisation, POS, lemmas); custom TF-IDF, BM25, negation and Arabic rules |
| Embeddings | [Transformers.js](https://huggingface.co/docs/transformers.js) (`@huggingface/transformers`) running Sentence-BERT `all-MiniLM-L6-v2` |
| Email | nodemailer, for password-reset email when SMTP is configured |
| Testing | Node's built-in test runner (`node --test`); Playwright for the browser end-to-end script |
| Deployment | Docker and Railway (`Dockerfile`, `railway.json`) |
| Phase 2 (offline experiments) | Python with nltk, gensim, sentence-transformers and scikit-learn (versions in the Phase 2 summary) |

## 7. Data sources

| Dataset | Source | Size | Used for |
|---|---|---|---|
| **Shop catalogue** (`data/products.json`) | Read from each retailer's own website on 7 Dec 2026; raw records in `data/sources/` | 128 real products from 12 retailers | The live website |
| **Research catalogue** (`data/research/catalog_phase3.json`) | Frozen Phase 3 catalogue | 79 products (31 real retailer listings, 48 illustrative ideas) | All experiments, kept frozen so results stay reproducible |
| **Annotation layer** (`data/annotations/`) | Project team | Interests, styles, gift types, occasions, relationships, avoid tags and more for each product | Rule score, filters |
| **Ranking benchmark** (`data/eval/ranking_benchmark.json`) | Project team | 40 recipient profiles, 184 graded relevance judgements | E3, E4 |
| **Interest test set** (`data/eval/interest_testset.json`) | Authored TikTok-style captions (synthetic, some Arabic), the Phase 2 profiles and the benchmark descriptions | 115 texts | E1 |
| **Phase 2 recipient profiles** (`data/eval/phase2_profiles.csv`) | Phase 2 | 45 profiles with gold dislikes | E2 |
| Phase 2 corpus (prior work only) | Amazon Reviews 2023 item metadata (McAuley Lab) | 11,000 sampled, 5,920 after cleaning | Phase 2 experiments; not used by the prototype |

There is no retailer API or partnership. Prices are a snapshot, so every product page shows the date its price was checked and asks shoppers to confirm on the retailer's site. Delivery information is not shown because no retailer exposes it.

## 8. Evaluation

Run `npm run evaluate` to regenerate `docs/results/RESULTS.md` (last generated 2026-12-07). All five experiments use the frozen 79-product research catalogue.

**E3 – Ranking** (32 test profiles, K = 4; the same hard filters before every method):

| Method | P@4 | NDCG@4 | 95% CI | HR@4 | MRR@10 | Violations | ms / query |
|---|---|---|---|---|---|---|---|
| Random, in budget (mean of 20 seeds) | 0.124 | 0.116 | 0.096–0.142 | 0.403 | 0.274 | 0 | 0.019 |
| Rule-based questionnaire score (original MVP) | 0.711 | 0.855 | 0.792–0.910 | 1 | 0.953 | 0 | 0.313 |
| Keyword overlap | 0.656 | 0.843 | 0.758–0.909 | 0.969 | 0.953 | 0 | 0.438 |
| TF-IDF + cosine | 0.617 | 0.826 | 0.739–0.895 | 0.969 | 0.922 | 0 | 0.375 |
| BM25 | 0.609 | 0.821 | 0.733–0.892 | 0.969 | 0.938 | 0 | 0.281 |
| Sentence-BERT | 0.664 | 0.872 | 0.821–0.918 | 1 | 0.984 | 0 | 13.125 |
| SBERT + overlap (Phase 2 method), α = 0 | 0.695 | 0.871 | 0.801–0.925 | 1 | 0.961 | 0 | 10.813 |
| **GiftCompass hybrid**, α = 0.5, β = 0.5, λ = 1 | **0.719** | **0.885** | 0.831–0.929 | 1 | 0.984 | 0 | 10.719 |

**Statistical significance.** Paired Wilcoxon signed-rank tests on per-profile NDCG@4 with Holm correction: the hybrid is significantly better than the random baseline (p < 0.001). Its advantage over every other method is **not** statistically significant (Holm-corrected p between 0.536 and 1). With 32 test profiles, the methods other than random cannot be told apart reliably.

**E1 – Interest extraction** (89 test texts, 18 categories, micro-averaged):

| Method | Precision | Recall | F1 |
|---|---|---|---|
| Lexicon (English + Arabic seed terms) | 0.811 | 0.876 | 0.843 |
| TF-IDF cosine | 0.909 | 0.708 | 0.796 |
| Sentence-BERT zero-shot | 0.873 | 0.549 | 0.674 |
| **Hybrid: lexicon ∪ Sentence-BERT** (selected) | 0.811 | 0.876 | 0.843 |
| Hybrid without negation handling (ablation) | 0.777 | 0.894 | 0.831 |

The hybrid's scores are identical to the lexicon alone on this test set: the Sentence-BERT component adds no measured benefit here.

**E2 – Dislike extraction.** The negation parser scores precision, recall and F1 of 1.00 (45/45 profiles exactly right), against 0.421 F1 for a naive "first word after a negation cue" baseline. The parser was written and tuned on these same profiles in Phase 2, so this confirms that the Node port matches the original; it does **not** estimate accuracy on new text.

**E4 – Ablation.** Removing the free-text description lowers NDCG@4 from 0.885 to 0.850 and introduces constraint violations (0.008). Removing the questionnaire context (β = 1) gives a slightly higher NDCG@4 (0.891) but a lower P@4 (0.688 vs 0.719). Full table in `RESULTS.md`.

**E5 – Encoder check.** The Node encoder matches the Phase 2 probe values to within 0.0004.

**Automated tests.** `npm test` runs the engine, NLP (including Arabic negation), recommender and HTTP API suites against an in-memory database. On `main`, 37 tests pass and 1 is skipped when the sentence-encoder model cannot be downloaded (the encoder check). `scripts/e2e.js` is a separate Playwright browser run.

## 9. Installation and local use

**Requirements:** Node.js 18.17 or newer and npm. Internet access on first start is needed to download the sentence-encoder model (about 90 MB) from the Hugging Face Hub. Without it the app still runs and falls back to keyword ranking.

```bash
git clone https://github.com/kamarbdair/NLP.git
cd NLP/GiftCompass-MVP
npm install
npm start
```

`npm start` runs `node server.js`. Open <http://localhost:3000>, create an account, and choose **Find the Perfect Gift**.

- **Configuration** is through environment variables; see [`GiftCompass-MVP/.env.example`](GiftCompass-MVP/.env.example). None is required for local use. The database is created at `GiftCompass-MVP/data/giftcompass.db` and the model is cached in `GiftCompass-MVP/models/`, and neither is committed.
- **Admin / research area:** start the server with `ADMIN_EMAILS=you@example.com npm start`, register with that email, and open `/research`.

| Command (run in `GiftCompass-MVP/`) | What it does |
|---|---|
| `npm test` | Runs all automated tests with an in-memory database |
| `npm run evaluate` | Re-runs experiments E1–E5 and rewrites `docs/results/` and `data/eval/tuned_params.json` |
| `npm run build:products` | Rebuilds the shop catalogue from the verified retailer records |
| `npm run build:catalog` | Rebuilds the frozen research catalogue |
| `npm run check:encoder` | Checks the Node encoder against the Phase 2 probe values |
| `BASE=http://localhost:3000 node scripts/e2e.js` | Browser end-to-end run against a running server (needs the `playwright` package) |

## 10. Deployment

The live site at <https://nlp-production-fb17f7a1.up.railway.app> runs on [Railway](https://railway.com) from the `main` branch.

- **Build.** Railway builds from the repository root with the root [`Dockerfile`](Dockerfile) and [`railway.json`](railway.json), which package the app in `GiftCompass-MVP/`. The service starts with `node server.js` and Railway checks `/api/health`.
- **Storage.** A persistent volume is mounted at `/data`; the database is `/data/giftcompass.db` and the model cache is `/data/models`. Accounts and data survive redeploys.
- **Configuration.** Environment variables are set in Railway's service settings, never in the repository.

The step-by-step guide, including a custom domain, Google Search Console and the optional Sign in with TikTok, is in [`GiftCompass-MVP/docs/DEPLOYMENT.md`](GiftCompass-MVP/docs/DEPLOYMENT.md).

## 11. Limitations

These are taken from the Phase 3 report (§3.5, §7), plus the current state of the TikTok work.

1. **No human relevance judgements.** The benchmark profiles, relevance grades and interest labels were written by the project team with AI assistance. The central research question from Phase 1, the gap between what the giver reports and what the recipient wants, is not measured.
2. **Small data.** The research catalogue has 31 real listings and no real items for travel, music, photography or plants. The validation sets are small (8 ranking profiles, 26 texts), so the tuned parameters are unstable and the significance tests have little power.
3. **Prices are snapshots.** There is no retailer feed, stock or delivery data.
4. **Arabic** is handled by the lexicon and a rule-based negation parser. The parser is unit-tested but not evaluated on a held-out Arabic set, and the sentence encoder is English-only.
5. **Feedback is not used yet.** Thumbs-up and thumbs-down feedback is stored but not used for learning or evaluation.
6. **TikTok.**
   - **On the live site (`main`):** analysis of pasted captions and TikTok data-export files is available. Public video links are read through TikTok's oEmbed service, which may not return a caption for every video. **Sign in with TikTok is not enabled on the live site.**
   - **On the development branch only, not yet merged into `main`:** a fuller Sign in with TikTok implementation (OAuth 2.0 with encrypted token storage). Its Sandbox sign-in has been tested on a separate test deployment.
   - **Reposts are not exposed to apps like GiftCompass.** TikTok's Display API (`video.list`) returns only the account's own public posts; reposts appear only in the Research API, which is limited to approved academic researchers. The development branch therefore accepts reposted videos as links read through oEmbed. This has passed automated tests but has not been verified against a real TikTok account.
   - Profile links and usernames are deliberately unsupported, and TikTok is never scraped.

**Future work** (Phase 3 report, §7): a blinded evaluation with real givers and recipients; 150–300 real catalogue items; multilingual embeddings for Arabic; using feedback as a collaborative signal.

## 12. Repository structure

```
NLP/
├── README.md              this document
├── Dockerfile             production image (packages GiftCompass-MVP/)
├── railway.json           Railway build, start command and health check
└── GiftCompass-MVP/
    ├── server.js          HTTP server, routes, server-rendered metadata
    ├── src/               auth, db, catalog, engine, recommender, analyzer, tiktok, legal, nlp/*
    ├── public/            index.html, app.js, styles.css, fonts, images
    ├── data/              products.json, sources/, research/, eval/, annotations/
    ├── scripts/           evaluate.js, build-products.js, build-catalog.js, check-encoder.js, e2e.js
    ├── test/              node:test suites
    └── docs/
        ├── PHASE3_REPORT.md         Phase 3 research report
        ├── DEPLOYMENT.md            deployment guide
        ├── results/RESULTS.md       generated experiment results (+ latest.json)
        ├── phase2/                  Phase 2 results summary
        ├── screenshots/             Playwright screenshots
        └── archive-mvp-v0.2/        earlier MVP documentation and UAT material
```

**Branches.** `main` is the tested version deployed to the live site. `claude/charming-mccarthy-wrsoc6` is the development branch for the TikTok sign-in and repost work. It is deployed only to a separate test environment and will be merged after real-account verification.

## 13. Security and privacy

- **No secrets in the repository.** `.env` files, the database and the model cache are excluded by `.gitignore`. [`.env.example`](GiftCompass-MVP/.env.example) contains only placeholders, and real values are set in the hosting provider's settings.
- **Passwords and sessions.** Passwords are stored as salted scrypt hashes. Session and password-reset tokens are stored only as SHA-256 hashes. The session cookie is HttpOnly, and requests are protected by CSRF checks and rate limiting.
- **TikTok text is not stored.** Submitted captions, links and files are analysed and discarded; only the resulting interests are saved.
- **Data deletion.** Users can delete their data or their whole account from Account settings.
- **Full detail:** the live [Privacy Policy](https://nlp-production-fb17f7a1.up.railway.app/privacy) and [Terms of Use](https://nlp-production-fb17f7a1.up.railway.app/terms).
