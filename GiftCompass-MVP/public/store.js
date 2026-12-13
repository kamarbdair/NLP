'use strict';
/* GiftCompass storefront: shop, product, cart, checkout, payment return, orders, membership, account, TikTok consent and
   the admin dashboard. Uses the helpers from app.js (h, fill, api, S, toast, navigate, productCard, …) and i18n.js (t, tf).
   Every number shown here comes from the server; nothing is hard-coded. */

/* ---------------- small shared helpers ---------------- */
const sec = (...kids) => h('section', { class: 'section', style: { paddingTop: '36px' } }, h('div', { class: 'wrap' }, ...kids));
const head = (eyebrow, title, sub) => h('div', { class: 'page-head' }, eyebrow ? h('span', { class: 'eyebrow' }, eyebrow) : null, h('h1', { class: 'h1s' }, title), sub ? h('p', { class: 'muted' }, sub) : null);
const fmtDate = (iso, time) => { if (!iso) return '—'; const d = new Date(iso); return d.toLocaleString(isAr() ? 'ar-SA-u-nu-latn' : 'en-GB', time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }); };
const field = (lbl, input, hint) => h('div', { class: 'field' }, h('label', null, lbl), input, hint ? h('span', { class: 'hint' }, hint) : null);
const inp = (attrs = {}) => h('input', { class: 'input', ...attrs });
const sel = (options, value, attrs = {}) => { const s = h('select', { class: 'input', ...attrs }, options.map(([v, l]) => h('option', { value: v }, l))); if (value != null) s.value = String(value); return s; };
const msgEl = () => h('p', { class: 'form-msg', role: 'status' });
const setMsg = (el, text, ok) => { el.textContent = t(text); el.className = `form-msg ${ok ? 'ok' : 'error'}`; };
const loading = () => h('div', { class: 'skeleton', style: { height: '260px', marginTop: '20px' } });
const errorBox = (e) => h('div', { class: 'empty' }, e.message || String(e));
const deptName = (d) => (isAr() ? d.ar : d.en);
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
function statusPill(status, label) { return h('span', { class: `status-pill st-${status}` }, label || status); }
function orderRow(o) {
  return h('a', { class: 'list-row order-row', href: `/app/orders/${encodeURIComponent(o.number)}` },
    h('div', { class: 'grow' }, h('div', { class: 'title small mono' }, o.number), h('div', { class: 'tiny' }, fmtDate(o.createdAt), ' · ', tf('{n} items', { n: o.items.reduce((s, i) => s + i.qty, 0) }))),
    h('div', { class: 'end' }, h('strong', null, sar(o.totalSAR)), statusPill(o.status, o.statusLabel)));
}

/* ================= public store pages ================= */
async function pageHome(app) {
  setTitle('');
  const featured = h('div', null, skeletonGrid(4)); const best = h('div', null, skeletonGrid(4)); const cats = h('div', { class: 'cat-grid' });
  const wrapBox = h('div', { class: 'wrap-cards' }); const tierBox = h('div', { class: 'tier-cards' }); const shipNote = h('p', { class: 'muted' });
  app.append(
    h('section', { class: 'hero hero-shop' }, h('div', { class: 'wrap hero-grid' },
      h('div', { class: 'fade-in' }, h('span', { class: 'eyebrow' }, 'Personalised gifts, wrapped and delivered'),
        h('h1', null, t('Find the Perfect Gift. '), h('em', null, t('We Wrap It and Deliver It.'))),
        h('p', { class: 'lead' }, 'Tell our AI Gift Finder about the person, or browse the store. Buy directly from GiftCompass: we pick from our own stock, gift-wrap with care and deliver across Saudi Arabia.'),
        h('div', { class: 'hero-cta' }, h('a', { class: 'btn btn-rose btn-lg', href: '/gift-finder' }, 'Find the Perfect Gift'), h('a', { class: 'btn btn-ghost btn-lg', href: '/shop' }, 'Browse the Shop')),
        h('div', { class: 'trust-row' }, h('span', null, '✓ Sold and shipped by GiftCompass'), h('span', null, '✓ Prices in SAR incl. VAT'), h('span', null, '✓ Gift wrapping & personal message'))),
      h('div', { class: 'hero-art', 'aria-hidden': 'true' }, h('div', { class: 'gift-stack' }, h('span', null, '🎁'), h('span', null, '💝'), h('span', null, '🎀'))))),
    h('section', { class: 'section' }, h('div', { class: 'wrap ai-intro' },
      h('div', null, h('span', { class: 'eyebrow' }, 'Meet the AI Gift Finder'), h('h2', null, 'Describe them in your own words'),
        h('p', { class: 'muted' }, 'Our language engine understands likes and dislikes — “she loves skincare but doesn’t like perfume” — then ranks gifts from our own inventory and tells you why each one fits.'),
        h('div', { class: 'hero-cta' }, h('a', { class: 'btn btn-primary', href: '/app/questionnaire' }, 'Start the questionnaire'), h('a', { class: 'btn btn-ghost', href: '/app/gift-finder/tiktok' }, 'Ask them via TikTok (with consent)'))),
      h('div', { class: 'ai-demo panel' }, h('p', { class: 'mono small' }, '“She loves skincare and books, but not perfume. Budget 300.”'),
        h('div', { class: 'chips' }, h('span', { class: 'chip on' }, '+ Beauty & skincare'), h('span', { class: 'chip on' }, '+ Books'), h('span', { class: 'chip off' }, '− Fragrances'), h('span', { class: 'chip' }, '≤ SAR 300'))))),
    h('section', { class: 'section alt' }, h('div', { class: 'wrap' }, h('div', { class: 'section-head' }, h('h2', null, 'Featured gifts'), h('a', { class: 'btn btn-ghost btn-sm', href: '/shop' }, 'View all')), featured)),
    h('section', { class: 'section' }, h('div', { class: 'wrap' }, h('div', { class: 'section-head' }, h('h2', null, 'Popular gift categories'), h('a', { class: 'btn btn-ghost btn-sm', href: '/categories' }, 'View all')), cats)),
    h('section', { class: 'section alt' }, h('div', { class: 'wrap' }, h('div', { class: 'section-head' }, h('h2', null, 'Best sellers')), best)),
    h('section', { class: 'section' }, h('div', { class: 'wrap' }, h('h2', { class: 'center' }, 'How GiftCompass works'), h('div', { class: 'steps' },
      stepCard('1', t('Discover'), t('Use the AI Gift Finder or browse by category. Every gift is a real product we stock.')),
      stepCard('2', t('Buy from us'), t('Pay GiftCompass securely with mada, Visa, Mastercard or Apple Pay. No third-party sellers.')),
      stepCard('3', t('We wrap & deliver'), t('We prepare your order in our warehouse, gift-wrap it if you like, add your message and ship it.'))))),
    h('section', { class: 'section alt' }, h('div', { class: 'wrap two-col' },
      h('div', null, h('h2', null, 'Gift wrapping & delivery'), h('h3', null, 'Wrapping options'), wrapBox),
      h('div', null, h('h3', { style: { marginTop: '62px' } }, 'Delivery'), shipNote, h('a', { class: 'btn btn-ghost btn-sm', href: '/delivery' }, 'Delivery, wrapping and returns')))),
    h('section', { class: 'section' }, h('div', { class: 'wrap' }, h('div', { class: 'section-head' }, h('div', null, h('h2', null, 'Membership benefits'), h('p', { class: 'muted' }, 'Every customer is a member. Spend more, unlock more.')), h('a', { class: 'btn btn-ghost btn-sm', href: '/membership' }, 'Membership')), tierBox)));
  try {
    const [cfg, feat, pop] = await Promise.all([storeConfig(), api('/api/products?sort=featured&per=8'), api('/api/products?sort=popularity&per=8&availability=in_stock')]);
    fill(featured, feat.products.length ? grid(feat.products) : h('p', { class: 'muted' }, 'No gifts match these filters.'));
    const sold = pop.products.filter((p) => p.popularity > 0);
    fill(best, sold.length ? grid(sold.slice(0, 4)) : h('p', { class: 'muted' }, 'No best sellers yet — the first orders will appear here.'));
    fill(cats, ...feat.facets.departments.filter((d) => d.count).map((d) => h('a', { class: 'cat-tile', href: `/shop/${d.id}` }, h('span', { class: 'cat-emoji' }, d.emoji), h('strong', null, deptName(d)), h('span', { class: 'tiny' }, tf('{n} gifts', { n: d.count })))));
    fill(wrapBox, ...cfg.wraps.map((w) => h('div', { class: 'wrap-card' }, h('strong', null, isAr() && w.nameAr ? w.nameAr : w.name), h('span', { class: 'muted small' }, w.description || ''), h('span', { class: 'price' }, w.priceSAR ? sar(w.priceSAR) : t('Free')))));
    fill(shipNote, ...cfg.zones.map((z) => h('span', { class: 'ship-line' }, h('strong', null, z.name), ': ', sar(z.feeSAR), z.freeThresholdSAR != null ? ` · ${t('Free delivery over')} ${sar(z.freeThresholdSAR)}` : '', z.etaDays ? ` · ${z.etaDays} ${t('days')}` : '')));
    fill(tierBox, ...cfg.tiers.map((tr) => tierCard(tr)));
  } catch (e) { fill(featured, errorBox(e)); }
}
function tierCard(tr, current) {
  return h('div', { class: `tier-card${current ? ' current' : ''}`, style: { '--tier': tr.color || '#E9C6CF' } }, h('strong', { class: 'tier-name' }, isAr() && tr.nameAr ? tr.nameAr : t(tr.name)),
    h('span', { class: 'tiny' }, tr.thresholdSAR ? `${t('Spend')} ${sar(tr.thresholdSAR)} ${tr.windowMonths ? tf('within {n} months', { n: tr.windowMonths }) : ''}` : t('From your first order')),
    h('ul', null, tr.discountPct ? h('li', null, `${tr.discountPct}% ${t('discount')}`) : null, tr.freeShipping ? h('li', null, tr.freeShippingMinSAR ? `${t('Free shipping')} ≥ ${sar(tr.freeShippingMinSAR)}` : t('Free shipping')) : null, ...(tr.benefits || []).map((b) => h('li', null, b))));
}

async function pageShop(app, q, m) {
  const dept = m && m[1] ? m[1] : null;
  const cfg = await storeConfig().catch(() => null);
  const d = cfg && dept ? cfg.departments.find((x) => x.id === dept) : null;
  if (dept && cfg && !d) return pageNotFound(app);
  setTitle(d ? deptName(d) : 'Shop');
  const st = { q: q.get('q') || '', sort: q.get('sort') || '', min: q.get('min') || '', max: q.get('max') || '', brand: q.get('brand') || '', availability: q.get('availability') || '', sale: q.get('sale') || '', page: Number(q.get('page')) || 1 };
  const out = h('div'); const side = h('aside', { class: 'filters' });
  app.append(sec(head(d ? d.emoji : 'Shop', d ? deptName(d) : t('All gifts'), d ? null : 'Every product below is sold, wrapped and delivered by GiftCompass.'), h('div', { class: 'shop-layout' }, side, out)));
  const sync = () => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(st)) if (v && !(k === 'page' && v === 1)) p.set(k, v); history.replaceState({}, '', `${location.pathname}${p.toString() ? `?${p}` : ''}`); };
  const load = async () => {
    sync(); fill(out, skeletonGrid(8));
    const p = new URLSearchParams({ per: 24, page: st.page }); if (dept) p.set('department', dept);
    for (const k of ['q', 'sort', 'min', 'max', 'brand', 'availability', 'sale']) if (st[k]) p.set(k, st[k]);
    try {
      const r = await api(`/api/products?${p}`);
      drawSide(r.facets);
      const pages = Math.ceil(r.total / r.per);
      const sort = sel([['', 'Featured'], ['relevance', 'Best match'], ['popularity', 'Most popular'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']], st.sort, { 'aria-label': 'Sort' });
      sort.addEventListener('change', () => { st.sort = sort.value; st.page = 1; load(); });
      fill(out, h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, tf('{n} gifts', { n: r.total })), sort),
        r.products.length ? grid(r.products) : h('div', { class: 'empty' }, h('p', null, 'No gifts match these filters.'), h('a', { class: 'btn btn-primary btn-sm', href: '/gift-finder' }, 'AI Gift Finder')),
        pages > 1 ? h('div', { class: 'pager' }, h('button', { class: 'btn btn-ghost btn-sm', disabled: st.page <= 1, onclick: () => { st.page--; load(); window.scrollTo({ top: 0 }); } }, '‹'),
          h('span', null, `${st.page} / ${pages}`), h('button', { class: 'btn btn-ghost btn-sm', disabled: st.page >= pages, onclick: () => { st.page++; load(); window.scrollTo({ top: 0 }); } }, '›')) : null);
    } catch (e) { fill(out, errorBox(e)); }
  };
  const drawSide = (f) => {
    const search = inp({ type: 'search', placeholder: 'Search gifts and brands', value: st.q, 'aria-label': 'Search gifts and brands' });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { st.q = search.value.trim(); st.page = 1; if (st.q && !st.sort) st.sort = 'relevance'; load(); } });
    const mn = inp({ type: 'number', min: 0, placeholder: 'Min', value: st.min }); const mx = inp({ type: 'number', min: 0, placeholder: 'Max', value: st.max });
    const upd = () => { st.min = mn.value; st.max = mx.value; st.page = 1; load(); }; mn.addEventListener('change', upd); mx.addEventListener('change', upd);
    const brand = sel([['', t('All brands')], ...f.brand.map((b) => [b, b])], st.brand, { 'aria-label': 'Brand' }); brand.addEventListener('change', () => { st.brand = brand.value; st.page = 1; load(); });
    const inStock = h('input', { type: 'checkbox' }); inStock.checked = st.availability === 'in_stock'; inStock.addEventListener('change', () => { st.availability = inStock.checked ? 'in_stock' : ''; st.page = 1; load(); });
    const sale = h('input', { type: 'checkbox' }); sale.checked = st.sale === '1'; sale.addEventListener('change', () => { st.sale = sale.checked ? '1' : ''; st.page = 1; load(); });
    const tog = h('button', { class: 'btn btn-ghost btn-sm filters-toggle', 'aria-expanded': String(side.classList.contains('open')) }, 'Filters');
    tog.addEventListener('click', () => { side.classList.toggle('open'); tog.setAttribute('aria-expanded', String(side.classList.contains('open'))); });
    fill(side, search, tog, h('div', { class: 'filter-more' }, h('h4', null, 'Categories'), h('div', { class: 'dept-list' }, h('a', { href: '/shop', class: !dept ? 'on' : null }, t('All gifts')),
      ...f.departments.filter((x) => x.count).map((x) => h('a', { href: `/shop/${x.id}`, class: x.id === dept ? 'on' : null }, `${x.emoji} ${deptName(x)}`, h('span', { class: 'tiny' }, ` ${x.count}`)))),
    h('h4', null, 'Price (SAR)'), h('div', { class: 'price-inputs' }, mn, mx), h('h4', null, 'Brand'), brand,
    h('label', { class: 'check small' }, inStock, 'In stock only'), h('label', { class: 'check small' }, sale, 'On sale'),
    h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { Object.assign(st, { q: '', min: '', max: '', brand: '', availability: '', sale: '', page: 1 }); load(); } }, 'Clear filters')));
  };
  load();
}

