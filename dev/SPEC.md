# Hue & Seek — implementation spec (from the Dec 2026 audit)

Repo: /home/user/hue-and-seek, branch `ccr-b9f21864-ulploy` (already checked out). Pure static web build: index.html + unbundled ES modules,
three.js in vendor/, Photon SDK in vendor/. No package.json, no build step. Android APK is a Capacitor shell built elsewhere from these files.

Evidence: the audit report given to the owner, plus private audit notes that are deliberately NOT committed (this repo is public and
the notes describe security issues that are not fixed yet). The finding ids below (CL-*, SK-*, P-*, TC-*, MP-*, M-*) refer to those notes.
Line numbers in those notes refer to the ORIGINAL commit 333ed12; earlier change sets may have shifted them — re-locate by searching.

## Global rules (every change set)
1. Classic mode (the current default game) must keep working and keep its design, except the bug/honesty/fairness fixes listed for "all modes".
   New design lives behind Quick mode (see "Quick rules contract").
2. Work only in the repo working tree. Never touch vendor/. Never push. No new dependencies, no bundler. Match the existing code style
   (ES modules, 2-space indent, semicolons, single quotes). Keep `window.__hs` and every existing export; you may ADD fields to `window.__hs`.
3. Cache busting: whenever you change a module that is imported with a `?v=N` query, bump N at every import site; bump `main.js?v=` in index.html
   and the `?v=` of any CSS you change. (CS6 bumps sw.js CACHE_NAME and its precache list once at the end.)
4. Prefer small, local, well-named helpers over sprawling edits. Comment WHY for non-obvious behaviour. Do not leave dead code you created.
5. Verify before committing:
   - `bash dev/test/serve.sh` (starts the static server on 127.0.0.1:8777 if needed)
   - `bash dev/test/syntax.sh` (node --check on every changed .js)
   - Smoke tests (each prints one JSON line; run them from the repo root; ONE browser test at a time — the machine has 4 CPUs):
     `node dev/test/smoke.js --mode classic --role hide --net offline --fast`
     `node dev/test/smoke.js --mode classic --role seek --net offline --fast`
     `node dev/test/smoke.js --mode classic --role hide --net blocked`   (servers unreachable while online — the soft-lock case)
     `node dev/test/smoke.js --mode quick --role hide --net offline --fast` (once Quick exists)
     `node dev/test/twoclient.js --mode classic --bgsec 8`  (two clients over BroadcastChannel; host background + resume)
     Add `--shots --out <dir>` to smoke.js for screenshots (slow: software rendering). Read smoke.js to see exactly what it checks.
     A smoke JSON with "ok": false, any pageErrors, or new consoleErrors is a failure you must fix (or explain if pre-existing).
     Baseline (before any change): classic offline hide → ok, Play→control ~10.9 s, rematch via #btnAgain NOT reached (G.mode was 'seek', P-4);
     classic blocked → SOFT-LOCK; consoleErrors contained "[endCinematic] onDone ReferenceError: playerHandle is not defined".
   - For logic you add, prefer a tiny scripted check through `window.__hs` in a throwaway script outside the repo.
6. Commit on the current branch with a clear message (subject ≤ 72 chars + body listing the changes), ending with exactly these two lines:
   Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   Claude-Session: https://claude.ai/code/session_01BJ12NLq6cgG7fX2rd4Dwmo
   Do not put model identifiers anywhere else. Do not commit scratch files. `git status` must be clean after your commit.
7. Your final answer: what you changed (file:function), what you verified (paste the key smoke JSON fields), anything you could not do and why,
   and risks the next stage should know about. Be honest — partial is fine if reported as partial.

