'use strict';
/* GiftCompass storefront. Plain JavaScript single-page app (History API routing), no third-party scripts.
   Every product, price and recommendation comes from the GiftCompass API. */

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;            // only used with static strings written in this file
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, ['placeholder', 'aria-label', 'title'].includes(k) ? t(String(v)) : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(t(String(k))));
  return e;
}
function fill(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false).map((k) => (k.nodeType ? k : document.createTextNode(t(String(k)))))); return el; }
const sar = (n) => (isAr() ? `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ر.س` : `SAR ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`);
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const ss = { get(k, d) { try { const v = sessionStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }, del(k) { try { sessionStorage.removeItem(k); } catch { /* ignore */ } } };

class ApiError extends Error { constructor(msg, status, data) { super(msg); this.status = status; this.data = data; } }
async function api(path, { method = 'GET', body } = {}) {
  let res;
  try { res = await fetch(path, { method, credentials: 'same-origin', headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('We could not reach GiftCompass. Please check your connection and try again.', 0); }
  let data = {}; try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) { S.user = null; renderHeader(); }
    throw new ApiError((data.errors || [`Something went wrong (HTTP ${res.status}).`]).join(' '), res.status, data);
  }
  return data;
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; fill(btn, h('span', { class: 'spinner' }), ` ${label || 'Please wait…'}`); }
  else { btn.disabled = false; if (btn.dataset.label != null) btn.innerHTML = btn.dataset.label; }
}
let toastT;
function toast(msg, err) { const el = $('#toast'); el.textContent = t(msg); el.className = `toast${err ? ' err' : ''}`; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3800); }
function setTitle(x) { document.title = x ? `${t(x)} | GiftCompass` : 'GiftCompass – Personalised Gifts, Wrapped and Delivered in Saudi Arabia'; }

/* ================= state ================= */
const S = { user: null, options: null, products: null, wishlist: new Set(), cartCount: 0, unread: 0, config: null, results: ss.get('gc_results', null) };
const RELS = [['partner', 'Partner or spouse', '❤️'], ['parent', 'Parent', '👪'], ['child', 'Son or daughter', '🧒'], ['sibling', 'Brother or sister', '🧑‍🤝‍🧑'], ['friend', 'Friend', '🤝'], ['colleague', 'Colleague', '💼'], ['family_friend', 'Relative', '🏡']];
const AGES = [['child', 'Under 13'], ['teen', '13–17'], ['young_adult', '18–29'], ['adult', '30–59'], ['senior', '60+']];
const GENDERS = [['female', 'Female'], ['male', 'Male'], ['unspecified', 'Prefer not to say']];
const OCCASIONS = [['birthday', 'Birthday', '🎂'], ['graduation', 'Graduation', '🎓'], ['anniversary', 'Anniversary', '💞'], ['eid', 'Eid', '🌙'], ['ramadan', 'Ramadan', '🏮'], ['wedding', 'Wedding', '💍'],
  ['valentines', "Valentine's Day", '🌹'], ['mothers_day', "Mother's Day", '💐'], ['fathers_day', "Father's Day", '👔'], ['thank_you', 'Thank you', '🙏'], ['just_because', 'Just because', '✨'], ['other', 'Other', '🎁']];
const BUDGETS = [[0, 100, 'Under SAR 100'], [100, 250, 'SAR 100–250'], [250, 500, 'SAR 250–500'], [500, 1000, 'SAR 500–1,000'], [1000, 20000, 'Above SAR 1,000']];
const INTERESTS = [['tech', 'Technology', '💻'], ['gaming', 'Gaming', '🎮'], ['beauty', 'Beauty & skincare', '💄'], ['fashion', 'Fashion', '👗'], ['sports', 'Sports', '⚽'], ['fitness', 'Fitness', '🏋️'],
  ['reading', 'Books', '📚'], ['photography', 'Photography', '📷'], ['travel', 'Travel', '✈️'], ['home_decor', 'Home decor', '🛋️'], ['fragrance', 'Fragrances', '🌸'], ['cooking', 'Food', '🍫'],
  ['coffee', 'Coffee', '☕'], ['art', 'Art', '🎨'], ['jewelry', 'Jewelry', '💎'], ['music', 'Music', '🎵'], ['outdoors', 'Outdoors', '🏕️']];
