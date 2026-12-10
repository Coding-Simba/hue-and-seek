// CS2 logic checks through window.__hs (rendering off, offline AI match):
//  - stick deadzone: 3 px thumb drift -> not moving / no displacement; 30 px -> moving; bots' "moving" follows real speed
//  - bot-vs-human damage scaling for the local human AND a (simulated) remote human, spray + bomb (customDmg)
//  - haptics: 'snow' fires its own pattern (not the water default)
//  - level perks apply in solo matches and not in live sessions
// Usage: node logiccheck.js [--port 8777]
const { chromium } = require('playwright');
const argv = process.argv.slice(2); const PORT = argv.includes('--port') ? argv[argv.indexOf('--port') + 1] : '8777';
(async () => {
  const out = { pageErrors: [] };
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await ctx.addInitScript(() => { try { localStorage.setItem('hs_analytics_optout', '1'); } catch (e) {} window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(p); return true; }; });
  await ctx.route(/firestore\.googleapis|identitytoolkit|securetoken/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => out.pageErrors.push(String(e.message).slice(0, 200)));
  await page.goto(`http://127.0.0.1:${PORT}/index.html?notut=1&quick=0&lobby=logic${Math.floor(Math.random() * 1e6)}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 });
  await page.evaluate(() => { const r = window.__hs.renderer; r.render = () => {}; r.clear = () => {}; });
  await ctx.setOffline(true);
  await page.tap('#mobPlayHideBtn');
  await page.waitForFunction(() => { const G = window.__hs.G; return G.player && G.phase === 'hide'; }, null, { timeout: 60000, polling: 250 });
  out.stick = await page.evaluate(() => {
    const h = window.__hs; const G = h.G; const cvs = h.renderer.domElement; const p = G.player;
    const fire = (type, x, y) => cvs.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true }));
    const home = { x: p.position.x, z: p.position.z, gy: p.userData.groundY };
    // One stick direction; the trial keeps the direction that moved furthest, so a wall next to the spawn does not
    // cap the displacement of the stronger deflections.
    const push = (dx, dy) => {
      p.position.x = home.x; p.position.z = home.z; p.userData.groundY = home.gy; h.stepSim(5, 1 / 60);
      fire('pointerdown', 150, 250); fire('pointermove', 150 + dx, 250 + dy);
      const x0 = p.position.x, z0 = p.position.z; let movingFrames = 0;
      for (let i = 0; i < 30; i++) { h.stepSim(1, 1 / 60); if (G.moving) movingFrames++; }
      const disp = Math.hypot(p.position.x - x0, p.position.z - z0); const spd = p.userData.spd || 0;
      fire('pointerup', 150 + dx, 250 + dy); h.stepSim(20, 1 / 60);
      return { movingFrames, dispM: +disp.toFixed(3), spd: +spd.toFixed(2) };
    };
    const trial = (dpx) => {
      const runs = [push(dpx, 0), push(-dpx, 0), push(0, dpx), push(0, -dpx)];
      const best = runs.reduce((a, b) => (b.dispM > a.dispM ? b : a));
      return { dpx, movingFrames: Math.max(...runs.map((r) => r.movingFrames)), dispM: best.dispM, spd: best.spd };
    };
    return [trial(3), trial(8), trial(14), trial(30), trial(55)];
  });
  out.damage = await page.evaluate(() => {
    const h = window.__hs; const G = h.G;
    const bot = (G.seekers || []).find((s) => s.userData?.actor?.isBot);
    const diff = h.AI.getDifficulty();
    const res = { difficulty: +diff.toFixed(2), expectedMul: +(0.5 + 0.5 * diff).toFixed(3) };
    // local human victim, spray
    G.hp = 140; G.player.userData.lastHitTick = -1e9; h.onCharHit(G.player, bot, { elemId: 'water' }); res.localSpray = 140 - G.hp;
    G.hp = 140; h.onCharHit(G.player, bot, { customDmg: 30, elemId: 'water' }); res.localBomb30 = 140 - G.hp; G.hp = 140;
    // a hider that is a human but not this client's player (what the room master resolves for a remote human)
    const hd = (G.allHiders || []).find((c) => c !== G.player && c.userData?.ai && c.userData?.actor?.isBot);
    const act = hd.userData.actor; const hp0 = hd.userData.ai.hp;
    hd.userData.ai.hp = 140; hd.userData.lastHitTick = -1e9; h.onCharHit(hd, bot, { elemId: 'water' }); res.botVictimSpray = 140 - hd.userData.ai.hp;
    act.isBot = false; act.isRemote = true;
    hd.userData.ai.hp = 140; hd.userData.lastHitTick = -1e9; h.onCharHit(hd, bot, { elemId: 'water' }); res.remoteHumanSpray = 140 - hd.userData.ai.hp;
    hd.userData.ai.hp = 140; h.onCharHit(hd, bot, { customDmg: 30, elemId: 'water' }); res.remoteHumanBomb30 = 140 - hd.userData.ai.hp;
    hd.userData.ai.hp = 140; h.onCharHit(hd, bot, { fromNet: true, netHp: 120, elemId: 'water' }); res.remoteHumanFromNetHp = hd.userData.ai.hp;
    act.isBot = true; act.isRemote = false; hd.userData.ai.hp = hp0;
    return res;
  });
  // level perks: on in a solo/AI match, off while MP reports a live (multi-human) session
  out.perks = await page.evaluate(() => {
    const h = window.__hs; const G = h.G; const pr = h.progression;
    const orig = pr.getActiveSeekerPerk; pr.getActiveSeekerPerk = () => 'grand_inquisitor';
    const hd = G.allHiders.find((c) => c !== G.player && c.userData?.ai && !c.userData.actor.eliminated); const hp0 = hd.userData.ai.hp;
    const probe = () => { hd.userData.inquisitorRevealUntil = 0; hd.userData.lastHitTick = -1e9; h.onCharHit(hd, G.player, { elemId: 'water' }); return (hd.userData.inquisitorRevealUntil || 0) > 0; };
    const solo = probe();
    const origLive = h.MP.isLiveSession; h.MP.isLiveSession = () => true; const live = probe(); h.MP.isLiveSession = origLive;
    pr.getActiveSeekerPerk = orig; hd.userData.ai.hp = hp0;
    return { perkAppliesSolo: solo, perkAppliesLive: live };
  });
  out.haptics = await page.evaluate(() => {
    const hp = window.__hs.haptics; window.__vib.length = 0;
    hp.fireGun('snow'); const snow = window.__vib.slice(); window.__vib.length = 0;
    return { snow: JSON.stringify(snow) };
  });
  await page.waitForTimeout(300);
  out.haptics.water = await page.evaluate(() => { window.__vib.length = 0; window.__hs.haptics.fireGun('water'); return JSON.stringify(window.__vib.slice()); });
  await browser.close();
  const st = out.stick; const d = out.damage;
  out.ok = st[0].movingFrames === 0 && st[0].dispM < 0.01 && st[3].movingFrames > 20 && st[4].dispM > st[3].dispM
    && d.remoteHumanSpray === d.localSpray && d.remoteHumanSpray <= d.botVictimSpray && d.remoteHumanBomb30 === d.localBomb30 && d.localBomb30 === Math.max(1, Math.round(30 * d.expectedMul))
    && out.haptics.snow !== out.haptics.water && out.perks.perkAppliesSolo && !out.perks.perkAppliesLive && !out.pageErrors.length;
  console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ ok: false, fatal: String(e.message).slice(0, 300) })); process.exit(1); });
