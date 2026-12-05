# Maze Set Pieces (S20) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Six hand-made places in the maze, one per zone, where the dev predicts, prompts and patches the bot, Stanley-style.

**Architecture:** A pure placement and state module (`story/setPieces`) places each piece from the world's seed and reads what was done to it from the dev log and this pass's patch notes. One beat (`beats/setPieces`) runs all six: props, uses, dev lines (`say` cues as `who: 'dev'`), `setpiece` log entries, and live wall edits it writes into a shared `PieceRun` that the world system merges into the run's `WallEdits`. Build fixes are patch rules P22–P26.

**Tech Stack:** TypeScript 7, three.js, Vitest 5, ElevenLabs (scripts/dev-voice.mjs), i18n catalogs.

**Spec:** `docs/superpowers/specs/2026-12-05-maze-set-pieces-design.md`

## Global Constraints

- One piece per zone: A `doors`, B `button`, C `corridor`, D `floatWall`, E `promptMark`, F `desk`.
- From day 2; never on No Walls' flat day; never in the Yard, the sealed zone or a vault cell; reachable from the Yard without a lock.
- A wall edit (live or fixed) only touches edges with an always-open way round (story/shortcuts' rule); it never cuts a cell off.
- No new ending, no tool in the hand, no textures; props within the deep props' triangle caps.
- Lines in S20 by stage b/o/s/k with nearest-lower fallback; ≤ 2 caption rows of 56; marks only `{p}`, `{p2}`; every line voiced and in zh-Hant/zh-Hans.
- A fix lasts the pass; in a later pass the piece is whole and its first line is a `lastTime` line.
- While a piece runs, S19's live reactions are held (the piece's lines are the dev's).
- Patch rules: P22 doors (`REMOVED  Second door.`), P23 button (`REMOVED  Button.`), P24 corridor (`FIXED    Corridor looped.`), P25 floatWall (`REMOVED  Unfinished wall.`), P26 desk (`FIXED    Bot reached dev area. Desk moved.`). E has no fix.
- Floating wall pad: nearest wall top 5–8 m away (walk jump). Desk pad: nearest wall top 8.5–12 m away (sprint jump only). Both at the level of the zone's finished tops.
- Corridor: a shortcut's ring in zone C, 8–14 cells, no live edits; laps counted at the ring's start cell, 3 laps = `lap3`; leaving (> 16 m from the ring) ends it; P24 seals one ring edge.
- Floating wall and desk pads stand level with the zone's finished tops (raised or not); only the gap is the challenge.
- A rollback keeps fixes (same pass); Back to day 1 brings pieces back. Each piece runs once a day; later days use `again`.
- The only live wall edit is the Two Doors' seal of the doorway it opened.
- Button: removal fires at the build after ≥ 3 presses in a day. Ignoring it 20 s within 4 m: "Thank you" once.
- Prompt Mark prompts in order: STAND ON THE MARK, FACE NORTH, JUMP, DON'T MOVE. 10 SECONDS, SAY SOMETHING, LEAVE; 30 s per prompt before a rung line.
- No merge to main (AI voice; owner's yes needed).

## Review Focus

1. A Husk chase into a piece's cell: the piece pauses (no lines, live edits released) and resumes later — test in Task 3.
2. Save and reload mid-piece (corridor half-walked, desk visited): no wall stays shut, the piece restarts cleanly — test in Task 3.
3. A rollback after a fix: the piece is whole again and says its lastTime line — test in Task 2.
4. P24's seal and the Two Doors' openings never cut a cell off: bfs from the Yard reaches every cell with them applied — test in Task 1.
5. Touch players: every use is a normal Use prompt and the Prompt Mark's JUMP accepts the touch Jump button — test in Task 3 (the input is the same `jump` log).

---

### Task 1: Placement and state (`story/setPieces`)

**Files:**
- Create: `src/story/setPieces.ts`
- Test: `tests/story/setPieces.test.ts`

**Interfaces:**
- Produces:
  - `type PieceId = 'doors' | 'button' | 'corridor' | 'floatWall' | 'promptMark' | 'desk'`; `PIECE_ZONE: Record<PieceId, number>` (A=0 … F=5).
  - `interface PieceSite { id: PieceId; zone: number; cell: number; x: number; z: number; yaw: number; edges: readonly number[]; pad?: Pad }` — `edges`: doors' two doorway edges (left first), corridor's ring cells in walking order (and `seal`: the ring edge P24 shuts); `pad`: floatWall and desk.
  - `pieceSites(world: World): readonly PieceSite[]` (memoised per world, seeded through rngFor(world seed, 'piece', id)).
  - `pieceFixed(dev: Pick<DevSave,'notes'|'pass'>, id: PieceId): boolean` — a P22–P26 line of this pass names it.
  - `piecePads(world: World, dev: Pick<DevSave,'notes'|'pass'>): readonly Pad[]` — pads of floatWall/desk not fixed.
  - `pieceOpen(tp: TimePoint, dev, kept): boolean` — day ≥ 2, by day, not the flat day.
  - `fixedEdits(world, dev): { closed: number[] }` — doors fixed → its right edge closed.

- [ ] **Step 1: Write the failing tests**: `one piece per zone, the same for a world`; `never Yard, sealed or vault; reachable from the Yard (bfs over always-open edges)`; `every edit edge has an always-open way round (shortcuts' perm)`; `floatWall pad's nearest top 5–8 m, desk pad's 8.5–12 m`; `a fix lasts its pass: pieceFixed true this pass, false after dev.pass++`; `pieceOpen false on day 1 and the flat day`.
- [ ] **Step 2: Run** `npx vitest run tests/story/setPieces.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement.** Cells: search the zone's cells in rng order for the first that fits the piece (doors: a cell with two closed always-fixed edges to open-able neighbours whose way round is open; corridor: a 10-cell path of always-open edges; pads: a point over a cell whose top distance is in range, y = the zone's top level from story/tops). Fall back to the nearest fit in the zone; tests run over 20 seeds.
- [ ] **Step 4: Run** the tests — PASS.
- [ ] **Step 5: Commit** `feat(pieces): where the six set pieces stand (S20)`.

### Task 2: Lines, log kind, patch rules (S20 table)

**Files:**
- Create: `src/story/script/s20.ts`, `src/story/pieceIds.ts`
- Modify: `src/story/devLines.ts` (lineTemplate falls back to `pieceTemplate`), `src/story/devlog.ts` (LOG_KINDS `setpiece`; RULE_ID to P26), `src/story/patches.ts` (P22–P26 + handlers), `src/story/script/s17.ts` (+5 notes), `scripts/devVoiceLines.ts` (+S20), catalogs, `tests/story/patches.test.ts` (exclude P22–P26 like P21)
- Test: `tests/story/s20.test.ts`

**Interfaces:**
- Produces: `S20: Record<PieceId, Record<string, LivePools>>` (slots per piece, e.g. doors: `predict`, `left`, `right`, `seal`, `again`, `lastTime`, `fixed`); `pieceLine(dev, seed, stage, id: PieceId, slot: string): DevLine` with ids `piece.<id>.<slot>.<i>` (pickPool); `pieceTemplate(id: string, stage): string | null`.
- Log: `setpiece` (subject: PieceId, place: the choice, e.g. `right`, `press3`, `lap3`, `landed`, `desk`), kind `'patch'`.
- Rules: P22 fires on `setpiece` doors/right; P23 on button presses ≥ 3 in a day; P24 on corridor `lap3`; P25 on floatWall `landed`; P26 on desk `desk`; each `builds: 'first'`, changed `piece:<id>`.

- [ ] **Step 1: Failing tests**: `every S20 line fits 2 rows and only {p}/{p2}`; `every piece has lastTime and its fix slot (E: none)`; `lineTemplate reads piece ids back`; `P22–P26 fire on their log and print their note`; `a later pass: pieceFixed false, the first line lastTime`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Write the table** (lines from the spec's six descriptions, 2–4 per slot at b, 1–2 at o/s/k), ids module, log kind, rules, notes.
- [ ] **Step 4: Run** the tests and `tests/story/patches.test.ts`, `tests/story/devlog.test.ts` — PASS.
- [ ] **Step 5: Commit** `feat(pieces): S20 lines, setpiece log and P22–P26`.

### Task 3: The beat, live edits, props, Game wiring

**Files:**
- Create: `src/story/beats/setPieces.ts`, `src/render/pieceLook.ts`
- Modify: `src/story/beats/index.ts` (makeBeats takes a `PieceRun`, beat after `worldBeat`), `src/story/beat.ts` (StoryUseKind `pieceButton | pieceNote | pieceDesk | pieceMark`), `src/story/ids.ts` (STORY_PROPS `pieceDoors`, `button`, `floatWall`, `screen`, `mark`, `desk`), `src/story/worldEdits.ts` (input `live?: {open, closed}` and fixedEdits merged), `src/game/worldSystem.ts`, `src/story/beats/climb.ts` (pads += piecePads), `src/game/Game.ts`, render prop registry
- Test: `tests/story/setPiecesBeat.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces: `interface PieceRun { active: PieceId | null; open: number[]; closed: number[] }`, `newPieceRun()`; `setPiecesBeat(run: PieceRun): Beat`.
- Behaviour per spec "The six"; a piece is `active` from its approach line (within 8 m) to its end; on leave (> 16 m), a chase (`c.chase` / a Husk within 10 m), a reload, or the build, live edits clear.

- [ ] **Step 1: Failing tests** (beat driven by a StoryCtx rig): doors predict at 8 m, left = good, right = seal live + `setpiece doors right`; button presses 1–5 lines and log, 20 s ignored = thank you; corridor counts laps at its start cell (same way round), lines per lap, `lap3` logged, leaving ends it; floatWall `landed` on pad, note read; promptMark prompts in order, each obeyed by position/yaw/`jump` log/stillness; desk landing line, use → `place` at the wall's foot + `setpiece desk`; a fixed piece shows its fixed state; a Husk within 10 m pauses and clears edits; a fresh beat (reload) has no edits; a fixed corridor's ring edge is shut the next day.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the beat, the looks (merged primitives: two door frames, post+button+plate, white wall slab+sticky note, wall screen+chalk mark, desk+chair+mug+monitor showing a still), the world merge, Game wiring.
- [ ] **Step 4: Run** the new tests, `npm run typecheck`, the game tests — PASS.
- [ ] **Step 5: Commit** `feat(pieces): the six set pieces in the maze`.

### Task 4: Narrator hold, voice, translations, smoke

**Files:**
- Modify: `src/game/liveNarrator.ts` (host `pieceActive(): boolean` → reactions not offered while true), `src/game/Game.ts`, `scripts/smoke.mjs` (step `pieces`: put the player at the button, press 3×, check lines said and the log), catalogs
- Test: `tests/game/liveNarrator.test.ts` (+1)

- [ ] **Step 1: Failing test**: `no reaction offered while a piece is active`.
- [ ] **Step 2–4:** implement, translations via a zh helper round, `node scripts/dev-voice.mjs` (count first), full gates: `npm run typecheck`, `npx vitest run`, `npx vite build`, smoke `--only captions,climb,pieces` (not while the owner is gaming).
- [ ] **Step 5: Commit, push `feat/dev-voice`**, report to the owner in Cantonese; no merge.
