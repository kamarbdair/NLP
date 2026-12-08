'use strict';
/* TikTok Login Kit + Display API, end to end over HTTP against a local STAND-IN for TikTok's servers.
   The stand-in is installed with tiktok.__setFetch() and exists only in this test: it lets us check every
   request GiftCompass sends (parameters, secrets, rotation) and every failure path. It does not replace a
   real Sandbox sign-in, which must still be done against TikTok before the feature is called working. */
process.env.GC_DB_PATH = ':memory:';
process.env.TIKTOK_CLIENT_KEY = 'test_client_key';
process.env.TIKTOK_CLIENT_SECRET = 'test_client_secret_DO_NOT_LEAK';
process.env.TIKTOK_REDIRECT_URI = 'https://giftcompass.example/auth/tiktok/callback';
process.env.TIKTOK_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.TIKTOK_SCOPES = 'user.info.basic,video.list';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const tiktok = require('../src/tiktok');
const { server, start } = require('../server');

let url;
const J = { 'Content-Type': 'application/json' };
let clientNo = 0;
function client() {
  const jar = {};
  const ip = `10.0.0.${++clientNo}`;   // each simulated browser gets its own address (sign-ups are rate-limited per IP)
  const cookieHeader = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const req = async (method, p, body) => {
    const res = await fetch(url + p, { method, redirect: 'manual', headers: { 'X-Forwarded-For': ip, ...(body !== undefined || method !== 'GET' ? J : {}), ...(Object.keys(jar).length ? { Cookie: cookieHeader() } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i); const v = kv.slice(i + 1); if (v) jar[k] = v; else delete jar[k]; }
    let data = null; try { data = await res.clone().json(); } catch { /* not JSON */ }
    return { status: res.status, data, res, location: res.headers.get('location'), setCookies: res.headers.getSetCookie() };
  };
  return { jar, get: (p) => req('GET', p), post: (p, b) => req('POST', p, b), del: (p) => req('DELETE', p) };
}

/* ---- stand-in for open.tiktokapis.com ---- */
const T = { hang: null, calls: [], seq: 0, refreshTokens: new Set(), accessTokens: new Set(), scope: 'user.info.basic,video.list', failRefresh: null, invalidateNextApiCall: false, videos: [], revoked: [], oembed: {} };
function issue(prefix) { const t = `${prefix}.${++T.seq}.${Math.random().toString(36).slice(2)}`; (prefix === 'rft' ? T.refreshTokens : T.accessTokens).add(t); return t; }
function tokenResponse() { return { access_token: issue('act'), expires_in: 7200, refresh_token: issue('rft'), refresh_expires_in: 15552000, open_id: 'open-id-123', scope: T.scope, token_type: 'Bearer' }; }
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => (body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)) });
async function fakeTikTok(input, init = {}) {
  const u = new URL(String(input));
  const form = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : null;
  const auth = (init.headers && init.headers.Authorization) || '';
  T.calls.push({ path: u.pathname, query: u.search, form, auth, body: typeof init.body === 'string' ? JSON.parse(init.body) : null, hasSignal: init.signal instanceof AbortSignal });
  if (T.html && T.html.test(u.pathname)) return reply(502, '<html><body>Bad gateway</body></html>');
  if (T.hang && T.hang.test(u.pathname)) {   // simulate TikTok never answering: only the caller's timeout can end this
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
  }
  if (u.origin === 'https://www.tiktok.com' && u.pathname === '/oembed') {   // TikTok's public oEmbed service
    const v = T.oembed[u.searchParams.get('url')];
    return v ? reply(200, v) : reply(404, { status_msg: 'Something went wrong' });
  }
  assert.equal(u.origin, 'https://open.tiktokapis.com', 'only TikTok API host is called');
  if (u.pathname === '/v2/oauth/token/') {
    assert.equal(init.method, 'POST'); assert.equal(init.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.equal(form.client_key, 'test_client_key'); assert.equal(form.client_secret, 'test_client_secret_DO_NOT_LEAK');
    if (form.grant_type === 'authorization_code') {
      assert.equal(form.redirect_uri, process.env.TIKTOK_REDIRECT_URI);
      if (form.code !== 'good-code') return reply(400, { error: 'invalid_grant', error_description: 'Authorization code is expired.', log_id: 'L1' });
      return reply(200, tokenResponse());
    }
    if (form.grant_type === 'refresh_token') {
      if (T.failRefresh) return reply(400, { error: T.failRefresh, error_description: 'refresh token revoked', log_id: 'L2' });
      if (!T.refreshTokens.has(form.refresh_token)) return reply(400, { error: 'invalid_grant', error_description: 'stale refresh token', log_id: 'L3' });
      T.refreshTokens.delete(form.refresh_token);   // rotation: the old refresh token dies
      return reply(200, tokenResponse());
    }
    return reply(400, { error: 'unsupported_grant_type' });
  }
  if (u.pathname === '/v2/oauth/revoke/') { T.revoked.push(form.token); T.accessTokens.delete(form.token); return reply(200, T.revokeBody); }
  const token = auth.replace(/^Bearer /, '');
  if (T.invalidateNextApiCall) { T.invalidateNextApiCall = false; return reply(401, { data: {}, error: { code: 'access_token_invalid', message: 'expired', log_id: 'L4' } }); }
  if (!T.accessTokens.has(token)) return reply(401, { data: {}, error: { code: 'access_token_invalid', message: 'bad token', log_id: 'L5' } });
  if (u.pathname === '/v2/user/info/') {
    assert.equal(init.method, 'GET');
    const fields = u.searchParams.get('fields').split(',');
    if (fields.some((f) => ['bio_description', 'username'].includes(f)) && !T.scope.includes('user.info.profile')) return reply(400, { data: {}, error: { code: 'scope_permission_missed', message: 'needs user.info.profile', log_id: 'L6' } });
    return reply(200, { data: { user: { open_id: 'open-id-123', display_name: 'Noura Tests', avatar_url: 'https://p16.tiktokcdn.example/avatar.jpeg' } }, error: { code: 'ok', message: '', log_id: 'L7' } });
  }
  if (u.pathname === '/v2/video/list/') {
    assert.equal(init.method, 'POST');
    if (!T.scope.includes('video.list')) return reply(401, { data: {}, error: { code: 'scope_not_authorized', message: 'video.list not granted', log_id: 'L8' } });
    const body = JSON.parse(init.body); assert.ok(body.max_count <= 20, 'max_count is at most 20');
    const start = body.cursor ? T.videos.findIndex((v) => v.create_time * 1000 < body.cursor) : 0;
    const page = T.videos.slice(start, start + body.max_count);
    const last = page[page.length - 1];
    return reply(200, { data: { videos: page, cursor: last ? last.create_time * 1000 : 0, has_more: start + body.max_count < T.videos.length }, error: { code: 'ok', message: '', log_id: 'L9' } });
  }
  return reply(404, { error: { code: 'not_found' } });
}

async function signedIn(name) {
  const c = client();
  const r = await c.post('/api/auth/register', { name, email: `${name.toLowerCase()}${Date.now()}${Math.random().toString(36).slice(2, 6)}@example.com`, password: 'gift1234' });
  assert.equal(r.status, 201);
  return { c, owner: `u:${r.data.user.id}` };
}
async function beginLogin(c) {
  const r = await c.get('/auth/tiktok/login');
  assert.equal(r.status, 302);
  const loc = new URL(r.location);
  return { r, loc, state: loc.searchParams.get('state') };
}
async function connect(c) {
  const { state } = await beginLogin(c);
  return c.get(`/auth/tiktok/callback?code=good-code&scopes=${encodeURIComponent(T.scope)}&state=${encodeURIComponent(state)}`);
}
const COFFEE_VIDEOS = Array.from({ length: 25 }, (_, i) => ({ id: String(9000 + i), create_time: 1760000000 - i * 3600,
  title: i % 2 ? 'Morning V60 pour over with Ethiopian beans #coffeetok' : 'Leg day at the gym, new deadlift PR #fitness', video_description: i === 3 ? 'my espresso setup tour' : '' }));

test.before(async () => { tiktok.__setFetch(fakeTikTok); await start(0); url = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { tiktok.__setFetch(null); server.close(); });
test.beforeEach(() => { tiktok.__setTimeoutMs(null); Object.assign(T, { revokeBody: {}, html: null, hang: null, calls: [], scope: 'user.info.basic,video.list', failRefresh: null, invalidateNextApiCall: false, videos: COFFEE_VIDEOS, revoked: [], oembed: {} }); });

test('configuration is validated and incomplete setups stay disabled', () => {
  const saved = { ...process.env };
  try {
    assert.equal(tiktok.loginKitConfig().configured, true);
    process.env.TIKTOK_REDIRECT_URI = 'http://giftcompass.example/auth/tiktok/callback';
    assert.equal(tiktok.loginKitConfig().configured, false, 'http redirect rejected');
    process.env.TIKTOK_REDIRECT_URI = 'https://giftcompass.example/auth/tiktok/callback?x=1';
    assert.equal(tiktok.loginKitConfig().configured, false, 'query string rejected');
    process.env.TIKTOK_REDIRECT_URI = saved.TIKTOK_REDIRECT_URI;
    process.env.TIKTOK_TOKEN_KEY = 'too-short';
    assert.ok(tiktok.loginKitConfig().problems.some((p) => /TIKTOK_TOKEN_KEY/.test(p)));
    process.env.TIKTOK_TOKEN_KEY = saved.TIKTOK_TOKEN_KEY;
    process.env.TIKTOK_SCOPES = 'video.list';
    assert.ok(tiktok.loginKitConfig().problems.some((p) => /user\.info\.basic/.test(p)));
    process.env.TIKTOK_SCOPES = 'user.info.basic,user.info.stats';
    assert.ok(tiktok.loginKitConfig().problems.some((p) => /does not use/.test(p)), 'unneeded scopes are refused');
    delete process.env.TIKTOK_REDIRECT_URI; process.env.TIKTOK_SCOPES = saved.TIKTOK_SCOPES; process.env.BASE_URL = 'https://shop.example/';
    assert.equal(tiktok.loginKitConfig().redirect, 'https://shop.example/auth/tiktok/callback', 'callback derived from BASE_URL');
  } finally { Object.assign(process.env, saved); delete process.env.BASE_URL; if (!saved.BASE_URL) delete process.env.BASE_URL; process.env.TIKTOK_REDIRECT_URI = saved.TIKTOK_REDIRECT_URI; }
});

test('login requires a GiftCompass session and sends a correct, state-protected authorization request', async () => {
  const anon = await client().get('/auth/tiktok/login');
  assert.equal(anon.status, 302); assert.match(anon.location, /^\/sign-in\?next=/);
  const { c } = await signedIn('Starter');
  const { r, loc, state } = await beginLogin(c);
  assert.equal(loc.origin + loc.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(loc.searchParams.get('client_key'), 'test_client_key');
  assert.equal(loc.searchParams.get('response_type'), 'code');
  assert.equal(loc.searchParams.get('scope'), 'user.info.basic,video.list');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://giftcompass.example/auth/tiktok/callback');
  assert.ok(state && state.length >= 32, 'long random state');
  assert.ok(!r.location.includes('secret'), 'client secret is never in the browser URL');
  const ck = r.setCookies.find((s) => s.startsWith('gc_tt_state='));
  assert.ok(ck); assert.match(ck, /HttpOnly/); assert.match(ck, /SameSite=Lax/); assert.match(ck, /Path=\/auth\/tiktok/); assert.match(ck, /Max-Age=600/);
  assert.equal(decodeURIComponent(ck.split(';')[0].split('=')[1]), state);
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
});

test('callback rejects forged, replayed, cross-account and cancelled sign-ins', async () => {
  const { c, owner } = await signedIn('Victim');
  const { state } = await beginLogin(c);
  const forged = await c.get('/auth/tiktok/callback?code=good-code&state=attacker-state');
  assert.match(forged.location, /tiktok=state_mismatch/);
  // state cookie was cleared by that response; a second attempt with the real state but no cookie also fails
  assert.match((await c.get(`/auth/tiktok/callback?code=good-code&state=${state}`)).location, /tiktok=state_mismatch/);
  // attacker who started a flow tries to get the victim's browser to finish it (login CSRF)
  const attacker = await signedIn('Attacker');
  const a = await beginLogin(attacker.c);
  c.jar.gc_tt_state = a.state;   // even if the attacker could plant both values, the account binding stops it
  assert.match((await c.get(`/auth/tiktok/callback?code=good-code&state=${a.state}`)).location, /tiktok=state_wrong_account/);
  // replay: a used state cannot be used again
  const b = await beginLogin(c);
  assert.match((await c.get(`/auth/tiktok/callback?code=good-code&state=${b.state}`)).location, /tiktok=connected/);
  c.jar.gc_tt_state = b.state;
  assert.match((await c.get(`/auth/tiktok/callback?code=good-code&state=${b.state}`)).location, /tiktok=state_unknown/);
  // cancelled at TikTok
  await tiktok.disconnect(owner);
  const d = await beginLogin(c);
  const cancelled = await c.get(`/auth/tiktok/callback?error=access_denied&error_description=user%20cancelled&state=${d.state}`);
  assert.match(cancelled.location, /tiktok=denied/); assert.equal(db.tiktokGet(owner), null);
  // expired / bad code at the token endpoint
  const e = await beginLogin(c);
  assert.match((await c.get(`/auth/tiktok/callback?code=old-code&state=${e.state}`)).location, /tiktok=token_exchange_failed/);
  assert.equal(db.tiktokGet(owner), null);
});

test('successful sign-in stores encrypted tokens server-side and exposes only the profile', async () => {
  const { c, owner } = await signedIn('Owner');
  const cb = await connect(c);
  assert.equal(cb.status, 302); assert.equal(cb.location, '/app/tiktok?tiktok=connected');
  assert.ok(cb.setCookies.some((s) => /^gc_tt_state=;/.test(s) && /Max-Age=0/.test(s)), 'state cookie cleared');
  const row = db.tiktokGet(owner);
  assert.equal(row.openId, 'open-id-123'); assert.equal(row.scope, 'user.info.basic,video.list'); assert.equal(row.displayName, 'Noura Tests');
  const issuedAccess = [...T.accessTokens].pop(); const issuedRefresh = [...T.refreshTokens].pop();
  assert.ok(!row.accessTokenEnc.includes(issuedAccess) && !row.refreshTokenEnc.includes(issuedRefresh), 'tokens are not stored in plain text');
  assert.equal(tiktok._internal.unseal(row.accessTokenEnc, owner, Buffer.from(process.env.TIKTOK_TOKEN_KEY, 'base64')), issuedAccess);
  assert.throws(() => tiktok._internal.unseal(row.accessTokenEnc, 'u:someone-else', Buffer.from(process.env.TIKTOK_TOKEN_KEY, 'base64')), 'ciphertext is bound to its account');
  const st = await c.get('/api/tiktok/status');
  assert.equal(st.data.account.displayName, 'Noura Tests'); assert.equal(st.data.account.canReadVideos, true);
  const wire = JSON.stringify(st.data);
  for (const secret of [issuedAccess, issuedRefresh, 'test_client_secret_DO_NOT_LEAK', 'open-id-123']) assert.ok(!wire.includes(secret), 'no token, secret or open_id in API responses');
  for (const f of ['/app.js', '/']) assert.ok(!(await (await fetch(url + f)).text()).includes('test_client_secret_DO_NOT_LEAK'), `secret not in ${f}`);
  const other = await signedIn('Other');
  assert.equal((await other.c.get('/api/tiktok/status')).data.account, null, 'accounts are per GiftCompass user');
});

test('public video captions feed the interest analysis (paged, newest 60 at most)', async () => {
  const { c, owner } = await signedIn('Analyst');
  await connect(c);
  T.calls = [];
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const src = a.data.sources.find((s) => s.type === 'tiktok_account');
  assert.equal(src.ok, true); assert.equal(src.originals, 25); assert.equal(a.data.content.original, 25); assert.equal(a.data.content.repost, 0);
  assert.ok(a.data.profile.interests.includes('coffee'), a.data.profile.interests.join(','));
  assert.ok(a.data.profile.interests.includes('fitness'), a.data.profile.interests.join(','));
  const lists = T.calls.filter((x) => x.path === '/v2/video/list/');
  assert.equal(lists.length, 2, 'second page fetched with the cursor'); assert.ok(lists[1].body.cursor > 0);
  assert.match(lists[0].query, /fields=id,title,video_description,create_time/);
  const info = T.calls.find((x) => x.path === '/v2/user/info/');
  assert.match(info.query, /fields=open_id,avatar_url,display_name$/, 'no fields that need unapproved scopes');
  // other input methods still work alongside
  const mixed = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true, captions: 'learning oud and arabic calligraphy' });
  assert.ok(mixed.data.sources.some((s) => s.type === 'pasted') && mixed.data.sources.some((s) => s.type === 'tiktok_account'));
  // the captions themselves are not stored
  const stored = db.listAnalyses(owner); assert.ok(stored.length >= 2); assert.ok(!JSON.stringify(stored).includes('Ethiopian'));
});

test('access tokens are refreshed before expiry, refresh tokens rotate, and the newest is persisted', async () => {
  const { c, owner } = await signedIn('Refresher');
  await connect(c);
  const first = db.tiktokGet(owner);
  db.tiktokSave(owner, { ...first, accessExpiresAt: Date.now() + 60 * 1000 });   // inside the 5-minute margin
  T.calls = [];
  // two concurrent reads must share ONE refresh (a second refresh with the rotated-out token would fail)
  const [x, y] = await Promise.all([tiktok._internal.accessToken(owner), tiktok._internal.accessToken(owner)]);
  assert.equal(x, y);
  assert.equal(T.calls.filter((k) => k.form && k.form.grant_type === 'refresh_token').length, 1);
  const second = db.tiktokGet(owner);
  assert.notEqual(second.refreshTokenEnc, first.refreshTokenEnc); assert.ok(second.accessExpiresAt > Date.now() + 3600e3);
  // next refresh uses the rotated token and succeeds (the stand-in rejects stale ones)
  db.tiktokSave(owner, { ...second, accessExpiresAt: 0 });
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 200);
  // an access token rejected mid-life is refreshed once and the call retried
  T.invalidateNextApiCall = true;
  const b = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(b.status, 200);
});