## Quick rules contract (shared by CS3a/CS3b/CS4/CS5 — do not diverge)
New module `quick_mode.js` (repo root), imported by main.js (and others as needed):
```js
export const QUICK_RULES = Object.freeze({
  prepMaxSec: 8,          // hide prep when a human is hiding
  prepMinSec: 5,          // earliest early-start
  stillToStartSec: 3,     // solo: prep ends once the human hider is disguised and still this long (and prepMinSec elapsed)
  prepSeekerOnlySec: 4,   // prep when no human hider (player is seeking); the seeker drop/intro is compressed into it
  huntSec: 30,
  seekerWinSoaks: 3,      // seekers win the instant 3 of 5 hiders are soaked; otherwise hiders win at the whistle
  botWarmupSec: 5,        // replaces the 25 s ramp in ai_brains (disguise reading 30%→100%)
  revealAtSec: 10,        // every living hider (bots too) gives ONE giggle at 10 s left...
  revealWarnSec: 4,       // ...warned this many seconds before via the existing hider_tricks warning arc/cue
  finalStingSec: 8,       // one audio sting + one small banner at 8 s left (replaces Frenzy/Overdrive/Fever/world events)
  wrongSprayPenaltySec: 2,
  finalWrongSprayPenaltySec: 1,
  arenaRadius: 17,        // Meadowbrook plaza arena radius in Quick
  uniformHiderHp: 140,    // every hider (human/bot, any prop) has this max HP in Quick; same regen for bots and humans
  botDifficulty: 0.35,    // fixed, shown as "Bots: Gentle"
});
export function isQuickPreferred()        // lobby preference: URL ?quick=1 / ?quick=0 overrides and persists to localStorage 'hs_quick_v1'
export function setQuickPreferred(on)
export function setActiveRules(rules)      // 'quick' | 'classic' — called at match start from roster.rules
export function isQuickMatch()             // true only while the CURRENT match uses quick rules
```
- The lobby preference picks which queue you join; the MATCH rules come from `roster.rules` (set when the roster is composed/locked)
  so every client in a room applies the same rules. Default preference: OFF (Classic) unless ?quick=1 or the saved toggle says on.
- Quick matches are Meadowbrook-only (plaza arena) and one round each; results show a primary `#btnQuickRematch` button.
- `window.__hs.quick = { isQuick: isQuickPreferred, isQuickMatch, rules: QUICK_RULES, setQuickPreferred }` (smoke.js reads `__hs.quick.isQuick()`).
- Analytics `variant` field = 'quick' | 'classic'.

## CS1 — Honest, never-stuck matchmaking + telemetry (ALL modes)
1. Soft-lock fix (runtime-confirmed root cause): multiplayer.js `handleLockedRoster` (orig ~2684-2686) sets `myActorId = transport.myActorId()`
   even when that transport never joined, so `roster.localActorId` matches no slot and `G.player` is never set (round starts frozen).
   Use the transport id only when `transport.isJoined()`; otherwise keep the id the roster was composed with. Also add a watchdog in main.js:
   right after `launchRosterMatch` starts a round, if `G.player` is still null, log a warning, track `net_event {k:'roster_rescue'}`, build
   `MP.buildInstantLocalRoster(...)` for the same mode/map and start that instead (the player must ALWAYS get a controllable round).
   Acceptance: `smoke.js --net blocked` → spawned true, ok true (both roles).
2. Honest status copy: distinguish true offline (`navigator.onLine === false`) — "📡 Offline — playing with AI" — from servers unreachable
   (offlineFallback while online) — "Couldn't reach game servers — playing with AI". Update computeQueueStatusText (multiplayer.js ~2614),
   the queue pill, #qOfflineNotice, #lobbyOfflineBanner and syncOfflineNoticeUI (main.js). Never say "No internet" when online.
3. Honest AI (MP-2/P-6): bots must never look like humans.
   - Remove the staged "natural arrival" theatre and fake ping/jitter for bots (multiplayer.js buildNaturalBackfillSchedule ~1818-1870,
     ~2641-2646 ping wave / 'joining' badge). Bots may still fill visually, but every bot row shows an "AI" chip and NO ms value.
   - Queue rows (main.js ~4936-4946), VS cards (main.js ~5004-5006), halftime/results rosters & MVP cards (match_flow.js), kill feed entries
     about bots, 3D nameplates if they exist: mark bots with a small "AI" tag (e.g. `<span class="ai-tag">AI</span>` in DOM; in plain-text
     feed lines use " 🤖"). Humans keep their ping. Status line honest, e.g. "Looking for players… 1 found · AI fills the rest".
   - The "ONLINE MATCHMAKING" pill (index.html ~245) must not claim online when the match is offline/AI-only.
4. Faster honest solo lock: add `soloQueueSeconds: 3` to PHOTON_CONFIG. In tickQueue (multiplayer.js ~2772-2812): if no OTHER human is in the
   room after soloQueueSeconds, lock with AI now; if another human is present keep the existing queueMaxSeconds window (8 s) for more humans.
   Offline (BroadcastChannel/no transport) uses the same rule (it currently pads to ~7.5 s). Acceptance: smoke playToControlMs ≲ 6 s solo
   (was ~10.9 s; the VS card 2.5 s and world build remain).
