# The Maze of Forgotten Names, stage 3: new world and rename Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the old world with the new one.
- There is no cage. You wake in a corridor, and the base people find you.
- Swallowed wrecks bring the stores every seventh day.
- The two newcomers come by progress or by day, whichever is first, and are found at a gate at dawn. Being the first to reach one is ending 17.
- Rook's three rules become the dusk count, said at the fire each dusk.
- Hollis joins as the 20th person.
- Ivo never dies. When the rescue goes wrong he comes home hurt, and his map tube becomes a mission.
- Chapters 1–2 of spec 9.2 become graph data.
- The game is renamed The Maze of Forgotten Names, and the player never reads "runner" or "cage" again.

Husks bound to people, memory missions, the exit, the gun and the truck are later stages.

**Architecture:**
- **Pure, in `src/story`:**
  - `missions.ts`: the chapters 1–2 rows, a `flag:` need, the map tube and the two newcomer requests;
  - `newcomers.ts`: when each newcomer is due;
  - `beats/newcomers.ts`: the night before, ending 17, the dawn they are found, and the greeting;
  - `beats/maptube.ts`: Ivo hurt, and his map tube;
  - `beats/count.ts`: the dusk count;
  - `scenes/opening.ts`: the scene `found`.
- **Pure, in `src/people`:**
  - `wrecks.ts` replaces `cage.ts`;
  - `lives.ts`: `arrived()`, so a newcomer is absent until their `came.<id>` flag;
  - `cast.ts` gains Hollis, and `lines/hollis.ts` holds his lines.
- **The run, in `src/game`:** a story cue `ending` fades to that ending's card and runs stage 1's `endingActions`. A non-death ending reloads without counting a catch.
- **Screens and pages:** the title, the menus, `index.html`, the manifest and the README carry the new name.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies. The literal scan uses Vite's own `parseAst` (`lang: 'ts'`).

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 5.1–5.3;
- 6.1 and 6.3 (Hollis);
- 7.1 and 9.5 (Ivo hurt, and his map tube);
- 9.1–9.3 (chapters 1–2, and pacing the newcomers);
- 10.1 (ending 17 is ordinary);
- 12 (the name);
- 15 (old saves).

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. It builds on stage 1 (`…-1-endings-spine.md`) and stage 2 (`…-2-mission-graph.md`). Start only once stage 2 has merged into the branch.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Subagents, as fast as possible, in three waves.** Parallel lanes work in their own worktrees branched from `feat/forgotten-names`, and merge back in the order given.
  1. **Task 1** alone. It lays the shared ground: ids, the graph, cue and use kinds, the `came` flag, `cellsOut`, and the beat files, registered as stubs.
  2. **Tasks 2–9** in parallel. Merge order: 2, 3, 4, 5, 6, 7, 8, 9.
  3. **Task 10** last: the rename, the scan, and the full gate.
- **Hot files, one owner each:**
  - `story/missions.ts`: Task 1;
  - `cast.ts`: Task 3;
  - `Game.ts` and `main.ts`: Task 6;
  - `journal.ts`: Task 9;
  - `menus.ts`: Task 10.
  - **No task edits `config.ts` or `styles.css`.** Stage 3's new numbers live beside their code.
- **Shared non-hot files, edited in distinct hunks:**
  - `tests/people/cast.test.ts`: Task 2 touches only the cage import and the cage test.
  - `tests/people/routine.test.ts`: Task 2, plus Task 3 only where Hollis's workshop bed breaks a hut check.
  - `tests/story/playthrough.test.ts`: Task 4 only its rescue part, and Task 7 only its opening part.
  - `tests/people/scripts.test.ts`: Task 3 and Task 8. Task 8 rebases on Task 3. On a conflict in the `SEEDED` table, keep both sides' other hunks, then run `node scripts/seeded-reference.mjs --write` again.
- **Between merges,** suites outside a task's own list may fail. For example, Tove stays absent until Task 5 sets `came.tove`. Each task runs only its own tests and `npm run typecheck`, and the "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 10's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check moves to the master plan's end-to-end test.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. `m.<id>` stays every mission's done flag, and an outcome's flag is `m.<id>.<outcome>`.
- **Ids the player never reads stay.** This keeps old saves and diffs small:
  - mission ids (`trailer`, `test`);
  - `Duty` `'runner'`;
  - `F.rules` (`rook.rules`);
  - `CAGE_FLAG` (`cage`);
  - `CONFIG.CAGE`;
  - the place `cage`;
  - `STORY_PROPS` `shaft` and `cage`;
  - `EXPORT_KIND` `'shiftwall-save'`;
  - every `shiftwall.*` storage key.
  - The save version stays 4. New story fields are read leniently.