test('a revoked or expired refresh token removes the connection and asks to reconnect', async () => {
  const { c, owner } = await signedIn('Expired');
  await connect(c);
  db.tiktokSave(owner, { ...db.tiktokGet(owner), accessExpiresAt: 0 });
  T.failRefresh = 'invalid_grant';
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 422);
  const src = a.data.sources.find((s) => s.type === 'tiktok_account');
  assert.equal(src.ok, false); assert.equal(src.reconnect, true);
  assert.equal(db.tiktokGet(owner), null);
  assert.equal((await c.get('/api/tiktok/status')).data.account, null);
  // refresh token past its 180-day life: no call to TikTok, connection removed
  T.failRefresh = null; await connect(c);
  db.tiktokSave(owner, { ...db.tiktokGet(owner), accessExpiresAt: 0, refreshExpiresAt: Date.now() - 1 });
  T.calls = [];
  await assert.rejects(tiktok._internal.accessToken(owner), (e) => e.reconnect === true);
  assert.equal(T.calls.length, 0); assert.equal(db.tiktokGet(owner), null);
});

test('tokens that cannot be decrypted (rotated TIKTOK_TOKEN_KEY) drop the connection cleanly', async () => {
  const { c, owner } = await signedIn('Rotated');
  await connect(c);
  const saved = process.env.TIKTOK_TOKEN_KEY;
  process.env.TIKTOK_TOKEN_KEY = Buffer.alloc(32, 9).toString('base64');
  try {
    const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
    assert.equal(a.status, 422); assert.equal(a.data.sources[0].reconnect, true);
    assert.equal(db.tiktokGet(owner), null);
  } finally { process.env.TIKTOK_TOKEN_KEY = saved; }
});

