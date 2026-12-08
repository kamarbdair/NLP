'use strict';
/**
 * Terms of Use and Privacy Policy: the single source for /terms and /privacy.
 *
 * The server renders these documents into the HTML of /terms and /privacy (so they can be read
 * without JavaScript and by crawlers or reviewers), and /api/legal/:doc returns the same HTML to
 * the single-page app. Every statement about data must match the code. When behaviour changes in
 * src/db.js, src/auth.js, src/tiktok.js or server.js, update this file in the same commit.
 *
 * Inline markup: **bold**, [label](url). Everything else is HTML-escaped.
 */

const UPDATED = '8 December 2026';
const UPDATED_ISO = '2026-12-08';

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
function privacy({ tiktokLoginEnabled }) {
  return {
    key: 'privacy',
    title: 'Privacy policy',
    intro: 'This policy explains what GiftCompass collects when you use the site, why, where it is kept, who else is involved and how you can delete it. It describes how the service actually works today; where a feature is optional or switched off, we say so.',
    sections: [
      { id: 'information-we-collect', h: 'Information we collect', b: [
        'We only collect what you type in, upload or choose to connect, plus the minimum needed to keep you signed in and protect the service:',
        { list: [
          '**Account details** – the name and email address you register with, and your password, which is stored only as a salted scrypt hash (we cannot read it).',
          '**Gift questionnaire answers** – see [Gift preferences and questionnaire answers](#gift-preferences).',
          '**Recipients you save** – a name you choose for the person, the relationship, and the questionnaire answers you saved with them.',
          '**Recommendation history** – which gifts were recommended for each search, your thumbs-up or thumbs-down feedback on them, your wishlist and your cart.',
          '**TikTok-based interests** – the list of interests extracted when you analyse TikTok content (not the content itself). See [TikTok data](#tiktok-data).',
          '**Session information** – a sign-in session record that includes your browser’s user-agent string (shortened to 200 characters).'
        ] },
        'We do not ask for, collect or store payment card details, delivery addresses, phone numbers, precise location, contacts or photos. GiftCompass does not take payments: purchases happen on the retailer’s website.'
      ] },
      { id: 'account-information', h: 'Account and authentication information', b: [
        'When you register we store your name, email address, password hash, account role (customer, or admin for the GiftCompass team), the date you joined and the time of your last sign-in.',
        'When you sign in we create a session. Your browser holds a random session token in a cookie; the database stores only a SHA-256 hash of that token, its creation and expiry time (30 days) and your browser’s user-agent string. Signing out deletes the session. Changing your password signs out your other devices.',
        'If you request a password reset and email sending is configured on the server, we email you a one-time link that expires after one hour. Only a hash of the reset token is stored.',
        'To slow down password guessing and spam sign-ups, the server counts recent sign-up, sign-in and reset attempts per IP address. These counters are kept in memory only, are never written to the database and disappear when the server restarts.'
      ] },
      { id: 'gift-preferences', h: 'Gift preferences and questionnaire answers', b: [
        'To recommend gifts, you describe the person you are buying for: your relationship, the occasion, their age group, interests and personality, preferred gift styles and types, things they want, already own or should avoid, your budget, and an optional free-text note.',
        'Each time you request recommendations, we store these answers (the free-text note is limited to 500 characters) together with the list of gifts we recommended, so you can see your history and so your feedback can be linked to the right search. If you choose to save the person as a recipient, the answers are also stored with that recipient.',
        'Please do not enter sensitive personal details about other people (for example health, religion or exact addresses). The questionnaire does not need them.',
        'While you fill in the questionnaire, your answers and your latest results are kept in your browser’s session storage so a page refresh does not lose them. Session storage is cleared when you close the tab, and when you sign out.'
      ] },
      { id: 'tiktok-data', h: 'TikTok data we access', b: [
        'GiftCompass can suggest interests from TikTok content. We only read content that you actively give us, and only after you confirm that you have permission to use it. There are up to four ways to do this:',
        { list: [
          '**Pasting captions** – the text you paste is analysed on our server.',
          '**Public video links** – for each link you add, our server asks TikTok’s public oEmbed service for that video’s title and caption. This sends the video link to TikTok. Only public videos can be read.',
          '**A TikTok data file** – if you upload a data file you downloaded from TikTok, the server reads only captions, video descriptions, bio text and hashtags. It skips sections about messages, comments, sign-ins, devices, payments, purchases, IP addresses, addresses, email, phone numbers, contacts, searches, blocks and follows.',
          `**Sign in with TikTok** – ${tiktokLoginEnabled ? 'available on this site.' : 'not currently enabled on this site.'} When it is enabled, TikTok shows you exactly what GiftCompass is asking for and you must approve it. We request the scopes user.info.basic and video.list, and read the titles and descriptions of up to 20 of the most recent videos on the account you sign in with. Read about tokens in [TikTok access tokens](#tiktok-tokens).`
        ] },
        'We do not access likes, favourites, reposts, watch history, followers, following, messages, drafts or private videos, and we never post anything to TikTok.',
        'Whatever the method, the TikTok text is processed and then discarded. **The captions, links and files you submit are not stored.** What we keep is the result of the analysis: the list of detected interests and how many characters were analysed, which are saved to your analysis history so you can use them for recommendations.'
      ] },
      { id: 'how-we-process', h: 'How we process your information', b: [
        'We use your information only to run GiftCompass for you: to sign you in and keep your account secure, generate gift recommendations, show your history, recipients, wishlist and cart, and improve the results you see from your feedback.',
        '**How recommendations are produced.** Your answers and any analysed text are processed on our own server by GiftCompass’s recommendation engine. It uses natural-language processing, including an AI language model that runs on our own server, to understand what you described (including things to avoid) and match it with products in our catalogue. Your text is not sent to any third-party AI service.',
        'Recommendations are generated automatically. They do not have any legal or similarly significant effect on you, and you are always free to ignore them.',
        'We do not sell your personal information, we do not use it for advertising, and we do not build marketing profiles from it.'
      ] },
      { id: 'storage-security', h: 'Data storage and security', b: [
        'Your data is stored in a SQLite database on a persistent disk attached to our application server, which is hosted by [Railway](https://railway.com). The database is not shared with other applications.',
        'Measures in place today:',
        { list: [
          'The site is served over HTTPS, and browsers are told to use HTTPS only (HSTS).',
          'Passwords are stored as salted scrypt hashes, and session and password-reset tokens are stored only as SHA-256 hashes.',
          'The session cookie is HttpOnly (not readable by page scripts) and SameSite=Lax, and is marked Secure on HTTPS.',
          'Requests that change data must come from our own site (cross-site request forgery checks), and sign-up, sign-in and password-reset attempts are rate limited.',
          'A strict Content Security Policy allows scripts, styles, fonts and connections only from our own domain.',
          'Each account can only read and change its own data.'
        ] },
        'The database file itself is not separately encrypted by GiftCompass, and the application does not make its own backup copies of it. Our server logs record, for requests to our API, the method, path, response status and response time, plus error details when something fails. They do not record your IP address or the content of your requests.',
        'No method of storing or sending data is completely secure, so we cannot guarantee absolute security. We have not obtained any security certification.'
      ] },
      { id: 'third-party-sharing', h: 'Third-party sharing', b: [
        'We do not sell or rent your data. Information reaches other companies only in these cases:',
        { list: [
          '**Railway** hosts our server and the disk where the database is stored, so it processes all data held by GiftCompass on our behalf.',
          '**TikTok** receives the video links you submit (to fetch public captions through oEmbed), and, if you use Sign in with TikTok, the sign-in requests described above. TikTok’s use of data is covered by [TikTok’s Privacy Policy](https://www.tiktok.com/legal/privacy-policy).',
          '**Email provider** – if password-reset email is configured, your email address and the reset link are passed to the email (SMTP) provider that delivers it.',
          '**Retailers** – product photos are loaded directly from the retailers’ own image servers, so those servers can see your IP address and browser information, as with any website image. When you click “Buy from retailer”, you leave GiftCompass and the retailer’s own privacy policy applies. We do not send retailers your account details or your questionnaire answers.'
        ] },
        'We may also disclose information if the law requires it, or to protect the safety of our users or the service.'
      ] },
      { id: 'tiktok-tokens', h: 'TikTok access tokens and how they are protected', b: [
        'When you complete Sign in with TikTok, TikTok gives our server an access token for the scopes you approved. Our server uses it straight away to read the video titles and descriptions described above, then immediately asks TikTok to revoke it.',
        { list: [
          'Access tokens are never stored in our database and never sent to your browser. They exist only in the server’s memory for the few seconds the request takes.',
          'Our TikTok app secret is held only on the server, as a configuration setting, and is never included in pages, scripts or logs.',
          'Each sign-in uses a random, single-use “state” value that expires after 10 minutes, to protect against forged sign-in attempts.',
          'The video text that was read is held in server memory until your browser collects it (at most 10 minutes), then analysed and discarded like pasted captions.'
        ] },
        'You can also remove GiftCompass from the list of authorised apps in your TikTok settings at any time.'
      ] },
      { id: 'retention-deletion', h: 'Data retention and deletion', b: [
        'We keep your account and the data you create for as long as your account exists, unless you delete it sooner. We do not delete inactive accounts automatically.',
        { list: [
          'Recommendation history, analyses, saved recipients, feedback, wishlist and cart: until you delete them, delete all your data, or delete your account.',
          'Sign-in sessions: until you sign out, or 30 days after they were created.',
          'Password-reset links: valid for one hour or until used.',
          'TikTok captions, links and data files: not stored; discarded once analysed.',
          'Rate-limit counters: in memory only, cleared when the server restarts.'
        ] },
        'Deletion takes effect in our live database immediately. Logs kept by our hosting provider follow that provider’s own retention period.'
      ] },
      { id: 'your-rights', h: 'Your rights and account deletion', b: [
        'You stay in control of your information. From [Account settings](/app/account) you can:',
        { list: [
          'change your name and password;',
          'delete individual searches and analyses from your history, and individual recipients, wishlist and cart items;',
          'use **Delete my recommendations, analyses, wishlist and cart** to remove all your recommendation history, analyses, feedback, saved recipients, wishlist and cart in one step;',
          'use **Delete my account** to permanently delete your account together with everything above, all your sign-in sessions and any password-reset records. This cannot be undone.'
        ] },
        'Depending on where you live, you may also have legal rights to access a copy of your data, correct it, object to or restrict how it is used, or complain to a data protection authority. To make a request that you cannot complete yourself in Account settings, use the contact details below.'
      ] },
      { id: 'cookies-analytics', h: 'Cookies and analytics', b: [
        'GiftCompass uses a single essential cookie, gc_session, which keeps you signed in. It is set only when you register or sign in, lasts up to 30 days and is removed when you sign out or delete your account. Because it is strictly necessary for signing in, we do not show a cookie banner.',
        'In your browser’s session storage we keep your in-progress questionnaire, your latest results and the state of the TikTok analysis page, so they survive a page refresh. This is cleared when you close the tab or sign out.',
        'We do not use analytics tools, advertising or tracking cookies, social-media pixels or third-party scripts. Our fonts are served from our own domain.'
      ] },
      { id: 'children', h: 'Children', b: [
        'GiftCompass is not directed at children, and we do not knowingly collect information from children. If you believe a child has created an account, contact us and we will delete it.'
      ] },
      { id: 'changes', h: 'Changes to this policy', b: [
        'If we change how GiftCompass handles data, we will update this policy and the “Last updated” date at the top before the change takes effect.'
      ] },
      { id: 'contact', h: 'Contact', b: contactBlocks('this policy or your data') }
    ]
  };
}

