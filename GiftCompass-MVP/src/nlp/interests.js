'use strict';
/**
 * Interest classification: maps free text (captions, bios, a giver's description) to the 17
 * GiftCompass interest categories. Four classifiers are implemented and compared in the experiments:
 *
 *   lexicon  seed-term matching on normalised words and lemmas (English + Arabic seeds)
 *   tfidf    TF-IDF cosine between the text and each category document (prototype + seeds)
 *   sbert    zero-shot: Sentence-BERT cosine between each sentence and each category prototype
 *            sentence; a category's score is its best sentence
 *   hybrid   lexicon hits OR SBERT score above a (stricter) threshold; confidence combines both
 *
 * Thresholds are tuned on the validation split of the interest test set (scripts/evaluate.js) and
 * stored in data/eval/tuned_params.json; the defaults below are used if that file is missing.
 */
const fs = require('fs');
const path = require('path');
const { cleanText, preprocess, analyseTokens, sentences, normaliseArabic, addSegmentationWords } = require('./preprocess');
const { LexicalIndex } = require('./lexical');
const { INTERESTS, interestIds } = require('./taxonomy');
const emb = require('./embeddings');

const PARAMS_FILE = path.join(__dirname, '..', '..', 'data', 'eval', 'tuned_params.json');
const DEFAULTS = { tfidfThreshold: 0.12, sbertThreshold: 0.40, hybridSbertThreshold: 0.45 };
function params() {
  try { return { ...DEFAULTS, ...(JSON.parse(fs.readFileSync(PARAMS_FILE, 'utf8')).interests || {}) }; } catch { return { ...DEFAULTS }; }
}

const IDS = interestIds();
// Pre-process seeds: single words are matched on lemma or surface form; phrases on normalised text.
const SEEDS = {};
for (const id of IDS) {
  const words = new Set(); const lemmas = new Set(); const phrases = [];
  for (const s of [...INTERESTS[id].seeds, ...INTERESTS[id].ar]) {
    const n = normaliseArabic(s.toLowerCase());
    if (/\s|-/.test(n)) phrases.push(n.replace(/-/g, ' '));
    else { words.add(n); const t = analyseTokens(n)[0]; if (t) lemmas.add(t.lemma); }
  }
  SEEDS[id] = { words, lemmas, phrases };
  addSegmentationWords([...words]);
}

const catDocs = IDS.map((id) => preprocess(`${INTERESTS[id].label}. ${INTERESTS[id].prototype} ${INTERESTS[id].seeds.join(' ')}`).lemmas);
const catIndex = new LexicalIndex(catDocs, { maxDf: 1 });

function lexicon(text) {
  const clean = cleanText(text).toLowerCase();
  const padded = ` ${clean.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ')} `;
  const toks = analyseTokens(clean);
  const out = {};
  // Words inside a matched multi-word seed ("latte art") are not reused as single-word evidence for
  // another category ("art").
  const phraseHits = {}; const covered = new Set();
  for (const id of IDS) {
    phraseHits[id] = SEEDS[id].phrases.filter((ph) => padded.includes(` ${ph} `));
    phraseHits[id].forEach((ph) => ph.split(' ').forEach((w) => covered.add(`${id}:${w}`)));
  }
  const coveredBy = (w, id) => IDS.some((o) => o !== id && covered.has(`${o}:${w}`));
  for (const id of IDS) {
    const hits = new Set(phraseHits[id]);
    for (const t of toks) if ((SEEDS[id].words.has(t.norm) || SEEDS[id].lemmas.has(t.lemma)) && !coveredBy(t.norm, id)) hits.add(t.norm);
    if (hits.size) out[id] = { score: hits.size, evidence: [...hits] };
  }
  return out;
}

function tfidf(text) {
  const lem = preprocess(text).lemmas;
  const res = catIndex.tfidfScores(lem);
  const out = {};
  IDS.forEach((id, i) => { if (res[i].score > 0) out[id] = { score: res[i].score, evidence: Object.entries(res[i].terms).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t) }; });
  return out;
}

let protoVecs = null;
async function prototypes() {
  if (protoVecs) return protoVecs;
  const vs = await emb.embed(IDS.map((id) => INTERESTS[id].prototype));
  protoVecs = vs;
  return vs;
}

/** Sentence-level zero-shot scores for every category. */
async function sbert(text) {
  const sents = sentences(cleanText(text)).slice(0, 60);
  if (!sents.length) return {};
  const [P, S] = [await prototypes(), await emb.embed(sents)];
  const out = {};
  IDS.forEach((id, i) => {
    let best = -1; let bestS = '';
    S.forEach((v, j) => { const c = emb.cosine(v, P[i]); if (c > best) { best = c; bestS = sents[j]; } });
    out[id] = { score: best, evidence: [bestS.length > 90 ? `${bestS.slice(0, 87)}…` : bestS] };
  });
  return out;
}

/**
 * Classify text with one method. Returns [{id, label, score, confidence, evidence, method}] sorted
 * by confidence, keeping only categories above the method's decision rule.
 */
async function classify(text, method = 'hybrid', p = params()) {
  const label = (id) => INTERESTS[id].label;
  if (method === 'lexicon') {
    const lx = lexicon(text);
    return Object.entries(lx).map(([id, r]) => ({ id, label: label(id), score: r.score, confidence: round(1 - Math.exp(-r.score)), evidence: r.evidence, method }))
      .sort((a, b) => b.score - a.score);
  }
  if (method === 'tfidf') {
    const tf = tfidf(text);
    return Object.entries(tf).filter(([, r]) => r.score >= p.tfidfThreshold)
      .map(([id, r]) => ({ id, label: label(id), score: round(r.score), confidence: round(Math.min(1, r.score / (2 * p.tfidfThreshold))), evidence: r.evidence, method }))
      .sort((a, b) => b.score - a.score);
  }
  if (method === 'sbert') {
    const sb = await sbert(text);
    return Object.entries(sb).filter(([, r]) => r.score >= p.sbertThreshold)
      .map(([id, r]) => ({ id, label: label(id), score: round(r.score), confidence: round(Math.min(1, (r.score - p.sbertThreshold) / 0.2 + 0.5)), evidence: r.evidence, method }))
      .sort((a, b) => b.score - a.score);
  }
  // hybrid
  const lx = lexicon(text);
  let sb = {};
  if (emb.isReady() || (await emb.load())) sb = await sbert(text);
  const ids = new Set([...Object.keys(lx), ...Object.entries(sb).filter(([, r]) => r.score >= p.hybridSbertThreshold).map(([id]) => id)]);
  return [...ids].map((id) => {
    const l = lx[id]; const s = sb[id];
    const lc = l ? 1 - Math.exp(-l.score) : 0;
    const sc = s ? Math.max(0, Math.min(1, (s.score - 0.2) / 0.4)) : 0;
    return { id, label: label(id), score: round(s ? s.score : 0), lexiconHits: l ? l.score : 0, confidence: round(1 - (1 - lc) * (1 - sc)),
      evidence: [...(l ? l.evidence.map((e) => `“${e}”`) : []), ...(s && s.score >= p.hybridSbertThreshold ? [`semantic: ${s.evidence[0]}`] : [])].slice(0, 5), method: 'hybrid' };
  }).sort((a, b) => b.confidence - a.confidence);
}

const round = (x) => Math.round(x * 1000) / 1000;

module.exports = { classify, lexicon, tfidf, sbert, params, DEFAULTS, IDS };
