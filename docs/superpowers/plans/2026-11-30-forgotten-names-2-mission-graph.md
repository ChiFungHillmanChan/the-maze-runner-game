# The Maze of Forgotten Names, stage 2: mission graph and board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the mission list into a graph whose missions have outcomes, kinds, stars and places, paced by what the player does instead of by the calendar. Give it a mission board, a HUD pin and a Missions tab on pure view models. Add the Rest and Mend fences warnings and four hidden missions. Let New Game start at a later chapter once the endings book holds a final ending. Today's mission content (the cage, the trap, the kill, the six pages) stays; stage 3 swaps in the new chapters 1–2 as data.

**Architecture:**
- **Pure, in `src/story`:**
  - `missions.ts`, the graph: outcomes, needs that name a mission, an outcome or an ending, kinds, stars, places and pacing;
  - `missionBoard.ts`, the view models of the board, the HUD pin and the Missions tab (spec 9.8's contract with the owner's later UI pass);
  - `warnings.ts`, Rest and Mend fences;
  - `beats/feats.ts`, the nights-out count, the hidden missions' triggers and Rook's warning;
  - `chapters.ts`, the four chapters and when the pick opens.
- **Saves, in `src/story/state.ts` and `src/core/save.ts`:** the pin and the nights out live in the story block, and every save gets its outcome flags as it is read.
- **The run, in `src/game`:** `chapterStart.ts` builds a chapter's start save; the story system builds the views each step; the duty board's Use opens the mission board.
- **Screens, in `src/ui`:** a plain mission board panel, a one-line HUD pin, the Missions tab, and the chapter pick.

