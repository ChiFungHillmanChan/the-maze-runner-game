# Live Dev Narrator + Jump Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The dev talks while you play (reactions, prompts you can ignore, self-doubt, its own night and its fixes,
all voiced), and Space jumps — 2 cells from a walk, 3 from a sprint on the wall tops.

**Architecture:** Pure story modules decide *what* the dev says (`story/liveLines.ts` pacing and picking,
`story/promptWatch.ts` the TODO ladder, `story/nightLife.ts` night and fixes) from a new script table
(`story/script/s19live.ts`); one run system (`game/liveNarrator.ts`) feeds them the dev log's events and a few live
states and speaks through `DevVoice.sayCue`. The jump is a pure flight model (`game/jump.ts`) that Game steps, with the
climb beat taught to let a jumper fly and land on another top.

**Tech Stack:** TypeScript 7, three.js, Vite 8, Vitest 5. ElevenLabs via `scripts/dev-voice.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md`

## Global Constraints

- Branch `feat/dev-voice` only; never merge to `main` (owner's yes needed: AI voice + Steam disclosure).
- The dev: never named or gendered; tired indie dev, dry; thinks you are its test bot until stage k. Lines ≤ 2 caption
  rows of 56 columns (`CAPTION_COLS`, `CAPTION_ROWS` in story/typer).
- Every new string lives in a `src/story/script/` table and has zh-Hant and zh-Hans entries in
  `src/i18n/catalog/*.json` (tests/i18n/catalog.test.ts); `{p}`/`{p2}`/`{del:N}` markup and `{person}` `{husk}` `{n}`
  `{zone}` fills only (the voice cuts at those).
- Pacing: ≤ 1 live line per 40 real s; priority scheduled > story cue > prompt/ladder > reaction > night life > doubt;
  tier odds 1st 100 %, 2nd 70 %, 3rd+ 40 %; doubt ≤ 1 per in-game day after 60 s with no event.
- Jump: walk jump 8 m (2 × CONFIG.CELL), sprint jump 12 m (3 × CELL) on tops; ground jump a hop, no boost; air time
  1.0 s; landing on a top within 1 m horizontally, from 2.5 m below to 0.3 m above take-off height; else a fall.
- Sprint allowed on the tops (`sprint: true` in the climb beat's topRules).
- Save format unchanged except: new log kinds `jump`, `jumpgap`, `ignored` (merged per day for jump/jumpgap) and patch
  rule `P21` (widen `RULE_ID` in story/devlog).
- Gates before push: `npm run typecheck` exit 0, `npx vitest run` all pass, `npx vite build`, smoke `--only captions`.
- Testing in browsers: throwaway profile, save slot 3; never slots 1–2. No GPU runs while the owner games.

## Review Focus

1. Jumping off a top during a 21:00 wall shift (top slides mid-air) → lands on whatever top is under you then, or falls; never stuck mid-air. (Task 2 test `lands on the top that slid under`.)
2. Space held in a cutscene skips it and never jumps; Space in a text field (the who-are-you name) types a space. (Task 2 test `space in a cutscene skips, no jump`.)
3. A live line never interrupts or delays a scheduled moment (dusk, build call) by more than one line. (Task 4 test `scheduled lines go first`.)
4. Back to Day 1 resets tiers but keeps the "last time" memory; a Continue keeps tiers. (Task 4 test `tiers per pass`.)
5. Stage k: no command prompts, no ladder, no `ignored` patch. (Task 5 test `stage k asks, never nags`.)

---

### Task 1: Jump flight model (pure)

**Files:** Create `src/game/jump.ts`; Test `tests/game/jump.test.ts`; Modify `src/config.ts` (add `JUMP` block).

**Interfaces:**
- Produces: `CONFIG.JUMP = { air: 1.0, walkCells: 2, sprintCells: 3, groundHop: true, landReach: 1, landBelow: 2.5, landAbove: 0.3 }`;
  `interface Flight { t: number; vx: number; vz: number; peak: number; h: number; long: boolean }`;
  `startJump(p: PlayerState, sprinting: boolean, onTop: boolean): Flight` (long only on tops; vx/vz along the walk
  direction at `cells * CELL / air` m/s, 0 when standing still; on ground vx/vz = current walk velocity);
  `stepFlight(f: Flight, dt: number): { h: number; landed: boolean }` (parabola, h = 0 at t = 0 and t = air,
  peak = g·air²/8 with g 9.8).
- [ ] Step 1: tests — `a walk jump on a top travels 8 m`, `a sprint jump 12 m`, `a standing jump goes nowhere`, `a ground jump keeps walk speed`, `height is 0 at take-off and landing, peak ~1.23 m`.
- [ ] Step 2: run, see them fail. Step 3: implement. Step 4: pass. Step 5: commit `feat(jump): flight model`.

### Task 2: Jump in the game (input, flight, tops, landing, look, logging)

**Files:** Modify `src/game/input.ts` (Space → `jump` once per press, only when not `filming`/cutscene and no text
field focused), `src/game/touch.ts` (Jump button beside Sprint), `src/game/player.ts` (`MoveInput.jump`),
`src/game/Game.ts` (flight state; while flying skip walk input, move by vx/vz with collision on the ground, no
`topWalk` clamp on tops; eye and third-person figure raised by `h`), `src/story/beats/climb.ts` (topRules
`sprint: true`; story input `{ kind: 'flying' }` suspends the slid-away fall check; story input
`{ kind: 'landed', x, z, y0 }` → `topAt` within landReach and the height band → `onTop` at the new y (log `jumpgap`
when the landing top differs) else `fall`), `src/story/devlog.ts` (kinds `jump`, `jumpgap` merged per day), i18n for
the touch label. Test `tests/game/jumpGame.test.ts`, `tests/story/beats/climbJump.test.ts`.

**Interfaces:** Consumes Task 1. Produces log kinds `jump`, `jumpgap`; `Game.airborne: boolean` (read by Task 6).
- [ ] Step 1: tests — `space jumps once per press`, `space in a cutscene skips, no jump`, `a sprint jump crosses a gap to the next top`, `a jump to nowhere falls to your room (fell)`, `lands on the top that slid under`, `lands on a top 2 m lower`, `jumps merge into one log entry a day`.
- [ ] Step 2–4: fail, implement, pass. Step 5: commit `feat(jump): Space jumps; tops long jump`.

### Task 3: The live script table + translations

**Files:** Create `src/story/script/s19live.ts`; Modify `src/i18n/catalog/zh-Hant.json`, `zh-Hans.json`,
`scripts/devVoiceLines.ts` (include every s19live string), `src/story/devLines.ts` `lineTemplate` (ids `live.*`,
`prompt.*`, `ladder.*`, `nightlife.*`, `fix.*`, `doubt.*`). Test `tests/story/s19live.test.ts`.

**Interfaces:** Produces
- `LIVE: Record<Trigger, { 1: StagePools; 2: StagePools; 3: StagePools }>` for triggers
  `climbStart climbTop topWalk fell jump jumpgap maze home duty dutyDone talk breakdoor hithusk truck stack shortcut sunset walkback still map journal axe door vault cutdown callright callwrong message offscript lastTime`;
- `PROMPTS: Record<TodoId, { ask: StagePools; again: StagePools; rephrase: StagePools; lower?: StagePools; giveUp: StagePools; done: StagePools; late: StagePools; request: string /* stage k */ }>`;
- `NIGHT_LIFE: { rest: StagePools; notAsleep: StagePools; stillUp: StagePools; goodnight: StagePools; dawnUp: StagePools }`;
- `FIX_LINES: Record<'P1'…'P21', StageLines>`; `DOUBT: StagePools`.
- Lines in the dev's voice (see the spec's examples); the owner reviews in play.
- [ ] Step 1: tests — `every line fits two caption rows`, `only allowed marks`, `every TodoId has prompts`, `every patch rule has a fix line`, `lineTemplate reads every id back`.
- [ ] Step 2–4. Step 5: commit `feat(live): the live lines (S19) with translations`.

### Task 4: Narrator core (pure picking and pacing)

**Files:** Create `src/story/liveLines.ts`; Test `tests/story/liveLines.test.ts`.

**Interfaces:** Consumes Task 3 tables, `pickPool`/`stageLine`/`saidThisPass` from story/devLines.
- `type Want = { kind: 'react' | 'prompt' | 'ladder' | 'night' | 'doubt'; trigger: string; subject?: string; fills?: Fills }`
- `class LivePicker { constructor(seed: number); offer(w: Want): void; next(now: RealSeconds, ctx: VoiceCtx & { busy: boolean; queued: number }): DevLine | null }` —
  keeps the best want since the last line by priority, applies the 40 s gap, tier odds (seeded `rngFor(seed,'live',…)`),
  tiers counted from this pass's `said` entries, `lastTime` swap (1 in 3) when the trigger was said in an earlier pass.
- [ ] Step 1: tests — `one line per 40 s`, `highest priority wins a burst`, `tier 2 and 3 lines after repeats`, `tiers per pass`, `scheduled lines go first` (busy/queued → null), `doubt only after 60 s quiet, once a day`.
- [ ] Step 2–4. Step 5: commit `feat(live): picker and pacing`.

### Task 5: Prompts and the ignore ladder (pure)

**Files:** Create `src/story/promptWatch.ts`; Modify `src/story/patches.ts` (rule `P21` on `ignored`, its S17 note line),
`src/story/devlog.ts` (kind `ignored`, RULE_ID up to 21); Test `tests/story/promptWatch.test.ts`.

**Interfaces:** `TODO_WINDOW: Record<TodoId, { prompt: string /* 'HH:MM' */; until: string }>` (any-time TODOs prompt 06:30 → 20:00; "back by 18:00" 17:00 → 18:00; 21:00-build 20:30 → 21:00; night ones 21:00 → 05:00);
`class PromptWatch { step(tp: TimePoint, dev: DevSave, stage: HumanityStage, progressed: (id: TodoId) => boolean): Want[] }`
— emits `prompt` at the window start, rungs spread over the window (≥ 2 real min apart, ≤ 4), `done`/`late` on
completion, `giveUp` + a `ignored` log request at the last rung; stage k: one `request`, no rungs, no `ignored`.
- [ ] Step 1: tests — `prompted when doable, not at dawn`, `rungs spread over the window`, `doing it mid-ladder says late`, `give up logs ignored once`, `stage k asks, never nags`, `P21 note line after ignored`.
- [ ] Step 2–4. Step 5: commit `feat(live): prompt the bot, the ignore ladder, P21`.

### Task 6: Night life and fixing out loud (pure)

**Files:** Create `src/story/nightLife.ts`; Test `tests/story/nightLife.test.ts`.

**Interfaces:** `nightWants(tp: TimePoint, dev: DevSave, asleepSince: number | null): Want[]` — `rest` once after
21:00's build call, `notAsleep` at 22:30 if no `sleep` entry tonight, `stillUp` at 01:00, `goodnight` on the first
sleep after 21:00, `dawnUp` at 05:30 if awake all night; `fixWants(note: PatchNote): Want[]` — one `fix` want per
distinct rule in the note (max 3, the player's own `mine` lines first), fills from the note line's fills.
- [ ] Step 1: tests — `rest after the build call`, `not asleep by 22:30`, `goodnight on sleep`, `no rest lines on a night with an ending scene`, `fix lines per rule, mine first, max 3`.
- [ ] Step 2–4. Step 5: commit `feat(live): the dev's night and its fixes`.

### Task 7: The run system and wiring

**Files:** Create `src/game/liveNarrator.ts`; Modify `src/game/betaLog.ts` (`onEvent` listener list called from
`logEvent`), `src/game/Game.ts` (construct after DevVoice; feed `busy` = talk open || cutscene || blackout || card,
`queued` = `voice.pending`; live states: still 45 s, on a top, airborne), `src/game/devVoice.ts` (`onBuild` already
chained — the narrator chains after it for fix lines). Test `tests/game/liveNarrator.test.ts`.

**Interfaces:** `class LiveNarrator implements RunSystem { constructor(host: { voice: Pick<DevVoice,'sayCue'|'pending'>; log: BetaLog-like; busy(): boolean; stage(): HumanityStage; seed: number }) }` — maps log kinds to triggers
(`wall`→climbStart, `climb`→climbTop, `fell`, `jump`, `jumpgap`, `maze`, `talk`(duty)→duty, `todo`→dutyDone/done, `breakdoor`, `hithusk`, `truck`, `stack`, `shortcut`, `sunset`, `walkback`, `map`, `journal`, `axe`, `door`, `vault`, `cutdown`, `callright`, `callwrong`, `message`), unprompted kinds also offer `offscript`.
- [ ] Step 1: tests — `climbing says a live line within a frame`, `nothing during a talk`, `a build's notes are read out`, `a night without sleep gets the not-asleep line`.
- [ ] Step 2–4. Step 5: commit `feat(live): the narrator in the run`.

### Task 8: Voice, browser check, report

- [ ] Run `node scripts/dev-voice.mjs --count`, then `node scripts/dev-voice.mjs` (new clips only); commit clips + manifest.
- [ ] Gates: typecheck, full vitest, build, `node scripts/smoke.mjs --out <scratch> --port 5441 --only captions,climb`.
- [ ] Add a smoke check in `climb`: a live line said on the climb, and a jump across a gap.
- [ ] Push `feat/dev-voice`; restart the owner's test server on 5450; report with a short clip of new lines.
