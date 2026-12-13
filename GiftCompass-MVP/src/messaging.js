'use strict';
/**
 * Outbound messages: email, SMS and WhatsApp, each behind an official provider API selected by environment
 * variables. Every attempt is written to `message_log` with the real outcome:
 *   sent            the provider accepted the message (its id is stored)
 *   failed          the provider refused it or could not be reached (error stored)
 *   not_configured  no provider credentials: nothing was sent
 *   outbox          development only (EMAIL_TRANSPORT=outbox): written to data/outbox/, not delivered
 * The log stores a masked recipient (e.g. s***@gmail.com, +9665******12), never the full address.
 *
 * Email   EMAIL_PROVIDER=smtp   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM   (nodemailer)
 *         EMAIL_PROVIDER=resend RESEND_API_KEY, MAIL_FROM                             (POST https://api.resend.com/emails)
 *         (EMAIL_PROVIDER may be omitted: SMTP is used when SMTP_HOST is set, else Resend when RESEND_API_KEY is set.)
 * SMS     SMS_PROVIDER=twilio   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID
 *         SMS_PROVIDER=unifonic UNIFONIC_APP_SID, UNIFONIC_SENDER_ID (a sender name registered for Saudi Arabia)
 * WhatsApp WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_CONSENT_TEMPLATE (an approved template with one
 *         body parameter: the link), WHATSAPP_TEMPLATE_LANG (default en), WHATSAPP_API_VERSION (default v21.0),
 *         and WHATSAPP_OPTIN_CONFIRMED=1. WhatsApp's Business Messaging Policy requires the person's opt-in before a
 *         business starts a conversation; a gift buyer cannot give that opt-in for the recipient, so consent
 *         invitations over WhatsApp stay disabled until the business has an opt-in mechanism it has confirmed.
 */
const fs = require('fs');
const path = require('path');
const db = require('./db');

db.registerMigrations('messaging', [
  `CREATE TABLE IF NOT EXISTS message_log (id TEXT PRIMARY KEY, channel TEXT NOT NULL, provider TEXT, to_masked TEXT NOT NULL, template TEXT NOT NULL, ref TEXT, status TEXT NOT NULL,
     provider_id TEXT, error TEXT, created_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS idx_msglog_ref ON message_log(ref)`
]);

const OUTBOX = process.env.GC_OUTBOX_DIR || path.join(__dirname, '..', 'data', 'outbox');
const env = (k) => String(process.env[k] || '').trim();

function maskEmail(e) { const [u, d] = String(e).split('@'); return d ? `${u.slice(0, 1)}***@${d}` : '***'; }
function maskPhone(p) { const s = String(p); return s.length > 6 ? `${s.slice(0, 5)}${'*'.repeat(Math.max(0, s.length - 7))}${s.slice(-2)}` : '***'; }

function emailProvider() {
  const want = env('EMAIL_PROVIDER').toLowerCase();
  if (env('EMAIL_TRANSPORT') === 'outbox' && process.env.NODE_ENV !== 'production') return 'outbox';
  if ((want === 'smtp' || !want) && env('SMTP_HOST') && env('MAIL_FROM')) return 'smtp';
  if ((want === 'resend' || !want) && env('RESEND_API_KEY') && env('MAIL_FROM')) return 'resend';
  return null;
}
function smsProvider() {
  const want = env('SMS_PROVIDER').toLowerCase();
  if ((want === 'twilio' || !want) && env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && (env('TWILIO_FROM') || env('TWILIO_MESSAGING_SERVICE_SID'))) return 'twilio';
  if ((want === 'unifonic' || !want) && env('UNIFONIC_APP_SID') && env('UNIFONIC_SENDER_ID')) return 'unifonic';
  return null;
}
function whatsappProvider() {
  return env('WHATSAPP_TOKEN') && env('WHATSAPP_PHONE_NUMBER_ID') && env('WHATSAPP_CONSENT_TEMPLATE') && env('WHATSAPP_OPTIN_CONFIRMED') === '1' ? 'meta' : null;
}
function channelStatus() {
  return {
    email: { available: !!emailProvider(), provider: emailProvider(), needs: emailProvider() ? [] : ['SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS + MAIL_FROM, or RESEND_API_KEY + MAIL_FROM'] },
    sms: { available: !!smsProvider(), provider: smsProvider(), needs: smsProvider() ? [] : ['TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID), or UNIFONIC_APP_SID + UNIFONIC_SENDER_ID'] },
    whatsapp: { available: !!whatsappProvider(), provider: whatsappProvider(), needs: whatsappProvider() ? [] : ['WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_CONSENT_TEMPLATE (approved template) + WHATSAPP_OPTIN_CONFIRMED=1 once a policy-compliant opt-in exists'] }
  };
}

