// Real-time playtest with rendering disabled except for snapshots.
const H = require('./harness.js');
async function setup(page) {
  await page.evaluate(() => {
    const h = window.__hs; const r = h.renderer;
    if (!window.__origRender) { window.__origRender = r.render.bind(r); window.__origClear = r.clear.bind(r); }
    r.render = () => {}; r.clear = () => {};
    // frame-time probe for logic-only cost
    window.__ft = []; const orig = window.requestAnimationFrame.bind(window);
    if (!window.__ftWrapped) { window.__ftWrapped = true; window.requestAnimationFrame = (cb) => orig((ts) => { const t0 = performance.now(); cb(ts); const d = performance.now() - t0; if (window.__ft.length < 5000) window.__ft.push(d); }); }
  });
}
async function snap(page, path) {
  await page.evaluate(() => { const h = window.__hs; const r = h.renderer; r.render = window.__origRender; r.clear = window.__origClear; h.stepSim(1, 0.0001); r.render = () => {}; r.clear = () => {}; });
  await page.screenshot({ path, timeout: 60000 });
}
async function ft(page) { return page.evaluate(() => { const a = (window.__ft || []).slice().sort((x, y) => x - y); window.__ft = []; if (!a.length) return null; const p = q => Math.round(a[Math.min(a.length - 1, Math.floor(q * a.length))] * 10) / 10; return { n: a.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: Math.round(a[a.length - 1]) }; }); }
module.exports = { setup, snap, ft };