test('only granted scopes are used: without video.list no videos are requested', async () => {
  T.scope = 'user.info.basic';
  const { c, owner } = await signedIn('BasicOnly');
  assert.match((await connect(c)).location, /tiktok=connected/);
  assert.equal(db.tiktokGet(owner).scope, 'user.info.basic');
  assert.equal((await c.get('/api/tiktok/status')).data.account.canReadVideos, false);
  T.calls = [];
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 422);
  assert.match(a.data.sources[0].error, /not granted/);
  assert.equal(T.calls.filter((k) => k.path === '/v2/video/list/').length, 0);
});

test('disconnect, delete-my-data and account deletion revoke at TikTok and delete the tokens', async () => {
  const { c, owner } = await signedIn('Leaver');
  await connect(c);
  const token = tiktok._internal.unseal(db.tiktokGet(owner).accessTokenEnc, owner, Buffer.from(process.env.TIKTOK_TOKEN_KEY, 'base64'));
  const d = await c.post('/api/tiktok/disconnect', {});
  assert.equal(d.status, 200); assert.equal(d.data.revoked, true);
  assert.deepEqual(T.revoked, [token]); assert.equal(db.tiktokGet(owner), null);
  await connect(c); T.revoked = [];
  assert.equal((await c.del('/api/my-data')).status, 200);
  assert.equal(T.revoked.length, 1); assert.equal(db.tiktokGet(owner), null);
  await connect(c); T.revoked = [];
  assert.equal((await c.del('/api/account')).status, 200);
  assert.equal(T.revoked.length, 1); assert.equal(db.tiktokGet(owner), null);
  assert.equal((await client().post('/api/tiktok/disconnect', {})).status, 401);
});

