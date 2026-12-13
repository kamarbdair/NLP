'use strict';
/**
 * Payment providers. The customer pays GiftCompass on a hosted payment page operated by a licensed Saudi payment
 * gateway; GiftCompass never sees or stores card numbers.
 *
 * moyasar  (PAYMENT_PROVIDER=moyasar, MOYASAR_SECRET_KEY, optional MOYASAR_WEBHOOK_SECRET)
 *          Moyasar supports mada, Visa, Mastercard, Apple Pay and STC Pay (the enabled methods are chosen in the
 *          Moyasar dashboard). API (from Moyasar's official SDK, base https://api.moyasar.com/v1/, HTTP Basic auth
 *          with the secret key as username): POST invoices · GET invoices/:id · GET payments/:id · POST payments/:id/refund.
 *          A paid status is ONLY accepted after GiftCompass fetches the invoice from Moyasar with the secret key
 *          and the amount and currency match the order. Webhook bodies and browser redirects are never trusted
 *          on their own; they only trigger that server-side check.
 *
 * test     (PAYMENT_PROVIDER=test) A local sandbox for development and automated tests: a GiftCompass page with
 *          "Approve" / "Decline" buttons signed with an HMAC. It moves no money. It is refused when
 *          NODE_ENV=production unless ALLOW_TEST_PAYMENTS=1 is also set, and every page and order created
 *          through it is labelled TEST.
 */
const db = require('./db');
const secrets = require('./secrets');

db.registerMigrations('payments', [
  `CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, provider TEXT NOT NULL, provider_ref TEXT, provider_payment_id TEXT, status TEXT NOT NULL,
     amount INTEGER NOT NULL, currency TEXT NOT NULL, method TEXT, refunded INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
   CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments(provider_ref);
   CREATE TABLE IF NOT EXISTS webhook_events (id TEXT PRIMARY KEY, provider TEXT NOT NULL, received_at TEXT NOT NULL, outcome TEXT);
   CREATE TABLE IF NOT EXISTS test_payments (ref TEXT PRIMARY KEY, order_id TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)`
]);

const env = (k) => String(process.env[k] || '').trim();
const MOYASAR = 'https://api.moyasar.com/v1/';

function provider() {
  const p = env('PAYMENT_PROVIDER').toLowerCase();
  if (p === 'moyasar' && env('MOYASAR_SECRET_KEY')) return 'moyasar';
  if (p === 'test' && (process.env.NODE_ENV !== 'production' || env('ALLOW_TEST_PAYMENTS') === '1')) return 'test';
  return null;
}
function status() {
  const p = provider();
  const live = p === 'moyasar' && env('MOYASAR_SECRET_KEY').startsWith('sk_live_');
  return { provider: p, configured: !!p, testMode: p === 'test' || (p === 'moyasar' && !live),
    methods: p === 'moyasar' ? ['mada', 'Visa', 'Mastercard', 'Apple Pay', 'STC Pay'] : p === 'test' ? ['Simulated demo payment (no real money)'] : [], demo: require('./demo').enabled(),
    reason: p ? null : 'Online payment is not set up yet: set PAYMENT_PROVIDER=moyasar and MOYASAR_SECRET_KEY (see .env.example).' };
}