/* ------------------------------------------------------------------ terms */
function terms() {
  return {
    key: 'terms',
    title: 'Terms of use',
    intro: 'These terms govern your use of the GiftCompass website and its gift-recommendation features. Please read them together with our [Privacy policy](/privacy), which explains how we handle your information.',
    sections: [
      { id: 'acceptance', h: 'Acceptance of terms', b: [
        'By creating an account or using GiftCompass, you agree to these terms. If you do not agree, please do not use the service.',
        'You must be legally able to enter into this agreement where you live. If you are under the age of majority, use GiftCompass only with the permission and supervision of a parent or guardian.'
      ] },
      { id: 'the-service', h: 'Description of GiftCompass and its AI recommendations', b: [
        'GiftCompass helps you choose gifts. You describe the person you are buying for – by answering a questionnaire, or by sharing TikTok content you have permission to use – and GiftCompass suggests products from its catalogue of items sold by third-party brands and retailers, with prices in Saudi riyals (SAR).',
        'Suggestions are produced automatically by our recommendation engine, which uses natural-language processing, including an AI language model that runs on our own server, to match your description with products. No third-party AI service is used.',
        'GiftCompass is not a shop. We do not sell products, take payments, or handle delivery, returns or warranties. When you click “Buy from retailer”, you complete your purchase on the retailer’s own website under the retailer’s terms. The cart in GiftCompass is a planning list only.'
      ] },
      { id: 'accounts', h: 'User accounts', b: [
        'You need an account to get recommendations and to save recipients, wishlists and a cart. Browsing the public gift catalogue does not require an account.',
        { list: [
          'Give accurate registration details and keep your email address up to date so you can reset your password.',
          'Keep your password confidential and do not share your account. You are responsible for activity under your account.',
          'Tell us promptly if you believe your account has been used without your permission, and change your password.'
        ] },
        'You can delete your account at any time from [Account settings](/app/account).'
      ] },
      { id: 'acceptable-use', h: 'Acceptable use', b: [
        'You agree not to:',
        { list: [
          'submit content you do not have the right to use, including another person’s private or non-public content;',
          'enter sensitive personal information about other people (such as health, religion, financial or exact location details), or anything unlawful, harassing, hateful or infringing;',
          'try to access another person’s account or data, or bypass security, rate limits or other technical restrictions;',
          'scrape, copy or harvest the catalogue or recommendations in bulk, or use automated tools to overload the service;',
          'reverse-engineer, disrupt or interfere with the service, or introduce malicious code;',
          'use GiftCompass in breach of any applicable law or of the terms of any third-party service you connect, including TikTok.'
        ] }
      ] },
      { id: 'ai-disclaimer', h: 'Disclaimer about AI-generated recommendations', b: [
        'Recommendations are suggestions only. They are generated automatically from the information you provide and may be inaccurate, incomplete, unsuitable or not to the recipient’s taste. They are not professional advice of any kind.',
        { list: [
          'Interests suggested from TikTok content are automatic guesses from text and can be wrong. You can review and edit them before getting recommendations.',
          'Prices, availability, product details and delivery are set by each retailer and can change after we last checked. The retailer’s website is always the final source.',
          'Check that a gift is appropriate and safe for the recipient, including age suitability, allergies and ingredients, before buying.'
        ] },
        'You are responsible for the decision to buy a product and for any purchase you make.'
      ] },
      { id: 'third-party-services', h: 'Third-party services, including TikTok', b: [
        'GiftCompass links to and relies on services we do not control, including retailers’ websites and TikTok. Your use of those services is governed by their own terms and privacy policies, and we are not responsible for their content, products, availability or practices.',
        'GiftCompass is an independent service. It is not affiliated with, endorsed by or sponsored by TikTok or by the brands and retailers whose products appear in the catalogue. Brand and product names belong to their respective owners.',
        'When you analyse TikTok content or use Sign in with TikTok (where available), you must also follow [TikTok’s Terms of Service](https://www.tiktok.com/legal/terms-of-service). You can revoke GiftCompass’s access from your TikTok settings at any time. How we handle TikTok data is described in our [Privacy policy](/privacy#tiktok-data).'
      ] },
      { id: 'intellectual-property', h: 'Intellectual property', b: [
        'The GiftCompass name, logo, site design, software and original text are owned by GiftCompass and protected by intellectual-property laws. You may use the service for your own personal, non-commercial gift planning, but you may not copy, modify, distribute or create derivative works from it without our permission.',
        'Product names, images and descriptions belong to the respective brands and retailers and are shown to help you find their products.',
        'You keep any rights you have in the content you submit. You give us permission to process it only as needed to provide the service to you, as described in our Privacy policy.'
      ] },
      { id: 'liability', h: 'Limitation of liability', b: [
        'GiftCompass is provided “as is” and “as available”. To the fullest extent permitted by law, we make no warranties, express or implied, about the service, including that it will be uninterrupted or error-free or that recommendations will meet your needs.',
        'To the fullest extent permitted by law, GiftCompass will not be liable for any indirect, incidental, special or consequential loss, or for any loss arising from products you buy from retailers, from retailers’ or TikTok’s actions, or from your reliance on recommendations. GiftCompass is free to use, and our total liability to you for any claim relating to the service is limited to the amount you have paid us to use it, which is zero.',
        'Nothing in these terms limits any liability that cannot be limited by law, or any rights you have as a consumer that cannot be waived.'
      ] },
      { id: 'termination', h: 'Termination', b: [
        'You can stop using GiftCompass at any time and delete your account from [Account settings](/app/account).',
        'We may suspend or close an account, or restrict access to the service, if you breach these terms, if we need to protect users or the service, or if we stop offering the service. When an account is closed, its data is deleted as described in our [Privacy policy](/privacy#retention-deletion).',
        'Sections that by their nature should continue after termination, such as the disclaimers and limitation of liability, will continue to apply.'
      ] },
      { id: 'changes', h: 'Changes to these terms', b: [
        'We may update these terms as GiftCompass changes. We will update the “Last updated” date at the top of this page before changes take effect. If you keep using GiftCompass after that, the updated terms apply; if you do not agree with them, stop using the service and delete your account.'
      ] },
      { id: 'contact', h: 'Contact information', b: contactBlocks('these terms') }
    ]
  };
}

/* ------------------------------------------------------------------ render */
function doc(name, opts = {}) {
  if (name === 'privacy') return privacy({ tiktokLoginEnabled: !!opts.tiktokLoginEnabled });
  if (name === 'terms') return terms();
  return null;
}
function blockHtml(b) {
  if (typeof b === 'string') return `<p>${inline(b)}</p>`;
  if (b && Array.isArray(b.list)) return `<ul>${b.list.map((i) => `<li>${inline(i)}</li>`).join('')}</ul>`;
  return '';
}
function toHtml(d) {
  const other = d.key === 'privacy' ? '<a href="/terms">Terms of use</a>' : '<a href="/privacy">Privacy policy</a>';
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
