'use strict';
/**
 * GiftCompass Phase 3 experiments. Run:  npm run evaluate   (or POST /api/evaluation/run)
 *
 *   E1  Interest extraction   lexicon vs TF-IDF vs Sentence-BERT zero-shot vs hybrid, on 115 texts
 *                             (thresholds tuned on the validation split, reported on the test split)
 *   E2  Dislike extraction    Phase 2 negation parser (Node port) vs a naive "word after the cue"
 *                             baseline, on the 45 Phase 2 profiles with gold dislikes
 *   E3  Ranking               8 methods on the 40-profile benchmark under identical hard filters;
 *                             α, β, λ tuned on validation; P/R/F1/NDCG/HR@4, MRR@10, coverage, ILD,
 *                             constraint violations, latency; bootstrap CIs; Wilcoxon + Holm
 *   E4  Ablation              the final hybrid with one component removed at a time
 *   E5  Encoder check         Phase 2 Sentence-BERT probes recomputed with the Node encoder
 *
 * Outputs: docs/results/latest.json, docs/results/RESULTS.md, data/eval/tuned_params.json
 * Every number is computed here from the data files; nothing is typed in by hand.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'results');
const PARAMS_FILE = path.join(ROOT, 'data', 'eval', 'tuned_params.json');
const K = 4;

/* ---------------- small statistics helpers ---------------- */
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const r3 = (x) => (x == null || Number.isNaN(x) ? null : Math.round(x * 1000) / 1000);
function bootstrapCI(values, iters = 1000, seed = 7) {
  const rand = rng(seed); const n = values.length; const ms = [];
  for (let i = 0; i < iters; i++) { let s = 0; for (let j = 0; j < n; j++) s += values[Math.floor(rand() * n)]; ms.push(s / n); }
  ms.sort((a, b) => a - b);
  return [ms[Math.floor(0.025 * iters)], ms[Math.floor(0.975 * iters) - 1]];
}
function normalCdf(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
/** Two-sided Wilcoxon signed-rank test (normal approximation with tie correction; zero differences dropped). */
function wilcoxon(a, b) {
  const d = a.map((x, i) => x - b[i]).filter((x) => Math.abs(x) > 1e-12);
  const n = d.length; if (n === 0) return { n: 0, W: 0, p: 1 };
  const abs = d.map((x, i) => ({ v: Math.abs(x), s: Math.sign(x), i })).sort((x, y) => x.v - y.v);
  const ranks = new Array(n); let tie = 0;
  for (let i = 0; i < n;) { let j = i; while (j + 1 < n && Math.abs(abs[j + 1].v - abs[i].v) < 1e-12) j++; const r = (i + j) / 2 + 1; for (let k = i; k <= j; k++) ranks[k] = r; const t = j - i + 1; tie += t * t * t - t; i = j + 1; }
  let wPlus = 0; abs.forEach((x, k) => { if (x.s > 0) wPlus += ranks[k]; });
  const mu = n * (n + 1) / 4; const sigma = Math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - tie / 48);
  const z = sigma > 0 ? (wPlus - mu - Math.sign(wPlus - mu) * 0.5) / sigma : 0;
  return { n, W: wPlus, z: r3(z), p: Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))) };
}
function holm(ps) {
  const idx = ps.map((p, i) => [p, i]).sort((x, y) => x[0] - y[0]); const out = new Array(ps.length); let prev = 0;
  idx.forEach(([p, i], k) => { const adj = Math.min(1, Math.max(prev, (ps.length - k) * p)); out[i] = adj; prev = adj; });
  return out;
}

/* ---------------- E1 interest extraction ---------------- */
function prf(goldSets, predSets, labels) {
  let tp = 0; let fp = 0; let fn = 0; let exact = 0;
  const per = Object.fromEntries(labels.map((l) => [l, { tp: 0, fp: 0, fn: 0 }]));
  goldSets.forEach((g, i) => {
    const p = predSets[i];
    for (const x of p) { if (g.has(x)) { tp++; per[x].tp++; } else { fp++; if (per[x]) per[x].fp++; } }
    for (const x of g) if (!p.has(x)) { fn++; per[x].fn++; }
    if (g.size === p.size && [...g].every((x) => p.has(x))) exact++;
  });
  const P = tp + fp ? tp / (tp + fp) : 0; const R = tp + fn ? tp / (tp + fn) : 0; const F = P + R ? 2 * P * R / (P + R) : 0;
  const f1s = labels.filter((l) => per[l].tp + per[l].fn > 0).map((l) => { const x = per[l]; const p = x.tp + x.fp ? x.tp / (x.tp + x.fp) : 0; const r = x.tp / (x.tp + x.fn); return p + r ? 2 * p * r / (p + r) : 0; });
  return { precision: r3(P), recall: r3(R), f1: r3(F), macroF1: r3(mean(f1s)), exactMatch: r3(exact / goldSets.length), tp, fp, fn, perLabel: per };
}