5. Leaver toast: when a remote human leaves mid-match and AI takes over (main.js onRemotePeerLeft ~5393-5423), pushFeed
   "👋 <name> left — AI took over" (escaped).
6. Background handling (MP-3, runtime-confirmed: a hidden master freezes every bot on the peer and rewinds its clock):
   on `visibilitychange` → hidden during a LIVE session (MP.isLiveSession()), leave the room immediately via the existing leave path
   (send LEAVE so peers run their AI takeover), convert remaining remote humans locally to AI (same path as a peer leaving), and keep playing
   locally vs AI. When visible again show a hint "You left the live match while the app was in the background — playing on with AI".
   Do nothing special in solo matches (the game already pauses because rAF stops). Acceptance: twoclient.js → while the host is backgrounded
   the other client's bots keep moving (whileHostBackgrounded[*].move2s > 0 after the first sample) and its timer never jumps backwards
   (afterResume.otherTimerJumpBack ≤ 0.5).
7. XSS (MP-6): escape actor names everywhere they go into innerHTML (pushFeed call sites main.js ~4187, 5322, 6973, 7674, 7691, 7705, and any
   other `${name}` into innerHTML you find); run sanitizeGamertag on names received from MQTT peers (multiplayer.js ~1052-1103) like Photon does.
8. Two humans who meet in PUBLIC matchmaking should be opponents: in composeLobbySlots (multiplayer.js ~2457-2482), if all humans asked for the
   same team and there are ≥2 humans, seat the later-joined human(s) on the other team (only when that team has room). Party rooms unchanged.
9. Analytics (MP-8, M-6) — analytics.js + call sites:
   - `match_start` for queue-locked matches too (onMatchLocked main.js ~5246; today only instant local rosters log it) with
     {mode, map, humans, transport: 'photon'|'relay'|'local'|'offline', queueSec, variant}.
   - `queue_result` {waitMs, humans, bots, transport, variant}; `boot_ready` {ms} when READY becomes true (main.js ~3990);
     `net_event` {k: 'fallback'|'peer_left'|'left_hidden'|'roster_rescue'|'unreachable'}; `rematch_tap` {variant};
     `round_end` gains {variant, ghostSec, soaked: bool, spottedReason (string or '')}.
   - session_start gains {variant: preference, build: GAME_VERSION}. Respect opt-out exactly as today.

## CS2 — Fairness & bug fixes (ALL modes)
1. Delete the second touch aim-assist (main.js ~8578-8599, the block starting "Subtle fair touch aim-assist magnetism"): it pulls the aim onto
   STATIONARY disguised hiders (runtime-confirmed 3°→0.07° in 1 s). Keep mobile_controls.applyAimAssist (it skips stationary targets).
   Acceptance: re-run dev/test/aim.js — no trial may pull a
   stationary (spd 0) disguised hider to < 1°.
2. `playerHandle is not defined` ReferenceError in finishRoundFlow (main.js ~6748, renderBreakingNews playerName). Use the real player name
   (MP.getPlayerName()). It currently aborts the rest of the finale flow (map vote init etc.). Acceptance: no such consoleError in smoke.
3. Kill feed duplicates: every event appears twice (once "🫧Name…" and once "🫧 Name…"). Find the double producer (likely two systems both
   pushing, e.g. genre_king/world_events + main pushFeed, or pushFeed + a toast mirror) and keep exactly one. Rate-limit "X spotted a disguised …"
   lines: per (seeker,target) at most once per 8 s and globally at most one per 2.5 s.
4. haptics.js ~386 checks `'ice'` but the element id is `'snow'` (elemental_guns.js:14) — fix so Snow gets its own pattern.
5. Stick deadzone (TC-9 / verification missed issue): a resting thumb (~3 px) currently sets G.moving and leaks step sounds/"moving" to bots.
   Use a radial deadzone of ~0.18 of the joystick radius with a gentle response curve (exponent ~1.4) in main.js (~7801-7806, 8627-8635),
   and derive the "moving" flag bots read from actual speed (> 0.45 m/s) rather than raw input.
6. Bomb damage vs humans skips botVsHumanMul (main.js ~7449-7450 + 5747-5750 customDmg) and non-master humans get full bot damage (MP-7):
   apply the multiplier whenever the shooter is a bot and the victim is a human (`!victim.userData.actor.isBot`), on whichever client resolves it.
