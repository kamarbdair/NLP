'use strict';
/**
 * GiftCompass web server (Node.js 18+). Start with `node server.js` → http://localhost:3000 (PORT env in production).
 *
 * Public pages (server-rendered meta + single-page app): / · /discover-gifts · /gifts/:id · /how-it-works · /about ·
 * /privacy · /terms · /sign-in · /register · /forgot-password · /reset-password
 * Customer area (sign-in required): /app (dashboard) · /app/discover · /app/questionnaire · /app/tiktok · /app/results ·
 * /app/wishlist · /app/cart · /app/recipients · /app/history · /app/account
 * Research area (admin accounts only, ADMIN_EMAILS): /research — NLP experiments, dataset statistics, method comparison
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
const db = require('./src/db');
const auth = require('./src/auth');
tiktok.useStore({ get: db.tiktokGet, save: db.tiktokSave, remove: db.tiktokRemove });
const emb = require('./src/nlp/embeddings');
const { INTERESTS } = require('./src/nlp/taxonomy');

const PORT = Number(process.env.PORT) || 3000;
const PROD = process.env.NODE_ENV === 'production';
const PUBLIC_DIR = path.join(__dirname, 'public');
const RESULTS_FILE = path.join(__dirname, 'docs', 'results', 'latest.json');
const catalog = new Catalog();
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
  '/': { title: 'GiftCompass – Find the Perfect Gift in Saudi Arabia', description: 'Discover thoughtful, personalised gifts from trusted brands and Saudi retailers, matched to the people you love, their interests and what makes them unique.',
    h1: 'Find the Perfect Gift. Make Every Moment Special.', body: 'Discover thoughtful, personalized gifts based on the people you love, their interests, and what makes them unique.' },
  '/discover-gifts': { title: 'Explore Gifts from Top Brands in Saudi Arabia | GiftCompass', description: 'Browse real gifts from Jarir, Sephora, FACES, Nike, Decathlon, Swarovski, Bateel, Rituals and more, with SAR prices and links to buy from the retailer.',
    h1: 'Explore gifts', body: 'Real products from trusted Saudi retailers and global brands, with prices in SAR.' },
  '/how-it-works': { title: 'How GiftCompass Works – Personalised Gift Recommendations', description: 'Tell us about the person or share their TikTok interests, and GiftCompass recommends real gifts that match their personality, interests and your budget.',
    h1: 'How GiftCompass works', body: 'Describe the person, review what we understood, and get gift ideas you can buy from trusted retailers.' },
  '/about': { title: 'About GiftCompass', description: 'GiftCompass helps people in Saudi Arabia choose meaningful gifts by understanding the recipient, then pointing to real products from trusted retailers.',
    h1: 'About GiftCompass', body: 'We help you choose gifts that feel personal.' },
  '/privacy': { title: 'Privacy Policy | GiftCompass', description: 'How GiftCompass collects, uses and deletes your information.', h1: 'Privacy policy', body: '' },
  '/terms': { title: 'Terms of Use | GiftCompass', description: 'Terms of using GiftCompass.', h1: 'Terms of use', body: '' },
  '/sign-in': { title: 'Sign In | GiftCompass', description: 'Sign in to GiftCompass to discover personalised gifts.', noindex: true },
  '/register': { title: 'Create Your Account | GiftCompass', description: 'Create a free GiftCompass account to save recipients, wishlists and gift ideas.', noindex: true },
  '/forgot-password': { title: 'Reset Password | GiftCompass', description: 'Reset your GiftCompass password.', noindex: true },
  '/reset-password': { title: 'Choose a New Password | GiftCompass', description: 'Choose a new GiftCompass password.', noindex: true }
};
const PUBLIC_SITEMAP = ['/', '/discover-gifts', '/how-it-works', '/about', '/privacy', '/terms'];

function renderPage(req, pathname, status = 200) {
  const base = baseUrl(req);
  let meta = PAGES[pathname];
  let jsonLd = [];
  let ssr = '';
  const product = pathname.startsWith('/gifts/') ? catalog.byId.get(decodeURIComponent(pathname.slice(7))) : null;
  if (product) {
    meta = { title: `${product.name} – ${product.brand} | GiftCompass`, description: `${product.name} by ${product.brand}, SAR ${product.priceSAR} at ${product.retailer}. ${product.description || ''}`.slice(0, 300),
      h1: product.name, body: `${product.brand} · SAR ${product.priceSAR} · sold by ${product.retailer}`, image: product.image };
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'Product', name: product.name, image: [product.image], brand: { '@type': 'Brand', name: product.brand }, category: product.category,
      description: product.description || product.name,
      offers: { '@type': 'Offer', price: String(product.priceSAR), priceCurrency: 'SAR', url: product.url, seller: { '@type': 'Organization', name: product.retailer } } });
  } else if (!meta && pathname.startsWith('/gifts/')) { status = 404; }
  if (!meta && (pathname === '/app' || pathname.startsWith('/app/') || pathname === '/research')) meta = { title: `${SITE}`, description: PAGES['/'].description, noindex: true };
  if (!meta) { status = 404; meta = { title: 'Page not found | GiftCompass', description: PAGES['/'].description, noindex: true, h1: 'Page not found', body: '' }; }
  if (pathname === '/') {
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'Organization', name: SITE, url: base, logo: `${base}/logo.png` });
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, url: base });
  }
  if (meta.h1) ssr = `<h1>${esc(meta.h1)}</h1><p>${esc(meta.body)}</p>`;
  if (pathname === '/discover-gifts') ssr += `<ul>${catalog.products.slice(0, 60).map((p) => `<li><a href="/gifts/${encodeURIComponent(p.id)}">${esc(p.brand)} ${esc(p.name)}</a> – SAR ${p.priceSAR}</li>`).join('')}</ul>`;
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
const pub = (u) => u && ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });
const view = (id) => (catalog.byId.has(id) ? catalog.view(catalog.byId.get(id)) : null);
function cartView(u) {
  const lines = db.listCart(owner(u)).map((l) => ({ ...l, product: view(l.productId) })).filter((l) => l.product);
  const byRetailer = {};
  for (const l of lines) (byRetailer[l.product.retailer] = byRetailer[l.product.retailer] || []).push(l);
  const total = Math.round(lines.reduce((s, l) => s + l.qty * l.product.priceSAR, 0) * 100) / 100;
  return { lines, itemCount: lines.reduce((s, l) => s + l.qty, 0), totalSAR: total,
    retailers: Object.entries(byRetailer).map(([retailer, ls]) => ({ retailer, lines: ls, subtotalSAR: Math.round(ls.reduce((s, l) => s + l.qty * l.product.priceSAR, 0) * 100) / 100 })) };
}
const CUSTOMER_LABELS = () => ({
  interests: { tech: 'Technology', gaming: 'Gaming', beauty: 'Beauty & skincare', fashion: 'Fashion', sports: 'Sports', fitness: 'Fitness', reading: 'Books', photography: 'Photography',
    travel: 'Travel', home_decor: 'Home decor', fragrance: 'Fragrances', cooking: 'Food', coffee: 'Coffee', art: 'Art', jewelry: 'Jewelry', music: 'Music', outdoors: 'Outdoors', plants: 'Plants' }
});

/* ---------------- routes ---------------- */
let evalRunning = false;
const R = [];
const route = (method, re, fn) => R.push([method, re, fn]);

