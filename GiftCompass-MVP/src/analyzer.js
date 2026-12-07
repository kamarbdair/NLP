'use strict';
/**
 * TikTok Analyzer NLP pipeline.
 *
 * Input: text the giver is allowed to use (captions they paste, public video captions fetched through
 * TikTok's official oEmbed endpoint, text from a TikTok data export the recipient chose to share, or
 * captions from the recipient's own TikTok Login Kit session).
 *
 *   1. Clean            URLs, @mentions and markup removed; emojis -> words; hashtags split
 *   2. Segment          one segment per caption/line; sentences
 *   3. Negation         Phase 2 parser: liked text vs disliked heads ("no perfume" -> dislike perfume)
 *   4. Keywords         TF-IDF-weighted unigrams/bigrams against a background corpus (catalogue +
 *                       taxonomy), plus hashtags
 *   5. Interests        hybrid classifier (lexicon + Sentence-BERT zero-shot), with evidence
 *   6. Preferences      gift-style cues, wishes ("I need a new ..."), avoid tags from dislikes
 *   7. Profile          structured recipient-interest profile, sent to the recommender after the
 *                       user reviews and edits it
 *
 * Nothing in the result is predefined: every field is computed from the submitted text, and an
 * empty or irrelevant text yields an empty profile.
 */
const { cleanText, preprocess, sentences, analyseTokens } = require('./nlp/preprocess');
const { parseProfile } = require('./nlp/negation');
const { parseArabic } = require('./nlp/arabic-negation');
const { classify } = require('./nlp/interests');
const { STYLE_CUES, AVOID_MAP, WISH_CUES, INTERESTS } = require('./nlp/taxonomy');
const { LexicalIndex } = require('./nlp/lexical');
const emb = require('./nlp/embeddings');

const MAX_CHARS = 20000;
const KEEP_POS = new Set(['NOUN', 'PROPN', 'ADJ']);
const GENERIC = new Set(['morning', 'evening', 'night', 'week', 'weekend', 'year', 'month', 'minute', 'hour', 'time', 'way', 'lot', 'bit', 'want',
  'need', 'practice', 'tok', 'thing', 'people', 'person', 'today', 'tomorrow', 'yesterday', 'favorite', 'favourite', 'best', 'good', 'nice', 'little',
  'big', 'first', 'last', 'next', 'other', 'many', 'much', 'every', 'new', 'old', 'real', 'sure', 'whole', 'ready', 'happy', 'sad', 'cute', 'pov', 'part', 'session', 'routine', 'tip', 'idea', 'vibe', 'mood', 'moment', 'life', 'kind', 'type', 'end']);
let background = null;
function backgroundIndex(catalog) {
  if (background) return background;
  const docs = catalog.products.map((p) => p.lemmas).concat(Object.values(INTERESTS).map((c) => preprocess(c.prototype).lemmas));
  background = new LexicalIndex(docs, { maxDf: 1 });
  return background;
}

function extractKeywords(segments, catalog, k = 12) {
  const bg = backgroundIndex(catalog);
  const counts = new Map(); const surface = new Map();
  for (const seg of segments) {
    const toks = analyseTokens(cleanText(seg)).filter((t) => !t.stop && t.norm.length > 2 && !GENERIC.has(t.lemma) && (KEEP_POS.has(t.pos) || /[\u0600-\u06FF]/.test(t.norm)));
    for (let i = 0; i < toks.length; i++) {
      const u = toks[i].lemma;
      counts.set(u, (counts.get(u) || 0) + 1); surface.set(u, toks[i].norm);
      if (i + 1 < toks.length) {
        const bgm = `${toks[i].lemma} ${toks[i + 1].lemma}`;
        counts.set(bgm, (counts.get(bgm) || 0) + 1); surface.set(bgm, `${toks[i].norm} ${toks[i + 1].norm}`);
      }
    }
  }
  const N = bg.N;
  const inDomain = (t) => t.split(' ').some((w) => bg.df.has(w));
  const idf = (t) => { const parts = t.split(' '); return parts.reduce((s, w) => s + Math.log((1 + N) / (1 + (bg.df.get(w) || 0))) + 1, 0) / parts.length; };
  const scored = [...counts.entries()]
    .filter(([t, c]) => !t.includes(' ') || c >= 2)                       // bigrams must repeat
    .map(([t, c]) => ({ term: surface.get(t), lemma: t, count: c, score: Math.round((1 + Math.log(c)) * idf(t) * (t.includes(' ') ? 1.3 : 1) * (inDomain(t) ? 1.5 : 1) * 100) / 100 }))
    .sort((a, b) => b.score - a.score || b.count - a.count);
  const out = [];
  for (const s of scored) { if (out.some((o) => o.lemma.includes(s.lemma) || s.lemma.includes(o.lemma))) continue; out.push(s); if (out.length >= k) break; }
  return out;
}