- **The player reads English** (spec 12):
  - **No retired words** in anything the player reads: "runner", "cage", "three rules" or "Shiftwall" (Task 10's scan);
  - **No banned names:** nothing `tests/ip-names.test.ts` bans, so no "keeper(s)", "glade", "homestead" or capitalised "The Box".
- **Ivo never dies** (spec 7.1). No code path calls `killNpc(…, 'ivo', …)` except the debug key.
- **Hollis's secrets stay secret** (spec 6.3). He never says gun, child, partner or maker.
- **Every new screen works by tap or click.** There are no new keys.
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **An old save lands right.**
   - A dead Ivo after `rescue.lost` or `rescue.left` comes back alive and `ivo.hurt`.
   - `m.forecast` after a hurt rescue becomes `m.maptube`.
   - The newcomers already due are in the base.
   - Nothing is refused.
   - Test: Task 4's `tests/story/oldSaves.test.ts`, and Task 5's catch-up test.
2. **The graph is sound on both rescue outcomes.**
   - `maptube` opens only on `hurt`, the morning after.
   - A `flag:` need opens only once its flag is set.
   - Both walks reach `end`.
   - Test: Task 1.
3. **The newcomers come by progress or by day, whichever is first.**
   - Both are in before the council opens.
   - The dusk count is you plus everyone who has come: 18, then 19, then 20.
   - Test: Task 5 (`dueDay`, and the walk), Task 7 (`duskCount`), and Task 3 (`CAST.length` 19).
4. **Ending 17 is ordinary and costs no catch.**
   - It fires once, at the newcomer, out of the base.
   - Its card's caption shows, and the book records 17.
   - The run reloads from the dawn before, with `caught` unchanged.
   - Test: Task 5 (the cue) and Task 6 (the fade, the book, the reload and `countsCatch`).
5. **The player never reads "runner", "cage", "three rules" or "Shiftwall", and no line says Ivo died.**
   - Test: Task 10's literal scan, and Task 8's `tests/people/ivoHurt.test.ts`.

## Decisions (where the spec leaves a choice; Claude's calls)

**Missions and the graph**
1. **Mission ids stay, for old saves.** `trailer` is titled "Found", `arrival` "Settle in" (about the dusk count), and `test` "The wayfinder trial".
2. **`forecast` leaves the graph.**
   - On `home`, Ivo's forecast comes at once, as today.
   - On `hurt`, it comes through the new main mission `maptube` (★★★, chapter 2).
3. **A need kind `flag:<name>` opens the two newcomer requests** on `came.tove` and `came.arlo`. They are `meettove` and `meetarlo`, both "The newcomer", ★, request, reward Trust. Their finders are Cass and Oren.
4. **Graph order:** the sixteen main missions, then the two requests, then the four hidden ones.
5. **"Today's run" (9.2 #7) is not a graph mission.** Stage 2's board already says the day's zone on a run day.

**The new world**
6. **Found replaces both `trailer` and `arrival` as one scene, `found`.**
   - Cass (it is her gate) and Mara find you in the corridor outside the south gate.
   - It cuts to the yard, where everyone watches and Rook walks over.
7. **The yard's hatch stays as the stores' landing.** The graphics session re-dresses it. The `shaft` and `cage` props go unused, so render code is untouched.
8. **Wrecks bring the stores.** On every seventh day, at the old rise time, the stores come in:
   - Rook and Ewan carry them;
   - the crates stand by the hatch until dusk;
   - there is no lift, no lift sound, and no arrival.
9. **When a newcomer is due:** `min(arrivesOn, day the "after" mission was done + 1)`.
   - Tove comes after `rescue`, and Arlo after `kill`. Stage 6's root wall replaces `kill`.
   - `came.<id>` is set at the dawn of that day.
   - A catch-up sets it on any step for older saves and chapter starts.
10. **The night before, the newcomer lies out in the maze.**
    - They lie 8–16 cells' walk outside their gate, and cry every 9 s.
    - A player outside the base who reaches them within 2.5 m first gets ending 17, once a night.
11. **Ending 17 is ordinary,** so it reloads from the dawn before (10.1). Only ending 10 counts as a catch (`countsCatch`).
12. **Ivo never dies.**
    - Leave and dawnLost set `ivo.hurt` (the day of his night out) instead of `dead.ivo`.
    - `rescue.lost` and `rescue.left` stay, as how it went.
    - He lies at Juno's the day he is found.
13. **His map tube lies where he fell.** That is his cell, or his cache if you moved him there, or the cache in `ownWay`.
    - Pell takes it from you and reads it overnight.
    - Her forecast is due the morning after `m.maptube`. Her trust gate goes, so there is no trust jump.
14. **The dusk count.**
    - It runs from day 2, 30 s into dusk, heard within 12 m of the fire.
    - Rook says the number, then each missing name once.
    - The number is you plus everyone who has come, is alive and is home.
15. **Rook's rules node becomes the dusk count.** The flag `rook.rules` keeps its name. Why nobody goes out is left to Mara's first night.

**Hollis and the base**
16. **Hollis is the 19th cast row:**
    - body `OldClassy_Male` (his hair tells him from Rook);
    - duty `hand`, labelled "Mender", at the workshop (slot 3);
    - he sleeps at the workshop, because all six huts are full;
    - trust 10, and no special.
17. **Places for twenty.** The fire gets 20 seats, and the cookhouse a fourth row at 7.5 m, which keeps slots 0–17 where they are. Re-bake with `npm run bake:people`.

**The rename and the scan**
18. **The rename covers what the player reads:** the title, the menus, the graphics crash note, `index.html`, the manifest and the README. `package.json` and `wrangler.jsonc` stay, because deploying is the owner's.
19. **The scan reads real literals.** Vite's `parseAst` reads real string literals, not regex guesses.
    - A literal is player text when it has a space or starts with a capital.
    - The scan skips `console.*` arguments and `src/dev`.

## Tasks

### Task 1: The foundation: ids, the chapters 1–2 graph, flag needs and the shared hooks

**Files:**
- **Modify:**
  - `src/story/ids.ts`: `MISSION_IDS`, `Need`, `F.hurt`, and `STORY_PROPS` + `'tube'`.
  - `src/story/beat.ts`: `StoryUseKind` + `'tubeTake' | 'tubeGive'`, and `StoryCue` + `ending`.
  - `src/story/missions.ts` (hot): `flag:` needs, and the table.
  - `src/people/lives.ts`: `cameFlag` and `arrived`.
  - `src/people/state.ts`: the flag cap keeps `came.*` first.
  - `src/story/sites.ts`: `cellsOut`.
  - `src/story/beats/index.ts`: registers the three stubs, after `rescue`.
  - `src/story/beats/rescue.ts`: deletes the beat `forecast`.
  - `src/game/chapterStart.ts`: the chapter saves.
- **Create** (as stubs): `src/story/beats/maptube.ts`, `src/story/beats/newcomers.ts` and `src/story/beats/count.ts`.
- **Test:**
  - Rewrite `tests/story/missions.test.ts`, `tests/story/ids.test.ts`, `tests/people/lives.test.ts`, `tests/people/state.test.ts`, `tests/story/sites.test.ts` and `tests/game/chapterStart.test.ts`.
  - Sweep the `'forecast'` mission out of:
    - `tests/story/missionBoard.test.ts`, `tests/story/state.test.ts` (`pin: 'rescue'`) and `tests/core/save.test.ts`;
    - `tests/game/guide.test.ts` and `tests/ui/missionsTab.test.ts`;
    - `tests/people/scripts.test.ts`, `tests/people/linesRookMaraPell.test.ts` and `tests/people/linesFenKitToveArlo.test.ts`, where `doneTo('forecast', d)` becomes `doneTo('rescue', d)` and `mission('forecast')` entries go;
    - `tests/story/playthrough.test.ts` and `tests/story/rescue.test.ts`.

**Interfaces:**
- **`ids.ts`:**
  - `MISSION_IDS` is:
    - the main sixteen: `'trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'maptube', 'whisper', 'ready', 'kill', 'code', 'exit', 'council', 'final', 'end'`;
    - then `'meettove', 'meetarlo'`;
    - then `'allnight', 'unseen', 'quickfeet', 'earlyout'`.
  - `type Need = MissionId | \`${MissionId}:${string}\` | \`ending:${EndingNo}\` | \`flag:${string}\``.
  - `F.hurt = 'ivo.hurt'`.
  - `STORY_PROPS` gains `'tube'`.
- **`beat.ts`:**
  - `StoryUseKind` gains `'tubeTake' | 'tubeGive'`.
  - `StoryCue` gains `{ kind: 'ending'; n: EndingNo }`. Task 6 carries it out, and nothing does before then.
- **`missions.ts`:**
  - `needFlag('flag:x')` is `'x'`.
  - `needMet` reads it as a flag.
  - `needDay` counts its day.
- **`lives.ts`:**
  - `cameFlag(id: NpcId): string`, which gives `` `came.${id}` ``.
  - `arrived(s: PeopleSave, id: NpcId, day: number): boolean`. It is true without `arrivesOn`, else only when `came.<id>` is set and ≤ `day`.
- **`sites.ts`:**
  - `cellsOut(world: World, walls: Walls, gate: Dir, steps: readonly [number, number], seed: number, ...keys: (string | number)[]): number | null`.
  - It picks, by `rngFor(seed, 'cellsOut', gate, ...keys)`, from the cells whose BFS steps from the gate's outside cell lie in `steps`, are not in the yard, and are not barred by the sealed zone. It gives null when there are none.
- **Stubs:** `maptubeBeat()`, `newcomersBeat()` and `countBeat()`, each a `Beat` with the id `maptube`, `newcomers` or `count` and an empty `step`. `makeBeats()` registers them after the rescue's beats, in that order.

- [ ] **Step 1: Write the tests:**
  - **The table:**
    - `MISSIONS.map((m) => m.id)` equals `MISSION_IDS`;
    - `slice(0, 16)` are all `main`, `slice(16, 18)` are `request`, and the last four are `hidden`;
    - the scenes are `['trailer', 'night1']`.
  - **New and changed rows** (chapter, stars, opens, where, when):
    - `maptube` is `[2, 3, 'morning', ['zone', 'Where Ivo fell'], 'By day']`, needs `['rescue:hurt']`;
    - `meettove` is `[2, 1, 'now', ['base', 'The south gate'], null]`, needs `['flag:came.tove']`, who `cass`, reward `'Trust'`;
    - `meetarlo` is `[3, 1, 'now', ['base', 'The west gate'], null]`, needs `['flag:came.arlo']`, who `oren`, reward `'Trust'`;
    - the `forecast` row is gone.
  - **Titles and objectives, exactly:**

| id | title | objective |
|---|---|---|
| trailer | Found | Wake in the maze, and let the base find you. |
| arrival | Settle in | Talk to Rook and hear about the dusk count. |
| test | The wayfinder trial | Finish Mara's sprint along the wall. |
| rescue | Late from the maze | Wayfinders don't all come back. On a day you run, stay out late in your zone, and look. |
| maptube | Ivo's map tube | Go back by day to where Ivo fell, bring his map tube home, and give it to Pell. |
| meettove | The newcomer | Cass found someone at the south gate. Go and meet them. |
| meetarlo | The newcomer | Oren found someone at the west gate. Go and meet them. |

  - **Flag needs:**
    - `needMet('flag:came.tove', { 'came.tove': 12 }, {})` is true, and with `{}` false;
    - on flags done to `firstrun`, `missionStatus('meettove', flags, 30)` is `'locked'`, and with `came.tove: 12` it is `'open'` on day 12.
  - **Both rescue walks** (Review Focus 2; extend stage 2's walk):
    - with the rescue done `home` on day 9, `maptube` is `'locked'` on days 10 and 40;
    - with `hurt` on day 9, it is `'locked'` on 9 and `'open'` on 10;
    - no mission is ever open with an unmet need, and both walks reach `end`;
    - the soundness check skips `flag:` and `ending:` needs.
  - **`lives`:**
    - `cameFlag('tove')` is `'came.tove'`;
    - `arrived(newPeople(), 'rook', 1)` is true, and `arrived(p, 'tove', 30)` is false;
    - with `came.tove: 12`, day 11 gives false and day 12 gives true.
  - **`readPeople`:** a block of `MAX_FLAGS + 5` junk flags plus `came.tove` keeps `came.tove`.
  - **`cellsOut`:**
    - for seeds 1..5, `cellsOut(world, walls, 'S', [8, 16], seed, 'tove', 10)` gives a cell whose `bfsDistances` step from the south gate's outside cell lies in [8, 16], with `!isYard`;
    - the same arguments give the same cell;
    - `[500, 600]` gives null.
  - **`chapterSave`:**
    - `(3, 7)`: no `m.forecast`; `came.tove`, `met.tove` and `m.meettove` are 18; `openMissions(flags, 20)` is `['whisper']`;
    - `(4, 7)`: also `came.arlo`, `met.arlo` and `m.meetarlo` at 34, and `openMissions(flags, 40)` is `['council']`;
    - `(2, 7)`: has no `came.*`.
  - **`makeBeats().map((b) => b.id)`** has no `'forecast'`, and holds `'maptube'`, `'newcomers'` and `'count'` in that order after the rescue's beats.
- [ ] **Step 2: Implement.**
  - Keep every row not named above as stage 2 left it.
  - In `rescue.ts`, delete only the beat with id `forecast`. Its grant on `home` (`grantForecast(c.runner, 'rescue')`) stays.
- [ ] **Step 3: Run** `npx vitest run tests/story tests/people/lives.test.ts tests/people/state.test.ts tests/people/scripts.test.ts tests/people/linesRookMaraPell.test.ts tests/people/linesFenKitToveArlo.test.ts tests/game/chapterStart.test.ts tests/game/guide.test.ts tests/ui/missionsTab.test.ts tests/core/save.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): chapters 1–2 as graph data: the map tube, the newcomer requests and flag needs".

### Task 2: A base without the cage: wrecks bring the stores, and newcomers are present once they have come

**Files:**
- **Remove:** `src/people/cage.ts` (`git rm`).
- **Create:** `src/people/wrecks.ts`.
- **Modify:**
  - `src/people/routine.ts`, `src/people/sim.ts` and `src/people/lives.ts` (`absentAt`);
  - `src/game/baseLife.ts`;
  - `src/ui/peopleTab.ts` and `src/story/ending.ts`.
- **Test:**
  - create `tests/people/wrecks.test.ts`;
  - modify `tests/people/cast.test.ts` (only the cage import and the cage test), `tests/people/routine.test.ts`, `tests/game/baseLife.test.ts`, `tests/game/people.test.ts`, `tests/core/save.test.ts` (only the `presentAt` lines), `tests/people/lives.test.ts`, `tests/ui/peopleTab.test.ts`, `tests/story/ending.test.ts` and `tests/people/meals.test.ts`.

**Interfaces:**
- **`wrecks.ts`:**
  - `WRECK_AT = CONFIG.CAGE.riseAt`;
  - `wreckDay(day: number): boolean` is true for an integer ≥ 1 that is a multiple of `CONFIG.CAGE.every`;
  - `wreckDays(from: TimePoint, to: TimePoint): number[]` gives the days whose `WRECK_AT` lies in (from, to], as `cageRises` did;
  - `wreckArrive(st: PeopleState, day: number): boolean` adds `CONFIG.CAGE.supplies`, capped, once a day, kept by `CAGE_FLAG`.
  - `cageEvent`, `arriveAt` and `CageEvent` go.
- **`baseLife.ts`:**
  - `WRECK_TOAST = 'A wreck came down in the maze overnight. Rook and Ewan brought in seeds, cloth and herbs.'`;
  - `storesAt(tp: TimePoint): boolean` replaces `cageAt`: a wreck day, from `WRECK_AT` until dusk;
  - draw calls `this.cage.pose(null, storesAt(tp))`;
  - `BaseLifeHost.audio` drops `'cageLift'`.
- **`routine.ts`:**
  - `presentAt` and `IN_CAGE` go;
  - `stopsFor`, the drafts and `poseAt` read no `arrivesOn`;
  - `hurtToday` never picks anyone with `arrivesOn`;
  - `CAGE_HANDS` becomes `WRECK_HANDS` (Rook 1, Ewan 2), working on `wreckDay`.
- **`sim.ts`:** a person is stepped and drawn when `!this.absent(id, day, cs)`.
- **`lives.ts`:** `absentAt` returns true first when `!arrived(s, id, day)`.
- **`peopleTab.ts` and `ending.ts`:** they read `arrived(s, id, day)` in place of `arrivesOn`.

- [ ] **Step 1: Write the tests:**
  - **`wreckDay`:** 7 and 14 are true; 0, 1, 6, 8, -7 and 7.5 are false.
  - **`wreckDays`:**
    - `{6, night, 0}` to `{8, day, 100}` gives `[7]`;
    - the same point gives `[]`, and backwards gives `[]`.
  - **`wreckArrive`:**
    - `wreckArrive(st, 7)` is true, adds 6 seeds, 2 cloth and 1 herb, and sets `cage` to 7;
    - again on day 7 it is false, and on day 8 it is false.
  - **`storesAt`:**
    - day 7: false at day phase t 59, true at t 60, false in dusk;
    - day 8: false.
  - **`BaseLife`** stepped across day 7's `WRECK_AT`:
    - notifies `WRECK_TOAST` exactly once;
    - never calls `cageLift`;
    - draws `cage.pose(null, true)`.
  - **`absentAt`:**
    - `absentAt(p, 'tove', 18, 0)` is true with no `came.tove`;
    - with `came.tove: 12`, `(p, 'tove', 12, 0)` is false and `(p, 'tove', 11, 700)` is true;
    - `(p, 'rook', 3, 0)` is false.
  - **The routine:**
    - `stopsFor(npcDef('tove'), 5, 1)` is not empty;
    - Tove's pose on day 3 never has activity `'cage'`;
    - `hurtToday` never gives `tove` or `arlo` for seeds 1..3 over days 1..60.
  - **The People tab:** Tove, met with `came.tove: 12`, shows on day 12 and not without `came.tove`.
  - **The roll call's `stayed`** holds `tove` only when `came.tove` ≤ day.
- [ ] **Step 2: Implement.** Keep the supply-day hands' stops at the place `cage` (the crates).
- [ ] **Step 3: Run** `npx vitest run tests/people tests/game/baseLife.test.ts tests/game/people.test.ts tests/core/save.test.ts tests/ui/peopleTab.test.ts tests/story/ending.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(base): no cage: wrecks bring the stores every seventh day, and newcomers are present once they have come".

### Task 3: Hollis, the 20th person

**Files:**
- **Modify:**
  - `src/people/cast.ts` (hot): `NpcId` gains `'hollis'`, his row comes last, and the labels change;
  - `src/people/state.ts`: `SPECIALS.hollis`;
  - `src/people/lines/index.ts`;
  - `src/people/places.ts`: `FIRE_SEATS` 20, and `ARC_RADII` `[3, 4.5, 6, 7.5]`.
- **Create:** `src/people/lines/hollis.ts` (`HOLLIS: Script`).
- **Regenerate:** `src/people/baked/spots.json` and `walkGraph.json` (`npm run bake:people`).
- **Test:**
  - create `tests/people/linesHollis.test.ts`;
  - modify `tests/people/cast.test.ts` (not the cage hunk), `tests/people/scripts.test.ts` (the length checks and the `SEEDED` row, by script), `tests/people/places.test.ts`, `tests/people/state.test.ts`, `tests/people/meals.test.ts`, `tests/render/people.test.ts` and `tests/render/figure/bodyMaterial.test.ts`;
  - modify `tests/people/routine.test.ts` only where his workshop bed breaks a hut check.

**Interfaces:**
- **His row:** `{ name: 'Hollis', body: 'OldClassy_Male', duty: 'hand', dutyLabel: 'Mender', work: 'workshop', workSlot: 3, hut: 'workshop', trustStart: 10 }`, so `hutSlot` is 0.
- **`dutyLabel`s:** Mara's is `'Lead wayfinder'`, and Ivo's, Cass's and Oren's are `'Wayfinder'`.
- `SPECIALS.hollis = null` and `SCRIPTS.hollis = HOLLIS`.

- [ ] **Step 1: Write the tests:**
  - **The cast:**
    - `CAST.length` is 19, and its last id is `'hollis'`;
    - 10 bodies are `_Male` and 9 `_Female`;
    - `CAST.length + 1` is 20 (Review Focus 3: the count at the exit).
  - **`npcDef('hollis')`** has exactly the fields above, with `hutSlot` 0 and no `arrivesOn`, `gate` or `whisperer`.
  - **The labels:** Mara's is `'Lead wayfinder'`, and Ivo's, Cass's and Oren's are `'Wayfinder'`.
  - **Beds:** each `hut1`–`hut6` holds exactly three people, and only Hollis sleeps outside a hut.
  - **Places:**
    - `PLACE_SLOTS.campfire` is 20, and `PLACE_SLOTS.cookhouse` 24;
    - cookhouse slot i stands `[3, 4.5, 6, 7.5][Math.floor(i / 6)]` m (±0.01) from the door step, so 0–17 are unmoved;
    - no new spot is inside a solid (the places test's own check).
  - **No two people on one body look alike** (the render test), Hollis and Rook included.
  - **Hollis's script** passes `checkScript` and stage 2's common-set test. His intro is exactly:
    - lines:
      - "Mind the bench. Everything on it is broken, and all of it is mine to mend."
      - "Hollis. I've been here longer than anyone. Longer than I can count, if I'm honest."
      - "If it creaks, leaks or won't shut, bring it to me."
    - replies:
      - "How long have you been here?" (to `long`)
      - "What are you mending?" (to `mending`)
      - "I'll leave you to it." (to `end`)
  - **What he never says:** none of his node lines, replies or everyday lines matches `/\b(guns?|rifle|bullets?|child|daughter|son|baby|wife|husband|partner|maker)\b/i`.
- [ ] **Step 2: Implement.**
  - Write `hollis.ts` in Fen's shape: a `lateIntro` (via `metLate`), the evening, four trust openers, a story step 1 and everyday lines in every day band.
  - His voice is quiet and practical. He mends old things salvaged from the wrecks, and he forgets. Use no retired words.
  - Then run `npm run bake:people` and `node scripts/seeded-reference.mjs --write` (a few minutes).
- [ ] **Step 3: Run** `npx vitest run tests/people tests/render/people.test.ts tests/render/figure/bodyMaterial.test.ts tests/bake.test.ts tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(people): Hollis, the mender, makes twenty; wayfinder labels; places for twenty".

### Task 4: Ivo comes home hurt, his map tube, and old saves

**Files:**
- **Modify:**
  - `src/story/beats/rescue.ts`;
  - `src/story/beats/maptube.ts` (fill in the stub);
  - `src/story/state.ts`: `StorySave.tube`, and `migrateOutcomes`;
  - `src/people/runner.ts`: `pellForecastDue`;
  - `src/story/scenes/act2.ts`: dawnLost, and cacheSettle's line;
  - `src/render/storyProps.ts`: the tube.
- **Test:**
  - create `tests/story/maptube.test.ts` and `tests/story/oldSaves.test.ts`;
  - modify `tests/story/rescue.test.ts`, `tests/story/state.test.ts`, `tests/story/scenesAct2.test.ts`, `tests/people/runner.test.ts`, `tests/people/runnerLife.test.ts`, `tests/render/storyProps.test.ts`, `tests/story/harness.ts` (only if needed) and `tests/story/playthrough.test.ts` (only its rescue part).

**Interfaces:**
- **`StorySave.tube: { cell: number; carried: boolean } | null`:**
  - `newStory()` gives null;
  - `readStory` keeps an integer cell in `[0, CELL_COUNT)` with a boolean `carried`, else null;
  - `copyStory` copies it.
- **`migrateOutcomes(people)` gains two steps,** after stage 2's outcome step:
  - `dead.ivo` together with `rescue.lost` or `rescue.left` is removed, and `ivo.hurt` is set to its day;
  - `m.forecast` gives `m.maptube` on its day when `m.rescue.hurt` is set. `m.forecast` is then removed in every case.
- **`rescue.ts`:**
  - **`leave`:** no `killNpc`; `F.hurt` is the day; `c.story.tube = { cell: r.ivo, carried: false }`.
  - **`dawnLost`:**
    - no `killNpc`;
    - `F.hurt` is the day of his night out, the cycle the dawn ends;
    - the tube lies at `r.cache` when `ivo.help` is set, else `r.ivo`;
    - the scene's site is unchanged.
  - **`ownWay`:**
    - the tube lies at `r.cache`, with no `F.hurt`;
    - the toast is `OWN_WAY = 'Ivo made his own way back at first light, without his map tube.'`.
  - The trust and the outcomes are as today.
- **`maptube.ts`:**
  - `TUBE_REACH = 1.6`, `GIVE_REACH = 2.2` and `TUBE_STEPS = [10, 14] as const`;
  - `IVO_FOUND = "At dawn the wayfinders found Ivo at his gate, badly hurt. Juno has him at the healer's."`;
  - `TUBE_TAKEN = "You have Ivo's map tube. Take it to Pell at the Chart House."`;
  - `PELL_TUBE = "Ivo's marks. Leave it with me tonight, and come to the Chart House in the morning. We'll read it together."`.
- **`maptubeBeat()` does:**
  - **The toast:** `IVO_FOUND`, on the dawn input whose cycle equals `flags['ivo.hurt']`.
  - **The healer's:** on day `ivo.hurt + 1`, it stages `ivo` with a hold at `placeSpot('healer', 2)`, motion `'lie'`.
  - **A fallback tube:** while `maptube` is open and `tube` is null, `tube = { cell: cellsOut(world, walls, 'E', TUBE_STEPS, seed, 'tube'), carried: false }`.
  - **Uses** (priority = `CACHE_PRIORITY`):
    - `tubeTake` (prompt "Pick up Ivo's map tube", verb "Pick up") at the tube's cell centre, while it is open and not carried;
    - `tubeGive` (prompt "Give Pell Ivo's map tube", verb "Give") at Pell's pose, while carried.
  - **Inputs:**
    - `tubeTake` sets `carried` and toasts `TUBE_TAKEN`;
    - `tubeGive` completes `maptube`, clears `tube` and says `PELL_TUBE` as `pell`.
  - **`props`:** `{ id: 'tube', state: 'lying' }` at the cell centre while not carried.
  - **`hud`:** the tube's place, labelled "Ivo's map tube", then Pell (`personTarget`) while carried.
- **`people/runner.ts`:**
  - `MAPTUBE_DONE = 'm.maptube'`;
  - `pellForecastDue(r, people, day)` is `hasMap(r) && r.forecast < CONFIG.MAP.forecast.pell && people.story.flags[MAPTUBE_DONE] < day`;
  - the trust gate and `RESCUE_ENDED_WITHOUT_HIM` go.
- **`storyProps.ts`:** `Kind` gains `'tube'`, with `LOOKS.tube = { lying: { parts: tubeParts } }`. That is a leather cylinder 0.6 m long and 0.07 m in radius, lying on its side, with a strap.

- [ ] **Step 1: Write the tests:**
  - **Leave:**
    - `isAlive(people, 'ivo')` is true, and `dead.ivo` is unset;
    - `ivo.hurt`, `rescue.left` and `m.rescue.hurt` are the day;
    - `story.tube` is `{ cell: r.ivo, carried: false }`.
  - **dawnLost:**
    - after `ivo.help` the tube is at `r.cache`, and without it at `r.ivo`;
    - Ivo is alive, and `ivo.hurt` is his night's day.
  - **The scene `dawnLost`'s lines** are exactly `[['you', "He isn't here."], ['you', "His map tube. He'd never leave that."], ['you', 'Let him have made it to a gate.']]`, and it holds a cue `{ kind: 'prop', id: 'tube', state: 'lying' }`.
  - **cacheSettle's line** is "Old wayfinders' hole. One bed, no window, and a door heavier than I am."
  - **ownWay:** the tube is at `r.cache`, there is no `ivo.hurt`, and the toast is exactly `OWN_WAY`.
  - **After a hurt night:**
    - the next dawn toasts `IVO_FOUND` once;
    - on `hurt + 1`, `stage` holds `ivo` lying at `placeSpot('healer', 2)`;
    - on `hurt + 2` it holds no one.
  - **The map tube:**
    - before `maptube` opens there is no `tubeTake`;
    - once open, a player within 1.6 m gets `tubeTake`;
    - taking it toasts `TUBE_TAKEN`, and the prop goes;
    - at Pell within 2.2 m, `tubeGive` sets `m.maptube`, clears `tube` and says `PELL_TUBE`;
    - Pell's trust is unchanged;
    - `pellForecastDue` is false that day and true the next.
  - **`home`:** there is never a tube, and `maptube` never opens.
  - **The fallback:** a hurt save with `tube` null and `maptube` open gets, after one step, the cell `cellsOut(…, 'E', [10, 14], seed, 'tube')`.
  - **Old saves** (Review Focus 1). Store v4 save strings shaped as stage 2 Task 3's test does, then call `loadSlot(kv, 3)`:
    - **(a)** Cycle 19, with flags `m.trailer`–`m.firstrun` and with `m.rescue`, `rescue`, `rescue.lost` and `dead.ivo` all on 16, and `m.forecast` on 18:
      - `dead.ivo` is unset, `ivo.hurt` is 16, and Ivo is alive;
      - `m.rescue.hurt` is 16, `m.maptube` is 18, and `m.forecast` is unset;
      - `openMissions(flags, 20)` is `['whisper']`.
    - **(b)** The same at cycle 16, with `rescue.left` and no `m.forecast`: `openMissions(flags, 17)` is `['maptube', 'whisper']`.
    - **(c)** `rescue.home` and `m.forecast` on 16:
      - `m.forecast` is unset, and there is no `m.maptube`;
      - `openMissions(flags, 17)` is `['whisper']`.
    - **(d)** `readStory`:
      - `{ tube: { cell: 5, carried: true } }` keeps it;
      - `{ tube: { cell: -1 } }` and a missing `tube` give null.
  - **`MAPTUBE_DONE`** equals `mission('maptube')`.
  - **`StoryPropsView.apply`** of one lying tube shows one mesh.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story tests/people/runner.test.ts tests/people/runnerLife.test.ts tests/render/storyProps.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): Ivo comes home hurt, never dead; his map tube is a mission; old saves follow".

### Task 5: The newcomers, and ending 17

**Files:**
- **Create:** `src/story/newcomers.ts`.
- **Modify:** `src/story/beats/newcomers.ts` (fill in the stub).
- **Test:** create `tests/story/newcomers.test.ts`.

**Interfaces:**
- **In `newcomers.ts`:**
  ```ts
  export interface Newcomer { id: NpcId; after: MissionId; finder: NpcId; gate: Dir; mission: MissionId }
  export const NEWCOMERS: readonly Newcomer[] = [
    { id: 'tove', after: 'rescue', finder: 'cass', gate: 'S', mission: 'meettove' },
    { id: 'arlo', after: 'kill', finder: 'oren', gate: 'W', mission: 'meetarlo' },
  ];
  export const NEWCOMER_STEPS = [8, 16] as const;
  export const NEWCOMER_REACH = 2.5;
  export const CRY_EVERY = 9;
  /** Seconds into their first day that the finder and the newcomer wait inside the gate. */
  export const GREET_UNTIL = 220;
  export function dueDay(n: Newcomer, flags: Flags): number; // min(arrivesOn, flags[m.<after>] + 1)
  export function foundToast(n: Newcomer): string;           // uses GATE_NAMES
  export function newcomerOut(n: Newcomer, flags: Flags, tp: TimePoint): boolean; // no came flag, day = due - 1, dusk or night
  ```
- **`newcomersBeat()`** does:
  - **At a dawn input of cycle c:** a newcomer with no `came.<id>` and `dueDay ≤ c + 1` gets `came.<id> = min(due, c + 1)` and `foundToast`.
  - **On any other step:** with `due ≤ tp.day`, it sets `came.<id> = due` silently. This is the catch-up for old saves and chapter starts.
  - **While `newcomerOut`:**
    - it stages the newcomer with a hold, motion `'lie'`, at the centre of `cellsOut(world, walls, gate, NEWCOMER_STEPS, seed, id, tp.day)`, picked once per night and kept in the beat;
    - it sounds `cry` there every `CRY_EVERY` s of `dt`;
    - with the player out of the base and within `NEWCOMER_REACH`, it cues `{ kind: 'ending', n: 17 }` once that night.
  - **On their first day, before `GREET_UNTIL`, until `met.<id>`:**
    - it holds the newcomer at `insideGate(line, 3)` and the finder 1.2 m to their side, both `'idle'`;
    - the HUD targets the newcomer.
  - **Once `came` and `met.<id>` are set,** it completes `n.mission`.

- [ ] **Step 1: Write the tests:**
  - **`dueDay`:**
    - Tove: `{}` gives 18, `{ m.rescue: 9 }` gives 10, and `{ m.rescue: 30 }` gives 18;
    - Arlo: `{}` gives 34, `{ m.kill: 25 }` gives 26, and `{ m.kill: 40 }` gives 34.
  - **`foundToast`:**
    - Tove's is "Cass found someone at the south gate at dawn. Go and meet them.";
    - Arlo's is "Oren found someone at the west gate at dawn. Go and meet them."
  - **`newcomerOut`** (due 10):
    - day 9 dusk and day 9 night are true;
    - day 9 day phase, and day 10, are false;
    - with `came.tove` set, it is false.
  - **The dawn:**
    - a dawn input of cycle 9 with `m.rescue: 9` sets `came.tove` 10 and toasts `foundToast(tove)` once;
    - the next dawn does not toast again.
  - **The catch-up** (Review Focus 1): a step on day 25 with no `m.rescue` and no `came.tove` sets `came.tove` 18 and toasts nothing.
  - **The greeting:**
    - on day 10 at day-phase t 100, `stage` holds `tove` at `insideGate(S, 3)` and `cass` 1.2 m to her side;
    - with `met.tove` set, or at t 220, it holds neither;
    - after `met.tove`, `m.meettove` is set.
  - **The night before:**
    - `stage` holds `tove` with motion `'lie'` at that cell's centre;
    - 20 s of steps give 2 `cry` sounds there.
  - **Ending 17** (Review Focus 4):
    - a player out of the base within 2.5 m gets exactly one `{ kind: 'ending', n: 17 }` over three steps that night;
    - with `inBase` at the same spot, none;
    - in the day phase, none;
    - after `came`, none.
  - **The walk** (Review Focus 3):
    - on stage 2's fast walk, with the rescue on day 9 and the kill on day 22, `dueDay(arlo)` is 23. That is before the morning the council opens.
    - on a slow walk, with the rescue on 25 and the kill on 40, they are 18 and 34.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/newcomers.test.ts tests/story/beats.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the newcomers come by progress or by day, found at a gate at dawn; reaching one first is ending 17".

### Task 6: A story-triggered ending path

**Files:**
- **Modify:**
  - `src/game/runFlow.ts` and `src/game/storyHost.ts`;
  - `src/game/Game.ts` (hot) and `src/main.ts` (hot);
  - `src/core/save.ts`: `deathSave`.
- **Test:**
  - modify `tests/game/runFlow.test.ts`, `tests/game/game.test.ts` and `tests/game/story.test.ts`;
  - create `tests/core/deathCount.test.ts`.

**Interfaces:**
- **`runFlow.ts`:**
  - `FlowEvent` gains `{ kind: 'story'; n: EndingNo }`, and `runFlow` gives `endingActions(e.n, false)` for it;
  - `countsCatch(ending: ReachedEnding | null): boolean` is `ending === null || ending.n === 10`.
- **`save.ts`:** `deathSave(kv: KV | null, slot: number, last: SaveData, strokes: Stroke[], counted = true)`, where `caught` is `last.caught + (counted ? 1 : 0)`.
- **`storyHost.ts`:**
  - `StoryParts.reachEnding(n: EndingNo): void`;
  - `runCue` case `'ending'` calls `p.reachEnding(cue.n)`.
- **`Game.reachEnding(n)`:**
  - does nothing while the blackout is active;
  - otherwise it ends the talk, closes the overlays, and calls `blackout.start(CAUGHT_FADE_OUT, () => this.flow({ kind: 'story', n }), endingTitle(n))`.
- **`main.ts`'s `onDeath`:** `deathSave(kv, runSlot, last, marks, countsCatch(ending))`.

- [ ] **Step 1: Write the tests:**
  - **`runFlow`:** `runFlow({ kind: 'story', n: 17 }, s)` equals `[{ kind: 'ending', n: 17 }, { kind: 'reload' }]`.
  - **`countsCatch`:** null gives true, `{ n: 10, first: true }` true, and `{ n: 17, first: true }` false.
  - **`deathSave`:**
    - by default, `.save.caught` is `last.caught + 1`;
    - with `counted` false, it is `last.caught`;
    - both are stored.
  - **`runCue`:** `runCue(parts, { kind: 'ending', n: 17 })` calls `reachEnding(17)` once.
  - **The game** (Review Focus 4):
    - `reachEnding(17)` starts the blackout with the caption `'Ending 17 · The Newcomer'`;
    - a second call during the fade does nothing;
    - `blackout.finish()` calls `onEnding(17, day)` once and `onDeath(latest, marks, { n: 17, first: true })`;
    - `run.caught` is unchanged.
  - **The caption:** `reloadCaption(deathReload(true, [], false, { n: 17, first: true }))` is `'Ending 17 · The Newcomer'`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/game/runFlow.test.ts tests/game/game.test.ts tests/game/story.test.ts tests/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(endings): the story can trigger an ending; an ordinary one that is no death counts no catch".

### Task 7: Found, the dusk count, and Rook's tour line

**Files:**
- **Modify:**
  - `src/story/ids.ts`: `SCENE_IDS` gets `'found'` in place of `'trailer'` and `'arrival'`;
  - `src/story/scenes/opening.ts`: the scene `found`;
  - `src/story/beats/opening.ts`;
  - `src/story/scene.ts`: `lengthLimit` drops the trailer branch;
  - `src/story/tour.ts`: the Chart House line;
  - `src/story/beats/count.ts`: fill in the stub;
  - `src/dev/shots.ts`: scene ids only.
- **Test:**
  - create `tests/story/count.test.ts`;
  - modify `tests/story/opening.test.ts`, `tests/story/ids.test.ts`, `tests/story/scene.test.ts` and `tests/story/playthrough.test.ts` (only its opening part).

**Interfaces:**
- **The scene `found`:**
  - letterboxed, at most 26 s long, ending at `SPAWN` facing the watchers;
  - cast: Cass and Mara (corridor), and Kit and Rook (yard);
  - the yard crowd is the opening beat's `WATCHERS`;
  - its lines, in this order:

| who | text |
|---|---|
| you | Stone. Roots in the stone. |
| you | Where is this? How did I get here? |
| cass | Mara! Here, by the wall! |
| mara | Another one. Can you stand? Slowly. |
| mara | Don't look back at it. The gate's just there. |
| you | So many of them. All watching. |
| kit | Found in the maze, like the rest of us. |
| rook | Easy. You're all right. I'm Rook. |

  - **The corridor part** films from a low eye at `{ ref: { place: 'outS', slot: 0 }, fwd: 3 }`. A fade to black, and back, cuts to the yard.
  - It has no `shaft` or `cage` prop cue, and no `chains`, `hatch` or `cageLift` sound.
- **`openingBeat`:**
  - on day 1 it cues `{ kind: 'scene', id: 'found', site: { crowd: WATCHERS } }`;
  - on `sceneDone` `found`, skipped or watched, it completes `trailer` and cues the talk with `rook`;
  - `F.rules` completes `arrival`;
  - `WATCHERS` excludes `found`'s cast and every newcomer.
- **`count.ts`:**
  ```ts
  export const COUNT_AT = 30;      // s into dusk
  export const COUNT_REACH = 12;   // m from the campfire's centre
  export const COUNT_GAP = 2.5;    // s between Rook's lines
  export function countWord(n: number): string;  // 1..21, else RangeError
  export function duskCount(people: PeopleSave, day: number, cs: number): { n: number; missing: NpcId[] };
  export function countLines(n: number, missing: readonly NpcId[]): string[];
  export function countBeat(): Beat;
  ```
  - **`duskCount`:**
    - It counts you, plus each cast member who has `arrived`, is alive on `day`, and is not `absentAt` at `cs`.
    - `missing` lists, in cast order, those who arrived and are alive but are `absentAt`.
    - Stage 4's 21st adds itself here.
  - **`countBeat`:**
    - from day 2, once a day, from dusk t 30 to the end of dusk;
    - only with the player within 12 m of the campfire's `BASE_PROPS` centre;
    - Rook says `countLines` one line at a time, `COUNT_GAP` apart.
- **`tour.ts`:** the Chart House stop's line is 'The Chart House. Pell keeps the maps there, and the wayfinders bring them back.'

- [ ] **Step 1: Write the tests:**
  - **The scene `found`:**
    - `found.lines.map((l) => [l.who, l.text])` equals the table;
    - its length is ≤ 26, and it has no cue for the shaft, the cage, chains, the hatch or the lift;
    - `checkScene(found, probes for seeds 1..5)` is `[]`;
    - `sceneEnd` lies within 0.5 m of `SPAWN`.
  - **A New Game:**
    - day 1 cues `found` with the crowd `WATCHERS`;
    - `WATCHERS` has none of `rook`, `kit`, `mara`, `cass`, `tove` or `arlo`;
    - its `sceneDone`, skipped or not, gives `m.trailer` and a talk with `rook`;
    - a save past cycle 0 plays no opening;
    - the playthrough's scenes begin `['found']`.
  - **The tour:** `TOUR_STOPS[3].line` is exactly the line above.
  - **`countWord`:**
    - 1 is 'One', 12 'Twelve', 18 'Eighteen', 19 'Nineteen', 20 'Twenty' and 21 'Twenty-one';
    - 0 and 22 throw.
  - **`countLines`:**
    - `(18, [])` is `['Eighteen. Everyone is home.']`;
    - `(17, ['ivo'])` is `['Seventeen.', 'Ivo.']`.
  - **`duskCount`** (Review Focus 3):
    - on day 5 at cs 640 it gives `n = CAST.filter((d) => !d.arrivesOn).length + 1` and `missing: []`;
    - with `came.tove: 10` on day 12, one more;
    - with both newcomers come, `CAST.length + 1`;
    - with `keepOut(ivo, 12)` at cs 640 on day 12, `missing` is `['ivo']` and n is one less.
  - **`countBeat`:**
    - day 1 says nothing;
    - on day 2 at dusk t 30, with the player 5 m from the fire, Rook says the lines in order, at least 2.5 s apart, once;
    - day 3 says them again;
    - the player at 20 m, or at dusk t 29, hears nothing;
    - arriving at t 50 still hears it.
- [ ] **Step 2: Implement.** In `dev/shots.ts`, film `found` where the shots filmed `trailer` and `arrival` (at 4 s and 14 s), and drop shots that only showed the shaft.
- [ ] **Step 3: Run** `npx vitest run tests/story && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): Found: you wake in the maze and the base finds you; the dusk count at the fire".

### Task 8: The dialogue in the new world

**Files:**
- **Modify:** every `src/people/lines/*.ts` except `index.ts` and `hollis.ts`.
- **Test:**
  - create `tests/people/ivoHurt.test.ts`;
  - modify `tests/people/scripts.test.ts` (the Rook test, the arrivals test and the `SEEDED` rows, by script) and `tests/people/lines*.test.ts`.

**Changes:**
1. **Rook.**
   - **The count node.** His rules node becomes the count node, which keeps the flag `rook.rules`. Its lines, exactly:
     1. "I'll answer what I can. First, the one thing we ask of everyone here."
     2. "At dusk, when the bell goes, come to the fire. We count heads, every one of us, every night."
     3. "If a name is missing, we say it aloud, once. Then we keep a place for them."
     4. "That's all. If there's light left, I'll walk you round the place: cookhouse, fields, the healer, the Chart House, the fire."
   - **Its replies, each setting `rook.rules`:**
     - "I'll be there." (to `end`)
     - "Why count?" (to `whyCount`)
     - "Who started it?" (to `whoStarted`)
     - "Yes. Show me round." (by day; it also sets `rook.tour`)
   - **`whyCount`:**
     - "Because the maze takes names. A name said aloud at the fire is one it hasn't got."
     - "Mara tells the rest better than I do. Ask her tonight, once the gates are shut."
   - **`whoStarted`:** "Hollis, I think, before any of us. Ask him and he'll say he can't remember. Most days I believe him."
   - **`whyMaze` and `whoMade`** go when nothing else leads to them.
   - **His intro's line 2:** "You won't remember anything from before the maze. None of us did. It doesn't get easier, but it gets quieter."
   - **His tally:** it moves from the cage's rim to the old post by the south gate. That is "Every morning I scratch a mark into the old post by the south gate. One for each day since they found me.", and the reply "What are the marks scratched on the gatepost?".
2. **Retired words.** Rewrite every dialogue line the scan finds (about 60, in all files but `sol.ts`).
   - "runner" becomes "wayfinder", and "Lead runner" becomes "lead wayfinder".
   - "came up in the cage" becomes "were found" or "came in", to fit the line.
   - Stores "that come up in the cage" become stores "that come in off the wrecks".
   - Pinned:
     - Tove's intro line 1: "Somebody found you in the maze too, didn't they? Not long ago. You've still got the look, like you're listening for something."
     - Arlo's intro line 2: "I'm Arlo. They say you were found out there yourself, not long ago. You don't look it. You look like you know where everything is."
     - Tove's dream: "I dreamed about the road last night. Walking and walking, and the trees closing in. Silly."
3. **Ivo hurt.**
   - Every line conditioned on `rescue: ['lost']`, on `rescue: ['left']`, or on the flags `dead.ivo`, `rescue.lost` or `rescue.left` is rewritten to Ivo hurt and at Juno's, or his lost map tube.
   - `dead.ivo` conditions become `ivo.hurt`.
4. **The newcomers' day bands follow `came.<id>`, not the calendar:**
   - `days: [18, ∞]` becomes `flag: 'came.tove'`;
   - `[18, 24]` becomes `flag` + `within: { flag: 'came.tove', days: 6 }`;
   - `[25, ∞]` becomes `since: { flag: 'came.tove', days: 7 }`;
   - Arlo's `[34, 38]` becomes `within` 4, and `[34, ∞]` becomes `flag: 'came.arlo'`.
   - A band that already has `within` keeps it, and takes `flag` for its start.

- [ ] **Step 1: Write the tests:**
  - **"Rook tells of the dusk count"** replaces "Rook states the three rules":
    - the four lines, in order, on the node the `notFlag: 'rook.rules'` opener leads to, after the intro;
    - every reply sets `rook.rules`, and every intro reply leads there;
    - the next day's talk is not the count.
  - **No line of Rook's** matches `/\brules?\b/i`.
  - **"The newcomers speak only once they have come"** replaces "the arrivals speak only from their day":
    - with no `came.<id>`, no everyday line shows on any day 1–60 at trusts 20, 30, 60 and 90;
    - with `came.tove: 12` and `met.tove: 12`, the lead-in on day 12 is her first-day line;
    - her story reply waits two days after `met`.
  - **`ivoHurt.test.ts`** (Review Focus 5):
    - For each script, collect every node line, reply text and everyday line whose own `when` names the lost or left rescue, or `dead.ivo`, `rescue.lost`, `rescue.left` or `ivo.hurt` as `flag` or `allFlags`.
    - The lines reached through such an opener or reply count too.
    - None matches `/\b(dead|died|dies|death|buried|grave|killed|mourn\w*)\b|\b(lost|lose) (him|ivo)\b|\b(he's|he is|ivo's|ivo is) gone\b|never came (back|home)/i`.
    - No condition anywhere reads `dead.ivo`.
- [ ] **Step 2: Implement,** then run `node scripts/seeded-reference.mjs --write`.
- [ ] **Step 3: Run** `npx vitest run tests/people tests/ip-names.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(lines): the dusk count, wayfinders, Ivo hurt, and newcomers who speak from the day they come".

### Task 9: The rest of the player's text

**Files:**
- **Modify:**
  - `src/game/runner.ts`, `src/game/gameUi.ts`, `src/game/duties.ts` and `src/game/debugKeys.ts`;
  - `src/ui/controls.ts`, `src/ui/chartBoard.ts` and `src/ui/journal.ts` (hot);
  - `src/story/scenes/act1.ts` and `src/story/scenes/npc.ts`.
- **Test:** the tests pinning these strings:
  - `tests/game/runner.test.ts`, `tests/game/gameUi.test.ts` and `tests/game/duties.test.ts`;
  - `tests/ui/controls.test.ts`, `tests/ui/chartBoard.test.ts`, `tests/ui/journal.test.ts` and `tests/ui/debug.test.ts`;
  - `tests/story/scenesAct1.test.ts` and `tests/story/scenesNpc.test.ts`;
  - `tests/people/runnerTest.test.ts`.

**The copy, exactly:**
- **`runner.ts`:**
  - every `'Runner test ·'` prefix becomes `'Wayfinder trial ·'`, with the rest of each line unchanged;
  - the pass line becomes `` `${time} You're a wayfinder from tomorrow. The wayfinders' map is yours.` ``.
- **`gameUi.ts`:** 'Take the wayfinder trial'.
- **`duties.ts`:** 'Wayfinders run. Your zone is on the Chart House board.'
- **`debugKeys.ts`:** 'Wayfinder trial passed (debug)'.
- **`chartBoard.ts`:** `` `Wayfinders today: ${…}.` `` and 'No wayfinders today.'
- **`controls.ts`:**
  - every "runner test" becomes "wayfinder trial", with "Start the runner test" becoming 'Start the wayfinder trial';
  - 'next runners back: the music speeds up' becomes 'next wayfinders back: the music speeds up'.
- **`journal.ts`:** 'No map yet. Only wayfinders carry one.'
- **`act1.ts`:** "Then you're a wayfinder. Slow doesn't last long out there."
- **`npc.ts`:** 'And two went where no wayfinder had ever walked.'

- [ ] **Step 1: Update the pinning tests** to the copy above.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/game tests/ui tests/story/scenesAct1.test.ts tests/story/scenesNpc.test.ts tests/people/runnerTest.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(ui): wayfinders and the wayfinder trial wherever the player reads".

### Task 10: The Maze of Forgotten Names: the rename, the scan, and the gate

**Files:**
- **Modify:**
  - `src/ui/menus.ts` (hot) and `src/render/gfx/copy.ts`;
  - `index.html`, `public/manifest.webmanifest` and `README.md`;
  - `tests/ip-names.test.ts`, `tests/ui/menus.test.ts` and `tests/render/gfx/controller.test.ts`;
  - any straggler the scan finds, in small hunks.

**The copy, exactly:**
- **The title screen's logo:** `'THE MAZE OF FORGOTTEN NAMES'`.
- **The menus' notes:**
  - `LEGACY_NOTE` is "A save from an older version of the game can't be continued.";
  - `IMPORT_REFUSED` is "That file isn't a save from The Maze of Forgotten Names."
- **The export file:** `exportFileName({ slot: 2, day: 14, seed: 7 })` is `'forgotten-names-slot2-day14.json'`.
- **`copy.ts`:**
  - "The game didn't start properly last time. Graphics are already at their lowest."
  - "The game didn't start properly last time, so your Custom graphics are now turned down."
  - `` `The game didn't start properly last time, so graphics are now ${PRESET_LABEL[to]}.` ``
- **`index.html`:** `<title>The Maze of Forgotten Names</title>`.
- **The manifest:** `"name": "The Maze of Forgotten Names"`, `"short_name": "Forgotten Names"`.
- **The README:**
  - It opens with `# The Maze of Forgotten Names`.
  - **The world and the story:** you wake in the maze and the base finds you; the wrecks; the dusk count; 19 people and you; wayfinders; the wayfinder trial; Ivo's map tube; the newcomers; ending 17.
  - **The other sections** keep their substance, with the words swapped.
  - "About the name" says the name, and the Chinese title 《忘名迷宮》.
  - The non-affiliation line stays in the form the existing `DISCLAIMER` pattern matches: "The Maze of Forgotten Names is an original game. Its world, names and creatures are its own. It is not affiliated with, or endorsed by, the *Maze Runner* books or films."

**The scan** (in `tests/ip-names.test.ts`):
```ts
import { parseAst } from 'vite';
/** What the player read before the redesign: the old jobs, the old way in, the old rules and the old name. */
const RETIRED = /(?<![-./_\w$])(runners?|cages?|shiftwall)(?![-/_\w]|\.\w)|three rules/i;
/** Each string a .ts file shows a reader: literals and template text with a space or a leading capital, outside console calls. */
function playerText(file: string): string[];
```
`playerText` walks `parseAst(source, { lang: 'ts' })`:
- it skips the arguments of `console.*` calls;
- it takes each string `Literal`, and each `TemplateLiteral`'s cooked quasis joined by a space;
- it keeps those with whitespace or a leading capital.

- [ ] **Step 1: Write the tests:**
  - **`RETIRED` matches:** 'Lead runner', 'Runners today', 'The cage came up', "Old runners' hole", "Then you're a runner.", 'Shiftwall', 'hear the three rules'.
  - **`RETIRED` misses:** 'runner.passedOn', 'people/runner', 'shiftwall.save.v2.slot1', 'runnerTest', 'cageLift', 'the wayfinder trial'.
  - **`playerText`** of the fixture source `const a = 'Lead runner'; const b = 'cageLift'; console.warn('[shiftwall] the cage'); const c = \`Hi ${x} there\`;` gives exactly two strings: `'Lead runner'`, then one that starts with `'Hi'` and ends with `'there'`.
  - **"The player never reads 'runner', 'cage', 'three rules' or the old name"** (Review Focus 5):
    - for every `.ts` file under `src` outside `src/dev`, no `playerText` matches `RETIRED`;
    - nor does `README.md` (less the disclaimer line), `index.html` or `public/manifest.webmanifest`.
  - **The rename's copy** is exactly the above. The title screen's `h1.menu-logo` reads 'THE MAZE OF FORGOTTEN NAMES'.
  - **What the rename leaves:**
    - `slotKey(1)` is `'shiftwall.save.v2.slot1'`;
    - `ENDINGS_KEY` is `'shiftwall.endings.v1'`;
    - `EXPORT_KIND` is `'shiftwall-save'`.
  - **The dialogue files test** comment says "each of the cast", not "the eighteen".
- [ ] **Step 2: Implement.** Fix any straggler the scan names in its own file, keeping each hunk small.
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, and the build writes `dist/`.
- [ ] **Step 4: Commit** with the message "feat: The Maze of Forgotten Names: the title, menus and README; the player never reads the old words".

## Self-review notes

**Scope** (the stage 3 row of the roadmap):
- No cage, Found, and the dusk count: Tasks 7 and 8.
- Wrecks: Task 2.
- Newcomers and ending 17: Tasks 5 and 6.
- Wayfinder everywhere: Tasks 1, 3, 4, 7, 8 and 9, checked by Task 10's scan.
- Hollis: Task 3.
- Ivo hurt and his map tube: Task 4.
- Chapters 1–2 as graph data: Task 1.
- The rename: Task 10.
- Old saves: Tasks 4 and 5.

The Husks, memory missions, the exit, the gun and the truck are untouched. The wayfinder trial's box scene (spec 9.2 #5) is stage 6's.

**Each hot file has one owner:**
- `missions.ts`: Task 1;
- `cast.ts`: Task 3;
- `Game.ts` and `main.ts`: Task 6;
- `journal.ts`: Task 9;
- `menus.ts`: Task 10.
- Nobody edits `config.ts`.

**Types stay whole between waves.** Task 1 adds every new union member (needs, cues, uses, props and mission ids), the shared helpers and the stub beats. So each wave 2 lane compiles on its own:
- the `ending` cue is pushed by Task 5 and carried out by Task 6;
- `came.*` is set by Task 5 and read by Tasks 2, 7 and 8.

**Ivo:**
- the only `killNpc` on Ivo left is the debug key;
- `final.ts`'s death in the old final run is stage 6's to replace.

**The numbers are relative where a lane cannot see another's change.** Task 7's count is `CAST`-relative, and Task 3 pins `CAST.length` as 19, so the order of merges never breaks them.
