'use strict';
/**
 * Sentence-BERT encoder (E5 in Phase 2): all-MiniLM-L6-v2, 384-dimensional, mean pooling + L2
 * normalisation, run locally with Transformers.js (ONNX Runtime). No API key is needed.
 *
 * Loading order
 *   1. GC_EMBEDDINGS=off       -> encoder disabled (the app falls back to lexical methods and says so)
 *   2. models/Xenova/all-MiniLM-L6-v2 (or GC_MODEL_DIR) present -> loaded from disk, offline
 *   3. otherwise               -> downloaded once from the Hugging Face Hub (Xenova/all-MiniLM-L6-v2,
 *                                 about 90 MB) and cached in models/ for later offline starts
 *
 * The encoder is checked against Phase 2: scripts/check-encoder.js recomputes the Phase 2 synonym
 * and negation probes and must match the Phase 2 report to within 0.002.
 */
const path = require('path');
const fs = require('fs');

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const MODEL_DIR = process.env.GC_MODEL_DIR || path.join(__dirname, '..', '..', 'models');

const state = { status: 'not_loaded', error: null, source: null, model: 'sentence-transformers/all-MiniLM-L6-v2', dims: 384, loadMs: null };
let extractor = null;
let loading = null;
const cache = new Map();

function localModelPresent() {
  return fs.existsSync(path.join(MODEL_DIR, MODEL_ID, 'onnx', 'model.onnx')) && fs.existsSync(path.join(MODEL_DIR, MODEL_ID, 'tokenizer.json'));
}

async function load() {
  if (extractor) return extractor;
  if (process.env.GC_EMBEDDINGS === 'off') { state.status = 'disabled'; state.error = 'Disabled with GC_EMBEDDINGS=off'; return null; }
  if (loading) return loading;
  loading = (async () => {
    const t0 = Date.now();
    state.status = 'loading';
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.localModelPath = MODEL_DIR;
      env.cacheDir = MODEL_DIR;
      const local = localModelPresent();
      env.allowLocalModels = true;
      env.allowRemoteModels = !local && process.env.GC_OFFLINE !== '1';
      extractor = await pipeline('feature-extraction', MODEL_ID, { dtype: 'fp32' });
      state.status = 'ready';
      state.source = local ? `local files (${path.relative(process.cwd(), path.join(MODEL_DIR, MODEL_ID)) || MODEL_DIR})` : 'downloaded from the Hugging Face Hub';
      state.loadMs = Date.now() - t0;
      return extractor;
    } catch (e) {
      state.status = 'unavailable';
      state.error = String(e && e.message ? e.message : e).split('\n')[0].slice(0, 300);
      extractor = null;
      return null;
    } finally { loading = null; }
  })();
  return loading;
}

function isReady() { return state.status === 'ready' && !!extractor; }

/** Embed a list of strings; returns Float32Array[] (unit length). Uses an in-memory cache. */
async function embed(texts) {
  const ex = await load();
  if (!ex) throw new Error(`Sentence encoder unavailable: ${state.error || state.status}`);
  const out = new Array(texts.length);
  const todo = []; const idx = [];
  texts.forEach((t, i) => { const k = String(t); if (cache.has(k)) out[i] = cache.get(k); else { todo.push(k); idx.push(i); } });
  const BATCH = 16;
  for (let s = 0; s < todo.length; s += BATCH) {
    const chunk = todo.slice(s, s + BATCH);
    const res = await ex(chunk, { pooling: 'mean', normalize: true });
    const dims = res.dims[res.dims.length - 1];
    for (let j = 0; j < chunk.length; j++) {
      const v = Float32Array.from(res.data.subarray(j * dims, (j + 1) * dims));
      cache.set(chunk[j], v); out[idx[s + j]] = v;
    }
  }
  if (cache.size > 20000) cache.clear();
  return out;
}

function cosine(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

function meanVector(vs) {
  const d = vs[0].length; const m = new Float32Array(d);
  for (const v of vs) for (let i = 0; i < d; i++) m[i] += v[i];
  let n = 0; for (let i = 0; i < d; i++) n += m[i] * m[i]; n = Math.sqrt(n) || 1;
  for (let i = 0; i < d; i++) m[i] /= n;
  return m;
}

function clearCache() { cache.clear(); }

module.exports = { clearCache, load, embed, cosine, meanVector, isReady, state, MODEL_ID, MODEL_DIR };
