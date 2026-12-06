export const meta = {
  name: 'hue-seek-impl-2',
  description: 'Implement CS3a (Quick mode flow/matchmaking) and CS3b (Quick rules, fairness, arena, tuning), then review and fix',
  phases: [
    { title: 'Implement', detail: 'CS3a then CS3b, sequential on the branch' },
    { title: 'Review', detail: 'two independent reviewers on the quick-mode diff' },
    { title: 'Fix', detail: 'apply confirmed findings' },
  ],
}

const SP = '/home/user/hue-and-seek/dev'  // spec + tests live in the repo's dev/ folder; scratch output goes to the session scratchpad
const PRIOR = (args && args.prior) ? String(args.prior).slice(0, 5000) : ''
const COMMON = `You are a senior gameplay engineer working in /home/user/hue-and-seek (branch ccr-b9f21864-ulploy, already checked out).
FIRST read ${SP}/SPEC.md completely (global rules, the Quick rules contract, and your change set), then the evidence files as needed.
CS1 (honest matchmaking/telemetry) and CS2 (fairness/bug fixes) are already committed on this branch — run \`git log --oneline main..HEAD\` and skim \`git diff main...HEAD --stat\` so you build on them, not against them. Summary of what landed: ${PRIOR}
Follow the global rules exactly: syntax.sh + smoke tests (one browser test at a time), commit with the trailer lines, never push, clean git status.
Classic mode must still pass: smoke --mode classic --role hide --net offline --fast (2 rounds → results) and --role seek.`

const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    changes: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, files: { type: 'string' }, what: { type: 'string' }, status: { type: 'string', enum: ['done', 'partial', 'not_done'] } }, required: ['item', 'files', 'what', 'status'] } },
    verification: { type: 'array', items: { type: 'string' } },
    commits: { type: 'array', items: { type: 'string' } },
    gaps_and_risks: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'changes', 'verification', 'commits', 'gaps_and_risks'],
}

phase('Implement')
const a = await agent(`${COMMON}\n\nYOUR TASK: implement CS3a (Quick mode infrastructure, lobby toggle, rules-separated matchmaking, quick timers & early start, one-round flow, compact quick results with #btnQuickRematch, instant solo role-swap rematch, and the P-4 'Play again never opens the dojo after a match' fix). Do NOT implement CS3b items (win rule 3/5, systems off, arena, fairness preset) except where a tiny stub is needed — the next engineer does those. Acceptance: smoke --mode quick --role hide/seek --net offline --fast → ok, quickActive true, roundsPlayed 1, roster.hunt 30, results reached, rematchToControlMs ≤ 3500; classic smokes unchanged. Commit CS3a.`, { label: 'impl:CS3a', phase: 'Implement', schema: IMPL_SCHEMA })

const b = await agent(`${COMMON}\n\nCS3a was just committed (report: ${JSON.stringify(a).slice(0, 6000)}).\n\nYOUR TASK: implement CS3b (all 8 items): quick win rule + HUD progress + reason line (G.spottedReason), no bubble cage, water only / no bomb / no heat arc / no fever rings, systems off with the single warned 10 s giggle and the 8 s sting, fairness preset (paceGovernor 1, fixed Gentle difficulty shown, perks off, uniform HP & regen, same wrong-spray rule for bots, 5 s warm-up), the plaza arena (clamped radius, visible boundary, no out-of-arena slots/goals/spawns, human spawn near ≥3 props, ≥8 free slots logged), and the idle-player tuning harness with the target win-rate ranges (report the measured numbers before/after tuning). Everything gated by isQuickMatch(); Classic untouched. Acceptance: quick smokes ok both roles; a scratch check proves heat arc never hot, no bubble cage, water only, no world events, boundary enforced; classic smokes unchanged. Commit CS3b.`, { label: 'impl:CS3b', phase: 'Implement', schema: IMPL_SCHEMA })

phase('Review')
const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: {
      severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, file: { type: 'string' }, line: { type: 'string' },
      problem: { type: 'string' }, evidence: { type: 'string' }, fix: { type: 'string' } },
      required: ['severity', 'file', 'line', 'problem', 'evidence', 'fix'] } },
    spec_items_not_met: { type: 'array', items: { type: 'string' } },
  },
  required: ['findings', 'spec_items_not_met'],
}
const reviewCtx = `Review the CS3a+CS3b commits on branch ccr-b9f21864-ulploy in /home/user/hue-and-seek (find them with git log; diff them with git show / git diff <first-cs3-commit>^..HEAD). Spec: ${SP}/SPEC.md (Quick rules contract, CS3a, CS3b). READ-ONLY in the repo; scratch scripts outside the repo (session scratchpad). You may run smoke tests (serve.sh first; one browser at a time). Report only CONFIRMED problems (code trace or command output); unconfirmed suspicions = minor with a caveat. Implementer reports: CS3a ${JSON.stringify(a || {}).slice(0, 3000)} CS3b ${JSON.stringify(b || {}).slice(0, 3000)}`
const reviews = await parallel([
  () => agent(`${reviewCtx}\n\nLENS: quick-mode gameplay correctness and Classic isolation. Every quick rule must be gated by isQuickMatch() (grep for each changed system; any quick behaviour leaking into Classic is a blocker); setActiveRules is set for every match start path (solo, queue-locked, party, swapped round, rematch) and reset to classic after a quick match/menu; the 3/5 win rule ends the round exactly once (no double endRound), ghosts can't block it; the one-round flow cannot get stuck (results always reachable, rematch always reaches a controllable round, menu returns cleanly); the arena clamp is restored for classic; spawns/slots/AI goals inside radius; G.spottedReason sensible. Play several quick rounds via a scratch script (both roles) and look for stuck states or pageerrors.`, { label: 'review:quick-gameplay', phase: 'Review', schema: REVIEW_SCHEMA }),
  () => agent(`${reviewCtx}\n\nLENS: multiplayer and UI of quick mode. Rules separation in matchmaking (Photon room props/names, MQTT topics, BroadcastChannel discover) — a quick player must never land in a classic room or vice versa, and roster.rules must win over a client's local preference; appVersion/topic bumps consistent; live-room rematch falls back safely; the lobby toggle works on mobile and desktop layouts and persists (?quick=1 / ?quick=0 / toggle); quick results layout at 915x412 and 844x390 (take screenshots with smoke --shots --out <your scratchpad>/rev2shots and inspect them): REMATCH primary and visible without scrolling, Details collapsed. Run twoclient.js --mode quick and check both clients get quick rules.`, { label: 'review:quick-mp-ui', phase: 'Review', schema: REVIEW_SCHEMA }),
])

phase('Fix')
const allFindings = reviews.filter(Boolean).flatMap((r) => r.findings || [])
const notMet = reviews.filter(Boolean).flatMap((r) => r.spec_items_not_met || [])
let fix = null
if (allFindings.some((f) => f.severity !== 'minor') || notMet.length) {
  fix = await agent(`${COMMON}\n\nReviewers checked the CS3a+CS3b commits. Fix every blocker/major finding you can confirm (re-check first; skip with a reason if wrong), address genuinely unmet spec items, fix cheap safe minors. Re-run syntax.sh, quick smokes (both roles, --fast), classic smokes (both roles, --fast), twoclient.js --mode quick, and commit.\n\nFINDINGS: ${JSON.stringify(allFindings).slice(0, 14000)}\n\nUNMET: ${JSON.stringify(notMet).slice(0, 4000)}`, { label: 'fix:CS3', phase: 'Fix', schema: IMPL_SCHEMA })
} else { log('No blocker/major findings; skipping fix stage') }
return { a, b, reviews, fix }