const INTEREST_LABEL = Object.fromEntries(INTERESTS.map(([k, l]) => [k, l]));
const AVOID = [['scent', 'Fragrances'], ['food', 'Food & sweets'], ['caffeine', 'Coffee'], ['electronics', 'Electronics'], ['wearable', 'Clothing & jewelry'], ['decor', 'Decor items']];
const label = (list, k) => ((list.find((x) => x[0] === k) || [])[1] || k);
/* ================= router ================= */
// Pages live in app.js (discovery) and store.js (shop, checkout, account, consent, admin). They are looked up by name
// at render time, so the two files can be loaded in either order.
const ROUTES = [
  [/^\/$/, 'pageHome'], [/^\/shop$/, 'pageShop'], [/^\/shop\/([\w-]+)$/, 'pageShop'], [/^\/categories$/, 'pageCategories'], [/^\/gifts\/(.+)$/, 'pageProduct'],
  [/^\/gift-finder$/, 'pageGiftFinder'], [/^\/membership$/, 'pageMembershipInfo'], [/^\/how-it-works$/, 'pageHow'], [/^\/about$/, 'pageAbout'], [/^\/delivery$/, 'pageDelivery'],
  [/^\/privacy$/, 'pagePrivacy'], [/^\/terms$/, 'pageTerms'], [/^\/sign-in$/, 'pageSignIn'], [/^\/register$/, 'pageRegister'], [/^\/forgot-password$/, 'pageForgot'], [/^\/reset-password$/, 'pageReset'],
  [/^\/verify-email$/, 'pageVerifyEmail'], [/^\/consent\/review\/([\w-]{8,64})$/, 'pageConsentRecipient'], [/^\/consent\/manage\/([\w-]{20,80})$/, 'pageConsentManage'], [/^\/consent\/([\w-]{20,80})$/, 'pageConsentPublic'],
  [/^\/app$/, 'pageDashboard', true], [/^\/app\/questionnaire$/, 'pageQuestionnaire', true], [/^\/app\/gift-finder\/tiktok$/, 'pageConsentBuyer', true],
  [/^\/app\/results$/, 'pageResults', true], [/^\/app\/wishlist$/, 'pageWishlist', true], [/^\/app\/cart$/, 'pageCart', true], [/^\/app\/checkout$/, 'pageCheckout', true],
  [/^\/checkout\/return$/, 'pageCheckoutReturn', true], [/^\/pay\/test\/([\w-]{10,60})$/, 'pageTestPay', true],
  [/^\/app\/orders$/, 'pageOrders', true], [/^\/app\/orders\/([\w-]{6,40})$/, 'pageOrder', true], [/^\/app\/membership$/, 'pageMembership', true], [/^\/app\/addresses$/, 'pageAddresses', true],
  [/^\/app\/notifications$/, 'pageNotifications', true], [/^\/app\/consent$/, 'pageConsentInbox', true], [/^\/app\/consent\/([\w-]{8,64})$/, 'pageConsentRecipient', true],
  [/^\/app\/recipients$/, 'pageRecipients', true], [/^\/app\/history$/, 'pageHistory', true], [/^\/app\/account$/, 'pageAccount', true],
  [/^\/admin$/, 'pageAdmin', true], [/^\/admin\/([\w-]+)$/, 'pageAdmin', true], [/^\/research$/, 'pageResearch', true]
];
function navigate(url, replace) { if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url); render(); }
let renderedUrl = '';
window.addEventListener('popstate', () => { if (location.pathname + location.search !== renderedUrl) render(); });  // a #hash change alone is just in-page scrolling
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin === location.origin && url.pathname === location.pathname && url.hash) return;  // in-page anchor (e.g. a legal page's contents list)
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/') || /\.\w+$/.test(url.pathname)) return;
  e.preventDefault(); closeMenus(); navigate(url.pathname + url.search);
});
function render() {
  const path = location.pathname; const q = new URLSearchParams(location.search);
  renderedUrl = location.pathname + location.search;
  const app = $('#app');
  for (const [re, fn, priv] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    if (priv && !S.user) { navigate(`/sign-in?next=${encodeURIComponent(path + location.search)}`, true); return; }
    fill(app, ); window.scrollTo({ top: 0 }); highlightNav(path);
    (window[fn] || globalThis[fn] || pageNotFound)(app, q, m);
    app.focus({ preventScroll: true });
    return;
  }
  pageNotFound(app);
}
function pageNotFound(app) {
  fill(app, h('section', { class: 'wrap section center' }, h('h1', null, 'Page not found'), h('p', { class: 'muted' }, "The page you're looking for doesn't exist."), h('a', { class: 'btn btn-primary', href: '/' }, 'Go home')));
  setTitle('Page not found');
}
function highlightNav(path) { document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', (a.dataset.nav === 'home' && path === '/') || (a.dataset.nav !== 'home' && (path === `/${a.dataset.nav}` || path.startsWith(`/${a.dataset.nav}/`))))); }

/* ================= header ================= */
function closeMenus() { $('#mobileMenu').hidden = true; $('#menuToggle').setAttribute('aria-expanded', 'false'); document.querySelectorAll('.dropdown').forEach((d) => d.remove()); }
$('#menuToggle').addEventListener('click', () => { const m = $('#mobileMenu'); m.hidden = !m.hidden; $('#menuToggle').setAttribute('aria-expanded', String(!m.hidden)); });
document.addEventListener('click', (e) => { if (!e.target.closest('.user-menu')) document.querySelectorAll('.dropdown').forEach((d) => d.remove()); });
async function logout() { try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ } S.user = null; S.wishlist.clear(); S.cartCount = 0; ss.del('gc_results'); ss.del('gc_quiz'); ss.del('gc_tt'); renderHeader(); navigate('/'); toast('You have been signed out.'); }
const NAV = [['/', 'Home', 'home'], ['/gift-finder', 'AI Gift Finder', 'gift-finder'], ['/shop', 'Shop', 'shop'], ['/categories', 'Categories', 'categories'], ['/membership', 'Membership', 'membership'], ['/about', 'About Us', 'about']];
function renderHeader() {
  const nav = $('#mainNav'); fill(nav, ...NAV.map(([href, l, k]) => h('a', { href, 'data-nav': k }, l))); highlightNav(location.pathname);
  const box = $('#headerActions'); fill(box, );
  const mm = $('#mobileMenu'); fill(mm, ...NAV.map(([href, l]) => h('a', { href }, l)));
  const langBtn = h('button', { class: 'lang-btn', title: isAr() ? 'English' : 'العربية', onclick: () => { setLang(isAr() ? 'en' : 'ar'); if (S.user) api('/api/account/details', { method: 'POST', body: { lang: LANG } }).catch(() => {}); renderHeader(); render(); } }, isAr() ? 'EN' : 'ع');
  const badge = (n) => (n ? h('span', { class: 'badge' }, n) : null);
  const cartLink = h('a', { class: 'icon-link', href: '/app/cart', 'aria-label': 'Cart', title: 'Cart' }, '🛍', badge(S.cartCount));
  if (!S.user) {
    box.append(langBtn, cartLink, h('a', { class: 'btn btn-ghost btn-sm', href: '/sign-in' }, 'Sign In'), h('a', { class: 'btn btn-primary btn-sm hide-sm', href: '/register' }, 'Create Account'));
    mm.append(h('a', { href: '/sign-in' }, 'Sign In'), h('a', { href: '/register' }, 'Create Account'), h('a', { href: '/app/cart' }, 'Cart'));
    return;
  }
  const ini = S.user.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const userBtn = h('button', { class: 'user-btn', 'aria-haspopup': 'true' }, h('span', { class: 'avatar' }, ini), h('span', { class: 'hide-sm' }, t('My Account')));
  userBtn.addEventListener('click', (e) => {
    e.stopPropagation(); const wrapEl = userBtn.parentElement; const open = wrapEl.querySelector('.dropdown'); if (open) { open.remove(); return; }
    wrapEl.append(h('div', { class: 'dropdown' }, h('div', { class: 'dd-head' }, h('strong', null, S.user.name), h('span', { class: 'tiny' }, S.user.membershipId || '')),
      h('a', { href: '/app' }, 'Dashboard'), h('a', { href: '/app/orders' }, 'My orders'), h('a', { href: '/app/membership' }, 'Membership'), h('a', { href: '/app/gift-finder/tiktok' }, 'Gift requests'),
      h('a', { href: '/app/consent' }, 'Requests for you'), h('a', { href: '/app/recipients' }, 'My people'), h('a', { href: '/app/addresses' }, 'Addresses'), h('a', { href: '/app/account' }, 'Account settings'),
      S.user.role === 'admin' ? h('a', { href: '/admin', class: 'dd-admin' }, 'Admin') : null, S.user.role === 'admin' ? h('a', { href: '/research' }, 'Research area') : null,
      h('button', { onclick: logout }, 'Sign out')));
  });
  box.append(langBtn, h('a', { class: 'icon-link', href: '/app/notifications', 'aria-label': 'Notifications', title: 'Notifications' }, '🔔', badge(S.unread)),
    h('a', { class: 'icon-link hide-sm', href: '/app/wishlist', 'aria-label': 'Wishlist', title: 'Wishlist' }, '♡', badge(S.wishlist.size)), cartLink,
    h('div', { class: 'user-menu' }, userBtn));
  mm.append(h('a', { href: '/app' }, 'Dashboard'), h('a', { href: '/app/orders' }, 'My orders'), h('a', { href: '/app/membership' }, 'Membership'), h('a', { href: '/app/wishlist' }, `${t('Wishlist')} (${S.wishlist.size})`),
    h('a', { href: '/app/cart' }, `${t('Cart')} (${S.cartCount})`), h('a', { href: '/app/account' }, 'Account settings'), S.user.role === 'admin' ? h('a', { href: '/admin' }, 'Admin') : null, h('button', { onclick: logout }, 'Sign out'));
}
async function refreshUserData() {
  if (!S.user) return;
  try { const [w, c, n] = await Promise.all([api('/api/wishlist'), api('/api/cart'), api('/api/notifications')]); S.wishlist = new Set(w.items.map((i) => i.productId)); S.cartCount = c.cart.itemCount; S.unread = n.unread; renderHeader(); } catch { /* ignore */ }
}

