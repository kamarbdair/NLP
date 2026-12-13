'use strict';
/* Demo mode (GC_DEMO=1), as deployed for the public demonstration: demonstration stock on every product, simulated
   payments even with NODE_ENV=production, simulated (not delivered) email, the shared demo admin account with masked
   customer data, and admin stock changes that the demo seeding never overwrites. */
const crypto = require('crypto');
const PW = 'demo-test-password-123';
const SALT = crypto.randomBytes(16);
const HASH = `scrypt$16384$8$1$${SALT.toString('base64')}$${crypto.scryptSync(PW, SALT, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
// set before any src/ module is loaded: src/db.js reads GC_DB_PATH at require time
Object.assign(process.env, { GC_DB_PATH: ':memory:', GC_DEMO: '1', NODE_ENV: 'production', PAYMENT_PROVIDER: '', GC_EMBEDDINGS: 'off', GC_DEMO_ADMIN_HASH: HASH, GC_SECRET_KEY: crypto.randomBytes(32).toString('hex') });
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const store = require('../src/store');
const demo = require('../src/demo');
const { server, start } = require('../server');

let url; let ipSeq = 0;
function client() {
  let cookies = {}; const ip = `10.9.0.${++ipSeq}`;
  const req = async (method, p, body) => {
    const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(url + p, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), 'X-Forwarded-For': ip }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i); const v = kv.slice(i + 1); if (v) cookies[k] = v; else delete cookies[k]; }
    let data = null; try { data = await res.clone().json(); } catch { /* not JSON */ }
    return { status: res.status, data };
  };
  return { get: (p) => req('GET', p), post: (p, b) => req('POST', p, b ?? {}), del: (p) => req('DELETE', p) };
}
// production cookies are Secure; tell the server the request came over HTTPS through the proxy
const origFetch = globalThis.fetch;
globalThis.fetch = (u, o = {}) => origFetch(u, { ...o, headers: { ...(o.headers || {}), 'X-Forwarded-Proto': 'https' } });
const ADDR = { name: 'Sara', phone: '0551112222', city: 'Jeddah', district: 'Al Rawdah', street: 'Prince Sultan Road 9', postalCode: '23435' };
const order = (extra = {}) => ({ idempotencyKey: `k-${Math.random().toString(36).slice(2, 12)}`, contact: { name: 'Visitor', email: 'visitor@example.com', phone: '0551234567' }, address: ADDR, acceptTerms: true, ...extra });
const sigOf = (r) => new URL(r, 'http://x').searchParams.get('sig'); const refOf = (r) => r.split('/pay/test/')[1].split('?')[0];

test.before(async () => { await start(0); url = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());

test('every active product has demonstration stock, recorded as demo inventory', () => {
  const rows = store.listRows();
  assert.equal(rows.length, 128);
  assert.ok(rows.every((r) => store.available(r) > 0), 'no product is out of stock');
  assert.ok(rows.some((r) => store.stockStatus(r) === 'low_stock') && rows.some((r) => store.stockStatus(r) === 'in_stock'));
  assert.equal(db.one("SELECT COUNT(*) AS n FROM stock_movements WHERE reason = 'demo_seed'").n, 128);
  assert.equal(demo.seedStock(), 0, 're-running the seed adds nothing');
  assert.ok(rows.every((r) => r.cost_price > 0 && r.cost_price < r.price), 'demo cost prices'); assert.equal(demo.seedCosts(), 0, 'cost seeding runs once');
});

test('visitor journey: browse, cart, wrap + message, simulated payment success and failure, order history', async () => {
  const c = client(); const reg = await c.post('/api/auth/register', { name: 'Visitor', email: 'v1@example.com', password: 'gift12345' }); assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const cfg = (await c.get('/api/store/config')).data; assert.equal(cfg.demo.enabled, true); assert.equal(cfg.payment.provider, 'test'); assert.equal(cfg.payment.demo, true);
  const p = (await c.get('/api/products?q=coffee')).data.products[0]; assert.ok(p.available > 0);
  assert.equal((await c.post('/api/cart', { productId: p.id, qty: 1 })).status, 200);
  const r = await c.post('/api/checkout/place', order({ gift: { wrapId: 'signature', message: 'Happy birthday!', cardFrom: 'Omar' } }));
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.order.testMode, true);
  const before = store.getRow(p.id);
  const ok = await c.post(`/api/payments/test/${refOf(r.data.redirectUrl)}`, { sig: sigOf(r.data.redirectUrl), outcome: 'approve' }); assert.equal(ok.status, 200);
  const o = (await c.get(`/api/orders/${r.data.order.number}`)).data.order; assert.equal(o.status, 'paid'); assert.ok(o.wrapFeeSAR > 0);
  assert.equal(store.getRow(p.id).stock, before.stock - 1, 'stock committed');
  assert.ok(db.one("SELECT COUNT(*) AS n FROM message_log WHERE status = 'simulated' AND template = 'order_confirmation'").n >= 1, 'confirmation email simulated, not sent');
  // failed payment
  await c.post('/api/cart', { productId: p.id, qty: 1 });
  const r2 = await c.post('/api/checkout/place', order());
  await c.post(`/api/payments/test/${refOf(r2.data.redirectUrl)}`, { sig: sigOf(r2.data.redirectUrl), outcome: 'decline' });
  const o2 = (await c.get(`/api/orders/${r2.data.order.number}`)).data.order; assert.notEqual(o2.paymentStatus, 'paid');
  assert.equal((await c.get('/api/orders')).data.orders.length, 2);
  assert.match((await c.get('/api/account/details')).data.details.phone || '', /551234567$/, 'mobile remembered for the next checkout');
});

test('shared demo admin: can manage the store, sees masked customer data, cannot change password or delete itself', async () => {
  const a = client();
  assert.equal((await a.post('/api/auth/login', { email: demo.ADMIN_EMAIL, password: PW })).status, 200);
  const ov = await a.get('/api/admin/overview'); assert.equal(ov.status, 200); assert.equal(ov.data.demo.enabled, true); assert.ok(ov.data.analytics.totals.paidOrders >= 1);
  const ords = (await a.get('/api/admin/orders')).data.orders; assert.ok(ords.length >= 2);
  assert.ok(ords.every((o) => !String(o.contact.email).startsWith('visitor@') && o.shipping.street === '•••'), 'contact details masked');
  const cust = (await a.get('/api/admin/customers')).data.customers.find((x) => x.name === 'Visitor'); assert.match(cust.email, /^v\*\*\*@/);
  const paid = ords.find((o) => o.status === 'paid');
  const st = await a.post(`/api/admin/orders/${paid.id}/status`, { status: 'shipped' }); assert.equal(st.status, 200); assert.equal(st.data.order.shipping.street, '•••');
  const p = store.listRows()[5];
  assert.equal((await a.post(`/api/admin/products/${encodeURIComponent(p.id)}/stock`, { setTo: 50, reason: 'stocktake' })).status, 200);
  assert.equal((await a.post('/api/admin/products/' + encodeURIComponent(p.id), { price: 199 })).status, 200);
  demo.seedStock(); assert.equal(store.getRow(p.id).stock, 50, 'admin stock is never overwritten by demo seeding');
  assert.equal((await a.post('/api/account/password', { currentPassword: PW, newPassword: 'another-pass-123' })).status, 403);
  assert.equal((await a.del('/api/account')).status, 403);
  assert.equal((await a.get(`/orders/${paid.number}/invoice`)).status, 404, 'demo admin cannot open customers\' invoices (addresses)');
});

test('demo stock top-up keeps products buyable', () => {
  const p = store.listRows()[9]; db.run('UPDATE products SET stock = reserved WHERE id = ?', [p.id]);
  assert.ok(demo.topUp() >= 1); assert.ok(store.available(store.getRow(p.id)) >= 2);
  assert.equal(db.one("SELECT reason FROM stock_movements WHERE product_id = ? ORDER BY rowid DESC LIMIT 1", [p.id]).reason, 'demo_restock');
});

test('password reset explains that demo emails are simulated', async () => {
  const r = await client().post('/api/auth/forgot', { email: 'v1@example.com' }); assert.equal(r.status, 503); assert.match(r.data.errors[0], /demo/i);
});
