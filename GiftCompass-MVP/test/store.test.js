'use strict';
/* Retail flows over HTTP: catalogue privacy, cart, checkout totals, sandbox and Moyasar payments (mocked HTTP), webhooks,
   stock reservation and overselling, idempotency, expiry, membership and promotions, order management, admin access,
   account deletion; and the TikTok consent system (in-app and email invitations, decline, expiry, single-use tokens,
   guest flow, review, revoke, OAuth with a mocked TikTok, buyer anonymity and data minimisation). */
const os = require('os'); const fs = require('fs'); const path = require('path');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-outbox-'));
Object.assign(process.env, { GC_DB_PATH: ':memory:', ADMIN_EMAILS: 'boss@example.com', PAYMENT_PROVIDER: 'test', EMAIL_TRANSPORT: 'outbox', GC_OUTBOX_DIR: OUT, GC_EMBEDDINGS: 'off' });
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const store = require('../src/store');
const orders = require('../src/orders');
const payments = require('../src/payments');
const consent = require('../src/consent');
const { server, start } = require('../server');

let url;
let ipSeq = 0;
function client() {
  let cookies = {}; const ip = `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;   // sign-up limits are per address
  const req = async (method, p, body, extra = {}) => {
    const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(url + p, { method, redirect: 'manual', headers: { ...(body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), 'X-Forwarded-For': ip, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie ? res.headers.getSetCookie() : []) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i); const v = kv.slice(i + 1); if (v) cookies[k] = v; else delete cookies[k]; }
    let data = null; try { data = await res.clone().json(); } catch { /* not JSON */ }
    return { status: res.status, data, res };
  };
  return { get: (p) => req('GET', p), post: (p, b) => req('POST', p, b ?? {}), del: (p) => req('DELETE', p), cookies: () => cookies };
}
let n = 0;
async function user(name = 'Customer') { const c = client(); const email = `u${++n}@example.com`; const r = await c.post('/api/auth/register', { name, email, password: 'gift1234' }); c.user = r.data.user; c.email = email; return c; }
async function admin() { const c = client(); const r = await c.post('/api/auth/register', { name: 'Boss', email: 'boss@example.com', password: 'gift1234' }); if (r.status !== 201) await c.post('/api/auth/login', { email: 'boss@example.com', password: 'gift1234' }); return c; }
const pickProduct = (minPrice = 0, skip = 0) => store.listRows().filter((r) => r.price >= minPrice * 100).sort((a, b) => a.price - b.price)[skip];
const stock = (id, qty) => store.adjustStock(id, { delta: qty, reason: 'received' }, 'test');
const ADDR = { name: 'Sara', phone: '0551112222', city: 'Riyadh', district: 'Al Olaya', street: 'King Fahd Road 123', postalCode: '12345' };
const order = (extra = {}) => ({ idempotencyKey: `k-${Math.random().toString(36).slice(2, 12)}`, contact: { name: 'Omar Test', email: 'omar@example.com', phone: '0551234567' }, address: ADDR, acceptTerms: true, ...extra });
const sigOf = (redirect) => new URL(redirect, 'http://x').searchParams.get('sig');
const refOf = (redirect) => redirect.split('/pay/test/')[1].split('?')[0];
async function pay(c, r, outcome = 'approve') { return c.post(`/api/payments/test/${refOf(r.data.redirectUrl)}`, { sig: sigOf(r.data.redirectUrl), outcome }); }
const row = (id) => store.getRow(id);
const outbox = () => fs.readdirSync(OUT).map((f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')));

test.before(async () => { await start(0); url = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); fs.rmSync(OUT, { recursive: true, force: true }); });

test('Saudi phone and address validation', () => {
  for (const ok of ['0551234567', '+966551234567', '966 55 123 4567', '٠٥٥١٢٣٤٥٦٧', '551234567']) assert.equal(store.normSaudiMobile(ok), '+966551234567', ok);
  for (const bad of ['0451234567', '12345', '+971551234567', '', null]) assert.equal(store.normSaudiMobile(bad), null, String(bad));
  assert.deepEqual(store.validateAddress({ ...ADDR }).errors, []);
  assert.ok(store.validateAddress({ ...ADDR, postalCode: '123' }).errors.length);
  assert.ok(store.validateAddress({ ...ADDR, shortAddress: 'XX12' }).errors.length);
});

test('catalogue never exposes cost, supplier or retailer links; product pages say sold by GiftCompass', async () => {
  const p = pickProduct(0); store.upsertProduct({ costPrice: 10 }, 'test', p.id);
  const r = await (await fetch(`${url}/api/products/${encodeURIComponent(p.id)}`)).json();
  for (const k of ['costPrice', 'supplier', 'supplierUrl', 'marketPrice', 'url', 'retailer']) assert.ok(!(k in r.product), k);
  const html = await (await fetch(`${url}/gifts/${encodeURIComponent(p.id)}`)).text();
  assert.match(html, /"seller":\{"@type":"Organization","name":"GiftCompass"/); assert.doesNotMatch(html, /Buy from retailer|retailer's website/i);
  const cfg = await (await fetch(`${url}/api/store/config`)).json(); assert.equal(cfg.payment.provider, 'test'); assert.ok(cfg.wraps.length && cfg.zones.length && cfg.tiers.length);
});

test('checkout: server-side totals, validation, sandbox payment, stock commit, invoice and isolation', async () => {
  const c = await user('Omar'); const other = await user('Other');
  const p = pickProduct(160); stock(p.id, 5);
  assert.equal((await c.post('/api/cart', { productId: p.id, qty: 2 })).status, 200);
  const q = (await c.post('/api/checkout/quote', { city: 'Riyadh', wrapId: 'signature' })).data.quote;
  const merch = Math.round(store.effectivePrice(p) * 2) / 100;
  assert.equal(q.merchandiseSAR, merch); assert.equal(q.wrapFeeSAR, 15);
  assert.equal(q.shippingSAR, merch >= 300 ? 0 : 25, 'zone fee with free-delivery threshold');
  assert.equal(q.totalSAR, Math.round((merch + 15 + q.shippingSAR) * 100) / 100, 'VAT-inclusive total');
  assert.equal(q.vatSAR, Math.round((q.totalSAR * 0.15 / 1.15) * 100) / 100);
  assert.equal((await c.post('/api/checkout/quote', { city: 'Tabuk' })).data.quote.zone.name !== undefined, true, 'other cities fall back to the national zone');

  assert.equal((await c.post('/api/checkout/place', order({ acceptTerms: false }))).status, 422);
  assert.equal((await c.post('/api/checkout/place', order({ contact: { name: 'O', email: 'x', phone: '123' } }))).status, 422);
  assert.equal((await c.post('/api/checkout/place', order({ expectedTotalSAR: q.totalSAR + 1, gift: { wrapId: 'signature' } }))).data.priceChanged, true);

  const body = order({ gift: { wrapId: 'signature', message: 'Happy graduation!', recipientName: 'Huda' }, expectedTotalSAR: q.totalSAR });
  const placed = await c.post('/api/checkout/place', body);
  assert.equal(placed.status, 201); assert.equal(placed.data.order.status, 'pending_payment'); assert.equal(placed.data.order.totalSAR, q.totalSAR);
  assert.match(placed.data.redirectUrl, /^\/pay\/test\//);
  assert.equal(row(p.id).reserved, 2, 'stock reserved while paying');
  const again = await c.post('/api/checkout/place', body); assert.equal(again.data.duplicate, true); assert.equal(again.data.order.number, placed.data.order.number, 'idempotent');
  const num = placed.data.order.number;

  // returning from the payment page does not mark the order paid
  assert.equal((await c.post(`/api/orders/${num}/verify-payment`)).data.state, 'pending');
  assert.equal((await c.post(`/api/payments/test/${refOf(placed.data.redirectUrl)}`, { sig: 'forged', outcome: 'approve' })).status, 403);
  assert.equal((await other.post(`/api/payments/test/${refOf(placed.data.redirectUrl)}`, { sig: sigOf(placed.data.redirectUrl), outcome: 'approve' })).status, 404);
  assert.equal((await pay(c, placed)).data.state, 'paid');
  const o = (await c.get(`/api/orders/${num}`)).data.order;
  assert.equal(o.status, 'paid'); assert.equal(o.testMode, true); assert.equal(o.gift.message, 'Happy graduation!');
  assert.equal(row(p.id).stock, 3); assert.equal(row(p.id).reserved, 0);
  assert.equal((await c.get('/api/cart')).data.cart.itemCount, 0, 'cart cleared after payment');
  assert.ok((await c.get('/api/notifications')).data.items.some((x) => x.title.includes(num)));
  assert.ok(outbox().some((m) => m.template === 'order_confirmation' && m.to === 'omar@example.com'));
  assert.equal((await other.get(`/api/orders/${num}`)).status, 404, 'orders are private');
  const inv = await fetch(`${url}/orders/${num}/invoice`, { headers: { Cookie: Object.entries(c.cookies()).map(([k, v]) => `${k}=${v}`).join('; ') } });
  assert.equal(inv.status, 200); const ih = await inv.text(); assert.match(ih, /not a tax invoice|TEST/i);
  assert.equal((await fetch(`${url}/orders/${num}/invoice`)).status, 404);
});

test('stock: no overselling, reservations expire, declined payments release stock', async () => {
  const p = pickProduct(50, 3); stock(p.id, 1);
  const a = await user(); const b = await user();
  await a.post('/api/cart', { productId: p.id, qty: 1 }); await b.post('/api/cart', { productId: p.id, qty: 1 });
  const ra = await a.post('/api/checkout/place', order()); assert.equal(ra.status, 201);
  const rb = await b.post('/api/checkout/place', order()); assert.equal(rb.status, 409, 'second buyer cannot reserve the last unit');
  assert.equal((await b.post('/api/cart', { productId: p.id, qty: 1, set: true })).status, 409);
  // declined payment releases the unit
  assert.equal((await pay(a, ra, 'decline')).data.state, 'failed');
  assert.equal(row(p.id).reserved, 0); assert.equal((await a.get(`/api/orders/${ra.data.order.number}`)).data.order.status, 'cancelled');
  // expiry releases the unit
  const rb2 = await b.post('/api/checkout/place', order()); assert.equal(rb2.status, 201); assert.equal(row(p.id).reserved, 1);
  db.run("UPDATE orders SET reserved_until = '2000-01-01T00:00:00.000Z' WHERE number = ?", [rb2.data.order.number]);
  assert.equal(orders.sweepExpired(), 1); assert.equal(row(p.id).reserved, 0);
  assert.equal((await b.get(`/api/orders/${rb2.data.order.number}`)).data.order.status, 'cancelled');
  // concurrent checkouts for the last unit: exactly one succeeds
  const c1 = await user(); const c2 = await user(); await c1.post('/api/cart', { productId: p.id, qty: 1 }); await c2.post('/api/cart', { productId: p.id, qty: 1 });
  const both = await Promise.all([c1.post('/api/checkout/place', order()), c2.post('/api/checkout/place', order())]);
  assert.deepEqual(both.map((x) => x.status).sort(), [201, 409]);
  assert.ok(row(p.id).stock - row(p.id).reserved >= 0);
});

test('Moyasar (mocked HTTP): hosted invoice, server-side verification, webhook secret, amount mismatch', async () => {
  Object.assign(process.env, { PAYMENT_PROVIDER: 'moyasar', MOYASAR_SECRET_KEY: 'sk_test_dummy', MOYASAR_WEBHOOK_SECRET: 'whsec_test' });
  const calls = []; let invoice = null; let reportAmount = null;
  payments._fetch = async (u, opts) => {
    calls.push({ u, method: opts.method, auth: opts.headers.Authorization });
    if (opts.method === 'POST' && u.endsWith('/invoices')) { const b = JSON.parse(opts.body); invoice = { id: `inv_${calls.length}`, status: 'initiated', amount: b.amount, currency: b.currency, url: `https://checkout.moyasar.com/invoices/inv_${calls.length}`, payments: [] }; return new Response(JSON.stringify(invoice), { status: 201 }); }
    if (u.includes('/invoices/')) { const paid = reportAmount != null; return new Response(JSON.stringify({ ...invoice, status: paid ? 'paid' : 'initiated', payments: paid ? [{ id: 'pay_1', status: 'paid', amount: reportAmount, currency: 'SAR', source: { type: 'creditcard', company: 'mada' } }] : [] }), { status: 200 }); }
    return new Response('{}', { status: 404 });
  };
  try {
    const c = await user(); const p = pickProduct(80, 5); stock(p.id, 3); await c.post('/api/cart', { productId: p.id, qty: 1 });
    const r = await c.post('/api/checkout/place', order()); assert.equal(r.status, 201);
    assert.match(r.data.redirectUrl, /^https:\/\/checkout\.moyasar\.com\/invoices\//);
    assert.equal(calls[0].auth, `Basic ${Buffer.from('sk_test_dummy:').toString('base64')}`);
    const num = r.data.order.number; const total = Math.round(r.data.order.totalSAR * 100);
    assert.equal(invoice.amount, total, 'amount sent in halalas');
    assert.equal((await c.post(`/api/orders/${num}/verify-payment`)).data.state, 'pending', 'unpaid invoice is not marked paid');
    assert.equal((await c.post('/api/payments/moyasar/webhook', { id: 'evt1', secret_token: 'wrong', data: { invoice_id: invoice.id } })).status, 401);
    reportAmount = total - 100;                                       // provider reports less than the order total
    await c.post('/api/payments/moyasar/webhook', { id: 'evt2', secret_token: 'whsec_test', data: { invoice_id: invoice.id } });
    assert.equal((await c.get(`/api/orders/${num}`)).data.order.status, 'pending_payment', 'amount mismatch is not accepted');
    reportAmount = total;
    const w = await c.post('/api/payments/moyasar/webhook', { id: 'evt3', secret_token: 'whsec_test', data: { invoice_id: invoice.id } });
    assert.equal(w.data.state, 'paid');
    assert.equal((await c.post('/api/payments/moyasar/webhook', { id: 'evt3', secret_token: 'whsec_test', data: { invoice_id: invoice.id } })).data.duplicate, true);
    const o = (await c.get(`/api/orders/${num}`)).data.order; assert.equal(o.status, 'paid'); assert.equal(o.testMode, true, 'sk_test key = test mode');
    assert.match(o.payment.method, /mada/);
    assert.ok(!JSON.stringify(db.all('SELECT * FROM payments')).match(/\b\d{16}\b/), 'no card numbers stored');
  } finally { payments._fetch = null; Object.assign(process.env, { PAYMENT_PROVIDER: 'test', MOYASAR_SECRET_KEY: '', MOYASAR_WEBHOOK_SECRET: '' }); }
});

