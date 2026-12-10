// Two clients in one browser context over the offline BroadcastChannel transport (same-device stand-in for 2 phones).
// Usage: node twoclient.js [--mode classic|quick] [--bgsec 10] [--port 8777]
// A taps Play Hide, B taps Play Seek. Checks: same match, sync, host-background behaviour, leaver behaviour.
// Host background is emulated the way mobile browsers behave: visibilityState -> 'hidden' + visibilitychange event, and rAF stops.
// ok is true only when the two clients really met in one live match and the CS1.6 acceptance holds: while the host is
// backgrounded the other client's bots keep moving and its clock never jumps back (> 0.5 s) after the host returns.
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const MODE = arg('mode', 'classic'); const BG = Number(arg('bgsec', '10')); const PORT = arg('port', '8777');
const SHARD = 'two' + Math.floor(Math.random() * 1e6);
const rafctl = () => { const orig = window.requestAnimationFrame.bind(window); window.__rafPaused = false; let pend = [];
  window.requestAnimationFrame = (cb) => { if (window.__rafPaused) { pend.push(cb); return 0; } return orig(cb); };
  window.__resumeRaf = () => { window.__rafPaused = false; const p = pend; pend = []; p.forEach((cb) => orig(cb)); };
  let vis = 'visible'; try { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => vis === 'hidden' }); } catch (e) {}
  window.__setVis = (v) => { vis = v; document.dispatchEvent(new Event('visibilitychange')); };
  try { localStorage.setItem('hs_analytics_optout', '1'); } catch (e) {} };
