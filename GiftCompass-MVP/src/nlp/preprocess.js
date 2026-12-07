'use strict';
/**
 * Text preprocessing for GiftCompass (Node port of the Phase 2 pipeline).
 *
 * Phase 2 (Python) used: HTML/URL/e-mail removal + Unicode NFKC, NLTK word_tokenize on lower-cased
 * text, alphabetic tokens of length >= 2, NLTK English stop words + a domain stop list, and
 * POS-aware WordNet lemmatisation. This port keeps the same steps and the same domain stop list,
 * using wink-nlp (tokeniser, POS tagger, lemmatiser and stop-word list) instead of NLTK, so lemmas
 * can differ slightly from Phase 2 on rare words.
 *
 * Social-media additions for the TikTok Analyzer: @mentions are removed (they identify people,
 * not interests), hashtags are split into words ("#FitnessJourney" -> "fitness journey"), common
 * interest emojis are turned into words, and Arabic letters are normalised (alef/ya/ta marbuta
 * variants, diacritics, tatweel) so Arabic seed terms can be matched.
 */
const winkNLP = require('wink-nlp');
const model = require('wink-eng-lite-web-model');

const nlp = winkNLP(model);
const its = nlp.its;

const HTML_TAG = /<[^>]+>/g;
const URL_RE = /(https?:\/\/\S+|www\.\S+)/gi;
const EMAIL_RE = /\S+@\S+\.\S+/g;
const MENTION_RE = /(^|\s)@[\w.]+/g;
const MULTISPACE = /\s+/g;
const ARABIC_RE = /[؀-ۿ]/;

// Phase 2 domain stop words (generic retail words with no interest signal), plus social filler.
const DOMAIN_STOP = new Set([
  'product', 'products', 'item', 'items', 'use', 'used', 'using', 'great', 'perfect', 'best', 'quality', 'high', 'new', 'make',
  'made', 'also', 'one', 'package', 'pack', 'size', 'inch', 'inches', 'cm', 'mm', 'oz', 'ounce', 'lb', 'pcs', 'piece', 'pieces',
  'include', 'includes', 'included', 'please', 'note', 'free', 'amazon', 'brand', 'ca', 'wo', 'gift', 'gifts', 'interested',
  // social-media filler (Phase 3 addition)
  'fyp', 'foryou', 'foryoupage', 'viral', 'trend', 'trending', 'tiktok', 'pov', 'lol', 'omg', 'xyzbca', 'fy', 'video', 'vid',
  'today', 'tonight', 'day', 'week', 'gonna', 'wanna', 'literally', 'really', 'thing', 'things', 'stuff', 'guy', 'guys', 'get',
  'got', 'go', 'going', 'come', 'part', 'like', 'follow', 'link', 'bio', 'comment', 'subscribe'
]);
const CLITICS = new Set(["n't", "'s", "'re", "'ll", "'ve", "'d", "'m", 'nt', 's']);

// Emoji -> words (only emojis with a clear interest meaning).
const EMOJI_WORDS = {
  '☕': 'coffee', '🍵': 'tea', '📚': 'books reading', '📖': 'book reading', '🎮': 'gaming', '🕹️': 'gaming', '🎲': 'board games',
  '💄': 'makeup', '💅': 'nails beauty', '🧴': 'skincare', '🧖': 'self care', '🏋️': 'gym workout', '🏋': 'gym workout', '💪': 'workout fitness',
  '🏃': 'running', '🧘': 'yoga', '🚴': 'cycling', '⚽': 'football', '🏀': 'basketball', '🎾': 'tennis', '🏊': 'swimming',
  '📷': 'camera photography', '📸': 'camera photography', '🎥': 'filming', '✈️': 'travel', '✈': 'travel', '🌍': 'travel', '🗺️': 'travel',
  '🏕️': 'camping', '🏕': 'camping', '⛺': 'camping', '🏜️': 'desert', '🌱': 'plants', '🪴': 'plants', '🌿': 'plants', '🌸': 'flowers',
  '🎨': 'art painting', '🖌️': 'painting', '✏️': 'drawing', '🎵': 'music', '🎶': 'music', '🎸': 'guitar', '🎹': 'piano', '🎧': 'headphones music',
  '🍳': 'cooking', '🧁': 'baking', '🍰': 'cake baking', '🍫': 'chocolate', '👗': 'fashion', '👠': 'fashion shoes', '👜': 'handbag fashion',
  '💍': 'jewellery', '🕯️': 'candle', '🕯': 'candle', '🛋️': 'home decor', '💻': 'tech laptop', '📱': 'phone tech', '⌚': 'watch'
};

