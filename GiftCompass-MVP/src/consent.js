'use strict';
/**
 * Recipient consent for TikTok-based gift recommendations.
 *
 *   buyer → request ─┬─ recipient has a GiftCompass account (member ID, or a verified account email)
 *                    │     → in-app notification → Grant / Decline (signed in)
 *                    └─ no account → anonymous invitation from GiftCompass by email / SMS / WhatsApp
 *                          → public consent page (no account needed to review or decline)
 *   accept → recipient chooses what to share: official TikTok Login Kit authorisation, video links, captions,
 *            their own TikTok data export, or simply picking interests
 *   → NLP analysis (raw text never stored) → recipient reviews the interest categories found
 *   → recommendations from GiftCompass inventory → buyer sees products only (never raw TikTok data)
 *
 * Privacy rules enforced here:
 *  - The recipient's email/phone is never stored. Only an HMAC fingerprint is kept, to stop duplicates and to
 *    honour declines/opt-outs. The address is used once to send the invitation and then discarded.
 *  - Tokens: 256-bit random, only SHA-256 hashes stored, expire after `consent_expiry_days`, single use.
 *  - A decline blocks further requests from that buyer to that contact; "never ask me again" blocks everyone.
 *  - Nothing is read from TikTok before the recipient has accepted; OAuth tokens are encrypted (AES-256-GCM),
 *    used once, revoked at TikTok and deleted right after the read.
 *  - Revoking deletes the derived interests and recommendations and stops all further processing.
 *  - The buyer's identity is never shown when anonymous gifting is chosen.
 */
const db = require('./db');
const store = require('./store');
const secrets = require('./secrets');
const messaging = require('./messaging');
const notify = require('./notify');
const tiktok = require('./tiktok');

db.registerMigrations('consent', [
  `CREATE TABLE IF NOT EXISTS consent_requests (id TEXT PRIMARY KEY, buyer_user_id TEXT NOT NULL, recipient_user_id TEXT, channel TEXT NOT NULL, requested_channel TEXT, contact_hash TEXT, anonymous INTEGER NOT NULL DEFAULT 1,
     buyer_label TEXT, nickname TEXT, occasion TEXT, relationship TEXT, min_budget INTEGER, max_budget INTEGER,
     token_hash TEXT UNIQUE, token_used_at TEXT, manage_hash TEXT UNIQUE, guest_hash TEXT UNIQUE, guest_expires TEXT, oauth_state_hash TEXT,
     status TEXT NOT NULL, delivery_status TEXT, delivery_error TEXT, granted_scopes TEXT, sources_json TEXT, detected_json TEXT, interests_json TEXT, recommendations_json TEXT,
     expires_at TEXT NOT NULL, viewed_at TEXT, consented_at TEXT, declined_at TEXT, revoked_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_consent_buyer ON consent_requests(buyer_user_id);
   CREATE INDEX IF NOT EXISTS idx_consent_recipient ON consent_requests(recipient_user_id);
   CREATE TABLE IF NOT EXISTS consent_blocks (contact_hash TEXT NOT NULL, buyer_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (contact_hash, buyer_user_id));
   CREATE TABLE IF NOT EXISTS tiktok_grants (consent_id TEXT PRIMARY KEY, access_token_enc TEXT, refresh_token_enc TEXT, scopes TEXT, open_id_hash TEXT, expires_at TEXT, created_at TEXT NOT NULL, revoked_at TEXT);
   ALTER TABLE users ADD COLUMN email_verified_at TEXT;
   CREATE TABLE IF NOT EXISTS email_verifications (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)`
]);

const ACTIVE = ['pending', 'viewed', 'accepted', 'analyzing', 'awaiting_review'];
const CLOSED = ['declined', 'completed', 'expired', 'revoked', 'cancelled', 'delivery_failed'];
const STATUS_LABEL = { pending: 'Waiting for a response', viewed: 'Opened, waiting for a response', accepted: 'Accepted – waiting for their interests', analyzing: 'Accepted – analysing',
  awaiting_review: 'Accepted – recipient is reviewing', completed: 'Recommendations ready', declined: 'Declined', expired: 'Expired', revoked: 'Permission withdrawn', cancelled: 'Cancelled by you',
  delivery_failed: 'Invitation could not be delivered' };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const now = () => db.now();
