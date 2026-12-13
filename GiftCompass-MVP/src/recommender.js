'use strict';
/**
 * GiftCompass recommender: a constraint-first cascade (Burke, 2002), as proposed in the Phase 1
 * literature review and evaluated in Phase 2.
 *
 *   Stage 1  hard filters      budget, Q9 avoid tags, Q8 "already has", gender-marketed items,
 *                              and dislike lemmas extracted from free text by the negation parser
 *                              (+ their avoid tags). Applied identically before every method.
 *   Stage 2  scoring           one of the compared methods:
 *              rule     structured questionnaire score (the original MVP engine, src/engine.js)
 *              overlap  B2 keyword overlap on lemmas (Phase 2)
 *              tfidf    E2a TF-IDF cosine (Phase 2)
 *              bm25     E2c BM25 (Phase 2)
 *              sbert    E5 Sentence-BERT cosine (Phase 2)
 *              p1       α·SBERT + (1−α)·overlap (Phase 2 proposed cascade)
 *              hybrid   β·P1 + (1−β)·rule  (Phase 3: text semantics + structured context)
 *   Stage 3  diversity         MMR re-rank: λ·score − (1−λ)·max cosine to items already chosen
 *   Stage 4  explanation       matched questionnaire criteria, shared words, and the profile phrase
 *                              closest to the product in embedding space
 *
 * α, β and λ come from data/eval/tuned_params.json (tuned on the validation split by
 * scripts/evaluate.js); the defaults are the Phase 2 values for α and λ.
 */
const fs = require('fs');
const path = require('path');
const { prepare, scoreProduct, LABELS } = require('./engine');
const { parseProfile, parseDislikeField } = require('./nlp/negation');
const { parseArabic } = require('./nlp/arabic-negation');
const { preprocess, cleanText, sentences } = require('./nlp/preprocess');
const { overlap } = require('./nlp/lexical');
const { AVOID_MAP } = require('./nlp/taxonomy');
const emb = require('./nlp/embeddings');

const PARAMS_FILE = path.join(__dirname, '..', 'data', 'eval', 'tuned_params.json');
const DEFAULTS = { alpha: 0.75, beta: 0.5, lambda: 1.0 };
function params() {
  try { return { ...DEFAULTS, ...(JSON.parse(fs.readFileSync(PARAMS_FILE, 'utf8')).ranking || {}) }; } catch { return { ...DEFAULTS }; }
}
const METHODS = ['rule', 'overlap', 'tfidf', 'bm25', 'sbert', 'p1', 'hybrid'];
const METHOD_LABELS = { rule: 'Rule-based questionnaire score (original MVP)', overlap: 'B2 Keyword overlap', tfidf: 'E2a TF-IDF + cosine', bm25: 'E2c BM25',
  sbert: 'E5 Sentence-BERT', p1: 'P1 SBERT + overlap (Phase 2)', hybrid: 'GiftCompass hybrid (P1 + questionnaire context)' };

/** Turns the questionnaire / analyzer profile into the text the NLP methods read. */
function buildQuery(profile, raw) {
  const free0 = typeof raw.freeText === 'string' ? raw.freeText.slice(0, 1500) : '';
  // Arabic first (MSA + Gulf/Levantine/Egyptian negation), then the English parser on what remains.
  const ar = parseArabic(free0);
  const free = ar.likesText;
  const parsed = free ? parseProfile(free) : { likesText: '', likeLemmas: [], dislikeLemmas: [], segments: [] };
  const parts = [];
  if (parsed.likesText && !/^[\s؀-ۿ.,!?،؟]+$/.test(parsed.likesText)) parts.push(parsed.likesText);
  const arLiked = ar.likedIds.filter((i) => LABELS.interests[i] && !profile.interests.includes(i));
  if (arLiked.length) parts.push(`Interested in ${arLiked.map((i) => LABELS.interests[i]).join(', ')}.`);
  if (profile.interests.length) parts.push(`Interested in ${profile.interests.map((i) => LABELS.interests[i]).join(', ')}.`);
  if (profile.wishes) parts.push(`Wants ${profile.wishes}.`);
  const keywords = Array.isArray(raw.keywords) ? raw.keywords.filter((k) => typeof k === 'string').slice(0, 12).map((k) => k.slice(0, 40)) : [];
  if (keywords.length) parts.push(`${keywords.join(', ')}.`);
  if (profile.styles.length) parts.push(`Likes ${profile.styles.map((s) => LABELS.styles[s]).join(', ')} gifts.`);
  const text = parts.join(' ').trim();
  const likeLemmas = [...new Set(preprocess(text).lemmas)];
  const likeSet = new Set(likeLemmas);
  const extraDislikes = Array.isArray(raw.dislikes) ? raw.dislikes.filter((d) => typeof d === 'string').slice(0, 20) : [];
  const dislikeLemmas = [...new Set([...ar.dislikeHeads, ...parsed.dislikeLemmas, ...parseDislikeField(extraDislikes.join(', '), likeSet)])].filter((d) => !likeSet.has(d));
  // phrases used to explain semantic matches
  const phrases = [...sentences(cleanText(parsed.likesText)).slice(0, 12), ...profile.interests.map((i) => LABELS.interests[i]),
    ...(profile.wishes ? profile.wishes.split(/,\s*/) : []), ...keywords].filter((x) => x && x.length > 2).slice(0, 30);
  const arNeg = ar.cues.length ? [{ text: free0.slice(0, 120), cue: ar.cues[0], likePart: '', dislikePart: ar.dislikeHeads.join(', '), lang: 'ar' }] : [];
  return { text, likeLemmas, dislikeLemmas, phrases, negation: [...arNeg, ...parsed.segments.filter((s) => s.cue)] };
}

