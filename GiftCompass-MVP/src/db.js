'use strict';
/**
 * SQLite database (sql.js = SQLite compiled to WebAssembly; no native build needed). The database file
 * lives at GC_DB_PATH (default data/giftcompass.db; in production a persistent volume such as
 * /data/giftcompass.db). GC_DB_PATH=:memory: gives a throw-away database for tests.
 *
 * Writes are flushed to disk atomically (write temp file + rename) shortly after each change and on
 * shutdown. The app runs as a single instance, which is what sql.js requires.
 *
 * Tables (schema version tracked in `meta`, migrations applied in order on start-up):
 *   users            accounts (email, display name, scrypt password hash, role)
 *   sessions         login sessions (only a SHA-256 hash of the session token is stored)
 *   password_resets  one-time reset tokens (hashed), 1 hour lifetime
 *   recipients       saved recipient profiles ("Mum", "Sara's birthday")
 *   searches         recommendation runs (structured profile + the product ids shown)
 *   analyses         TikTok analyses: only the extracted interest profile, never the submitted text
 *   saved            wishlist
 *   cart             shopping cart lines (product id + quantity)
 *   feedback         thumbs up / down on a recommendation
 * `owner` columns hold the user id ("u:<id>") so every row belongs to exactly one account.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const initSqlJs = require('sql.js');

const DB_PATH = process.env.GC_DB_PATH || path.join(__dirname, '..', 'data', 'giftcompass.db');
let db = null;
let saveTimer = null;

const MIGRATIONS = [
  // v1: the Phase 3 research prototype tables
  `CREATE TABLE IF NOT EXISTS searches (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, created_at TEXT NOT NULL, source TEXT NOT NULL,
     method TEXT NOT NULL, profile_json TEXT NOT NULL, result_ids_json TEXT NOT NULL, analysis_id TEXT);
   CREATE TABLE IF NOT EXISTS analyses (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, created_at TEXT NOT NULL, input_methods TEXT NOT NULL,
     characters INTEGER NOT NULL, profile_json TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, search_id TEXT, product_id TEXT NOT NULL, vote INTEGER NOT NULL,
     created_at TEXT NOT NULL, UNIQUE(client_id, search_id, product_id));
   CREATE TABLE IF NOT EXISTS saved (client_id TEXT NOT NULL, product_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(client_id, product_id));
   CREATE INDEX IF NOT EXISTS idx_searches_client ON searches(client_id);
   CREATE INDEX IF NOT EXISTS idx_analyses_client ON analyses(client_id);`,
  // v2: accounts, sessions, recipients, cart (shopping site)
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
     role TEXT NOT NULL DEFAULT 'customer', created_at TEXT NOT NULL, last_login_at TEXT);
   CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, user_agent TEXT);
   CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
   CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS recipients (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, relationship TEXT, profile_json TEXT NOT NULL,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_recipients_owner ON recipients(owner);
   CREATE TABLE IF NOT EXISTS cart (owner TEXT NOT NULL, product_id TEXT NOT NULL, qty INTEGER NOT NULL, added_at TEXT NOT NULL, PRIMARY KEY(owner, product_id));
   ALTER TABLE searches ADD COLUMN recipient_id TEXT;`
];

async function init() {
  if (db) return db;
  const SQL = await initSqlJs();
  if (DB_PATH !== ':memory:' && fs.existsSync(DB_PATH)) db = new SQL.Database(fs.readFileSync(DB_PATH));
  else { if (DB_PATH !== ':memory:') fs.mkdirSync(path.dirname(DB_PATH), { recursive: true }); db = new SQL.Database(); }
  db.run('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  let version = Number((one('SELECT value FROM meta WHERE key = ?', ['schema_version']) || {}).value || 0);
  // Databases created by the research prototype have v1 tables but no meta row.
  if (version === 0 && one("SELECT name FROM sqlite_master WHERE type='table' AND name='searches'")) version = 1;
  for (let v = version; v < MIGRATIONS.length; v++) {
    for (const stmt of MIGRATIONS[v].split(';').map((x) => x.trim()).filter(Boolean)) {
      try { db.run(stmt); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
    }
    db.run('INSERT OR REPLACE INTO meta VALUES (?, ?)', ['schema_version', String(v + 1)]);
  }
  for (const [name, list] of extraMigrations) migrate(name, list);
  for (const fn of initHooks) fn();
  flush();
  return db;
}
const extraMigrations = [];
const initHooks = [];
function registerMigrations(name, list) { extraMigrations.push([name, list]); }
function onInit(fn) { initHooks.push(fn); }
function schemaVersion() { return Number((one('SELECT value FROM meta WHERE key = ?', ['schema_version']) || {}).value || 0); }

function persist() {
  if (DB_PATH === ':memory:' || !db) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 100);
}
function flush() {
  if (DB_PATH === ':memory:' || !db) return;
  clearTimeout(saveTimer);
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(db.export()));
  fs.renameSync(tmp, DB_PATH);
}

function all(sql, params = []) {
  const st = db.prepare(sql); st.bind(params);
  const rows = []; while (st.step()) rows.push(st.getAsObject());
  st.free(); return rows;
}
function one(sql, params = []) { return all(sql, params)[0] || null; }
function run(sql, params = []) { db.run(sql, params); persist(); }
/** Run fn inside one SQLite transaction. sql.js is synchronous and Node is single-threaded, so a synchronous fn
 *  cannot interleave with another request; the transaction gives all-or-nothing rollback on error. */
