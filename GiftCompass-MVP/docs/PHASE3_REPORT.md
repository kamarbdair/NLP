# GiftCompass – Phase 3 Prototyping Report (CS4083 NLP)

*Project: GiftCompass, an NLP-based gift discovery and recommendation prototype for Saudi online retail.*
*Phase 1: literature review and technical proposal (5 Oct 2026). Phase 2: offline NLP experiments (run of 9 Nov 2026). Phase 3: this prototype.*

> All experimental numbers in this report come from `docs/results/RESULTS.md`, which `scripts/evaluate.js` generates. If the experiments are re-run, that file is authoritative. Test inputs and relevance labels were written by the project team with AI assistance; they are not judgements by real recipients (see §7).

---

## 1. Problem and objectives

### 1.1 The gift-selection problem
Choosing a gift means predicting what **another person** will value, within a budget, for a specific occasion and relationship. Usually the giver knows the recipient only partly or their knowledge is out of date, so they fall back on their own taste, a best-seller or a gift card. In Saudi Arabia, products are spread across many specialist retailers, priced in SAR and described in English and Arabic. Retail gift sections are organised by occasion, category or price. They do not model the person, which leaves the hardest step to the giver: turning what they know about someone into products. Retailer recommenders personalise to the account holder's own history (Linden et al., 2003), and in a gift purchase that is the wrong person.

### 1.2 Why it is hard
- **Proxy input.** The person describing the preferences (the giver) is not the person whose preferences matter (the recipient). Elicitation research assumes the two are the same (Rashid et al., 2002; Christakopoulou et al., 2016).
- **Permanent cold start.** There is no interaction history for the recipient, so collaborative filtering cannot run (Schein et al., 2002).
- **Short, informal, mixed text.** Descriptions such as "loves matcha, reads fantasy, hates clutter" and TikTok captions full of hashtags, emojis and slang have to be matched to retailer product text.
- **Negation and constraints.** "Not into perfume" must exclude perfume, but sentence embeddings blur negation (Phase 2 probe: "no perfume" vs a perfume product, cosine 0.555 against 0.586 for "loves perfume"). Budget and dislikes are hard constraints.

### 1.3 How NLP helps
NLP turns the giver's words and the recipient's posts into a structured, explainable recipient profile: interests, wishes, style cues and dislikes. It then matches that profile against product descriptions semantically ("coffee addict" ↔ "espresso beans") rather than by exact keywords. Explanations can quote the words that matched.

### 1.4 Measurable objectives (and how the prototype meets them)

| # | Objective | Measure | Result (see §5–6) |
|---|---|---|---|
| O1 | Extract recipient interests from social-media-style text | Micro-F1 of interest classification on held-out texts | Hybrid/lexicon F1 0.85 on 89 test texts (E1) |
| O2 | Detect dislikes correctly so they can be hard-filtered | P/R/F1 of dislike terms | 1.00 on the 45 Phase 2 profiles; naive baseline 0.42 (E2) |
| O3 | Rank relevant gifts in the top 4 | NDCG@4, P@4, HR@4 vs baselines | Hybrid NDCG@4 0.885, HR@4 1.00, vs random 0.116 (E3) |
| O4 | Never break a hard constraint | Constraint-violation rate in the top 4 | 0.000 for every method under the cascade (E3) |
| O5 | Respond fast enough for interactive use | ms per query | About 11 ms with Sentence-BERT on a laptop-class CPU (E3) |
| O6 | Deliver a working, privacy-respecting prototype | Functional and automated tests | 33 automated tests plus a browser end-to-end run (§8) |

These objectives come from the Phase 1 proposal (§10–14), which set NDCG@4 and HR@4 as the primary metrics, a zero violation rate, and a constraint-first, embedding-based content hybrid as the method.

---

## 2. Literature review (summary of Phase 1, with the link to the prototype)

The full review, *GiftCompass: Literature Review and Technical Proposal* (Phase 1), checks 43 references against DOI/Crossref. This section keeps the parts the prototype implements.

**Recommender families.** Content-based filtering builds a profile and matches item features (Pazzani & Billsus, 2007; Lops et al., 2011). It needs no other users and can explain its output, which suits a cold-start recipient. Collaborative filtering (Linden et al., 2003; Koren et al., 2009) and neural CF (He et al., 2017) need dense interaction logs that GiftCompass does not have. Burke (2002) describes cascade hybrids, where a knowledge or constraint stage ranks first. Felfernig & Burke (2008) treat explicit requirements such as price ceilings as filters. Adomavicius et al. (2005) add context such as occasion and companion. → **Prototype:** a constraint-first cascade. Budget, avoid list, owned items and text dislikes are hard filters; occasion, relationship and age are soft context in the rule score.