test('payments not configured: checkout is refused honestly', async () => {
  process.env.PAYMENT_PROVIDER = '';
  try {
    const c = await user(); const p = pickProduct(20, 7); stock(p.id, 1); const before = row(p.id).reserved; await c.post('/api/cart', { productId: p.id, qty: 1 });
    const r = await c.post('/api/checkout/place', order()); assert.equal(r.status, 503); assert.match(r.data.errors[0], /not set up/);
    assert.equal(row(p.id).reserved, before, 'nothing reserved');
  } finally { process.env.PAYMENT_PROVIDER = 'test'; }
});

test('order management, membership tiers, member discount vs promo (no stacking), refunds', async () => {
  const boss = await admin(); const c = await user('Member');
  const cust = await user(); assert.equal((await cust.get('/api/admin/overview')).status, 403); assert.equal((await cust.post('/api/admin/products', { name: 'x' })).status, 403);
  assert.equal((await client().get('/api/admin/orders')).status, 401);
  const p = pickProduct(0, 9); store.upsertProduct({ price: 2100, status: 'active' }, 'test', p.id); stock(p.id, 4);
  assert.equal((await c.get('/api/membership')).data.membership.tier.code, 'silver');
  await c.post('/api/cart', { productId: p.id, qty: 1 }); const r = await c.post('/api/checkout/place', order()); await pay(c, r);
  const id = r.data.order.id;
  assert.equal((await c.get('/api/membership')).data.membership.tier.code, 'silver', 'paid but undelivered orders do not count yet');
  assert.equal((await boss.post(`/api/admin/orders/${id}/status`, { status: 'shipped' })).status, 200);
  assert.equal((await boss.post(`/api/admin/orders/${id}/status`, { status: 'processing' })).status, 409, 'status only moves forward');
  await boss.post(`/api/admin/orders/${id}/tracking`, { providerId: 'manual', trackingNumber: 'TRK123' });
  await boss.post(`/api/admin/orders/${id}/status`, { status: 'delivered' });
  const o = (await c.get(`/api/orders/${r.data.order.number}`)).data.order; assert.equal(o.status, 'delivered'); assert.equal(o.trackingNumber, 'TRK123');
  assert.ok(o.events.map((e) => e.status).includes('shipped'));
  const m = (await c.get('/api/membership')).data.membership; assert.equal(m.tier.code, 'gold'); assert.equal(m.qualifyingSpendSAR, 2100);
  // next purchase: gold 5% applies automatically; a 10% code beats it; they never stack
  const p2 = pickProduct(200, 2); stock(p2.id, 2); await c.post('/api/cart', { productId: p2.id, qty: 1 });
  let q = (await c.post('/api/checkout/quote', { city: 'Riyadh' })).data.quote;
  assert.equal(q.discountSAR, Math.round(store.effectivePrice(p2) * 0.05) / 100); assert.match(q.discountLabel, /Gold/);
  assert.equal((await boss.post('/api/admin/promotions', { code: 'GIFT10', type: 'percent', value: 10, maxUsesPerUser: 1 })).status, 200);
  q = (await c.post('/api/checkout/quote', { city: 'Riyadh', promoCode: 'gift10' })).data.quote;
  assert.equal(q.discountSAR, Math.round(store.effectivePrice(p2) * 0.10) / 100); assert.match(q.discountLabel, /GIFT10/); assert.ok(q.promo.note);
  assert.equal((await c.post('/api/checkout/quote', { promoCode: 'NOPE' })).data.quote.promo.valid, false);
  // refund removes the spend from membership
  assert.equal((await boss.post(`/api/admin/orders/${id}/refund`, { restock: true, reason: 'test' })).status, 200);
  assert.equal(row(p.id).stock, 4, 'restocked'); assert.equal((await c.get('/api/membership')).data.membership.tier.code, 'silver');
  const ov = (await boss.get('/api/admin/overview')).data.analytics; assert.ok(ov.totals.paidOrders >= 1); assert.equal(typeof ov.totals.revenueSAR, 'number');
  const ap = (await boss.get('/api/admin/products')).data.products.find((x) => x.id === p.id); assert.equal(ap.price, 2100); assert.ok('costPrice' in ap && 'supplier' in ap);
  assert.equal((await boss.post(`/api/admin/products/${encodeURIComponent(p.id)}/stock`, { delta: -99, reason: 'damaged' })).status, 422, 'stock cannot go negative');
});