route('GET', /^\/api\/health$/, async (req, res) => sendJSON(req, res, 200, { ok: true, uptimeSeconds: Math.round(process.uptime()), encoder: emb.state.status,
  catalogue: { products: catalog.products.length, embedded: !!catalog.embeddings }, database: { schemaVersion: db.schemaVersion(), persistent: db.DB_PATH !== ':memory:' } }));

// ---- auth
route('POST', /^\/api\/auth\/register$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
  const r = auth.register(req, b); if (r.errors) return fail(req, res, r.status, ...r.errors);
  sendJSON(req, res, 201, { ok: true, user: pub(r.user) }, { 'Set-Cookie': r.cookie }); });
route('POST', /^\/api\/auth\/login$/, async (req, res) => { const b = await readJSON(req, res); if (!b) return;
  const r = auth.login(req, b); if (r.errors) return fail(req, res, r.status, ...r.errors);
  sendJSON(req, res, 200, { ok: true, user: pub(r.user) }, { 'Set-Cookie': r.cookie }); });
route('POST', /^\/api\/auth\/logout$/, async (req, res) => { const r = auth.logout(req); sendJSON(req, res, 200, { ok: true }, { 'Set-Cookie': r.cookie }); });
route('GET', /^\/api\/auth\/me$/, async (req, res) => { const u = auth.currentUser(req); sendJSON(req, res, 200, { ok: true, user: pub(u), emailResetAvailable: auth.mailConfigured() }); });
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
  await tiktok.disconnect(owner(u)).catch(() => {});   // revoke at TikTok before the stored tokens are deleted
  const deleted = db.deleteUser(u.id); sendJSON(req, res, 200, { ok: true, deleted }, { 'Set-Cookie': auth.clearCookie(req) }); });