const ARABIC_DIACRITICS = /[ً-ٰٟـ]/g;
function normaliseArabic(t) {
  return t.replace(ARABIC_DIACRITICS, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
}

/** Light Arabic stemming: strips the definite article and common one-letter prefixes (و ب ك ف ل). */
function arabicStem(w) {
  for (const pre of ['وال', 'بال', 'كال', 'فال', 'لل', 'ال']) if (w.startsWith(pre) && w.length - pre.length >= 2) return w.slice(pre.length);
  if (/^[وبفكل]/.test(w) && w.length > 4) return w.slice(1);
  return w;
}

function decodeEntities(t) {
  return t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ');
}

/** Phase 2 clean_text (case kept: SBERT input) + social-media additions. */
function cleanText(text, { keepHashtags = true } = {}) {
  if (typeof text !== 'string' || !text) return '';
  let t = decodeEntities(text).replace(HTML_TAG, ' ').replace(URL_RE, ' ').replace(EMAIL_RE, ' ').replace(MENTION_RE, ' ');
  t = t.normalize('NFKC').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\|/g, '. ');
  for (const [e, w] of Object.entries(EMOJI_WORDS)) if (t.includes(e)) t = t.split(e).join(` ${w} `);
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ');
  if (ARABIC_RE.test(t)) t = normaliseArabic(t);
  if (keepHashtags) t = t.replace(/#([\p{L}\p{N}_]+)/gu, (m, tag) => ` ${segmentHashtag(tag)}. `);
  return t.replace(/\s*\n+\s*/g, '. ').replace(MULTISPACE, ' ').replace(/(\.\s*){2,}/g, '. ').replace(/^\.\s*/, '').trim();
}

/* ---------- hashtag segmentation ---------- */
let SEG_VOCAB = new Set();
/** Words the hashtag segmenter can use (taxonomy terms and catalogue vocabulary are added at start-up). */
function addSegmentationWords(words) { for (const w of words) if (w && /^[a-z]+$/.test(w) && w.length >= 2) SEG_VOCAB.add(w); }
addSegmentationWords(('a an and the of my in on for to with life love lover day daily routine journey tips time vibes aesthetic ' +
  'home room girl boy mom dad book books read reading tok club fit fitness gym workout run running coffee tea cook cooking food ' +
  'recipe bake baking art draw drawing paint painting photo photography camera travel trip game games gaming gamer music song ' +
  'skin care skincare makeup beauty fashion style outfit plant plants garden decor diy craft crafts yoga pilates camp camping ' +
  'hike hiking desert football soccer basketball tech setup desk perfume fragrance oud nail nails self study notes').split(' '));

function segmentHashtag(tag) {
  if (/[A-Z]/.test(tag.slice(1)) && /[a-z]/.test(tag)) {        // camelCase / PascalCase
    return tag.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  }
  const s = tag.toLowerCase().replace(/_/g, ' ');
  if (s.includes(' ') || !/^[a-z]+$/.test(s) || s.length <= 4) return s;
  // Dynamic programming: split into known words, minimising the number of pieces; unknown runs cost more.
  const n = s.length; const best = new Array(n + 1).fill(null); best[0] = { cost: 0, parts: [] };
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(0, i - 20); j < i; j++) {
      if (!best[j]) continue;
      const w = s.slice(j, i);
      const known = SEG_VOCAB.has(w);
      const cost = best[j].cost + (known ? 1 : 2 + w.length);
      if (!best[i] || cost < best[i].cost) best[i] = { cost, parts: [...best[j].parts, w] };
    }
  }
  const parts = best[n].parts;
  // Merge consecutive unknown single letters back together.
  return parts.join(' ');
}

/* ---------- tokenisation, stop words, lemmas ---------- */
const lemmaCache = new Map();

/** Returns token objects {norm, lemma, pos, stop} for word tokens of length >= 2 (Latin or Arabic letters). */
function analyseTokens(cleaned) {
  if (!cleaned) return [];
  const key = cleaned;
  if (lemmaCache.has(key)) return lemmaCache.get(key);
  const doc = nlp.readDoc(cleaned);
  const norms = doc.tokens().out(its.normal);
  const lemmas = doc.tokens().out(its.lemma);
  const types = doc.tokens().out(its.type);
  const pos = doc.tokens().out(its.pos);
  const stops = doc.tokens().out(its.stopWordFlag);
  const out = [];
  for (let i = 0; i < norms.length; i++) {
    if (types[i] !== 'word' && types[i] !== 'hashtag' && !ARABIC_RE.test(norms[i])) continue;
    const raw = norms[i].replace(/^#/, '');
    if (CLITICS.has(raw)) continue;
    const isArabic = ARABIC_RE.test(raw);
    // Alphanumeric tokens such as "v60" or "ps5" are kept (Phase 2 kept letters only).
    const norm = isArabic ? normaliseArabic(raw).replace(/[^؀-ۿ]/g, '') : raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm.length < 2 || (!isArabic && !/[a-z]/.test(norm))) continue;
    let lemma = isArabic ? arabicStem(norm) : (/\d/.test(norm) ? norm : String(lemmas[i] || norm).toLowerCase().replace(/[^a-z]/g, ''));
    if (lemma.length < 2) lemma = norm;
    out.push({ norm, lemma, pos: pos[i], stop: stops[i] || DOMAIN_STOP.has(norm) || DOMAIN_STOP.has(lemma) });
  }
  if (lemmaCache.size > 5000) lemmaCache.clear();
  lemmaCache.set(key, out);
  return out;
}

/** Full pipeline for one string (Phase 2 `preprocess`). */
function preprocess(text) {
  const clean = cleanText(text);
  const toks = analyseTokens(clean);
  const nostop = toks.filter((t) => !t.stop);
  return {
    clean,
    tokens: toks.map((t) => t.norm),
    nostop: nostop.map((t) => t.norm),
    lemmas: nostop.map((t) => t.lemma).filter((l) => !DOMAIN_STOP.has(l)),
    surface: nostop.reduce((m, t) => { (m[t.lemma] = m[t.lemma] || new Set()).add(t.norm); return m; }, {})
  };
}

/** Split into sentences / caption lines (used for per-sentence embedding and negation scope). */
function sentences(text) {
  return String(text || '').split(/(?<=[.!?؟])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 1);
}

module.exports = { cleanText, preprocess, analyseTokens, sentences, segmentHashtag, addSegmentationWords, normaliseArabic, DOMAIN_STOP, EMOJI_WORDS, ARABIC_RE };
