'use strict';
/**
 * Authentication: registration, login, logout, sessions, password reset.
 *
 * - Passwords: scrypt (N=16384, r=8, p=1, 64-byte key) with a random 16-byte salt per user, compared in
 *   constant time. Rules: 8–128 characters with at least one letter and one digit.
 * - Sessions: 256-bit random token in an HttpOnly, SameSite=Lax cookie (`gc_session`, Secure on HTTPS),
 *   30 days. Only the token's SHA-256 hash is stored in the database.
 * - CSRF: state-changing API requests must be JSON (`Content-Type: application/json`) and, when an Origin
 *   header is present, come from this site. Together with SameSite=Lax cookies this blocks cross-site forms.
 * - Brute force: at most 10 failed logins per IP+email per 15 minutes, and 10 registrations per IP per hour.
 * - Password reset: emailed one-time link (1 hour) when SMTP is configured (SMTP_HOST, SMTP_PORT,
 *   SMTP_USER, SMTP_PASS, MAIL_FROM). Without SMTP the reset endpoint says email is not configured;
 *   it never reveals whether an address has an account.
 */
const crypto = require('crypto');
const db = require('./db');

const COOKIE = 'gc_session';
const SESSION_DAYS = 30;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [alg, N, r, p, saltB64, keyB64] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const key = Buffer.from(keyB64, 'base64');
    const got = crypto.scryptSync(String(pw), Buffer.from(saltB64, 'base64'), key.length, { N: Number(N), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(key, got);
  } catch { return false; }
}

function normEmail(e) { return String(e || '').trim().toLowerCase(); }
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 128) return 'Password must be at most 128 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number.';
  return null;
}
function validateRegistration({ name, email, password }) {
  const errors = [];
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > 60) errors.push('Please enter your name (2–60 characters).');
  if (/[<>]/.test(n)) errors.push('Name contains invalid characters.');
  const e = normEmail(email);
  if (!EMAIL_RE.test(e)) errors.push('Please enter a valid email address.');
  const pp = passwordProblem(password); if (pp) errors.push(pp);
  return { errors, name: n, email: e };
}

/* ---------------- rate limiting (in memory) ---------------- */
const buckets = new Map();
function limited(key, max, windowMs) {
  const t = Date.now();
  const b = (buckets.get(key) || []).filter((x) => t - x < windowMs);
  buckets.set(key, b);
  if (buckets.size > 10000) for (const [k, v] of buckets) if (!v.length) buckets.delete(k);
  return b.length >= max;
}
function hit(key) { const b = buckets.get(key) || []; b.push(Date.now()); buckets.set(key, b); }
function clearHits(key) { buckets.delete(key); }

/* ---------------- cookies ---------------- */
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isHttps(req) { return req.headers['x-forwarded-proto'] === 'https' || !!(req.socket && req.socket.encrypted) || process.env.FORCE_SECURE_COOKIES === '1'; }
function sessionCookie(req, token, expires) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expires).toUTCString()}${isHttps(req) ? '; Secure' : ''}`;
}
function clearCookie(req) { return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`; }
function currentUser(req) { const t = parseCookies(req)[COOKIE]; return t ? db.sessionUser(t) : null; }
function sessionToken(req) { return parseCookies(req)[COOKIE] || null; }

/** Same-origin check for state-changing requests. */
function csrfOk(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  const ct = String(req.headers['content-type'] || '');
  if (req.method !== 'DELETE' && !ct.includes('application/json')) return false;
  const origin = req.headers.origin;
  if (!origin) return true;      // non-browser clients and same-origin navigations without Origin
  try { return new URL(origin).host === req.headers['x-forwarded-host'] || new URL(origin).host === req.headers.host; } catch { return false; }
}

function adminEmails() { return String(process.env.ADMIN_EMAILS || '').split(',').map(normEmail).filter(Boolean); }

/* ---------------- operations ---------------- */
function register(req, body) {
  const ip = clientIp(req);
  if (limited(`reg:${ip}`, 10, 3600e3)) return { status: 429, errors: ['Too many sign-ups from this network. Please try again later.'] };
  const v = validateRegistration(body || {});
  if (v.errors.length) return { status: 422, errors: v.errors };
  hit(`reg:${ip}`);
  if (db.getUserByEmail(v.email)) return { status: 409, errors: ['An account with this email already exists. Please sign in.'] };
  const role = adminEmails().includes(v.email) ? 'admin' : 'customer';
  const user = db.createUser({ email: v.email, name: v.name, passwordHash: hashPassword(body.password), role });
  const s = db.createSession(user.id, SESSION_DAYS, req.headers['user-agent']);
  db.touchLogin(user.id);
  return { status: 201, user, cookie: sessionCookie(req, s.token, s.expires) };
}

