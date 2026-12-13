'use strict';
/**
 * GiftCompass web server (Node.js 18+). Start with `node server.js` → http://localhost:3000 (PORT env in production).
 *
 * Public pages (server-rendered meta + single-page app): / · /shop · /shop/:department · /categories · /gifts/:id · /gift-finder ·
 * /membership · /how-it-works · /about · /delivery · /privacy · /terms · /sign-in · /register · /forgot-password · /reset-password
 * Recipient consent pages (no account needed): /consent/:token · /consent/review/:id · /consent/manage/:token
 * Customer area (sign-in required): /app (dashboard) · /app/questionnaire · /app/results · /app/gift-finder/tiktok (consent requests) ·
 * /app/cart · /app/checkout · /checkout/return · /app/orders[/:number] · /app/membership · /app/addresses · /app/notifications ·
 * /app/consent[/:id] · /app/wishlist · /app/recipients · /app/history · /app/account
 * Admin (ADMIN_EMAILS): /admin/:section (store operations) · /research (NLP experiments)
 * Shop, checkout, orders, consent and admin APIs live in src/routes-shop.js.
 * SEO: /robots.txt · /sitemap.xml · canonical/Open Graph/JSON-LD on every public page
 * API: see README §API. Health check: GET /api/health
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { LABELS, LIMITS, WEIGHTS } = require('./src/engine');
const { Catalog, RESEARCH_CATALOG_PATH } = require('./src/catalog');
const { recommendGifts, METHODS, METHOD_LABELS, params: rankingParams } = require('./src/recommender');
const { analyze } = require('./src/analyzer');
const tiktok = require('./src/tiktok');
const legal = require('./src/legal');
const db = require('./src/db');
const auth = require('./src/auth');
const emb = require('./src/nlp/embeddings');
const { INTERESTS } = require('./src/nlp/taxonomy');
const store = require('./src/store');
const orders = require('./src/orders');
const consent = require('./src/consent');
const messaging = require('./src/messaging');

const PORT = Number(process.env.PORT) || 3000;
const PROD = process.env.NODE_ENV === 'production';
const PUBLIC_DIR = path.join(__dirname, 'public');
const RESULTS_FILE = path.join(__dirname, 'docs', 'results', 'latest.json');
// The customer catalogue is GiftCompass's own product table (src/store.js). The NLP index is rebuilt from it
// at start-up and whenever an admin edits a product.
const catalog = new Catalog();
function reloadCatalog() {
  catalog.load(store.listRows().map(store.rowToCatalogProduct));
  catalog.notice = null;
  catalog.ensureEmbeddings().catch(() => {});
}
let researchCatalog = null;
const getResearchCatalog = () => (researchCatalog = researchCatalog || new Catalog(RESEARCH_CATALOG_PATH));
const INDEX_HTML = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  // Product photos come from the retailers' HTTPS image servers.
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https:; style-src 'self'; font-src 'self'; connect-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
};
const HSTS = { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' };
const secHeaders = (req) => ({ ...SECURITY_HEADERS, ...(req.headers['x-forwarded-proto'] === 'https' ? HSTS : {}) });

function log(level, msg, extra = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...extra });
  (level === 'error' ? console.error : console.log)(line);
}
function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}
function sendJSON(req, res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...secHeaders(req), ...headers });
  res.end(JSON.stringify(body));
}
const fail = (req, res, status, ...errors) => sendJSON(req, res, status, { ok: false, errors });

function readBody(req, limit = 30_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on('end', () => (size > limit ? reject(new Error('too_large')) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}
async function readJSON(req, res, limit) {
  try { const raw = await readBody(req, limit); const b = raw ? JSON.parse(raw) : {}; if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('bad'); return b; } catch (e) {
    fail(req, res, e.message === 'too_large' ? 413 : 400, e.message === 'too_large' ? 'The request is too large.' : 'Invalid request body (expected JSON).');
    return null;
  }
}

/* ---------------- SEO: per-page meta, structured data, crawlable content ---------------- */
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SITE = 'GiftCompass';
const PAGES = {
  '/': { title: 'GiftCompass – Personalised Gifts, Wrapped and Delivered in Saudi Arabia', description: 'GiftCompass is an online gift store in Saudi Arabia. Find the perfect gift with our AI Gift Finder, buy authentic brand-name products from our own stock, and we gift-wrap and deliver.',
    h1: 'Find the Perfect Gift. We Wrap It and Deliver It.', body: 'Discover thoughtful gifts with the GiftCompass AI Gift Finder, then buy directly from us. Every order is prepared in our warehouse, gift-wrapped on request and delivered across Saudi Arabia.' },
  '/shop': { title: 'Shop Gifts Online in Saudi Arabia | GiftCompass', description: 'Shop beauty, perfumes, electronics, gaming, fashion, sports and more from GiftCompass, with prices in SAR, gift wrapping and delivery across Saudi Arabia.',
    h1: 'Shop gifts', body: 'Authentic brand-name products sold and shipped by GiftCompass, with prices in SAR including VAT.' },
  '/categories': { title: 'Gift Categories | GiftCompass', description: 'Browse GiftCompass gift categories: beauty and skincare, perfumes, fashion, electronics, gaming, sports, home, gourmet, books and personalised gifts.', h1: 'Gift categories', body: '' },
  '/gift-finder': { title: 'AI Gift Finder – Personalised Gift Ideas | GiftCompass', description: 'Tell us about the person and the GiftCompass AI Gift Finder picks gifts from our store that match their interests, personality, occasion and your budget.',
    h1: 'AI Gift Finder', body: 'Describe the person in your own words. Our language-understanding engine reads likes and dislikes (including “she loves skincare but not perfume”) and ranks gifts from our own inventory.' },
  '/membership': { title: 'GiftCompass Membership – Silver, Gold and Platinum', description: 'Join GiftCompass free and earn Silver, Gold and Platinum membership benefits such as member discounts and free delivery as you shop.', h1: 'GiftCompass Membership', body: 'Every customer is a member. Spend more, unlock more.' },
  '/how-it-works': { title: 'How GiftCompass Works – AI Gift Finder, Wrapping and Delivery', description: 'Find a gift with the AI Gift Finder or browse the store, pay GiftCompass securely, and we prepare, gift-wrap and deliver your order.',
    h1: 'How GiftCompass works', body: 'Discover, buy from us, and we wrap and deliver.' },
  '/about': { title: 'About GiftCompass', description: 'GiftCompass is an AI-powered online gift retailer in Saudi Arabia. We buy from established brands and suppliers, hold our own stock, and gift-wrap and deliver every order.',
    h1: 'About GiftCompass', body: 'We are a Saudi online gift retailer with an AI gift finder.' },
  '/delivery': { title: 'Delivery, Gift Wrapping and Returns | GiftCompass', description: 'Delivery areas and fees, gift-wrapping options and how returns work at GiftCompass.', h1: 'Delivery & gift wrapping', body: '' },
  '/privacy': { title: 'Privacy Policy | GiftCompass', description: 'What GiftCompass collects, how it is used and stored, how TikTok data and consent requests are handled, and how to delete your data or account.', legal: 'privacy' },
  '/terms': { title: 'Terms of Use and Sale | GiftCompass', description: 'The terms for using GiftCompass and buying from GiftCompass, including payment, delivery, gift wrapping, refunds and the AI Gift Finder.', legal: 'terms' },
  '/sign-in': { title: 'Sign In | GiftCompass', description: 'Sign in to GiftCompass.', noindex: true },
  '/register': { title: 'Create Your Account | GiftCompass', description: 'Create a free GiftCompass account and membership.', noindex: true },
  '/forgot-password': { title: 'Reset Password | GiftCompass', description: 'Reset your GiftCompass password.', noindex: true },
  '/reset-password': { title: 'Choose a New Password | GiftCompass', description: 'Choose a new GiftCompass password.', noindex: true },
  '/verify-email': { title: 'Confirm Email | GiftCompass', description: 'Confirm your email address.', noindex: true },
  '/checkout/return': { title: 'Payment | GiftCompass', description: 'Payment status.', noindex: true }
};
const PUBLIC_SITEMAP = ['/', '/shop', '/categories', '/gift-finder', '/membership', '/how-it-works', '/about', '/delivery', '/privacy', '/terms'];

