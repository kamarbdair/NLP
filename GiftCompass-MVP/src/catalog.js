'use strict';
/**
 * Product catalogue + its NLP index.
 *
 * Product document (the text every text method sees), following the Phase 2 rule "title + features
 * + description": name. category. retailer tags. keywords. curated description (real listings).
 * The interest/occasion annotations are NOT put into the document, so text methods and the
 * structured rule engine use different evidence about each product.
 */
const fs = require('fs');
const path = require('path');
const { preprocess, addSegmentationWords } = require('./nlp/preprocess');
const { LexicalIndex } = require('./nlp/lexical');
const emb = require('./nlp/embeddings');

const CATALOG_PATH = path.join(__dirname, '..', 'data', 'products.json');            // customer catalogue (real products)
const RESEARCH_CATALOG_PATH = path.join(__dirname, '..', 'data', 'research', 'catalog_phase3.json'); // frozen Phase 3 benchmark catalogue

function productDocument(p) {
  return [p.brand && !String(p.name).toLowerCase().includes(String(p.brand).toLowerCase()) ? `${p.brand} ${p.name}` : p.name, p.category, (p.retailerTags || []).join(', '), (p.keywords || []).join(', '), p.description || '']
    .filter(Boolean).join('. ').replace(/\.\s*\./g, '.');
}

class Catalog {
  constructor(file = CATALOG_PATH) {
    this.file = file;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    this.notice = raw.notice;
    this.sources = raw.sources;
    this.builtAt = raw.builtAt;
    this.products = raw.products.map((p) => { const { raw: _r, ...rest } = p; return rest; });
    this.byId = new Map(this.products.map((p) => [p.id, p]));
    for (const p of this.products) {
      p.document = productDocument(p);
      const pre = preprocess(p.document);
      p.lemmas = pre.lemmas;
      p.lemmaSet = new Set(pre.lemmas);
      p.surface = Object.fromEntries(Object.entries(pre.surface).map(([k, v]) => [k, [...v]]));
      addSegmentationWords(pre.tokens);
    }
    this.lexical = new LexicalIndex(this.products.map((p) => p.lemmas));
    this.embeddings = null;   // Float32Array[] aligned with products, filled by ensureEmbeddings()
    this.embeddingMs = null;
  }

  async ensureEmbeddings() {
    if (this.embeddings) return true;
    if (!(await emb.load())) return false;
    const t0 = Date.now();
    this.embeddings = await emb.embed(this.products.map((p) => p.document.split(/\s+/).slice(0, 180).join(' ')));
    this.embeddingMs = Date.now() - t0;
    return true;
  }

  /** Public view of a product (no internal NLP fields). */
  view(p) {
    const { lemmas, lemmaSet, surface, document, ...rest } = p;
    return rest;
  }

  stats() {
    const P = this.products;
    const by = (f) => P.reduce((m, p) => { const k = f(p); m[k] = (m[k] || 0) + 1; return m; }, {});
    const prices = (arr) => { const s = arr.map((p) => p.priceSAR).sort((a, b) => a - b); const q = (x) => s[Math.min(s.length - 1, Math.floor(x * (s.length - 1)))];
      return { min: s[0], median: q(0.5), max: s[s.length - 1], mean: Math.round(s.reduce((a, b) => a + b, 0) / s.length * 100) / 100 }; };
    const real = P.filter((p) => p.source === 'retailer');
    const illus = P.filter((p) => p.source === 'illustrative');
    const interestCoverage = {};
    for (const p of P) for (const i of p.interests) { interestCoverage[i] = interestCoverage[i] || { retailer: 0, illustrative: 0 }; interestCoverage[i][p.source]++; }
    const fields = ['name', 'category', 'priceSAR', 'retailer', 'url', 'image', 'description', 'priceCheckedOn', 'delivery'];
    const missing = {};
    for (const src of ['retailer', 'illustrative']) {
      const arr = P.filter((p) => p.source === src);
      missing[src] = Object.fromEntries(fields.map((f) => [f, arr.filter((p) => p[f] == null || p[f] === '').length]));
    }
    const docLen = P.map((p) => p.lemmas.length);
    return {
      total: P.length, retailer: real.length, illustrative: illus.length,
      retailers: by((p) => p.retailer || '(illustrative, no retailer)'),
      brands: by((p) => p.brand || '(none)'),
      categories: by((p) => p.category),
      priceSAR: { all: prices(P), retailer: prices(real), illustrative: prices(illus) },
      interestCoverage,
      missingValues: missing,
      document: { meanLemmas: Math.round(docLen.reduce((a, b) => a + b, 0) / docLen.length * 10) / 10, minLemmas: Math.min(...docLen), maxLemmas: Math.max(...docLen), vocabulary: this.lexical.df.size, vocabularyAfterMaxDf: this.lexical.vocab.size },
      priceCheckedOn: [...new Set(real.map((p) => p.priceCheckedOn))],
      sources: this.sources,
      builtAt: this.builtAt
    };
  }
}

module.exports = { Catalog, productDocument, CATALOG_PATH, RESEARCH_CATALOG_PATH };
