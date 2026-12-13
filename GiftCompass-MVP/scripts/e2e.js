/* Browser walk-through of the store (desktop, Arabic/RTL, mobile).
 *
 * Start a throwaway server with the sandbox payment provider first, e.g.
 *   GC_DB_PATH=/tmp/e2e.db PAYMENT_PROVIDER=test ALLOW_TEST_PAYMENTS=1 ADMIN_EMAILS=admin@example.com \
 *   EMAIL_TRANSPORT=outbox GC_OUTBOX_DIR=/tmp/e2e-outbox PORT=3999 node server.js
 * then: BASE=http://localhost:3999 SHOTS=/tmp/e2e-shots node scripts/e2e.js
 * Never point it at production: it registers users and places sandbox orders. */
const { chromium, devices } = require('playwright');
const fs = require('fs');
const B = process.env.BASE || 'http://localhost:3999';
const SH = (process.env.SHOTS || 'e2e-shots') + '/';
fs.mkdirSync(SH, { recursive: true });

(async () => {
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 1360, height: 900 } });
  const pg = await ctx.newPage();
  const errs = []; let failed = 0;
  await ctx.route(/^(?!http:\/\/(localhost|127\.0\.0\.1))/, (r) => r.abort()); // stay offline: no external calls
  pg.on('pageerror', (e) => errs.push(`${pg.url()} PAGEERROR ${e.message}`));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`${pg.url()} console ${m.text()}`); });
  const step = async (n, f) => { try { await f(); console.log('PASS', n); } catch (e) { failed++; console.log('FAIL', n, e.message.split('\n')[0]); await pg.screenshot({ path: `${SH}fail-${n.replace(/\W+/g, '_')}.png` }).catch(() => {}); } };
  const go = async (p, shot) => { await pg.goto(B + p); await pg.waitForLoadState('networkidle'); if (shot) await pg.screenshot({ path: SH + shot + '.png' }); };
  const api = (method, path, body) => pg.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; }, [method, path, body]);

  await step('public pages', async () => {
    for (const [p, s] of [['/', 'home'], ['/shop', 'shop'], ['/categories'], ['/gift-finder'], ['/membership', 'membership'], ['/about'], ['/how-it-works'], ['/delivery'], ['/privacy'], ['/terms']]) await go(p, s);
    await go('/shop'); await pg.waitForSelector('.pcard');
  });
  let pid;
  await step('register admin + receive stock', async () => {
    await go('/');
    const r = await api('POST', '/api/auth/register', { name: 'Admin Test', email: process.env.E2E_ADMIN || 'admin@example.com', password: 'Passw0rd!x', acceptTerms: true });
    if (r.status !== 200 && r.status !== 201) throw new Error('register ' + r.status);
    pid = (await api('GET', '/api/products?q=coffee')).data.products[0].id;
    const s = await api('POST', `/api/admin/products/${encodeURIComponent(pid)}/stock`, { delta: 10, reason: 'received' });
    if (s.status !== 200) throw new Error('stock ' + s.status + ' (is ADMIN_EMAILS set?)');
  });
  await step('product → cart → checkout → sandbox payment → order', async () => {
    await go(`/gifts/${encodeURIComponent(pid)}`, 'product');
    await pg.click('.pd-buy .btn-rose'); await pg.waitForSelector('.icon-link .badge');
    await go('/app/cart', 'cart'); await go('/app/checkout');
    await pg.fill('input[placeholder="05XXXXXXXX"]', '0551234567');
    const addr = pg.locator('.addr-form'); const inputs = addr.locator('input.input');
    await inputs.nth(0).fill('Sara'); await inputs.nth(1).fill('0551112222');
    await addr.locator('select').selectOption('Riyadh'); await inputs.nth(3).fill('Al Olaya'); await inputs.nth(4).fill('King Fahd Road 123'); await inputs.nth(6).fill('12345');
    await pg.locator('.wrap-opt').nth(1).click(); await pg.fill('textarea[placeholder="Write a short message for the card"]', 'Happy birthday!');
    await pg.locator('.sticky input[type=checkbox]').check(); await pg.screenshot({ path: SH + 'checkout.png', fullPage: true });
    await pg.click('.sticky .btn-rose'); await pg.waitForURL('**/pay/test/**');
    await pg.click('text=Simulate successful payment'); await pg.waitForURL('**/checkout/return**');
    await pg.click('text=View order'); await pg.waitForURL('**/app/orders/**'); await pg.waitForSelector('text=Paid'); await pg.waitForSelector('text=Happy birthday!');
    await pg.screenshot({ path: SH + 'order.png', fullPage: true });
  });
  await step('account pages', async () => {
    for (const p of ['/app', '/app/orders', '/app/membership', '/app/addresses', '/app/notifications', '/app/account', '/app/wishlist', '/app/gift-finder/tiktok', '/app/consent', '/app/questionnaire']) await go(p);
  });
  await step('admin tabs', async () => {
    for (const t of ['overview', 'products', 'inventory', 'orders', 'customers', 'membership', 'shipping', 'wrapping', 'promotions', 'analytics', 'consent', 'settings', 'messages']) { await go('/admin/' + t, 'admin-' + t); await pg.waitForSelector('.admin-tabs'); }
  });
  await step('arabic / rtl', async () => {
    await pg.evaluate(() => localStorage.setItem('gc_lang', 'ar')); await go('/', 'home-ar');
    if ((await pg.getAttribute('html', 'dir')) !== 'rtl') throw new Error('dir not rtl');
    const w = await pg.evaluate(() => document.documentElement.scrollWidth); if (w > 1360) throw new Error('horizontal overflow ' + w);
    await go('/shop', 'shop-ar'); await pg.evaluate(() => localStorage.setItem('gc_lang', 'en'));
  });
  const m = await br.newContext({ ...devices['iPhone 13'] }); const mp = await m.newPage(); mp.on('pageerror', (e) => errs.push('mobile ' + e.message));
  await m.route(/^(?!http:\/\/(localhost|127\.0\.0\.1))/, (r) => r.abort());
  await step('mobile', async () => {
    for (const p of ['/', '/shop']) { await mp.goto(B + p); await mp.waitForLoadState('networkidle'); await mp.screenshot({ path: SH + 'm' + p.replace(/\W/g, '-') + '.png' });
      const w = await mp.evaluate(() => document.documentElement.scrollWidth); if (w > 400) throw new Error(`overflow ${w} on ${p}`); }
  });
  console.log('page errors:', errs.length ? '\n' + errs.join('\n') : 'none');
  await br.close();
  process.exit(failed || errs.length ? 1 : 0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