const legalHtml = (name) => legal.toHtml(legal.doc(name, { tiktokLoginEnabled: tiktok.loginKitConfig().configured, store }));

function renderPage(req, pathname, status = 200) {
  const base = baseUrl(req);
  let meta = PAGES[pathname];
  let jsonLd = [];
  let ssr = '';
  const prow = pathname.startsWith('/gifts/') ? store.getRow(decodeURIComponent(pathname.slice(7))) : null;
  const product = prow && prow.status === 'active' ? store.publicProduct(prow) : null;
  if (product) {
    const stockText = product.stockStatus === 'out_of_stock' ? 'Out of stock' : 'In stock';
    meta = { title: `${product.name}${product.brand ? ` – ${product.brand}` : ''} | GiftCompass`, description: `${product.name}${product.brand ? ` by ${product.brand}` : ''}, SAR ${product.priceSAR} including VAT, sold and delivered by GiftCompass. ${product.description || ''}`.slice(0, 300),
      h1: product.name, body: `${product.brand ? `${product.brand} · ` : ''}SAR ${product.priceSAR} · ${stockText} · Sold and delivered by GiftCompass`, image: product.image };
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'Product', name: product.name, image: product.image ? [product.image] : undefined, brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined, category: product.category,
      description: product.description || product.name, sku: product.sku || product.id,
      offers: { '@type': 'Offer', price: String(product.priceSAR), priceCurrency: 'SAR', url: `${base}/gifts/${encodeURIComponent(product.id)}`,
        availability: product.stockStatus === 'out_of_stock' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', seller: { '@type': 'Organization', name: SITE } } });
  } else if (!meta && pathname.startsWith('/gifts/')) { status = 404; }
  if (!meta && /^\/(?:shop|categories)\/[\w-]+$/.test(pathname) && store.DEPARTMENTS.some((d) => d.id === pathname.split('/')[2])) { const d = store.DEPARTMENTS.find((x) => x.id === pathname.split('/')[2]); meta = { title: `${d.en} Gifts | GiftCompass`, description: `Shop ${d.en.toLowerCase()} gifts at GiftCompass, with gift wrapping and delivery across Saudi Arabia.`, h1: d.en, body: '' }; }
  if (!meta && (pathname.startsWith('/consent/') || pathname.startsWith('/pay/') || pathname.startsWith('/admin'))) meta = { title: SITE, description: PAGES['/'].description, noindex: true };
  if (!meta && (pathname === '/app' || pathname.startsWith('/app/') || pathname === '/research')) meta = { title: `${SITE}`, description: PAGES['/'].description, noindex: true };
  if (!meta) { status = 404; meta = { title: 'Page not found | GiftCompass', description: PAGES['/'].description, noindex: true, h1: 'Page not found', body: '' }; }
  if (pathname === '/') {
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'Organization', name: SITE, url: base, logo: `${base}/logo.png` });
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, url: base });
  }
  if (meta.h1) ssr = `<h1>${esc(meta.h1)}</h1><p>${esc(meta.body)}</p>`;
  if (meta.legal) ssr = legalHtml(meta.legal);
  if (pathname === '/shop') ssr += `<ul>${store.listRows().slice(0, 80).map((r) => store.publicProduct(r)).map((p) => `<li><a href="/gifts/${encodeURIComponent(p.id)}">${esc(p.brand || '')} ${esc(p.name)}</a> – SAR ${p.priceSAR}</li>`).join('')}</ul>`;
  if (pathname === '/categories') ssr += `<ul>${store.DEPARTMENTS.map((d) => `<li><a href="/shop/${d.id}">${esc(d.en)}</a></li>`).join('')}</ul>`;
  const canonical = `${base}${pathname === '/' ? '/' : pathname}`;
  const head = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}">`,
    `<link rel="canonical" href="${esc(canonical)}">`,
    meta.noindex ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow">',
    `<meta property="og:type" content="${product ? 'product' : 'website'}">`, `<meta property="og:site_name" content="${SITE}">`,
    `<meta property="og:title" content="${esc(meta.title)}">`, `<meta property="og:description" content="${esc(meta.description)}">`,
    `<meta property="og:url" content="${esc(canonical)}">`, `<meta property="og:image" content="${esc(meta.image || `${base}/og-image.png`)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    process.env.GOOGLE_SITE_VERIFICATION ? `<meta name="google-site-verification" content="${esc(process.env.GOOGLE_SITE_VERIFICATION)}">` : '',
    ...jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`)
  ].filter(Boolean).join('\n  ');
  return { status, html: INDEX_HTML.replace('<!--HEAD-->', head).replace('<!--SSR-->', ssr) };
}

