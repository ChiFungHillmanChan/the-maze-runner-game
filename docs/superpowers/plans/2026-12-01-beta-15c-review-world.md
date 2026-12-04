# Beta stage 15c: review the world

Lane `review-world`. The whole branch's world as drawn, third person and performance, reviewed in pictures (both
views, Low and High) and fixed worst first. Spec: `docs/superpowers/specs/2026-12-01-beta-build-design.md`. Script:
`docs/superpowers/specs/2026-12-01-beta-build-script.md`. Story rules are lane 15a's; the UI is lane 15b's.

Severity: **normal** (a player hits it in a normal run), **edge** (an edge of play or a dev tool), **cosmetic**.

## Findings

| # | File | What is wrong | Severity |
|---|------|---------------|----------|
| 1 | `src/dev/bench.ts` goBelow | Sent `goDown`, which no beta beat handles (the old burrow mouth is gone; the lift's ride takes you down). Every `_cut/` row and picture (bench `burrow`, shots `burrow-*`, the end7 and end20 films) was void or skipped. Blocks stage 16. | edge (dev) |
| 1b | `src/dev/shots.ts`, `src/dev/bench.ts` | Every dev page started under the New Game's opening black (beta stage 01), with the test not begun. No step of play runs under a blackout, so every view that waits on a story step was skipped: `burrow-*`, `route-*`, `ladder-*`, the climb. Two still minutes would also reach No Response under a long run. | edge (dev) |
| 1c | `src/dev/bench.ts` heartStand | The `burrow` row and `burrow-heart` stood 3 m before the old heart. In the beta's `_cut/` that spot is 3.1 m from NPC_10's bed, inside a walking lantern's stir reach (6.5 m): by day it would wake the sleeper (a catch). | edge (dev) |
| 2 | `src/story/scenes/endingsA.ts` double | Stand-In's cut to NPC_10's bed in `_cut/` is black when reached above ground: the cave's props are drawn only once the burrow beat has seen you below. | normal (Stand-In is reached above) |
| 3 | `src/story/scenes/endingsA.ts` bin | Recycle Bin's frame is near black: the lights drop to 0.35 in `_cut/`, already the darkest place. | normal |
| 4 | `src/render/sky.ts`, `endingsA.ts` sunset | The Sunset ending shows no sun at Low or High: the dusk haze is full (fogFar about 48 m) up to 45°, and the sun's dusk arc is 12–16° up. The frame is mostly haze. | normal (an ending's frame) |
| 5 | `src/render/worldLooks.ts` frameGeometry | The door tool's pink frame z-fights the doorway's jambs and lintel: its inner faces lie in their planes. Jagged inner edges. | cosmetic, seen by every door-tool player |
| 6 | `src/render/ringLooks.ts` | The missing ring wears ivy, and its 12% checker is not seen in the ring shot. | cosmetic |
| 7 | `src/render/ringLooks.ts` | The white ring reads dark grey-blue with triangle lines; it should read white. It wears ivy too. | cosmetic |
| 8 | `src/story/stacks.ts`, `src/game/collision.ts` | Stacks have no ground collision: you walk through a stack of logs. | normal (anyone who stacks) |
| 9 | `src/game/glowFlow.ts` | Sizes the extra Husks' glow by `huskLook(id)` without `extra`, so an extra Husk's glow is a stock Husk's size. | cosmetic |
| 10 | `src/game/endingFx.ts`, `src/game/lastNights.ts` | Two freeze paths (`EndingFxSystem.frozen` and `peopleSystem.frozen` via `sceneScreen('freeze')`). Checked: no scene uses both; a finish or a skip clears both. Unguarded until now. | none (guard) |
| 11 | `src/render` deep props | Beacons are not drawn from wall tops (spec §9.4 makes them visible in play). Dioramas past 224 m are not drawn. | cosmetic |
| 12 | `src/dev/worldShots.ts` world-hole | The first-person hole shot faced a whole wall: the hole was put in tonight's set before the jump, whose builds start the set afresh (seen once 1b let the story run). | edge (dev) |
| 15 | `src/dev/worldShots.ts` | No view of the lift's car (stage 07) and none from a top looking out. | edge (dev) |
| 16 | `src/dev/shots.ts` climbTo | `ladder-air` skipped after `ladder-spikes`: Kit's long line at the foot (`kit.air`) holds the start while she talks, past the 4 s it was waited for; a fall's winded spell holds it 20 s. | edge (dev) |
| 17 | `src/game/Game.ts` boxesAt | Third person below: the chase's arm asked the maze's boxes, not `_cut/`'s, so where the way behind you is rock (the lift's foot, the heart room's far end) the camera stood in the rock and the frame was black (`burrow-start`, `burrow-start-day`, `burrow-heart`, both presets). | normal (every third-person player below) |
| 18 | `scripts/smoke.mjs` built step | The built smoke stopped at the "Who are you?" card (the dev `start()` passes it; the built step did not), so the build's opening, walk and ending were never reached. | edge (dev) |
| 13 | render chunk split (f31930a9) | To check at runtime: a night, the title reel and a scene. | to check |
| 14 | performance | Bench at Low on the heavy new scenes. | to check |