function log(channel, provider, to, template, ref, status, providerId, error) {
  const masked = channel === 'email' ? maskEmail(to) : maskPhone(to);
  db.run('INSERT INTO message_log VALUES (?,?,?,?,?,?,?,?,?,?)', [db.newId(), channel, provider, masked, template, ref || null, status, providerId || null, error ? String(error).slice(0, 300) : null, db.now()]);
  return { status, providerId: providerId || null, error: error || null, provider };
}

async function httpJson(url, opts, timeoutMs = 10000) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await (module.exports._fetch || globalThis.fetch)(url, { ...opts, signal: ctrl.signal });
    let body = null; const text = await res.text(); try { body = JSON.parse(text); } catch { body = text; }
    return { ok: res.ok, status: res.status, body };
  } finally { clearTimeout(t); }
}

/** Send an email. Returns { status: 'sent'|'failed'|'not_configured'|'outbox', ... } — never throws. */
async function sendEmail({ to, subject, text, html, template, ref }) {
  const p = emailProvider();
  if (!p && require('./demo').enabled()) return log('email', 'demo', to, template, ref, 'simulated', null, 'Demo mode: email simulated, not delivered');
  if (!p) return log('email', null, to, template, ref, 'not_configured', null, 'No email provider configured');
  try {
    if (p === 'outbox') {
      fs.mkdirSync(OUTBOX, { recursive: true });
      const file = path.join(OUTBOX, `${Date.now()}-${template}-${Math.random().toString(36).slice(2, 8)}.json`);
      fs.writeFileSync(file, JSON.stringify({ to, subject, text, template, ref }, null, 2));
      return log('email', 'outbox', to, template, ref, 'outbox', path.basename(file), null);
    }
    if (p === 'smtp') {
      const nodemailer = require('nodemailer');
      const tr = nodemailer.createTransport({ host: env('SMTP_HOST'), port: Number(env('SMTP_PORT') || 587), secure: Number(env('SMTP_PORT')) === 465,
        auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: process.env.SMTP_PASS } : undefined });
      const info = await tr.sendMail({ from: env('MAIL_FROM'), to, subject, text, html });
      return log('email', 'smtp', to, template, ref, 'sent', info.messageId, null);
    }
    const r = await httpJson('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('MAIL_FROM'), to: [to], subject, text, html }) });
    if (!r.ok) return log('email', 'resend', to, template, ref, 'failed', null, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    return log('email', 'resend', to, template, ref, 'sent', r.body && r.body.id, null);
  } catch (e) { return log('email', p, to, template, ref, 'failed', null, e.message); }
}

async function sendSms({ to, text, template, ref }) {
  const p = smsProvider();
  if (!p) return log('sms', null, to, template, ref, 'not_configured', null, 'No SMS provider configured');
  try {
    if (p === 'twilio') {
      const form = new URLSearchParams({ To: to, Body: text });
      if (env('TWILIO_MESSAGING_SERVICE_SID')) form.set('MessagingServiceSid', env('TWILIO_MESSAGING_SERVICE_SID')); else form.set('From', env('TWILIO_FROM'));
      const r = await httpJson(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env('TWILIO_ACCOUNT_SID'))}/Messages.json`, { method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${env('TWILIO_ACCOUNT_SID')}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
      if (!r.ok) return log('sms', 'twilio', to, template, ref, 'failed', null, `HTTP ${r.status}: ${(r.body && r.body.message) || ''}`);
      return log('sms', 'twilio', to, template, ref, 'sent', r.body && r.body.sid, null);
    }
    const form = new URLSearchParams({ AppSid: env('UNIFONIC_APP_SID'), SenderID: env('UNIFONIC_SENDER_ID'), Recipient: to.replace(/^\+/, ''), Body: text });
    const r = await httpJson('https://el.cloud.unifonic.com/rest/SMS/messages', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    if (!r.ok || (r.body && r.body.success === false)) return log('sms', 'unifonic', to, template, ref, 'failed', null, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    return log('sms', 'unifonic', to, template, ref, 'sent', r.body && r.body.data && String(r.body.data.MessageID || ''), null);
  } catch (e) { return log('sms', p, to, template, ref, 'failed', null, e.message); }
}

/** WhatsApp template message (business-initiated messages must use an approved template). */
async function sendWhatsAppTemplate({ to, params = [], template, ref }) {
  const p = whatsappProvider();
  if (!p) return log('whatsapp', null, to, template, ref, 'not_configured', null, 'WhatsApp Business Platform not configured or opt-in not confirmed');
  try {
    const r = await httpJson(`https://graph.facebook.com/${env('WHATSAPP_API_VERSION') || 'v21.0'}/${encodeURIComponent(env('WHATSAPP_PHONE_NUMBER_ID'))}/messages`, { method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'template',
        template: { name: env('WHATSAPP_CONSENT_TEMPLATE'), language: { code: env('WHATSAPP_TEMPLATE_LANG') || 'en' }, components: [{ type: 'body', parameters: params.map((x) => ({ type: 'text', text: String(x) })) }] } }) });
    if (!r.ok) return log('whatsapp', 'meta', to, template, ref, 'failed', null, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    return log('whatsapp', 'meta', to, template, ref, 'sent', r.body && r.body.messages && r.body.messages[0] && r.body.messages[0].id, null);
  } catch (e) { return log('whatsapp', p, to, template, ref, 'failed', null, e.message); }
}

