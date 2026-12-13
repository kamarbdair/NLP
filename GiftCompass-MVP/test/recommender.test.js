'use strict';
/* Hybrid recommender: hard constraints for every method, input sensitivity, fallback. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const { Catalog } = require('../src/catalog');
const { recommendGifts, METHODS } = require('../src/recommender');
const bench = require('../data/eval/ranking_benchmark.json').profiles;

const catalog = new Catalog();

test('every method respects budget, avoid list, already-owned items and free-text dislikes', async () => {
  for (const b of bench.slice(0, 20)) {
    const input = { ...b.profile, freeText: b.freeText };
    for (const method of METHODS) {
      const out = await recommendGifts(catalog, input, { method });
      assert.ok(out.ok, `${b.id}/${method}`);
      for (const r of out.results) {
        const p = catalog.byId.get(r.product.id);
        assert.ok(p.priceSAR >= b.profile.minBudget && p.priceSAR <= b.profile.maxBudget, `${b.id}/${method} budget`);
        b.profile.avoid.forEach((a) => assert.ok(!p.avoidTags.includes(a), `${b.id}/${method} avoid`));
        out.query.dislikeLemmas.forEach((d) => assert.ok(!p.lemmaSet.has(d), `${b.id}/${method} dislike ${d}`));
      }
    }
  }
});

test('the description changes the ranking and dislikes in it become exclusions', async () => {
  const base = { relationship: 'friend', occasion: 'birthday', interests: ['beauty', 'fragrance'], minBudget: 50, maxBudget: 900 };
  const plain = await recommendGifts(catalog, base);
  const neg = await recommendGifts(catalog, { ...base, freeText: 'She loves her skincare routine but is allergic to perfume.' });
  assert.ok(neg.query.dislikeLemmas.includes('perfume'));
  assert.ok(neg.results.every((r) => !/perfume|parfum/i.test(r.product.name)));
  assert.ok(neg.excluded.some((e) => e.reason === 'dislike'));
  assert.notDeepEqual(plain.results.map((r) => r.product.id), neg.results.map((r) => r.product.id));
});

test('different recipients get different gifts; results include alternatives and explanations', async () => {
  const gamer = await recommendGifts(catalog, { relationship: 'sibling', occasion: 'birthday', interests: ['gaming'], freeText: 'He plays PS5 every night', minBudget: 0, maxBudget: 600 });
  const runner = await recommendGifts(catalog, { relationship: 'friend', occasion: 'birthday', interests: ['fitness'], freeText: 'She does pilates and runs', minBudget: 0, maxBudget: 600 });
  const g = gamer.results.filter((r) => r.group === 'top').map((r) => r.product.id);
  const f = runner.results.filter((r) => r.group === 'top').map((r) => r.product.id);
  assert.equal(g.filter((x) => f.includes(x)).length, 0);
  assert.equal(g.length, 4);
  assert.ok(gamer.results.some((r) => r.group === 'alternative'));
  assert.ok(gamer.results.every((r) => r.reasons.length >= 2 && r.summary));
  assert.ok(gamer.results.some((r) => r.product.source === 'retailer' && r.product.url));
});

test('analyzer-only profile (no interest chips) works from free text', async () => {
  const out = await recommendGifts(catalog, { relationship: 'friend', occasion: 'birthday', interests: [], freeText: 'pour over coffee every morning', minBudget: 0, maxBudget: 300 });
  assert.ok(out.ok);
  assert.ok(out.results[0].product.interests.includes('coffee'));
});

test('without the sentence encoder the app falls back to BM25 and says so', () => {
  const script = `const {Catalog}=require('./src/catalog');const {recommendGifts}=require('./src/recommender');
    (async()=>{const r=await recommendGifts(new Catalog(),{relationship:'friend',occasion:'birthday',interests:['coffee'],freeText:'coffee beans',minBudget:0,maxBudget:300});
    console.log(JSON.stringify({ok:r.ok,fallback:r.fallback,n:r.results.length}));})();`;
  const out = JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, GC_EMBEDDINGS: 'off' } }).toString().trim().split('\n').pop());
  assert.equal(out.ok, true);
  assert.match(out.fallback, /BM25/);
  assert.ok(out.n > 0);
});

test('questionnaire free text understands Arabic negation and Arabic interests', () => {
  const { buildQuery } = require('../src/recommender');
  const prof = { interests: ['sports'], wishes: '', styles: [] };
  const a = buildQuery(prof, { freeText: 'يحب الجري والرياضة لكن ما يحب العطور' });
  assert.ok(a.dislikeLemmas.includes('perfume')); assert.ok(a.negation.length >= 1);
  const b = buildQuery(prof, { freeText: 'مش بحب العطور أبداً بس تحب القهوة' });
  assert.ok(b.dislikeLemmas.includes('perfume')); assert.match(b.text, /coffee/i); assert.doesNotMatch(b.text, /fragrance|perfume/i);
  const c = buildQuery(prof, { freeText: 'She loves coffee but no perfume' });
  assert.deepEqual(c.dislikeLemmas, ['perfume']);
});