7. Phantom promises: the wanted-stars HUD/hint promise a 1.25–2.5× coin multiplier no code applies (genre_king.js ~30, 929, 946-947) and the
   win subtitle shows '+N courage' that scores nothing (main.js ~8542-8544). Remove the false promises from the text (keep stars as flavour).
8. Admin backdoor (M-2): progression.js ADMIN_ACCOUNTS (line ~12) promotes a gamertag to Lv 99 + 5000 tokens on any name edit; ?admin=1 and
   ?unlock=1 bypass unlocks. Gate ALL of them behind a dev switch `localStorage.hs_dev_tools === '1'` (owner can still enable it on their own
   device) — do not delete the admin code. Do not print or copy the admin gamertag anywhere new.
9. Level-gated stat perks must not apply in live (multi-human) matches: getCharHiderPerk/getCharSeekerPerk (main.js ~4246-4256) return 'none'
   when MP.isLiveSession() (they also never sync to peers, so peers disagree today).

## CS3a — Quick mode infrastructure, flow and matchmaking
1. Create quick_mode.js per the contract. Wire `window.__hs.quick`. Lobby toggle: a clearly visible chip on the mobile lobby near the Play
   buttons (id `mobQuickToggle`) and on desktop (id `btnQuickToggle`): "⚡ Quick 30s" ON/OFF; when ON, Play button subtitles read
   "Quick 30-second round". Persist via setQuickPreferred.
2. Matchmaking separation: quick-preferring players only meet quick players. Roster carries `rules: 'quick'|'classic'`. Photon: add a `rules`
   custom room property to create/expected properties and room names (multiplayer.js ~296-340). MQTT: include rules in the lobby topic.
   Local/BroadcastChannel: include rules in DISCOVER/OFFER matching. Bump PHOTON_CONFIG.appVersion to 'hueseek-5v5-v4' and MQTT topic version
   to v5 (packet semantics changed). Quick forces map 'meadow'.
3. Timers & flow for quick matches (read rules from roster.rules → setActiveRules at startHide/startSeek):
   - prep = prepMaxSec with a human hider, prepSeekerOnlySec otherwise; hunt = huntSec (the 3 roster sites: match_flow.js ~103-104, ~421-422,
     multiplayer.js ~2570-2571, plus buildInstantLocalRoster).
   - Solo early start: when the local human hider has been disguised and not moving for stillToStartSec and at least prepMinSec of prep has
     elapsed, end prep now. Show "Seekers land in 3…" countdown in the last 3 s of prep. In live rooms, no early start (fixed prep).
   - The seeker sky-drop must fit inside the short prep (seeker_skydrop.js uses the prep duration — verify it compresses cleanly; the gun must be
     usable the moment the hunt starts).
   - One round per quick match: no halftime, no second round, no auto replay (viral highlight) and no end cinematic. At the whistle (or the 3rd
     soak) go to the results screen within ~1.5 s (CS5 adds the outcome slam; until then just go straight to results).
   - Results (quick): reuse #result but in a compact quick layout: outcome title + one reason line + personal XP line, a primary, largest
     `#btnQuickRematch` ("⚡ Rematch · swap sides") and `#btnMenu`; hide the replay/share/cover/journey/map-vote/ticker/MVP blocks behind a
     collapsed "Details" toggle. Rematch (solo/AI match): swap roles, keep the same roster/bots/map, skip queue and VS, controllable ≤ 3 s after the
     tap (smoke.js measures rematchToControlMs; target ≤ 3500). Live room (≥2 humans): fall back to the existing Rematch Lobby path for now.
   - 'Play again' must never drop a player who has finished a match into the dojo (P-4): pass skipTutorialCheck when re-queueing after a match.
4. Acceptance: `smoke.js --mode quick --role hide --net offline --fast` → ok, quickActive true, roster.hunt 30, results reached, rematch ≤ 3.5 s,
   roundsPlayed 1; same with --role seek; classic smoke runs unchanged (2 rounds).

## CS3b — Quick rules, fairness preset, arena, AI tuning
Apply ONLY when isQuickMatch():
1. Win rule: seekers win the instant soaked ≥ seekerWinSoaks; otherwise hiders win when the hunt timer hits 0. Show "Soak 3 to win" / "2/3 soaked"
   on the seeker HUD and "Stay hidden: 2 of 3 soaks left" style info for hiders. Scoring = this rule (no points math for the round outcome);
   results reason line: e.g. "Seekers soaked 3/5 in 0:21" / "Hiders win — 3 of 5 unseen at the whistle" / for the local hider who was soaked:
   "You were spotted: <reason>" where reason comes from the dominant bot suspicion term (moved in view / odd spot / no twin nearby /
   giggle heard / undisguised) or "soaked by <name>" for humans. Store it as G.spottedReason for analytics round_end.