test('existing analyzer methods are unchanged and client-supplied "TikTok" text is not trusted', async () => {
  const { c } = await signedIn('Classic');
  const pasted = await c.post('/api/tiktok/analyze', { consent: true, captions: 'gym every day and protein shakes' });
  assert.equal(pasted.status, 200); assert.ok(pasted.data.profile.interests.includes('fitness'));
  const spoof = await c.post('/api/tiktok/analyze', { consent: true, sessionTexts: ['coffee coffee coffee'] });
  assert.equal(spoof.status, 422, 'the removed sessionTexts field is ignored');
  const none = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(none.status, 422); assert.match(none.data.sources[0].error, /No TikTok account is connected/);
});

/* ---------- fix 1: 8-second timeouts on every TikTok request ---------- */
test('every TikTok request carries an 8-second timeout signal', async () => {
  assert.equal(tiktok.API_TIMEOUT_MS, 8000);
  const { c } = await signedIn('Signals');
  await connect(c);                                                 // token exchange + user info
  await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });   // user info + video list
  await c.post('/api/tiktok/disconnect', {});                       // revoke
  const paths = new Set(T.calls.map((x) => x.path));
  for (const p of ['/v2/oauth/token/', '/v2/user/info/', '/v2/video/list/', '/v2/oauth/revoke/']) assert.ok(paths.has(p), `${p} was exercised`);
  assert.ok(T.calls.length > 0 && T.calls.every((x) => x.hasSignal), 'all requests have an abort signal');
});

