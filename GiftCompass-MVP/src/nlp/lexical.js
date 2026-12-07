'use strict';
/**
 * Lexical text representations (Node ports of the Phase 2 baselines).
 *
 *   B2  keyword overlap   |Q ∩ D| / |Q| on lemmas
 *   E2a TF-IDF + cosine   sublinear tf (1 + ln tf), smoothed idf ln((1+N)/(1+df)) + 1, L2 norm, max_df = 0.5
 *   E2c BM25              k1 = 1.5, b = 0.75, idf = ln((N - df + 0.5)/(df + 0.5) + 1)
 *
 * Phase 2 settings are kept except min_df = 1 (a small curated catalogue often mentions an
 * interest only once), the same adaptation the earlier Phase 3 Python prototype documented.
 */

class LexicalIndex {
  /** @param {string[][]} docs lemma lists, one per document */
  constructor(docs, { maxDf = 0.5 } = {}) {
    this.N = docs.length;
    this.docs = docs;
    const df = new Map();
    for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
    this.df = df;
    // max_df: terms in more than half the documents carry little signal (Phase 2)
    this.vocab = new Set([...df.entries()].filter(([, n]) => n / this.N <= maxDf || this.N < 4).map(([t]) => t));
    this.idf = new Map([...this.vocab].map((t) => [t, Math.log((1 + this.N) / (1 + df.get(t))) + 1]));
    this.vectors = docs.map((d) => this.tfidfVector(d));
    this.lengths = docs.map((d) => d.length);
    this.avgdl = this.lengths.reduce((a, b) => a + b, 0) / Math.max(1, this.N);
    this.tfs = docs.map((d) => d.reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map()));
  }

  tfidfVector(lemmas) {
    const tf = new Map();
    for (const t of lemmas) if (this.vocab.has(t)) tf.set(t, (tf.get(t) || 0) + 1);
    const v = new Map(); let norm = 0;
    for (const [t, n] of tf) { const w = (1 + Math.log(n)) * this.idf.get(t); v.set(t, w); norm += w * w; }
    norm = Math.sqrt(norm) || 1;
    for (const [t, w] of v) v.set(t, w / norm);
    return v;
  }

  /** Cosine similarity of a query to every document; also returns per-term contributions. */
  tfidfScores(queryLemmas) {
    const q = this.tfidfVector(queryLemmas);
    return this.vectors.map((d) => {
      let s = 0; const terms = {};
      for (const [t, w] of q) { const x = d.get(t); if (x) { s += w * x; terms[t] = w * x; } }
      return { score: s, terms };
    });
  }

  bm25Scores(queryLemmas, k1 = 1.5, b = 0.75) {
    const terms = [...new Set(queryLemmas)];
    return this.tfs.map((tf, i) => {
      let s = 0; const contrib = {};
      for (const t of terms) {
        const f = tf.get(t); if (!f) continue;
        const df = this.df.get(t) || 0;
        const idf = Math.log((this.N - df + 0.5) / (df + 0.5) + 1);
        const c = idf * f * (k1 + 1) / (f + k1 * (1 - b + b * this.lengths[i] / this.avgdl));
        s += c; contrib[t] = c;
      }
      return { score: s, terms: contrib };
    });
  }
}

/** B2 keyword overlap: share of the liked lemmas that appear in the document. */
function overlap(queryLemmas, docLemmaSet) {
  const q = [...new Set(queryLemmas)];
  if (!q.length) return { score: 0, terms: [] };
  const hit = q.filter((t) => docLemmaSet.has(t));
  return { score: hit.length / q.length, terms: hit };
}

module.exports = { LexicalIndex, overlap };
