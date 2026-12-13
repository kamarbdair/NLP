'use strict';
/**
 * Terms of Use and Privacy Policy: the single source for /terms and /privacy.
 *
 * The server renders these documents into the HTML of /terms and /privacy (so they can be read
 * without JavaScript and by crawlers or reviewers), and /api/legal/:doc returns the same HTML to
 * the single-page app. Every statement about data must match the code. When behaviour changes in
 * src/db.js, src/auth.js, src/tiktok.js, src/orders.js, src/consent.js, src/payments.js or server.js, update this file in the same commit.
 *
 * Inline markup: **bold**, [label](url). Everything else is HTML-escaped.
 */

const UPDATED = '13 December 2026';
const UPDATED_ISO = '2026-12-13';

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s)
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/|mailto:)[^)\s]+)\)/g, (m, label, url) => {
    const external = url.startsWith('https://');
    return `<a href="${url}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });

function contactEmail() {
  const e = String(process.env.CONTACT_EMAIL || '').trim();
  return /^[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[a-z]{2,}$/i.test(e) ? e : null;
}
function contactBlocks(subject) {
  const e = contactEmail();
  if (e) return [`For questions about ${subject}, email us at [${e}](mailto:${e}).`];
  return [`A dedicated contact address for questions about ${subject} has not been published yet. It will appear here as soon as it is available.`,
    'In the meantime, everything GiftCompass stores about you can be deleted by you at any time from [Account settings](/app/account), without contacting us.'];
}

/* ------------------------------------------------------------------ privacy */
function sellerLine(store) {
  const s = store ? store.getSetting('seller') : {};
  const parts = [s.name || 'GiftCompass', s.cr_number ? `CR ${s.cr_number}` : null, s.vat_number ? `VAT ${s.vat_number}` : null, s.address || null].filter(Boolean);
  return parts.length > 1 ? ` (${parts.join(', ')})` : '';
}
function privacy({ tiktokLoginEnabled, store }) {
  return {
    key: 'privacy',
    title: 'Privacy policy',
    intro: `This policy explains what GiftCompass${sellerLine(store)} collects when you shop with us or use the AI Gift Finder, why, where it is kept, who else is involved and how you can delete it. It describes how the service actually works today; where a feature is optional or switched off, we say so.`,
    sections: [
      { id: 'information-we-collect', h: 'Information we collect', b: [
        'We collect what you type in, upload or choose to connect, plus what is needed to sell and deliver your order and keep the service secure:',
        { list: [
          '**Account details** – your name, email address and password (stored only as a salted scrypt hash), your membership ID, and optionally your mobile number, language and marketing preference.',
          '**Orders** – the items, prices, discounts, VAT, your contact details (name, email, Saudi mobile number), the delivery address and instructions, gift-wrapping choice and gift message, and the order’s status history.',
          '**Saved addresses** – delivery addresses you choose to save.',
          '**Payment records** – the payment provider’s reference, status and payment method type (for example “mada”). **We never receive or store card numbers, expiry dates or security codes**; you enter them on the payment provider’s page.',
          '**Gift questionnaire answers, saved people, recommendation history, wishlist and cart** – see [Gift preferences](#gift-preferences).',
          '**TikTok gift requests** – see [TikTok consent requests](#tiktok-data).',
          '**Notifications** shown in your account, and a log of emails/SMS we tried to send (with the address or number masked).',
          '**Session information** – a sign-in session record including your browser’s user-agent string.'
        ] }
      ] },
      { id: 'account-information', h: 'Account and authentication information', b: [
        'When you sign in we create a session. Your browser holds a random session token in a cookie; the database stores only a SHA-256 hash of it, its expiry (30 days) and your browser’s user-agent. Changing your password signs out your other devices.',
        'Password-reset and email-confirmation links are single-use, expire (1 hour and 2 days respectively) and are stored only as hashes. They are sent only if email sending is configured on the server.',
        'Sign-up, sign-in and reset attempts are counted per IP address in memory to slow down abuse; these counters are never written to the database.'
      ] },
      { id: 'orders-payments', h: 'Orders, payment and delivery', b: [
        'We use your order details to take payment, prepare and gift-wrap the order, deliver it, send you order and shipping updates, handle returns and refunds, and issue VAT invoices.',
        'Payments are processed by our payment provider (currently configured: Moyasar, a Saudi payment company, when enabled). You are redirected to its secure payment page; it returns to us only the payment status, amount and a reference. We confirm every payment by asking the provider directly, never from the browser.',
        'Your name, mobile number and delivery address are shared with the delivery company we use for your order, only to deliver it.',
        'Order and invoice records are financial records. If you delete your account we keep them for the period required by Saudi tax law, but replace your name, contact details, address and gift message with “Deleted customer” and keep only the amounts, items and city.'
      ] },
      { id: 'gift-preferences', h: 'Gift preferences and questionnaire answers', b: [
        'To recommend gifts you describe the person you are buying for: relationship, occasion, age group, interests, personality, styles, things to avoid, budget and an optional note. We store these answers with the gifts we recommended so you can see your history. If you save the person, the answers are stored with them.',
        'Please do not enter sensitive details about other people (for example health, religion or exact addresses). The questionnaire does not need them.',
        'Your in-progress answers and latest results are kept in your browser’s session storage and cleared when you close the tab or sign out.'
      ] },
      { id: 'tiktok-data', h: 'TikTok consent requests', b: [
        'A buyer can ask someone for permission to use their TikTok interests to choose a gift. This only works with that person’s explicit consent, and buying never depends on it.',
        { list: [
          '**For the person invited:** we deliver the request to a GiftCompass account (by member ID, or to an email address the account holder has confirmed), or by email or SMS when those channels are configured. You can decline without an account. If you decline, the buyer cannot send you another request; you can also opt out of all future requests.',
          '**We do not store the email address or phone number the buyer entered for you.** We keep only a keyed fingerprint (HMAC) of it so we can honour your decline and prevent repeat requests. The invitation link is random, expires, works once, and only its hash is stored.',
          '**If you accept,** you choose what to share: interests you pick yourself, captions you paste, links to your public videos (we fetch their captions from TikTok’s public oEmbed service), a TikTok data file (we read only captions, descriptions, bio and hashtags), or ' + (tiktokLoginEnabled ? 'Sign in with TikTok.' : 'Sign in with TikTok once it is enabled (it is not enabled on this site yet).'),
          '**With Sign in with TikTok** we request only user.info.basic and video.list, read the titles and descriptions of your own recent public videos once, then revoke the access token. TikTok does not offer apps access to reposts, likes, favourites, messages or watch history, so we never access them. While a token exists it is stored encrypted (AES-256-GCM) and it is deleted after use. We never ask for or store TikTok passwords.',
          '**What is kept:** the shared text is analysed and discarded. We keep the interest categories you approved, the list of what you shared (for example “captions”), the scopes you granted and the timestamps of your decisions.',
          '**What the buyer sees:** only the request status and gift suggestions from our store, with general reasons. Never your TikTok data, username, captions or the interest list. If the buyer chose to be anonymous, we do not tell you who they are.',
          '**Withdrawing:** you can withdraw at any time from your account or from the private link we show you after accepting. Withdrawing deletes your interests and the recommendations based on them; you can also delete the request entirely.'
        ] }
      ] },
      { id: 'how-we-process', h: 'How we process your information', b: [
        'We use your information to run the shop and the gift finder: to sign you in, sell and deliver orders, manage membership tiers, generate recommendations, show your history, and keep the service secure.',
        '**Recommendations** are produced on our own server by our natural-language-processing engine, including an AI language model that runs on our server. Your text is not sent to a third-party AI service. Recommendations have no legal effect on you.',
        '**Membership tiers** are calculated automatically from your completed, non-refunded purchases.',
        '**Marketing** emails are sent only if you opted in, and you can opt out in Account settings. We do not sell your personal information or use it for third-party advertising.'
      ] },
      { id: 'storage-security', h: 'Data storage and security', b: [
        'Data is stored in a database on a persistent disk attached to our application server, hosted by [Railway](https://railway.com).',
        { list: [
          'HTTPS with HSTS; a strict Content Security Policy; cross-site request checks on every change.',
          'Passwords as salted scrypt hashes; session, reset, invitation and consent tokens stored only as hashes.',
          'TikTok tokens encrypted with a server-held key; contact details for consent requests stored only as keyed fingerprints.',
          'Each account can only read and change its own data; the admin area is limited to GiftCompass staff.'
        ] },
        'The database file is not separately encrypted at rest by GiftCompass, and the application does not make its own backups. No method of storing data is completely secure.'
      ] },
      { id: 'third-party-sharing', h: 'Who else receives data', b: [
        'We do not sell or rent your data. Information reaches other companies only in these cases:',
        { list: [
          '**Railway** – hosts our server and database.',
          '**Payment provider** (Moyasar, when enabled) – receives the order amount, order number and the card or wallet details you enter on its page.',
          '**Delivery companies** – receive the recipient name, mobile number and address for the order they deliver.',
          '**Email and SMS providers** (when configured: an SMTP service or Resend for email; Twilio or Unifonic for SMS) – receive the message and the address or number it goes to.',
          '**TikTok** – receives video links you submit (oEmbed) and, if you use Sign in with TikTok, the sign-in and revoke requests. See [TikTok’s Privacy Policy](https://www.tiktok.com/legal/privacy-policy).',
          '**Product images** may load from the brand’s or supplier’s image server, which can see your IP address as with any web image.'
        ] },
        'We may also disclose information when the law requires it.'
      ] },
      { id: 'retention-deletion', h: 'Data retention and deletion', b: [
        { list: [
          'Account, addresses, recommendations, wishlist and cart: until you delete them or your account.',
          'Orders and invoices: kept as financial records; anonymised when you delete your account (see above).',
          'Unpaid orders: cancelled automatically when the reservation time ends; the record remains for our order history.',
          'TikTok consent requests: until the recipient deletes them or either account is deleted. Invitations expire after the period shown in the request.',
          'TikTok captions, links and files: not stored. TikTok tokens: deleted after the one-time read.',
          'Sessions: up to 30 days. Message log: masked entries kept for troubleshooting.'
        ] }
      ] },
      { id: 'your-rights', h: 'Your rights and account deletion', b: [
        'Under Saudi Arabia’s Personal Data Protection Law you can ask to access, correct or delete your personal data, and withdraw consent. From [Account settings](/app/account) you can edit your details, delete your recommendations, wishlist and cart, manage TikTok permissions, and delete your account.',
        'Account deletion is available once no order is being prepared or delivered. It deletes your account, addresses, recommendations, consent requests and sessions, and anonymises your orders as described above. For anything else, contact us using the details below.'
      ] },
      { id: 'cookies-analytics', h: 'Cookies and analytics', b: [
        'We use two essential cookies: **gc_session** keeps you signed in (up to 30 days), and **gc_consent** keeps a guest’s place in a TikTok consent request (up to 2 hours). Your language choice is kept in your browser’s local storage.',
        'We do not use analytics tools, advertising or tracking cookies, social-media pixels or third-party scripts. Sales and stock reports in our admin area are calculated from our own order records.'
      ] },
      { id: 'children', h: 'Children', b: ['GiftCompass is not directed at children, and only adults may place orders or respond to TikTok consent requests.'] },
      { id: 'changes', h: 'Changes to this policy', b: ['If we change how GiftCompass handles data, we will update this policy and the “Last updated” date before the change takes effect.'] },
      { id: 'contact', h: 'Contact', b: contactBlocks('this policy or your data') }
    ]
  };
}

/* ------------------------------------------------------------------ terms */
function terms({ store }) {
  const vat = store ? Math.round(Number(store.getSetting('vat_rate')) * 100) : 15;
  return {
    key: 'terms',
    title: 'Terms of use and sale',
    intro: `These terms govern your use of the GiftCompass website and your purchases from GiftCompass${sellerLine(store)}. Please read them with our [Privacy policy](/privacy).`,
    sections: [
      { id: 'acceptance', h: 'Acceptance of terms', b: [
        'By creating an account, using GiftCompass or placing an order, you agree to these terms. You must be at least 18 years old, or the age of majority where you live, to place an order.'
      ] },
      { id: 'the-service', h: 'Who we are and what we sell', b: [
        'GiftCompass is an online gift retailer. We buy products from brands and their suppliers, hold them in our own stock, and sell, wrap and deliver them ourselves. When you buy on GiftCompass, your contract of sale is with GiftCompass, and you pay GiftCompass.',
        'Brand names and logos identify the manufacturer of a product. Unless a product page says so, GiftCompass is not an official partner of, or endorsed by, those brands.',
        'The AI Gift Finder suggests products from our own catalogue. Suggestions are generated automatically and may not suit the recipient; check age suitability, allergies and ingredients before buying.'
      ] },
      { id: 'prices', h: 'Prices, availability and orders', b: [
        `Prices are in Saudi riyals (SAR) and include VAT at ${vat}% unless stated otherwise. Delivery and gift-wrapping fees are shown before you pay.`,
        'Products can only be bought while in stock. When you place an order we reserve the items for a limited time while you pay; if payment is not completed in time, the reservation is released and the order is cancelled.',
        'Your order is accepted when we confirm your payment. If a pricing error or stock problem means we cannot fulfil it, we will tell you and refund you in full.',
        'Member discounts and promo codes do not combine: the better of the two is applied automatically. Promo codes have their own conditions and may be withdrawn.'
      ] },
      { id: 'payment', h: 'Payment', b: [
        'Payment is taken online through our payment provider’s secure page (for example mada, Visa, Mastercard or Apple Pay, depending on what is enabled). We do not store card details. Cash on delivery is not offered at the moment.',
        'An order is marked paid only after our payment provider confirms it to our server.'
      ] },
      { id: 'delivery', h: 'Delivery and gift wrapping', b: [
        'We deliver within Saudi Arabia to the cities listed on our [delivery page](/delivery), with the fees and estimated times shown there and at checkout. Estimated times are not guaranteed.',
        'Make sure the delivery address and mobile number are correct; the delivery company will use them to reach the recipient.',
        'Gift wrapping and gift messages are prepared by our team. Please keep messages respectful; we may decline to print messages that are offensive or unlawful.'
      ] },
      { id: 'returns', h: 'Cancellations, returns and refunds', b: [
        'Unpaid orders can be cancelled from your account. Once paid, contact us as soon as possible; we can cancel and refund an order that has not shipped.',
        'You may return unused items in their original condition within 7 days of delivery, in line with Saudi e-commerce rules. For hygiene and safety reasons, opened beauty, fragrance and personal-care items, personalised items and perishable food cannot be returned unless they are faulty or not as described.',
        'Faulty or incorrect items: tell us within 7 days of delivery and we will replace or refund them, including delivery costs.',
        'Refunds go back to the original payment method once the return is received and checked. Banks may take several days to show the refund.'
      ] },
      { id: 'membership', h: 'Membership', b: [
        'Every account has a membership ID and digital card. Tiers and their benefits are shown on the [membership page](/membership) and are based on completed, non-refunded purchases within the stated period. We may change tiers and benefits for the future; benefits already applied to a paid order are not withdrawn.'
      ] },
      { id: 'tiktok-requests', h: 'TikTok gift requests', b: [
        'You may send a TikTok consent request only to someone you know, who would expect to hear from you through the contact you enter. You must not use it to contact people who have asked not to be contacted, to harass anyone, or to collect information about them.',
        'The recipient decides whether to take part. You receive only gift suggestions, never their TikTok data. Requests are limited per day, expire, and cannot be repeated after a decline. We may suspend accounts that misuse this feature.',
        'GiftCompass is not affiliated with or endorsed by TikTok. TikTok’s own [Terms of Service](https://www.tiktok.com/legal/terms-of-service) apply to the recipient’s TikTok account.'
      ] },
      { id: 'accounts', h: 'Accounts and acceptable use', b: [
        'Keep your password confidential and your details accurate. Do not try to access other people’s accounts or data, bypass security, scrape the site in bulk, or interfere with the service.'
      ] },
      { id: 'liability', h: 'Liability', b: [
        'Nothing in these terms limits your rights as a consumer under Saudi law, including your rights for faulty products.',
        'To the extent the law allows, GiftCompass is not liable for indirect or consequential loss, and our liability for an order is limited to the amount you paid for it.'
      ] },
      { id: 'law', h: 'Governing law', b: ['These terms are governed by the laws of the Kingdom of Saudi Arabia.'] },
      { id: 'changes', h: 'Changes to these terms', b: ['We may update these terms. The version in force when you place an order applies to that order.'] },
      { id: 'contact', h: 'Contact information', b: contactBlocks('these terms or an order') }
    ]
  };
}

/* ------------------------------------------------------------------ render */
function doc(name, opts = {}) {
  if (name === 'privacy') return privacy({ tiktokLoginEnabled: !!opts.tiktokLoginEnabled, store: opts.store });
  if (name === 'terms') return terms({ store: opts.store });
  return null;
}
function blockHtml(b) {
  if (typeof b === 'string') return `<p>${inline(b)}</p>`;
  if (b && Array.isArray(b.list)) return `<ul>${b.list.map((i) => `<li>${inline(i)}</li>`).join('')}</ul>`;
  return '';
}
function toHtml(d) {
  const other = d.key === 'privacy' ? '<a href="/terms">Terms of use and sale</a>' : '<a href="/privacy">Privacy policy</a>';
  return `<article class="legal" data-legal="${d.key}">`
    + `<header class="legal-head"><span class="eyebrow">Legal</span><h1>${esc(d.title)}</h1>`
    + `<p class="muted">Last updated: <time datetime="${UPDATED_ISO}">${UPDATED}</time></p>`
    + `<p class="legal-lead">${inline(d.intro)}</p></header>`
    + `<nav class="legal-toc" aria-label="On this page"><h2>On this page</h2><ol>${d.sections.map((s) => `<li><a href="#${s.id}">${esc(s.h)}</a></li>`).join('')}</ol></nav>`
    + d.sections.map((s, i) => `<section id="${s.id}" class="legal-section"><h2><span class="legal-num">${i + 1}.</span> ${esc(s.h)}</h2>${s.b.map(blockHtml).join('')}</section>`).join('')
    + `<footer class="legal-foot"><p class="muted">See also our ${other}.</p></footer>`
    + '</article>';
}

module.exports = { doc, toHtml, contactEmail, UPDATED };
