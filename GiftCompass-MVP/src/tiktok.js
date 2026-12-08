'use strict';
/**
 * TikTok input sources for the analyzer. What each one can and cannot access:
 *
 * 1. Pasted text (always available). Captions, hashtags or a bio the giver copies from public posts.
 *
 * 2. TikTok data export (always available). A recipient can download their own data in the TikTok
 *    app (Settings > Account > Download your data, JSON format) and choose to share the file. We read
 *    only text fields that describe content (descriptions, captions, titles, bio, hashtag names) and
 *    ignore links, dates, IPs, device data, messages and anything else.
 *
 * 3. Public video links via TikTok's official oEmbed endpoint (no key needed):
 *    GET https://www.tiktok.com/oembed?url=<video url>. Only public videos. TikTok's current
 *    documentation lists no caption field in the response (and says Embed Videos will be deprecated),
 *    so we use `title` only if TikTok returns it, and otherwise report that the caption must be pasted.
 *    Profile URLs and usernames are NOT supported: there is no authorised way to read someone's
 *    account from a username.
 *
 * 4. TikTok Login Kit + Display API (optional, needs an app approved by TikTok, or a TikTok Sandbox).
 *    The TikTok account holder signs in with TikTok (OAuth 2.0, web flow) and consents to the scopes the
 *    site requests (TIKTOK_SCOPES, by default user.info.basic,video.list). We then read:
 *      - GET  /v2/user/info/   display name and avatar (user.info.basic); bio only if user.info.profile
 *      - POST /v2/video/list/  title and description of their own PUBLIC video posts (video.list)
 *    Tokens are kept server-side only, encrypted with AES-256-GCM (TIKTOK_TOKEN_KEY), and refreshed
 *    before expiry (access token 2 h, refresh token 180 days, rotated on every refresh). None of these
 *    scopes expose likes, reposts, favourites, watch history, follows, private videos or messages.
 *    TikTok's Data Portability API (activity data) only covers users in the EEA/UK, so it is not used.
 */
const crypto = require('crypto');

const OEMBED = 'https://www.tiktok.com/oembed';
const VIDEO_URL_RE = /^https:\/\/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/(?:@[\w.-]+\/video\/\d+|v\/\d+|t\/[\w-]+|[\w-]{6,})\/?(?:\?.*)?$/i;
const PROFILE_URL_RE = /^https:\/\/(?:www\.)?tiktok\.com\/@[\w.-]+\/?(?:\?.*)?$/i;

/** TikTok video id from oEmbed (embed_product_id) or from a full /video/<id> link; null for short links TikTok did not resolve. */
function videoIdOf(url, oembed) {
  if (oembed && /^\d{1,25}$/.test(String(oembed.embed_product_id || ''))) return String(oembed.embed_product_id);
  const m = /\/video\/(\d{1,25})/.exec(String(url || ''));
  return m ? m[1] : null;
}

function classifyUrl(u) {
  const s = String(u || '').trim();
  if (PROFILE_URL_RE.test(s)) return 'profile';
  if (VIDEO_URL_RE.test(s)) return 'video';
  return 'invalid';
}

/** Fetch captions for public video URLs through oEmbed. Never throws; returns per-URL status. */
async function fetchOEmbed(urls, { fetchImpl = http, timeoutMs = 6000 } = {}) {
  const out = [];
  for (const raw of urls.slice(0, 10)) {
    const url = String(raw).trim();
    const kind = classifyUrl(url);
    if (kind === 'profile') { out.push({ url, ok: false, error: 'Profile links cannot be read: TikTok gives apps no access to an account from its URL or username. Paste captions, share a data export, or let the recipient use Sign in with TikTok.' }); continue; }
    if (kind === 'invalid') { out.push({ url, ok: false, error: 'Not a TikTok video link (expected https://www.tiktok.com/@user/video/123…).' }); continue; }
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetchImpl(`${OEMBED}?url=${encodeURIComponent(url)}`, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      clearTimeout(t);
      if (!res.ok) { out.push({ url, ok: false, error: `TikTok oEmbed answered HTTP ${res.status} (the video may be private, removed or region-restricted).` }); continue; }
      const j = await res.json();
      const caption = typeof j.title === 'string' ? j.title.trim() : '';
      if (!caption) { out.push({ url, ok: false, error: 'TikTok returned the embed but no caption text for this video. Paste the caption instead.' }); continue; }
      out.push({ url, ok: true, text: caption.slice(0, 2200), author: typeof j.author_name === 'string' ? j.author_name : null, videoId: videoIdOf(url, j) });
    } catch (e) {
      out.push({ url, ok: false, error: e.name === 'AbortError' ? 'TikTok did not respond in time.' : `Could not reach TikTok (${String(e.message || e).slice(0, 80)}).` });
    }
  }
  return out;
}

