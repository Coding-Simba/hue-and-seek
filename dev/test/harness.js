const { chromium } = require('playwright');
// Use the environment's HTTPS proxy when present (local files on 127.0.0.1 always bypass it).
const PROXY = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
async function launch() {
  return chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'], proxy: PROXY });
}
async function newPhone(browser, { storage } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await ctx.addInitScript((st) => { try { localStorage.setItem('hs_analytics_optout','1'); if (st) for (const [k,v] of Object.entries(st)) localStorage.setItem(k,v); } catch(e){} }, storage || null);
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, r => r.abort());
  return ctx;
}
function attachLogs(page, logs, tag='') {
  const t0 = Date.now();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${tag}+${((Date.now()-t0)/1000).toFixed(1)}s [${m.type()}] ${m.text()}`.slice(0,260)); });
  page.on('pageerror', e => logs.push(`${tag}[pageerror] ${e.message.slice(0,260)}`));
  page.on('websocket', ws => logs.push(`${tag}[ws] ${ws.url()}`));
}
async function state(page) {
  return page.evaluate(() => {
    const h = window.__hs; if (!h) return { nohs: true };
    const G = h.G; const vis = id => { const e = document.getElementById(id); return !!(e && (e.classList.contains('on') || (!e.classList.contains('hidden') && e.offsetParent !== null))); };
    const screens = [...document.querySelectorAll('.screen.on, [class*="overlay"].on, .modal.on')].map(e => e.id || e.className).slice(0,6);
    const txt = id => (document.getElementById(id)?.innerText || '').replace(/\s+/g,' ').slice(0,160);
    return { ready: h.READY, phase: G.phase, mode: G.mode, t: G.t != null ? Math.round(G.t*10)/10 : null, over: !!G.over, tut: !!G.isTutorial, spect: !!G.spectating, ghost: !!G.ghost,
      frames: h.renderer?.info?.render?.frame, calls: h.renderer?.info?.render?.calls, tris: h.renderer?.info?.render?.triangles,
      screens, hint: txt('hint'), help: txt('help'), phaseLbl: txt('phaseLbl'), timer: txt('timer'), stat: txt('statBox'), feed: txt('feed') };
  });
}
async function fpsSample(page, ms = 3000) {
  return page.evaluate(async (ms) => {
    const h = window.__hs; const f0 = h.renderer.info.render.frame; const t0 = performance.now();
    // long-task style gap measurement using setTimeout heartbeats
    let maxGap = 0, last = performance.now();
    const iv = setInterval(() => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; }, 16);
    await new Promise(r => setTimeout(r, ms)); clearInterval(iv);
    const f1 = h.renderer.info.render.frame; const dt = (performance.now() - t0) / 1000;
    return { renderFps: Math.round((f1 - f0) / dt * 10) / 10, maxMainThreadGapMs: Math.round(maxGap), calls: h.renderer.info.render.calls, tris: h.renderer.info.render.triangles, pr: h.renderer.getPixelRatio() };
  }, ms);
}
module.exports = { launch, newPhone, attachLogs, state, fpsSample };