// ---- options & catalogue (public)
route('GET', /^\/api\/options$/, async (req, res) => sendJSON(req, res, 200, {
  labels: LABELS, limits: LIMITS, weights: WEIGHTS, interests: Object.fromEntries(Object.entries(INTERESTS).map(([k, v]) => [k, v.label])), customer: CUSTOMER_LABELS(),
  methods: METHODS.map((m) => ({ id: m, label: METHOD_LABELS[m] })), rankingParams: rankingParams() }));
route('GET', /^\/api\/products$/, async (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams;
  let list = catalog.products.map((p) => catalog.view(p));
  const term = (q.get('q') || '').toLowerCase().trim();
  if (term) list = list.filter((p) => `${p.name} ${p.brand} ${p.category} ${p.retailer}`.toLowerCase().includes(term));
  for (const [key, field] of [['category', 'category'], ['brand', 'brand'], ['retailer', 'retailer']]) { const v = q.get(key); if (v) list = list.filter((p) => p[field] === v); }
  if (q.get('interest')) list = list.filter((p) => p.interests.includes(q.get('interest')));
  const min = Number(q.get('min')); const max = Number(q.get('max'));
  if (Number.isFinite(min) && q.get('min')) list = list.filter((p) => p.priceSAR >= min);
  if (Number.isFinite(max) && q.get('max')) list = list.filter((p) => p.priceSAR <= max);
  const sort = q.get('sort');
  if (sort === 'price_asc') list.sort((a, b) => a.priceSAR - b.priceSAR); else if (sort === 'price_desc') list.sort((a, b) => b.priceSAR - a.priceSAR);
  const facets = (field) => [...new Set(catalog.products.map((p) => p[field]))].sort();
  sendJSON(req, res, 200, { ok: true, notice: catalog.notice, total: list.length, products: list, facets: { category: facets('category'), brand: facets('brand'), retailer: facets('retailer') } });
});
route('GET', /^\/api\/products\/([^/]+)$/, async (req, res, m) => { const p = view(decodeURIComponent(m[1])); if (!p) return fail(req, res, 404, 'Product not found.'); sendJSON(req, res, 200, { ok: true, product: p, notice: catalog.notice }); });