/* ---------- data export ---------- */
const TEXT_KEYS = /^(?:desc|description|caption|title|videodescription|video_description|bio|biodescription|bio_description|hashtagname|hashtag_name|text|content)$/i;
// Branches of the export we never read: private messages, comments, account/login/device/payment data.
const SKIP_BRANCH = /(?:chat|message|direct|comment|login|device|payment|purchase|\bip\b|address|email|phone|contact|search|block|follow)/i;

/** Extract content text from a TikTok "Download your data" JSON export (or any JSON). */
function parseExport(jsonText) {
  let data;
  try { data = JSON.parse(jsonText); } catch { return { ok: false, error: 'The file is not valid JSON. In TikTok choose the JSON format when you request your data.' }; }
  const texts = []; const fieldsUsed = new Set(); let visited = 0;
  const walk = (node, key, depth) => {
    if (visited++ > 200000 || depth > 14) return;
    if (key && SKIP_BRANCH.test(key) && !/^(?:hashtagname|hashtag_name)$/i.test(key)) return;
    if (Array.isArray(node)) { node.forEach((x) => walk(x, null, depth + 1)); return; }
    if (node && typeof node === 'object') { for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1); return; }
    if (typeof node === 'string' && key && TEXT_KEYS.test(key.replace(/\s+/g, ''))) {
      const s = node.trim();
      if (s.length >= 2 && !/^https?:\/\//.test(s) && !/^\d{4}-\d{2}-\d{2}/.test(s)) {
        texts.push(/hashtag/i.test(key) && !s.startsWith('#') ? `#${s}` : s); fieldsUsed.add(key);
      }
    }
  };
  walk(data, null, 0);
  const unique = [...new Set(texts)].slice(0, 300);
  if (!unique.length) return { ok: false, error: 'No caption, description, bio or hashtag text was found in this file.' };
  return { ok: true, texts: unique, fieldsUsed: [...fieldsUsed] };
}

/* ---------- Login Kit + Display API ---------- */
const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const API = 'https://open.tiktokapis.com';
const SUPPORTED_SCOPES = ['user.info.basic', 'user.info.profile', 'video.list'];
const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_MARGIN_MS = 5 * 60 * 1000;   // refresh access tokens that expire within 5 minutes
const MAX_VIDEO_PAGES = 3;                 // 3 x 20 = the 60 most recent public posts
const CALLBACK_PATH = '/auth/tiktok/callback';   // must match the route in server.js and the URI registered with TikTok
const API_TIMEOUT_MS = 8000;               // every request to TikTok (token, refresh, revoke, user info, video list)
let apiTimeoutMs = API_TIMEOUT_MS;

let http = (...a) => globalThis.fetch(...a);
/** Test seam only: lets the automated tests point the client at a local stand-in for TikTok. */
function __setFetch(fn) { http = fn || ((...a) => globalThis.fetch(...a)); }
/** Test seam only: shortens the request timeout so timeout handling can be tested quickly. */
function __setTimeoutMs(ms) { apiTimeoutMs = ms || API_TIMEOUT_MS; }

