# Implementation progress (updated 2026-12-10)

Branch: `ccr-b9f21864-ulploy`. Plan and acceptance criteria: [SPEC.md](SPEC.md). Tests: [test/](test/).
This `dev/` folder is development material (spec, test harness, progress notes); delete it before merging to `main` or deploying if
you don't want it on the live site.

## Done (committed, verified headless)

| Change set | Commit | Status |
|---|---|---|
| CS1 Honest, never-stuck matchmaking + telemetry | `755ceab` | Done, all 9 items |
| CS2 Fairness & bug fixes (all modes) | `166777f` | Done, all 9 items |
| Review fixes for CS1+CS2 (two reviewers) | `e4ee3a4` | Done (see below) |
| CS3a Quick mode infrastructure, flow and matchmaking | `1c736de` | Done (see "Quick mode (CS3a)") |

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

## Quick mode (CS3a)

- `quick_mode.js` holds the shared rules (`QUICK_RULES`), the lobby preference (`?quick=1` / `?quick=0` override and persist to
  `localStorage.hs_quick_v1`; default off) and the active-match rules (`setActiveRules` / `isQuickMatch`). Every module imports it as
  `./quick_mode.js?v=1` — keep one URL everywhere, or modules get separate copies of its state.
- Lobby: `#mobQuickToggle` (above the Play buttons) and `#btnQuickToggle` (desktop, above the Play crests); with Quick on the Play
  sub-captions read "Quick 30-second round" (the tutorial's `syncLobbyBadges` owns the mobile captions, "Solo Dojo First" wins).
- Matchmaking: rosters carry `rules`; the composer's rules win on every client (`onMatchLocked` / `startHide` / `startSeek` call
  `setActiveRules(roster.rules)`). Photon rooms list a `rules` property and Quick rooms are named `hs_<shard>_qk_<n>`; relay lobby
  topics are `hueseek/v5/<shard>/lobby/<rules>/<map>`; the BroadcastChannel is `hueseek_photon_shared_v2` and DISCOVER/OFFER only pair
  equal rules. `appVersion` is `hueseek-5v5-v4`. Quick always plays Meadowbrook.
- Timers: prep 8 s with a human hider (4 s when only seekers are human), hunt 30 s (`rosterTimings`). Solo early start: disguised and
  still for 3 s and ≥ 5 s into prep → seekers land; the HUD timer and the "Seekers land in 3…" banner (`#quickCountdown`) show the
  landing time, moving pushes it back. Live rooms keep the fixed prep. The bots' sky drop glides to land on the early start.
- One round per match: no halftime, cinematic or auto replay; results ~0.4 s after the whistle in a compact layout
  (`#result.quick-results`: outcome, reason line, XP line, `#btnQuickRematch`, Menu, collapsed `#btnQuickDetails`).
- Rematch: solo → same roster/bots/map with sides swapped, no queue/VS (`MP.adoptSoloRoster`), controllable ~0.1 s after the tap;
  a match with other humans → Rematch Lobby on the other side, Quick rules kept.