// ---- recommendations (signed in)
route('POST', /^\/api\/recommend$/, async (req, res) => {
  const u = needUser(req, res); if (!u) return;
  const body = await readJSON(req, res); if (!body) return;
  const out = await recommendGifts(catalog, body, { method: METHODS.includes(body.method) ? body.method : 'hybrid', k: 8, alternatives: 8 });
  if (!out.ok) return sendJSON(req, res, 422, out);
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
route('GET', /^\/api\/tiktok\/status$/, async (req, res) => { const lk = tiktok.loginKitConfig(); const u = auth.currentUser(req);
  sendJSON(req, res, 200, { ok: true, loginKit: { configured: lk.configured, reason: lk.reason, scopes: lk.configured ? lk.scopes : [] }, account: u ? tiktok.accountStatus(owner(u)) : null }); });
route('POST', /^\/api\/tiktok\/disconnect$/, async (req, res) => { const u = needUser(req, res); if (!u) return; await readJSON(req, res);
  const r = await tiktok.disconnect(owner(u)); log('info', 'tiktok disconnected', { revoked: r.revoked }); sendJSON(req, res, 200, { ok: true, revoked: r.revoked }); });
route('POST', /^\/api\/tiktok\/analyze$/, async (req, res) => {
  const u = needUser(req, res); if (!u) return;
  const body = await readJSON(req, res, 3_000_000); if (!body) return;
  if (body.consent !== true) return fail(req, res, 400, 'Please confirm you have permission to use this content before it is analysed.');
  const items = []; const sources = [];
  if (typeof body.captions === 'string' && body.captions.trim()) { items.push({ source: 'pasted', text: body.captions }); sources.push({ type: 'pasted', ok: true, segments: body.captions.split(/\n+/).filter((s) => s.trim()).length }); }
  if (typeof body.exportJson === 'string' && body.exportJson.trim()) {
    const ex = tiktok.parseExport(body.exportJson);
    if (ex.ok) { items.push({ source: 'export', text: ex.texts.join('\n') }); sources.push({ type: 'export', ok: true, segments: ex.texts.length, fields: ex.fieldsUsed }); } else sources.push({ type: 'export', ok: false, error: ex.error });
  }
  // TikTok videos: the connected account's own public posts (Display API), reposted videos and other
  // video links (both read through TikTok's public oEmbed service). One dataset, de-duplicated by video
  // id, and every item keeps its origin so original and reposted content can be told apart.
  const seenVideos = new Set();
  const content = { original: 0, repost: 0, link: 0, duplicates: 0, repostsFromTikTokApi: false };
  const addVideo = (kind, id, text) => {
    if (id && seenVideos.has(id)) { content.duplicates++; return false; }
    if (id) seenVideos.add(id);
    content[kind]++; items.push({ source: kind === 'original' ? 'tiktok_original' : kind === 'repost' ? 'tiktok_repost' : 'oembed', text });
    return true;
  };
  if (body.tiktokAccount === true) {
    if (!tiktok.accountStatus(owner(u))) sources.push({ type: 'tiktok_account', ok: false, error: 'No TikTok account is connected. Use Continue with TikTok first.' });
    else {
      try {
        const a = await tiktok.accountTexts(owner(u));
        log('info', 'tiktok video.list', { pages: a.diag.pages, returned: a.diag.returned, withText: a.diag.withText, duplicates: a.diag.duplicates, hasMore: a.diag.hasMore, logId: a.diag.logId, scopeGranted: a.videoScope });
        if (a.bio) items.push({ source: 'loginkit_bio', text: a.bio });
        let originals = 0; for (const v of a.videos) if (addVideo('original', v.id, v.text)) originals++;
        const note = !a.videoScope ? 'Permission to read public videos was not granted, so no videos could be read from this account.'
          : a.diag.returned === 0 ? 'TikTok returned no public videos posted by this account. TikTok only shares videos the account posted itself and made public. Reposts, private videos and drafts are never shared with apps, so add reposted videos as links.'
            : originals === 0 ? `TikTok returned ${a.diag.returned} public video${a.diag.returned === 1 ? '' : 's'} posted by this account, but none had a title or description to analyse.` : null;
        sources.push({ type: 'tiktok_account', ok: originals > 0 || !!a.bio, originals, videosReturned: a.diag.returned, bioUsed: !!a.bio, error: note });
      } catch (e) {
        log('error', 'tiktok read failed', { code: e.code, logId: e.logId || null });
        sources.push({ type: 'tiktok_account', ok: false, reconnect: !!e.reconnect, error: e.reconnect ? 'The TikTok connection has expired or was removed. Please connect again.' : `Could not read from TikTok: ${String(e.message).slice(0, 140)}` });
      }
    }
  }
  const linkList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, 10) : []);
  for (const [kind, type, list] of [['repost', 'repost_link', linkList(body.repostUrls)], ['link', 'video_link', linkList(body.urls)]]) {
    if (!list.length) continue;
    for (const f of await tiktok.fetchOEmbed(list)) {
      if (!f.ok) { sources.push({ type, url: f.url, ok: false, error: f.error }); continue; }
      const added = addVideo(kind, f.videoId, f.text);
      sources.push({ type, url: f.url, ok: true, duplicate: !added });
    }
  }
  if (content.original || content.repost) log('info', 'tiktok content combined', { original: content.original, repost: content.repost, link: content.link, duplicates: content.duplicates });
  if (!items.length) return sendJSON(req, res, 422, { ok: false, errors: [sources.some((s) => !s.ok) ? 'We could not read any of the content you provided. See the details below.' : 'Please paste some captions, add public video or repost links, upload a TikTok data file or connect a TikTok account.'], sources });
  const out = await analyze(items, catalog);
  if (!out.ok) return sendJSON(req, res, 422, { ...out, sources });
  out.analysisId = db.addAnalysis({ clientId: owner(u), inputMethods: [...new Set(items.map((i) => i.source))], characters: out.stats.characters, profile: { ...out.profile, freeText: '' } });  // the submitted text itself is never stored
  sendJSON(req, res, 200, { ...out, sources, content, rawTextStored: false });
});
const TT_STATE_COOKIE = 'gc_tt_state';
const ttStateCookie = (req, value, maxAge) => `${TT_STATE_COOKIE}=${value}; Path=/auth/tiktok; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${auth.isHttps(req) ? '; Secure' : ''}`;
const redirect = (req, res, location, headers = {}) => { res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...secHeaders(req), ...headers }); res.end(); };
route('GET', /^\/auth\/tiktok\/login$/, async (req, res) => {
  const u = auth.currentUser(req); if (!u) return redirect(req, res, '/sign-in?next=%2Fapp%2Ftiktok');
  const a = tiktok.startAuthorization(owner(u));
  if (!a) return redirect(req, res, '/app/tiktok?tiktok=not_configured');
  redirect(req, res, a.url, { 'Set-Cookie': ttStateCookie(req, a.state, Math.round(tiktok.STATE_TTL_MS / 1000)) });
});
route('GET', /^\/auth\/tiktok\/callback$/, async (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const clear = { 'Set-Cookie': ttStateCookie(req, '', 0) };
  const u = auth.currentUser(req); if (!u) return redirect(req, res, '/sign-in?next=%2Fapp%2Ftiktok', clear);
  const r = await tiktok.completeAuthorization({ owner: owner(u), code: q.get('code'), state: q.get('state'), cookieState: auth.parseCookies(req)[TT_STATE_COOKIE],
    error: q.get('error'), errorDescription: q.get('error_description') });
  log(r.ok ? 'info' : 'error', 'tiktok callback', { status: r.status, detail: r.detail || null, scopes: r.scopes || null });
  redirect(req, res, `/app/tiktok?tiktok=${encodeURIComponent(r.status)}`, clear);   // the code and tokens never reach the page
});