**Tech Stack:** TypeScript, Vite, vitest, Three.js 0.187. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections 9.3–9.8, 10.1 (New Game's chapter pick), 10.5 and 17. Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. Builds on stage 1: `2026-11-30-forgotten-names-1-endings-spine.md`.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Execution method (owner, 2026-11-30; see the master plan, `2026-11-30-forgotten-names-roadmap.md`):**
- **Subagents, as fast as possible, in four waves.** Parallel lanes work in their own worktrees branched from `feat/forgotten-names` and merge back in the order given.
  1. **Task 1** alone.
  2. **Tasks 2, 3 and 5** in parallel. Merge order: 2, 3, 5. Only Task 2 edits a hot file (`config.ts`).
  3. **Tasks 4, 6, 7 and 8** in parallel. Merge order: 4, 6, 7, 8.
     - Task 6 alone edits `journal.ts`, and Task 8 alone edits `main.ts`.
     - Each task's CSS goes into its own existing partial: Task 6 into `src/ui/styles/12-story.css`, Task 7 into `05-panels.css` and `02-hud.css`, and Task 8 into `06-menus.css`. The entry `src/ui/styles.css` is never edited.
  4. **Task 9** last. It alone edits `Game.ts`.
- **No task edits `menus.ts`.**
- **Between Task 1 and Task 2's merge,** suites that wait on a day window fail. Task 2 brings them back; Tasks 3 and 5 run only their own tests meanwhile.
- **No review while building.**
- **Each task runs only its own unit tests and `npm run typecheck`.** The "watch it fail" step may be skipped for speed.
- **The stage ends with Task 9's** `npm test && npm run typecheck && npm run build`.
- **The browser check moves to the master plan's end-to-end test,** along with the review and its fixes.

## Global Constraints

- `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`.
- **Flags are lower-case letters, digits and dots, at most 40 characters** (`FLAG_NAME` in `src/people/state.ts`). So mission ids and outcome names are lower case, and an outcome's flag is `m.<id>.<outcome>`.
- **`m.<id>` stays the done flag of every mission.** An outcome flag is set beside it, never instead of it. Code and saves that read `m.<id>` keep working.
- **One source of truth (spec 9.4).** The board, the HUD pin, the Missions tab, the Today card and later the ending triggers read the graph (`src/story/missions.ts`), the warnings (`src/story/warnings.ts`) and the endings book. Nothing else decides what is open.
- **Today's mission content stays:** the ids, titles, objectives, beats and scenes. Only how missions open, complete and show changes. Stage 3 replaces chapters 1–2 by editing the `MISSIONS` table and the beats.
- **Storage keys keep the `shiftwall.*` prefix, and the save version stays 4.** New fields in the story block are read leniently: a missing or damaged one takes its blank value and never refuses the save.
- **The player reads English** (spec 12). New text never says "runner" or "cage" (text already in the game keeps them until stage 3), and `tests/ip-names.test.ts` must still pass: no "keeper", and no capitalised "The Box".
- **Every new screen works by tap or click.** There are no new keys: E and Esc close the board as they close the Chart House board.
- **Hot files:** `src/game/Game.ts`, `src/main.ts`, `src/ui/menus.ts`, `src/ui/styles.css`, `src/config.ts` and `src/ui/journal.ts`. Before editing one, run `git log -3 --oneline -- <file>`; if it has moved since the lane branched, rebase on `feat/forgotten-names` and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **Manual checks use a throwaway Chrome profile and save slot 3 only.** Never slots 1–2.
- **The review comes after the whole master plan, not after each task** (owner, 2026-11-30).

## Review Focus

1. **An old save from before the redesign lands on the right mission.** `m.<id>` stays set; a done rescue gains `m.rescue.home` or `m.rescue.hurt` on the same day; a mission that waited on a window (whisper on day 20) is open the morning after its need; and a story block with no `pin` or `outRow` reads as `null` and `0`. Test: Task 3.
2. **The graph is sound on every branch** (spec 17). On a walk of each rescue outcome, no mission is ever open with an unmet need, both outcomes reach `end`, an `ending:n` need opens only with that ending in the book, and a hidden mission is never open. Test: Task 1.
3. **Never waiting on the calendar** (spec 2's anti-goal). On a fast walk, every morning from day 2 to the end has a main card on the board, and the council opens on day 7, not day 40. Test: Task 5 (the board) and Task 1 (the days).
4. **A feat from a chapter start or a reload.** A chapter 4 start never earns Never seen or Early out. Out all night fires once, at its dawn. Rest's count survives a reload and clears at a dawn in the base. Test: Task 4, and Task 8 (no feat flags in a chapter save).
5. **The mission board holds the run.** While it is open the run is paused under it and the mouse is free. E, Esc or its Close button puts it away and asks for the pointer lock back, and a pin chosen there is in the next dawn's save. Test: Task 9.

## Decisions (where the spec leaves a choice; Claude's calls)

1. **Outcome flags.** A mission with outcomes completes only with one of them, which sets `m.<id>` and `m.<id>.<outcome>`. A mission without outcomes completes with none.
2. **The rescue's outcomes are `home` and `hurt` already.** Today's `lost`, `left` and `alone` all count as `hurt`, since Pell's forecast follows each of them. Stage 3 then changes only what happens to Ivo, not the graph.
3. **Pacing.** Each mission opens either `now` (once its needs are met) or `morning` (from the dawn after the latest of its mission needs was done). The runner test keeps `notBefore: CONFIG.RUNNER_TEST.day`, because that is the course post's own day (Phase 3's), not one of 9.3's story windows, and Mara's offer reads it.
4. **Pell's forecast** is due from the morning after the rescue ended without Ivo home. This replaces `MAP.pellDay`.
5. **A hidden mission is never `open`.** It is `done` once its flag is set, and `locked` before. `completeMission` sets it whenever its needs are met, so it never shows on the board.
6. **Warnings are states, not missions.** They come and go, so they live in `src/story/warnings.ts`; only their card is a mission card. A warning cannot be pinned.
7. **Rest** counts the nights in a row the player greets the dawn outside the base (`StorySave.outRow`). It clears at the first dawn greeted inside the base, asleep or awake. Ending 18's trigger at three is stage 10's.
8. **Mend fences** goes up while the average trust of the living people you have met (at least 3 of them) is under 10 of 100 (`STORY.mendBelow`, `STORY.mendMet`). Rook says so once each time it goes up.
9. **The hidden missions' numbers.**
   - Quick feet is today's fast pass: `test.fast`, at `STORY.fastTest` (23) seconds or under against the 27-second limit.
   - Never seen: both whisperers' pages held (each by trust or by confronting), with neither `spied.dace` nor `spied.wren` ever set.
   - Early out: the exit door reached (`m.exit`) on day 30 or before (`STORY.earlyOut`).
   - Each feat is judged on the step its deed happens, never on a state the run started in, so a chapter start or an old save earns none.
10. **The board's one main mission** is the first open main mission in graph order. The Missions tab also lists the open main missions the board leaves off (`more`), so nothing open drops out of the journal.
11. **Requests** are the open `request` and `memory` missions, the first three in graph order. None exist until stage 5; the view model is tested on a fixture graph.
12. **The HUD pin is its own one-line strip under the Today card.** It hides while the card already speaks for the same mission, and the card's mission line follows the pin.
13. **The mission board holds the run and frees the mouse while it is open,** as the map pen does, so Pin can be clicked on a desktop.
14. **The pin lives in the story block** (`StorySave.pin`, a mission id), so it survives dawns and deaths. A pin on a mission that is no longer open falls back to the main card and is cleared.
15. **A "final ending" for the chapter pick** is any ending whose `after` is `exit` or `final` (1–8 and 20). Today's win is bridged to ending 1 or 2, so it already unlocks the pick.
16. **What a chapter start gives** (spec 15). It starts at the dawn of the chapter's guide day from spec 9: day 8, 20 or 40. It brings:
    - every earlier chapter's missions done on the day before, the rescue as `home`;
    - the flags those missions' beats would have set;
    - the runner block and the run state they would have left;
    - a suggested name;
    - trust raised by 10, 20 or 30 over each person's start;
    - a New Game's stores and fields.
17. **The chapter pick sits in `main.ts`'s New Game path,** from the title and from the end screen. `menus.ts` is untouched.

---

### Task 1: The mission graph (pure)

**Files:**
- Modify: `src/story/ids.ts`. This means `MISSION_IDS` and the new types and helpers.
- Modify: `src/story/missions.ts`, rewritten around the graph.
- Modify: `src/story/beats/rescue.ts`. Each of its four `completeMission(c.people, 'rescue', …)` calls names its outcome.
- Modify: `src/game/guide.ts`. `firstOpen` filters on `scene`, not `hidden`.
- Modify: `src/game/story.ts`. `nextMission` (debug Alt+X) passes the mission's first outcome.
- Test: `tests/story/missions.test.ts`, rewritten.

**Interfaces:**
- Consumes:
  - `EndingNo` and `isEndingNo` from `src/story/endings.ts`;
  - `EndingsBook` and `hasEnding` from `src/story/book.ts`;
  - `setFlag` and `PeopleSave` from `src/people/state.ts`;
  - `NpcId` from `src/people/cast.ts`.
- Produces, in `ids.ts`:
  - `MISSION_IDS`: today's sixteen in today's order, then `'allnight', 'unseen', 'quickfeet', 'earlyout'`;
  - `type MissionKind = 'main' | 'memory' | 'request' | 'daily' | 'hidden' | 'warning'`;
  - `type ChapterNo = 1 | 2 | 3 | 4`;
  - `` type Need = MissionId | `${MissionId}:${string}` | `ending:${EndingNo}` ``;
  - `outcomeFlag(id: MissionId, outcome: string): string`, which gives `m.<id>.<outcome>`;
  - `isMissionId(x: unknown): x is MissionId`.
- Produces, in `missions.ts`:
  - `type Flags = Readonly<Record<string, number>>`;
  - `type MissionStatus = 'locked' | 'open' | 'done'`;
  - `interface MissionWhere { kind: 'zone' | 'base' | 'anywhere'; label: string; at?: string }`. `at` is a `BASE_PROPS` id that a direction marker can point at;
  - `interface MissionDef { id: MissionId; kind: MissionKind; chapter: ChapterNo; beat: number; title: string; objective: string; stars: 1 | 2 | 3 | 4 | 5; where: MissionWhere; when: string | null; outcomes: readonly string[]; needs: readonly Need[]; opens: 'now' | 'morning'; notBefore?: number; scene?: true; hint?: string; who?: NpcId; reward?: string }`;
  - `interface MissionGraph { readonly defs: readonly MissionDef[]; def(id: MissionId): MissionDef; status(id: MissionId, flags: Flags, day: number, book?: EndingsBook): MissionStatus; open(flags: Flags, day: number, book?: EndingsBook): MissionId[]; complete(st: PeopleSave, id: MissionId, day: number, outcome?: string, book?: EndingsBook): boolean }`;
  - `missionGraph(defs: readonly MissionDef[]): MissionGraph`;
  - `GRAPH`, `MISSIONS` (`GRAPH.defs`) and `OBJECTIVES: Record<MissionId, string>` (built from each `objective`);
  - `needMet(need: Need, flags: Flags, book: EndingsBook): boolean`;
  - `missionOutcome(flags: Flags, id: MissionId, graph?: MissionGraph): string | null`;
  - kept, and now run on `GRAPH`:
    - `missionStatus(id, flags, day, book = {})`;
    - `openMissions(flags, day, book = {})`;
    - `completeMission(st, id, day, outcome?, book = {})`;
    - `actFor`, `rescueOutcome` and `missionFlag`, unchanged;
    - `missionRows`, which Task 6 removes.

- [ ] **Step 1: Write the failing tests** in `tests/story/missions.test.ts`, replacing the file. Use a fixture helper `done(day, ...ids)` for flags.
  - **The table:**
    - `MISSIONS.map(m => m.id)` equals `[...MISSION_IDS]`;
    - the first sixteen are kind `'main'` and the last four are `'hidden'`;
    - `MISSIONS.filter(m => m.scene).map(m => m.id)` equals `['trailer', 'night1']`.
  - **Chapters, stars, opens and where:** each mission's `chapter`, `stars`, `opens`, `where` and `when` equal the table in Step 3, row by row.
  - **Outcomes:** rescue's are `['home', 'hurt']`, and every other mission's are `[]`.
  - **Every need is sound:**
    - a mission need names an earlier mission in `MISSIONS`;
    - an outcome need names one of that mission's outcomes;
    - an ending need passes `isEndingNo`.
  - **Text:** `OBJECTIVES[m.id] === m.objective` and is longer than 8 characters; each hidden mission has a `hint` longer than 8 characters. `outcomeFlag('rescue', 'hurt')` is `'m.rescue.hurt'`.
  - **`needMet`:**
    - `'rescue'` with `{'m.rescue': 16}` is true;
    - `'rescue:hurt'` with `{'m.rescue': 16, 'm.rescue.home': 16}` is false, and with `'m.rescue.hurt'` instead it is true;
    - `'ending:9'` with an empty book is false, and with `{9: {firstDay: 3, times: 1}}` it is true.
  - **Pacing, `morning`:**
    - firstrun, with `m.test` on day 2: locked on day 2, open on day 3; with `m.test` on day 7: locked on 7, open on 8;
    - the rescue, with firstrun done on day 3: open on day 4 (it no longer waits for day 15);
    - whisper, with the rescue on day 9: locked on 9, open on 10;
    - the council, with code on day 12 and exit on day 14: locked on 14, open on 15.
  - **Pacing, `now`:** forecast is open on the rescue's own day; code on whisper's; kill on ready's.
  - **The runner test:** with place done on day 1 it is locked on day 1 and open on day 2 (`notBefore`); with place done on day 3 it is open on day 3.
  - **Hidden missions:** `missionStatus('allnight', {}, 1)` is `'locked'`, and with `m.allnight` set it is `'done'`. `openMissions` never lists a hidden mission on any day of the walk below.
  - **Ending and outcome needs, on fixture graphs** made with `missionGraph`:
    - a copy of `forecast`'s def needing `'ending:9'` is locked with an empty book, and open with ending 9 in it;
    - a copy needing `'rescue:hurt'` is locked with `m.rescue.home`, and open with `m.rescue.hurt`.
  - **`completeMission`:**
    - `'trailer'` on day 1 is true and sets `m.trailer` to 1; a second time it is false;
    - `'rescue'` on day 9 with no outcome is false and sets nothing; with `'gone'` it is false; with `'hurt'` it is true and sets `m.rescue` and `m.rescue.hurt` to 9, and `missionOutcome` then gives `'hurt'`;
    - an outcome on a mission without outcomes is false;
    - `'allnight'` on day 5 is true although its status was `'locked'`; a second time it is false.
  - **The fast walk** (Review Focus 2 and 3). From empty flags, for each day from 1 to 20, complete every open mission until none opens, giving the rescue `home` in one walk and `hurt` in the other. In both walks:
    - every completed mission had every need met when it was completed;
    - `m.council` is 7 and `m.end` is 7;
    - at the start of each day from 2 to 7, `openMissions` holds a mission that is not a scene.
  - **`actFor`:**
    - with flags done through the rescue on day 9: 2 on day 9 for a runner, 3 on day 10;
    - with flags done through code and exit on day 14: 3 on day 14, 4 on day 15;
    - `actFor({}, 1, false)` is 1.
  - **`rescueOutcome`:** today's two tests, unchanged.

- [ ] **Step 2: Run `npx vitest run tests/story/missions.test.ts`.** Expected: it fails.

- [ ] **Step 3: Implement.**
  - **The table**, one row per mission in this order. Titles, beats and objectives are today's; `where` is written kind · label · `at`.

| id | ch | ★ | opens | needs | where | when |
|---|---|---|---|---|---|---|
| trailer (scene) | 1 | 1 | now | — | base · The base | — |
| arrival | 1 | 1 | now | trailer | base · Rook, in the base | — |
| night1 (scene) | 1 | 1 | now | trailer | base · The shelter · `shelter` | Tonight |
| place | 1 | 1 | now | arrival | base · The duty board · `dutyBoard` | — |
| test (`notBefore` 2) | 1 | 2 | now | place | base · Mara's course, by the south wall | By day |
| firstrun | 2 | 2 | morning | test | zone · The first zone, with Mara | By dusk |
| rescue (`home`, `hurt`) | 2 | 3 | morning | firstrun | zone · Your zone | Late on a day you run |
| forecast | 2 | 2 | now | rescue | base · The Chart House · `chartHouse` | — |
| whisper | 3 | 3 | morning | rescue | anywhere · Where Kit saw them | By day |
| ready | 3 | 3 | morning | whisper | base · Ewan, at the workshop · `workshop` | — |
| kill | 3 | 4 | now | ready | zone · Out in the maze | At night |
| code | 3 | 3 | now | whisper | zone · Pinned to walls in the maze | — |
| exit | 3 | 4 | now | kill | zone · The sealed zone | — |
| council | 4 | 4 | morning | code, exit | base · Rook, at the fire · `campfire` | At the evening fire |
| final | 4 | 5 | now | council | zone · The exit door | At dusk |
| end | 4 | 5 | now | final | zone · The exit door | — |
| allnight | 2 | 3 | now | — | zone · Out in the maze | Until dawn |
| unseen | 3 | 3 | now | — | anywhere · Anywhere | — |
| quickfeet | 1 | 2 | now | — | base · Mara's course | — |
| earlyout | 3 | 4 | now | — | zone · The sealed zone | By day 30 |

  - **The hidden missions' text:**

| id | title | objective | hint |
|---|---|---|---|
| allnight | Out all night | Spend a whole night in the maze and see the dawn. | Some nights are longer than others. |
| unseen | Never seen | Get both whisperers' pages without being caught listening. | Some secrets are best taken quietly. |
| quickfeet | Quick feet | Pass Mara's trial well under the time. | Mara's course rewards fast feet. |
| earlyout | Early out | Reach the exit door by day 30. | The sooner you find the way, the better. |

  - **`status`:**
    - `done` once `m.<id>` is set;
    - for a hidden mission, `locked` otherwise;
    - otherwise `open` when every need is met, the day is at least `notBefore`, and, for `morning`, the day is later than the latest `m.<id>` day among its mission and outcome needs (ending needs carry no day);
    - else `locked`.
  - **`complete`** refuses:
    - a mission already done;
    - a locked mission, except a hidden one whose needs are met;
    - a missing or unknown outcome on a mission with outcomes, and any outcome on a mission without.
  - **In `rescue.ts`:** the home ending passes `'home'`; the lost, left and alone endings pass `'hurt'` (Decision 2).
  - **In `guide.ts`:** `firstOpen` skips `m.scene`.
  - **In `story.ts`:** `nextMission` passes `GRAPH.def(id).outcomes[0]`.
  - `CONFIG.STORY.windows` is no longer read here; Task 2 deletes it.

- [ ] **Step 4: Run `npx vitest run tests/story/missions.test.ts tests/purity.test.ts && npm run typecheck`.** Expected: PASS. Other suites that wait on a window, or that complete the rescue without an outcome, are Task 2's.

- [ ] **Step 5: Commit** with the message "feat(story): missions become a graph with outcomes, kinds, stars and places, paced by progress".

### Task 2: Pacing by progress: the windows and Pell's day go

**Files:**
- Modify: `src/config.ts`. In `STORY`, drop `windows` and add the stage's numbers; in `MAP`, drop `pellDay`. Fix their doc comments.
- Modify: `src/people/runner.ts`, which means `pellForecastDue`.
- Modify: `src/people/lines/pell.ts` (`handWhen`), and the comment in `src/people/lines/rook.ts` that names the day-40 window.
- Modify: every test that reads them, found with `grep -rln "STORY.windows\|pellDay" tests`. That is today:
  - `tests/story`: `playthrough`, `rescue`, `whisper`, `fire`, `final`, `ending` and `scenesAct34`;
  - `tests/people`: `runner`, `runnerLife`, `scripts` and `linesRookMaraPell`;
  - `tests/game`: `story`, `runner` and `guide`;
  - `tests/ui/missionsTab.test.ts`.
- Modify: every suite that completes the rescue without an outcome, found with `grep -rn "completeMission([^)]*'rescue'" tests src/dev`.
- Test: `tests/story/missions.test.ts` (appended), `tests/people/runner.test.ts`, `tests/people/linesRookMaraPell.test.ts` and `tests/story/playthrough.test.ts`.

**Interfaces:**
- Consumes: Task 1's graph and pacing.
- Produces:
  - `CONFIG.STORY` is `{ placePartners: 3, greetDays: 3, fastTest: 23, earlyOut: 30, mendBelow: 10, mendMet: 3 }`;
  - `CONFIG.MAP` without `pellDay`;
  - `pellForecastDue(r, people, day)`, the same signature, due from the morning after the rescue ended without Ivo home.

- [ ] **Step 1: Write the failing tests:**
  - In `missions.test.ts`:
    - `'windows' in CONFIG.STORY` is false, and `'pellDay' in CONFIG.MAP` is false;
    - `CONFIG.STORY.earlyOut` is 30, `mendBelow` 10 and `mendMet` 3;
    - `OBJECTIVES.earlyout` contains `` `day ${CONFIG.STORY.earlyOut}` ``.
  - `pellForecastDue`. Set up a runner block with `passedOn: 3` and `forecast: 0`, Pell's trust at 80, and `rescue.lost` set on day 9. Then:
    - it is false on day 9 and true on day 10;
    - with no rescue-ended flag it is false on day 400;
    - with `forecast` already 3 it is false.
  - Pell's hand-over reply, with `story.pell.3` and `m.rescue` set on day 9 at her close level: not offered on day 9, offered on day 10 (the way the file already checks `handWhen`).
  - In the playthrough, the lost, left and alone branches expect `pellGrants` to equal `[d + 1]` and `m.forecast` to be `d + 1`, where `d` is the day of the branch's own flag (`rescue.lost`, `rescue.left` or `rescue.alone`). Today they expect day 22.

- [ ] **Step 2: Run `npx vitest run tests/people/runner.test.ts tests/story/missions.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - **`pellForecastDue`:** replace `day < CONFIG.MAP.pellDay` with "`day` is later than the day of the rescue-ended flag that is set".
  - **`pell.ts`:** `handWhen`'s `days: [CONFIG.MAP.pellDay, Infinity]` becomes `since: { flag: mission('rescue'), days: 1 }`.
  - **The other suites:**
    - Where a suite only needs "a day the mission is open", replace the window with a local constant of the same value, so the test reads as before.
    - Where it asserted that a mission waits for its window, assert instead that it opens the morning after its need.
    - Where a suite completes the rescue without an outcome, give it `'home'` or `'hurt'` to match the branch.
  - **`playthrough.test.ts`:**
    - `const W = CONFIG.STORY.windows` becomes a local `const DAYS = { rescue: 15, whisper: 20, council: 40 } as const`. These are the days the suite's policy plays to; missions open sooner now, but the policy still walks the same days, so each branch keeps its shape.
    - `PELL_DAY` goes, and `PROGRESS_DAYS` drops the `PELL_DAY - W.rescue` term.
    - If a branch now meets a beat earlier than it did, change the policy's day, never the game.

- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: all pass. This is the task that brings back the suites Task 1 broke.

- [ ] **Step 5: Commit** with the message "feat(story): pacing by progress: the story's day windows and Pell's day go".

### Task 3: Old saves, the pin and the nights out in the story block

**Files:**
- Modify: `src/story/state.ts`. This means `StorySave`, `newStory`, `readStory`, `copyStory` and a new `migrateOutcomes`.
- Modify: `src/core/save.ts`. `readSave` calls `migrateOutcomes`.
- Test: `tests/story/state.test.ts` and `tests/core/save.test.ts`.

**Interfaces:**
- Consumes:
  - `isMissionId`, `outcomeFlag`, `mission` and `F` (Task 1);
  - `openMissions` and `actFor` (Task 1), in the tests.
- Produces:
  - `StorySave` gains `pin: MissionId | null` and `outRow: number`;
  - `MAX_OUT_ROW = 99`;
  - `newStory()` gives `pin: null` and `outRow: 0`;
  - `migrateOutcomes(people: PeopleSave): void`. It gives a done rescue with no outcome flag its outcome, on `m.rescue`'s day: `home` when `rescue.home` is set, else `hurt`;
  - `readSave` runs `migrateOutcomes` on the people block of every save it reads, so slots, imports and death reloads all get it.

- [ ] **Step 1: Write the failing tests:**
  - **`readStory`:**
    - `{pin: 'rescue'}` gives `pin: 'rescue'`; `{pin: 'nope'}` and `{pin: 5}` give `null`;
    - `outRow` 2 gives 2, -1 gives 0, `1e9` gives 99, 2.6 gives 3, and a missing one gives 0;
    - `copyStory` copies both fields.
  - **`migrateOutcomes`:**
    - `{m.rescue: 16, rescue.lost: 16}` gains `m.rescue.hurt: 16`;
    - `{m.rescue: 16, rescue.home: 16}` gains `m.rescue.home: 16`;
    - `{m.rescue: 16, m.rescue.hurt: 16}` is unchanged;
    - `{rescue.lost: 16}`, with no `m.rescue`, is unchanged;
    - `{}` is unchanged.
  - **An old save lands on the right mission** (Review Focus 1). Store a v4 save string shaped as today's game writes it: cycle 16, flags `m.trailer` through `m.rescue` on day 16 with `rescue.left` on 16, and a story block with no `pin` or `outRow`. Then `loadSlot(kv, 3)` gives:
    - `people.story.flags['m.rescue.hurt']` of 16;
    - `story.pin` of `null` and `story.outRow` of 0;
    - `openMissions(flags, 17)` equal to `['forecast', 'whisper']`, and `actFor(flags, 17, true)` of 3.
  - **An old save waiting on the rescue's window:** cycle 9, with firstrun done on day 3. `openMissions(flags, 10)` equals `['rescue']`.
  - **Export and Import** keep `pin` and `outRow`.

- [ ] **Step 2: Run `npx vitest run tests/story/state.test.ts tests/core/save.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement** with `state.ts`'s own `count` and `isObject` helpers. No save version bump.

- [ ] **Step 4: Run `npx vitest run tests/story/state.test.ts tests/core/save.test.ts tests/purity.test.ts && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(save): the story block keeps the pin and the nights out, and old saves get their outcome flags".

### Task 4: Warnings and hidden missions

**Files:**
- Create: `src/story/warnings.ts`
- Create: `src/story/beats/feats.ts`
- Modify: `src/story/beats/index.ts`. `makeBeats` adds `makeFeatBeats()` last.
- Test: `tests/story/warnings.test.ts` and `tests/story/feats.test.ts`. Build a partial `StoryCtx` the way `tests/story/whisper.test.ts` builds its rig.

**Interfaces:**
- Consumes:
  - `completeMission`, `mission` and `F` (Task 1);
  - `CONFIG.STORY.earlyOut`, `mendBelow` and `mendMet` (Task 2);
  - `StorySave.outRow` and `MAX_OUT_ROW` (Task 3);
  - `WarningCardInput` (Task 5);
  - `isAlive` and `hasFlag` from `src/people`;
  - `fastPass` from `src/story/testHooks.ts`.
- Produces:
  - `type WarningId = 'rest' | 'mend'`;
  - `interface WarnState { outRow: number; people: PeopleSave }`;
  - `trustLow(people: PeopleSave): boolean`, which stage 5 (no new memory missions) and stage 6 (no ending 3) read;
  - `activeWarnings(s: WarnState): WarningId[]`, Rest before Mend;
  - `warningCards(s: WarnState): WarningCardInput[]`;
  - `makeFeatBeats(): Beat[]`;
  - `featToast(title: string): string`, which gives `` `Hidden mission: ${title}` ``;
  - `MEND_WORD`, Rook's line.

- [ ] **Step 1: Write the failing tests:**
  - **`trustLow`:**
    - true with `met.rook`, `met.bram` and `met.kit` set and their trust at 5, 5 and 5;
    - false with only two of them met at 0;
    - false once the three average 10;
    - a dead person (`killNpc`) does not count.
  - **`activeWarnings`:**
    - `outRow` 1 with nobody met gives `['rest']`;
    - `outRow` 0 gives `[]`;
    - with both conditions it gives `['rest', 'mend']`.
  - **`warningCards`:**
    - Rest at `outRow` 1 is `{ id: 'rest', title: 'Rest', what: 'You spent last night outside. Sleep in the shelter tonight.', where: 'The shelter', at: 'shelter' }`;
    - at `outRow` 2, `what` is `'Two nights outside in a row. Sleep in the shelter tonight.'`;
    - Mend is `{ id: 'mend', title: 'Mend fences', what: 'Work beside people, bring them meals, help them remember.', where: 'The base', at: null }`.
  - **The feat beat, at dawn:**
    - a `dawn` input with `player.inBase` false makes `story.outRow` 1, sets `m.allnight` on that day, and pushes `{kind: 'toast', text: 'Hidden mission: Out all night'}`;
    - a second dawn outside makes it 2, with no second toast;
    - a dawn in the base makes it 0.
  - **Quick feet:** a `test` input whose pass is at 20 seconds sets `m.quickfeet`; one at 25 seconds does not.
  - **Never seen** (Review Focus 4):
    - a rig whose first step already has `page.dace` and `page.wren` sets nothing;
    - a rig where `page.wren` is set between two steps, with `page.dace` set before, sets `m.unseen`;
    - the same with `spied.wren` set never does.
  - **Early out:**
    - `m.exit` set between steps on day 30 sets `m.earlyout`; on day 31 it does not;
    - a rig whose first step already has `m.exit` on day 12 sets nothing.
  - **Rook's word:**
    - one `{kind: 'say', who: 'rook', text: MEND_WORD}` on the step trust turns low, and none on the next;
    - after trust recovers and falls again, one more.

- [ ] **Step 2: Run `npx vitest run tests/story/warnings.test.ts tests/story/feats.test.ts`.** Expected: it fails, because the modules aren't found.

- [ ] **Step 3: Implement.**
  - The feat beat keeps, in its closure, what the previous step saw: both pages held, `m.exit`, and trust low. A feat or a word fires only on a change between two steps, and the first step only records.
  - `outRow` moves only on a `dawn` input, and is capped at `MAX_OUT_ROW`.
  - A hidden mission completes through `completeMission`, then its toast is pushed.
  - Pages count as held for Never seen when `page.<id>` or `confront.<id>` is set, for both Dace and Wren.

- [ ] **Step 4: Run `npx vitest run tests/story && npm run typecheck`.** Expected: PASS, including `beats.test.ts` with the new beat in `makeBeats`.

- [ ] **Step 5: Commit** with the message "feat(story): the Rest and Mend fences warnings, and four hidden missions".

### Task 5: The board's view models (pure)

**Files:**
- Create: `src/story/missionBoard.ts`
- Test: `tests/story/missionBoard.test.ts`

**Interfaces:**
- Consumes:
  - `GRAPH`, `MissionGraph`, `MissionDef`, `Flags`, `missionOutcome` and `OBJECTIVES` (Task 1);
  - `EndingsBook` (stage 1);
  - `BASE_PROPS` from `src/core/baseLayout.ts`, `npcDef`, and `StoryTarget` from `src/story/beat.ts`.
- Produces:
  - `interface MissionCard { id: string; kind: MissionKind; stars: number; title: string; what: string; where: string; when: string | null; who: string | null; reward: string | null; at: string | null }`. `stars` is 0 for a warning;
  - `interface WarningCardInput { id: string; title: string; what: string; where: string; at: string | null }`;
  - `interface BoardInput { flags: Flags; day: number; book: EndingsBook; warnings: readonly WarningCardInput[]; pin: MissionId | null; today: string | null; tonight: string | null }`;
  - `interface MissionBoardView { warnings: readonly MissionCard[]; main: MissionCard | null; requests: readonly MissionCard[]; more: readonly MissionCard[]; today: string | null; tonight: string | null; pinned: MissionId | null }`;
  - `REQUESTS_SHOWN = 3`;
  - `missionCard(def: MissionDef): MissionCard`;
  - `missionBoard(i: BoardInput, graph?: MissionGraph): MissionBoardView`;
  - `pinnedCard(v: MissionBoardView): MissionCard | null`;
  - `interface DoneRow { id: MissionId; line: string }`;
  - `interface HiddenRow { id: MissionId; title: string; text: string; done: boolean }`;
  - `interface MissionsTabView { cards: readonly MissionCard[]; more: readonly MissionCard[]; done: readonly DoneRow[]; hidden: readonly HiddenRow[]; pinned: MissionId | null }`;
  - `EMPTY_TAB: MissionsTabView`;
  - `missionsTab(v: MissionBoardView, flags: Flags, graph?: MissionGraph): MissionsTabView`;
  - `starsText(n: number): string` and `pinLine(card: MissionCard): string`;
  - `pinTarget(card: MissionCard | null, story: StoryTarget | null | undefined): { x: number; z: number; label: string } | null`.

- [ ] **Step 1: Write the failing tests:**
  - **`missionCard(GRAPH.def('rescue'))`** equals `{ id: 'rescue', kind: 'main', stars: 3, title: 'Late from the maze', what: OBJECTIVES.rescue, where: 'Your zone', when: 'Late on a day you run', who: null, reward: null, at: null }`.
  - **The board's order** (spec 9.8). Use flags done through firstrun on day 3, day 4, the warnings Rest and Mend (as Task 4's cards will be), today `'Today: Farming with Bram.'` and tonight `'Night 4 (tonight): zone C moves. No new locks.'`:
    - `warnings` has the ids `['rest', 'mend']`, of kind `'warning'` with 0 stars;
    - `main` has the id `'rescue'`, and `requests` is `[]`;
    - `today` and `tonight` come through as given.
  - **One main mission:**
    - with whisper done on day 5, on day 5 the main is `'code'`;
    - on day 6 the main is `'ready'`, and `more` has the ids `['code']`.
  - **Requests, on a fixture graph** with five `request` copies of open missions, each with `who: 'juno'` and `reward: 'Trust'`: `requests` has 3, in graph order, with `who: 'Juno'` and `reward: 'Trust'`.
  - **Hidden missions** are never in `warnings`, `main`, `requests` or `more`.
  - **The pin:**
    - with `pin: 'code'` on day 6, `pinned` is `'code'`, and `pinnedCard` gives code's card;
    - with `pin` set to `'trailer'`, `'end'` (locked) or `'allnight'`, `pinned` falls back to `'ready'`;
    - with `pin: null`, it is the main card.
  - **`missionsTab`:**
    - `cards` is warnings, then main, then requests, and `more` is the board's;
    - with `m.rescue` and `m.rescue.hurt` set, `done` holds `{id: 'rescue', line: 'Late from the maze: hurt'}`;
    - `arrival` done gives `'Settle in'`;
    - `trailer` and `night1` are never in `done`;
    - with no hidden mission done, `hidden` is `[]`;
    - with `m.allnight` set, `hidden` lists all four in graph order: allnight `{title: 'Out all night', text: <its objective>, done: true}`, and each other `{title: '???', text: <its hint>, done: false}`.
  - **Pin text:** `starsText(3)` is `'★★★'`, and `pinLine(rescue's card)` is `'★★★ Late from the maze'`.
  - **`pinTarget`:**
    - a story target whose `mission` is the card's id gives that target's x, z and label;
    - with no such target, a card with `at: 'shelter'` gives the shelter prop's x and z, labelled with the card's `where`;
    - otherwise it is `null`.
  - **Never waiting on the calendar** (Review Focus 3). On Task 1's fast walk (copy its helper), `missionBoard(...).main` is not null at the start of each day from 2 to 7.

- [ ] **Step 2: Run `npx vitest run tests/story/missionBoard.test.ts`.** Expected: it fails, because the module isn't found.

- [ ] **Step 3: Implement.**
  - `main` is the first open, non-scene `main` mission in graph order. `more` is the rest of them.
  - `requests` are the open `request` and `memory` missions, capped at `REQUESTS_SHOWN`.
  - A card's `where` is its def's `where.label`, and its `at` is `where.at ?? null`.

- [ ] **Step 4: Run `npx vitest run tests/story/missionBoard.test.ts tests/purity.test.ts && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(story): the view models of the mission board, the HUD pin and the Missions tab".

### Task 6: The Missions tab

**Files:**
- Modify: `src/ui/missionsTab.ts`, which means `missionsHtml`.
- Modify: `src/ui/journal.ts`. This means `JournalStory`, `NO_STORY`, `drawMissions`, the count in `render`, and a new `onPin`.
- Modify: `src/ui/styles/12-story.css`, beside the `.journal-mission` rules.
- Modify: `src/game/gameUi.ts`, the `StoryView.missions` type.
- Modify: `src/game/story.ts`, the `storyView` line in `step`.
- Modify: `src/story/missions.ts`. Remove `missionRows` and `MissionRow`.
- Modify: `src/dev/uiGalleryFixtures.ts`. It builds its Missions tab from `missionsTab(missionBoard(...))`; fix its comment that names `STORY.windows`.
- Test: `tests/ui/missionsTab.test.ts` and `tests/ui/journal.test.ts`. Drop the `missionRows` tests from `tests/story/missions.test.ts`.

**Interfaces:**
- Consumes: `MissionsTabView`, `MissionCard`, `EMPTY_TAB`, `missionBoard`, `missionsTab` and `starsText` (Task 5).
- Produces:
  - `missionsHtml(v: MissionsTabView): string`;
  - `JournalStory.missions: MissionsTabView`;
  - `Journal.onPin: (id: MissionId) => void`;
  - `StoryView.missions: MissionsTabView`;
  - `TabCountsOf.missionsOpen` counts the mission cards (not warnings) plus `more`.

- [ ] **Step 1: Write the failing tests:**
  - **`missionsHtml`:**
    - the cards come first, then `more`, then a `'Done'` heading with its rows, then a `'Hidden missions'` heading with its rows;
    - each card shows its stars, title, what and where;
    - each mission card that is not pinned has a button `data-pin="<id>"` reading `'Pin'`;
    - the pinned card reads `'Pinned'` and has no button;
    - a warning card has no button;
    - `'Late from the maze: hurt'` is in the Done rows;
    - an unknown hidden mission shows `'???'` and its hint.
  - **Escaping:** the hostile string `'<img src=x onerror=alert(1)> & co'` in a title, what, where, who, reward, done line or hint comes out escaped.
  - **Empty:** `missionsHtml(EMPTY_TAB)` holds `journal-empty`.
  - **Journal:**
    - with a tab view on show, a click on the `[data-pin="code"]` button calls `onPin('code')` once;
    - `render` with one warning card, a main card and one in `more` shows `missions: '2'` among the tab counts.
  - **Gallery:** `tests/ui/uiGallery.test.ts` passes unchanged.

- [ ] **Step 2: Run `npx vitest run tests/ui/missionsTab.test.ts tests/ui/journal.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - Text is escaped with the file's own `esc`.
  - The journal listens for clicks once, on the missions pane, and reads `data-pin` with `isMissionId`.
  - Until Task 9, `story.ts` builds the tab with `missionsTab(missionBoard({ flags, day, book: {}, warnings: [], pin: this.story.pin, today: null, tonight: null }), flags)`.

- [ ] **Step 4: Run `npx vitest run tests/ui tests/story/missions.test.ts && npm run typecheck`.** Expected: PASS, including `stylesheet.test.ts` and `styleSplit.test.ts`.

- [ ] **Step 5: Commit** with the message "feat(ui): the Missions tab shows the board's cards, the done missions with their outcomes, and the hidden missions".

### Task 7: The plain mission board and the HUD pin line

**Files:**
- Create: `src/ui/missionBoard.ts`
- Modify: `src/ui/hud.ts`. This means `HudState` and a `.hud-pin` line under the Today card in the top-left stack.
- Modify: `src/ui/styles/05-panels.css` for the board, beside `.chart-board`.
- Modify: `src/ui/styles/02-hud.css` for `.hud-pin`. Also add `.mission-board` to the rule that hides HUD lines under open panels (around line 509).
- Test: `tests/ui/missionBoard.test.ts`, `tests/ui/hud.test.ts` and, if it lists the stack, `tests/ui/hudLayout.test.ts`.

**Interfaces:**
- Consumes:
  - `MissionBoardView` and `starsText` (Task 5);
  - `gatesShutIn` from `src/story/sites.ts`, and `hudDay`.
- Produces:
  - `boardHeading(tp: TimePoint): string`;
  - `NOTHING_ON_BOARD = 'Nothing new on the board.'`;
  - `class MissionBoardPanel { constructor(root: HTMLElement); readonly isOpen: boolean; onPin: (id: MissionId) => void; onClose: () => void; open(view: MissionBoardView, heading: string): void; close(): void }`;
  - `HudState.pin?: { text: string; where: string | null } | null`.

- [ ] **Step 1: Write the failing tests:**
  - **`boardHeading`:**
    - `{day: 12, phase: 'day', t: 205}` gives `'Day 12 · gates close in 7:20'`;
    - dusk at `t: 20` gives `'Day 12 · gates close in 0:25'`;
    - dusk at `t: 50` gives `'Day 12 · gates closing'`;
    - night gives `'Day 12 · gates shut'`;
    - dawn of day 12 gives `'Day 13 · gates opening'`.
  - **`MissionBoardPanel.open`**, with a view of two warnings, a main card, one request, a today line and a tonight line:
    - the panel's text runs, in order: the heading, the warnings, the main card's stars, title, what, where and when, the request's who, what, where and reward, `'Today'` with its line, and `'Tonight'` with its line;
    - each warning has the `warning` class;
    - with no main card, `NOTHING_ON_BOARD` shows where it would be.
  - **Its buttons:**
    - a `[data-pin]` button calls `onPin` with its id once;
    - the Close button calls `onClose` once, hides the panel and makes `isOpen` false;
    - the first button has focus once it is open.
  - **The HUD pin:**
    - `update` with `pin: {text: '★★★ Late from the maze', where: "↗ Ivo's cache · 40 m"}` shows `.hud-pin` with the text `"★★★ Late from the maze · ↗ Ivo's cache · 40 m"`;
    - with `where: null` it shows the text alone;
    - with `pin: null`, or with no pin given, it is hidden.

- [ ] **Step 2: Run `npx vitest run tests/ui/missionBoard.test.ts tests/ui/hud.test.ts`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - `MissionBoardPanel` is built like `ChartBoardPanel` (`src/ui/chartBoard.ts`): one root in the game UI, hidden until opened.
  - All text is set with `textContent`.
  - Pin buttons carry `data-pin`; a card already pinned (`view.pinned`) reads `'Pinned'` and has no button.

- [ ] **Step 4: Run `npx vitest run tests/ui && npm run typecheck`.** Expected: PASS, including `stylesheet.test.ts` and `styleSplit.test.ts`.

- [ ] **Step 5: Commit** with the message "feat(ui): a plain mission board panel and the HUD pin line".

### Task 8: New Game's chapter pick

**Files:**
- Create: `src/story/chapters.ts`
- Create: `src/game/chapterStart.ts`
- Create: `src/ui/chapterPick.ts`
- Modify: `src/main.ts`. The title's `newGame` and the end screen's `newGame` go through one `startNew`.
- Modify: `src/ui/styles/06-menus.css`
- Test: `tests/story/chapters.test.ts`, `tests/game/chapterStart.test.ts` and `tests/ui/chapterPick.test.ts`

**Interfaces:**
- Consumes:
  - `ChapterNo`, `GRAPH`, `MISSIONS`, `outcomeFlag`, `F`, `heard` and `mission` (Task 1);
  - `newStory` (Task 3);
  - `ENDINGS`, `hasEnding` and `EndingsBook` (stage 1);
  - `startSave` from `src/game/runFlow.ts`;
  - `setFlag` from `src/people/state.ts`;
  - `becomeRunner` and `grantForecast` from `src/people/runner.ts`;
  - `suggestName` and `CAST`;
  - `Layer`, `el` and `button` from `src/ui/menus.ts`, imported but not edited;
  - main.ts's session `book` (stage 1's `sessionBook`).
- Produces:
  - `interface ChapterDef { n: ChapterNo; name: string; line: string; startDay: number }`;
  - `CHAPTERS: readonly ChapterDef[]`;
  - `chapterLabel(n: ChapterNo): string`;
  - `chapterPickOpen(book: EndingsBook): boolean`;
  - `chapterSave(ch: ChapterNo, seed: number): SaveData`;
  - `class ChapterPick extends Layer { show(onPick: (ch: ChapterNo) => void, onBack: () => void): void }`.

- [ ] **Step 1: Write the failing tests:**
  - **`CHAPTERS`:**

| n | name | startDay | line |
|---|---|---|---|
| 1 | Waking | 1 | From the first day in the maze. |
| 2 | Remembering | 8 | You have passed the trial and carry a map. |
| 3 | The exit | 20 | Ivo is home, and the walls' moves are known. |
| 4 | The bullets | 40 | The way out is found. Now leave. |

    `chapterLabel(3)` is `'Chapter 3 · The exit'`.
  - **`chapterPickOpen`:** false for `{}` and for a book with only ending 10; true with ending 1 (exit) or ending 5 (final).
  - **`chapterSave(1, 7)`** equals `startSave(7)`.
  - **`chapterSave(2, 7)`:**
    - `cycle` is 7;
    - `openMissions(flags, 8)` is `['firstrun']`;
    - `m.trailer`, `m.arrival`, `m.night1`, `m.place` and `m.test` are 7, and so are `rook.rules`, `mara.test` and `name`;
    - `met.<id>` is 7 for each person with no `arrivesOn`, or one of 8 or less;
    - `runner.passedOn` is 7 and `mapStage` is 1;
    - `story.name` is `suggestName(7)`;
    - each person's trust is `min(CONFIG.TRUST.max, trustStart + 10)`;
    - `people.story.act` is 2.
  - **`chapterSave(3, 7)`:**
    - `cycle` is 19, and `openMissions(flags, 20)` is `['whisper']`;
    - `m.rescue.home` and `m.forecast` are 19, and so are `rescue.found`, `rescue`, `rescue.home` and `ivo.help`;
    - `runner.forecast` is `CONFIG.MAP.forecast.rescue`, and `mapStage` is 2;
    - trust is `trustStart + 20`, capped, and `act` is 3.
  - **`chapterSave(4, 7)`:**
    - `cycle` is 39, and `openMissions(flags, 40)` is `['council']`;
    - `actFor(flags, 40, true)` is 4;
    - `kit.tip`, `heard.1` to `heard.<OVERHEAR.needed>`, `page.dace`, `page.wren`, `ewan.fire` and `ewan.built` are 39;
    - `pages` are all true, and `coreDoorOpen` is true, so `mapStage` is 3;
    - trust is `trustStart + 30`, capped.
  - **Every chapter save** survives `saveSlot` then `loadSlot` unchanged, and holds none of `m.allnight`, `m.unseen`, `m.quickfeet` or `m.earlyout` (Review Focus 4).
  - **`ChapterPick.show`:**
    - it shows four buttons reading `'Chapter 1 · Waking'` to `'Chapter 4 · The bullets'`, each with its line, and a `'Back'` button;
    - clicking Chapter 3 calls `onPick(3)` once and hides the layer;
    - Back calls `onBack` once.

- [ ] **Step 2: Run `npx vitest run tests/story/chapters.test.ts tests/game/chapterStart.test.ts tests/ui/chapterPick.test.ts`.** Expected: it fails, because the modules aren't found.

- [ ] **Step 3: Implement.**
  - **`chapterSave`** starts from `startSave(seed)` and applies Decision 16:
    - every main mission of an earlier chapter gets `m.<id>` on `startDay - 1`, and the rescue `m.rescue.home` too. Set them with `setFlag`, not `completeMission`, whose pacing would refuse a `morning` mission on the same day as its need;
    - the beats' flags listed in Step 1;
    - `becomeRunner(runner, startDay - 1, CONFIG.RUNNER_TEST.limit)`, then `grantForecast(runner, 'rescue')` from chapter 3;
    - `cycle: startDay - 1`.
  - **`startNew(slot, seedText)` in `main.ts`:**
    - when `chapterPickOpen(book.get())`, it shows the pick; otherwise it starts chapter 1 as New Game does today;
    - a pick of chapter 1 is today's `startRun(slot, seed)`;
    - a later chapter writes `chapterSave(ch, seed)` with `saveSlot(kv, slot, save, [])`, then calls `startRun(slot, seed, save)`. If the write is refused, the run still starts, as Continue does;
    - the start stays inside `flow.firstStart(() => enterRun(...))`, in the pick's click;
    - Back returns to the screen the pick came from.

- [ ] **Step 4: Run `npx vitest run tests/story/chapters.test.ts tests/game/chapterStart.test.ts tests/ui && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message "feat(game): after a first final ending, New Game picks the chapter to start in".

### Task 9: Wire the board, the pin and the warnings into the run

**Files:**
- Modify: `src/game/storyHost.ts`. `StoryParts` gains `book`.
- Modify: `src/game/story.ts`. This means `step`'s `storyView`, and new `pin` and `boardView` methods.
- Modify: `src/game/gameUi.ts`. This means `StoryView`, `GameUi.missionBoard`, and the HUD pin each update.
- Modify: `src/game/guide.ts`. This means `GuideInput.pin`, `Guide.mission` and `fromMission`.
- Modify: `src/game/duties.ts`. The board's Use opens the mission board, through `DutyHost.openBoard`.
- Modify: `src/game/Game.ts`. This means the duty host, `StoryParts`, the `menuOpen` sum, the board's open and close, and `journal.onPin`.
- Test: `tests/game/story.test.ts`, `tests/game/guide.test.ts`, `tests/game/duties.test.ts`, `tests/game/gameUi.test.ts` and `tests/game/game.test.ts`, each with the file's existing setup.

**Interfaces:**
- Consumes: Tasks 1–8, and stage 1's `GameHooks.book()`.
- Produces:
  - `StoryParts.book(): EndingsBook`;
  - `StoryView` gains `board: MissionBoardView`;
  - `StorySystem.pin(id: MissionId | null): void`;
  - `StorySystem.boardView(today: string | null, tonight: string | null): MissionBoardView`;
  - `DutyHost.openBoard(today: string): void`;
  - `GameUi.missionBoard: MissionBoardPanel`;
  - `GuideInput.pin: MissionId | null`, and `Guide.mission: MissionId | null`.

- [ ] **Step 1: Write the failing tests:**
  - **`guide.test.ts`:**
    - with `pin: 'code'` and both ready and code open, the mission card's title is `'The six glyphs'`;
    - with `pin: null` it is `'Get ready'`;
    - `Guide.mission` is the mission id for the `story` and `mission` sources, and null for the others.
  - **`duties.test.ts`:**
    - Use on the board calls `host.openBoard('Today: Farming with Bram.')` on a farming day and marks the duty known;
    - on a run day it passes the runner board line;
    - nothing is toasted.
  - **`story.test.ts`:**
    - with `story.outRow` at 1, `storyView.board.warnings` has the ids `['rest']`;
    - `pin('code')` sets `story.pin`, and `storyView.board.pinned` is `'code'` at the next step;
    - once code is done, the next step sets `story.pin` back to `null`;
    - `storyView.missions` is `missionsTab` of `storyView.board`.
  - **`gameUi.test.ts`:**
    - the HUD pin shows `pinLine` of the pinned card, with `whereText` to `pinTarget`;
    - it is hidden while the Today card's `mission` is that card's id.
  - **`game.test.ts`** (Review Focus 5):
    - opening the mission board from the duty host makes the run's `menuOpen` true and frees the pointer lock;
    - its Close button closes it and asks for the lock;
    - E and Esc close it too;
    - a pin chosen on it is in the next dawn's save (`lastSave.story.pin`).

- [ ] **Step 2: Run `npx vitest run tests/game`.** Expected: the new tests fail.

- [ ] **Step 3: Implement.**
  - **The story system's `step`** builds the board view each step:

    ```ts
    missionBoard({ flags, day, book: this.p.book(), warnings: warningCards({ outRow: this.story.outRow, people }), pin: this.story.pin, today: null, tonight: null })
    ```

    It sets `storyView.board` and `storyView.missions` from it. It clears `story.pin` when the pin names a mission that is not open.
  - **`boardView(today, tonight)`** is the same build, with those lines.
  - **`Game`'s `openBoard(today)`:**
    - `tonight` is the first two of `boardLines(runnerSystem.knowledge(tp).board, tp, world)`, joined with a space;
    - it opens `ui.missionBoard` with `storySystem.boardView(today, tonight)` and `boardHeading(tp)`, then calls `runControl.freeLock()`;
    - `menuOpen` adds `|| ui.missionBoard.isOpen`;
    - E and Esc close it the way they end the map pen while the pen holds the run;
    - the Close button closes it and calls `runControl.requestLock()` in that click. A refused lock lands on "Click to resume", as a lost lock does.
  - **Pins:** `missionBoard.onPin` and `journal.onPin` both call `storySystem.pin`.
  - **The HUD pin:** `GameUi` passes `hud.pin` from `pinnedCard(storyView.board)`, unless `guide.mission` is that card's id.
  - **The Today card:** `fromMission` prefers the pinned mission when it is open.

- [ ] **Step 4: Run the full gate.** Run `npm test && npm run typecheck && npm run build`. Expected: all pass, including `tests/ip-names.test.ts` and `tests/purity.test.ts`.

- [ ] **Step 5: Commit** with the message "feat(game): the duty board becomes the mission board, with the HUD pin and the warnings, from the graph".

---

## Self-review notes

- **Spec coverage.**
  - 9.3 (pacing, no windows, no Pell's day) is Tasks 1 and 2. Newcomers by progress are stage 3's (the roadmap).
  - 9.4 (outcomes, needs naming an outcome or an ending, kinds, stars, where, one source of truth) is Task 1. Task 3 migrates saves to it.
  - 9.5's warnings are Task 4. Ivo's map tube is stage 3's, the false-name mission stage 7's, and the root wall's hint stage 6's.
  - 9.6's request cards: the board shows them (Task 5); stage 5 adds the missions.
  - 9.7's hidden missions are Task 4, except Every name, which waits for stage 5.
  - 9.8 (the board, the HUD pin, the Missions tab) is Tasks 5, 6, 7 and 9.
  - 10.1's chapter pick is Task 8.
  - 10.5's knowledge reaches missions through `ending:n` needs (Task 1).
  - 17: the graph tests are Task 1's walk and Task 5's board order. The playthrough suite is redone against the graph in Task 2, so far as pacing goes; the master plan's end-to-end test walks every outcome.
- **Old saves.** `m.<id>` is never removed. The rescue's outcome flag is added as the save is read (Task 3). Missions that waited on a window open from their needs, which an old save already has.
- **Hand-off to stage 3.** The chapters 1–2 swap edits the `MISSIONS` table, `MISSION_IDS` and the beats that complete those missions. The board, the tab, the pin, pacing and the chapter pick read only the table. Chapter starts list the beats' flags per chapter (Task 8), so stage 3 updates that list along with the beats.
- **Today's content under faster pacing.** The council can now come before day 34, when Arlo's cage brings him. Stage 3 brings newcomers by progress, which closes that gap.