- P-4: Play again / Switch side / Next world after a match pass `skipTutorialCheck` (and the finished match's rules).
- Analytics `variant` = rules of the current match (lobby/queue: the preference); `quick_toggle {on}` when the toggle changes.
- Tests: `node dev/test/quickcheck.js` (early start + countdown + drop landing; Quick and Classic queues never meet).

## Not yet done

1. **CS3b — Quick rules** (3/5 soak win rule, systems off, fairness preset, plaza arena, tuning): see
   [workflows/next-quick-mode.js](workflows/next-quick-mode.js).
   **Paused (2026-12-13), see "Paused parallel build" below.**
2. **CS4** core HUD & feel, **CS5** round-end moments/haptics/results, **CS6** boot/perf wins, sw.js precache + CACHE_NAME bump, README alignment.
3. Final adversarial review, full runtime verification, push.

## Paused parallel build (2026-12-13)

CS3b, CS4, CS5 and CS6 were being built at the same time, each in its own worktree from `bcaaa20`, when the work was paused. The
committed game code on this branch is still the verified CS3a state. Each set's work is saved in `dev/wip/`:

| Set | File | State |
|---|---|---|
| CS3b Quick rules | [wip/cs3b-partial.patch](wip/cs3b-partial.patch) | Unfinished, unverified (12 files incl. new `dev/test/quickrules.js`). The agent was mid-way through AI tuning: its last edit set `botWarmupSec 3` and `botDifficulty 0.7` in `quick_mode.js` as an experiment, not a decision. |
| CS4 Core HUD & feel | [wip/cs4-partial.patch](wip/cs4-partial.patch) | Unfinished, unverified (new `core_hud.js`, `core_hud.css`, `disguise_spot.js`). |
| CS5 Round-end moments | [wip/cs5-partial.patch](wip/cs5-partial.patch) | Unfinished, unverified. |
| CS6 Boot/perf/PWA/docs | [wip/cs6-done.patch](wip/cs6-done.patch) | Committed by its agent (all 6 items, plus `dev/test/swcheck.js`); the agent's own test report was not returned, so re-run the smokes and `swcheck.js` after merging. |

To resume: for each set, `git worktree add ../hs-<set> -b wip/<set> bcaaa20`, then `git apply --index dev/wip/<set>-partial.patch`
(CS6: `git am dev/wip/cs6-done.patch`), finish and test, then merge the four branches into this one, bump every changed module's
`?v=` once at all import sites (the sets deliberately did not), re-check `sw.js` with `node dev/test/swcheck.js`, and delete `dev/wip/`.

## Known gaps / notes from the implementers
- Two players who press Play more than a few seconds apart still land in separate AI matches (join-in-progress is still open).
- The 5 s "no room joined" cap is shorter than Photon's 7.2 s connect timeout, so the relay fallback is rarely reached for a solo
  queue; it still runs for party queues (8 s). The real Photon join latency on phones was not measured (no live servers in tests).
- Quick results decide Victory/Defeat with the Classic round outcome for now (hiders win if any survive the whistle; seekers must
  soak all 5) — CS3b brings the 3-of-5 rule and the spec's reason lines. Quick still runs every Classic system (Fever, Frenzy, world
  events, paint drain, giggles, perks…) until CS3b.
- A Quick match awards the full match XP/tokens/trophies of a 2-round Classic match (`recordSeriesOutcome`), and its toast says
  "Series Victory" — far more reward per minute than Classic; decide on scaling (CS4 banks the toasts).
- The lobby world card still says "Quick Play" (random map) when the ⚡ Quick toggle is on, but Quick always plays Meadowbrook.
- `hint()` is still last-writer-wins: the "You left the live match…" hint can be overwritten quickly (CS4 adds priorities).
- Phones show only the OLDEST feed item (`mobile_ui.css` hides `#feed > :nth-child(n+2)`), so the newest line can stay hidden — candidate for CS4.
- Low stick deflection (≈14 px) gives a slow creep (0.3 m/s) that bots ignore below 0.45 m/s, and footstep cadence does not scale with
  speed; needs a real-device feel check.
- Perks switch back on if a live match turns solo mid-match (leaver/background exit).
- twoclient.js now spaces the two Play taps and reports ok:false when the clients did not meet in one live match or the background
  acceptance fails (it used to pass on split matches). Backgrounding during a 2-human QUEUE is still not handled (outside the spec).
- Cache versions now: main.js v150, style.css v38, match_flow.css v4, mobile_lobby.css v13, multiplayer v22, photon_config v9,
  ai_brains v18, match_flow v11, analytics v3, hue_layer v5, hider_tricks v11, mobile_lobby v14, genre_king v4, progression v14,
  haptics v2, mobile_controls v12, seeker_skydrop v10, tutorial v4, quick_mode v1 (new). sw.js untouched (CS6 adds quick_mode.js).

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
node dev/test/smoke.js --mode quick --role hide --net offline --fast   # also --role seek
node dev/test/twoclient.js --mode quick --bgsec 8
node dev/test/quickcheck.js                # quick early start, countdown, rules-separated queues
```
Tests need Playwright with Chromium (`require('playwright')`); rendering is disabled during play (software WebGL is too slow), so they
measure logic/flow, not frame rate.