// ---- dashboard data, recipients, wishlist, cart, history (signed in)
route('GET', /^\/api\/dashboard$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const o = owner(u);
  sendJSON(req, res, 200, { ok: true, user: pub(u), recipients: db.listRecipients(o), searches: db.listSearches(o).slice(0, 10), wishlist: db.listSaved(o).map((s) => ({ ...s, product: view(s.productId) })).filter((s) => s.product), cart: cartView(u) }); });
route('GET', /^\/api\/recipients$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, recipients: db.listRecipients(owner(u)) }); });
route('POST', /^\/api\/recipients$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  const name = String(b.name || '').trim(); if (!name || name.length > 60) return fail(req, res, 422, 'Please give this person a name (up to 60 characters).');
  const id = db.saveRecipient(owner(u), { id: b.id, name, relationship: b.profile && b.profile.relationship, profile: b.profile || {} }); sendJSON(req, res, 200, { ok: true, id }); });
route('DELETE', /^\/api\/recipients\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.deleteRecipient(owner(u), m[1]); sendJSON(req, res, 200, { ok: true }); });
route('GET', /^\/api\/wishlist$/, async (req, res) => { const u = needUser(req, res); if (!u) return;
  sendJSON(req, res, 200, { ok: true, items: db.listSaved(owner(u)).map((s) => ({ ...s, product: view(s.productId) })).filter((s) => s.product) }); });
