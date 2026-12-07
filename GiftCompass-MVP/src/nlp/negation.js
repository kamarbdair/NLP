'use strict';
/**
 * Negation-aware preference extraction (port of the Phase 2 parser, notebook section 4.2).
 *
 * The regular expressions NEG_CUE, CONTRAST and COORD and the PROFILE_FILLER list are copied from
 * Phase 2. Rule: split the text at sentence ends and contrast words; in each segment the first
 * negation cue starts a dislike span that runs to the end of the segment; each coordinated phrase
 * in that span contributes its rightmost content lemma that is not also a liked lemma (the "head").
 *
 * Why it matters: Phase 2 showed that sentence embeddings blur negation ("no perfume" is still close
 * to a perfume product, cosine 0.555 vs 0.586), so dislikes must become hard filters instead of
 * being embedded.
 */
const { preprocess } = require('./preprocess');

const NEG_CUE = /\b(?:does\s+not|doesn'?t|do\s+not|don'?t|did\s+not|didn'?t|is\s+not|isn'?t|is\s+n'?t|can'?t\s+stand|cannot\s+stand|not\s+into|not\s+interested\s+in|allergic\s+to|hates?|dislikes?|avoids?|never|nothing|no|not)\b/i;
const NEG_CUE_G = new RegExp(NEG_CUE.source, 'gi');
const CONTRAST = /\b(?:but|however|although|though|whereas|except)\b|[.;!?\n]/i;
const COORD = /\b(?:and|or|nor)\b|[,/&]/i;
const PROFILE_FILLER = new Set(['love', 'loves', 'like', 'likes', 'enjoy', 'enjoys', 'adore', 'want', 'wants', 'need', 'needs', 'really', 'especially',
  'every', 'day', 'morning', 'evening', 'night', 'weekend', 'week', 'afternoon', 'time', 'anything', 'something', 'thing',
  'stuff', 'lot', 'always', 'huge', 'fan', 'good', 'serious', 'whole', 'family', 'friend', 'friends', 'just', 'start',
  'sister', 'brother', 'mother', 'mom', 'father', 'dad', 'son', 'daughter', 'wife', 'husband', 'uncle', 'aunt', 'cousin',
  'nephew', 'niece', 'grandpa', 'grandfather', 'grandmother', 'colleague', 'manager', 'fiancee', 'fiancée', 'toddler',
  'teenage', 'teenager', 'old', 'year', 'six', 'keep', 'keeps', 'spend', 'spends', 'play', 'plays', 'make', 'makes',
  'live', 'lives', 'get', 'go', 'obsess', 'obsessed', 'wake', 'practise', 'practice', 'want', 'contain',
  // Phase 3 additions for social-media text
  'really', 'honestly', 'literally', 'favourite', 'favorite', 'obsession', 'new', 'today', 'video', 'follow']);

const contentLemmas = (t) => preprocess(t).lemmas.filter((l) => !PROFILE_FILLER.has(l));

function splitKeep(text, re) {
  return String(text).split(new RegExp(re.source, 'gi')).filter((s) => s != null);
}

/** Phase 2 parse_profile with the trace of every step. */
function parseProfile(text) {
  const segments = []; const likes = []; const dislikes = [];
  for (const seg of splitKeep(text, CONTRAST)) {
    if (!seg || !seg.trim()) continue;
    const m = NEG_CUE.exec(seg);
    if (m) {
      likes.push(seg.slice(0, m.index)); dislikes.push(seg.slice(m.index + m[0].length));
      segments.push({ text: seg.trim(), cue: m[0], likePart: seg.slice(0, m.index).trim(), dislikePart: seg.slice(m.index + m[0].length).trim() });
    } else {
      likes.push(seg);
      segments.push({ text: seg.trim(), cue: null, likePart: seg.trim(), dislikePart: '' });
    }
  }
  const likesText = likes.map((s) => s.trim()).filter(Boolean).join(' ');
  const likeLemmas = contentLemmas(likesText);
  const likeSet = new Set(likeLemmas);
  const conjuncts = [];
  for (const span of dislikes) {
    for (const conj of splitKeep(span, COORD)) {
      if (!conj || !conj.trim()) continue;
      const cand = contentLemmas(conj).filter((l) => !likeSet.has(l));
      conjuncts.push({ phrase: conj.trim(), head: cand.length ? cand[cand.length - 1] : null });
    }
  }
  const dislikeLemmas = [...new Set(conjuncts.map((c) => c.head).filter(Boolean))].sort();
  return { segments, likesText, likeLemmas, dislikeLemmas, dislikeConjuncts: conjuncts };
}

/** A separate "dislikes" input: every comma/and/or-separated entry gives one head lemma. */
function parseDislikeField(text, likeSet = new Set()) {
  if (!text || !String(text).trim()) return [];
  const out = [];
  for (const seg of splitKeep(String(text).replace(NEG_CUE_G, ' '), CONTRAST)) {
    for (const conj of splitKeep(seg, COORD)) {
      if (!conj || !conj.trim()) continue;
      const cand = contentLemmas(conj).filter((l) => !likeSet.has(l));
      if (cand.length) out.push(cand[cand.length - 1]);
    }
  }
  return [...new Set(out)];
}

/** Naive baseline used in the experiments: the single word right after a negation cue. */
function naiveDislikes(text) {
  const out = new Set();
  const re = new RegExp(NEG_CUE.source + String.raw`\s+(?:\w+\s+){0,0}(\w+)`, 'gi');
  let m;
  while ((m = re.exec(text))) { const l = contentLemmas(m[1]); if (l.length) out.add(l[0]); }
  return [...out].sort();
}

module.exports = { parseProfile, parseDislikeField, naiveDislikes, NEG_CUE, PROFILE_FILLER };