test('a TikTok request that never answers is cut off by the timeout everywhere', async () => {
  tiktok.__setTimeoutMs(60);                       // same code path as the 8 s production timeout, shortened for the test
  const { c, owner } = await signedIn('Slow');
  // token exchange hangs -> callback still answers, with a failure status
  T.hang = /^\/v2\/oauth\/token\/$/;
  let t0 = Date.now();
  const cb = await connect(c);
  assert.match(cb.location, /tiktok=token_exchange_failed/); assert.ok(Date.now() - t0 < 3000);
  assert.equal(db.tiktokGet(owner), null);
  // connect normally, then the video list hangs -> analyze answers with a clear error
  T.hang = null; await connect(c);
  T.hang = /^\/v2\/video\/list\/$/;
  t0 = Date.now();
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 422); assert.match(a.data.sources[0].error, /did not respond in time/); assert.ok(Date.now() - t0 < 3000);
  // a refresh that hangs times out without deleting the connection (it may be a TikTok outage)
  T.hang = /^\/v2\/oauth\/token\/$/;
  db.tiktokSave(owner, { ...db.tiktokGet(owner), accessExpiresAt: 0 });
  await assert.rejects(tiktok._internal.accessToken(owner), (e) => e.code === 'timeout' && !e.reconnect);
  assert.ok(db.tiktokGet(owner), 'connection kept after a timeout');
  // revoke hangs -> disconnect and account deletion still finish and the tokens are deleted
  T.hang = /^\/v2\/oauth\/revoke\/$/;
  const d = await c.post('/api/tiktok/disconnect', {});
  assert.equal(d.status, 200); assert.equal(d.data.revoked, false); assert.equal(db.tiktokGet(owner), null);
  T.hang = null; await connect(c); T.hang = /^\/v2\/oauth\/revoke\/$/;
  assert.equal((await c.del('/api/account')).status, 200); assert.equal(db.tiktokGet(owner), null);
});