let inTx = false;
function tx(fn) {
  if (inTx) return fn();
  db.run('BEGIN'); inTx = true;
  try { const out = fn(); db.run('COMMIT'); inTx = false; persist(); return out; } catch (e) { inTx = false; try { db.run('ROLLBACK'); } catch { /* ignore */ } throw e; }
}
function exec(sql) { db.exec(sql); persist(); }
/** Extra migration lists keyed by name (meta key `<name>_version`). Every statement must be idempotent. */
function migrate(name, list) {
  const key = `${name}_version`;
  const version = Number((one('SELECT value FROM meta WHERE key = ?', [key]) || {}).value || 0);
  for (let v = version; v < list.length; v++) {
    for (const stmt of list[v].split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) {
      try { db.run(stmt); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
    }
    db.run('INSERT OR REPLACE INTO meta VALUES (?, ?)', [key, String(v + 1)]);
  }
  persist();
}
const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/* ---------------- users & sessions ---------------- */
function createUser({ email, name, passwordHash, role = 'customer' }) {
  const id = newId();
  run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?,?,?,?,?,?)', [id, email, name, passwordHash, role, now()]);
  return getUser(id);
}
function getUser(id) { return one('SELECT id, email, name, role, created_at AS createdAt, last_login_at AS lastLoginAt, phone, membership_id AS membershipId, lang FROM users WHERE id = ?', [id]); }
function getUserByEmail(email) { return one('SELECT id, email, name, role, password_hash AS passwordHash FROM users WHERE email = ?', [email]); }
function updateUser(id, { name, passwordHash, role }) {
  if (name != null) run('UPDATE users SET name = ? WHERE id = ?', [name, id]);
  if (passwordHash != null) run('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
  if (role != null) run('UPDATE users SET role = ? WHERE id = ?', [role, id]);
  return getUser(id);
}
function touchLogin(id) { run('UPDATE users SET last_login_at = ? WHERE id = ?', [now(), id]); }
function createSession(userId, days, userAgent) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + days * 864e5).toISOString();
  run('INSERT INTO sessions VALUES (?,?,?,?,?)', [sha256(token), userId, now(), expires, String(userAgent || '').slice(0, 200)]);
  return { token, expires };
}
function sessionUser(token) {
  if (!token) return null;
  const s = one('SELECT user_id AS userId, expires_at AS expiresAt FROM sessions WHERE token_hash = ?', [sha256(token)]);
  if (!s) return null;
  if (s.expiresAt < now()) { run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]); return null; }
  return getUser(s.userId);
}
function deleteSession(token) { if (token) run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]); }
function deleteUserSessions(userId, exceptToken) {
  if (exceptToken) run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [userId, sha256(exceptToken)]);
  else run('DELETE FROM sessions WHERE user_id = ?', [userId]);
}
function createReset(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO password_resets VALUES (?,?,?,0)', [sha256(token), userId, new Date(Date.now() + 3600e3).toISOString()]);
  return token;
}
function consumeReset(token) {
  const r = one('SELECT user_id AS userId, expires_at AS expiresAt, used FROM password_resets WHERE token_hash = ?', [sha256(token)]);
  if (!r || r.used || r.expiresAt < now()) return null;
  run('UPDATE password_resets SET used = 1 WHERE token_hash = ?', [sha256(token)]);
  return r.userId;
}
const userDeleteHooks = [];
function onUserDelete(fn) { userDeleteHooks.push(fn); }
function deleteUser(id) {
  const owner = `u:${id}`;
  const counts = deleteAll(owner);
  run('DELETE FROM sessions WHERE user_id = ?', [id]);
  run('DELETE FROM password_resets WHERE user_id = ?', [id]);
  for (const fn of userDeleteHooks) fn(id);
  run('DELETE FROM users WHERE id = ?', [id]);
  return counts;
}

