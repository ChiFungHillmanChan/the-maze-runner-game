# Living maze, Phase 2: People — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The base fills with sixteen people (and two who come up in the cage later), each with their own look, a daily routine on the base's paths and written conversations that follow trust, act, day and flags. Each morning the newcomer gets a duty made of short tactile mini-tasks; meals lengthen the next day's sprint; crouch hides you; the whisperers meet and scatter; Kit rings the dusk bell; the journal gains a People tab. The story stays in Act 1.

**Architecture:**
- A new pure folder, `src/people/`, under the same rules as `src/core/**`. Where an NPC stands is a pure function of seed and time (`poseAt`), so sleep, Continue, debug jumps and reloads need no saved positions; a thin `PeopleSim` adds only what the player does to people (an NPC waiting for them, a meeting or a sickbed cut short); its waits reset on any clock jump; a cut lasts for its day.
- Characters are Quaternius UACP glTF bodies, repacked by a no-dependency Node script into `public/characters/` (one GLB per body, the clips once in `anims.glb`) and loaded with three's own GLTFLoader. Each figure is one skinned draw tinted by vertex colour; missing clips are built in code; all animation goes through one clip-name map, `CLIP_NAMES`.
- `Game.ts` is split first (Task 2) into the run shell, `RunControl`, the doors and the debug keys, and gains a list of `RunSystem`s; people, duties and base life plug in as systems. Use targets gain a priority, so a running task always owns its press.
- Save v3 is v2 plus a `people` block; a v2 save migrates on load; the people block is read leniently.

**Tech Stack:** TypeScript 7, three 0.187 (with its own `three/examples/jsm` GLTFLoader, SkeletonUtils and BufferGeometryUtils), Vite 8, Vitest 5 (environment `node`: no DOM in tests, so put every decision in a pure helper and test that), Node 22 for the pack script.

**Spec:** `docs/superpowers/specs/2026-11-26-living-maze-design.md` §6 (people), §12 (controls), §13 (look and sound), §14 item 2; §15 and §16 bind it too, and §7 shows what Phase 4 builds on it. Read the part your task implements. The Phase 1 plan is the house style.

## Decisions

From the brief (binding):
- **P2-R1 Characters:** Quaternius Ultimate Animated Character Pack (CC0): Casual, Casual2, Casual3, Worker, Doctor, Chef, Suit and OldClassy, each Male and Female, on one 23-bone rig, with its 17 clips (Idle, Walk, Run, Death, RecieveHit, PickUp, Walk_Carry, Run_Carry, Roll, Jump, SitDown, StandUp, Victory, Defeat, Punch, SwordSlash, Shoot_OneHanded) and flat per-part materials, tinted per NPC. Built in code: crouch-walk, talk, chop, dig; Death's last frame is lying, RecieveHit is hurt, Walk_Carry is carry. Task 1 is a pipeline and look spike; the fallback is KayKit Adventurers 2.0 with Character Animations 1.1. About 10 MB.
- **P2-R2 Scope:** Phase 3 owns runner life, the map stages, the Chart House board, the schedule, runner NPCs charting and NPC deaths; Phase 4 the cutscenes, the 15 beats, overhearing, the fire trap, the council, the final run, the endings and the full writing. Trust lost for breaking a base rule in front of someone comes with Phase 4's gate scenes. Act 1 only; the gates are unchanged; no Missions tab.
- **P2-R3 Architecture:** pure seeded people logic in `src/people/`; rendering in `src/render/`, UI in `src/ui/`, wiring in `src/game/`; `Game.ts` is split first; every new action gets a touch control.
- **P2-R4 Performance:** at noon in the base with every NPC present, at most 250 draw calls and 60 fps on High (M5 Mac); mixers only for NPCs near and in view; Low tier 30 fps on a recent phone, a manual check for the user.
- **P2-R5 Tests:** the pure tests the brief lists; each task names its own.

