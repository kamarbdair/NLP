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
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
function fill(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false).map((k) => (k.nodeType ? k : document.createTextNode(String(k))))); return el; }
const sar = (n) => `SAR ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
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
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = `toast${err ? ' err' : ''}`; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }
function setTitle(t) { document.title = t ? `${t} | GiftCompass` : 'GiftCompass – Find the Perfect Gift in Saudi Arabia'; }

/* ================= state ================= */
const S = { user: null, options: null, products: null, wishlist: new Set(), cartCount: 0, results: ss.get('gc_results', null) };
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
const CATEGORY_TILES = [['tech', 'Tech & Gadgets'], ['beauty', 'Beauty'], ['fragrance', 'Fragrance'], ['gaming', 'Gaming'], ['fitness', 'Fitness & Sports'], ['photography', 'Photography'],
  ['reading', 'Books'], ['jewelry', 'Jewelry'], ['home_decor', 'Home'], ['music', 'Music & Audio'], ['art', 'Art'], ['cooking', 'Food & Coffee']];
const FEATURED = ['jarir-619064', 'sephora-P1000215789', 'swarovski-030714455107', 'nike-NKHM6803-005', 'jarir-608919', 'faces-031418111443', 'jarir-689544', 'bateel-palm'];

/* ================= router ================= */
const ROUTES = [
  [/^\/$/, pageHome], [/^\/discover-gifts$/, pageDiscover], [/^\/gifts\/(.+)$/, pageProduct], [/^\/how-it-works$/, pageHow], [/^\/about$/, pageAbout],
  [/^\/privacy$/, pagePrivacy], [/^\/terms$/, pageTerms], [/^\/sign-in$/, pageSignIn], [/^\/register$/, pageRegister], [/^\/forgot-password$/, pageForgot], [/^\/reset-password$/, pageReset],
  [/^\/app$/, pageDashboard, true], [/^\/app\/discover$/, pageChoose, true], [/^\/app\/questionnaire$/, pageQuestionnaire, true], [/^\/app\/tiktok$/, pageTikTok, true],
  [/^\/app\/results$/, pageResults, true], [/^\/app\/wishlist$/, pageWishlist, true], [/^\/app\/cart$/, pageCart, true], [/^\/app\/recipients$/, pageRecipients, true],
  [/^\/app\/history$/, pageHistory, true], [/^\/app\/account$/, pageAccount, true], [/^\/research$/, pageResearch, true]
];
function navigate(url, replace) { if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url); render(); }
window.addEventListener('popstate', render);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/') || /\.\w+$/.test(url.pathname)) return;
  e.preventDefault(); closeMenus(); navigate(url.pathname + url.search);
});
function render() {
  const path = location.pathname; const q = new URLSearchParams(location.search);
  const app = $('#app');
  for (const [re, fn, priv] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    if (priv && !S.user) { navigate(`/sign-in?next=${encodeURIComponent(path + location.search)}`, true); return; }
    fill(app, ); window.scrollTo({ top: 0 }); highlightNav(path);
    fn(app, q, m);
    app.focus({ preventScroll: true });
    return;
  }
  fill(app, h('section', { class: 'wrap section center' }, h('h1', null, 'Page not found'), h('p', { class: 'muted' }, "The page you're looking for doesn't exist."), h('a', { class: 'btn btn-primary', href: '/' }, 'Go home')));
  setTitle('Page not found');
}
function highlightNav(path) { document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', (a.dataset.nav === 'home' && path === '/') || path === `/${a.dataset.nav}`)); }

/* ================= header ================= */
function closeMenus() { $('#mobileMenu').hidden = true; $('#menuToggle').setAttribute('aria-expanded', 'false'); document.querySelectorAll('.dropdown').forEach((d) => d.remove()); }
$('#menuToggle').addEventListener('click', () => { const m = $('#mobileMenu'); m.hidden = !m.hidden; $('#menuToggle').setAttribute('aria-expanded', String(!m.hidden)); });
document.addEventListener('click', (e) => { if (!e.target.closest('.user-menu')) document.querySelectorAll('.dropdown').forEach((d) => d.remove()); });
async function logout() { try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ } S.user = null; S.wishlist.clear(); S.cartCount = 0; ss.del('gc_results'); ss.del('gc_quiz'); ss.del('gc_tt'); renderHeader(); navigate('/'); toast('You have been signed out.'); }
function renderHeader() {
  const box = $('#headerActions'); fill(box, );
  const mm = $('#mobileMenu'); fill(mm, ...['/', '/discover-gifts', '/how-it-works', '/about'].map((p, i) => h('a', { href: p }, ['Home', 'Discover Gifts', 'How It Works', 'About'][i])));
  if (!S.user) {
    box.append(h('a', { class: 'btn btn-ghost btn-sm', href: '/sign-in' }, 'Sign In'), h('a', { class: 'btn btn-primary btn-sm', href: '/register' }, 'Get Started'));
    mm.append(h('a', { href: '/sign-in' }, 'Sign In'), h('a', { href: '/register' }, 'Get Started'));
    return;
  }
  const badge = (n) => (n ? h('span', { class: 'badge' }, n) : null);
  const ini = S.user.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const userBtn = h('button', { class: 'user-btn', 'aria-haspopup': 'true' }, h('span', { class: 'avatar' }, ini), S.user.name.split(' ')[0]);
  userBtn.addEventListener('click', (e) => {
    e.stopPropagation(); const wrapEl = userBtn.parentElement; const open = wrapEl.querySelector('.dropdown'); if (open) { open.remove(); return; }
    wrapEl.append(h('div', { class: 'dropdown' }, h('a', { href: '/app' }, 'Dashboard'), h('a', { href: '/app/discover' }, 'Find a gift'), h('a', { href: '/app/recipients' }, 'My people'),
      h('a', { href: '/app/history' }, 'Past recommendations'), h('a', { href: '/app/account' }, 'Account settings'), S.user.role === 'admin' ? h('a', { href: '/research' }, 'Research area') : null,
      h('button', { onclick: logout }, 'Sign out')));
  });
  box.append(h('a', { class: 'btn btn-rose btn-sm', href: '/app/discover' }, 'Find a Gift'),
    h('a', { class: 'icon-link', href: '/app/wishlist', 'aria-label': 'Wishlist' }, '♡', badge(S.wishlist.size)),
    h('a', { class: 'icon-link', href: '/app/cart', 'aria-label': 'Cart' }, '🛍', badge(S.cartCount)),
    h('div', { class: 'user-menu' }, userBtn));
  mm.append(h('a', { href: '/app' }, 'Dashboard'), h('a', { href: '/app/discover' }, 'Find a gift'), h('a', { href: '/app/wishlist' }, `Wishlist (${S.wishlist.size})`), h('a', { href: '/app/cart' }, `Cart (${S.cartCount})`),
    h('a', { href: '/app/account' }, 'Account'), h('button', { onclick: logout }, 'Sign out'));
}
async function refreshUserData() {
  if (!S.user) return;
  try { const [w, c] = await Promise.all([api('/api/wishlist'), api('/api/cart')]); S.wishlist = new Set(w.items.map((i) => i.productId)); S.cartCount = c.cart.itemCount; renderHeader(); } catch { /* ignore */ }
}

/* ================= product UI ================= */
async function products() { if (!S.products) S.products = (await api('/api/products')).products; return S.products; }
function img(p, cls) {
  const i = h('img', { src: p.image, alt: `${p.brand} ${p.name}`, loading: 'lazy', referrerpolicy: 'no-referrer', class: cls || null });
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
async function addToCart(p, btn) {
  if (!S.user) return requireLogin();
  busy(btn, true, 'Adding');
  try { const r = await api('/api/cart', { method: 'POST', body: { productId: p.id, qty: 1 } }); S.cartCount = r.cart.itemCount; renderHeader(); toast(`Added to cart · ${r.cart.itemCount} item${r.cart.itemCount === 1 ? '' : 's'}`); }
  catch (e) { toast(e.message, true); } finally { busy(btn, false); }
}
function productCard(p, opts = {}) {
  const heart = h('button', { class: 'heart', 'aria-label': 'Save to wishlist', 'aria-pressed': String(S.wishlist.has(p.id)), title: 'Save to wishlist' }, S.wishlist.has(p.id) ? '♥' : '♡');
  heart.addEventListener('click', () => toggleWish(p, heart));
  const cartBtn = h('button', { class: 'btn btn-ghost' }, 'Add to cart'); cartBtn.addEventListener('click', () => addToCart(p, cartBtn));
  return h('article', { class: 'pcard fade-in' },
    opts.badge ? h('span', { class: 'match-pill' }, opts.badge) : null, heart,
    h('a', { class: 'pimg', href: `/gifts/${encodeURIComponent(p.id)}` }, img(p)),
    h('div', { class: 'pbody' },
      h('span', { class: 'pbrand' }, p.brand),
      h('a', { class: 'pname', href: `/gifts/${encodeURIComponent(p.id)}`, title: p.name }, p.name),
      h('span', { class: 'pprice' }, sar(p.priceSAR)),
      h('span', { class: 'pretailer' }, `Sold by ${p.retailer}`),
      opts.why ? h('p', { class: 'pwhy' }, opts.why) : null,
      h('div', { class: 'pactions' }, h('a', { class: 'btn btn-primary', href: p.url, target: '_blank', rel: 'noopener noreferrer sponsored' }, 'View Product'), opts.noCart ? null : cartBtn)));
}
const grid = (list, opts) => h('div', { class: 'grid-products' }, list.map((p) => productCard(p, typeof opts === 'function' ? opts(p) : opts)));
function skeletonGrid(n = 8) { return h('div', { class: 'grid-products' }, Array.from({ length: n }, () => h('div', { class: 'skeleton', style: { height: '360px' } }))); }

/* ================= public pages ================= */
function pageHome(app) {
  setTitle();
  const collage = h('div', { class: 'hero-collage' }, Array.from({ length: 4 }, () => h('div', { class: 'collage-tile skeleton' })));
  const cats = h('div', { class: 'cat-grid' }); const featured = h('div', null, skeletonGrid(8));
  const startHref = S.user ? '/app/discover' : '/register?next=/app/discover';
  app.append(
    h('section', { class: 'hero' }, h('div', { class: 'wrap hero-grid' },
      h('div', { class: 'fade-in' },
        h('span', { class: 'eyebrow' }, 'Personalised gift discovery'),
        h('h1', null, 'Find the Perfect Gift. ', h('em', null, 'Make Every Moment Special.')),
        h('p', { class: 'hero-lead' }, 'Discover thoughtful, personalized gifts based on the people you love, their interests, and what makes them unique.'),
        h('div', { class: 'hero-cta' }, h('a', { class: 'btn btn-primary btn-lg', href: startHref }, 'Find the Perfect Gift'), h('a', { class: 'btn btn-ghost btn-lg', href: '/discover-gifts' }, 'Explore Gifts')),
        h('div', { class: 'hero-trust' }, h('span', null, '✓ Real products from trusted retailers'), h('span', null, '✓ Prices in SAR'), h('span', null, '✓ Free to use'))),
      collage)),
    h('section', { class: 'section' }, h('div', { class: 'wrap' },
      h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'Shop by interest'), h('h2', null, 'Popular gift categories')), h('a', { class: 'btn btn-ghost', href: '/discover-gifts' }, 'View all gifts')),
      cats)),
    h('section', { class: 'section alt' }, h('div', { class: 'wrap' },
      h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'For every moment'), h('h2', null, 'Gifts for every occasion')), h('p', null, 'Pick the occasion and we will tailor ideas to the person and your budget.')),
      h('div', { class: 'occ-grid' }, OCCASIONS.slice(0, 12).map(([k, l, e]) => h('a', { class: 'occ', href: S.user ? `/app/questionnaire?occasion=${k}` : `/register?next=${encodeURIComponent(`/app/questionnaire?occasion=${k}`)}` }, h('span', { class: 'e' }, e), l))))),
    h('section', { class: 'section' }, h('div', { class: 'wrap' },
      h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'Loved brands'), h('h2', null, 'Featured gifts')), h('p', null, 'From Apple and Fujifilm to Swarovski, Estée Lauder and Nike, sold by retailers that deliver across Saudi Arabia.')),
      featured,
      h('div', { class: 'brand-strip', style: { marginTop: '34px' } }, ['Apple', 'Sony', 'LEGO', 'Nike', 'Swarovski', 'Estée Lauder', 'Huda Beauty', 'Fujifilm', 'Bateel', 'Rituals', 'Bath & Body Works', 'Canon'].map((b) => h('span', null, b))))),
    h('section', { class: 'section alt' }, h('div', { class: 'wrap' },
      h('div', { class: 'center', style: { marginBottom: '30px' } }, h('span', { class: 'eyebrow' }, 'How GiftCompass helps'), h('h2', null, 'Gifting made personal and simple')),
      h('div', { class: 'steps' },
        stepCard(1, 'Tell us about them', 'Answer a few friendly questions, or let us discover their interests from TikTok content they choose to share.'),
        stepCard(2, 'Get ideas that fit', 'We match their personality, interests, the occasion and your budget to real products from trusted brands.'),
        stepCard(3, 'Save, compare and buy', 'Save favourites, build a cart, and buy directly from the retailer with one click.')))),
    h('section', { class: 'section' }, h('div', { class: 'wrap' }, h('div', { class: 'cta-band' },
      h('div', null, h('h2', null, 'Ready to find something they will love?'), h('p', null, 'It takes about two minutes. Create a free account to save the people you shop for and your favourite ideas.')),
      h('div', { style: { textAlign: 'right' } }, h('a', { class: 'btn btn-rose btn-lg', href: startHref }, 'Find the Perfect Gift'))))));
  products().then((ps) => {
    const byId = Object.fromEntries(ps.map((p) => [p.id, p]));
    const pick = ['jarir-619064', 'swarovski-030714455107', 'sephora-P10064930', 'jarir-689544'].map((id) => byId[id]).filter(Boolean);
    fill(collage, ...pick.map((p, i) => h('a', { class: 'collage-tile', href: `/gifts/${encodeURIComponent(p.id)}` }, img(p), h('span', { class: 'collage-tag' }, ['Photography', 'Jewelry', 'Beauty', 'Tech'][i]))));
    fill(cats, ...CATEGORY_TILES.map(([k, l]) => { const p = ps.find((x) => x.interests[0] === k) || ps.find((x) => x.interests.includes(k));
      return h('a', { class: 'cat-tile', href: `/discover-gifts?interest=${k}` }, h('div', { class: 'cat-img' }, p ? img(p) : null), h('strong', null, l)); }));
    fill(featured, grid(FEATURED.map((id) => byId[id]).filter(Boolean)));
  }).catch((e) => { fill(featured, h('div', { class: 'empty' }, e.message)); });
}
const stepCard = (n, t, d) => h('div', { class: 'step-card' }, h('div', { class: 'step-num' }, n), h('h3', null, t), h('p', { class: 'muted' }, d));

function filterPanel(state, facets, onChange, { relevance } = {}) {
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
  panel.append(
    h('div', null, h('h4', null, 'Price (SAR)'), h('div', { class: 'price-inputs' }, mn, mx)),
    list('Category', 'category', facets.category), list('Brand', 'brand', facets.brand), list('Retailer', 'retailer', facets.retailer),
    h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { state.category.clear(); state.brand.clear(); state.retailer.clear(); state.min = null; state.max = null; onChange(true); } }, 'Clear filters'));
  void relevance;
  return panel;
}
function applyFilters(list, st) {
  let out = list.filter((p) => (!st.category.size || st.category.has(p.category)) && (!st.brand.size || st.brand.has(p.brand)) && (!st.retailer.size || st.retailer.has(p.retailer))
    && (st.min == null || p.priceSAR >= st.min) && (st.max == null || p.priceSAR <= st.max));
  if (st.sort === 'price_asc') out = out.slice().sort((a, b) => a.priceSAR - b.priceSAR);
  if (st.sort === 'price_desc') out = out.slice().sort((a, b) => b.priceSAR - a.priceSAR);
  return out;
}
const facetsOf = (list) => ({ category: [...new Set(list.map((p) => p.category))].sort(), brand: [...new Set(list.map((p) => p.brand))].sort(), retailer: [...new Set(list.map((p) => p.retailer))].sort() });

function pageDiscover(app, q) {
  setTitle('Explore Gifts');
  const interest = q.get('interest');
  const st = { category: new Set(q.get('category') ? [q.get('category')] : []), brand: new Set(), retailer: new Set(), min: null, max: null, sort: 'featured', term: q.get('q') || '' };
  const body = h('div', null, skeletonGrid());
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search gifts, brands or retailers', value: st.term, style: { maxWidth: '360px' }, 'aria-label': 'Search gifts' });
  const sort = h('select', { class: 'input', style: { width: 'auto' }, 'aria-label': 'Sort' }, h('option', { value: 'featured' }, 'Featured'), h('option', { value: 'price_asc' }, 'Price: low to high'), h('option', { value: 'price_desc' }, 'Price: high to low'));
  app.append(h('section', { class: 'section', style: { paddingTop: '40px' } }, h('div', { class: 'wrap' },
    h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'Discover gifts'), h('h1', { style: { fontSize: 'clamp(1.9rem,4vw,2.8rem)' } }, interest ? `${INTEREST_LABEL[interest] || 'Gift'} gifts` : 'Explore gifts')),
      h('p', null, 'Real products from trusted retailers. Want ideas picked for someone specific? ', h('a', { href: S.user ? '/app/discover' : '/register?next=/app/discover' }, 'Get personalised recommendations'), '.')),
    body)));
  products().then((all) => {
    let base = interest ? all.filter((p) => p.interests.includes(interest)) : all;
    const facets = facetsOf(base);
    const out = h('div');
    const draw = () => {
      let list = applyFilters(base, { ...st, sort: sort.value });
      const t = search.value.trim().toLowerCase();
      if (t) list = list.filter((p) => `${p.name} ${p.brand} ${p.category} ${p.retailer}`.toLowerCase().includes(t));
      fill(out, h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, `${list.length} gift${list.length === 1 ? '' : 's'}`), h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, search, sort, filtersToggle)),
        list.length ? grid(list) : h('div', { class: 'empty' }, 'No gifts match these filters. Try clearing some of them.'));
    };
    const filtersToggle = h('button', { class: 'btn btn-ghost btn-sm filters-toggle', onclick: () => $('#filters').classList.toggle('open') }, 'Filters');
    let panel = filterPanel(st, facets, function onC(reset) { if (reset) { const np = filterPanel(st, facets, onC); panel.replaceWith(np); panel = np; } draw(); });
    search.addEventListener('input', draw); sort.addEventListener('change', draw);
    fill(body, h('div', { class: 'results-layout' }, panel, out)); draw();
  }).catch((e) => fill(body, h('div', { class: 'empty' }, e.message)));
}

async function pageProduct(app, q, m) {
  const id = decodeURIComponent(m[1]);
  const box = h('div', { class: 'wrap' }, h('div', { class: 'pdp' }, h('div', { class: 'pdp-img skeleton' }), h('div', null, h('div', { class: 'skeleton', style: { height: '300px' } }))));
  app.append(box);
  try {
    const { product: p, notice } = await api(`/api/products/${encodeURIComponent(id)}`);
    setTitle(`${p.name} – ${p.brand}`);
    const heart = h('button', { class: 'btn btn-ghost btn-lg', 'aria-pressed': String(S.wishlist.has(p.id)) }, S.wishlist.has(p.id) ? '♥ Saved' : '♡ Save to wishlist');
    heart.addEventListener('click', async () => { await toggleWish(p); heart.textContent = S.wishlist.has(p.id) ? '♥ Saved' : '♡ Save to wishlist'; });
    const cartBtn = h('button', { class: 'btn btn-ghost btn-lg' }, 'Add to cart'); cartBtn.addEventListener('click', () => addToCart(p, cartBtn));
    const all = await products();
    const similar = all.filter((x) => x.id !== p.id && (x.category === p.category || x.interests[0] === p.interests[0])).slice(0, 4);
    fill(box, 
      h('nav', { class: 'small muted', style: { paddingTop: '24px' } }, h('a', { href: '/discover-gifts' }, 'Gifts'), ' / ', h('a', { href: `/discover-gifts?category=${encodeURIComponent(p.category)}` }, p.category)),
      h('div', { class: 'pdp fade-in' },
        h('div', { class: 'pdp-img' }, img(p)),
        h('div', null,
          h('span', { class: 'pbrand' }, p.brand), h('h1', null, p.name), h('div', { class: 'price' }, sar(p.priceSAR)),
          p.description ? h('p', { class: 'muted' }, p.description) : null,
          h('div', { class: 'pdp-actions' }, h('a', { class: 'btn btn-primary btn-lg', href: p.url, target: '_blank', rel: 'noopener noreferrer sponsored' }, `Buy from ${p.retailer} ↗`), cartBtn, heart),
          h('dl', { class: 'kv' }, h('dt', null, 'Sold by'), h('dd', null, p.retailer), h('dt', null, 'Brand'), h('dd', null, p.brand), h('dt', null, 'Category'), h('dd', null, p.category),
            h('dt', null, 'Price checked'), h('dd', null, new Date(p.priceCheckedOn).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })),
            h('dt', null, 'Availability'), h('dd', null, availabilityText(p)), h('dt', null, 'Delivery'), h('dd', null, `Shown at checkout on ${p.retailer}'s website`)),
          h('p', { class: 'notice', style: { marginTop: '20px' } }, notice))),
      similar.length ? h('section', { style: { paddingBottom: '50px' } }, h('h2', null, 'You may also like'), grid(similar)) : null);
  } catch (e) { fill(box, h('div', { class: 'section center' }, h('h1', null, 'Gift not found'), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn btn-primary', href: '/discover-gifts' }, 'Explore gifts'))); setTitle('Gift not found'); }
}
function availabilityText(p) {
  const a = String(p.availability || '');
  if (/instock|in stock|available|add to cart/i.test(a)) return `Listed as available on ${p.retailer} when we checked`;
  if (/no out-of-stock/i.test(a)) return `No out-of-stock label on ${p.retailer} when we checked`;
  return `Check on ${p.retailer}`;
}

function pageHow(app) {
  setTitle('How It Works');
  app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow center' },
    h('span', { class: 'eyebrow' }, 'How it works'), h('h1', null, 'Thoughtful gifts in three simple steps'),
    h('p', { class: 'hero-lead', style: { margin: '0 auto 30px' } }, 'GiftCompass understands the person you are shopping for and suggests real gifts you can buy today.')),
    h('div', { class: 'wrap' }, h('div', { class: 'steps' },
      stepCard(1, 'Describe the person', 'Choose the questionnaire, or share TikTok captions, public video links or a TikTok data file they gave you. Tell us the occasion and your budget.'),
      stepCard(2, 'Review what we understood', 'We pick out interests, hobbies, wishes and dislikes, including things like “not into perfume”. You can switch any of them off or add more.'),
      stepCard(3, 'Choose and buy', 'Get gift ideas with a clear reason for each. Save favourites, add to your cart, and buy from the retailer’s own website.'))),
    h('div', { class: 'wrap narrow', style: { marginTop: '50px' } },
      h('h2', null, 'Good to know'),
      faq('Who sells the products?', 'Every gift is sold by the retailer shown on the card, such as Jarir, Sephora, FACES, Nike, Decathlon, Swarovski, Bateel or Rituals. GiftCompass does not sell products or take payments; “Buy from retailer” takes you to their product page.'),
      faq('Are prices up to date?', 'Prices are read from the retailer’s website and show the date they were checked. Retailers change prices and stock, so always confirm on their page.'),
      faq('What happens with TikTok content?', 'Only content you are allowed to use is analysed, after you confirm consent. The text is processed and then discarded; only the list of interests is saved to your account, and you can delete it any time.'),
      faq('Is it free?', 'Yes. Creating an account and getting recommendations is free.'),
      h('div', { class: 'center', style: { margin: '40px 0 20px' } }, h('a', { class: 'btn btn-primary btn-lg', href: S.user ? '/app/discover' : '/register?next=/app/discover' }, 'Find the Perfect Gift')))));
}
const faq = (q, a) => h('details', { class: 'panel', style: { marginBottom: '12px', padding: '18px 22px', boxShadow: 'none' } }, h('summary', { style: { fontWeight: 650, cursor: 'pointer' } }, q), h('p', { class: 'muted', style: { margin: '10px 0 0' } }, a));
function pageAbout(app) {
  setTitle('About');
  app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow' },
    h('span', { class: 'eyebrow' }, 'About GiftCompass'), h('h1', null, 'We help you give gifts that feel personal'),
    h('p', { class: 'hero-lead' }, 'Choosing a gift for someone else is hard: you know them, but maybe not every hobby, every wish or every thing they already own.'),
    h('p', null, 'GiftCompass starts with the person. You tell us about them, or share content they have chosen to share, and we look for real products from trusted brands and Saudi retailers that match their interests, the occasion and your budget, with a short reason for each suggestion.'),
    h('p', null, 'We do not sell products ourselves and we never take payments. When you find the right gift, you buy it directly from the retailer’s website.'),
    h('h2', { style: { marginTop: '36px' } }, 'Our promises'),
    h('ul', null, h('li', null, 'Real products only, with the retailer and the date the price was checked.'), h('li', null, 'Your budget is always respected.'), h('li', null, 'Things they dislike are never suggested.'), h('li', null, 'Your data stays yours: delete it any time from your account.')),
    h('p', { class: 'small muted', style: { marginTop: '30px' } }, 'GiftCompass started as a Natural Language Processing project and uses language technology to understand descriptions and social-media captions.'))));
}
function pagePrivacy(app) {
  setTitle('Privacy Policy');
  app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow' }, h('h1', null, 'Privacy policy'), h('p', { class: 'muted' }, 'Last updated: December 2026'),
    ...[['What we collect', 'Your name, email address and a securely hashed password; the recipient profiles, recommendations, wishlist and cart items you create; the interests extracted from TikTok content you analyse; and, if you connect one, basic details of a TikTok account (see below).'],
      ['What we do not collect', 'We never store the TikTok captions, links or data files you submit: they are analysed and discarded. We never ask for payment details. We do not use third-party advertising or analytics scripts.'],
      ['How we use it', 'Only to provide GiftCompass: generating recommendations, saving your lists and signing you in. We do not sell or share personal data.'],
      ['Sign in with TikTok', 'If you choose to connect a TikTok account, TikTok asks that account’s owner to approve access. GiftCompass then receives the account’s display name and profile photo and, if approved, the titles and descriptions of its public videos (and the bio, if that permission is enabled). We cannot see likes, reposts, favourites, watch history, follows, private videos or messages. We store the display name, profile photo link, the permissions granted and TikTok’s access tokens; the tokens are encrypted and are never sent to your browser. Captions are read only when you run an analysis and are not stored. Disconnecting, deleting your data or deleting your account revokes our access at TikTok and deletes the tokens; you can also remove GiftCompass from the connected apps in TikTok’s settings.'],
      ['Cookies', 'One essential cookie keeps you signed in. During Sign in with TikTok, a second short-lived cookie (10 minutes) protects the sign-in from forgery. Both are HttpOnly and secure on HTTPS.'],
      ['Other people’s information', 'Only analyse content you are allowed to use, such as public posts or content the person shared with you. Do not enter sensitive personal details about others.'],
      ['Your choices', 'From Account settings you can delete your recommendations, analyses, wishlist, cart and TikTok connection, or delete your account entirely.'],
      ['Retailers', 'When you click “Buy from retailer” you leave GiftCompass. The retailer’s own privacy policy applies to your purchase.']]
      .map(([t, d]) => [h('h3', { style: { marginTop: '24px' } }, t), h('p', null, d)]))));
}
function pageTerms(app) {
  setTitle('Terms of Use');
  app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow' }, h('h1', null, 'Terms of use'), h('p', { class: 'muted' }, 'Last updated: December 2026'),
    ...[['The service', 'GiftCompass provides gift recommendations and links to products sold by third-party retailers. GiftCompass is not the seller of any product and does not process payments, deliveries or returns.'],
      ['Prices and availability', 'Prices, stock and delivery are set by each retailer and can change after we checked them. The retailer’s website is the final source.'],
      ['Your account', 'Keep your password safe. You are responsible for content you submit and must have permission to use any content about another person.'],
      ['Acceptable use', 'Do not misuse the service, attempt to access other accounts, or submit unlawful content.'],
      ['Changes', 'We may update these terms; continued use means you accept the updated terms.']]
      .map(([t, d]) => [h('h3', { style: { marginTop: '24px' } }, t), h('p', null, d)]))));
}