/** One request to TikTok with a hard timeout covering the response body too. Returns { res, json }. */
async function tiktokFetch(url, init) {
  const signal = AbortSignal.timeout(apiTimeoutMs);
  let res, text;
  try {
    res = await http(url, { ...init, signal });
    text = await res.text();
  } catch (e) {
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError' || signal.aborted)) throw new TikTokError('TikTok did not respond in time. Please try again.', { code: 'timeout' });
    throw new TikTokError(`Could not reach TikTok (${String((e && e.message) || e).slice(0, 80)}).`, { code: 'network' });
  }
  if (!text || !text.trim()) return { res, json: {} };   // e.g. /v2/oauth/revoke/ answers success with an empty body
  try { return { res, json: JSON.parse(text) }; } catch {
    throw new TikTokError(`TikTok returned an unexpected response (HTTP ${res.status}).`, { code: `bad_response_${res.status}` });
  }
}

let store = null;   // { get(owner), save(owner, row), remove(owner) } supplied by server.js (SQLite)
function useStore(s) { store = s; }

class TikTokError extends Error {
  constructor(message, { code = 'tiktok_error', reconnect = false, logId = null } = {}) { super(message); this.code = code; this.reconnect = reconnect; this.logId = logId; }
}

function parseScopes(str) { return String(str || '').split(',').map((s) => s.trim()).filter(Boolean); }

/**
 * The redirect URI must be exactly https://<host>/auth/tiktok/callback: https, no trailing slash, no query
 * string or fragment, no credentials, and the path our callback route serves. Returns a problem or null.
 * The message never repeats the configured value.
 */
function redirectProblem(uri) {
  let u;
  try { u = new URL(uri); } catch { return 'TIKTOK_REDIRECT_URI is not a valid absolute URL'; }
  if (u.protocol !== 'https:') return 'TIKTOK_REDIRECT_URI must use https://';
  if (u.username || u.password) return 'TIKTOK_REDIRECT_URI must not contain credentials';
  if (u.pathname !== CALLBACK_PATH) return `TIKTOK_REDIRECT_URI must use the path ${CALLBACK_PATH} exactly (no trailing slash)`;
  if (uri !== `${u.origin}${u.pathname}`) return 'TIKTOK_REDIRECT_URI must not have a query string, fragment or other extra characters';
  return null;
}

function loginKitConfig() {
  const env = process.env;
  const key = (env.TIKTOK_CLIENT_KEY || '').trim();
  const secret = (env.TIKTOK_CLIENT_SECRET || '').trim();
  const base = (env.BASE_URL || '').trim().replace(/\/$/, '');
  const redirect = (env.TIKTOK_REDIRECT_URI || (base ? `${base}${CALLBACK_PATH}` : '')).trim();
  const requested = parseScopes(env.TIKTOK_SCOPES || 'user.info.basic,video.list');
  const scopes = requested.filter((s) => SUPPORTED_SCOPES.includes(s));
  let tokenKey = null;
  try { const b = Buffer.from((env.TIKTOK_TOKEN_KEY || '').trim(), 'base64'); if (b.length === 32) tokenKey = b; } catch { /* invalid */ }
  const problems = [];
  if (!key) problems.push('TIKTOK_CLIENT_KEY is not set');
  if (!secret) problems.push('TIKTOK_CLIENT_SECRET is not set');
  if (!redirect) problems.push('TIKTOK_REDIRECT_URI (or BASE_URL) is not set');
  else { const bad = redirectProblem(redirect); if (bad) problems.push(bad); }
  if (!tokenKey) problems.push('TIKTOK_TOKEN_KEY must be 32 random bytes, base64-encoded (openssl rand -base64 32)');
  if (!scopes.includes('user.info.basic')) problems.push('TIKTOK_SCOPES must include user.info.basic');
  const unsupported = requested.filter((s) => !SUPPORTED_SCOPES.includes(s));
  if (unsupported.length) problems.push(`TIKTOK_SCOPES contains scopes GiftCompass does not use: ${unsupported.join(', ')}`);
  const configured = problems.length === 0 && !!store;
  return { configured, key, secret, redirect, scopes, tokenKey, problems,
    reason: configured ? null : 'Sign in with TikTok is not switched on for this site yet.' };
}

const TIKTOK_VARS = ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI', 'TIKTOK_TOKEN_KEY', 'TIKTOK_SCOPES'];
/**
 * Start-up summary of the Login Kit configuration, safe to log: it reports which variables are present
 * and what is wrong, but never the client key, client secret or token key values.
 */