/* ---------- fix 3: exact redirect URI ---------- */
test('TIKTOK_REDIRECT_URI must be exactly https://<host>/auth/tiktok/callback', () => {
  const ok = ['https://nlp-production-fb17f7a1.up.railway.app/auth/tiktok/callback', 'https://staging.example.com:8443/auth/tiktok/callback'];
  for (const u of ok) assert.equal(tiktok.redirectProblem(u), null, u);
  const bad = {
    'https://nlp-production-fb17f7a1.up.railway.app/auth/tiktok/callback/': /no trailing slash/,
    'https://x.example/auth/tiktok/callbacks': /path \/auth\/tiktok\/callback exactly/,
    'https://x.example/callback': /path/,
    'https://x.example/app/auth/tiktok/callback': /path/,
    'https://x.example/auth/tiktok/callback?x=1': /query string/,
    'https://x.example/auth/tiktok/callback?': /query string/,
    'https://x.example/auth/tiktok/callback#top': /query string, fragment/,
    'http://x.example/auth/tiktok/callback': /https/,
    'https://user:pw@x.example/auth/tiktok/callback': /credentials/,
    'x.example/auth/tiktok/callback': /valid absolute URL/
  };
  for (const [u, re] of Object.entries(bad)) assert.match(tiktok.redirectProblem(u) || 'ACCEPTED', re, u);
  const saved = process.env.TIKTOK_REDIRECT_URI;
  try {
    process.env.TIKTOK_REDIRECT_URI = 'https://giftcompass.example/auth/tiktok/callback/';
    const c = tiktok.loginKitConfig();
    assert.equal(c.configured, false, 'a trailing slash disables the feature instead of failing at the callback');
    assert.ok(!c.problems.join(' ').includes('giftcompass.example'), 'the configured value is not echoed');
    delete process.env.TIKTOK_REDIRECT_URI; process.env.BASE_URL = 'https://shop.example/sub';
    assert.equal(tiktok.loginKitConfig().configured, false, 'a BASE_URL with a path cannot produce a valid callback');
  } finally { process.env.TIKTOK_REDIRECT_URI = saved; delete process.env.BASE_URL; }
});