async function pageCategories(app) {
  setTitle('Categories');
  const box = h('div', { class: 'cat-grid big' }, loading());
  app.append(sec(head('Shop', t('Shop by category')), box));
  try { const r = await api('/api/products?per=1'); fill(box, ...r.facets.departments.map((d) => h('a', { class: 'cat-tile', href: `/shop/${d.id}` }, h('span', { class: 'cat-emoji' }, d.emoji), h('strong', null, deptName(d)), h('span', { class: 'tiny' }, tf('{n} gifts', { n: d.count }))))); }
  catch (e) { fill(box, errorBox(e)); }
}

async function pageProduct(app, q, m) {
  const id = decodeURIComponent(m[1]);
  const box = h('div', null, loading()); app.append(sec(box));
  let r; try { r = await api(`/api/products/${encodeURIComponent(id)}`); } catch (e) { fill(box, h('div', { class: 'center' }, h('h1', null, 'Gift not found'), h('a', { class: 'btn btn-primary', href: '/shop' }, 'Continue shopping'))); setTitle('Gift not found'); return; }
  const p = r.product; setTitle(p.name);
  const out = p.stockStatus === 'out_of_stock';
  const qty = sel(Array.from({ length: Math.max(1, Math.min(10, p.available || 1)) }, (_, i) => [i + 1, String(i + 1)]), 1, { 'aria-label': 'Quantity', disabled: out });
  const add = h('button', { class: 'btn btn-rose btn-lg', disabled: out }, out ? 'Out of stock' : 'Add to cart');
  add.addEventListener('click', () => addToCart(p, add, Number(qty.value)));
  const heart = h('button', { class: 'btn btn-ghost btn-lg', 'aria-pressed': String(S.wishlist.has(p.id)) }, S.wishlist.has(p.id) ? '♥' : '♡'); heart.addEventListener('click', () => toggleWish(p, heart));
  const gallery = h('div', { class: 'pd-gallery' }, h('div', { class: 'pd-main' }, img(p)), p.images && p.images.length > 1 ? h('div', { class: 'pd-thumbs' }, p.images.slice(0, 6).map((u) => h('img', { src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }))) : null);
  const specs = Object.entries(p.specs || {});
  fill(box, h('nav', { class: 'crumbs small' }, h('a', { href: '/shop' }, 'Shop'), ' / ', h('a', { href: `/shop/${p.department}` }, p.category)),
    h('div', { class: 'pd-grid' }, gallery,
      h('div', { class: 'pd-info' }, p.brand ? h('span', { class: 'pbrand' }, p.brand) : null, h('h1', { class: 'pd-title' }, isAr() && p.nameAr ? p.nameAr : p.name),
        h('div', { class: 'pd-price' }, priceTag(p, 'big-price'), p.onSale && p.saleEnds ? h('span', { class: 'tiny' }, `${t('Sale ends')} ${fmtDate(p.saleEnds)}`) : null), h('p', { class: 'tiny' }, 'Price includes VAT'),
        stockTag(p), h('p', { class: 'pd-desc' }, isAr() && p.descriptionAr ? p.descriptionAr : p.description || ''),
        h('div', { class: 'pd-buy' }, h('label', { class: 'small' }, t('Quantity'), ' ', qty), add, heart),
        h('ul', { class: 'pd-points' }, h('li', null, 'Sold and delivered by GiftCompass'), h('li', null, 'Gift wrapping available at checkout'), h('li', null, 'Delivered across Saudi Arabia')),
        specs.length ? h('div', { class: 'panel' }, h('h3', null, 'Specifications'), h('dl', { class: 'specs' }, specs.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]))) : null,
        h('dl', { class: 'specs small' }, h('dt', null, 'Brand'), h('dd', null, p.brand || '—'), h('dt', null, 'Category'), h('dd', null, p.category), h('dt', null, 'Sold by'), h('dd', null, 'GiftCompass')))),
    r.related.length ? h('div', { style: { marginTop: '50px' } }, h('h2', null, 'You may also like'), grid(r.related)) : null);
}

function pageGiftFinder(app) {
  setTitle('AI Gift Finder');
  app.append(sec(head('AI Gift Finder', t('Find the Perfect Gift'), 'Two ways to find something they will love — both recommend only products we stock and deliver ourselves.'),
    h('div', { class: 'choose-grid' },
      h('div', { class: 'choose-card' }, h('span', { class: 'cat-emoji' }, '📝'), h('h3', null, 'Answer a few questions'),
        h('p', { class: 'muted' }, 'Age, relationship, occasion, interests, personality, budget and anything to avoid. Write in your own words in English or Arabic — our language model understands negation, like “no perfume”.'),
        h('a', { class: 'btn btn-primary', href: S.user ? '/app/questionnaire' : '/sign-in?next=/app/questionnaire' }, 'Start the questionnaire')),
      h('div', { class: 'choose-card' }, h('span', { class: 'cat-emoji' }, '🎵'), h('h3', null, 'Ask them via TikTok — with their consent'),
        h('p', { class: 'muted' }, 'We send the person a request (anonymously if you like). Only if they agree do they share their interests, and they review them before anything reaches you. You see gift ideas — never their TikTok data.'),
        h('a', { class: 'btn btn-ghost', href: S.user ? '/app/gift-finder/tiktok' : '/sign-in?next=/app/gift-finder/tiktok' }, 'Send a consent request'))),
    h('p', { class: 'notice small', style: { marginTop: '26px' } }, 'TikTok consent is optional and never needed to buy. TikTok’s official tools for apps do not include reposts; with permission we can read a person’s own public videos, or they can share interests themselves.')));
}

async function pageMembershipInfo(app) {
  setTitle('Membership');
  const tiers = h('div', { class: 'tier-cards' }, loading());
  app.append(sec(head('Membership', t('Membership benefits'), 'Every customer is a member. Spend more, unlock more.'), tiers,
    h('div', { class: 'panel', style: { marginTop: '26px' } }, h('h3', null, 'How membership works'), h('ul', { class: 'muted' },
      h('li', null, 'Your membership ID is created when you open an account. Your digital card is in My Account.'),
      h('li', null, 'Tiers are based on completed purchases: paid orders that were delivered, minus any refunds.'),
      h('li', null, 'Member discounts are applied automatically at checkout. Only the better of a member discount or a promo code applies — they do not stack.'),
      h('li', null, 'Cancelled and refunded orders do not count.')),
    S.user ? h('a', { class: 'btn btn-primary', href: '/app/membership' }, 'Your membership') : h('a', { class: 'btn btn-primary', href: '/register' }, 'Join free'))));
  try { const cfg = await storeConfig(); fill(tiers, ...cfg.tiers.map((tr) => tierCard(tr))); } catch (e) { fill(tiers, errorBox(e)); }
}

function pageHow(app) {
  setTitle('How It Works');
  app.append(sec(head('How it works', t('How GiftCompass works')), h('div', { class: 'steps' },
    stepCard('1', t('Discover'), t('Use the AI Gift Finder or browse by category. Every gift is a real product we stock.')),
    stepCard('2', t('Buy from us'), t('Pay GiftCompass securely with mada, Visa, Mastercard or Apple Pay. No third-party sellers.')),
    stepCard('3', t('We wrap & deliver'), t('We prepare your order in our warehouse, gift-wrap it if you like, add your message and ship it.'))),
  h('div', { class: 'faq-list', style: { marginTop: '40px' } },
    faq(t('Who sells the products?'), t('GiftCompass. We buy from brands and authorised suppliers, keep the stock in our warehouse, and sell and ship it ourselves. Brand names identify the manufacturer.')),
    faq(t('How does the AI Gift Finder work?'), t('A natural-language pipeline reads your answers (including what to avoid), matches them against our catalogue using keyword and sentence-meaning models, and explains each match.')),
    faq(t('What happens with TikTok?'), t('Nothing, unless the recipient agrees. They can decline without an account, review what we found and withdraw at any time. You never see their TikTok data.')),
    faq(t('Can I pay on delivery?'), t('Not at the moment. Orders are paid online before we ship them.')))));
}
function pageAbout(app) {
  setTitle('About Us');
  app.append(sec(head('About Us', t('Gifts chosen with care, sold and delivered by us')),
    h('div', { class: 'prose' }, h('p', null, 'GiftCompass is an online gift shop for Saudi Arabia. We combine a thoughtful catalogue with an AI Gift Finder that listens to how you describe someone.'),
      h('p', null, 'We buy our products from brands and their authorised suppliers, keep them in our own stock, and pack every order ourselves — with gift wrapping and a handwritten-style message card if you want one.'),
      h('p', null, 'We take privacy seriously: the TikTok gift feature only works with the recipient’s explicit permission, and buyers only ever see gift ideas.')),
    h('a', { class: 'btn btn-primary', href: '/shop' }, 'Browse the Shop')));
}
async function pageDelivery(app) {
  setTitle('Delivery, wrapping and returns');
  const box = h('div', null, loading());
  app.append(sec(head('Help', t('Delivery, wrapping and returns')), box));
  try {
    const c = await storeConfig();
    fill(box, h('div', { class: 'panel' }, h('h3', null, 'Delivery'), h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', null, 'Area'), h('th', null, 'Fee'), h('th', null, 'Free delivery over'), h('th', null, 'Estimated time'))),
      h('tbody', null, c.zones.map((z) => h('tr', null, h('td', null, z.name, z.cities.length ? h('div', { class: 'tiny' }, z.cities.join(', ')) : null), h('td', null, sar(z.feeSAR)), h('td', null, z.freeThresholdSAR != null ? sar(z.freeThresholdSAR) : '—'), h('td', null, z.etaDays ? `${z.etaDays} ${t('days')}` : '—')))))),
    h('div', { class: 'panel', style: { marginTop: '20px' } }, h('h3', null, 'Gift wrapping'), h('div', { class: 'wrap-cards' }, c.wraps.map((w) => h('div', { class: 'wrap-card' }, h('strong', null, w.name), h('span', { class: 'muted small' }, w.description || ''), h('span', { class: 'price' }, sar(w.priceSAR)))))),
    h('div', { class: 'panel', style: { marginTop: '20px' } }, h('h3', null, 'Returns and refunds'), h('p', { class: 'muted' }, 'Unopened items can be returned within 7 days of delivery in line with Saudi e-commerce rules; personalised and opened beauty or fragrance items cannot be returned for hygiene reasons unless faulty. Contact us with your order number and we will arrange it. Refunds go back to the original payment method.'),
      c.seller.email || c.seller.phone ? h('p', null, t('Contact'), ': ', c.seller.email || '', c.seller.phone ? ` · ${c.seller.phone}` : '') : null));
  } catch (e) { fill(box, errorBox(e)); }
}
async function pageVerifyEmail(app, q) {
  setTitle('Confirm your email');
  const box = h('div', { class: 'narrow center' }, h('p', null, 'Checking…')); app.append(sec(box));
  try { await api('/api/account/verify-email', { method: 'POST', body: { token: q.get('token') || '' } }); fill(box, h('h1', null, 'Email confirmed'), h('p', { class: 'muted' }, 'Thank you. Gift requests sent to this email address will now reach your account.'), h('a', { class: 'btn btn-primary', href: '/app' }, 'Dashboard')); }
  catch (e) { fill(box, h('h1', null, 'Link not valid'), h('p', { class: 'muted' }, e.message)); }
}

/* ================= cart & checkout ================= */
function summaryBox(qt, opts = {}) {
  const row = (l, v, cls) => h('div', { class: `sum-row ${cls || ''}` }, h('span', null, l), h('span', null, v));
  return h('div', { class: 'panel summary' }, h('h3', null, 'Summary'),
    row(t('Subtotal'), sar(qt.merchandiseSAR)),
    qt.saleSavingsSAR ? row(t('Sale savings'), `− ${sar(qt.saleSavingsSAR)}`, 'muted small') : null,
    qt.discountSAR ? row(qt.discountLabel || t('Discount'), `− ${sar(qt.discountSAR)}`, 'ok') : null,
    qt.promo && qt.promo.note ? h('p', { class: 'tiny' }, qt.promo.note) : null,
    qt.wrap ? row(`${t('Gift wrapping')} (${qt.wrap.name})`, sar(qt.wrapFeeSAR)) : null,
    row(t('Shipping'), qt.shippingSAR == null ? (qt.shippingEstimate ? `${t('From')} ${sar(qt.shippingEstimate.fromSAR)}` : t('Calculated at checkout')) : qt.shippingSAR === 0 ? t('Free') : sar(qt.shippingSAR)),
    qt.shippingNote ? h('p', { class: 'tiny ok' }, qt.shippingNote) : null,
    h('hr'), row(t('Total'), sar(qt.totalSAR), 'total'),
    row(qt.pricesIncludeVat ? `${t('VAT included')} (${Math.round(qt.vatRate * 100)}%)` : `VAT ${Math.round(qt.vatRate * 100)}%`, sar(qt.vatSAR), 'muted small'),
    qt.membership ? h('p', { class: 'tiny' }, `${t('Member')}: ${t(qt.membership.name)}`) : null, opts.footer || null);
}
async function pageCart(app) {
  setTitle('Cart');
  const box = h('div', null, loading()); app.append(sec(head(null, t('Cart')), box));
  const draw = (cart) => {
    S.cartCount = cart.itemCount; renderHeader();
    if (!cart.lines.length) { fill(box, h('div', { class: 'empty' }, h('p', null, 'Your cart is empty.'), h('a', { class: 'btn btn-primary', href: '/shop' }, 'Continue shopping'))); return; }
    const qt = cart.quote; const probs = qt.problems || [];
    const lines = cart.lines.map((l) => {
      const p = l.product; const pr = probs.find((x) => x.productId === p.id);
      const max = Math.max(l.qty, Math.min(10, p.available));
      const qty = sel(Array.from({ length: Math.max(1, max) }, (_, i) => [i + 1, String(i + 1)]), l.qty, { 'aria-label': 'Quantity' });
      qty.addEventListener('change', async () => { try { const r = await api('/api/cart', { method: 'POST', body: { productId: p.id, qty: Number(qty.value), set: true } }); draw(r.cart); } catch (e) { toast(e.message, true); if (e.data && e.data.cart) draw(e.data.cart); } });
      const rm = h('button', { class: 'link-btn' }, 'Remove'); rm.addEventListener('click', async () => { try { const r = await api(`/api/cart/${encodeURIComponent(p.id)}`, { method: 'DELETE' }); draw(r.cart); } catch (e) { toast(e.message, true); } });
      return h('div', { class: 'cart-line' }, h('a', { class: 'thumb', href: `/gifts/${encodeURIComponent(p.id)}` }, img(p)),
        h('div', { class: 'grow' }, p.brand ? h('span', { class: 'pbrand' }, p.brand) : null, h('a', { class: 'title', href: `/gifts/${encodeURIComponent(p.id)}` }, p.name), h('div', null, priceTag(p), ' ', stockTag(p)), pr ? h('p', { class: 'error small' }, pr.message) : null),
        h('div', { class: 'end' }, qty, h('strong', null, sar(l.lineSAR)), rm));
    });
    const go = h('a', { class: `btn btn-rose btn-lg btn-block${probs.length ? ' disabled' : ''}`, href: probs.length ? null : '/app/checkout', 'aria-disabled': probs.length ? 'true' : null }, 'Proceed to checkout');
    fill(box, h('div', { class: 'cart-layout' }, h('div', { class: 'panel' }, lines), h('div', null, summaryBox(qt, { footer: h('div', { style: { marginTop: '14px' } }, go, probs.length ? h('p', { class: 'error small' }, 'Fix the items marked above to continue.') : null, h('a', { class: 'btn btn-ghost btn-block', style: { marginTop: '8px' }, href: '/shop' }, 'Continue shopping')) }))));
  };
  try { draw((await api('/api/cart')).cart); } catch (e) { fill(box, errorBox(e)); }
}

