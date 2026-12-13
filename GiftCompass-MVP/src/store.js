'use strict';
/**
 * GiftCompass retail data layer: the products GiftCompass sells from its own warehouse, stock and stock
 * movements, store settings, gift-wrapping options, shipping zones and providers, membership tiers,
 * promotions and customer addresses.
 *
 * Money is stored as integer halalas (1 SAR = 100 halalas) so no floating-point rounding happens on prices.
 *
 * Seeding rules (first start only, never overwriting admin edits):
 *  - Every product from data/products.json becomes a GiftCompass product. Its observed market price
 *    (read from a Saudi retailer's site on the date in `priceCheckedOn`) is kept as an INTERNAL reference
 *    (`market_price`, `supplier`, `supplier_url`) and is used as the initial selling price. Admins review it.
 *  - Stock starts at 0. GiftCompass does not invent stock: products show "Out of stock" until an admin
 *    records received inventory (POST /api/admin/inventory/:id/adjust).
 *  - Cost price starts empty (unknown) until an admin enters it.
 *  - Wrapping options, shipping zones and membership tiers are seeded as editable starting points and are
 *    clearly flagged in the admin dashboard as defaults to review.
 */
const fs = require('fs');
const path = require('path');
const db = require('./db');

const SEED_FILE = path.join(__dirname, '..', 'data', 'products.json');

/* ---------------- departments (customer-facing categories) ---------------- */
const DEPARTMENTS = [
  { id: 'beauty', en: 'Beauty & Skincare', ar: 'الجمال والعناية بالبشرة', emoji: '💄', categories: ['Beauty & Skincare', 'Makeup', 'Bath & Body', 'Hair Care'] },
  { id: 'perfumes', en: 'Perfumes', ar: 'العطور', emoji: '🌸', categories: ['Fragrance'] },
  { id: 'fashion', en: 'Fashion & Accessories', ar: 'الأزياء والإكسسوارات', emoji: '👜', categories: ['Fashion', 'Sneakers & Sportswear', 'Jewelry'] },
  { id: 'electronics', en: 'Electronics', ar: 'الإلكترونيات', emoji: '🎧', categories: ['Tech & Gadgets', 'Headphones & Speakers', 'Cameras & Photography', 'E-readers & Tablets'] },
  { id: 'gaming', en: 'Gaming & Toys', ar: 'الألعاب', emoji: '🎮', categories: ['Gaming', 'Games & Puzzles', 'LEGO', 'Collectibles'] },
  { id: 'sports', en: 'Sports & Fitness', ar: 'الرياضة واللياقة', emoji: '🏋️', categories: ['Sports', 'Fitness', 'Outdoors & Camping'] },
  { id: 'home', en: 'Home & Lifestyle', ar: 'المنزل وأسلوب الحياة', emoji: '🕯️', categories: ['Home Fragrance', 'Coffee Gear', 'Travel Essentials', 'Luggage', 'Musical Instruments'] },
  { id: 'gourmet', en: 'Gourmet, Dates & Coffee', ar: 'التمور والقهوة والضيافة', emoji: '☕', categories: ['Food & Dates', 'Coffee'] },
  { id: 'books', en: 'Books, Stationery & Art', ar: 'الكتب والقرطاسية والفنون', emoji: '📚', categories: ['Books', 'Art Supplies'] },
  { id: 'personalized', en: 'Personalized Gifts', ar: 'هدايا مخصصة', emoji: '✍️', categories: ['Personalized'] }
];
const DEPT_BY_CATEGORY = Object.fromEntries(DEPARTMENTS.flatMap((d) => d.categories.map((c) => [c, d.id])));
const departmentOf = (category) => DEPT_BY_CATEGORY[category] || 'home';

