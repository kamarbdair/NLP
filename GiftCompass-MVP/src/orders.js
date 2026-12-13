'use strict';
/**
 * Orders: pricing, membership, promotions, checkout, payment confirmation, fulfilment, refunds and invoices.
 * Every amount is computed here on the server in integer halalas. The browser only displays what this returns.
 *
 * Price build-up (prices are VAT-inclusive by default, as required for consumer prices in Saudi Arabia):
 *   merchandise   Σ unit price × qty          (unit price = sale price when a sale is active)
 * − discount      the better of: membership tier % OR a percent/fixed promo code   (they never stack)
 * + gift wrap     selected wrapping option (per order: all items are wrapped together)
 * + shipping      zone fee for the city; free above the zone's threshold, with a free-shipping tier benefit, or a free-shipping code
 * = total         the amount charged; VAT included = total × rate / (1 + rate)
 *   (if prices_include_vat is turned off, VAT = (merchandise − discount + wrap + shipping) × rate is added on top)
 *
 * Stock: placing an order reserves its units (products.reserved) for `reservation_minutes`. A verified payment
 * converts the reservation into a sale; a failed payment or an expired reservation releases it.
 */
const crypto = require('crypto');
const db = require('./db');
const store = require('./store');
const payments = require('./payments');
const messaging = require('./messaging');
const notify = require('./notify');

db.registerMigrations('orders', [
  `CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, status TEXT NOT NULL, payment_status TEXT NOT NULL,
     contact_json TEXT NOT NULL, shipping_json TEXT NOT NULL, delivery_notes TEXT, gift_json TEXT NOT NULL,
     merchandise INTEGER NOT NULL, sale_savings INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0, discount_source TEXT, promo_code TEXT, promo_id TEXT,
     wrap_fee INTEGER NOT NULL DEFAULT 0, shipping_fee INTEGER NOT NULL DEFAULT 0, shipping_zone TEXT, vat_rate REAL NOT NULL, vat INTEGER NOT NULL, total INTEGER NOT NULL, refunded INTEGER NOT NULL DEFAULT 0,
     currency TEXT NOT NULL DEFAULT 'SAR', tier_code TEXT, reserved_until TEXT, tracking_number TEXT, shipping_provider TEXT, stock_issue INTEGER NOT NULL DEFAULT 0,
     test_mode INTEGER NOT NULL DEFAULT 0, lang TEXT, cancel_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, paid_at TEXT, shipped_at TEXT, delivered_at TEXT,
     UNIQUE(user_id, idempotency_key));
   CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
   CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
   CREATE TABLE IF NOT EXISTS order_items (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), product_id TEXT NOT NULL, name TEXT NOT NULL, brand TEXT, image TEXT,
     unit_price INTEGER NOT NULL, regular_price INTEGER NOT NULL, qty INTEGER NOT NULL, line_total INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
   CREATE TABLE IF NOT EXISTS order_events (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, status TEXT NOT NULL, note TEXT, actor TEXT, customer_visible INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_events_order ON order_events(order_id);
   CREATE TABLE IF NOT EXISTS promotion_redemptions (promo_id TEXT NOT NULL, user_id TEXT NOT NULL, order_id TEXT NOT NULL PRIMARY KEY, created_at TEXT NOT NULL)`
]);

