# The Maze of Forgotten Names, stage 10: deep endings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the last stage. Every one of the twenty endings can be reached, and each one has a short movie the first time. Ending 6's comes only after its black and its one gunshot.
- **The burrow (13, then 7).**
  - Near the end of each night, the Husks walk home to their burrows. Follow one home without being seen, and it sinks into the ground: that is ending 13.
  - Once 13 is in the book, you can go down after a Husk that sinks, or take Pell's way down by the sealed zone. Below is a cave of roots, about five minutes long. Sleeping Husks lie in it, and noise and light wake them. Your lantern has 90 seconds of oil. Nothing below is saved, and a Husk that wakes is ending 10.
  - At the bottom is the heart. On the stolen-gun line with a bullet left, you can shoot it: ending 7.
- **The wall top (14).** Once Kit remembers, she has chalked a route up the north wall, by the gate. Climbing it is ending 14. Its movie climbs the wall, then shows the maze from above as a garden. That top view is a drawn prop and never the live maze.
- **The sap (16).** Once Sol remembers, his note points to a root at the forest edge. Taste its sap, then drink it all: ending 16.
- **The newcomer (17).** Stage 3's trigger already exists. This stage checks it and gives it its movie.
- **Three nights out (18).** The third dawn in a row greeted outside the base, as the Rest warning counts them, is ending 18.
- **The maker (8).** Stage 6's exit arithmetic already gives ending 8. This stage adds its movie: you walk out to her house, she asks "Have you seen them?", and the screen goes black before the one shot.
- **Giving it back (20).** With the other nineteen endings in the book, the request card "Giving it back" opens.
  - Ask Hollis to come with you, and take him down to the heart. Let him touch the light, and fire nothing.
  - The movie: he carries the child's memory out to the maker, the roots let go, and everyone walks out.
- **The movies.** Every ending gets a short in-engine movie on the existing scene system. It plays only the first time the ending is reached; after that, the short card comes up as it does today.
- **Ending 6** follows spec 10.6.
  - **First, never shown:** the screen goes black from the first frame and you hear only the gunshot, exactly as stage 7's `lastBullet()` does now.
  - **Then, the first time, its movie:** the maze swallows a stranger to take your place, and Hollis tells how the first people ended.
  - **What the movie never shows:** you, the gun, a shot or a body.
- **The audit.** One test walks each of the twenty triggers on its own, and the unlock chains through to ending 20.

**Architecture:**
- **Pure, in `src/story`:**
  - `deep.ts`: the shared state of this stage's beats (`DeepState`) and the garden's off-grid spot.
  - `movies.ts`: which scene is each ending's movie, whether it plays, and the places it is filmed at.
  - `burrow.ts`: the burrow's fixed layout, off the grid at (−1000, 0). It has the walls and collision boxes, the sleepers, the stir and the oil, and the way down and up.
  - `homing.ts`: the Husks walking home before dawn, and what counts as following one unseen.
  - `deepSites.ts`: Kit's climb spot and the sap root.
  - `giveBack.ts`: the `giveback` mission row.
  - `garden.ts`: the garden's plan, which the top view is drawn from.
  - **The beats:**
    - `beats/home.ts`: ending 13;
    - `beats/burrow.ts`: going down and coming up, below, and endings 10 (a sleeper wakes), 7 and 20;
    - `beats/climb.ts`: ending 14;
    - `beats/sap.ts`: ending 16;
    - `beats/rest.ts`: ending 18;
    - `beats/giveBack.ts`: Hollis comes with you.
  - **The scenes:** `scenes/endingsOut.ts` holds the movies of endings 1 to 8 and 20. `scenes/endingsIn.ts` holds 9 to 19.
- **The run, in `src/game`:**
  - `endingMovies.ts`: `EndingMovies`, which holds an ending back while its movie plays and then lets it go on.
  - `below.ts`: what changes while you are below. It picks the light, the collision boxes and whether the lantern is allowed.
  - `StorySystem` owns the movies, and `runCue` routes the new cues.
  - `NightFlow` gains `send`, `sinkAway` and a lantern allowed at any hour.
  - `Game.ts` routes every ending through the movies, ending 6's after `lastBullet()`'s shot, and steps the player below.
  - **`ui/overlays.ts`:** the `Blackout` gains `clear()`, so ending 6's black can hand over to its movie.