async function moyasar(pathname, { method = 'GET', body } = {}) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await (module.exports._fetch || globalThis.fetch)(MOYASAR + pathname, { method, signal: ctrl.signal,
      headers: { Authorization: `Basic ${Buffer.from(`${env('MOYASAR_SECRET_KEY')}:`).toString('base64')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined });
    const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 200) }; }
    if (!res.ok) throw new Error(`Moyasar HTTP ${res.status}: ${(j && (j.message || j.type)) || ''}`.trim());
    return j;
  } finally { clearTimeout(t); }
}

function record(orderId, p, ref, amount, currency) {
  const id = db.newId();
  db.run('INSERT INTO payments VALUES (?,?,?,?,NULL,?,?,?,NULL,0,NULL,?,?)', [id, orderId, p, ref, 'initiated', amount, currency, db.now(), db.now()]);
  return id;
}
const latestFor = (orderId) => db.one('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC LIMIT 1', [orderId]);
const byRef = (ref) => db.one('SELECT * FROM payments WHERE provider_ref = ?', [ref]);

/** Start a hosted payment for an order. Returns { redirectUrl, paymentId }. Throws on provider errors. */
async function createCheckout(order, { baseUrl }) {
  const p = provider();
  if (!p) throw Object.assign(new Error(status().reason), { code: 'not_configured' });
  const ret = `${baseUrl}/checkout/return?order=${encodeURIComponent(order.number)}`;
  if (p === 'test') {
    const ref = `test_${secrets.token(12)}`;
    db.run('INSERT INTO test_payments VALUES (?,?,?,?,?)', [ref, order.id, order.total, 'initiated', db.now()]);
    record(order.id, 'test', ref, order.total, 'SAR');
    return { redirectUrl: `/pay/test/${ref}?sig=${secrets.hmac(`pay:${ref}`)}`, providerRef: ref };
  }
  const inv = await moyasar('invoices', { method: 'POST', body: { amount: order.total, currency: 'SAR', description: `GiftCompass order ${order.number}`,
    callback_url: ret, success_url: ret, back_url: `${baseUrl}/app/cart`, metadata: { order_id: order.id, order_number: order.number } } });
  if (!inv || !inv.id || !inv.url) throw new Error('Moyasar did not return an invoice URL.');
  record(order.id, 'moyasar', inv.id, order.total, 'SAR');
  return { redirectUrl: inv.url, providerRef: inv.id };
}

/** Ask the provider (never the browser) what happened. Returns { state: 'paid'|'failed'|'pending', amount, currency, paymentId, method }. */
async function fetchState(pay) {
  if (pay.provider === 'test') {
    const t = db.one('SELECT * FROM test_payments WHERE ref = ?', [pay.provider_ref]);
    if (!t) return { state: 'failed', error: 'unknown sandbox payment' };
    return { state: t.status === 'paid' ? 'paid' : t.status === 'failed' ? 'failed' : 'pending', amount: t.amount, currency: 'SAR', paymentId: t.ref, method: 'sandbox' };
  }
  if (pay.provider === 'moyasar') {
    const inv = await moyasar(`invoices/${encodeURIComponent(pay.provider_ref)}`);
    const paid = (inv.payments || []).find((x) => x.status === 'paid');
    if (inv.status === 'paid' || paid) return { state: 'paid', amount: paid ? paid.amount : inv.amount, currency: (paid || inv).currency, paymentId: paid ? paid.id : null,
      method: paid && paid.source ? [paid.source.type, paid.source.company].filter(Boolean).join(' ') : null };
    if (['expired', 'canceled', 'cancelled', 'failed', 'voided'].includes(inv.status)) return { state: 'failed', amount: inv.amount, currency: inv.currency };
    return { state: 'pending', amount: inv.amount, currency: inv.currency };
  }
  return { state: 'pending' };
}
function updatePayment(pay, fields) {
  const cols = Object.keys(fields);
  db.run(`UPDATE payments SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...cols.map((c) => fields[c]), db.now(), pay.id]);
}

async function refund(pay, amount) {
  if (pay.provider === 'test') { db.run("UPDATE test_payments SET status = 'refunded' WHERE ref = ?", [pay.provider_ref]); return { ok: true, ref: pay.provider_ref }; }
  if (pay.provider === 'moyasar') {
    if (!pay.provider_payment_id) throw new Error('No Moyasar payment id recorded for this order.');
    const r = await moyasar(`payments/${encodeURIComponent(pay.provider_payment_id)}/refund`, { method: 'POST', body: { amount } });
    return { ok: true, ref: r && r.id };
  }
  throw new Error('Unknown payment provider.');
}

/** Webhook: returns the provider reference to re-check, or null. Moyasar sends { id, type, secret_token, data: payment }. */
function parseMoyasarWebhook(body) {
  const want = env('MOYASAR_WEBHOOK_SECRET');
  if (want && !secrets.safeEqual(String(body.secret_token || ''), want)) return { error: 'bad secret' };
  const d = body.data || {};
  const ref = d.invoice_id || (d.metadata && d.metadata.invoice_id) || (byRef(d.id) ? d.id : null);
  return { eventId: body.id ? `moyasar:${body.id}` : null, ref };
}
function seenEvent(id, outcome) {
  if (!id) return false;
  if (db.one('SELECT id FROM webhook_events WHERE id = ?', [id])) return true;
  db.run('INSERT INTO webhook_events VALUES (?,?,?,?)', [id, id.split(':')[0], db.now(), outcome || null]);
  return false;
}

/* sandbox page actions */
function testComplete(ref, sig, outcome) {
  if (provider() !== 'test') return { error: 'The sandbox payment provider is not enabled.' };
  if (!secrets.safeEqual(sig || '', secrets.hmac(`pay:${ref}`))) return { error: 'Invalid sandbox signature.' };
  const t = db.one('SELECT * FROM test_payments WHERE ref = ?', [ref]);
  if (!t) return { error: 'Unknown sandbox payment.' };
  if (t.status !== 'initiated') return { ok: true, already: true, orderId: t.order_id };
  db.run('UPDATE test_payments SET status = ? WHERE ref = ?', [outcome === 'approve' ? 'paid' : 'failed', ref]);
  return { ok: true, orderId: t.order_id };
}
const testPayment = (ref) => db.one('SELECT * FROM test_payments WHERE ref = ?', [ref]);

module.exports = { provider, status, createCheckout, fetchState, updatePayment, refund, latestFor, byRef, parseMoyasarWebhook, seenEvent, testComplete, testPayment, _fetch: null };