function serveStatic(req, res, pathname) {
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return false;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || path.basename(file) === 'index.html') return false;
  const ext = path.extname(file);
  const long = ['.woff2', '.png', '.jpg', '.webp', '.svg'].includes(ext);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': long ? 'public, max-age=604800' : 'no-cache', ...secHeaders(req) });
  res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
  return true;
}

/* ---------------- helpers ---------------- */
const owner = (u) => `u:${u.id}`;
function needUser(req, res) { const u = auth.currentUser(req); if (!u) { fail(req, res, 401, 'Please sign in to continue.'); return null; } return u; }
function needAdmin(req, res) { const u = needUser(req, res); if (!u) return null; if (u.role !== 'admin') { fail(req, res, 403, 'This area is for the GiftCompass team.'); return null; } return u; }
const pub = (u) => u && ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt, membershipId: u.membershipId || null, lang: u.lang || null });
const view = (id) => { const r = store.getRow(id); return r && r.status === 'active' ? store.publicProduct(r) : null; };
const CUSTOMER_LABELS = () => ({
  interests: { tech: 'Technology', gaming: 'Gaming', beauty: 'Beauty & skincare', fashion: 'Fashion', sports: 'Sports', fitness: 'Fitness', reading: 'Books', photography: 'Photography',
    travel: 'Travel', home_decor: 'Home decor', fragrance: 'Fragrances', cooking: 'Food', coffee: 'Coffee', art: 'Art', jewelry: 'Jewelry', music: 'Music', outdoors: 'Outdoors', plants: 'Plants' }
});