async function pageCheckout(app) {
  setTitle('Checkout');
  const box = h('div', null, loading()); app.append(sec(head(null, t('Checkout')), box));
  let cfg, cart, addrs, det;
  try { [cfg, cart, addrs, det] = await Promise.all([api('/api/store/config'), api('/api/cart'), api('/api/addresses'), api('/api/account/details')]); } catch (e) { fill(box, errorBox(e)); return; }
  S.config = cfg;
  if (!cart.cart.lines.length) { fill(box, h('div', { class: 'empty' }, h('p', null, 'Your cart is empty.'), h('a', { class: 'btn btn-primary', href: '/shop' }, 'Continue shopping'))); return; }
  const key = sessionStorage.getItem('gc_ck') || newKey(); sessionStorage.setItem('gc_ck', key);
  const pay = cfg.payment;
  // contact
  const cName = inp({ value: S.user.name, autocomplete: 'name', maxlength: 80 }); const cEmail = inp({ type: 'email', value: S.user.email, autocomplete: 'email' });
  const cPhone = inp({ type: 'tel', value: det.details.phone ? det.details.phone.replace('+966', '0') : '', placeholder: '05XXXXXXXX', autocomplete: 'tel', inputmode: 'tel', dir: 'ltr' });
  // address
  const saved = addrs.addresses; let addressId = saved.length ? (saved.find((a) => a.isDefault) || saved[0]).id : null;
  const A = { name: inp({ autocomplete: 'shipping name' }), phone: inp({ type: 'tel', placeholder: '05XXXXXXXX', dir: 'ltr' }), city: sel([['', t('Choose a city')], ...[...new Set(cfg.zones.flatMap((z) => z.cities))].sort().map((c) => [c, c]), ['__other', t('Other city')]], ''),
    cityOther: inp({ placeholder: 'City', hidden: true }), district: inp(), street: inp({ autocomplete: 'street-address' }), building: inp({ maxlength: 20 }), postalCode: inp({ inputmode: 'numeric', maxlength: 5, placeholder: '12345', dir: 'ltr' }), shortAddress: inp({ maxlength: 8, placeholder: 'ABCD1234', dir: 'ltr' }) };
  A.city.addEventListener('change', () => { A.cityOther.hidden = A.city.value !== '__other'; refresh(); }); A.cityOther.addEventListener('change', refresh);
  const saveAddr = h('input', { type: 'checkbox', checked: true });
  const newAddrBox = h('div', { class: 'addr-form' }, h('div', { class: 'grid-2' }, field('Recipient name', A.name), field('Mobile number', A.phone)), h('div', { class: 'grid-2' }, field('City', h('div', null, A.city, A.cityOther)), field('District', A.district)),
    field('Street and building', A.street), h('div', { class: 'grid-3' }, field('Building no.', A.building), field('Postal code', A.postalCode), field('National Address short code (optional)', A.shortAddress)), h('label', { class: 'check small' }, saveAddr, 'Save this address'));
  const addrPick = h('div', { class: 'addr-pick' });
  const drawAddr = () => {
    fill(addrPick, ...saved.map((a) => { const r = h('input', { type: 'radio', name: 'addr', value: a.id }); r.checked = addressId === a.id; r.addEventListener('change', () => { addressId = a.id; drawAddr(); refresh(); });
      return h('label', { class: `addr-opt${addressId === a.id ? ' on' : ''}` }, r, h('div', null, h('strong', null, a.label || a.name), h('div', { class: 'small muted' }, `${a.name} · ${a.phone}`), h('div', { class: 'small muted' }, [a.street, a.district, a.city, a.postalCode].filter(Boolean).join(', ')))); }),
    saved.length ? (() => { const r = h('input', { type: 'radio', name: 'addr', value: '' }); r.checked = !addressId; r.addEventListener('change', () => { addressId = null; drawAddr(); refresh(); }); return h('label', { class: `addr-opt${!addressId ? ' on' : ''}` }, r, h('strong', null, 'Use a new address')); })() : null,
    addressId ? null : newAddrBox);
  };
  // gift
  let wrapId = null;
  const wrapPick = h('div', { class: 'wrap-pick' });
  const gMsg = h('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: 'Write a short message for the card' }); const gTo = inp({ maxlength: 60 }); const gFrom = inp({ maxlength: 60 });
  const hide = h('input', { type: 'checkbox', checked: true });
  const preview = h('div', { class: 'card-preview' });
  const drawPreview = () => fill(preview, h('div', { class: `card-face ${wrapId || 'none'}` }, h('span', { class: 'tiny' }, 'Message preview'), h('p', { class: 'to' }, gTo.value ? `${t('To')}: ${gTo.value}` : ''), h('p', { class: 'msg' }, gMsg.value || '…'), h('p', { class: 'from' }, gFrom.value ? `— ${gFrom.value}` : '')));
  [gMsg, gTo, gFrom].forEach((x) => x.addEventListener('input', drawPreview));
  const drawWraps = () => fill(wrapPick, ...[{ id: null, name: t('No gift wrap (standard packaging)'), priceSAR: 0 }, ...cfg.wraps].map((w) => { const r = h('input', { type: 'radio', name: 'wrap' }); r.checked = wrapId === w.id;
    r.addEventListener('change', () => { wrapId = w.id; drawWraps(); drawPreview(); refresh(); });
    return h('label', { class: `wrap-opt${wrapId === w.id ? ' on' : ''}` }, r, h('div', null, h('strong', null, isAr() && w.nameAr ? w.nameAr : w.name), w.description ? h('div', { class: 'tiny' }, w.description) : null), h('span', { class: 'price' }, w.priceSAR ? sar(w.priceSAR) : t('Free'))); }));
  // promo
  const promo = inp({ placeholder: 'Promo code', maxlength: 30, style: { textTransform: 'uppercase' } }); let promoCode = null;
  const promoBtn = h('button', { class: 'btn btn-ghost' }, 'Apply'); promoBtn.addEventListener('click', () => { promoCode = promo.value.trim() || null; refresh(); });
  const promoMsg = h('p', { class: 'small' });
  const notes = h('textarea', { class: 'input', rows: 2, maxlength: 300 });
  const terms = h('input', { type: 'checkbox' });
  const sumBox = h('div'); const err = h('div', { class: 'error', role: 'alert' });
  const place = h('button', { class: 'btn btn-rose btn-lg btn-block', disabled: !pay.configured }, 'Place order and pay');
  let lastQuote = null;
  const city = () => (addressId ? null : A.city.value === '__other' ? A.cityOther.value.trim() : A.city.value) || null;
  async function refresh() {
    try {
      const r = await api('/api/checkout/quote', { method: 'POST', body: { addressId, city: city(), wrapId, promoCode } });
      lastQuote = r.quote;
      promoMsg.textContent = r.quote.promo ? (r.quote.promo.valid ? `✓ ${r.quote.promo.code}${r.quote.promo.note ? ` — ${r.quote.promo.note}` : ''}` : r.quote.promo.error) : '';
      promoMsg.className = `small ${r.quote.promo && !r.quote.promo.valid ? 'error' : 'ok'}`;
      fill(sumBox, h('div', { class: 'panel mini-lines' }, r.quote.items.map((i) => h('div', { class: 'sum-row small' }, h('span', null, `${i.qty} × ${i.name}`), h('span', null, sar(i.lineSAR))))), summaryBox(r.quote),
        r.quote.problems.length ? h('div', { class: 'notice error small' }, r.quote.problems.map((p) => h('div', null, p.message))) : null);
    } catch (e) { fill(sumBox, errorBox(e)); }
  }
  place.addEventListener('click', async () => {
    err.textContent = '';
    const body = { idempotencyKey: key, contact: { name: cName.value, email: cEmail.value, phone: cPhone.value }, addressId, saveAddress: !addressId && saveAddr.checked,
      address: addressId ? undefined : { name: A.name.value, phone: A.phone.value, city: city() || '', district: A.district.value, street: A.street.value, building: A.building.value, postalCode: A.postalCode.value, shortAddress: A.shortAddress.value },
      gift: { wrapId, message: gMsg.value, recipientName: gTo.value, from: gFrom.value, hidePrices: hide.checked }, promoCode, deliveryNotes: notes.value, acceptTerms: terms.checked,
      expectedTotalSAR: lastQuote ? lastQuote.totalSAR : null, lang: LANG };
    busy(place, true, t('Please wait…'));
    try {
      const r = await api('/api/checkout/place', { method: 'POST', body });
      sessionStorage.removeItem('gc_ck');
      if (r.redirectUrl) { location.href = r.redirectUrl; return; }
      navigate(`/app/orders/${encodeURIComponent(r.order.number)}`);
    } catch (e) { err.textContent = e.message; if (e.data && e.data.quote) refresh(); busy(place, false); }
  });
  fill(box, pay.testMode && pay.configured ? h('div', { class: 'test-banner' }, pay.demo ? 'DEMO STORE — payment is simulated. No card is charged and no money moves.' : 'TEST MODE — payments go to a sandbox. No money moves.') : null,
    !pay.configured ? h('div', { class: 'notice' }, h('strong', null, 'Online payment is not available yet. You can still browse and build your cart.')) : null,
    h('div', { class: 'checkout-layout' },
      h('div', null,
        h('div', { class: 'panel' }, h('h3', null, '1. ', t('Contact details')), h('div', { class: 'grid-2' }, field('Full name', cName), field('Email', cEmail)), field('Mobile number', cPhone, 'Saudi mobile, e.g. 0551234567')),
        h('div', { class: 'panel' }, h('h3', null, '2. ', t('Delivery address')), addrPick, field('Delivery instructions (optional)', notes)),
        h('div', { class: 'panel' }, h('h3', null, '3. ', t('Gift options')), wrapPick, h('div', { class: 'grid-2' }, h('div', null, field('Recipient name on the card', gTo), field('Gift message', gMsg), field('From (optional)', gFrom), h('label', { class: 'check small' }, hide, 'Hide prices on the packing slip')), preview)),
        h('div', { class: 'panel' }, h('h3', null, '4. ', t('Promo code')), h('div', { class: 'inline-form' }, promo, promoBtn), promoMsg, h('p', { class: 'tiny' }, 'Only the better of a member discount or a promo code applies.'))),
      h('div', { class: 'sticky' }, sumBox, h('div', { class: 'panel' }, h('label', { class: 'check small' }, terms, h('span', null, t('I agree to the'), ' ', h('a', { href: '/terms', target: '_blank' }, t('Terms of Use and Sale')), ' ', t('and'), ' ', h('a', { href: '/privacy', target: '_blank' }, t('Privacy Policy')), '.')),
        place, err, pay.methods.length ? h('p', { class: 'tiny center' }, `${t('Pay securely')}: ${pay.methods.join(' · ')}`) : null, h('p', { class: 'tiny center' }, 'You will be taken to our payment provider’s secure page. GiftCompass never sees or stores your card number.')))));
  drawAddr(); drawWraps(); drawPreview(); refresh();
}

async function pageCheckoutReturn(app, q) {
  setTitle('Payment');
  const number = q.get('order') || '';
  const box = h('div', { class: 'narrow center' }, h('div', { class: 'spinner big' }), h('p', null, 'Checking your payment…')); app.append(sec(box));
  for (let i = 0; i < 6; i++) {
    try {
      const r = await api(`/api/orders/${encodeURIComponent(number)}/verify-payment`, { method: 'POST', body: {} });
      if (r.state === 'paid') { S.cartCount = 0; renderHeader(); fill(box, h('div', { class: 'big-emoji' }, '🎉'), h('h1', null, 'Payment confirmed'), h('p', { class: 'muted' }, tf('Thank you! Order {n} is confirmed. We have started preparing it.', { n: number })), h('a', { class: 'btn btn-primary', href: `/app/orders/${encodeURIComponent(number)}` }, 'View order')); return; }
      if (r.state === 'failed' || r.order.status === 'cancelled') { fill(box, h('h1', null, 'Payment not completed'), h('p', { class: 'muted' }, r.message || t('No money was taken. Your items were released.')), h('a', { class: 'btn btn-primary', href: '/app/cart' }, 'Back to cart')); return; }
    } catch (e) { fill(box, h('h1', null, 'Payment pending'), h('p', { class: 'muted' }, e.message)); return; }
    await new Promise((res) => setTimeout(res, 2500));
  }
  fill(box, h('h1', null, 'Payment pending'), h('p', { class: 'muted' }, 'We have not received confirmation from the payment provider yet. Your order page will update automatically once it arrives.'), h('a', { class: 'btn btn-primary', href: `/app/orders/${encodeURIComponent(number)}` }, 'View order'));
}

async function pageTestPay(app, q, m) {
  setTitle('Demo payment');
  const ref = m[1]; const sig = q.get('sig') || '';
  const box = h('div', { class: 'narrow' }, loading()); app.append(sec(box));
  let r; try { r = await api(`/api/payments/test/${ref}`); } catch (e) { fill(box, errorBox(e)); return; }
  const go = async (outcome, btn) => {
    busy(btn, true);
    try { const x = await api(`/api/payments/test/${ref}`, { method: 'POST', body: { sig, outcome } }); navigate(`/checkout/return?order=${encodeURIComponent(x.order)}`, true); }
    catch (e) { toast(e.message, true); busy(btn, false); }
  };
  const ok = h('button', { class: 'btn btn-primary' }, 'Simulate successful payment'); ok.addEventListener('click', () => go('approve', ok));
  const no = h('button', { class: 'btn btn-ghost' }, 'Simulate failed payment'); no.addEventListener('click', () => go('decline', no));
  fill(box, h('div', { class: 'test-banner' }, 'DEMO — simulated payment. No card is charged and no money moves.'),
    h('div', { class: 'panel center' }, h('h1', { class: 'h1s' }, 'Demo payment page'), h('p', { class: 'muted' }, 'This page stands in for a real payment provider (in production: Moyasar with mada, Visa, Mastercard and Apple Pay). No card details are asked for. Choose an outcome to see how GiftCompass handles it.'),
      h('p', null, `${t('Order')} `, h('strong', { class: 'mono' }, r.order), ' · ', h('strong', null, sar(r.amountSAR))), r.status !== 'initiated' ? h('p', { class: 'notice' }, `${t('Status')}: ${r.status}`) : h('div', { class: 'btn-row center' }, ok, no)));
}

/* ================= orders ================= */
async function pageOrders(app) {
  setTitle('My orders');
  const box = h('div', null, loading()); app.append(sec(head('Account', t('My orders')), box));
  try { const r = await api('/api/orders'); fill(box, r.orders.length ? h('div', { class: 'panel' }, r.orders.map(orderRow)) : h('div', { class: 'empty' }, h('p', null, 'No orders yet.'), h('a', { class: 'btn btn-primary', href: '/shop' }, 'Shop'))); }
  catch (e) { fill(box, errorBox(e)); }
}
const TRACK_STEPS = ['paid', 'processing', 'preparing_gift', 'ready_for_shipment', 'shipped', 'out_for_delivery', 'delivered'];
async function pageOrder(app, q, m) {
  const number = decodeURIComponent(m[1]); setTitle(`${t('Order')} ${number}`);
  const box = h('div', null, loading()); app.append(sec(box));
  const draw = (o) => {
    const idx = TRACK_STEPS.indexOf(o.status);
    const cancel = o.status === 'pending_payment' ? h('button', { class: 'btn btn-ghost btn-sm' }, 'Cancel order') : null;
    if (cancel) cancel.addEventListener('click', () => confirmBox(cancel, t('Cancel this unpaid order and release the items?'), async () => { const r = await api(`/api/orders/${encodeURIComponent(o.number)}/cancel`, { method: 'POST', body: {} }); draw(r.order); }));
    const recheck = o.status === 'pending_payment' ? h('button', { class: 'btn btn-primary btn-sm' }, 'Check payment status') : null;
    if (recheck) recheck.addEventListener('click', async () => { busy(recheck, true); try { const r = await api(`/api/orders/${encodeURIComponent(o.number)}/verify-payment`, { method: 'POST', body: {} }); draw(r.order); if (r.message) toast(r.message); } catch (e) { toast(e.message, true); busy(recheck, false); } });
    fill(box, head(t('Order'), o.number, `${t('Placed')} ${fmtDate(o.createdAt, true)}`), o.testMode ? h('div', { class: 'test-banner' }, 'DEMO ORDER — simulated payment; no money moved and nothing will be shipped.') : null,
      h('div', { class: 'btn-row' }, statusPill(o.status, t(o.statusLabel)), recheck, cancel, ['pending_payment', 'cancelled'].includes(o.status) ? null : h('a', { class: 'btn btn-ghost btn-sm', href: `/orders/${encodeURIComponent(o.number)}/invoice`, target: '_blank' }, 'Invoice')),
      o.reservedUntil ? h('p', { class: 'notice small' }, tf('Items are reserved until {t}. Complete the payment before then.', { t: fmtDate(o.reservedUntil, true) })) : null,
      idx >= 0 ? h('ol', { class: 'tracker' }, TRACK_STEPS.map((s, i) => h('li', { class: i <= idx ? 'done' : '' }, t(({ paid: 'Paid', processing: 'Processing', preparing_gift: 'Preparing gift', ready_for_shipment: 'Ready for shipment', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered' })[s])))) : null,
      o.trackingNumber ? h('p', null, `${t('Tracking number')}: `, h('strong', { class: 'mono' }, o.trackingNumber), o.shippingProvider ? ` (${o.shippingProvider})` : '', o.trackingUrl ? [' · ', h('a', { href: o.trackingUrl, target: '_blank', rel: 'noopener' }, 'Track order')] : null) : null,
      h('div', { class: 'cart-layout' },
        h('div', null, h('div', { class: 'panel' }, h('h3', null, 'Items'), o.items.map((i) => h('div', { class: 'cart-line' }, h('div', { class: 'thumb' }, img({ image: i.image, name: i.name, brand: i.brand })), h('div', { class: 'grow' }, i.brand ? h('span', { class: 'pbrand' }, i.brand) : null, h('div', { class: 'title' }, i.name), h('span', { class: 'small muted' }, `${i.qty} × ${sar(i.unitSAR)}`)), h('strong', null, sar(i.lineSAR))))),
          h('div', { class: 'panel' }, h('h3', null, 'Delivery address'), h('p', { class: 'small' }, o.shipping.name, h('br'), o.shipping.phone, h('br'), [o.shipping.street, o.shipping.building, o.shipping.district, o.shipping.city, o.shipping.postalCode].filter(Boolean).join(', ')),
            o.gift && (o.gift.wrapName || o.gift.message) ? [h('h3', null, 'Gift options'), h('p', { class: 'small' }, o.gift.wrapName || '', o.gift.message ? h('span', { class: 'block muted' }, `“${o.gift.message}”`) : null)] : null),
          h('div', { class: 'panel' }, h('h3', null, 'Order timeline'), h('ul', { class: 'timeline' }, o.events.map((e) => h('li', null, h('strong', null, t(e.label)), e.note ? h('span', { class: 'small muted block' }, e.note) : null, h('span', { class: 'tiny' }, fmtDate(e.at, true))))))),
        h('div', null, summaryBox({ merchandiseSAR: o.merchandiseSAR, saleSavingsSAR: o.saleSavingsSAR, discountSAR: o.discountSAR, discountLabel: o.promoCode ? `Code ${o.promoCode}` : o.discountSAR ? t('Member discount') : null, wrap: o.wrapFeeSAR ? { name: o.gift.wrapName || '' } : null, wrapFeeSAR: o.wrapFeeSAR, shippingSAR: o.shippingSAR, totalSAR: o.totalSAR, vatSAR: o.vatSAR, vatRate: o.vatRate, pricesIncludeVat: true },
          { footer: o.refundedSAR ? h('p', { class: 'small ok' }, `${t('Refunded')}: ${sar(o.refundedSAR)}`) : null }))));
  };
  try { draw((await api(`/api/orders/${encodeURIComponent(number)}`)).order); } catch (e) { fill(box, errorBox(e)); }
}

/* ================= membership, addresses, notifications, account ================= */
async function pageMembership(app) {
  setTitle('Membership');
  const box = h('div', null, loading()); app.append(sec(head('Account', t('Your membership')), box));
  try {
    const { membership: m } = await api('/api/membership');
    const tierName = m.tier ? (isAr() && m.tier.nameAr ? m.tier.nameAr : t(m.tier.name)) : t('Member');
    fill(box, h('div', { class: 'member-layout' },
      h('div', { class: 'member-card', style: { '--tier': (m.tier && m.tier.color) || '#E9C6CF' } }, h('div', { class: 'mc-top' }, h('span', { class: 'mc-brand' }, 'GiftCompass'), h('span', { class: 'mc-tier' }, tierName)),
        h('div', { class: 'mc-id mono' }, m.membershipId.replace(/^(GC)(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3 $4')), h('div', { class: 'mc-bottom' }, h('span', null, m.name), h('span', { class: 'tiny' }, `${t('Member since')} ${fmtDate(m.memberSince)}`))),
      h('div', null, h('div', { class: 'panel' }, h('h3', null, 'Qualifying spend'), h('p', { class: 'big-price' }, sar(m.qualifyingSpendSAR)),
        m.next ? [h('div', { class: 'progress' }, h('span', { style: { width: `${m.next.progressPct}%` } })), h('p', { class: 'small' }, `${sar(m.next.remainingSAR)} ${t('to reach')} ${isAr() && m.next.tier.nameAr ? m.next.tier.nameAr : t(m.next.tier.name)}`)] : h('p', { class: 'small ok' }, 'You are at the top tier. Thank you!'),
        m.override ? h('p', { class: 'tiny' }, tf('Tier set by GiftCompass{u}', { u: m.override.until ? ` ${t('until')} ${fmtDate(m.override.until)}` : '' })) : null,
        h('p', { class: 'tiny' }, 'Qualifying spend counts delivered, paid orders minus refunds.')),
      h('div', { class: 'panel' }, h('h3', null, 'Your benefits'), m.tier ? h('ul', null, m.tier.discountPct ? h('li', null, `${m.tier.discountPct}% ${t('discount')}`) : null, m.tier.freeShipping ? h('li', null, t('Free shipping')) : null, ...(m.tier.benefits || []).map((b) => h('li', null, b))) : h('p', { class: 'muted' }, 'Make your first purchase to unlock your first tier.')))),
    h('h2', { style: { marginTop: '40px' } }, 'Tiers'), h('div', { class: 'tier-cards' }, m.tiers.map((tr) => tierCard(tr, m.tier && m.tier.code === tr.code))));
  } catch (e) { fill(box, errorBox(e)); }
}

function addressForm(a = {}, onSave, onCancel) {
  const f = { label: inp({ value: a.label || '', placeholder: 'Home, Work…', maxlength: 40 }), name: inp({ value: a.name || '' }), phone: inp({ type: 'tel', value: a.phone ? a.phone.replace('+966', '0') : '', placeholder: '05XXXXXXXX', dir: 'ltr' }),
    city: inp({ value: a.city || '' }), district: inp({ value: a.district || '' }), street: inp({ value: a.street || '' }), building: inp({ value: a.building || '' }), postalCode: inp({ value: a.postalCode || '', maxlength: 5, dir: 'ltr' }), shortAddress: inp({ value: a.shortAddress || '', maxlength: 8, dir: 'ltr' }) };
  const def = h('input', { type: 'checkbox' }); def.checked = !!a.isDefault; const m = msgEl();
  const save = h('button', { class: 'btn btn-primary' }, 'Save');
  save.addEventListener('click', async () => { busy(save, true); try { const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value])); body.isDefault = def.checked; if (a.id) body.id = a.id; const r = await api('/api/addresses', { method: 'POST', body }); onSave(r.addresses); } catch (e) { setMsg(m, e.message); busy(save, false); } });
  return h('div', { class: 'panel' }, h('div', { class: 'grid-2' }, field('Label', f.label), field('Recipient name', f.name)), h('div', { class: 'grid-2' }, field('Mobile number', f.phone), field('City', f.city)),
    h('div', { class: 'grid-2' }, field('District', f.district), field('Street and building', f.street)), h('div', { class: 'grid-3' }, field('Building no.', f.building), field('Postal code', f.postalCode), field('National Address short code (optional)', f.shortAddress)),
    h('label', { class: 'check small' }, def, 'Default address'), h('div', { class: 'btn-row' }, save, onCancel ? h('button', { class: 'btn btn-ghost', onclick: onCancel }, 'Cancel') : null), m);
}
async function pageAddresses(app) {
  setTitle('Addresses');
  const box = h('div', null, loading()); app.append(sec(head('Account', t('Addresses')), box));
  const draw = (list) => {
    const addBtn = h('button', { class: 'btn btn-primary' }, 'Add address'); const formHost = h('div');
    addBtn.addEventListener('click', () => fill(formHost, addressForm({}, draw, () => fill(formHost))));
    fill(box, h('div', { class: 'addr-grid' }, list.map((a) => {
      const card = h('div', { class: 'panel addr-card' }, h('strong', null, a.label || a.name, a.isDefault ? h('span', { class: 'badge-soft' }, t('Default')) : null), h('p', { class: 'small muted' }, `${a.name} · ${a.phone}`, h('br'), [a.street, a.building, a.district, a.city, a.postalCode].filter(Boolean).join(', ')));
      const edit = h('button', { class: 'link-btn' }, 'Edit'); edit.addEventListener('click', () => card.replaceWith(addressForm(a, draw, () => draw(list))));
      const del = h('button', { class: 'link-btn danger' }, 'Delete'); del.addEventListener('click', () => confirmBox(del, t('Delete this address?'), async () => draw((await api(`/api/addresses/${a.id}`, { method: 'DELETE' })).addresses)));
      card.append(h('div', { class: 'btn-row' }, edit, del)); return card;
    })), list.length ? null : h('p', { class: 'muted' }, 'No saved addresses yet.'), h('div', { style: { marginTop: '16px' } }, addBtn), formHost);
  };
  try { draw((await api('/api/addresses')).addresses); } catch (e) { fill(box, errorBox(e)); }
}

async function pageNotifications(app) {
  setTitle('Notifications');
  const box = h('div', null, loading()); app.append(sec(head(null, t('Notifications')), box));
  try {
    const r = await api('/api/notifications');
    const all = h('button', { class: 'btn btn-ghost btn-sm' }, 'Mark all as read'); all.addEventListener('click', async () => { await api('/api/notifications/read', { method: 'POST', body: {} }); S.unread = 0; renderHeader(); pageNotifications(fill(app)); });
    fill(box, r.items.length ? [h('div', { class: 'btn-row' }, all), h('div', { class: 'panel' }, r.items.map((n) => h('a', { class: `list-row notif${n.read ? '' : ' unread'}`, href: n.link || '#', onclick: () => { if (!n.read) api('/api/notifications/read', { method: 'POST', body: { id: n.id } }).then((x) => { S.unread = x.unread; renderHeader(); }).catch(() => {}); } },
      h('div', { class: 'grow' }, h('strong', null, n.title), n.body ? h('p', { class: 'small muted' }, n.body) : null, h('span', { class: 'tiny' }, fmtDate(n.createdAt, true))))))] : h('div', { class: 'empty' }, 'No notifications yet.'));
  } catch (e) { fill(box, errorBox(e)); }
}

async function pageAccount(app) {
  setTitle('Account settings');
  const box = h('div', { style: { maxWidth: '760px' } }, loading()); app.append(sec(head('Account', t('Account settings')), box));
  let d; try { d = await api('/api/account/details'); } catch (e) { fill(box, errorBox(e)); return; }
  const det = d.details;
  const nameIn = inp({ value: S.user.name, maxlength: 60 }); const phoneIn = inp({ type: 'tel', value: det.phone ? det.phone.replace('+966', '0') : '', placeholder: '05XXXXXXXX', dir: 'ltr' });
  const langIn = sel([['en', 'English'], ['ar', 'العربية']], det.lang || LANG); const mk = h('input', { type: 'checkbox' }); mk.checked = det.marketingOptIn; const m1 = msgEl();
  const save = h('button', { class: 'btn btn-primary' }, 'Save');
  save.addEventListener('click', async () => { busy(save, true); try {
    const r = await api('/api/account/profile', { method: 'POST', body: { name: nameIn.value } }); S.user = r.user;
    await api('/api/account/details', { method: 'POST', body: { phone: phoneIn.value.trim(), lang: langIn.value, marketingOptIn: mk.checked } });
    if (langIn.value !== LANG) { setLang(langIn.value); renderHeader(); render(); return; }
    renderHeader(); setMsg(m1, 'Saved.', true); } catch (e) { setMsg(m1, e.message); } finally { busy(save, false); } });
  const verify = det.emailVerified ? h('span', { class: 'ok small' }, `✓ ${t('Email confirmed')}`) : d.emailAvailable ? h('button', { class: 'btn btn-ghost btn-sm' }, 'Send confirmation email') : h('span', { class: 'tiny' }, 'Email confirmation becomes available once email sending is set up.');
  if (verify.tagName === 'BUTTON') verify.addEventListener('click', async () => { busy(verify, true); try { await api('/api/account/verify-email/send', { method: 'POST', body: {} }); toast('Check your inbox for the confirmation link.'); } catch (e) { toast(e.message, true); } finally { busy(verify, false); } });
  const cur = inp({ type: 'password', autocomplete: 'current-password' }); const nw = inp({ type: 'password', autocomplete: 'new-password' }); const m2 = msgEl();
  const savePw = h('button', { class: 'btn btn-primary' }, 'Change password');
  savePw.addEventListener('click', async () => { busy(savePw, true); try { await api('/api/account/password', { method: 'POST', body: { currentPassword: cur.value, newPassword: nw.value } }); cur.value = ''; nw.value = ''; setMsg(m2, 'Password changed. Other devices have been signed out.', true); } catch (e) { setMsg(m2, e.message); } finally { busy(savePw, false); } });
  const m3 = msgEl();
  const delData = h('button', { class: 'btn btn-danger' }, 'Delete my recommendations, wishlist and cart');
  delData.addEventListener('click', () => confirmBox(delData, t('This removes saved people, recommendations, analyses, wishlist and cart items. Orders are kept for tax records.'), async () => { const r = await api('/api/my-data', { method: 'DELETE' }); S.wishlist.clear(); S.cartCount = 0; ss.del('gc_results'); renderHeader(); setMsg(m3, tf('Deleted {n} items.', { n: Object.values(r.deleted).reduce((a, b) => a + b, 0) }), true); }));
  const delAcc = h('button', { class: 'btn btn-danger' }, 'Delete my account');
  delAcc.addEventListener('click', () => confirmBox(delAcc, t('This permanently deletes your account, addresses, membership and consent records. Invoices for paid orders are kept anonymised as required by Saudi tax law.'), async () => { await api('/api/account', { method: 'DELETE' }); S.user = null; S.wishlist.clear(); S.cartCount = 0; ss.del('gc_results'); renderHeader(); toast('Your account has been deleted.'); navigate('/'); }));
  fill(box,
    h('div', { class: 'panel' }, h('h3', null, 'Profile'), h('p', { class: 'small muted' }, `${t('Signed in as')} ${S.user.email} `, verify), field('Name', nameIn), field('Mobile number', phoneIn, 'Saudi mobile, e.g. 0551234567'), field('Language', langIn),
      h('label', { class: 'check small' }, mk, 'Send me offers and gift ideas by email (you can unsubscribe at any time)'), save, m1),
    h('div', { class: 'panel' }, h('h3', null, 'Shortcuts'), h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-ghost btn-sm', href: '/app/orders' }, 'My orders'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/addresses' }, 'Addresses'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/membership' }, 'Membership'), h('a', { class: 'btn btn-ghost btn-sm', href: '/app/consent' }, 'TikTok permissions'))),
    h('div', { class: 'panel' }, h('h3', null, 'Password'), field('Current password', cur), field('New password', nw, 'At least 8 characters'), savePw, m2),
    h('div', { class: 'panel' }, h('h3', null, 'Your data'), h('p', { class: 'muted small' }, 'GiftCompass never stores TikTok content or passwords. You can withdraw any TikTok permission in “Requests for you”, and delete your data here.'),
      h('div', { style: { display: 'grid', gap: '10px', justifyItems: 'start' } }, delData, delAcc), m3),
    h('button', { class: 'btn btn-ghost', onclick: logout }, 'Sign out'));
}

/* ================= TikTok consent: buyer ================= */
async function pageConsentBuyer(app) {
  setTitle('TikTok gift request');
  const formBox = h('div'); const listBox = h('div', null, loading());
  app.append(sec(head('AI Gift Finder', t('Ask them via TikTok — with their consent'), 'We ask the person for permission. If they agree, they share their interests and review them first; you receive gift ideas from our store, never their data.'),
    h('div', { class: 'two-col' }, formBox, h('div', null, h('h3', null, 'Your requests'), listBox))));
  let ch; try { ch = await api('/api/consent/channels'); } catch (e) { fill(formBox, errorBox(e)); return; }
  const type = sel([['member', t('GiftCompass member ID')], ['email', t('Email address')], ['phone', t('Mobile number')]], 'member');
  const ident = inp({ placeholder: 'GC1234567890', dir: 'ltr' }); const channel = sel([['sms', 'SMS'], ['whatsapp', 'WhatsApp']], ch.sms.available ? 'sms' : 'whatsapp');
  const chanWrap = h('div', { hidden: true }, field('Send by', channel));
  const avail = h('p', { class: 'small' });
  const upd = () => {
    ident.placeholder = { member: 'GC1234567890', email: 'name@example.com', phone: '05XXXXXXXX' }[type.value]; chanWrap.hidden = type.value !== 'phone';
    const c = type.value === 'member' ? { available: true } : type.value === 'email' ? ch.email : ch[channel.value];
    avail.textContent = type.value === 'member' ? t('They get an in-app notification in their GiftCompass account.') : c.available ? t('Available.') : t('Invitations by this channel are not available yet. Use a member ID, or the questionnaire.');
    avail.className = `small ${c.available ? 'ok' : 'error'}`;
  };
  type.addEventListener('change', upd); channel.addEventListener('change', upd);
  const nick = inp({ maxlength: 40, placeholder: 'e.g. Sara (only you see this)' }); const occ = sel(OCCASIONS.map(([k, l]) => [k, l]), 'birthday'); const rel = sel(RELS.map(([k, l]) => [k, l]), 'friend');
  const bud = sel(BUDGETS.map(([a, b, l], i) => [i, l]), 1);
  const anon = h('input', { type: 'checkbox', checked: true }); const attest = h('input', { type: 'checkbox' }); const m = msgEl();
  const send = h('button', { class: 'btn btn-rose' }, 'Send consent request');
  send.addEventListener('click', async () => {
    const [mn, mx] = BUDGETS[Number(bud.value)];
    busy(send, true); try {
      await api('/api/consent/requests', { method: 'POST', body: { identifierType: type.value, identifier: ident.value, channel: type.value === 'phone' ? channel.value : undefined, nickname: nick.value, occasion: occ.value, relationship: rel.value, minBudget: mn, maxBudget: mx, anonymous: anon.checked, attest: attest.checked } });
      setMsg(m, 'Request sent. We will notify you when they respond.', true); ident.value = ''; attest.checked = false; loadList();
    } catch (e) { setMsg(m, e.message); } finally { busy(send, false); }
  });
  fill(formBox, h('div', { class: 'panel' }, h('h3', null, 'New request'), field('How do we reach them?', type), chanWrap, field('Their contact', ident), avail, field('Nickname for your list', nick),
    h('div', { class: 'grid-2' }, field('Occasion', occ), field('Relationship', rel)), field('Budget', bud),
    h('label', { class: 'check small' }, anon, 'Keep me anonymous (recommended)'),
    h('label', { class: 'check small' }, attest, 'I know this person and they would expect to hear from me through this contact. I will not use this to contact someone who has asked not to be contacted.'),
    send, m, h('p', { class: 'tiny' }, tf('Requests expire after {n} days. If they decline, we will not send them another request from you.', { n: ch.expiryDays })),
    !ch.tiktokLogin ? h('p', { class: 'tiny' }, 'TikTok sign-in is not connected yet, so recipients share interests, video links or their TikTok data file instead.') : null));
  upd();
  async function loadList() {
    try {
      const r = await api('/api/consent/requests');
      fill(listBox, r.requests.length ? r.requests.map((x) => {
        const cancel = ['pending', 'viewed', 'accepted', 'analyzing', 'awaiting_review'].includes(x.status) ? h('button', { class: 'link-btn danger' }, 'Cancel') : null;
        if (cancel) cancel.addEventListener('click', () => confirmBox(cancel, t('Cancel this request?'), async () => { await api(`/api/consent/requests/${x.id}`, { method: 'DELETE' }); loadList(); }));
        return h('div', { class: 'panel consent-item' }, h('div', { class: 'row-between' }, h('strong', null, x.nickname || t('Someone special')), statusPill(x.status, t(x.statusLabel))),
          h('p', { class: 'tiny' }, `${t(x.channel)} · ${x.anonymous ? t('Anonymous') : t('Name shared')} · ${fmtDate(x.createdAt)} · ${t('expires')} ${fmtDate(x.expiresAt)}`),
          x.recommendations.length ? grid(x.recommendations.map((rc) => rc.product), (p) => ({ why: (x.recommendations.find((rc) => rc.product.id === p.id) || {}).reasons.join(' · ') })) : null, cancel);
      }) : h('p', { class: 'muted' }, 'No requests yet.'));
    } catch (e) { fill(listBox, errorBox(e)); }
  }
  loadList();
}

/* ================= TikTok consent: recipient ================= */
function consentInfo(r) {
  return h('div', { class: 'panel consent-info' }, h('h3', null, 'What happens if you agree'), h('ul', { class: 'small' },
    h('li', null, 'You choose what to share: pick interests yourself, paste captions or video links, upload your TikTok data file, or sign in with TikTok if available.'),
    h('li', null, 'With TikTok sign-in we read only your basic profile and your own public videos, once. TikTok does not give apps access to your reposts, likes or messages. We revoke the access straight after.'),
    h('li', null, 'We turn what you share into interest categories (like “skincare” or “gaming”). You review and remove any before anything is used. The raw text is discarded.'),
    h('li', null, 'The person only receives gift suggestions from our store — never your TikTok data, captions or username.'),
    h('li', null, 'We never ask for or store your TikTok password. You can withdraw and delete everything at any time.'),
    h('li', null, r && r.anonymous ? 'The sender chose to stay anonymous; we will not reveal who they are.' : 'Declining has no consequences and the sender cannot override it.')),
  h('a', { class: 'small', href: '/privacy', target: '_blank' }, 'Privacy Policy'));
}
async function pageConsentPublic(app, q, m) {
  setTitle('A gift request for you'); const token = m[1];
  const box = h('div', { class: 'narrow' }, loading()); app.append(sec(box));
  let r; try { r = (await api(`/api/consent/public/${token}`)).request; } catch (e) { fill(box, h('div', { class: 'center' }, h('h1', { class: 'h1s' }, 'This link is no longer valid'), h('p', { class: 'muted' }, e.message))); return; }
  const optOut = h('input', { type: 'checkbox' });
  const acc = h('button', { class: 'btn btn-rose btn-lg' }, 'Grant Permission'); const dec = h('button', { class: 'btn btn-ghost btn-lg' }, 'Decline');
  const respond = async (decision, btn) => { busy(btn, true); try {
    const x = await api(`/api/consent/public/${token}/respond`, { method: 'POST', body: { decision, optOutAll: optOut.checked } });
    if (decision === 'decline') { fill(box, h('div', { class: 'center' }, h('h1', { class: 'h1s' }, 'You declined'), h('p', { class: 'muted' }, optOut.checked ? 'We will not send you gift-consent requests from anyone again.' : 'We will not send you another request from this person.'))); return; }
    if (x.manageUrl) sessionStorage.setItem(`gc_manage_${x.request.id}`, x.manageUrl);
    navigate(`/consent/review/${x.request.id}`, true);
  } catch (e) { toast(e.message, true); busy(btn, false); } };
  acc.addEventListener('click', () => respond('accept', acc)); dec.addEventListener('click', () => respond('decline', dec));
  fill(box, h('div', { class: 'center' }, h('div', { class: 'big-emoji' }, '🎁'), h('h1', { class: 'h1s' }, 'Someone has a surprise planned for you!')),
    h('div', { class: 'panel' }, h('p', null, 'GiftCompass is a personalized gifting platform, and someone would like to find a gift that genuinely matches your interests.'),
      h('p', null, 'We would like to ask for your permission to use your TikTok interests to help select a gift you might love.'), h('p', null, 'Your participation is completely optional. Your TikTok account will never be accessed without your authorization.'),
      h('p', { class: 'small muted' }, r.anonymous ? t('The person requesting this gift has chosen to remain anonymous.') : tf('This request comes from {n}, who chose to share their first name.', { n: r.from })),
      h('p', { class: 'tiny' }, `${t('This request expires on')} ${fmtDate(r.expiresAt)}. ${t('No account needed.')}`),
      h('div', { class: 'btn-row center' }, acc, dec), h('label', { class: 'check small' }, optOut, 'If I decline, never send me gift-consent requests from anyone')),
    consentInfo(r));
}
async function pageConsentInbox(app) {
  setTitle('Requests for you');
  const box = h('div', null, loading()); app.append(sec(head('Account', t('Requests for you'), 'Gift requests other people sent to your account, and the permissions you gave.'), box));
  try { const r = await api('/api/consent/inbox');
    fill(box, r.requests.length ? r.requests.map((x) => h('a', { class: 'panel list-row', href: `/app/consent/${x.id}` }, h('div', { class: 'grow' }, h('strong', null, x.anonymous ? t('Anonymous request') : tf('Request from {n}', { n: x.from })), h('div', { class: 'tiny' }, fmtDate(x.createdAt))), statusPill(x.status, t(x.statusLabel))))
      : h('div', { class: 'empty' }, 'No requests yet.'));
  } catch (e) { fill(box, errorBox(e)); }
}
async function pageConsentRecipient(app, q, m) {
  setTitle('Your gift request'); const id = m[1];
  const box = h('div', { class: 'narrow' }, loading()); app.append(sec(box));
  if (q.get('tiktok')) toast({ connected: 'TikTok connected and read once. Access was revoked straight after.', denied: 'TikTok sign-in was cancelled.', unavailable: 'TikTok sign-in is not available right now.', no_session: 'Your session for this request ended. Use the private link we showed you.', failed: 'TikTok sign-in failed. Try another option.', error: 'TikTok sign-in failed. Try another option.' }[q.get('tiktok')] || 'Done.', q.get('tiktok') !== 'connected');
  const manageUrl = sessionStorage.getItem(`gc_manage_${id}`);
  const draw = (r) => {
    const parts = [h('div', { class: 'row-between' }, h('h1', { class: 'h1s' }, 'Your gift request'), statusPill(r.status, t(r.statusLabel)))];
    if (manageUrl) parts.push(h('div', { class: 'notice small' }, h('strong', null, 'Keep this private link'), ' — ', t('use it to withdraw or delete your data later:'), h('div', { class: 'mono tiny break' }, manageUrl)));
    if (['pending', 'viewed'].includes(r.status) && S.user) {
      const acc = h('button', { class: 'btn btn-rose' }, 'Grant Permission'); const dec = h('button', { class: 'btn btn-ghost' }, 'Decline'); const optOut = h('input', { type: 'checkbox' });
      const go = async (decision, btn) => { busy(btn, true); try { draw((await api(`/api/consent/${id}/respond`, { method: 'POST', body: { decision, optOutAll: optOut.checked } })).request); } catch (e) { toast(e.message, true); busy(btn, false); } };
      acc.addEventListener('click', () => go('accept', acc)); dec.addEventListener('click', () => go('decline', dec));
      parts.push(h('div', { class: 'panel' }, h('h3', null, r.message.in_app_title), h('p', null, r.message.in_app_body), h('p', { class: 'small muted' }, r.anonymous ? t('The person requesting this gift has chosen to remain anonymous.') : tf('This request comes from {n}, who chose to share their first name.', { n: r.from })),
        h('div', { class: 'btn-row' }, acc, dec), h('label', { class: 'check small' }, optOut, 'If I decline, never send me gift-consent requests from anyone')), consentInfo(r));
    }
    if (['accepted', 'awaiting_review'].includes(r.status) && !r.detected) parts.push(shareForm(r));
    if (r.status === 'awaiting_review' && r.detected) parts.push(reviewForm(r));
    if (r.status === 'completed') parts.push(h('div', { class: 'panel' }, h('h3', null, 'Thank you!'), h('p', null, 'Gift ideas based on these interests were sent to the person — without your TikTok data:'), h('div', { class: 'chips' }, r.interests.map((i) => h('span', { class: 'chip on' }, INTEREST_LABEL[i] || i)))));
    if (r.sources.length) parts.push(h('p', { class: 'tiny' }, `${t('What you shared')}: ${r.sources.map((s) => t(s.type.replace(/_/g, ' '))).join(', ')}${r.grantedScopes.length ? ` · TikTok: ${r.grantedScopes.join(', ')}` : ''}`));
    if (['accepted', 'awaiting_review', 'completed', 'analyzing'].includes(r.status)) {
      const rv = h('button', { class: 'btn btn-ghost btn-sm' }, 'Withdraw permission');
      rv.addEventListener('click', () => confirmBox(rv, t('Withdraw permission? Your interests and the recommendations based on them will be deleted.'), async () => draw((await api(`/api/consent/${id}/revoke`, { method: 'POST', body: {} })).request)));
      parts.push(h('div', { class: 'btn-row' }, rv));
    }
    const del = h('button', { class: 'link-btn danger' }, 'Delete this request and all its data');
    del.addEventListener('click', () => confirmBox(del, t('Delete this request and everything about it?'), async () => { await api(`/api/consent/${id}`, { method: 'DELETE' }); fill(box, h('div', { class: 'center' }, h('h1', { class: 'h1s' }, 'Deleted'), h('p', { class: 'muted' }, 'This request and its data have been deleted.'))); }));
    parts.push(del);
    fill(box, ...parts);
  };
  function shareForm(r) {
    const picks = new Set();
    const chipsHost = chipRow(INTERESTS, (k) => picks.has(k), (k) => { if (picks.has(k)) picks.delete(k); else picks.add(k); });
    const caps = h('textarea', { class: 'input', rows: 4, maxlength: 20000, placeholder: 'Paste some of your captions or describe what you enjoy' });
    const urls = h('textarea', { class: 'input', rows: 2, placeholder: 'https://www.tiktok.com/@you/video/…', dir: 'ltr' });
    const file = h('input', { type: 'file', accept: '.json,application/json' }); let exportJson = null;
    file.addEventListener('change', () => { const f = file.files[0]; if (!f) return; if (f.size > 2_500_000) { toast('That file is too large. Use the JSON export of “Posts and profile”.', true); return; } const rd = new FileReader(); rd.onload = () => { exportJson = String(rd.result); }; rd.readAsText(f); });
    const go = h('button', { class: 'btn btn-primary' }, 'Analyse and let me review'); const m = msgEl();
    go.addEventListener('click', async () => { busy(go, true); try {
      draw((await api(`/api/consent/${id}/data`, { method: 'POST', body: { interests: [...picks], captions: caps.value, urls: urls.value.split(/\s+/).filter(Boolean), exportJson } })).request);
    } catch (e) { setMsg(m, e.message); busy(go, false); } });
    return h('div', { class: 'panel' }, h('h3', null, 'Share your interests'), h('p', { class: 'small muted' }, 'Use any of these. Nothing is shared with the sender until you review it.'),
      r.tiktokLogin ? h('div', { class: 'tiktok-box' }, h('a', { class: 'btn btn-dark', href: `/auth/tiktok/consent/${id}` }, '♪ ', t('Continue with TikTok')), h('p', { class: 'tiny' }, 'Official TikTok sign-in. We read your basic profile and your own public videos once (TikTok does not share reposts with apps), then revoke access.')) : null,
      h('h4', null, 'Pick interests'), chipsHost, field('Captions or a description (optional)', caps), field('Links to your TikTok videos (optional)', urls),
      field('Your TikTok data file (optional)', file, 'TikTok app → Settings → Account → Download your data → JSON. Only text is read; the file is not stored.'), go, m);
  }
  function reviewForm(r) {
    const keep = new Set(r.detected);
    const host = chipRow(r.detected.map((k) => [k, INTEREST_LABEL[k] || k]), (k) => keep.has(k), (k) => { if (keep.has(k)) keep.delete(k); else keep.add(k); });
    const ok = h('button', { class: 'btn btn-rose' }, 'Confirm and send gift ideas'); const m = msgEl();
    ok.addEventListener('click', async () => { busy(ok, true); try { draw((await api(`/api/consent/${id}/confirm`, { method: 'POST', body: { interests: [...keep] } })).request); } catch (e) { setMsg(m, e.message); busy(ok, false); } });
    return h('div', { class: 'panel' }, h('h3', null, 'Review your interests'), h('p', { class: 'small muted' }, 'These are the interest categories we found. Untick anything you do not want used. Only the ones you keep are used to pick gifts; the sender sees gift ideas, not this list.'), host, ok, m);
  }
  try { draw((await api(`/api/consent/${id}`)).request); }
  catch (e) { fill(box, h('div', { class: 'center' }, h('h1', { class: 'h1s' }, 'Request not available'), h('p', { class: 'muted' }, e.message), S.user ? null : h('a', { class: 'btn btn-primary', href: `/sign-in?next=${encodeURIComponent(location.pathname)}` }, 'Sign In'))); }
}
async function pageConsentManage(app, q, m) {
  setTitle('Manage your permission'); const tok = m[1];
  const box = h('div', { class: 'narrow' }, loading()); app.append(sec(box));
  const draw = (r) => {
    const rv = h('button', { class: 'btn btn-ghost' }, 'Withdraw permission'); const del = h('button', { class: 'btn btn-danger' }, 'Delete this request and all its data');
    rv.addEventListener('click', () => confirmBox(rv, t('Withdraw permission? Your interests and the recommendations based on them will be deleted.'), async () => draw((await api(`/api/consent/manage/${tok}/revoke`, { method: 'POST', body: {} })).request)));
    del.addEventListener('click', () => confirmBox(del, t('Delete this request and everything about it?'), async () => { await api(`/api/consent/manage/${tok}`, { method: 'DELETE' }); fill(box, h('h1', { class: 'h1s' }, 'Deleted'), h('p', { class: 'muted' }, 'This request and its data have been deleted.')); }));
    fill(box, h('h1', { class: 'h1s' }, 'Manage your permission'), h('div', { class: 'panel' }, h('p', null, `${t('Status')}: `, statusPill(r.status, t(r.statusLabel))),
      r.interests.length ? h('p', { class: 'small' }, `${t('Interests used')}: ${r.interests.map((i) => INTEREST_LABEL[i] || i).join(', ')}`) : null,
      h('p', { class: 'tiny' }, `${t('Granted')}: ${fmtDate(r.consentedAt, true)}${r.revokedAt ? ` · ${t('Withdrawn')}: ${fmtDate(r.revokedAt, true)}` : ''}`),
      h('div', { class: 'btn-row' }, ['revoked', 'declined', 'expired', 'cancelled'].includes(r.status) ? null : rv, del)), consentInfo(r));
  };
  try { draw((await api(`/api/consent/manage/${tok}`)).request); } catch (e) { fill(box, h('h1', { class: 'h1s' }, 'This link is not valid'), h('p', { class: 'muted' }, e.message)); }
}

/* ================= admin ================= */
const ADMIN_TABS = [['overview', 'Overview'], ['products', 'Products'], ['inventory', 'Inventory'], ['orders', 'Orders'], ['customers', 'Customers'], ['membership', 'Membership'], ['shipping', 'Shipping'],
  ['wrapping', 'Wrapping'], ['promotions', 'Promotions'], ['analytics', 'Analytics'], ['consent', 'TikTok consent'], ['settings', 'Settings'], ['messages', 'Messages']];
const tbl = (cols, rows) => h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, cols.map((c) => h('th', null, c[0])))), h('tbody', null, rows.length ? rows.map((r) => h('tr', null, cols.map((c) => h('td', null, typeof c[1] === 'function' ? c[1](r) : r[c[1]] ?? '—')))) : h('tr', null, h('td', { colspan: cols.length, class: 'muted' }, 'Nothing here yet.')))));
const kpi = (label, value, sub) => h('div', { class: 'kpi' }, h('span', { class: 'tiny' }, label), h('strong', null, value), sub ? h('span', { class: 'tiny' }, sub) : null);
async function pageAdmin(app, q, m) {
  setTitle('Admin');
  if (S.user.role !== 'admin') { app.append(sec(h('div', { class: 'center' }, h('h1', null, 'Team area'), h('p', { class: 'muted' }, 'This area is only available to the GiftCompass team.')))); return; }
  const tab = (m && m[1]) || 'overview';
  const body = h('div', { class: 'admin-body' }, loading());
  app.append(h('section', { class: 'section admin', style: { paddingTop: '26px' } }, h('div', { class: 'wrap-wide' }, h('h1', { class: 'h1s' }, 'GiftCompass admin'),
    h('nav', { class: 'admin-tabs' }, ADMIN_TABS.map(([k, l]) => h('a', { href: `/admin/${k}`, class: k === tab ? 'on' : null }, l))), body)));
  const fn = { overview: adminOverview, products: adminProducts, inventory: adminInventory, orders: adminOrders, customers: adminCustomers, membership: (b) => adminCrud(b, 'tiers', TIER_FIELDS, 'code'),
    shipping: adminShipping, wrapping: (b) => adminCrud(b, 'wraps', WRAP_FIELDS), promotions: (b) => adminCrud(b, 'promotions', PROMO_FIELDS), analytics: adminAnalytics, consent: adminConsent, settings: adminSettings, messages: adminMessages }[tab];
  if (!fn) { fill(body, errorBox({ message: 'Unknown section.' })); return; }
  try { fill(body); await fn(body); } catch (e) { fill(body, errorBox(e)); }
}
async function adminOverview(body) {
  const r = await api('/api/admin/overview'); const a = r.analytics; const T = a.totals;
  const warn = [];
  if (r.demo && r.demo.enabled) warn.push('Demo mode is on (GC_DEMO=1): stock and cost prices are demonstration values, payments are simulated, emails are logged but not delivered. Customer contact details are masked for the shared demo admin account.');
  if (!r.payment.configured) warn.push('Online payments are not configured (PAYMENT_PROVIDER / MOYASAR_SECRET_KEY). Customers cannot check out.');
  else if (r.payment.testMode) warn.push(`Payments are in TEST mode (${r.payment.provider}). No real money is collected.`);
  if (!r.secretKeyConfigured) warn.push('GC_SECRET_KEY is not set; a generated key stored in the database is being used. Set it in production.');
  if (!r.channels.email.available) warn.push('Email is not configured: order confirmations, password resets and email consent invitations are not sent.');
  if (r.unpricedCost) warn.push(`${r.unpricedCost} active products have no cost price, so margins cannot be calculated.`);
  if (r.seeds.wraps || r.seeds.zones || r.seeds.tiers) warn.push('Wrapping options, shipping zones or membership tiers still use the starter values. Review them before launch.');
  if (a.outOfStock) warn.push(`${a.outOfStock} active products are out of stock (stock starts at 0 until you receive inventory).`);
  fill(body, warn.length ? h('div', { class: 'notice' }, h('strong', null, 'Needs attention'), h('ul', null, warn.map((w) => h('li', null, w)))) : null,
    h('div', { class: 'kpis' }, kpi('Revenue (net of refunds)', sar(T.revenueSAR)), kpi('Paid orders', T.paidOrders), kpi('Average order', sar(T.averageOrderSAR)), kpi('To fulfil', T.pendingFulfilment),
      kpi('Awaiting payment', T.awaitingPayment), kpi('Abandoned checkouts', T.abandonedCheckouts), kpi('Checkout conversion', T.checkoutConversionPct == null ? '—' : `${T.checkoutConversionPct}%`),
      kpi('Gross margin', T.grossMarginSAR == null ? '—' : sar(T.grossMarginSAR), T.grossMarginSAR == null ? 'cost price missing' : null), kpi('VAT collected', sar(T.vatCollectedSAR)), kpi('Customers', a.customers.registered)),
    h('div', { class: 'two-col' }, h('div', { class: 'panel' }, h('h3', null, 'Low stock'), tbl([['Product', 'name'], ['Available', 'available']], a.lowStock)),
      h('div', { class: 'panel' }, h('h3', null, 'Integrations'), tbl([['Service', 'k'], ['Status', 'v']], [
        { k: 'Payments', v: r.payment.configured ? `${r.payment.provider}${r.payment.testMode ? ' (test)' : ' (live)'}` : 'not configured' },
        { k: 'Email', v: r.channels.email.available ? r.channels.email.provider : 'not configured' }, { k: 'SMS', v: r.channels.sms.available ? r.channels.sms.provider : 'not configured' },
        { k: 'WhatsApp', v: r.channels.whatsapp.available ? r.channels.whatsapp.provider : 'not configured' }, { k: 'TikTok Login Kit', v: r.tiktokLogin ? 'configured' : 'not configured' }]))));
}
const prodForm = (p, deps, done) => {
  const F = { name: inp({ value: p.name || '' }), nameAr: inp({ value: p.nameAr || '', dir: 'rtl' }), brand: inp({ value: p.brand || '' }), department: sel(deps.map((d) => [d.id, d.en]), p.department || deps[0].id),
    category: inp({ value: p.category || '' }), description: h('textarea', { class: 'input', rows: 3 }, p.description || ''), image: inp({ value: p.image || '', placeholder: 'https://…' }),
    price: inp({ type: 'number', step: '0.01', value: p.price ?? '' }), salePrice: inp({ type: 'number', step: '0.01', value: p.salePrice ?? '' }), saleStarts: inp({ type: 'date', value: (p.saleStarts || '').slice(0, 10) }), saleEnds: inp({ type: 'date', value: (p.saleEnds || '').slice(0, 10) }),
    costPrice: inp({ type: 'number', step: '0.01', value: p.costPrice ?? '' }), lowStockThreshold: inp({ type: 'number', value: p.lowStockThreshold ?? 3 }), status: sel([['active', 'Active'], ['draft', 'Draft'], ['archived', 'Archived']], p.status || 'draft') };
  const feat = h('input', { type: 'checkbox' }); feat.checked = !!p.featured; const m = msgEl();
  const save = h('button', { class: 'btn btn-primary' }, p.id ? 'Save' : 'Create product');
  save.addEventListener('click', async () => { busy(save, true); try {
    const b = { name: F.name.value, nameAr: F.nameAr.value, brand: F.brand.value, department: F.department.value, category: F.category.value, description: F.description.value, image: F.image.value, status: F.status.value,
      price: F.price.value, salePrice: F.salePrice.value || null, saleStarts: F.saleStarts.value || null, saleEnds: F.saleEnds.value || null, costPrice: F.costPrice.value === '' ? null : F.costPrice.value, lowStockThreshold: Number(F.lowStockThreshold.value), featured: feat.checked };
    await api(p.id ? `/api/admin/products/${encodeURIComponent(p.id)}` : '/api/admin/products', { method: 'POST', body: b }); S.products = null; done();
  } catch (e) { setMsg(m, e.message); busy(save, false); } });
  return h('div', { class: 'panel admin-form' }, h('div', { class: 'grid-3' }, field('Name', F.name), field('Arabic name', F.nameAr), field('Brand', F.brand)), h('div', { class: 'grid-3' }, field('Department', F.department), field('Category', F.category), field('Status', F.status)),
    field('Description', F.description), field('Image URL', F.image), h('div', { class: 'grid-3' }, field('Selling price (SAR, incl. VAT)', F.price), field('Sale price', F.salePrice), field('Cost price (internal)', F.costPrice)),
    h('div', { class: 'grid-3' }, field('Sale starts', F.saleStarts), field('Sale ends', F.saleEnds), field('Low-stock alert at', F.lowStockThreshold)),
    p.marketPrice != null ? h('p', { class: 'tiny' }, `Market price observed ${p.marketCheckedOn || ''}: ${sar(p.marketPrice)} at ${p.supplier || 'supplier'} (internal only)`) : null,
    h('label', { class: 'check small' }, feat, 'Featured on the homepage'), h('div', { class: 'btn-row' }, save, h('button', { class: 'btn btn-ghost', onclick: done }, 'Cancel')), m);
};
async function adminProducts(body) {
  const search = inp({ type: 'search', placeholder: 'Search products' }); const list = h('div'); const formHost = h('div');
  let deps = [];
  const load = async () => {
    const r = await api(`/api/admin/products?q=${encodeURIComponent(search.value)}`); deps = r.departments;
    fill(list, tbl([['Product', (p) => h('div', null, h('strong', null, p.name), h('div', { class: 'tiny' }, `${p.brand || ''} · ${p.category}`))], ['Status', (p) => statusPill(p.status, p.status)], ['Price', (p) => h('span', null, sar(p.priceSAR), p.onSale ? h('span', { class: 'tiny' }, ` (${t('Sale')})`) : null)],
      ['Cost', (p) => (p.costPrice == null ? h('span', { class: 'tiny error' }, 'missing') : sar(p.costPrice))], ['Margin', (p) => (p.marginPct == null ? '—' : `${sar(p.marginSAR)} (${p.marginPct}%)`)],
      ['Stock', (p) => `${p.stock} (${p.reserved} reserved)`], ['', (p) => { const b = h('button', { class: 'link-btn' }, 'Edit'); b.addEventListener('click', () => { fill(formHost, prodForm(p, deps, () => { fill(formHost); load(); })); formHost.scrollIntoView({ behavior: 'smooth' }); }); return b; }]], r.products));
  };
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') load(); });
  const add = h('button', { class: 'btn btn-primary btn-sm' }, 'New product'); add.addEventListener('click', () => fill(formHost, prodForm({}, deps, () => { fill(formHost); load(); })));
  fill(body, h('div', { class: 'toolbar' }, search, add), formHost, list); await load();
}
async function adminInventory(body) {
  const filter = sel([['', 'All products'], ['low', 'Low stock'], ['out', 'Out of stock']], ''); const list = h('div'); const hist = h('div');
  const load = async () => {
    const r = await api(`/api/admin/products?stock=${filter.value}`);
    fill(list, tbl([['Product', 'name'], ['On hand', 'stock'], ['Reserved', 'reserved'], ['Available', 'available'], ['Adjust', (p) => {
      const d = inp({ type: 'number', style: { width: '80px' }, placeholder: '+/-' }); const rs = sel([['received', 'Received'], ['correction', 'Correction'], ['damaged', 'Damaged'], ['lost', 'Lost'], ['returned', 'Returned'], ['stocktake', 'Stocktake (set to)']], 'received');
      const go = h('button', { class: 'btn btn-ghost btn-sm' }, 'Apply');
      go.addEventListener('click', async () => { const n = Number(d.value); if (!Number.isInteger(n)) { toast('Enter a whole number.', true); return; }
        try { await api(`/api/admin/products/${encodeURIComponent(p.id)}/stock`, { method: 'POST', body: rs.value === 'stocktake' ? { setTo: n, reason: 'stocktake' } : { delta: ['damaged', 'lost'].includes(rs.value) ? -Math.abs(n) : n, reason: rs.value } }); toast('Stock updated.'); load(); } catch (e) { toast(e.message, true); } });
      const hb = h('button', { class: 'link-btn' }, 'History'); hb.addEventListener('click', async () => { const x = await api(`/api/admin/stock-movements?product=${encodeURIComponent(p.id)}`); fill(hist, h('h3', null, p.name), tbl([['When', (m) => fmtDate(m.at, true)], ['Change', 'delta'], ['Reserved', (m) => m.reservedDelta || 0], ['Reason', 'reason'], ['Ref', (m) => m.ref || '—'], ['Stock after', 'stockAfter'], ['By', (m) => m.actor || '—'], ['Note', (m) => m.note || '—']], x.movements)); hist.scrollIntoView({ behavior: 'smooth' }); });
      return h('div', { class: 'inline-form' }, d, rs, go, hb); }]], r.products.filter((p) => p.status !== 'archived')));
  };
  filter.addEventListener('change', load);
  fill(body, h('p', { class: 'small muted' }, 'Record stock you physically receive. Reserved units are held by unpaid checkouts and released automatically when they expire.'), h('div', { class: 'toolbar' }, filter), list, hist); await load();
}
async function adminOrders(body) {
  const filter = sel([['', 'All statuses']], ''); const list = h('div'); const detail = h('div');
  const load = async () => {
    const r = await api(`/api/admin/orders${filter.value ? `?status=${filter.value}` : ''}`);
    if (filter.options.length === 1) r.statuses.forEach((s) => filter.append(h('option', { value: s.id }, s.label)));
    fill(list, tbl([['Order', (o) => h('div', null, h('strong', { class: 'mono' }, o.number), o.testMode ? h('span', { class: 'badge-soft' }, 'TEST') : null, o.stockIssue ? h('span', { class: 'badge-soft danger' }, 'stock issue') : null)],
      ['Date', (o) => fmtDate(o.createdAt, true)], ['Customer', (o) => `${o.contact.name || ''} · ${o.shipping.city || ''}`], ['Total', (o) => sar(o.totalSAR)], ['Status', (o) => statusPill(o.status, o.statusLabel)],
      ['', (o) => { const b = h('button', { class: 'link-btn' }, 'Manage'); b.addEventListener('click', () => { fill(detail, adminOrderPanel(o, r, load)); detail.scrollIntoView({ behavior: 'smooth' }); }); return b; }]], r.orders));
  };
  filter.addEventListener('change', load);
  fill(body, h('div', { class: 'toolbar' }, filter), detail, list); await load();
}
function adminOrderPanel(o, ctx, reload) {
  const m = msgEl(); const act = async (path, b, btn) => { busy(btn, true); try { await api(`/api/admin/orders/${o.id}/${path}`, { method: 'POST', body: b }); setMsg(m, 'Saved.', true); reload(); } catch (e) { setMsg(m, e.message); } finally { busy(btn, false); } };
  const st = sel(ctx.statuses.filter((s) => !['pending_payment', 'cancelled', 'refunded'].includes(s.id)).map((s) => [s.id, s.label]), o.status); const note = inp({ placeholder: 'Note (optional)' });
  const stBtn = h('button', { class: 'btn btn-primary btn-sm' }, 'Update status'); stBtn.addEventListener('click', () => act('status', { status: st.value, note: note.value }, stBtn));
  const prov = sel(ctx.providers.map((p) => [p.id, p.name]), ''); const trk = inp({ placeholder: 'Tracking number', value: o.trackingNumber || '' });
  const trBtn = h('button', { class: 'btn btn-ghost btn-sm' }, 'Save tracking'); trBtn.addEventListener('click', () => act('tracking', { providerId: prov.value, trackingNumber: trk.value }, trBtn));
  const reason = inp({ placeholder: 'Reason' }); const manual = h('input', { type: 'checkbox' }); const restock = h('input', { type: 'checkbox', checked: true }); const amt = inp({ type: 'number', step: '0.01', placeholder: `Full: ${o.totalSAR - o.refundedSAR}` });
  const cBtn = h('button', { class: 'btn btn-danger btn-sm' }, 'Cancel order'); cBtn.addEventListener('click', () => act('cancel', { reason: reason.value, manualRefund: manual.checked }, cBtn));
  const rBtn = h('button', { class: 'btn btn-danger btn-sm' }, 'Refund'); rBtn.addEventListener('click', () => act('refund', { amountSAR: amt.value ? Number(amt.value) : undefined, restock: restock.checked, reason: reason.value, manualRefund: manual.checked }, rBtn));
  const pBtn = h('button', { class: 'btn btn-ghost btn-sm' }, 'Re-check payment with provider'); pBtn.addEventListener('click', () => act('recheck-payment', {}, pBtn));
  return h('div', { class: 'panel admin-form' }, h('div', { class: 'row-between' }, h('h3', null, o.number), statusPill(o.status, o.statusLabel)),
    h('div', { class: 'grid-3 small' }, h('div', null, h('strong', null, 'Contact'), h('br'), o.contact.name, h('br'), o.contact.email, h('br'), o.contact.phone),
      h('div', null, h('strong', null, 'Ship to'), h('br'), o.shipping.name, ' · ', o.shipping.phone, h('br'), [o.shipping.street, o.shipping.building, o.shipping.district, o.shipping.city, o.shipping.postalCode, o.shipping.shortAddress].filter(Boolean).join(', '), o.deliveryNotes ? h('div', { class: 'tiny' }, o.deliveryNotes) : null),
      h('div', null, h('strong', null, 'Gift'), h('br'), o.gift.wrapName || 'No wrap', o.gift.recipientName ? ` · To: ${o.gift.recipientName}` : '', o.gift.message ? h('div', { class: 'tiny' }, `“${o.gift.message}”`) : null, o.gift.from ? h('div', { class: 'tiny' }, `From: ${o.gift.from}`) : null)),
    h('p', { class: 'small' }, o.items.map((i) => `${i.qty} × ${i.name}`).join(' · '), ' — ', h('strong', null, sar(o.totalSAR)), o.refundedSAR ? ` (refunded ${sar(o.refundedSAR)})` : ''),
    h('p', { class: 'tiny' }, `Payment: ${o.payment ? `${o.payment.provider} · ${o.payment.status}${o.payment.method ? ` · ${o.payment.method}` : ''}${o.payment.lastError ? ` · ${o.payment.lastError}` : ''}` : 'none'}`),
    o.stockIssue ? h('p', { class: 'notice small' }, 'Payment arrived after the reservation expired and stock was short. Restock or refund.') : null,
    h('div', { class: 'inline-form' }, st, note, stBtn), h('div', { class: 'inline-form' }, prov, trk, trBtn), h('div', { class: 'inline-form' }, pBtn, h('a', { class: 'btn btn-ghost btn-sm', href: `/orders/${encodeURIComponent(o.number)}/invoice`, target: '_blank' }, 'Invoice')),
    h('div', { class: 'inline-form' }, reason, amt, h('label', { class: 'check small' }, restock, 'Restock items'), h('label', { class: 'check small' }, manual, 'Refunded outside the gateway'), rBtn, cBtn),
    h('h4', null, 'Timeline'), h('ul', { class: 'timeline small' }, o.events.map((e) => h('li', null, `${fmtDate(e.at, true)} · ${e.label}${e.note ? ` — ${e.note}` : ''}${e.actor ? ` (${e.actor})` : ''}`))), m);
}
async function adminCustomers(body) {
  const [r, tiers] = await Promise.all([api('/api/admin/customers'), api('/api/admin/tiers')]);
  fill(body, tbl([['Customer', (c) => h('div', null, h('strong', null, c.name), h('div', { class: 'tiny' }, c.email, c.emailVerified ? ' ✓' : '', c.phone ? ` · ${c.phone}` : ''))], ['Member ID', (c) => h('span', { class: 'mono' }, c.membershipId || '—')],
    ['Orders', 'orders'], ['Spent', (c) => sar(c.spentSAR)], ['Qualifying', (c) => sar(c.qualifyingSpendSAR)], ['Tier', (c) => {
      const s = sel([['', c.tier ? `${c.tier} (earned)` : 'none (earned)'], ...tiers.items.map((x) => [x.code, `Override: ${x.name}`])], c.tierOverride || ''); const until = inp({ type: 'date', value: (c.tierOverrideUntil || '').slice(0, 10) });
      const b = h('button', { class: 'btn btn-ghost btn-sm' }, 'Set'); b.addEventListener('click', async () => { try { await api(`/api/admin/customers/${c.id}/tier`, { method: 'POST', body: { tier: s.value || null, until: until.value || null } }); toast('Saved.'); } catch (e) { toast(e.message, true); } });
      return h('div', { class: 'inline-form' }, s, until, b); }], ['Joined', (c) => fmtDate(c.createdAt)]], r.customers));
}
const WRAP_FIELDS = [['name', 'Name'], ['nameAr', 'Arabic name'], ['description', 'Description'], ['priceSAR', 'Fee (SAR)', 'number'], ['sort', 'Sort', 'int'], ['active', 'Active', 'bool']];
const ZONE_FIELDS = [['name', 'Name'], ['cities', 'Cities (comma separated; * = everywhere else)', 'list'], ['feeSAR', 'Fee (SAR)', 'number'], ['freeThresholdSAR', 'Free over (SAR, blank = never)', 'number?'], ['etaDays', 'Estimated days'], ['sort', 'Sort', 'int'], ['active', 'Active', 'bool']];
const PROVIDER_FIELDS = [['name', 'Name'], ['trackingUrl', 'Tracking URL with {tracking}'], ['active', 'Active', 'bool']];
const TIER_FIELDS = [['code', 'Code'], ['name', 'Name'], ['nameAr', 'Arabic name'], ['rank', 'Rank', 'int'], ['thresholdSAR', 'Qualifying spend (SAR)', 'number'], ['windowMonths', 'Window (months)', 'int'], ['discountPct', 'Discount %', 'number'],
  ['freeShipping', 'Free shipping', 'bool'], ['freeShippingMinSAR', 'Free shipping min (SAR)', 'number'], ['benefits', 'Other benefits (comma separated)', 'list'], ['color', 'Card colour'], ['active', 'Active', 'bool']];
const PROMO_FIELDS = [['code', 'Code'], ['description', 'Description'], ['type', 'Type (percent | fixed | free_shipping)'], ['value', 'Value', 'number'], ['minSubtotalSAR', 'Minimum order (SAR)', 'number'], ['startsAt', 'Starts', 'date'], ['endsAt', 'Ends', 'date'],
  ['maxUses', 'Max uses (blank = unlimited)', 'int?'], ['maxUsesPerUser', 'Max uses per customer', 'int'], ['eligibleTiers', 'Only for tiers (codes, comma separated)', 'list'], ['membersOnly', 'Members only', 'bool'], ['active', 'Active', 'bool']];
async function adminCrud(body, path, fields, idKey = 'id') {
  const host = h('div'); const formHost = h('div');
  const form = (item, done) => {
    const ins = fields.map(([k, l, type]) => {
      let el; const v = item[k];
      if (type === 'bool') { el = h('input', { type: 'checkbox' }); el.checked = v === undefined ? true : !!v; return [k, type, h('label', { class: 'check small' }, el, l), el]; }
      el = inp({ type: type === 'date' ? 'date' : type && type.startsWith('int') || type && type.startsWith('number') ? 'number' : 'text', step: type && type.startsWith('number') ? '0.01' : null, value: v == null ? '' : type === 'list' ? v.join(', ') : type === 'date' ? String(v).slice(0, 10) : v });
      return [k, type, field(l, el), el];
    });
    const m = msgEl(); const save = h('button', { class: 'btn btn-primary' }, 'Save');
    save.addEventListener('click', async () => { const b = item[idKey] ? { [idKey === 'code' ? 'originalCode' : 'id']: item[idKey] } : {};
      for (const [k, type, , el] of ins) { if (type === 'bool') b[k] = el.checked; else if (type === 'list') b[k] = el.value.split(',').map((x) => x.trim()).filter(Boolean); else if (type === 'int' || type === 'number') b[k] = el.value === '' ? 0 : Number(el.value); else if (type === 'int?' || type === 'number?') b[k] = el.value === '' ? null : Number(el.value); else b[k] = el.value || null; }
      busy(save, true); try { await api(`/api/admin/${path}`, { method: 'POST', body: b }); S.config = null; done(); } catch (e) { setMsg(m, e.message); busy(save, false); } });
    return h('div', { class: 'panel admin-form' }, h('div', { class: 'grid-3' }, ins.map((x) => x[2])), h('div', { class: 'btn-row' }, save, h('button', { class: 'btn btn-ghost', onclick: () => fill(formHost) }, 'Cancel')), m);
  };
  const load = async () => {
    const r = await api(`/api/admin/${path}`);
    fill(host, tbl([...fields.filter(([, , type]) => type !== 'list' || path === 'zones').slice(0, 6).map(([k, l, type]) => [l, (x) => (type === 'bool' ? (x[k] ? '✓' : '—') : Array.isArray(x[k]) ? x[k].join(', ') : x[k] == null ? '—' : String(x[k]))]),
      ['', (x) => h('span', null, x.isDefaultSeed ? h('span', { class: 'badge-soft' }, 'starter value') : null, (() => { const b = h('button', { class: 'link-btn' }, 'Edit'); b.addEventListener('click', () => fill(formHost, form(x, () => { fill(formHost); load(); }))); return b; })())]], r.items));
  };
  const add = h('button', { class: 'btn btn-primary btn-sm' }, 'Add'); add.addEventListener('click', () => fill(formHost, form({}, () => { fill(formHost); load(); })));
  body.append(h('div', { class: 'toolbar' }, h('h3', null, ({ wraps: 'Gift wrapping options', zones: 'Shipping zones', providers: 'Shipping providers', tiers: 'Membership tiers', promotions: 'Promotions' })[path]), add), formHost, host);
  await load();
}
async function adminShipping(body) {
  fill(body, h('p', { class: 'small muted' }, 'Delivery is fulfilled manually: enter the carrier and tracking number on each order. No carrier API (SMSA, Aramex, SPL) is connected.'));
  await adminCrud(body, 'zones', ZONE_FIELDS); await adminCrud(body, 'providers', PROVIDER_FIELDS);
}
async function adminAnalytics(body) {
  const { analytics: a } = await api('/api/admin/overview');
  const max = Math.max(1, ...a.salesByDay.map((d) => d.revenueSAR));
  fill(body, h('div', { class: 'kpis' }, kpi('Revenue', sar(a.totals.revenueSAR)), kpi('Paid orders', a.totals.paidOrders), kpi('Repeat customers', `${a.customers.repeatBuyers} / ${a.customers.buyers}`, a.customers.retentionPct == null ? null : `${a.customers.retentionPct}% retention`),
    kpi('Inventory value (cost)', a.inventoryValueSAR == null ? '—' : sar(a.inventoryValueSAR), a.inventoryCostMissing ? `${a.inventoryCostMissing} items missing cost` : null)),
  h('div', { class: 'panel' }, h('h3', null, 'Sales, last 30 days'), a.salesByDay.length ? h('div', { class: 'bars', role: 'img', 'aria-label': 'Revenue by day' }, a.salesByDay.map((d) => h('div', { class: 'bar', title: `${d.day}: ${sar(d.revenueSAR)} · ${d.orders}` }, h('span', { style: { height: `${Math.max(3, (d.revenueSAR / max) * 100)}%` } }), h('em', null, d.day.slice(5))))) : h('p', { class: 'muted' }, 'No paid orders in the last 30 days.')),
  h('div', { class: 'two-col' }, h('div', { class: 'panel' }, h('h3', null, 'Best sellers'), tbl([['Product', 'name'], ['Units', 'units'], ['Sales', (x) => sar(x.salesSAR)]], a.bestSellers)),
    h('div', { class: 'panel' }, h('h3', null, 'Most wishlisted'), tbl([['Product', 'id'], ['Saves', 'n']], a.mostWishlisted))),
  h('div', { class: 'panel' }, h('h3', null, 'Membership distribution'), tbl([['Tier', 'k'], ['Customers', 'v']], Object.entries(a.membership).map(([k, v]) => ({ k, v })))),
  h('p', { class: 'tiny' }, 'All figures come from GiftCompass orders in the database. No third-party web analytics or tracking cookies are installed.'));
}
async function adminConsent(body) {
  const r = await api('/api/admin/consent');
  fill(body, h('div', { class: 'kpis' }, Object.entries(r.counts).map(([k, v]) => kpi(k, v))),
    h('div', { class: 'panel' }, h('h3', null, 'Channels'), tbl([['Channel', 'k'], ['Available', (x) => (x.available ? '✓' : '—')], ['Needs', (x) => (x.needs || []).join('; ') || '—']], ['email', 'sms', 'whatsapp'].map((k) => ({ k, ...r.channels[k] }))),
      h('p', { class: 'tiny' }, `TikTok Login Kit: ${r.channels.tiktokLogin ? 'configured' : 'not configured (TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI)'}`)),
    h('div', { class: 'panel' }, h('h3', null, 'Requests'), h('p', { class: 'tiny' }, 'Contacts are never stored — only a keyed fingerprint used to honour declines. Buyer identities are not shown here.'),
      tbl([['Created', (x) => fmtDate(x.createdAt, true)], ['Channel', 'channel'], ['Status', (x) => statusPill(x.status, x.statusLabel)], ['Delivery', (x) => `${x.deliveryStatus || '—'}${x.deliveryError ? ` · ${x.deliveryError}` : ''}`],
        ['Anonymous', (x) => (x.anonymous ? '✓' : '—')], ['Sources', (x) => x.sources.join(', ') || '—'], ['Scopes', (x) => x.grantedScopes || '—'], ['Recs', 'recommendations']], r.requests)),
    h('div', { class: 'panel' }, h('h3', null, 'Delivery errors'), tbl([['When', (x) => fmtDate(x.at, true)], ['Channel', 'channel'], ['To', 'to'], ['Status', 'status'], ['Error', (x) => x.error || '—']], r.errors)),
    h('p', null, h('a', { href: '/admin/settings' }, 'Edit invitation templates and expiry →')));
}
async function adminSettings(body) {
  const { settings: s } = await api('/api/admin/settings');
  const F = { vat_rate: inp({ type: 'number', step: '0.01', value: s.vat_rate }), reservation_minutes: inp({ type: 'number', value: s.reservation_minutes }), max_qty_per_item: inp({ type: 'number', value: s.max_qty_per_item }),
    consent_expiry_days: inp({ type: 'number', value: s.consent_expiry_days }), consent_daily_limit_per_buyer: inp({ type: 'number', value: s.consent_daily_limit_per_buyer }) };
  const incl = h('input', { type: 'checkbox' }); incl.checked = s.prices_include_vat; const oos = h('input', { type: 'checkbox' }); oos.checked = s.recommend_out_of_stock;
  const seller = Object.fromEntries(['name', 'name_ar', 'vat_number', 'cr_number', 'address', 'email', 'phone'].map((k) => [k, inp({ value: s.seller[k] || '' })]));
  const tpl = Object.fromEntries(Object.keys(s.consent_templates).map((k) => [k, h('textarea', { class: 'input', rows: k === 'email_body' ? 9 : 3 }, s.consent_templates[k])]));
  const m = msgEl(); const save = h('button', { class: 'btn btn-primary' }, 'Save settings');
  save.addEventListener('click', async () => { busy(save, true); try {
    const b = Object.fromEntries(Object.entries(F).map(([k, el]) => [k, Number(el.value)])); b.prices_include_vat = incl.checked; b.recommend_out_of_stock = oos.checked;
    b.seller = Object.fromEntries(Object.entries(seller).map(([k, el]) => [k, el.value])); b.consent_templates = Object.fromEntries(Object.entries(tpl).map(([k, el]) => [k, el.value]));
    await api('/api/admin/settings', { method: 'POST', body: b }); S.config = null; setMsg(m, 'Saved.', true); } catch (e) { setMsg(m, e.message); } finally { busy(save, false); } });
  fill(body, h('div', { class: 'panel admin-form' }, h('h3', null, 'Store'), h('div', { class: 'grid-3' }, field('VAT rate (0.15 = 15%)', F.vat_rate), field('Hold stock for unpaid checkouts (minutes)', F.reservation_minutes), field('Max quantity per item', F.max_qty_per_item)),
    h('label', { class: 'check small' }, incl, 'Prices include VAT'), h('label', { class: 'check small' }, oos, 'Show out-of-stock matches in AI recommendations (labelled)'),
    h('h3', null, 'Seller (printed on invoices)'), h('div', { class: 'grid-3' }, field('Legal name', seller.name), field('Arabic name', seller.name_ar), field('VAT number (15 digits)', seller.vat_number), field('CR number', seller.cr_number), field('Email', seller.email), field('Phone', seller.phone)), field('Address', seller.address),
    h('h3', null, 'TikTok consent'), h('div', { class: 'grid-3' }, field('Request expiry (days)', F.consent_expiry_days), field('Requests per buyer per day', F.consent_daily_limit_per_buyer)),
    ...Object.entries(tpl).map(([k, el]) => field(k.replace(/_/g, ' '), el)), h('p', { class: 'tiny' }, 'Placeholders: {{link}} (required in email and SMS), {{buyer_line}}, {{expires}}.'), save, m));
}
async function adminMessages(body) {
  const r = await api('/api/admin/messages');
  fill(body, h('p', { class: 'small muted' }, 'Every email, SMS and WhatsApp attempt, with masked recipients. “not_configured” means the provider keys are missing; nothing was sent.'),
    tbl([['When', (x) => fmtDate(x.at, true)], ['Channel', 'channel'], ['Provider', (x) => x.provider || '—'], ['To', 'to'], ['Template', 'template'], ['Status', 'status'], ['Error', (x) => x.error || '—']], r.messages));
}
