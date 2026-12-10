// Quick-mode logic checks (headless, offline, rendering disabled). Prints one JSON line; "ok" is true when all pass.
// Usage: node quickcheck.js [--port 8777]
//  1. Solo early start: a hider who morphs ~1 s into the 8 s prep and keeps still is released at ~5 s
//     (prepMinSec), the "Seekers land in N…" countdown shows 3 → 1, and the bots' sky drop has landed by then.
//  2. Rules separation: a Quick queue and a Classic queue started together on one device never meet, and each
//     client plays its own rules (Quick: hunt 30 s; Classic: hunt 110 s).
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const PORT = arg('port', '8777');
const BASE = `http://127.0.0.1:${PORT}/index.html`;

async function newCtx(browser) {
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('hs_analytics_optout', '1'); } catch (e) {} });
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, (r) => r.abort());
  return ctx;
}

async function openGame(ctx, query, errors, tag) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag}: ${String(e.message).slice(0, 200)}`));
  await page.goto(`${BASE}?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 });
  await page.evaluate(() => { const r = window.__hs.renderer; r.render = () => {}; r.clear = () => {}; });
  return page;
}

async function earlyStart(browser, out) {
  const ctx = await newCtx(browser);
  const page = await openGame(ctx, `notut=1&quick=1&lobby=qc${Math.floor(Math.random() * 1e6)}`, out.errors, 'early');
  await ctx.setOffline(true);
  await page.evaluate(() => window.__hs.enterMatchQueue('hide'));
  await page.waitForFunction(() => { const G = window.__hs.G; return G.player && G.phase === 'hide'; }, null, { timeout: 60000, polling: 50 });
  const t0 = Date.now();
  const countdowns = new Set();
  let morphed = false, releasedAt = null, seekerYAtRelease = null, lastPrepY = null;
  for (let i = 0; i < 80 && releasedAt == null; i++) {
    const el = (Date.now() - t0) / 1000;
    if (!morphed && el >= 1) {
      morphed = true;
      await page.evaluate(() => { const h = window.__hs; const ids = Object.keys(h.KIT.props).filter((k) => !h.KIT.props[k].isAnimal && !h.KIT.props[k].canFly); h.disguise(h.G.player, ids.includes('barrel') ? 'barrel' : ids[0]); });
    }
    const s = await page.evaluate(() => { const G = window.__hs.G; const cd = document.getElementById('quickCountdown');
      return { phase: G.phase, cd: cd && !cd.classList.contains('hidden') ? cd.textContent : '', y: (G.seekers || [])[0] ? G.seekers[0].position.y - (G.seekers[0].userData.groundY || 0) : 0 }; });
    if (s.cd) countdowns.add(s.cd);
    // The drop's height in the last prep sample (≤ 0.2 s before release; the release itself snaps them down).
    if (s.phase === 'hide') lastPrepY = s.y;
    if (s.phase === 'survive') { releasedAt = Math.round(el * 10) / 10; seekerYAtRelease = lastPrepY == null ? null : Math.round(lastPrepY * 10) / 10; }
    await page.waitForTimeout(200);
  }
  out.earlyStart = { releasedAtSec: releasedAt, countdowns: [...countdowns], seekerHeightAtRelease: seekerYAtRelease };
  if (!(releasedAt != null && releasedAt >= 4.6 && releasedAt <= 6.2)) out.notes.push('early start did not release at ~5 s');
  if (!countdowns.has('Seekers land in 1…')) out.notes.push('no "Seekers land in" countdown');
  if (!(seekerYAtRelease != null && seekerYAtRelease < 2)) out.notes.push('bot sky drop had not landed at release');
  await ctx.close();
}

async function rulesSeparation(browser, out) {
  const ctx = await newCtx(browser);
  const shard = `qs${Math.floor(Math.random() * 1e6)}`;
  const A = await openGame(ctx, `notut=1&quick=1&lobby=${shard}`, out.errors, 'A');
  const B = await openGame(ctx, `notut=1&quick=0&lobby=${shard}`, out.errors, 'B');
  for (const [p, n] of [[A, 'QuickAlice'], [B, 'ClassicBob']]) {
    await p.evaluate((nm) => { window.__hs.MP.setPlayerName(nm); const i = document.getElementById('playerNameInput'); if (i) i.value = nm; }, n);
  }
  await ctx.setOffline(true);
  await A.evaluate(() => window.__hs.enterMatchQueue('hide'));
  await A.waitForTimeout(450);
  await B.evaluate(() => window.__hs.enterMatchQueue('seek'));
  const st = (p) => p.evaluate(() => { const h = window.__hs; const G = h.G;
    return { phase: G.phase, player: !!G.player, quick: h.quick.isQuickMatch(), hunt: G.huntDuration, live: h.MP.isLiveSession(),
      humans: [...(G.allHiders || []), ...(G.allSeekers || [])].filter((c) => !c.userData.actor.isBot).map((c) => c.userData.actor.name) }; });
  let a = null, b = null;
  for (let i = 0; i < 80; i++) {
    await A.waitForTimeout(250);
    a = await st(A); b = await st(B);
    if (a.player && b.player && ['hide', 'ready'].includes(a.phase) && ['hide', 'ready'].includes(b.phase)) break;
  }
  out.rulesSeparation = { quickClient: a, classicClient: b };
  if (a.humans.includes('ClassicBob') || b.humans.includes('QuickAlice') || a.live || b.live) out.notes.push('quick and classic queues met');
  if (!(a.quick && a.hunt === 30)) out.notes.push('quick client did not get quick rules');
  if (!(!b.quick && b.hunt === 110)) out.notes.push('classic client did not get classic rules');
  await ctx.close();
}

(async () => {
  const out = { ok: true, notes: [], errors: [] };
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  await earlyStart(browser, out);
  await rulesSeparation(browser, out);
  await browser.close();
  if (out.notes.length || out.errors.length) out.ok = false;
  console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ ok: false, fatal: String(e && e.message || e).slice(0, 400) })); process.exit(1); });
