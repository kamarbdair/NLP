'use strict';
/* End-to-end over HTTP: accounts and sessions, protected routes, recommendations, TikTok analysis,
   wishlist, cart, recipients, privacy deletion, admin-only research, SEO endpoints and error handling. */
process.env.GC_DB_PATH = ':memory:';
process.env.ADMIN_EMAILS = 'admin@example.com';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const { server, start } = require('../server');

let url;
const J = { 'Content-Type': 'application/json' };
function client() {
  let cookie = '';
  const req = async (method, p, body, extra = {}) => {
    const res = await fetch(url + p, { method, redirect: 'manual', headers: { ...(body !== undefined || method !== 'GET' ? J : {}), ...(cookie ? { Cookie: cookie } : {}), ...extra },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    let data = null; try { data = await res.clone().json(); } catch { /* not JSON */ }
    return { status: res.status, data, res, setCookie: sc };
  };
  return { get: (p, e) => req('GET', p, undefined, e), post: (p, b, e) => req('POST', p, b, e), del: (p) => req('DELETE', p), get cookie() { return cookie; } };
}
const QUIZ = { relationship: 'sibling', occasion: 'graduation', interests: ['coffee', 'reading'], freeText: 'She reads every morning with a pour-over coffee, but no perfume.', minBudget: 0, maxBudget: 400 };

test.before(async () => { await start(0); url = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());

test('public pages are server-rendered with SEO metadata', async () => {
  const home = await (await fetch(`${url}/`)).text();
  assert.match(home, /<title>[^<]*GiftCompass/); assert.match(home, /Find the Perfect Gift/);
  assert.match(home, /<meta name="description"/); assert.match(home, /property="og:image"/); assert.match(home, /rel="canonical"/); assert.match(home, /application\/ld\+json/);
  assert.doesNotMatch(home, /NDCG|Sentence-BERT|BM25/, 'no technical terms on public pages');
  const pdp = await fetch(`${url}/gifts/jarir-619064`); assert.equal(pdp.status, 200); assert.match(await pdp.text(), /"@type":"Product"/);
  assert.equal((await fetch(`${url}/gifts/does-not-exist`)).status, 404);
  const app = await (await fetch(`${url}/app/cart`)).text(); assert.match(app, /noindex/);
  const robots = await (await fetch(`${url}/robots.txt`)).text(); assert.match(robots, /Disallow: \/app/); assert.match(robots, /Sitemap: /);
  const sm = await (await fetch(`${url}/sitemap.xml`)).text(); assert.match(sm, /<urlset/); assert.match(sm, /\/gifts\/jarir-619064/); assert.doesNotMatch(sm, /\/app/);
  for (const f of ['/app.js', '/styles.css', '/logo.png', '/og-image.png']) assert.equal((await fetch(url + f)).status, 200, f);
  const h = await (await fetch(`${url}/api/health`)).json(); assert.equal(h.ok, true); assert.equal(h.database.schemaVersion, 2);
});

test('product catalogue: real retailer products, filters and facets', async () => {
  const all = (await (await fetch(`${url}/api/products`)).json());
  assert.ok(all.products.length >= 100);
  for (const p of all.products) {
    assert.ok(p.name && p.brand && p.retailer && p.image && p.priceSAR > 0, p.id);
    assert.match(p.url, /^https:\/\//); assert.match(p.priceCheckedOn, /^\d{4}-\d{2}-\d{2}$/);
  }
  const f = await (await fetch(`${url}/api/products?retailer=${encodeURIComponent('Sephora KSA')}&max=300&sort=price_asc`)).json();
  assert.ok(f.products.length > 0 && f.products.every((p) => p.retailer === 'Sephora KSA' && p.priceSAR <= 300));
  assert.ok(f.products.every((p, i, a) => i === 0 || a[i - 1].priceSAR <= p.priceSAR));
  assert.equal((await fetch(`${url}/api/products/nope`)).status, 404);
});

test('accounts: validation, registration, login, sessions, logout', async () => {
  const c = client();
  assert.equal((await c.post('/api/auth/register', { name: 'A', email: 'bad', password: 'short' })).status, 422);
  const r = await c.post('/api/auth/register', { name: 'Sara Ahmed', email: 'Sara@Example.com', password: 'gift1234' });
  assert.equal(r.status, 201); assert.match(r.setCookie, /gc_session=.+HttpOnly; SameSite=Lax/);
  assert.equal(r.data.user.email, 'sara@example.com'); assert.ok(!('passwordHash' in r.data.user));
  const stored = db.getUserByEmail('sara@example.com'); assert.match(stored.passwordHash, /^scrypt\$/); assert.ok(!stored.passwordHash.includes('gift1234'));
  assert.equal((await c.get('/api/auth/me')).data.user.name, 'Sara Ahmed');
  assert.equal((await client().post('/api/auth/register', { name: 'Dup', email: 'sara@example.com', password: 'gift1234' })).status, 409);
  await c.post('/api/auth/logout', {});
  assert.equal((await c.get('/api/auth/me')).data.user, null);
  assert.equal((await c.post('/api/auth/login', { email: 'sara@example.com', password: 'wrong123' })).status, 401);
  const ok = await c.post('/api/auth/login', { email: 'sara@example.com', password: 'gift1234' }); assert.equal(ok.status, 200);
  assert.equal((await c.get('/api/auth/me')).data.user.email, 'sara@example.com');
  assert.equal((await c.post('/api/account/password', { currentPassword: 'gift1234', newPassword: 'newpass99' })).status, 200);
  assert.equal((await client().post('/api/auth/login', { email: 'sara@example.com', password: 'newpass99' })).status, 200);
  const forgot = await c.post('/api/auth/forgot', { email: 'sara@example.com' }); assert.equal(forgot.status, 503, 'reset needs SMTP');
  assert.equal((await c.post('/api/auth/reset', { token: 'nope', password: 'abc12345' })).status, 400);
});

test('protected routes need a session; CSRF checks', async () => {
  const anon = client();
  for (const p of ['/api/dashboard', '/api/wishlist', '/api/cart', '/api/recipients', '/api/history']) assert.equal((await anon.get(p)).status, 401, p);
  assert.equal((await anon.post('/api/recommend', QUIZ)).status, 401);
  assert.equal((await anon.post('/api/tiktok/analyze', { consent: true, captions: 'gym' })).status, 401);
  const c = client(); await c.post('/api/auth/register', { name: 'Csrf Test', email: 'csrf@example.com', password: 'gift1234' });
  assert.equal((await c.post('/api/wishlist', { productId: 'jarir-619064' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.post('/api/wishlist', 'productId=jarir-619064', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 403);
});

test('recommendations, recipients, wishlist, cart, history and data deletion', async () => {
  const c = client(); await c.post('/api/auth/register', { name: 'Omar', email: 'omar@example.com', password: 'gift1234' });
  const r = await c.post('/api/recommend', { ...QUIZ, recipientName: 'Huda', saveRecipient: true, source: 'questionnaire' });
  assert.equal(r.status, 200); assert.ok(r.data.searchId && r.data.recipientId);
  assert.deepEqual(r.data.query.dislikeLemmas, ['perfume']);
  assert.ok(r.data.results.length >= 8 && r.data.results.every((x) => x.product.priceSAR <= 400 && x.product.source === 'retailer'));
  assert.ok(!('params' in r.data), 'model parameters are hidden from customers');
  const rec = await c.get('/api/recipients'); assert.equal(rec.data.recipients[0].name, 'Huda');
  const pid = r.data.results[0].product.id;
  assert.equal((await c.post('/api/wishlist', { productId: pid })).status, 200);
  assert.equal((await c.post('/api/wishlist', { productId: 'nope' })).status, 422);
  assert.equal((await c.get('/api/wishlist')).data.items.length, 1);
  let cart = (await c.post('/api/cart', { productId: pid, qty: 2 })).data.cart;
  assert.equal(cart.itemCount, 2); assert.equal(cart.totalSAR, Math.round(r.data.results[0].product.priceSAR * 2 * 100) / 100);
  cart = (await c.post('/api/cart', { productId: pid, qty: 1, set: true })).data.cart; assert.equal(cart.itemCount, 1);
  assert.equal(cart.retailers[0].retailer, r.data.results[0].product.retailer);
  const other = client(); await other.post('/api/auth/register', { name: 'Other', email: 'other@example.com', password: 'gift1234' });
  assert.equal((await other.get('/api/cart')).data.cart.itemCount, 0, 'accounts cannot see each other');
  assert.equal((await other.get('/api/wishlist')).data.items.length, 0);
  const dash = (await c.get('/api/dashboard')).data; assert.equal(dash.searches.length, 1); assert.equal(dash.recipients.length, 1);
  assert.equal((await c.del(`/api/history/searches/${r.data.searchId}`)).status, 200);
  assert.equal((await c.del(`/api/recipients/${r.data.recipientId}`)).status, 200);
  const del = (await c.del('/api/my-data')).data; assert.ok(del.deleted.cart >= 1 && del.deleted.saved >= 1);
  assert.equal((await c.del('/api/account')).status, 200);
  assert.equal(db.getUserByEmail('omar@example.com'), null);
  assert.equal((await c.get('/api/auth/me')).data.user, null);
});

test('TikTok analyzer: consent, English and Arabic negation, raw text not stored', async () => {
  const c = client(); const reg = await c.post('/api/auth/register', { name: 'Tik Tester', email: 'tt@example.com', password: 'gift1234' });
  assert.equal((await c.post('/api/tiktok/analyze', { captions: 'gym every day' })).status, 400);
  const captions = 'Leg day at the gym 💪 #gymtok\nMy film camera photos from AlUla 📸\nI really need a new camera lens\nمش بحب العطور أبداً';
  const a = (await c.post('/api/tiktok/analyze', { consent: true, captions })).data;
  assert.equal(a.ok, true); assert.equal(a.rawTextStored, false);
  assert.ok(a.profile.interests.includes('fitness') && a.profile.interests.includes('photography'));
  assert.ok(!a.profile.interests.includes('fragrance'), 'Arabic negated interest is not an interest');
  assert.ok(a.dislikes.includes('perfume') && a.avoid.includes('scent'));
  const stored = db.listAnalyses(`u:${reg.data.user.id}`)[0];
  assert.ok(!JSON.stringify(stored).includes('AlUla'), 'submitted captions are not stored verbatim');
  const prof = await c.post('/api/tiktok/analyze', { consent: true, urls: ['https://www.tiktok.com/@someone'] });
  assert.equal(prof.status, 422); assert.match(prof.data.sources[0].error, /Profile links cannot be read/);
  const ex = (await c.post('/api/tiktok/analyze', { consent: true, exportJson: JSON.stringify({ Video: { Videos: { VideoList: [{ Desc: 'pilates and matcha every morning' }] } } }) })).data;
  assert.ok(ex.ok && ex.profile.interests.includes('fitness'));
  const login = await fetch(`${url}/auth/tiktok/login`, { redirect: 'manual' }); assert.equal(login.status, 302); assert.match(login.headers.get('location'), /not_configured/);
});

test('research area is admin-only', async () => {
  const cust = client(); await cust.post('/api/auth/register', { name: 'Cust', email: 'cust@example.com', password: 'gift1234' });
  assert.equal((await cust.get('/api/research/evaluation')).status, 403);
  const adm = client(); const r = await adm.post('/api/auth/register', { name: 'Admin', email: 'admin@example.com', password: 'gift1234' });
  assert.equal(r.data.user.role, 'admin');
  const e = await adm.get('/api/research/evaluation'); assert.equal(e.status, 200);
  if (e.data.available) assert.ok(e.data.results.ranking.main.length >= 7);
  const ds = await adm.get('/api/research/dataset'); assert.ok(ds.data.shop.total >= 100);
});

test('errors: validation, size limit, unknown routes, wrong method, traversal', async () => {
  const c = client(); await c.post('/api/auth/register', { name: 'Err', email: 'err@example.com', password: 'gift1234' });
  assert.equal((await c.post('/api/recommend', { interests: [] })).status, 422);
  assert.equal((await c.post('/api/recommend', 'x'.repeat(40000))).status, 413);
  assert.equal((await c.post('/api/recommend', '{bad json')).status, 400);
  assert.equal((await fetch(`${url}/api/nope`)).status, 404);
  assert.equal((await fetch(`${url}/api/recommend`)).status, 405);
  assert.notEqual((await fetch(`${url}/..%2Fserver.js`)).status, 200);
});

test('legal pages: /privacy and /terms are public, complete without JavaScript, and match the API', async () => {
  const want = {
    privacy: ['Information we collect', 'Account and authentication information', 'Gift preferences and questionnaire answers', 'TikTok data we access',
      'How we process your information', 'Data storage and security', 'Third-party sharing', 'TikTok access tokens and how they are protected',
      'Data retention and deletion', 'Your rights and account deletion', 'Cookies and analytics', 'Contact'],
    terms: ['Acceptance of terms', 'Description of GiftCompass and its AI recommendations', 'User accounts', 'Acceptable use',
      'Disclaimer about AI-generated recommendations', 'Third-party services, including TikTok', 'Intellectual property', 'Limitation of liability',
      'Termination', 'Changes to these terms', 'Contact information']
  };
  for (const [doc, headings] of Object.entries(want)) {
    const res = await fetch(`${url}/${doc}`);                         // no cookie: public
    assert.equal(res.status, 200, doc);
    const html = await res.text();
    assert.match(html, /<meta name="robots" content="index, follow">/);
    assert.match(html, new RegExp(`data-legal="${doc}"`));
    for (const t of headings) assert.ok(html.includes(`</span> ${t.replace(/&/g, '&amp;')}</h2>`), `${doc}: missing section "${t}"`);
    const api = await (await fetch(`${url}/api/legal/${doc}`)).json();
    assert.equal(api.ok, true); assert.ok(html.includes(api.html), `${doc}: SSR and API text differ`);
    assert.doesNotMatch(html, /certified|ISO 27001|SOC 2|GDPR[- ]compliant|HIPAA/i, `${doc}: unverified compliance claim`);
  }
  const index = await (await fetch(`${url}/`)).text();
  assert.match(index, /href="\/privacy"/); assert.match(index, /href="\/terms"/);  // footer links
  assert.equal((await fetch(`${url}/api/legal/other`)).status, 404);
});