(async () => {
  const out = { mode: MODE, ok: true, notes: [], errors: [] };
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await ctx.addInitScript(rafctl);
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, (r) => r.abort());
  const P = {};
  for (const tag of ['A', 'B']) {
    const p = await ctx.newPage(); P[tag] = p;
    p.on('pageerror', (e) => out.errors.push(tag + ': ' + String(e.message).slice(0, 200)));
    await p.goto(`http://127.0.0.1:${PORT}/index.html?notut=1&lobby=${SHARD}&quick=${MODE === 'quick' ? 1 : 0}`, { waitUntil: 'load' });
    await p.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 });
    await p.evaluate(() => { const r = window.__hs.renderer; r.render = () => {}; r.clear = () => {}; });
    // distinct names so lookups are unambiguous
    await p.evaluate((n) => { try { window.__hs.MP.setPlayerName(n); const i = document.getElementById('playerNameInput'); if (i) i.value = n; } catch (e) {} }, tag === 'A' ? 'AliceTest' : 'BobTest');
  }
  const A = P.A, B = P.B;
  await ctx.setOffline(true);
  const st = (p) => p.evaluate(() => { const h = window.__hs; const G = h.G; const MP = h.MP; return { phase: G.phase, t: G.t != null ? Math.round(G.t * 10) / 10 : null, player: !!G.player, over: !!G.over, master: MP.isMaster(), live: MP.isLiveSession(), mode: G.mode }; });
  const t0 = Date.now();
  // Space the taps: a client that asks for a room before the first one has created its room (~260 ms) gets no
  // offer, and the two would start separate solo matches.
  await A.tap('#mobPlayHideBtn'); await A.waitForTimeout(450); await B.tap('#mobPlaySeekBtn');
  let started = false;
  for (let i = 0; i < 200; i++) { await A.waitForTimeout(300); const a = await st(A), b = await st(B); if (a.player && b.player && !a.over && !b.over && ['hide', 'survive', 'ready', 'seek'].includes(a.phase) && ['hide', 'survive', 'ready', 'seek'].includes(b.phase)) { started = true; break; } }
  out.playToBothControlMs = started ? Date.now() - t0 : null;
  if (!started) { out.ok = false; out.notes.push('both clients never reached a round'); }
  const names = (p) => p.evaluate(() => { const G = window.__hs.G; return [...(G.allHiders || []), ...(G.allSeekers || [])].map((c) => `${c.userData.actor.name}${c.userData.actor.isBot ? '[bot]' : ''}${c.userData.actor.isRemote ? '[remote]' : ''}${c === G.player ? '[me]' : ''}|${c.userData.actor.team}`); });
  out.rosterA = await names(A); out.rosterB = await names(B);
  out.stateA = await st(A); out.stateB = await st(B);
  out.sameMatch = out.rosterA.some((n) => n.startsWith('BobTest')) && out.rosterB.some((n) => n.startsWith('AliceTest'));
  out.opponents = out.rosterA.find((n) => n.startsWith('AliceTest'))?.split('|')[1] !== out.rosterA.find((n) => n.startsWith('BobTest'))?.split('|')[1];
  if (!out.sameMatch || !out.stateA.live || !out.stateB.live) { out.ok = false; out.notes.push('clients did not meet in one live match — background results below are not meaningful'); }
  // wait for hunt phase on master
  const masterTag = out.stateA.master ? 'A' : 'B'; const M = P[masterTag]; const O = P[masterTag === 'A' ? 'B' : 'A'];
  out.master = masterTag;
  try { await M.waitForFunction(() => ['survive', 'seek'].includes(window.__hs.G.phase), null, { timeout: 60000, polling: 250 }); } catch (e) { out.notes.push('master never reached hunt'); }
  await M.waitForTimeout(2500);
  const botPos = (p) => p.evaluate(() => { const G = window.__hs.G; return [...(G.allHiders || []), ...(G.allSeekers || [])].filter((c) => c.userData?.actor?.isBot && !c.userData.actor.eliminated).map((c) => [c.position.x, c.position.z]); });
  const disp = (a, b) => a.reduce((s, v, i) => s + (b[i] ? Math.hypot(b[i][0] - v[0], b[i][1] - v[1]) : 0), 0);
  { const p0 = await botPos(O); await O.waitForTimeout(2000); const p1 = await botPos(O); out.botMoveNormal2s = Math.round(disp(p0, p1) * 10) / 10; }
  // background the master
  const tBefore = (await st(O)).t;
  await M.evaluate(() => { window.__setVis('hidden'); window.__rafPaused = true; });
  const bgSamples = [];
  for (let k = 0; k < Math.max(1, Math.round(BG / 2)); k++) { const p0 = await botPos(O); await O.waitForTimeout(2000); const p1 = await botPos(O); const s = await st(O); bgSamples.push({ move2s: Math.round(disp(p0, p1) * 10) / 10, t: s.t, live: s.live, master: s.master }); }
  out.whileHostBackgrounded = bgSamples;
  const tBeforeResume = (await st(O)).t;
  await M.evaluate(() => { window.__resumeRaf(); window.__setVis('visible'); });
  await O.waitForTimeout(2500);
  const afterO = await st(O); const afterM = await st(M);
  out.afterResume = { other: afterO, returning: afterM, otherTimerJumpBack: afterO.t != null && tBeforeResume != null ? Math.round((afterO.t - tBeforeResume) * 10) / 10 : null };
  out.returningNotice = await M.evaluate(() => (document.getElementById('hint')?.innerText || '') + ' | ' + [...document.querySelectorAll('#feed > *')].map((e) => e.innerText).slice(-2).join(' / '));
  out.otherFeedTail = await O.evaluate(() => [...document.querySelectorAll('#feed > *')].map((e) => e.innerText.replace(/\s+/g, ' ')).slice(-4));
  if (!(out.botMoveNormal2s > 0)) { out.ok = false; out.notes.push("other client's bots did not move before the host left (stalled round?)"); }
  if (!bgSamples.slice(1).every((b) => b.move2s > 0)) { out.ok = false; out.notes.push("other client's bots froze while the host was backgrounded"); }
  if (!(out.afterResume.otherTimerJumpBack != null && out.afterResume.otherTimerJumpBack <= 0.5)) { out.ok = false; out.notes.push("other client's timer jumped back after the host returned"); }
  if (out.errors.length) out.ok = false;
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ ok: false, fatal: String(e && e.message || e).slice(0, 400) })); process.exit(1); });