function dislikeExclusion(dislikeLemmas) {
  const tags = new Set();
  for (const d of dislikeLemmas) for (const [tag, words] of Object.entries(AVOID_MAP)) if (words.includes(d)) tags.add(tag);
  return (p) => {
    const hit = dislikeLemmas.find((d) => p.lemmaSet.has(d));
    if (hit) return { type: 'dislike', text: `Mentions "${hit}", which the description says they don't like` };
    const tag = (p.avoidTags || []).find((t) => tags.has(t));
    if (tag) return { type: 'dislike', text: `Falls under ${LABELS.avoid[tag]}, which the description says they don't like` };
    return null;
  };
}

function mmr(cands, simOf, lambda, k) {
  if (lambda >= 1 || cands.length <= 1) return cands.slice();
  const pool = cands.slice(0, 60); const chosen = [];
  while (pool.length && chosen.length < Math.max(k, 8)) {
    let bi = 0; let bv = -Infinity;
    pool.forEach((c, i) => {
      const red = chosen.length ? Math.max(...chosen.map((x) => simOf(c, x))) : 0;
      const v = lambda * c.score - (1 - lambda) * red;
      if (v > bv) { bv = v; bi = i; }
    });
    chosen.push(pool.splice(bi, 1)[0]);
  }
  return chosen.concat(pool, cands.slice(60));
}

/**
 * @param {Catalog} catalog
 * @param {object} input  questionnaire/analyzer profile (see engine.validateProfile) + optional freeText, keywords, dislikes
 * @param {{method?:string, k?:number, alternatives?:number, params?:object, applyDislikeFilter?:boolean}} opts
 */
