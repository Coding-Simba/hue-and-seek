/* Hue & Seek — Quick Round rules (⚡ Quick 30s).
 * One shared rule set for every Quick-mode system. The lobby PREFERENCE only picks which queue the player joins;
 * the rules of a MATCH come from roster.rules (set when the roster is composed or locked), so every client in a
 * room applies the same rules whatever its own preference says.
 */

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

// Quick matches are played on Meadowbrook only (the plaza arena).
export const QUICK_MAP_ID = 'meadow';

// Seconds of the hide prep during which the "Seekers land in N…" countdown shows.
export const QUICK_COUNTDOWN_SEC = 3;

const PREF_KEY = 'hs_quick_v1';

// Classic timings, unchanged from before Quick existed.
const CLASSIC_PREP_HUMAN_HIDER_SEC = 30;
const CLASSIC_PREP_SEEKERS_ONLY_SEC = 10;
const CLASSIC_HUNT_SEC = 110;

export function normalizeRules(rules) {
  return rules === 'quick' ? 'quick' : 'classic';
}

function readStoredPref() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(PREF_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function writeStoredPref(on) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PREF_KEY, on ? '1' : '0');
  } catch (_) { /* storage blocked: the preference lasts for this page only */ }
}

// ?quick=1 / ?quick=0 overrides the saved toggle and is saved as the new preference (a shared link sticks).
function resolveInitialPref() {
  try {
    if (typeof location !== 'undefined') {
      const q = new URLSearchParams(location.search).get('quick');
      if (q === '1' || q === '0') {
        writeStoredPref(q === '1');
        return q === '1';
      }
    }
  } catch (_) { /* no URL access */ }
  return readStoredPref();
}

let preferred = resolveInitialPref();
let activeRules = 'classic';
const prefListeners = new Set();

export function isQuickPreferred() {
  return preferred;
}

export function setQuickPreferred(on) {
  const next = Boolean(on);
  writeStoredPref(next);
  if (next === preferred) return;
  preferred = next;
  for (const fn of prefListeners) {
    try { fn(next); } catch (_) { /* a listener must not break the toggle */ }
  }
}

// Lobby UI (mobile and desktop chips) re-render when the preference changes from either one.
export function onQuickPreferenceChange(fn) {
  if (typeof fn === 'function') prefListeners.add(fn);
  return () => prefListeners.delete(fn);
}

// The rules the player's NEXT queue asks for.
export function preferredRules() {
  return preferred ? 'quick' : 'classic';
}

export function setActiveRules(rules) {
  activeRules = normalizeRules(rules);
}

export function isQuickMatch() {
  return activeRules === 'quick';
}

// Prep / hunt seconds for a roster with these rules (the same numbers on every roster-building path).
export function rosterTimings(rules, hasHumanHiders) {
  if (normalizeRules(rules) === 'quick') {
    return {
      prepSeconds: hasHumanHiders ? QUICK_RULES.prepMaxSec : QUICK_RULES.prepSeekerOnlySec,
      huntSeconds: QUICK_RULES.huntSec,
    };
  }
  return {
    prepSeconds: hasHumanHiders ? CLASSIC_PREP_HUMAN_HIDER_SEC : CLASSIC_PREP_SEEKERS_ONLY_SEC,
    huntSeconds: CLASSIC_HUNT_SEC,
  };
}