/* ---------------- routes ---------------- */
let evalRunning = false;
const R = [];
const route = (method, re, fn) => R.push([method, re, fn]);

route('GET', /^\/api\/health$/, async (req, res) => sendJSON(req, res, 200, { ok: true, uptimeSeconds: Math.round(process.uptime()), encoder: emb.state.status,
  catalogue: { products: catalog.products.length, embedded: !!catalog.embeddings }, database: { schemaVersion: db.schemaVersion(), persistent: db.DB_PATH !== ':memory:' }, payments: require('./src/payments').status().configured, email: !!messaging.emailProvider(), demo: require('./src/demo').enabled() }));

// ---- auth
route('POST', /^\/api\/auth\/register$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
  const r = auth.register(req, b); if (r.errors) return fail(req, res, r.status, ...r.errors);
  store.ensureMembershipId(r.user.id);
  if (messaging.emailProvider()) consent.sendVerification(r.user, baseUrl(req)).catch(() => {});
  sendJSON(req, res, 201, { ok: true, user: pub(db.getUser(r.user.id)) }, { 'Set-Cookie': r.cookie }); });
route('POST', /^\/api\/auth\/login$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
  const r = auth.login(req, b); if (r.errors) return fail(req, res, r.status, ...r.errors);
  sendJSON(req, res, 200, { ok: true, user: pub(r.user) }, { 'Set-Cookie': r.cookie }); });
route('POST', /^\/api\/auth\/logout$/, async (req, res) => { const r = auth.logout(req); sendJSON(req, res, 200, { ok: true }, { 'Set-Cookie': r.cookie }); });
route('GET', /^\/api\/auth\/me$/, async (req, res) => { const u = auth.currentUser(req);
  sendJSON(req, res, 200, { ok: true, user: pub(u), emailResetAvailable: auth.mailConfigured(), unread: u ? require('./src/notify').unread(u.id) : 0 }); });