function login(req, body) {
  const email = normEmail(body && body.email);
  const key = `login:${clientIp(req)}:${email}`;
  if (limited(key, 10, 15 * 60e3)) return { status: 429, errors: ['Too many failed attempts. Please wait 15 minutes and try again.'] };
  const u = email ? db.getUserByEmail(email) : null;
  // Run scrypt even for unknown emails so response time does not reveal which emails exist.
  const ok = verifyPassword(String((body && body.password) || ''), u ? u.passwordHash : 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
  if (!u || !ok) { hit(key); return { status: 401, errors: ['Incorrect email or password.'] }; }
  clearHits(key);
  if (adminEmails().includes(u.email) && u.role !== 'admin') db.updateUser(u.id, { role: 'admin' });
  const s = db.createSession(u.id, body.remember === false ? 1 : SESSION_DAYS, req.headers['user-agent']);
  db.touchLogin(u.id);
  return { status: 200, user: db.getUser(u.id), cookie: sessionCookie(req, s.token, s.expires) };
}

function logout(req) { db.deleteSession(sessionToken(req)); return { status: 200, cookie: clearCookie(req) }; }

function changePassword(req, user, body) {
  if (require('./demo').isDemoAdmin(user)) return { status: 403, errors: ['The shared demo admin account cannot change its password.'] };
  const u = db.getUserByEmail(user.email);
  if (!verifyPassword(String((body && body.currentPassword) || ''), u.passwordHash)) return { status: 401, errors: ['Your current password is incorrect.'] };
  const pp = passwordProblem(body.newPassword); if (pp) return { status: 422, errors: [pp] };
  db.updateUser(user.id, { passwordHash: hashPassword(body.newPassword) });
  db.deleteUserSessions(user.id, sessionToken(req));     // sign out other devices
  return { status: 200 };
}

function mailConfigured() { return !!(process.env.SMTP_HOST && process.env.MAIL_FROM); }

async function forgotPassword(req, body, baseUrl) {
  if (!mailConfigured()) return { status: 503, errors: [require('./demo').enabled() ? 'This is a demo site: emails are simulated and not delivered, so password reset by email is not available. Create a new demo account instead.' : 'Password reset by email is not set up on this site yet. Please contact support.'], emailConfigured: false };
  const email = normEmail(body && body.email);
  const ip = clientIp(req);
  if (limited(`reset:${ip}`, 5, 3600e3)) return { status: 429, errors: ['Too many reset requests. Please try again later.'] };
  hit(`reset:${ip}`);
  const u = EMAIL_RE.test(email) ? db.getUserByEmail(email) : null;
  if (u) {
    const token = db.createReset(u.id);
    const link = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
    try {
      const nodemailer = require('nodemailer');
      const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
      await t.sendMail({ from: process.env.MAIL_FROM, to: u.email, subject: 'Reset your GiftCompass password',
        text: `Hi ${u.name},\n\nUse this link within one hour to choose a new GiftCompass password:\n${link}\n\nIf you did not ask for this, you can ignore this email.` });
    } catch (e) {
      console.error('Password reset email failed:', e.message);
    }
  }
  return { status: 200, message: 'If an account exists for that email, a reset link has been sent.', emailConfigured: true };
}

function resetPassword(body) {
  const pp = passwordProblem(body && body.password); if (pp) return { status: 422, errors: [pp] };
  const userId = db.consumeReset(String((body && body.token) || ''));
  if (!userId) return { status: 400, errors: ['This reset link is invalid or has expired. Please request a new one.'] };
  db.updateUser(userId, { passwordHash: hashPassword(body.password) });
  db.deleteUserSessions(userId);
  return { status: 200 };
}

/** Right-most X-Forwarded-For entry: the one appended by the hosting platform's proxy (left-most entries are client-controlled). */
function clientIp(req) { return String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop() || (req.socket && req.socket.remoteAddress) || 'unknown'; }

module.exports = { hashPassword, verifyPassword, register, login, logout, changePassword, forgotPassword, resetPassword, currentUser, sessionToken,
  csrfOk, mailConfigured, validateRegistration, passwordProblem, clearCookie, COOKIE, parseCookies, isHttps };
