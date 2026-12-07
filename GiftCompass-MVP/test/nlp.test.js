'use strict';
/* NLP components: preprocessing, negation parser, interest extraction, analyzer, TikTok inputs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { cleanText, preprocess, segmentHashtag } = require('../src/nlp/preprocess');
const { parseProfile, parseDislikeField } = require('../src/nlp/negation');
const { classify, lexicon } = require('../src/nlp/interests');
const { analyze } = require('../src/analyzer');
const { Catalog } = require('../src/catalog');
const tiktok = require('../src/tiktok');
const emb = require('../src/nlp/embeddings');

const catalog = new Catalog();

test('preprocessing: URLs, mentions, emojis, hashtags, lemmas, Arabic', () => {
  const c = cleanText('Loving this ☕ with @sara_k https://x.com/a #FitnessJourney #booktok');
  assert.ok(!c.includes('http') && !c.includes('@sara'));
  assert.match(c, /coffee/); assert.match(c, /fitness journey/); assert.match(c, /book ?tok/);
  assert.equal(segmentHashtag('PilatesGirl'), 'pilates girl');
  assert.deepEqual(preprocess('She is travelling and loves candles').lemmas.filter((l) => ['travel', 'candle'].includes(l)).sort(), ['candle', 'travel']);
  assert.ok(preprocess('my v60 and ps5').lemmas.includes('v60'));
  assert.equal(cleanText('القهوة المختصة'), 'القهوه المختصه');
});

test('negation parser port reproduces the Phase 2 gold dislikes on all 45 profiles', () => {
  const { parseCSV } = require('../scripts/evaluate');
  const rows = parseCSV(fs.readFileSync(path.join(__dirname, '..', 'data', 'eval', 'phase2_profiles.csv'), 'utf8'));
  let n = 0;
  for (const r of rows) {
    const gold = JSON.parse(r.gold_dislikes.replace(/'/g, '"')).sort();
    assert.deepEqual(parseProfile(r.text).dislikeLemmas, gold, r.id);
    n++;
  }
  assert.equal(n, 45);
  assert.deepEqual(parseDislikeField('no perfume, hates candles').sort(), ['candle', 'perfume']);
});

test('interest lexicon: different texts give different interests; negated or empty text gives none', async () => {
  const a = await classify('Morning V60 with Ethiopian beans', 'lexicon');
  const b = await classify('Leg day at the gym, then pilates', 'lexicon');
  assert.deepEqual(a.map((x) => x.id), ['coffee']);
  assert.deepEqual(b.map((x) => x.id), ['fitness']);
  assert.deepEqual(await classify('lol monday mood', 'lexicon'), []);
  assert.ok(!('art' in lexicon('practising my latte art')), 'latte art is coffee, not art');
  assert.ok('coffee' in lexicon('practising my latte art'));
  assert.ok('beauty' in lexicon('روتين العناية بالبشرة'), 'Arabic seeds');
});

test('analyzer builds a profile from the submitted text only', async () => {
  const r = await analyze([{ source: 'pasted', text: 'Booktok haul 📚 fantasy series\nI really want a new e-reader\nnot into perfume at all' }], catalog);
  assert.ok(r.ok);
  assert.ok(r.profile.interests.includes('reading'));
  assert.ok(!r.profile.interests.includes('fragrance'), 'negated topic is not an interest');
  assert.deepEqual(r.profile.dislikes, ['perfume']);
  assert.ok(r.profile.avoid.includes('scent'));
  assert.match(r.profile.wishes, /e-reader/);
  const other = await analyze([{ source: 'pasted', text: 'Camping in the desert this weekend 🏕️ stargazing all night' }], catalog);
  assert.ok(other.profile.interests.includes('outdoors'));
  assert.notDeepEqual(other.profile.interests, r.profile.interests);
  const empty = await analyze([{ source: 'pasted', text: '' }], catalog);
  assert.equal(empty.ok, false);
});

test('TikTok export parser reads content text and skips private branches', () => {
  const exp = { Profile: { 'Profile Information': { ProfileMap: { bioDescription: 'coffee and books', userName: 'secret_user' } } },
    Video: { Videos: { VideoList: [{ Date: '2024-01-01 10:00:00', Link: 'https://v.tiktok.com/x', Desc: 'my v60 routine #coffee' }] } },
    'Direct Messages': { 'Chat History': { ChatHistory: { a: [{ Content: 'private message' }] } } },
    Activity: { Hashtag: { HashtagList: [{ HashtagName: 'booktok' }] }, 'Login History': { LoginHistoryList: [{ IP: '1.2.3.4' }] } } };
  const r = tiktok.parseExport(JSON.stringify(exp));
  assert.ok(r.ok);
  assert.deepEqual(r.texts.sort(), ['#booktok', 'coffee and books', 'my v60 routine #coffee'].sort());
  assert.ok(!r.texts.some((t) => /private|secret|1\.2\.3/.test(t)));
  assert.equal(tiktok.parseExport('{not json').ok, false);
});

test('TikTok links: profiles refused, oEmbed caption used only if TikTok returns one', async () => {
  assert.equal(tiktok.classifyUrl('https://www.tiktok.com/@someone'), 'profile');
  assert.equal(tiktok.classifyUrl('https://www.tiktok.com/@scout2015/video/6718335390845095173'), 'video');
  const fake = (status, body) => async () => ({ ok: status === 200, status, json: async () => body });
  const v = 'https://www.tiktok.com/@a/video/123456789';
  const [withTitle] = await tiktok.fetchOEmbed([v], { fetchImpl: fake(200, { title: 'pour over at home #coffee', author_name: 'a' }) });
  assert.equal(withTitle.ok, true); assert.match(withTitle.text, /pour over/);
  const [noTitle] = await tiktok.fetchOEmbed([v], { fetchImpl: fake(200, { html: '<iframe>' }) });
  assert.equal(noTitle.ok, false); assert.match(noTitle.error, /no caption/);
  const [gone] = await tiktok.fetchOEmbed([v], { fetchImpl: fake(404, {}) });
  assert.equal(gone.ok, false);
  const [prof] = await tiktok.fetchOEmbed(['https://www.tiktok.com/@someone'], { fetchImpl: () => { throw new Error('must not be called'); } });
  assert.match(prof.error, /Profile links cannot be read/);
});

test('Login Kit is disabled without credentials', () => {
  delete process.env.TIKTOK_CLIENT_KEY;
  assert.equal(tiktok.loginKitConfig().configured, false);
  assert.equal(tiktok.startAuthorization('u:test'), null);
});

test('Sentence-BERT encoder (when available) separates related from unrelated text', async (t) => {
  if (!(await emb.load())) { t.skip(`encoder unavailable: ${emb.state.error}`); return; }
  const [a, b, c] = await emb.embed(['coffee addict', 'espresso beans', 'silicone cake mold']);
  assert.ok(emb.cosine(a, b) > emb.cosine(a, c));
  assert.ok(Math.abs(emb.cosine(a, a) - 1) < 1e-5);
});

test('Arabic negation: negated interests become dislikes, contrast keeps the liked part', () => {
  const { parseArabic } = require('../src/nlp/arabic-negation');
  assert.deepEqual(parseArabic('مش بحب العطور أبداً').dislikeHeads, ['perfume']);
  assert.deepEqual(parseArabic('لا أحب القهوة').dislikeHeads, ['coffee']);
  const c = parseArabic('ما تحب القهوة بس تحب التصوير');
  assert.deepEqual(c.dislikeIds, ['coffee']); assert.match(c.likesText, /التصوير/); assert.doesNotMatch(c.likesText, /القهوة/);
  assert.deepEqual(parseArabic('مااحب المكياج ولا العطور').dislikeIds.sort(), ['beauty', 'fragrance']);
  assert.deepEqual(parseArabic('أحب القهوة المختصة').dislikeIds, []);
  assert.deepEqual(parseArabic('تحب الماتشا والمايكب').cues, [], 'words that merely start with ما are not negations');
});