/* ================= auth pages ================= */
async function authSide() {
  const side = h('div', { class: 'auth-side' }, h('span', { class: 'eyebrow', style: { color: '#E9B9BF' } }, 'GiftCompass'), h('h2', null, 'Gifts that feel like them.'), h('p', null, 'Save the people you shop for, keep a wishlist, and buy from trusted retailers.'));
  const imgs = h('div', { class: 'imgs' }); side.append(imgs);
  products().then((ps) => { fill(imgs, ...['jarir-619064', 'sephora-P10064930', 'swarovski-030714455107', 'jarir-608919', 'nike-NKHM6803-005', 'bateel-palm'].map((id) => ps.find((p) => p.id === id)).filter(Boolean).map((p) => h('div', null, img(p))));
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
    try { const r = await api('/api/auth/register', { method: 'POST', body: { name: name.value, email: email.value, password: pw.value } }); S.user = r.user; S.wishlist.clear(); S.cartCount = 0; renderHeader(); toast(`Welcome to GiftCompass, ${r.user.name.split(' ')[0]}!`); navigate(q.get('next') ? nextUrl(q) : '/app/discover', true); }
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
    h('div', { class: 'dash-hero fade-in' }, h('div', null, h('h1', null, `Welcome, ${first}`), h('p', null, 'Who are we finding a gift for today?')),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('a', { class: 'btn btn-rose btn-lg', href: '/app/discover' }, 'Discover gifts'), h('a', { class: 'btn btn-ghost btn-lg', href: '/discover-gifts' }, 'Browse all'))),
    content)));
  try {
    const d = await api('/api/dashboard');
    S.wishlist = new Set(d.wishlist.map((w) => w.productId)); S.cartCount = d.cart.itemCount; renderHeader();
    fill(content, h('div', { class: 'dash-grid' },
      h('div', null,
        h('div', { class: 'panel' }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Your people'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/recipients' }, 'Manage')),
          d.recipients.length ? d.recipients.slice(0, 5).map((r) => recipientRow(r)) : h('p', { class: 'muted' }, 'Save the people you shop for when you complete the questionnaire, and come back any time for new ideas.')),
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Recent recommendations'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/history' }, 'See all')),
          d.searches.length ? d.searches.slice(0, 5).map((s) => searchRow(s)) : h('p', { class: 'muted' }, 'Your recommendations will appear here.'))),
      h('div', null,
        h('div', { class: 'panel' }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Wishlist'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/wishlist' }, `View (${d.wishlist.length})`)),
          d.wishlist.length ? d.wishlist.slice(0, 4).map((w) => miniRow(w.product)) : h('p', { class: 'muted' }, 'Tap ♡ on any gift to save it here.')),
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('div', { class: 'section-head', style: { marginBottom: '6px' } }, h('h3', null, 'Cart'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/cart' }, 'Open cart')),
          d.cart.itemCount ? [h('p', null, `${d.cart.itemCount} item${d.cart.itemCount === 1 ? '' : 's'} · `, h('strong', null, sar(d.cart.totalSAR))), h('p', { class: 'small muted' }, `From ${d.cart.retailers.map((r) => r.retailer).join(', ')}`)] : h('p', { class: 'muted' }, 'Your cart is empty.')),
        h('div', { class: 'panel', style: { marginTop: '22px' } }, h('h3', null, 'Account'), h('p', { class: 'muted small' }, S.user.email), h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, h('a', { class: 'btn btn-ghost btn-sm', href: '/app/account' }, 'Settings'), h('button', { class: 'btn btn-ghost btn-sm', onclick: logout }, 'Sign out'))))));
  } catch (e) { fill(content, h('div', { class: 'empty', style: { marginTop: '26px' } }, e.message)); }
}
const miniRow = (p) => h('div', { class: 'list-row' }, h('a', { class: 'thumb', href: `/gifts/${encodeURIComponent(p.id)}` }, img(p)), h('div', { class: 'grow' }, h('div', { class: 'title small' }, p.name), h('div', { class: 'small muted' }, `${sar(p.priceSAR)} · ${p.retailer}`)));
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

