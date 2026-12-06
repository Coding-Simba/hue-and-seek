// Hue & Seek headless smoke test.
// Usage: node smoke.js --mode classic|quick --role hide|seek --net offline|blocked [--fast] [--out DIR] [--port 8777] [--shots]
// Prints one JSON object (last line) with timings, errors, honesty checks and (with --fast) round-flow timings.
// Requires the static server: bash serve.sh (port 8777). Rendering is disabled except for --shots snapshots.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d; };
const MODE = arg('mode', 'classic'); const ROLE = arg('role', 'hide'); const NET = arg('net', 'offline');
const FAST = !!arg('fast', false); const OUT = arg('out', null); const PORT = arg('port', '8777'); const SHOTS = !!arg('shots', false);
const SHARD = 'smoke' + Math.floor(Math.random() * 1e6);

(async () => {
  const res = { mode: MODE, role: ROLE, net: NET, ok: true, notes: [], pageErrors: [], consoleErrors: [] };
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
  if (NET === 'blocked') args.push('--host-resolver-rules=MAP ns.photonengine.io 0.0.0.0,MAP broker.emqx.io 0.0.0.0,MAP test.mosquitto.org 0.0.0.0');
  const browser = await chromium.launch({ args });
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await ctx.addInitScript(() => { try { localStorage.setItem('hs_analytics_optout', '1'); } catch (e) {} });
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => res.pageErrors.push(String(e.message).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') { const t = m.text(); if (!/Failed to load resource|WebSocket connection|NameServer|Client: Error|Client:/.test(t)) res.consoleErrors.push(t.slice(0, 300)); } });
  const snap = async (name) => {
    if (!SHOTS || !OUT) return;
    try {
      await page.evaluate(() => { const h = window.__hs; const r = h.renderer; r.render = window.__origRender; r.clear = window.__origClear; h.stepSim(1, 0.0001); r.render = () => {}; r.clear = () => {}; });
      await page.screenshot({ path: path.join(OUT, name + '.png'), timeout: 60000 });
    } catch (e) { res.notes.push('snap ' + name + ' failed: ' + e.message.slice(0, 80)); }
  };
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const T0 = Date.now();
  const q = `notut=1&lobby=${SHARD}` + (MODE === 'quick' ? '&quick=1' : '&quick=0');
  await page.goto(`http://127.0.0.1:${PORT}/index.html?${q}`, { waitUntil: 'load' });
  try { await page.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 }); }
  catch (e) { res.ok = false; res.notes.push('never READY'); console.log(JSON.stringify(res)); await browser.close(); return; }
  res.readyMs = Date.now() - T0;
  // disable rendering (SwiftShader is too slow); keep logic real-time
  await page.evaluate(() => { const r = window.__hs.renderer; window.__origRender = r.render.bind(r); window.__origClear = r.clear.bind(r); r.render = () => {}; r.clear = () => {}; });
  res.quickActive = await page.evaluate(() => { try { return !!(window.__hs.quick && window.__hs.quick.isQuick && window.__hs.quick.isQuick()); } catch (e) { return 'err'; } });
  await snap('01_lobby');
  if (NET === 'offline') await ctx.setOffline(true);
  const btn = ROLE === 'seek' ? '#mobPlaySeekBtn' : '#mobPlayHideBtn';
  const tPlay = Date.now();
  try { await page.tap(btn, { timeout: 8000 }); } catch (e) { res.notes.push('tap failed, calling enterMatchQueue'); await page.evaluate((r) => window.__hs.enterMatchQueue(r), ROLE); }
  const timeline = []; let last = ''; const honesty = { pingTexts: [], queueTexts: [], vsTexts: [] };
  let spawned = false;
  for (let i = 0; i < 240; i++) {
    await page.waitForTimeout(250);
    const s = await page.evaluate(() => { const G = window.__hs.G; const scr = [...document.querySelectorAll('.screen.on')].map((e) => e.id).join(',');
      const qt = (document.getElementById('queueScreen')?.classList.contains('on') ? document.getElementById('queueScreen').innerText : '').replace(/\s+/g, ' ');
      const vt = (document.getElementById('vsScreen')?.classList.contains('on') ? document.getElementById('vsScreen').innerText : '').replace(/\s+/g, ' ');
      return { phase: G.phase, player: !!G.player, over: !!G.over, t: G.t, scr, qt, vt }; });
    const key = `${s.phase}|${s.scr}|${s.player}`;
    if (key !== last) { timeline.push(`${((Date.now() - tPlay) / 1000).toFixed(2)}s ${key}`); last = key; }
    if (s.qt) { honesty.queueTexts.push(s.qt.slice(0, 400)); const m = s.qt.match(/\b\d{1,3}\s?ms\b/g); if (m) honesty.pingTexts.push(...m); }
    if (s.vt) { honesty.vsTexts.push(s.vt.slice(0, 400)); const m = s.vt.match(/\b\d{1,3}\s?ms\b/g); if (m) honesty.pingTexts.push(...m); }
    if (['hide', 'ready', 'seek', 'survive'].includes(s.phase) && s.player && !s.over) { spawned = true; break; }
  }
  res.timeline = timeline;
  res.playToControlMs = spawned ? Date.now() - tPlay : null;
  res.spawned = spawned;
  if (!spawned) { res.ok = false; res.notes.push('SOFT-LOCK or no spawn within 60s'); }
  res.queueTextSample = [...new Set(honesty.queueTexts)].slice(-2);
  res.vsTextSample = [...new Set(honesty.vsTexts)].slice(-1);
  res.pingMentions = [...new Set(honesty.pingTexts)];
  res.offlineCopy = await page.evaluate(() => [document.getElementById('qOfflineNotice'), document.getElementById('lobbyOfflineBanner')].filter(Boolean).filter((e) => !e.classList.contains('hidden')).map((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 160)));
  if (spawned) {
    res.roster = await page.evaluate(() => { const G = window.__hs.G; const nm = (c) => (c?.userData?.actor ? `${c.userData.actor.name}${c.userData.actor.isBot ? '(bot)' : ''}${c === G.player ? '(ME)' : ''}` : '?'); return { map: window.__hs.activeMapId, hiders: (G.allHiders || []).map(nm), seekers: (G.allSeekers || []).map(nm), phase: G.phase, t: Math.round((G.t || 0) * 10) / 10, hunt: G.huntDuration }; });
    res.hudControls = await page.evaluate(() => [...document.querySelectorAll('#hud button, #mobileMovePad')].filter((b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return r.width > 0 && b.offsetParent !== null && cs.visibility !== 'hidden' && cs.opacity !== '0'; }).map((b) => { const r = b.getBoundingClientRect(); return `${b.id || b.className.split(' ')[0]}@${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}`; }));
    await snap('02_round_start');
  }
  if (FAST && spawned) {
    const flow = [];
    const tStart = Date.now();
    const maxRounds = 4;
    let rounds = 0;
    const waitActive = async (ms) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const s = await page.evaluate(() => { const G = window.__hs.G; return { phase: G.phase, player: !!G.player, over: !!G.over, result: !!document.querySelector('#result.on') }; });
        if (['hide', 'ready', 'seek', 'survive'].includes(s.phase) && s.player && !s.over) return true;
        if (s.result) return 'result';
        // skip any replay overlay
        await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent && /^skip/i.test((x.innerText || '').trim())); if (b) b.click(); });
        await page.waitForTimeout(200);
      }
      return false;
    };
    while (rounds < maxRounds) {
      rounds++;
      // fast-forward prep then hunt
      const tR = Date.now();
      for (let k = 0; k < 200; k++) {
        const st = await page.evaluate(() => { const G = window.__hs.G; if (G.over) return 'over'; if (['hide', 'ready'].includes(G.phase) && G.t > 0.4) G.t = 0.3; else if (['seek', 'survive'].includes(G.phase) && G.t > 0.6) G.t = 0.5; return G.phase; });
        if (st === 'over') break;
        await page.waitForTimeout(150);
      }
      const tOver = Date.now();
      const endInfo = await page.evaluate(() => ({ over: !!window.__hs.G.over, title: (document.querySelector('#outcomeSlam, .outcome-slam, #killBanner:not(.hidden)')?.innerText || '').replace(/\s+/g, ' ').slice(0, 120) }));
      flow.push(`round ${rounds} over after ${((tOver - tR) / 1000).toFixed(1)}s fast-forward ${JSON.stringify(endInfo)}`);
      await snap(`03_round${rounds}_end`);
      // wait for either next round or results
      const tWait = Date.now();
      const r = await waitActive(45000);
      flow.push(`after round ${rounds}: ${r === true ? 'next round active' : r === 'result' ? 'results screen' : 'TIMEOUT'} in ${((Date.now() - tWait) / 1000).toFixed(1)}s`);
      if (r === 'result') break;
      if (r === false) { res.ok = false; res.notes.push('stuck between rounds'); break; }
    }
    res.roundsPlayed = rounds;
    // results screen probe
    const tRes = Date.now();
    let resultInfo = null;
    for (let i = 0; i < 40; i++) {
      resultInfo = await page.evaluate(() => {
        const res = document.getElementById('result'); if (!res || !res.classList.contains('on')) return null;
        const vh = innerHeight;
        const btns = [...res.querySelectorAll('button')].filter((b) => b.offsetParent !== null).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, text: (b.innerText || '').replace(/\s+/g, ' ').slice(0, 28), y: Math.round(r.y), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), offscreen: r.bottom > vh || r.y < 0 }; });
        const toastHost = document.getElementById('progToastHost');
        return { title: (res.querySelector('h1,h2,.r-title,.title')?.innerText || '').replace(/\s+/g, ' ').slice(0, 80), text: res.innerText.replace(/\s+/g, ' ').slice(0, 600), btns, toastOpacity: toastHost ? getComputedStyle(toastHost).opacity : null, toastText: toastHost ? toastHost.innerText.replace(/\s+/g, ' ').slice(0, 200) : null };
      });
      if (resultInfo) break;
      await page.waitForTimeout(250);
    }
    res.resultsAfterMs = resultInfo ? Date.now() - tRes : null;
    res.results = resultInfo;
    await snap('04_results');
    // rematch
    const remSel = MODE === 'quick' ? '#btnQuickRematch' : '#btnAgain';
    const hasRem = await page.$(remSel);
    if (resultInfo && hasRem) {
      const tRm = Date.now();
      try { await page.tap(remSel, { timeout: 5000 }); } catch (e) { res.notes.push('rematch tap failed (' + e.message.slice(0, 60) + '), dispatching pointer events'); await page.evaluate((sel) => { const b = document.querySelector(sel); for (const t of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'touch' })); b.click(); }, remSel); }
      const r = await waitActive(30000);
      res.rematchToControlMs = r === true ? Date.now() - tRm : null;
      res.rematchState = await page.evaluate(() => { const G = window.__hs.G; return { phase: G.phase, mode: G.mode, player: !!G.player, t: G.t, screens: [...document.querySelectorAll('.screen.on')].map((e) => e.id) }; });
      if (r !== true) { res.notes.push('rematch did not reach a controllable round within 30s'); if (MODE === 'quick') res.ok = false; }
    } else if (resultInfo) { res.notes.push('no rematch button ' + remSel); if (MODE === 'quick') res.ok = false; }
    res.flow = flow;
    res.fastTotalMs = Date.now() - tStart;
  }
  if (res.pageErrors.length) res.ok = false;
  await browser.close();
  console.log(JSON.stringify(res));
})().catch((e) => { console.log(JSON.stringify({ ok: false, fatal: String(e && e.message || e).slice(0, 500) })); process.exit(1); });
