# Continuing Story Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In one game the dev never says a line twice, tells one story over seven days that arrives at the ending, and a new player understands the first ten minutes.

**Architecture:** One memory of what was heard (`story/heard.ts`), stored per save slot, is read by every chooser of lines and by `DevVoice.enqueue`. A pure module (`story/thread.ts`) says which story beat is due; `DevVoice` says it at its clock moments. Repairs and day 1 changes are separate, small edits.

**Tech Stack:** TypeScript 7, three.js, Vite, Vitest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-continuing-story-design.md` (approved by the owner 2026-12-26: the English lines as written, rule P5 kept, "the exit was never built" kept for night 7).

## Global Constraints

- New lines are copied from the spec word for word. A caption is at most 56 columns × 2 rows.
- Banned in player-facing text: cage, runner, shiftwall, "three rules", "the Box", keeper, Glade, "The Creators", Thomas, Ben.
- Every new player-facing string has an entry in all 12 files of `src/i18n/catalog`; every new dev line has a voice file and is listed in `scripts/devVoiceLines.ts`.
- No runtime AI, no new dependency, no new tool in the hand. The save format (`v: 4`) stays; the export gains one optional block.
- Modules marked "Pure" stay pure (`tests/purity.test.ts`).
- Work on `feat/continuing-story`. Nothing is pushed or merged to `main` without the owner's word.

## Review Focus

1. Storage blocked or full: the memory still works for the whole session, across reloads after a catch, and nothing throws.
2. A chooser with nothing left (all lines heard) never blocks lower-priority lines, never loops, and never leaves a scene waiting.
3. A save made before this change, opened mid-week: its old lines count as heard and the thread starts from today, not from day 1.
4. Two slots, or New Game over a used slot: one slot's memory never leaks into the other.
5. A player in a talk, in the journal or asleep when a beat is due: the five fixed beats still come, in order, and none that says "tomorrow" comes a day late.

---

### Task 1: The memory

**Files:** Create `src/story/heard.ts`, `tests/story/heard.test.ts`. Modify `src/core/save.ts` (slot key, `clearSlot`, export and import), `tests/core/save.test.ts`.

**Interfaces — Produces:**
```ts
// story/heard.ts (pure)
export interface HeardSave { v: 1; starts: number; keys: string[] }
export interface HeardView { has(template: string): boolean }
export function lineKey(template: string): string;          // markup out, spaces collapsed, 53-bit hash in base 36
export class Heard implements HeardView { constructor(save?: HeardSave | null); starts: number; has(t: string): boolean; add(t: string): boolean; toJSON(): HeardSave }
export function readHeard(raw: unknown): HeardSave | null;
// core/save.ts
export function loadHeard(kv: KV | null, slot: number): HeardSave | null;
export function saveHeard(kv: KV | null, slot: number, h: HeardSave): boolean;
```
- [ ] Tests: `{p}`/`{p2}`/`{next}`/`{del:3}` do not change a key, `{person}` does not become a name; `add` is true once; a damaged block reads as null; `clearSlot` removes it; export then import carries it; an old export without it imports.
- [ ] Implement, run `npx vitest run tests/story/heard.test.ts tests/core/save.test.ts`, commit.

### Task 2: Every chooser asks the memory

**Files:** Modify `src/story/devLines.ts`, `liveLines.ts`, `nightLife.ts`, `pieceIds.ts`, `beats/setPieces.ts`, `src/game/devVoice.ts`, `liveNarrator.ts`, `Game.ts`, `src/main.ts`; their tests.

**Interfaces — Consumes:** Task 1. **Produces:**
```ts
export function pickPool(dev, slot: string, pool: readonly string[], seed: number, heard: HeardView, allowed?: readonly number[]): number | null;
export interface VoiceCtx { …; heard: HeardView }
export function heardFromLog(dev: Pick<DevSave, 'log'>): HeardSave;   // an old save's said entries
```
- `lunchLines`, `duskLines`, `buildCall`, `nightLine`, `caughtLine`, `openerLine`, `fixLines`, `pieceLine` leave out a heard line (null or a shorter list).
- `LivePicker.next` tries wants in priority order until one has an unheard line.
- `DevVoice.enqueue` refuses a heard line or one already queued; `logSaid` adds to the memory and stores it at once. `opening()` is outside the rule. The Prompt Mark's instructions are exempt while that piece plays.
- `main.ts`: New Game starts a new memory (`starts: 1`); Reinstall and Back to Day 1 add 1 to `starts`; a catch, a rollback and Continue keep it. The object is passed to `Game`, so it survives a reload with storage blocked.
- [ ] Test `tests/story/noRepeat.test.ts`: 200 seeds × 3 starts × 7 days of random events through the real choosers and `DevVoice`; no key is said twice; New Game says the first line again.
- [ ] Test: with every line heard, `next()` returns null, never throws, and a lower want with an unheard line is said.
- [ ] Commit.

### Task 3: No rule hangs on a caption; scenes seen again

**Files:** Modify `src/story/promptWatch.ts`, `cast.ts`, `devlog.ts` (log kind `cutset`), `src/game/cast.ts`, `lastNights.ts`, `src/ui/nightTalk.ts`, `src/story/script/s7night.ts`.
- `ignored` is logged when a TODO's window ends undone, whether or not its ask was spoken. The ladder is `ask`, one reminder, then nothing (`giveUp` lines stay as ordinary one-time lines).
- The cut is fixed at 18:00 always: `cutset` with the person's id, read by `cutFixedAt`; the board names them.
- Night 7's talk offers only replies not heard; the dev's side already heard is written on the panel, not spoken. `NIGHT_TALK_DONE = "We've said all of it.{p} Stay anyway?"`.
- [ ] Tests for each, commit.

### Task 4: The people

**Files:** Modify `src/people/talk.ts`, `src/game/people.ts`, `src/game/cast.ts`, `src/story/castLines.ts`; create `src/people/lines/again.ts` (ten short second introductions). Test `tests/people/noRepeat.test.ts`.
- `TalkCtx.heard?: HeardView`. `everydayLine` takes the first unheard line of the group that holds, then of any other group that holds, else none. `viewOf` shows only unheard lines, or the last one when all were heard. A first meeting whose words were all heard opens with `AGAIN[npc]`.
- `PeopleSystem.show` adds what it shows to the memory.
- [ ] Test: a week of two talks a day with everyone: no talk opens with words already heard in full while an unheard line holds. Commit.

### Task 5: The repairs (spec, Design 4, rows 1 and 3 to 8)

**Files:** as the spec's table. Each row has a test that fails before it. Commit per row.

### Task 6: Days 2, 3 and 7 (rows 2, 9 and 10)

**Files:** Modify `src/story/todos.ts` (which day a task is on), `src/game/todoWatch.ts`, `src/story/promptWatch.ts`, `src/story/beats/deadline.ts`, `src/story/devlog.ts`, `src/story/script/s4.ts`, `s18.ts`, `s19live.ts`.
- A task keeps its id and its words; only its day moves: `dayTodos(2) = ['todo.2.a', 'todo.3.a']`, `dayTodos(3) = ['todo.2.b']`.
- Night 2 holds the gates open until the chase is done or 01:00.
- `todo.7.a`: asked 06:30, reminded 18:00, counts from 20:00 within 4 m of the sealed door or inside. Release at 148 s for a player in camp when the gates shut; else 10 s after the door, at most 420 s.
- `dusk.none` only when nothing was logged; three new lines name jumps, talks and a long walk.
- [ ] Tests for each, commit.

### Task 7: The thread

**Files:** Create `src/story/script/s21thread.ts`, `src/story/thread.ts`, `tests/story/thread.test.ts`. Modify `src/game/devVoice.ts`, `src/story/devLines.ts` (`lineTemplate`), `src/game/Game.ts` (the bedroll's black waits).

**Interfaces — Produces:**
```ts
export type BeatMoment = 'wake' | 'morning' | 'noon' | 'dusk' | 'build' | 'night';
export interface BeatFacts { stage: HumanityStage; pressed: boolean; allDone: boolean; cutTonight: boolean; starts: number }
export function threadLine(day: number, at: BeatMoment, f: BeatFacts, heard: HeardView): { id: string; text: string } | null;
export function closedNow(day: number, heard: HeardView): HeardView;   // lines the story has made untrue
```
- [ ] Tests: order; the five fixed beats for a sleeper, a talker and a runner; no beat with "tomorrow" after dawn; the second thread only when `starts >= 2`; closed lines by id.
- [ ] Commit.

### Task 8: The first ten minutes (spec, Design 3)

**Files:** Modify `src/story/script/s2.ts`, `s18.ts`, `s19live.ts`, `src/story/tour.ts` or the opening's beat, `src/story/setPieces.ts` (the button near the north gate, open on day 1), `beats/setPieces.ts`, `src/game/todoWatch.ts`, `src/game/Game.ts` (clock held in the journal on day 1, the view to the walls at the first build), `guideCoach.ts`.
- [ ] Tests: button within 100 m of the north gate in at least 38 of 40 seeds and placed in all; day 1's list is done by Rook, Kit and Dace; three presses remove the button at the build and the board says so on day 2.
- [ ] Commit.

### Task 9: Words and voice

12 catalogs, `scripts/devVoiceLines.ts`, `node scripts/dev-voice.mjs`. Tests in `tests/i18n` and `tests/scripts` pass. Commit.

### Task 10: The test kept for next time

**Files:** Create `docs/testing/first-time-players.md`, `scripts/first-time-players/` (the simulator, cleaned of local paths and keys). The document says what it measures, how to run it at three sizes (free smoke, small, 1000), today's numbers, what to compare, and the four blind play-throughs' method.
- [ ] A free smoke run (no API) works from a clean checkout. Commit.

### Task 11: Verify

Full tests, typecheck, build, headless play of days 1 to 3 in slot 3 with a throwaway profile, pictures, an independent review of the branch, then the report.