test('account deletion keeps anonymised tax records and is blocked while an order is in progress', async () => {
  const c = await user('Leaving'); const p = pickProduct(30, 11); stock(p.id, 2);
  await c.post('/api/cart', { productId: p.id, qty: 1 }); const r = await c.post('/api/checkout/place', order()); await pay(c, r);
  assert.equal((await c.del('/api/account')).status, 409);
  const boss = await admin(); await boss.post(`/api/admin/orders/${r.data.order.id}/status`, { status: 'delivered' });
  assert.equal((await c.del('/api/account')).status, 200);
  const o = orders.getOrder(r.data.order.id); assert.ok(o, 'order kept'); assert.match(o.user_id, /^deleted:/);
  assert.doesNotMatch(o.contact_json + o.shipping_json, /omar@example\.com|0551|King Fahd/);
});

/* ---------------- TikTok consent ---------------- */
test('consent in-app: notification, anonymity, decline blocks repeats, accept → review → recommendations, revoke', async () => {
  const buyer = await user('Buyer Name'); const rec = await user('Recipient');
  const mid = rec.user.membershipId; assert.match(mid, /^GC\d{10}$/);
  const base = { identifierType: 'member', identifier: mid, minBudget: 0, maxBudget: 1000, occasion: 'birthday', nickname: 'Rec' };
  assert.equal((await buyer.post('/api/consent/requests', base)).status, 422, 'attestation required');
  assert.equal((await buyer.post('/api/consent/requests', { ...base, identifier: 'GC0000000000', attest: true })).status, 404);
  assert.equal((await buyer.post('/api/consent/requests', { ...base, identifier: buyer.user.membershipId, attest: true })).status, 422, 'not yourself');
  const r1 = await buyer.post('/api/consent/requests', { ...base, attest: true }); assert.equal(r1.status, 201);
  assert.equal((await buyer.post('/api/consent/requests', { ...base, attest: true })).status, 409, 'one open request per person');
  const notes = (await rec.get('/api/notifications')).data.items; assert.equal(notes[0].title, 'Someone is trying to find the perfect gift for you!');
  const view = (await rec.get(`/api/consent/${r1.data.request.id}`)).data.request;
  assert.equal(view.anonymous, true); assert.equal(view.from, null); assert.ok(!JSON.stringify(view).includes('Buyer Name'), 'anonymous buyer not revealed');
  assert.equal((await buyer.get(`/api/consent/${r1.data.request.id}`)).status, 404, 'buyer cannot open the recipient view');
  // decline → buyer cannot ask again
  assert.equal((await rec.post(`/api/consent/${r1.data.request.id}/respond`, { decision: 'decline' })).data.request.status, 'declined');
  assert.equal((await buyer.post('/api/consent/requests', { ...base, attest: true })).status, 409);
  // another buyer, not anonymous, accepted
  const b2 = await user('Layla Second');
  const r2 = await b2.post('/api/consent/requests', { ...base, attest: true, anonymous: false }); const id = r2.data.request.id;
  assert.equal((await rec.get(`/api/consent/${id}`)).data.request.from, 'Layla');
  assert.equal((await rec.post(`/api/consent/${id}/data`, { interests: ['beauty'] })).status, 409, 'no data before accepting');
  assert.equal(consent.startOAuth(consent.get(id)).error !== undefined, true, 'no TikTok authorisation before accepting');
  await rec.post(`/api/consent/${id}/respond`, { decision: 'accept' });
  const d = await rec.post(`/api/consent/${id}/data`, { interests: ['beauty', 'reading'], captions: 'my skincare routine every night #skincare and a new book every week' });
  assert.equal(d.status, 200); assert.equal(d.data.rawTextStored, false); assert.ok(d.data.request.detected.includes('beauty'));
  assert.ok(!JSON.stringify(db.all('SELECT * FROM consent_requests')).includes('skincare routine'), 'raw text discarded');
  let bv = (await b2.get('/api/consent/requests')).data.requests[0];
  assert.equal(bv.status, 'awaiting_review'); assert.equal(bv.recommendations.length, 0); assert.ok(!('detected' in bv) && !('interests' in bv) && !('sources' in bv), 'buyer never sees raw signals');
  const conf = await rec.post(`/api/consent/${id}/confirm`, { interests: ['beauty'] }); assert.equal(conf.data.request.status, 'completed');
  bv = (await b2.get('/api/consent/requests')).data.requests[0];
  assert.ok(bv.recommendations.length > 0 && bv.recommendations.every((x) => x.product.priceSAR <= 1000 && x.reasons.length));
  assert.ok(!JSON.stringify(bv).match(/reading|Recipient|u\d+@example/), 'only approved interests used; no recipient identity');
  assert.ok((await b2.get('/api/notifications')).data.items.some((x) => /ready/.test(x.title)));
  await rec.post(`/api/consent/${id}/revoke`);
  assert.equal((await b2.get('/api/consent/requests')).data.requests[0].recommendations.length, 0, 'revoking removes recommendations');
});