function extractWishes(rawSegments) {
  const wishes = [];
  for (const seg of rawSegments) {
    for (const s of sentences(seg)) {
      const m = WISH_CUES.exec(s);
      if (!m) continue;
      let rest = s.slice(m.index + m[0].length).split(/[.,!?;:]|\b(?:but|because|so|and then|for my|lol)\b/i)[0];
      rest = rest.replace(/#\w+/g, '').replace(/^(?:to\s+(?:get|buy|have)\s+|a\s+|an\s+|the\s+|some\s+|new\s+|more\s+)+/i, '').trim().split(/\s+/).slice(0, 5).join(' ');
      if (rest && /\p{L}{3,}/u.test(rest)) wishes.push(rest.toLowerCase());
    }
  }
  return [...new Set(wishes)].slice(0, 5);
}

function detectStyles(text) {
  const t = ` ${cleanText(text).toLowerCase()} `;
  const out = [];
  for (const [style, cues] of Object.entries(STYLE_CUES)) {
    const hit = cues.filter((c) => t.includes(` ${c} `) || t.includes(` ${c}s `));
    if (hit.length) out.push({ id: style, evidence: hit });
  }
  return out;
}

function avoidFromDislikes(dislikeLemmas) {
  const tags = new Set();
  for (const d of dislikeLemmas) for (const [tag, words] of Object.entries(AVOID_MAP)) if (words.includes(d)) tags.add(tag);
  return [...tags];
}

/**
 * @param {{source:string, text:string}[]} items
 * @param {Catalog} catalog
 */
async function analyze(items, catalog) {
  const t0 = Date.now();
  const segments = items.flatMap((it) => String(it.text || '').split(/\n+/).map((s) => s.trim()).filter(Boolean)).slice(0, 400);
  const totalChars = segments.reduce((s, x) => s + x.length, 0);
  if (!segments.length || totalChars < 3) return { ok: false, errors: ['Please provide some text to analyse (captions, a bio, or a data export).'] };
  if (totalChars > MAX_CHARS) return { ok: false, errors: [`Too much text (${totalChars} characters). The limit is ${MAX_CHARS}.`] };

  const hashtags = [...new Set(segments.flatMap((s) => (s.match(/#[\p{L}\p{N}_]+/gu) || []).map((h) => h.toLowerCase())))];
  const likeSegs = []; const dislikeHeads = new Set(); const negations = [];
  for (const seg of segments) {
    const ar = parseArabic(cleanText(seg));
    ar.dislikeHeads.forEach((d) => dislikeHeads.add(d));
    if (ar.cues.length) negations.push({ text: seg.slice(0, 120), cue: ar.cues[0], disliked: ar.dislikeHeads });
    const p = parseProfile(ar.likesText);
    if (p.likesText) likeSegs.push(p.likesText);
    p.dislikeLemmas.forEach((d) => dislikeHeads.add(d));
    for (const s of p.segments) if (s.cue) negations.push({ text: s.text.slice(0, 120), cue: s.cue, disliked: p.dislikeConjuncts.map((c) => c.head).filter(Boolean) });
  }
  const likesText = likeSegs.join('\n');
  const [interests, lexicon, tfidf, sbert] = await Promise.all([
    classify(likesText, 'hybrid'), classify(likesText, 'lexicon'), classify(likesText, 'tfidf'),
    (emb.isReady() || await emb.load()) ? classify(likesText, 'sbert') : Promise.resolve(null)
  ]);
  const keywords = extractKeywords(likeSegs, catalog);
  const wishes = extractWishes(segments);
  const styles = detectStyles(likesText);
  // Dislikes that can affect gift choice: words that occur in the catalogue or map to an avoid tag.
  const allDislikes = [...dislikeHeads].sort();
  const domainWords = new Set(Object.values(AVOID_MAP).flat());
  const dislikes = allDislikes.filter((d) => catalog.lexical.df.has(d) || domainWords.has(d));
  const avoid = avoidFromDislikes(dislikes);
  const tokens = preprocess(likesText).tokens.length;

  const profile = {
    interests: interests.filter((i) => i.confidence >= 0.5).slice(0, 5).map((i) => i.id),
    styles: styles.map((s) => s.id).slice(0, 3),
    wishes: wishes.join(', ').slice(0, 100),
    avoid,
    dislikes,
    freeText: likesText.slice(0, 1500),
    keywords: keywords.map((k) => k.term)
  };
  return {
    ok: true,
    profile,
    interests, styles, wishes, dislikes, otherNegatedWords: allDislikes.filter((d) => !dislikes.includes(d)), avoid, keywords, hashtags, negations: negations.slice(0, 10),
    methods: { lexicon, tfidf, sbert, encoder: emb.state.status },
    stats: { segments: segments.length, characters: totalChars, tokens, hashtags: hashtags.length, ms: Date.now() - t0 }
  };
}

module.exports = { analyze, extractKeywords, extractWishes, detectStyles, avoidFromDislikes };