async function recommendGifts(catalog, input, opts = {}) {
  const t0 = Date.now();
  const P = { ...params(), ...(opts.params || {}) };
  let method = METHODS.includes(opts.method) ? opts.method : 'hybrid';
  const k = opts.k || 4; const nAlt = opts.alternatives == null ? 4 : opts.alternatives;
  const raw = input && typeof input === 'object' ? input : {};
  const allowNoInterests = typeof raw.freeText === 'string' && raw.freeText.trim().length > 2;
  // build the query from a provisional validation so free-text dislikes join the hard filter
  const pre = prepare([], { ...raw, allowNoInterests });
  if (!pre.ok) return pre;
  const query = buildQuery(pre.profile, raw);
  const filter = opts.applyDislikeFilter === false ? null : dislikeExclusion(query.dislikeLemmas);
  const prep = prepare(catalog.products, { ...raw, allowNoInterests }, filter);
  const { profile, inBudget, excluded, allowed } = prep;

  // Sentence-BERT is needed by sbert, p1 and hybrid; without it those fall back (and say so).
  const needsSbert = ['sbert', 'p1', 'hybrid'].includes(method);
  let sbertOK = false;
  if (needsSbert || opts.forceEmbeddings) sbertOK = await catalog.ensureEmbeddings().catch(() => false);
  let fallback = null;
  if (needsSbert && !sbertOK) { fallback = `Sentence-BERT unavailable (${emb.state.error || emb.state.status}); ${method === 'sbert' ? 'BM25' : 'BM25 in place of SBERT'} was used.`; }

  const idx = new Map(catalog.products.map((p, i) => [p.id, i]));
  let qv = null;
  if (sbertOK && query.text) [qv] = await emb.embed([query.text.split(/\s+/).slice(0, 180).join(' ')]);
  const tfidf = query.likeLemmas.length ? catalog.lexical.tfidfScores(query.likeLemmas) : null;
  const bm25 = query.likeLemmas.length ? catalog.lexical.bm25Scores(query.likeLemmas) : null;
  const bmMax = bm25 ? Math.max(1e-9, ...allowed.map((p) => bm25[idx.get(p.id)].score)) : 1;

  const scored = allowed.map((p) => {
    const i = idx.get(p.id);
    const rule = scoreProduct(p, profile);
    const ov = overlap(query.likeLemmas, p.lemmaSet);
    const c = {
      rule: rule.score,
      overlap: ov.score,
      tfidf: tfidf ? tfidf[i].score : 0,
      bm25: bm25 ? bm25[i].score : 0,
      bm25norm: bm25 ? bm25[i].score / bmMax : 0,
      sbert: qv ? emb.cosine(qv, catalog.embeddings[i]) : null
    };
    const sem = c.sbert != null ? c.sbert : c.bm25norm;
    const a = method === 'p1' ? ((opts.params && opts.params.alpha != null) ? opts.params.alpha : (P.p1Alpha != null ? P.p1Alpha : P.alpha)) : P.alpha;
    c.p1 = a * sem + (1 - a) * c.overlap;
    c.hybrid = P.beta * c.p1 + (1 - P.beta) * c.rule;
    const ruleGate = rule.matched.interests.length > 0 || !!rule.matched.wish || rule.matched.styles.length > 0;
    let score;
    switch (method) {
      case 'rule': score = ruleGate ? c.rule : -1; break;
      case 'overlap': score = c.overlap > 0 ? c.overlap : -1; break;
      case 'tfidf': score = c.tfidf > 0 ? c.tfidf : -1; break;
      case 'bm25': score = c.bm25 > 0 ? c.bm25 : -1; break;
      case 'sbert': score = c.sbert != null ? c.sbert : (c.bm25 > 0 ? c.bm25norm : -1); break;
      case 'p1': score = c.p1; break;
      default: score = c.hybrid;
    }
    return { p, i, rule, ov, c, score, sharedTerms: ov.terms };
  }).filter((r) => r.score >= 0);

  scored.sort((a, b) => b.score - a.score || b.c.rule - a.c.rule || a.p.priceSAR - b.p.priceSAR || a.p.id.localeCompare(b.p.id));
  const simOf = (a, b) => (catalog.embeddings ? emb.cosine(catalog.embeddings[a.i], catalog.embeddings[b.i]) : (a.p.category === b.p.category ? 1 : 0));
  const ranked = (method === 'hybrid' || method === 'p1') ? mmr(scored, simOf, P.lambda, k + nAlt) : scored;

  // semantic explanation: which profile phrase is closest to each shown product
  const shown = ranked.slice(0, k + nAlt);
  let phraseVecs = null;
  if (sbertOK && query.phrases.length && shown.length) phraseVecs = await emb.embed(query.phrases);
  const results = shown.map((r, n) => {
    let semantic = null;
    if (phraseVecs) {
      let best = -1; let bi = 0;
      phraseVecs.forEach((v, j) => { const s = emb.cosine(v, catalog.embeddings[r.i]); if (s > best) { best = s; bi = j; } });
      semantic = { phrase: query.phrases[bi], similarity: Math.round(best * 1000) / 1000 };
    }
    const reasons = r.rule.reasons.slice();
    if (r.sharedTerms.length) reasons.splice(Math.max(0, reasons.length - 1), 0, `Shares the words ${r.sharedTerms.slice(0, 5).map((t) => `“${t}”`).join(', ')} with what you described`);
    if (semantic && semantic.similarity >= 0.3) reasons.splice(Math.max(0, reasons.length - 1), 0, `Semantically close to “${semantic.phrase}” (Sentence-BERT similarity ${semantic.similarity.toFixed(2)})`);
    return {
      rank: n + 1, group: n < k ? 'top' : 'alternative',
      product: catalog.view(r.p),
      score: Math.round(r.score * 1000) / 1000,
      components: Object.fromEntries(Object.entries(r.c).map(([key, v]) => [key, v == null ? null : Math.round(v * 1000) / 1000])),
      breakdown: r.rule.breakdown, totalWeight: r.rule.totalWeight,
      matched: r.rule.matched, summary: r.rule.summary, reasons, semantic, sharedTerms: r.sharedTerms
    };
  });

  return {
    ok: true, method, methodLabel: METHOD_LABELS[method], fallback,
    params: { alpha: P.alpha, beta: P.beta, lambda: P.lambda },
    encoder: { status: emb.state.status, model: emb.state.model },
    profile,
    query: { text: query.text, likeLemmas: query.likeLemmas.slice(0, 40), dislikeLemmas: query.dislikeLemmas, negation: query.negation },
    results,
    rankedIds: ranked.map((r) => r.p.id),
    excluded,
    stats: {
      catalogueSize: catalog.products.length, withinBudget: inBudget.length,
      excludedAvoid: excluded.filter((e) => e.reason === 'avoid').length,
      excludedOwned: excluded.filter((e) => e.reason === 'owned').length,
      excludedDislike: excluded.filter((e) => e.reason === 'dislike').length,
      excludedGender: excluded.filter((e) => e.reason === 'gender').length,
      suitable: scored.length, ms: Date.now() - t0
    }
  };
}

module.exports = { recommendGifts, buildQuery, dislikeExclusion, params, METHODS, METHOD_LABELS, DEFAULTS };
