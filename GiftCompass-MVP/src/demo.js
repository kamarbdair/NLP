/**
 * Demonstration mode (GC_DEMO=1; the Dockerfile turns it on for the public demo deployment).
 *
 * GiftCompass is publicly hosted as a DEMO, not as a trading shop. In demo mode:
 *  - every product receives DEMONSTRATION stock once (stock movement reason "demo_seed"), and products that
 *    sell down are topped up again ("demo_restock"), so visitors can always try the full ordering journey;
 *  - payments use the built-in sandbox provider: visitors choose "approve" or "decline" on a simulated payment
 *    page. No card is collected and no money moves; every such order is stored with test_mode = 1;
 *  - transactional emails are logged as "simulated" (nothing is delivered to anyone's inbox);
 *  - a shared demo admin account exists so the dashboard can be explored. Its password is NOT in this
 *    repository, only its scrypt hash. Customer contact details are masked for that account, and it cannot
 *    change its password or delete itself.
 * Set GC_DEMO=0 (and real provider keys) to run GiftCompass as a real shop; none of the above then applies.
 */
const crypto = require('crypto');
const db = require('./db');

const enabled = () => process.env.GC_DEMO === '1' || process.env.GC_DEMO === 'true';
const ADMIN_EMAIL = 'admin@giftcompass.example';
const ADMIN_HASH = process.env.GC_DEMO_ADMIN_HASH ||
  'scrypt$16384$8$1$da31MlLF9xsgBpbk7ZMB9g==$yA2fyetp/KiJP6vVr6NUS2eKF7QLUgBFMuspT42Tb9RKhKf+l2sp+JerLbVZPp3/zCOmyeSe41LnWcP6+wpfEQ==';

/** Deterministic, varied demo quantity per product: mostly 8–40, some low (2–4) so low-stock badges show. */
function demoQty(id) {
  const n = crypto.createHash('sha256').update(String(id)).digest().readUInt32BE(0);
  return n % 10 === 0 ? 2 + (n % 3) : 8 + (n % 33);
}

function seedStock() {
  const store = require('./store');
  const rows = db.all("SELECT id, stock, reserved FROM products WHERE status = 'active'");
  let n = 0;
  db.tx(() => {
    for (const r of rows) {
      // Only products whose inventory has never been touched by anyone: admin changes are never overwritten.
      if (r.stock > 0 || db.one('SELECT 1 AS x FROM stock_movements WHERE product_id = ? LIMIT 1', [r.id])) continue;
      db.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [demoQty(r.id), db.now(), r.id]);
      store.logMove(r.id, demoQty(r.id), 0, 'demo_seed', null, 'Demonstration inventory (demo mode) – not physical stock', 'demo');
      n++;
    }
  });
  return n;
}

/** Keep the demo usable: refill demo-seeded products that visitors have bought down to fewer than 2 available. */
function topUp() {
  if (!enabled()) return 0;
  const store = require('./store');
  let n = 0;
  for (const r of db.all("SELECT id, stock, reserved FROM products WHERE status = 'active' AND stock - reserved < 2")) {
    if (!db.one("SELECT 1 AS x FROM stock_movements WHERE product_id = ? AND reason = 'demo_seed' LIMIT 1", [r.id])) continue;
    const add = demoQty(r.id);
    db.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [add, db.now(), r.id]);
    store.logMove(r.id, add, 0, 'demo_restock', null, 'Demonstration inventory top-up (demo mode)', 'demo');
    n++;
  }
  return n;
}

function ensureAdmin() {
  const u = db.getUserByEmail(ADMIN_EMAIL);
  if (!u) {
    const created = db.createUser({ email: ADMIN_EMAIL, name: 'Demo Admin', passwordHash: ADMIN_HASH, role: 'admin' });
    require('./store').ensureMembershipId(created.id);
  } else if (u.role !== 'admin' || u.passwordHash !== ADMIN_HASH) db.updateUser(u.id, { role: 'admin', passwordHash: ADMIN_HASH });
}

/** Demonstration cost prices (62% of the selling price) so margins and gross profit can be shown. Runs once;
 *  only fills products with no cost price, so anything an admin enters is kept. */
function seedCosts() {
  if (db.one("SELECT value FROM meta WHERE key = 'demo_costs_seeded'")) return 0;
  const n = db.one("SELECT COUNT(*) AS n FROM products WHERE cost_price IS NULL").n;
  db.run("UPDATE products SET cost_price = CAST(ROUND(price * 0.62) AS INTEGER) WHERE cost_price IS NULL");
  db.run("INSERT OR REPLACE INTO meta VALUES ('demo_costs_seeded', ?)", [db.now()]);
  return n;
}

function init() {
  if (!enabled()) return;
  // Demo deployments use the sandbox payment provider unless real Moyasar keys are configured.
  if (!process.env.PAYMENT_PROVIDER) process.env.PAYMENT_PROVIDER = 'test';
  if (process.env.PAYMENT_PROVIDER === 'test') process.env.ALLOW_TEST_PAYMENTS = '1';
  const n = seedStock();
  seedCosts();
  ensureAdmin();
  if (n) console.log(JSON.stringify({ level: 'info', msg: `demo mode: demonstration stock added to ${n} products` }));
}

const isDemoAdmin = (u) => enabled() && !!u && u.email === ADMIN_EMAIL;
function maskEmail(e) { const [a, d] = String(e || '').split('@'); return d ? `${a.slice(0, 1)}***@${d}` : e ? '***' : e; }
function maskPhone(p) { const s = String(p || ''); return s ? `${s.slice(0, 3)}*****${s.slice(-2)}` : p; }
/** Strip personal contact details from an admin order view when the viewer is the shared demo admin. */
function maskOrder(o) {
  if (!o) return o;
  const c = o.contact || {}; const s = o.shipping || {};
  return { ...o, contact: { ...c, email: maskEmail(c.email), phone: maskPhone(c.phone) },
    shipping: { name: s.name, city: s.city, district: s.district, phone: maskPhone(s.phone), street: s.street ? '•••' : s.street, building: undefined, postalCode: s.postalCode ? '•••' : s.postalCode, additional: undefined, shortAddress: undefined },
    deliveryNotes: o.deliveryNotes ? '•••' : o.deliveryNotes };
}
function maskCustomer(c) { return c && c.email !== ADMIN_EMAIL ? { ...c, email: maskEmail(c.email), phone: maskPhone(c.phone) } : c; }

function status() { return { enabled: enabled(), adminEmail: enabled() ? ADMIN_EMAIL : null }; }

module.exports = { enabled, init, topUp, seedStock, seedCosts, demoQty, ensureAdmin, isDemoAdmin, maskOrder, maskCustomer, status, ADMIN_EMAIL };