/* ---------------- schema (idempotent; tracked under meta.store_version) ---------------- */
const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, sku TEXT, name TEXT NOT NULL, name_ar TEXT, brand TEXT, department TEXT NOT NULL, category TEXT NOT NULL,
     description TEXT, description_ar TEXT, image TEXT, images_json TEXT NOT NULL DEFAULT '[]', specs_json TEXT NOT NULL DEFAULT '{}', tags_json TEXT NOT NULL DEFAULT '[]',
     annotations_json TEXT NOT NULL DEFAULT '{}', emoji TEXT,
     price INTEGER NOT NULL, sale_price INTEGER, sale_starts TEXT, sale_ends TEXT, cost_price INTEGER,
     market_price INTEGER, market_checked_on TEXT, supplier TEXT, supplier_url TEXT,
     status TEXT NOT NULL DEFAULT 'active', stock INTEGER NOT NULL DEFAULT 0, reserved INTEGER NOT NULL DEFAULT 0, low_stock_threshold INTEGER NOT NULL DEFAULT 3,
     personalizable INTEGER NOT NULL DEFAULT 0, featured INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
     CHECK (stock >= 0), CHECK (reserved >= 0), CHECK (price >= 0));
   CREATE INDEX IF NOT EXISTS idx_products_dept ON products(department);
   CREATE TABLE IF NOT EXISTS stock_movements (id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), delta INTEGER NOT NULL, reserved_delta INTEGER NOT NULL DEFAULT 0,
     reason TEXT NOT NULL, ref TEXT, note TEXT, actor TEXT, stock_after INTEGER NOT NULL, reserved_after INTEGER NOT NULL, created_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_moves_product ON stock_movements(product_id);
   CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS wrap_options (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, description TEXT, price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, is_default_seed INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS shipping_zones (id TEXT PRIMARY KEY, name TEXT NOT NULL, cities_json TEXT NOT NULL, fee INTEGER NOT NULL, free_threshold INTEGER, eta_days TEXT, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, is_default_seed INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS shipping_providers (id TEXT PRIMARY KEY, name TEXT NOT NULL, tracking_url TEXT, active INTEGER NOT NULL DEFAULT 1);
   CREATE TABLE IF NOT EXISTS membership_tiers (code TEXT PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, rank INTEGER NOT NULL, threshold INTEGER NOT NULL, discount_pct REAL NOT NULL DEFAULT 0,
     free_shipping INTEGER NOT NULL DEFAULT 0, free_shipping_min INTEGER, window_months INTEGER NOT NULL DEFAULT 12, benefits_json TEXT NOT NULL DEFAULT '[]', color TEXT, active INTEGER NOT NULL DEFAULT 1, is_default_seed INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS promotions (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, description TEXT, type TEXT NOT NULL, value REAL NOT NULL, min_subtotal INTEGER NOT NULL DEFAULT 0,
     starts_at TEXT, ends_at TEXT, max_uses INTEGER, max_uses_per_user INTEGER NOT NULL DEFAULT 1, uses INTEGER NOT NULL DEFAULT 0, eligible_tiers_json TEXT NOT NULL DEFAULT '[]',
     members_only INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS addresses (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT, name TEXT NOT NULL, phone TEXT NOT NULL, city TEXT NOT NULL, district TEXT, street TEXT NOT NULL,
     building TEXT, postal_code TEXT, short_address TEXT, is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);
   ALTER TABLE users ADD COLUMN phone TEXT;
   ALTER TABLE users ADD COLUMN membership_id TEXT;
   ALTER TABLE users ADD COLUMN tier_override TEXT;
   ALTER TABLE users ADD COLUMN tier_override_until TEXT;
   ALTER TABLE users ADD COLUMN lang TEXT;
   ALTER TABLE users ADD COLUMN marketing_opt_in INTEGER NOT NULL DEFAULT 0;
   CREATE UNIQUE INDEX IF NOT EXISTS idx_users_membership ON users(membership_id)`
];
db.registerMigrations('store', MIGRATIONS);

const now = () => new Date().toISOString();
const toH = (sar) => Math.round(Number(sar) * 100);
const toSAR = (h) => (h == null ? null : Math.round(h) / 100);
const J = (s, d) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };

/* ---------------- settings ---------------- */
const SETTING_DEFAULTS = {
  vat_rate: 0.15,                 // Saudi VAT standard rate (15% since 1 July 2020); editable by admins
  prices_include_vat: true,       // B2C prices shown to consumers in KSA are VAT-inclusive
  currency: 'SAR',
  reservation_minutes: 30,        // how long unpaid checkouts hold stock
  max_qty_per_item: 10,
  recommend_out_of_stock: true,   // show out-of-stock matches (labelled, not purchasable) after in-stock ones
  seller: { name: 'GiftCompass', name_ar: 'جفت كومباس', vat_number: '', cr_number: '', address: '', email: '', phone: '' },
  consent_expiry_days: 7,
  consent_daily_limit_per_buyer: 5,
  consent_templates: {
    email_subject: 'Someone has a surprise planned for you 🎁',
    email_body: 'Someone has a surprise planned for you!\n\nGiftCompass is a personalized gifting platform, and someone would like to find a gift that genuinely matches your interests.\n\nWe would like to ask for your permission to analyze your available TikTok reposts and interests to help select a gift you might love.\n\nYour participation is completely optional. Your TikTok account will never be accessed without your authorization.\n\n{{buyer_line}}\n\nReview the request (you can decline without creating an account):\n{{link}}\n\nThis link expires on {{expires}}.',
    sms_text: 'GiftCompass: someone is planning a gift for you and asks your permission to use your TikTok interests. Optional. Review or decline: {{link}}',
    in_app_title: 'Someone is trying to find the perfect gift for you!',
    in_app_body: 'GiftCompass would love your permission to analyze your TikTok interests and available repost information to help choose something you\'ll genuinely love. Your TikTok information will only be accessed with your permission. Would you like to participate?'
  }
};
function getSetting(key) {
  const r = db.one('SELECT value_json FROM settings WHERE key = ?', [key]);
  const d = SETTING_DEFAULTS[key];
  if (!r) return d;
  const v = J(r.value_json, d);
  return d && typeof d === 'object' && !Array.isArray(d) ? { ...d, ...v } : v;
}
function setSetting(key, value) {
  db.run('INSERT INTO settings VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [key, JSON.stringify(value), now()]);
}
function allSettings() { return Object.fromEntries(Object.keys(SETTING_DEFAULTS).map((k) => [k, getSetting(k)])); }

/* ---------------- seeding ---------------- */
function seed() {
  const t = now();
  if (!db.one('SELECT id FROM products LIMIT 1') && fs.existsSync(SEED_FILE)) {
    const raw = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    db.tx(() => {
      for (const p of raw.products) {
        const annotations = { interests: p.interests || [], styles: p.styles || [], giftTypes: p.giftTypes || [], personalities: p.personalities || [], occasions: p.occasions || [],
          relationships: p.relationships || [], avoidTags: p.avoidTags || [], keywords: p.keywords || [], gender: p.gender || 'any', ageGroups: p.ageGroups || [], retailerTags: p.retailerTags || [] };
        const tags = [...new Set([...(p.occasions || []).slice(0, 4), ...(p.styles || [])])];
        db.run(`INSERT INTO products (id, sku, name, brand, department, category, description, image, images_json, tags_json, annotations_json, emoji, price, market_price, market_checked_on,
          supplier, supplier_url, status, stock, reserved, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'active', 0, 0, ?, ?)`,
        [p.id, p.sku || null, p.name, p.brand || null, departmentOf(p.category), p.category, p.description || null, p.image || null, JSON.stringify(p.image ? [p.image] : []),
          JSON.stringify(tags), JSON.stringify(annotations), p.emoji || null, toH(p.priceSAR), toH(p.priceSAR), p.priceCheckedOn || null, p.retailer || null, p.url || null, t, t]);
      }
    });
  }
  if (!db.one('SELECT id FROM wrap_options LIMIT 1')) {
    for (const [id, name, ar, desc, price, sort] of [
      ['signature', 'Signature blush wrap', 'تغليف الوردي المميز', 'Blush-pink paper, satin ribbon and a GiftCompass seal.', 1500, 1],
      ['luxury', 'Luxury keepsake box', 'صندوق فاخر', 'Rigid cream keepsake box with dusty-rose ribbon and tissue.', 3500, 2],
      ['eid', 'Eid & Ramadan edition', 'إصدار العيد ورمضان', 'Festive gold-accent wrap for Eid and Ramadan gifting.', 2000, 3]
    ]) db.run('INSERT INTO wrap_options VALUES (?,?,?,?,?,1,?,1)', [id, name, ar, desc, price, sort]);
  }
  if (!db.one('SELECT id FROM shipping_zones LIMIT 1')) {
    db.run('INSERT INTO shipping_zones VALUES (?,?,?,?,?,?,1,?,1)', ['main', 'Riyadh, Jeddah, Dammam & Khobar', JSON.stringify(['Riyadh', 'Jeddah', 'Dammam', 'Khobar', 'Al Khobar', 'Dhahran']), 2500, 30000, '1–3', 1]);
    db.run('INSERT INTO shipping_zones VALUES (?,?,?,?,?,?,1,?,1)', ['rest', 'Rest of Saudi Arabia', JSON.stringify(['*']), 3500, 40000, '3–6', 2]);
  }
  if (!db.one('SELECT id FROM shipping_providers LIMIT 1')) db.run('INSERT INTO shipping_providers VALUES (?,?,?,1)', ['manual', 'GiftCompass delivery (manual)', null]);
  if (!db.one('SELECT code FROM membership_tiers LIMIT 1')) {
    db.run('INSERT INTO membership_tiers VALUES (?,?,?,?,?,?,?,?,?,?,?,1,1)', ['silver', 'Silver', 'فضي', 1, 0, 0, 0, null, 12, JSON.stringify(['Member-only offers', 'Digital membership card']), '#C9CED6']);
    db.run('INSERT INTO membership_tiers VALUES (?,?,?,?,?,?,?,?,?,?,?,1,1)', ['gold', 'Gold', 'ذهبي', 2, 200000, 5, 1, 15000, 12, JSON.stringify(['5% off every order', 'Free shipping on orders over SAR 150', 'Member-only offers']), '#D8B46A']);
    db.run('INSERT INTO membership_tiers VALUES (?,?,?,?,?,?,?,?,?,?,?,1,1)', ['platinum', 'Platinum', 'بلاتيني', 3, 500000, 10, 1, 0, 12, JSON.stringify(['10% off every order', 'Free shipping on every order', 'Exclusive offers and early access']), '#B8A9C9']);
  }
  // membership ids for users created before membership existed
  for (const u of db.all('SELECT id FROM users WHERE membership_id IS NULL')) ensureMembershipId(u.id);
}
db.onInit(seed);
db.onInit(() => require('./demo').init());

function ensureMembershipId(userId) {
  const u = db.one('SELECT membership_id FROM users WHERE id = ?', [userId]);
  if (!u) return null;
  if (u.membership_id) return u.membership_id;
  for (;;) {
    const id = `GC${String(require('crypto').randomInt(0, 1e10)).padStart(10, '0')}`;
    if (!db.one('SELECT id FROM users WHERE membership_id = ?', [id])) { db.run('UPDATE users SET membership_id = ? WHERE id = ?', [id, userId]); return id; }
  }
}

/* ---------------- products ---------------- */
function saleActive(r, at = now()) { return r.sale_price != null && r.sale_price < r.price && (!r.sale_starts || r.sale_starts <= at) && (!r.sale_ends || r.sale_ends >= at); }
function effectivePrice(r) { return saleActive(r) ? r.sale_price : r.price; }
function available(r) { return Math.max(0, r.stock - r.reserved); }
function stockStatus(r) { const a = available(r); return a <= 0 ? 'out_of_stock' : a <= r.low_stock_threshold ? 'low_stock' : 'in_stock'; }

function rowToCatalogProduct(r) {
  const a = J(r.annotations_json, {});
  return { id: r.id, source: 'store', name: r.name, brand: r.brand || '', category: r.category, department: r.department, description: r.description, image: r.image, emoji: r.emoji,
    priceSAR: toSAR(effectivePrice(r)), interests: a.interests || [], styles: a.styles || [], giftTypes: a.giftTypes || [], personalities: a.personalities || [], occasions: a.occasions || [],
    relationships: a.relationships || [], avoidTags: a.avoidTags || [], keywords: a.keywords || [], gender: a.gender || 'any', ageGroups: a.ageGroups || [], retailerTags: a.retailerTags || [] };
}
/** What customers see: never cost price, supplier, supplier link or market reference. */
function publicProduct(r, sold = 0) {
  const a = J(r.annotations_json, {});
  const eff = effectivePrice(r); const avail = available(r);
  return { id: r.id, sku: r.sku, name: r.name, nameAr: r.name_ar || null, brand: r.brand, department: r.department, category: r.category, description: r.description, descriptionAr: r.description_ar || null,
    image: r.image, images: J(r.images_json, []), specs: J(r.specs_json, {}), tags: J(r.tags_json, []), emoji: r.emoji, interests: a.interests || [],
    priceSAR: toSAR(eff), regularPriceSAR: toSAR(r.price), onSale: eff < r.price, saleEnds: saleActive(r) ? r.sale_ends : null,
    stockStatus: stockStatus(r), available: avail, lowStockLeft: stockStatus(r) === 'low_stock' ? avail : null, personalizable: !!r.personalizable, featured: !!r.featured, popularity: sold };
}
function adminProduct(r) {
  const eff = effectivePrice(r);
  return { ...publicProduct(r), status: r.status, price: toSAR(r.price), salePrice: toSAR(r.sale_price), saleStarts: r.sale_starts, saleEnds: r.sale_ends, costPrice: toSAR(r.cost_price),
    marketPrice: toSAR(r.market_price), marketCheckedOn: r.market_checked_on, supplier: r.supplier, supplierUrl: r.supplier_url, stock: r.stock, reserved: r.reserved, lowStockThreshold: r.low_stock_threshold,
    marginSAR: r.cost_price != null ? toSAR(eff - r.cost_price) : null, marginPct: r.cost_price != null && eff > 0 ? Math.round(((eff - r.cost_price) / eff) * 1000) / 10 : null,
    annotations: J(r.annotations_json, {}), createdAt: r.created_at, updatedAt: r.updated_at };
}
const getRow = (id) => db.one('SELECT * FROM products WHERE id = ?', [id]);
function listRows({ includeArchived = false, status } = {}) {
  if (status) return db.all('SELECT * FROM products WHERE status = ? ORDER BY name', [status]);
  return db.all(`SELECT * FROM products ${includeArchived ? '' : "WHERE status = 'active'"} ORDER BY name`);
}
function soldCounts() {
  return Object.fromEntries(db.all(`SELECT oi.product_id AS id, SUM(oi.qty) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.payment_status IN ('paid','partially_refunded') GROUP BY oi.product_id`).map((r) => [r.id, r.n]));
}

const FIELD_RULES = {
  name: (v) => typeof v === 'string' && v.trim().length >= 2 && v.length <= 200,
  name_ar: (v) => v == null || (typeof v === 'string' && v.length <= 200),
  brand: (v) => v == null || (typeof v === 'string' && v.length <= 80),
  category: (v) => typeof v === 'string' && v.trim().length >= 2 && v.length <= 80,
  department: (v) => DEPARTMENTS.some((d) => d.id === v),
  description: (v) => v == null || (typeof v === 'string' && v.length <= 4000),
  description_ar: (v) => v == null || (typeof v === 'string' && v.length <= 4000),
  image: (v) => v == null || v === '' || (typeof v === 'string' && /^(https:\/\/|\/)[^\s<>"]{3,800}$/.test(v)),
  status: (v) => ['active', 'draft', 'archived'].includes(v)
};
/** Create or update a product from admin input (SAR amounts). Returns { errors } or { product }. */
function upsertProduct(input, actor, id = null) {
  const errors = [];
  const cur = id ? getRow(id) : null;
  if (id && !cur) return { errors: ['Product not found.'] };
  const v = {};
  for (const k of ['name', 'name_ar', 'brand', 'category', 'department', 'description', 'description_ar', 'image', 'status']) {
    const key = { name_ar: 'nameAr', description_ar: 'descriptionAr' }[k] || k;
    if (input[key] === undefined) continue;
    const val = typeof input[key] === 'string' ? input[key].trim() : input[key];
    if (!FIELD_RULES[k](val)) errors.push(`Invalid ${key}.`); else v[k] = val === '' ? null : val;
  }
  if (input.category && !input.department && !cur) v.department = departmentOf(input.category);
  const money = (key, col, { nullable = false } = {}) => {
    if (input[key] === undefined) return;
    if (input[key] === null || input[key] === '') { if (nullable) v[col] = null; else errors.push(`${key} is required.`); return; }
    const n = Number(input[key]);
    if (!Number.isFinite(n) || n < 0 || n > 1e6) errors.push(`Invalid ${key}.`); else v[col] = toH(n);
  };
  money('price', 'price'); money('salePrice', 'sale_price', { nullable: true }); money('costPrice', 'cost_price', { nullable: true });
  for (const [key, col] of [['saleStarts', 'sale_starts'], ['saleEnds', 'sale_ends']]) {
    if (input[key] === undefined) continue;
    if (input[key] === null || input[key] === '') v[col] = null; else if (Number.isNaN(Date.parse(input[key]))) errors.push(`Invalid ${key}.`); else v[col] = new Date(input[key]).toISOString();
  }
  if (input.lowStockThreshold !== undefined) { const n = Number(input.lowStockThreshold); if (!Number.isInteger(n) || n < 0 || n > 1000) errors.push('Invalid lowStockThreshold.'); else v.low_stock_threshold = n; }
  for (const [key, col] of [['personalizable', 'personalizable'], ['featured', 'featured']]) if (input[key] !== undefined) v[col] = input[key] ? 1 : 0;
  if (input.images !== undefined) { if (!Array.isArray(input.images) || input.images.length > 10 || !input.images.every((x) => FIELD_RULES.image(x))) errors.push('Invalid images.'); else v.images_json = JSON.stringify(input.images); }
  if (input.specs !== undefined) { if (!input.specs || typeof input.specs !== 'object' || Array.isArray(input.specs) || Object.keys(input.specs).length > 30) errors.push('Invalid specs.'); else v.specs_json = JSON.stringify(Object.fromEntries(Object.entries(input.specs).map(([a, b]) => [String(a).slice(0, 60), String(b).slice(0, 200)]))); }
  if (input.tags !== undefined) { if (!Array.isArray(input.tags) || input.tags.length > 20) errors.push('Invalid tags.'); else v.tags_json = JSON.stringify(input.tags.map((t) => String(t).slice(0, 40))); }
  if (input.annotations !== undefined) {
    if (!input.annotations || typeof input.annotations !== 'object') errors.push('Invalid annotations.');
    else { const a = {}; for (const k of ['interests', 'styles', 'giftTypes', 'personalities', 'occasions', 'relationships', 'avoidTags', 'keywords', 'ageGroups']) a[k] = Array.isArray(input.annotations[k]) ? input.annotations[k].map((x) => String(x).slice(0, 40)).slice(0, 40) : []; a.gender = ['any', 'female', 'male'].includes(input.annotations.gender) ? input.annotations.gender : 'any'; v.annotations_json = JSON.stringify(a); }
  }
  const price = v.price != null ? v.price : cur && cur.price;
  const sale = v.sale_price !== undefined ? v.sale_price : cur && cur.sale_price;
  if (sale != null && price != null && sale >= price) errors.push('The sale price must be lower than the regular price.');
  if (!cur) for (const req of ['name', 'category', 'price']) if (v[req] == null) errors.push(`${req} is required.`);
  if (errors.length) return { errors };
  const t = now();
  if (!cur) {
    const nid = `gc-${require('crypto').randomUUID().slice(0, 8)}`;
    db.run(`INSERT INTO products (id, name, category, department, price, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`, [nid, v.name, v.category, v.department || departmentOf(v.category), v.price, t, t]);
    id = nid; if (!v.images_json && v.image) v.images_json = JSON.stringify([v.image]);
  }
  const cols = Object.keys(v);
  if (cols.length) db.run(`UPDATE products SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...cols.map((c) => v[c]), t, id]);
  if (cur && v.price != null && v.price !== cur.price) logMove(id, 0, 0, 'price_change', null, `Price ${toSAR(cur.price)} → ${toSAR(v.price)} SAR`, actor);
  return { product: adminProduct(getRow(id)) };
}

/* ---------------- stock ---------------- */
function logMove(productId, delta, reservedDelta, reason, ref, note, actor) {
  const r = getRow(productId);
  db.run('INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?,?,?,?,?)', [db.newId(), productId, delta, reservedDelta, reason, ref || null, note || null, actor || null, r.stock, r.reserved, now()]);
}
/** Admin stock adjustment: receive (+), damage/loss/correction (±) or a stocktake (set). */
function adjustStock(productId, { delta, setTo, reason, note }, actor) {
  const REASONS = ['received', 'correction', 'damaged', 'lost', 'returned', 'stocktake'];
  if (!REASONS.includes(reason)) return { errors: [`Reason must be one of: ${REASONS.join(', ')}.`] };
  return db.tx(() => {
    const r = getRow(productId); if (!r) return { errors: ['Product not found.'] };
    let d = Number(delta);
    if (setTo !== undefined && setTo !== null && setTo !== '') { const s = Number(setTo); if (!Number.isInteger(s) || s < 0 || s > 1e6) return { errors: ['Invalid stock count.'] }; d = s - r.stock; }
    if (!Number.isInteger(d) || Math.abs(d) > 1e6) return { errors: ['Quantity must be a whole number.'] };
    if (r.stock + d < r.reserved) return { errors: [`Stock cannot go below the ${r.reserved} unit(s) reserved by unpaid or unfulfilled orders.`] };
    db.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [d, now(), productId]);
    logMove(productId, d, 0, reason, null, String(note || '').slice(0, 300), actor);
    return { product: adminProduct(getRow(productId)) };
  });
}
/** Reserve stock for an order. Must be called inside db.tx(); throws when stock is insufficient. */
function reserve(productId, qty, orderId) {
  const r = getRow(productId);
  if (!r || r.status !== 'active') throw Object.assign(new Error(`“${r ? r.name : productId}” is no longer available.`), { code: 'unavailable', productId });
  if (available(r) < qty) throw Object.assign(new Error(available(r) ? `Only ${available(r)} of “${r.name}” left in stock.` : `“${r.name}” is out of stock.`), { code: 'stock', productId, available: available(r) });
  db.run('UPDATE products SET reserved = reserved + ? WHERE id = ?', [qty, productId]);
  logMove(productId, 0, qty, 'reserved', orderId, null, 'system');
}
function release(productId, qty, orderId, why = 'released') {
  const r = getRow(productId); if (!r) return;
  const q = Math.min(qty, r.reserved);
  db.run('UPDATE products SET reserved = reserved - ? WHERE id = ?', [q, productId]);
  logMove(productId, 0, -q, why, orderId, null, 'system');
}
/** Turn a reservation into a sale (stock leaves the warehouse count). Inside db.tx(). */
function commitSale(productId, qty, orderId) {
  const r = getRow(productId);
  const fromReserved = Math.min(qty, r.reserved);
  if (r.stock < qty) throw Object.assign(new Error('stock'), { code: 'stock', productId });
  db.run('UPDATE products SET stock = stock - ?, reserved = reserved - ? WHERE id = ?', [qty, fromReserved, productId]);
  logMove(productId, -qty, -fromReserved, 'sold', orderId, null, 'system');
}
function restock(productId, qty, orderId, actor) {
  db.run('UPDATE products SET stock = stock + ? WHERE id = ?', [qty, productId]);
  logMove(productId, qty, 0, 'returned', orderId, 'Restocked after cancellation/refund', actor);
}
function movements(productId, limit = 200) {
  return db.all(`SELECT m.*, p.name FROM stock_movements m JOIN products p ON p.id = m.product_id ${productId ? 'WHERE m.product_id = ?' : ''} ORDER BY m.created_at DESC LIMIT ${Number(limit) || 200}`, productId ? [productId] : [])
    .map((m) => ({ id: m.id, productId: m.product_id, product: m.name, delta: m.delta, reservedDelta: m.reserved_delta, reason: m.reason, ref: m.ref, note: m.note, actor: m.actor, stockAfter: m.stock_after, reservedAfter: m.reserved_after, at: m.created_at }));
}

/* ---------------- wrapping ---------------- */
const wrapView = (w) => ({ id: w.id, name: w.name, nameAr: w.name_ar, description: w.description, priceSAR: toSAR(w.price), active: !!w.active, sort: w.sort, isDefaultSeed: !!w.is_default_seed });
function listWraps(all = false) { return db.all(`SELECT * FROM wrap_options ${all ? '' : 'WHERE active = 1'} ORDER BY sort, name`).map(wrapView); }
function getWrap(id) { const w = db.one('SELECT * FROM wrap_options WHERE id = ? AND active = 1', [id]); return w || null; }
function upsertWrap(b, id) {
  const name = String(b.name || '').trim(); const price = Number(b.priceSAR);
  if (name.length < 2 || name.length > 80) return { errors: ['Name must be 2–80 characters.'] };
  if (!Number.isFinite(price) || price < 0 || price > 10000) return { errors: ['Invalid price.'] };
  const wid = id || `wrap-${require('crypto').randomUUID().slice(0, 6)}`;
  db.run(`INSERT INTO wrap_options VALUES (?,?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET name=excluded.name, name_ar=excluded.name_ar, description=excluded.description, price=excluded.price, active=excluded.active, sort=excluded.sort, is_default_seed=0`,
    [wid, name, b.nameAr ? String(b.nameAr).slice(0, 80) : null, b.description ? String(b.description).slice(0, 300) : null, toH(price), b.active === false ? 0 : 1, Number.isInteger(b.sort) ? b.sort : 0]);
  return { wrap: wrapView(db.one('SELECT * FROM wrap_options WHERE id = ?', [wid])) };
}

/* ---------------- shipping ---------------- */
const zoneView = (z) => ({ id: z.id, name: z.name, cities: J(z.cities_json, []), feeSAR: toSAR(z.fee), freeThresholdSAR: toSAR(z.free_threshold), etaDays: z.eta_days, active: !!z.active, sort: z.sort, isDefaultSeed: !!z.is_default_seed });
function listZones(all = false) { return db.all(`SELECT * FROM shipping_zones ${all ? '' : 'WHERE active = 1'} ORDER BY sort`).map(zoneView); }
const normCity = (c) => String(c || '').toLowerCase().replace(/^al[\s-]+/, '').replace(/[^a-z؀-ۿ]/g, '');
function zoneForCity(city) {
  const zones = listZones();
  const n = normCity(city);
  return zones.find((z) => z.cities.some((c) => c !== '*' && normCity(c) === n)) || zones.find((z) => z.cities.includes('*')) || null;
}
function upsertZone(b, id) {
  const name = String(b.name || '').trim(); const fee = Number(b.feeSAR);
  const free = b.freeThresholdSAR === null || b.freeThresholdSAR === '' || b.freeThresholdSAR === undefined ? null : Number(b.freeThresholdSAR);
  if (name.length < 2) return { errors: ['Zone name is required.'] };
  if (!Number.isFinite(fee) || fee < 0 || fee > 5000) return { errors: ['Invalid fee.'] };
  if (free != null && (!Number.isFinite(free) || free < 0)) return { errors: ['Invalid free-shipping threshold.'] };
  const cities = Array.isArray(b.cities) ? b.cities.map((c) => String(c).trim()).filter(Boolean).slice(0, 200) : [];
  if (!cities.length) return { errors: ['List at least one city, or * for all other cities.'] };
  const zid = id || `zone-${require('crypto').randomUUID().slice(0, 6)}`;
  db.run(`INSERT INTO shipping_zones VALUES (?,?,?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET name=excluded.name, cities_json=excluded.cities_json, fee=excluded.fee, free_threshold=excluded.free_threshold, eta_days=excluded.eta_days, active=excluded.active, sort=excluded.sort, is_default_seed=0`,
    [zid, name, JSON.stringify(cities), toH(fee), free == null ? null : toH(free), b.etaDays ? String(b.etaDays).slice(0, 20) : null, b.active === false ? 0 : 1, Number.isInteger(b.sort) ? b.sort : 0]);
  return { zone: zoneView(db.one('SELECT * FROM shipping_zones WHERE id = ?', [zid])) };
}
const providerView = (p) => ({ id: p.id, name: p.name, trackingUrl: p.tracking_url, active: !!p.active });
function listProviders() { return db.all('SELECT * FROM shipping_providers ORDER BY name').map(providerView); }
function upsertProvider(b, id) {
  const name = String(b.name || '').trim(); if (name.length < 2) return { errors: ['Name is required.'] };
  const url = b.trackingUrl ? String(b.trackingUrl).trim() : null;
  if (url && !/^https:\/\/[^\s<>"]+$/.test(url)) return { errors: ['Tracking URL must start with https:// (use {tracking} where the number goes).'] };
  const pid = id || `ship-${require('crypto').randomUUID().slice(0, 6)}`;
  db.run('INSERT INTO shipping_providers VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, tracking_url=excluded.tracking_url, active=excluded.active', [pid, name, url, b.active === false ? 0 : 1]);
  return { provider: providerView(db.one('SELECT * FROM shipping_providers WHERE id = ?', [pid])) };
}

/* ---------------- membership tiers ---------------- */
const tierView = (t) => ({ code: t.code, name: t.name, nameAr: t.name_ar, rank: t.rank, thresholdSAR: toSAR(t.threshold), discountPct: t.discount_pct, freeShipping: !!t.free_shipping,
  freeShippingMinSAR: toSAR(t.free_shipping_min), windowMonths: t.window_months, benefits: J(t.benefits_json, []), color: t.color, active: !!t.active, isDefaultSeed: !!t.is_default_seed });
function listTiers(all = false) { return db.all(`SELECT * FROM membership_tiers ${all ? '' : 'WHERE active = 1'} ORDER BY rank`).map(tierView); }
function upsertTier(b, code) {
  const c = code || String(b.code || '').toLowerCase().trim();
  if (!/^[a-z][a-z0-9_]{1,20}$/.test(c)) return { errors: ['Tier code must be 2–21 lowercase letters/digits.'] };
  const num = (x, lo, hi) => { const n = Number(x); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const thr = num(b.thresholdSAR, 0, 1e7); const pct = num(b.discountPct, 0, 50); const rank = num(b.rank, 0, 100); const win = num(b.windowMonths, 1, 120);
  if (thr == null || pct == null || rank == null || win == null) return { errors: ['Threshold (SAR), discount (0–50%), rank and qualifying window (1–120 months) are required.'] };
  const fsMin = b.freeShippingMinSAR === '' || b.freeShippingMinSAR == null ? null : num(b.freeShippingMinSAR, 0, 1e6);
  db.run(`INSERT INTO membership_tiers VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT(code) DO UPDATE SET name=excluded.name, name_ar=excluded.name_ar, rank=excluded.rank, threshold=excluded.threshold, discount_pct=excluded.discount_pct,
    free_shipping=excluded.free_shipping, free_shipping_min=excluded.free_shipping_min, window_months=excluded.window_months, benefits_json=excluded.benefits_json, color=excluded.color, active=excluded.active, is_default_seed=0`,
  [c, String(b.name || c).slice(0, 40), b.nameAr ? String(b.nameAr).slice(0, 40) : null, rank, toH(thr), pct, b.freeShipping ? 1 : 0, fsMin == null ? null : toH(fsMin), win,
    JSON.stringify(Array.isArray(b.benefits) ? b.benefits.map((x) => String(x).slice(0, 120)).slice(0, 10) : []), /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : null, b.active === false ? 0 : 1]);
  return { tier: tierView(db.one('SELECT * FROM membership_tiers WHERE code = ?', [c])) };
}

/* ---------------- promotions ---------------- */
const promoView = (p) => ({ id: p.id, code: p.code, description: p.description, type: p.type, value: p.value, minSubtotalSAR: toSAR(p.min_subtotal), startsAt: p.starts_at, endsAt: p.ends_at,
  maxUses: p.max_uses, maxUsesPerUser: p.max_uses_per_user, uses: p.uses, eligibleTiers: J(p.eligible_tiers_json, []), membersOnly: !!p.members_only, active: !!p.active, createdAt: p.created_at });
function listPromos() { return db.all('SELECT * FROM promotions ORDER BY created_at DESC').map(promoView); }
function upsertPromo(b, id) {
  const code = String(b.code || '').toUpperCase().trim();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { errors: ['Code must be 3–30 letters, digits, - or _.'] };
  if (!['percent', 'fixed', 'free_shipping'].includes(b.type)) return { errors: ['Type must be percent, fixed or free_shipping.'] };
  const value = Number(b.value || 0);
  if (b.type === 'percent' && !(value > 0 && value <= 90)) return { errors: ['Percent must be between 0 and 90.'] };
  if (b.type === 'fixed' && !(value > 0 && value <= 100000)) return { errors: ['Fixed amount must be positive (SAR).'] };
  const date = (x) => (x ? (Number.isNaN(Date.parse(x)) ? undefined : new Date(x).toISOString()) : null);
  const s = date(b.startsAt); const e = date(b.endsAt);
  if (s === undefined || e === undefined || (s && e && e <= s)) return { errors: ['Invalid start/end dates.'] };
  const maxUses = b.maxUses === '' || b.maxUses == null ? null : Number(b.maxUses);
  if (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1)) return { errors: ['Usage limit must be a positive whole number.'] };
  const perUser = b.maxUsesPerUser == null || b.maxUsesPerUser === '' ? 1 : Number(b.maxUsesPerUser);
  if (!Number.isInteger(perUser) || perUser < 1) return { errors: ['Per-customer limit must be a positive whole number.'] };
  const clash = db.one('SELECT id FROM promotions WHERE code = ?', [code]);
  if (clash && clash.id !== id) return { errors: ['That code already exists.'] };
  const pid = id || db.newId();
  db.run(`INSERT INTO promotions VALUES (?,?,?,?,?,?,?,?,?,?,COALESCE((SELECT uses FROM promotions WHERE id = ?),0),?,?,?,COALESCE((SELECT created_at FROM promotions WHERE id = ?),?))
    ON CONFLICT(id) DO UPDATE SET code=excluded.code, description=excluded.description, type=excluded.type, value=excluded.value, min_subtotal=excluded.min_subtotal, starts_at=excluded.starts_at,
    ends_at=excluded.ends_at, max_uses=excluded.max_uses, max_uses_per_user=excluded.max_uses_per_user, eligible_tiers_json=excluded.eligible_tiers_json, members_only=excluded.members_only, active=excluded.active`,
  [pid, code, b.description ? String(b.description).slice(0, 200) : null, b.type, value, toH(Number(b.minSubtotalSAR) || 0), s, e, maxUses, perUser, pid,
    JSON.stringify(Array.isArray(b.eligibleTiers) ? b.eligibleTiers.filter((x) => typeof x === 'string').slice(0, 10) : []), b.membersOnly ? 1 : 0, b.active === false ? 0 : 1, pid, now()]);
  return { promo: promoView(db.one('SELECT * FROM promotions WHERE id = ?', [pid])) };
}

/* ---------------- addresses (Saudi) ---------------- */
/** Saudi mobile numbers: 05XXXXXXXX, 5XXXXXXXX, 9665XXXXXXXX or +9665XXXXXXXX → +9665XXXXXXXX. */
function normSaudiMobile(s) {
  const d = String(s || '').replace(/[\s\-()]/g, '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  const m = d.match(/^(?:\+?966|00966|0)?(5\d{8})$/);
  return m ? `+966${m[1]}` : null;
}
const POSTAL_RE = /^\d{5}$/;
const SHORT_ADDR_RE = /^[A-Z]{4}\d{4}$/i;   // Saudi National Address short code, e.g. RRRD2929
function validateAddress(b) {
  const errors = [];
  const clean = (x, n) => String(x == null ? '' : x).trim().replace(/[<>]/g, '').slice(0, n);
  const a = { label: clean(b.label, 40) || null, name: clean(b.name, 80), phone: normSaudiMobile(b.phone), city: clean(b.city, 60), district: clean(b.district, 80) || null,
    street: clean(b.street, 160), building: clean(b.building, 20) || null, postalCode: clean(b.postalCode, 5) || null, shortAddress: clean(b.shortAddress, 8).toUpperCase() || null };
  if (a.name.length < 2) errors.push('Recipient name is required.');
  if (!a.phone) errors.push('Enter a Saudi mobile number (05XXXXXXXX).');
  if (a.city.length < 2) errors.push('City is required.');
  if (a.street.length < 3) errors.push('Street / address line is required.');
  if (a.postalCode && !POSTAL_RE.test(a.postalCode)) errors.push('Postal code must be 5 digits.');
  if (a.shortAddress && !SHORT_ADDR_RE.test(a.shortAddress)) errors.push('National Address short code looks like ABCD1234.');
  return { errors, address: a };
}
const addrView = (r) => ({ id: r.id, label: r.label, name: r.name, phone: r.phone, city: r.city, district: r.district, street: r.street, building: r.building, postalCode: r.postal_code, shortAddress: r.short_address, isDefault: !!r.is_default });
function listAddresses(userId) { return db.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC', [userId]).map(addrView); }
function getAddress(userId, id) { const r = db.one('SELECT * FROM addresses WHERE user_id = ? AND id = ?', [userId, id]); return r ? addrView(r) : null; }
function saveAddress(userId, b, id) {
  const v = validateAddress(b); if (v.errors.length) return { errors: v.errors };
  if (id && !getAddress(userId, id)) return { errors: ['Address not found.'] };
  if (!id && db.one('SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?', [userId]).n >= 20) return { errors: ['You can save up to 20 addresses.'] };
  const a = v.address; const aid = id || db.newId();
  db.tx(() => {
    const first = !db.one('SELECT id FROM addresses WHERE user_id = ?', [userId]);
    if (b.isDefault || first) db.run('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [userId]);
    if (id) db.run('UPDATE addresses SET label=?, name=?, phone=?, city=?, district=?, street=?, building=?, postal_code=?, short_address=?, is_default=CASE WHEN ? THEN 1 ELSE is_default END WHERE id=? AND user_id=?',
      [a.label, a.name, a.phone, a.city, a.district, a.street, a.building, a.postalCode, a.shortAddress, b.isDefault ? 1 : 0, id, userId]);
    else db.run('INSERT INTO addresses VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [aid, userId, a.label, a.name, a.phone, a.city, a.district, a.street, a.building, a.postalCode, a.shortAddress, (b.isDefault || first) ? 1 : 0, now()]);
  });
  return { address: getAddress(userId, aid) };
}
function deleteAddress(userId, id) { db.run('DELETE FROM addresses WHERE user_id = ? AND id = ?', [userId, id]); }

db.onUserDelete((id) => { db.run('DELETE FROM addresses WHERE user_id = ?', [id]); });

module.exports = {
  DEPARTMENTS, departmentOf, toH, toSAR, J, getSetting, setSetting, allSettings, SETTING_DEFAULTS, ensureMembershipId,
  saleActive, effectivePrice, available, stockStatus, rowToCatalogProduct, publicProduct, adminProduct, getRow, listRows, soldCounts, upsertProduct,
  adjustStock, reserve, release, commitSale, restock, movements, logMove,
  listWraps, getWrap, upsertWrap, listZones, zoneForCity, upsertZone, listProviders, upsertProvider, listTiers, upsertTier, listPromos, upsertPromo,
  normSaudiMobile, validateAddress, listAddresses, getAddress, saveAddress, deleteAddress
};
