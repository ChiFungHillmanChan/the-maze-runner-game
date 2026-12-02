# Beta stage 15e: gaps-husks (the Husk and lift interactions stage 07 left, and two name sources)

Branch `fb/gaps-husks` from `feat/forgotten-beta` (c3b3a532). Spec §7–§8, §10.6, the §8.5 name table; script S9, S11, S17, S18.
Each task: a test that fails first, `npm run typecheck` to a file, the tests near it, a commit.

## Tasks

### 1. The axe on a Husk (P6), read in both views
- **Files:** `src/core/husk.ts` (two modes, `strikeHusk`, `reachHusk`, their steps, `STRIKE`), `src/game/nightFlow.ts` (`strike(id, x, z)`, `reach(id, x, z)`: small hooks), `src/render/husk/pure/motionFor.ts` (STATE_FOR: two entries), new `src/story/axeSwing.ts` (pure: `axeTarget`, `AXE_SWING`), new `src/game/axeSwing.ts` (AxeSwingSystem), `src/story/script/s18lift.ts` (the prompt, added by gaps-husks), `src/story/beat.ts` (StoryUseKind `axeSwing`: one line), `src/game/Game.ts` (registration, the third-person swing, the first-person jolt: one line each).
- **Behaviour:** with an axe in hand (`heldAxe(lift)`), a Husk awake within 2.2 m, inside 60 degrees of the look, on a clear line and not following you offers "Swing the axe" (priority over the firebrand's swing). The swing: the `swing` whoosh, the `chop` thunk on the Husk, and the Husk is struck: new core mode `struck`, knocked 1.2 m straight back from you over 0.25 s (kept inside its own cell, so never through a wall), staggering (render's `stunned` motion) for 1.9 s, then it chases. NightFlow's `onHurt(id, 'hit')` logs `hithusk`, which is P6 at the next build (`patch.husk_speed`). In third person your body plays the `pound` work for the swing; in first person the view jolts (a short shake). Cooldown 1 s.
- **Tests:** core `strikeHusk` (knock back, inside the cell, stagger, then chase); `axeTarget` (reach, arc, clear line, called and struck skipped); NightFlow `strike` (onHurt 'hit'); AxeSwingSystem (anchor only with the axe; use strikes, sounds, logs `hithusk`); a Game rig test (axe held, a Husk in front, Use: struck and `hithusk` in the log).

### 2. NPC_05's stop (`bram.wood`)
- **Files:** `src/story/axeSwing.ts`, `src/game/axeSwing.ts`, `src/core/husk.ts` (mode `reach`), `src/game/huskSystem.ts` (`speak(id, text)`: its plate says a line), `src/story/beats/lift.ts` (stage 07's proximity stand-in removed).
- **Behaviour:** a swing with NPC_05 (Bram's Husk) in reach goes to him first: he stops where he stands, faces you and reaches out (core `reach`, render's grab motion, arms out) for 3 s, then walks on; his plate says S9 `bram.wood` "Wood…". The swing never touches him: no knock-back, no `hithusk`, no P6. Stage 07's "Wood…" said as a caption from 4 m whenever you carried the axe near him is replaced by this (the script's trigger is the swing).
- **Tests:** axeTarget picks Bram first; the use makes him reach, says the line on his plate, logs nothing; the lift beat no longer says it on proximity.

### 3. Remy (NPC_10) restored
- **Files:** `src/people/roster.ts` (`SlotWho` and the reserves and wait take `'remy'`; `rosterPeople` and the cut pickers stay NpcId), the roster's readers that narrow (`story/endingSites`, `story/endingVariants`, `story/dutyBoard`, `game/cast` as typecheck finds them), `src/story/beats/lift.ts` (`restore` gives Remy a place by the reserve rules), new `src/story/remy.ts` (pure: `remyPlace(roster)`, `REMY_SPOT`, `REMY_RESERVE_SPOT`), new `src/game/remySystem.ts` (his figure and plate), `src/ui/nameTags.ts` (`tagSpot` takes a pose without an id: a type widening only), `Game.ts` (registration).
- **Behaviour:** restored, Remy takes a free slot (the unnamed one in it steps into the lift), or with the roster full waits for the board's Cut… or Wait, or sits with the reserves, as any person brought back. His card on the board reads "Remy" and is never cuttable; the 21:00 rule never cuts him (he is no NpcId in the pickers). In the base by day he stands at his spot by the fire pit (a slot) or by the lift with the reserves, drawn as a second player figure (he is you, v0.2: your clothes), with the name tag "Remy" over him. By night he is not out (in his house as the others).
- **Tests:** roster `arrive('remy')` (slot, full → waiting, reserves), readRoster keeps `'remy'` (lenient), the lift's restore puts him on the roster and logs `rescue`; remyPlace; the board card; a Game rig test (rescued flag + roster slot → the figure shown by day at the spot, hidden by night).