const sha = db.sha256;
const get = (id) => db.one('SELECT * FROM consent_requests WHERE id = ?', [id]);
function set(id, fields) { const c = Object.keys(fields); db.run(`UPDATE consent_requests SET ${c.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...c.map((k) => fields[k]), now(), id]); }

function sweep() {
  for (const r of db.all(`SELECT id, buyer_user_id FROM consent_requests WHERE status IN ('pending','viewed','accepted','analyzing','awaiting_review') AND expires_at < ?`, [now()])) {
    set(r.id, { status: 'expired', guest_hash: null, oauth_state_hash: null, detected_json: null });
    deleteGrant(r.id);
  }
}

/* ---------------- buyer side ---------------- */
function channels() {
  const ch = messaging.channelStatus();
  return { in_app: { available: true }, email: ch.email, sms: ch.sms, whatsapp: { ...ch.whatsapp, policyNote: 'WhatsApp requires the recipient’s own opt-in before a business messages them, so it is only enabled once GiftCompass has a compliant opt-in.' },
    tiktokLogin: tiktok.loginKitConfig().configured, expiryDays: Number(store.getSetting('consent_expiry_days')) };
}
function normContact(type, value) {
  if (type === 'email') { const e = String(value || '').trim().toLowerCase(); return EMAIL_RE.test(e) ? e : null; }
  if (type === 'phone') return store.normSaudiMobile(value);
  if (type === 'member') { const m = String(value || '').trim().toUpperCase().replace(/\s+/g, ''); return /^GC\d{10}$/.test(m) ? m : null; }
  return null;
}
function blocked(hash, buyerId) { return !!db.one("SELECT 1 FROM consent_blocks WHERE contact_hash = ? AND buyer_user_id IN (?, '*')", [hash, buyerId]); }

/**
 * Create a consent request. Same answer whether or not the recipient has an account (no account enumeration).
 * @returns {{status:number, errors?:string[], request?:object}}
 */
async function createRequest(buyer, b, { baseUrl }) {
  sweep();
  const type = ['member', 'email', 'phone'].includes(b.identifierType) ? b.identifierType : null;
  const contact = type && normContact(type, b.identifier);
  const errors = [];
  if (!type || !contact) errors.push(type === 'phone' ? 'Enter a Saudi mobile number (05XXXXXXXX).' : type === 'member' ? 'GiftCompass member IDs look like GC1234567890.' : 'Enter a valid email address.');
  if (b.attest !== true) errors.push('Please confirm that you know this person and that they would expect to hear from you through this contact.');
  let channel = b.channel;
  if (type === 'member') channel = 'in_app';
  else if (type === 'email') channel = 'email';
  else if (type === 'phone' && !['sms', 'whatsapp'].includes(channel)) errors.push('Choose SMS or WhatsApp for a phone number.');
  const nickname = String(b.nickname || '').replace(/[<>]/g, '').trim().slice(0, 40) || null;
  const minB = Number(b.minBudget); const maxB = Number(b.maxBudget);
  if (!(Number.isFinite(minB) && Number.isFinite(maxB) && minB >= 0 && maxB > minB && maxB <= 20000)) errors.push('Choose a budget range.');
  if (errors.length) return { status: 422, errors };

  const hash = secrets.hmac(`contact:${type === 'member' ? 'member' : type}:${contact}`);
  if (blocked(hash, buyer.id)) return { status: 409, errors: ['This person has asked not to receive gift-consent requests, so we cannot send one. You can still use the AI Gift Finder questionnaire.'] };
  if (db.one(`SELECT 1 FROM consent_requests WHERE buyer_user_id = ? AND contact_hash = ? AND status IN ('pending','viewed','accepted','analyzing','awaiting_review')`, [buyer.id, hash]))
    return { status: 409, errors: ['You already have an open request for this person.'] };
  const limit = Number(store.getSetting('consent_daily_limit_per_buyer'));
  if (db.one('SELECT COUNT(*) AS n FROM consent_requests WHERE buyer_user_id = ? AND created_at > ?', [buyer.id, new Date(Date.now() - 864e5).toISOString()]).n >= limit)
    return { status: 429, errors: [`You can send up to ${limit} consent requests per day.`] };

  // Does the recipient have an account? Member ID, or an email that the account owner has verified.
  let recipient = null;
  if (type === 'member') recipient = db.one('SELECT id, email FROM users WHERE membership_id = ?', [contact]);
  if (type === 'email') recipient = db.one('SELECT id, email FROM users WHERE email = ? AND email_verified_at IS NOT NULL', [contact]);
  if (recipient && recipient.id === buyer.id) return { status: 422, errors: ['That is your own account.'] };
  if (type === 'member' && !recipient) return { status: 404, errors: ['We could not find that GiftCompass member ID. Check it with the recipient, or invite them by email or phone.'] };
  if (!recipient) {
    const ch = messaging.channelStatus()[channel];
    if (!ch || !ch.available) return { status: 503, errors: [`Invitations by ${channel === 'sms' ? 'SMS' : channel === 'whatsapp' ? 'WhatsApp' : 'email'} are not available yet. ${channel === 'whatsapp' ? 'Try SMS or email.' : 'Try another channel, or use the questionnaire.'}`] };
  }

  const id = db.newId(); const t = now();
  const days = Number(store.getSetting('consent_expiry_days'));
  const expires = new Date(Date.now() + days * 864e5).toISOString();
  const anonymous = b.anonymous !== false;
  const buyerLabel = anonymous ? null : String(buyer.name || '').split(/\s+/)[0].slice(0, 30);
  const tok = recipient ? null : secrets.token(32);
  db.run(`INSERT INTO consent_requests (id, buyer_user_id, recipient_user_id, channel, requested_channel, contact_hash, anonymous, buyer_label, nickname, occasion, relationship, min_budget, max_budget, token_hash, status, delivery_status, expires_at, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?, ?, ?)`,
  [id, buyer.id, recipient ? recipient.id : null, recipient ? 'in_app' : channel, channel, hash, anonymous ? 1 : 0, buyerLabel, nickname, String(b.occasion || '').slice(0, 30) || null, String(b.relationship || '').slice(0, 30) || null,
    Math.round(minB), Math.round(maxB), tok ? sha(tok) : null, recipient ? 'delivered_in_app' : 'sending', expires, t, t]);

  const tpl = store.getSetting('consent_templates');
  if (recipient) {
    notify.add(recipient.id, { type: 'consent', title: tpl.in_app_title, body: tpl.in_app_body, link: `/app/consent/${id}`, data: { consentId: id } });
  } else {
    const link = `${baseUrl}/consent/${tok}`;
    const buyerLine = anonymous ? 'The person requesting this gift has chosen to remain anonymous.' : `This request comes from ${buyerLabel}, who chose to share their first name.`;
    const fill = (s) => String(s).replace(/\{\{link\}\}/g, link).replace(/\{\{buyer_line\}\}/g, buyerLine).replace(/\{\{expires\}\}/g, expires.slice(0, 10));
    let r;
    if (channel === 'email') r = await messaging.sendEmail({ to: contact, subject: tpl.email_subject, template: 'consent_invite', ref: id, text: fill(tpl.email_body),
      html: messaging.brandedHtml('Someone has a surprise planned for you!', fill(tpl.email_body).split('\n\n').filter((p) => !p.includes(link)), { href: link, label: 'Review request and give consent' }) });
    else if (channel === 'sms') r = await messaging.sendSms({ to: contact, text: fill(tpl.sms_text), template: 'consent_invite', ref: id });
    else r = await messaging.sendWhatsAppTemplate({ to: contact, params: [link], template: 'consent_invite', ref: id });
    if (r.status === 'sent' || r.status === 'outbox') set(id, { delivery_status: r.status === 'sent' ? 'sent' : 'outbox_dev' });
    else { set(id, { status: 'delivery_failed', delivery_status: r.status, delivery_error: r.error, token_hash: null }); return { status: 502, errors: ['We could not deliver the invitation. Please check the contact details or try another channel.'], request: buyerView(get(id)) }; }
  }
  return { status: 201, request: buyerView(get(id)) };
}

function recommendationsFor(r) {
  if (r.status !== 'completed' || !r.recommendations_json) return [];
  return JSON.parse(r.recommendations_json).map((x) => {
    const row = store.getRow(x.productId);
    return row && row.status === 'active' ? { product: store.publicProduct(row), reasons: x.reasons } : null;
  }).filter(Boolean);
}
function buyerView(r) {
  return { id: r.id, nickname: r.nickname, channel: r.requested_channel === 'in_app' ? 'GiftCompass account' : r.requested_channel, /* what the buyer chose; never reveals whether an email belongs to an account */ anonymous: !!r.anonymous, status: r.status, statusLabel: STATUS_LABEL[r.status] || r.status,
    occasion: r.occasion, budget: { min: r.min_budget, max: r.max_budget }, createdAt: r.created_at, expiresAt: r.expires_at, respondedAt: r.consented_at || r.declined_at || null,
    recommendations: recommendationsFor(r) };
}
function listForBuyer(userId) { sweep(); return db.all('SELECT * FROM consent_requests WHERE buyer_user_id = ? ORDER BY created_at DESC LIMIT 50', [userId]).map(buyerView); }
function cancel(userId, id) {
  const r = get(id); if (!r || r.buyer_user_id !== userId) return { status: 404, errors: ['Request not found.'] };
  if (!ACTIVE.includes(r.status)) return { status: 409, errors: ['This request is already closed.'] };
  set(id, { status: 'cancelled', token_hash: null, guest_hash: null, oauth_state_hash: null, detected_json: null });
  deleteGrant(id); notify.removeWhere('consent', 'consentId', id);
  return { status: 200 };
}

/* ---------------- recipient side ---------------- */
function recipientView(r, { withManage } = {}) {
  return { id: r.id, status: r.status, statusLabel: STATUS_LABEL[r.status] || r.status, anonymous: !!r.anonymous, from: r.anonymous ? null : r.buyer_label, occasion: r.occasion,
    expiresAt: r.expires_at, createdAt: r.created_at, consentedAt: r.consented_at, declinedAt: r.declined_at, revokedAt: r.revoked_at, completedAt: r.completed_at,
    grantedScopes: r.granted_scopes ? r.granted_scopes.split(',') : [], sources: r.sources_json ? JSON.parse(r.sources_json) : [],
    detected: r.detected_json ? JSON.parse(r.detected_json) : null, interests: r.interests_json ? JSON.parse(r.interests_json) : [],
    tiktokLogin: tiktok.loginKitConfig().configured, accountLinked: !!r.recipient_user_id, manageUrl: withManage || null,
    message: store.getSetting('consent_templates') };
}
/** Who may act as the recipient of request `id`: its account holder, or a guest holding its consent session cookie. */
function resolveRecipient(id, user, guestToken) {
  sweep();
  const r = get(id); if (!r) return null;
  if (user && r.recipient_user_id === user.id) return r;
  if (guestToken && r.guest_hash && r.guest_hash === sha(guestToken) && r.guest_expires > now()) return r;
  return null;
}
function byToken(token) {
  sweep();
  if (!token || token.length < 20) return null;
  return db.one('SELECT * FROM consent_requests WHERE token_hash = ?', [sha(token)]);
}
function publicView(token) {
  const r = byToken(token);
  if (!r) return { status: 404, errors: ['This link is not valid. It may have been mistyped, used already, or withdrawn.'] };
  if (r.token_used_at || !['pending', 'viewed'].includes(r.status)) return { status: 410, errors: [r.status === 'expired' ? 'This request has expired.' : 'This request has already been answered.'], state: r.status };
  if (!r.viewed_at) set(r.id, { viewed_at: now(), status: 'viewed' });
  return { status: 200, request: recipientView(get(r.id)) };
}

/** Accept or decline. For guests the invitation token is consumed here (single use). */
function respond(r, decision, { optOutAll, user, guest } = {}) {
  if (!['pending', 'viewed'].includes(r.status)) return { status: 409, errors: ['This request has already been answered.'] };
  if (r.expires_at < now()) return { status: 410, errors: ['This request has expired.'] };
  if (decision === 'decline') {
    db.tx(() => {
      set(r.id, { status: 'declined', declined_at: now(), token_used_at: now(), token_hash: null, guest_hash: null });
      if (r.contact_hash) {
        db.run('INSERT OR IGNORE INTO consent_blocks VALUES (?,?,?)', [r.contact_hash, r.buyer_user_id, now()]);
        if (optOutAll) db.run("INSERT OR IGNORE INTO consent_blocks VALUES (?, '*', ?)", [r.contact_hash, now()]);
      }
    });
    notify.add(r.buyer_user_id, { type: 'consent_update', title: `${r.nickname || 'Your recipient'} declined the TikTok request`, body: 'No problem – you can still find a great gift with the AI Gift Finder questionnaire.', link: '/app/gift-finder' });
    return { status: 200, request: recipientView(get(r.id)) };
  }
  if (decision !== 'accept') return { status: 422, errors: ['Choose accept or decline.'] };
  const out = { status: 200 };
  const fields = { status: 'accepted', consented_at: now(), token_used_at: now(), token_hash: null };
  if (user && !r.recipient_user_id) fields.recipient_user_id = user.id;
  if (guest) {
    const g = secrets.token(32); const m = secrets.token(24);
    Object.assign(fields, { guest_hash: sha(g), guest_expires: new Date(Date.now() + 2 * 3600e3).toISOString(), manage_hash: sha(m) });
    out.guestToken = g; out.manageToken = m;
  }
  set(r.id, fields);
  notify.add(r.buyer_user_id, { type: 'consent_update', title: `${r.nickname || 'Your recipient'} accepted your gift request`, body: 'We will let you know when their recommendations are ready.', link: '/app/gift-finder/tiktok' });
  out.request = recipientView(get(r.id));
  return out;
}

/** Recipient-provided data (captions, links, export, interests) → NLP analysis → interests for the recipient to review. */
async function submitData(r, b, catalog) {
  if (!['accepted', 'awaiting_review'].includes(r.status)) return { status: 409, errors: ['Accept the request first.'] };
  const { analyze } = require('./analyzer');
  const items = []; const sources = r.sources_json ? JSON.parse(r.sources_json) : [];
  if (typeof b.captions === 'string' && b.captions.trim()) { items.push({ source: 'pasted', text: b.captions.slice(0, 20000) }); sources.push({ type: 'captions', at: now() }); }
  if (Array.isArray(b.urls) && b.urls.length) {
    const got = await tiktok.fetchOEmbed(b.urls.filter((x) => typeof x === 'string').slice(0, 10));
    const ok = got.filter((x) => x.ok); for (const f of ok) items.push({ source: 'oembed', text: f.text });
    sources.push({ type: 'video_links', count: b.urls.length, read: ok.length, at: now() });
    if (!ok.length && !items.length) return { status: 422, errors: ['We could not read captions from those links.', ...got.map((x) => x.error).filter(Boolean).slice(0, 3)] };
  }
  if (typeof b.exportJson === 'string' && b.exportJson.trim()) {
    const ex = tiktok.parseExport(b.exportJson); if (!ex.ok) return { status: 422, errors: [ex.error] };
    items.push({ source: 'export', text: ex.texts.join('\n') }); sources.push({ type: 'data_export', segments: ex.texts.length, at: now() });
  }
  const picked = Array.isArray(b.interests) ? b.interests.filter((x) => typeof x === 'string').slice(0, 10) : [];
  if (!items.length && !picked.length) return { status: 422, errors: ['Share at least one thing: interests, captions, video links or your data file.'] };
  let detected = [];
  if (items.length) {
    const out = await analyze(items, catalog);
    if (out.ok) detected = (out.profile.interests || []).slice(0, 10);
  }
  if (picked.length) sources.push({ type: 'interests_selected', count: picked.length, at: now() });
  set(r.id, { status: 'awaiting_review', sources_json: JSON.stringify(sources), detected_json: JSON.stringify([...new Set([...detected, ...picked])]) });  // raw text is discarded here
  return { status: 200, request: recipientView(get(r.id)) };
}

/** Recipient confirms which interest categories may be used → recommendations from GiftCompass inventory. */
async function confirm(r, b, catalog) {
  if (r.status !== 'awaiting_review') return { status: 409, errors: ['There is nothing to confirm yet.'] };
  const { INTERESTS } = require('./nlp/taxonomy');
  const allowed = JSON.parse(r.detected_json || '[]');
  const interests = (Array.isArray(b.interests) ? b.interests : []).filter((x) => allowed.includes(x) && INTERESTS[x]).slice(0, 6);
  if (!interests.length) return { status: 422, errors: ['Keep at least one interest, or decline instead.'] };
  const { recommendGifts } = require('./recommender');
  const out = await recommendGifts(catalog, { relationship: r.relationship || 'friend', occasion: r.occasion || 'just_because', interests, minBudget: r.min_budget || 0, maxBudget: r.max_budget || 20000,
    styles: [], personalities: [], giftTypes: [], avoid: [] }, { method: 'hybrid', k: 8, alternatives: 4 });
  if (!out.ok) return { status: 422, errors: out.errors || ['Could not build recommendations.'] };
  const { LABELS } = require('./engine');
  const recs = out.results.map((x) => ({ productId: x.product.id,
    reasons: [...(x.matched.interests || []).map((i) => `Matches an interest they shared: ${LABELS.interests[i] || i}`), `Within your SAR ${r.min_budget}–${r.max_budget} budget`] }));
  set(r.id, { status: 'completed', completed_at: now(), interests_json: JSON.stringify(interests), recommendations_json: JSON.stringify(recs), detected_json: null, guest_hash: null });
  deleteGrant(r.id);
  notify.add(r.buyer_user_id, { type: 'consent_update', title: `Gift ideas for ${r.nickname || 'your recipient'} are ready`, body: 'They shared their interests with GiftCompass. See the gifts we picked from our store.', link: '/app/gift-finder/tiktok' });
  return { status: 200, request: recipientView(get(r.id)) };
}

/** Withdraw permission: deletes interests and recommendations, revokes any TikTok token, stops processing. */
async function revoke(r) {
  if (['declined', 'revoked', 'expired', 'cancelled'].includes(r.status)) return { status: 409, errors: ['There is no active permission to withdraw.'] };
  await revokeTikTok(r.id);
  set(r.id, { status: 'revoked', revoked_at: now(), interests_json: null, recommendations_json: null, detected_json: null, sources_json: null, guest_hash: null, oauth_state_hash: null, token_hash: null });
  notify.add(r.buyer_user_id, { type: 'consent_update', title: `${r.nickname || 'Your recipient'} withdrew their TikTok permission`, body: 'The recommendations based on their interests were removed.', link: '/app/gift-finder/tiktok' });
  return { status: 200, request: recipientView(get(r.id)) };
}
/** Erase a request entirely (recipient's right to deletion). The decline/opt-out fingerprint is kept only if they opted out. */
async function erase(r) {
  await revokeTikTok(r.id);
  db.tx(() => { db.run('DELETE FROM consent_requests WHERE id = ?', [r.id]); db.run('DELETE FROM tiktok_grants WHERE consent_id = ?', [r.id]); });
  notify.removeWhere('consent', 'consentId', r.id);
  return { status: 200 };
}
function inbox(userId) { sweep(); return db.all('SELECT * FROM consent_requests WHERE recipient_user_id = ? ORDER BY created_at DESC', [userId]).map((r) => recipientView(r)); }
function byManageToken(t) { return t ? db.one('SELECT * FROM consent_requests WHERE manage_hash = ?', [sha(t)]) : null; }

/* ---------------- TikTok Login Kit for a consent request ---------------- */
function startOAuth(r) {
  if (r.status !== 'accepted' && r.status !== 'awaiting_review') return { error: 'Accept the request before connecting TikTok.' };
  const c = tiktok.loginKitConfig(); if (!c.configured) return { error: c.reason };
  const state = `c.${secrets.token(24)}`;
  set(r.id, { oauth_state_hash: sha(state) });
  const q = new URLSearchParams({ client_key: c.key, response_type: 'code', scope: 'user.info.basic,video.list', redirect_uri: c.redirect, state });
  return { url: `https://www.tiktok.com/v2/auth/authorize/?${q}` };
}
async function finishOAuth({ code, state, error, scopes }, catalog, { fetchImpl = globalThis.fetch } = {}) {
  const r = state ? db.one('SELECT * FROM consent_requests WHERE oauth_state_hash = ?', [sha(state)]) : null;
  if (!r) return { ok: false, error: 'This TikTok authorisation was not started here or has expired.' };
  set(r.id, { oauth_state_hash: null });
  if (r.status !== 'accepted' && r.status !== 'awaiting_review') return { ok: false, id: r.id, error: 'This request is no longer active.' };
  if (error) return { ok: false, id: r.id, error: 'TikTok authorisation was cancelled. You can still share your interests another way.' };
  const c = tiktok.loginKitConfig();
  try {
    const tok = await fetchImpl('https://open.tiktokapis.com/v2/oauth/token/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, code, grant_type: 'authorization_code', redirect_uri: c.redirect }) }).then((x) => x.json());
    if (!tok.access_token) throw new Error(tok.error_description || tok.error || 'no access token');
    const granted = String(tok.scope || scopes || '').split(',').map((s) => s.trim()).filter(Boolean);
    db.run('INSERT OR REPLACE INTO tiktok_grants VALUES (?,?,?,?,?,?,?,NULL)', [r.id, secrets.encrypt(tok.access_token), tok.refresh_token ? secrets.encrypt(tok.refresh_token) : null, granted.join(','),
      tok.open_id ? secrets.hmac(`tt:${tok.open_id}`) : null, new Date(Date.now() + (Number(tok.expires_in) || 7200) * 1000).toISOString(), now()]);
    set(r.id, { granted_scopes: granted.join(',') });
    let texts = [];
    if (granted.includes('video.list')) {
      const list = await fetchImpl('https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description', { method: 'POST', headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ max_count: 20 }) }).then((x) => x.json());
      if (list.error && list.error.code && list.error.code !== 'ok') throw new Error(list.error.message || list.error.code);
      texts = ((list.data && list.data.videos) || []).map((v) => [v.title, v.video_description].filter(Boolean).join(' ').trim()).filter(Boolean);
    }
    await revokeTikTok(r.id, fetchImpl);   // one read only: revoke at TikTok and delete our encrypted copy
    const sources = r.sources_json ? JSON.parse(r.sources_json) : [];
    sources.push({ type: 'tiktok_login', scopes: granted, videosRead: texts.length, note: 'Own public videos only; TikTok does not provide reposts to apps.', at: now() });
    let detected = r.detected_json ? JSON.parse(r.detected_json) : [];
    if (texts.length) { const { analyze } = require('./analyzer'); const out = await analyze([{ source: 'loginkit', text: texts.join('\n') }], catalog); if (out.ok) detected = [...new Set([...detected, ...(out.profile.interests || [])])]; }
    set(r.id, { status: 'awaiting_review', sources_json: JSON.stringify(sources), detected_json: JSON.stringify(detected) });
    return { ok: true, id: r.id, videos: texts.length };
  } catch (e) {
    await revokeTikTok(r.id, fetchImpl);
    return { ok: false, id: r.id, error: `TikTok did not return your videos (${String(e.message).slice(0, 100)}). You can share your interests another way.` };
  }
}
async function revokeTikTok(consentId, fetchImpl = globalThis.fetch) {
  const g = db.one('SELECT * FROM tiktok_grants WHERE consent_id = ?', [consentId]);
  if (!g) return;
  if (g.access_token_enc) {
    const c = tiktok.loginKitConfig();
    try { await fetchImpl('https://open.tiktokapis.com/v2/oauth/revoke/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, token: secrets.decrypt(g.access_token_enc) }) }); } catch { /* best effort */ }
  }
  deleteGrant(consentId);
}
function deleteGrant(consentId) { db.run('DELETE FROM tiktok_grants WHERE consent_id = ?', [consentId]); }

/* ---------------- email verification (used to match in-app recipients safely) ---------------- */
async function sendVerification(user, baseUrl) {
  const t = secrets.token(32);
  db.run('DELETE FROM email_verifications WHERE user_id = ?', [user.id]);
  db.run('INSERT INTO email_verifications VALUES (?,?,?)', [sha(t), user.id, new Date(Date.now() + 48 * 3600e3).toISOString()]);
  const link = `${baseUrl}/verify-email?token=${encodeURIComponent(t)}`;
  return messaging.sendEmail({ to: user.email, subject: 'Confirm your GiftCompass email', template: 'verify_email', ref: user.id,
    text: `Hi ${user.name},\n\nPlease confirm your email address for GiftCompass:\n${link}\n\nThis link expires in 48 hours.`,
    html: messaging.brandedHtml('Confirm your email', [`Hi ${user.name},`, 'Please confirm your email address so friends can reach you for gift requests and we can send your order updates.'], { href: link, label: 'Confirm email' }) });
}
function verifyEmail(t) {
  const r = db.one('SELECT * FROM email_verifications WHERE token_hash = ?', [sha(String(t || ''))]);
  if (!r || r.expires_at < now()) return false;
  db.run('UPDATE users SET email_verified_at = ? WHERE id = ?', [now(), r.user_id]);
  db.run('DELETE FROM email_verifications WHERE user_id = ?', [r.user_id]);
  return true;
}

/* ---------------- admin ---------------- */
function adminList() {
  sweep();
  return db.all('SELECT * FROM consent_requests ORDER BY created_at DESC LIMIT 500').map((r) => ({ id: r.id, channel: r.channel, status: r.status, statusLabel: STATUS_LABEL[r.status] || r.status,
    deliveryStatus: r.delivery_status, deliveryError: r.delivery_error, anonymous: !!r.anonymous, recipientHasAccount: !!r.recipient_user_id, grantedScopes: r.granted_scopes,
    sources: r.sources_json ? JSON.parse(r.sources_json).map((s) => s.type) : [], recommendations: r.recommendations_json ? JSON.parse(r.recommendations_json).length : 0,
    createdAt: r.created_at, expiresAt: r.expires_at, consentedAt: r.consented_at, declinedAt: r.declined_at, revokedAt: r.revoked_at, completedAt: r.completed_at }));
}
function adminCounts() { return Object.fromEntries(db.all('SELECT status, COUNT(*) AS n FROM consent_requests GROUP BY status').map((r) => [r.status, r.n])); }

db.onUserDelete((id) => {
  for (const r of db.all('SELECT id FROM consent_requests WHERE buyer_user_id = ? OR recipient_user_id = ?', [id, id])) { db.run('DELETE FROM tiktok_grants WHERE consent_id = ?', [r.id]); }
  db.run('DELETE FROM consent_requests WHERE buyer_user_id = ? OR recipient_user_id = ?', [id, id]);
  db.run('DELETE FROM consent_blocks WHERE buyer_user_id = ?', [id]);
  db.run('DELETE FROM email_verifications WHERE user_id = ?', [id]);
});

module.exports = { STATUS_LABEL, channels, createRequest, listForBuyer, cancel, inbox, resolveRecipient, byToken, publicView, respond, submitData, confirm, revoke, erase, byManageToken,
  recipientView, startOAuth, finishOAuth, sendVerification, verifyEmail, adminList, adminCounts, sweep, get };