## Fixes

1. **goBelow** goes down as the lift's ride leaves you: stood in the car at `BOTTOM`, facing north, and waits for the
   burrow beat to draw the cave (`burrow` prop), up to `DOWN_FRAMES`; throws otherwise. No shaft scene.
   **pastOpening** (bench and shots): the test begun as a first input begins it, then the opening black waited out,
   before anything that needs a story step. The shots pass it lazily, so `maze-programs` and `story-programs` (counted
   at the run's first frame) still see the first frame. **roomStand** replaces heartStand for the `burrow` row and
   `burrow-heart`: the heart room's far end, 2.5 m behind its machines, facing its door; out of every bed's reach.
   `burrow-sleeper` is Juno's bed by day (the beds are empty at night), from a crouch along her passage.

2. **Stand-In above ground** (`endingsA.ts` double, `endingAnchors.ts`): the cut to NPC_10's bed cues the cave
   (`burrow` on) and the bed made, so the frame is drawn wherever the ending is reached. Its camera keys moved out of
   the cave's wall behind the pillow (`fwd 1.6, right 0.4, up 1.9`). Test: no camera key inside the cave's walls.
3. **Scenes filmed below are lit** (`game/below.ts` `lanternShown`): a scene's eye below lights the lantern (BG-3 keeps
   it off in scenes above ground); never in the grey. Recycle Bin and Stand-In's bed now read.
4. **Sunset's sun** (`render/sky.ts` `sceneSky`, `gfx/skyLook.ts` `HELD_AIR`): `end.sunset` holds the sun 5° up in the
   west under the day's fog and clear air (exposure 0.16), so the sun sits on the horizon at Low and High.
5. **Door frame** (`worldLooks.ts` `PROUD`): the pink frame stands 2 cm proud of the jambs and lintel; no shared plane.
6. **Ivy on stone only** (`render/maze.ts` `faceLook`): the missing, checker and white walls wear none. The seeded draws
   are unchanged (filtered after), so only the drawn count moves (1923 of 11143 faces; kitScratch goldens re-recorded
   with the reason). New shot `world-ring-checker` faces a checker wall (`walledAt` takes a look).
7. **White ring** (`ringLooks.ts` `WHITE_WARM`): a hair warm (0xfff1e2), it reads clay-white in its shade, not
   grey-blue. Its polygon lines are the look (spec: an untextured model).
8. **Stacks collide** (`game/stackBoxes.ts`): each stack within 3 m is a 1.1 m box in the lift's box source.
9. **Extra Husks' glow** (`game/glowFlow.ts`): sized by `huskLook(id, extra)`.
10. **Freeze guard** (tests only): no scene asks both freezes; a skip of `end.crash` or `end.axed` takes both down.
    Not folded: they mean different things (the frame held; the people held while you move).
11. **Beacons** (`render/beacons.ts`, one Game hook): from a top (`rules().top`) the five worlds' glowing cubes stand
    far off, each in its glow, at its bearing from the grey's way in, 0.8° over the horizon, drawn at 85% of the far
    plane and unfogged, as small as the cube is from there. Never in a scene or the grey. Shot `world-top-beacons`.
12. **world-hole** puts its hole in tonight's set after the jump.
15. **Shots** `world-lift` (the car's door and its chain by day), `world-top-beacons`, and `world-top-sit` (sat on the
    top, as `topSit` turns you west: the sitting body in both views).
16. **Kit's route's start** is asked each frame until heard, up to `START_FRAMES` (three winded spells at 60 a second):
    `ladder-spikes` hangs past its grip in its own picture, so the next view's start waits out a fall's winded spell.
17. **The chase below** (`Game.boxesAt`): below (`isBelow`) the chase's arm is cut by `burrowBoxes`, as the step's own
    collision already was. It allocates its near list as the maze's query does; the M4 allocation golden takes the one
    line (rewritten, not removed). Test: from `burrowStart`, facing north with rock behind, the camera never stands past
    a cave wall.
18. **Built smoke** (`scripts/smoke.mjs`): the built step passes the "Who are you?" card as `start()` does (a body, the
    view as it stands, Start).
