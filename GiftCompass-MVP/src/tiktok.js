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
 * 4. TikTok Login Kit + Display API (optional, needs credentials). The RECIPIENT signs in with their
 *    own TikTok account and consents to scopes user.info.basic,video.list; we then read the
 *    title/video_description of their own public videos (POST /v2/video/list/). Requires
 *    TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET and an HTTPS TIKTOK_REDIRECT_URI registered in the TikTok
 *    developer portal (TikTok rejects http://localhost redirect URIs). Without them the button is
 *    disabled and the UI says why. Liked, watched or followed content is not exposed by these scopes.
 */
const crypto = require('crypto');

const OEMBED = 'https://www.tiktok.com/oembed';
const VIDEO_URL_RE = /^https:\/\/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/(?:@[\w.-]+\/video\/\d+|v\/\d+|t\/[\w-]+|[\w-]{6,})\/?(?:\?.*)?$/i;
const PROFILE_URL_RE = /^https:\/\/(?:www\.)?tiktok\.com\/@[\w.-]+\/?(?:\?.*)?$/i;

function classifyUrl(u) {
  const s = String(u || '').trim();
  if (PROFILE_URL_RE.test(s)) return 'profile';
  if (VIDEO_URL_RE.test(s)) return 'video';
  return 'invalid';
}

/** Fetch captions for public video URLs through oEmbed. Never throws; returns per-URL status. */
async function fetchOEmbed(urls, { fetchImpl = globalThis.fetch, timeoutMs = 6000 } = {}) {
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
      out.push({ url, ok: true, text: caption.slice(0, 2200), author: typeof j.author_name === 'string' ? j.author_name : null });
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

/* ---------- Login Kit (optional) ---------- */
const sessions = new Map();   // state -> { createdAt, texts, error }; in memory only, 10-minute lifetime
function loginKitConfig() {
  const { TIKTOK_CLIENT_KEY: key, TIKTOK_CLIENT_SECRET: secret, TIKTOK_REDIRECT_URI: redirect } = process.env;
  const configured = !!(key && secret && redirect);
  return { configured, key, secret, redirect, reason: configured ? null : 'Sign in with TikTok needs TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET and an HTTPS TIKTOK_REDIRECT_URI from an approved TikTok developer app (see .env.example).' };
}
function gc() { const now = Date.now(); for (const [k, v] of sessions) if (now - v.createdAt > 10 * 60 * 1000) sessions.delete(k); }

function authorizeUrl() {
  const c = loginKitConfig();
  if (!c.configured) return null;
  gc();
  const state = crypto.randomBytes(16).toString('hex');
  sessions.set(state, { createdAt: Date.now(), texts: null, error: null });
  const q = new URLSearchParams({ client_key: c.key, response_type: 'code', scope: 'user.info.basic,video.list', redirect_uri: c.redirect, state });
  return { url: `https://www.tiktok.com/v2/auth/authorize/?${q}`, state };
}

async function handleCallback({ code, state, error }, { fetchImpl = globalThis.fetch } = {}) {
  const c = loginKitConfig();
  const s = sessions.get(state);
  if (!s) return { ok: false, error: 'This sign-in link expired or was not started here. Please try again.' };
  if (error) { s.error = `TikTok sign-in was cancelled or refused (${error}).`; return { ok: false, state, error: s.error }; }
  try {
    const tok = await fetchImpl('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, code, grant_type: 'authorization_code', redirect_uri: c.redirect })
    }).then((r) => r.json());
    if (!tok.access_token) throw new Error(tok.error_description || tok.error || 'no access token');
    const list = await fetchImpl('https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description', {
      method: 'POST', headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ max_count: 20 })
    }).then((r) => r.json());
    if (list.error && list.error.code && list.error.code !== 'ok') throw new Error(list.error.message || list.error.code);
    const videos = (list.data && list.data.videos) || [];
    s.texts = videos.map((v) => [v.title, v.video_description].filter(Boolean).join(' ').trim()).filter(Boolean);
    // The access token is used once and discarded; it is never stored.
    await fetchImpl('https://open.tiktokapis.com/v2/oauth/revoke/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, token: tok.access_token }) }).catch(() => {});
    return { ok: true, state, count: s.texts.length };
  } catch (e) {
    s.error = `Could not read videos from TikTok: ${String(e.message || e).slice(0, 120)}`;
    return { ok: false, state, error: s.error };
  }
}

function takeSession(state) {
  const s = sessions.get(state);
  if (!s) return null;
  if (s.texts || s.error) sessions.delete(state);
  return s;
}

module.exports = { fetchOEmbed, parseExport, classifyUrl, loginKitConfig, authorizeUrl, handleCallback, takeSession };