route('POST', /^\/api\/auth\/forgot$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
  const r = await auth.forgotPassword(req, b, baseUrl(req)); if (r.errors) return sendJSON(req, res, r.status, { ok: false, errors: r.errors, emailConfigured: r.emailConfigured });
  sendJSON(req, res, 200, { ok: true, message: r.message }); });
route('POST', /^\/api\/auth\/reset$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
  const r = auth.resetPassword(b); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true }); });
route('POST', /^\/api\/account\/password$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  const r = auth.changePassword(req, u, b); if (r.errors) return fail(req, res, r.status, ...r.errors); sendJSON(req, res, 200, { ok: true }); });
route('POST', /^\/api\/account\/profile$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  const name = String(b.name || '').trim(); if (name.length < 2 || name.length > 60 || /[<>]/.test(name)) return fail(req, res, 422, 'Please enter a name of 2–60 characters.');
  sendJSON(req, res, 200, { ok: true, user: pub(db.updateUser(u.id, { name })) }); });
route('DELETE', /^\/api\/account$/, async (req, res) => { const u = needUser(req, res); if (!u) return;
  if (require('./src/demo').isDemoAdmin(u)) return fail(req, res, 403, 'The shared demo admin account cannot be deleted.');
  if (orders.activeOrders(u.id).length) return fail(req, res, 409, 'You have an order that is still being prepared or delivered. You can delete your account once it has been delivered, or contact us to cancel it.');
  const deleted = db.deleteUser(u.id); sendJSON(req, res, 200, { ok: true, deleted }, { 'Set-Cookie': auth.clearCookie(req) }); });

// ---- options & catalogue (public)
route('GET', /^\/api\/legal\/(privacy|terms)$/, async (req, res, m) => sendJSON(req, res, 200, { ok: true, doc: m[1], updated: legal.UPDATED, html: legalHtml(m[1]) }));
route('GET', /^\/api\/options$/, async (req, res) => sendJSON(req, res, 200, {
  labels: LABELS, limits: LIMITS, weights: WEIGHTS, interests: Object.fromEntries(Object.entries(INTERESTS).map(([k, v]) => [k, v.label])), customer: CUSTOMER_LABELS(),
  methods: METHODS.map((m) => ({ id: m, label: METHOD_LABELS[m] })), rankingParams: rankingParams() }));
// ---- recommendations (signed in)
/** Recommendation results show GiftCompass store data (live price and stock); in-stock gifts come first. */
function shopResults(out) {
  const showOut = !!store.getSetting('recommend_out_of_stock');
  const sold = store.soldCounts();
  out.results = out.results.map((r) => { const row = store.getRow(r.product.id); return row && row.status === 'active' ? { ...r, product: store.publicProduct(row, sold[row.id] || 0) } : null; })
    .filter((r) => r && (showOut || r.product.stockStatus !== 'out_of_stock'));
  out.results.sort((a, b) => (a.product.stockStatus === 'out_of_stock') - (b.product.stockStatus === 'out_of_stock') || a.rank - b.rank);
  out.results.forEach((r, i) => { r.rank = i + 1; });
  out.inStockCount = out.results.filter((r) => r.product.stockStatus !== 'out_of_stock').length;
  return out;
}
route('POST', /^\/api\/recommend$/, async (req, res) => {
  const u = needUser(req, res); if (!u) return;
  const body = await readJSON(req, res); if (!body) return;
  const out = await recommendGifts(catalog, body, { method: METHODS.includes(body.method) ? body.method : 'hybrid', k: 8, alternatives: 8 });
  if (!out.ok) return sendJSON(req, res, 422, out);
  shopResults(out);
  let recipientId = typeof body.recipientId === 'string' ? body.recipientId.slice(0, 64) : null;
  if (body.saveRecipient && typeof body.recipientName === 'string' && body.recipientName.trim()) {
    recipientId = db.saveRecipient(owner(u), { id: recipientId, name: body.recipientName.trim().slice(0, 60), relationship: out.profile.relationship,
      profile: { ...body, freeText: body.source === 'tiktok' ? '' : body.freeText, method: undefined, saveRecipient: undefined, recipientName: undefined, recipientId: undefined } });
  }
  out.searchId = db.addSearch({ clientId: owner(u), source: body.source === 'tiktok' ? 'tiktok' : 'questionnaire', method: out.method,
    profile: { ...out.profile, freeText: body.source !== 'tiktok' && typeof body.freeText === 'string' ? body.freeText.slice(0, 500) : '', keywords: Array.isArray(body.keywords) ? body.keywords.slice(0, 12) : [], dislikes: Array.isArray(body.dislikes) ? body.dislikes.slice(0, 20) : [] },
    resultIds: out.results.map((r) => r.product.id), analysisId: typeof body.analysisId === 'string' ? body.analysisId.slice(0, 64) : null, recipientId });
  out.recipientId = recipientId;
  if (u.role !== 'admin') { delete out.params; delete out.encoder; delete out.rankedIds; }
  return sendJSON(req, res, 200, { ...out, notice: catalog.notice });
});
route('GET', /^\/api\/searches\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return;
  const s = db.getSearch(owner(u), m[1]); if (!s) return fail(req, res, 404, 'Not found.'); sendJSON(req, res, 200, { ok: true, search: s }); });