19. **Stand-In's cut** keeps its key's old eye height, 2.4 m (fix 2 had moved it to 2.3 m): every distinct scene eye
    height is one more height in the Husk cull's million-point sweep (herd BR1, 30 s budget), which timed out under a
    shared machine. No fail-first test: it changes a test's cost, not a behaviour.

## Runtime checks

- **Render chunk split (f31930a9), on the build** (`smoke.mjs --built`, third person): no console error or warning.
  The title and its reel play; New Game, the graphics card and the "Who are you?" card pass; the beta's opening scene
  plays from the story chunk with its dev captions; No Response's ending card draws. A night cannot be reached on a
  build (no `window.game`), so a night was checked on the dev page only (the `world-*` night views, the shots of
  `burrow-*` and the endings by night). The built smoke's later steps still expect the old story's "Found" opening
  and stop there: stage 14 rewrites them.
- **Chunks** (`npm run build`, after the last source change): index 491.47 kB, render 507.78, three 670.00, people
  310.73, story 302.81, paintWorker 46.42, fflate 6.03. Every chunk under 1000 kB, index under 900 kB; no line raised.
- **Fix 17 in pictures**: `burrow-start`, `burrow-start-day`, `burrow-heart` and `burrow-sleeper` re-shot in both
  views at Low and High: the cave lit, the body in frame, the camera inside the walls. `end-double-bed` at 2.4 m
  matches its 2.3 m picture.

## Left, with why

- **Dioramas past 224 m** are still not drawn (only their cubes): 224 m is past the grey's fog, so nothing is lost in
  play, and drawing six merged worlds at any range costs draws for nothing.
- **The two freezes** stay two (see fix 10): folding them would change the story's cue types, lane 15a's ground.
- **The white ring in a corridor's shade** still reads a cool light grey: 30 m walls keep the corridor in the sky's
  blue light. Lit faces read white. A warmer tint would fake the light; left as the light makes it.

- **The hand lantern's glare at High in third person at night** (`world-hole`, `burrow-sleeper`): the body's back
  takes a bright bloom from the lantern at the hand. That is the shipped third-person rule 8 (the lantern at your right
  hand) under High's bloom, main's look (the lantern, its place and the bloom are unchanged from main), not something
  the beta added. It is strongest below, where the cave's walls bring the chase in close (fix 17).
- **Climbing in third person** is drawn as first person (the hand-over rule for a perch): the climb's pictures are the
  same in both views, as the third-person spec says.

- **The Low bench on the heavy new scenes** (finding 14: `bench.sh low`, `SCENE=grey`, `SCENE=endings-b`, port 5422)
  was not run: another session's headless Chrome stayed up through the whole window (over 80 minutes, checked every
  30 s), and timed runs are allowed only with no other Chrome up and the load under 8. Run it when the machine is
  clear: `PORT=5422 scripts/bench.sh low`, then the same with `SCENE=grey` and `SCENE=endings-b`.

## Decisions for the owner

- **Beacons' look** (fix 11): drawn as if at infinity, so they show by day and by night alike, always the same size
  and never in fog. True to range (600 m) they would be lost in the fog. Say if they should show by night only, or
  glow brighter.
- **The Sunset ending's sky** (fix 4) no longer follows the clock's dusk: it is held at a low, clear sun.
- **The lantern's glare on your own body at High, third person, at night and below** (see Left): say if the lantern
  should hang further from the body, or light the body less, than third-person rule 8 has it.

## Deviations

- `burrow-sleeper` is shot by day: the spec's sleepers are in their beds by day only (§8.4).
- `burrow-heart` no longer shows "the heart alive": the beta's `_cut/` has no heart drawn in play, only the room's two
  machines. The old heart is drawn in the end7 and end20 films alone.
- Stand-In's cut draws `_cut/`'s cave and NPC_10's bed made itself (scene props override the beat's by id), so the
  frame matches whether you were ever below.
- Beacons are placed by bearing, not at the worlds' true spots (see Decisions).

## Meets other lanes

- 15a (story): the Recycle Bin bar reads "(1 items)" on night 2 shots; night 7 gives 11. Expected there; noted.
- 15b (UI): dev captions carry over between shots (a harness artifact, not play).
- 15a (story): this lane touched two story files, `story/scenes/endingsA.ts` (the double's cut: camera keys and two
  prop cues) and `story/endingAnchors.ts` (a `burrow` anchor). Both stay pure; merge with care if 15a edits them.
- `scripts/smoke.mjs` (no lane's listed area): one small hunk in the built step (fix 18); merge with care if 15b
  touched the same step.
- 15a/15b: at 04:27 inside ring 44 the objective reads "Get back inside / Hide in the vines until dawn" (world-hole).
