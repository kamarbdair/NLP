'use strict';
/**
 * HTTP API for the GiftCompass store: catalogue, cart, checkout, payments, orders, membership, addresses,
 * notifications, recipient consent (TikTok) and the admin dashboard. Registered by server.js.
 */
const db = require('./db');
const store = require('./store');
const orders = require('./orders');
const payments = require('./payments');
const consent = require('./consent');
const notify = require('./notify');
const messaging = require('./messaging');
const secrets = require('./secrets');
const tiktok = require('./tiktok');
const demo = require('./demo');

const GUEST_COOKIE = 'gc_consent';

module.exports = function register(ctx) {
  const { route, sendJSON, fail, readJSON, needUser, needAdmin, baseUrl, getCatalog, reloadCatalog, parseCookies, isHttps, log } = ctx;
  const owner = (u) => `u:${u.id}`;
  const q = (req) => new URL(req.url, 'http://x').searchParams;
  const admin = (u) => `admin:${u.email}`;
  const guestCookie = (req, token, maxAge) => `${GUEST_COOKIE}=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;

  /* ---------------- catalogue ---------------- */
  function listProducts(params) {
    const sold = store.soldCounts();
    let rows = store.listRows();
    let list = rows.map((r) => store.publicProduct(r, sold[r.id] || 0));
    const term = (params.get('q') || '').trim().toLowerCase().slice(0, 100);
    let rel = null;
    if (term) {
      const cat = getCatalog();
      const { preprocess } = require('./nlp/preprocess');
      const lem = preprocess(term).lemmas;
      const scores = lem.length ? cat.lexical.bm25Scores(lem) : null;
      rel = new Map(cat.products.map((p, i) => [p.id, scores ? scores[i].score : 0]));
      list = list.filter((p) => rel.get(p.id) > 0 || `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(term));
    }
    const dept = params.get('department'); if (dept) list = list.filter((p) => p.department === dept);
    const cat = params.get('category'); if (cat) list = list.filter((p) => p.category === cat);
    const brands = params.getAll('brand').filter(Boolean); if (brands.length) list = list.filter((p) => brands.includes(p.brand));
    const interest = params.get('interest'); if (interest) list = list.filter((p) => p.interests.includes(interest));
    const min = Number(params.get('min')); const max = Number(params.get('max'));
    if (params.get('min') && Number.isFinite(min)) list = list.filter((p) => p.priceSAR >= min);
    if (params.get('max') && Number.isFinite(max)) list = list.filter((p) => p.priceSAR <= max);
    const avail = params.get('availability'); if (avail === 'in_stock') list = list.filter((p) => p.stockStatus !== 'out_of_stock');
    if (params.get('sale') === '1') list = list.filter((p) => p.onSale);
    const sort = params.get('sort') || (term ? 'relevance' : 'featured');
    const stockRank = (p) => (p.stockStatus === 'out_of_stock' ? 1 : 0);
    const by = {
      price_asc: (a, b) => a.priceSAR - b.priceSAR, price_desc: (a, b) => b.priceSAR - a.priceSAR,
      popularity: (a, b) => stockRank(a) - stockRank(b) || b.popularity - a.popularity || a.name.localeCompare(b.name),
      relevance: (a, b) => (rel ? (rel.get(b.id) || 0) - (rel.get(a.id) || 0) : 0) || stockRank(a) - stockRank(b),
      featured: (a, b) => stockRank(a) - stockRank(b) || (b.featured - a.featured) || b.popularity - a.popularity || a.name.localeCompare(b.name)
    }[sort] || ((a, b) => stockRank(a) - stockRank(b));
    list.sort(by);
    const page = Math.max(1, Number(params.get('page')) || 1); const per = Math.min(120, Math.max(1, Number(params.get('per')) || 120));
    const facetSrc = store.listRows().map((r) => store.publicProduct(r));
    return { total: list.length, page, per, products: list.slice((page - 1) * per, page * per), sort,
      facets: { departments: store.DEPARTMENTS.map((d) => ({ id: d.id, en: d.en, ar: d.ar, emoji: d.emoji, count: facetSrc.filter((p) => p.department === d.id).length })),
        brand: [...new Set(facetSrc.filter((p) => !dept || p.department === dept).map((p) => p.brand).filter(Boolean))].sort(),
        priceSAR: { min: Math.min(...facetSrc.map((p) => p.priceSAR)), max: Math.max(...facetSrc.map((p) => p.priceSAR)) } } };
  }
  route('GET', /^\/api\/products$/, async (req, res) => sendJSON(req, res, 200, { ok: true, ...listProducts(q(req)) }));
  route('GET', /^\/api\/products\/([^/]+)$/, async (req, res, m) => {
    const r = store.getRow(decodeURIComponent(m[1]));
    if (!r || r.status !== 'active') return fail(req, res, 404, 'Product not found.');
    const sold = store.soldCounts();
    const related = store.listRows().filter((x) => x.id !== r.id && x.department === r.department).map((x) => store.publicProduct(x, sold[x.id] || 0))
      .sort((a, b) => (a.stockStatus === 'out_of_stock') - (b.stockStatus === 'out_of_stock') || b.popularity - a.popularity).slice(0, 4);
    sendJSON(req, res, 200, { ok: true, product: store.publicProduct(r, sold[r.id] || 0), related });
  });
  route('GET', /^\/api\/store\/config$/, async (req, res) => {
    const zones = store.listZones();
    sendJSON(req, res, 200, { ok: true, departments: store.DEPARTMENTS.map(({ categories, ...d }) => d), wraps: store.listWraps(), zones: zones.map((z) => ({ name: z.name, cities: z.cities.filter((c) => c !== '*'), feeSAR: z.feeSAR, freeThresholdSAR: z.freeThresholdSAR, etaDays: z.etaDays })),
      tiers: store.listTiers(), vatRate: store.getSetting('vat_rate'), pricesIncludeVat: store.getSetting('prices_include_vat'), payment: payments.status(), demo: require('./demo').status(), seller: { name: store.getSetting('seller').name, email: store.getSetting('seller').email || null, phone: store.getSetting('seller').phone || null } });
  });

  /* ---------------- cart ---------------- */
  function cartView(u) {
    const qt = orders.quote(u.id, {});
    const { _h, ...rest } = qt;
    return { lines: rest.items.map((i) => ({ productId: i.productId, qty: i.qty, product: (() => { const r = store.getRow(i.productId); return r ? store.publicProduct(r) : null; })(), lineSAR: i.lineSAR })).filter((l) => l.product),
      itemCount: rest.itemCount, totalSAR: rest.merchandiseSAR, quote: rest };
  }
  ctx.cartView = cartView;
  route('GET', /^\/api\/cart$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
  route('POST', /^\/api\/cart$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    const r = store.getRow(String(b.productId || ''));
    if (!r || r.status !== 'active') return fail(req, res, 422, 'Unknown product.');
    const max = Number(store.getSetting('max_qty_per_item'));
    const qty = Number.isInteger(b.qty) ? b.qty : 1; if (qty < 0 || qty > max) return fail(req, res, 422, `Quantity must be between 0 and ${max}.`);
    const avail = store.available(r);
    const cur = (db.listCart(owner(u)).find((l) => l.productId === r.id) || { qty: 0 }).qty;
    const want = b.set ? qty : cur + Math.max(1, qty);
    if (want > 0 && avail <= 0) return sendJSON(req, res, 409, { ok: false, errors: [`“${r.name}” is out of stock.`], cart: cartView(u) });
    if (want > avail) return sendJSON(req, res, 409, { ok: false, errors: [`Only ${avail} of “${r.name}” available.`], available: avail, cart: cartView(u) });
    if (want > max) return sendJSON(req, res, 409, { ok: false, errors: [`You can buy up to ${max} of each item.`], cart: cartView(u) });
    db.cartSet(owner(u), r.id, want);
    sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
  route('DELETE', /^\/api\/cart\/([^/]{2,120})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.cartSet(owner(u), decodeURIComponent(m[1]), 0); sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
  route('DELETE', /^\/api\/cart$/, async (req, res) => { const u = needUser(req, res); if (!u) return; db.clearCart(owner(u)); sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });

  /* ---------------- checkout & payment ---------------- */
  route('POST', /^\/api\/checkout\/quote$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    let city = typeof b.city === 'string' ? b.city.slice(0, 60) : null;
    if (b.addressId) { const a = store.getAddress(u.id, String(b.addressId)); if (a) city = a.city; }
    const { _h, ...qt } = orders.quote(u.id, { city, wrapId: b.wrapId || null, promoCode: b.promoCode ? String(b.promoCode).slice(0, 30) : null });
    sendJSON(req, res, 200, { ok: true, quote: qt, payment: payments.status() }); });
  route('POST', /^\/api\/checkout\/place$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    const r = await orders.placeOrder(u, b, { baseUrl: baseUrl(req) });
    if (r.quote) delete r.quote._h;
    if (r.errors) return sendJSON(req, res, r.status, { ok: false, errors: r.errors, quote: r.quote || null, priceChanged: !!r.priceChanged });
    sendJSON(req, res, r.status, { ok: true, order: r.order, redirectUrl: r.redirectUrl, duplicate: !!r.duplicate }); });
  // The customer comes back from the payment page: we ask the provider, never trust the URL.
  route('POST', /^\/api\/orders\/([\w-]{6,40})\/verify-payment$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return;
    const o = orders.getOrderByNumber(m[1]); if (!o || o.user_id !== u.id) return fail(req, res, 404, 'Order not found.');
    const r = await orders.confirmPayment(o.id, 'customer_return');
    sendJSON(req, res, 200, { ok: true, state: r.state, message: r.error || null, order: orders.orderView(orders.getOrder(o.id)) }); });
  route('POST', /^\/api\/payments\/moyasar\/webhook$/, async (req, res) => { const b = await readJSON(req, res, 200_000); if (!b) return;
    const w = payments.parseMoyasarWebhook(b);
    if (w.error) { log('warn', 'moyasar webhook rejected', { reason: w.error }); return fail(req, res, 401, 'Rejected.'); }
    const pay = w.ref ? payments.byRef(w.ref) : null;
    if (!pay) return sendJSON(req, res, 200, { ok: true, ignored: true });
    if (payments.seenEvent(w.eventId, 'received')) return sendJSON(req, res, 200, { ok: true, duplicate: true });
    const r = await orders.confirmPayment(pay.order_id, 'moyasar_webhook');
    sendJSON(req, res, 200, { ok: true, state: r.state }); });
  route('GET', /^\/api\/payments\/test\/([\w-]{10,60})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return;
    const t = payments.testPayment(m[1]); const o = t && orders.getOrder(t.order_id);
    if (!o || o.user_id !== u.id) return fail(req, res, 404, 'Not found.');
    sendJSON(req, res, 200, { ok: true, enabled: payments.provider() === 'test', status: t.status, amountSAR: store.toSAR(t.amount), order: o.number }); });
  route('POST', /^\/api\/payments\/test\/([\w-]{10,60})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    const t = payments.testPayment(m[1]); const o = t && orders.getOrder(t.order_id);
    if (!o || o.user_id !== u.id) return fail(req, res, 404, 'Not found.');
    const r = payments.testComplete(m[1], b.sig, b.outcome === 'approve' ? 'approve' : 'decline'); if (r.error) return fail(req, res, 403, r.error);
    // like a real gateway, the sandbox reports through the provider-status path, not the browser
    const c = await orders.confirmPayment(o.id, 'sandbox_webhook');
    sendJSON(req, res, 200, { ok: true, state: c.state, order: o.number }); });

  /* ---------------- orders (customer) ---------------- */
  route('GET', /^\/api\/orders$/, async (req, res) => { const u = needUser(req, res); if (!u) return; orders.sweepExpired();
    sendJSON(req, res, 200, { ok: true, orders: db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', [u.id]).map((o) => orders.orderView(o)) }); });
  route('GET', /^\/api\/orders\/([\w-]{6,40})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return;
    const o = orders.getOrderByNumber(m[1]); if (!o || o.user_id !== u.id) return fail(req, res, 404, 'Order not found.');
    sendJSON(req, res, 200, { ok: true, order: orders.orderView(o) }); });
  route('POST', /^\/api\/orders\/([\w-]{6,40})\/cancel$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return;
    const o = orders.getOrderByNumber(m[1]); if (!o || o.user_id !== u.id) return fail(req, res, 404, 'Order not found.');
    if (o.status !== 'pending_payment') return fail(req, res, 409, 'Paid orders can be cancelled by contacting GiftCompass support.');
    orders.cancelUnpaid(o.id, 'Cancelled by the customer before payment.', 'customer');
    sendJSON(req, res, 200, { ok: true, order: orders.orderView(orders.getOrder(o.id)) }); });

  /* ---------------- membership, addresses, profile, notifications ---------------- */
  route('GET', /^\/api\/membership$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, membership: orders.membership(u.id) }); });
  route('GET', /^\/api\/addresses$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, addresses: store.listAddresses(u.id) }); });
  route('POST', /^\/api\/addresses$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    const r = store.saveAddress(u.id, b, b.id ? String(b.id) : null); if (r.errors) return fail(req, res, 422, ...r.errors); sendJSON(req, res, 200, { ok: true, address: r.address, addresses: store.listAddresses(u.id) }); });
  route('DELETE', /^\/api\/addresses\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; store.deleteAddress(u.id, m[1]); sendJSON(req, res, 200, { ok: true, addresses: store.listAddresses(u.id) }); });
  route('POST', /^\/api\/account\/details$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    if (b.phone !== undefined && b.phone !== '') { const p = store.normSaudiMobile(b.phone); if (!p) return fail(req, res, 422, 'Enter a Saudi mobile number (05XXXXXXXX).'); db.run('UPDATE users SET phone = ? WHERE id = ?', [p, u.id]); }
    if (b.phone === '') db.run('UPDATE users SET phone = NULL WHERE id = ?', [u.id]);
    if (b.lang !== undefined) db.run('UPDATE users SET lang = ? WHERE id = ?', [b.lang === 'ar' ? 'ar' : 'en', u.id]);
    if (b.marketingOptIn !== undefined) db.run('UPDATE users SET marketing_opt_in = ? WHERE id = ?', [b.marketingOptIn ? 1 : 0, u.id]);
    sendJSON(req, res, 200, { ok: true, details: accountDetails(u.id) }); });
  function accountDetails(id) { const r = db.one('SELECT phone, lang, marketing_opt_in, email_verified_at, membership_id FROM users WHERE id = ?', [id]); return { phone: r.phone, lang: r.lang, marketingOptIn: !!r.marketing_opt_in, emailVerified: !!r.email_verified_at, membershipId: r.membership_id }; }
  route('GET', /^\/api\/account\/details$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, details: accountDetails(u.id), emailAvailable: !!messaging.emailProvider() }); });
  route('POST', /^\/api\/account\/verify-email\/send$/, async (req, res) => { const u = needUser(req, res); if (!u) return;
    if (!messaging.emailProvider()) return fail(req, res, 503, 'Email sending is not set up on this site yet.');
    const r = await consent.sendVerification(u, baseUrl(req));
    if (r.status === 'failed') return fail(req, res, 502, 'We could not send the email. Please try again later.');
    sendJSON(req, res, 200, { ok: true }); });
  route('POST', /^\/api\/account\/verify-email$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
    if (!consent.verifyEmail(b.token)) return fail(req, res, 400, 'This confirmation link is invalid or has expired.'); sendJSON(req, res, 200, { ok: true }); });
  route('GET', /^\/api\/notifications$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, unread: notify.unread(u.id), items: notify.list(u.id) }); });
  route('POST', /^\/api\/notifications\/read$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    notify.markRead(u.id, typeof b.id === 'string' ? b.id : null); sendJSON(req, res, 200, { ok: true, unread: notify.unread(u.id) }); });

  /* ---------------- consent: buyer ---------------- */
  route('GET', /^\/api\/consent\/channels$/, async (req, res) => sendJSON(req, res, 200, { ok: true, ...consent.channels() }));
  route('GET', /^\/api\/consent\/requests$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, requests: consent.listForBuyer(u.id) }); });
  route('POST', /^\/api\/consent\/requests$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    const r = await consent.createRequest(u, b, { baseUrl: baseUrl(req) });
    if (r.errors) return sendJSON(req, res, r.status, { ok: false, errors: r.errors, request: r.request || null });
    sendJSON(req, res, r.status, { ok: true, request: r.request }); });
  route('DELETE', /^\/api\/consent\/requests\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return;
    const r = consent.cancel(u.id, m[1]); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true }); });

  /* ---------------- consent: recipient ---------------- */
  route('GET', /^\/api\/consent\/inbox$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, requests: consent.inbox(u.id) }); });
  route('GET', /^\/api\/consent\/public\/([\w-]{20,80})$/, async (req, res, m) => { const r = consent.publicView(m[1]);
    if (r.errors) return sendJSON(req, res, r.status, { ok: false, errors: r.errors, state: r.state || null }); sendJSON(req, res, 200, { ok: true, request: r.request }); });
  route('POST', /^\/api\/consent\/public\/([\w-]{20,80})\/respond$/, async (req, res, m) => { const b = await readJSON(req, res); if (!b) return;
    const r0 = consent.byToken(m[1]);
    if (!r0 || r0.token_used_at) return fail(req, res, 410, 'This link is no longer valid.');
    const user = ctx.currentUser(req);
    const r = consent.respond(r0, b.decision, { optOutAll: !!b.optOutAll, user, guest: !user });
    if (r.errors) return fail(req, res, r.status, ...r.errors);
    const headers = r.guestToken ? { 'Set-Cookie': guestCookie(req, r.guestToken, 7200) } : {};
    sendJSON(req, res, 200, { ok: true, request: r.request, manageUrl: r.manageToken ? `${baseUrl(req)}/consent/manage/${r.manageToken}` : null }, headers); });
  const recipientCtx = (req, res, id) => {
    const r = consent.resolveRecipient(id, ctx.currentUser(req), parseCookies(req)[GUEST_COOKIE]);
    if (!r) { fail(req, res, 404, 'Request not found, or your session for it has ended.'); return null; }
    return r;
  };
  route('GET', /^\/api\/consent\/([\w-]{8,64})$/, async (req, res, m) => { const r = recipientCtx(req, res, m[1]); if (!r) return; sendJSON(req, res, 200, { ok: true, request: consent.recipientView(r) }); });
  route('POST', /^\/api\/consent\/([\w-]{8,64})\/respond$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
    const r0 = consent.get(m[1]); if (!r0 || r0.recipient_user_id !== u.id) return fail(req, res, 404, 'Request not found.');
    const r = consent.respond(r0, b.decision, { optOutAll: !!b.optOutAll, user: u }); if (r.errors) return fail(req, res, r.status, ...r.errors);
    sendJSON(req, res, 200, { ok: true, request: r.request }); });
  route('POST', /^\/api\/consent\/([\w-]{8,64})\/data$/, async (req, res, m) => { const r0 = recipientCtx(req, res, m[1]); if (!r0) return; const b = await readJSON(req, res, 3_000_000); if (!b) return;
    const r = await consent.submitData(r0, b, getCatalog()); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, request: r.request, rawTextStored: false }); });
  route('POST', /^\/api\/consent\/([\w-]{8,64})\/confirm$/, async (req, res, m) => { const r0 = recipientCtx(req, res, m[1]); if (!r0) return; const b = await readJSON(req, res); if (!b) return;
    const r = await consent.confirm(r0, b, getCatalog()); if (r.errors) return fail(req, res, r.status, ...r.errors);
    sendJSON(req, res, 200, { ok: true, request: r.request }, r0.recipient_user_id ? {} : { 'Set-Cookie': guestCookie(req, '', 0) }); });
  route('POST', /^\/api\/consent\/([\w-]{8,64})\/revoke$/, async (req, res, m) => { const r0 = recipientCtx(req, res, m[1]); if (!r0) return;
    const r = await consent.revoke(r0); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, request: r.request }); });
  route('DELETE', /^\/api\/consent\/([\w-]{8,64})$/, async (req, res, m) => { const r0 = recipientCtx(req, res, m[1]); if (!r0) return; await consent.erase(r0); sendJSON(req, res, 200, { ok: true }); });
  // guests manage a past consent with the private link shown after accepting
  route('GET', /^\/api\/consent\/manage\/([\w-]{20,80})$/, async (req, res, m) => { const r = consent.byManageToken(m[1]); if (!r) return fail(req, res, 404, 'This link is not valid.'); sendJSON(req, res, 200, { ok: true, request: consent.recipientView(r) }); });
  route('POST', /^\/api\/consent\/manage\/([\w-]{20,80})\/revoke$/, async (req, res, m) => { const r0 = consent.byManageToken(m[1]); if (!r0) return fail(req, res, 404, 'This link is not valid.');
    const r = await consent.revoke(r0); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, request: r.request }); });
  route('DELETE', /^\/api\/consent\/manage\/([\w-]{20,80})$/, async (req, res, m) => { const r0 = consent.byManageToken(m[1]); if (!r0) return fail(req, res, 404, 'This link is not valid.'); await consent.erase(r0); sendJSON(req, res, 200, { ok: true }); });
  // TikTok Login Kit for a consent request (only after the recipient accepted)
  route('GET', /^\/auth\/tiktok\/consent\/([\w-]{8,64})$/, async (req, res, m) => {
    const r = consent.resolveRecipient(m[1], ctx.currentUser(req), parseCookies(req)[GUEST_COOKIE]);
    const back = (qs) => { res.writeHead(302, { Location: `/consent/review/${encodeURIComponent(m[1])}?${qs}` }); res.end(); };
    if (!r) return back('tiktok=no_session');
    const s = consent.startOAuth(r); if (s.error) return back(`tiktok=unavailable`);
    res.writeHead(302, { Location: s.url }); res.end();
  });

  /* ---------------- admin ---------------- */
  const A = (re, method, fn) => route(method, re, async (req, res, m) => { const u = needAdmin(req, res); if (!u) return; return fn(req, res, m, u); });
  A(/^\/api\/admin\/overview$/, 'GET', async (req, res) => { orders.sweepExpired(); sendJSON(req, res, 200, { ok: true, demo: demo.status(), analytics: orders.analytics(), consent: consent.adminCounts(), payment: payments.status(), channels: messaging.channelStatus(), tiktokLogin: tiktok.loginKitConfig().configured,
    secretKeyConfigured: secrets.configured(), seeds: { wraps: store.listWraps(true).some((w) => w.isDefaultSeed), zones: store.listZones(true).some((z) => z.isDefaultSeed), tiers: store.listTiers(true).some((t) => t.isDefaultSeed) },
    unpricedCost: db.one("SELECT COUNT(*) AS n FROM products WHERE status='active' AND cost_price IS NULL").n }); });
  A(/^\/api\/admin\/products$/, 'GET', async (req, res) => { const p = q(req); let rows = store.listRows({ includeArchived: true }).map(store.adminProduct);
    const st = p.get('stock'); if (st === 'low') rows = rows.filter((r) => r.stockStatus === 'low_stock'); if (st === 'out') rows = rows.filter((r) => r.stockStatus === 'out_of_stock' && r.status === 'active');
    const term = (p.get('q') || '').toLowerCase(); if (term) rows = rows.filter((r) => `${r.name} ${r.brand} ${r.category} ${r.sku || ''}`.toLowerCase().includes(term));
    sendJSON(req, res, 200, { ok: true, products: rows, departments: store.DEPARTMENTS.map(({ categories, ...d }) => ({ ...d, categories })) }); });
  A(/^\/api\/admin\/products$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res, 100_000); if (!b) return;
    const r = store.upsertProduct(b, admin(u)); if (r.errors) return fail(req, res, 422, ...r.errors); reloadCatalog(); sendJSON(req, res, 201, { ok: true, product: r.product }); });
  A(/^\/api\/admin\/products\/([^/]{2,80})$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res, 100_000); if (!b) return;
    const r = store.upsertProduct(b, admin(u), decodeURIComponent(m[1])); if (r.errors) return fail(req, res, 422, ...r.errors); reloadCatalog(); sendJSON(req, res, 200, { ok: true, product: r.product }); });
  A(/^\/api\/admin\/products\/([^/]{2,80})\/stock$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res); if (!b) return;
    const r = store.adjustStock(decodeURIComponent(m[1]), b, admin(u)); if (r.errors) return fail(req, res, 422, ...r.errors); sendJSON(req, res, 200, { ok: true, product: r.product }); });
  A(/^\/api\/admin\/stock-movements$/, 'GET', async (req, res) => sendJSON(req, res, 200, { ok: true, movements: store.movements(q(req).get('product') || null) }));
  A(/^\/api\/admin\/orders$/, 'GET', async (req, res, m, u) => { orders.sweepExpired(); const p = q(req); const st = p.get('status');
    const rows = db.all(`SELECT * FROM orders ${st ? 'WHERE status = ?' : ''} ORDER BY created_at DESC LIMIT 500`, st ? [st] : []);
    sendJSON(req, res, 200, { ok: true, orders: rows.map((o) => orders.orderView(o, { admin: true })).map((o) => (demo.isDemoAdmin(u) ? demo.maskOrder(o) : o)), statuses: orders.STATUSES.map((s) => ({ id: s, label: orders.STATUS_LABEL[s] })), providers: store.listProviders() }); });
  A(/^\/api\/admin\/orders\/([\w-]{8,64})\/status$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res); if (!b) return;
    const r = await orders.setStatus(m[1], b.status, b, admin(u)); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, order: demo.isDemoAdmin(u) ? demo.maskOrder(r.order) : r.order }); });
  A(/^\/api\/admin\/orders\/([\w-]{8,64})\/tracking$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res); if (!b) return;
    const r = await orders.setTracking(m[1], b, admin(u)); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, order: demo.isDemoAdmin(u) ? demo.maskOrder(r.order) : r.order }); });
  A(/^\/api\/admin\/orders\/([\w-]{8,64})\/cancel$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res); if (!b) return;
    const r = await orders.cancelOrder(m[1], { reason: b.reason ? String(b.reason).slice(0, 200) : null, manualRefund: !!b.manualRefund }, admin(u)); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, order: demo.isDemoAdmin(u) ? demo.maskOrder(r.order) : r.order }); });
  A(/^\/api\/admin\/orders\/([\w-]{8,64})\/refund$/, 'POST', async (req, res, m, u) => { const b = await readJSON(req, res); if (!b) return;
    const r = await orders.refundOrder(m[1], { amountSAR: b.amountSAR, restock: !!b.restock, reason: b.reason, manualRefund: !!b.manualRefund }, admin(u)); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true, order: demo.isDemoAdmin(u) ? demo.maskOrder(r.order) : r.order }); });
  A(/^\/api\/admin\/orders\/([\w-]{8,64})\/recheck-payment$/, 'POST', async (req, res, m, u) => { const r = await orders.confirmPayment(m[1], 'admin_recheck'); if (r.error === 'not found') return fail(req, res, 404, 'Order not found.');
    sendJSON(req, res, 200, { ok: true, state: r.state, order: (demo.isDemoAdmin(u) ? demo.maskOrder : (x) => x)(orders.orderView(orders.getOrder(m[1]), { admin: true })) }); });
  A(/^\/api\/admin\/customers$/, 'GET', async (req, res, m0, viewer) => {
    const rows = db.all(`SELECT u.id, u.name, u.email, u.role, u.created_at, u.last_login_at, u.phone, u.membership_id, u.tier_override, u.tier_override_until, u.email_verified_at,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.payment_status IN ('paid','partially_refunded','refunded')) AS orders,
      (SELECT COALESCE(SUM(total - refunded),0) FROM orders o WHERE o.user_id = u.id AND o.payment_status IN ('paid','partially_refunded')) AS spent FROM users u ORDER BY u.created_at DESC LIMIT 1000`);
    sendJSON(req, res, 200, { ok: true, customers: rows.map((r) => { const m = orders.membership(r.id); return { id: r.id, name: r.name, email: r.email, role: r.role, phone: r.phone, membershipId: r.membership_id, createdAt: r.created_at, lastLoginAt: r.last_login_at,
      emailVerified: !!r.email_verified_at, orders: r.orders, spentSAR: store.toSAR(r.spent), tier: m && m.tier ? m.tier.code : null, qualifyingSpendSAR: m ? m.qualifyingSpendSAR : 0, tierOverride: r.tier_override, tierOverrideUntil: r.tier_override_until }; }).map((c) => (demo.isDemoAdmin(viewer) ? demo.maskCustomer(c) : c)) }); });
  A(/^\/api\/admin\/customers\/([\w-]{8,64})$/, 'GET', async (req, res, m, viewer) => { const u = db.getUser(m[1]); if (!u) return fail(req, res, 404, 'Customer not found.');
    const dm = demo.isDemoAdmin(viewer);
    sendJSON(req, res, 200, { ok: true, customer: dm ? demo.maskCustomer(u) : u, membership: orders.membership(u.id), orders: db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', [u.id]).map((o) => orders.orderView(o, { admin: true })).map((o) => (dm ? demo.maskOrder(o) : o)) }); });
  A(/^\/api\/admin\/customers\/([\w-]{8,64})\/tier$/, 'POST', async (req, res, m) => { const b = await readJSON(req, res); if (!b) return;
    if (b.tier && !store.listTiers(true).some((t) => t.code === b.tier)) return fail(req, res, 422, 'Unknown tier.');
    const until = b.until ? (Number.isNaN(Date.parse(b.until)) ? null : new Date(b.until).toISOString()) : null;
    db.run('UPDATE users SET tier_override = ?, tier_override_until = ? WHERE id = ?', [b.tier || null, b.tier ? until : null, m[1]]);
    sendJSON(req, res, 200, { ok: true, membership: orders.membership(m[1]) }); });
  for (const [path, list, upsert, key] of [['wraps', () => store.listWraps(true), store.upsertWrap, 'wrap'], ['zones', () => store.listZones(true), store.upsertZone, 'zone'],
    ['providers', () => store.listProviders(), store.upsertProvider, 'provider'], ['tiers', () => store.listTiers(true), store.upsertTier, 'tier'], ['promotions', () => store.listPromos(), store.upsertPromo, 'promo']]) {
    A(new RegExp(`^/api/admin/${path}$`), 'GET', async (req, res) => sendJSON(req, res, 200, { ok: true, items: list() }));
    A(new RegExp(`^/api/admin/${path}$`), 'POST', async (req, res) => { const b = await readJSON(req, res); if (!b) return;
      const r = upsert(b, b.id || b.originalCode || null); if (r.errors) return fail(req, res, 422, ...r.errors); sendJSON(req, res, 200, { ok: true, [key]: r[key], items: list() }); });
  }
  A(/^\/api\/admin\/settings$/, 'GET', async (req, res) => sendJSON(req, res, 200, { ok: true, settings: store.allSettings() }));
  A(/^\/api\/admin\/settings$/, 'POST', async (req, res) => { const b = await readJSON(req, res, 60_000); if (!b) return;
    const errs = [];
    const num = (k, lo, hi, int) => { if (b[k] === undefined) return; const n = Number(b[k]); if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) errs.push(`Invalid ${k}.`); else store.setSetting(k, n); };
    num('vat_rate', 0, 0.5); num('reservation_minutes', 5, 1440, true); num('max_qty_per_item', 1, 100, true); num('consent_expiry_days', 1, 30, true); num('consent_daily_limit_per_buyer', 1, 50, true);
    if (b.prices_include_vat !== undefined) store.setSetting('prices_include_vat', !!b.prices_include_vat);
    if (b.recommend_out_of_stock !== undefined) store.setSetting('recommend_out_of_stock', !!b.recommend_out_of_stock);
    if (b.seller) { const s = b.seller; if (s.vat_number && !/^3\d{13}3$/.test(String(s.vat_number))) errs.push('A Saudi VAT number has 15 digits, starting and ending with 3.');
      else store.setSetting('seller', Object.fromEntries(['name', 'name_ar', 'vat_number', 'cr_number', 'address', 'email', 'phone'].map((k) => [k, String(s[k] || '').replace(/[<>]/g, '').slice(0, 200)]))); }
    if (b.consent_templates) { const t = b.consent_templates; const cur = store.getSetting('consent_templates');
      const next = { ...cur }; for (const k of Object.keys(cur)) if (typeof t[k] === 'string') next[k] = t[k].replace(/[<>]/g, '').slice(0, k === 'email_body' ? 3000 : 600);
      if (!next.email_body.includes('{{link}}') || !next.sms_text.includes('{{link}}')) errs.push('Email and SMS templates must contain {{link}}.'); else store.setSetting('consent_templates', next); }
    if (errs.length) return fail(req, res, 422, ...errs);
    sendJSON(req, res, 200, { ok: true, settings: store.allSettings() }); });
  A(/^\/api\/admin\/consent$/, 'GET', async (req, res) => sendJSON(req, res, 200, { ok: true, requests: consent.adminList(), counts: consent.adminCounts(), channels: consent.channels(),
    errors: messaging.listLog({ limit: 300 }).filter((x) => x.template === 'consent_invite' && x.status !== 'sent') }));
  A(/^\/api\/admin\/messages$/, 'GET', async (req, res) => sendJSON(req, res, 200, { ok: true, messages: messaging.listLog({ limit: 300 }) }));
};
module.exports.GUEST_COOKIE = GUEST_COOKIE;
