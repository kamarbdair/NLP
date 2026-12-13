'use strict';
/**
 * Server secret used for HMACs (consent contact fingerprints, sandbox payment signatures) and for AES-256-GCM
 * encryption of TikTok OAuth tokens. Set GC_SECRET_KEY (32+ random characters) in production. Without it, a
 * random key is generated and kept in the database's meta table so restarts keep working; a warning is logged,
 * because a key stored next to the data it protects is weaker than one held in the host's secret store.
 */
const crypto = require('crypto');
const db = require('./db');

let cached = null;
function key() {
  if (cached) return cached;
  const fromEnv = String(process.env.GC_SECRET_KEY || '');
  if (fromEnv.length >= 32) { cached = crypto.createHash('sha256').update(fromEnv).digest(); return cached; }
  let row = db.one("SELECT value FROM meta WHERE key = 'generated_secret'");
  if (!row) { db.run('INSERT INTO meta VALUES (?, ?)', ['generated_secret', crypto.randomBytes(32).toString('base64')]); row = db.one("SELECT value FROM meta WHERE key = 'generated_secret'"); }
  if (process.env.NODE_ENV === 'production') console.warn(JSON.stringify({ level: 'warn', msg: 'GC_SECRET_KEY is not set; using a generated key stored in the database. Set GC_SECRET_KEY.' }));
  cached = Buffer.from(row.value, 'base64');
  return cached;
}
const hmac = (s) => crypto.createHmac('sha256', key()).update(String(s)).digest('hex');
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}
function decrypt(box) {
  const [v, iv, tag, enc] = String(box).split('.');
  if (v !== 'v1') throw new Error('bad box');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
}
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const safeEqual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
module.exports = { key, hmac, encrypt, decrypt, token, safeEqual, configured: () => String(process.env.GC_SECRET_KEY || '').length >= 32 };