function pageChoose(app) {
  setTitle('Discover Gifts');
  const art = h('div', { class: 'method-art' }); const art2 = h('div', { class: 'method-art' });
  app.append(h('section', { class: 'section', style: { paddingTop: '44px' } }, h('div', { class: 'wrap' },
    h('div', { class: 'center', style: { marginBottom: '34px' } }, h('span', { class: 'eyebrow' }, 'Start here'), h('h1', { style: { fontSize: 'clamp(1.9rem,4vw,2.8rem)' } }, 'How would you like to discover the perfect gift?')),
    h('div', { class: 'method-grid' },
      h('article', { class: 'method a fade-in' }, art, h('div', { class: 'method-body' }, h('h2', { style: { fontSize: '1.6rem' } }, 'Personalized questionnaire'),
        h('p', { class: 'muted' }, "Tell us about the person, and we'll find gifts that match their personality, interests, and preferences."), h('a', { class: 'btn btn-primary btn-lg', href: '/app/questionnaire' }, 'Start Questionnaire'))),
      h('article', { class: 'method b fade-in' }, art2, h('div', { class: 'method-body' }, h('h2', { style: { fontSize: '1.6rem' } }, 'TikTok interest analyzer'),
        h('p', { class: 'muted' }, 'Let GiftCompass discover their interests from TikTok content they choose to share, then find gifts inspired by their personality.'), h('a', { class: 'btn btn-rose btn-lg', href: '/app/tiktok' }, 'Analyze Interests')))))));
  products().then((ps) => { const pick = (ids) => ids.map((id) => ps.find((p) => p.id === id)).filter(Boolean).map((p) => h('div', null, img(p)));
    fill(art, ...pick(['jarir-608919', 'faces-031418111443', 'jarir-517619'])); fill(art2, ...pick(['jarir-619064', 'sephora-P10064930', 'jarir-667896'])); }).catch(() => {});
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
    const back = h('button', { class: 'btn btn-ghost', onclick: () => { if (Q.step === 1) navigate('/app/discover'); else { Q.step--; draw(); } } }, Q.step === 1 ? 'Back' : '← Back');
    const next = h('button', { class: 'btn btn-primary btn-lg', onclick: async () => {
      const e = qError(Q, Q.step); if (e) { err.textContent = e; return; }
      if (Q.step < TOTAL) { Q.step++; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      for (let s = 1; s < TOTAL; s++) { const e2 = qError(Q, s); if (e2) { Q.step = s; draw(); err.textContent = e2; return; } }
      busy(next, true, 'Finding gifts');
      try { await runRecommendation(quizToProfile(Q), 'questionnaire'); } catch (ex) { err.textContent = ex.message; busy(next, false); }
    } }, Q.step === TOTAL ? 'Find Gifts' : 'Continue');
    fill(host, h('div', { class: 'stepper-head' }, h('span', null, `Step ${Q.step} of ${TOTAL}`), h('button', { class: 'btn-link', onclick: () => { Object.assign(Q, blankQ()); draw(); } }, 'Start over')),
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

/* ---------------- TikTok analyzer ---------------- */
let TT_STATUS = null;
// Result codes from /auth/tiktok/callback -> [message, success?]
const TT_MESSAGES = {
  connected: ['TikTok connected. The account’s own public videos will be included. Add reposted videos in the Reposted videos tab.', true],
  denied: ['TikTok sign-in was cancelled. Nothing was shared.', false],
  not_configured: ['Sign in with TikTok is not switched on for this site yet. Please use another option.', false],
  state_mismatch: ['That TikTok sign-in could not be verified. Please try again from this page.', false],
  state_unknown: ['That TikTok sign-in expired or was already used. Please try again.', false],
  state_expired: ['That TikTok sign-in expired. Please try again.', false],
  state_wrong_account: ['That TikTok sign-in was started from a different GiftCompass account.', false],
  scope_missing: ['TikTok did not grant access to the basic profile, so the account was not connected.', false],
  no_code: ['TikTok did not return an authorisation code. Please try again.', false],
  token_exchange_failed: ['TikTok sign-in could not be completed. Please try again later.', false],
  tiktok_error: ['TikTok sign-in could not be completed. Please try again later.', false]
};
function pageTikTok(app, q) {
  setTitle('TikTok Interest Analyzer');
  const T = Object.assign({ step: 1, tab: 'paste', captions: '', urls: '', reposts: '', exportJson: '', exportName: '', consent: false, useAccount: true, analysis: null, edit: null,
    gift: { recipientName: '', saveRecipient: true, relationship: null, occasion: null, ageGroup: null, gender: 'unspecified', minBudget: null, maxBudget: null, practical: null, price: null } }, ss.get('gc_tt', {}));
  const save = () => { const { exportJson, ...rest } = T; ss.set('gc_tt', { ...rest, exportJson: exportJson.length < 800000 ? exportJson : '' }); };
  const host = h('div', { class: 'wrap', style: { maxWidth: '900px' } }); app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, host));
  const ttResult = q.get('tiktok');
  if (ttResult) {
    const msg = TT_MESSAGES[ttResult] || TT_MESSAGES.tiktok_error;
    toast(msg[0], !msg[1]); T.tab = 'login'; T.step = 1; save();
    history.replaceState(null, '', '/app/tiktok');   // keep the status out of the address bar and history
  }
  api('/api/tiktok/status').then((s) => { TT_STATUS = s; if (T.step === 1 && T.tab === 'login') draw(); }).catch(() => {});
  const err = h('p', { class: 'error', role: 'alert' });
  const head = () => [h('div', { class: 'stepper-head' }, h('span', null, `Step ${T.step} of 3`), h('button', { class: 'btn-link', onclick: () => { Object.assign(T, { step: 1, captions: '', urls: '', reposts: '', exportJson: '', exportName: '', analysis: null, edit: null }); save(); draw(); } }, 'Start over')),
    h('div', { class: 'progress' }, h('div', { style: { width: `${(T.step / 3) * 100}%` } }))];
  function draw() {
    err.textContent = '';
    if (T.step === 1) return drawInput();
    if (T.step === 2) return drawReview();
    return drawGift();
  }
  function drawInput() {
    const tabBody = h('div');
    // Native append() prints null as the text "null"; drop empty slots like h() does.
    const addToTab = (...kids) => tabBody.append(...kids.filter((k) => k != null && k !== false));
    const tabs = [['paste', 'Paste captions'], ['links', 'Video links'], ['reposts', 'Reposted videos'], ['export', 'TikTok data file'], ['login', 'Sign in with TikTok']];
    const account = TT_STATUS && TT_STATUS.account;
    const bar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) => h('button', { class: 'tab', role: 'tab', 'aria-selected': String(T.tab === k), onclick: () => { T.tab = k; save(); draw(); } }, l)));
    if (T.tab === 'paste') {
      const ta = h('textarea', { class: 'input', style: { minHeight: '200px' }, id: 'captions', maxlength: 20000, placeholder: 'Paste captions, video descriptions, hashtags or their bio. One per line, for example:\nMorning V60 with Ethiopian beans ☕ #coffeetok\nGRWM for Eid 💄 my skincare routine\nNot into perfume, it gives me headaches' });
      ta.value = T.captions; ta.addEventListener('input', () => { T.captions = ta.value; save(); });
      addToTab(ta, h('p', { class: 'hint' }, 'You can include captions of videos they posted or reposted, if you can see them or they shared them with you. English and Arabic are supported.'));
    } else if (T.tab === 'links') {
      const ta = h('textarea', { class: 'input', id: 'urls', style: { minHeight: '120px' }, placeholder: 'https://www.tiktok.com/@creator/video/1234567890123456789\nOne public video link per line (up to 10)' });
      ta.value = T.urls; ta.addEventListener('input', () => { T.urls = ta.value; save(); });
      addToTab(ta, h('p', { class: 'hint' }, 'We read public videos through TikTok’s official embed service. If TikTok does not return a caption for a video, we will tell you so you can paste it instead. Profile links and usernames cannot be used: TikTok does not give apps access to an account’s activity or reposts from a username.'));
    } else if (T.tab === 'reposts') {
      const ta = h('textarea', { class: 'input', id: 'repostUrls', style: { minHeight: '120px' }, placeholder: 'https://www.tiktok.com/@creator/video/1234567890123456789\nOne reposted video link per line (up to 10)' });
      ta.value = T.reposts; ta.addEventListener('input', () => { T.reposts = ta.value; save(); });
      addToTab(h('p', null, 'The videos someone reposts often say more about their interests than the videos they post. Add links to videos they reposted and we will analyse them as reposts, together with their own videos.'),
        ta,
        h('p', { class: 'hint' }, 'To copy a link: open their TikTok profile, tap the Reposts tab, open a video, tap Share, then Copy link. Only public videos can be read.'),
        h('p', { class: 'tiny' }, 'Why links? TikTok does not share the list of an account’s reposts with apps like GiftCompass, not even with Sign in with TikTok. Each link is read through TikTok’s official embed service.'));
    } else if (T.tab === 'export') {
      const file = h('input', { type: 'file', accept: '.json,application/json', id: 'exportFile', class: 'input' });
      const info = h('p', { class: 'hint' }, T.exportName ? `Loaded: ${T.exportName}` : 'In the TikTok app: Profile › ☰ › Settings and privacy › Account › Download your data › choose JSON. The person can share the file with you.');
      file.addEventListener('change', () => { const f = file.files[0]; if (!f) return; if (f.size > 2500000) { info.textContent = 'This file is larger than 2.5 MB. Please share only user_data.json.'; return; }
        const rd = new FileReader(); rd.onload = () => { T.exportJson = String(rd.result); T.exportName = `${f.name} (${Math.round(f.size / 1024)} KB)`; info.textContent = `Loaded: ${T.exportName}`; save(); }; rd.readAsText(f); });
      addToTab(file, info, h('p', { class: 'tiny' }, 'We read post descriptions, captions, the bio and hashtag names. Messages, comments, login, device, location and search history are skipped.'));
    } else {
      const configured = TT_STATUS && TT_STATUS.loginKit.configured;
      const limits = h('p', { class: 'tiny' }, 'TikTok only shares the account’s display name, profile photo and the captions of its own public videos (and the bio, if the site has that permission). Likes, reposts, favourites, watch history, follows, private videos and messages are not shared with GiftCompass. Reposted videos can be added as links.');
      if (!TT_STATUS) addToTab(h('p', { class: 'hint' }, 'Checking TikTok connection…'));
      else if (account) {
        const disc = h('button', { class: 'btn btn-ghost btn-sm', id: 'ttDisconnect' }, 'Disconnect');
        disc.addEventListener('click', async () => {
          busy(disc, true, 'Disconnecting');
          try { await api('/api/tiktok/disconnect', { method: 'POST', body: {} }); TT_STATUS = { ...TT_STATUS, account: null }; toast('TikTok disconnected. GiftCompass no longer has access.'); draw(); }
          catch (ex) { toast(ex.message, true); busy(disc, false); }
        });
        const use = h('input', { type: 'checkbox', id: 'useAccount' }); use.checked = T.useAccount; use.addEventListener('change', () => { T.useAccount = use.checked; save(); });
        addToTab(
          h('div', { class: 'tt-account' },
            account.avatarUrl ? h('img', { class: 'tt-avatar', src: account.avatarUrl, alt: '', width: 48, height: 48, referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : h('span', { class: 'tt-avatar tt-avatar-empty', 'aria-hidden': 'true' }, '♪'),
            h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `Connected as ${account.displayName || 'your TikTok account'}`),
              h('div', { class: 'small muted' }, account.canReadVideos ? 'Public video captions will be read when you analyse.' : 'This account did not allow access to its public videos. Disconnect and connect again to grant it.')),
            disc),
          account.canReadVideos ? h('label', { class: 'check', for: 'useAccount', style: { marginTop: '14px' } }, use, h('span', null, 'Use this account’s public video captions in the analysis')) : null,
          h('ul', { class: 'small tt-coverage' },
            h('li', null, h('strong', null, 'Original videos: '), account.canReadVideos ? 'read automatically from TikTok (public videos this account posted).' : 'not available, because the account did not allow access to its videos.'),
            h('li', null, h('strong', null, 'Reposts: '), 'TikTok does not share reposts with apps. ', h('button', { class: 'btn-link', type: 'button', onclick: () => { T.tab = 'reposts'; save(); draw(); } }, 'Add reposted videos as links'), (T.reposts.trim() ? ` (${T.reposts.split(/\s+/).filter(Boolean).length} added)` : ''), '.')),
          limits);
      } else if (configured) {
        addToTab(h('p', null, 'The person who owns the TikTok account signs in and agrees to share their profile and the captions of their public videos. You can disconnect at any time, here or in TikTok’s settings.'),
          h('a', { class: 'tt-login', href: '/auth/tiktok/login', id: 'ttLogin' }, h('img', { src: '/brand/tiktok-continue-black.svg', alt: 'Continue with TikTok', width: 315, height: 44 })),
          limits);
      } else {
        addToTab(h('p', null, 'The person who owns the TikTok account signs in and agrees to share the captions of their public videos.'),
          h('button', { class: 'btn btn-primary', disabled: true }, 'Continue with TikTok'),
          h('p', { class: 'hint' }, 'Sign in with TikTok is not switched on for this site yet. Please use one of the other options for now.'));
      }
    }
    const consent = h('input', { type: 'checkbox', id: 'consent' }); consent.checked = T.consent; consent.addEventListener('change', () => { T.consent = consent.checked; save(); });
    const go = h('button', { class: 'btn btn-primary btn-lg', id: 'analyzeBtn' }, 'Analyze Interests');
    go.addEventListener('click', async () => {
      err.textContent = '';
      const acct = TT_STATUS && TT_STATUS.account;
      const body = { consent: T.consent, captions: T.captions, urls: T.urls.split(/\s+/).filter(Boolean), repostUrls: T.reposts.split(/\s+/).filter(Boolean), exportJson: T.exportJson, tiktokAccount: !!(acct && acct.canReadVideos && T.useAccount) };
      if (!body.captions.trim() && !body.urls.length && !body.repostUrls.length && !body.exportJson && !body.tiktokAccount) { err.textContent = 'Please add some captions, video or repost links, a TikTok data file, or connect a TikTok account first.'; return; }
      if (!T.consent) { err.textContent = 'Please confirm you have permission to use this content.'; return; }
      busy(go, true, 'Analyzing');
      try {
        const a = await api('/api/tiktok/analyze', { method: 'POST', body });
        T.analysis = { interests: a.interests, keywords: a.keywords, wishes: a.wishes, dislikes: a.dislikes, avoid: a.avoid, styles: a.styles, profile: a.profile, analysisId: a.analysisId, sources: a.sources, content: a.content, stats: a.stats };
        T.edit = { interests: a.interests.map((i) => ({ id: i.id, on: a.profile.interests.includes(i.id) })), wishes: a.profile.wishes, dislikes: [...a.profile.dislikes], avoid: [...a.profile.avoid] };
        T.step = 2; save(); draw(); window.scrollTo({ top: 0 });
      } catch (ex) {
        err.textContent = ex.message;
        if (ex.data && ex.data.sources) err.append(h('ul', { class: 'small' }, ex.data.sources.filter((s) => !s.ok).map((s) => h('li', null, s.url ? `${s.url}: ${s.error}` : s.error))));
        busy(go, false);
      }
    });
    fill(host, ...head(), h('div', { class: 'panel fade-in' },
      h('h1', { class: 'q-title' }, 'Discover their interests from TikTok'), h('p', { class: 'q-sub' }, 'GiftCompass analyses both the videos they post and the videos they repost, and finds the interests behind them.'),
      bar, tabBody,
      h('div', { class: 'consent' }, h('label', { class: 'check', for: 'consent' }, consent, h('span', null, h('strong', null, 'I have permission to use this content. '), 'It is public or the person shared it with me, and I will use it only to choose a gift for them.')),
        h('p', { class: 'tiny', style: { margin: '8px 0 0 28px' } }, 'The content is analysed and then discarded. Only the interests we find are saved to your account, and you can delete them at any time.')),
      err, h('div', { class: 'nav-row' }, h('a', { class: 'btn btn-ghost', href: '/app/discover' }, 'Back'), go)));
  }
  // What went into the analysis: original videos vs reposts, and anything TikTok could not provide.
  function contentSummary(A) {
    const c = A.content; if (!c) return null;
    const n = (k, one, many) => `${c[k]} ${c[k] === 1 ? one : many}`;
    const parts = [n('original', 'original video', 'original videos'), n('repost', 'reposted video', 'reposted videos')];
    if (c.link) parts.push(n('link', 'other video link', 'other video links'));
    const notes = (A.sources || []).filter((s) => s.error && (s.type === 'tiktok_account' || !s.ok)).map((s) => (s.url ? `${s.url}: ${s.error}` : s.error));
    if (!c.repost) notes.push('No reposts were included. Add reposted video links in the Reposted videos tab to include them.');
    if (c.duplicates) notes.push(`${c.duplicates} duplicate video${c.duplicates === 1 ? ' was' : 's were'} counted only once.`);
    return h('div', { class: 'tt-summary' }, h('p', null, h('strong', null, 'Analysed: '), parts.join(' · ')), notes.length ? h('ul', { class: 'small muted' }, notes.map((t) => h('li', null, t))) : null);
  }
  function drawReview() {
    const A = T.analysis; const E = T.edit;
    const list = h('div');
    const drawList = () => {
      fill(list, );
      if (!E.interests.length) list.append(h('div', { class: 'empty' }, 'We could not find clear interests in this content. Add some below, or go back and share more captions.'));
      for (const it of E.interests) {
        const det = A.interests.find((x) => x.id === it.id);
        const tg = h('button', { class: 'toggle', 'aria-pressed': String(it.on), 'aria-label': `Use ${INTEREST_LABEL[it.id] || it.id}`, onclick: () => { it.on = !it.on; save(); drawList(); } });
        list.append(h('div', { class: `interest-card${it.on ? '' : ' off'}` }, h('span', { style: { fontSize: '1.5rem' } }, (INTERESTS.find((x) => x[0] === it.id) || [])[2] || '•'),
          h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, INTEREST_LABEL[it.id] || cap(it.id)),
            det ? h('div', { class: 'evidence' }, `Found in: ${det.evidence.map((e) => e.replace(/^semantic: /, '')).join(' · ')}`) : h('div', { class: 'evidence' }, 'Added by you')),
          det ? h('div', { title: `${Math.round(det.confidence * 100)}% confidence` }, h('div', { class: 'conf-bar' }, h('i', { style: { width: `${Math.round(det.confidence * 100)}%` } })), h('div', { class: 'tiny' }, `${Math.round(det.confidence * 100)}% sure`)) : null, tg));
      }
    };
    drawList();
    const add = h('select', { class: 'input', style: { width: 'auto' } }, h('option', { value: '' }, '+ Add an interest'), ...INTERESTS.filter(([k]) => !E.interests.some((x) => x.id === k)).map(([k, l]) => h('option', { value: k }, l)));
    add.addEventListener('change', () => { if (!add.value) return; E.interests.push({ id: add.value, on: true }); save(); drawReview(); });
    const wish = h('input', { class: 'input', maxlength: 150, value: E.wishes || '', placeholder: 'e.g. a new camera lens' }); wish.addEventListener('input', () => { E.wishes = wish.value; save(); });
    const dis = h('input', { class: 'input', maxlength: 200, value: E.dislikes.join(', '), placeholder: 'e.g. perfume' }); dis.addEventListener('input', () => { E.dislikes = dis.value.split(',').map((x) => x.trim()).filter(Boolean); save(); });
    const next = h('button', { class: 'btn btn-primary btn-lg', onclick: () => { if (!E.interests.some((x) => x.on)) { err.textContent = 'Keep or add at least one interest.'; return; } T.step = 3; save(); draw(); window.scrollTo({ top: 0 }); } }, 'Looks good, continue');
    fill(host, ...head(), h('div', { class: 'panel fade-in' },
      h('h1', { class: 'q-title' }, 'Here’s what we found'), h('p', { class: 'q-sub' }, 'Switch off anything that is not right, or add interests we missed.'),
      contentSummary(A),
      list, h('div', { style: { marginTop: '14px' } }, add),
      A.keywords.length ? h('div', { class: 'q-block' }, h('span', { class: 'q-label' }, 'Topics mentioned'), h('div', null, A.keywords.slice(0, 12).map((k) => h('span', { class: 'tag' }, k.term)))) : null,
      h('div', { class: 'q-block' }, h('span', { class: 'q-label' }, 'Things they want'), wish, A.wishes.length ? null : h('p', { class: 'hint' }, 'Nothing specific found. You can type something.')),
      h('div', { class: 'q-block' }, h('span', { class: 'q-label' }, 'Things they dislike (we will never suggest these)'), dis),
      err, h('div', { class: 'nav-row' }, h('button', { class: 'btn btn-ghost', onclick: () => { T.step = 1; save(); draw(); } }, '← Back'), next)));
  }
  function drawGift() {
    const G = T.gift;
    const nm = h('input', { class: 'input', maxlength: 60, placeholder: 'e.g. Sara (optional)', value: G.recipientName }); nm.addEventListener('input', () => { G.recipientName = nm.value; save(); });
    const mn = h('input', { class: 'input', type: 'number', min: 0, placeholder: 'Min', value: G.minBudget ?? '' }); const mx = h('input', { class: 'input', type: 'number', min: 0, placeholder: 'Max', value: G.maxBudget ?? '' });
    const chips = chipRow(BUDGETS.map(([a, b, l]) => [`${a}-${b}`, l]), (v) => v === `${G.minBudget}-${G.maxBudget}`, (v) => { const [a, b] = v.split('-').map(Number); G.minBudget = a; G.maxBudget = b; mn.value = a; mx.value = b; save(); });
    const upd = () => { G.minBudget = mn.value === '' ? null : Number(mn.value); G.maxBudget = mx.value === '' ? null : Number(mx.value); save(); }; mn.addEventListener('input', upd); mx.addEventListener('input', upd);
    const saveCb = h('input', { type: 'checkbox' }); saveCb.checked = G.saveRecipient; saveCb.addEventListener('change', () => { G.saveRecipient = saveCb.checked; save(); });
    const go = h('button', { class: 'btn btn-primary btn-lg' }, 'Find Gifts');
    go.addEventListener('click', async () => {
      const qq = { relationship: G.relationship, occasion: G.occasion, minBudget: G.minBudget, maxBudget: G.maxBudget, interests: ['x'], otherInterest: '' };
      const e = qError(qq, 1) || qError(qq, 2) || qError(qq, 3); if (e) { err.textContent = e; return; }
      const E = T.edit; const A = T.analysis;
      const styles = [G.practical, G.price].filter((x) => x && x !== 'both');
      busy(go, true, 'Finding gifts');
      try {
        await runRecommendation({ relationship: G.relationship, occasion: G.occasion, ageGroup: G.ageGroup, gender: G.gender, minBudget: G.minBudget, maxBudget: G.maxBudget,
          interests: E.interests.filter((x) => x.on).map((x) => x.id).slice(0, 6), personalities: [], styles, giftTypes: [], wishes: (E.wishes || '').slice(0, 200), owned: '', avoid: E.avoid,
          dislikes: E.dislikes, freeText: A.profile.freeText, keywords: A.profile.keywords, analysisId: A.analysisId,
          recipientName: G.recipientName.trim(), saveRecipient: !!(G.saveRecipient && G.recipientName.trim()) }, 'tiktok');
      } catch (ex) { err.textContent = ex.message; busy(go, false); }
    });
    const B = (t, ...k) => h('div', { class: 'q-block' }, h('span', { class: 'q-label' }, t), ...k);
    fill(host, ...head(), h('div', { class: 'panel fade-in' },
      h('h1', { class: 'q-title' }, 'A few gift details'), h('p', { class: 'q-sub' }, 'So we can match the right products.'),
      B('Their name or nickname', nm),
      B('Your relationship', choiceGrid(RELS.map(([k, l, e]) => [k, l, null, e]), (v) => G.relationship === v, (v) => { G.relationship = v; save(); })),
      B('Occasion', chipRow(OCCASIONS.map(([k, l, e]) => [k, l, e]), (v) => G.occasion === v, (v) => { G.occasion = v; save(); })),
      B('Budget', chips, h('div', { class: 'price-inputs', style: { maxWidth: '320px', marginTop: '10px' } }, mn, mx)),
      B('Age range', chipRow(AGES, (v) => G.ageGroup === v, (v) => { G.ageGroup = v; save(); })),
      B('Gender (optional)', chipRow(GENDERS, (v) => G.gender === v, (v) => { G.gender = v; save(); })),
      B('Practical or sentimental?', chipRow([['practical', 'Practical'], ['sentimental', 'Sentimental'], ['both', 'Either']], (v) => G.practical === v, (v) => { G.practical = v; save(); })),
      B('Luxury or affordable?', chipRow([['luxurious', 'Luxury'], ['affordable', 'Affordable'], ['both', 'No preference']], (v) => G.price === v, (v) => { G.price = v; save(); })),
      h('label', { class: 'check', style: { marginTop: '18px' } }, saveCb, 'Save this person to My people'),
      err, h('div', { class: 'nav-row' }, h('button', { class: 'btn btn-ghost', onclick: () => { T.step = 2; save(); draw(); } }, '← Back'), go)));
  }
  draw();
}