- **The render, in `src/render/deepProps.ts`:** six new story props (burrow, sleeper, heart, house, garden and sap), registered in `storyProps` with a small hunk.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies, textures, lights or sounds.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 5.5 (the history: the child, the maker, Hollis, the first root);
- 5.7 (the burrow: sleepers woken by noise and light, lantern oil, about five minutes, no save, dying there is ending 10, phone budgets);
- 6.3 (Fen → 13, Kit → 14, Sol → 16, Oren → 18, Pell → 7, Wren and Hollis → 20);
- 10.3 (endings 7, 8, 13, 14, 16, 17, 18 and 20, and "Ending 14 and the garden");
- 10.4 (the unlock chains);
- 10.6 (ending 6 is never shown);
- 17 (the triggers and the chains are tested);
- the non-goal: no narrator.

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. This stage builds on what came before:
- **Stage 1:** `ENDINGS` (each one's `after`: exit, final or ordinary), `hasEnding`, `endingOpen`, `endingActions`, `countsCatch`, `Game.reachEnding` and the book.
- **Stage 2:** the mission graph, `ending:n` needs, request cards and the Rest warning's `story.outRow`.
- **Stage 3:** `beats/newcomers.ts` (ending 17) and the place ids.
- **Stage 4:** `huskHomes`, `huskOf`, `OWN_HUSK`, `catchEnding` (10 or 11), the twenty-first (19) and `twentyFirstSpot`.
- **Stage 5:** `remembers(flags, npc)`, the `keepsake` prop, the old camp (12) and `StoryCtx.book`.
- **Stage 6:**
  - `story/exitStand.ts` (`exitSites`, `exitEnding` and `exitRoll`);
  - the `end` cue and `StoryParts.endRun(n, e)`;
  - `FlowEvent` `win` with `n`;
  - the `beyond` landing, flat to 16 m;
  - the `shot` sound, the `roots` prop, and ending 15 from the root walls.
- **Stage 7:**
  - `story/gunLine.ts` (`GunLine`, `wayOut` and `fireLine`) and `beats/gunLine.ts` (`gunLineBeat`, first in `makeBeats`);
  - endings 5, 6 and 9, and `Game.lastBullet()`;
  - `BlackoutOpts` (`cut`, `stay` and `then`);
  - `MISSION_IDS` at 47, with `'falsename'` after `'meetarlo'`, and `FALSE_NAME_DEF`.
- **Stages 8 and 9:** nothing this stage reads, beyond their beats staying in `makeBeats`.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Hot files this stage touches:**
- `src/story/missions.ts`: Task 1 only, one import and one spread line (the `giveback` row).
- `src/game/Game.ts`: Task 9 only. It routes the endings through the movies (ending 6's after its shot), and adds the below step, the lantern rule and the light pick.
- **Untouched:** `main.ts`, `menus.ts`, `config.ts`, `journal.ts` and `cast.ts`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Where this stage runs:** wave 7 of the master plan, alone. Its lanes branch from `feat/forgotten-names` once stage 7 has merged.
- **Subagents, as fast as possible, in four waves.** Each lane works in its own worktree, branched from `feat/forgotten-names`, and merges back in the order given.
  1. **Tasks 1 and 2** in parallel. Merge order: 1, 2.
     - Task 1 lays the shared ground, so every later lane compiles on its own: the ids, the beat types, the cues, the rules, the movies, the mission row, the routing, `NightFlow`'s new methods, and the stub beats and scenes.
     - Task 2, the burrow's shape, is pure and touches nothing of Task 1's.
  2. **Tasks 3, 4, 5, 6, 7 and 8** in parallel. Merge order: 3, 4, 5, 6, 7, 8. Their files don't overlap.
  3. **Task 9:** the wiring into `Game.ts`.
  4. **Task 10:** the audit, and the stage's full gate.
- **Hot files, one owner each:** `missions.ts` is Task 1's, and `Game.ts` is Task 9's.
- **Shared files outside the hot list.** Each is edited by one task:
  - **`story/ids.ts`, `story/beat.ts`, `story/scene.ts`, `story/beats/index.ts`, `story/scenes/index.ts`, `game/storyHost.ts`, `game/story.ts` and `game/nightFlow.ts`:** Task 1.
  - **`story/beats/gunLine.ts`:** Task 1 adds `deep` and `line()`. Task 7 changes the flight. They are in different waves.
  - **`story/beats/newcomers.ts` and `story/beats/husks.ts`:** Task 4 (each ending cue gains its site).
  - **`render/storyProps.ts`:** Task 5.
  - **`story/director.ts`:** Task 8.
  - **`ui/overlays.ts`:** Task 9 (`Blackout.clear`).
  - **The stubs Task 1 makes are filled by one task each:**
    - `scenes/endingsOut.ts` by Task 3, and `scenes/endingsIn.ts` by Task 4;
    - `beats/home.ts` by Task 6, and `beats/burrow.ts` by Task 7;
    - `beats/climb.ts`, `beats/sap.ts`, `beats/rest.ts` and `beats/giveBack.ts` by Task 8.
- **Between merges,** suites outside a task's own list may fail. Each task runs only its own tests and `npm run typecheck`, and the "watch it fail" step may be skipped for speed.
- **Keep the machine quiet:** run single suites as `nice -n 19 npx vitest run <files> --maxWorkers=2`.
- **No review while building.** The stage ends with Task 10's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The master plan's end-to-end test already lists "ending 10 twice (the full card, then the short one)" and "the frame rate in the burrow on Low". It gains:
  - one first-time movie of each kind: ordinary (13), exit (2) and final (7);
  - ending 6 the first time: the black and the one shot, then its movie;
  - the burrow walked end to end on Low.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`. This stage uses no randomness: the burrow, the sites and the garden are fixed.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. The new flags are `kit.chalk`, `sol.note`, `fen.track` and `pell.way`. Each marks a toast as given, once.
- **Saves keep their shape.**
  - The save version stays 4, and no `StorySave` field is added.
  - `DeepState` (who follows you, where a Husk sank) lives only in the beats.
  - Nothing is saved below. While you are below, `holdNight` holds the night, so no dawn and no dawn save come, and `sleep` is false.
- **Ending 6 is never shown** (spec 10.6: "The screen goes black and you hear only the gunshot. Then the movie tells how the maze swallows a stranger to take your place.").
  - **Up to the shot:** `Game.lastBullet()` stays as stage 7 has it: black from the first frame, silence, then the one shot.
  - **The movie:** only after the shot, the first time. It never lifts the black before the shot, and it has no `shot` cue of its own.
  - **What it never shows:** you, the gun, a shot or a body.
  - **Ending 2's movie** stays its own, per its reveal. Ending 2's stranger arrives after you walk out; ending 6's stranger is taken in your place.
- **No narrator** (spec non-goal).
  - Every movie line is said by someone who is there: a person, `'you'`, a crowd place, or a voice heard from someone in the shot (`who: null`, such as the maker or the child).
  - No movie uses a `card` cue.
- **Shooting a person is never graphic.**
  - Ending 8's one shot comes after the fade to black. Ending 7's is at a root.
  - Ending 6's movie comes only after its shot, and films neither you nor the gun.
- **Never burn weak machines** (spec 5.7 and 17).
  - **The props:** each new prop is one merged draw within its triangle cap: burrow 4,000, garden 3,000, house 800, heart 600, sleeper 400 and sap 300. None has a `light`, and the burrow and the garden cast no shadow.
  - **No new textures or sounds.** The movies use the sounds the game already has.
  - **The burrow** is drawn only while you are below, or in the movies of 7, 13 and 20. Below, the held night's fog (25 m) and far plane (35 m) stand.
  - **The garden** is drawn only in ending 14's movie. The live maze is never drawn from above.
- **Every new action works by mouse, key or tap.** Each is a story use, through E or the Use button. The shot at the heart is a use, not an aimed shot.
- **The player reads English** (spec 12).
  - **No retired words:** none of "runner", "cage", "three rules" or "Shiftwall" (stage 3's scan).
  - **No banned names:** nothing `tests/ip-names.test.ts` bans. Avoid keeper(s), glade and homestead, "The Box"/"the Box" capitalised (box is always lower case), and "The Creators". The caretaker is always "caretaker".
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **A movie plays only the first time, and the ending then goes on as before.**
   - With the ending not in the book, its movie plays. Then comes the black, cut on the movie's own fade:
     - an ordinary ending reloads under its caption;
     - an exit or final ending's end screen sits over a black that stays.
   - With the ending in the book, nothing plays, and today's fade and short caption come.
   - A second ending while a movie is pending is ignored.
   - **Ending 6's movie** starts only after `lastBullet()`'s black and shot. It begins black, has no `shot` cue, and never films you or the player's spot.
   - Test: Task 1 (`EndingMovies` and `movieOf`), Task 3 (end6's cues), and Task 9 (the run: 13, 10 by a catch, 2 by the exit, and 6 after its shot).
2. **Every ending's trigger fires on its own, and the chains hold through to 20.**
   - Each of the twenty is reached from its own trigger with only its needs in the book.
   - 7, 8, 19 and 20 don't fire with a need missing.
   - Filling the book in chain order opens each ending as it comes, and with all nineteen the card and Hollis's walk open 20.
   - Test: Task 10.
3. **The deep never burns a weak machine.**
   - Each new look is within its triangle cap, as one merged draw with no light. The burrow and the garden cast no shadow.
   - The burrow is in the beats' props only while you are below.
   - Below, the light is the held night's, so the fog and far plane stay short.
   - Test: Task 5 (the caps), Task 7 (props only below) and Task 9 (`lightPoint`).
4. **Below is safe to leave and never saved.**
   - The burrow is closed, and every cell is reachable from the start, the way up and the heart.
   - Below, the night is held and sleep is refused, and the night's Husks above don't step.
   - A sleeper woken is ending 10, and the way up always works.
   - Test: Task 2 (the shape), Task 7 (the beat) and Task 9 (the run's step).
5. **Ending 20 fires nothing, and ending 7 needs the gun.**
   - Ending 7's use shows only on the gun line's flight with a bullet left.
   - Ending 20's use shows only with Hollis with you, no gun line live, and all nineteen in the book. Its movie has no `shot`.
   - Test: Task 7 (the heart's uses) and Task 10 (the chain).

## Decisions (where the spec leaves a choice; Claude's calls)

**The movies**
1. **A movie plays the first time an ending is reached** (not in the book), and never again. The short caption covers the rest, so a common death (10) costs a new player one 11-second movie.
2. **Ending 6 follows spec 10.6.**
   - **Up to the shot:** black from the first frame and the gunshot, unchanged.
   - **Then, the first time,** its movie. `lastBullet()`'s `end` hands to it after the shot, as every ending hands to its movie.
   - **What the movie shows:**
     - Hollis at the empty campfire tells how the first people ended (its reveal);
     - then a stranger at the exit door is taken in, in your place.
   - **What it never shows:** you, the gun, a shot or a body.
   - **Ending 2's movie stays its own:** the stranger who arrives at the base after you walk out.
3. **Movies are scenes like any other** (`checkScene`, letterbox, Skip by holding).
   - They are short. Each is 16 s or less, except 7 and 14 (18 s), 8 (20 s) and 20 (30 s).
   - Each ends on a fade to black, so the blackout that follows is a cut, not a second fade.
4. **The movie decides nothing.** The ending is already chosen when it starts, and skipping it goes on just the same.
5. **The exit movies film the people who really walked out.**
   - **1 and 2:** the crowd is the roll's `out`.
   - **3:** the crowd is `stayed`.
   - **1 and 3:** Rook leads the crowd when he is in it, so a crowd line falls to him first.
   - **4:** Hollis is cast by name. The reveal is his, even if he walked in the column's tail.
6. **Ending 8's shot is a sound in the black**, after the maker asks "Have you seen them?" and the fade. Nothing is shown.
7. **Ending 14's top view is a drawn garden prop off the grid,** at (1000, 0), seen straight down from 42 m by day. The climb's camera looks up at the sky before it fades, so it never looks down on the live maze.

**The burrow (13, then 7)**

8. **The burrow is a fixed cave, off the grid** at (−1000, 0). It is 32 cells along one path, with one side branch up and a 2×2 chamber for the heart, on 4 m cells with the maze's wall thickness. It is the same in every world, so nothing about seeds or saves changes.
9. **Five sleepers** lie by the walls along the path. Each has a stir that fills while you are within reach and drains when you are not. A full stir (1.5) wakes it: ending 10.
   - **The reach:** 1.5 m crouched, 3.5 m walking and 9 m sprinting, plus 3 m while your lantern is lit.
   - **Getting past:** crouch along the far wall, with the light out, and you pass.
10. **The lantern has 90 s of oil below.** It may be lit there at any hour. When the oil is gone it can't be lit until you come up.
11. **Below, the light is the held night's,** chosen by where the eye is (the camera, while a scene films). By day the cave is still dark.
12. **While you are below, the night's Husks above don't step,** and the guide's map is held. The sleepers are the only danger.
13. **Following home (13):**
    - **When:** in the night's last 45 s, until the held-night mark, each Husk not on your trail is sent home to its own burrow cell, re-sent every 3 s.
    - **Unseen:** a Husk that sinks there counts as followed when it never chased, flushed or searched for you tonight, and you are out of the base within 14 m.
    - **Then:** 1.5 s after it sinks, ending 13.
    - **Fen** adds one tip toast and a HUD target. She is not needed.
14. **Ways down.**
    - With 13 in the book, a Husk followed home again leaves "Go down after it" for 20 s at the hole.
    - "Go down into the roots" stands at the sealed zone's outer cell (the mouth). It needs 13 in the book, and either Pell remembers (her map) or ending 20 is open (Hollis knows the way).
15. **The way up** is the branch's end. It puts you back at the mouth, facing away from the sealed door.
16. **Ending 7** is a use at the heart, "Shoot the first root".
    - It needs the gun line's flight with a bullet left. It cues the `shot` sound, then the ending.
    - Like 5 and 6, it doesn't check 9 in the book (stage 7, Decision 3). It needs 13 through the way down.
17. **The gun line's way on** becomes "the way out is known, or the way down is" (13 in the book and Pell remembers). With only the way down, the flight's target is the mouth, labelled "The way down". Below, the flight's objective is "Find the heart of the roots."
18. **Ivo stays the only blocker** on the gun line (spec 6.3 names him first). Stage 7's open "more blockers" adds no ending, so it is dropped.

**The wall, the sap and the nights out**

19. **Kit's route** is one fixed spot in the yard, a cell east of the north gate, against the north wall. It is offered by day once Kit remembers, after one toast that names it.
20. **The sap root** is at the forest edge. It shows only once Sol remembers, with one toast of his note.
   - Tasting gives a line and arms "Drink it all, and forget" for 15 s, so ending 16 is never one stray key press.
21. **Ending 18** comes at the dawn that makes `outRow` exactly 3, greeted out of the base. It comes once a streak, since the next dawn makes 4.

**Hollis and the true ending (20)**

22. **"Giving it back"** is a five-star request card. It needs endings 1 to 19 and goes after `falsename`. Its reward is "The whole truth".
23. **Asking Hollis to come with you** is a use on him, which outranks his talk. He follows at 1.6 m until the next dawn, and down and up with you: a jump starts a follower just behind you.
24. **Ending 20** is a use at the heart, "Let Hollis touch the light".
    - It needs Hollis with you, no gun line live, and `endingOpen(book, 20)`.
    - It fires nothing. Its movie has Hollis's two lines at the heart, the maker at her door, and everyone walking out.

**Other endings' movie sites**

25. **Site anchors:**
    - **17:** the newcomer's spot, with the newcomer as the crowd.
    - **19:** the twenty-first's spot.
    - **10 and 11:** the catching Husk, facing you, or your own spot when there is none (the truck's gate trap).
    - **10 by a sleeper:** that sleeper.
26. **12, 15, 16 and 18 need no site.** They are filmed at fixed places: Hollis before you, the east gate, the campfire, and the north gate.

## Tasks

### Task 1: The foundation: ids, types, cues, rules, the movies, the giveback row, the routing and the stubs

**Files:**
- **Create:**
  - `src/story/deep.ts`;
  - `src/story/movies.ts`;
  - `src/story/giveBack.ts`;
  - `src/game/endingMovies.ts`;
  - **stub beats:** `src/story/beats/home.ts`, `src/story/beats/burrow.ts`, `src/story/beats/climb.ts`, `src/story/beats/sap.ts`, `src/story/beats/rest.ts` and `src/story/beats/giveBack.ts`;
  - **stub scenes:** `src/story/scenes/endingsOut.ts` and `src/story/scenes/endingsIn.ts`.
- **Modify:**
  - `src/story/ids.ts`, `src/story/beat.ts`, `src/story/scene.ts` (`PROP_ANCHORS`);
  - `src/story/beats/index.ts`, `src/story/scenes/index.ts`;
  - `src/story/beats/gunLine.ts` (the `deep` parameter and `line()` only);
  - `src/story/missions.ts` (hot);
  - `src/game/storyHost.ts`, `src/game/story.ts` and `src/game/nightFlow.ts`.
- **Test:**
  - create `tests/story/movies.test.ts` and `tests/game/endingMovies.test.ts`;
  - modify `tests/story/ids.test.ts`, `tests/story/missions.test.ts`, `tests/story/beats.test.ts`, `tests/game/story.test.ts` and the `NightFlow` suite (`grep -rln "new NightFlow" tests`);
  - modify any test that counts `MISSION_IDS` or `SCENE_IDS`, or pins a position after `'falsename'` (`grep -rln "MISSION_IDS\|SCENE_IDS\|indexOf(" tests`).

**Interfaces:**
- **`ids.ts`:**
  - **`SCENE_IDS`:** a new line, `// The endings' movies (stage 10)`, with `'end1', 'end2', 'end3', 'end4', 'end5', 'end6', 'end7', 'end8', 'end9', 'end10', 'end11', 'end12', 'end13', 'end14', 'end15', 'end16', 'end17', 'end18', 'end19', 'end20'`, after every existing line.
  - **`STORY_PROPS`:** gains `'burrow', 'sleeper', 'heart', 'house', 'garden', 'sap'`.
  - **`AnchorName`:** gains `'burrow' | 'heart' | 'garden'`.
  - **`MISSION_IDS`:** `'giveback'` right after `'falsename'`, so there are 48.
  - **`F`:** gains `kitChalk: 'kit.chalk'`, `solNote: 'sol.note'`, `fenTrack: 'fen.track'` and `pellWay: 'pell.way'`.
- **`beat.ts`:**
  ```ts
  export type StoryUseKind = /* today's */
    | 'goDown' | 'climbUp' | 'shootHeart' | 'touchHeart' | 'askHollis' | 'climbWall' | 'tasteSap' | 'drinkSap';
  // StoryPlayer gains:
  /** The lantern is lit (NightFlow.lanternOn); missing is off. */
  lantern?: boolean;
  // StoryCue: `ending` becomes
  | { kind: 'ending'; n: EndingNo; site?: SceneSite }
  // and it gains:
  | { kind: 'home'; id: number; at: Pt }   // NightFlow.send: Husk `id` walks to `at`
  | { kind: 'sinkHusk'; id: number }       // NightFlow.sinkAway: Husk `id` sinks where it stands, seen
  // StoryRules gains `lantern: boolean`, which needs every beat's yes; FREE_RULES.lantern is true.
  ```
- **`beats/index.ts`:**
  - **`runBeats`:** `if (r.lantern !== undefined) rules.lantern = rules.lantern && r.lantern;`, and the doc comment names it with `sprint` and `sleep`.
  - **`makeBeats`:** the list as stages 6 to 9 left it, with:
    ```ts
    const deep = newDeep();
    const gun = gunLineBeat(deep);            // stays first
    // ...today's beats, then, before the feats:
    homeBeat(deep), burrowBeat(deep, () => gun.line()), climbBeat(), sapBeat(), giveBackBeat(deep),
    ...makeFeatBeats(), restBeat(),          // rest reads the feats' outRow, so it comes after them
    ```
    The doc comment says the feats come last but for `rest`.
- **`beats/gunLine.ts`** (stage 7's):
  ```ts
  export interface GunLineBeat extends Beat { /** The line as it stands, or null before the gun is taken. */ line(): GunLine | null }
  export function gunLineBeat(deep: DeepState = newDeep()): GunLineBeat;
  ```
  Nothing else changes here; Task 7 changes the flight.
- **`scene.ts`:** `PROP_ANCHORS` gains `burrow: 'burrow'`, `heart: 'heart'` and `garden: 'garden'`.
- **`deep.ts`:**
  ```ts
  /** What the deep beats share (one object, made in makeBeats): where a followed Husk sank, and whether Hollis is with you. */
  export interface DeepState {
    /** With 13 in the book, where the last Husk you followed home sank: 'Go down after it' stands there for `left` s. */
    sunk: { x: number; z: number; left: number } | null;
    withHollis: boolean;
    /** The player is below (isBelow), as the burrow beat saw it this step. */
    below: boolean;
  }
  export function newDeep(): DeepState;   // { sunk: null, withHollis: false, below: false }
  /** Where the garden's top view is drawn (ending 14's movie): off the grid, east, far from the burrow. */
  export const GARDEN_SPOT: Spot = { x: 1000, z: 0, yaw: 0 };
  ```
- **`movies.ts`:**
  ```ts
  export const MOVIE_IDS = [/* 'end1' ... 'end20', all twenty */] as const satisfies readonly SceneId[];
  export type MovieId = (typeof MOVIE_IDS)[number];
  /** Each movie's longest length (Decision 3). */
  export const MOVIE_CAP: Readonly<Record<MovieId, number>> = {
    end1: 14, end2: 15, end3: 14, end4: 15, end5: 16, end6: 16, end7: 18, end8: 20, end9: 14, end10: 11, end11: 14,
    end12: 15, end13: 13, end14: 18, end15: 14, end16: 13, end17: 13, end18: 14, end19: 16, end20: 30,
  };
  export function movieOf(n: EndingNo): MovieId;                   // `end${n}`
  export function playsMovie(n: EndingNo, book: EndingsBook): boolean; // !hasEnding(book, n)
  /** `ids` with `lead` first when it is among them, the rest in order. */
  export function leadFirst(ids: readonly NpcId[], lead: NpcId): NpcId[];
  /**
   * Where ending `n`'s movie is filmed: the defaults below, then `cue` over them.
   *  - 1, 2, 3, 4, 5, 6, 8 and 20: exitSites(world.exit).
   *  - The crowd: 1, leadFirst(roll.out, 'rook'); 2 and 8, roll.out; 3, leadFirst(roll.stayed, 'rook'); 4, roll.out
   *    without 'hollis'; 20, MEMORY_PEOPLE without 'hollis'. With no roll, no crowd (5 and 6 have none).
   *  - Every other n: no defaults.
   */
  export function movieSite(n: EndingNo, world: Pick<World, 'exit'>, cue?: SceneSite, roll?: Ending): SceneSite;
  /** Ending 10 or 11's site: the catching Husk, facing the player; with none, the player's own spot. */
  export function catchSite(player: Spot, husk: Pt | null): SceneSite;
  ```
- **`endingMovies.ts`:**
  ```ts
  /** How the black after a movie starts: a cut (the movie ended black), staying for an exit or final ending's end screen. */
  export function afterMovie(n: EndingNo): BlackoutOpts;   // { cut: true, stay: endingDef(n).after !== 'ordinary' }
  export class EndingMovies {
    constructor(play: (c: SceneCall) => void, book: () => EndingsBook);
    /** The ending whose movie is playing or waiting, or null. */
    get pending(): EndingNo | null;
    /**
     * Plays ending `n`'s movie when it is not in the book and nothing is pending: `then` runs once, when it
     * is done (skipped or not). True when it plays; false, and `then` never runs, when it does not (the caller goes on
     * as before). A `play` that throws (a site that cannot be placed) is false, with nothing pending.
     */
    reach(n: EndingNo, then: () => void, site: SceneSite): boolean;
    /** A scene finished (CutscenePlayer.onDone): the pending movie's runs its `then`. Any other id does nothing. */
    done(id: SceneId): void;
  }
  ```
- **`giveBack.ts`:**
  ```ts
  export const GIVE_BACK_DEF: MissionDef = {
    id: 'giveback', kind: 'request', chapter: 4, beat: 1, title: 'Giving it back',
    objective: 'Ask Hollis to come with you. Go down into the roots, to the heart, and fire nothing.',
    stars: 5, where: { kind: 'anywhere', label: 'The way down, by the sealed zone' }, when: null,
    outcomes: [], needs: [/* 'ending:1' ... 'ending:19' */], opens: 'now', reward: 'The whole truth', who: 'hollis',
  };
  ```
  It imports the `MissionDef` type only, as `falseName.ts` does. If the graph needs each chapter's beat numbers unique, take chapter 4's next free one and pin it in the test.
- **`missions.ts`** (hot): `import { GIVE_BACK_DEF } from './giveBack';`, and `GIVE_BACK_DEF,` goes in the list right after `FALSE_NAME_DEF`.
- **`game/storyHost.ts`:**
  - **`StoryParts.reachEnding`** becomes `reachEnding(n: EndingNo, site?: SceneSite): void`.
  - **`buildCtx`'s player** gains `lantern: p.night.lanternOn`.
  - **`runCue`:**
    - `ending` calls `p.reachEnding(cue.n, cue.site)`;
    - `home` calls `p.night.send(cue.id, cue.at)`;
    - `sinkHusk` calls `p.night.sinkAway(cue.id)`.
- **`game/story.ts` (`StorySystem`):**
  - **New:** `readonly movies: EndingMovies`, made in the constructor with `(c) => this.p.cutscene.play(c)` and `() => this.p.book()` (or however the system reaches its cutscene player and book today).
  - **The `cutscene.onDone` handler** calls `this.movies.done(id)` first, then queues `sceneDone` as today.
- **`game/nightFlow.ts`:**
  ```ts
  /** Sends Husk `id` to `at` (lureHusk), when it is out, awake and not chasing, flushing, stunned or fleeing. */
  send(id: number, at: { x: number; z: number }): void;
  /** Husk `id` sinks where it stands, in sight, as every Husk does at dawn. A frozen one is let go at once. */
  sinkAway(id: number): void;
  // toggleLantern(phase, anyHour = false) and sync(tp, anyHour = false): with anyHour the phase never puts the lantern out.
  ```
- **The stubs:**
  - **The beats:**
    - `homeBeat(deep)`, `burrowBeat(deep, gun)`, `climbBeat()`, `sapBeat()`, `restBeat()` and `giveBackBeat(deep)`;
    - each is `{ id, step() {} }`, with ids `'deep.home'`, `'deep.burrow'`, `'deep.climb'`, `'deep.sap'`, `'deep.rest'` and `'deep.giveback'`.
  - **The scenes:**
    - `ENDINGS_OUT_SCENES` (end1 to end8, and end20) and `ENDINGS_IN_SCENES` (end9 to end19);
    - each is length 1, letterbox true, cast `[]`, one camera key on the player, lines `[]`, and one cue `{ t: 0, kind: 'fade', to: 1, over: 1 }`;
    - they are registered in `scenes/index.ts`.

- [ ] **Step 1: Write the tests:**
  - **The ids:**
    - `MISSION_IDS.length` is 48, and `MISSION_IDS.indexOf('giveback')` is `MISSION_IDS.indexOf('falsename') + 1`;
    - `SCENE_IDS` includes all of `MOVIE_IDS`, `'end6'` among them;
    - `STORY_PROPS` includes the six new props;
    - `isFlagName` holds for `F.kitChalk`, `F.solNote`, `F.fenTrack` and `F.pellWay`.
  - **The row:**
    - `GRAPH.def('giveback')` equals `GIVE_BACK_DEF`, with stars 5 and 19 needs;
    - with flags `{}`, `missionStatus('giveback', {}, 30, book)` is `'open'` for a book holding 1 to 19;
    - it is not open for a book holding 1 to 18;
    - the graph's reachability test (spec 17) still passes.
  - **The rules:** `runBeats` over two beats returning `{ lantern: true }` and `{ lantern: false }` gives `lantern` false; over none, true.
  - **`movies.ts`:**
    - `movieOf(13)` is `'end13'`, and `movieOf(6)` is `'end6'`;
    - `MOVIE_IDS.length` is 20, and `MOVIE_CAP`'s keys are exactly `MOVIE_IDS`;
    - `playsMovie(13, {})` is true, and `playsMovie(13, { 13: { firstDay: 4, times: 1 } })` is false;
    - `playsMovie(6, {})` is true, and `playsMovie(6, { 6: { firstDay: 9, times: 1 } })` is false;
    - `leadFirst(['mara', 'rook', 'ivo'], 'rook')` is `['rook', 'mara', 'ivo']`, and `leadFirst(['mara'], 'rook')` is `['mara']`.
  - **`movieSite`,** with `world = createWorld(1)` and `E = { out: ['mara', 'rook', 'hollis'], stayed: ['cass', 'rook'], lost: [] }`:
    - for 2 it equals `{ ...exitSites(world.exit), crowd: E.out }`;
    - for 1 the crowd is `['rook', 'mara', 'hollis']`, for 3 it is `['rook', 'cass']`, and for 4 it is `['mara', 'rook']`;
    - for 20 the crowd is the 18 `MEMORY_PEOPLE` but Hollis, in order;
    - for 13 with cue `{ site: S }`, it equals `{ site: S }`, with no `exit`;
    - for 5 with cue `{ exit: X }`, the cue's `exit` wins over the default's.
  - **`catchSite`:**
    - player `{ x: 0, z: 0, yaw: 1 }` and Husk `{ x: 3, z: 4 }` give `{ site: { x: 3, z: 4, yaw: Math.atan2(-3, 4) } }` (±1e-9);
    - with no Husk, `{ site: { x: 0, z: 0, yaw: 1 } }`.
  - **`EndingMovies`** (Review Focus 1), with a `play` spy and a book `B`:
    - with B `{}`, `reach(13, then, S)` is true, `play` was called once with `{ id: 'end13', site: S }`, and `pending` is 13;
    - `done('found')` calls nothing;
    - `done('end13')` calls `then` once, and `pending` is null;
    - a second `done('end13')` calls nothing more;
    - with B holding 13, `reach(13, …)` is false, `play` is not called, and `pending` is null;
    - with B `{}`, `reach(6, then, S)` is true and plays `{ id: 'end6', site: S }`;
    - while 13 is pending, `reach(10, then2, S)` is false, and `then2` never runs;
    - a `play` that throws makes `reach` false, with `pending` null.
  - **`afterMovie`:** 13 gives `{ cut: true, stay: false }`; 2, 5, 6 and 20 give `{ cut: true, stay: true }`.
  - **`StorySystem`** (the test's rig):
    - a beat pushing `{ kind: 'ending', n: 13, site: S }` calls the parts' `reachEnding(13, S)`;
    - `{ kind: 'home', id: 3, at: P }` calls `night.send(3, P)`;
    - `{ kind: 'sinkHusk', id: 3 }` calls `night.sinkAway(3)`;
    - `onDone('end13', false, [])` reaches `movies.done('end13')`, and the next step's inputs still hold `{ kind: 'sceneDone', id: 'end13', skipped: false }`.
  - **`NightFlow`:**
    - after a night's spawn, `send(id, P)` sets that Husk's mode to `'investigate'` with `lure` P;
    - `send` on a chasing Husk changes nothing;
    - `sinkAway(id)` takes it out of `views()`, and one more mesh is sinking;
    - `toggleLantern('day')` leaves it off, and `toggleLantern('day', true)` lights it;
    - `sync(dayTp, true)` keeps it lit, and `sync(dayTp)` puts it out.
  - **The stubs:** `makeBeats()` holds each new id once, and `'deep.rest'` comes after every feat beat.
- [ ] **Step 2: Implement** the interfaces above. `missions.ts` gets only the import and the spread line.
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/ids.test.ts tests/story/missions.test.ts tests/story/missionBoard.test.ts tests/story/beats.test.ts tests/story/movies.test.ts tests/story/scene.test.ts tests/game/endingMovies.test.ts tests/game/story.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`, plus the `NightFlow` suite. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): stage 10's ground: the movies' ids and gate, the deep cues and rules, the giveback card, and the stubs".

### Task 2: The burrow's shape

**Files:**
- **Create:** `src/story/burrow.ts`.
- **Test:** create `tests/story/burrow.test.ts`.

**Interfaces:**
```ts
/** The burrow's origin: off the grid (CONFIG.GRID 155 cells of 4 m reach ±310 m), far from the garden. */
export const BURROW_ORIGIN = { x: -1000, z: 0 } as const;
/** The path from the start, a move a cell: N is -z, E is +x. 31 moves, 32 cells, never crossing itself. */
export const BURROW_MOVES = 'NNNNEEENNNWWWWWNNNEEEENNNNNWWNN';
/** The side branch to the way up: from path cell 24, three cells east. */
export const BRANCH_FROM = 24;
export const BRANCH_MOVES = 'EEE';
/** The heart's chamber, 2 x 2 cells, joined to the path's last cell through its south-west cell. */
export const CHAMBER: readonly (readonly [number, number])[] = [[0, -18], [1, -18], [0, -19], [1, -19]];
/** The path cells the sleepers lie in, and how far from the cell's centre toward its first closed side (N, E, S, W). */
export const SLEEPER_CELLS = [6, 12, 17, 21, 27] as const;
export const SLEEPER_OFF = 1.1;
export const STIR = { crouch: 1.5, walk: 3.5, sprint: 9, lantern: 3, rise: 1, fall: 0.5, wake: 1.5 } as const;
export const OIL_SECONDS = 90;
export const BURROW_WALL_H = 3.2;

export interface BurrowCell { cx: number; cy: number }
/** The path's 32 cells, then the branch's 3, then the chamber's 4: local cell coordinates. */
export function burrowCells(): readonly BurrowCell[];
/** Whether cells a and b (indices into burrowCells) are joined. */
export function linked(a: number, b: number): boolean;
/** A wall on every cell side that is not joined, each shared side once: its centre in local metres, and the way it runs. */
export function burrowWalls(): readonly { x: number; z: number; line: 'x' | 'z' }[];
/** The walls near (x, z), in world metres, as core/wallBoxes' boxAt makes them (not moving): the player's collision below. */
export const burrowBoxes: BoxSource;
/** Inside the burrow's bounds (with a margin): the player, or the camera, is below. */
export function isBelow(x: number, z: number): boolean;
/** Where you land going down: the first cell's centre, facing north (yaw 0). */
export function burrowStart(): Spot;
/** The way up: the branch's last cell's centre. */
export function upSpot(): Pt;
/** The heart: the chamber's centre, facing north. */
export function heartSpot(): Spot;
/** The way down, and where the way up comes out: the sealed block's outer maze cell's centre, facing away from its door. */
export function mouthAt(world: Pick<World, 'base'>): Spot;
/** The five sleepers, each facing away from its wall. */
export function sleeperSpots(): readonly Spot[];
export interface Stirrer { x: number; z: number; crouched: boolean; sprinting: boolean; lantern: boolean }
/** How far a sleeper hears you: the crouch, walk or sprint reach, plus the lantern's. */
export function stirRadius(p: Stirrer): number;
/** One step of the sleepers' stir: each one within reach rises by STIR.rise·dt, each one out of it falls by STIR.fall·dt (not below 0). */
export function stirStep(levels: readonly number[], p: Stirrer, dt: number): number[];
/** The first sleeper at STIR.wake or more, or -1. */
export function woken(levels: readonly number[]): number;
/** The lantern's oil after `dt` s: it burns only while lit. */
export function oilStep(oil: number, lit: boolean, dt: number): number;
```
- A cell's world centre is `(BURROW_ORIGIN.x + cx·CONFIG.CELL, BURROW_ORIGIN.z + cy·CONFIG.CELL)`.
- **The links:** each path move, the branch's moves from path cell 24, path cell 31 `(0, -17)` to chamber `(0, -18)`, and the chamber's four inner sides.
- **`isBelow`:** `|x − BURROW_ORIGIN.x| < 60 && z < BURROW_ORIGIN.z + 20 && z > BURROW_ORIGIN.z − 100`.

- [ ] **Step 1: Write the tests** (Review Focus 4):
  - **The shape:**
    - `burrowCells().length` is 39, and no two cells are the same;
    - path cell 24 is `(2, -12)`, and the branch's last cell is `(5, -12)`;
    - path cell 31 is `(0, -17)`;
    - from cell 0, a walk over `linked` reaches all 39 cells;
    - cell 0's only link is to cell 1, its north neighbour.
  - **Closed:**
    - for every cell and each of its four sides, there is either a link or a wall from `burrowWalls()` at that side's centre;
    - there is never both;
    - no two walls share a centre.
  - **The boxes:**
    - `burrowBoxes(-1000, 0)` holds `boxAt(-1000, 2, 'x')` (the start's south side) and `boxAt(-998, 0, 'z')` (its east side);
    - every box from `burrowBoxes(x, z)` lies within 8 m of (x, z).
  - **The spots** (±1e-9):
    - `burrowStart()` is `{ x: -1000, z: 0, yaw: 0 }`;
    - `upSpot()` is `{ x: -980, z: -48 }`;
    - `heartSpot()` is `{ x: -998, z: -74, yaw: 0 }`;
    - `sleeperSpots()[0]` is `{ x: -992, z: -17.1, yaw: Math.PI }`.
  - **`isBelow`:**
    - true at every cell's centre and at `upSpot()`;
    - false at `(0, 0)`, at `GARDEN_SPOT`, and at every cell centre of `createWorld(1)` (sample the corners and the middle).
  - **`mouthAt`,** for seeds 1, 2 and 3:
    - it is the centre of `world.base.sealed.outside` (±1e-9);
    - it faces away from `sealed.inside`'s centre;
    - its cell is not in the yard.
  - **The stir:**
    - `stirRadius` is 1.5 crouched, 3.5 walking and 9 sprinting; crouched with the lantern, 4.5; walking with it, 6.5;
    - a sleeper 1.0 m from a crouched player: `stirStep([0], …, 1.4)` is `[1.4]` (±1e-9), and `woken` of it is −1; 0.2 s more gives 1.6, and `woken` is 0;
    - out of reach, `[1]` after 2 s is `[0]`, and never less;
    - **Getting past `sleeperSpots()[0]`,** with `x` from −996 to −988 in 0.05 s steps:
      - crouched along the far wall (`z = -16 + 1.35`, which is 2.45 m off), the stir stays 0;
      - crouched along the cell's centre line (`z = -16`, 1.1 m off) at 1.8 m/s, it peaks at 1.2 or less and never wakes;
      - walking along the far wall at 4 m/s, it peaks at 1.35 or less and never wakes;
      - walking along the centre line at 4 m/s, it wakes (`woken` is 0).
  - **The oil:** `oilStep(90, true, 1)` is 89, `oilStep(90, false, 1)` is 90, and `oilStep(0.5, true, 1)` is 0.
- [ ] **Step 2: Implement.** Pure, with no randomness. Import `boxAt` from `core/wallBoxes` and `cellCenter` from `core/grid`. Use `CONFIG.CELL`, and `CONFIG.WALL_T` through `boxAt`.
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/burrow.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the burrow's fixed cave off the grid: its path, walls and boxes, sleepers, stir and oil".

### Task 3: The movies out: endings 1 to 8, and 20

**Files:**
- **Fill:** `src/story/scenes/endingsOut.ts`.
- **Test:** create `tests/story/scenesEndingsOut.test.ts`.

**Interfaces:** `ENDINGS_OUT_SCENES: Scene[]`, one scene each. Every one has:
- `letterbox: true` and no `card` cue;
- its last cue a `fade` to 1 that is over by its `length`;
- `length` no more than `MOVIE_CAP[id]`.

Each `At` names only the anchors its `movieSite` gives (`exit`, `beyond`, `heart` and `burrow`) or places (`{ place, slot }`). The lines below are pinned word for word.

| id | length | Anchors | The shots | Lines (t, who, text) | Cues |
|---|---|---|---|---|---|
| end1 | 14 | exit, beyond, crowd | From 3 m behind the door, the crowd walks from `exit` fwd 1 to fwd 30 (t 1). Cut at 7 to a wide shot from beyond, looking back at the door. | 3, `{ crowd: 0 }`, 'All of us. Every one.'; 8, `'you'`, 'Grass. Wind. A road somewhere past the hill.' | `beyond` 'on' at 0; `crowd` sound at 1; fade to 1 at 12 over 2 |
| end2 | 15 | exit, beyond, crowd | The crowd walks out as in end1 (t 0–6). Cut at 6 to the base's hatch (`{ place: 'cage', slot: 0 }`), from 4 m off and 2 m up. | 2, `{ crowd: 0 }`, "Keep walking. Don't look back."; 9.5, null, 'Hello? Is anyone up there?' | `beyond` 'on' at 0; `hatch` sound at 7.5; fade to 1 at 13 over 2 |
| end3 | 14 | exit, crowd | Outside the open door, looking in: nobody comes. Cut at 6 to the huts (`hut1`, 6 m off, 2.2 m up). | 2, `{ crowd: 0 }`, 'Whoever built these huts stayed too, once.'; 8, `'you'`, 'Then we stay. All of us.' | `doorOpen` at 0; fade to 1 at 12 over 2 |
| end4 | 15 | exit, beyond, crowd | Hollis cast at `exit` fwd 1.5, facing back in (turn π); the crowd walks past him out. His face, then at 9 he turns and walks out (a mark to fwd 20). | 3, `'hollis'`, 'I did this once. Stayed, so the rest could go.'; 7, `'hollis'`, 'Keep the fire lit. Someone always comes.' | `beyond` 'on' at 0; fade to 1 at 13 over 2 |
| end5 | 16 | exit, beyond | Behind you as you walk the landing and the slope, alone. | 3, `'you'`, "The road's paved. There are lights where there was a field."; 8, `'you'`, 'How long was I in there?' | `beyond` 'on' at 0; fade to 1 at 14 over 2 |
| end6 | 16 | exit, beyond | It opens black. The campfire at night, empty but for Hollis, cast at slot 0 and filmed with `atFace` from across the fire. Cut at 7.5 to the landing beyond the exit door, from `beyond`, looking back at the door, with nobody in frame. | 1.5, `'hollis'`, 'The first of us ended this way too. One by one, and then quiet.'; 5, `'hollis'`, 'And the maze never leaves a place empty.'; 9.5, null, 'Hello? The road was right here a minute ago.'; 12, null, 'Is somebody in there?' | fade to 1 over 0 at 0; fade to 0 over 1.5 at 0.5; `fire` at 0.5; `beyond` 'on' at 7.5; `lights` 0.6 over 1 at 7.5; `doorOpen` at 13; fade to 1 at 14 over 2 |
| end7 | 18 | heart, burrow | The heart from 3 m, 1.6 m up. Cut at 9 to the campfire: Rook cast at slot 0 and Mara at slot 1, facing each other. | 1.5, null, '"Come and find me!"'; 6, `'you'`, "It's gone quiet. All of it."; 11, `'rook'`, '…Who are you?'; 13.5, `'mara'`, "I don't know. I don't know anyone." | `heart` 'alive' at 0; `shot` at 4; `heart` 'dead' at 4.2; `lights` 0.3 over 3 at 4.5; fade to 1 at 16 over 2 |
| end8 | 20 | exit, beyond, crowd | You walk out past the crowd. Cut at 6 to the house's door from 4 m (`exit` fwd 13, right 8, 1.6 m up). | 10, null, 'Have you seen them?' | `beyond` 'on' and `house` 'lit' at 0; `house` 'door' and `doorOpen` at 8; fade to 1 at 13 over 1.5; `shot` at 17 |
| end20 | 30 | heart, burrow, exit, beyond, crowd | The heart (0–10). Cut at 10 to the house: Hollis cast at `exit` fwd 11, right 9, walking to its door (fwd 12.5, right 10.5). Cut at 20 to the door line: the crowd walks out from t 20. | 1.5, `'hollis'`, "Come and find me. That was always the game."; 5, `'hollis'`, "I'm here. I'm sorry it took so long."; 12.5, `'hollis'`, 'I brought them back to you.'; 16, null, '…There you are.'; 22.5, `'you'`, 'Look. The roots are letting go.' | `heart` 'alive' at 0, then 'given' at 7 with `glow` at 7; `beyond` 'on' and `house` 'door' at 10; `murmur` at 16; fade to 1 at 27.5 over 2.5 |

- **The house:** its prop cues have `at: { ref: 'exit', fwd: 13, right: 12, turn: -Math.PI / 2 }`, on the flat landing (16 m) and wide of the stand's arcs (8.6 m at most).
- **end20 has no `shot` cue.** Ending 20 fires nothing.
- **end6 follows spec 10.6.**
  - It plays only after `lastBullet()`'s black and shot (Task 9), so it starts black and lifts it only on its own first frames.
  - It has no `shot` cue: the shot was the black's.
  - It never films you, the gun, a shot or a body. Hollis tells how the first people ended (its reveal), and a stranger's voice at the door is the maze taking someone in your place.
  - Ending 2's stranger is different: one who arrives at the hatch after you walk out.

- [ ] **Step 1: Write the tests:**
  - **The table:** for each id, `SCENES` holds it, and its length, `letterbox`, lines (who and text, in order) and named cues are as in the table. end20 has no `shot` cue.
  - **end6** (Review Focus 1):
    - `sceneFrame(end6, 0, A).fade` is 1;
    - it has no `shot` cue and no line by `'you'`;
    - its cast is exactly `['hollis']`, and it has no crowd;
    - no camera key's `eye` or `look`, and no mark, has the ref `'player'`.
  - **The end:** the last `fade` cue has `to` 1 and `t + over ≤ length`, and `sceneFrame(scene, scene.length, A)` has `fade` 1.
  - **`checkScene`:** each is fault-free with a probe whose anchors come from a sample site. The site is `movieSite(n, createWorld(1), cue, E)`, with:
    - cue `{ heart: heartSpot(), burrow: burrowStart() }` for 7 and 20;
    - `E` holding five of the cast in `out` and two in `stayed`;
    - `blocked` false.
  - **No line is lost:** with the sample site, `sceneFrame` at each line's `t` shows that line.
- [ ] **Step 2: Implement.** Copy the camera and mark style of `scenes/act34.ts`, and use `atFace` for a camera's `look` at a face.
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/scenesEndingsOut.test.ts tests/story/scene.test.ts tests/ip-names.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the exit and final endings' movies: all out, a stranger arrives, the huts, Hollis's stay, alone, a stranger taken in your place after the last bullet, the heart, the maker, and giving it back".

### Task 4: The movies in: endings 9 to 19, and the sites of 17 and 19

**Files:**
- **Fill:** `src/story/scenes/endingsIn.ts`.
- **Modify:** `src/story/beats/newcomers.ts` and `src/story/beats/husks.ts` (each ending cue gains its site).
- **Test:** create `tests/story/scenesEndingsIn.test.ts`, and modify `tests/story/newcomers.test.ts` and `tests/story/husks.test.ts`.

**Interfaces:** `ENDINGS_IN_SCENES: Scene[]`, with the same rules as Task 3. The lines are pinned.

| id | length | Anchors | The shots | Lines (t, who, text) | Cues |
|---|---|---|---|---|---|
| end9 | 14 | places | The campfire: Rook at slot 0, Mara at slot 1 and Ivo at slot 2. At 9, Mara turns away (a mark, `face` away from the fire). | 2, `'rook'`, 'We ask the maze to take what we know of them.'; 6, `'rook'`, 'It always listens.' | `fire` at 0; `blaze` at 7; fade to 1 at 12 over 2 |
| end10 | 11 | site | From just behind you (fwd −1, 1.7 m up), looking at `site` 1.4 m up. Cut at 3 to the healer: Juno cast at `{ place: 'healer', slot: 0 }`, filmed with `atFace`. | 4, `'juno'`, 'A touch, and a name goes. Then the next one.' | `flash` (cue and sound) at 1.5 over 0.8; fade to 1 at 9 over 2 |
| end11 | 14 | site | Looking at `site` (your own Husk) from 1.5 m. | 3.5, `'you'`, 'A bicycle shop by the river. My name over the door.'; 8, `'you'`, 'I was riding home in the rain, and the road turned the wrong way.' | `flash` at 2 over 1; fade to 1 at 12 over 2 |
| end12 | 15 | places | Hollis cast at `player` fwd 1.6, turn π, facing you. | 1, `'hollis'`, 'A cleaning rag. Twenty brass ends. My initials in the cloth.'; 5.5, `'hollis'`, 'The gun in that box. I carried it in. A long time ago.'; 10, `'hollis'`, "I came in to bring someone home. I can't remember who." | fade to 1 at 13.5 over 1.5 |
| end13 | 13 | site, burrow | Looking at `site` (the hole) from the player. Fade to 1 at 4.5 over 1, then cut at 5.5 to the burrow: from `burrow` fwd 3, 1.2 m up, looking at a sleeper at `burrow` fwd 6, right 1.1. Fade to 0 at 5.6 over 1. | 2, `'you'`, 'It went into the ground. Into the roots.'; 8, `'you'`, "They're grown here." | `hatch` at 1; `burrow` 'on' and `sleeper` 'asleep' at 5.5; `breath` at 7; fade to 1 at 11 over 2 |
| end14 | 18 | site, garden | Up the wall's face from `site`: eye at fwd −1.5, from 1.6 m up at t 0 to 28 m at 5, looking at the wall 1.4 m above the eye. Then a turn up to the sky at 6.5. Fade to 1 at 6 over 1. Cut at 7.5 to straight down on `garden` from 42 m (look at `garden` fwd 0.01, 0 up). Fade to 0 at 7.6 over 1.5. | 9.5, `'you'`, "It's a garden. The whole maze is somebody's garden." | `garden` 'on' at 7.5; fade to 1 at 16 over 2 |
| end15 | 14 | places | Night at the east gate (`gateE` slot 0, from 4 m inside, 1.8 m up): the `roots` prop over the gate in stage 6's unburnt state. Cass cast 2 m inside. | 4, `'cass'`, "The walls. They're coming in."; 8, `'cass'`, 'It hurts. Whatever we burnt, it felt it.' | `lights` 0.5 over 0.5 at 0; `timber` at 2; `slab` at 5; fade to 1 at 12 over 2 |
| end16 | 13 | places | The campfire: Sol cast at slot 0, filmed with `atFace` from slot 1's side. | 2, `'sol'`, "There. Doesn't that feel lighter?"; 6.5, `'you'`, 'Lighter. What was I carrying?' | `fire` at 0; fade to 1 at 11 over 2 |
| end17 | 13 | site, crowd | Kneeling by `site` (fwd −1.6, 1.0 m up), looking at it 0.3 m up. The crowd is one, at `site`, `rows` 1, motion `'lie'`. | 2, `{ crowd: 0 }`, 'Is this still the Fernmouth road?'; 6.5, `'you'`, 'Fernmouth. I know that name.' | `breath` at 0.5; fade to 1 at 11 over 2 |
| end18 | 14 | places | Dawn at the north gate: Oren cast at `{ place: 'gateN', slot: 0 }`, looking out, filmed from the maze side. | 2, `'oren'`, 'Three nights out there, and it let you walk back.'; 7, `'oren'`, "It isn't hunting you. It wants you to stay. It asked me the same, once." | `bell` at 0.5; fade to 1 at 12 over 2 |
| end19 | 16 | site | The campfire at dusk: Dace at slot 0 and Sol at slot 1; `husk21` 'standing' at `site`, filmed past Dace. | 1.5, `'dace'`, 'Twenty-one. I counted it twice.'; 6, null, '…I used to sit by this fire.'; 10, `'sol'`, 'Who is that? Why does it know me?' | `murmur` at 5.5; fade to 1 at 14 over 2 |

- **`beats/newcomers.ts`:** the ending cue becomes `{ kind: 'ending', n: 17, site: { site: { x: at.x, z: at.z, yaw: Math.atan2(c.player.x - at.x, -(c.player.z - at.z)) }, crowd: [<the newcomer's id>] } }`. Nothing else in the beat changes.
- **`beats/husks.ts`:** the ending cue becomes `{ kind: 'ending', n: 19, site: { site: twentyFirstSpot() } }`.

- [ ] **Step 1: Write the tests:**
  - **The table, the end, `checkScene` and no lost line,** as in Task 3. The sample sites are:
    - `{ site: { x: 4, z: 4, yaw: 0 } }` for 10, 11, 13 (with `burrow: burrowStart()`), 14 (with `garden: GARDEN_SPOT`) and 19;
    - for 17, that plus `crowd: ['tove']`;
    - for the rest, `{}`.
  - **end14 never looks down on the maze:** between t 0 and 7.5, every frame's look point is at or above its eye's height minus 0.5.
  - **The cues' sites:**
    - the newcomer test's ending step cues exactly one `{ kind: 'ending', n: 17, site }`, with `site.crowd` the newcomer and `site.site` at its cell's centre;
    - the twenty-first's Look cues `{ kind: 'ending', n: 19, site: { site: twentyFirstSpot() } }`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/scenesEndingsIn.test.ts tests/story/newcomers.test.ts tests/story/husks.test.ts tests/story/scene.test.ts tests/ip-names.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the base's endings' movies, 9 to 19, and the newcomer's and the twenty-first's movie sites".

### Task 5: The deep props, within budget

**Files:**
- **Create:** `src/render/deepProps.ts` and `src/story/garden.ts`.
- **Modify:** `src/render/storyProps.ts`.
- **Test:** create `tests/render/deepProps.test.ts` and `tests/story/garden.test.ts`, and modify the `storyProps` suite.

**Interfaces:**
- **`storyProps.ts`** (a small hunk):
  - `Kind` gains `'burrow' | 'sleeper' | 'heart' | 'house' | 'garden' | 'sap'`;
  - `Look` and `Glow` are exported as types;
  - `Look` gains `shadow?: false`, and a body with it does not cast a shadow;
  - `LOOKS` spreads `...DEEP_LOOKS`.
- **`deepProps.ts`:**
  ```ts
  /** The six deep props' looks, by state. None has a light; the burrow and the garden cast no shadow. */
  export const DEEP_LOOKS: Record<'burrow' | 'sleeper' | 'heart' | 'house' | 'garden' | 'sap', Record<string, Look>>;
  /** Each look's triangle cap (Review Focus 3). */
  export const DEEP_TRIS = { burrow: 4000, garden: 3000, house: 800, heart: 600, sleeper: 400, sap: 300 } as const;
  ```
  - **`burrow`,** state `'*'`:
    - a box of `CONFIG.WALL_T` by `WALL_LENGTH` by `BURROW_WALL_H` at each of `burrowWalls()`;
    - one floor slab and one roof slab over the bounds;
    - two thin, low-segment roots on each wall;
    - all in root browns, in local metres: a prop at `BURROW_ORIGIN` with yaw 0 stands on `burrowBoxes`;
    - `shadow: false`.
  - **`sleeper`:**
    - `'asleep'`: a curled, lying Husk shape from a few boxes and low spheres, in root greys;
    - `'stirring'`: the same with the head raised.
  - **`heart`:**
    - `'alive'`: a knot of roots round a pale core, with a pale gold glow (size 2.2);
    - `'given'`: the same with no core and a dim glow;
    - `'dead'`: grey, with no glow.
  - **`house`:**
    - `'dark'`: a small cottage, with walls, a roof and a shut door;
    - `'lit'`: the same with a warm window glow;
    - `'door'`: the door open, a dark standing figure in it, and the window glow.
  - **`garden`,** state `'*'`: drawn from `gardenPlan()`, with a grass square, the hedges as boxes 2 m high, the beds as low boxes and a centre tree. `shadow: false`.
  - **`sap`,** state `'weeping'`: a root arching from the ground with three pale beads, and a small pale glow (size 0.8).
- **`garden.ts`** (pure):
  ```ts
  export interface Rect { x0: number; z0: number; x1: number; z1: number }
  /** The garden the maze grew from (ending 14's top view), in local metres round its centre: 36 m square. */
  export function gardenPlan(): { size: 36; hedges: readonly Rect[]; beds: readonly Rect[]; gate: Rect; tree: { x: 0; z: 0; r: number } };
  ```
  - **The outer hedge** rings the square, but for a 3 m `gate` in the middle of its south side (+z).
  - **At least two inner rings,** each with one gap, set so the path winds.
  - **Six beds,** and a tree of radius 2 at the centre.

- [ ] **Step 1: Write the tests:**
  - **The caps** (Review Focus 3): for every state of every deep prop, `mergeParts(look.parts())` gives one geometry whose `position.count / 3` is at most `DEEP_TRIS[prop]`.
  - **No light, no texture:**
    - no look in `DEEP_LOOKS` has `light` or `fire`;
    - `burrow['*'].shadow` and `garden['*'].shadow` are false;
    - `src/render/deepProps.ts` loads no texture: its source has no `TextureLoader` and no `CanvasTexture`.
  - **The burrow stands on its boxes:** the merged burrow geometry's bounds in x and z equal the walls' extents from `burrowWalls()` and `boxAt` within 0.6 m.
  - **The house** at `{ ref: 'exit', fwd: 13, right: 12 }` resolved from `exitSites(createWorld(1).exit)` stands at least 1 m from every Husk place of `standLayout` for that world: the house is 4 m wide, so its centre is at least 3 m from each place.
  - **`storyProps`:** showing `{ id: 'burrow', state: 'on', … }` makes one mesh with `castShadow` false, and showing `heart` `'alive'` adds a glow and no light.
  - **The garden:**
    - every bed lies inside the square and overlaps no hedge;
    - there are six beds and the tree is at (0, 0);
    - on a 0.5 m raster, a walk from the gate's centre reaches within 2.5 m of the tree without crossing a hedge;
    - the straight line from the gate to the tree crosses at least two hedges.
- [ ] **Step 2: Implement.** Use `part`, `box` and `mergeParts` from `render/props`, as the keepsakes do.
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/render/deepProps.test.ts tests/story/garden.test.ts tests/render/storyProps.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck` (use the `storyProps` suite's real path). Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): the deep props: the burrow, its sleepers and heart, the maker's house, the garden from above and the sap root, each one draw within budget".

### Task 6: Following a Husk home: ending 13

**Files:**
- **Create:** `src/story/homing.ts`.
- **Fill:** `src/story/beats/home.ts`.
- **Test:** create `tests/story/homing.test.ts` and `tests/story/homeBeat.test.ts`.

**Interfaces:**
```ts
// src/story/homing.ts
/** The night's last stretch when the Husks walk home (s), how often one is sent again, and how near counts as home. */
export const HOMEWARD = 45;
export const HOME_EVERY = 3;
export const HOME_REACH = 1.2;
/** How near you must be when it sinks, and how long after it the ending comes. */
export const FOLLOW_NEAR = 14;
export const FOLLOW_AFTER = 1.5;
/** How long 'Go down after it' stands at the hole. */
export const SUNK_FOR = 20;
/** The modes that mean a Husk has had the player: one that was in any of them tonight has seen you. */
export const SEEN_MODES: ReadonlySet<HuskMode> = new Set(['chase', 'flush', 'search']);
/** Whether the Husks are walking home: night, from CONFIG.NIGHT - HOMEWARD, until CONFIG.FINAL.holdAt (a held night stops it). */
export function homeward(tp: TimePoint): boolean;
export interface HomeWatch {
  day: number;
  seen: Set<number>;
  sentAgo: Map<number, number>;
  sunk: Set<number>;
  pending: { x: number; z: number; left: number } | null;
}
export function newHomeWatch(): HomeWatch;
/**
 * One step: a new night clears the watch; every Husk in SEEN_MODES is marked seen. While homeward, each Husk not sunk
 * and not in LURE_DEAF's modes (chase, flush, stunned, flee) is sent home (`home` cue) when it was never sent, or
 * HOME_EVERY s ago; one within HOME_REACH of home is sunk (`sinkHusk` cue). A sunk Husk not seen, with the player out of
 * the base within FOLLOW_NEAR, sets `pending` at its home. Returns the pending spot once its FOLLOW_AFTER is up, else null.
 */
export function homeStep(w: HomeWatch, c: Pick<StoryCtx, 'tp' | 'dt' | 'husks' | 'player'>, homes: readonly Pt[], out: StoryCue[]): Pt | null;
// src/story/beats/home.ts
export const FEN_TIP = 'Fen said they all go home before dawn. Keep behind one, out of its sight.';
export const GOING_HOME = 'A Husk going home';
export function homeBeat(deep: DeepState): Beat;   // 'deep.home'
```
- **`homes`** are `huskHomes(c.world).map(cellCenter)`, worked out once per world.
- **The beat:**
  - **When `homeStep` gives a spot:**
    - **with 13 not in the book:** it cues `{ kind: 'ending', n: 13, site: { site: { x, z, yaw }, burrow: burrowStart() } }`, where `yaw` faces from the player to the spot;
    - **with 13 in the book:** `deep.sunk = { x, z, left: SUNK_FOR }`, and no cue.
  - **`deep.sunk`'s `left`** counts down by `dt`, and it goes back to null at 0.
  - **Fen:**
    - while `homeward` and `remembers(flags, 'fen')`, the HUD target (no objective) is `{ x, z, label: GOING_HOME }`, at the nearest unseen, unsunk Husk within 30 m;
    - the first such step with no `fen.track` flag sets it and toasts `FEN_TIP`.

- [ ] **Step 1: Write the tests.** `world = createWorld(1)`, `H = homes[3]`, Husk 3 in `'patrol'`, night `t` 110, and the player out of the base.
  - **`homeward`:** false at night `t` 104.9, true at 105, true at 147.9, false at 148, and false by day.
  - **Sent home:** with Husk 3 at H + (10, 0), a step cues `{ kind: 'home', id: 3, at: H }`. The next steps send nothing until 3 s have passed, then send it again.
  - **No send for a chaser:** a Husk in `'chase'` gets no `home` cue.
  - **Followed:** with Husk 3 at H + (1.0, 0) and the player at H + (8, 0):
    - the step cues `{ kind: 'sinkHusk', id: 3 }`;
    - over the next 16 steps of 0.1 s, `homeStep` returns H exactly once, and the beat cues exactly one `{ kind: 'ending', n: 13, site: { site: { x: H.x, z: H.z, yaw: -Math.PI / 2 }, burrow: burrowStart() } }`.
  - **Not followed:**
    - Husk 3 in `'search'` earlier the same night;
    - the player at H + (15, 0);
    - the player in the base;
    - each of these sinks it with no ending.
  - **A new night** clears `seen`, so the next night's follow counts.
  - **With 13 in the book:** the same follow sets `deep.sunk` to `{ x: H.x, z: H.z, left: 20 }` with no ending, and after 20.1 s more of steps `deep.sunk` is null.
  - **Fen:**
    - with `m.memfen` set, the first homeward step toasts `FEN_TIP` and sets `fen.track`;
    - no toast comes on a later night;
    - the HUD target is labelled `GOING_HOME`, at Husk 3.
  - **Without Fen:** no toast and no target, but the follow still gives 13.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/homing.test.ts tests/story/homeBeat.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the Husks walk home before dawn; follow one unseen to its burrow for ending 13, and Fen's tip".

### Task 7: Below: the way down, the sleepers, the oil, the way up and the heart (endings 10, 7 and 20)

**Files:**
- **Fill:** `src/story/beats/burrow.ts`.
- **Modify:** `src/story/beats/gunLine.ts` (the flight's way on, target and objective).
- **Test:** create `tests/story/burrowBeat.test.ts`, and add to `tests/story/gunLineBeat.test.ts`.

**Interfaces:**
```ts
// src/story/beats/burrow.ts
export const GO_DOWN_AFTER = { prompt: 'Go down after it', verb: 'Go down' } as const;
export const GO_DOWN_ROOTS = { prompt: 'Go down into the roots', verb: 'Go down' } as const;
export const CLIMB_UP = { prompt: 'Climb back up', verb: 'Climb' } as const;
export const SHOOT_HEART = { prompt: 'Shoot the first root', verb: 'Fire' } as const;
export const TOUCH_HEART = { prompt: 'Let Hollis touch the light', verb: 'Give' } as const;
export const PELL_WAY = "Pell's map has a way down into the roots, by the sealed zone.";
export const OIL_OUT = 'The lantern is dry.';
export const DOWN_REACH = 1.6;
export const HEART_REACH = 2.2;
/** The way down from the mouth: 13 in the book, and Pell's map or Hollis's memory (ending 20 open). */
export function mouthOpen(c: Pick<StoryCtx, 'book' | 'people'>): boolean;
export function burrowBeat(deep: DeepState, gun: () => GunLine | null): Beat;   // 'deep.burrow'
// src/story/beats/gunLine.ts (added)
export const BELOW_FLIGHT = 'Find the heart of the roots.';
/** The way down is known: 13 in the book and Pell remembers. */
export function wayDown(c: Pick<StoryCtx, 'book' | 'people'>): boolean;
```
- **Each step:** `deep.below = isBelow(c.player.x, c.player.z)`.
- **Above:**
  - **The uses:**
    - with `deep.sunk`, `goDown` at it, `GO_DOWN_AFTER`, reach 2, priority 3;
    - with `mouthOpen(c)`, `goDown` at `mouthAt(world)`, `GO_DOWN_ROOTS`, reach `DOWN_REACH`, priority 2;
    - neither is offered in a talk or while hidden.
  - **Pell:** the first step with `remembers(flags, 'pell')`, 13 in the book and no `pell.way` flag sets it and toasts `PELL_WAY`.
  - **On `goDown`:**
    - it cues `{ kind: 'place', spot: burrowStart() }`;
    - `oil = OIL_SECONDS`, the stir is all 0, the phase is `'below'`, and `deep.sunk = null`.
- **Below** (phase `'below'`):
  - **Each step:**
    - `oil = oilStep(oil, c.player.lantern === true, c.dt)`; the step it reaches 0, it toasts `OIL_OUT` once;
    - `stir = stirStep(stir, { ...c.player, lantern: c.player.lantern === true }, c.dt)`.
  - **When `woken(stir)` is `k ≥ 0`:** it cues `{ kind: 'ending', n: 10, site: { site: sleeperSpots()[k] } }`, and the phase becomes `'woken'`, which does nothing more.
  - **`rules`:** `{ holdNight: true, sleep: false, lantern: oil > 0 }`.
  - **`hud.meter`:**
    - `{ label: 'Stirring', value: max(stir) / STIR.wake }` while any stir is above 0;
    - else `{ label: 'Oil', value: oil / OIL_SECONDS }`;
    - `objective` and `items` are null.
  - **`props`:**
    - `{ id: 'burrow', state: 'on', x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z, yaw: 0 }`;
    - each sleeper `{ id: 'sleeper', key: 's<k>', state: stir[k] >= 0.5 ? 'stirring' : 'asleep', … }`, with yaw through `propYawFromScene`;
    - `{ id: 'heart', state: 'alive', … }` at `heartSpot()`.
  - **The uses:**
    - `climbUp` at `upSpot()`, `CLIMB_UP`, reach `DOWN_REACH`, priority 2;
    - at `heartSpot()`, reach `HEART_REACH`, priority 3:
      - `shootHeart` (`SHOOT_HEART`) when `gun()?.phase === 'flight'` and `bullets > 0`;
      - else `touchHeart` (`TOUCH_HEART`) when `deep.withHollis`, `endingOpen(c.book, 20)`, and `gun()` is null or in `'done'`.
  - **On `climbUp`:** it cues `{ kind: 'place', spot: mouthAt(world) }`, and the phase becomes `'above'`.
  - **On `shootHeart`:** it cues `{ kind: 'sound', id: 'shot', at: heartSpot() }`, then `{ kind: 'ending', n: 7, site: { heart: heartSpot(), burrow: burrowStart() } }`.
  - **On `touchHeart`:** it cues `{ kind: 'ending', n: 20, site: { heart: heartSpot(), burrow: burrowStart() } }`.
- **Out of the burrow by other means** (a scene's hand-back): the next step that finds `isBelow` false sets the phase to `'above'`, with no props, rules or meter.
- **`gunLine.ts`'s flight:**
  - every `fireLine(…, way)` passes `way = wayOut(flags) || wayDown(c)`;
  - **the target:**
    - `wayOut(flags)` keeps the exit door's;
    - otherwise it is `{ ...mouthAt(world) as x and z, label: 'The way down' }`;
    - while `deep.below` there is none;
  - **the objective:** `BELOW_FLIGHT` while `deep.below`, else as before.

- [ ] **Step 1: Write the tests** (Review Focus 4 and 5). Use stage 7's beat-test rig, with `world = createWorld(1)`.
  - **Down:**
    - with 13 in the book and `m.mempell`, a use list near `mouthAt(world)` holds `goDown` with `GO_DOWN_ROOTS`;
    - without 13, or with 13 and neither Pell nor 20 open, it doesn't;
    - with 13 and a book holding 1 to 19 (20 open), it does;
    - `goDown` cues exactly `[{ kind: 'place', spot: burrowStart() }]`.
  - **Pell's toast:** given once, with `pell.way` set.
  - **Below, quiet:**
    - at `burrowStart()` crouched, dark, for 10 s of 0.1 s steps, the rules have `holdNight` true, `sleep` false and `lantern` true, and nothing is cued;
    - the meter reads Oil at 1.
  - **The oil:**
    - lit for 90.1 s of 0.1 s steps, `lantern` becomes false, and `OIL_OUT` is toasted once;
    - unlit, the oil stays at 90.
  - **A sleeper wakes:** standing (not crouched) 1.0 m from `sleeperSpots()[0]` for 1.6 s of 0.1 s steps cues exactly one `{ kind: 'ending', n: 10, site: { site: sleeperSpots()[0] } }`, and later steps cue nothing.
  - **The meter** reads Stirring while near a sleeper.
  - **The way up:**
    - at `upSpot()`, the uses hold `climbUp`;
    - it cues `{ kind: 'place', spot: mouthAt(world) }`;
    - the next step at that spot has no burrow props and no `holdNight`.
  - **Props only below:** above, `props` has no burrow, sleeper or heart; below, it has the burrow, five sleepers and the heart.
  - **The heart, ending 7:**
    - with `gun()` giving a flight line with 19 bullets, the uses at `heartSpot()` hold `shootHeart` and not `touchHeart`;
    - `shootHeart` cues the `shot` sound, then `{ kind: 'ending', n: 7, … }`;
    - with 0 bullets there is no use;
    - with no line, there is no `shootHeart`.
  - **The heart, ending 20:**
    - with `deep.withHollis`, no line, and a book of 1 to 19, the uses hold `touchHeart`, and it cues exactly `[{ kind: 'ending', n: 20, site: { heart: heartSpot(), burrow: burrowStart() } }]`, with no `shot` sound;
    - with 18 endings, or without Hollis, or with a line in flight, there is no `touchHeart`.
  - **A sunk Husk:**
    - with `deep.sunk = { x: 5, z: 5, left: 20 }`, `goDown` with `GO_DOWN_AFTER` is offered within 2 m of (5, 5);
    - going down clears `deep.sunk`.
  - **The gun line:**
    - with no way out but 13 in the book and `m.mempell`, Ivo hit goes to flight, not trapped;
    - the flight's target is `{ x, z }` of `mouthAt(world)`, labelled 'The way down';
    - with `deep.below` true, the objective is `BELOW_FLIGHT` and there is no target;
    - stage 7's tests still pass.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/burrowBeat.test.ts tests/story/gunLineBeat.test.ts tests/story/gunLine.test.ts tests/ip-names.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): below the roots: the ways down and up, the sleepers and the oil, and the heart for endings 7 and 20".

### Task 8: The wall, the sap, three nights out, and Hollis's walk (endings 14, 16 and 18)

**Files:**
- **Create:** `src/story/deepSites.ts`.
- **Fill:** `src/story/beats/climb.ts`, `src/story/beats/sap.ts`, `src/story/beats/rest.ts` and `src/story/beats/giveBack.ts`.
- **Modify:** `src/story/director.ts` (a jump starts followers behind the player).
- **Test:**
  - create `tests/story/deepSites.test.ts`, `tests/story/climbBeat.test.ts`, `tests/story/sapBeat.test.ts`, `tests/story/restBeat.test.ts` and `tests/story/giveBackBeat.test.ts`;
  - add to `tests/story/director.test.ts`.

**Interfaces:**
```ts
// src/story/deepSites.ts
/** Kit's route: one cell east of the north gate's opening, 1.2 m into the yard, facing the north wall. */
export function climbSite(): Spot;    // o = insideGate(gateLines()[0], 0); { x: o.x + CONFIG.CELL, z: o.z + 1.2, yaw: 0 }
/** The sap root: placeSpot('forestEdge', 0), 2 m along its facing, or further in 0.5 m steps until 0.5 m clear of BASE_SOLIDS. */
export function sapSite(): Spot;
export const SITE_REACH = 1.6;
export const SAP_ARMED = 15;
// src/story/beats/climb.ts
export const CLIMB = { prompt: "Climb Kit's route", verb: 'Climb' } as const;
export const KIT_CHALK = 'Kit has chalked a way up the north wall, beside the gate.';
export function climbBeat(): Beat;   // 'deep.climb'
// src/story/beats/sap.ts
export const TASTE = { prompt: 'Taste the sap', verb: 'Taste' } as const;
export const DRINK = { prompt: 'Drink it all, and forget', verb: 'Drink' } as const;
export const SOL_NOTE = "Sol's note, in his own hand: 'The root by the forest edge. Don't.'";
export const SAP_TASTE = 'Pale sap beads on the root. It smells of rain, and of nothing at all.';
export function sapBeat(): Beat;     // 'deep.sap'
// src/story/beats/rest.ts
/** The dawns in a row greeted outside that make ending 18. */
export const REST_ROW = 3;
export function restBeat(): Beat;    // 'deep.rest'
// src/story/beats/giveBack.ts
export const ASK_HOLLIS = { prompt: 'Ask Hollis to come with you', verb: 'Ask' } as const;
export const HOLLIS_COMES = "I know the way down. I've been before.";
export const FOLLOW_GAP = 1.6;
export function giveBackBeat(deep: DeepState): Beat;   // 'deep.giveback'
```
- **`climb`:**
  - **The toast:** the first step with `remembers(flags, 'kit')` and no `kit.chalk` sets it and toasts `KIT_CHALK`.
  - **The use:** by day (`tp.phase === 'day'`), with Kit remembering, not in a talk: `climbWall` at `climbSite()`, reach `SITE_REACH`, priority 2.
  - **On `climbWall`:** it cues `{ kind: 'ending', n: 14, site: { site: climbSite(), garden: GARDEN_SPOT } }`, once a step.
- **`sap`:**
  - **With `remembers(flags, 'sol')`:**
    - the prop `{ id: 'sap', state: 'weeping', … }` stands at `sapSite()`;
    - the first such step with no `sol.note` sets it and toasts `SOL_NOTE`.
  - **The uses,** by day or dusk, not in a talk, at `sapSite()`, reach `SITE_REACH`:
    - `tasteSap` (`TASTE`, priority 1);
    - while armed, `drinkSap` (`DRINK`, priority 2) in its place.
  - **On `tasteSap`:** it cues `{ kind: 'say', who: null, text: SAP_TASTE }`, and arms for `SAP_ARMED` s, counted down by `dt`.
  - **On `drinkSap`** while armed: it cues `{ kind: 'ending', n: 16 }`.
- **`rest`:** on a `dawn` input, when `c.story.outRow === REST_ROW` and `!c.player.inBase`, it cues `{ kind: 'ending', n: 18 }`.
- **`giveBack`:**
  - **The use:** when `endingOpen(c.book, 20)`, Hollis is alive and in `c.poses` with an activity other than `'away'`, he is not already with you, and nobody is talking:
    - `askHollis` at his pose, `ASK_HOLLIS`, reach 2, priority 1 (over his talk, which is 0).
  - **On `askHollis`:** `deep.withHollis = true`, and it cues `{ kind: 'say', who: 'hollis', text: HOLLIS_COMES }`.
  - **While `withHollis`:**
    - `stage` is `[{ id: 'hollis', role: { kind: 'follow', spacing: FOLLOW_GAP } }]`;
    - above, the HUD target (no objective) is `{ x, z, label: 'The way down', mission: 'giveback' }` at `mouthAt(world)`.
  - **A `dawn` input** sets `withHollis` false.
- **`director.ts`:** a jump, whether `jump()` or a step longer than `JUMP`, makes each `follow` and `column` member start the next step just behind the player (`behind`), not at their last shown pose.

- [ ] **Step 1: Write the tests:**
  - **`deepSites`** (±1e-9):
    - `climbSite()` is `{ x: o.x + 4, z: o.z + 1.2, yaw: 0 }`, with `o = insideGate(gateLines()[0], 0)`;
    - it is in the yard (`isYard(worldToCell(x, z))`) and at least 0.5 m clear of every `BASE_SOLIDS` box;
    - for seeds 1, 2 and 3, the edge between its cell and the cell north of it is a wall in the day's `wallsAt`;
    - `sapSite()` is at least 0.5 m clear of every `BASE_SOLIDS` box, and within 4 m of `placeSpot('forestEdge', 0)`.
  - **`climb`:**
    - with `m.memkit`, one `KIT_CHALK` toast, with `kit.chalk` set;
    - by day at `climbSite()`, the uses hold `climbWall` with `CLIMB`;
    - at dusk, or without Kit, they don't;
    - the use cues exactly `[{ kind: 'ending', n: 14, site: { site: climbSite(), garden: GARDEN_SPOT } }]`.
  - **`sap`:**
    - without Sol, no prop and no use;
    - with `m.memsol`, the prop is shown and `SOL_NOTE` is toasted once;
    - taste cues the say line, and the use becomes `drinkSap`;
    - drink cues exactly `[{ kind: 'ending', n: 16 }]`;
    - 15 s after a taste with no drink, the use is `tasteSap` again;
    - `drinkSap` with nothing armed cues nothing.
  - **`rest`:**
    - a dawn with `outRow` 3, out of the base, cues exactly `[{ kind: 'ending', n: 18 }]`;
    - with `outRow` 2 or 4, or in the base, nothing.
    - In `makeBeats()` over a rig, three dawns greeted outside in a row give ending 18 on the third, after the feats have counted it.
  - **`giveBack`:**
    - with a book of 1 to 19, the uses at Hollis's pose hold `askHollis` with priority 1;
    - with 18 endings they don't;
    - the use cues the say and stages Hollis `follow` 1.6;
    - the HUD target is at `mouthAt(world)`;
    - a dawn input ends the follow.
  - **`director`:**
    - Hollis following at (0, 0), then the player placed at `burrowStart()`: the next step stands him within 2 m of the player;
    - a `hold` role is not moved by a jump.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/story/deepSites.test.ts tests/story/climbBeat.test.ts tests/story/sapBeat.test.ts tests/story/restBeat.test.ts tests/story/giveBackBeat.test.ts tests/story/director.test.ts tests/ip-names.test.ts tests/purity.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): Kit's climb (14), Sol's sap (16), three nights out (18), and Hollis comes with you for the true ending".

### Task 9: Into the run: the movies at every ending, and the player below

**Files:**
- **Create:** `src/game/below.ts`.
- **Modify:** `src/game/Game.ts` (hot) and `src/ui/overlays.ts` (`Blackout.clear`).
- **Test:** create `tests/game/below.test.ts`, and modify `tests/game/game.test.ts` and `tests/ui/overlays.test.ts`.

**Interfaces:**
```ts
// src/game/below.ts
/** The light below: the held night's, so the fog and far plane stay short (Decision 11). */
export const BELOW_LIGHT: TimePoint = { day: 1, phase: 'night', t: CONFIG.FINAL.holdAt };
/** The time of day to light the frame by: BELOW_LIGHT when the eye is below, else `fallback`. */
export function lightPoint(eye: Pt, fallback: TimePoint): TimePoint;
/** The player's collision: the burrow's below, the maze's elsewhere. */
export function stepBoxes(below: boolean, live: BoxSource): BoxSource;
// src/ui/overlays.ts, Blackout (added)
/** Ends the blackout at once: the veil is gone and `active` is false, and no work, `then` or fade back runs. For a black handed to a scene that starts black (ending 6). */
clear(): void;
```
- **`Game.ts`** (keep the hunk to these):
  - **`reachEnding(n, site?)`:**
    - nothing while the blackout is active or `movies.pending !== null`;
    - it ends the talk and closes the overlays, as today;
    - then, with `go = () => this.flow({ kind: 'story', n })`, it calls `movies.reach(n, () => this.ui.blackout.start(0, go, endingTitle(n), afterMovie(n)), movieSite(n, this.world, site))`;
    - when that is false, it does today's `blackout.start(CAUGHT_FADE_OUT, go, endingTitle(n))`.
  - **`onCaught()`:**
    - the same guard, `endTalk`, `closeOverlays` and `night.noteCaught()` as today;
    - the site is `catchSite(this.player, catcherView)`, where `catcherView` is `this.night.views().find((v) => v.id === this.night.catcher) ?? null`, taken before anything moves;
    - the movie of 10 runs `blackout.start(0, caught, DEATH_CAPTION, afterMovie(10))`, else today's fade.
  - **The own-Husk catch:** `this.reachEnding(11, catchSite(this.player, catcherView))`.
  - **`endRun(n, e)`:** `movies.reach(n, () => this.ui.blackout.start(0, win, null, afterMovie(n)), movieSite(n, this.world, undefined, e))`, else `win()` at once as today, where `win = () => this.flow({ kind: 'win', n, ending: e })`.
  - **`StoryParts`:** `reachEnding: (n, site) => this.reachEnding(n, site)`.
  - **The step:**
    - `const below = isBelow(this.player.x, this.player.z)`;
    - `boxes = stepBoxes(below, liveBoxSource(…))`;
    - while below, `night.step` is skipped (and its catch handling with it);
    - `night.sync(tp, below)`;
    - `if (input.lantern && rules.lantern) night.toggleLantern(tp.phase, below)`;
    - `if (!rules.lantern) night.lanternOn = false`;
    - after `stepMap`, `if (below) this.ui.holdMap(true)`.
  - **The draw:** `skyAt(lightPoint(shot ? { x: shot.cam.x, z: shot.cam.z } : this.player, this.beyondShown ? ENDING_LIGHT : tp))`.
  - **Ending 6** (spec 10.6). `lastBullet()` stays as stage 7 has it up to the shot (cut to black, `endTalk`, `closeOverlays`, silence, `shot`). Only its `end` part changes, to `() => this.afterLastBullet()`:
    ```ts
    /** Ending 6 after its black and its one shot: the first time, its movie, then the end screen over black; else the end screen at once, as stage 7 has it. */
    private afterLastBullet(): void {
      const end = () => this.flow({ kind: 'story', n: 6 });
      if (!this.storySystem.movies.reach(6, () => this.ui.blackout.start(0, end, null, afterMovie(6)), movieSite(6, this.world))) return end();
      this.ui.blackout.clear();     // end6's first frame is already black (fade to 1 over 0 at t 0): nothing of the world shows
      this.cutscene.startNext();    // in this same tick, before the next draw
    }
    ```
    The movie never lifts the black before the shot, since `end` runs only after it (`END_AFTER`).

- [ ] **Step 1: Write the tests:**
  - **`below.ts`:**
    - `lightPoint(burrowStart(), tp)` is `BELOW_LIGHT`;
    - `lightPoint({ x: 0, z: 0 }, tp)` is `tp`;
    - `stepBoxes(true, live)` is `burrowBoxes`, and `stepBoxes(false, live)` is `live`.
  - **`game.test.ts`** (the rig as stage 7's Task 7 has it, with `game.cutscene.play` spied):
    - **Ending 13, first time** (Review Focus 1): a probe beat cues `{ kind: 'ending', n: 13, site: S }`.
      - `play` was called with `{ id: 'end13', site: S }`, and the blackout is not active;
      - `game.cutscene.onDone('end13', false, [])` starts the blackout with fade-out 0, caption `endingTitle(13)` and opts `{ cut: true, stay: false }`;
      - `finish()` records 13 in the book and reloads.
    - **Ending 13 again:** with 13 in the book, `play` is not called, and the blackout starts with `CAUGHT_FADE_OUT` as today.
    - **A catch, first time:** a caught step calls `play` with `'end10'` and a site at the catching Husk, and `noteCaught` ran once. `onDone('end10', true, [])` starts the black with `DEATH_CAPTION`.
    - **The exit, first time:** `endRun(2, E)` calls `play` with `'end2'` and `site.crowd` equal to `E.out`. Its `onDone` starts the black with `{ cut: true, stay: true }`, and `finish()` shows the end screen with `endingNo` 2.
    - **No second ending:** while `'end13'` is pending, a cue for 9 starts nothing.
    - **Ending 6, first time** (Review Focus 1). The rig's fake `Blackout` gains `clear()`, which records the call and makes `active` false. A probe beat pushes `{ kind: 'lastBullet' }` once.
      - **Before `finish()`:** everything is as stage 7's test pins it (the cut, `stay`, no caption, silence, no story sound), and `play` was not called.
      - **`finish()`** (the shot, then `end`):
        - the played story sounds are exactly `['shot']`, and the shot came before `play`;
        - `play` was called once, with `{ id: 'end6', site: movieSite(6, world) }`;
        - `clear` was called once, and `game.cutscene.filming()` is true.
      - **`onDone('end6', false, [])`** starts the black with fade-out 0, caption null and `{ cut: true, stay: true }`. Its `finish()`:
        - shows the end screen with `endingNo` 6 and `retry` false;
        - clears the slot;
        - leaves `r.endings` ending with `{ n: 6, … }`.
    - **Ending 6 again:** with 6 in the book, stage 7's path holds exactly: `finish()` shows the end screen, `play` and `clear` are never called, and the blackout stays active.
  - **`overlays.test.ts`:**
    - after `start(1.5, w, null, { cut: true, stay: true })` and stepping past it, `clear()` makes `active` false and the veil's opacity 0;
    - nothing more runs on later steps;
    - `clear()` on an idle blackout does nothing.
    - **Below** (Review Focus 4): place the player at `burrowStart()`.
      - Ten steps walking south keep `z ≤ 2 - 0.3 - CONFIG.PLAYER.radius + 1e-6`;
      - `night.step` is not called;
      - the last `holdMap` call is `true`;
      - by day, `input.lantern` lights the lantern;
      - with the story's rules spied to `lantern: false`, a step puts it out, and `input.lantern` doesn't light it;
      - 50 steps below with every system run without a throw.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `nice -n 19 npx vitest run tests/game/below.test.ts tests/game/game.test.ts tests/game/story.test.ts tests/ui/overlays.test.ts --maxWorkers=2 && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(game): every ending's movie plays the first time before its black (ending 6's after its shot), and the player walks the burrow below".

### Task 10: The audit: every trigger on its own, the chains to 20, and the stage's gate

**Files:**
- **Test:** create `tests/story/endingTriggers.test.ts`.
- **Modify:** nothing in `src`, unless a row below fails. Then fix the trigger in its own module, keeping the fix small, and say so in the commit.

**Interfaces:** none. The test uses `StoryRig` (`tests/story/harness.ts`) for the beats, and the pure functions directly. `book(...ns)` builds a book holding those endings.

- [ ] **Step 1: Write the tests** (Review Focus 2 and 5):
  - **Each trigger on its own.** Each row starts from a fresh rig or a pure call, with only the ending's needs in the book, and gives exactly that ending:

    | n | The trigger |
    |---|---|
    | 1 | `exitEnding`: twenty hits on Husks 0..19 (stage 6, scenario A) |
    | 2 | `exitEnding`: a miss, then hits on 0..18 (scenario C) |
    | 3 | `exitEnding`: `asked = 'agreed'` (scenario D) |
    | 4 | `exitEnding`: hits on 1..19, then stay (scenario H) |
    | 5 | the gun line: Ivo hit with the way known, the exit panel won, your Husk down, `leaveAlone` |
    | 6 | the gun line: Ivo hit with no way out and no way down: `{ kind: 'lastBullet' }` after `TRAPPED_SECONDS`, with no `ending` cue and no scene cue from the beat (its movie comes only from `Game.afterLastBullet`, Task 9) |
    | 7 | the burrow beat: book(9, 13), a flight line with bullets, at the heart, `shootHeart` |
    | 8 | `exitEnding`: scenario E with book(7, 12) |
    | 9 | the gun box: the known password's `wrongCode` done |
    | 10 | `runFlow({ kind: 'caught' })` gives the ending-10 actions, `catchEnding(1, false)` is 10, and a sleeper woken below cues 10 |
    | 11 | `catchEnding(OWN_HUSK, false)` is 11 |
    | 12 | the old camp: the bundle given to Hollis |
    | 13 | the home beat: a Husk followed home unseen |
    | 14 | the climb beat: with Kit remembering, by day, `climbWall` |
    | 15 | the root walls: a decoy's burn finished |
    | 16 | the sap beat: with Sol remembering, taste, then drink |
    | 17 | the newcomers beat: out of the base, within reach of the newcomer |
    | 18 | the rest beat: the third dawn in a row outside |
    | 19 | the twenty-first: book(11), the dusk count's Look |
    | 20 | the burrow beat: a book of 1 to 19, Hollis with you, no gun, at the heart, `touchHeart` |

  - **A need missing gives nothing:**
    - **7:** no `shootHeart` use without a flight line; with no 13 in the book, no way down is offered;
    - **8:** scenario E with book(7) gives 2;
    - **19:** with no 11, no twenty-first comes to the count;
    - **20:** with each one of endings 1 to 19 left out in turn:
      - `endingOpen(book, 20)` is false;
      - `giveback` is not open;
      - there is no `askHollis` use and no `touchHeart`.
  - **The movies:**
    - for each n from 1 to 20, `sceneFor(movieOf(n))` exists, its length is at most `MOVIE_CAP`, and its last cue is a fade to 1;
    - `movieOf(6)` is `'end6'`: it starts black (fade 1 at t 0), has no `shot` cue and no `'you'` line, and only end7 and end8 of all the movies have a `shot` cue.
  - **The chains** (spec 10.4 and 17):
    - start from book `{}`;
    - in the order 10, 11, 12, 13, 14, 15, 16, 17, 18, 9, 19, 1, 2, 3, 4, 5, 6, 7, 8, assert `endingOpen(book, n)` is true just before adding each;
    - then `endingOpen(book, 20)` is true, `giveback` is open, and with Hollis asked and taken down, the burrow beat offers `touchHeart`, which cues ending 20.
    - **The orders that must fail:** 7 before 13 or 9, 8 before 7 or 12, and 19 before 11 are each refused by `endingOpen`.
- [ ] **Step 2: Fix** whatever row fails, in its own module, and keep each fix small.
- [ ] **Step 3: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, and the build writes `dist/`.
- [ ] **Step 4: Commit** with the message "test(story): the endings audit: each of the twenty triggers on its own, and the chains through to the true ending".

## Self-review notes

- **Spec coverage:**
  - **5.5, the history** (the child, the maker, Hollis, the first root):
    - the heart's "Come and find me!", ending 7;
    - the maker's question, ending 8;
    - Hollis's lines and the walk out, ending 20.
    - Tasks 3 and 7.
  - **5.7, the burrow:**
    - the sleepers, the noise and light, and the oil: Tasks 2 and 7;
    - about five minutes: about 140 m of path, at the crouch's 1.8 m/s with the waits;
    - no save: `holdNight` and no `sleep` (Task 7);
    - dying below is 10: Task 7;
    - the phone budgets: Tasks 5 and 9.
  - **6.3, the links:**
    - Fen → 13: Task 6, a tip and a target, not a gate;
    - Kit → 14 and Sol → 16: Task 8;
    - Oren → 18: the movie, Task 4;
    - Pell → 7: the mouth, Task 7;
    - Wren → 20: through the giveback chain;
    - Hollis → 4, 12 and 20: Tasks 3, 4 and 8.
  - **10.3:**
    - 7: Task 7;
    - 8's movie: Task 3;
    - 13: Task 6;
    - 14: Tasks 4 and 8;
    - 16: Task 8;
    - 17's check and movie: Tasks 4 and 10;
    - 18: Task 8;
    - 20: Tasks 7 and 8.
  - **"Ending 14 and the garden":** the generator is not changed, the top view is drawn for the movie (Task 5), and the route is one fixed place Kit shows you (Task 8).
  - **10.4 and 17, the chains:** Task 10.
  - **10.6, "Ending 6 is never shown. The screen goes black and you hear only the gunshot. Then the movie tells how the maze swallows a stranger to take your place.":**
    - the black and the gunshot are unchanged from stage 7's `lastBullet()`;
    - the movie comes after the shot (Task 9) and never shows you, the gun, a shot or a body (Task 3);
    - its reveal, how the first people ended, is Hollis's line (Task 3).
    - Decision 2.
- **Stage hand-offs met:**
  - **Stage 2:** ending 18's trigger at `outRow` 3, in Task 8.
  - **Stage 3:** ending 17 checked (Task 10), with its movie and site (Task 4).
  - **Stage 4:** the movies of 11 and 19 on their existing cues (Task 4), and following a Husk to `huskHomes` (Task 6).
  - **Stage 5:** Kit's climb on `remembers(flags, 'kit')`, Fen's tip on `'fen'` and Pell's way on `'pell'` (Tasks 6, 7 and 8); the movie of 12 (Task 4).
  - **Stage 6:**
    - the movie of 8 and each exit ending's movie (Task 3);
    - ending 15's movie, the walls coming into the base (Task 4).
  - **Stage 7:**
    - ending 7 on the gun line's flight (Task 7);
    - more blockers: dropped (Decision 18);
    - the movies after 5 and 9 (Tasks 3 and 4);
    - 6's after its black and shot (Tasks 3 and 9, Decision 2).
- **Types stay whole between waves.** Task 1 adds every shared name (the cues, `DeepState`, `GARDEN_SPOT`, the `StoryRules.lantern`, `NightFlow.send` and `sinkAway`), and Task 2 every burrow name, so each wave 2 lane compiles on its own.
- **Left for the master plan's end-to-end test:**
  - **In the browser:**
    - a first-time movie of each kind (13, 2 and 7), then the short card on a second 13;
    - ending 6 the first time: black from the first frame, only the shot, then its movie, with no frame of the world between the black and the movie;
    - the burrow walked end to end on Low, with its frame rate;
    - ending 14's top view;
    - whether another beat's scene queued while you are below hands you back out of the burrow (the burrow beat then counts you as above, which is safe).
  - **On a weak machine:** the burrow's first show builds its geometry once. If that hitch shows, warm it while the title idles, as `people/warm.ts` warms the places.