2. No bubble cage: a soaked hider is eliminated immediately (becomes a ghost who can still haunt).
3. Water blaster only for everyone (players' elem gun & bots' 52% non-water roll progression.js ~882-900). Splash Bomb off for seekers (keep
   Echo Pulse, which warns hiders). Heat-arc crosshair off (genre_king.js updateCrosshairHeat early return). Fever reveal rings off.
4. Systems off: paint drain/repaint/pots (paint stays fresh; hide pots), world events (Spirit Wind/Lantern Dusk/Prop Bounty), Overtime Frenzy,
   Hue Overdrive, Fever time, wanted stars, the 35 s auto-giggle and the extra bot chime (ai_brains ~2142-2151), boop/bait, decoy, whistle.
   Replace with: at revealAtSec+revealWarnSec show the existing warning arc/cue on every living hider, at revealAtSec every living hider
   (bots too) giggles ONCE (same sound cue radius as today's giggle so bots/humans can hear it); at finalStingSec one audio sting + small banner.
5. Fairness: paceGovernor returns 1; difficulty fixed to botDifficulty (no streak/level drift) and the queue/VS/HUD shows "Bots: Gentle";
   level perks off; every hider maxHp = uniformHiderHp and bots use the human regen (14 HP/s after 4.5 s); wrong-spray penalty
   wrongSprayPenaltySec (finalWrongSprayPenaltySec in the last finalStingSec), and BOT seekers pay the same penalty for spraying real props
   (or stop free probe sprays) so both sides play by one rule; bot warm-up divisor = botWarmupSec (ai_brains ~2999).
6. Arena: Meadowbrook village plaza. While in a quick match on meadow, clamp the play radius (MAPR, set ~main.js 2834 from mapRadius 37.65) to
   arenaRadius around the plaza centre; make the boundary visible (e.g. a low ring/rope or ground ring mesh at the radius) and blocking for
   everyone; exclude every hiding slot / AI goal / spawn / interactable outside the radius (bots must not try to path outside); disable the
   underground entrances and treehouse/hayloft interactions if they fall inside. Restore the normal radius and features for classic.
   Spawn the human hider within 3.6 m of ≥ 3 copyable props (so the first morph always works); log/print the count of free hiding slots inside
   the arena at round start (must be ≥ 8).
7. Tuning harness: write a throwaway script in the scratchpad that runs ≥ 40 solo quick rounds per role with the player idle (window.__hs
   with rendering disabled; you may fast-forward via stepSim) and reports seeker soak counts & win rates. Target with an idle player:
   as hider (player idle-disguised next to a twin), hiders win 40–80%; as seeker (player idle), seekers win 10–40% (bots alone should not
   usually win the seek round). Adjust ONLY quick constants (botDifficulty, warm-up, prep) to land in range; report the numbers.
8. Acceptance: quick smoke both roles ok; a scripted check shows heat arc never 'hot' in quick, no bubble cage, water only, no world events.

## CS4 — Core HUD & feel
Quick only unless stated:
1. Hider HUD = fixed slots that never move between states (CSS grid / absolute positions, no flex-wrap reflow): Morph/Unmorph toggle (merge
   btnSample "Morph" and the separate "Spirit"/undisguise button), one contextual slot (Interact > Lock > Rotate), Dash, Jump, + move stick.
   Hide Boop, Decoy, Whistle, Repaint, Ping, Emote, Rotate-as-separate-button, chips beyond 3, Bomb. Seeker HUD: Fire, Pulse, Jump (+ stick).
   All tap targets ≥ 44 px; nothing tappable in the left 45 % of the screen except the stick zone.
2. ALL modes: the ✕ quit button needs a 600 ms hold (show a ring), hit area ≥ 44 px; a single tap shows "Hold to leave".
3. Spot chip during the hide prep: "Spot: Perfect / Good / Exposed" from the same natural-slot / twin / odd test the bots use
   (ai_brains ~2970-2976) — extract it into a shared helper rather than duplicating; hide the chip while any seeker can see the hider.
4. Early heartbeat: in the first 10–15 s of the hunt, route one bot seeker's patrol to pass within ~8 m of the human hider (not straight at
   them) so the heartbeat moment (main.js ~9000-9037, only while disguised) happens in most rounds.