async function experimentInterests(log) {
  const { classify, sbert: sbertScores, tfidf: tfidfScores, lexicon, IDS } = require('../src/nlp/interests');
  const { parseProfile } = require('../src/nlp/negation');
  const { cleanText } = require('../src/nlp/preprocess');
  const emb = require('../src/nlp/embeddings');
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'eval', 'interest_testset.json'), 'utf8')).items;
  const likes = (t) => t.split(/\n+/).map((s) => parseProfile(cleanText(s)).likesText).filter(Boolean).join('\n');
  const sbertOK = !!(await emb.load());
  // cache raw scores once per text
  const rows = [];
  for (const it of data) {
    const lt = likes(it.text);
    const t0 = Date.now(); const lx = lexicon(lt); const tLex = Date.now() - t0;
    const t1 = Date.now(); const tf = tfidfScores(lt); const tTf = Date.now() - t1;
    let sb = null; let tSb = null;
    if (sbertOK) { const t2 = Date.now(); sb = await sbertScores(lt); tSb = Date.now() - t2; }
    const lxRaw = lexicon(it.text);
    let sbRaw = null; if (sbertOK) sbRaw = await sbertScores(it.text);
    rows.push({ it, gold: new Set(it.gold), lx, tf, sb, lxRaw, sbRaw, ms: { lexicon: tLex, tfidf: tTf, sbert: tSb } });
  }
  const pred = {
    lexicon: (r) => new Set(Object.keys(r.lx)),
    tfidf: (r, th) => new Set(Object.entries(r.tf).filter(([, v]) => v.score >= th).map(([k]) => k)),
    sbert: (r, th) => new Set(Object.entries(r.sb || {}).filter(([, v]) => v.score >= th).map(([k]) => k)),
    hybrid: (r, th) => new Set([...Object.keys(r.lx), ...Object.entries(r.sb || {}).filter(([, v]) => v.score >= th).map(([k]) => k)]),
    hybridNoNegation: (r, th) => new Set([...Object.keys(r.lxRaw), ...Object.entries(r.sbRaw || {}).filter(([, v]) => v.score >= th).map(([k]) => k)])
  };
  const val = rows.filter((r) => r.it.split === 'validation'); const test = rows.filter((r) => r.it.split === 'test');
  const tune = (fn, grid) => { let best = null; for (const th of grid) { const m = prf(val.map((r) => r.gold), val.map((r) => fn(r, th)), IDS); if (!best || m.f1 > best.f1) best = { th, f1: m.f1 }; } return best; };
  const grid = (a, b, s) => { const g = []; for (let x = a; x <= b + 1e-9; x += s) g.push(Math.round(x * 1000) / 1000); return g; };
  const tTf = tune(pred.tfidf, grid(0.02, 0.6, 0.02));
  const tSb = sbertOK ? tune(pred.sbert, grid(0.2, 0.7, 0.01)) : null;
  const tHy = sbertOK ? tune(pred.hybrid, grid(0.3, 0.8, 0.01)) : null;
  log(`E1 tuned thresholds: tfidf ${tTf.th}, sbert ${tSb && tSb.th}, hybrid ${tHy && tHy.th}`);
  const methods = [
    ['lexicon', 'Lexicon (seed terms, EN + AR)', (r) => pred.lexicon(r), null, 'lexicon'],
    ['tfidf', 'TF-IDF cosine to category documents', (r) => pred.tfidf(r, tTf.th), tTf.th, 'tfidf'],
    ...(sbertOK ? [['sbert', 'Sentence-BERT zero-shot (prototype cosine)', (r) => pred.sbert(r, tSb.th), tSb.th, 'sbert'],
      ['hybrid', 'Hybrid: lexicon ∪ Sentence-BERT (selected)', (r) => pred.hybrid(r, tHy.th), tHy.th, null],
      ['hybridNoNegation', 'Hybrid without negation handling (ablation)', (r) => pred.hybridNoNegation(r, tHy.th), tHy.th, null]] : [])
  ];
  const results = methods.map(([id, label, fn, th, msKey]) => {
    const m = prf(test.map((r) => r.gold), test.map((r) => fn(r)), IDS);
    const bySource = {};
    for (const src of [...new Set(test.map((r) => r.it.source))]) { const sub = test.filter((r) => r.it.source === src); bySource[src] = prf(sub.map((r) => r.gold), sub.map((r) => fn(r)), IDS).f1; }
    const ms = msKey ? mean(test.map((r) => r.ms[msKey])) : (id.startsWith('hybrid') ? mean(test.map((r) => r.ms.lexicon + (r.ms.sbert || 0))) : null);
    const { perLabel, ...rest } = m;
    return { id, label, threshold: th, ...rest, f1BySource: Object.fromEntries(Object.entries(bySource).map(([k, v]) => [k, v])), msPerText: r3(ms), perLabel };
  });
  // a few example predictions of the selected method
  const sel = sbertOK ? methods.find((m) => m[0] === 'hybrid')[2] : methods[0][2];
  const errors = test.map((r) => ({ id: r.it.id, gold: [...r.gold], pred: [...sel(r)] })).filter((e) => e.gold.sort().join() !== e.pred.sort().join()).slice(0, 15);
  return { setup: { texts: data.length, validation: val.length, test: test.length, labels: IDS.length, sources: [...new Set(data.map((d) => d.source))] }, thresholds: { tfidfThreshold: tTf.th, sbertThreshold: tSb && tSb.th, hybridSbertThreshold: tHy && tHy.th }, results, errors };
}

