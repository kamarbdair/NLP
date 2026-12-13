'use strict';
/* End-to-end over HTTP: accounts and sessions, protected routes, recommendations, wishlist, cart, recipients,
   privacy deletion, admin-only research, SEO endpoints and error handling. Commerce and consent: test/store.test.js. */
process.env.GC_DB_PATH = ':memory:';
process.env.ADMIN_EMAILS = 'admin@example.com';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const store = require('../src/store');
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

test('product catalogue: GiftCompass products, no retailer links, filters and facets', async () => {
  const all = (await (await fetch(`${url}/api/products`)).json());
  assert.ok(all.products.length >= 100);
  for (const p of all.products) {
    assert.ok(p.name && p.brand && p.image && p.priceSAR > 0 && p.stockStatus, p.id);
    for (const k of ['retailer', 'url', 'supplier', 'supplierUrl', 'costPrice', 'marketPrice', 'priceCheckedOn']) assert.ok(!(k in p), `${p.id} exposes ${k}`);
  }
  const f = await (await fetch(`${url}/api/products?brand=${encodeURIComponent(all.products[0].brand)}&max=5000&sort=price_asc`)).json();
  assert.ok(f.products.length > 0 && f.products.every((p) => p.brand === all.products[0].brand && p.priceSAR <= 5000));
  assert.ok(f.products.every((p, i, a) => i === 0 || a[i - 1].priceSAR <= p.priceSAR));
  assert.ok(all.facets.departments.some((d) => d.count > 0));
  const beauty = await (await fetch(`${url}/api/products?department=beauty`)).json(); assert.ok(beauty.products.every((p) => p.department === 'beauty'));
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
  const c = client(); await c.post('/api/auth/register', { name: 'Csrf Test', email: 'csrf@example.com', password: 'gift1234' });
  assert.equal((await c.post('/api/wishlist', { productId: 'jarir-619064' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.post('/api/wishlist', 'productId=jarir-619064', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 403);
});

test('recommendations, recipients, wishlist, cart, history and data deletion', async () => {
  const c = client(); await c.post('/api/auth/register', { name: 'Omar', email: 'omar@example.com', password: 'gift1234' });
  const r = await c.post('/api/recommend', { ...QUIZ, recipientName: 'Huda', saveRecipient: true, source: 'questionnaire' });
  assert.equal(r.status, 200); assert.ok(r.data.searchId && r.data.recipientId);
  assert.deepEqual(r.data.query.dislikeLemmas, ['perfume']);
  assert.ok(r.data.results.length >= 8 && r.data.results.every((x) => x.product.priceSAR <= 400 && x.product.stockStatus && !('url' in x.product) && !('retailer' in x.product)));
  assert.ok(!('params' in r.data), 'model parameters are hidden from customers');
  const rec = await c.get('/api/recipients'); assert.equal(rec.data.recipients[0].name, 'Huda');
  const pid = r.data.results[0].product.id;
  assert.equal((await c.post('/api/cart', { productId: pid, qty: 1 })).status, 409, 'cannot add an out-of-stock product');
  store.adjustStock(pid, { delta: 5, reason: 'received' }, 'test');
  assert.equal((await c.post('/api/wishlist', { productId: pid })).status, 200);
  assert.equal((await c.post('/api/wishlist', { productId: 'nope' })).status, 422);
  assert.equal((await c.get('/api/wishlist')).data.items.length, 1);
  let cart = (await c.post('/api/cart', { productId: pid, qty: 2 })).data.cart;
  assert.equal(cart.itemCount, 2); assert.equal(cart.totalSAR, Math.round(r.data.results[0].product.priceSAR * 2 * 100) / 100);
  cart = (await c.post('/api/cart', { productId: pid, qty: 1, set: true })).data.cart; assert.equal(cart.itemCount, 1);
  assert.equal((await c.post('/api/cart', { productId: pid, qty: 9, set: true })).status, 409, 'cannot exceed available stock');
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

test('TikTok: no buyer-side analysis or sign-in; only recipient-consented flows exist', async () => {
  const c = client(); await c.post('/api/auth/register', { name: 'Tik Tester', email: 'tt@example.com', password: 'gift1234' });
  assert.equal((await c.post('/api/tiktok/analyze', { consent: true, captions: 'gym every day' })).status, 404, 'buyers cannot analyse someone else\'s TikTok');
  const login = await fetch(`${url}/auth/tiktok/login`, { redirect: 'manual' }); assert.notEqual(login.status, 302);
  const st = await c.get('/api/tiktok/status'); assert.equal(st.data.loginKit.configured, false);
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
    privacy: ['Information we collect', 'Account and authentication information', 'Orders, payment and delivery', 'Gift preferences and questionnaire answers',
      'TikTok consent requests', 'How we process your information', 'Data storage and security', 'Who else receives data', 'Data retention and deletion',
      'Your rights and account deletion', 'Cookies and analytics', 'Contact'],
    terms: ['Acceptance of terms', 'Who we are and what we sell', 'Prices, availability and orders', 'Payment', 'Delivery and gift wrapping',
      'Cancellations, returns and refunds', 'Membership', 'TikTok gift requests', 'Accounts and acceptable use', 'Liability', 'Governing law', 'Changes to these terms', 'Contact information']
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
    assert.doesNotMatch(html, /certified|ISO 27001|SOC 2|GDPR[- ]compliant|HIPAA|PCI[- ]DSS compliant/i, `${doc}: unverified compliance claim`);
    assert.doesNotMatch(html, /Buy from retailer|affiliate link|referral link|commission/i, `${doc}: retailer/affiliate wording`);
  }
  const index = await (await fetch(`${url}/`)).text();
  assert.match(index, /href="\/privacy"/); assert.match(index, /href="\/terms"/);  // footer links
  assert.equal((await fetch(`${url}/api/legal/other`)).status, 404);
});
