# Implementation progress (paused 2026-12-06)

Branch: `ccr-b9f21864-ulploy`. Plan and acceptance criteria: [SPEC.md](SPEC.md). Tests: [test/](test/).
This `dev/` folder is development material (spec, test harness, progress notes); delete it before merging to `main` or deploying if
you don't want it on the live site.

## Done (committed, verified headless)

| Change set | Commit | Status |
|---|---|---|
| CS1 Honest, never-stuck matchmaking + telemetry | `755ceab` | Done, all 9 items |
| CS2 Fairness & bug fixes (all modes) | `166777f` | Done, all 9 items |
| Review fixes for CS1+CS2 (two reviewers) | commit after `5edabe5` | Done (see below) |

Verified results (headless Chromium, phone viewport, offline/AI matches):
- **Soft-lock fixed:** servers unreachable while online now spawns the player for both roles (was a frozen round). Roster watchdog added.
- **Faster, honest queue:** Play→controllable ~6.0 s offline (was ~10.9 s). Solo lock (no other human in the room): 3 s offline or
  when the server room was joined quickly; otherwise 1.5 s after joining (so a slow connection still gets a real chance to meet
  someone); 5 s cap when no server room is joined at all. 8 s window kept when another human is present, for rematches of live
  matches and for party queues. Bots show an "AI" chip and no ping everywhere (queue, VS, halftime, MVP, feed incl. Paint Pot and
  Decoy lines, nameplates). Copy distinguishes "Offline — playing with AI" from "Couldn't reach game servers — playing with AI".
- **Servers unreachable while online:** pill reads "CONNECTING…" until a room is joined, then "Game servers slow to answer · AI
  match in Ns" after 2.5 s; a lock with no room shows "Couldn't reach game servers — playing with AI" (pill, queue notice, lobby
  banner), tracks `net_event {k:'unreachable', stage:'lock'}` and reports transport `'none'`. Play→controllable ~8.1 s in this case.
- **Background handling:** a host that backgrounds a live match (or its VS intro) leaves at once; the other client's bots keep moving
  (34–216 m per 2 s; was 0) and its timer no longer jumps back (−2.5 s forward; was +5.5 s back). Leaver toast "👋 Name left — AI took over".
  A guest ignores late prep-phase clock syncs once its hunt has started, and a guest's time-up ending is dropped if the master's clock
  put time back on the hunt timer (the cause of a frozen-round artefact in earlier two-client runs).
- Names escaped in every feed line; relay peers' names sanitised; public matches seat two humans as opponents.
- Analytics: match_start for queue matches, queue_result, boot_ready, net_event, rematch_tap, round_end {variant, ghostSec, soaked, spottedReason}.
- **Aim-assist tell removed:** stationary disguised hiders pulled to <1° in 0 of 73/101/75 trials (was 10 of 12). aim.js now stops
  real animal props and excludes trials where the hider was airborne or moving (the assist is meant to help on those).
- `playerHandle is not defined` crash in the finale flow fixed (news ticker, map vote and session leave now run).
- Feed "duplicates" were one line read twice on phones (missing space after the icon) — fixed; "spotted" lines rate-limited.
- Snow haptic pattern fixed; radial stick deadzone (0.18, curve 1.15: half deflection ≈ 34% speed) and bots judge the human by real speed; bot damage multiplier applies to
  every human victim incl. bombs; phantom coin-multiplier / "courage" text removed; admin gamertag, `?admin=1`, `?unlock=1` only work with
  `localStorage.hs_dev_tools = '1'` (reload after setting); level perks off in live multi-human matches.

## Not yet done

1. **CS3a / CS3b — Quick Round mode (`?quick=1`)**: script ready in [workflows/next-quick-mode.js](workflows/next-quick-mode.js).
2. **CS4** core HUD & feel, **CS5** round-end moments/haptics/results, **CS6** boot/perf wins, sw.js precache + CACHE_NAME bump, README alignment.
3. Final adversarial review, full runtime verification, push.

## Known gaps / notes from the implementers
- Two players who press Play more than a few seconds apart still land in separate AI matches (join-in-progress is still open).
- The 5 s "no room joined" cap is shorter than Photon's 7.2 s connect timeout, so the relay fallback is rarely reached for a solo
  queue; it still runs for party queues (8 s). The real Photon join latency on phones was not measured (no live servers in tests).
- `rulesVariant()` in main.js is hard-wired to 'classic' until CS3a adds Quick.
- `hint()` is still last-writer-wins: the "You left the live match…" hint can be overwritten quickly (CS4 adds priorities).
- Phones show only the OLDEST feed item (`mobile_ui.css` hides `#feed > :nth-child(n+2)`), so the newest line can stay hidden — candidate for CS4.
- Low stick deflection (≈14 px) gives a slow creep (0.3 m/s) that bots ignore below 0.45 m/s, and footstep cadence does not scale with
  speed; needs a real-device feel check.
- Perks switch back on if a live match turns solo mid-match (leaver/background exit).
- twoclient.js now spaces the two Play taps and reports ok:false when the clients did not meet in one live match or the background
  acceptance fails (it used to pass on split matches). Backgrounding during a 2-human QUEUE is still not handled (outside the spec).
- Cache versions now: main.js v149, style.css v37, multiplayer v21, photon_config v8, ai_brains v18, match_flow v10, analytics v3,
  hue_layer v5, hider_tricks v11, mobile_lobby v13, genre_king v4, progression v13, haptics v2, mobile_controls v12. sw.js untouched (CS6).

## How to resume
```bash
bash dev/test/serve.sh                     # static server on :8777
bash dev/test/syntax.sh                    # node --check on changed modules
node dev/test/smoke.js --mode classic --role hide --net offline --fast
node dev/test/smoke.js --mode classic --role hide --net blocked
node dev/test/twoclient.js --mode classic --bgsec 8
node dev/test/smoke.js --mode classic --role seek --net blocked
node dev/test/aim.js                       # touch aim-assist regression
node dev/test/feedcheck.js                 # feed duplicates / AI chips
node dev/test/logiccheck.js                # stick deadzone, damage scaling, haptics, perks
```
Tests need Playwright with Chromium (`require('playwright')`); rendering is disabled during play (software WebGL is too slow), so they
measure logic/flow, not frame rate.