/* ---------------- E2 dislike extraction ---------------- */
function parseCSV(text) {
  const rows = []; const lines = text.trim().split(/\r?\n/); const head = splitLine(lines[0]);
  for (const l of lines.slice(1)) { const c = splitLine(l); rows.push(Object.fromEntries(head.map((h, i) => [h, c[i]]))); }
  return rows;
  function splitLine(line) { const out = []; let cur = ''; let q = false; for (let i = 0; i < line.length; i++) { const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out; }
}
function experimentDislikes() {
  const { parseProfile, naiveDislikes } = require('../src/nlp/negation');
  const rows = parseCSV(fs.readFileSync(path.join(ROOT, 'data', 'eval', 'phase2_profiles.csv'), 'utf8'));
  const score = (fn) => { let tp = 0; let fp = 0; let fn_ = 0; let exact = 0;
    for (const r of rows) { const gold = new Set(JSON.parse(r.gold_dislikes.replace(/'/g, '"'))); const pred = new Set(fn(r.text));
      for (const x of pred) gold.has(x) ? tp++ : fp++; for (const x of gold) if (!pred.has(x)) fn_++; if (gold.size === pred.size && [...gold].every((x) => pred.has(x))) exact++; }
    const P = tp + fp ? tp / (tp + fp) : 1; const R = tp + fn_ ? tp / (tp + fn_) : 1;
    return { precision: r3(P), recall: r3(R), f1: r3(P + R ? 2 * P * R / (P + R) : 0), exactProfiles: exact, tp, fp, fn: fn_ }; };
  return { setup: { profiles: rows.length, profilesWithDislikes: rows.filter((r) => r.gold_dislikes !== '[]').length, goldTerms: rows.reduce((s, r) => s + JSON.parse(r.gold_dislikes.replace(/'/g, '"')).length, 0) },
    results: [{ id: 'phase2_parser', label: 'Phase 2 negation parser (Node port)', ...score((t) => parseProfile(t).dislikeLemmas) },
      { id: 'naive', label: 'Naive baseline: first word after a negation cue', ...score((t) => naiveDislikes(t)) }] };
}

/* ---------------- E3/E4 ranking ---------------- */
async function experimentRanking(catalog, log) {
  const { recommendGifts, buildQuery, dislikeExclusion, METHOD_LABELS } = require('../src/recommender');
  const { prepare, validateProfile } = require('../src/engine');
  const emb = require('../src/nlp/embeddings');
  await catalog.ensureEmbeddings();
  const bench = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'eval', 'ranking_benchmark.json'), 'utf8')).profiles;
  const idx = new Map(catalog.products.map((p, i) => [p.id, i]));

  // Ground truth per profile: graded items that survive every hard constraint (budget, Q8/Q9, gender, text dislikes).
  const cases = bench.map((b) => {
    const input = { ...b.profile, freeText: b.freeText };
    const v = validateProfile({ ...input, allowNoInterests: true });
    const q = buildQuery(v.profile, input);
    const prep = prepare(catalog.products, input, dislikeExclusion(q.dislikeLemmas));
    const allowed = new Set(prep.allowed.map((p) => p.id));
    const rel = Object.fromEntries(Object.entries(b.relevance).filter(([id]) => allowed.has(id)));
    return { ...b, input, allowed, rel, violates: (id) => !allowed.has(id) };
  });
  const usable = cases.filter((c) => Object.keys(c.rel).length > 0);
  const dropped = cases.filter((c) => !Object.keys(c.rel).length).map((c) => c.id);

  const metricsFor = (c, ranked) => {
    const top = ranked.slice(0, K); const relIds = Object.keys(c.rel); const T = relIds.length;
    const hits = top.filter((id) => c.rel[id] > 0).length;
    const P = hits / K; const R = T ? hits / T : 0; const F = P + R ? 2 * P * R / (P + R) : 0;
    const dcg = top.reduce((s, id, i) => s + ((2 ** (c.rel[id] || 0)) - 1) / Math.log2(i + 2), 0);
    const ideal = Object.values(c.rel).sort((a, b) => b - a).slice(0, K).reduce((s, g, i) => s + ((2 ** g) - 1) / Math.log2(i + 2), 0);
    const first = ranked.slice(0, 10).findIndex((id) => c.rel[id] > 0);
    let ild = null;
    if (top.length > 1) { let s = 0; let n = 0; for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) { s += 1 - emb.cosine(catalog.embeddings[idx.get(top[i])], catalog.embeddings[idx.get(top[j])]); n++; } ild = s / n; }
    return { P, R, F, NDCG: ideal ? dcg / ideal : 0, HR: hits > 0 ? 1 : 0, MRR: first >= 0 ? 1 / (first + 1) : 0, ILD: ild, viol: top.filter((id) => c.violates(id)).length / Math.max(1, top.length), n: top.length, top };
  };
  async function runMethod(method, set, opts = {}) {
    const per = [];
    for (const c of set) {
      const input = opts.noFreeText ? { ...c.input, freeText: '' } : c.input;
      let ranked; let ms;
      if (method === 'random') {
        const t0 = Date.now(); const ids = [...c.allowed]; const rr = []; // mean over 20 seeded shuffles
        for (let s = 0; s < 20; s++) { const rand = rng(1000 + s); const a = ids.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } rr.push(metricsFor(c, a)); }
        ms = (Date.now() - t0) / 20;
        const avg = {}; for (const k of ['P', 'R', 'F', 'NDCG', 'HR', 'MRR', 'ILD', 'viol']) avg[k] = mean(rr.map((x) => x[k]));
        per.push({ id: c.id, ...avg, top: rr[0].top, ms }); continue;
      }
      const t0 = Date.now();
      const out = await recommendGifts(catalog, input, { method, k: K, alternatives: 6, params: opts.params, applyDislikeFilter: opts.applyDislikeFilter });
      ms = Date.now() - t0;
      if (!out.ok) throw new Error(`${method} failed on ${c.id}: ${out.errors}`);
      ranked = out.rankedIds;
      per.push({ id: c.id, ...metricsFor(c, ranked), ms });
    }
    return per;
  }
  const summarise = (per) => ({ P: r3(mean(per.map((x) => x.P))), R: r3(mean(per.map((x) => x.R))), F1: r3(mean(per.map((x) => x.F))), NDCG: r3(mean(per.map((x) => x.NDCG))),
    HR: r3(mean(per.map((x) => x.HR))), MRR: r3(mean(per.map((x) => x.MRR))), ILD: r3(mean(per.map((x) => x.ILD).filter((x) => x != null))),
    violation: r3(mean(per.map((x) => x.viol))), coverage: r3(new Set(per.flatMap((x) => x.top)).size / catalog.products.length), msPerQuery: r3(mean(per.map((x) => x.ms))) });

  const val = usable.filter((c) => c.split === 'validation'); const test = usable.filter((c) => c.split === 'test');
  // ---- tuning on validation ----
  const grid5 = [0, 0.25, 0.5, 0.75, 1];
  let bestA = null;
  for (const alpha of grid5) { const s = summarise(await runMethod('p1', val, { params: { alpha, lambda: 1 } })); if (!bestA || s.NDCG > bestA.ndcg + 1e-9) bestA = { alpha, ndcg: s.NDCG }; }
  let bestH = null;
  for (const alpha of grid5) for (const beta of grid5) {
    const s = summarise(await runMethod('hybrid', val, { params: { alpha, beta, lambda: 1 } }));
    if (!bestH || s.NDCG > bestH.ndcg + 1e-9) bestH = { alpha, beta, ndcg: s.NDCG };
  }
  let bestL = { lambda: 1, ndcg: bestH.ndcg };
  for (const lambda of [0.9, 0.8, 0.7, 0.6]) { const s = summarise(await runMethod('hybrid', val, { params: { alpha: bestH.alpha, beta: bestH.beta, lambda } })); if (s.NDCG > bestL.ndcg + 1e-9) bestL = { lambda, ndcg: s.NDCG }; }
  const tuned = { p1Alpha: bestA.alpha, alpha: bestH.alpha, beta: bestH.beta, lambda: bestL.lambda };
  log(`E3 tuned on ${val.length} validation profiles: P1 α=${tuned.p1Alpha}; hybrid α=${tuned.alpha}, β=${tuned.beta}, λ=${tuned.lambda}`);

  // ---- main comparison on test ----
  const methodDefs = [
    ['random', 'B0 Random (in-budget, mean of 20 seeds)', {}],
    ['rule', METHOD_LABELS.rule, {}],
    ['overlap', METHOD_LABELS.overlap, {}],
    ['tfidf', METHOD_LABELS.tfidf, {}],
    ['bm25', METHOD_LABELS.bm25, {}],
    ['sbert', METHOD_LABELS.sbert, {}],
    ['p1', `${METHOD_LABELS.p1}, α=${tuned.p1Alpha}`, { params: { alpha: tuned.p1Alpha, lambda: 1 } }],
    ['hybrid', `${METHOD_LABELS.hybrid}, α=${tuned.alpha}, β=${tuned.beta}, λ=${tuned.lambda}`, { params: tuned }]
  ];
  const perMethod = {}; const main = [];
  for (const [id, label, opts] of methodDefs) {
    emb.clearCache();   // fair latency: no method reuses query embeddings computed by another
    const per = await runMethod(id, test, opts); perMethod[id] = per;
    const s = summarise(per); const ci = bootstrapCI(per.map((x) => x.NDCG));
    main.push({ id, label, ...s, NDCG_CI: [r3(ci[0]), r3(ci[1])] });
  }
  const others = main.filter((m) => m.id !== 'hybrid');
  const raw = others.map((m) => wilcoxon(perMethod.hybrid.map((x) => x.NDCG), perMethod[m.id].map((x) => x.NDCG)));
  const adj = holm(raw.map((w) => w.p));
  const SHORT = { random: 'B0 Random', rule: 'Rule-based (original MVP)', overlap: 'B2 Keyword overlap', tfidf: 'E2a TF-IDF', bm25: 'E2c BM25', sbert: 'E5 Sentence-BERT', p1: 'P1 (Phase 2)' };
  const significance = others.map((m, i) => ({ comparison: `Hybrid vs ${SHORT[m.id]}`, meanDiffNDCG: r3(mean(perMethod.hybrid.map((x, j) => x.NDCG - perMethod[m.id][j].NDCG))), n: raw[i].n, pRaw: r3(raw[i].p), pHolm: r3(adj[i]), significant: adj[i] < 0.05 }));

  // ---- ablation on test ----
  const abl = [
    ['full', 'Hybrid (full)', { params: tuned }],
    ['no_free_text', '− free-text description (questionnaire answers only)', { params: tuned, noFreeText: true }],
    ['no_rule', '− questionnaire context (β = 1, P1 only)', { params: { ...tuned, beta: 1 } }],
    ['no_text', '− text matching (β = 0, rule score only, no relevance gate)', { params: { ...tuned, beta: 0 } }],
    ['no_sbert', '− Sentence-BERT (α = 0, keyword overlap as text score)', { params: { ...tuned, alpha: 0 } }],
    ['no_dislike_filter', '− free-text dislike filter', { params: tuned, applyDislikeFilter: false }],
    ['mmr_07', 'with diversity re-rank λ = 0.7', { params: { ...tuned, lambda: 0.7 } }]
  ];
  const ablation = [];
  for (const [id, label, opts] of abl) { const s = summarise(await runMethod('hybrid', test, opts)); ablation.push({ id, label, NDCG: s.NDCG, HR: s.HR, P: s.P, ILD: s.ILD, coverage: s.coverage, violation: s.violation }); }

  // per-profile table for the selected method
  const perProfile = perMethod.hybrid.map((x) => ({ id: x.id, NDCG: r3(x.NDCG), P: r3(x.P), HR: x.HR, top: x.top, relevant: Object.keys(usable.find((c) => c.id === x.id).rel).length }));
  return {
    setup: { profiles: bench.length, usable: usable.length, droppedNoRelevantInBudget: dropped, validation: val.length, test: test.length, K, catalogue: catalog.products.length,
      relevantPerProfile: r3(mean(usable.map((c) => Object.keys(c.rel).length))), candidatesPerProfile: r3(mean(usable.map((c) => c.allowed.size))), input: 'questionnaire answers + giver free-text description' },
    tuning: { grid: { alpha: grid5, beta: grid5, lambda: [1, 0.9, 0.8, 0.7, 0.6] }, selected: tuned, validationNDCG: r3(bestL.ndcg) },
    main, significance, ablation, perProfile
  };
}

/* ---------------- E5 encoder check ---------------- */
async function experimentEncoder() {
  const emb = require('../src/nlp/embeddings');
  if (!(await emb.load())) return { available: false, error: emb.state.error };
  const sim = async (a, b) => { const [x, y] = await emb.embed([a, b]); return emb.cosine(x, y); };
  const REL = [['tea lover', 'matcha whisk set'], ['gamer', 'wireless controller'], ['bookworm', 'fantasy novel'], ['coffee addict', 'espresso beans'], ['musician', 'guitar strings'], ['loves the outdoors', 'hiking backpack'], ['artist', 'watercolor paint set'], ['baker', 'silicone cake mold'], ['runner', 'jogging shoes'], ['sweet tooth', 'milk chocolate truffles']];
  const UN = [['tea lover', 'guitar strings'], ['gamer', 'silicone cake mold'], ['bookworm', 'espresso beans'], ['artist', 'wireless controller'], ['baker', 'hiking backpack'], ['musician', 'matcha whisk set']];
  const NEG = [['loves perfume', 'no perfume', 'luxury eau de parfum perfume spray', 0.586, 0.555], ['likes coffee', 'is not into coffee', 'dark roast whole bean coffee', 0.521, 0.520], ['wants electric guitar gear', "doesn't want anything electric", 'electric guitar effects pedal', 0.562, 0.287], ['loves romance novels', "doesn't like romance", 'historical romance novel paperback', 0.684, 0.405]];
  let rel = 0; for (const [a, b] of REL) rel += await sim(a, b); rel /= REL.length;
  let un = 0; for (const [a, b] of UN) un += await sim(a, b); un /= UN.length;
  const neg = []; let worst = Math.max(Math.abs(rel - 0.315), Math.abs(un - 0.034));
  for (const [p, n, item, a, b] of NEG) { const sp = await sim(p, item); const sn = await sim(n, item); worst = Math.max(worst, Math.abs(sp - a), Math.abs(sn - b)); neg.push({ positive: p, negated: n, product: item, node: [r3(sp), r3(sn)], phase2: [a, b] }); }
  return { available: true, model: emb.state.model, source: emb.state.source, synonym: { related: r3(rel), unrelated: r3(un), phase2: [0.315, 0.034] }, negation: neg, maxAbsDiff: Math.round(worst * 10000) / 10000, matchesPhase2: worst <= 0.002 };
}

/* ---------------- report ---------------- */
function table(rows, cols) {
  const head = `| ${cols.map((c) => c[0]).join(' | ')} |\n|${cols.map(() => '---').join('|')}|\n`;
  return head + rows.map((r) => `| ${cols.map((c) => { const v = typeof c[1] === 'function' ? c[1](r) : r[c[1]]; return v == null ? '–' : v; }).join(' | ')} |`).join('\n');
}
function markdown(R) {
  const e1 = R.interests; const e2 = R.dislikes; const e3 = R.ranking; const e5 = R.encoder;
  return `# GiftCompass Phase 3 – Experimental results

Generated by \`scripts/evaluate.js\` on ${R.generatedAt} (Node ${R.environment.node}, ${R.environment.platform}). Every number below is computed by that script from the files in \`data/\`; nothing is typed by hand. Re-run with \`npm run evaluate\` or the **Re-run experiments** button on the Evaluation page.

**Read first.** The test inputs (recipient descriptions and captions) were written by the project team, and the relevance and interest labels are team annotations made with AI assistance. They are not judgements by real gift recipients. The catalogue has ${R.catalogue.total} products (${R.catalogue.retailer} real retailer listings, ${R.catalogue.illustrative} illustrative ideas), so the results describe this prototype, not a production system.

## E5 Encoder check (Sentence-BERT in Node vs Phase 2)
${e5.available ? `Model \`${e5.model}\` loaded from ${e5.source}. Synonym probe: related ${e5.synonym.related} (Phase 2: 0.315), unrelated ${e5.synonym.unrelated} (Phase 2: 0.034). Largest difference from the Phase 2 probe values over all ${2 + e5.negation.length * 2} numbers: **${e5.maxAbsDiff}** → ${e5.matchesPhase2 ? '**matches Phase 2** (≤ 0.002)' : 'does NOT match Phase 2'}.

${table(e5.negation, [['Positive query', 'positive'], ['Negated query', 'negated'], ['Product', 'product'], ['Node (pos / neg)', (r) => r.node.join(' / ')], ['Phase 2 (pos / neg)', (r) => r.phase2.join(' / ')]])}

The negated queries remain close to the product (e.g. “no perfume” vs a perfume), which is why dislikes are handled by the negation parser and a hard filter, not by the embedding.` : `Encoder unavailable: ${e5.error}`}

## E1 Interest extraction (TikTok Analyzer)
Setup: ${e1.setup.texts} texts (${e1.setup.validation} validation, ${e1.setup.test} test), ${e1.setup.labels} interest categories, multi-label. Sources: ${e1.setup.sources.join('; ')}. Thresholds tuned on validation (F1): TF-IDF ${e1.thresholds.tfidfThreshold}, SBERT ${e1.thresholds.sbertThreshold}, hybrid ${e1.thresholds.hybridSbertThreshold}. Metrics on the test split (micro-averaged unless stated).

${table(e1.results, [['Method', 'label'], ['Precision', 'precision'], ['Recall', 'recall'], ['F1', 'f1'], ['Macro-F1', 'macroF1'], ['Exact match', 'exactMatch'], ['ms / text', 'msPerText']])}

F1 by text source:

${table(e1.results, [['Method', 'label'], ...Object.keys(e1.results[0].f1BySource).map((s) => [s, (r) => r.f1BySource[s]])])}

## E2 Dislike extraction (negation handling)
${e2.setup.profiles} Phase 2 profiles, ${e2.setup.profilesWithDislikes} with stated dislikes (${e2.setup.goldTerms} gold terms).

${table(e2.results, [['Method', 'label'], ['Precision', 'precision'], ['Recall', 'recall'], ['F1', 'f1'], ['Profiles exactly right', (r) => `${r.exactProfiles}/${e2.setup.profiles}`]])}

The Node port reproduces the Phase 2 parser's output. Phase 2 wrote and tuned this parser on the same profiles, so this is a consistency check, not an estimate of accuracy on new text.

## E3 Ranking comparison
Setup: ${e3.setup.usable} of ${e3.setup.profiles} benchmark profiles have at least one relevant product that passes their hard constraints${e3.setup.droppedNoRelevantInBudget.length ? ` (dropped: ${e3.setup.droppedNoRelevantInBudget.join(', ')})` : ''}; ${e3.setup.validation} validation, ${e3.setup.test} test. Input: ${e3.setup.input}. On average ${e3.setup.candidatesPerProfile} candidates and ${e3.setup.relevantPerProfile} relevant products per profile. K = ${e3.setup.K}. The same hard filters are applied before every method. Tuned on validation: P1 α = ${e3.tuning.selected.p1Alpha}; hybrid α = ${e3.tuning.selected.alpha}, β = ${e3.tuning.selected.beta}, λ = ${e3.tuning.selected.lambda} (validation NDCG@4 ${e3.tuning.validationNDCG}).

${table(e3.main, [['Method', 'label'], ['P@4', 'P'], ['R@4', 'R'], ['F1@4', 'F1'], ['NDCG@4', 'NDCG'], ['95% CI', (r) => r.NDCG_CI.join('–')], ['HR@4', 'HR'], ['MRR@10', 'MRR'], ['Coverage', 'coverage'], ['ILD@4', 'ILD'], ['Violations', 'violation'], ['ms/query', 'msPerQuery']])}

Paired Wilcoxon signed-rank tests on per-profile NDCG@4 (Holm-corrected):

${table(e3.significance, [['Comparison', 'comparison'], ['Mean diff', 'meanDiffNDCG'], ['n (non-zero)', 'n'], ['p', (r) => (r.pRaw < 0.001 ? '<0.001' : r.pRaw)], ['p (Holm)', (r) => (r.pHolm < 0.001 ? '<0.001' : r.pHolm)], ['Significant at 0.05', (r) => (r.significant ? 'yes' : 'no')]])}

## E4 Ablation of the selected hybrid (test split)
${table(e3.ablation, [['Variant', 'label'], ['NDCG@4', 'NDCG'], ['HR@4', 'HR'], ['P@4', 'P'], ['ILD@4', 'ILD'], ['Coverage', 'coverage'], ['Violations', 'violation']])}

“Violations” is the share of top-4 items that break a hard constraint (budget, avoid list, “already has”, gender, or a dislike stated in the description).
`;
}

async function runAll({ catalog, write = true, log = () => {} } = {}) {
  const { Catalog, RESEARCH_CATALOG_PATH } = require('../src/catalog');
  // Experiments always run on the frozen Phase 3 research catalogue (the benchmark labels refer to it).
  const cat = (catalog && catalog.file === RESEARCH_CATALOG_PATH) ? catalog : new Catalog(RESEARCH_CATALOG_PATH);
  const t0 = Date.now();
  const encoder = await experimentEncoder(); log('E5 done');
  const interests = await experimentInterests(log); log('E1 done');
  const dislikes = experimentDislikes(); log('E2 done');
  const ranking = await experimentRanking(cat, log); log('E3/E4 done');
  const st = cat.stats();
  const R = { generatedAt: new Date().toISOString(), runtimeSeconds: Math.round((Date.now() - t0) / 100) / 10,
    environment: { node: process.version, platform: `${os.platform()} ${os.arch()}` }, catalogue: { total: st.total, retailer: st.retailer, illustrative: st.illustrative },
    encoder, interests, dislikes, ranking };
  if (write) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, 'latest.json'), JSON.stringify(R, null, 1));
    fs.writeFileSync(path.join(OUT_DIR, 'RESULTS.md'), markdown(R));
    fs.writeFileSync(PARAMS_FILE, JSON.stringify({ _about: `Tuned on the validation splits by scripts/evaluate.js on ${R.generatedAt}.`, interests: interests.thresholds.sbertThreshold ? interests.thresholds : { tfidfThreshold: interests.thresholds.tfidfThreshold },
      ranking: { alpha: ranking.tuning.selected.alpha, beta: ranking.tuning.selected.beta, lambda: ranking.tuning.selected.lambda, p1Alpha: ranking.tuning.selected.p1Alpha } }, null, 1));
  }
  return R;
}

if (require.main === module) {
  runAll({ log: (m) => console.log(m) }).then((R) => {
    console.log(`Done in ${R.runtimeSeconds}s. Wrote docs/results/latest.json, docs/results/RESULTS.md, data/eval/tuned_params.json`);
    for (const m of R.ranking.main) console.log(`${m.label.padEnd(70)} NDCG@4 ${m.NDCG}  HR@4 ${m.HR}  P@4 ${m.P}`);
    for (const m of R.interests.results) console.log(`${m.label.padEnd(50)} F1 ${m.f1}  P ${m.precision}  R ${m.recall}`);
  }).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { runAll, parseCSV, encoderOnly: experimentEncoder, wilcoxon, holm, bootstrapCI };