/* ---------------- recipients ---------------- */
function saveRecipient(owner, { id, name, relationship, profile }) {
  const t = now();
  if (id && one('SELECT id FROM recipients WHERE id = ? AND owner = ?', [id, owner])) {
    run('UPDATE recipients SET name = ?, relationship = ?, profile_json = ?, updated_at = ? WHERE id = ? AND owner = ?', [name, relationship || null, JSON.stringify(profile), t, id, owner]);
    return id;
  }
  const nid = newId();
  run('INSERT INTO recipients VALUES (?,?,?,?,?,?,?)', [nid, owner, name, relationship || null, JSON.stringify(profile), t, t]);
  return nid;
}
function listRecipients(owner) {
  return all('SELECT * FROM recipients WHERE owner = ? ORDER BY updated_at DESC', [owner])
    .map((r) => ({ id: r.id, name: r.name, relationship: r.relationship, profile: JSON.parse(r.profile_json), createdAt: r.created_at, updatedAt: r.updated_at }));
}
function getRecipient(owner, id) { return listRecipients(owner).find((r) => r.id === id) || null; }
function deleteRecipient(owner, id) { run('DELETE FROM recipients WHERE owner = ? AND id = ?', [owner, id]); }

/* ---------------- searches & analyses ---------------- */
function addSearch({ clientId, source, method, profile, resultIds, analysisId = null, recipientId = null }) {
  const id = newId();
  run('INSERT INTO searches (id, client_id, created_at, source, method, profile_json, result_ids_json, analysis_id, recipient_id) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, clientId, now(), source, method, JSON.stringify(profile), JSON.stringify(resultIds), analysisId, recipientId]);
  return id;
}
function listSearches(clientId) {
  return all('SELECT * FROM searches WHERE client_id = ? ORDER BY created_at DESC LIMIT 50', [clientId])
    .map((r) => ({ id: r.id, createdAt: r.created_at, source: r.source, method: r.method, profile: JSON.parse(r.profile_json), resultIds: JSON.parse(r.result_ids_json), analysisId: r.analysis_id, recipientId: r.recipient_id }));
}
function getSearch(clientId, id) { return listSearches(clientId).find((s) => s.id === id) || null; }
function addAnalysis({ clientId, inputMethods, characters, profile }) {
  const id = newId();
  run('INSERT INTO analyses VALUES (?,?,?,?,?,?)', [id, clientId, now(), inputMethods.join(','), characters, JSON.stringify(profile)]);
  return id;
}
function listAnalyses(clientId) {
  return all('SELECT * FROM analyses WHERE client_id = ? ORDER BY created_at DESC LIMIT 50', [clientId])
    .map((r) => ({ id: r.id, createdAt: r.created_at, inputMethods: r.input_methods.split(','), characters: r.characters, profile: JSON.parse(r.profile_json) }));
}

/* ---------------- wishlist, cart, feedback ---------------- */
function setFeedback({ clientId, searchId, productId, vote }) {
  run(`INSERT INTO feedback VALUES (?,?,?,?,?,?) ON CONFLICT(client_id, search_id, product_id) DO UPDATE SET vote = excluded.vote, created_at = excluded.created_at`,
    [newId(), clientId, searchId || null, productId, vote, now()]);
}
function listFeedback(clientId) { return all('SELECT search_id AS searchId, product_id AS productId, vote, created_at AS createdAt FROM feedback WHERE client_id = ?', [clientId]); }
function feedbackSummary() { return all('SELECT product_id AS productId, SUM(vote = 1) AS up, SUM(vote = -1) AS down FROM feedback GROUP BY product_id'); }
function save(clientId, productId) { run('INSERT OR IGNORE INTO saved VALUES (?,?,?)', [clientId, productId, now()]); }
function unsave(clientId, productId) { run('DELETE FROM saved WHERE client_id = ? AND product_id = ?', [clientId, productId]); }
function listSaved(clientId) { return all('SELECT product_id AS productId, created_at AS createdAt FROM saved WHERE client_id = ? ORDER BY created_at DESC', [clientId]); }
function cartSet(owner, productId, qty) {
  if (qty <= 0) { run('DELETE FROM cart WHERE owner = ? AND product_id = ?', [owner, productId]); return; }
  run('INSERT INTO cart VALUES (?,?,?,?) ON CONFLICT(owner, product_id) DO UPDATE SET qty = excluded.qty', [owner, productId, qty, now()]);
}
function cartAdd(owner, productId, qty = 1) {
  const cur = one('SELECT qty FROM cart WHERE owner = ? AND product_id = ?', [owner, productId]);
  cartSet(owner, productId, Math.min(10, (cur ? cur.qty : 0) + qty));
}
function listCart(owner) { return all('SELECT product_id AS productId, qty, added_at AS addedAt FROM cart WHERE owner = ? ORDER BY added_at', [owner]); }
function clearCart(owner) { run('DELETE FROM cart WHERE owner = ?', [owner]); }

function deleteSearch(clientId, id) { run('DELETE FROM searches WHERE client_id = ? AND id = ?', [clientId, id]); run('DELETE FROM feedback WHERE client_id = ? AND search_id = ?', [clientId, id]); }
function deleteAnalysis(clientId, id) { run('DELETE FROM analyses WHERE client_id = ? AND id = ?', [clientId, id]); }
function deleteAll(owner) {
  const counts = {};
  for (const [t, col] of [['searches', 'client_id'], ['analyses', 'client_id'], ['feedback', 'client_id'], ['saved', 'client_id'], ['recipients', 'owner'], ['cart', 'owner']]) {
    counts[t] = one(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = ?`, [owner]).n;
    db.run(`DELETE FROM ${t} WHERE ${col} = ?`, [owner]);
  }
  persist();
  return counts;
}
function counts() {
  return Object.fromEntries(['users', 'sessions', 'recipients', 'searches', 'analyses', 'feedback', 'saved', 'cart'].map((t) => [t, one(`SELECT COUNT(*) AS n FROM ${t}`).n]));
}

module.exports = {
  init, flush, schemaVersion, DB_PATH, all, one, run, tx, exec, migrate, now, newId, sha256, onUserDelete, registerMigrations, onInit, isReady: () => !!db,
  createUser, getUser, getUserByEmail, updateUser, touchLogin, createSession, sessionUser, deleteSession, deleteUserSessions, createReset, consumeReset, deleteUser,
  saveRecipient, listRecipients, getRecipient, deleteRecipient,
  addSearch, listSearches, getSearch, addAnalysis, listAnalyses,
  setFeedback, listFeedback, feedbackSummary, save, unsave, listSaved, cartSet, cartAdd, listCart, clearCart,
  deleteSearch, deleteAnalysis, deleteAll, counts
};
