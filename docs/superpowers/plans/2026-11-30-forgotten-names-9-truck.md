# The Maze of Forgotten Names, stage 9: the truck Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An old truck stands in the base, by the workshop.
- **The fix mission:**
  - Once Lio remembers (stage 5's `memlio`), he asks for two parts: a wheel lying in zone E and a battery lying in zone C.
  - You carry them back and fit them, and Lio and Ewan have her running by the next morning.
- **Lio drives.**
  - By day, you ask him, ride beside him, and he steers where you look.
  - He never drives at night, and he never takes her near a gate.
- **Learning to drive.** After your first ride, Lio offers a lesson: round three posts in the base, then back to her place. Pass it, and you can drive her yourself, at any hour.
- **Base only.** The walls stop her.
  - Drive her into a gate and she wedges there, with you on the maze side.
  - You can't get back into the base: with one gate held ajar by her, the base bars every gate against the Husks until dawn.
  - Nobody can free her from the maze side.
  - When night comes, you die: ending 10. Its reload from the dawn before is the way out.
- **Breaking things.** She smashes the wooden pieces she runs into, through stage 8's `ram` hook.
- **Night.** At night her engine draws the Husks to the gate nearest her.
- **Touch.** She drives with the same stick, look and Use, and Crouch hides while you sit in her.
- **Saves.** What is found, fitted and learned is kept in the save.

**Architecture:**
- **Pure, in `src/core`:** `truck.ts`, the truck's shape and its places:
  - its size and seats;
  - its bay;
  - the lesson posts;
  - the four gate mouths, and the rules the gate trap is made of.
- **Pure, in `src/story`:**
  - `truck.ts`: the parts and where they lie, the flags, `truckFixed` and `canDrive`, and the two mission rows;
  - `beats/truck.ts`: the beat for taking and fitting the parts, and its guide target.
- **Driving maths, in `src/game`:** `truckDrive.ts`, with no three:
  - speed and steering;
  - an oriented rectangle pushed out of the wall boxes;
  - the player pushed out of the truck;
  - the chase camera.
- **Render:**
  - `src/render/truck.ts`: `TruckView`, the truck in two looks, broken and fixed, and the lesson's posts, all on the base's own materials;
  - `storyProps.ts` draws the two parts.
- **The run, in `src/game`:**
  - `truck.ts`, a `RunSystem`, does the following:
    - your uses;
    - driving, Lio's driving, and the lesson;
    - the gate trap;
    - the night lure;
    - the ram;
    - the chase camera.
  - `Game.ts` builds it, keeps the player in the seat, and films from behind the truck while you sit in her.

**Tech Stack:** TypeScript, Vite, vitest and Three.js 0.187, with no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-maze-of-forgotten-names-design.md`, sections:
- 11.2 (the truck, base only, the gate trap, no driving at night);
- 6.5 (Lio is the only driver, and teaches you later);
- 10.3 (ending 10: shut out of the base at night);
- 3 and 15 (the truck's own touch controls; its handling is the builder's call);
- 9.2 #11 and 9.6 (the old truck is a request, and asks only for single story props).

Roadmap: `docs/superpowers/plans/2026-11-30-forgotten-names-roadmap.md`. It builds on:
- **Stage 5** (`…-5-memory-missions.md`):
  - `remembers` and `MEMORY_IDS`;
  - `memlio`;
  - `fragmentCell`;
  - `KEEPSAKE_PRIORITY` and `KEEPSAKE_GLOW`;
  - `barredCells`, exported;
  - the `held.<id>` pattern;
  - `MISSION_IDS` at 43.
- **Stage 8** (`…-8-breakables.md`):
  - `Game.breaks.ram`;
  - the `smash` trust event, which the ram charges inside stage 8;
  - the `work` staging layer.
- **Stage 6** (`…-6-exit.md`, which merges first). Treat these as existing by Task 7:
  - **Its Task 1:**
    - `'box'` sits after `'exit'` in `MISSION_IDS`, so there are 44 ids before this stage;
    - the re-cut chapter 3–4 rows, and `MissionDef.bookHint`;
    - `STORY_PROPS` gains `'roots'` and `'box'`;
    - `StoryUseKind` gains `burnRoot`, `openBox`, `lowerGun`, `walkOut` and `stayBehind`;
    - `endRun(n, e)` in `Game.ts`.
  - **Its Task 2:** the `'root'` breakable kind, with `truck: false`. Root walls are never rammed, and they lie in the maze anyway.
  - **Its Task 5:**
    - `InputFrame.fire`;
    - the Fire button and the `'aim'` set in `touchControls.ts`;
    - `GunHud` in `gameUi.ts`;
    - `lookOnly` in `player.ts`.
  - **Its Task 8:** the `roots` and `box` props in `storyProps.ts`.
  - **Its Task 9:**
    - `roots` on the break host;
    - the story parts `ignite`, `husks`, `huskDown` and `cut`;
    - the `armed` branch around the player's move call in `Game.update`. That call is `stepPlayer` today, and stage 6's plan names it `movePlayer`.

**Branch:** `feat/forgotten-names`, the master plan's one branch. Nothing is pushed until the master plan's end; never push to `main`.

**Hot files this stage touches:**
- `src/story/missions.ts`: Task 1 only, one import and one spread, `...TRUCK_DEFS`.
- `src/game/Game.ts`: Task 7 only, five small hunks, each placed away from stage 6's:
  - the import and the field;
  - the construction and push, at the constructor's end, just before its last `compileAll()`;
  - the `free` line, which holds the walk while seated; the move call itself is not touched;
  - the chase camera's branch in the draw;
  - the `silentSteps` line.
- **Untouched:** `main.ts`, `menus.ts`, `config.ts`, `journal.ts`, `cast.ts` and `styles.css`.

**Execution method (owner, 2026-11-30; see the roadmap):**
- **Where this stage runs:** wave 5 of the master plan, at the same time as stage 6.
  - Its lanes branch from `feat/forgotten-names` once stages 4, 5 and 8 have merged.
  - The stage merges after stage 6.
- **Subagents, as fast as possible, in four waves.** Each lane works in its own worktree, branched from `feat/forgotten-names`, and merges back in the order given.
  1. **Task 1** alone. It lays the shared ground, so every later lane compiles on its own:
     - the shape and places;
     - the flags and predicates;
     - the mission rows;
     - the use kinds and prop id;
     - the stub beat;
     - the `truck` interaction;
     - the `drive` staging layer.
  2. **Tasks 2, 3, 4 and 5** in parallel. Merge order: 2, 3, 4, 5.
  3. **Task 6:** the run system. It needs 2 and 3.
  4. **Task 7** last. It is built only after stage 6 has merged into `feat/forgotten-names`, so it is the stage's merge:
     - it merges Tasks 1–6 onto that branch;
     - it resolves the conflicts listed below;
     - it wires `Game.ts`;
     - it runs the gate.
- **Hot files, one owner each:** `story/missions.ts` is Task 1's, and `Game.ts` is Task 7's.
- **Shared files outside the hot list,** each edited by one task, in small hunks:
  - Task 1: `story/ids.ts`, `story/beat.ts`, `story/beats/index.ts`, `game/interact.ts`, `game/gameUi.ts` and `game/people.ts`.
  - Task 3: `render/storyProps.ts`.
  - Task 4: `story/truck.ts` (adding `partCell`) and `story/beats/truck.ts` (filling the stub). Both are new in Task 1, so no other lane touches them.
  - Task 5: `ui/touchControls.ts`.
- **Where stage 6 meets these files** (from its committed plan). Task 7 merges after it, and keeps both sides of each overlap:

  | File | Stage 6 | Stage 9 | At the merge |
  |---|---|---|---|
  | `story/ids.ts` `MISSION_IDS` | T1: `'box'` after `'exit'` (44) | T1: `'truck', 'drivelesson'` after `'oldcamp'` | Different lines. The count is 46; Task 1's tests use `indexOf`, so only the count changes. |
  | `story/ids.ts` `STORY_PROPS` | T1: `'roots', 'box'` | T1: `'part'` | Same line: keep all three. |
  | `story/beat.ts` `StoryUseKind` | T1: five kinds | T1: `partTake`, `partFit` | Same union: keep all. |
  | `story/missions.ts` (hot) | T1: the chapter 3–4 rows, the `box` row, `bookHint` | T1: one import and `...TRUCK_DEFS` after `...MEMORY_DEFS` | Different hunks. If the imports touch, keep both. |
  | `story/beats/index.ts` | T1: the root and box stubs; T7: council and exit replace `makeFinalBeats` | T1: `truckBeat()` after `oldCampBeat()` | Same list: keep all, with `truckBeat()` before the feats. |
  | `game/gameUi.ts` | T5: `readonly gun: GunHud` | T1: `useText`'s `truck` case | Different hunks. |
  | `render/storyProps.ts` | T8: the `roots` and `box` kinds and looks | T3: the `part` kind and looks | Same `Kind` union and `LOOKS` record: keep all. |
  | `ui/touchControls.ts` and `tests/game/touch.test.ts` | T5: the Fire button and the `'aim'` set | T5: `setDriving` | Different methods. `'aim'` hides Crouch by its set, and the inline style is apart from it. Keep both tests. |
  | `InputFrame` | T5: `fire` | Tasks 6 and 7 build frames | The test frames come from one helper, which gains `fire: false`. |
  | `game/Game.ts` (hot) | T1: `endRun`; T9: break host `roots`, story parts, the `armed` branch around the move call, `RunControl`'s `armed` | T7: the hunks listed under Hot files | Apart by placement: the construction sits at the constructor's end (not by the break host), and the walk is held through the `free` line (not the move call). |
  | `game/chapterStart.ts` | T9: `box.set`, `m.box`, the root and whisper flags | untouched | Task 4's chapter-start checks still hold: nothing marks `memlio`. |

  Run `node scripts/seeded-reference.mjs --write` if the `SEEDED` check moves.
- **Between merges,** suites outside a task's own list may fail. Each task runs only its own tests and `npm run typecheck`, and the "watch it fail" step may be skipped for speed.
- **No review while building.** The stage ends with Task 7's `npm test && npm run typecheck && npm run build`.
- **There is no manual browser step.** The browser check and the frame-rate check on Low move to the master plan's end-to-end test.

## Global Constraints

- **Pure layers.** `src/core`, `src/people` and `src/story` stay pure (`tests/purity.test.ts`): no three, no DOM, and randomness only through `rngFor`. `src/game/truckDrive.ts` imports no three either. It may take a type from `render/scene.ts` with `import type`.
- **Flags.** A flag is lower-case letters, digits and dots, at most 40 characters. Every new one passes `isFlagName`:
  - `held.wheel` and `held.battery`;
  - `part.wheel` and `part.battery`;
  - `rode.lio`.
- **Saves keep their shape.** Everything the truck keeps lives in the people block's flags, so there is no new save field.
  - The save version stays 4.
  - The `shiftwall.*` keys are unchanged.
  - A save from before this stage, and every chapter start, has a broken truck, because nothing sets `memlio` for them.
  - Where the truck stands is never saved. A load, a death or a dawn puts her back in her bay.
- **Never burn weak machines** (spec 2 and 17):
  - **No new light**, and no new material program. The truck and the posts wear `baseMaterials()`, and the parts wear storyProps' plain and glow materials. All of these are built before the run starts.
  - **Everything in the scene by the constructor's end.** The truck's view and its posts group are in the scene when `Game`'s constructor ends. The posts are hidden.
  - **A rebuild only when the look changes.** Only the truck's own small mesh set is ever rebuilt, and only when its look changes: once, the morning she is fixed.
  - **Light parked.** At most 3 draws when parked, under 1,500 triangles, and 1 more draw for the posts, only during a lesson.
- **The base stays the base.** The truck never crosses into the maze, except for the jammed pose of the gate trap.
- **Every new action works by tap or click,** through Use. The stick drives, and the look drag turns the view. There are no new keys.
- **The player reads English** (spec 12):
  - **No retired words:** none of "runner", "cage", "three rules" or "Shiftwall" in anything the player reads (stage 3's scan).
  - **No banned names:** nothing `tests/ip-names.test.ts` bans, such as "keeper(s)", "glade", "homestead" or a capitalised "The Box".
- **Hot files:** before editing one, run `git log -3 --oneline -- <file>`. If it has moved since the lane branched, rebase and keep each hunk small.
- **The repo is public.** No secrets, local paths or usernames in commits.
- **The review comes after the whole master plan,** not after each task.

## Review Focus

1. **Low stays light.**
   - The truck is at most 3 draws parked, in either look, and under 1,500 triangles. It carries no light, and only the base's material instances.
   - The posts are 1 draw, and they draw only during a lesson.
   - Test: Task 3.
2. **Only Lio drives until you learn.**
   - The truck's use offers its acts in this order:
     1. `drive`, with `m.drivelesson`;
     2. `lesson`, while that card is open;
     3. `ride`;
     4. `look`.
   - `lesson` and `ride` need the day, and Lio ready within 25 m.
   - The lesson card opens only after a first ride (`rode.lio`).
   - Test: Task 1 (the predicates and rows) and Task 6 (the anchors).
3. **The truck stays in the base, and stone never gives.**
   - In 2,000 random steps she never overlaps a wall box.
   - Reversing never takes her out of the base.
   - Lio stops 8 m short of any gate ahead.
   - Test: Task 2 (the fuzz) and Task 6 (reversing and Lio).
4. **The gate trap is spec 11.2's: you can't get back in, and night kills you (ending 10).**
   - **The jam:** driving her forward through a gate wedges her in it, puts you on the maze side, and bars the base.
   - **No way back in:** while the base is barred, walking in by any of the four gates is refused, and nothing frees her from outside.
   - **The gates close on her:** at closing, the base drags her in from inside so the gate can shut. The bar holds until dawn.
   - **Night:** barred and outside at night t ≥ 20, `die()` is called once. That is a catch, so ending 10.
   - **The way out:** the reload from the dawn before. Her place and the bar are never saved, so the reloaded run has her in her bay.
   - Test: Task 6, and Task 7 (`die` is the catch, so ending 10).
5. **Ram, lure and save go through the agreed hooks.**
   - **The ram:** `ram` is called at 2.5 m/s or more, with the lead circle at 1.6 m along and r 1.6.
   - **The lure:** at night while you sit in her, `lure` is called every 6 s at the nearest gate's outer point, radius 60, with nearest false.
   - **The save:** what is found, fitted, ridden and learned survives a dawn save and a load, as flags.
   - Test: Task 6 (ram and lure), Task 4 (saves) and Task 7 (the wiring).

## Decisions (where the spec leaves a choice; Claude's calls)

**The fix mission**
1. **Two parts, both story props in the maze.** The truck needs no stores, which keeps to spec 9.6.
   - The wheel lies 2–4 cells from zone E's dead tree.
   - The battery lies 2–4 cells from zone C's collapsed arch.
2. **The two mission rows sit right after `oldcamp`**, as chapter 2 requests from Lio:
   - **`truck`** needs `memlio`, and opens the next morning;
   - **`drivelesson`** needs `truck` and the flag `rode.lio`, and opens at once.
3. **Fitting happens at the truck, with no one there.** When the second part is in, `truck` is done, and Lio and Ewan each gain `storyStep`. She is fixed from the next morning, when a toast says so.

**Who drives, and how**
4. **Lio drives where you look.**
   - You sit beside him.
   - He turns the truck toward the way the view faces.
   - Forward on the stick or W makes him go at 5 m/s, and back slows him, then reverses at 2 m/s.
   - The view does not turn with the truck while he drives, so he settles on your heading.
5. **Your own driving is direct.**
   - Forward and back are the throttle, and left and right are the steering.
   - The view turns with the truck, so the chase camera stays behind her.
6. **A chase camera while you sit in her.**
   - It orbits 7.5 m behind her, by your yaw and pitch, and looks at her centre at 1.6 m.
   - It pulls in, to 2.5 m at least, when a wall is in the way.
   - Its fov is `VIEW_FOV`. The player's eye stays in the seat.
7. **Lio is hidden while he drives.** He is staged `hidden` on a new `drive` layer, at the driver's seat.
   - After a ride, he stands idle by the driver's door until he is out of view, then goes back to his day.
   - The layers are laid in the order `[work, drive, story, scene]`.
8. **Lio drives only by day** (phase `day`), never at dusk or night. When dusk comes, a ride or a lesson ends with his dusk line.
9. **Who can take the wheel.**
   - **Lio:** on stage, not asleep, away or hurt, alive, and within 25 m of the truck's centre.
   - **You:** once you have learned (`m.drivelesson`), at any hour.
10. **The lesson:**
    - Pass within 5 m of the posts at (0, 30), (30, 0) and (0, -30), in that order.
    - Then stop within 3.5 m of the bay, at under 0.3 m/s.
    - Getting out, the gate trap and dusk all end it, with no pass. You can ask again.

**The gate trap**
11. **The jam.**
    - **When it happens:** while you drive forward, the point where the cab meets the bed (0.8 m ahead of her centre) crosses the base's edge. That can only happen in a gateway.
    - **Where she ends up:** set straight in the gateway, her cab in the maze cell and her bed in the base.
    - **Where you end up:** on the maze side, 3 m out, facing her.
    - **The base is barred** (spec 11.2: "you can't get back into the base"). The in-world reason, in the jam's toast: with one gate held ajar by her, the base bars all four gates from inside against the Husks, and opens none of them to anyone before dawn.
      - **How it works:** a runtime `barred`, set at the jam and cleared only at dawn. It is never saved.
      - **What it blocks:** while it is set, a walk from outside the base to inside is refused. You go back to where you stood at the end of the last step, with a toast at most once in 10 s.
      - **What it doesn't block:** a jump of more than 2 m (a scene or a reload placing you) is not a walk, so it is not refused.
      - **What you see:** the gate leaves keep the clock's pose. The bar is a rule at the base's edge, and its toast says so.
12. **No freeing her from outside.**
    - With her jammed there is no truck use, and nothing you do outside moves her.
    - **At the gates' closing** (dusk t ≥ 45, or any later step): any truck within 8 m of a gate mouth is dragged back to her bay from inside, so the gate can shut. That includes a jammed one, so the leaves never close through her. The bar holds: you are still outside.
13. **Night kills you.** Barred, outside the base, at night with t ≥ 20, you die once. That is `act({ kind: 'catch' })`, so ending 10.
    - The night's first 20 s leave room to be caught the ordinary way first.
    - Ending 10's reload from the dawn before is the way out. Her place and the bar are runtime only, so the reloaded run has her in her bay and every gate open.
14. **Backing out never leaves the base:** a reverse that would take her tail past the base's edge is a bump.
15. **Lio never jams.** When the point 8 m ahead of the nose is outside the base, he brakes to a stop. Near a gate he says "Not through there. She won't fit.", once until he has turned away.

**Collision, people and breaking**
16. **The truck is a 6.0 × 2.8 m rectangle** against the live wall boxes (the separating-axis test).
    - Any push stops her.
    - A push that cannot clear her puts her back where she was.
    - A bump at more than 1.5 m/s sounds `story('slab')` at most once a second.
17. **You are pushed out of her rectangle** after each step.
    - If the walls then push you back into her, you go back to where you stood at the end of the last step.
    - That is what makes the jammed truck a plug in her own gateway, whatever the bar says.
18. **People stop her.** If someone on stage stands in the leading half of her rectangle, grown by 0.4 m, the step is undone and she stops.
    - The toast is "You stop short of Cass." or "Lio brakes for Cass.", at most once in 5 s per person.
    - Backing away is never stopped.
19. **The ram.** At 2.5 m/s or more she calls `ram` with a circle of r 1.6:
    - centred 1.6 m ahead of her centre, going forward;
    - 1.6 m behind it, reversing.
    - Stage 8 decides what breaks and what it costs, whoever drives. Solid footprints still stop her.

**Night, sound and saves**
20. **The night lure.** At night, while you sit in her, every 6 s she calls `lure` at the outer point (2 m out) of the gate nearest her, radius 60, with nearest false. The first call comes on the first step.
21. **Sound: one-shots only.** There is only the bump. The engine's hum is left to the audio pass. The soundscape's grind voices are never borrowed.
22. **Saves:** flags only, as the Global Constraints say. A death mid-carry puts the part back where it lay, as a keepsake does.

**Leaving and getting out**
23. **Getting out** stops her at once. You are set down, in the first of these places that is clear of every box:
    1. by your door, 2 m out from her centre line at the seat;
    2. by the other door;
    3. 0.6 m behind her tail.
    - If none is clear, you stay in, and the toast is "No room to get out here."
24. **A jump ends the drive.** If the player is more than 2 m from the seat at the start of a step (a scene, a sleep or a reload moved them), the drive ends with no set-down.
25. **At dawn** she is back in her bay, the jam and the shut-out are cleared, and Lio is let go.

**Touch**
26. **Touch while seated.**
    - `TouchSource.setDriving(true)` hides the Crouch button with an inline `display: none`, because `.touch-button` sets `display: flex`, so `hidden` would not work.
    - Lantern, Journal and Pause stay.
    - The stick is throttle and steering, the look drag turns the view, and Use reads "Get out".

**What is not built:** hauling wrecks or stores (the truck never reaches the maze), an engine sound, spinning wheels, and Lio seen at the wheel.

## Tasks

### Task 1: The foundation: the shape and places, the flags and rows, and the shared hooks

**Files:**
- **Create:**
  - `src/core/truck.ts`;
  - `src/story/truck.ts`, without `partCell`, which is Task 4's;
  - `src/story/beats/truck.ts`, a stub.
- **Modify:**
  - `src/story/ids.ts`:
    - `MISSION_IDS` gains `'truck', 'drivelesson'` right after `'oldcamp'`;
    - `STORY_PROPS` gains `'part'`.
  - `src/story/beat.ts`: `StoryUseKind` gains `'partTake' | 'partFit'`.
  - `src/story/missions.ts` (hot):
    - `import { TRUCK_DEFS } from './truck';`
    - `...TRUCK_DEFS,` right after `...MEMORY_DEFS,`.
  - `src/story/beats/index.ts`: `truckBeat()` after stage 5's `oldCampBeat()`, before `...makeFeatBeats()`.
  - `src/game/interact.ts`: the `truck` interaction.
  - `src/game/gameUi.ts`: `useText` reads it, and `USE`'s key list excludes `'truck'`.
  - `src/game/people.ts`: the `drive` layer.
- **Test:**
  - create `tests/core/truck.test.ts` and `tests/story/truck.test.ts`;
  - modify these:
    - `tests/story/ids.test.ts`;
    - `tests/story/missions.test.ts`;
    - `tests/story/beats.test.ts` (the beat ids, if listed);
    - `tests/game/gameUi.test.ts`;
    - `tests/game/people.test.ts`.
  - Also fix any index-based row in `tests/story/missionBoard.test.ts` that the two new rows shift.

**Interfaces:**
- **In `src/core/truck.ts`** (pure; imports only `CONFIG`, `Dir` and `DIRS`):
  ```ts
  export interface TruckPose { x: number; z: number; yaw: number } // yaw 0 faces -z; forward (sin yaw, -cos yaw), right (cos yaw, sin yaw)
  export type TruckAct = 'drive' | 'ride' | 'lesson' | 'out' | 'look';
  export type Seat = 'driver' | 'passenger';
  export const HALF_L = 3.0;      // half her length: the nose is at +3.0 along
  export const HALF_W = 1.4;      // half her width
  export const TRUCK_JOIN = 0.8;  // where the cab meets the bed, along
  export const SEAT_ALONG = 1.4;
  export const SEAT_SIDE = 0.5;   // driver at -0.5 (left), passenger at +0.5
  export const DOOR_SIDE = 2.0;   // where you are set down, either side
  export const TRUCK_REACH = 3.0; // the cab's use reach
  export const TRUCK_HOME: Readonly<TruckPose> = { x: -32, z: 44, yaw: 0 };
  export function truckPoint(p: TruckPose, along: number, side?: number): { x: number; z: number };
  export function truckCorners(p: TruckPose): [{ x: number; z: number }, { x: number; z: number }, { x: number; z: number }, { x: number; z: number }]; // front-left, front-right, rear-right, rear-left
  export const seatOf = (p: TruckPose, s: Seat) => truckPoint(p, SEAT_ALONG, s === 'driver' ? -SEAT_SIDE : SEAT_SIDE);
  export const doorSpot = (p: TruckPose, s: Seat) => truckPoint(p, SEAT_ALONG, s === 'driver' ? -DOOR_SIDE : DOOR_SIDE);
  export const FIT_POINT: Readonly<{ x: number; z: number }>; // truckPoint(TRUCK_HOME, 3.6): her open bonnet
  export const LESSON_POSTS: readonly { x: number; z: number }[]; // (0, 30), (30, 0), (0, -30)
  export const POST_REACH = 5;
  export const BAY_REACH = 3.5;
  export const BAY_STOP = 0.3;
  /** The base's edge, at the outer walls' centre line: half of its 35 cells. */
  export const YARD_EDGE: number; // CONFIG.CELL * 35 / 2 = 70
  export const outOfYard = (x: number, z: number): boolean => Math.abs(x) > YARD_EDGE || Math.abs(z) > YARD_EDGE;
  export interface GateMouth { x: number; z: number; ox: number; oz: number; yaw: number } // (ox, oz) points out; yaw faces out
  export const GATE_MOUTHS: Readonly<Record<Dir, GateMouth>>;
  export function nearestGate(x: number, z: number): Dir;
  export const JAM_IN = 0.8;      // a jammed truck's centre, this far inside the mouth
  export const SHUT_OUT_OUT = 3.0; // where you stand after the jam, this far outside it
  export function jamPose(g: Dir): TruckPose;
  export function shutOutSpot(g: Dir): TruckPose; // facing her
  export function gateOuter(g: Dir): { x: number; z: number }; // the mouth + out × 2
  export const TRUCK_RULES: {
    readonly shutOutAt: 20; readonly lureEvery: 6; readonly lureRadius: 60; readonly lioReach: 25; readonly lioLook: 8;
    readonly ramSpeed: 2.5; readonly ramLead: 1.6; readonly ramR: 1.6; readonly gateClear: 8; readonly personGrow: 0.4;
    readonly jumpEnds: 2; readonly lioSpeed: 5; readonly lioReverse: 2;
  };
  export function wrapAngle(a: number): number; // into (-π, π]
  ```
- **In `src/story/truck.ts`** (pure; this task leaves `partCell` out):
  ```ts
  export type PartId = 'wheel' | 'battery';
  export const PARTS: readonly PartId[] = ['wheel', 'battery'];
  /** Where each part lies: SECTORS index and landmark slot. */
  export const PART_PLACE: Readonly<Record<PartId, { zone: number; slot: number }>> = { wheel: { zone: 4, slot: 0 }, battery: { zone: 2, slot: 1 } };
  export const heldPart = (p: PartId): string => `held.${p}`;
  export const fittedPart = (p: PartId): string => `part.${p}`;
  export const RODE = 'rode.lio';
  export const PART_REACH = 1.6;
  export const FIT_REACH = 3.0;
  export const PART_PRIORITY = 2; // KEEPSAKE_PRIORITY's
  export type Flags = Readonly<Record<string, number>>;
  /** Fixed from the morning after `truck` was done. */
  export function truckFixed(flags: Flags, day: number): boolean;
  export function canDrive(flags: Flags): boolean; // m.drivelesson set
  export const TRUCK_DEFS: readonly MissionDef[];  // [truck, drivelesson]
  ```
- **The two rows:**
  - **`truck`:**
    - `{ kind: 'request', chapter: 2, beat: 11, title: 'Lio: the old truck', stars: 3 }`;
    - objective: 'Find a wheel near the dead tree in zone E and a battery near the collapsed arch in zone C, and bring them to the truck by the workshop.';
    - `where: { kind: 'zone', label: 'Zone E · the dead tree; zone C · the collapsed arch' }`;
    - `when: 'By day', outcomes: [], needs: ['memlio'], opens: 'morning', who: 'lio', reward: 'Lio drives the truck'`.
  - **`drivelesson`:**
    - `{ kind: 'request', chapter: 2, beat: 11, title: 'Lio: a driving lesson', stars: 2 }`;
    - objective: 'Ask Lio for a driving lesson: round the three posts, then back to her place by the workshop.';
    - `where: { kind: 'base', label: 'The truck, by the workshop', at: 'workshop' }`;
    - `when: 'By day', outcomes: [], needs: ['truck', 'flag:rode.lio'], opens: 'now', who: 'lio', reward: 'You can drive the truck'`.
- **`beats/truck.ts`:** `truckBeat(): Beat` (id `'truck'`), with an empty `step`. Task 4 fills it.
- **`interact.ts`:** `Interaction` gains `{ kind: 'truck'; act: TruckAct; prompt: string; verb: string }`.
- **`gameUi.ts`:** `useText` returns `{ prompt, verb }` for `truck`, as it does for `break` and `story`.
- **`game/people.ts`:**
  - `StageLayer = 'scene' | 'story' | 'work' | 'drive'`;
  - `staged` starts with `drive: null` too;
  - `poses` lays the layers in the order `[work, drive, story, scene]`.

- [ ] **Step 1: Write the tests:**
  - **Shape** (`tests/core/truck.test.ts`, ±1e-9):
    - `truckPoint(TRUCK_HOME, 3)` is `{ x: -32, z: 41 }`, and `truckPoint({ x: 0, z: 0, yaw: Math.PI / 2 }, 3, 1)` is `{ x: 3, z: 1 }`;
    - `truckCorners(TRUCK_HOME)` is `[(-33.4, 41), (-30.6, 41), (-30.6, 47), (-33.4, 47)]`;
    - `seatOf(TRUCK_HOME, 'driver')` is (-32.5, 42.6), and `'passenger'` is (-31.5, 42.6);
    - `doorSpot(TRUCK_HOME, 'driver')` is (-34, 42.6), and `'passenger'` is (-30, 42.6);
    - `FIT_POINT` is (-32, 40.4);
    - `LESSON_POSTS` is `[(0, 30), (30, 0), (0, -30)]`.
  - **The base's edge:**
    - `YARD_EDGE` is 70;
    - `outOfYard(69.9, 0)` is false, and `outOfYard(70.1, 0)` and `outOfYard(0, -70.1)` are true.
  - **The gates:**
    - `GATE_MOUTHS.N` is `{ x: 0, z: -70, ox: 0, oz: -1, yaw: 0 }`;
    - `E` is `{ x: 70, z: 0, ox: 1, oz: 0, yaw: π/2 }`;
    - `S` is `{ x: 0, z: 70, ox: 0, oz: 1, yaw: π }`;
    - `W` is `{ x: -70, z: 0, ox: -1, oz: 0, yaw: -π/2 }`.
    - For each gate, the mouth is the midpoint of the cell centres of `edgeCells(createWorld(1).base.gateEdges[d])`.
  - **`nearestGate`:** `(-32, 44)` gives `'S'`, and `(5, -60)` gives `'N'`.
  - **The jam's places:**
    - `jamPose('N')` is `{ x: 0, z: -69.2, yaw: 0 }`, and `jamPose('E')` is `{ x: 69.2, z: 0, yaw: π/2 }`;
    - `shutOutSpot('N')` is `{ x: 0, z: -73, yaw: π }`, and `shutOutSpot('W')` is `{ x: -73, z: 0, yaw: π/2 }`;
    - `gateOuter('S')` is (0, 72);
    - for every gate, `truckPoint(jamPose(g), TRUCK_JOIN)` is the mouth.
  - **`wrapAngle`:** `wrapAngle(3 * Math.PI / 2)` is `-π/2`, and `wrapAngle(-Math.PI)` is `π`.
  - **Flags and predicates** (`tests/story/truck.test.ts`):
    - `isFlagName` holds for `heldPart` and `fittedPart` of both parts, and for `RODE`;
    - `truckFixed({ 'm.truck': 3 }, 3)` is false, `(…, 4)` is true, and `({}, 9)` is false;
    - `canDrive({ 'm.drivelesson': 5 })` is true, and `canDrive({})` is false;
    - `SECTORS[4].landmarks[0].name` is `'dead tree'`, and `SECTORS[2].landmarks[1].name` is `'collapsed arch'`, as `PART_PLACE` assumes.
  - **The rows:**
    - `TRUCK_DEFS` equals the two rows above, field by field;
    - `missionStatus('truck', { 'm.memlio': 2 }, 2)` is not `'open'`, and on day 3 it is `'open'`;
    - `missionStatus('drivelesson', { 'm.memlio': 2, 'm.truck': 4 }, 5)` is not `'open'`;
    - with `'rode.lio': 5` added, it is `'open'` on day 5.
  - **The ids** (`ids.test.ts`). Positions are found with `indexOf`, so stage 6's `'box'` moves nothing here:
    - `MISSION_IDS` has 45 ids on this lane's base. It becomes 46 at Task 7's merge, after stage 6's `'box'`;
    - `indexOf('truck')` is `indexOf('oldcamp') + 1`, and `indexOf('drivelesson')` is `indexOf('truck') + 1`;
    - the last five are unchanged;
    - `STORY_PROPS` contains `'part'`.
    - Stage 5's own `slice` checks are left as they are. Stage 6's merge moves them, and this stage's ids come after the slices.
  - **The graph** (`missions.test.ts`): the rows follow `MISSION_IDS` order, and every need names an earlier row. This is the existing check, which now covers the two new rows.
  - **`useText`** of `{ kind: 'truck', act: 'drive', prompt: 'Drive the truck', verb: 'Drive' }` is `{ prompt: 'Drive the truck', verb: 'Drive' }`.
  - **The layers** (`people.test.ts`):
    - someone staged on `drive` alone stands where `drive` says;
    - on `work` and `drive`, they stand where `drive` says;
    - on `drive` and `story`, where `story` says;
    - staged `hidden` on `drive`, they are not on stage;
    - `stage('drive', null)` lets them go.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/core/truck.test.ts tests/story/truck.test.ts tests/story/ids.test.ts tests/story/missions.test.ts tests/story/missionBoard.test.ts tests/story/beats.test.ts tests/game/gameUi.test.ts tests/game/people.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(truck): the truck's shape, places and gate rules, its flags and two mission rows, the truck use and the drive layer".

### Task 2: Driving maths

**Files:**
- **Create:** `src/game/truckDrive.ts`.
- **Test:** create `tests/game/truckDrive.test.ts`.

**Interfaces:**
```ts
import type { StoryCam } from '../render/scene';
export interface TruckState extends TruckPose { speed: number } // m/s along her forward; negative is reversing
export interface DriveInput { throttle: number; steer: number }  // each -1..1; steer > 0 turns right (yaw grows)
export const DRIVE = { max: 7, reverse: 3, accel: 3, brake: 8, coast: 2, wheelbase: 3.6, steer: 0.6, substep: 0.25 } as const;
export function nextSpeed(speed: number, throttle: number, dt: number): number;
export function yawRate(speed: number, steer: number): number; // speed / wheelbase × tan(steer × DRIVE.steer)
/** The smallest move that takes her rectangle out of `b` (the separating-axis test over her two axes and the box's two), or null when they don't overlap. */
export function rectBoxPush(p: TruckPose, b: WallBox): { x: number; z: number } | null;
/** The boxes around her: `src` asked at her nose, centre and tail, each box once. */
export function truckBoxes(p: TruckPose, src: BoxSource): WallBox[];
export function overlapsTruck(p: TruckPose, boxes: readonly WallBox[], slack?: number): boolean; // slack 0.01
export function stepTruck(t: TruckState, input: DriveInput, dt: number, src: BoxSource): { bumped: boolean };
export function pushOutOfTruck(p: TruckPose, x: number, z: number, r: number): { x: number; z: number };
/** Whether (x, z) lies in her rectangle grown by `grow`: all of it, or only its front (along ≥ 0) or rear (along ≤ 0) half. */
export function inTruck(p: TruckPose, x: number, z: number, grow: number, half?: 'all' | 'front' | 'rear'): boolean;
export const CHASE = { dist: 7.5, lookY: 1.6, base: 0.3, minElev: 0.05, maxElev: 1.2, minDist: 2.5, gap: 0.3 } as const;
export function chaseCam(p: TruckPose, yaw: number, pitch: number, src: BoxSource): StoryCam;
```
- **`nextSpeed`:**
  - throttle > 0:
    - when `speed < 0`, brake toward 0 and stop at 0;
    - otherwise, toward `throttle × max`: accelerate up to it, or coast down to it.
  - throttle < 0: mirrored. Brake a forward speed to 0, then go toward `throttle × reverse`.
  - throttle 0: coast toward 0.
- **`stepTruck`:**
  1. The speed first.
  2. Then `n = max(1, ceil(|speed × dt| / substep))` substeps of `h = dt / n`. Each turns by `yawRate × h`, then moves `speed × h` along the new forward.
  3. After each substep:
     - up to 3 passes of `rectBoxPush` over `truckBoxes`;
     - if any push happened, the speed is 0 and the step is a bump;
     - if she still overlaps, the substep is undone.
  4. The steps stop at the first bump.
- **`chaseCam`:**
  - `elev = clamp(CHASE.base - pitch, minElev, maxElev)`;
  - the camera sits `dist × cos(elev)` behind her centre, along `-(sin yaw, -cos yaw)`, at height `lookY + dist × sin(elev)`;
  - it looks at `(x, lookY, z)`, with fov `VIEW_FOV`.
  - **The pull-in:** if the ground segment from her centre to the camera enters any box from `src` (asked at the camera's ground point and at her centre), the horizontal distance becomes `max(minDist, hit - gap)` at the same elevation.

- [ ] **Step 1: Write the tests** (±1e-9 unless given):
  - **`nextSpeed`:**
    - `(0, 1, 1)` is 3, `(6, 1, 1)` is 7, and `(7, 0.5, 1)` is 5;
    - `(5, 0, 1)` is 3, and `(1, 0, 1)` is 0;
    - `(5, -1, 0.5)` is 1, `(0, -1, 0.5)` is -1.5, and `(0, -1, 1)` is -3;
    - `(-2, 1, 0.5)` is 0.
  - **`yawRate`:**
    - `(3.6, 1)` is `Math.tan(0.6)`, and `(-3.6, 1)` is `-Math.tan(0.6)`;
    - `(0, 1)` is 0;
    - `(7, -0.5)` is `-(7 / 3.6) * Math.tan(0.3)`.
  - **`stepTruck`, with `NONE = () => []`:**
    - **Straight:** `{ x: 0, z: 0, yaw: 0, speed: 7 }` with `{ throttle: 1, steer: 0 }` over dt 1 ends at (0, -7), speed 7, and `bumped` false.
    - **Turning:** the same with steer 1 over dt 0.1 ends with yaw `7 / 3.6 * Math.tan(0.6) * 0.1`, x > 0 and z < 0.
    - **Reversing:** `{ speed: -3 }` with throttle -1 over dt 1 ends at z = 3.
  - **`rectBoxPush`:**
    - `({ x: 0, z: 0, yaw: 0 }, { minX: 1, maxX: 2, minZ: -0.5, maxZ: 0.5, line: 'x', moving: false })` is `{ x: -0.4, z: 0 }`;
    - at yaw π/2, with the box from x 2.5 to 3.5 and z -0.2 to 0.2, it is `{ x: -0.5, z: 0 }`;
    - a box 10 m away gives null.
  - **A bump:**
    - set-up: a wall `{ minX: -5, maxX: 5, minZ: -5.6, maxZ: -5, line: 'x', moving: false }`, and the truck at `{ x: 0, z: 0, yaw: 0, speed: 7 }` with throttle 1 over dt 1;
    - result: `bumped` is true, speed 0, and z is -2 (±1e-6), the nose on the wall's face.
  - **The fuzz** (Review Focus 3):
    - **Set-up:** `src = liveBoxSource(createWorld(1), { day: 2, phase: 'day', t: 100 }, 1)`, and the truck at `TRUCK_HOME` with speed 0.
    - **The steps:** 2,000 steps of dt 1/30. A seeded LCG (`s = (s * 16807) % 2147483647`, from `s = 1`) picks a new throttle and steer in [-1, 1] every 30 steps.
    - **After every step:** x and z are finite, and `overlapsTruck(t, truckBoxes(t, src), 0.02)` is false.
  - **`truckBoxes`:** with `src = () => [a, b]`, it returns `[a, b]`, each once.
  - **`pushOutOfTruck`,** on `{ x: 0, z: 0, yaw: 0 }` with r 0.35:
    - (1.6, 0) goes to (1.75, 0);
    - (0, -3.2) goes to (0, -3.35);
    - (3, 0) is unchanged.
  - **`inTruck(TRUCK_HOME, …, 0.4, half)`:**
    - (-32, 40.8) is in the front half, and not in the rear half;
    - (-32, 47.2) is in the rear half only;
    - (-29, 44) is in neither.
  - **`chaseCam`:**
    - `({ x: 0, z: 0, yaw: 0 }, 0, 0, NONE)` is `{ x: 0, y: 1.6 + 7.5 * Math.sin(0.3), z: 7.5 * Math.cos(0.3), lookX: 0, lookY: 1.6, lookZ: 0, fov: VIEW_FOV }`;
    - pitch 0.5 gives elevation 0.05, and pitch -2 gives 1.2;
    - with a box `{ minX: -5, maxX: 5, minZ: 4, maxZ: 4.6 }` from the source, z is 3.7 and y is `1.6 + 3.7 * Math.tan(0.3)`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/game/truckDrive.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(truck): driving maths: speed, steering, the rectangle against the walls, the player against her, and the chase camera".

### Task 3: The truck and the parts, drawn

**Files:**
- **Create:** `src/render/truck.ts`.
- **Modify:** `src/render/storyProps.ts`:
  - `Kind` gains `'part'`;
  - `LOOKS.part = { wheel, battery }`, each with `glow: KEEPSAKE_GLOW`.
- **Test:**
  - create `tests/render/truck.test.ts`;
  - modify `tests/render/storyProps.test.ts`.

**Interfaces:**
```ts
export type TruckLook = 'broken' | 'fixed';
/** Her parts on `s`, in her own frame: centre on the ground at the origin, nose at local -z, x across. */
export function addTruck(s: Solid, look: TruckLook): void;
/** The lesson's three posts, in world coordinates. */
export function addPosts(s: Solid, posts: readonly { x: number; z: number }[]): void;
export class TruckView extends THREE.Group {   // name 'truck'
  readonly body: THREE.Group;                  // moves with her
  readonly posts: THREE.Group;                 // fixed in the world; hidden unless a lesson runs
  constructor(materials?: BaseMaterials);      // baseMaterials() by default; builds 'broken' and the posts (LESSON_POSTS)
  /** Rebuilds the body's meshes when `look` differs from the last; true when it rebuilt. The old geometry is disposed. */
  setLook(look: TruckLook): boolean;
  place(x: number, z: number, yaw: number): void; // body.position (x, 0, z), body.rotation.y = -yaw
  showPosts(on: boolean): void;
  dispose(): void;                              // its geometries only: the materials are the base's
}
```
- **Her shape** (Solid slots: `wood` for the painted body, the bed and its planks; `stone` for the wheels, chassis, bumpers and blocks; `plaster` for the canvas tarp; `glass` for the windscreen):
  - the bonnet runs from along +2.0 to +3.0;
  - the cab from +0.8 to +2.0, with its roof about 2.2 m up;
  - the bed from -3.0 to +0.8.
- **`broken`:**
  - she stands on blocks;
  - her front-left wheel is missing;
  - her bonnet is up;
  - a tarp lies over the bed;
  - there is no glass, and the windscreen is a dark empty frame.
- **`fixed`:** four wheels, the bonnet shut, the bed bare, and a glass windscreen.
- **The posts:** each a 2.2 m wooden post with a pale cloth strip near the top, all three on one `wood` draw.
- **The parts** (storyProps `part(…)`, merged, on the plain material):
  - **`wheel`:** a tyre lying flat, r 0.42 and 0.24 wide, with a dark hub;
  - **`battery`:** a dark box 0.34 × 0.22 × 0.2, with two terminals and a rope handle.

- [ ] **Step 1: Write the tests** (Review Focus 1):
  - **The draw cost:** `drawCost(view)` of a `new TruckView()` is at most 3 draws and under 1,500 triangles, after `setLook('broken')` and after `setLook('fixed')`, with the posts hidden.
  - **The posts:** `showPosts(true)` adds exactly 1 draw, and `showPosts(false)` takes it away.
  - **No light:** nothing in the view is a `THREE.Light`.
  - **The base's materials:** with `const m = baseMaterials()` passed in, every mesh's material is one of `m`'s instances.
  - **`setLook`:**
    - `setLook('broken')` on a new view is false (it was built broken);
    - `setLook('fixed')` is true, and a spy on an old body mesh's `geometry.dispose` was called;
    - `setLook('fixed')` again is false.
  - **`place(-32, 44, 0.5)`:** `body.position` is (-32, 0, 44), `body.rotation.y` is -0.5, and `view.position` is still (0, 0, 0).
  - **Her size:** for the fixed look, the body's local bounding box lies within x [-1.45, 1.45] and z [-3.05, 3.05]. Its highest vertex has z in [-2.05, -0.75], the cab, ahead of centre.
  - **`dispose()`:** no material's `dispose` is called.
  - **The parts** (`storyProps.test.ts`):
    - `{ id: 'part', key: 'wheel', state: 'wheel', x: 4, z: 0, yaw: 0 }` and the same keyed `'battery'` show two bodies and two glows, each where it is put, within 0.01 m;
    - a part in the state `'nope'` shows nothing;
    - the test "all props at once draw 12 times or fewer" is unchanged, because `ALL` gets no part.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/render/truck.test.ts tests/render/storyProps.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(render): the old truck, broken and fixed, the lesson's posts, and the wheel and battery lying in the maze".

### Task 4: The fix mission's beat, and the saves

**Files:**
- **Modify:**
  - `src/story/truck.ts`: add `partCell`;
  - `src/story/beats/truck.ts`: fill the stub.
- **Test:** create `tests/story/truckBeat.test.ts` and `tests/story/truckSave.test.ts`.

**Interfaces:**
```ts
/** Where part `p` lies in `world`: fixed for the world, in its zone, 2–4 cells (Chebyshev) from its landmark, never barred, never a fragment's cell. */
export function partCell(world: World, p: PartId): number;
export const PART_TAKEN: Readonly<Record<PartId, string>>;
export const PART_FITTED: Readonly<Record<PartId, string>>;
export const TRUCK_DONE: string;
export const TRUCK_RUNNING: string;
export function truckBeat(): Beat;
```
- **`partCell`:**
  - It works out both places once per world (a `WeakMap<World, Record<PartId, number>>`).
  - **A part's candidates:** cells with `sectorOfCell(c) === zone`, at a Chebyshev distance of 2 to 4 (via `cellXY`) from the cell of `world.landmarks.find((l) => l.zone === zone && l.slot === slot)`. A candidate is never in `barredCells(world)`, and never one of the 20 `fragmentCell` places. The battery also avoids the wheel's cell.
  - **The pick:** it is seeded as stage 5's `fragmentCell` is, through `rngFor`, with the stream `part.<id>`. With no candidates, the distance widens to 1–8.
- **The beat:**
  - **`open`** means `missionStatus('truck', flags, day) === 'open'`.
  - **Its props,** while it is open: each part neither held nor fitted lies at `cellCenter(partCell(world, p))` as `{ id: 'part', key: p, state: p, x, z, yaw: 0 }`, in `PARTS` order.
  - **Its uses,** while it is open:
    - **Taking:** each part lying in the world offers `partTake` at its cell centre, with reach `PART_REACH`, priority `PART_PRIORITY`, the prompt `Pick up the ${p}`, and the verb 'Pick up'.
    - **Fitting:** with a part held, one `partFit` at `FIT_POINT`, with reach `FIT_REACH` and the verb 'Fit'. Its prompt is 'Fit the wheel to the truck', 'Fit the battery to the truck', or with both held, 'Fit the wheel and the battery to the truck'.
  - **Its steps:**
    - **`partTake`** takes the part lying within `PART_REACH + 0.5` of the player (the nearest, if two): it sets `heldPart(p)` to the day, and toasts `PART_TAKEN[p]`.
    - **`partFit`** fits every held part:
      - for each, it deletes `heldPart(p)` and sets `fittedPart(p)`;
      - with one part still missing, it toasts `PART_FITTED[p]`;
      - when both are fitted, it calls `completeMission(c.people, 'truck', day)`, applies `storyStep` to Lio and to Ewan, and toasts `TRUCK_DONE`.
    - **On a `dawn` input** whose cycle is the day `m.truck` was set, it toasts `TRUCK_RUNNING`.
  - **The guide's target** (`targetSlot('truck')`), when `truck` is open:
    - **Carrying a part:** `FIT_POINT`, labelled 'the truck'.
    - **Otherwise:** the landmark of the first part in `PARTS` order neither held nor fitted, labelled `` `the ${landmark name}` ``.
    - **When `drivelesson` is open,** with `targetSlot('drivelesson')`: `TRUCK_HOME`, labelled 'the truck'.
- **The texts:**
  - `PART_TAKEN.wheel` is "You have the wheel. Take it to the truck by the workshop.", and the battery's is the same with "battery".
  - `PART_FITTED.wheel` is "You fit the wheel. Now the battery.", and `PART_FITTED.battery` is "You fit the battery. Now the wheel."
  - `TRUCK_DONE` is "That's both parts. Lio and Ewan will have the truck running by morning."
  - `TRUCK_RUNNING` is "Lio and Ewan have the old truck running. Ask Lio to take you for a drive."

- [ ] **Step 1: Write the tests:**
  - **`partCell`** (seeds 1..5, `w = createWorld(seed)`), for each part:
    - `sectorOfCell` gives its zone;
    - its Chebyshev distance from its landmark's cell lies in [2, 4];
    - it is not barred, and is none of the 20 fragment cells;
    - the wheel's and the battery's cells differ;
    - a second world of the same seed gives the same cell.
  - **The beat,** on a partial `StoryCtx` built as stage 5's `memoriesBeat` test builds one (`createWorld(1)`, `book: {}`), at day phase:
    - **Not open yet:** with no flags, or with `{ 'm.memlio': 2 }` on day 2, there are no props, no uses and no target.
    - **The props:** with `{ 'm.memlio': 2 }` on day 3, `props` is the wheel and then the battery, at their cell centres.
    - **Taking the wheel:**
      - standing on the wheel's cell centre, `uses` holds `{ use: 'partTake', x, z, reach: 1.6, priority: 2, prompt: 'Pick up the wheel', verb: 'Pick up' }`;
      - a `partTake` there sets `held.wheel` to 3, toasts `PART_TAKEN.wheel`, and takes the wheel out of `props`;
      - `uses` then holds the `partFit` at `FIT_POINT`, with reach 3.0 and the prompt 'Fit the wheel to the truck'.
    - **Out of reach:** a `partTake` 5 m from both parts changes nothing.
    - **Fitting one:** a `partFit` with the wheel held sets `part.wheel`, deletes `held.wheel`, and toasts `PART_FITTED.wheel`. `m.truck` is not set.
    - **Fitting both, one at a time:** after the battery is taken and fitted, `m.truck` is the day. Lio and Ewan each rose by `CONFIG.TRUST.storyStep`, and the toast is `TRUCK_DONE`.
    - **Fitting both at once:** with both held, the one fit use reads 'Fit the wheel and the battery to the truck', and using it completes `truck`.
    - **The target:**
      - open, with nothing found, it is the dead tree's cell centre, `{ label: 'the dead tree', mission: 'truck' }`;
      - with the wheel fitted, it is 'the collapsed arch';
      - carrying a part, it is `FIT_POINT`, 'the truck'.
    - **When she is fixed:**
      - a `dawn` input with cycle 4, after `m.truck: 4`, toasts `TRUCK_RUNNING`;
      - with `m.truck` set, there are no part props or uses;
      - with `drivelesson` open, the target is `TRUCK_HOME` with the mission `'drivelesson'`.
  - **Saves** (`truckSave.test.ts`, `StoryRig`; Review Focus 5):
    - **The setup:**
      - start with `StoryRig.continueFrom(1, chapterSave(2, 1))`;
      - set `m.memlio` to the rig's day in `r.people.story.flags`;
      - `r.sleep()`, then keep `before = r.snapshot()`.
    - **The wheel:** `r.atCell(partCell(r.world, 'wheel')).use('partTake')` sets `held.wheel`, and `r.snapshot()` keeps it.
    - **A reload** (`r.restore(before)`): no `held.wheel`, and the next step's props show the wheel again.
    - **The whole walk:**
      - take both, then `r.at(FIT_POINT.x, FIT_POINT.z).use('partFit')`, and `r.done('truck')` is true;
      - after `r.sleep()`, `truckFixed(flags, r.day)` is true, and `drivelesson` is not open;
      - with `rode.lio` set to the day, it is open.
    - **Through the real save code:** the snapshot saved and read back (`StoryRig.continueFrom(1, r.snapshot())`) has the same `part.*`, `m.truck` and `rode.lio`. `version` is 4.
    - **Chapter starts:** `chapterSave(3, 1)` and `chapterSave(4, 1)` have no `m.truck`, `part.*`, `held.wheel`, `held.battery`, `rode.lio` or `m.drivelesson`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/story/truckBeat.test.ts tests/story/truckSave.test.ts tests/story/truck.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(story): the old truck's parts: where they lie, taking and fitting them, and their flags through a save".

### Task 5: Touch while seated

**Files:**
- **Modify:** `src/ui/touchControls.ts`.
- **Test:** modify `tests/game/touch.test.ts`. `FakeEl`'s `style` gains `display: ''`.
- **Beside stage 6:** its Task 5 adds a Fire button and an `'aim'` set to the same file, in the constructor and `show`. `setDriving` is a method of its own and touches only Crouch's inline style. Add it after `setCrouched`, away from those hunks. Nobody is armed and seated at once.

**Interfaces:**
```ts
/** While seated: Crouch is hidden (an inline display, since .touch-button sets display: flex); the rest stay. */
setDriving(on: boolean): void;
```

- [ ] **Step 1: Write the tests** (on the existing `FakeEl` layer):
  - After `setDriving(true)`, `root.find('touch-crouch').style.display` is `'none'`, and `touch-lantern`'s is `''`.
  - After `setDriving(false)`, Crouch's is `''` again.
  - Calling `setDriving(true)` twice leaves it `'none'`.
  - `show('skip')` then `show('all')` keeps it `'none'` while driving.
  - **Driving input:**
    - while driving, `setUse('Get out')` makes the Use button read 'Get out', undimmed;
    - a stick drag forward still gives `forward > 0` in `poll()`;
    - the stick and look are unchanged.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/game/touch.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(touch): Crouch steps aside while you sit in the truck".

### Task 6: The truck in the run

**Files:**
- **Create:** `src/game/truck.ts`.
- **Test:** create `tests/game/truck.test.ts`. Use a fake host on `createWorld(1)`, with a `THREE.Scene`, a fake crowd (`poses`, `inView`, `stage` spies), spies for `ram`, `lure`, `die`, `say` and `notify`, and a touch spy. `boxes` is `liveBoxSource(world, tp, 1)` at the test's `tp`.
  - A helper `put(sys, pose)` sets the pose and puts the player at that pose's seat for the current mode. Without it, step 1's jump rule would end the drive whenever a test moves her.
  - A helper `frame(tp, input?)` builds every `StepFrame` from one full `InputFrame`, so stage 6's `fire` field is a single edit at the merge.
  - The gateway test moves the player with the move call `Game` uses: `stepPlayer` today, `movePlayer` if stage 6 renames it.
  - The four gate lanes are clear of every solid and wall box from 30 m out to the maze cell beyond each gate, so the tests that drive there need no detour.

**Interfaces:**
```ts
export interface TruckHost {
  readonly world: World;
  readonly scene: THREE.Object3D;
  readonly people: PeopleState;
  readonly player: PlayerState;
  /** The people system: everyone as shown, who is in view, and the drive layer. */
  readonly crowd: {
    readonly poses: readonly NpcPose[];
    inView(id: NpcId): boolean;
    stage(layer: 'drive', poses: readonly StagePose[] | null): void;
  };
  timePoint(): TimePoint;
  /** The live wall boxes at this step's time (Game: liveBoxSource with the core door and the held gates). */
  boxes(): BoxSource;
  /** Stage 8's BreakSystem.ram. */
  ram(x: number, z: number, radius: number): readonly string[];
  /** NightFlow.lure, nearest false. */
  lure(x: number, z: number, radius: number): void;
  /** Barred out at night: a catch (ending 10). */
  die(): void;
  say(who: NpcId, text: string): void;
  notify(text: string): void;
  readonly touch: { setDriving(on: boolean): void };
  readonly audio: Pick<AudioEngine, 'story'>;
  journalOpen(): boolean;
}
export type TruckMode = 'parked' | 'driving' | 'riding' | 'lesson';
export class TruckSystem implements RunSystem {
  readonly host: TruckHost;
  readonly view: TruckView;
  readonly pose: TruckState;      // starts at TRUCK_HOME, speed 0
  mode: TruckMode;
  jammed: Dir | null;
  /** Set at the jam, cleared only at dawn, never saved: no walk takes you into the base while it is set. */
  barred: boolean;
  lessonNext: number;             // 0..3: the next post; 3 is back to the bay
  get seated(): boolean;          // mode !== 'parked'
  constructor(host: TruckHost);   // adds view to host.scene
  anchors(tp: TimePoint): readonly UseAnchor[];
  use(t: Interaction, f: StepFrame): boolean;
  step(f: StepFrame): void;
  onDawn(cycle: number): void;
  draw(dt: number): void;
  /** The chase camera while seated, else null (Decision 6). */
  camera(): StoryCam | null;
  dispose(): void;
}
```
- **The texts** (exported consts):
  - **Lio's lines:**
    - `LIO_RIDE`: "Hold on. Look where you want to go and I'll take her there."
    - `LIO_GATE`: "Not through there. She won't fit."
    - `LIO_DUSK`: "Light's going. That's enough for today."
    - `LIO_LESSON`: "Round the three posts, then back to her place. Take it slow."
    - `LIO_PASS`: "You'll do. She's yours when you need her."
    - `LIO_AGAIN`: "We'll go again when you're ready."
  - **Toasts:**
    - `YOU_DRIVE`: "You can drive the truck now."
    - `POST_DONE(n)`: `Post ${n} of 3.`, and for the third, "Post 3 of 3. Now bring her back to her place by the workshop."
    - `JAMMED(gate)`: `` `The truck's wedged in the ${GATE_NAMES[g]}, with you on the maze side. With a gate held ajar, the base bars every gate against the Husks, and nobody will open one for you before dawn.` ``
    - `BARRED`: "The gates are barred against the Husks. Nobody will open one for you before dawn."
    - `CLOSING`: "Ewan and Lio roll the truck back to the workshop so the gate can shut."
    - `CLOSING_OUT`: "Ewan and Lio drag the truck back in from inside and shut the gate. You're still out here."
    - `NO_ROOM`: "No room to get out here."
    - `STOP_SHORT(name)`: `` `You stop short of ${name}.` ``, and `LIO_BRAKES(name)`: `` `Lio brakes for ${name}.` ``
    - `LOOK_NIGHT`: "Lio won't drive at night."
    - `LOOK_DAY`: "Only Lio drives the truck. Find him by day and ask."

**How it behaves:**
- **Anchors.** There are none while the journal is open, and none while she is broken (`!truckFixed`); the parts' uses are the beat's.
  - **Seated:** one anchor at the player's seat, reach 1.0, priority 10 (above every other use), with `{ act: 'out', prompt: 'Get out', verb: 'Get out' }`.
  - **Otherwise:** one at `truckPoint(pose, SEAT_ALONG)`, reach `TRUCK_REACH`, priority 1. Its act is the first that holds, where "Lio ready" is Decision 9's test:
    1. `drive`, with `canDrive`: 'Drive the truck', verb 'Drive'.
    2. `lesson`, when `drivelesson` is open, by day, with Lio ready: 'Ask Lio for a driving lesson', verb 'Ask'.
    3. `ride`, by day, with Lio ready: 'Ask Lio to drive', verb 'Ride'.
    4. `look`: 'The truck', verb 'Look'.
  - While jammed, there is no anchor.
- **Uses** (only `truck` targets):
  - **`drive` and `lesson`:** you take the driver's seat. On entry, `player.crouched` is false and the player's yaw is her yaw, and `touch.setDriving(true)` is called.
    - **`lesson` also:**
      - `lessonNext` becomes 0, and the posts show;
      - Lio says `LIO_LESSON`;
      - Lio is staged hidden on `drive` at the passenger seat.
  - **`ride`:** you take the passenger seat, Lio is staged hidden on `drive` at the driver's seat (motion `'sit'`), `rode.lio` is set to the day, and Lio says `LIO_RIDE`.
  - **`out`:** she stops, and you are set down, as Decision 23 says. A lesson not passed ends with Lio saying `LIO_AGAIN`.
  - **`look`:** it toasts `LOOK_NIGHT` at dusk and night, otherwise `LOOK_DAY`.
- **Step, in order:**
  1. **A jump:** seated, with the player more than 2 m from the seat, the drive ends with no set-down.
  2. **Dusk:** riding or in a lesson, with the phase not `day`, Lio says `LIO_DUSK`, and you get out.
  3. **The input:**
     - **Driving or in a lesson:** throttle is `input.forward`, and steer is `input.strafe`.
     - **Riding:**
       - steer is `clamp(wrapAngle(player.yaw - yaw) / 0.6, -1, 1)`;
       - forward above 0.2 gives throttle `5/7`, below -0.2 gives `-2/3`, and anything else 0;
       - if `outOfYard(truckPoint(pose, HALF_L + 8))`, throttle is 0, and the speed brakes by `DRIVE.brake × dt` toward 0. Lio says `LIO_GATE` when the nose is within 14 m of a mouth, once until that point is back inside.
  4. **`stepTruck`** against `truckBoxes(pose, host.boxes())`, from a copy of the pose kept before it. A bump at more than 1.5 m/s sounds `story('slab', nose)`, at most once a second.
  5. **People:** someone on stage, other than Lio while he is hidden, in `inTruck(pose, x, z, 0.4, speed ≥ 0 ? 'front' : 'rear')` undoes the step and sets the speed to 0, with Decision 18's toast.
  6. **Reversing:** with speed < 0 and `outOfYard(truckPoint(pose, -HALF_L))`, the step is undone, and speed is 0.
  7. **The jam:** driving or in a lesson, with speed > 0 and `outOfYard(truckPoint(pose, TRUCK_JOIN))`, `g = nearestGate`.
     - The pose becomes `jamPose(g)`, speed 0, mode `parked`, and `jammed = g`, `barred = true`.
     - The player is set at `shutOutSpot(g)`, and `touch.setDriving(false)` is called.
     - Toast `JAMMED(g)`. The lesson ends with no pass.
     - Riding, the same crossing is undone as a bump instead.
  8. **The ram:** with `|speed| ≥ 2.5`, call `host.ram` at `truckPoint(pose, speed > 0 ? 1.6 : -1.6)` with r 1.6.
  9. **The bar:** this step is refused when all of these hold:
     - `barred` is set;
     - the player is inside the base now (`!outOfYard(player)`);
     - they were outside it at the end of the last step;
     - they are within 2 m of that place, which makes this a walk, not a jump.
     - When refused, the player goes back to that place, with toast `BARRED` at most once in 10 s. Nothing frees her from outside, and there is no use while she is jammed.
  10. **The gates closing:** at dusk t ≥ 45, or at night, she goes back to `TRUCK_HOME` if her centre is within 8 m of any mouth.
      - The base drags her in from inside, so the leaves never close through her.
      - If you are seated, you get out at the bay's driver door first.
      - `jammed` becomes null, and `barred` stays as it was.
      - Toast `CLOSING_OUT` if `barred`, otherwise `CLOSING`.
  11. **Night kills you:** `host.die()` is called once, with `barred` then cleared so it is never called twice, when all of these hold:
      - `barred` is set;
      - the player is outside the base;
      - it is night, with t ≥ 20.
      - Ending 10's reload from the dawn before is the way out.
  12. **The lure:** seated at night, a timer counts down by dt. When it reaches 0 or less, call `lure(gateOuter(nearestGate(x, z)), 60)`, and add 6 s. The timer starts at 0, so the first step lures.
  13. **The lesson:**
      - with `lessonNext < 3`, and her centre within 5 m of `LESSON_POSTS[lessonNext]`, `lessonNext` goes up by 1, with toast `POST_DONE(n)`;
      - at 3, within 3.5 m of the bay at `|speed| < 0.3`:
        - call `completeMission(people, 'drivelesson', day)` and Lio's `storyStep`;
        - Lio says `LIO_PASS`, with toast `YOU_DRIVE`;
        - you get out.
  14. **Seat:**
      - while seated, the player stands at the seat;
      - driving or in a lesson, the player's yaw turns by her yaw's change this step;
      - riding, it does not.
  15. **Parked:**
      - the player is `pushOutOfTruck`-ed, then `resolveCircle`-d against `host.boxes()`;
      - if they still overlap her (grown by r - 0.01), they go back to where they stood at the end of the last step;
      - the end-of-step position is kept.
  16. **Lio after a drive:** staged idle at `doorSpot(pose, 'driver')`, facing her, until `!crowd.inView('lio')`, then `stage('drive', null)`. If that spot overlaps a box, he is let go at once.
- **Getting out** (Decision 23): `mode = 'parked'`, speed 0, `touch.setDriving(false)`, and the posts hide. Lio goes to step 16's idle if he was aboard.
- **`onDawn`:**
  - she goes back to the bay, with `jammed = null`, `barred = false` and mode `parked`;
  - Lio is let go, and `touch.setDriving(false)` is called.
- **`draw`:**
  - `view.setLook(truckFixed(flags, day) ? 'fixed' : 'broken')`;
  - `view.place(pose)`;
  - `view.showPosts(mode === 'lesson')`.

- [ ] **Step 1: Write the tests:**
  - **Anchors** (Review Focus 2). Here, "Lio here" means Lio on stage, `activity: 'work'`, at (-30, 40), and every case is at the day phase unless it says otherwise:
    - with no flags, none;
    - `{ 'm.truck': 3 }` on day 3, none;
    - the same on day 4, with no Lio, gives one at (-32, 42.6), reach 3, priority 1, `{ act: 'look', prompt: 'The truck', verb: 'Look' }`;
    - day 4 with Lio here gives `ride`;
    - Lio here but asleep, or at (-32, 75), gives `look`;
    - with `rode.lio: 4` added, it gives `lesson`;
    - `{ 'm.drivelesson': 6 }` on day 7 at night, with no Lio, gives `drive`.
  - **Driving:**
    - set-up: `m.drivelesson`, day phase, with the player at (-34, 42.6) facing the cab;
    - `use(drive)` makes `seated` true, with the player at (-32.5, 42.6), and `touch.setDriving` called with true;
    - after 30 steps of dt 1/30 with forward 1, `pose.z` is `44 - 1.55` (±1e-6), and the player is at (-32.5, 42.6 - 1.55).
  - **Getting out:**
    - at `TRUCK_HOME`, `use(out)` sets the player at (-34, 42.6), with `seated` false and `touch.setDriving` called with false;
    - with a box over both doors and the tail, `use(out)` leaves you seated, with toast `NO_ROOM`.
  - **The parked truck is solid:** a player at (-31, 44) is at (-30.25, 44) after a step.
  - **The jam** (Review Focus 4):
    - **Set-up:** day 3, phase day, t 100. `m.drivelesson` is set, you are driving, and the pose is `{ x: 0, z: -66.2, yaw: 0, speed: 7 }` (the north lane is clear of solids from 30 m out).
    - **Within 30 steps of dt 1/30 with forward 1:**
      - `jammed` is `'N'`;
      - the pose is `jamPose('N')`, with speed 0 and mode `'parked'`;
      - the player is at (0, -73) with yaw π;
      - `notify` got `JAMMED('N')`, and `barred` is true.
    - **Her own gateway is plugged:** from (1.5, -73), (0, -73) and (-1.5, -73) with yaw π, 90 steps of the move call (`stepPlayer(player, { forward: 1, … }, host.boxes(), 1/30)`), each followed by `truck.step(f)`, never bring the player's z above -70.
  - **No way back in** (Review Focus 4). After the jam:
    - **The east gate:** walking from (73, 0) with yaw -π/2 into the east gate, 90 steps of the move call, each followed by `truck.step(f)`, never bring x below 70. `notify` got `BARRED` once.
    - **The south gate:** walking from (0, 73) with yaw 0 into the south gate, the same: z stays above 70.
    - **Nothing frees her:** she is still at `jamPose('N')` with `jammed` `'N'`, and `anchors` is empty, at the player's every place.
    - **A jump is not a walk:** the player set from (73, 0) to (60, 0) stays at (60, 0).
  - **Night kills you** (Review Focus 4). After the jam, with the player kept outside:
    - **Dusk t 46:** a step puts her at home, dragged in from inside, with toast `CLOSING_OUT`. `barred` is still true, and walking in at the east gate is still refused.
    - **Night t 19:** `die` is not called.
    - **Night t 20:** it is called once, and another step calls it no more.
    - **Inside after a jump:** with the player placed at (60, 0) before the night, at night t 25 it is never called.
  - **The way out is the reload:** a new `TruckSystem` on the same host, as a reload builds one, has her at `TRUCK_HOME`, with `jammed` null and `barred` false, and walking in at the east gate works.
  - **The gates closing on a near truck:** parked with nobody in her at (0, -63) (7 m from the north mouth), a step at dusk t 45 puts her at home, with toast `CLOSING`. At (0, -61), 9 m out, she stays.
  - **Reversing never leaves:** driving at `{ x: 0, z: -64, yaw: π, speed: -3 }` with forward -1, after 60 steps her tail is inside the base (z - 3 ≥ -70), and `jammed` is null.
  - **Lio never jams** (Review Focus 3):
    - riding at `{ x: 0, z: -40, yaw: 0, speed: 0 }`, with the player's yaw 0 and forward 1 for 15 s of dt 1/30;
    - the nose (`pose.z - 3`) ends in (-64.5, -62), at speed 0;
    - `jammed` is null;
    - `say` got `('lio', LIO_GATE)` once.
  - **Lio steers where you look:**
    - riding from `TRUCK_HOME`, with the player's yaw -0.5 and forward 1 for 3 s;
    - `|wrapAngle(-0.5 - pose.yaw)|` is under 0.05;
    - the player's yaw is still -0.5.
  - **The ride:**
    - `use(ride)` puts the player at (-31.5, 42.6), and `crowd.stage` got `('drive', [{ id: 'lio', x: -32.5, z: 42.6, yaw: 0, motion: 'sit', hidden: true }])`;
    - `rode.lio` is the day;
    - a step at dusk ends it: `say` got `('lio', LIO_DUSK)`, the player is at the passenger door, and Lio is staged idle at the driver's door;
    - with `inView('lio')` false, the next step stages `drive` null.
  - **People:**
    - with Cass on stage at (-32, 40.8), driving forward from home leaves z at 44 and speed 0, with toast "You stop short of Cass.", once over 30 steps;
    - forward -1 then moves her back (z > 44).
  - **The ram** (Review Focus 5):
    - driving at speed 3 from home with forward 1, one step calls `ram` with `(-32, closeTo(pose.z - 1.6), 1.6)`;
    - at speed 2, it is not called;
    - reversing at speed -3, it is called at `pose.z + 1.6`.
  - **The lure:**
    - seated driving at night t 10, at home: after 2 s of steps, `lure` was called once, with `(0, 72, 60)`;
    - after 7 s, twice;
    - by day, never.
  - **The lesson:**
    - `rode.lio` and `m.truck` are set, and `drivelesson` is open;
    - `use(lesson)` shows the posts (`view.posts.visible`);
    - a step at (30, 0) moves nothing on, because the posts go in order;
    - then poses at (0, 33), (30, 2) and (2, -30) each move `lessonNext` on by one, with toasts "Post 1 of 3.", "Post 2 of 3." and the third's;
    - then a step at (-32, 45) with speed 0:
      - `m.drivelesson` is the day, and Lio is 10 higher;
      - `say` got `LIO_PASS`, and `notify` got `YOU_DRIVE`;
      - `seated` is false.
    - Getting out mid-lesson leaves `m.drivelesson` unset, and `say` got `LIO_AGAIN`.
  - **A jump:** seated, with `player.x` moved by 5, the next step leaves `seated` false and the player where they were moved to.
  - **Dawn:** after a jam, `onDawn(3)` puts her at home, with `jammed` null and `barred` false.
  - **The camera:** seated, `camera()` equals `chaseCam(pose, player.yaw, player.pitch, boxes)`; parked, it is null.
  - **The look:**
    - after a `draw` on day 4 with `m.truck: 3`, the view's look is fixed;
    - `dispose()` takes `'truck'` out of the scene.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx vitest run tests/game/truck.test.ts tests/game/truckDrive.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** with the message "feat(truck): the truck in the run: Lio's rides, the lesson, your driving, the gate trap, the ram and the night lure".

### Task 7: Into the run, and the stage's gate

**Files:**
- **Modify:** `src/game/Game.ts` (hot).
- **Test:** modify `tests/game/game.test.ts`. The rig's `Soundscape` fake keeps the last frame it was given.

**Interfaces:**
- **`Game.truck: TruckSystem`** (readonly). It is built and pushed onto `this.systems` at the constructor's end, just before its last `compileAll()`, so it comes after `this.breaks` and every other system. That keeps it away from stage 6's `roots` line on the break host. Its host:
  - `world`, `scene: this.view.scene`, `people`, `player`, `crowd: this.peopleSystem`;
  - `timePoint: () => this.clock.timePoint()`;
  - `boxes: () => liveBoxSource(this.world, this.clock.timePoint(), this.doors.corePose(), this.held)`;
  - `ram: (x, z, r) => this.breaks.ram(x, z, r)`;
  - `lure: (x, z, r) => this.night.lure(x, z, r, false)`;
  - `die: () => this.act({ kind: 'catch' })`;
  - `say: (who, text) => this.cutscene.say(who, text)`;
  - `notify: (t) => this.ui.notify(t)`;
  - `touch: this.ui.touchSource`;
  - `audio`, and `journalOpen: () => this.ui.journal.isOpen`.
- **The step:** one line, `const free = this.ui.overlayKeys(input) && !hidden && !this.truck.seated;`.
  - The move call is not touched, and stage 6 wraps it in its `armed` branch. That call already zeroes the walk, sprint and crouch when `free` is false, and keeps the look.
  - No box change is needed: the seat sits 0.9 m inside her sides, and she never overlaps a wall, so the walls never push a seated player.
  - `free` is read nowhere else in `update`. Check that again after stage 6's merge.
- **The draw:**
  - `const chase = shot ? null : this.truck.camera();`
  - `if (shot) { … } else if (chase) { this.view.placeCamera(chase); this.view.followShadow(this.truck.pose.x, this.truck.pose.z); } else { … }`.
- **The sound:** `sound.silentSteps = this.ui.blackout.active || this.doors.escaping || this.truck.seated`.

- [ ] **Step 1: Merge** Tasks 1–6 onto `feat/forgotten-names`, after stage 6, and resolve the overlaps in the header's table:
  - Set the ids count to 46.
  - Give the shared test-frame helper `fire: false`.
  - Run `npx vitest run tests/story tests/game/touch.test.ts tests/render/storyProps.test.ts && npm run typecheck` before wiring.
- [ ] **Step 2: Write the tests:**
  - **In the run:** a `rig()` run has `game.truck` in `game.systems`, after `game.breaks`.
  - **In the last compile:** the last entry of `compiledWith` has a scene holding `'truck'`, with the probe extended as stage 8 extended it.
  - **Disposed:** `game.dispose()` takes `'truck'` out of the scene.
  - **The hooks** (Review Focus 4 and 5):
    - `game.truck.host.die()` starts the death fade (`ui.blackout.active`), as a catch does;
    - `host.ram(1, 2, 1.6)` calls a spy on `game.breaks.ram` with `(1, 2, 1.6)`;
    - `host.lure(0, 72, 60)` calls a spy on the night's `lure` with `(0, 72, 60, false)`.
  - **The reload is the way out** (Review Focus 4): a run built from the same dawn save after `game.truck.barred = true` and a jam has `truck.barred` false, `truck.jammed` null, and the truck at `TRUCK_HOME`. Nothing of the bar was saved.
  - **Seated:**
    - with `m.drivelesson` set and `game.truck.use({ kind: 'truck', act: 'drive', … }, f)`, 10 updates with forward input leave the player at the driver's seat of `game.truck.pose`, not walked;
    - the soundscape's last frame has `silentSteps` true;
    - a spy on the view's `placeCamera` (reached as other tests reach `base`) was called with `game.truck.camera()`.
  - **Not seated:** `placeCamera` is not called outside a scene.
- [ ] **Step 3: Implement.** Keep the `Game.ts` hunk to these:
  - the import and the field;
  - the construction and the push;
  - the `free` line;
  - the draw's branch;
  - the `silentSteps` line.
- [ ] **Step 4: Run the stage's gate:** `npm test && npm run typecheck && npm run build`. Expected: all PASS, and the build writes `dist/`.
- [ ] **Step 5: Commit** with the message "feat(game): the truck joins the run".

## Self-review notes

**Scope** (the stage 9 row of the roadmap, spec 11.2 and 6.5):
- **The fix mission:** Task 1 (the rows), Task 3 (the parts drawn), and Task 4 (the parts placed, taken and fitted).
- **Lio drives, and only by day:** Task 6.
- **Base only:** Task 2 (walls), and Task 6 (reversing, Lio's stop, the jam).
- **Breaking wood:** Task 6's ram, through stage 8's `ram`, wired in Task 7.
- **The gate trap, ending 10:** Task 6, as spec 11.2 reads it.
  - The jam bars every gate until dawn, and nothing frees her from outside.
  - Night kills you through `die`, which Task 7 makes a catch.
  - The reload from the dawn before is the way out.
- **Learning to drive:** Task 1 (`canDrive`, the lesson row gated on `rode.lio` after `truck` after `memlio`), and Task 6 (the lesson).
- **Touch controls:** Task 5, and Task 6 calls them.
- **Husks drawn at night:** Task 6's lure, wired in Task 7.
- **Save and load:** Task 4. Flags only, so the save version stays 4.

**Each hot file has one owner:** `story/missions.ts` is Task 1's, and `Game.ts` is Task 7's. No task edits `main.ts`, `menus.ts`, `config.ts`, `journal.ts`, `cast.ts` or `styles.css`.

**Types stay whole between waves.** Task 1 adds every shared name, so each wave 2 lane compiles on its own, and Task 6 composes them:
- the union members: `MissionId` `truck` and `drivelesson`, `StoryUseKind` `partTake` and `partFit`, `StoryPropId` `part`, `Interaction` `truck`, and `StageLayer` `drive`;
- `TruckPose`, `TruckAct` and the core places;
- the flags and predicates.

**Low's budget, all of it:**
- the truck: at most 3 draws parked, and no light (Task 3);
- the posts: 1 draw, only in a lesson (Task 3);
- the parts: a body and a glow each, only while they lie in the maze, as a keepsake's (Task 3).

The only rebuild in play is the truck's own body, once, the morning she is fixed.

**Old saves and chapter starts** have no `memlio`, so the truck stands broken and her card stays shut. Stage 2's `chapterSave` needs no change (Task 4 checks it).
