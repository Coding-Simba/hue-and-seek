// CS2.8 check: admin gamertag promotion, ?admin=1 and ?unlock=1 must do nothing unless localStorage.hs_dev_tools === '1'.
// The admin gamertag is read from progression.js at runtime (never written here). Usage: node admincheck.js [--port 8777]
const { chromium } = require('playwright');
const argv = process.argv.slice(2); const PORT = argv.includes('--port') ? argv[argv.indexOf('--port') + 1] : '8777';
async function run(browser, devTools) {
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 } });
  await ctx.addInitScript((dev) => { try { localStorage.setItem('hs_analytics_optout', '1'); if (dev) localStorage.setItem('hs_dev_tools', '1'); } catch (e) {} }, devTools);
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, (r) => r.abort());
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 160)));
  await page.goto(`http://127.0.0.1:${PORT}/index.html?notut=1&quick=0&admin=1&unlock=1&map=clockwork&lobby=adm${Math.floor(Math.random() * 1e6)}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 });
  const r = await page.evaluate(async () => {
    const h = window.__hs; const pr = h.progression;
    const before = { isAdmin: pr.isAdmin(), bypass: pr.isAdminBypassActive(), map: h.activeMapId, level: pr.getLevel ? pr.getLevel() : null, clockworkUnlocked: pr.isMapUnlocked('clockwork') };
    const src = await (await fetch('./progression.js?v=13')).text();
    const m = src.match(/ADMIN_ACCOUNTS = new Set\(\[\s*'([^']+)'/); const adminName = m ? m[1] : null;
    pr.syncIdentity(adminName);
    const after = { isAdmin: pr.isAdmin(), level: pr.getLevel ? pr.getLevel() : null, tokens: pr.getProfile().tokens, clockworkUnlocked: pr.isMapUnlocked('clockwork'), adminBtnVisible: !!document.querySelector('#btnAdminPanel:not(.hidden)') };
    return { foundAdminName: !!adminName, before, after };
  });
  await ctx.close();
  return { devTools, ...r, pageErrors: errs };
}
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const off = await run(browser, false);
  const on = await run(browser, true);
  await browser.close();
  const ok = off.foundAdminName && !off.before.isAdmin && off.before.map === 'meadow' && !off.before.clockworkUnlocked && !off.after.isAdmin && off.after.level < 99 && !off.after.clockworkUnlocked && off.after.tokens < 5000 && !off.after.adminBtnVisible
    && on.before.isAdmin && on.before.map === 'clockwork' && on.after.level === 99;
  console.log(JSON.stringify({ ok, off, on }));
})().catch((e) => { console.log(JSON.stringify({ ok: false, fatal: String(e.message).slice(0, 300) })); process.exit(1); });
