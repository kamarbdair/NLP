# GiftCompass Phase 2 – Results Summary

Every number below was read by script from the result files of the Colab run of **2026-11-09 21:50:15 UTC** (`results/*.csv`, `results/results_digest.json`; digest SHA-256 `a18c89b58493002d6a05d30ed796c25c773aef8e42b31141c5ed0060921192ec`). Nothing was typed by hand. The full tables, figures and discussion are in `GiftCompass_Phase2_Report.docx`.

**Read this first.** All accuracy figures measure agreement with **silver labels** (automatic grades from Amazon category names), not human judgements. The 45 recipient profiles were written by the team. The Amazon catalogue is a research substitute for the GiftCompass product catalogue, not that catalogue.

## Run

| Item | Value |
|---|---|
| Data status | `verified_official` (all 11 categories downloaded from the official Hugging Face URL; final host `us.gcp.cdn.hf.co`) |
| Raw records | 11,000 (1,000 per category, from the first 40,000 valid lines of each file; 0 blank and 0 malformed lines skipped) |
| Cleaned catalogue | 5,920 products |
| Profiles | 45 written, 45 usable, 9 validation, 36 test |
| P1 tuning | α = 0.75, λ = 1.0 (λ = 1.0 means the diversity re-rank is switched off) |
| Libraries | Python 3.13.18; nltk 3.9.1, gensim 4.4.0, sentence-transformers 5.7.0, scikit-learn 1.6.1, pandas 2.2.3, numpy 2.4.6, scipy 1.16.3, wordcloud 1.9.6, torch 2.14.1+cpu |
| Human judgements | none graded; the pooled sheet has 960 rows |

## Cleaning

| step | records_remaining | removed |
|---|---|---|
| raw sample | 11000 | 0 |
| drop: missing title | 10999 | 1 |
| drop: missing/invalid price | 6125 | 4874 |
| drop: <2 category levels (no label possible) | 5921 | 204 |
| drop: duplicate parent_asin | 5921 | 0 |
| drop: duplicate normalised title | 5920 | 1 |
| drop: no content terms left after preprocessing | 5920 | 0 |

## Main comparison (36 test profiles, silver labels)

| method | P@4 | NDCG@4 | NDCG@4_CI_low | NDCG@4_CI_high | HR@4 | MRR@10 | MAP@10 | Coverage@4 | ILD@4 | Violation@4 |
|---|---|---|---|---|---|---|---|---|---|---|
| B0 Random | 0.021 | 0.016 | 0.000 | 0.035 | 0.083 | 0.063 | 0.007 | 0.024 | 0.899 | 0.000 |
| B1 Popularity | 0.056 | 0.037 | 0.010 | 0.071 | 0.222 | 0.180 | 0.019 | 0.001 | 0.857 | 0.000 |
| B2 Keyword overlap | 0.507 | 0.455 | 0.353 | 0.564 | 0.833 | 0.702 | 0.347 | 0.021 | 0.737 | 0.000 |
| E1 BoW | 0.660 | 0.592 | 0.490 | 0.705 | 0.889 | 0.803 | 0.500 | 0.024 | 0.636 | 0.000 |
| E2a TF-IDF | 0.688 | 0.581 | 0.480 | 0.693 | 0.917 | 0.770 | 0.520 | 0.024 | 0.629 | 0.000 |
| E2b TF-IDF (1-2 gram) | 0.653 | 0.538 | 0.442 | 0.637 | 0.917 | 0.702 | 0.509 | 0.024 | 0.656 | 0.000 |
| E2c BM25 | 0.708 | 0.665 | 0.574 | 0.754 | 0.917 | 0.873 | 0.563 | 0.024 | 0.599 | 0.000 |
| E3 LSI | 0.764 | 0.616 | 0.505 | 0.726 | 0.889 | 0.821 | 0.662 | 0.024 | 0.577 | 0.000 |
| E4a Word2Vec | 0.764 | 0.675 | 0.562 | 0.781 | 0.889 | 0.833 | 0.628 | 0.024 | 0.575 | 0.000 |
| E4b GloVe | 0.528 | 0.421 | 0.314 | 0.532 | 0.778 | 0.738 | 0.381 | 0.023 | 0.659 | 0.000 |
| E5 SBERT | 0.639 | 0.568 | 0.466 | 0.671 | 0.917 | 0.792 | 0.514 | 0.023 | 0.565 | 0.000 |
| P1 Hybrid cascade | 0.694 | 0.624 | 0.520 | 0.724 | 0.917 | 0.818 | 0.571 | 0.024 | 0.546 | 0.000 |

## P1 against each method, NDCG@4 (paired Wilcoxon, Holm-corrected)