const { toSAR, J } = store;
const STATUSES = ['pending_payment', 'paid', 'processing', 'preparing_gift', 'ready_for_shipment', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
const FLOW = ['paid', 'processing', 'preparing_gift', 'ready_for_shipment', 'shipped', 'out_for_delivery', 'delivered'];
const STATUS_LABEL = { pending_payment: 'Pending payment', paid: 'Paid', processing: 'Processing', preparing_gift: 'Preparing gift', ready_for_shipment: 'Ready for shipment',
  shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded' };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const owner = (userId) => `u:${userId}`;

/* ---------------- membership ---------------- */
/** Qualifying spend = delivered (completed), non-refunded orders inside the tier's window, net of partial refunds. */
function qualifyingSpend(userId, months) {
  const since = new Date(Date.now() - months * 30.44 * 864e5).toISOString();
  const r = db.one(`SELECT COALESCE(SUM(total - refunded), 0) AS s FROM orders WHERE user_id = ? AND status = 'delivered' AND payment_status IN ('paid','partially_refunded') AND delivered_at >= ?`, [userId, since]);
  return r.s;
}
function membership(userId) {
  const tiers = store.listTiers();
  const u = db.one('SELECT membership_id, tier_override, tier_override_until, created_at, name FROM users WHERE id = ?', [userId]);
  if (!u) return null;
  const membershipId = u.membership_id || store.ensureMembershipId(userId);
  const spendFor = (t) => store.toH(0) + qualifyingSpend(userId, t.windowMonths);
  let earned = null;
  for (const t of tiers) if (spendFor(t) >= store.toH(t.thresholdSAR)) earned = t;
  let tier = earned;
  let override = null;
  if (u.tier_override && (!u.tier_override_until || u.tier_override_until > db.now())) {
    const o = tiers.find((t) => t.code === u.tier_override);
    if (o) { override = { code: o.code, until: u.tier_override_until }; if (!tier || o.rank > tier.rank) tier = o; }
  }
  const maxWindow = Math.max(12, ...tiers.map((t) => t.windowMonths));
  const spend = qualifyingSpend(userId, tier ? tier.windowMonths : maxWindow);
  const next = tiers.find((t) => !tier || t.rank > tier.rank);
  const nextSpend = next ? qualifyingSpend(userId, next.windowMonths) : null;
  return { membershipId, memberSince: u.created_at, name: u.name, tier, override, qualifyingSpendSAR: toSAR(spend),
    next: next ? { tier: next, remainingSAR: toSAR(Math.max(0, store.toH(next.thresholdSAR) - nextSpend)), progressPct: Math.min(100, Math.round((nextSpend / Math.max(1, store.toH(next.thresholdSAR))) * 100)) } : null,
    tiers };
}

/* ---------------- promotions ---------------- */
function checkPromo(code, userId, merchandise, tier) {
  if (!code) return { promo: null };
  const p = db.one('SELECT * FROM promotions WHERE code = ?', [String(code).toUpperCase().trim()]);
  const t = db.now();
  if (!p || !p.active) return { error: 'This code is not valid.' };
  if (p.starts_at && p.starts_at > t) return { error: 'This code is not active yet.' };
  if (p.ends_at && p.ends_at < t) return { error: 'This code has expired.' };
  if (p.max_uses != null && p.uses >= p.max_uses) return { error: 'This code has reached its usage limit.' };
  const mine = db.one(`SELECT COUNT(*) AS n FROM promotion_redemptions r JOIN orders o ON o.id = r.order_id WHERE r.promo_id = ? AND r.user_id = ? AND o.payment_status IN ('paid','partially_refunded','refunded')`, [p.id, userId]).n;
  if (mine >= p.max_uses_per_user) return { error: 'You have already used this code.' };
  if (merchandise < p.min_subtotal) return { error: `This code needs a minimum order of SAR ${toSAR(p.min_subtotal)}.` };
  const tiersOk = J(p.eligible_tiers_json, []);
  if (tiersOk.length && !(tier && tiersOk.includes(tier.code))) return { error: 'This code is for specific membership tiers only.' };
  return { promo: p };
}

/* ---------------- pricing ---------------- */
/**
 * @param {string} userId
 * @param {{lines?:{productId:string, qty:number}[], city?:string, wrapId?:string, promoCode?:string}} input
 */
function quote(userId, input = {}) {
  const settings = { vat: Number(store.getSetting('vat_rate')), incl: !!store.getSetting('prices_include_vat'), maxQty: Number(store.getSetting('max_qty_per_item')) };
  const lines = (input.lines || db.listCart(owner(userId)).map((l) => ({ productId: l.productId, qty: l.qty })));
  const problems = [];
  const items = [];
  for (const l of lines) {
    const r = store.getRow(l.productId);
    if (!r || r.status !== 'active') { problems.push({ productId: l.productId, code: 'unavailable', message: 'This product is no longer available.' }); continue; }
    const avail = store.available(r);
    const unit = store.effectivePrice(r);
    const it = { productId: r.id, name: r.name, brand: r.brand, image: r.image, emoji: r.emoji, qty: l.qty, unit, regular: r.price, line: unit * l.qty, available: avail, stockStatus: store.stockStatus(r) };
    if (l.qty > settings.maxQty) problems.push({ productId: r.id, code: 'qty', message: `You can buy up to ${settings.maxQty} of each item.` });
    if (avail < l.qty) problems.push({ productId: r.id, code: 'stock', available: avail, message: avail ? `Only ${avail} left in stock.` : 'Out of stock.' });
    items.push(it);
  }
  const merchandise = items.reduce((s, i) => s + i.line, 0);
  const saleSavings = items.reduce((s, i) => s + (i.regular - i.unit) * i.qty, 0);
  const m = userId ? membership(userId) : null;
  const tier = m && m.tier;
  const memberDiscount = tier && tier.discountPct > 0 ? Math.floor((merchandise * tier.discountPct) / 100) : 0;
  const pc = checkPromo(input.promoCode, userId, merchandise, tier);
  let promoDiscount = 0; let promoFreeShip = false; let promoNote = null;
  if (pc.promo) {
    if (pc.promo.type === 'percent') promoDiscount = Math.floor((merchandise * pc.promo.value) / 100);
    else if (pc.promo.type === 'fixed') promoDiscount = Math.min(merchandise, store.toH(pc.promo.value));
    else promoFreeShip = true;
  }
  let discount = 0; let discountSource = null;
  if (promoDiscount > memberDiscount) { discount = promoDiscount; discountSource = `promo:${pc.promo.code}`; if (memberDiscount) promoNote = `Your code saves more than your ${tier.name} discount, so the code is applied (discounts do not combine).`; }
  else if (memberDiscount > 0) { discount = memberDiscount; discountSource = `tier:${tier.code}`; if (promoDiscount) promoNote = `Your ${tier.name} member discount is better than this code, so your member discount is applied (discounts do not combine).`; }
  const afterDiscount = merchandise - discount;
  let wrap = null;
  if (input.wrapId) { const w = store.getWrap(input.wrapId); if (!w) problems.push({ code: 'wrap', message: 'That wrapping option is not available.' }); else wrap = w; }
  const wrapFee = wrap ? wrap.price : 0;
  const zone = input.city ? store.zoneForCity(input.city) : null;
  if (input.city && !zone) problems.push({ code: 'zone', message: 'We do not deliver to this city yet.' });
  let shipping = null; let shippingNote = null;
  if (zone) {
    shipping = store.toH(zone.feeSAR);
    if (zone.freeThresholdSAR != null && afterDiscount >= store.toH(zone.freeThresholdSAR)) { shipping = 0; shippingNote = `Free delivery on orders over SAR ${zone.freeThresholdSAR}`; }
    if (tier && tier.freeShipping && afterDiscount >= store.toH(tier.freeShippingMinSAR || 0)) { shipping = 0; shippingNote = `Free delivery — ${tier.name} member benefit`; }
    if (promoFreeShip) { shipping = 0; shippingNote = `Free delivery with code ${pc.promo.code}`; }
  }
  const preVat = afterDiscount + wrapFee + (shipping || 0);
  const vat = settings.incl ? Math.round((preVat * settings.vat) / (1 + settings.vat)) : Math.round(preVat * settings.vat);
  const total = settings.incl ? preVat : preVat + vat;
  const zones = store.listZones();
  return {
    items: items.map((i) => ({ productId: i.productId, name: i.name, brand: i.brand, image: i.image, emoji: i.emoji, qty: i.qty, unitSAR: toSAR(i.unit), regularSAR: toSAR(i.regular), lineSAR: toSAR(i.line), available: i.available, stockStatus: i.stockStatus })),
    itemCount: items.reduce((s, i) => s + i.qty, 0),
    merchandiseSAR: toSAR(merchandise), saleSavingsSAR: toSAR(saleSavings), discountSAR: toSAR(discount), discountSource, discountLabel: discountSource ? (discountSource.startsWith('tier:') ? `${tier.name} member discount (${tier.discountPct}%)` : `Code ${pc.promo.code}`) : null,
    promo: input.promoCode ? { code: String(input.promoCode).toUpperCase(), valid: !!pc.promo, error: pc.error || null, note: promoNote, freeShipping: promoFreeShip } : null,
    wrap: wrap ? { id: wrap.id, name: wrap.name, feeSAR: toSAR(wrapFee) } : null, wrapFeeSAR: toSAR(wrapFee),
    shippingSAR: shipping == null ? null : toSAR(shipping), shippingNote, zone: zone ? { id: zone.id, name: zone.name, etaDays: zone.etaDays } : null,
    shippingEstimate: shipping == null && zones.length ? { fromSAR: Math.min(...zones.map((z) => z.feeSAR)), freeOverSAR: zones[0].freeThresholdSAR } : null,
    vatRate: settings.vat, pricesIncludeVat: settings.incl, vatSAR: toSAR(vat), totalSAR: toSAR(total),
    membership: tier ? { code: tier.code, name: tier.name } : null,
    problems, _h: { merchandise, saleSavings, discount, discountSource, wrapFee, shipping: shipping || 0, vat, total, promoId: pc.promo ? pc.promo.id : null, promoCode: pc.promo ? pc.promo.code : null, zone, wrap, tier, items }
  };
}

/* ---------------- order helpers ---------------- */
const getOrder = (id) => db.one('SELECT * FROM orders WHERE id = ?', [id]);
const getOrderByNumber = (n) => db.one('SELECT * FROM orders WHERE number = ?', [n]);
function event(orderId, status, note, actor, visible = true) { db.run('INSERT INTO order_events VALUES (?,?,?,?,?,?,?)', [db.newId(), orderId, status, note || null, actor || null, visible ? 1 : 0, db.now()]); }
function newNumber() {
  const d = new Date(); const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  for (;;) { const n = `GC-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`; if (!getOrderByNumber(n)) return n; }
}
function orderView(o, { admin = false } = {}) {
  const items = db.all('SELECT * FROM order_items WHERE order_id = ?', [o.id]).map((i) => ({ productId: i.product_id, name: i.name, brand: i.brand, image: i.image, qty: i.qty, unitSAR: toSAR(i.unit_price), regularSAR: toSAR(i.regular_price), lineSAR: toSAR(i.line_total) }));
  const events = db.all(`SELECT * FROM order_events WHERE order_id = ? ${admin ? '' : 'AND customer_visible = 1'} ORDER BY created_at`, [o.id]).map((e) => ({ status: e.status, label: STATUS_LABEL[e.status] || e.status, note: e.note, actor: admin ? e.actor : undefined, at: e.created_at }));
  const prov = o.shipping_provider ? db.one('SELECT * FROM shipping_providers WHERE id = ?', [o.shipping_provider]) : null;
  const pay = payments.latestFor(o.id);
  const v = { id: o.id, number: o.number, status: o.status, statusLabel: STATUS_LABEL[o.status], paymentStatus: o.payment_status, contact: J(o.contact_json, {}), shipping: J(o.shipping_json, {}), deliveryNotes: o.delivery_notes,
    gift: J(o.gift_json, {}), items, merchandiseSAR: toSAR(o.merchandise), saleSavingsSAR: toSAR(o.sale_savings), discountSAR: toSAR(o.discount), discountSource: o.discount_source, promoCode: o.promo_code,
    wrapFeeSAR: toSAR(o.wrap_fee), shippingSAR: toSAR(o.shipping_fee), vatRate: o.vat_rate, vatSAR: toSAR(o.vat), totalSAR: toSAR(o.total), refundedSAR: toSAR(o.refunded), currency: o.currency,
    tierCode: o.tier_code, reservedUntil: o.status === 'pending_payment' ? o.reserved_until : null, trackingNumber: o.tracking_number,
    shippingProvider: prov ? prov.name : null, trackingUrl: prov && prov.tracking_url && o.tracking_number ? prov.tracking_url.replace('{tracking}', encodeURIComponent(o.tracking_number)) : null,
    testMode: !!o.test_mode, createdAt: o.created_at, paidAt: o.paid_at, shippedAt: o.shipped_at, deliveredAt: o.delivered_at, cancelReason: o.cancel_reason, events,
    payment: pay ? { provider: pay.provider, status: pay.status, method: pay.method } : null };
  if (admin) { v.userId = o.user_id; v.stockIssue = !!o.stock_issue; v.payment = pay ? { provider: pay.provider, ref: pay.provider_ref, paymentId: pay.provider_payment_id, status: pay.status, method: pay.method, refundedSAR: toSAR(pay.refunded), lastError: pay.last_error } : null; }
  return v;
}

/* ---------------- checkout ---------------- */
function validateContact(b) {
  const errors = [];
  const name = String(b.name || '').trim().replace(/[<>]/g, '').slice(0, 80);
  const email = String(b.email || '').trim().toLowerCase();
  const phone = store.normSaudiMobile(b.phone);
  if (name.length < 2) errors.push('Please enter your full name.');
  if (!EMAIL_RE.test(email)) errors.push('Please enter a valid email address.');
  if (!phone) errors.push('Please enter a Saudi mobile number (05XXXXXXXX).');
  return { errors, contact: { name, email, phone } };
}
function validateGift(g = {}) {
  const errors = [];
  const message = String(g.message || '').replace(/[<>]/g, '').trim();
  const recipientName = String(g.recipientName || '').replace(/[<>]/g, '').trim();
  if (message.length > 300) errors.push('The gift message can be up to 300 characters.');
  if (recipientName.length > 60) errors.push('The recipient name can be up to 60 characters.');
  return { errors, gift: { wrapId: g.wrapId || null, message: message || null, recipientName: recipientName || null, from: g.from ? String(g.from).replace(/[<>]/g, '').trim().slice(0, 60) : null, hidePrices: g.hidePrices !== false } };
}

function sweepExpired() {
  const due = db.all("SELECT id FROM orders WHERE status = 'pending_payment' AND reserved_until < ?", [db.now()]);
  for (const { id } of due) cancelUnpaid(id, 'Payment was not completed in time; the reserved items were released.', 'system');
  // consent and other modules hook in here too
  return due.length;
}
function cancelUnpaid(orderId, reason, actor) {
  db.tx(() => {
    const o = getOrder(orderId);
    if (!o || o.status !== 'pending_payment') return;
    for (const i of db.all('SELECT product_id, qty FROM order_items WHERE order_id = ?', [orderId])) store.release(i.product_id, i.qty, orderId, 'released');
    db.run("UPDATE orders SET status = 'cancelled', payment_status = CASE WHEN payment_status = 'failed' THEN 'failed' ELSE 'unpaid' END, cancel_reason = ?, updated_at = ? WHERE id = ?", [reason, db.now(), orderId]);
    event(orderId, 'cancelled', reason, actor);
  });
}

/**
 * Place an order from the signed-in customer's cart. Validates everything again, reserves stock, records the
 * order (status pending_payment) and starts the hosted payment. Idempotent per (user, idempotencyKey).
 */
async function placeOrder(user, body, { baseUrl }) {
  const key = String(body.idempotencyKey || '');
  if (!/^[\w-]{8,64}$/.test(key)) return { status: 400, errors: ['Missing checkout key. Please reload the page.'] };
  const existing = db.one('SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ?', [user.id, key]);
  if (existing) {
    const pay = payments.latestFor(existing.id);
    return { status: 200, order: orderView(existing), redirectUrl: existing.status === 'pending_payment' && pay && pay.provider === 'test' ? `/pay/test/${pay.provider_ref}?sig=${require('./secrets').hmac(`pay:${pay.provider_ref}`)}` : null, duplicate: true };
  }
  const ps = payments.status();
  if (!ps.configured) return { status: 503, errors: [ps.reason] };
  sweepExpired();
  const c = validateContact(body.contact || {});
  let address = null; const errors = [...c.errors];
  if (body.addressId) { address = store.getAddress(user.id, String(body.addressId)); if (!address) errors.push('Choose a delivery address.'); }
  else { const v = store.validateAddress(body.address || {}); errors.push(...v.errors); address = v.address; }
  const g = validateGift(body.gift || {}); errors.push(...g.errors);
  const notes = String(body.deliveryNotes || '').replace(/[<>]/g, '').trim().slice(0, 300) || null;
  if (body.acceptTerms !== true) errors.push('Please accept the terms of sale to continue.');
  if (errors.length) return { status: 422, errors };
  const q = quote(user.id, { city: address.city, wrapId: g.gift.wrapId, promoCode: body.promoCode || null });
  if (!q.items.length) return { status: 422, errors: ['Your cart is empty.'] };
  if (q.promo && !q.promo.valid) return { status: 422, errors: [q.promo.error], quote: q };
  if (q.problems.length) return { status: 409, errors: q.problems.map((p) => (p.productId ? `${(q.items.find((i) => i.productId === p.productId) || {}).name || 'An item'}: ${p.message}` : p.message)), quote: q };
  if (body.expectedTotalSAR != null && Math.round(Number(body.expectedTotalSAR) * 100) !== q._h.total) return { status: 409, errors: ['Prices or delivery changed since you opened checkout. Please review the updated total.'], quote: q, priceChanged: true };
  if (body.saveAddress && !body.addressId) store.saveAddress(user.id, body.address || {});
  const H = q._h; const id = db.newId(); const number = newNumber(); const t = db.now();
  const until = new Date(Date.now() + Number(store.getSetting('reservation_minutes')) * 60e3).toISOString();
  try {
    db.tx(() => {
      for (const it of H.items) store.reserve(it.productId, it.qty, id);
      db.run(`INSERT INTO orders (id, number, user_id, idempotency_key, status, payment_status, contact_json, shipping_json, delivery_notes, gift_json, merchandise, sale_savings, discount, discount_source,
        promo_code, promo_id, wrap_fee, shipping_fee, shipping_zone, vat_rate, vat, total, currency, tier_code, reserved_until, test_mode, lang, created_at, updated_at)
        VALUES (?,?,?,?, 'pending_payment', 'unpaid', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'SAR', ?,?,?,?,?,?)`,
      [id, number, user.id, key, JSON.stringify(c.contact), JSON.stringify(address), notes, JSON.stringify({ ...g.gift, wrapName: H.wrap ? H.wrap.name : null }), H.merchandise, H.saleSavings, H.discount, H.discountSource,
        H.promoCode, H.promoId, H.wrapFee, H.shipping, H.zone ? H.zone.id : null, q.vatRate, H.vat, H.total, H.tier ? H.tier.code : null, until, ps.testMode ? 1 : 0, body.lang === 'ar' ? 'ar' : 'en', t, t]);
      for (const it of H.items) db.run('INSERT INTO order_items VALUES (?,?,?,?,?,?,?,?,?,?)', [db.newId(), id, it.productId, it.name, it.brand, it.image, it.unit, it.regular, it.qty, it.line]);
      if (H.promoId) db.run('INSERT INTO promotion_redemptions VALUES (?,?,?,?)', [H.promoId, user.id, id, t]);
      event(id, 'pending_payment', 'Order placed; waiting for payment.', 'customer');
      // remember the customer's own mobile number for their next checkout (only if their profile has none)
      const ph = J(db.one('SELECT contact_json FROM orders WHERE id = ?', [id]).contact_json, {}).phone;
      if (ph) db.run("UPDATE users SET phone = ? WHERE id = ? AND (phone IS NULL OR phone = '')", [ph, user.id]);
    });
  } catch (e) {
    if (e.code === 'stock' || e.code === 'unavailable') return { status: 409, errors: [e.message], quote: quote(user.id, { city: address.city, wrapId: g.gift.wrapId, promoCode: body.promoCode }) };
    throw e;
  }
  const order = getOrder(id);
  try {
    const co = await payments.createCheckout(order, { baseUrl });
    return { status: 201, order: orderView(order), redirectUrl: co.redirectUrl };
  } catch (e) {
    cancelUnpaid(id, `Payment could not be started: ${String(e.message).slice(0, 120)}`, 'system');
    return { status: 502, errors: ['We could not start the payment. No money was taken and your items were released. Please try again.'] };
  }
}

/** Ask the payment provider about an order's payment and apply the result. Safe to call repeatedly. */
async function confirmPayment(orderId, source) {
  const o = getOrder(orderId); if (!o) return { error: 'not found' };
  if (['paid', 'partially_refunded', 'refunded'].includes(o.payment_status)) return { order: getOrder(orderId), state: 'paid' };
  const pay = payments.latestFor(orderId); if (!pay) return { order: o, state: 'pending' };
  let st;
  try { st = await payments.fetchState(pay); } catch (e) { payments.updatePayment(pay, { last_error: String(e.message).slice(0, 300) }); return { order: o, state: 'pending', error: 'The payment provider could not be reached. We will check again.' }; }
  if (st.state === 'paid') {
    if (st.amount !== o.total || String(st.currency || '').toUpperCase() !== 'SAR') {
      payments.updatePayment(pay, { status: 'amount_mismatch', last_error: `Provider reported ${st.amount} ${st.currency}, order total ${o.total} SAR` });
      event(orderId, o.status, `Payment amount mismatch (${st.amount} ${st.currency}); needs review.`, 'system', false);
      return { order: getOrder(orderId), state: 'review' };
    }
    markPaid(orderId, pay, st, source);
    return { order: getOrder(orderId), state: 'paid' };
  }
  if (st.state === 'failed') {
    payments.updatePayment(pay, { status: 'failed' });
    db.run("UPDATE orders SET payment_status = 'failed', updated_at = ? WHERE id = ?", [db.now(), orderId]);
    cancelUnpaid(orderId, 'Payment failed or was cancelled. No money was taken; the items were released.', 'system');
    return { order: getOrder(orderId), state: 'failed' };
  }
  return { order: o, state: 'pending' };
}

function markPaid(orderId, pay, st, source) {
  let o;
  db.tx(() => {
    o = getOrder(orderId);
    if (['paid', 'partially_refunded', 'refunded'].includes(o.payment_status)) return;
    const items = db.all('SELECT product_id, qty FROM order_items WHERE order_id = ?', [orderId]);
    let stockIssue = 0;
    for (const i of items) {
      if (o.status === 'pending_payment') { try { store.commitSale(i.product_id, i.qty, orderId); } catch { stockIssue = 1; } }
      else { // reservation had expired: take the stock again if it is still there
        try { store.reserve(i.product_id, i.qty, orderId); store.commitSale(i.product_id, i.qty, orderId); } catch { stockIssue = 1; }
      }
    }
    db.run("UPDATE orders SET status = 'paid', payment_status = 'paid', paid_at = ?, reserved_until = NULL, stock_issue = ?, cancel_reason = NULL, updated_at = ? WHERE id = ?", [db.now(), stockIssue, db.now(), orderId]);
    payments.updatePayment(pay, { status: 'paid', provider_payment_id: st.paymentId || null, method: st.method || null });
    if (o.promo_id) db.run('UPDATE promotions SET uses = uses + 1 WHERE id = ?', [o.promo_id]);
    for (const i of items) db.run('DELETE FROM cart WHERE owner = ? AND product_id = ?', [owner(o.user_id), i.product_id]);
    event(orderId, 'paid', `Payment confirmed by ${pay.provider === 'test' ? 'the sandbox provider (TEST — no money moved)' : pay.provider}.`, source || 'system');
    if (stockIssue) event(orderId, 'paid', 'Paid after the stock reservation expired and some stock is no longer available. Refund or restock needed.', 'system', false);
  });
  const fresh = getOrder(orderId);
  notify.add(fresh.user_id, { type: 'order', title: `Order ${fresh.number} confirmed`, body: 'Thank you! We have received your payment and will start preparing your gift.', link: `/app/orders/${fresh.number}` });
  const c = J(fresh.contact_json, {});
  messaging.sendEmail({ to: c.email, subject: `GiftCompass order ${fresh.number} confirmed`, template: 'order_confirmation', ref: fresh.id,
    text: `Hi ${c.name},\n\nThank you for shopping with GiftCompass. We have received your payment of SAR ${toSAR(fresh.total)} (VAT included) for order ${fresh.number}.\n\nWe will email you when it ships. You can follow it in your account: My orders.\n\nGiftCompass`,
    html: messaging.brandedHtml(`Order ${fresh.number} confirmed`, [`Hi ${c.name},`, `Thank you for shopping with GiftCompass. We have received your payment of SAR ${toSAR(fresh.total)} (VAT included).`, 'We will let you know when your gift ships.']) }).catch(() => {});
}

/* ---------------- fulfilment (admin) ---------------- */
async function setStatus(orderId, next, { note, trackingNumber, shippingProvider } = {}, actor) {
  const o = getOrder(orderId); if (!o) return { status: 404, errors: ['Order not found.'] };
  if (!FLOW.includes(next)) return { status: 422, errors: ['Use cancel or refund for those statuses.'] };
  if (!FLOW.includes(o.status)) return { status: 409, errors: [`An order that is “${STATUS_LABEL[o.status]}” cannot move to “${STATUS_LABEL[next]}”.`] };
  if (FLOW.indexOf(next) <= FLOW.indexOf(o.status)) return { status: 409, errors: ['Statuses only move forward.'] };
  if (o.stock_issue && FLOW.indexOf(next) >= FLOW.indexOf('ready_for_shipment')) return { status: 409, errors: ['This order has a stock issue. Restock or refund it first.'] };
  if (shippingProvider && !db.one('SELECT id FROM shipping_providers WHERE id = ?', [shippingProvider])) return { status: 422, errors: ['Unknown shipping provider.'] };
  const track = trackingNumber != null ? String(trackingNumber).trim().replace(/[^\w-]/g, '').slice(0, 60) : null;
  const t = db.now();
  db.tx(() => {
    db.run(`UPDATE orders SET status = ?, updated_at = ?, tracking_number = COALESCE(?, tracking_number), shipping_provider = COALESCE(?, shipping_provider),
      shipped_at = CASE WHEN ? = 'shipped' AND shipped_at IS NULL THEN ? ELSE shipped_at END, delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END WHERE id = ?`,
    [next, t, track || null, shippingProvider || null, next, t, next, t, orderId]);
    event(orderId, next, note ? String(note).slice(0, 300) : null, actor);
  });
  const fresh = getOrder(orderId);
  if (['shipped', 'out_for_delivery', 'delivered'].includes(next)) {
    const c = J(fresh.contact_json, {}); const v = orderView(fresh);
    const msg = { shipped: `Your order ${fresh.number} is on its way.${v.trackingNumber ? ` Tracking number: ${v.trackingNumber}${v.shippingProvider ? ` (${v.shippingProvider})` : ''}.` : ''}`,
      out_for_delivery: `Your order ${fresh.number} is out for delivery today.`, delivered: `Your order ${fresh.number} has been delivered. We hope they love it!` }[next];
    notify.add(fresh.user_id, { type: 'order', title: STATUS_LABEL[next], body: msg, link: `/app/orders/${fresh.number}` });
    messaging.sendEmail({ to: c.email, subject: `GiftCompass: ${STATUS_LABEL[next]} – ${fresh.number}`, template: `order_${next}`, ref: fresh.id, text: `Hi ${c.name},\n\n${msg}${v.trackingUrl ? `\nTrack it: ${v.trackingUrl}` : ''}\n\nGiftCompass`,
      html: messaging.brandedHtml(STATUS_LABEL[next], [`Hi ${c.name},`, msg], v.trackingUrl ? { href: v.trackingUrl, label: 'Track your parcel' } : null) }).catch(() => {});
  }
  return { status: 200, order: orderView(fresh, { admin: true }) };
}
async function setTracking(orderId, { trackingNumber, shippingProvider }, actor) {
  const o = getOrder(orderId); if (!o) return { status: 404, errors: ['Order not found.'] };
  if (shippingProvider && !db.one('SELECT id FROM shipping_providers WHERE id = ?', [shippingProvider])) return { status: 422, errors: ['Unknown shipping provider.'] };
  const track = String(trackingNumber || '').trim().replace(/[^\w-]/g, '').slice(0, 60);
  db.run('UPDATE orders SET tracking_number = ?, shipping_provider = COALESCE(?, shipping_provider), updated_at = ? WHERE id = ?', [track || null, shippingProvider || null, db.now(), orderId]);
  event(orderId, o.status, track ? `Tracking number set: ${track}` : 'Tracking number removed', actor);
  return { status: 200, order: orderView(getOrder(orderId), { admin: true }) };
}
/** Cancel an order. Unpaid: releases stock. Paid but not shipped: refunds in full via the provider and restocks. */
async function cancelOrder(orderId, { reason, manualRefund } = {}, actor) {
  const o = getOrder(orderId); if (!o) return { status: 404, errors: ['Order not found.'] };
  if (o.status === 'pending_payment') { cancelUnpaid(orderId, reason || 'Cancelled by GiftCompass.', actor); return { status: 200, order: orderView(getOrder(orderId), { admin: true }) }; }
  if (!['paid', 'processing', 'preparing_gift', 'ready_for_shipment'].includes(o.status)) return { status: 409, errors: ['Shipped or delivered orders are refunded, not cancelled.'] };
  const r = await refundOrder(orderId, { amountSAR: toSAR(o.total - o.refunded), restock: true, reason: reason || 'Order cancelled', manualRefund }, actor);
  if (r.errors) return r;
  db.run("UPDATE orders SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?", [reason || 'Cancelled by GiftCompass.', db.now(), orderId]);
  event(orderId, 'cancelled', reason || 'Cancelled and refunded.', actor);
  return { status: 200, order: orderView(getOrder(orderId), { admin: true }) };
}
async function refundOrder(orderId, { amountSAR, restock, reason, manualRefund } = {}, actor) {
  const o = getOrder(orderId); if (!o) return { status: 404, errors: ['Order not found.'] };
  if (!['paid', 'partially_refunded'].includes(o.payment_status)) return { status: 409, errors: ['Only paid orders can be refunded.'] };
  const amount = amountSAR === undefined || amountSAR === null || amountSAR === '' ? o.total - o.refunded : Math.round(Number(amountSAR) * 100);
  if (!Number.isInteger(amount) || amount <= 0 || amount > o.total - o.refunded) return { status: 422, errors: [`Refund between SAR 0.01 and SAR ${toSAR(o.total - o.refunded)}.`] };
  const pay = payments.latestFor(orderId);
  if (!manualRefund) {
    try { await payments.refund(pay, amount); } catch (e) { if (pay) payments.updatePayment(pay, { last_error: String(e.message).slice(0, 300) }); return { status: 502, errors: [`The payment provider refused the refund: ${String(e.message).slice(0, 160)}. No refund was recorded.`] }; }
  }
  db.tx(() => {
    const full = o.refunded + amount >= o.total;
    db.run(`UPDATE orders SET refunded = refunded + ?, payment_status = ?, status = CASE WHEN ? THEN 'refunded' ELSE status END, updated_at = ? WHERE id = ?`, [amount, full ? 'refunded' : 'partially_refunded', full ? 1 : 0, db.now(), orderId]);
    if (pay) db.run('UPDATE payments SET refunded = refunded + ?, status = ?, updated_at = ? WHERE id = ?', [amount, full ? 'refunded' : 'partially_refunded', db.now(), pay.id]);
    if (restock && !o.stock_issue) for (const i of db.all('SELECT product_id, qty FROM order_items WHERE order_id = ?', [orderId])) store.restock(i.product_id, i.qty, orderId, actor);
    event(orderId, full ? 'refunded' : o.status, `${manualRefund ? 'Manual refund recorded' : 'Refunded through the payment provider'}: SAR ${toSAR(amount)}${reason ? ` — ${String(reason).slice(0, 200)}` : ''}`, actor);
  });
  const fresh = getOrder(orderId); const c = J(fresh.contact_json, {});
  notify.add(fresh.user_id, { type: 'order', title: `Refund for ${fresh.number}`, body: `We have refunded SAR ${toSAR(amount)}. It can take a few business days to appear on your statement.`, link: `/app/orders/${fresh.number}` });
  messaging.sendEmail({ to: c.email, subject: `GiftCompass refund – ${fresh.number}`, template: 'order_refund', ref: fresh.id, text: `Hi ${c.name},\n\nWe have refunded SAR ${toSAR(amount)} for order ${fresh.number}. It can take a few business days to appear on your statement.\n\nGiftCompass` }).catch(() => {});
  return { status: 200, order: orderView(fresh, { admin: true }) };
}

/* ---------------- invoices (simplified tax invoice) ---------------- */
/** ZATCA phase-1 QR payload: TLV (seller name, VAT number, timestamp, total incl. VAT, VAT amount), base64. */
function zatcaTlv({ seller, vatNumber, timestamp, total, vat }) {
  const parts = [seller, vatNumber, timestamp, total, vat].map((v, i) => { const b = Buffer.from(String(v), 'utf8'); return Buffer.concat([Buffer.from([i + 1, b.length]), b]); });
  return Buffer.concat(parts).toString('base64');
}
async function invoiceHtml(o) {
  const v = orderView(o); const s = store.getSetting('seller');
  const esc = (x) => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let qr = '';
  const valid = !!(s.vat_number && /^3\d{13}3$/.test(s.vat_number));
  if (valid) {
    try { qr = await require('qrcode').toString(zatcaTlv({ seller: s.name, vatNumber: s.vat_number, timestamp: o.paid_at || o.created_at, total: (o.total / 100).toFixed(2), vat: (o.vat / 100).toFixed(2) }), { type: 'svg', margin: 1, width: 150 }); } catch { qr = ''; }
  }
  const row = (a, b, bold) => `<tr><td>${esc(a)}</td><td style="text-align:right">${bold ? '<strong>' : ''}${esc(b)}${bold ? '</strong>' : ''}</td></tr>`;
  const sar = (x) => `SAR ${Number(x).toFixed(2)}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(o.number)}</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head>
<body class="invoice-page"><main class="wrap invoice">
<header class="inv-head"><div><h1>${valid ? 'Simplified Tax Invoice · فاتورة ضريبية مبسطة' : 'Order receipt'}</h1>
<p>${esc(s.name)}${s.name_ar ? ` · ${esc(s.name_ar)}` : ''}<br>${esc(s.address)}<br>${s.vat_number ? `VAT No. / الرقم الضريبي: ${esc(s.vat_number)}` : ''}${s.cr_number ? `<br>CR: ${esc(s.cr_number)}` : ''}</p>
${valid ? '' : '<p class="inv-warn">This receipt is not a tax invoice: the seller VAT registration number has not been configured yet.</p>'}
${v.testMode ? '<p class="inv-warn">TEST ORDER — paid through the sandbox provider. No money moved.</p>' : ''}</div>${qr ? `<div class="inv-qr">${qr}</div>` : ''}</header>
<p>Invoice / order no.: <strong>${esc(o.number)}</strong><br>Issue date: ${esc((o.paid_at || o.created_at).replace('T', ' ').slice(0, 19))} UTC<br>Customer: ${esc(v.contact.name)}<br>Payment: ${esc(v.paymentStatus)}</p>
<table class="inv-table"><thead><tr><th>Item</th><th>Qty</th><th style="text-align:right">Unit (incl. VAT)</th><th style="text-align:right">Total</th></tr></thead><tbody>
${v.items.map((i) => `<tr><td>${esc(i.brand ? `${i.brand} – ` : '')}${esc(i.name)}</td><td>${i.qty}</td><td style="text-align:right">${sar(i.unitSAR)}</td><td style="text-align:right">${sar(i.lineSAR)}</td></tr>`).join('')}
</tbody></table>
<table class="inv-sum">${row('Merchandise', sar(v.merchandiseSAR))}${v.discountSAR ? row('Discount', `− ${sar(v.discountSAR)}`) : ''}${v.wrapFeeSAR ? row('Gift wrapping', sar(v.wrapFeeSAR)) : ''}${row('Delivery', sar(v.shippingSAR))}
${row(`Total excluding VAT`, sar((o.total - o.vat) / 100))}${row(`VAT ${Math.round(o.vat_rate * 100)}%`, sar(v.vatSAR))}${row('Total including VAT', sar(v.totalSAR), true)}${v.refundedSAR ? row('Refunded', `− ${sar(v.refundedSAR)}`) : ''}</table>
<p class="small muted">Generated by GiftCompass. ZATCA phase-2 (Fatoora) e-invoice integration is not connected; see docs/LAUNCH_CHECKLIST.md.</p>
<p class="no-print"><a class="btn btn-ghost" href="/app/orders/${encodeURIComponent(o.number)}">Back to order</a></p></main></body></html>`;
}

/* ---------------- reporting (admin) ---------------- */
function analytics() {
  const paidWhere = "payment_status IN ('paid','partially_refunded')";
  const tot = db.one(`SELECT COUNT(*) AS n, COALESCE(SUM(total - refunded),0) AS revenue, COALESCE(SUM(vat),0) AS vat FROM orders WHERE ${paidWhere}`);
  const all = db.one('SELECT COUNT(*) AS n FROM orders');
  const pending = db.one("SELECT COUNT(*) AS n FROM orders WHERE status IN ('paid','processing','preparing_gift','ready_for_shipment')").n;
  const awaiting = db.one("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_payment'").n;
  const abandoned = db.one("SELECT COUNT(*) AS n FROM orders WHERE status = 'cancelled' AND payment_status IN ('unpaid','failed')").n;
  const byDay = db.all(`SELECT substr(paid_at,1,10) AS day, COUNT(*) AS orders, SUM(total - refunded) AS revenue FROM orders WHERE ${paidWhere} AND paid_at >= ? GROUP BY day ORDER BY day`, [new Date(Date.now() - 30 * 864e5).toISOString()])
    .map((r) => ({ day: r.day, orders: r.orders, revenueSAR: toSAR(r.revenue) }));
  const best = db.all(`SELECT oi.product_id AS id, oi.name, SUM(oi.qty) AS units, SUM(oi.line_total) AS sales FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.${paidWhere} GROUP BY oi.product_id ORDER BY units DESC LIMIT 10`)
    .map((r) => ({ productId: r.id, name: r.name, units: r.units, salesSAR: toSAR(r.sales) }));
  const cogs = db.one(`SELECT COALESCE(SUM(oi.qty * p.cost_price),0) AS c, SUM(CASE WHEN p.cost_price IS NULL THEN 1 ELSE 0 END) AS missing FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.${paidWhere}`);
  const customers = db.one(`SELECT COUNT(DISTINCT user_id) AS buyers, SUM(CASE WHEN n > 1 THEN 1 ELSE 0 END) AS repeat FROM (SELECT user_id, COUNT(*) AS n FROM orders WHERE ${paidWhere} GROUP BY user_id)`);
  const low = db.all("SELECT id, name, stock, reserved, low_stock_threshold FROM products WHERE status = 'active' AND stock - reserved > 0 AND stock - reserved <= low_stock_threshold ORDER BY stock - reserved").map((r) => ({ id: r.id, name: r.name, available: r.stock - r.reserved }));
  const out = db.one("SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND stock - reserved <= 0").n;
  const stockValue = db.one("SELECT COALESCE(SUM(stock * cost_price),0) AS v, SUM(CASE WHEN cost_price IS NULL AND stock > 0 THEN 1 ELSE 0 END) AS missing FROM products WHERE status <> 'archived'");
  const tierDist = {};
  for (const u of db.all('SELECT id FROM users')) { const m = membership(u.id); const k = m && m.tier ? m.tier.code : 'none'; tierDist[k] = (tierDist[k] || 0) + 1; }
  const wish = db.all('SELECT product_id AS id, COUNT(*) AS n FROM saved GROUP BY product_id ORDER BY n DESC LIMIT 10');
  return { totals: { orders: all.n, paidOrders: tot.n, revenueSAR: toSAR(tot.revenue), vatCollectedSAR: toSAR(tot.vat), averageOrderSAR: tot.n ? toSAR(Math.round(tot.revenue / tot.n)) : 0,
    pendingFulfilment: pending, awaitingPayment: awaiting, abandonedCheckouts: abandoned, checkoutConversionPct: all.n ? Math.round((tot.n / all.n) * 1000) / 10 : null,
    grossMarginSAR: cogs.missing ? null : toSAR(tot.revenue - cogs.c), costMissingOnSoldItems: cogs.missing || 0 },
  salesByDay: byDay, bestSellers: best, lowStock: low, outOfStock: out, inventoryValueSAR: stockValue.missing ? null : toSAR(stockValue.v), inventoryCostMissing: stockValue.missing || 0,
  customers: { buyers: customers.buyers || 0, repeatBuyers: customers.repeat || 0, retentionPct: customers.buyers ? Math.round(((customers.repeat || 0) / customers.buyers) * 1000) / 10 : null, registered: db.one('SELECT COUNT(*) AS n FROM users').n },
  membership: tierDist, mostWishlisted: wish };
}

/* ---------------- account deletion ---------------- */
const ACTIVE_STATUSES = ['paid', 'processing', 'preparing_gift', 'ready_for_shipment', 'shipped', 'out_for_delivery'];
function activeOrders(userId) { return db.all(`SELECT id FROM orders WHERE user_id = ? AND status IN (${ACTIVE_STATUSES.map(() => '?').join(',')})`, [userId, ...ACTIVE_STATUSES]); }
// Orders are financial records (VAT invoices must be kept), so they are not deleted with the account. Unpaid ones are
// cancelled; on all of them the personal details are replaced, keeping only what the tax record needs (amounts, items, city).
db.onUserDelete((userId) => {
  for (const o of db.all("SELECT id FROM orders WHERE user_id = ? AND status = 'pending_payment'", [userId])) cancelUnpaid(o.id, 'Customer deleted their account.', 'system');
  const anon = `deleted:${crypto.randomBytes(6).toString('hex')}`;
  for (const o of db.all('SELECT id, shipping_json, gift_json FROM orders WHERE user_id = ?', [userId])) {
    const sh = J(o.shipping_json, {}); const g = J(o.gift_json, {});
    db.run('UPDATE orders SET user_id = ?, idempotency_key = ?, contact_json = ?, shipping_json = ?, gift_json = ?, delivery_notes = NULL, updated_at = ? WHERE id = ?',
      [anon, `del-${o.id}`, JSON.stringify({ name: 'Deleted customer' }), JSON.stringify({ city: sh.city || null }), JSON.stringify({ wrapId: g.wrapId || null, wrapName: g.wrapName || null }), db.now(), o.id]);
  }
  db.run('UPDATE promotion_redemptions SET user_id = ? WHERE user_id = ?', [anon, userId]);
});

module.exports = { activeOrders, STATUSES, FLOW, STATUS_LABEL, membership, quote, placeOrder, confirmPayment, sweepExpired, cancelUnpaid, getOrder, getOrderByNumber, orderView, setStatus, setTracking, cancelOrder, refundOrder,
  invoiceHtml, zatcaTlv, analytics, validateContact };
