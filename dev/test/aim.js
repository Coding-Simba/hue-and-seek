// TC-1 regression: touch seeker aims 3 deg off a STATIONARY disguised hider and holds fire for 1 s (stepSim 60 x 1/60).
// Pass: no trial ends with the aim pulled to < 1 deg of the hider. Usage: node aim.js [--port 8777]
// Hiders and bot seekers are frozen for the test (their AI is skipped) so "stationary" is guaranteed; pitch is aimed at the
// hider centre so only the yaw error remains. Several angles/distances are tried per hider to find a line of sight.
const H = require('./harness.js'); const RT = require('./rt.js');
const argv = process.argv.slice(2); const PORT = argv.includes('--port') ? argv[argv.indexOf('--port') + 1] : '8777';
(async () => {
  const browser = await H.launch(); const ctx = await H.newPhone(browser); const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/index.html?notut=1&quick=0&lobby=aimchk${Math.floor(Math.random() * 1e6)}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hs && window.__hs.READY, null, { timeout: 150000, polling: 250 });
  await RT.setup(page); await ctx.setOffline(true);
  console.log('pointer coarse:', await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
  await page.tap('#mobPlaySeekBtn');
  await page.waitForFunction(() => window.__hs.G.phase === 'seek', null, { timeout: 90000, polling: 250 });
  const res = await page.evaluate(() => {
    const h = window.__hs; const G = h.G; const out = [];
    const hiders = (G.allHiders || []).filter(c => !c.userData?.actor?.eliminated && c.userData?.propId);
    // freeze every hider's AI (they stay put) and every bot seeker's AI (no shots -> no hit jukes) for the test
    for (const hd of hiders) hd.userData.isTutorialDummy = true;
    const bots = (G.seekers || []).filter(s => s !== G.player); for (const s of bots) s.userData.isTutorialSeeker = true;
    // Hold fire (G.firing) without letting a shot leave the nozzle (fireCd never reaches 0): a hit would make the hider
    // flinch/react, and an assist on a hider you are already hitting is not the TC-1 tell. We test the pull alone.
    const step = (n) => { for (let i = 0; i < n; i++) { if (G.firing) G.fireCd = 1e9; h.stepSim(1, 1 / 60); } G.fireCd = 0; };
    const centre = (c) => { const u = c.userData; return { x: c.position.x, y: (u.groundY || 0) + (u.specialY || 0) + (u.propId ? (u.height || 1) * 0.5 : 0.78) + (u.jy || 0), z: c.position.z }; };
    for (const hd of hiders) {
      let pulledOrEngaged = 0;
      for (const R of [6, 8, 10]) {
        for (let a = 0; a < 16 && pulledOrEngaged < 2; a++) {
          if (hd.userData?.actor?.eliminated) break;
          const tp = centre(hd);
          const ang = a / 16 * Math.PI * 2; const px = tp.x + Math.cos(ang) * R, pz = tp.z + Math.sin(ang) * R;
          if (h.blockedAt(px, pz, 0.5)) continue;
          G.player.position.x = px; G.player.position.z = pz; G.player.userData.groundY = h.groundHeightAt ? h.groundHeightAt(px, pz) : G.player.position.y;
          const want = Math.atan2(-(tp.x - px), -(tp.z - pz));
          const off = 3 * Math.PI / 180;
          G.yaw = want + off; G.pitch = -0.05; G.firing = false; step(2);
          const cam = h.camera.position; const pitchWant = Math.atan2(tp.y - cam.y, Math.hypot(tp.x - cam.x, tp.z - cam.z));
          G.yaw = want + off; G.pitch = pitchWant; step(1); G.yaw = want + off; G.pitch = pitchWant;
          const y0 = G.yaw; G.firing = true; step(60); G.firing = false;
          const tp2 = centre(hd); const moved = Math.hypot(tp2.x - tp.x, tp2.z - tp.z);
          const want2 = Math.atan2(-(tp2.x - G.player.position.x), -(tp2.z - G.player.position.z));
          let d = G.yaw - want2; d = Math.atan2(Math.sin(d), Math.cos(d));
          const errAfter = Math.abs(d) * 180 / Math.PI; const yawMoved = Math.abs(G.yaw - y0) * 180 / Math.PI;
          out.push({ prop: hd.userData.propId, R, a, hiderMovedM: +moved.toFixed(2), spd: +(hd.userData.spd || 0).toFixed(2), errBeforeDeg: 3, errAfterDeg: +errAfter.toFixed(2), yawMovedDeg: +yawMoved.toFixed(2) });
          if (yawMoved > 0.5) pulledOrEngaged++;
        }
      }
    }
    for (const hd of hiders) hd.userData.isTutorialDummy = false; for (const s of bots) s.userData.isTutorialSeeker = false;
    return out;
  });
  const stationary = res.filter(r => r.hiderMovedM < 0.05);
  const pulled = stationary.filter(r => r.errAfterDeg < 1);
  console.log(JSON.stringify(res.filter(r => r.yawMovedDeg > 0.05).slice(-30)));
  console.log(`trials=${res.length}, stationaryTrials=${stationary.length}, yawMovedTrials=${res.filter(r => r.yawMovedDeg > 0.05).length}, pulled-to-<1deg=${pulled.length}`, JSON.stringify(pulled.slice(0, 10)));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