| comparison | mean_diff | p_raw | p_holm | significant_0.05 |
|---|---|---|---|---|
| P1 vs B0 Random | 0.609 | 0.000 | 0.000 | True |
| P1 vs B1 Popularity | 0.588 | 0.000 | 0.000 | True |
| P1 vs B2 Keyword overlap | 0.170 | 0.002 | 0.018 | True |
| P1 vs E1 BoW | 0.032 | 0.694 | 1.000 | False |
| P1 vs E2a TF-IDF | 0.043 | 0.783 | 1.000 | False |
| P1 vs E2b TF-IDF (1-2 gram) | 0.087 | 0.065 | 0.453 | False |
| P1 vs E2c BM25 | -0.041 | 0.208 | 1.000 | False |
| P1 vs E3 LSI | 0.009 | 0.665 | 1.000 | False |
| P1 vs E4a Word2Vec | -0.051 | 0.284 | 1.000 | False |
| P1 vs E4b GloVe | 0.203 | 0.004 | 0.032 | True |
| P1 vs E5 SBERT | 0.056 | 0.282 | 1.000 | False |

## Ablation of P1

| variant | NDCG@4 | HR@4 | ILD@4 | Violation@4 |
|---|---|---|---|---|
| P1 full | 0.624 | 0.917 | 0.546 | 0.000 |
| − diversity re-rank (λ=1) | 0.624 | 0.917 | 0.546 | 0.000 |
| − keyword overlap (α=1, SBERT only) | 0.568 | 0.917 | 0.565 | 0.000 |
| − sentence embeddings (α=0, keyword overlap only) | 0.444 | 0.833 | 0.721 | 0.000 |
| − dislike filter | 0.598 | 0.889 | 0.541 | 0.042 |
| − budget filter | 0.579 | 0.917 | 0.554 | 0.097 |
| − negation handling (raw text, no dislike filter) | 0.535 | 0.861 | 0.540 | 0.097 |

## Preprocessing variants (TF-IDF + cosine)

| variant | vocabulary | NDCG@4 | HR@4 | P@4 | MRR@10 |
|---|---|---|---|---|---|
| a) raw tokens | 23480 | 0.495 | 0.917 | 0.604 | 0.701 |
| b) + stop-word removal | 23320 | 0.506 | 0.917 | 0.611 | 0.716 |
| c) + Porter stemming | 15877 | 0.573 | 0.917 | 0.660 | 0.804 |
| d) + WordNet lemmatization | 18754 | 0.581 | 0.917 | 0.688 | 0.770 |

## Probes

Synonym probe (pairs sharing no lemma): mean cosine similarity.

| model | related | unrelated | margin(related-unrelated) |
|---|---|---|---|
| E1 BoW | 0.000 | 0.000 | 0.000 |
| E2a TF-IDF | 0.000 | 0.000 | 0.000 |
| E4a Word2Vec | 0.520 | 0.224 | 0.296 |
| E4b GloVe | 0.377 | 0.094 | 0.283 |
| E5 SBERT | 0.315 | 0.034 | 0.281 |

Negation probe (Sentence-BERT): mean similarity to the product was 0.588 for positive queries and 0.442 for negated ones.

Dislike extractor on the 45 authored profiles: precision 1.000, recall 1.000, F1 1.000 (13 true-positive terms, 0 false positives, 0 false negatives). This is a consistency check on the authors' own profiles, not a general accuracy estimate.

## What the results show

1. **No single best matcher was established.** E4a Word2Vec had the highest NDCG@4 (0.675), followed by BM25 (0.665) and the proposed P1 cascade (0.624). P1 differed significantly only from Random, Popularity, Keyword overlap and GloVe; the tests could not separate it from the other methods in either direction.
2. **Every text-matching method was far above the random and popularity baselines** (NDCG@4 0.016 and 0.037).
3. **TF-IDF did not beat Bag of Words** (0.581 vs 0.592); the confidence intervals overlap almost entirely.
4. **Sentence-BERT alone (0.568) scored below BM25 and the catalogue-trained Word2Vec.** Combining it with keyword overlap (P1) raised it, but not significantly. The silver labels are built from category names and may favour methods close to catalogue wording.
5. **The hard filters did their job.** The full P1 had no constraint violations; removing the dislike filter gave 0.042 and removing the budget filter 0.097.
6. **The diversity re-rank was not exercised.** Tuning selected λ = 1.0, so MMR had no effect, and P1 returned the least diverse lists of all methods (ILD@4 0.546).
7. **One profile defeated every method.** For P32 ("happiest sleeping under the stars in a tent on a mountain trail") no method placed a silver-relevant item in the top four.

## What they do not show

- Nothing about human-judged gift suitability: no judgement has been graded.
- Nothing about Arabic or bilingual text, Saudi prices or availability, or the GiftCompass product catalogue.
- Tuning rested on 9 validation profiles and the test on 36, so intervals are wide.