function listLog({ ref, limit = 200 } = {}) {
  return db.all(`SELECT * FROM message_log ${ref ? 'WHERE ref = ?' : ''} ORDER BY created_at DESC LIMIT ${Number(limit) || 200}`, ref ? [ref] : [])
    .map((m) => ({ id: m.id, channel: m.channel, provider: m.provider, to: m.to_masked, template: m.template, ref: m.ref, status: m.status, providerId: m.provider_id, error: m.error, at: m.created_at }));
}

/** Simple branded HTML email (inline styles only; no remote images or tracking pixels). */
function brandedHtml(title, paragraphs, cta) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return `<!doctype html><html><body style="margin:0;background:#FBF6F1;font-family:Arial,Helvetica,sans-serif;color:#3A2A33">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:18px;border:1px solid #F1DCE0">
<tr><td style="padding:26px 30px 8px;font-size:20px;font-weight:bold;color:#B85C74">🎁 GiftCompass</td></tr>
<tr><td style="padding:6px 30px 0;font-size:22px;font-weight:bold">${esc(title)}</td></tr>
${paragraphs.map((p) => `<tr><td style="padding:12px 30px 0;font-size:15px;line-height:1.55">${esc(p).replace(/\n/g, '<br>')}</td></tr>`).join('')}
${cta ? `<tr><td style="padding:22px 30px 4px"><a href="${esc(cta.href)}" style="display:inline-block;background:#C8778B;color:#fff;text-decoration:none;padding:13px 22px;border-radius:999px;font-weight:bold">${esc(cta.label)}</a></td></tr>` : ''}
<tr><td style="padding:22px 30px 26px;font-size:12px;color:#8A7580">This message was sent by GiftCompass, an online gift retailer in Saudi Arabia.</td></tr>
</table></td></tr></table></body></html>`;
}

module.exports = { sendEmail, sendSms, sendWhatsAppTemplate, channelStatus, emailProvider, smsProvider, whatsappProvider, listLog, brandedHtml, maskEmail, maskPhone, OUTBOX, _fetch: null };