// ---- TikTok (signed in)
route('GET', /^\/api\/tiktok\/status$/, async (req, res) => { const lk = tiktok.loginKitConfig(); sendJSON(req, res, 200, { ok: true, loginKit: { configured: lk.configured, reason: lk.reason } }); });
// The old buyer-side TikTok analyzer (a buyer pasting someone's captions) was removed: TikTok interests are now only
// shared by the recipient themselves through a consent request (src/consent.js, /api/consent/*).
route('GET', /^\/auth\/tiktok\/callback$/, async (req, res) => { const qs = new URL(req.url, 'http://x').searchParams;
  const r = await consent.finishOAuth({ code: qs.get('code'), state: qs.get('state'), error: qs.get('error'), scopes: qs.get('scopes') }, catalog);
  res.writeHead(302, { Location: r.id ? `/consent/review/${encodeURIComponent(r.id)}?tiktok=${r.ok ? 'connected' : 'error'}` : '/?tiktok=expired' }); res.end(); });

// ---- dashboard data, recipients, wishlist, cart, history (signed in)
route('GET', /^\/api\/dashboard$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const o = owner(u);
  sendJSON(req, res, 200, { ok: true, user: pub(u), recipients: db.listRecipients(o), searches: db.listSearches(o).slice(0, 10), wishlist: db.listSaved(o).map((s) => ({ ...s, product: view(s.productId) })).filter((s) => s.product), cart: ctx.cartView(u),
    orders: db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 5', [u.id]).map((x) => orders.orderView(x)), membership: orders.membership(u.id) }); });
route('GET', /^\/api\/recipients$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, recipients: db.listRecipients(owner(u)) }); });
route('POST', /^\/api\/recipients$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  const name = String(b.name || '').trim(); if (!name || name.length > 60) return fail(req, res, 422, 'Please give this person a name (up to 60 characters).');
  const id = db.saveRecipient(owner(u), { id: b.id, name, relationship: b.profile && b.profile.relationship, profile: b.profile || {} }); sendJSON(req, res, 200, { ok: true, id }); });
route('DELETE', /^\/api\/recipients\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.deleteRecipient(owner(u), m[1]); sendJSON(req, res, 200, { ok: true }); });
route('GET', /^\/api\/wishlist$/, async (req, res) => { const u = needUser(req, res); if (!u) return;
  sendJSON(req, res, 200, { ok: true, items: db.listSaved(owner(u)).map((s) => ({ ...s, product: view(s.productId) })).filter((s) => s.product) }); });
route('POST', /^\/api\/wishlist$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  if (!view(b.productId)) return fail(req, res, 422, 'Unknown product.'); db.save(owner(u), b.productId); sendJSON(req, res, 200, { ok: true }); });
route('DELETE', /^\/api\/wishlist\/([^/]{2,120})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.unsave(owner(u), decodeURIComponent(m[1])); sendJSON(req, res, 200, { ok: true }); });
route('GET', /^\/api\/history$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const o = owner(u);
  sendJSON(req, res, 200, { ok: true, searches: db.listSearches(o), analyses: db.listAnalyses(o), feedback: db.listFeedback(o) }); });
