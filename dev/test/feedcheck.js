// Kill-feed duplicate check: plays a classic round (rendering off, offline/AI) for ~SECS s of hunt and records every
// #feed line as it is ADDED (MutationObserver, textContent) plus what innerText sampling (the playtest method) sees.
// Usage: node feedcheck.js [--role seek|hide] [--secs 75] [--port 8777]
const { chromium } = require('playwright');
const argv = process.argv.slice(2); const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const ROLE = arg('role', 'seek'); const SECS = Number(arg('secs', 75)); const PORT = arg('port', '8777');
(async () => {
  const out = { role: ROLE, pageErrors: [], consoleErrors: [] };
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await ctx.addInitScript(() => { try { localStorage.setItem('hs_analytics_optout', '1'); } catch (e) {} });
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => out.pageErrors.push(String(e.message).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') { const t = m.text(); if (!/Failed to load resource|WebSocket|NameServer|Client:/.test(t)) out.consoleErrors.push(t.slice(0, 200)); } });
  await page.goto(`http://127.0.0.1:${PORT}/index.html?notut=1&quick=0&lobby=feed${Math.floor(Math.random() * 1e6)}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 });
  await page.evaluate(() => { const r = window.__hs.renderer; r.render = () => {}; r.clear = () => {}; });
  await ctx.setOffline(true);
  await page.tap(ROLE === 'seek' ? '#mobPlaySeekBtn' : '#mobPlayHideBtn');
  await page.waitForFunction(() => { const G = window.__hs.G; return G.player && ['hide', 'ready', 'seek', 'survive'].includes(G.phase); }, null, { timeout: 60000, polling: 250 });
  await page.evaluate(() => {
    window.__feedAdds = []; const t0 = performance.now();
    new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) window.__feedAdds.push({ t: +((performance.now() - t0) / 1000).toFixed(2), text: n.textContent }); })
      .observe(document.getElementById('feed'), { childList: true });
  });
  // skip prep (hide/ready) quickly, then let the hunt run in real time
  for (let k = 0; k < 120; k++) { const ph = await page.evaluate(() => { const G = window.__hs.G; if (['hide', 'ready'].includes(G.phase) && G.t > 0.4) G.t = 0.3; return G.phase; }); if (['seek', 'survive'].includes(ph)) break; await page.waitForTimeout(150); }
  const sampled = new Set(); const tH = Date.now();
  while (Date.now() - tH < SECS * 1000) {
    const s = await page.evaluate(() => ({ over: !!window.__hs.G.over, items: [...document.querySelectorAll('#feed > *')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()) }));
    for (const t of s.items) sampled.add(t);
    if (s.over) break;
    await page.waitForTimeout(400);
  }
  const adds = await page.evaluate(() => window.__feedAdds);
  const norm = (t) => t.replace(/\s+/g, '');
  const byNorm = new Map(); for (const a of adds) { const k = norm(a.text); if (!byNorm.has(k)) byNorm.set(k, []); byNorm.get(k).push(a); }
  // a "double producer" shows up as the same line added twice within 1.5 s
  out.doubleAdds = [...byNorm.values()].flatMap((arr) => arr.slice(1).filter((a, i) => a.t - arr[i].t < 1.5).map((a) => a.text)).slice(0, 10);
  out.whitespaceVariantsAdded = [...byNorm.values()].filter((arr) => new Set(arr.map((a) => a.text)).size > 1).map((arr) => [...new Set(arr.map((a) => a.text))]).slice(0, 5);
  const sNorm = new Map(); for (const t of sampled) { const k = norm(t); if (!sNorm.has(k)) sNorm.set(k, new Set()); sNorm.get(k).add(t); }
  out.whitespaceVariantsSampled = [...sNorm.values()].filter((s) => s.size > 1).map((s) => [...s]).slice(0, 5);
  out.linesAdded = adds.length;
  const spotted = adds.filter((a) => /spotted a disguised/.test(a.text));
  out.spottedLines = spotted.length;
  out.spottedMinGapSec = spotted.length > 1 ? Math.min(...spotted.slice(1).map((a, i) => +(a.t - spotted[i].t).toFixed(2))) : null;
  out.sample = adds.slice(0, 12).map((a) => `${a.t}s ${a.text.slice(0, 80)}`);
  out.ok = !out.doubleAdds.length && !out.whitespaceVariantsAdded.length && !out.whitespaceVariantsSampled.length && !out.pageErrors.length;
  console.log(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.log(JSON.stringify({ ok: false, fatal: String(e.message).slice(0, 300) })); process.exit(1); });