### 4. Tove's finder
- **Files:** `src/story/beats/newcomers.ts`.
- **Behaviour:** on day 2 Tove comes up in the lift and waits by its door; Mara (her finder in NEWCOMERS) now waits beside her, a step to her side, as a gate newcomer's finder does, until Tove is met (`tove.arrive` on the first talk, as now) or the greeting's time is out. Mara is staged only when alive and in the base.
- **Tests:** the newcomers beat stages Mara beside Tove while she waits; not after she is met.

### 5. The delete tool on `_cut/`'s sleepers
- **Files:** `src/game/deleteTool.ts` (ToolHost `sleepers`), new `src/story/sleeperShots.ts` (pure: the beds in sight below at bed time), `src/story/burrow.ts` (`burrowSight`: a clear line below), `Game.ts` (the host line).
- **Behaviour:** below, by day (`bedTime`), each sleeper in its bed (`inBed`: not rescued, not deleted) is a target at its bed spot with a clear line through the burrow's walls. A hit is the tool's existing deletion: the name gone everywhere (the names book's blank cell, scrub), the bed empty, `delete` logged, and the count toward Nobody Left. The tool's confirm (its raise and the shot) is unchanged.
- **Tests:** the pure target list (in a bed, not deleted, a wall between hides one); ToolSystem hits a sleeper (deleted, counted).

### 6. A called Husk across a reload
- **Files:** `src/story/huskRun.ts` (`HuskRun.called?: HuskOwner[]`, lenient read, copy), `src/game/huskSystem.ts` (onDawn writes it; the first night after a load brings them back), `src/game/nightFlow.ts` (`follow(id, x, z)`: one out tonight called to your side, or added there), `src/game/carry.ts` (Back to day 1 drops it).
- **Behaviour:** each dawn save records the owners of the Husks following you. After a Continue (or a death's rollback) those Husks sleep in their `_cut/` beds by day, as now; at the night's rise each one not rescued or deleted stands up FOLLOW_GAP behind you, already following (called), and follows as before. Back to day 1 starts without them. No new storage key: the field rides the slot's save, which Export/Import and smoke's KEYS (`slot`) already carry.
- **Tests:** readHuskRun (bad entries dropped, missing field ok), copy; HuskSystem onDawn writes the owners; a Game rig test: a save with `called: ['ivo']` → night rises → Ivo's Husk is following you.

### 7. The three wall-top name notes
- **Files:** new `src/story/wallNotes.ts` (pure: where each note lies), new `src/story/beats/wallNotes.ts` (props and the read), new `src/render/wallNoteLook.ts` (one small mesh), `src/render/deepProps.ts` (the look's registration line), `src/story/ids.ts` (prop id `wallNote`), `src/story/beat.ts` (StoryUseKind `wallNote`: one line), `src/story/beats/index.ts` (registration), `src/story/script/s18lift.ts` (the prompt, added by gaps-husks).
- **Behaviour:** a folded paper note lies on the wall top nearest each place: above the Chart House (Ivo), by the Ashen Reach statue (Cass), by the Mossdeep fountain (Oren), at the top's height (raised with the ladder's first fix). Standing on that top within 1.5 m, "Read the note" shows its S11 line as a toast and teaches the name (`learn` `ivo.note`, `cass.note`, `oren.note`) when it is not learned this run. One mesh each, 12 triangles.
- **Tests:** positions on a real top for a seed; the beat offers the read only from the top, toasts the S11 line, learns once; the look's triangle cap.

### 8. Full suite and build
`nice -n 19 npx vitest run --maxWorkers=3` and `npm run build`, chunk sizes reported.

## Decisions for the owner
- The swing's numbers: reach 2.2 m, 60 degree arc, 1 s between swings, a 1.2 m knock-back over 0.25 s, a 1.9 s stagger (the render's stagger length), then it chases you. Struck, a Husk is not killed (the brief) and is not driven off as the firebrand drives it.
- A swing with Bram's Husk in reach always goes to Bram (he stops and reaches out, 3 s), so the axe never hurts him and his swing is never P6.
- Remy is never cut: not by the 21:00 rule, not on the board (his card is not cuttable). He stands by the fire pit by day in a slot, by the lift as a reserve; he is not out by night.
- Tove's finder is Mara (already her finder in NEWCOMERS), waiting beside her by the lift.
- A sleeper is aimed at as an upright figure at its bed spot (the tool's shape for a Husk), which is generous for one lying down.
- The wall-top notes say their S11 line as a toast when read (the same words as the floating note above the place).

## Deviations
- **The swing's prompt** is a new script row, S18 `axe.swing` "Swing the axe" / verb "Swing" (added by gaps-husks), in its own `src/story/script/s18gaps.ts`: the lift's prompt table only takes rows added by the lift lane.
- **Bram's "Wood…"** is the swing's alone now: stage 07's walk-up version in `src/story/beats/lift.ts` (the plate said it when you came near with an axe) is removed, so the line belongs to the swing as §8.2 says.
- **The axe's swing in third person** is shown with the body's pound stroke (the nearest work the kit has), and in first person as a short jolt of the view; no new clip.
- **Remy's look** is the v0.2 protagonist's body, the man's, in your clothes' colours: with the man picked he looks like you. No new model; he stands, he does not sit (the seat ring is the people's).
- **Remy and the reserves:** the brief's "a roster place by the reserve rules" is the same `arrive` as anyone back from `_cut/`. He is never cut, so with him in a slot the board has one card fewer to pick from. He has no duty and no talk.
- **Ivo's note** lies on the yard's own wall, where it is nearest the Chart House: the yard has no maze walls within a dozen cells of it. Cass's and Oren's lie on the maze wall nearest the statue and the fountain.
- **The notes' prompt** reuses S18W `world.read` ("Read the note"), no new row; the note's text is its S11 line (the `.note` source's).
- **No new storage key** for a called Husk: `story.husks.called` rides the slot save, which Export/Import and smoke's KEYS (`slot`) already carry. A run that reloads before the night's rise sees the Husk rise behind you then.
- **A sleeper's aim** is an upright cylinder (size 1) at its bed spot, so a lying sleeper is easier to hit than it looks.

## Meets other lanes
- Lane 15c (render): `src/render/husk/pure/motionFor.ts` STATE_FOR gets `struck` and `reach`; `src/render/deepProps.ts` gets one registration line for the note's look (the look itself is in a new file).
- Lane 14 (smoke): no new storage key, so `scripts/smoke.mjs` is untouched.
- Lane 15d (loop): no shared files expected; `Game.ts` gets registration lines only.
- `src/ui/debug.ts` MODE_COLOR gets `struck` and `reach` (a `Record<HuskMode>` must name every mode).
- `src/ui/nameTags.ts` `tagSpot` takes any `{x, z, onStage}` now (type only), for Remy's plate.
- `src/people/roster.ts`: `reserves`, `waiting` and a slot's `who` may hold `'remy'` (`RosterWho`). Readers that want the pool's people only use `rosterPeople` or `poolOnly`; `story/dutyBoard`, `story/endingSites` and `story/endingVariants` changed to do so. Any lane that maps a roster id to `npcDef` must skip `isRemy`.
- `StoryCue` `arrive` takes a `RosterWho` (`story/beat.ts`, `game/storyHost.ts`, `CastSystem.arrive`).
- `Game.ts` lines: `axe` and `remy` systems pushed after the lift, the third-person swing in the body's work, the jolt in `placeEye`, the delete tool's `sleepers`, Remy's plate after the people's names. `tests/game/game.test.ts` dispose count is 24.