function configReport() {
  const c = loginKitConfig();
  const present = TIKTOK_VARS.filter((k) => (process.env[k] || '').trim());
  if (c.configured) return { status: 'on', scopes: c.scopes, redirectUri: c.redirect, problems: [] };
  if (!present.length) return { status: 'off', problems: [] };
  return { status: 'incomplete', variablesSet: present, problems: c.problems };
}

/* ---- token encryption (AES-256-GCM, bound to the owning GiftCompass account) ---- */
function seal(plain, owner, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(owner));
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
}
function unseal(box, owner, key) {
  const [v, iv, tag, ct] = String(box).split('.');
  if (v !== 'v1') throw new Error('unknown token format');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64')); d.setAAD(Buffer.from(owner)); d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

/* ---- anti-forgery state: random, single use, 10 minutes, tied to the browser cookie AND the account ---- */
const pendingStates = new Map();   // state -> { owner, createdAt }
function gcStates() { const t = Date.now(); for (const [k, v] of pendingStates) if (t - v.createdAt > STATE_TTL_MS) pendingStates.delete(k); }
function safeEqual(a, b) { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

/** Start the flow for a signed-in GiftCompass account. Returns the TikTok URL and the state for the cookie. */
function startAuthorization(owner) {
  const c = loginKitConfig();
  if (!c.configured) return null;
  gcStates();
  const state = crypto.randomBytes(24).toString('base64url');
  pendingStates.set(state, { owner, createdAt: Date.now() });
  const q = new URLSearchParams({ client_key: c.key, response_type: 'code', scope: c.scopes.join(','), redirect_uri: c.redirect, state, disable_auto_auth: '1' });
  return { url: `${AUTHORIZE_URL}?${q}`, state };
}

function checkState({ state, cookieState, owner }) {
  if (!state || !cookieState || !safeEqual(state, cookieState)) return 'state_mismatch';
  const p = pendingStates.get(state);
  pendingStates.delete(state);          // single use, whatever happens next
  if (!p) return 'state_unknown';
  if (Date.now() - p.createdAt > STATE_TTL_MS) return 'state_expired';
  if (p.owner !== owner) return 'state_wrong_account';
  return null;
}

async function tokenRequest(c, params) {
  const { res, json: j } = await tiktokFetch(`${API}/v2/oauth/token/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, ...params }) });
  if (!j || !j.access_token) {
    const err = (j && j.error) || `http_${res.status}`;
    throw new TikTokError((j && j.error_description) || 'TikTok did not return an access token.', { code: err, logId: j && j.log_id, reconnect: err === 'invalid_grant' });
  }
  if (j.token_type && String(j.token_type).toLowerCase() !== 'bearer') throw new TikTokError('Unexpected token type from TikTok.', { code: 'bad_token_type' });
  return j;
}

function rowFromToken(owner, tok, c, extra = {}) {
  const now = Date.now();
  return { openId: tok.open_id, scope: parseScopes(tok.scope).join(','),
    accessTokenEnc: seal(tok.access_token, owner, c.tokenKey), accessExpiresAt: now + Number(tok.expires_in || 0) * 1000,
    refreshTokenEnc: seal(tok.refresh_token, owner, c.tokenKey), refreshExpiresAt: now + Number(tok.refresh_expires_in || 0) * 1000, ...extra };
}

/**
 * Handle TikTok's redirect: validate state, exchange the code, store tokens, read the profile.
 * Returns { ok, status } where status is a short code the page turns into a message. Never returns tokens.
 */
async function completeAuthorization({ owner, code, state, cookieState, error, errorDescription }) {
  const c = loginKitConfig();
  if (!c.configured) return { ok: false, status: 'not_configured' };
  const bad = checkState({ state, cookieState, owner });
  if (bad) return { ok: false, status: bad };
  if (error) return { ok: false, status: error === 'access_denied' ? 'denied' : 'tiktok_error', detail: `${error}${errorDescription ? `: ${errorDescription}` : ''}` };
  if (!code) return { ok: false, status: 'no_code' };
  let tok;
  try { tok = await tokenRequest(c, { code, grant_type: 'authorization_code', redirect_uri: c.redirect }); }
  catch (e) { return { ok: false, status: 'token_exchange_failed', detail: `${e.code}${e.logId ? ` (log_id ${e.logId})` : ''}` }; }
  const granted = parseScopes(tok.scope);
  if (!granted.includes('user.info.basic')) return { ok: false, status: 'scope_missing' };
  const previous = store.get(owner);
  if (previous && previous.openId !== tok.open_id) await revokeRow(owner, previous, c).catch(() => {});
  const nowIso = new Date().toISOString();
  store.save(owner, rowFromToken(owner, tok, c, { displayName: null, avatarUrl: null, connectedAt: previous && previous.openId === tok.open_id ? previous.connectedAt : nowIso, updatedAt: nowIso }));
  try { await refreshProfileCache(owner); } catch { /* the connection works even if the first profile read fails */ }
  return { ok: true, status: 'connected', scopes: granted };
}

/** Decrypt a stored token; if it cannot be decrypted (e.g. TIKTOK_TOKEN_KEY changed) drop the connection. */
function openToken(owner, box, key) {
  try { return unseal(box, owner, key); } catch {
    store.remove(owner);
    throw new TikTokError('The stored TikTok connection could not be read. Please connect again.', { code: 'token_unreadable', reconnect: true });
  }
}

const inflightRefresh = new Map();   // owner -> Promise, so concurrent requests never reuse a rotated refresh token
async function accessToken(owner, { force = false } = {}) {
  const c = loginKitConfig();
  const row = store.get(owner);
  if (!row) throw new TikTokError('No TikTok account is connected.', { code: 'not_connected', reconnect: true });
  if (!force && row.accessExpiresAt - Date.now() > REFRESH_MARGIN_MS) return openToken(owner, row.accessTokenEnc, c.tokenKey);
  if (row.refreshExpiresAt <= Date.now()) { store.remove(owner); throw new TikTokError('The TikTok connection has expired. Please connect again.', { code: 'refresh_expired', reconnect: true }); }
  if (!inflightRefresh.has(owner)) {
    inflightRefresh.set(owner, (async () => {
      try {
        const tok = await tokenRequest(c, { grant_type: 'refresh_token', refresh_token: openToken(owner, row.refreshTokenEnc, c.tokenKey) });
        store.save(owner, { ...row, ...rowFromToken(owner, tok, c), updatedAt: new Date().toISOString() });
        return tok.access_token;
      } catch (e) {
        if (e.reconnect) store.remove(owner);
        throw e;
      } finally { inflightRefresh.delete(owner); }
    })());
  }
  return inflightRefresh.get(owner);
}

/** Call a Display API endpoint with automatic refresh-and-retry on access_token_invalid. */
async function apiCall(owner, path, init = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken(owner, { force: attempt > 0 });
    const { res, json: j } = await tiktokFetch(`${API}${path}`, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
    const code = j && j.error && j.error.code;
    if (code === 'access_token_invalid' && attempt === 0) continue;
    if (code && code !== 'ok') {
      const message = code === 'rate_limit_exceeded' ? 'TikTok is busy right now. Please try again in a minute.'
        : code === 'scope_not_authorized' ? 'This TikTok account did not grant the permission needed. Disconnect and connect again to grant it.'
          : (j.error.message || code);
      throw new TikTokError(message, { code, logId: j.error.log_id, reconnect: code === 'access_token_invalid' });
    }
    if (!res.ok) throw new TikTokError(`TikTok answered HTTP ${res.status}.`, { code: `http_${res.status}` });
    const data = j.data || {};
    if (j.error && j.error.log_id) Object.defineProperty(data, '__logId', { value: String(j.error.log_id).slice(0, 80), enumerable: false });
    return data;
  }
  throw new TikTokError('TikTok rejected the access token.', { code: 'access_token_invalid' });
}

function grantedScopes(owner) { const r = store.get(owner); return r ? parseScopes(r.scope) : []; }

async function fetchProfile(owner) {
  const g = grantedScopes(owner);
  const fields = ['open_id', 'avatar_url', 'display_name', ...(g.includes('user.info.profile') ? ['bio_description', 'username'] : [])];
  const d = await apiCall(owner, `/v2/user/info/?fields=${fields.join(',')}`, { method: 'GET' });
  const u = d.user || {};
  return { openId: u.open_id || null, displayName: u.display_name || null, avatarUrl: u.avatar_url || null, username: u.username || null, bio: u.bio_description || null };
}
async function refreshProfileCache(owner) {
  const p = await fetchProfile(owner);
  const row = store.get(owner);
  if (row) store.save(owner, { ...row, displayName: p.displayName, avatarUrl: p.avatarUrl, updatedAt: new Date().toISOString() });
  return p;
}

/**
 * The user's own most recent PUBLIC posts (newest first), if video.list was granted.
 * TikTok's Display API returns only videos the account posted itself: no reposts, likes, favourites,
 * private videos or drafts (developers.tiktok.com/doc/tiktok-api-v2-video-list). Reposts are handled
 * separately (links read through oEmbed), see server.js /api/tiktok/analyze.
 * `diag` holds counts and TikTok's log id only: no tokens, ids, captions or user details.
 */
async function fetchPublicVideoTexts(owner) {
  const diag = { pages: 0, returned: 0, withText: 0, duplicates: 0, hasMore: false, logId: null };
  if (!grantedScopes(owner).includes('video.list')) return { granted: false, videos: [], diag };
  const videos = []; const seen = new Set(); let cursor;
  for (let page = 0; page < MAX_VIDEO_PAGES; page++) {
    const d = await apiCall(owner, '/v2/video/list/?fields=id,title,video_description,create_time', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 }) });
    diag.pages++; diag.hasMore = !!d.has_more; diag.logId = d.__logId || diag.logId;
    for (const v of Array.isArray(d.videos) ? d.videos : []) {
      diag.returned++;
      const id = v && v.id != null ? String(v.id) : null;
      if (id && seen.has(id)) { diag.duplicates++; continue; }
      if (id) seen.add(id);
      const t = [...new Set([v.title, v.video_description].filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].join(' — ');
      if (!t) continue;
      diag.withText++;
      videos.push({ kind: 'original', id, text: t.slice(0, 400) });
    }
    if (!d.has_more || !d.cursor) break;
    cursor = d.cursor;
  }
  return { granted: true, videos, diag };
}

/** Everything the analyzer may use from the connected account: its own public posts, plus the bio if granted. */
async function accountTexts(owner) {
  const profile = await refreshProfileCache(owner);
  const v = await fetchPublicVideoTexts(owner);
  return { bio: profile.bio || null, videos: v.videos, videoScope: v.granted, diag: v.diag };
}

function accountStatus(owner) {
  const r = store && store.get(owner);
  if (!r) return null;
  const g = parseScopes(r.scope);
  return { displayName: r.displayName, avatarUrl: /^https:\/\//.test(r.avatarUrl || '') ? r.avatarUrl : null, connectedAt: r.connectedAt, scopes: g, canReadVideos: g.includes('video.list'), canReadBio: g.includes('user.info.profile') };
}

async function revokeRow(owner, row, c) {
  let token; try { token = unseal(row.accessTokenEnc, owner, c.tokenKey); } catch { return false; }
  const { res } = await tiktokFetch(`${API}/v2/oauth/revoke/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, token }) });
  return res.ok;
}
/** Revoke at TikTok (best effort) and always delete the stored tokens. */
async function disconnect(owner) {
  const row = store && store.get(owner);
  if (!row) return { ok: true, revoked: false };
  const c = loginKitConfig();
  let revoked = false;
  if (c.key && c.secret && c.tokenKey) { try { revoked = await revokeRow(owner, row, c); } catch { revoked = false; } }
  store.remove(owner);
  return { ok: true, revoked };
}

module.exports = { videoIdOf, fetchOEmbed, parseExport, classifyUrl,
  loginKitConfig, configReport, redirectProblem, CALLBACK_PATH, API_TIMEOUT_MS, __setTimeoutMs, useStore, startAuthorization, completeAuthorization, accountStatus, accountTexts, fetchProfile, disconnect,
  TikTokError, STATE_TTL_MS, __setFetch, _internal: { seal, unseal, accessToken, pendingStates } };