/* ---------- fix 2: start-up configuration log without secrets ---------- */
test('configReport says on / off / incomplete and never contains secret values', () => {
  const saved = { ...process.env };
  try {
    const on = tiktok.configReport();
    assert.equal(on.status, 'on'); assert.deepEqual(on.scopes, ['user.info.basic', 'video.list']);
    for (const k of ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_TOKEN_KEY']) assert.ok(!JSON.stringify(on).includes(process.env[k]), `${k} value not in report`);
    process.env.TIKTOK_REDIRECT_URI = 'https://giftcompass.example/wrong';
    const inc = tiktok.configReport();
    assert.equal(inc.status, 'incomplete'); assert.ok(inc.problems.some((p) => /path/.test(p)));
    assert.ok(inc.variablesSet.includes('TIKTOK_CLIENT_SECRET'), 'reports which variables are set');
    for (const k of ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_TOKEN_KEY']) assert.ok(!JSON.stringify(inc).includes(saved[k]), `${k} value not in report`);
    for (const k of ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI', 'TIKTOK_TOKEN_KEY', 'TIKTOK_SCOPES']) delete process.env[k];
    assert.deepEqual(tiktok.configReport(), { status: 'off', problems: [] });
  } finally { Object.assign(process.env, saved); }
});

test('the server logs the TikTok configuration at start-up without secrets', async () => {
  const { spawn } = require('node:child_process');
  const path = require('node:path');
  const SECRET = 'startup_secret_value_should_never_print'; const KEY = 'startup_client_key_value';
  const TOKEN_KEY = Buffer.alloc(32, 3).toString('base64');
  const run = (extraEnv) => new Promise((resolve, reject) => {
    const env = { PATH: process.env.PATH, GC_DB_PATH: ':memory:', GC_OFFLINE: '1', GC_EMBEDDINGS: 'off', PORT: '0', ...extraEnv };
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env });
    let out = '';
    const done = () => { child.kill(); resolve(out); };
    const timer = setTimeout(() => { child.kill(); reject(new Error(`no TikTok log line:\n${out}`)); }, 15000);
    const onData = (d) => { out += d; if (/Sign in with TikTok/.test(out)) { clearTimeout(timer); setTimeout(done, 50); } };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
  });
  const off = await run({});
  assert.match(off, /"msg":"Sign in with TikTok: off \(no TIKTOK_\* variables set\)"/);
  const incomplete = await run({ TIKTOK_CLIENT_KEY: KEY, TIKTOK_CLIENT_SECRET: SECRET, TIKTOK_REDIRECT_URI: 'https://giftcompass.example/auth/tiktok/callback/' });
  const line = incomplete.split('\n').find((l) => l.includes('Sign in with TikTok'));
  const j = JSON.parse(line);
  assert.equal(j.level, 'error'); assert.match(j.msg, /configuration incomplete/);
  assert.ok(j.problems.some((p) => /TIKTOK_TOKEN_KEY/.test(p)) && j.problems.some((p) => /trailing slash/.test(p)));
  assert.deepEqual(j.variablesSet, ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI']);
  assert.ok(!incomplete.includes(SECRET) && !incomplete.includes(KEY), 'no key or secret value in the log');
  const on = await run({ TIKTOK_CLIENT_KEY: KEY, TIKTOK_CLIENT_SECRET: SECRET, TIKTOK_TOKEN_KEY: TOKEN_KEY, TIKTOK_REDIRECT_URI: 'https://giftcompass.example/auth/tiktok/callback' });
  assert.match(on, /"msg":"Sign in with TikTok: on","scopes":\["user.info.basic","video.list"\],"redirectUri":"https:\/\/giftcompass.example\/auth\/tiktok\/callback"/);
  for (const v of [SECRET, KEY, TOKEN_KEY]) assert.ok(!on.includes(v), 'no credential in the log');
});

test('empty and non-JSON TikTok responses are handled (revoke with empty body; HTML error pages)', async () => {
  const { c, owner } = await signedIn('Bodies');
  await connect(c);
  T.revokeBody = undefined;                        // TikTok documents an empty body for a successful revoke
  const d = await c.post('/api/tiktok/disconnect', {});
  assert.equal(d.data.revoked, true, 'an empty 200 body counts as revoked'); assert.equal(db.tiktokGet(owner), null);
  T.html = /^\/v2\/oauth\/token\/$/;               // e.g. a 502 HTML page from a proxy
  const { state } = await beginLogin(c);
  assert.match((await c.get(`/auth/tiktok/callback?code=good-code&state=${state}`)).location, /tiktok=token_exchange_failed/);
  T.html = null; await connect(c); T.html = /^\/v2\/video\/list\/$/;
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 422); assert.match(a.data.sources[0].error, /unexpected response \(HTTP 502\)/);
});

/* ---- original videos + reposts: one de-duplicated dataset that keeps each item's origin ---- */
const REPOST = {
  camping: 'https://www.tiktok.com/@outdoorsy/video/7400000000000000001',
  baking: 'https://www.tiktok.com/@bakes/video/7400000000000000002',
  shortLink: 'https://vm.tiktok.com/ZMabc123/',
  ownVideo: 'https://www.tiktok.com/@noura/video/9000',
  removed: 'https://www.tiktok.com/@gone/video/7400000000000000009'
};
const OEMBED = {
  [REPOST.camping]: { title: 'Weekend camping trip, hiking to the summit with my new tent #camping #hiking', author_name: 'outdoorsy', embed_product_id: '7400000000000000001' },
  [REPOST.baking]: { title: 'Sourdough bread baking tutorial, easy at home #baking', author_name: 'bakes', embed_product_id: '7400000000000000002' },
  [REPOST.shortLink]: { title: 'Sourdough bread baking tutorial, easy at home #baking', author_name: 'bakes', embed_product_id: '7400000000000000002' },
  [REPOST.ownVideo]: { title: 'Morning V60 pour over with Ethiopian beans #coffeetok', author_name: 'noura', embed_product_id: '9000' }
};
async function connectedAnalyst(name) { const s = await signedIn(name); await connect(s.c); T.oembed = OEMBED; return s; }

test('original videos only: read through video.list and labelled as originals', async () => {
  const { c, owner } = await connectedAnalyst('OriginalsOnly');
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.deepEqual({ ...a.data.content }, { original: 25, repost: 0, link: 0, duplicates: 0, repostsFromTikTokApi: false });
  assert.ok(a.data.profile.interests.includes('coffee'));
  assert.ok(db.listAnalyses(owner)[0].inputMethods.includes('tiktok_original'));
});

test('reposts only (account has no public posts): reposts are analysed and the empty video.list is explained', async () => {
  const { c, owner } = await connectedAnalyst('RepostsOnly');
  T.videos = [];
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true, repostUrls: [REPOST.camping, REPOST.baking] });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.equal(a.data.content.original, 0); assert.equal(a.data.content.repost, 2);
  const acct = a.data.sources.find((s) => s.type === 'tiktok_account');
  assert.equal(acct.ok, false); assert.equal(acct.videosReturned, 0); assert.match(acct.error, /no public videos posted by this account/); assert.match(acct.error, /Reposts/);
  assert.equal(a.data.sources.filter((s) => s.type === 'repost_link' && s.ok).length, 2);
  assert.ok(a.data.profile.interests.length > 0, 'interests found from reposts');
  const methods = db.listAnalyses(owner)[0].inputMethods;
  assert.ok(methods.includes('tiktok_repost')); assert.ok(!methods.includes('tiktok_original'));
  // the oEmbed requests carried the repost links; video.list was still asked (and returned nothing)
  assert.ok(T.calls.some((k) => k.path === '/oembed' && k.query.includes(encodeURIComponent(REPOST.camping))));
  assert.ok(T.calls.some((k) => k.path === '/v2/video/list/'));
});

