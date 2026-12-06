# Implementation progress (paused 2026-12-06)

Branch: `ccr-b9f21864-ulploy`. Plan and acceptance criteria: [SPEC.md](SPEC.md). Tests: [test/](test/).
This `dev/` folder is development material (spec, test harness, progress notes); delete it before merging to `main` or deploying if
you don't want it on the live site.

## Done (committed, verified headless)

| Change set | Commit | Status |
|---|---|---|
| CS1 Honest, never-stuck matchmaking + telemetry | `755ceab` | Done, all 9 items |
| CS2 Fairness & bug fixes (all modes) | `166777f` | Done, all 9 items |

Verified results (headless Chromium, phone viewport, offline/AI matches):
- **Soft-lock fixed:** servers unreachable while online now spawns the player for both roles (was a frozen round). Roster watchdog added.
- **Faster, honest queue:** Play→controllable ~6.0 s (was ~10.9 s); solo lock at 3 s when no other human is in the room (8 s window kept
  when another human is present). Bots show an "AI" chip and no ping everywhere (queue, VS, halftime, MVP, feed, nameplates).
  Copy distinguishes "Offline — playing with AI" from "Couldn't reach game servers — playing with AI".
- **Background handling:** a host that backgrounds a live match leaves at once; the other client's bots keep moving (34–83 m per 2 s; was 0)
  and its timer no longer jumps back (−2.5 s forward; was +5.5 s back). Leaver toast "👋 Name left — AI took over".
- Names escaped in every feed line; relay peers' names sanitised; public matches seat two humans as opponents.
- Analytics: match_start for queue matches, queue_result, boot_ready, net_event, rematch_tap, round_end {variant, ghostSec, soaked, spottedReason}.
- **Aim-assist tell removed:** stationary disguised hiders pulled to <1° in 0 of 102 trials (was 10 of 12).
- `playerHandle is not defined` crash in the finale flow fixed (news ticker, map vote and session leave now run).
- Feed "duplicates" were one line read twice on phones (missing space after the icon) — fixed; "spotted" lines rate-limited.
- Snow haptic pattern fixed; radial stick deadzone (0.18, curve 1.4) and bots judge the human by real speed; bot damage multiplier applies to
  every human victim incl. bombs; phantom coin-multiplier / "courage" text removed; admin gamertag, `?admin=1`, `?unlock=1` only work with
  `localStorage.hs_dev_tools = '1'` (reload after setting); level perks off in live multi-human matches.

## Not yet done

1. **Review of CS1+CS2** was started (two independent reviewers) and stopped when paused — re-run it before building on top.
2. **CS3a / CS3b — Quick Round mode (`?quick=1`)**: script ready in [workflows/next-quick-mode.js](workflows/next-quick-mode.js).
3. **CS4** core HUD & feel, **CS5** round-end moments/haptics/results, **CS6** boot/perf wins, sw.js precache + CACHE_NAME bump, README alignment.
4. Final adversarial review, full runtime verification, push.

## Known gaps / notes from the implementers
- When servers are silently unreachable (no fast failure), the 3 s solo lock happens while the queue still says "Connecting to matchmaking…";
  the "Couldn't reach game servers" copy appears only once the fallback chain reaches the local transport. The queue header can still read
  "ONLINE MATCHMAKING" in that case.
- With the 3 s solo lock, two players who press Play more than ~3 s apart land in separate AI matches (join-in-progress is still open).
- `rulesVariant()` in main.js is hard-wired to 'classic' until CS3a adds Quick.
- `hint()` is still last-writer-wins: the "You left the live match…" hint can be overwritten quickly (CS4 adds priorities).
- Phones show only the OLDEST feed item (`mobile_ui.css` hides `#feed > :nth-child(n+2)`), so the newest line can stay hidden — candidate for CS4.
- Low stick deflection (≈14 px) now gives a slow creep that bots ignore below 0.45 m/s; needs a real-device feel check.
- Perks switch back on if a live match turns solo mid-match (leaver/background exit).
- twoclient.js was flaky in 1 of 4 runs (the two local clients split when software-rendering stalls exceed the 3.6 s local peer timeout).
- Cache versions now: main.js v148, style.css v37, multiplayer v20, photon_config v7, ai_brains v17, match_flow v9, analytics v2,
  mobile_lobby v13, genre_king v4, progression v13, haptics v2, mobile_controls v12. sw.js untouched (CS6).

## How to resume
```bash
bash dev/test/serve.sh                     # static server on :8777
bash dev/test/syntax.sh                    # node --check on changed modules
node dev/test/smoke.js --mode classic --role hide --net offline --fast
node dev/test/smoke.js --mode classic --role hide --net blocked
node dev/test/twoclient.js --mode classic --bgsec 8
node dev/test/aim.js                       # touch aim-assist regression
```
Tests need Playwright with Chromium (`require('playwright')`); rendering is disabled during play (software WebGL is too slow), so they
measure logic/flow, not frame rate.