route('POST', /^\/api\/wishlist$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  if (!catalog.byId.has(b.productId)) return fail(req, res, 422, 'Unknown product.'); db.save(owner(u), b.productId); sendJSON(req, res, 200, { ok: true }); });
route('DELETE', /^\/api\/wishlist\/([^/]{2,120})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.unsave(owner(u), decodeURIComponent(m[1])); sendJSON(req, res, 200, { ok: true }); });
route('GET', /^\/api\/cart$/, async (req, res) => { const u = needUser(req, res); if (!u) return; sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
route('POST', /^\/api\/cart$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const b = await readJSON(req, res); if (!b) return;
  if (!catalog.byId.has(b.productId)) return fail(req, res, 422, 'Unknown product.');
  const qty = Number.isInteger(b.qty) ? b.qty : 1; if (qty < 0 || qty > 10) return fail(req, res, 422, 'Quantity must be between 0 and 10.');
  if (b.set) db.cartSet(owner(u), b.productId, qty); else db.cartAdd(owner(u), b.productId, Math.max(1, qty));
  sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
route('DELETE', /^\/api\/cart\/([^/]{2,120})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.cartSet(owner(u), decodeURIComponent(m[1]), 0); sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
route('DELETE', /^\/api\/cart$/, async (req, res) => { const u = needUser(req, res); if (!u) return; db.clearCart(owner(u)); sendJSON(req, res, 200, { ok: true, cart: cartView(u) }); });
route('GET', /^\/api\/history$/, async (req, res) => { const u = needUser(req, res); if (!u) return; const o = owner(u);
  sendJSON(req, res, 200, { ok: true, searches: db.listSearches(o), analyses: db.listAnalyses(o), feedback: db.listFeedback(o) }); });
route('DELETE', /^\/api\/history\/searches\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.deleteSearch(owner(u), m[1]); sendJSON(req, res, 200, { ok: true }); });
route('DELETE', /^\/api\/history\/analyses\/([\w-]{8,64})$/, async (req, res, m) => { const u = needUser(req, res); if (!u) return; db.deleteAnalysis(owner(u), m[1]); sendJSON(req, res, 200, { ok: true }); });
route('DELETE', /^\/api\/my-data$/, async (req, res) => { const u = needUser(req, res); if (!u) return; await tiktok.disconnect(owner(u)).catch(() => {}); sendJSON(req, res, 200, { ok: true, deleted: db.deleteAll(owner(u)) }); });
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
    // TikTok for Developers "URL prefix" verification: serve the signature file TikTok issues, configured by env.
    const ttFile = (process.env.TIKTOK_VERIFICATION_FILE || '').trim();
    if (ttFile && /^[\w.-]{1,120}\.txt$/.test(ttFile) && pathname === `/${ttFile}`) {
      res.writeHead(200, { 'Content-Type': MIME['.txt'], 'Cache-Control': 'no-cache', ...secHeaders(req) });
      return res.end(process.env.TIKTOK_VERIFICATION_CONTENT || '');
    }
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': MIME['.txt'], ...secHeaders(req) });
      return res.end(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /research\nDisallow: /auth/\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`);
    }
    if (pathname === '/sitemap.xml') {
      const base = baseUrl(req); const day = (catalog.builtAt || new Date().toISOString().slice(0, 10));
      const urls = [...PUBLIC_SITEMAP.map((p) => [p, p === '/' ? '1.0' : '0.8']), ...catalog.products.map((p) => [`/gifts/${encodeURIComponent(p.id)}`, '0.6'])];
      res.writeHead(200, { 'Content-Type': MIME['.xml'], ...secHeaders(req) });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, pr]) => `  <url><loc>${esc(base + u)}</loc><lastmod>${day}</lastmod><priority>${pr}</priority></url>`).join('\n')}\n</urlset>\n`);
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

function logTikTokConfig() {
  const r = tiktok.configReport();   // never contains the client key, client secret or token key
  if (r.status === 'on') log('info', 'Sign in with TikTok: on', { scopes: r.scopes, redirectUri: r.redirectUri });
  else if (r.status === 'off') log('info', 'Sign in with TikTok: off (no TIKTOK_* variables set)');
  else log('error', 'Sign in with TikTok: off, configuration incomplete', { variablesSet: r.variablesSet, problems: r.problems });
}

async function start(port = PORT) {
  await db.init();
  logTikTokConfig();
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
module.exports = { server, start, catalog };