Planner's calls (the cost if wrong in brackets):
- **C1** A conversation holds time: a new pause reason `'talk'` freezes logic, keeps the sound (muted only in a hidden tab) and the drawn view, and hides the touch controls. [one pause reason]
- **C2** NPCs are not solid. A walking NPC waits up to 3 s for a player on its path, then walks through: nobody can trap the player, and collision is unchanged. [a soft push later]
- **C3** Crouch toggles, and Shift stands you up and sprints. Crouched you are never noisy, a Husk's close sense drops from 2.5 m to 1.2 m (its "hearing"), and steps are quieter. [tuning]
- **C4** The whisperers break up when they see you within 10 m, the nearest with a curt line; trust drops only if you were crouched, since walking up openly isn't spying. [one rule]
- **C5** Cover: buildings hide anyone; a crouched player is also hidden by the pen and any sown or ripe field (1 m deep), field3's bean poles (always) and the forest (3 m deep). [a table]
- **C6** The debug time keys 1/2/3 move to Alt+1/2/3, since digits now pick replies (the R12 precedent). [one key]
- **C7** Slot keys stay `shiftwall.save.v2.slotN`; the save inside says `v: 2` or `v: 3`. A v2 save migrates when read; writes and exports are v3; imports take either. [a key rename]
- **C8** Characters load from page start and never block the click that starts a run (pointer lock and sound need it); figures appear once loaded. [a loading screen]
- **C9** The cage brings seeds, cloth and herbs on every multiple of day 7 (the spec's "tools" have no store before Phase 4); the arrivals come on their own days, Tove on 18 and Arlo on 34 (original names), once the cage is up. [two names, one store]
- **C10** A meal eaten on day d gives ×1.5 `sprintSeconds` on day d + 1, once a day. Meals come from the stores, which only the player's cooking refills; the community eats anyway (no hunger). Eat and Take a bowl are one cookhouse interaction. [tuning]
- **C11** Specials are labelled hooks that stay unlocked once reached; only Ewan's `sharpTools` (task counts ×0.75) and Tamsin's `gossip` lines act in Phase 2. [more effects later]
- **C12** Three new base props give the duties stations (a duty board, a woodpile, a herb bed), and every fixed station spot stands 2.5 m or more from the next. [moving three props]
- **C13** A running task's use target outranks every other (priority 2), and a press counts toward the task only when the task is the target. Bram's two places set the board: the farmer only on odd days, the woodcutter only on even. [one priority field]

## Global Constraints

- Work on branch `design/the-living-maze`. **Never merge to main, never push.** The repo is **public**: commit no personal details, no local or scratchpad paths, and no source asset files.
- `src/core/**` and `src/people/**` stay pure: no `three`, no DOM, randomness only through `rngFor` (Task 3 adds the test).
- No new npm dependencies (three's own `three/examples/jsm` modules are allowed). No browser `alert`, `confirm` or `prompt`.
- **Green gate before every commit:** `npx vitest run`, `npx tsc --noEmit`, `npx tsc --noEmit -p tsconfig.test.json`, `npm run build`. The full test run stays under 40 s on this Mac; cut seed and day loops to get there, never delete a property.
- **Every commit message ends with exactly:**
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5RyQNZaz7tUzS5mz77
  ```
- **Tests are layout-independent:** no literal cells or base metres; build positions from `MID`, `CONFIG.YARD_MIN/MAX`, `BASE_PROPS`, `placeSpot`, `stationSpot`, `SPAWN` or a generated world.
- **The day:** people logic's day is `tp.day` (at dawn it is still the cycle that is ending); `PeopleState.today` resets when `applyTrust` sees a new day.
- **Copy:** plain English in the pages' tone: plain, anxious, human. Never Maze Runner names, places, slang, job titles or scenes (spec §2); say "the cage", "the Chart House", "healer", "lookout", "newcomer".
- **Numbers from the spec, used verbatim:** 16 people at the start; arrivals by cage around days 18 and 34; the cage every 7 days; duties 1–3 minutes; 2–4 replies; personal stories of 3–4 steps; Act 1 is days 1–8; crouch on C and a touch button; talk with E or Use; replies 1–4, click or tap; the journal on J (Tab still works); 250 draw calls at 60 fps on High; 30 fps on Low on a phone; characters about 10 MB.
- New CONFIG values go in `src/config.ts` in blocks `PEOPLE`, `TRUST`, `TALK`, `WHISPER`, `CROUCH`, `DUTIES`, `CROPS`, `MEALS`, `CAGE`. They are starting values: tune within what the tests pin.
- Asset sources are untrusted downloads: a new empty directory in the session scratchpad (`$SCRATCH`, whose path the controller gives), Python run with `-I`, paths passed as arguments. The pack script lives in the repo.

## Review Focus

1. **An old or damaged save.** A day-40 v2 save must load as v3 with default people, both arrivals present and the slot reading `Slot N · Day 40`; a v3 save with trust 250 or an unknown NPC must clamp and load, not cost 20 hours of play. Tests: Task 5 "a day-40 v2 save migrates: default people, the slot reads Day 40" and "a damaged people block clamps; it never makes the save unreadable".
2. **Time jumps mid-routine** (sleep, Continue, the N and Alt+D debug jumps, reloads): every NPC stands somewhere valid, no stale wait or cut survives, the cage rises once, crops grow by dawns, not frames. Tests: Task 4 "no NPC ever stands inside a BASE_SOLID", Task 7 "after a clock jump every pose equals poseAt", Task 10a "crops grow by dawns: a reload gives the same field", Task 12 "the cage rises once when the clock jumps past riseAt".
3. **One press, two meanings.** The E or Use press that opens a conversation or starts a task must not also pick a reply or count as a beat, and digits pick replies, not time scales. Tests: Task 6 "a choice within openGrace of opening is ignored", Task 10a "the press that starts a task is not its first beat", Task 8 "digits are free for replies: the debug time keys are Alt+1..3".
4. **Interrupted work.** Walking away, the journal, a pause, dusk, sleep or a blackout mid-task or mid-conversation: nothing consumed twice, nothing finished lost, nothing stuck. Tests: Task 10a "abandoning a task consumes nothing and it can start again" and "a task is dropped at nightfall and at dawn, consuming nothing", Task 6 "closing a conversation without a choice applies no effects".
5. **Whose press is it.** Mid-task, an NPC nearer than the station must not take the press (opening a talk and counting a beat at once), and no station (the cookhouse's hearth, store and serving spot, a bed, the trough) may sit on another or on an NPC's slot. Tests: Task 10b "a running task's anchor beats a nearer NPC; the press is one beat and opens nothing", Task 10a "station spots stand at least 2.5 m apart, clear of the solids".

## File map

| Where | New files (pure unless noted) |
|---|---|
| `src/people/` | `bodies.ts`, `places.ts`, `walkGraph.ts`, `cast.ts`, `routine.ts`, `cage.ts`, `state.ts`, `talk.ts`, `lines/<id>.ts` + `lines/index.ts`, `sim.ts`, `cover.ts`, `duties.ts`, `tasks.ts`, `crops.ts` |
| `src/render/` | `characters.ts`, `clips.ts`, `people.ts`, `crops.ts`, `animals.ts` |
| `src/game/` | `system.ts`, `runControl.ts`, `doors.ts`, `debugKeys.ts`, `people.ts` (PeopleSystem), `duties.ts` (DutySystem), `baseLife.ts` (meals, cage, bell, ambience) |
| `src/ui/` | `dialogue.ts`, `taskHud.ts`, `peopleTab.ts` |
| other | `scripts/pack-characters.mjs`, `public/characters/*.glb`, `lineup.html` + `src/dev/lineup.ts` (a dev-only look page; the build keeps only `index.html`) |

---

### Task 1: Character pipeline and look spike

**Files:**
- Create: `scripts/pack-characters.mjs`, `public/characters/` (16 body GLBs and `anims.glb`), `src/people/bodies.ts`, `src/render/characters.ts`, `src/render/clips.ts`, `lineup.html`, `src/dev/lineup.ts`
- Modify: `CREDITS.md`, `src/config.ts`
- Test: `tests/render/characterFiles.test.ts`, `tests/render/characters.test.ts`, `tests/render/clips.test.ts`

**Interfaces:**
- Produces:
  - `src/people/bodies.ts`: `BODY_IDS` (the 16, `Casual_Male` … `OldClassy_Female`, `as const`), `type BodyId`, `interface Palette { skin; hair; shirt; trousers; accent: number }` (sRGB hex).
  - `public/characters/<BodyId>.glb` (mesh, skin, nodes; no animations) and `anims.glb` (the rig's nodes and the 17 clips; no mesh).
  - `src/render/characters.ts`:
    - `type Motion = 'idle' | 'walk' | 'jog' | 'crouchWalk' | 'talk' | 'chop' | 'dig' | 'carry' | 'sit' | 'lie' | 'hurt' | 'pickUp'`; `CLIP_NAMES: Record<Motion, string>`, the one clip-name map: idle `Idle`, walk `Walk`, jog `Run`, carry `Walk_Carry`, sit `SitDown`, lie `Death`, hurt `RecieveHit`, pickUp `PickUp`, and `code:<name>` for crouchWalk, talk, chop, dig. `HOLD_LAST = new Set<Motion>(['sit', 'lie'])` clamp on their last frame.
    - `interface BodyTemplate { root: THREE.Object3D; mesh: THREE.SkinnedMesh; parts: readonly string[] }`; `prepareBody(root: THREE.Object3D, height = CONFIG.PEOPLE.height): BodyTemplate` merges the body's skinned primitives (BufferGeometryUtils `mergeGeometries`) into one `SkinnedMesh` with a per-vertex `part` attribute indexing `parts` (the source material names, in order), one `MeshStandardMaterial({ vertexColors: true, flatShading: true })`, and a root scale that makes the bind pose `height` m tall.
    - `PART_ROLE: Record<string, keyof Palette | 'keep'>`: Skin → skin; Hair, Eyebrows → hair; Shirt, Vest, Coat, Jacket → shirt; Pants → trousers; Belt, Hat, Shoes, Tie, Apron → accent; Face, Eyes and unknown names keep the source colour.
    - `makePerson(t: BodyTemplate, p: Palette): THREE.Object3D`: a SkeletonUtils clone with its own skeleton, sharing every geometry attribute with the template except a new per-vertex `color` filled by role (`THREE.Color` turns sRGB hex into linear).
    - `figureYaw(yaw: number): number` is `Math.PI - yaw` (player yaw 0 faces −z; the model faces +z).
    - `interface CharacterKit { bodies: ReadonlyMap<BodyId, BodyTemplate>; clips: ReadonlyMap<Motion, THREE.AnimationClip> }`, where `clips` holds only the motions built so far; `loadCharacters(baseUrl: string, bodies: readonly BodyId[]): Promise<CharacterKit>` with GLTFLoader from `three/examples/jsm/loaders/GLTFLoader.js`.
  - `src/render/clips.ts`: `type CodeClipName = 'crouchWalk' | 'talk' | 'chop' | 'dig'`; `codeClip(name: CodeClipName, rig: { walk: THREE.AnimationClip; idle: THREE.AnimationClip }): THREE.AnimationClip | null`, keyframe tracks on the bones as loaded. Bones are found by case-insensitive name parts read from the loaded tracks (`hips`, `torso`, `upperleg`, `lowerleg`), never by full typed names, since GLTFLoader sanitises them (`UpperArm.L` becomes `UpperArmL`). `crouchWalk` is Walk's tracks with the hips 35% lower, the torso pitched 20° forward and the knees bent more, Walk's duration, looping seamlessly. The other three return null until Tasks 8 and 10b build them.
  - `CONFIG.PEOPLE = { height: 1.75 }`.

- [ ] **Step 1: Get the sources, never into the repo.** Copy the six bodies in `$SCRATCH/cc0-check/uacp/` and `$SCRATCH/cc0-check/uacp-lic/License.txt` into a new empty `$SCRATCH/uacp-src/`. List the pack's glTF folder with `python3 -I $SCRATCH/cc0-tools/dlist.py 1UNNT0MeVX0O04RGgu8aLkKe3fwB9_t-A` and fetch the other ten with `python3 -I $SCRATCH/cc0-tools/gdl.py $SCRATCH/uacp-src <id>=<Name>.gltf …` (all 16 if the copies are gone; pack folder `1sNi1AfenfPRrvRt5yfaj5QMMd6KKcUJ5`, page https://quaternius.com/packs/ultimatedanimatedcharacter.html). Each must parse as JSON with 23 joints and 17 animations.
- [ ] **Step 2: Write the failing tests:**
  - `characterFiles.test.ts` (a tiny GLB reader in the test: the 12-byte header, then the JSON chunk): "packed characters stay under 10 MB" (`public/characters/*` sums to at most `10 * 1024 * 1024`); "every body is a glTF 2 binary with one 23-joint skin and no animations" (joint names equal across all 16); "anims.glb holds the 17 clips once and no mesh" (names equal the P2-R1 list); "each body parses with GLTFLoader" (`new GLTFLoader().parse(buffer, '', …)` resolves; there are no textures, so no DOM).
  - `characters.test.ts`: "prepareBody merges a body into one skinned draw" (a synthetic group of three skinned meshes, Skin, Shirt and Pants, on one skeleton gives one `SkinnedMesh`, `parts` `['Skin','Shirt','Pants']` and `part` values 0..2); "makePerson tints by part and shares the rest" (shirt vertices get `p.shirt` as linear values, keep-role vertices keep their colour, `position` is the template's own attribute object, the skeleton is new); "a figure at yaw 0 faces −z"; "CLIP_NAMES covers every Motion" (each pack name is one of the 17, each `code:` name a `CodeClipName`).
  - `clips.test.ts` "crouchWalk loops and crouches": from a synthetic two-bone Walk whose bones are named `Hips` and `LowerLegL`, it has Walk's duration, each track's first and last values are equal, and the hips stand at most 0.7× Walk's height at every key; `codeClip('talk', …)` is null.
- [ ] **Step 3: Run them and see them fail.**
- [ ] **Step 4: Implement** `node scripts/pack-characters.mjs <srcDir> public/characters` (Node built-ins only): per body a `<Body>.glb` with the mesh, skin and nodes and only the buffer bytes they use; `anims.glb` once, from the first body; abort with a clear message if any body's joint or clip names differ from the first's. Run it, then implement `bodies.ts`, `characters.ts` and `clips.ts`.
- [ ] **Step 5: The look page** `lineup.html`: the game's lights and grass, the 16 bodies in two rows with 16 sample palettes, buttons for Idle, Walk, crouchWalk and lie, and the camera at 5 m or 15 m. In Chrome (dev server, CDP as in Phase 1), screenshot both distances and read `renderer.info.render.calls`.
- [ ] **Step 6: Decide.** UACP passes only if (a) crouchWalk reads as a crouch at 5 m and 15 m with no folded or broken limbs, (b) the 16 tinted bodies read as different plain people, (c) the size test passes, (d) the page draws one call per figure plus shadows. Record each criterion in the commit body. **If UACP fails, stop and report:** KayKit (copies in `$SCRATCH/cc0-check/kk-adv/x/` and `kk-anims/x/`; pages https://kaylousberg.itch.io/kaykit-adventurers and https://kaylousberg.itch.io/kaykit-character-animations) has six textured fantasy bodies, so the controller re-plans this task's tinting and Task 4's bodies before Task 4 starts.
- [ ] **Step 7: Credit** in `CREDITS.md`: the pack, Quaternius, CC0 1.0, the source URL, the 16 bodies, "repacked to GLB; clips stored once". Commit only the packed outputs.
- [ ] **Step 8: Green gate, then commit** `feat: CC0 people — packed bodies, one-draw tinted figures, a code-built crouch walk`.

### Task 2: Split Game.ts, run systems, and the dusk seam

**Files:**
- Create: `src/game/system.ts`, `src/game/runControl.ts`, `src/game/doors.ts`, `src/game/debugKeys.ts`
- Modify: `src/game/Game.ts`, `src/game/interact.ts`, `src/game/runFlow.ts`, `src/render/scene.ts`, `src/render/sky.ts`, `src/config.ts`
- Test: `tests/game/interact.test.ts`, `tests/game/runFlow.test.ts`, `tests/render/scene.test.ts`

**Interfaces:**
- Produces:
  - `interact.ts`: `interface UseAnchor { x: number; z: number; reach: number; target: Interaction; priority: number }`; `findInteraction(p, world, run, tp, extra: readonly UseAnchor[] = [])` weighs extra anchors with the built-in targets (priority 0): the highest priority in reach and inside the view cone wins, then the nearest.
  - `system.ts`: `interface StepFrame { dt: number; tp: TimePoint; input: InputFrame; player: PlayerState; target: Interaction | null }`; `interface RunSystem { anchors?(tp: TimePoint): readonly UseAnchor[]; use?(t: Interaction, f: StepFrame): boolean; step?(f: StepFrame): void; onClock?(e: ClockEvent, tp: TimePoint): void; draw?(dt: number, realDt: number): void; holding?(): boolean; dispose(): void }`. `use` returns true when it handled `t` (Game asks every system before acting itself); `step` runs after the player moves, before the Husks; `holding` is true while the system holds time still. `Game.systems: RunSystem[]`, empty after this task.
  - `runControl.ts`: `RunControl` owns the pointer lock, touch mode, engagement, the rotate card, the visibility and lock listeners, `PauseWatch`, `LockWait` and `HeldRedraw`; Game's `setTouch`, `setUpright` and `requestLock` delegate to it.
  - `doors.ts`: `startEscape`, `stepDoor`, `openCoreDoor` and `corePose` move here as a `Doors` class Game holds.
  - `debugKeys.ts`: `addDebugKeys(debug: DebugOverlay, host: DebugHost): void`, where `DebugHost` is an interface naming exactly what the keys touch.
  - `runFlow.ts`: `dawnSave(seed: number, cycle: number, run: RunState, player: Pick<PlayerState, 'x' | 'z' | 'yaw'>, seen: number[]): SaveData` replaces the literal in `act('save')`.
  - Phase 1 carry-over R17, the dusk seam: today the night far plane culls the base's perimeter wall at dusk while the background still differs from the fog colour, so a hard edge sweeps inward. `skyView(sky: Sky): { far: number; background: number }` in `scene.ts`: `u = clamp((FOG_DAY - sky.fogFar) / FAR_PLANE.blend, 0, 1)`; `background = mixHex(sky.background, sky.fogColor, u)`; `far = u < 1 ? viewFar(FOG_DAY) : viewFar(sky.fogFar)`, so the far plane shortens only once the background is the fog colour. `CONFIG.FAR_PLANE` adds `blend: 20`. `applySky(sky, lights, scene, background = sky.background)`; Game passes `skyView(sky).background` and sets the far plane from `skyView(sky).far` (so `sky.ts` never imports `scene.ts`).
- Rules: no other behaviour changes; `Game.ts` ends under 540 lines and no new file is over 250.

- [ ] **Step 1: Write the failing tests:**
  - `interact.test.ts`: "an extra anchor in reach and view wins over a farther page"; "an extra anchor behind the player, or past its reach, is ignored"; "a higher-priority anchor wins over a nearer one".
  - `runFlow.test.ts` "dawnSave copies the run and the player's spot" (the pages are copied, not aliased; `pos` is `{x, z, yaw}`).
  - `scene.test.ts`: "no seam at dusk or dawn: whenever the far plane is shorter than the day's, the background is the fog colour" (`skyView(skyAt(tp))` every 0.25 s through dusk and dawn of cycle 1); "the night still draws only fog + 10 m" (night t 50: `far` is `FOG_NIGHT + 10`); "by day nothing changes" (noon: the sky's own background, `far` `viewFar(FOG_DAY)`).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, moving code, not rewriting it.
- [ ] **Step 4: Green gate**, `wc -l src/game/Game.ts` under 540, and in Chrome: lock, pause, `?touch=1` and the debug keys behave as before; from the base's centre at dusk, screenshots at dusk t 10, 25 and 45 toward the perimeter wall show no hard edge as the fog closes.
- [ ] **Step 5: Commit** `refactor: split Game into the run shell, RunControl, doors and debug keys; run systems; no dusk seam`.

### Task 3: Places and the walk graph

**Files:**
- Create: `src/people/places.ts`, `src/people/walkGraph.ts`, `tests/people/walkGraph.test.ts`, `tests/purity.test.ts`
- Modify: `src/config.ts`

**Interfaces:**
- Consumes: `BASE_PROPS`, `BASE_SOLIDS`, `TREES`, `SPAWN`, `doorStep`, `toWorld`, `footprint` (`src/core/baseLayout.ts`).
- Produces:
  - `CONFIG.PEOPLE` adds `radius: 0.35, walk: 2.0, jog: 3.2`.
  - `type PlaceId`, `interface Spot { x: number; z: number; yaw: number }`, `PLACE_SLOTS: Record<PlaceId, number>`, `placeSpot(place: PlaceId, slot: number): Spot` (throws out of range), `MEETING_PLACES: readonly PlaceId[]`. Places and slots: `cookhouse` 18 (an arc 3–6 m before its door, facing it); `campfire` 18 (a ring 2.6–3.2 m out, facing in); `hut1`..`hut6` 3 each (at the door, facing in); `gateN/E/S/W` 2 each (2 m inside the gate); `outN/E/S/W` 2 each (the maze cell just outside the gate); `chartHouse` 3; `bellTower` 1; `healer` 3; `workshop` 4; `pen` 3; `fields` 4 (field1's edge nearest the hatch); `forestEdge` 3; `cage` 3 (round the hatch rim; an arrival stands at slot 0); and three meeting places of 3 huddled slots facing in: `meetForest` (5 m or more inside the tree block from its corner nearest the hatch), `meetWorkshop` (1.5 m behind the workshop's back wall), `meetCrops` (near field3's centre, between its pole rows).
  - `interface WalkGraph { nodes: readonly { x: number; z: number }[]; adj: readonly number[][] }`; `WALK_GRAPH`, built once by `buildWalkGraph()` from the cross paths' centre lines (a node every 8 m), four nodes ringing the hatch at (±3, ±3) that join the four arms around the solid cage, each spur's centre line, and every place spot joined to its 3 nearest nodes that have a clear line, as `nodeNear` finds them. An edge exists only where `segmentClear(ax, az, bx, bz, r = CONFIG.PEOPLE.radius): boolean` (the segment comes no nearer than `r` to any `BASE_SOLID`).
  - `interface Route { points: readonly { x: number; z: number }[]; length: number }`; `routeBetween(a: { place: PlaceId; slot: number }, b: { place: PlaceId; slot: number }): Route` (Dijkstra, memoised, from a's spot to b's); `nodeNear(x: number, z: number): number` (the nearest node with a clear line to the point).

- [ ] **Step 1: Write the failing tests:**
  - `walkGraph.test.ts`: "every walk-graph edge keeps clear of the solids" (re-checked with the test's own segment-to-box distance); "the graph is one piece" (a flood fill from `nodeNear(SPAWN)` reaches every node); "every place spot stands clear, inside the base" (every slot's circle of radius `PEOPLE.radius` overlaps no `BASE_SOLID`; every spot but the `out*` ones lies 1 m or more inside the walls' inner face; each `out*` spot's cell is outside the Yard and touches its gate's edge); "every place spot is reachable from SPAWN" (a route exists from `nodeNear(SPAWN)` to every spot, chaining along graph edges); "routes are the same on every call and every build" (`routeBetween` gives equal points twice; `buildWalkGraph()` deep-equals `WALK_GRAPH`); "meeting places have cover nearby" (a solid footprint, a trunk or a field within 4 m of slot 0).
  - `purity.test.ts` "core and people stay pure": for each file under `src/core` and `src/people`, `/from ['"]three(['"\/])/` must not match the comment-stripped text, and `/\bdocument\./`, `/\bwindow\./`, `/\blocalStorage\b/`, `/Math\.random/` must not match the text with string literals also stripped (so dialogue such as "…by the window." passes). It is a guard and passes at once.
- [ ] **Step 2: Run them and see them fail** (the purity guard already passes).
- [ ] **Step 3: Implement.** The forest meeting spot comes from a deterministic grid search: the first point deep enough with every trunk at least 1 m away.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the base's places and the walk graph people walk on`.

### Task 4: The cast and their routines

**Files:**
- Create: `src/people/cast.ts`, `src/people/routine.ts`, `src/people/cage.ts`, `tests/people/cast.test.ts`, `tests/people/routine.test.ts`
- Modify: `src/config.ts`, `src/dev/lineup.ts` (switch to the cast's palettes)

**Interfaces:**
- Consumes: Task 1 `BodyId`, `Palette`; Task 3 `placeSpot`, `routeBetween`.
- Produces:
  - `type NpcId` (the sixteen below plus `'tove' | 'arlo'`); `type Duty = 'leader' | 'runner' | 'chartmaker' | 'healer' | 'farmer' | 'cook' | 'builder' | 'herder' | 'lookout' | 'hand' | 'none'`; `interface NpcDef { id; name; body: BodyId; duty: Duty; dutyLabel: string; work: PlaceId; workSlot: number; hut: PlaceId; hutSlot: number; gate?: Dir; arrivesOn?: number; whisperer?: true; trustStart: number }`; `CAST: readonly NpcDef[]`, `npcDef(id): NpcDef`:

    | id | body | duty (label) | work | hut | trust | notes |
    |---|---|---|---|---|---|---|
    | rook | OldClassy_Male | leader (Leader) | chartHouse, fields, workshop in turn | hut1 | 30 | |
    | mara | Casual2_Female | runner (Lead runner) | — | hut2 | 15 | gate N |
    | ivo | Casual_Male | runner (Runner) | — | hut3 | 30 | gate E |
    | cass | Casual3_Female | runner (Runner) | — | hut2 | 20 | gate S |
    | oren | Casual2_Male | runner (Runner) | — | hut3 | 5 | gate W |
    | pell | Suit_Female | chartmaker (Chartmaker) | chartHouse | hut1 | 20 | |
    | juno | Doctor_Female | healer (Healer) | healer | hut2 | 15 | |
    | bram | Worker_Male | farmer (Farmer and woodcutter) | fields odd days, forestEdge even | hut4 | 30 | |
    | tamsin | Chef_Female | cook (Cook) | cookhouse | hut4 | 25 | |
    | ewan | Casual3_Male | builder (Builder) | workshop | hut3 | 20 | |
    | fen | Worker_Female | herder (Herder) | pen | hut4 | 0 | |
    | kit | Casual_Female | lookout (Lookout) | bellTower | hut1 | 20 | |
    | sol | Suit_Male | none (No duty) | campfire | hut5 | 0 | |
    | dace | Doctor_Male | hand (Woodcutter's hand) | forestEdge | hut6 | 10 | whisperer |
    | lio | Casual2_Male | hand (Builder's hand) | workshop | hut6 | 10 | whisperer |
    | wren | OldClassy_Female | hand (Farmer's hand) | fields | hut6 | 10 | whisperer |
    | tove | Casual3_Female | hand (Cook's hand) | cookhouse | hut5 | 20 | arrives day 18 |
    | arlo | Chef_Male | hand (Herder's hand) | pen | hut5 | 20 | arrives day 34 |

  - Slots: at the cookhouse and the campfire an NPC's slot is its `CAST` index, for meals, the fire and work alike; elsewhere `workSlot` and `hutSlot`, with Rook on slot 2 of fields and workshop and slot 1 of chartHouse.
  - `paletteFor(id: NpcId): Palette` from fixed lists (8 natural skin tones, 8 natural hair colours, muted clothes) with `rngFor(1, 'palette', id)`.
  - `CONFIG.PEOPLE` adds `jitter: 15, yieldMax: 3`; `CONFIG.CAGE = { every: 7, riseAt: 60, hatch: 2, liftSeconds: 8 }`; an arrival is present from `arriveAt = riseAt + hatch + liftSeconds` (70) on their day, once the cage is up.
  - `cage.ts`: `type CageEvent = { kind: 'supplies' } | { kind: 'arrival'; npc: NpcId }`; `cageEvent(day: number): CageEvent | null` (supplies on multiples of `CAGE.every`, an arrival on each `arrivesOn`).
  - `routine.ts`: `CYCLE = 825`; `cycleSeconds(tp: TimePoint): number` (day t, dusk 600 + t, night 660 + t, dawn 810 + t); `type Activity = 'eat' | 'work' | 'meet' | 'fire' | 'sleep' | 'away' | 'idle' | 'watch' | 'ring' | 'hurt' | 'cage'`; `interface Stop { from: number; place: PlaceId; slot: number; activity: Activity }`; `stopsFor(def: NpcDef, day: number, seed: number, home = false): Stop[]`, memoised on (id, day, seed, home), where `home` turns a runner's `away` stop into `work @ gate<gate>` (Task 7's Alt+P); `meetingPlace(seed: number, day: number): PlaceId` (`rngFor(seed, 'meet', day)` over `MEETING_PLACES`); `presentAt(def: NpcDef, tp: TimePoint): boolean`; `interface NpcPose { id: NpcId; x: number; z: number; yaw: number; gait: 'still' | 'walk' | 'jog'; activity: Activity; place: PlaceId; onStage: boolean }` (`place` is the current stop's).
  - `poseAt(def: NpcDef, tp: TimePoint, seed: number, cutAt: number | null = null, delay = 0, home = false): NpcPose` (`home` goes to `stopsFor`): the current stop is the latest whose `from` ≤ `cycleSeconds(tp) - delay`; the NPC walks the route from the previous stop's spot from `from` (runners jog every walk), then stands with the stop's activity. The stop before a day's first is the dawn idle at the hut. `sleep` (in the hut) and `away` (out of the gate) are off stage once arrived. A `meet` or `hurt` stop ends at `cutAt` when set, and the next stop starts then.
  - The stops, in cycle seconds, each `from` jittered by up to ±`jitter` with `rngFor(seed, 'routine', id, day)` except those marked **f**:
    - everyone: 0 **f** eat @ cookhouse; 100 work @ work; 520 eat @ cookhouse; 610 fire @ campfire; 690 sleep @ own hut; 810 **f** idle @ own hut.
    - runners: 0 **f** away @ out<gate>; 450 **f** idle @ gate<gate>, coming on stage at out<gate> and walking in; then supper, fire and sleep as everyone.
    - Kit: 100 work @ bellTower; 440 eat; 530 **f** watch @ bellTower; 600 **f** ring; 650 **f** fire; 700 **f** sleep.
    - whisperers: 300 **f** meet @ `meetingPlace(seed, day)`, slots 0..2 in `CAST` order; 420 work; the rest as everyone.
    - Rook's work is three stops: chartHouse at 100, fields at 220, workshop at 340. On a supplies day Rook and Ewan work @ cage slots 1 and 2 from 100 to 180. On an arrival day the arrival's first stop is `arriveAt` **f** cage @ cage slot 0, absent before it; their next stop is 220 **f** work.

- [ ] **Step 1: Write the failing tests** (seeds 1..5, days 1..40 unless stated; cut if slow):
  - `routine.test.ts`:
    - "routines are deterministic for a seed and time": `poseAt` equal on two calls; seeds 1 and 2 differ for some NPC on day 3.
    - "every routine stop is reachable on the walk graph from SPAWN".
    - "every walk ends before the next stop begins, with time to spare": route length ÷ speed ≤ `next.from - from - 2 * PEOPLE.yieldMax`.
    - "no NPC ever stands inside a BASE_SOLID" (Review Focus 2): seed 7, cycles 1..3 every 2 s, no on-stage NPC's circle overlaps a `BASE_SOLID`; at 300 time points over days 1..60 from `rngFor(7, 'times')`, each on-stage NPC is inside the walls or in its `out*` cell.
    - "no two NPCs stand on one spot": still, on-stage NPCs are at least 0.6 m apart, seed 7, cycles 1..3 every 2 s.
    - "runners leave at dawn and are home before dusk": each runner is off stage at 300 and on stage inside the walls at 560 and at dusk t 0.
    - "Kit is at the bell tower when dusk begins": at dusk t 0 she is within 0.5 m of `placeSpot('bellTower', 0)` with activity `ring`.
    - "everyone is in bed by night t 100 and up at dawn": nobody on stage at night t 100; everyone present on stage at dawn t 5.
    - "the whisperers meet daily in a covered place": at 400 the three stand at slots 0..2 of `meetingPlace(seed, day)`; over days 1..30 every meeting place comes up.
    - "a cut meeting sends them off early": with `cutAt` 1 s after the last of the three arrives, 3 s later each has gait `walk` and is more than 1 m from its slot, while uncut they still stand there.
    - "arrivals come up in the cage on their day": Tove is absent on day 17 and at `arriveAt - 1` of day 18, and on stage at `cage` slot 0 at `arriveAt + 1`; Arlo likewise on day 34.
  - `cast.test.ts`: "the cast: 16 people and 2 arrivals, mixed" (18 ids, 9 bodies of each sex; only Tove (18) and Arlo (34) have `arrivesOn`); "huts hold three each" (every (hut, hutSlot) unique and in range); "no two people on one body look alike" (they differ in (hair, shirt)); "cageEvent: supplies every 7 days, arrivals on 18 and 34" (7, 14, 21, 70 give supplies; 18 and 34 their arrivals; 1, 6, 8 null).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** `cast.ts`, `cage.ts`, `routine.ts`.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the cast of sixteen and their daily routines on the walk graph`.

### Task 5: People state, trust, story and save v3

**Files:**
- Create: `src/people/state.ts`, `tests/people/state.test.ts`
- Modify: `src/core/save.ts`, `src/game/runFlow.ts`, `src/game/Game.ts`, `src/main.ts`, `src/config.ts`
- Test: `tests/core/save.test.ts`, `tests/ui/menus.test.ts`, `tests/game/runFlow.test.ts`

**Interfaces:**
- Consumes: Task 4 `CAST`, `NpcId`, `presentAt`.
- Produces:
  - `interface Stores { seeds; crops; meals; logs; resin; herbs; cloth: number }`; `type BedStage = 'bare' | 'tilled' | 'sown' | 'ripe'`; `interface Bed { stage: BedStage; growth: number; wateredOn: number }` (one per field, field1..field4); `type Carry = 'meal'`; `interface StoryState { act: 1 | 2 | 3 | 4; flags: Record<string, number> }` (flag → the day it was set; names match `/^[a-z0-9.]{1,40}$/`, e.g. `met.bram`, `story.bram.1`, `spied.dace`, `duty.bram`, `special.ewan`).
  - `interface PeopleSave { trust: Record<NpcId, number>; story: StoryState; stores: Stores; beds: Bed[]; felled: number; fedFor: number; hands: Carry | null }`; `interface PeopleState extends PeopleSave { today: { day: number; got: string[] } }` (`today` is the once-a-day log, never saved).
  - `newPeople(): PeopleSave`: trust `trustStart`, act 1, no flags, stores `{ seeds: 6, crops: 4, meals: 2, logs: 4, resin: 0, herbs: 1, cloth: 2 }`, beds ripe, sown (growth 1), tilled, bare; `felled` and `fedFor` 0; hands null.
  - `livePeople(s: PeopleSave): PeopleState`, `snapshotPeople(s: PeopleState): PeopleSave`, `setFlag(s, flag, day)`, `hasFlag(s, flag): boolean`.
  - `readPeople(raw: unknown): PeopleSave`, lenient, never null: not an object → `newPeople()`; trust clamped to 0..max, unknown ids dropped, missing ids `trustStart`; stores whole numbers 0..9999 else the default; beds must be length 4 and valid, else the defaults; flags dropped if the name is bad or the value outside 1..1001; act outside 1..4 → 1; `felled`, `fedFor` whole numbers in range else 0; hands `'meal'` or null.
  - `CONFIG.TRUST = { max: 100, levels: [25, 50, 75], intro: 5, talk: 1, duty: 8, meal: 6, storyStep: 10, spied: -10 }`; `type TrustLevel = 0 | 1 | 2 | 3`; `TRUST_WORDS = ['Wary', 'Knows you', 'Trusts you', 'Close']`; `trustLevel(v: number): TrustLevel`.
  - `type TrustEvent = 'intro' | 'talk' | 'duty' | 'meal' | 'storyStep' | 'spied'`; `interface TrustChange { npc: NpcId; from: number; to: number; levelUp: TrustLevel | null; special: SpecialId | null }`; `applyTrust(s: PeopleState, npc: NpcId, e: TrustEvent, day: number): TrustChange | null` (null when nothing changed; `talk`, `duty`, `meal` and `spied` count once per NPC per day, `intro` once ever; it resets `today` when `day` is new).
  - `type SpecialId`; `SPECIALS: Record<NpcId, { level: TrustLevel; id: SpecialId; label: string; live: boolean } | null>`. A special unlocks the first time trust reaches its level, sets `special.<npc>`, and stays unlocked whatever trust does later. Live: Ewan 2 `sharpTools` ("Ewan sharpens your tools: fewer strokes for every job."), Tamsin 1 `gossip` ("Tamsin tells you the kitchen talk."). Hooks: Juno 1 `remedy`, Kit 1 `lateList`, Pell 2 `schedule`, Mara 2 `route`, Bram 2 `resin`, Fen 2 `wool`, Rook 2 `ear`, Ivo 2 `cache`, Cass 2 `rhythm`, Oren 3 `rival`; the rest null.
  - `save.ts` (C7): `SaveData` is `{ v: 3; …the v2 fields…; people: PeopleSave }`. `readSave` takes `v: 2` (migrated with `newPeople()`) and `v: 3` (`readPeople(raw.people)`), the v2 fields as strict as before. `exportText` writes v3; `importSave` takes a file `v` of 2 or 3 whose save has the same `v`.
  - `startSave` and `dawnSave(…, people: PeopleSave)` carry the block. Game holds `readonly people: PeopleState` and saves `snapshotPeople` at dawn.
  - Phase 1 carry-over R18: `deathSave(kv, slot, last, strokes): { save: SaveData; stored: boolean }`; `main.ts` passes a refused write into the reload (`GameOptions.deathRefused`), and the reloaded run shows the same once-a-run save-refused toast as a refused dawn save (`SaveWarning.after(false)`). The `SaveData.cycle` comment says "any whole number from 0 to MAX_CYCLE (1000)".

- [ ] **Step 1: Write the failing tests:**
  - `state.test.ts`: "trust stays within 0..max" (2000 events from `rngFor(3, 'trust')`); "levels at 25, 50 and 75" (`trustLevel` of 0, 24, 25, 49, 50, 74, 75, 100 gives 0, 0, 1, 1, 2, 2, 3, 3); "duty and meal count once per NPC per day" (two Bram `duty` events on day 4 give one gain, day 5 gains again, Juno unaffected); "a special unlocks once and stays" (Ewan passing 50 returns `sharpTools` once and sets `special.ewan`; falling below and rising again returns null and the flag stays).
  - `save.test.ts`: "a v3 save round-trips with its people" (changed flags, stores and beds survive `saveSlot` then `loadSlot`); "a day-40 v2 save migrates: default people, the slot reads Day 40" (Review Focus 1: a stored literal v2 object at cycle 39 loads as `v: 3` with `people` deep-equal to `newPeople()`, `slotSummaries` gives `{slot, day: 40, seed}`, `exportSlot` writes v3, `presentAt` is true for Tove and Arlo on day 40); "a v2 export still imports"; "a damaged people block clamps; it never makes the save unreadable" (Review Focus 1: trust 250 → 100, id `bob` dropped, `stores.seeds` −3 → 6, flag `Bad Flag!` dropped, beds of length 2 → defaults, `people: "x"` → `newPeople()`); "unreadable stays unreadable" (`v: 4`, `v: 1`, and v3 with a bad `seen` give `{ unreadable: true }`); "a day-60 save with 300 flags fits in 200 kB"; "deathSave says whether storage took it" (a KV whose `setItem` throws gives `stored: false` and the save with one more catch).
  - `menus.test.ts` "a migrated v2 slot reads as a normal slot": `slotLabel` gives `Slot 1 · Day 40`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**; move every existing test `SaveData` literal to `v: 3` with `people: newPeople()`.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: trust, story flags and stores; saves v3 with a v2 migration; a refused death save warns`.

### Task 6: The conversation engine

**Files:**
- Create: `src/people/talk.ts`, `src/people/lines/index.ts`, `src/people/lines/rook.ts`, `src/people/lines/sol.ts`, `tests/people/talk.test.ts`, `tests/people/scripts.test.ts`
- Modify: `src/config.ts`

**Interfaces:**
- Consumes: Task 5 `PeopleState`, `applyTrust`, `setFlag`, `TrustLevel`, `Carry`.
- Produces:
  - `interface Cond { trust?: [TrustLevel, TrustLevel]; act?: number[]; days?: [number, number]; flag?: string; notFlag?: string; since?: { flag: string; days: number }; within?: { flag: string; days: number }; phase?: Phase[]; carrying?: Carry | null; meeting?: boolean; dutyToday?: boolean }`: every field present must hold; ranges include both ends; `since` means set at least `days` ago, `within` at most.
  - `type Effect = { flag: string } | { trust: TrustEvent } | { giveMeal: true } | { breakMeeting: true }`; `interface Reply { text: string; when?: Cond; next: string | 'end'; effects?: Effect[] }`; `interface TalkNode { lines: string[]; replies: Reply[] }` (a node's lines always show together); `interface Line { text: string; when?: Cond }`.
  - `interface Script { npc: NpcId; openers: { when: Cond; node: string; everyday?: boolean }[]; nodes: Record<string, TalkNode>; everyday: Line[]; silent?: { when: Cond; lines: string[] }; caught?: string[]; storyTopics: { step: 2 | 3 | 4; topic: string }[] }`. The first opener that holds wins; with `everyday: true`, the day's everyday line comes before the node's lines: among the lines whose `when` holds, the first such group in list order (lines whose `when` are deep-equal by `JSON.stringify` form a group), taken in turn by day. `caught` is a whisperer's curt lines when a meeting breaks (Task 9).
  - `interface TalkCtx { npc: NpcId; trust: number; day: number; act: number; phase: Phase; flags: Record<string, number>; carrying: Carry | null; meeting: boolean; dutyToday: boolean }`; `interface TalkView { npc: NpcId; node: string; lines: string[]; replies: { text: string; index: number }[] }` (only the replies that hold; `index` is the reply's place in its node).
  - `openTalk(s: Script, ctx: TalkCtx): { kind: 'talk'; view: TalkView } | { kind: 'silent'; line: string } | null` (silent lines taken in turn by day); `chooseReply(s, view, index, ctx): { view: TalkView | null; effects: Effect[] }` (`index` is a node index); `applyEffects(st: PeopleState, npc: NpcId, effects: readonly Effect[], day: number): { changes: TrustChange[]; breakMeeting: boolean }` (`giveMeal` needs `hands === 'meal'`, clears it and applies `meal`).
  - `checkScript(s: Script): string[]`, one message per fault. It walks every opener and every node reachable through replies, applying effects along each path, under every combination of trust 0, 25, 50, 75; days 1, 2, 4, 6, 9, 18, 34; phases day, dusk, night, dawn; every subset of the flags the script mentions, each set flag dated the day before (more than 8 flags is itself a fault); `carrying` null or meal; and `meeting` and `dutyToday` both ways where mentioned. Faults: no opener and no silent line holds; a node shows fewer than 2 or more than 4 replies; a `next` names no node; a node can't reach `'end'`; an empty line; a line over 200 or a reply over 80 characters; a `storyTopics` step missing or repeated.
  - `class TalkSession { constructor(script: Script, ctx: TalkCtx, openedAt: number); view: TalkView | null; press(shown: number, now: number): Effect[] | null; close(): void }`: `openedAt` and `now` are real seconds (`performance.now() / 1000`), since the talk pause freezes the game clock and `viewSeconds`; `press` takes the reply's position on screen and chooses `view.replies[shown].index`; within `TALK.openGrace` s of `openedAt` it returns null; a chosen reply's flag effects also go into the session's own `ctx.flags`, so the next node sees them; `close` applies nothing. `CONFIG.TALK = { openGrace: 0.25 }`.
  - `lines/index.ts`: `SCRIPTS: Partial<Record<NpcId, Script>>`; `scriptFor(id): Script`, falling back to `fallbackScript(id)` (one everyday line, "They nod and go back to their work.", replies "Later." and "Sorry, carry on.") until Task 13b removes it.
  - **The common set**, every script but Sol's (Tasks 13a and 13b write the rest to it). Openers run in this order: `meeting` (whisperers only), intro, the NPC's extras, evening, trust openers. Every line is new, plain, anxious and human; none names the player (the name comes in Phase 4) or gives away a Phase 4 secret (the whisperers never say what they hide; nothing names the sealed zone). A conditional extra line is either an everyday line placed ahead of the day bands (so it wins while it holds) or its own opener and node. Lines never set flags; replies do.

    | Part | Count | Condition | Notes |
    |---|---|---|---|
    | intro | 1 node: 2–4 lines, 3 replies | `notFlag met.<id>` | replies set `met.<id>` and apply trust `intro` |
    | trust openers | 4, one per level: 1–2 lines; 2 replies of their own, plus at most the story reply and the meal reply | `trust` level | `everyday: true` |
    | story reply | on each trust opener at level ≥ 1 | `notFlag story.<id>.1` | opens story step 1 |
    | meal reply | on each trust opener; 1 thanks line follows | `carrying: 'meal'` | effect `giveMeal` |
    | day bands | 6 everyday lines, ≤ 90 characters | 2 for days 1–3, 2 for 4–8, 2 from 9 | |
    | evening | 1 opener and node: 1 line, 2 replies | phase dusk | at the fire |
    | duty | 1 everyday line ahead of the bands | `dutyToday` | Bram, Tamsin, Juno, Ewan, Fen |
    | story step 1 | 1 node: 3–5 lines, 2 replies | level ≥ 1 | replies set `story.<id>.1` and apply trust `storyStep` |
    | story steps 2–4 | topics only | — | in `storyTopics`, unreachable until Phase 4 |

  - Rook and Sol (written in this task):

    | id | Extra lines (count, topic, condition) | Step 1 | Steps 2–4 |
    |---|---|---|---|
    | rook | 1 opener and node, `notFlag rook.rules`, stating the three rules exactly: "Be friendly to each other." / "Everyone has a duty. Be part of the team and work." / "Never go out into the maze."; its replies set `rook.rules`. 1 everyday line ahead of the bands, days ≥ 2: why the maze is off limits | he scratches a mark for each day on the cage rim, once missed one, and doesn't know which | the first person he lost; what you would change; standing with him at the council |
    | sol | no common set. `silent`: 3 narration lines, in turn by day, while `notFlag rescue`; 1 placeholder opener and node on `flag rescue` (2 lines, 2 replies) for Phase 4 to replace | — | after the rescue: his first words; what he saw; where the old pages went |

- [ ] **Step 1: Write the failing tests:**
  - `talk.test.ts`, on fixture scripts: "the first opener that holds wins; everyday lines lead in, taken by day" (at trust 30 the `known` opener wins, `lines[0]` is the day's everyday line, the next day the group's next one; a conditional group ahead of the bands wins while it holds); "conditions gate on trust, act, day, flag, since, within, phase, carrying, meeting and dutyToday" (one fixture reply per field, visible exactly when its condition holds); "a reply's effects come back and its next node opens; 'end' closes"; "a chosen flag shows in the next node" (a reply setting `x` leads to a node whose `flag x` reply is visible); "press picks by screen position" (with reply 0 hidden, `press(0, …)` chooses node reply 1); "applyEffects sets flags, moves trust and hands over the meal once" (`giveMeal` with empty hands does nothing); "a choice within openGrace of opening is ignored" (Review Focus 3: `press(0, opened + 0.1)` null, `press(0, opened + 0.3)` the effects); "closing a conversation without a choice applies no effects" (Review Focus 4: `PeopleState` stays deep-equal); "checkScript names each fault" (one broken fixture per fault gives exactly that message; a sound fixture `[]`).
  - `scripts.test.ts`, over every entry in `SCRIPTS` (it keeps checking as Tasks 13a and 13b add scripts): "every script has no dead ends" (`checkScript` is `[]`); "each script has the common set" (every script but Sol's has an intro opener on `notFlag met.<id>`, an opener for each trust level, a meal reply on each trust opener, a story step 1 node, `storyTopics` 2–4, and 2 day-band lines for each of days 1–3, 4–8 and 9+, except Tove and Arlo, whose 4 start on their arrival day); "Sol says nothing before the rescue" (`openTalk` gives `silent` without flag `rescue`, a talk view with it); "Rook states the three rules" (his rules node holds the three sentences verbatim; its replies set `rook.rules`).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, and write `rook.ts` and `sol.ts`.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: written conversations gated on trust, act, day and flags; a dead-end checker`.

### Task 7: People on stage

**Files:**
- Create: `src/people/sim.ts`, `src/render/people.ts`, `src/game/people.ts`, `tests/people/sim.test.ts`, `tests/render/people.test.ts`
- Modify: `src/main.ts`, `src/game/Game.ts`, `src/game/debugKeys.ts`, `src/ui/controls.ts`, `src/config.ts`

**Interfaces:**
- Consumes: Task 1 `CharacterKit`, `makePerson`, `CLIP_NAMES`, `figureYaw`; Task 2 `RunSystem`; Task 4 `poseAt`, `presentAt`, `paletteFor`, `CAST`; Task 5 `PeopleState`.
- Produces:
  - `CONFIG.PEOPLE` adds `yieldDist: 0.9, draw: { far: 60, animate: { high: 35, medium: 30, low: 20 }, slowEvery: 4, shadow: 25 }`.
  - `class PeopleSim` (pure): `constructor(seed: number)`; `step(tp: TimePoint, dt: number, player: { x: number; z: number }): void`; `poses: readonly NpcPose[]` (those present, in `CAST` order); `cut(id: NpcId, day: number, at: number): void` (sets `cutAt` for that NPC's current `meet` or `hurt` stop; a cut belongs to its day); `everyoneHome: boolean` (debug: the sim passes `home = true` to `poseAt`).
  - C2, the wait: when the 0.3 m of route ahead of a walking NPC passes within `yieldDist` of the player, it holds still facing the player for up to `yieldMax` s, then walks through, ignoring the player for the next 2 m. The wait is the NPC's `delay`, which covers the current walk only: it resets on arrival, on a new day and on any clock jump over 1 s.
  - `render/people.ts`: `animTier(dist: number, inView: boolean, tier: Tier): 'full' | 'slow' | 'hidden'` (hidden out of view or past `draw.far`; full within `draw.animate[tier]`; otherwise slow, the mixer stepping every `slowEvery`th frame on the summed dt); `motionFor(pose: NpcPose): Motion` (gait walk → walk, jog → jog; eat, fire → sit; work @ fields → dig; work @ forestEdge, workshop or cookhouse → chop; work @ healer or pen → pickUp; ring → chop; hurt → lie; otherwise idle; `pose.place` gives the place); `class PeopleView extends THREE.Group` with `setKit(kit: CharacterKit): void` (one figure per NPC with `paletteFor`, each with its own `AnimationMixer`, crossfading 0.25 s between motions; a motion missing from `kit.clips` plays idle) and `update(poses, camera: THREE.Camera, dt: number, tier: Tier): void`; shadows cast only within `draw.shadow` m on High.
  - `GameOptions.characters: Promise<CharacterKit>`; `main.ts` starts `loadCharacters(\`${import.meta.env.BASE_URL}characters/\`, BODY_IDS)` once at page load (C8); a failed load logs once and the run plays on without figures.
  - `class PeopleSystem implements RunSystem` in `src/game/people.ts` owns the sim and the view, draws with `realDt`, adds no collision, and after `setKit` compiles the scene once (`renderer.compile(scene, camera)`) so the figures' first sight doesn't stall. Debug key **Alt+P** ("everyone stays in the base") toggles `everyoneHome`.

- [ ] **Step 1: Write the failing tests:**
  - `sim.test.ts`: "with nobody in the way the sim is the routine" (poses equal `poseAt` for every NPC every 5 s over cycle 2 of seed 4); "a walking NPC waits for a player on its path, then walks on; the walk still ends before the next stop" (a player on Bram's breakfast route holds him 0.9–1.2 m away for 3 s, then he passes; a player there for 60 s still lets him arrive before his next stop); "after a clock jump every pose equals poseAt" (Review Focus 2: build a wait and cut a meeting, then jump 30 s: every pose equals `poseAt` with no delay and that day's cut; jump to the next day: no cut); "everyoneHome keeps the runners in the base at noon".
  - `people.test.ts`: "animTier" (hidden out of view or at `draw.far + 1`; full at 10 m on every tier; at 30 m slow on Low and full on High); "motionFor" (hurt → lie, fire → sit, jog → jog, work at Rook's fields stop → dig, at his workshop stop → chop); "eighteen people cost eighteen draws" (a `PeopleView` on a synthetic 18-figure kit has 18 Mesh descendants; a hidden figure has `visible === false`; a kit without `talk` plays idle for it).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, with an Alt+P row in `DEBUG_CONTROLS`.
- [ ] **Step 4: Measure** in Chrome (dev server, `?debug=1`, CDP) on High at noon with Alt+P and at breakfast (day t 30, the cookhouse crowd in view): draw calls, fps, ms per frame and mixers stepped, against the Phase 1 baseline of 123–167 draws, recorded in the commit body. Both must be at most 250 draws at a steady 60 fps: over 250 draws, cut `draw.shadow` or `draw.far`; under 60 fps, widen the slow band.
- [ ] **Step 5: Green gate, then commit** `feat: the people walk their routines, animated near and in view`.

### Task 8: Talking, and the People tab

**Files:**
- Create: `src/ui/dialogue.ts`, `src/ui/peopleTab.ts`, `tests/ui/peopleTab.test.ts`
- Modify: `src/config.ts`, `src/game/people.ts`, `src/game/Game.ts`, `src/game/runControl.ts`, `src/game/interact.ts`, `src/game/gameUi.ts`, `src/game/pause.ts`, `src/game/input.ts`, `src/game/debugKeys.ts`, `src/render/people.ts`, `src/render/clips.ts`, `src/ui/controls.ts`, `src/ui/debug.ts`, `src/ui/journal.ts`, `src/ui/styles.css`, `src/audio/audio.ts`
- Test: `tests/game/interact.test.ts`, `tests/game/pause.test.ts`, `tests/game/input.test.ts`, `tests/game/touch.test.ts`, `tests/ui/controls.test.ts`, `tests/render/clips.test.ts`, `tests/render/people.test.ts`, `tests/audio/audio.test.ts`

**Interfaces:**
- Consumes: Task 6 `TalkSession`, `scriptFor`, `openTalk`, `applyEffects`; Task 7 poses, `PeopleView`.
- Produces:
  - `Interaction` adds `{ kind: 'talk'; npc: NpcId }`, anchored at each on-stage NPC with `reach: CONFIG.PEOPLE.talkReach` (add `talkReach: 2.0`) and priority 0. The prompt table becomes `useText(t: UseTarget): { prompt: string; verb: string }` (talk: `Talk to ${name}`, verb `Talk`); `promptText` and `useLabel` keep their outputs for every existing kind.
  - C1: `PauseState` adds `talking: boolean`; `PauseReason` adds `'talk'`, ranked before `'menu'`; Game sets `talking` from any system's `holding()`. `soundHeld('talk', s)` is `s.tabHidden`; the redraw is not held; `controlsShown(touch, 'talk', …)` is false. `canvasClickLocks(drawing: boolean, holding: boolean): boolean` in `pause.ts` is false for either, and `onCanvasClick` asks it, so a click beside the panel never takes the lock.
  - The flow: `PeopleSystem` builds the `TalkCtx` from the people state, the clock and the partner's pose (`carrying` from `hands`; `meeting` when the pose's activity is `meet`; `dutyToday` false until Task 10b). The session's `openedAt` and `now` are real seconds (`performance.now() / 1000`): the talk pause freezes the game clock. Opening frees the pointer lock on desktop and is a `talk` trust event (once a day). Picking the last reply calls `Game.requestLock()` inside that click or keydown (a user gesture). Esc closes with no effects, and the run lands on "Click to resume" (Esc grants no activation). A silent line (Sol) is a toast that sets `met.sol` and opens nothing.
  - `class DialoguePanel { open(name: string, view: TalkView, touch: boolean): void; close(): void; isOpen; onChoose: (shown: number) => void; onClose: () => void }`: its own keydown listener takes 1–4 and Esc while open; reply buttons take a click or tap; replies read `1  …` (no digit in touch mode); 4 replies of 80 characters fit at 640 × 360 in the bottom 40%, scrolling inside if needed.
  - The partner faces the player and plays `talk`: `PeopleView.update(…, talk: { id: NpcId; x: number; z: number } | null)` turns that figure to (x, z) and plays `talk`; `codeClip('talk')` is head nods and hand gestures over Idle, 3 s, looped. `AudioEngine.murmur(pos: SoundPos, voice: number): void`, a few soft filtered syllables per line shown, `voice` a hash of the NPC's id.
  - `InputFrame.journal` is true for Tab or J. `DEBUG_CONTROLS` swaps `'1'`, `'2'`, `'3'` for `'Alt+1'`, `'Alt+2'`, `'Alt+3'` (C6).
  - `JournalTab` adds `'people'`; Q turns map, pages, code, people. `peopleRows(s: PeopleState, day: number): { id: NpcId; name: string; duty: string; trust: string; bar: number; special: string | null }[]`: only NPCs flagged `met.<id>` and present, in `CAST` order; `trust` the `TRUST_WORDS` entry; `bar` `Math.round(trust / 20)`; `special` the label when `special.<id>` is set.
  - Phase 1 carry-over R16: in touch mode the journal map's zoom-button stack covers about 48 px of the map's south-east corner, because `.touch-mode .journal` (inside the `max-height: 500px` block of `styles.css`) resets `--map` without the zoom strip and sets `--pane: var(--map)`. Keep the strip there as the desktop rule does: `--map` takes `2 * var(--zoom) + 16px` off the room and `--pane` adds it back.

- [ ] **Step 1: Write the failing tests:** `interact.test.ts` "the nearest NPC in reach and view is the talk target; a nearer page still wins"; `touch.test.ts` "prompt text: Talk to Bram; touch drops the key, the Use button says Talk"; `pause.test.ts` "a conversation holds time but not the sound or the view" (reason `'talk'`, `soundHeld` false, `controlsShown` false), "a hidden tab mutes a talk" (`soundHeld('talk', { tabHidden: true, … })` true) and "a canvas click during a talk takes no lock" (`canvasClickLocks(false, true)` false, `canvasClickLocks(false, false)` true); `input.test.ts` "J opens the journal like Tab"; `controls.test.ts` "digits are free for replies: the debug time keys are Alt+1..3" (Review Focus 3: `DEBUG_CONTROLS` has no plain digit; `GAME_CONTROLS` has rows for J, for `1–4 or click`, and talking on the E row; `TOUCH_CONTROLS` has `Tap a reply`); `peopleTab.test.ts` "lists only the people met, present, in cast order, with their trust word and special" (with `met.bram` and `met.fen` the rows are `[bram, fen]`; Bram at 52 reads `Trusts you` with bar 3; Tove unlisted before day 18; with `special.ewan` set, Ewan shows his label); `clips.test.ts` "talk loops on the idle pose" (Task 1's talk-null check becomes a dig-null one); `people.test.ts` "the talk partner turns to the player and talks"; `audio.test.ts` "without an AudioContext, murmur does nothing and never throws".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate**, then in Chrome: talk to Rook with E, then 2, then a click (a click beside the panel takes no lock); Sol gives the toast; J opens the People tab; in `?touch=1`, tap through a conversation. R16 check: at 844 × 390 with the `touch-mode` class, open the journal map and confirm the zoom stack's bounding rect never meets the map canvas's.
- [ ] **Step 5: Commit** `feat: talk to people with E or Use; replies by 1–4, click or tap; the People tab`.

### Task 9: Crouch and the whisperers

**Files:**
- Create: `src/people/cover.ts`, `tests/people/cover.test.ts`
- Modify: `src/game/player.ts`, `src/game/input.ts`, `src/game/touch.ts`, `src/game/nightFlow.ts`, `src/game/people.ts`, `src/game/Game.ts`, `src/ui/touchControls.ts`, `src/ui/hud.ts`, `src/ui/controls.ts`, `src/render/scene.ts`, `src/core/husk.ts`, `src/audio/audio.ts`, `src/audio/soundscape.ts`, `src/people/sim.ts`, `src/config.ts`
- Test: `tests/game/player.test.ts`, `tests/game/input.test.ts`, `tests/game/touch.test.ts`, `tests/game/collision.test.ts`, `tests/core/husk.test.ts`, `tests/audio/soundscape.test.ts`, `tests/people/sim.test.ts` (existing `PlayerState` and soundscape fixtures gain `crouched: false` / `crouch: false`)

**Interfaces:**
- Consumes: Task 5 `Bed`, `applyTrust`, `setFlag`; Task 4 `meetingPlace`; Task 6 `scriptFor`; Task 7 `PeopleSim`.
- Produces:
  - `CONFIG.CROUCH = { walk: 1.8, eye: 1.0, ease: 0.2, huskProximity: 1.2, stepVolume: 0.35, stepInterval: 1.4 }`; `CONFIG.WHISPER = { notice: 10, watcherClear: 1.5 }`.
  - C3: `PlayerState.crouched: boolean`; `MoveInput.crouch: boolean` (a press toggles); `stepPlayer` walks a crouched player at `CROUCH.walk`, and a sprint press stands them up and sprints in the same step. `eyeHeight(current: number, crouched: boolean, dt: number): number` in `player.ts` eases between `PLAYER.eye` and `CROUCH.eye` over `ease` s; Game passes it to `placeEye(p, shake, seconds, eye: number)`. C is an edge key; `TouchFrame.crouch` comes from a `touch-crouch` button labelled `Crouch` or `Stand`, ORed in `withTouch`. `PlayerView.crouched` makes `canSee`'s close sense use `huskProximity`. Crouched steps play at `stepVolume` (`AudioEngine.footstep(sprint, volume = 1)`), `stepInterval` times further apart; the HUD shows `Crouching` under the stamina bar.
  - C5: `interface Cover { box: BaseBox; depth: number; low: boolean }`; `coverOf(beds: readonly Bed[]): Cover[]`: the footprints of kinds cookhouse, healer, workshop, chartHouse, bellTower and hut, and the shelter's walls (tall); the pen, field3 always, and any other field whose bed is sown or ripe (low, depth 1); the forest's tree block (low, depth 3). `seenBy(w: { x: number; z: number }, p: { x: number; z: number; crouched: boolean }, cover: readonly Cover[]): boolean`: seen within `notice`, unless the line from p to w crosses a tall box, or p is crouched and that line, less its last `watcherClear` m, runs through low cover for at least that cover's depth.
  - C4: `PeopleSim.watch(player: { x: number; z: number; crouched: boolean }, cover: readonly Cover[], st: PeopleState, day: number): { toasts: string[]; changes: TrustChange[] }`, which `PeopleSystem.step` calls. While the whisperers stand at `meet`, if one `seenBy` the player, it cuts all three now and toasts the nearest one's curt line as `${name}: ${line}` (their script's `caught`, in turn by day, or `Not now.` before Task 13b writes them); if the player was also crouched, it applies `spied` to each, sets `spied.<id>`, and adds `They saw you creeping up.` Talking to one mid-meeting opens their `meeting` opener (Task 13b), whose replies carry `breakMeeting`; `PeopleSim.breakMeeting(): void` cuts all three whisperers now, and `PeopleSystem` calls it when `applyEffects` returns `breakMeeting`.

- [ ] **Step 1: Write the failing tests:**
  - `player.test.ts`: "crouched walks slow and never sprints; Shift stands you up" (one second forward covers 1.8 m; with sprint held, `crouched` turns false and the speed is `PLAYER.sprint`); "the eye eases down and back".
  - `input.test.ts` "C toggles crouch once per press"; `touch.test.ts` "the Crouch button toggles, and its label follows".
  - `husk.test.ts` "a crouched player is sensed only within 1.2 m behind a Husk": at 2 m behind, standing is sensed and crouched is not; at 1 m both are.
  - `cover.test.ts` "seen and unseen", from one whisperer: standing in the open at 8 m seen, at 11 m unseen; crouched in the open at 8 m seen; crouched with field3 between unseen, standing with it between seen; standing behind the workshop unseen; crouched with 2 m of forest between (past `watcherClear`) seen, with 4 m unseen; a bare field gives no cover and a ripe one does. "every meeting place can be crept up on": for each, some point 6–9 m from slot 0, clear of every solid by the player radius, is unseen by all three slots when crouched.
  - `sim.test.ts` "a meeting the player walks up to breaks without trust loss; creeping up and being seen costs each whisperer once": walking up, `watch` cuts the meeting, toasts one line naming the nearest whisperer, and returns no changes; creeping up returns three `spied` changes, and a second sighting the same day none. "a breakMeeting reply sends all three off": after `breakMeeting()` mid-meeting, 3 s later each whisperer walks and is more than 1 m from its slot.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, with control rows for C and the Crouch button.
- [ ] **Step 4: Green gate**, then in Chrome creep unseen through field3 to a meeting and stand: they scatter and walk off.
- [ ] **Step 5: Commit** `feat: crouch (C, Crouch button); the whisperers meet and scatter`.

### Task 10a: Duties, mini-tasks and crops (pure)

**Files:**
- Create: `src/people/duties.ts`, `src/people/tasks.ts`, `src/people/crops.ts`, `tests/people/duties.test.ts`, `tests/people/tasks.test.ts`, `tests/people/crops.test.ts`
- Modify: `src/core/baseLayout.ts`, `src/render/base.ts`, `src/people/state.ts`, `src/config.ts`
- Test: `tests/core/baseLayout.test.ts`, `tests/render/base.test.ts`

**Interfaces:**
- Consumes: Task 5 `Stores`, `Bed`, `PeopleState`, `applyTrust`, `setFlag`; Task 4 `NpcId`.
- Produces:
  - C12: `BaseKind` adds `'board' | 'woodpile' | 'herbBed'`, with `prop('dutyBoard', 'board', -10, 10, 2.4, 0.3)`, `prop('woodpile', 'woodpile', -12, 50, 3, 1.5, 1)`, `prop('herbBed', 'herbBed', -42, 28, 8, 4, 0, false)`. If a layout rule fails, move the prop the least distance that passes and say so in the commit. `BUILDERS` in `render/base.ts` gains board, woodpile and herbBed.
  - `CONFIG.DUTIES = { beat: 0.8, beatWindow: 0.25, hold: 0.8, reach: 2.2, leave: 12, walkFor: 4, near: 15 }`; `CONFIG.CROPS = { growDays: 3 }`.
  - `duties.ts`: `type DutyId = 'farmer' | 'woodcutter' | 'cook' | 'healer' | 'builder' | 'herder'`; `DUTY_WITH: Record<DutyId, NpcId>` (farmer and woodcutter Bram, cook Tamsin, healer Juno, builder Ewan, herder Fen); `BOARD_DUTIES: readonly DutyId[]`, `['farmer']` until Task 11; `boardDuty(seed: number, day: number): DutyId | null`: the farmer on day 1, then from `rngFor(seed, 'board', day)` over `BOARD_DUTIES`, never the day before's, the farmer only on odd days and the woodcutter only on even days (Bram's places); null when nothing fits (the board says `No duty today.`).
  - `type StationId = 'bed1' | 'bed2' | 'bed3' | 'bed4' | 'board' | 'trough' | 'store' | 'hearth' | 'serve' | 'woodpile' | 'fellTree' | 'resin' | 'herbBed' | 'healerDoor' | 'workbench' | 'repair' | 'penFeed' | 'penFence'`; `stationSpot(id: StationId, day: number, seed: number, felled: number): { x: number; z: number }`. The cookhouse has three: the hearth at its door step, the store 1 m off its side wall, the serving spot (Task 12's Eat / Take a bowl) at its other front corner. Beds are each field's edge nearest the hatch; the trough is the pen gate; the rest come from door steps and the new props. Every station spot stands at least 2.5 m from every `placeSpot` slot, so no NPC stands on one. `fellTree`, `resin` and `repair` come in Task 11.
  - `type Gesture = 'hold' | 'tap' | 'rhythm' | 'carry'`; `interface TaskStep { gesture: Gesture; count: number; at: StationId | 'bed'; from?: StationId | 'bed'; verb: string; prompt: string }` (`bed` is the bed the task started at): one count of hold is `hold` s held then let go; of rhythm a press within ±`beatWindow` of a beat (every `beat` s); of tap a press; of carry Use at `from` to pick up, then Use at `at` to put down.
  - `type TaskId`; `interface TaskDef { id: TaskId; duty: DutyId; start: StationId | 'bed'; steps: TaskStep[]; needs: Partial<Stores>; gives: Partial<Stores> }`; `TASKS: Record<TaskId, TaskDef>`. The farm (counts are starting values the time test tunes): `farm.till` rhythm 72 at the bed (three rows); `farm.plant` carry 1 store→bed, tap 30, carry 2 trough→bed, needs seeds 2; `farm.water` carry 4 trough→bed, tap 10; `farm.harvest` hold 24 at the bed, carry 1 bed→store, gives crops 4.
  - `farmTaskFor(bed: Bed, day: number): TaskId | null`: bare → till, tilled → plant, sown and not watered today → water, ripe → harvest, else null (`Nothing more to do here today.`).
  - A scaled count is `Math.max(1, Math.round(count * scale))`, shared by `TaskRun` and `minSeconds`; `bed` is 1..4 (station `bed<n>`, `beds[bed - 1]`).
  - `minSeconds(def: TaskDef, scale = 1, bed = 1): number`, measured at day 1 of seed 1 with nothing felled, on scaled counts: hold count × (hold + 0.2); tap count × 0.25; rhythm count × beat; carry count × 2 × straight-line distance ÷ `walkFor`; plus the walk from `start` to the first station.
  - `tasks.ts`: `class TaskRun { constructor(def: TaskDef, bed: number | null, scale: number, startedAt: number); step(f: { now: number; dt: number; held: boolean; pressed: boolean; at: StationId | null }): 'none' | 'beat' | 'miss' | 'step' | 'done'; stepIndex; progress; carrying; done }`. `held` and `pressed` are true only on frames whose use target is this task (Task 10b gates them); presses within `TALK.openGrace` of `startedAt` are ignored; away from the step's station, except mid-carry, it pauses.
  - `class DutyRunner` (pure): `run: TaskRun | null`; `start(def: TaskDef, st: PeopleState, now: number, scale: number, bed: number | null): string | null` (a refusal such as `Not enough crops.`, else null; nothing is taken yet); `step(f, st: PeopleState, day: number, near: readonly NpcId[]): ReturnType<TaskRun['step']>`, where `near` lists the on-stage NPCs within `DUTIES.near` m of the player this frame; on `done` it takes `needs` and adds `gives` once, runs `finishFarmTask` for a farm task, and gives `duty` trust to `DUTY_WITH[def.duty]` (setting `duty.<npc>`) if that NPC was near at any step of the task; `abandon(): void` consumes nothing; `onClock(e: ClockEvent): void` drops a running task, consuming nothing, at the night phase event and at any dawn.
  - `crops.ts`: `growAtDawn(beds: Bed[], cycle: number): void` (a sown bed with `wateredOn === cycle` gains 1 growth and ripens at `growDays`); `finishFarmTask(bed: Bed, task: TaskId, day: number): void` (till → tilled; plant → sown, growth 0; water → `wateredOn = day`; harvest → bare, growth 0). `state.ts` gains `peopleAtDawn(s: PeopleState, cycle: number): void`, which calls `growAtDawn` (Task 10b calls it from Game on the `dawn` action, with that action's cycle).

- [ ] **Step 1: Write the failing tests:**
  - `tasks.test.ts`: "a hold counts only held at the station, released full" (0.5 s counts 0; 0.8 s at the bed 1; 0.8 s away 0); "rhythm counts on-beat presses only" (±0.2 s counts, ±0.4 s misses); "tap counts presses; a carry needs the pick-up first"; "the press that starts a task is not its first beat" (Review Focus 3); "every task takes 1 to 3 minutes" (`minSeconds(def, 1, bed)` and `minSeconds(def, 0.75, bed)` in 60..180 for every `TASKS` def, farm tasks at each of the four beds); "abandoning a task consumes nothing and it can start again" (Review Focus 4: abandoned at step 2 the stores are unchanged; a new run takes `needs` once and gives once); "a task is dropped at nightfall and at dawn, consuming nothing" (Review Focus 4: `onClock` with the night phase event, and with a dawn, leaves `run` null and the stores unchanged; a day-phase event keeps it); "duty trust lands if the NPC was near at any step" (Bram near only during step 1 → one `duty` gain and `duty.bram` on finish; never near → none).
  - `duties.test.ts`: "station spots stand at least 2.5 m apart, clear of the solids" (Review Focus 5: every fixed station, the cookhouse's three included, pairwise ≥ 2.5 m, each ≥ 2.5 m from every `placeSpot` slot, and each clear of every `BASE_SOLID` by the player radius); "the farmer comes only on odd days" (seeds 1..5, days 1..60: `boardDuty` is the farmer on day 1 and never on an even day).
  - `crops.test.ts`: "crops grow by dawns: a reload gives the same field" (Review Focus 2: sown on day 3 and watered on days 3, 4 and 5, the bed is ripe after the dawn of cycle 5; skipping day 4 delays it a day; watering twice a day counts once; `readPeople(snapshotPeople(…))` gives the same beds); "farmTaskFor picks by stage".
  - `baseLayout.test.ts`: the first test treats the herb bed as walkable, like the fields; the other rules cover the new props; add "the duty board, woodpile and herb bed are in the layout".
  - `base.test.ts`: "the board, woodpile and herb bed are drawn".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: duties, tactile mini-tasks and crops that grow by dawns`.

### Task 10b: The duty board and the farm in the game

**Files:**
- Create: `src/game/duties.ts`, `src/ui/taskHud.ts`, `src/render/crops.ts`, `tests/render/crops.test.ts`
- Modify: `src/render/base.ts`, `src/render/clips.ts`, `src/game/input.ts`, `src/game/touch.ts`, `src/game/interact.ts`, `src/game/gameUi.ts`, `src/game/people.ts`, `src/game/runFlow.ts`, `src/game/Game.ts`, `src/ui/touchControls.ts`, `src/ui/hud.ts`, `src/ui/controls.ts`
- Test: `tests/game/interact.test.ts`, `tests/game/input.test.ts`, `tests/game/touch.test.ts`, `tests/game/runFlow.test.ts`, `tests/render/clips.test.ts`, `tests/render/base.test.ts`

**Interfaces:**
- Consumes: Task 10a `DutyRunner`, `TASKS`, `boardDuty`, `farmTaskFor`, `stationSpot`, `DUTY_WITH`; Task 2 `RunSystem`, `UseAnchor`, `StepFrame.target`; Task 7 `PeopleSim.poses`.
- Produces:
  - `Interaction` adds `{ kind: 'board' } | { kind: 'duty'; station: StationId } | { kind: 'task'; prompt: string; verb: string }`.
  - `class DutySystem implements RunSystem`: anchors for the board and each bed `farmTaskFor` gives work (priority 0); while a task runs, one `task` anchor at the current step's station with priority 2 and reach `DUTIES.reach`. It feeds `held` and `pressed` to the runner only on frames whose `StepFrame.target` is that anchor, passes the on-stage NPCs within `DUTIES.near` m as `near`, abandons the task `leave` m from its stations, and forwards `onClock`. Scale is 0.75 while `special.ewan` is set. It drops a running task, consuming nothing, on any clock jump over 1 s (sleep, a debug jump: they emit no `ClockEvent`). It tells `PeopleSystem` today's duty NPC, which sets `TalkCtx.dutyToday` for them. The `dawn` FlowAction gains `cycle` (`{ kind: 'dawn'; cycle: number; nightOutside: boolean }`, the cycle the dawn ends, which after an N jump is no longer `clock.day`), and Game calls `peopleAtDawn(people, a.cycle)` on it. The board toasts `Today: ${label}.` (or `No duty today.`), and the HUD shows `Duty: ${label}`, then `Duty done`. Game registers it.
  - `InputFrame.useHeld` (E held, or the touch Use finger held: `TouchFrame.useHeld`, which `TouchSource` tracks). `codeClip('dig')` and `codeClip('chop')`, 1.6 s loops. `BedsView` draws one stage per field (bare soil, tilled ridges, 0.6 m sprouts, Phase 1's full crop), one mesh per stage with visibility toggled, field3's bean poles at every stage; crops leave the static base mesh, so `base.test.ts` drops its "over 1000 crop vertices per field" check and "the fields are walkable" moves to `BedsView` in `render/crops.test.ts`.

- [ ] **Step 1: Write the failing tests:** `interact.test.ts` "a running task's anchor beats a nearer NPC; the press is one beat and opens nothing" (Review Focus 5: a priority-2 `task` anchor at 1.8 m and a talk anchor at 1 m give the task as target, and that frame's press fed to a `TaskRun` on a rhythm beat returns `beat` once); `input.test.ts` "useHeld follows E held"; `touch.test.ts` "useHeld follows the touch Use finger"; `runFlow.test.ts` "the dawn action carries the cycle it ends" (from the clock's dawn, a wake and a jump over a dawn); `clips.test.ts` "dig and chop loop" (replacing Task 8's dig-null check); `render/crops.test.ts` "one stage shows per field; field3's poles always stand; nothing passes 1 m" and "the fields are walkable" (every stage's vertices stay below 1 m inside the plot; the ripe stage is rows of crops, over 1000 vertices).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, with control rows for `E (hold)` and `Use (hold)`.
- [ ] **Step 4: Green gate**, then in Chrome do a day-1 farm task on desktop and in `?touch=1`, sleep, and see the bed grow. Re-measure draw calls and fps on High at noon (Alt+P) and at breakfast, as in Task 7, and record them in the commit body.
- [ ] **Step 5: Commit** `feat: the duty board and tactile farm work in the base`.

### Task 11: Woodcutter, cook, healer, builder and herder

**Files:**
- Create: `src/render/animals.ts`, `tests/render/animals.test.ts`
- Modify: `src/people/duties.ts`, `src/people/routine.ts`, `src/people/sim.ts`, `src/render/base.ts`, `src/game/duties.ts`
- Test: `tests/people/tasks.test.ts`, `tests/people/duties.test.ts`, `tests/people/routine.test.ts`, `tests/render/base.test.ts`

**Interfaces:**
- Consumes: Task 10a `TASKS`, `DutyRunner`, `stationSpot`, `BOARD_DUTIES`; Task 10b `DutySystem`; Task 7 `PeopleSim.cut`; Task 3 `placeSpot('meetForest', 0)`.
- Produces:
  - Eight tasks (starting counts the time test tunes): `wood.fell` hold 10 at fellTree, carry 2 fellTree→woodpile, rhythm 20 at the woodpile, gives logs 4, `felled` + 1; `wood.resin` hold 4 at resin, carry 1 resin→workbench, gives resin 1; `cook.meal` carry 1 store→hearth, tap 24, carry 2 trough→hearth, hold 6, needs crops 2, gives meals 4; `heal.herbs` hold 10 at herbBed, carry 1 herbBed→healerDoor, gives herbs 3; `heal.bandage` rhythm 20 and tap 8 at healerDoor, only while someone is hurt, needs herbs 1 and cloth 1; `build.repair` carry 1 woodpile→workbench, hold 4, carry 1 workbench→repair, rhythm 24, needs logs 2; `herd.feed` carry 3 store→penFeed, tap 12, needs crops 1; `herd.mend` carry 1 woodpile→penFence, hold 6, rhythm 16, needs logs 1. `BOARD_DUTIES` becomes all six.
  - In `src/people/duties.ts` (core must not import `placeSpot`): `RESIN_TREES: readonly number[]` (the three trees nearest the `forestEdge` place); `FELL_ORDER: readonly number[]` (every other tree, nearest the base centre first, skipping trees within 8 m of `meetForest`). `fellTree` is the spot 1 m from the next unfelled trunk toward the base centre. A felled tree keeps its solid box as a stump, so collision never changes; `BaseProps.setFelled(count: number): void` makes those instances stumps (trunk 0.4 m, canopy hidden).
  - `hurtToday(seed: number, day: number): NpcId | null`: when `day % 3 === 2`, one present NPC who is not a runner, a whisperer or Juno (`rngFor(seed, 'hurt', day)`). Their work stops from 100 become one `hurt` stop at healer slot 1 (motion lie) until `PeopleSim.cut` (bandaged) or supper; from `cutAt` they resume the work stop current at that time (for Rook, whichever of his three); this replaces Task 4's next-stop rule for hurt stops. `hurtToday` skips Rook and Ewan on supplies days. Bandaging applies `duty` trust to Juno and to the hurt NPC.
  - `repairToday(seed: number, day: number): { x: number; z: number; label: string }`: one of the hut doors, the Chart House front or the pen gate.
  - `Goats`: 5 goats built in code as one instanced mesh; `goatSpot(i: number, seconds: number, pen: BaseBox): { x: number; z: number; yaw: number }`, a pure path inside the pen.

- [ ] **Step 1: Write the failing tests:**
  - `tasks.test.ts`: "every task takes 1 to 3 minutes" now covers all 12; "needs are checked at the start" (`cook.meal` with 1 crop does not start and says `Not enough crops.`).
  - `duties.test.ts`: "the board gives the farmer on day 1, never the same duty two days running, the farmer only on odd days and the woodcutter only on even" (seeds 1..5, days 1..60; never null; the same for a seed).
  - `duties.test.ts`: "trees fall nearest the base first; every fell spot of the first 60 is clear and reachable" (each reached by the flood fill from `SPAWN`, clear of the solids by the player radius, not a resin tree, more than 8 m from `meetForest`).
  - `base.test.ts`: "a felled tree is a stump; its box stays" (after `setFelled(3)` the first three of `FELL_ORDER` stand 0.4 m with hidden canopies and `BASE_SOLIDS` is unchanged).
  - `routine.test.ts`: "the hurt NPC lies at the healer's until bandaged" (day 2 of seed 4: `hurtToday`'s NPC has activity `hurt` at noon and is at work after a cut; nobody else's day changes; nobody is hurt on days 1 and 3; over days 1..60 Juno is never hurt, nor Rook or Ewan on a supplies day).
  - `animals.test.ts`: "goats stay in the pen" (at 500 sample times every goat is inside the pen shrunk by 0.5 m).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Green gate**, then in Chrome do one task of each duty.
- [ ] **Step 5: Commit** `feat: woodcutting, cooking, healing, building and herding`.

### Task 12: Meals, the cage, the dusk bell and the base's sounds

**Files:**
- Create: `src/game/baseLife.ts`, `tests/people/meals.test.ts`, `tests/game/baseLife.test.ts`
- Modify: `src/people/state.ts`, `src/people/cage.ts`, `src/game/player.ts`, `src/game/interact.ts`, `src/game/gameUi.ts`, `src/game/Game.ts`, `src/render/base.ts`, `src/audio/audio.ts`, `src/audio/soundscape.ts`, `src/ui/hud.ts`, `src/ui/controls.ts`, `src/config.ts`
- Test: `tests/game/player.test.ts`, `tests/audio/audio.test.ts`, `tests/render/base.test.ts`

**Interfaces:**
- Consumes: Task 4 `cageEvent`, `presentAt`, `CAGE`; Task 5 `PeopleState`, `setFlag`; Task 6 `giveMeal`; Task 10a `stationSpot('serve', …)`.
- Produces:
  - `CONFIG.MEALS = { sprintBonus: 1.5 }`; `CONFIG.CAGE` adds `supplies: { seeds: 6, cloth: 2, herbs: 1 }`.
  - C10, in `state.ts`: `canEat(s: PeopleState, day: number, ct: number): boolean` (breakfast, cycle seconds 0..100, or supper, 520..610, with meals ≥ 1, once a day); `eat(s, day): void` (one meal; `fedFor = day + 1`); `canTakeBowl(s): boolean` (meals ≥ 1, hands empty); `takeBowl(s): void` (one meal into the hands as `'meal'`); `sprintScaleOn(s, day): number` (`sprintBonus` when `fedFor === day`, else 1).
  - `Interaction` adds `{ kind: 'cookhouse'; eat: boolean }` at the serving spot, offered while `canEat` or `canTakeBowl` holds, with `eat` set from `canEat`; `useText` gives the verb `Eat` when `eat`, else `Take a bowl`. `PlayerState.sprintScale`; `stepPlayer` drains stamina over `sprintSeconds * sprintScale`; the HUD marks a fed day on the stamina bar.
  - `cage.ts`: `cageRises(from: TimePoint, to: TimePoint): number[]` (the days whose `CAGE.riseAt` lies in (from, to]); `cageArrive(st: PeopleState, day: number): CageEvent | null` (pure: the day's event, once per day via flag `cage.<day>`; supplies add `CAGE.supplies` to the stores; null if already done or none).
  - `class BaseLife implements RunSystem`: calls `cageArrive` for each risen day; supplies toast `The cage came up: seeds, cloth and herbs.`, an arrival `Someone new came up in the cage.`; either way the hatch slides open over `CAGE.hatch` s, the cage rises over `liftSeconds`, and crates stand by it until dusk. On the dusk phase event the bell rings three tolls and swings for 6 s (the clock drives it, never Kit's pose). Tool sounds play on the player's beats and holds and for the 2 nearest working NPCs within 20 m; the cookhouse murmur plays during meals, by distance. Game registers it.
  - `AudioEngine.bell(pos: SoundPos)`, `cageLift(pos: SoundPos, seconds: number)`, `tool(kind: 'chop' | 'till' | 'hammer' | 'saw' | 'pour' | 'stir', pos: SoundPos)`, `cookhouse(level: number)`.

- [ ] **Step 1: Write the failing tests:**
  - `meals.test.ts`: "eating gives the bonus the next day only, once a day" (after eating on day 4, `sprintScaleOn` is 1 on day 4, 1.5 on day 5, 1 on day 6; a second `canEat` on day 4 is false, and so is any with no meals); "a bowl needs a meal and free hands; giving it costs the bowl and gains trust once a day" (two gifts to Bram in a day give one gain and use two bowls).
  - `player.test.ts` "a fed day sprints half as long again": from a full bar the sprint lasts `sprintSeconds × 1.5`, give or take a step.
  - `baseLife.test.ts`: "the cage rises once when the clock jumps past riseAt" (Review Focus 2: day 7 t 0 → t 100 gives `[7]`; t 100 → t 200 `[]`; day 6 night → day 8 t 70 `[7, 8]`); "a reload from the dawn save gets the supplies once" (from `readPeople` of a dawn save before day 7, `cageArrive(st, 7)` gives the saved stores plus `supplies`, a second call gives null and changes nothing, and a fresh read of the same save gives the same stores again).
  - `audio.test.ts` "without an AudioContext the new sounds do nothing and never throw"; `base.test.ts` "the hatch opens and the cage rises over liftSeconds; at rest it is closed".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, with a control row for the cookhouse.
- [ ] **Step 4: Green gate**, then in Chrome jump to day 7 and see the cage; at dusk hear the bell and see it swing; cook, take a bowl and give it to Rook; eat and sprint longer the next day. Re-measure draw calls and fps as in Task 7 with the crates and goats in view, and record them in the commit body.
- [ ] **Step 5: Commit** `feat: meals for a longer sprint; the cage every seventh day; the dusk bell`.

### Task 13a: The writing — eight people of the duties and the watch

**Files:**
- Create: `src/people/lines/mara.ts`, `pell.ts`, `juno.ts`, `bram.ts`, `tamsin.ts`, `ewan.ts`, `fen.ts`, `kit.ts`
- Modify: `src/people/lines/index.ts`
- Test: `tests/people/scripts.test.ts`

**Interfaces:**
- Consumes: Task 6 `Script`, `checkScript`, **the common set** (Task 6's table and rules, which `scripts.test.ts` already enforces on every script in `SCRIPTS`); the flags `met.<id>`, `story.<id>.1`, `duty.<id>` (Task 10a) and `special.<id>` (Task 5).
- Per NPC, on top of the common set:

  | id | Extra lines (count, topic, condition) | Step 1 | Steps 2–4 |
  |---|---|---|---|
  | mara | 1 opener and node, `notFlag mara.asked`: how fast are you; its replies set `mara.asked` | she taps a stone to keep time, and lost the knack of counting after a fall | the runner she trained who stopped; timing her; a race |
  | pell | 1 everyday line ahead of the bands, act 1: the map waits until you are a runner | she redraws the whole chart every dusk even when nothing moved, because once she didn't | the mistake that cost someone; checking her work; handing over the schedule |
  | juno | 2 everyday lines ahead of the bands, level 0 with `notFlag duty.juno`: help me first, herbs or water; 1 warmer opener and node after `duty.juno` | she cuts each bandage in half and keeps the count in ink on her wrist | the night she ran out; what she can't treat; trusting you with the store |
  | bram | 3 work-chatter everyday lines ahead of the bands, `dutyToday` (in place of the common duty line) | his first seed here came up a colour he'd never seen; he keeps one dried in his pocket | why it matters; the forest's oldest tree; resin and fire |
  | tamsin | 4 gossip everyday lines ahead of the bands, level ≥ 1 with `dutyToday`: who eats with whom, including three who always eat apart, never saying why | she cooks one dish nobody else remembers, and fears it is someone else's memory | the dish's name; who she cooks for in her head; the last meal she'd make |
  | ewan | every line ≤ 60 characters; 1 opener and node, level ≥ 2 with `notFlag ewan.tools`: he has sharpened your tools; its replies set `ewan.tools` | something under a cloth in the workshop he won't show yet | what it is; who it was for; finishing it |
  | fen | 2 curt everyday lines ahead of the bands, level 0 with `notFlag duty.fen`; 1 thaw opener and node after `duty.fen` | one goat is hers, named after someone she half-remembers | the name; losing a goat; letting you name the next kid |
  | kit | her evening node has 2 lines: who cut it close coming home; 1 opener and node, level ≥ 1 with `notFlag kit.whisperers`: three people meet most days; its replies set `kit.whisperers` | she counts everyone in at dusk, out loud, and once counted one more than she could see | who the extra was; what she watches for; the night someone didn't come back |

- [ ] **Step 1: Write the failing test** in `scripts.test.ts`: "the eight have their own lines and extras": `SCRIPTS` has all eight; Bram's `dutyToday` group has 3 lines; Tamsin's gossip group holds at level 1 with `dutyToday` and not at level 0; Juno's day-1 opening differs with and without `duty.juno`; every Ewan line is ≤ 60 characters; replies set `mara.asked`, `ewan.tools` and `kit.whisperers` exactly where the table says.
- [ ] **Step 2: Run it and see it fail.**
- [ ] **Step 3: Write the eight files** from spec §6.2 (personality) and §2 (anti-goals).
- [ ] **Step 4: Green gate** (the common-set and dead-end tests now cover them).
- [ ] **Step 5: Commit** `feat: the writing for Mara, Pell, Juno, Bram, Tamsin, Ewan, Fen and Kit`.

### Task 13b: The writing — the runners, the whisperers and the arrivals; IP names

**Files:**
- Create: `src/people/lines/ivo.ts`, `cass.ts`, `oren.ts`, `dace.ts`, `lio.ts`, `wren.ts`, `tove.ts`, `arlo.ts`
- Modify: `src/people/lines/index.ts`, `tests/ip-names.test.ts`
- Test: `tests/people/scripts.test.ts`, `tests/ip-names.test.ts`

**Interfaces:**
- Consumes: Task 6 `Script`, `checkScript`, **the common set**; Task 9's `caught` lines and `meeting` ctx; the flags `met.<id>`, `story.<id>.1`, `spied.<id>` (Task 9).
- Produces: `fallbackScript` is removed; `scriptFor` covers every `CAST` id. Per NPC, on top of the common set:

  | id | Extra lines (count, topic, condition) | Step 1 | Steps 2–4 |
  |---|---|---|---|
  | ivo | his day-band lines are jokes, one about the cookhouse | he carves small animals from soft wall stone and leaves them on doorsteps | the one for someone gone; asking you to keep one; after the rescue |
  | cass | 1 everyday line ahead of the bands, level ≥ 1: how the walls sound before they move | she hums the grind's rhythm to remember routes | fearing she'll forget her own voice; teaching you the rhythm; what it means |
  | oren | 2 sore everyday lines ahead of the bands, level 0: newcomers getting ahead | he notches his best times on a plank by his hut | the time he can't beat; racing you; grudging respect |
  | dace | `meeting` opener first: 1 curt line, 2 replies that both end with `breakMeeting`; `caught`: 2 curt lines; 1 cold opener and node, `within spied.dace 2` | a burn scar on his hand he says came from the cookhouse | what they found; why they hide it; what he wants |
  | lio | as Dace (`spied.lio`) | he can't sleep, and sits up by the dead fire | as Dace |
  | wren | as Dace (`spied.wren`) | she keeps a button in a jar for each person who came up in the cage | as Dace |
  | tove | 4 day-band lines, all from day 18, in place of the six; her intro notes you were new not long ago | she woke in the cage holding a word she can't place | the word; who greeted her; settling in |
  | arlo | as Tove, from day 34 | he keeps asking what day it is, and writes it on his arm | why days matter; what he forgot; staying |

- [ ] **Step 1: Write the failing tests:**
  - `scripts.test.ts`: "every person has their own lines" (every `CAST` id has `SCRIPTS[id]`; `fallbackScript` is gone); "the whisperers are curt when caught" (each has 2 `caught` lines and a `meeting` opener whose every reply ends with `breakMeeting`, and a cold opener on `within spied.<id>`); "the arrivals speak only from their day" (no Tove day-band line holds before day 18, none of Arlo's before 34).
  - `ip-names.test.ts`: "no franchise names in src" grows from spec §2 into two patterns over all of `src`, neither matching: case-insensitive whole words `glade, gladers?, grievers?, wicked, wckd, greenie, greenbean, shuck(face)?, klunk, slinthead, shanks?, med-?jacks?, homestead, keepers?, cranks?, bloodhouse, sloppers?, baggers?, track-?hoes?, beetle ?blades?, thomas, minho, newt, alby, gally, chuck, teresa, frypan, winston, zart, ben, clint, jeff, brenda, jorge, aris, janson, harriet, sonya, siggy, paige`, and case-sensitive phrases `the Box`, `the Changing`, `Map Room`, `the Scorch`. "the dialogue files are in the scan": the scanned list includes every `src/people/lines/*.ts`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Write the eight files** from spec §6.2 and §2, and remove `fallbackScript`.
- [ ] **Step 4: Green gate.**
- [ ] **Step 5: Commit** `feat: the writing for the runners, the whisperers and the arrivals; a wider IP-names check`.

### Task 13c: Docs, the playthrough and the phase check

**Files:**
- Modify: `README.md`, `CREDITS.md`, `src/ui/controls.ts`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Docs:** `README.md` covers the people, conversations, trust, duties, meals, crouch, the cage, the People tab and the controls, drops "There are no asset files" and points to `CREDITS.md` and `scripts/pack-characters.mjs`; `CREDITS.md` is complete; the controls lists cover every new key and touch button.
- [ ] **Step 2: Headless playthrough** in Chrome over CDP with `?debug=1`, in a free slot: New Game; talk to Rook (intro and rules); read the board (farmer) and farm with Bram (his trust rises); cook, take a bowl, give it to Bram, eat; creep up to a meeting unseen, then be seen crouched (a curt line; their trust drops); at dusk Kit rings the bell; sleep, check the dawn save, reload (trust kept); jump to day 7 (supplies) and day 18 (Tove, once the cage is up); import a v2 export (it loads at its day with default people); the People tab shows the trust. Record fps, draw calls and mixers stepped at noon (Alt+P) and at breakfast on High: at most 250 draws at 60 fps. Fix anything broken, then clear the slot's keys.
- [ ] **Step 3: Record the manual checks for the user** in the commit body and the README's testing notes: Low tier on a recent phone (`npm run dev:lan`, open with `?debug=1`, Settings → Graphics → Low, New Game, at breakfast (day t 30) face the cookhouse crowd: a steady 30 fps), and a real-device touch pass (crouch, conversations, duty holds, rhythm taps).
- [ ] **Step 4: Green gate, then commit** `docs: README, credits and the Phase 2 checks`.