**Recipient versus user.** Shared-account research treats other people's tastes as noise (Verstrepen & Goethals, 2015; Jiang et al., 2018). Group recommenders assume every member's preferences are known (Masthoff, 2015). Gift-specific systems exist but are rarely evaluated: Shopycat was descriptive (Pavlidis et al., 2012); Pereira et al. (2017) report no evaluation; Mohseni et al. (2023) find that systems only partly meet gift requirements. Fu et al. (2024) show that social closeness affects how people use AI gift tools.

**Social-media signals.** Cold-start users can be modelled from their own posts (Abel et al., 2011; Zhao et al., 2014, 2016; Shapira et al., 2013). This always requires the target's own account and often API access that has since been restricted. Kosinski et al. (2013) show that likes reveal sensitive traits, so consent and data minimisation matter more than cryptographic training (McSherry & Mironov, 2009; Himeur et al., 2022). TikTok gives apps data only through the user's own Login Kit consent (scopes `user.info.basic`, `video.list`). Liked and watched content is not exposed, and the Research API is non-commercial. Zannettou et al. (2024) show a consent-based alternative: data donations. → **Prototype:** the TikTok Analyzer uses only text the giver may use (pasted public captions, oEmbed for public videos, a data export the recipient shares, or the recipient's own Login Kit session). It never accepts a username, and it stores no raw text.

**NLP for matching.** The literature moves from lexical to contextual representations. TF-IDF cannot match synonyms. Word embeddings help under sparsity (Musto et al., 2016). Sentence-BERT gives sentence-level vectors with cheap cosine search (Reimers & Gurevych, 2019). LLMs are competitive near cold start for language-based preferences (Sanner et al., 2023) but show position and popularity bias (Hou et al., 2024b). → **Prototype:** Sentence-BERT (all-MiniLM-L6-v2) with TF-IDF and BM25 kept as baselines, a negation parser so dislikes are never embedded, and no LLM (cost and reproducibility).

**Evaluation.** The prototype uses NDCG (Järvelin & Kekäläinen, 2002), precision, recall and hit rate, plus coverage and diversity (Ge et al., 2010; Ziegler et al., 2005; Kunaver & Požrl, 2017). Herlocker et al. (2004) warn against accuracy alone. Pu et al. (2011) and Knijnenburg et al. (2012) describe user-centric evaluation, and Tintarev & Masthoff (2007) and Zhang & Chen (2020) cover explanations.

**Research gap.** Recommender research has solved cold-start and semantic preference matching when the **target person** supplies the input. It has not evaluated recommendation for a recipient whose preferences reach the system only through a **giver's proxy description**, combined with occasion and budget constraints, or through consent-compatible social signals (Phase 1 §9). GiftCompass addresses this gap. Phase 3 covers the system part: a working proxy-input and social-text pipeline with an offline evaluation. Measuring the proxy gap (giver profile versus recipient self-report) needs human participants and remains future work (§7).

### 2.1 Phase 2 (prior experiments this prototype builds on)
Phase 2 compared 12 methods on 5,920 Amazon Reviews 2023 products (Hou et al., 2024a) with 45 team-written recipient profiles and silver labels derived from Amazon category names. On 36 test profiles: Word2Vec NDCG@4 0.675, BM25 0.665, P1 cascade (α·SBERT + (1−α)·overlap, α = 0.75) 0.624, SBERT 0.568, keyword overlap 0.455, random 0.016. P1 differed significantly only from random, popularity, keyword overlap and GloVe. Removing negation handling dropped P1 to 0.535 and raised violations to 0.097. (Source: `docs/phase2/PHASE2_RESULTS_SUMMARY.md`.) Phase 3 ports the Phase 2 preprocessing, negation parser, keyword overlap, TF-IDF, BM25, Sentence-BERT and P1 to Node.js. It runs them on the real GiftCompass catalogue and adds the questionnaire context, the TikTok pipeline and the user interface.

---

## 3. Dataset

### 3.1 Datasets used

| Dataset | Source | Size | Used for |
|---|---|---|---|
| **GiftCompass catalogue – real listings** | 31 products read from the retailers' own product pages (prices checked 16 Sep 2026), stored in the repository's hackathon prototype `src/lib/products.ts` | 31 records, 8 retailers | Recommendations shown to users; evaluation |
| **GiftCompass catalogue – illustrative ideas** | 48 example gift ideas written for the first MVP | 48 records | Coverage of interests with no real listing yet (always labelled as illustrative) |
| **Annotation layer** | Project team (`data/annotations/real_products.json`) | 31 × 12 attributes | Interests, styles, gift types, personalities, occasions, relationships, avoid tags, keywords, gender, age groups |
| **Ranking benchmark** | Project team (`data/eval/ranking_benchmark.json`) | 40 recipient profiles; 184 graded judgements (99 grade 2, 85 grade 1) | E3/E4 |
| **Interest test set** | 30 authored TikTok-style caption sets (3 in Arabic, synthetic), the 45 Phase 2 profiles and the 40 benchmark descriptions (`data/eval/interest_testset.json`) | 115 texts | E1 |
| **Phase 2 recipient profiles** | Phase 2 package (`data/eval/phase2_profiles.csv`) | 45 profiles with gold dislikes | E2 and tests |
| Phase 2 corpus (prior work only) | Amazon Reviews 2023 item metadata, McAuley Lab (Hou et al., 2024a), 11 categories | 11,000 sampled → 5,920 cleaned | Phase 2 results quoted in §2.1; not used by the prototype |

### 3.2 Structure and attributes
Each product in `data/catalog.json` has the fields `id`, `source` (`retailer` | `illustrative`), `name`, `category`, `priceSAR`, `retailer`, `url`, `image`, `priceCheckedOn`, `description` (the curated one-line note), `retailerTags`, `emoji`, `interests[]`, `styles[]`, `giftTypes[]`, `personalities[]`, `occasions[]`, `relationships[]`, `avoidTags[]`, `keywords[]`, `gender`, `ageGroups[]` and `delivery`.

### 3.3 Statistics (computed live on the *Dataset & method* page; values at build time)
- 79 products: 31 real, 48 illustrative. Retailers: Rituals KSA 6, Qavashop 6, ZGames 5, Decathlon Saudi 5, FACES KSA 4, Jarir Bookstore 3, Newtech Store 1, Sun & Sand Sports 1.
- Price (SAR): real min 9 / median 200 / mean 567 / max 6,000; illustrative min 70 / median 180 / max 600.
- Product documents average 14.6 content lemmas (min 6, max 34). The vocabulary has 475 lemmas.
- Missing values: real listings have no delivery data (31/31 missing); illustrative items have no retailer, URL, image, description or check date (48/48 each).
- Interest coverage of **real** listings: fragrance 9, home decor 7, fitness 6, coffee 6, beauty 6, gaming 5, tech 5, fashion 5, reading 3, art 2, outdoors 2, sports 1, cooking 1, and **0 for travel, music, photography and plants**. Those interests are covered only by illustrative ideas.

### 3.4 Cleaning and preprocessing
1. **Catalogue build** (`scripts/build-catalog.js`): parse `products.ts`, keep the facts verbatim, join the annotation layer, check that ids are unique and every annotation exists, and add the illustrative items with `url`, `retailer` and `image` set to null.
2. **Product document** = name, category, retailer tags, keywords and curated description. The engine's annotations are kept out of the document, so the text methods and the rule engine use different evidence.
3. **Text pipeline** (`src/nlp/preprocess.js`, a port of Phase 2): HTML, URL and e-mail removal; @mention removal; Unicode NFKC; emoji → words; hashtag segmentation (camelCase, or dynamic programming over a vocabulary); Arabic normalisation and light prefix stemming; tokenisation; stop words (English + the Phase 2 retail list + social filler); POS-aware lemmatisation (wink-nlp instead of NLTK); alphanumeric tokens such as "v60" or "ps5" kept.
4. **Lexical index**: TF-IDF (sublinear tf, smoothed idf, L2 norm, max_df 0.5, min_df 1, adapted from Phase 2's min_df 2 because of the catalogue size) and BM25 (k1 1.5, b 0.75).
5. **Embeddings**: each product document (first 180 words, as in Phase 2) is embedded once at start-up (79 products in about 0.7 s).

### 3.5 Limitations of the data
- **Small and uneven.** 31 real products, with no real items for four interests. Phase 1 asked for 150–300. Recall@4, coverage and diversity therefore mean little at this scale.
- **Prices are a snapshot** from 16 Sep 2026, and there is no stock or delivery data.
- **Annotations and benchmark labels are team judgements** (AI-assisted), not retailer data or recipient ratings.
- **The curated descriptions** of the real listings were written by the team in the hackathon prototype. They are not retailer copy.
- **Arabic** is covered only by the lexicon, because the sentence encoder is English-only.

---

## 4. Models and methods

### 4.1 Recipient-side NLP (TikTok Analyzer, `src/analyzer.js`)
1. Clean and segment the text (one segment per caption line).
2. **Negation parser** (Phase 2, ported unchanged): split at sentence ends and contrast words. The span after the first negation cue in a segment holds dislike heads, which are mapped to avoid tags (`perfume` → *fragrances*). Only the liked text goes on to the next steps.
3. **Keywords**: TF-IDF-weighted nouns, proper nouns and adjectives (unigrams; bigrams if repeated) scored against a background corpus made of the catalogue and the taxonomy. Words that occur in the catalogue get a 1.5× weight.
4. **Interest classification** over 17 categories (`src/nlp/taxonomy.js`): **lexicon** (English and Arabic seed terms; words inside a matched multi-word seed such as "latte art" are not reused for another category), **TF-IDF** cosine to category documents, **Sentence-BERT zero-shot** (best-sentence cosine to a prototype sentence per category), and **hybrid** = lexicon ∪ SBERT above a tuned threshold. Each result carries evidence (the matched terms or the closest sentence).
5. **Wishes** ("I really need a new…", "on my wishlist") and **gift-style cues** (luxury, practical…).
6. The resulting structured profile is reviewed and edited by the user, then sent to the recommender.

### 4.2 Product-side ranking (`src/recommender.js`)
- **Stage 1, hard filters** (the same for every method): budget, avoid list, owned items, gender-marketed items (only if a gender is given), and dislike lemmas from the free text together with their avoid tags.
- **Stage 2, scoring methods compared:**
  - `rule`: the original MVP questionnaire score (weighted interests, wish, style, gift type, personality, context), with a relevance gate.
  - `overlap`: B2 keyword overlap.
  - `tfidf`: E2a TF-IDF cosine.
  - `bm25`: E2c BM25.
  - `sbert`: E5 Sentence-BERT cosine.
  - `p1`: α·SBERT + (1−α)·overlap.
  - `hybrid`: β·P1 + (1−β)·rule.
- **Stage 3, optional MMR diversity** (λ).
- **Stage 4, explanations**: matched questionnaire criteria, shared lemmas, and the profile phrase closest to the product by Sentence-BERT.
- The query text is the liked part of the description, plus the interest labels, wishes, analyzer keywords and style words.
- **Fallback**: if the encoder is unavailable, SBERT is replaced by normalised BM25 and the UI says so.

### 4.3 Encoder
`sentence-transformers/all-MiniLM-L6-v2` (384-d, mean pooling, L2 norm), run locally with Transformers.js/ONNX Runtime and no API key. **E5** recomputes the Phase 2 synonym and negation probes. The largest difference from the Phase 2 values is **0.0004**, so the Node encoder is the same model.

### 4.4 Why these methods
They are the methods Phase 1 recommended and Phase 2 evaluated. They work with no interaction logs, run on a laptop CPU in milliseconds, and are reproducible and explainable. Methods deliberately left out: collaborative filtering and NCF (no logs); Word2Vec, LSI and GloVe (the 79-item catalogue is too small to train or justify them; Phase 2 already compared them); and an LLM re-ranker (cost and reproducibility; Phase 1 listed it as an optional variant).

---

## 5. Experiments (setup)

All experiments run with `npm run evaluate` and finish in about 5 s. Parameters are tuned **only** on validation splits.

| ID | Question | Data | Methods | Tuning |
|---|---|---|---|---|
| E1 | Which classifier extracts interests best from social text? | 115 texts (26 val / 89 test) | Lexicon, TF-IDF, SBERT zero-shot, hybrid, hybrid without negation | Thresholds by F1 on validation (grid) |
| E2 | Does the ported negation parser find dislikes? | 45 Phase 2 profiles (13 gold terms) | Phase 2 parser vs "first word after cue" | – |
| E3 | Which ranking method finds relevant gifts? | 40 profiles (8 val / 32 test), questionnaire + description | Random (20 seeds), rule, overlap, TF-IDF, BM25, SBERT, P1, hybrid | α, β ∈ {0, .25, .5, .75, 1}, λ ∈ {1, .9, .8, .7, .6} by validation NDCG@4 |
| E4 | What does each hybrid component contribute? | E3 test split | Hybrid minus one component | Fixed from E3 |
| E5 | Is the Node encoder the Phase 2 model? | Phase 2 probes | – | – |

**Ground truth (E3).** For each profile, every product graded 1 (acceptable) or 2 (strong fit) by judging the product against the description, not against engine tags. Only products that survive the profile's hard constraints count, because no method may show anything else.
**Metrics.** P@4, R@4, F1@4, graded NDCG@4, HR@4, MRR@10, catalogue coverage, ILD@4 (1 − cosine in SBERT space), violation rate, and ms per query. 95% bootstrap confidence intervals (1,000 resamples). Paired Wilcoxon signed-rank tests on per-profile NDCG@4 with Holm correction. For E1: micro P/R/F1, macro-F1, exact-match ratio.

---

## 6. Evaluation results

### 6.1 Ranking (E3, 32 test profiles; tuned α = 0.5, β = 0.5, λ = 1; P1 α = 0)

| Method | P@4 | R@4 | NDCG@4 (95% CI) | HR@4 | MRR@10 | Violations | ms |
|---|---|---|---|---|---|---|---|
| B0 Random | 0.124 | 0.121 | 0.116 (0.096–0.142) | 0.403 | 0.274 | 0 | <1 |
| Rule-based (original MVP) | 0.711 | 0.744 | 0.855 (0.792–0.910) | 1.000 | 0.953 | 0 | <1 |
| B2 Keyword overlap | 0.656 | 0.688 | 0.843 (0.758–0.909) | 0.969 | 0.953 | 0 | <1 |
| E2a TF-IDF | 0.617 | 0.662 | 0.826 (0.739–0.895) | 0.969 | 0.922 | 0 | <1 |
| E2c BM25 | 0.609 | 0.654 | 0.821 (0.733–0.892) | 0.969 | 0.938 | 0 | <1 |
| E5 Sentence-BERT | 0.664 | 0.704 | 0.872 (0.821–0.918) | 1.000 | 0.984 | 0 | 14 |
| P1 (Phase 2 design) | 0.695 | 0.735 | 0.871 (0.801–0.925) | 1.000 | 0.961 | 0 | 11 |
| **GiftCompass hybrid** | **0.719** | **0.757** | **0.885 (0.831–0.929)** | **1.000** | **0.984** | **0** | 11 |

**Interpretation.**
- Every method is far above random, and the hard filters give zero violations for all of them.
- The hybrid has the highest NDCG@4, P@4 and R@4. However, after Holm correction the differences from rule, SBERT, P1, TF-IDF, BM25 and overlap are **not statistically significant**. Raw p-values range from 0.09 to 0.59, and only the comparison with random is significant. With 32 test profiles and a 79-product catalogue the intervals overlap, so this study cannot claim the hybrid is better than SBERT or the rule engine alone.
- As in Phase 2, Sentence-BERT beats TF-IDF and BM25 on short, informal descriptions (0.872 vs 0.826 and 0.821), because lexical methods miss non-shared words. Unlike Phase 2, where silver labels came from category names, the lexical methods do not lead here.
- Validation chose α = 0 for P1 (keyword overlap only) but α = 0.5 inside the hybrid. With 8 validation profiles these choices are unstable; Phase 2 chose α = 0.75 on 9.

### 6.2 Ablation (E4)
- Removing the free-text description lowers NDCG@4 from 0.885 to 0.850 and lets through items the description ruled out (violations 0.008).
- Removing the text matching (rule score only) gives 0.853.
- Removing the questionnaire context (P1 only) gives a slightly higher NDCG@4 (0.891) but a lower P@4 (0.688 vs 0.719). The tuned β is not clearly optimal on the test split.
- Replacing SBERT by keyword overlap gives 0.881.
- MMR with λ = 0.7 raises diversity (ILD 0.659 → 0.716) at a small NDCG cost (0.880), so the shipped setting keeps λ = 1, as tuned.

### 6.3 Interest extraction (E1, 89 test texts)
| Method | P | R | F1 | Macro-F1 |
|---|---|---|---|---|
| Lexicon | 0.811 | 0.876 | 0.843 | 0.834 |
| TF-IDF | 0.909 | 0.708 | 0.796 | 0.791 |
| SBERT zero-shot | 0.873 | 0.549 | 0.674 | 0.656 |
| Hybrid (selected) | 0.811 | 0.876 | 0.843 | 0.834 |
| Hybrid without negation | 0.777 | 0.894 | 0.831 | 0.828 |

*Re-run on 7 Dec 2026 after a `jewelry` interest was added to the taxonomy for the shop. The ranking results in 6.2 did not change.*

SBERT zero-shot is the most precise classifier but misses many interests. On validation, the best hybrid threshold (0.50) adds no SBERT-only predictions on the test texts, so the hybrid equals the lexicon here. In the app, SBERT still supplies evidence sentences and can add categories when it is confident. Removing negation handling lowers precision (0.811 → 0.777): negated topics ("not into perfume") become false interests. **Caveat:** the same team wrote the seed lexicon and most test texts, so the lexicon scores are optimistic. On the Phase 2 profiles, written before the seeds, the lexicon reached F1 0.866 and SBERT 0.679.

### 6.4 Negation (E2) and encoder (E5)
The ported parser matches all 45 Phase 2 profiles (13/13 dislikes, F1 1.00). The naive baseline reaches F1 0.42. This is a consistency check on profiles the parser was designed with, not an estimate of accuracy on new text. E5: the largest difference from Phase 2 is 0.0004 (match).

---

## 7. Limitations
1. **No human relevance judgements** from real recipients. The benchmark and labels were written by the team with AI assistance, and the author should review them. The *proxy gap* (giver versus recipient self-report), the core research question from Phase 1, is not measured.
2. **Small catalogue** (31 real items) with no real items for travel, music, photography or plants. No live retailer feed: prices are a snapshot and there is no stock or delivery data.
3. **Small validation sets** (8 ranking profiles, 26 texts), so the tuned parameters are unstable and the significance tests have little power.
4. **TikTok.** oEmbed may not return captions (TikTok's documentation lists none and announces deprecation), and it could not be tested from the development sandbox. Login Kit needs an approved app and an HTTPS redirect, and was not tested end to end. Profiles and usernames are deliberately unsupported.
5. **Arabic** works through the lexicon and a rule-based negation parser (`src/nlp/arabic-negation.js`, unit-tested but not evaluated on a held-out Arabic set). A multilingual encoder (e.g. paraphrase-multilingual-MiniLM) is future work.
6. The 👍/👎 feedback is stored but not yet used for learning or evaluation.

**Next steps:** grade a blinded pool with real givers and recipients (ResQue-style questionnaire, Pu et al., 2011); expand the catalogue to 150–300 real items; add multilingual embeddings; use feedback as a collaborative signal (Burke's weighted hybrid).

---

## 8. Prototype and testing
- **Frontend and backend:** a single-page app served by the Node server. Every page uses the API; no result is hard-coded.
- **Database:** SQLite through sql.js (`data/giftcompass.db`). Tables: searches, analyses (profile only), feedback and shortlist, keyed by an anonymous browser id. Data can be deleted per item or all at once.
- **Automated tests (33, `npm test`):** engine invariants (budget, exclusions, explanation faithfulness, formula); NLP (preprocessing, Arabic, negation 45/45, lexicon, analyzer, export parser, oEmbed with mocked responses, Login Kit disabled); recommender (constraints for all 7 methods on 20 profiles, input sensitivity, fallback without the encoder); API end to end (all routes, persistence, isolation between browsers, consent, no raw text stored, deletion, 400/404/405/413/422, path traversal).
- **Browser end-to-end** (headless Chromium): full questionnaire with validation, results, method switching, save and feedback, TikTok analysis (consent error, paste → interests → edit → recommendations), the profile-URL error path, the Login Kit tab, My data, Evaluation (including live comparison), Dataset, and mobile at 390 px with no horizontal scrolling. Screenshots are in `docs/screenshots/`.

---

## 9. Rubric checklist

| Rubric category | Where it is addressed |
|---|---|
| **A. Problem & objectives (3)** | §1: problem, why it is hard, NLP's role, measurable objectives O1–O6 tied to the implemented system and to Phase 1 |
| **B. Literature review (3)** | §2: verified Phase 1 references (DOIs below), the relationship to GiftCompass for each strand, the research gap, Phase 2 as prior experiments |
| **C. Dataset (4)** | §3: datasets, sources, sizes, attributes, live statistics, cleaning and preprocessing, missing values, limitations; the real catalogue integrated into the app; the *Dataset & method* page |
| **D. Models & experiments (4)** | §4–5: 7 ranking methods and 4 interest classifiers implemented and run, plus a negation-parser comparison, an ablation, tuning on validation, configurations documented |
| **E. Evaluation (3)** | §5–6: P/R/F1/NDCG/HR/MRR, coverage, ILD, violations, latency, bootstrap CIs, Wilcoxon with Holm, honest interpretation; the in-app *Evaluation* page with re-run |
| **F. Prototype (3)** | §8: working website, API, NLP, recommender, TikTok Analyzer, database, tests |

---

## References
Abel, F., Gao, Q., Houben, G.-J., & Tao, K. (2011). Analyzing user modeling on Twitter for personalized news recommendations. *UMAP 2011*, LNCS 6787, 1–12. https://doi.org/10.1007/978-3-642-22362-4_1
Adomavicius, G., Sankaranarayanan, R., Sen, S., & Tuzhilin, A. (2005). Incorporating contextual information in recommender systems using a multidimensional approach. *ACM TOIS, 23*(1), 103–145. https://doi.org/10.1145/1055709.1055714
Burke, R. (2002). Hybrid recommender systems: Survey and experiments. *UMUAI, 12*(4), 331–370. https://doi.org/10.1023/A:1021240730564
Christakopoulou, K., Radlinski, F., & Hofmann, K. (2016). Towards conversational recommender systems. *KDD 2016*, 815–824. https://doi.org/10.1145/2939672.2939746
Felfernig, A., & Burke, R. (2008). Constraint-based recommender systems: Technologies and research issues. *ICEC 2008*, Article 3. https://doi.org/10.1145/1409540.1409544
Fu, Dose, & Dimitriu (2024). Gift giving in the age of AI: The role of social closeness in using AI gift recommendation tools. *Psychology & Marketing*. https://doi.org/10.1002/mar.22050 (author initials to be confirmed, as noted in Phase 1)
Ge, M., Delgado-Battenfeld, C., & Jannach, D. (2010). Beyond accuracy: Evaluating recommender systems by coverage and serendipity. *RecSys 2010*, 257–260. https://doi.org/10.1145/1864708.1864761
He, X., Liao, L., Zhang, H., Nie, L., Hu, X., & Chua, T.-S. (2017). Neural collaborative filtering. *WWW 2017*, 173–182. https://doi.org/10.1145/3038912.3052569
Herlocker, J. L., Konstan, J. A., Terveen, L. G., & Riedl, J. T. (2004). Evaluating collaborative filtering recommender systems. *ACM TOIS, 22*(1), 5–53. https://doi.org/10.1145/963770.963772
Himeur, Y., Sohail, S. S., Bensaali, F., Amira, A., & Alazab, M. (2022). Latest trends of security and privacy in recommender systems. *Computers & Security, 118*, 102746. https://doi.org/10.1016/j.cose.2022.102746
Hou, Y., Li, J., He, Z., Yan, A., Chen, X., & McAuley, J. (2024a). Bridging language and items for retrieval and recommendation. arXiv:2403.03952. (Amazon Reviews 2023 dataset, used in Phase 2)
Hou, Y., Zhang, J., Lin, Z., Lu, H., Xie, R., McAuley, J., & Zhao, W. X. (2024b). Large language models are zero-shot rankers for recommender systems. *ECIR 2024*, 364–381. https://doi.org/10.1007/978-3-031-56060-6_24
Järvelin, K., & Kekäläinen, J. (2002). Cumulated gain-based evaluation of IR techniques. *ACM TOIS, 20*(4), 422–446. https://doi.org/10.1145/582415.582418
Jiang, J.-Y., Li, C.-T., Chen, Y., & Wang, W. (2018). Identifying users behind shared accounts in online streaming services. *SIGIR 2018*, 65–74. https://doi.org/10.1145/3209978.3210054
Knijnenburg, B. P., Willemsen, M. C., Gantner, Z., Soncu, H., & Newell, C. (2012). Explaining the user experience of recommender systems. *UMUAI, 22*(4–5), 441–504. https://doi.org/10.1007/s11257-011-9118-4
Koren, Y., Bell, R., & Volinsky, C. (2009). Matrix factorization techniques for recommender systems. *Computer, 42*(8), 30–37. https://doi.org/10.1109/MC.2009.263
Kosinski, M., Stillwell, D., & Graepel, T. (2013). Private traits and attributes are predictable from digital records of human behavior. *PNAS, 110*(15), 5802–5805. https://doi.org/10.1073/pnas.1218772110
Kunaver, M., & Požrl, T. (2017). Diversity in recommender systems – A survey. *Knowledge-Based Systems, 123*, 154–162. https://doi.org/10.1016/j.knosys.2017.02.009
Linden, G., Smith, B., & York, J. (2003). Amazon.com recommendations: Item-to-item collaborative filtering. *IEEE Internet Computing, 7*(1), 76–80. https://doi.org/10.1109/MIC.2003.1167344
Lops, P., de Gemmis, M., & Semeraro, G. (2011). Content-based recommender systems: State of the art and trends. In *Recommender Systems Handbook* (pp. 73–105). Springer. https://doi.org/10.1007/978-0-387-85820-3_3
Masthoff, J. (2015). Group recommender systems: Aggregation, satisfaction and group attributes. In *Recommender Systems Handbook* (2nd ed., pp. 743–776). https://doi.org/10.1007/978-1-4899-7637-6_22
McSherry, F., & Mironov, I. (2009). Differentially private recommender systems. *KDD 2009*, 627–636. https://doi.org/10.1145/1557019.1557090
Mohseni, P., Sajedi, H., & Hussain, K. (2023). Gift recommendation systems: A review. *Electronic Commerce Research, 25*(4), 3099–3130. https://doi.org/10.1007/s10660-023-09790-6
Musto, C., Semeraro, G., de Gemmis, M., & Lops, P. (2016). Learning word embeddings from Wikipedia for content-based recommender systems. *ECIR 2016*, LNCS 9626, 729–734. https://doi.org/10.1007/978-3-319-30671-1_60
Pavlidis, Y., et al. (2012). Anatomy of a gift recommendation engine powered by social media. *SIGMOD 2012*, 757–764. https://doi.org/10.1145/2213836.2213950
Pazzani, M. J., & Billsus, D. (2007). Content-based recommendation systems. In *The Adaptive Web*, LNCS 4321, 325–341. https://doi.org/10.1007/978-3-540-72079-9_10
Pereira, C. de P., Parente da Costa, R., & Dias Canedo, E. (2017). Mobile gift recommendation algorithm. *ICEIS 2017*, 565–573. https://doi.org/10.5220/0006330405650573
Pu, P., Chen, L., & Hu, R. (2011). A user-centric evaluation framework for recommender systems. *RecSys 2011*, 157–164. https://doi.org/10.1145/2043932.2043962
Rashid, A. M., et al. (2002). Getting to know you: Learning new user preferences in recommender systems. *IUI 2002*, 127–134. https://doi.org/10.1145/502716.502737
Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using Siamese BERT-networks. *EMNLP-IJCNLP 2019*, 3982–3992. https://doi.org/10.18653/v1/D19-1410
Sanner, S., Balog, K., Radlinski, F., Wedin, B., & Dixon, L. (2023). Large language models are competitive near cold-start recommenders for language- and item-based preferences. *RecSys 2023*, 890–896. https://doi.org/10.1145/3604915.3608845
Schein, A. I., Popescul, A., Ungar, L. H., & Pennock, D. M. (2002). Methods and metrics for cold-start recommendations. *SIGIR 2002*, 253–260. https://doi.org/10.1145/564376.564421
Shapira, B., Rokach, L., & Freilikhman, S. (2013). Facebook single and cross domain data for recommendation systems. *UMUAI, 23*(2–3), 211–247. https://doi.org/10.1007/s11257-012-9128-x
Tintarev, N., & Masthoff, J. (2007). A survey of explanations in recommender systems. *ICDE Workshops 2007*, 801–810. https://doi.org/10.1109/ICDEW.2007.4401070
Verstrepen, K., & Goethals, B. (2015). Top-N recommendation for shared accounts. *RecSys 2015*, 59–66. https://doi.org/10.1145/2792838.2800170
Zannettou, S., et al. (2024). Analyzing user engagement with TikTok's short format video recommendations using data donations. *CHI 2024*, 1–16. https://doi.org/10.1145/3613904.3642433
Zhang, Y., & Chen, X. (2020). Explainable recommendation: A survey and new perspectives. *Foundations and Trends in IR, 14*(1), 1–101. https://doi.org/10.1561/1500000066
Zhao, W. X., Guo, Y., He, Y., Jiang, H., Wu, Y., & Li, X. (2014). We know what you want to buy. *KDD 2014*, 1935–1944. https://doi.org/10.1145/2623330.2623351
Zhao, W. X., Li, S., He, Y., Chang, E. Y., Wen, J.-R., & Li, X. (2016). Connecting social media to e-commerce: Cold-start product recommendation using microblogging information. *IEEE TKDE, 28*(5), 1147–1159. https://doi.org/10.1109/TKDE.2015.2508816
Ziegler, C.-N., McNee, S. M., Konstan, J. A., & Lausen, G. (2005). Improving recommendation lists through topic diversification. *WWW 2005*, 22–32. https://doi.org/10.1145/1060745.1060754

Software: Transformers.js (Hugging Face), ONNX Runtime, wink-nlp, sql.js. Platform documentation: TikTok for Developers (Login Kit for Web, Display API `v2/video/list`, Video Object, Embed Videos/oEmbed), accessed December 2026.


---

## Appendix: production website (December 2026)

After Phase 3, the prototype became a public gift-shopping site. The changes:

- **Shop catalogue.** A separate catalogue of 128 real products from 12 retailers, verified on 7 Dec 2026 (`data/products.json`, raw records in `data/sources/`). The evaluation keeps using the frozen research catalogue (`data/research/catalog_phase3.json`), so its numbers stay comparable.
- **Accounts and stored data.** Customer accounts with scrypt-hashed passwords and HttpOnly session cookies, plus a database-backed wishlist, cart, saved recipients and history (schema migration v2).
- **Customer storefront.** Technical details and metrics are removed from public pages. They now appear only in the admin `/research` area and in these documents.
- **Search engines.** Server-rendered meta tags, JSON-LD, `sitemap.xml` and `robots.txt`.
- **Deployment.** A Dockerfile and a Railway configuration. See [`DEPLOYMENT.md`](DEPLOYMENT.md).