route('DELETE', /^\/api\/history\/searches\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.deleteSearch(owner(u), m[1]); sendJSON(req, res, 200, { ok: true }); });
route('DELETE', /^\/api\/history\/analyses\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.deleteAnalysis(owner(u), m[1]); sendJSON(req, res, 200, { ok: true }); });
route('DELETE', /^\/api\/my-data$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, deleted: db.deleteAll(owner(u)) }); });
route('POST', /^\/api\/feedback$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  if (!catalog.byId.has(b.productId) || ![1, -1, 0].includes(b.vote)) return fail(req, res, 422, 'Unknown product or invalid vote.');
  db.setFeedback({ clientId: owner(u), searchId: typeof b.searchId === 'string' ? b.searchId.slice(0, 64) : null, productId: b.productId, vote: b.vote }); sendJSON(req, res, 200, { ok: true }); });

// ---- research area (admin only)
route('GET', /^\/api\/research\/dataset$/, async (req, res) => { if (!needAdmin(req, res)) return;
  sendJSON(req, res, 200, { ok: true, shop: catalog.stats(), research: getResearchCatalog().stats(), feedback: db.feedbackSummary(), database: db.counts() }); });
route('GET', /^\/api\/research\/evaluation$/, async (req, res) => { if (!needAdmin(req, res)) return;
  if (!fs.existsSync(RESULTS_FILE)) return sendJSON(req, res, 200, { ok: true, available: false, message: 'No results yet. Run npm run evaluate.' });
  sendJSON(req, res, 200, { ok: true, available: true, results: JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')) }); });
route('POST', /^\/api\/research\/evaluation\/run$/, async (req, res) => { if (!needAdmin(req, res)) return;
  if (evalRunning) return fail(req, res, 409, 'The experiments are already running.'); evalRunning = true;
  try { const { runAll } = require('./scripts/evaluate'); sendJSON(req, res, 200, { ok: true, available: true, results: await runAll({ catalog: getResearchCatalog(), write: !PROD }) }); }
  catch (e) { fail(req, res, 500, `The experiments failed: ${String(e.message || e).slice(0, 200)}`); } finally { evalRunning = false; } });
route('POST', /^\/api\/research\/compare$/, async (req, res) => { if (!needAdmin(req, res)) return; const body = await readJSON(req, res); if (!body) return;
  const out = {};
  for (const m of METHODS) { const r = await recommendGifts(catalog, body, { method: m, k: 4, alternatives: 0 }); if (!r.ok) return sendJSON(req, res, 422, r);
    out[m] = { label: METHOD_LABELS[m], fallback: r.fallback, ms: r.stats.ms, results: r.results.map((x) => ({ id: x.product.id, name: x.product.name, score: x.score })) }; }
  sendJSON(req, res, 200, { ok: true, methods: out, encoder: emb.state }); });

/* ---------------- server ---------------- */
const KNOWN_PAGE = (p) => PAGES[p] || p === '/app' || p.startsWith('/app/') || p === '/research' || p.startsWith('/gifts/');
const ctx = { route, sendJSON, fail, readJSON, needUser, needAdmin, baseUrl, getCatalog: () => catalog, reloadCatalog, parseCookies: require('./src/auth').parseCookies, isHttps: require('./src/auth').isHttps,
  currentUser: (req) => auth.currentUser(req), log };
require('./src/routes-shop')(ctx);
// legacy URL from the referral-era site
const REDIRECTS = { '/discover-gifts': '/shop', '/app/discover': '/gift-finder', '/app/tiktok': '/app/gift-finder/tiktok' };

const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  res.on('finish', () => { if (pathname.startsWith('/api/') || res.statusCode >= 500) log(res.statusCode >= 500 ? 'error' : 'info', 'request', { method: req.method, path: pathname, status: res.statusCode, ms: Date.now() - t0 }); });
  try {
    if (pathname.startsWith('/api/') && !auth.csrfOk(req)) return fail(req, res, 403, 'Request blocked (cross-site or not JSON).');
    for (const [method, re, handler] of R) {
      const m = pathname.match(re);
      if (m && req.method === method) return await handler(req, res, m);
    }
    if (pathname.startsWith('/api/') || pathname.startsWith('/auth/')) {
      const known = R.some(([, re]) => re.test(pathname));
      return fail(req, res, known ? 405 : 404, known ? 'Method not allowed.' : 'Unknown endpoint.');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': MIME['.txt'], ...secHeaders(req) });
      return res.end(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /research\nDisallow: /auth/\nDisallow: /admin\nDisallow: /consent/\nDisallow: /pay/\nDisallow: /orders/\nDisallow: /checkout/\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`);
    }
    if (pathname === '/sitemap.xml') {
      const base = baseUrl(req); const day = (catalog.builtAt || new Date().toISOString().slice(0, 10));
      const urls = [...PUBLIC_SITEMAP.map((p) => [p, p === '/' ? '1.0' : '0.8']), ...store.DEPARTMENTS.map((d) => [`/shop/${d.id}`, '0.7']), ...store.listRows().map((p) => [`/gifts/${encodeURIComponent(p.id)}`, '0.6'])];
      res.writeHead(200, { 'Content-Type': MIME['.xml'], ...secHeaders(req) });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, pr]) => `  <url><loc>${esc(base + u)}</loc><lastmod>${day}</lastmod><priority>${pr}</priority></url>`).join('\n')}\n</urlset>\n`);
    }
    if (REDIRECTS[pathname]) { res.writeHead(301, { Location: REDIRECTS[pathname] }); return res.end(); }
    const inv = pathname.match(/^\/orders\/([\w-]{6,40})\/invoice$/);
    if (inv) {
      const u = auth.currentUser(req); const o = orders.getOrderByNumber(inv[1]);
      if (!u || !o || (o.user_id !== u.id && (u.role !== 'admin' || require('./src/demo').isDemoAdmin(u)))) { res.writeHead(404, { 'Content-Type': MIME['.html'], ...secHeaders(req) }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', ...secHeaders(req) }); return res.end(await orders.invoiceHtml(o));
    }
    if (pathname !== '/' && serveStatic(req, res, pathname)) return undefined;
    const page = renderPage(req, KNOWN_PAGE(pathname) || pathname === '/' ? pathname : pathname);
    res.writeHead(page.status, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache', ...secHeaders(req) });
    return res.end(req.method === 'HEAD' ? undefined : page.html);
  } catch (e) {
    log('error', 'unhandled', { path: pathname, error: String(e && e.stack || e).slice(0, 2000) });
    if (!res.headersSent) return fail(req, res, 500, 'Something went wrong on our side. Please try again.');
    return undefined;
  }
});

let sweeper = null;
async function start(port = PORT) {
  await db.init();
  reloadCatalog();
  if (!sweeper) sweeper = setInterval(() => { try { orders.sweepExpired(); consent.sweep(); require('./src/demo').topUp(); } catch (e) { log('error', 'sweep failed', { error: e.message }); } }, 60e3).unref();
  return new Promise((resolve) => server.listen(port, '0.0.0.0', () => {
    log('info', `GiftCompass running on port ${server.address().port}`, { db: db.DB_PATH, products: catalog.products.length, env: process.env.NODE_ENV || 'development' });
    catalog.ensureEmbeddings().then((ok) => log('info', ok ? `Sentence-BERT ready (${emb.state.source}); ${catalog.products.length} products embedded in ${catalog.embeddingMs} ms` : `Sentence-BERT unavailable: ${emb.state.error}. BM25 fallback in use.`)).catch(() => {});
    resolve(server);
  }));
}

if (require.main === module) {
  start();
  const stop = (sig) => { log('info', `shutting down (${sig})`); try { db.flush(); } catch (e) { log('error', 'flush failed', { error: e.message }); } server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGINT', () => stop('SIGINT')); process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('unhandledRejection', (e) => log('error', 'unhandledRejection', { error: String(e && e.stack || e).slice(0, 2000) }));
}
module.exports = { server, start, getCatalog: () => catalog };
