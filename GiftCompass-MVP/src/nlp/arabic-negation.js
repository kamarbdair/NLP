'use strict';
/**
 * Arabic negation for the TikTok analyzer (MSA + Gulf/Levantine/Egyptian colloquial).
 *
 * Phase 2's parser is English-only. Rule used here, mirroring it: inside one clause, a negation or
 * dislike cue opens a span that runs to the next contrast word (بس، لكن، بل، الا) or the end of the
 * clause. Words in the span that match an interest's Arabic seed words become dislikes (mapped to the
 * English head used by the avoid filter), and the span is removed from the "liked" text so it cannot
 * add evidence for that interest.
 *
 *   لا احب العطور            -> dislike perfume
 *   مش بحب العطور أبداً       -> dislike perfume
 *   ما تحب القهوة بس تحب الشاي -> dislike coffee (the part after بس stays liked)
 *   اكره الالعاب              -> dislike gaming
 */
const { normaliseArabic } = require('./preprocess');
const { INTERESTS } = require('./taxonomy');

// Normalised (ة->ه, أ->ا, ى->ي) cue tokens.
const PARTICLES = new Set(['لا', 'ما', 'مش', 'مو', 'مب', 'مهو', 'مهي', 'ليس', 'ليست', 'لست', 'لسنا', 'لم', 'لن', 'بلاش', 'بدون', 'مافي', 'مايبي', 'ماابي', 'مابي', 'ولا']);
const DISLIKE_VERBS = /^(?:[اينت]?كره|[اينت]?كرهه|يكرهون|كاره|كارهه|[اينت]?تحسس|حساسيه|[اينت]?نفر|مايحب|ماتحب|مااحب|ماحب|مانحب|مايحبون|مايعجب|ماتعجب|مايعجبني|مايعجبه|مايعجبها|مايطيق|ماتطيق|ماطيق)$/;
const NOT_CUE = new Set(['ماتشا', 'مايك', 'ماركه', 'ماركات', 'مانيكير', 'مايكب', 'ماسك', 'ماسكات', 'ماكينه', 'مانجا', 'مانجو', 'مايو', 'ماراثون']);
const CONTRAST = new Set(['بس', 'لكن', 'لاكن', 'بل', 'الا', 'غير', 'انما', 'وبس']);
// Interest id -> English dislike head understood by the recommender's avoid filter.
const HEAD = { fragrance: 'perfume', coffee: 'coffee', cooking: 'food', tech: 'electronic', jewelry: 'jewelry', fashion: 'clothes', home_decor: 'decor',
  beauty: 'makeup', gaming: 'game', reading: 'book', fitness: 'gym', sports: 'football', outdoors: 'camping', art: 'art', photography: 'camera',
  plants: 'plant', music: 'music', travel: 'travel' };

const SEEDS = [];
for (const [id, c] of Object.entries(INTERESTS)) for (const w of c.ar || []) SEEDS.push({ id, w: normaliseArabic(w) });

function strip(w) {
  let x = w;
  for (const pre of ['وال', 'بال', 'كال', 'فال', 'لل', 'ال']) if (x.startsWith(pre) && x.length - pre.length >= 2) { x = x.slice(pre.length); break; }
  if (x === w && /^[وبفكل]/.test(x) && x.length > 3) x = x.slice(1);
  return x;
}
function matchInterest(tokens, i) {
  const one = strip(tokens[i]); const two = i + 1 < tokens.length ? `${one} ${strip(tokens[i + 1])}` : null;
  for (const s of SEEDS) {
    if (s.w.includes(' ') ? two === s.w : (one === s.w || (one.length >= 4 && one.startsWith(s.w) && one.length - s.w.length <= 2))) return s.id;
  }
  return null;
}

/** @returns {{likesText:string, dislikeIds:string[], dislikeHeads:string[], cues:string[]}} */
function parseArabic(text) {
  const raw = String(text || '');
  if (!/[؀-ۿ]/.test(raw)) return { likesText: raw, dislikeIds: [], dislikeHeads: [], cues: [], likedIds: [] };
  const words = raw.split(/(\s+)/);
  const norm = words.map((w) => normaliseArabic(w).replace(/[^؀-ۿ]/g, ''));
  const dislikeIds = new Set(); const cues = [];
  const drop = new Set();
  const idx = norm.map((n, i) => (n ? i : -1)).filter((i) => i >= 0);          // indices of Arabic tokens
  const toks = idx.map((i) => norm[i]);
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    const isCue = !NOT_CUE.has(t) && (PARTICLES.has(t) || DISLIKE_VERBS.test(t) || (/^ما[اينت]/.test(t) && t.length >= 4 && !SEEDS.some((s) => s.w === t)));
    if (!isCue) continue;
    cues.push(t);
    let end = k + 1;
    while (end < toks.length && end - k <= 6 && !CONTRAST.has(toks[end])) end++;
    for (let j = k + 1; j < end; j++) { const id = matchInterest(toks, j); if (id) dislikeIds.add(id); }
    for (let j = k; j < end; j++) drop.add(idx[j]);
    k = end - 1;
  }
  // Interests mentioned outside any negated span count as liked.
  const likedIds = new Set();
  for (let k = 0; k < toks.length; k++) { if (drop.has(idx[k])) continue; const id = matchInterest(toks, k); if (id && !dislikeIds.has(id)) likedIds.add(id); }
  // Remove whole lines/sentences' negated spans from the liked text (keep any non-Arabic words untouched).
  const likesText = words.map((w, i) => (drop.has(i) ? '' : w)).join('').replace(/\s{2,}/g, ' ').trim();
  const ids = [...dislikeIds];
  return { likesText, dislikeIds: ids, dislikeHeads: [...new Set(ids.map((id) => HEAD[id] || id))], cues, likedIds: [...likedIds] };
}

module.exports = { parseArabic, HEAD };