/* ================= product UI ================= */
async function products() { if (!S.products) S.products = (await api('/api/products?per=120')).products; return S.products; }
function img(p, cls) {
  if (!p.image) return h('span', { class: 'ph', 'aria-hidden': 'true' }, p.emoji || '🎁');
  const i = h('img', { src: p.image, alt: `${p.brand ? `${p.brand} ` : ''}${p.name}`, loading: 'lazy', referrerpolicy: 'no-referrer', class: cls || null });
  i.addEventListener('error', () => i.replaceWith(h('span', { class: 'ph', 'aria-hidden': 'true' }, p.emoji || '🎁')));
  return i;
}
function requireLogin(next) { toast('Please sign in to save gifts and use your cart.'); navigate(`/sign-in?next=${encodeURIComponent(next || location.pathname + location.search)}`); }
async function toggleWish(p, btn) {
  if (!S.user) return requireLogin();
  const on = !S.wishlist.has(p.id);
  try {
    if (on) await api('/api/wishlist', { method: 'POST', body: { productId: p.id } }); else await api(`/api/wishlist/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    on ? S.wishlist.add(p.id) : S.wishlist.delete(p.id);
    if (btn) { btn.setAttribute('aria-pressed', String(on)); btn.textContent = on ? '♥' : '♡'; }
    renderHeader(); toast(on ? 'Saved to your wishlist' : 'Removed from your wishlist');
  } catch (e) { toast(e.message, true); }
}
async function addToCart(p, btn, qty = 1) {
  if (!S.user) return requireLogin();
  if (p.stockStatus === 'out_of_stock') { toast('Out of stock', true); return; }
  busy(btn, true, t('Adding'));
  try { const r = await api('/api/cart', { method: 'POST', body: { productId: p.id, qty } }); S.cartCount = r.cart.itemCount; renderHeader(); toast(tf('Added to cart · {n} items', { n: r.cart.itemCount })); }
  catch (e) { toast(e.message, true); } finally { busy(btn, false); }
}
function priceTag(p, cls = 'pprice') {
  return h('span', { class: cls }, sar(p.priceSAR), p.onSale ? h('s', { class: 'was' }, sar(p.regularPriceSAR)) : null);
}
function stockTag(p) {
  if (p.stockStatus === 'out_of_stock') return h('span', { class: 'stock out' }, 'Out of stock');
  if (p.stockStatus === 'low_stock') return h('span', { class: 'stock low' }, tf('Only {n} left', { n: p.lowStockLeft }));
  return h('span', { class: 'stock in' }, 'In stock');
}
function productCard(p, opts = {}) {
  const heart = h('button', { class: 'heart', 'aria-label': 'Save to wishlist', 'aria-pressed': String(S.wishlist.has(p.id)), title: 'Save to wishlist' }, S.wishlist.has(p.id) ? '♥' : '♡');
  heart.addEventListener('click', () => toggleWish(p, heart));
  const out = p.stockStatus === 'out_of_stock';
  const cartBtn = h('button', { class: `btn ${out ? 'btn-ghost' : 'btn-primary'}`, disabled: out }, out ? 'Out of stock' : 'Add to cart'); cartBtn.addEventListener('click', () => addToCart(p, cartBtn));
  return h('article', { class: `pcard fade-in${out ? ' is-out' : ''}` },
    opts.badge ? h('span', { class: 'match-pill' }, opts.badge) : p.onSale ? h('span', { class: 'match-pill sale' }, 'Sale') : null, heart,
    h('a', { class: 'pimg', href: `/gifts/${encodeURIComponent(p.id)}` }, img(p)),
    h('div', { class: 'pbody' },
      p.brand ? h('span', { class: 'pbrand' }, p.brand) : null,
      h('a', { class: 'pname', href: `/gifts/${encodeURIComponent(p.id)}`, title: p.name }, isAr() && p.nameAr ? p.nameAr : p.name),
      h('div', { class: 'prow' }, priceTag(p), stockTag(p)),
      opts.why ? h('p', { class: 'pwhy' }, opts.why) : null,
      h('div', { class: 'pactions' }, opts.noCart ? null : cartBtn)));
}
const grid = (list, opts) => h('div', { class: 'grid-products' }, list.map((p) => productCard(p, typeof opts === 'function' ? opts(p) : opts)));
function skeletonGrid(n = 8) { return h('div', { class: 'grid-products' }, Array.from({ length: n }, () => h('div', { class: 'skeleton', style: { height: '360px' } }))); }
async function storeConfig() { if (!S.config) S.config = await api('/api/store/config'); return S.config; }

/* ================= public pages ================= */
const stepCard = (n, ti, d) => h('div', { class: 'step-card' }, h('div', { class: 'step-num' }, n), h('h3', null, ti), h('p', { class: 'muted' }, d));
const faq = (q, a) => h('details', { class: 'panel faq' }, h('summary', null, q), h('p', { class: 'muted' }, a));
/* Results-page filters (client side over the recommended products) */
function filterPanel(state, facets, onChange) {
  const panel = h('aside', { class: 'filters', id: 'filters' });
  const list = (title, key, values) => h('div', null, h('h4', null, title), h('div', { class: 'filter-list' }, values.map((v) => {
    const cb = h('input', { type: 'checkbox', value: v }); cb.checked = state[key].has(v);
    cb.addEventListener('change', () => { cb.checked ? state[key].add(v) : state[key].delete(v); onChange(); });
    return h('label', null, cb, v);
  })));
  const mn = h('input', { class: 'input', type: 'number', min: 0, placeholder: 'Min', value: state.min ?? '' });
  const mx = h('input', { class: 'input', type: 'number', min: 0, placeholder: 'Max', value: state.max ?? '' });
  const upd = () => { state.min = mn.value === '' ? null : Number(mn.value); state.max = mx.value === '' ? null : Number(mx.value); onChange(); };
  mn.addEventListener('change', upd); mx.addEventListener('change', upd);
  const inStock = h('input', { type: 'checkbox' }); inStock.checked = !!state.inStock; inStock.addEventListener('change', () => { state.inStock = inStock.checked; onChange(); });
  panel.append(h('div', null, h('h4', null, 'Price (SAR)'), h('div', { class: 'price-inputs' }, mn, mx)), h('label', { class: 'check small' }, inStock, 'In stock only'),
    list('Category', 'category', facets.category), list('Brand', 'brand', facets.brand),
    h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { state.category.clear(); state.brand.clear(); state.min = null; state.max = null; state.inStock = false; onChange(true); } }, 'Clear filters'));
  return panel;
}
function applyFilters(list, st) {
  let out = list.filter((p) => (!st.category.size || st.category.has(p.category)) && (!st.brand.size || st.brand.has(p.brand)) && (!st.inStock || p.stockStatus !== 'out_of_stock')
    && (st.min == null || p.priceSAR >= st.min) && (st.max == null || p.priceSAR <= st.max));
  if (st.sort === 'price_asc') out = out.slice().sort((a, b) => a.priceSAR - b.priceSAR);
  if (st.sort === 'price_desc') out = out.slice().sort((a, b) => b.priceSAR - a.priceSAR);
  return out;
}
const facetsOf = (list) => ({ category: [...new Set(list.map((p) => p.category))].sort(), brand: [...new Set(list.map((p) => p.brand).filter(Boolean))].sort() });

// Legal pages: the text comes from the server (src/legal.js), the same HTML that /privacy and /terms
// serve without JavaScript, so the two can never disagree.
const LEGAL_CACHE = {};
{ const el = document.querySelector('#app [data-legal]'); if (el) LEGAL_CACHE[el.dataset.legal] = el.outerHTML; }
async function pageLegal(app, key, title) {
  setTitle(title);
  const box = h('div', { class: 'wrap narrow' }, h('p', { class: 'muted' }, 'Loading…'));
  app.append(h('section', { class: 'section legal-page' }, box));
  try {
    if (!LEGAL_CACHE[key]) LEGAL_CACHE[key] = (await api(`/api/legal/${key}`)).html;
    box.innerHTML = LEGAL_CACHE[key];
    if (location.hash) { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) t.scrollIntoView(); }
  } catch {
    fill(box, h('h1', null, title), h('p', null, 'This page could not be loaded. Please check your connection and refresh the page.'));
  }
}
function pagePrivacy(app) { return pageLegal(app, 'privacy', 'Privacy Policy'); }
function pageTerms(app) { return pageLegal(app, 'terms', 'Terms of Use and Sale'); }

/* ================= auth pages ================= */
async function authSide() {
  const side = h('div', { class: 'auth-side' }, h('span', { class: 'eyebrow', style: { color: '#E9B9BF' } }, 'GiftCompass'), h('h2', null, 'Gifts that feel like them.'), h('p', null, 'Shop authentic gifts, track your orders, earn membership benefits and save the people you shop for.'));
  const imgs = h('div', { class: 'imgs' }); side.append(imgs);
  products().then((ps) => { fill(imgs, ...ps.filter((p) => p.image).slice(0, 6).map((p) => h('div', null, img(p))));
  }).catch(() => {});
  return side;
}
const nextUrl = (q) => { const n = q.get('next') || '/app'; return n.startsWith('/') && !n.startsWith('//') ? n : '/app'; };
async function pageSignIn(app, q) {
  setTitle('Sign In');
  if (S.user) return navigate(nextUrl(q), true);
  const err = h('p', { class: 'error', role: 'alert' });
  const email = h('input', { class: 'input', type: 'email', id: 'email', autocomplete: 'email', required: true });
  const pw = h('input', { class: 'input', type: 'password', id: 'password', autocomplete: 'current-password', required: true });
  const remember = h('input', { type: 'checkbox', checked: true });
  const btn = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'submit' }, 'Sign In');
  const form = h('form', { novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), email),
    h('div', { class: 'field' }, h('label', { for: 'password' }, 'Password'), pw),
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '4px 0 18px' } }, h('label', { class: 'check small' }, remember, 'Keep me signed in'), h('a', { class: 'small', href: '/forgot-password' }, 'Forgot password?')),
    err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!email.value || !pw.value) { err.textContent = 'Please enter your email and password.'; return; }
    busy(btn, true, 'Signing in');
    try { const r = await api('/api/auth/login', { method: 'POST', body: { email: email.value, password: pw.value, remember: remember.checked } }); S.user = r.user; await refreshUserData(); renderHeader(); toast(`Welcome back, ${r.user.name.split(' ')[0]}!`); navigate(nextUrl(q), true); }
    catch (ex) { err.textContent = ex.message; busy(btn, false); }
  });
  app.append(h('div', { class: 'auth-wrap' }, await authSide(), h('div', { class: 'auth-main' }, h('div', { class: 'auth-card fade-in' },
    h('h1', { style: { fontSize: '2.2rem' } }, 'Welcome back'), h('p', { class: 'muted' }, 'Sign in to continue discovering gifts.'), form,
    h('p', { class: 'divider' }, 'New to GiftCompass?'), h('a', { class: 'btn btn-ghost btn-block', href: `/register${location.search}` }, 'Create a free account')))));
}
async function pageRegister(app, q) {
  setTitle('Create Account');
  if (S.user) return navigate(nextUrl(q), true);
  const err = h('p', { class: 'error', role: 'alert' });
  const name = h('input', { class: 'input', id: 'name', autocomplete: 'name', maxlength: 60 });
  const email = h('input', { class: 'input', type: 'email', id: 'email', autocomplete: 'email' });
  const pw = h('input', { class: 'input', type: 'password', id: 'password', autocomplete: 'new-password', maxlength: 128 });
  const agree = h('input', { type: 'checkbox', id: 'agree' });
  const btn = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'submit' }, 'Create Account');
  const form = h('form', { novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'name' }, 'Your name'), name),
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), email),
    h('div', { class: 'field' }, h('label', { for: 'password' }, 'Password'), pw, h('span', { class: 'hint' }, 'At least 8 characters, with a letter and a number.')),
    h('label', { class: 'check small', style: { margin: '6px 0 16px' } }, agree, h('span', null, 'I agree to the ', h('a', { href: '/terms', target: '_blank' }, 'Terms'), ' and ', h('a', { href: '/privacy', target: '_blank' }, 'Privacy Policy'), '.')),
    err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const problems = [];
    if (name.value.trim().length < 2) problems.push('Please enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) problems.push('Please enter a valid email address.');
    if (pw.value.length < 8 || !/[A-Za-z]/.test(pw.value) || !/\d/.test(pw.value)) problems.push('Password needs 8+ characters with a letter and a number.');
    if (!agree.checked) problems.push('Please accept the Terms and Privacy Policy.');
    if (problems.length) { err.textContent = problems.join(' '); return; }
    busy(btn, true, 'Creating account');
    try { const r = await api('/api/auth/register', { method: 'POST', body: { name: name.value, email: email.value, password: pw.value } }); S.user = r.user; S.wishlist.clear(); S.cartCount = 0; renderHeader(); toast(`Welcome to GiftCompass, ${r.user.name.split(' ')[0]}!`); navigate(q.get('next') ? nextUrl(q) : '/app', true); }
    catch (ex) { err.textContent = ex.message; busy(btn, false); }
  });
  app.append(h('div', { class: 'auth-wrap' }, await authSide(), h('div', { class: 'auth-main' }, h('div', { class: 'auth-card fade-in' },
    h('h1', { style: { fontSize: '2.2rem' } }, 'Create your account'), h('p', { class: 'muted' }, 'Free, and it only takes a minute.'), form,
    h('p', { class: 'divider' }, 'Already have an account?'), h('a', { class: 'btn btn-ghost btn-block', href: `/sign-in${location.search}` }, 'Sign In')))));
}
function pageForgot(app) {
  setTitle('Reset Password');
  const err = h('p', { class: 'error', role: 'alert' }); const okm = h('p', { class: 'ok' });
  const email = h('input', { class: 'input', type: 'email', id: 'email', autocomplete: 'email' });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Send reset link');
  const form = h('form', { novalidate: true }, h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), email), err, okm, btn);
  form.addEventListener('submit', async (e) => { e.preventDefault(); err.textContent = ''; okm.textContent = ''; busy(btn, true, 'Sending');
    try { const r = await api('/api/auth/forgot', { method: 'POST', body: { email: email.value } }); okm.textContent = r.message; } catch (ex) { err.textContent = ex.message; } finally { busy(btn, false); } });
  app.append(h('section', { class: 'section' }, h('div', { class: 'wrap', style: { maxWidth: '460px' } }, h('div', { class: 'panel' }, h('h1', { style: { fontSize: '2rem' } }, 'Forgot your password?'), h('p', { class: 'muted' }, 'Enter your email and we will send you a link to choose a new one.'), form, h('p', { class: 'small', style: { marginTop: '16px' } }, h('a', { href: '/sign-in' }, '← Back to sign in'))))));
}
function pageReset(app, q) {
  setTitle('Choose a New Password');
  const err = h('p', { class: 'error', role: 'alert' });
  const pw = h('input', { class: 'input', type: 'password', id: 'pw', autocomplete: 'new-password' });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Save new password');
  const form = h('form', { novalidate: true }, h('div', { class: 'field' }, h('label', { for: 'pw' }, 'New password'), pw, h('span', { class: 'hint' }, 'At least 8 characters, with a letter and a number.')), err, btn);
  form.addEventListener('submit', async (e) => { e.preventDefault(); err.textContent = ''; busy(btn, true, 'Saving');
    try { await api('/api/auth/reset', { method: 'POST', body: { token: q.get('token') || '', password: pw.value } }); toast('Password updated. Please sign in.'); navigate('/sign-in', true); } catch (ex) { err.textContent = ex.message; busy(btn, false); } });
  app.append(h('section', { class: 'section' }, h('div', { class: 'wrap', style: { maxWidth: '460px' } }, h('div', { class: 'panel' }, h('h1', { style: { fontSize: '2rem' } }, 'Choose a new password'), form))));
}

/* ================= customer area ================= */
async function pageDashboard(app) {
  setTitle('Dashboard');
  const first = S.user.name.split(' ')[0];
  const content = h('div', null, h('div', { class: 'skeleton', style: { height: '300px', marginTop: '26px' } }));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap' },
    h('div', { class: 'dash-hero fade-in' }, h('div', null, h('h1', null, tf('Welcome, {n}', { n: first })), h('p', null, 'Who are we finding a gift for today?')),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('a', { class: 'btn btn-rose btn-lg', href: '/gift-finder' }, 'AI Gift Finder'), h('a', { class: 'btn btn-ghost btn-lg', href: '/shop' }, 'Shop'))),
    content)));
  try {
    const d = await api('/api/dashboard');
    S.wishlist = new Set(d.wishlist.map((w) => w.productId)); S.cartCount = d.cart.itemCount; renderHeader();
    const m = d.membership;
    fill(content, h('div', { class: 'dash-grid' },
      h('div', null,
        h('div', { class: 'panel' }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Recent orders'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/orders' }, 'View all')),
          d.orders.length ? d.orders.map((o) => orderRow(o)) : h('p', { class: 'muted' }, 'No orders yet.')),
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Your people'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/recipients' }, 'Manage')),
          d.recipients.length ? d.recipients.slice(0, 5).map((r) => recipientRow(r)) : h('p', { class: 'muted' }, 'Save the people you shop for when you complete the questionnaire, and come back any time for new ideas.')),
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Recent recommendations'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/history' }, 'See all')),
          d.searches.length ? d.searches.slice(0, 5).map((s) => searchRow(s)) : h('p', { class: 'muted' }, 'Your recommendations will appear here.'))),
      h('div', null,
        m ? h('a', { class: 'mini-card', href: '/app/membership', style: { '--tier': (m.tier && m.tier.color) || '#E9C6CF' } }, h('span', { class: 'tiny' }, 'GiftCompass'), h('strong', null, m.tier ? t(m.tier.name) : t('Member')), h('span', { class: 'mono' }, m.membershipId)) : null,
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Wishlist'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/wishlist' }, `${t('View all')} (${d.wishlist.length})`)),
          d.wishlist.length ? d.wishlist.slice(0, 4).map((w) => miniRow(w.product)) : h('p', { class: 'muted' }, 'Tap ♡ on any gift to save it here.')),
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Cart'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/cart' }, 'Checkout')),
          d.cart.itemCount ? h('p', null, tf('{n} items', { n: d.cart.itemCount }), ' · ', h('strong', null, sar(d.cart.totalSAR))) : h('p', { class: 'muted' }, 'Your cart is empty.')))));
  } catch (e) { fill(content, h('div', { class: 'empty', style: { marginTop: '26px' } }, e.message)); }
}
const miniRow = (p) => h('div', { class: 'list-row' }, h('a', { class: 'thumb', href: `/gifts/${encodeURIComponent(p.id)}` }, img(p)), h('div', { class: 'grow' }, h('div', { class: 'title small' }, p.name), h('div', { class: 'small muted' }, sar(p.priceSAR), ' · ', stockTag(p))));
function profileSummary(p) { return [label(RELS, p.relationship), label(OCCASIONS, p.occasion), (p.interests || []).map((i) => INTEREST_LABEL[i] || i).join(', '), `SAR ${p.minBudget}–${p.maxBudget}`].filter(Boolean).join(' · '); }
function recipientRow(r) {
  const go = h('button', { class: 'btn btn-primary btn-sm' }, 'Find gifts');
  go.addEventListener('click', async () => { busy(go, true, 'Finding'); try { await runRecommendation({ ...r.profile, recipientId: r.id }, 'questionnaire'); } catch (e) { toast(e.message, true); busy(go, false); } });
  return h('div', { class: 'list-row' }, h('span', { class: 'avatar', style: { background: 'var(--rose)' } }, r.name[0].toUpperCase()), h('div', { class: 'grow' }, h('div', { class: 'title' }, r.name), h('div', { class: 'small muted' }, profileSummary(r.profile))), go);
}
function searchRow(s) {
  const go = h('button', { class: 'btn btn-ghost btn-sm' }, 'View again');
  go.addEventListener('click', async () => { busy(go, true, 'Loading'); try { await runRecommendation({ ...s.profile, recipientId: s.recipientId }, s.source); } catch (e) { toast(e.message, true); busy(go, false); } });
  return h('div', { class: 'list-row' }, h('span', { class: 'tag' }, s.source === 'tiktok' ? 'TikTok' : 'Questions'), h('div', { class: 'grow' }, h('div', { class: 'title small' }, profileSummary(s.profile)), h('div', { class: 'tiny' }, new Date(s.createdAt).toLocaleString())), go);
}

/* ---------------- questionnaire ---------------- */
const blankQ = () => ({ step: 1, recipientName: '', saveRecipient: true, relationship: null, ageGroup: null, gender: 'unspecified', occasion: null, minBudget: null, maxBudget: null,
  interests: [], otherInterest: '', freeText: '', wishes: '', owned: '', dislikes: '', avoid: [], practical: null, kind: null, price: null, recipientId: null });
function chipRow(items, isOn, onTap, cls = 'chip') {
  const box = h('div', { class: 'chips' });
  const sync = () => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(isOn(b.dataset.v))));
  for (const [k, l, e] of items) box.append(h('button', { type: 'button', class: cls, 'data-v': k, onclick: () => { onTap(k); sync(); } }, e ? h('span', null, e) : null, l));
  sync(); return box;
}
function choiceGrid(items, isOn, onTap) {
  const box = h('div', { class: 'choice-grid' });
  const sync = () => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(isOn(b.dataset.v))));
  for (const [k, l, sub, e] of items) box.append(h('button', { type: 'button', class: 'choice', 'data-v': k, onclick: () => { onTap(k); sync(); } }, e ? h('span', { class: 'e' }, e) : null, h('strong', null, l), sub ? h('small', null, sub) : null));
  sync(); return box;
}
function pageQuestionnaire(app, q) {
  setTitle('Gift Questionnaire');
  const Q = Object.assign(blankQ(), ss.get('gc_quiz', {}));
  if (q.get('occasion') && OCCASIONS.some((o) => o[0] === q.get('occasion'))) { Object.assign(Q, blankQ(), { occasion: q.get('occasion') }); }
  if (q.get('new') === '1') Object.assign(Q, blankQ());
  const save = () => ss.set('gc_quiz', Q);
  const TOTAL = 7;
  const host = h('div', { class: 'wrap', style: { maxWidth: '860px' } }); app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, host));
  const err = h('p', { class: 'error', role: 'alert' });
  const draw = () => {
    save(); err.textContent = '';
    const body = h('div', { class: 'fade-in' });
    const B = (title, ...kids) => h('div', { class: 'q-block' }, title ? h('span', { class: 'q-label' }, title) : null, ...kids);
    const T = (title, sub) => [h('h1', { class: 'q-title' }, title), sub ? h('p', { class: 'q-sub' }, sub) : null];
    if (Q.step === 1) {
      const nm = h('input', { class: 'input', maxlength: 60, placeholder: 'e.g. Sara, Mum, Khalid (optional)', value: Q.recipientName }); nm.addEventListener('input', () => { Q.recipientName = nm.value; save(); });
      body.append(...T('Who are you buying for?', 'A few details help us suggest gifts that suit them.'),
        B('Their name or nickname', nm),
        B('Your relationship', choiceGrid(RELS.map(([k, l, e]) => [k, l, null, e]), (v) => Q.relationship === v, (v) => { Q.relationship = v; save(); })),
        B('Age range', chipRow(AGES, (v) => Q.ageGroup === v, (v) => { Q.ageGroup = v; save(); })),
        B('Gender (only used to skip products marketed for another gender)', chipRow(GENDERS, (v) => Q.gender === v, (v) => { Q.gender = v; save(); })));
    }
    if (Q.step === 2) body.append(...T("What's the occasion?"), choiceGrid(OCCASIONS.map(([k, l, e]) => [k, l, null, e]), (v) => Q.occasion === v, (v) => { Q.occasion = v; save(); }));
    if (Q.step === 3) {
      const mn = h('input', { class: 'input', type: 'number', min: 0, max: 20000, placeholder: 'Min', value: Q.minBudget ?? '' });
      const mx = h('input', { class: 'input', type: 'number', min: 0, max: 20000, placeholder: 'Max', value: Q.maxBudget ?? '' });
      const chips = chipRow(BUDGETS.map(([a, b, l]) => [`${a}-${b}`, l]), (v) => v === `${Q.minBudget}-${Q.maxBudget}`, (v) => { const [a, b] = v.split('-').map(Number); Q.minBudget = a; Q.maxBudget = b; mn.value = a; mx.value = b; save(); }, 'chip lg');
      const upd = () => { Q.minBudget = mn.value === '' ? null : Number(mn.value); Q.maxBudget = mx.value === '' ? null : Number(mx.value); save(); chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === `${Q.minBudget}-${Q.maxBudget}`))); };
      mn.addEventListener('input', upd); mx.addEventListener('input', upd);
      body.append(...T('What is your budget?', 'We only show gifts within this range.'), B(null, chips), B('Or set a custom budget (SAR)', h('div', { class: 'price-inputs', style: { maxWidth: '320px' } }, mn, mx)));
    }
    if (Q.step === 4) {
      const other = h('input', { class: 'input', maxlength: 100, placeholder: 'Other interests, e.g. calligraphy, padel, anime', value: Q.otherInterest }); other.addEventListener('input', () => { Q.otherInterest = other.value; save(); });
      body.append(...T('What are they into?', 'Choose everything that fits (up to 6).'),
        chipRow(INTERESTS, (v) => Q.interests.includes(v), (v) => { const i = Q.interests.indexOf(v); if (i >= 0) Q.interests.splice(i, 1); else if (Q.interests.length < 6) Q.interests.push(v); else toast('You can choose up to 6 interests.'); save(); }, 'chip lg'),
        B('Other', other));
    }
    if (Q.step === 5) {
      const ta = h('textarea', { class: 'input', maxlength: 1200, placeholder: 'e.g. She starts every morning with a pour-over coffee and a novel, loves anything cosy, and has been talking about getting into film photography.' });
      ta.value = Q.freeText; ta.addEventListener('input', () => { Q.freeText = ta.value; save(); });
      const w = h('input', { class: 'input', maxlength: 150, placeholder: 'e.g. noise-cancelling headphones, a new perfume', value: Q.wishes }); w.addEventListener('input', () => { Q.wishes = w.value; save(); });
      body.append(...T('Tell us more about what this person likes.', 'The more you share, the better we understand them. Mention hobbies, favourite things, or what they are into lately.'),
        ta, B('Any specific gift ideas they have mentioned?', w));
    }
    if (Q.step === 6) {
      const own = h('input', { class: 'input', maxlength: 150, placeholder: 'e.g. AirPods, Instax camera', value: Q.owned }); own.addEventListener('input', () => { Q.owned = own.value; save(); });
      const dis = h('input', { class: 'input', maxlength: 200, placeholder: 'e.g. perfume, anything electronic', value: Q.dislikes }); dis.addEventListener('input', () => { Q.dislikes = dis.value; save(); });
      body.append(...T('Gift preferences'),
        B('Practical or sentimental?', chipRow([['practical', 'Practical'], ['sentimental', 'Sentimental'], ['both', 'Either']], (v) => Q.practical === v, (v) => { Q.practical = v; save(); })),
        B('Experiences or physical products?', chipRow([['physical', 'Physical products'], ['experience', 'Experiences'], ['both', 'Either']], (v) => Q.kind === v, (v) => { Q.kind = v; save(); })),
        B('Luxury or affordable?', chipRow([['luxurious', 'Luxury'], ['affordable', 'Affordable'], ['both', 'No preference']], (v) => Q.price === v, (v) => { Q.price = v; save(); })),
        B('Products they already own', own),
        B('Anything they dislike?', dis),
        B('Please avoid', chipRow(AVOID, (v) => Q.avoid.includes(v), (v) => { const i = Q.avoid.indexOf(v); if (i >= 0) Q.avoid.splice(i, 1); else Q.avoid.push(v); save(); })));
    }
    if (Q.step === 7) {
      const saveCb = h('input', { type: 'checkbox' }); saveCb.checked = Q.saveRecipient; saveCb.addEventListener('change', () => { Q.saveRecipient = saveCb.checked; save(); });
      const row = (k, v, step) => h('div', null, h('span', null, h('strong', null, k), h('br'), h('span', { class: 'muted small' }, v || '—')), h('a', { href: '#', onclick: (e) => { e.preventDefault(); Q.step = step; draw(); } }, 'Edit'));
      body.append(...T('Review and find gifts'), h('div', { class: 'review panel', style: { boxShadow: 'none' } },
        row('Recipient', [Q.recipientName, label(RELS, Q.relationship), Q.ageGroup && label(AGES, Q.ageGroup)].filter(Boolean).join(' · '), 1),
        row('Occasion', label(OCCASIONS, Q.occasion), 2), row('Budget', Q.minBudget != null ? `SAR ${Q.minBudget} – ${Q.maxBudget}` : '', 3),
        row('Interests', [...Q.interests.map((i) => INTEREST_LABEL[i]), Q.otherInterest].filter(Boolean).join(', '), 4),
        row('About them', Q.freeText.slice(0, 160) + (Q.freeText.length > 160 ? '…' : ''), 5), row('Wishes', Q.wishes, 5),
        row('Preferences', [Q.practical, Q.kind, Q.price].filter((x) => x && x !== 'both').join(', '), 6), row('Avoid', [Q.dislikes, ...Q.avoid.map((a) => label(AVOID, a))].filter(Boolean).join(', '), 6)),
        Q.recipientName ? h('label', { class: 'check', style: { marginTop: '16px' } }, saveCb, `Save ${Q.recipientName} to My people so I can get new ideas later`) : null);
    }
    const back = h('button', { class: 'btn btn-ghost', onclick: () => { if (Q.step === 1) navigate('/gift-finder'); else { Q.step--; draw(); } } }, 'Back');
    const next = h('button', { class: 'btn btn-primary btn-lg', onclick: async () => {
      const e = qError(Q, Q.step); if (e) { err.textContent = e; return; }
      if (Q.step < TOTAL) { Q.step++; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      for (let s = 1; s < TOTAL; s++) { const e2 = qError(Q, s); if (e2) { Q.step = s; draw(); err.textContent = e2; return; } }
      busy(next, true, 'Finding gifts');
      try { await runRecommendation(quizToProfile(Q), 'questionnaire'); } catch (ex) { err.textContent = ex.message; busy(next, false); }
    } }, Q.step === TOTAL ? 'Find Gifts' : 'Continue');
    fill(host, h('div', { class: 'stepper-head' }, h('span', null, `${isAr() ? 'الخطوة' : 'Step'} ${Q.step} / ${TOTAL}`), h('button', { class: 'btn-link', onclick: () => { Object.assign(Q, blankQ()); draw(); } }, 'Start over')),
      h('div', { class: 'progress' }, h('div', { style: { width: `${(Q.step / TOTAL) * 100}%` } })),
      h('div', { class: 'panel' }, body, err, h('div', { class: 'nav-row' }, back, next)));
  };
  draw();
}
function qError(Q, step) {
  if (step === 1 && !Q.relationship) return 'Please choose your relationship to the recipient.';
  if (step === 2 && !Q.occasion) return 'Please choose the occasion.';
  if (step === 3) { if (Q.minBudget == null || Q.maxBudget == null || Number.isNaN(Q.minBudget) || Number.isNaN(Q.maxBudget)) return 'Please choose a budget.'; if (Q.minBudget > Q.maxBudget) return 'The minimum cannot be higher than the maximum.'; if (Q.maxBudget > 20000 || Q.minBudget < 0) return 'Please choose a budget between SAR 0 and SAR 20,000.'; }
  if (step === 4 && !Q.interests.length && !Q.otherInterest.trim()) return 'Please choose at least one interest, or describe one under Other.';
  return '';
}
function quizToProfile(Q) {
  const styles = []; if (Q.practical === 'practical' || Q.practical === 'sentimental') styles.push(Q.practical); if (Q.price === 'luxurious' || Q.price === 'affordable') styles.push(Q.price);
  const free = [Q.freeText.trim(), Q.otherInterest.trim() ? `Also into ${Q.otherInterest.trim()}.` : ''].filter(Boolean).join(' ');
  return { relationship: Q.relationship, occasion: Q.occasion, ageGroup: Q.ageGroup, gender: Q.gender, interests: Q.interests, personalities: [], styles, giftTypes: Q.kind === 'experience' ? ['experience'] : [],
    freeText: free, wishes: Q.wishes.trim(), owned: Q.owned.trim(), avoid: Q.avoid, dislikes: Q.dislikes.split(/[,;]|\band\b/).map((x) => x.trim()).filter(Boolean), minBudget: Q.minBudget, maxBudget: Q.maxBudget,
    recipientName: Q.recipientName.trim(), saveRecipient: !!(Q.saveRecipient && Q.recipientName.trim()), recipientId: Q.recipientId };
}
async function runRecommendation(profile, source) {
  const body = { ...profile, source };
  const r = await api('/api/recommend', { method: 'POST', body });
  S.results = { response: r, input: body, recipientName: profile.recipientName || null };
  ss.set('gc_results', S.results);
  if (r.recipientId && source === 'questionnaire') { const qz = ss.get('gc_quiz', null); if (qz) { qz.recipientId = r.recipientId; ss.set('gc_quiz', qz); } }
  navigate('/app/results');
}

/* ---------------- results ---------------- */
function pageResults(app) {
  setTitle('Your Gift Recommendations');
  const R = S.results;
  if (!R) { app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow center' }, h('h1', null, 'No recommendations yet'), h('p', { class: 'muted' }, 'Start with the AI Gift Finder questionnaire.'), h('a', { class: 'btn btn-primary', href: '/gift-finder' }, 'AI Gift Finder')))); return; }
  const d = R.response; const p = d.profile;
  const items = d.results.map((r) => ({ ...r.product, _r: r }));
  const st = { category: new Set(), brand: new Set(), min: null, max: null, inStock: false, sort: 'relevance' };
  const out = h('div');
  const sort = h('select', { class: 'input', style: { width: 'auto' }, 'aria-label': 'Sort results' }, h('option', { value: 'relevance' }, 'Best match'), h('option', { value: 'price_asc' }, 'Price: low to high'), h('option', { value: 'price_desc' }, 'Price: high to low'));
  const whyOf = (r) => { const pick = r.reasons.filter((x) => !/^SAR /.test(x) && !/Sentence-BERT|Shares the words/.test(x)); const sem = r.semantic && r.semantic.similarity >= 0.35 ? `Closely matches “${r.semantic.phrase}”` : null; return [pick[0], sem || pick[1]].filter(Boolean).join(' · ') || r.summary; };
  const filtersToggle = h('button', { class: 'btn btn-ghost btn-sm filters-toggle', onclick: () => $('#filters').classList.toggle('open') }, 'Filters');
  const draw = () => {
    const list = applyFilters(items, { ...st, sort: sort.value });
    const filtered = st.category.size || st.brand.size || st.inStock || st.min != null || st.max != null || sort.value !== 'relevance';
    const top = filtered ? list : list.filter((x) => x._r.group === 'top');
    const alt = filtered ? [] : list.filter((x) => x._r.group !== 'top');
    fill(out, h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, tf('{n} gifts', { n: list.length })), h('div', { style: { display: 'flex', gap: '10px' } }, sort, filtersToggle)),
      list.length ? [top.length ? [h('h2', { style: { fontSize: '1.5rem' } }, filtered ? 'Matching gifts' : 'Top matches'), grid(top, (x) => ({ why: whyOf(x._r), badge: !filtered && x._r.rank <= 3 ? 'Top pick' : null }))] : null,
        alt.length ? [h('h2', { style: { fontSize: '1.5rem', marginTop: '40px' } }, 'More ideas you might like'), grid(alt, (x) => ({ why: whyOf(x._r) }))] : null]
        : h('div', { class: 'empty' }, 'No gifts match these filters.'));
  };
  sort.addEventListener('change', draw);
  const facets = facetsOf(items);
  let panel = filterPanel(st, facets, function onC(reset) { if (reset) { const np = filterPanel(st, facets, onC); panel.replaceWith(np); panel = np; } draw(); });
  const tags = [label(OCCASIONS, p.occasion), `${sar(p.minBudget)} – ${sar(p.maxBudget)}`, ...p.interests.map((i) => INTEREST_LABEL[i] || i), ...(d.query.dislikeLemmas || []).map((x) => `No ${x}`)];
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap' },
    h('div', { class: 'summary-bar' },
      h('div', null, h('span', { class: 'eyebrow' }, 'Your recommendations'), h('h1', { style: { fontSize: 'clamp(1.6rem,3.4vw,2.3rem)', margin: '0 0 8px' } }, tf('Gifts for {n}', { n: R.recipientName || t(label(RELS, p.relationship)) })),
        h('div', null, tags.map((t, i) => h('span', { class: `tag${i > 1 && i <= 1 + p.interests.length ? ' rose' : ''}` }, t)))),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('a', { class: 'btn btn-ghost', href: '/app/questionnaire' }, 'Edit answers'), h('a', { class: 'btn btn-ghost', href: '/app/questionnaire?new=1' }, 'New search'))),
    d.results.length ? h('div', { class: 'results-layout' }, panel, out) : h('div', { class: 'empty' }, 'We could not find gifts for these answers within your budget. Try a wider budget or fewer exclusions.', h('br'), h('a', { class: 'btn btn-primary', style: { marginTop: '14px' }, href: '/app/questionnaire' }, 'Edit answers')),
    d.results.length && !d.inStockCount ? h('p', { class: 'notice', style: { marginTop: '30px' } }, 'These are the best matches in our catalogue, but none of them is in stock right now. Save them to your wishlist and check back soon.') : null)));
  if (d.results.length) draw();
}

/* ---------------- wishlist, cart ---------------- */
async function pageWishlist(app) {
  setTitle('Wishlist');
  const body = h('div', null, skeletonGrid(4));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap' }, h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'Saved for later'), h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.6rem)' } }, 'Your wishlist'))), body)));
  try {
    const { items } = await api('/api/wishlist');
    S.wishlist = new Set(items.map((i) => i.productId)); renderHeader();
    fill(body, items.length ? grid(items.map((i) => i.product)) : h('div', { class: 'empty' }, h('p', null, 'Your wishlist is empty. Tap ♡ on any gift to save it.'), h('a', { class: 'btn btn-primary', href: '/shop' }, 'Shop')));
  } catch (e) { fill(body, h('div', { class: 'empty' }, e.message)); }
}
/* ---------------- recipients, history, account ---------------- */
async function pageRecipients(app) {
  setTitle('My People');
  const body = h('div', null, h('div', { class: 'skeleton', style: { height: '200px' } }));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap', style: { maxWidth: '860px' } },
    h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'Recipient profiles'), h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.6rem)' } }, 'My people')), h('a', { class: 'btn btn-primary', href: '/app/questionnaire?new=1' }, 'Add someone')), body)));
  const load = async () => {
    try {
      const { recipients } = await api('/api/recipients');
      fill(body, recipients.length ? h('div', { class: 'panel' }, recipients.map((r) => {
        const row = recipientRow(r);
        const del = h('button', { class: 'btn btn-danger btn-sm' }, 'Delete');
        del.addEventListener('click', () => confirmBox(row, `Delete ${r.name}? Past recommendations stay in your history.`, async () => { await api(`/api/recipients/${r.id}`, { method: 'DELETE' }); toast('Deleted'); load(); }));
        row.append(h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { ss.set('gc_quiz', { ...blankQ(), ...profileToQuiz(r) }); navigate('/app/questionnaire'); } }, 'Edit'), del);
        return row;
      })) : h('div', { class: 'empty' }, 'No saved people yet. Add a name at the start of the questionnaire to save someone.'));
    } catch (e) { fill(body, h('div', { class: 'empty' }, e.message)); }
  };
  await load();
}
function profileToQuiz(r) {
  const p = r.profile || {};
  return { recipientId: r.id, recipientName: r.name, relationship: p.relationship, ageGroup: p.ageGroup || null, gender: p.gender || 'unspecified', occasion: p.occasion, minBudget: p.minBudget, maxBudget: p.maxBudget,
    interests: p.interests || [], freeText: p.freeText || '', wishes: p.wishes || '', owned: p.owned || '', dislikes: (p.dislikes || []).join(', '), avoid: p.avoid || [], saveRecipient: true, step: 7 };
}
async function pageHistory(app) {
  setTitle('Past Recommendations');
  const body = h('div', null, h('div', { class: 'skeleton', style: { height: '200px' } }));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap', style: { maxWidth: '860px' } },
    h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'History'), h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.6rem)' } }, 'Past recommendations'))), body)));
  const load = async () => {
    try {
      const d = await api('/api/history');
      fill(body, 
        d.searches.length ? h('div', { class: 'panel' }, d.searches.map((s) => { const row = searchRow(s);
          row.append(h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Delete', onclick: async () => { try { await api(`/api/history/searches/${s.id}`, { method: 'DELETE' }); toast('Deleted'); load(); } catch (e) { toast(e.message, true); } } }, '✕'));
          return row; })) : h('div', { class: 'empty' }, 'No recommendations yet.'),
        d.analyses.length ? [h('h2', { style: { fontSize: '1.4rem', marginTop: '34px' } }, 'TikTok analyses'), h('div', { class: 'panel' }, d.analyses.map((a) => h('div', { class: 'list-row' },
          h('div', { class: 'grow' }, h('div', { class: 'title small' }, a.profile.interests.map((i) => INTEREST_LABEL[i] || i).join(', ') || 'No interests found'), h('div', { class: 'tiny' }, `${new Date(a.createdAt).toLocaleString()} · ${a.characters} characters analysed (the text itself was not stored)`)),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => { try { await api(`/api/history/analyses/${a.id}`, { method: 'DELETE' }); toast('Deleted'); load(); } catch (e) { toast(e.message, true); } } }, 'Delete'))))] : null);
    } catch (e) { fill(body, h('div', { class: 'empty' }, e.message)); }
  };
  load();
}
function confirmBox(anchor, text, action) {
  if (anchor.nextElementSibling && anchor.nextElementSibling.classList.contains('notice')) return;
  const yes = h('button', { class: 'btn btn-danger btn-sm' }, 'Yes, delete'); const bar = h('div', { class: 'notice', style: { display: 'grid', gap: '10px' } }, text, h('div', { style: { display: 'flex', gap: '8px' } }, yes, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => bar.remove() }, 'Cancel')));
  yes.addEventListener('click', async () => { busy(yes, true, 'Deleting'); try { await action(); bar.remove(); } catch (e) { toast(e.message, true); busy(yes, false); } });
  anchor.after(bar);
}

/* ---------------- research area (admins) ---------------- */
async function pageResearch(app) {
  setTitle('Research');
  if (S.user.role !== 'admin') { app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow center' }, h('h1', null, 'Team area'), h('p', { class: 'muted' }, 'This area is only available to the GiftCompass team.')))); return; }
  const box = h('div', null, h('div', { class: 'skeleton', style: { height: '300px' } }));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap' }, h('span', { class: 'eyebrow' }, 'Internal'), h('h1', { style: { fontSize: '2.2rem' } }, 'NLP research & evaluation'), box)));
  const table = (rows, cols, best) => h('div', { class: 'table-wrap' }, h('table', null, h('tr', null, cols.map((c) => h('th', null, c[0]))), rows.map((r) => h('tr', { class: best && r.id === best ? 'best' : null }, cols.map((c) => h('td', null, String(typeof c[1] === 'function' ? c[1](r) : (r[c[1]] ?? '–'))))))));
  try {
    const [ev, ds] = await Promise.all([api('/api/research/evaluation'), api('/api/research/dataset')]);
    const parts = [];
    parts.push(h('div', { class: 'panel' }, h('h3', null, 'Shop catalogue'), h('p', null, `${ds.shop.total} real products · ${Object.keys(ds.shop.retailers).length} retailers · ${Object.keys(ds.shop.brands).length} brands · prices checked ${ds.shop.priceCheckedOn.join(', ')}`),
      table(Object.entries(ds.shop.retailers).map(([k, v]) => ({ k, v })), [['Retailer', 'k'], ['Products', 'v']]), h('h4', null, 'Interest coverage'),
      table(Object.entries(ds.shop.interestCoverage).map(([k, v]) => ({ k, v: v.retailer })), [['Interest', 'k'], ['Products', 'v']]),
      h('p', { class: 'small muted' }, `Database rows: ${Object.entries(ds.database).map(([k, v]) => `${k} ${v}`).join(' · ')}`)));
    if (ev.available) {
      const Rr = ev.results; const e3 = Rr.ranking;
      parts.push(h('div', { class: 'panel', style: { marginTop: '20px' } }, h('h3', null, 'E3 · Ranking methods (Phase 3 research catalogue)'),
        h('p', { class: 'small muted' }, `Generated ${new Date(Rr.generatedAt).toLocaleString()} · ${e3.setup.test} test profiles · tuned α=${e3.tuning.selected.alpha}, β=${e3.tuning.selected.beta}, λ=${e3.tuning.selected.lambda}`),
        ...e3.main.map((m) => h('div', { class: 'bar' }, h('span', null, m.label.split(',')[0]), h('span', { class: 'track' }, h('span', { class: 'fill', style: { width: `${m.NDCG * 100}%` } })), h('strong', null, m.NDCG))),
        table(e3.main, [['Method', 'label'], ['P@4', 'P'], ['R@4', 'R'], ['NDCG@4', 'NDCG'], ['HR@4', 'HR'], ['MRR', 'MRR'], ['Coverage', 'coverage'], ['ILD', 'ILD'], ['Violations', 'violation'], ['ms', 'msPerQuery']], 'hybrid'),
        h('h4', null, 'Significance (Wilcoxon, Holm)'), table(e3.significance, [['Comparison', 'comparison'], ['Δ NDCG', 'meanDiffNDCG'], ['p (Holm)', 'pHolm'], ['Sig.', (r) => (r.significant ? 'yes' : 'no')]]),
        h('h4', null, 'Ablation'), table(e3.ablation, [['Variant', 'label'], ['NDCG@4', 'NDCG'], ['P@4', 'P'], ['ILD', 'ILD'], ['Violations', 'violation']], 'full')));
      parts.push(h('div', { class: 'panel', style: { marginTop: '20px' } }, h('h3', null, 'E1 · Interest extraction (TikTok analyzer)'), table(Rr.interests.results, [['Method', 'label'], ['P', 'precision'], ['R', 'recall'], ['F1', 'f1'], ['Macro-F1', 'macroF1'], ['ms', 'msPerText']], 'hybrid'),
        h('h3', { style: { marginTop: '20px' } }, 'E2 · Dislike extraction'), table(Rr.dislikes.results, [['Method', 'label'], ['P', 'precision'], ['R', 'recall'], ['F1', 'f1']], 'phase2_parser'),
        h('h3', { style: { marginTop: '20px' } }, 'E5 · Encoder check'), h('p', null, Rr.encoder.available ? `Max difference from Phase 2 probes: ${Rr.encoder.maxAbsDiff} (${Rr.encoder.matchesPhase2 ? 'match' : 'no match'})` : `Encoder unavailable: ${Rr.encoder.error}`)));
    } else parts.push(h('div', { class: 'empty' }, ev.message));
    const runBtn = h('button', { class: 'btn btn-primary' }, 'Re-run experiments');
    runBtn.addEventListener('click', async () => { busy(runBtn, true, 'Running'); try { await api('/api/research/evaluation/run', { method: 'POST', body: {} }); toast('Experiments finished'); pageResearchReload(); } catch (e) { toast(e.message, true); busy(runBtn, false); } });
    const cmpBtn = h('button', { class: 'btn btn-ghost' }, 'Compare all methods on my last recommendation'); const cmpOut = h('div');
    cmpBtn.addEventListener('click', async () => { if (!S.results) { toast('Run a recommendation first.', true); return; } busy(cmpBtn, true, 'Comparing');
      try { const r = await api('/api/research/compare', { method: 'POST', body: S.results.input }); fill(cmpOut, table(Object.entries(r.methods).map(([k, m]) => ({ id: k, label: m.label, top: m.results.map((x) => x.name.slice(0, 40)).join(' · '), ms: m.ms })), [['Method', 'label'], ['Top 4', 'top'], ['ms', 'ms']], 'hybrid')); }
      catch (e) { toast(e.message, true); } finally { busy(cmpBtn, false); } });
    parts.push(h('div', { class: 'panel', style: { marginTop: '20px' } }, h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, runBtn, cmpBtn), cmpOut));
    fill(box, ...parts);
  } catch (e) { fill(box, h('div', { class: 'empty' }, e.message)); }
}
function pageResearchReload() { render(); }

/* ================= boot ================= */
window.addEventListener('DOMContentLoaded', async function boot() {
  $('#year').textContent = new Date().getFullYear();
  try { const me = await api('/api/auth/me'); S.user = me.user; S.unread = me.unread || 0; if (S.user && S.user.lang && !localStorage.getItem('gc_lang')) setLang(S.user.lang); } catch { S.user = null; }
  renderHeader();
  if (S.user) refreshUserData();
  render();
  try { const c = await storeConfig(); if (c.demo && c.demo.enabled) { document.documentElement.classList.add('is-demo'); const tb = $('.topbar .wrap'); if (tb) { tb.dataset.t = 'Demo store: stock, payments and deliveries are simulated. No card is charged and nothing is shipped.'; tb.textContent = t(tb.dataset.t); } } } catch { /* config is optional for the banner */ }
});