test('consent by email: contact not stored, single-use expiring link, guest accept, manage link, expiry', async () => {
  const buyer = await user('Email Buyer');
  const contact = 'friend.person@example.org';
  const r = await buyer.post('/api/consent/requests', { identifierType: 'email', identifier: contact, attest: true, minBudget: 100, maxBudget: 500, nickname: 'Friend' });
  assert.equal(r.status, 201); assert.equal(r.data.request.channel, 'email');
  assert.ok(!JSON.stringify(db.all('SELECT * FROM consent_requests')).includes(contact), 'recipient contact is not stored');
  assert.ok(!JSON.stringify(db.all('SELECT * FROM message_log')).includes(contact), 'message log is masked');
  const mail = outbox().find((m) => m.template === 'consent_invite' && m.to === contact); assert.ok(mail);
  assert.match(mail.text, /Someone has a surprise planned for you!/); assert.match(mail.text, /remain anonymous/); assert.doesNotMatch(mail.text, /Email Buyer/);
  const token = mail.text.match(/\/consent\/([\w-]{20,80})/)[1];
  assert.equal((await fetch(`${url}/api/consent/public/${token}x`)).status, 404);
  const pv = await (await fetch(`${url}/api/consent/public/${token}`)).json(); assert.equal(pv.request.status, 'viewed');
  const guest = client(); const acc = await guest.post(`/api/consent/public/${token}/respond`, { decision: 'accept' });
  assert.equal(acc.status, 200); assert.ok(guest.cookies().gc_consent); assert.match(acc.data.manageUrl, /\/consent\/manage\//);
  assert.equal((await client().post(`/api/consent/public/${token}/respond`, { decision: 'decline' })).status, 410, 'invitation link is single use');
  assert.equal((await client().get(`/api/consent/${acc.data.request.id}`)).status, 404, 'others cannot act as the recipient');
  assert.equal((await guest.post(`/api/consent/${acc.data.request.id}/data`, { interests: ['coffee'] })).status, 200);
  assert.equal((await guest.post(`/api/consent/${acc.data.request.id}/confirm`, { interests: ['coffee', 'gaming'] })).status, 200, 'unknown interests are ignored');
  const manage = acc.data.manageUrl.split('/consent/manage/')[1];
  assert.equal((await client().post(`/api/consent/manage/${manage}/revoke`)).data.request.status, 'revoked');
  assert.equal((await client().del(`/api/consent/manage/${manage}`)).status, 200); assert.equal(consent.get(acc.data.request.id), null);
  // expiry
  const r2 = await buyer.post('/api/consent/requests', { identifierType: 'email', identifier: 'other.person@example.org', attest: true, minBudget: 0, maxBudget: 300 });
  const t2 = outbox().find((m) => m.to === 'other.person@example.org').text.match(/\/consent\/([\w-]{20,80})/)[1];
  db.run("UPDATE consent_requests SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", [r2.data.request.id]);
  assert.equal((await fetch(`${url}/api/consent/public/${t2}`)).status, 410, 'expired link');
  assert.equal((await buyer.get('/api/consent/requests')).data.requests.find((x) => x.id === r2.data.request.id).status, 'expired');
  // decline with global opt-out: nobody can invite this address again
  const r3 = await buyer.post('/api/consent/requests', { identifierType: 'email', identifier: 'no.thanks@example.org', attest: true, minBudget: 0, maxBudget: 300 });
  const t3 = outbox().find((m) => m.to === 'no.thanks@example.org').text.match(/\/consent\/([\w-]{20,80})/)[1];
  assert.equal(r3.status, 201); await client().post(`/api/consent/public/${t3}/respond`, { decision: 'decline', optOutAll: true });
  const other = await user();
  assert.equal((await other.post('/api/consent/requests', { identifierType: 'email', identifier: 'No.Thanks@example.org', attest: true, minBudget: 0, maxBudget: 300 })).status, 409);
});

test('consent channels without providers are refused honestly; WhatsApp stays off', async () => {
  const b = await user();
  const sms = await b.post('/api/consent/requests', { identifierType: 'phone', identifier: '0551239999', channel: 'sms', attest: true, minBudget: 0, maxBudget: 300 });
  assert.equal(sms.status, 503);
  const ch = (await b.get('/api/consent/channels')).data; assert.equal(ch.whatsapp.available, false); assert.equal(ch.sms.available, false); assert.equal(ch.email.available, true);
});

test('TikTok Login Kit (mocked TikTok): only after consent, token encrypted then revoked and deleted', async () => {
  Object.assign(process.env, { TIKTOK_CLIENT_KEY: 'ck_test', TIKTOK_CLIENT_SECRET: 'cs_test', TIKTOK_REDIRECT_URI: 'https://example.com/auth/tiktok/callback' });
  try {
    const buyer = await user(); const rec = await user('TT Recipient');
    const id = (await buyer.post('/api/consent/requests', { identifierType: 'member', identifier: rec.user.membershipId, attest: true, minBudget: 0, maxBudget: 2000 })).data.request.id;
    const blocked = await fetch(`${url}/auth/tiktok/consent/${id}`, { redirect: 'manual', headers: { Cookie: `gc_session=${rec.cookies().gc_session}` } });
    assert.match(blocked.headers.get('location'), /tiktok=unavailable/, 'no authorisation before accepting');
    await rec.post(`/api/consent/${id}/respond`, { decision: 'accept' });
    const go = await fetch(`${url}/auth/tiktok/consent/${id}`, { redirect: 'manual', headers: { Cookie: `gc_session=${rec.cookies().gc_session}` } });
    const loc = new URL(go.headers.get('location')); assert.equal(loc.host, 'www.tiktok.com'); assert.equal(loc.searchParams.get('scope'), 'user.info.basic,video.list');
    const state = loc.searchParams.get('state');
    const seen = []; let storedDuring = null;
    const fake = async (u, opts) => {
      seen.push(u);
      if (u.includes('/oauth/token/')) return new Response(JSON.stringify({ access_token: 'act.SECRET', refresh_token: 'rft.SECRET', scope: 'user.info.basic,video.list', expires_in: 7200, open_id: 'oid' }));
      if (u.includes('/video/list/')) { storedDuring = db.one('SELECT * FROM tiktok_grants WHERE consent_id = ?', [id]); return new Response(JSON.stringify({ data: { videos: [{ title: 'Morning gym session #fitness', video_description: 'leg day' }] }, error: { code: 'ok' } })); }
      if (u.includes('/oauth/revoke/')) return new Response('{}');
      return new Response('{}', { status: 404 });
    };
    assert.equal((await consent.finishOAuth({ code: 'c', state: 'forged' }, null, { fetchImpl: fake })).ok, false);
    const out = await consent.finishOAuth({ code: 'c', state }, require('../server').getCatalog(), { fetchImpl: fake });
    assert.equal(out.ok, true, out.error); assert.equal(out.videos, 1);
    assert.ok(storedDuring && !storedDuring.access_token_enc.includes('SECRET'), 'token encrypted at rest');
    assert.ok(seen.some((u) => u.includes('/oauth/revoke/')), 'token revoked at TikTok');
    assert.equal(db.one('SELECT COUNT(*) AS n FROM tiktok_grants').n, 0, 'token deleted after the one read');
    const v = (await rec.get(`/api/consent/${id}`)).data.request;
    assert.deepEqual(v.grantedScopes, ['user.info.basic', 'video.list']); assert.equal(v.status, 'awaiting_review'); assert.ok(v.sources.some((s) => /reposts/.test(s.note)));
    assert.equal((await consent.finishOAuth({ code: 'c', state }, null, { fetchImpl: fake })).ok, false, 'state is single use');
  } finally { for (const k of ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI']) delete process.env[k]; }
});