/* ---------------- results ---------------- */
function pageResults(app) {
  setTitle('Your Gift Recommendations');
  const R = S.results;
  if (!R) { app.append(h('section', { class: 'section' }, h('div', { class: 'wrap narrow center' }, h('h1', null, 'No recommendations yet'), h('p', { class: 'muted' }, 'Start with the questionnaire or the TikTok analyzer.'), h('a', { class: 'btn btn-primary', href: '/app/discover' }, 'Find a gift')))); return; }
  const d = R.response; const p = d.profile;
  const items = d.results.map((r) => ({ ...r.product, _r: r }));
  const st = { category: new Set(), brand: new Set(), retailer: new Set(), min: null, max: null, sort: 'relevance' };
  const out = h('div');
  const sort = h('select', { class: 'input', style: { width: 'auto' }, 'aria-label': 'Sort results' }, h('option', { value: 'relevance' }, 'Best match'), h('option', { value: 'price_asc' }, 'Price: low to high'), h('option', { value: 'price_desc' }, 'Price: high to low'));
  const whyOf = (r) => { const pick = r.reasons.filter((x) => !/^SAR /.test(x) && !/Sentence-BERT|Shares the words/.test(x)); const sem = r.semantic && r.semantic.similarity >= 0.35 ? `Closely matches “${r.semantic.phrase}”` : null; return [pick[0], sem || pick[1]].filter(Boolean).join(' · ') || r.summary; };
  const filtersToggle = h('button', { class: 'btn btn-ghost btn-sm filters-toggle', onclick: () => $('#filters').classList.toggle('open') }, 'Filters');
  const draw = () => {
    const list = applyFilters(items, { ...st, sort: sort.value });
    const filtered = st.category.size || st.brand.size || st.retailer.size || st.min != null || st.max != null || sort.value !== 'relevance';
    const top = filtered ? list : list.filter((x) => x._r.group === 'top');
    const alt = filtered ? [] : list.filter((x) => x._r.group !== 'top');
    fill(out, h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, `${list.length} gift${list.length === 1 ? '' : 's'} picked for ${R.recipientName || label(RELS, p.relationship).toLowerCase()}`), h('div', { style: { display: 'flex', gap: '10px' } }, sort, filtersToggle)),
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
      h('div', null, h('span', { class: 'eyebrow' }, 'Your recommendations'), h('h1', { style: { fontSize: 'clamp(1.6rem,3.4vw,2.3rem)', margin: '0 0 8px' } }, `Gifts for ${R.recipientName || label(RELS, p.relationship).toLowerCase()}`),
        h('div', null, tags.map((t, i) => h('span', { class: `tag${i > 1 && i <= 1 + p.interests.length ? ' rose' : ''}` }, t)))),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('a', { class: 'btn btn-ghost', href: R.input.source === 'tiktok' ? '/app/tiktok' : '/app/questionnaire' }, 'Edit answers'), h('a', { class: 'btn btn-ghost', href: '/app/discover' }, 'New search'))),
    d.results.length ? h('div', { class: 'results-layout' }, panel, out) : h('div', { class: 'empty' }, 'We could not find gifts for these answers within your budget. Try a wider budget or fewer exclusions.', h('br'), h('a', { class: 'btn btn-primary', style: { marginTop: '14px' }, href: R.input.source === 'tiktok' ? '/app/tiktok' : '/app/questionnaire' }, 'Edit answers')),
    h('p', { class: 'notice', style: { marginTop: '30px' } }, d.notice))));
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
    fill(body, items.length ? grid(items.map((i) => i.product)) : h('div', { class: 'empty' }, h('p', null, 'Your wishlist is empty. Tap ♡ on any gift to save it.'), h('a', { class: 'btn btn-primary', href: '/app/discover' }, 'Find gifts')));
  } catch (e) { fill(body, h('div', { class: 'empty' }, e.message)); }
}
async function pageCart(app) {
  setTitle('Cart');
  const body = h('div', null, h('div', { class: 'skeleton', style: { height: '300px' } }));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap' }, h('div', { class: 'section-head' }, h('div', null, h('span', { class: 'eyebrow' }, 'Your selection'), h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.6rem)' } }, 'Cart'))), body)));
  const drawCart = (cart) => {
    S.cartCount = cart.itemCount; renderHeader();
    if (!cart.lines.length) { fill(body, h('div', { class: 'empty' }, h('p', null, 'Your cart is empty.'), h('a', { class: 'btn btn-primary', href: '/discover-gifts' }, 'Explore gifts'))); return; }
    const setQty = async (l, qty) => { try { const r = await api('/api/cart', { method: 'POST', body: { productId: l.productId, qty, set: true } }); drawCart(r.cart); } catch (e) { toast(e.message, true); } };
    fill(body, h('div', { class: 'cart-layout' },
      h('div', null, cart.retailers.map((g) => h('div', { class: 'panel retailer-group' },
        h('div', { class: 'section-head', style: { marginBottom: '4px' } }, h('h3', { style: { margin: 0 } }, `From ${g.retailer}`), h('strong', null, sar(g.subtotalSAR))),
        g.lines.map((l) => h('div', { class: 'list-row' }, h('a', { class: 'thumb', href: `/gifts/${encodeURIComponent(l.product.id)}` }, img(l.product)),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, l.product.name), h('div', { class: 'small muted' }, `${l.product.brand} · ${sar(l.product.priceSAR)} each`),
            h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginTop: '8px', flexWrap: 'wrap' } },
              h('div', { class: 'qty' }, h('button', { 'aria-label': 'Decrease quantity', onclick: () => setQty(l, l.qty - 1) }, '−'), h('span', null, l.qty), h('button', { 'aria-label': 'Increase quantity', onclick: () => setQty(l, Math.min(10, l.qty + 1)) }, '+')),
              h('button', { class: 'btn-link small', onclick: () => setQty(l, 0) }, 'Remove'))),
          h('div', { style: { textAlign: 'right' } }, h('div', { style: { fontWeight: 700, marginBottom: '8px' } }, sar(l.qty * l.product.priceSAR)),
            h('a', { class: 'btn btn-primary btn-sm', href: l.product.url, target: '_blank', rel: 'noopener noreferrer sponsored' }, `Buy from ${l.product.retailer} ↗`))))))),
      h('aside', { class: 'panel' }, h('h3', null, 'Summary'),
        h('div', { class: 'review' }, cart.retailers.map((g) => h('div', null, h('span', null, g.retailer), h('span', null, sar(g.subtotalSAR)))), h('div', null, h('strong', null, `Total (${cart.itemCount} item${cart.itemCount === 1 ? '' : 's'})`), h('strong', null, sar(cart.totalSAR)))),
        h('p', { class: 'small muted', style: { marginTop: '14px' } }, 'GiftCompass does not sell these products or take payment. Use “Buy from” on each item to complete your purchase on the retailer’s website, where delivery fees and the final price are shown.'),
        h('button', { class: 'btn btn-ghost btn-block', onclick: async () => { try { const r = await api('/api/cart', { method: 'DELETE' }); drawCart(r.cart); toast('Cart cleared'); } catch (e) { toast(e.message, true); } } }, 'Clear cart'))));
  };
  try { const { cart } = await api('/api/cart'); drawCart(cart); } catch (e) { fill(body, h('div', { class: 'empty' }, e.message)); }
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
function pageAccount(app) {
  setTitle('Account Settings');
  const msg = (el, t, ok) => { el.textContent = t; el.className = ok ? 'ok' : 'error'; };
  const nameIn = h('input', { class: 'input', value: S.user.name, maxlength: 60 }); const m1 = h('p');
  const saveName = h('button', { class: 'btn btn-primary' }, 'Save'); saveName.addEventListener('click', async () => { busy(saveName, true, 'Saving'); try { const r = await api('/api/account/profile', { method: 'POST', body: { name: nameIn.value } }); S.user = r.user; renderHeader(); msg(m1, 'Saved.', true); } catch (e) { msg(m1, e.message); } finally { busy(saveName, false); } });
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password' }); const nw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' }); const m2 = h('p');
  const savePw = h('button', { class: 'btn btn-primary' }, 'Change password'); savePw.addEventListener('click', async () => { busy(savePw, true, 'Saving'); try { await api('/api/account/password', { method: 'POST', body: { currentPassword: cur.value, newPassword: nw.value } }); cur.value = ''; nw.value = ''; msg(m2, 'Password changed. Other devices have been signed out.', true); } catch (e) { msg(m2, e.message); } finally { busy(savePw, false); } });
  const m3 = h('p');
  const delData = h('button', { class: 'btn btn-danger' }, 'Delete my recommendations, analyses, wishlist and cart');
  delData.addEventListener('click', () => confirmBox(delData, 'This removes all saved people, recommendations, analyses, wishlist items and cart items. It cannot be undone.', async () => { const r = await api('/api/my-data', { method: 'DELETE' }); S.wishlist.clear(); S.cartCount = 0; ss.del('gc_results'); renderHeader(); msg(m3, `Deleted ${Object.values(r.deleted).reduce((a, b) => a + b, 0)} items.`, true); }));
  const delAcc = h('button', { class: 'btn btn-danger' }, 'Delete my account');
  delAcc.addEventListener('click', () => confirmBox(delAcc, 'This permanently deletes your account and everything in it.', async () => { await api('/api/account', { method: 'DELETE' }); S.user = null; S.wishlist.clear(); S.cartCount = 0; ss.del('gc_results'); renderHeader(); toast('Your account has been deleted.'); navigate('/'); }));
  app.append(h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap', style: { maxWidth: '720px' } },
    h('span', { class: 'eyebrow' }, 'Account'), h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.6rem)' } }, 'Account settings'),
    h('div', { class: 'panel' }, h('h3', null, 'Profile'), h('p', { class: 'muted small' }, `Signed in as ${S.user.email}`), h('div', { class: 'field' }, h('label', null, 'Name'), nameIn), saveName, m1),
    h('div', { class: 'panel', style: { marginTop: '20px' } }, h('h3', null, 'Password'), h('div', { class: 'field' }, h('label', null, 'Current password'), cur), h('div', { class: 'field' }, h('label', null, 'New password'), nw, h('span', { class: 'hint' }, 'At least 8 characters, with a letter and a number.')), savePw, m2),
    h('div', { class: 'panel', style: { marginTop: '20px' } }, h('h3', null, 'Your data'), h('p', { class: 'muted small' }, 'GiftCompass never stores the TikTok content you analyse, only the interests found. You can delete everything here.'),
      h('div', { style: { display: 'grid', gap: '10px', justifyItems: 'start' } }, delData, delAcc), m3),
    h('div', { style: { marginTop: '20px' } }, h('button', { class: 'btn btn-ghost', onclick: logout }, 'Sign out')))));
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
(async function boot() {
  $('#year').textContent = new Date().getFullYear();
  try { const me = await api('/api/auth/me'); S.user = me.user; } catch { S.user = null; }
  renderHeader();
  if (S.user) refreshUserData();
  render();
})();