test('reposts without a connected account work too', async () => {
  const { c } = await signedIn('RepostsNoAccount'); T.oembed = OEMBED;
  const a = await c.post('/api/tiktok/analyze', { consent: true, repostUrls: [REPOST.camping] });
  assert.equal(a.status, 200, JSON.stringify(a.data)); assert.equal(a.data.content.repost, 1);
});

test('original videos and reposts combined, with duplicates removed across and within sources', async () => {
  const { c } = await connectedAnalyst('Both');
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true,
    repostUrls: [REPOST.camping, REPOST.baking, REPOST.shortLink, REPOST.ownVideo, REPOST.camping], urls: [REPOST.baking] });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  // 25 originals; reposts: camping + baking (short link = same video as baking, own video 9000 already an original, camping twice)
  assert.equal(a.data.content.original, 25); assert.equal(a.data.content.repost, 2); assert.equal(a.data.content.link, 0);
  assert.equal(a.data.content.duplicates, 4);
  assert.equal(a.data.sources.filter((s) => s.duplicate).length, 4);
  assert.ok(a.data.profile.interests.includes('coffee'), 'from originals');
});

test('neither original videos nor reposts: a clear explanation, no analysis', async () => {
  const { c } = await connectedAnalyst('Nothing');
  T.videos = [];
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true });
  assert.equal(a.status, 422);
  assert.match(a.data.sources.find((s) => s.type === 'tiktok_account').error, /no public videos posted by this account/);
});

test('unavailable reposts are reported per link and do not block the rest', async () => {
  const { c } = await connectedAnalyst('Restricted');
  T.videos = [];
  const a = await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true, repostUrls: [REPOST.removed, REPOST.camping, 'https://www.tiktok.com/@someone'] });
  assert.equal(a.status, 200, JSON.stringify(a.data)); assert.equal(a.data.content.repost, 1);
  const bad = a.data.sources.filter((s) => s.type === 'repost_link' && !s.ok);
  assert.equal(bad.length, 2); assert.ok(bad.some((s) => /private, removed or region-restricted/.test(s.error))); assert.ok(bad.some((s) => /Profile links/.test(s.error)));
});

test('diagnostic log for video.list has counts and TikTok log id only: no tokens, captions or ids', async () => {
  const { c } = await connectedAnalyst('Diag');
  const lines = []; const orig = console.log; console.log = (l) => { lines.push(String(l)); };
  try { await c.post('/api/tiktok/analyze', { consent: true, tiktokAccount: true, repostUrls: [REPOST.camping] }); } finally { console.log = orig; }
  const vl = lines.map((l) => { try { return JSON.parse(l); } catch { return {}; } }).find((j) => j.msg === 'tiktok video.list');
  assert.ok(vl, lines.join('\n'));
  assert.deepEqual({ pages: vl.pages, returned: vl.returned, withText: vl.withText, hasMore: vl.hasMore, logId: vl.logId, scopeGranted: vl.scopeGranted }, { pages: 2, returned: 25, withText: 25, hasMore: false, logId: 'L9', scopeGranted: true });
  const all = lines.join('\n');
  for (const bad of ['act.', 'rft.', 'Ethiopian', 'camping trip', 'open-id-123', '9000', 'test_client_secret', 'Noura']) assert.ok(!all.includes(bad), `log leaks ${bad}`);
});