5. Hints: hint() is last-writer-wins (~110 call sites). Add priorities: hint(msg, ms, prio) with prio 'danger' > 'teach' > 'reward'
   (default 'teach'); a lower-priority hint never replaces a visible higher one. Mark the danger/warning call sites (spotted, giggle warning,
   pulse sweep, release) as 'danger'. Quick: bank all reward toasts/chimes (progression awardTokens → spawnHudToast/playTokenToastChime) during
   hide/hunt and show them as one tally on the results screen.

## CS5 — Round-end moments, results, haptics (ALL modes unless stated)
1. Outcome slam: within 300 ms of every round end show a big outcome title + reason line (overlay id `outcomeSlam`, ~1.5 s), play the existing
   endSting (audio.js ~770) / win-lose audio (today skipped when matchFlow exists, main.js ~6764 vs 6771), fire a win or a (new) loss haptic.
2. Round-1 auto replay off: viral_highlights.playRoundHighlight no longer auto-plays after round 1 (main.js ~6790-6793); the halftime card offers
   "▶ Watch replay". MediaRecorder/captureStream start ONLY when the player taps Share/Watch/Save (viral_highlights ~3672 beginReplay,
   startSocialHighlightRecorder ~1329-1368); don't composite frames into the 720x1280 canvas unless recording. (In quick there is no replay.)
3. Unlocks visible (P-3, runtime-confirmed): level-ups and map/gun unlocks earned in a match are rendered INSIDE the results card as a
   "NEW WORLD UNLOCKED" / "Level 2" panel (with the map thumbnail where available, e.g. assets/maps/<id>/overview.webp, and a "Play it now"
   button in classic) instead of only as toasts hidden by `#app:has(#result.on) #progToastHost { opacity: 0 }` (mobile_ui.css ~74-78).
4. Haptic vocabulary (SK-5/TC-5): fire = one tick on press, then at most one every 250 ms while holding (not every shot); seeker hit-confirm =
   light tick at most once per 90 ms only when a spray damages a real hider; wrong prop = distinct double soft thud; soak = heavy 3-pulse;
   round win = success pattern, round loss = new warning pattern; morph = one call (not three). When no haptics backend exists (iOS web),
   Quick Settings shows "Haptics: not supported" instead of ON.
5. Camera: in the soaked/bubble/ghost views keep the camera ≥ 0.6 m from the character's head (runtime: it clipped into the hat).
6. Results/halftime screens render at the 30 fps menu pace (mobile_perf shouldRenderFrame isMenu when G.phase === 'end').
7. Quick results polish: the reason line, "+XP" line, unlock panel, REMATCH primary — all visible without scrolling at 915x412 and 844x390.

## CS6 — Boot/perf wins, PWA, docs (ALL modes)
1. Remove the 3 guaranteed 404s: nextgen_pipeline.js probes vendor/three/addons/loaders/{KTX2,DRACO,GLTF}Loader.js which don't exist — skip the
   probe unless a flag says the loaders are shipped (the custom GLB parser is used anyway).
2. Map preview <img> in the world picker: loading="lazy" (main.js ~3139, 3151).
3. Quality tier 'battery' must actually reduce cost: disable the shadow map (or drop to a tiny map with no per-frame updates) and the
   heaviest decorative layers if a switch exists; verify calls/triangles drop vs 'high' (renderer.info with autoReset=false around one render).
4. Hide the "Get on Google Play" CTA on iOS (index.html ~210-213, style.css ~941).
5. sw.js: bump CACHE_NAME, add every new module (quick_mode.js etc.) and the statically imported modules missing from CORE_SHELL
   (genre_king.js, painterly_gfx.js, tier1_visuals.js, nextgen_pipeline.js, end_cinematic.js, vendor/three/addons/postprocessing/*, BufferGeometryUtils).
6. README: align with the code — blaster names (Hydro Splasher, Terra Boulderforge, Emberwick Hearth Igniter, Boreal Frostweaver, Gale Windcaller),
   in-game map names, desktop controls (F/click morph, Q/E rotate, C decoy, X dash, T whistle, V repaint), the real Classic match length
   (~5 min, 2 rounds with side swap) and the new ⚡ Quick 30-second mode; honest note that matches fill with labelled AI.
