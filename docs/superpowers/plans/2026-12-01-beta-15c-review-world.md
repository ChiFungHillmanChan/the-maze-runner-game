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
| 10 | `src/game/endingFx.ts`, `src/game/lastNights.ts` | Two freeze paths (`EndingFxSystem.frozen` and `peopleSystem.frozen` via `sceneScreen('freeze')`). Checked: no scene uses both; a finish clears both. Guarded by a test. | none (guard) |
| 11 | `src/render` deep props | Beacons are not drawn from wall tops (spec §9.4 makes them visible in play). Dioramas past 224 m are not drawn. | cosmetic |
| 12 | `src/dev/worldShots.ts` world-hole | The first-person hole shot puts the camera inside a wall (shot placement, not play). | edge (dev) |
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

## Left, with why

(filled in as the work goes)

## Decisions for the owner

(filled in as the work goes)

## Deviations

- `burrow-sleeper` is shot by day: the spec's sleepers are in their beds by day only (§8.4).
- `burrow-heart` no longer shows "the heart alive": the beta's `_cut/` has no heart drawn in play, only the room's two
  machines. The old heart is drawn in the end7 and end20 films alone.

## Meets other lanes

- 15a (story): the Recycle Bin bar reads "(1 items)" on night 2 shots; night 7 gives 11. Expected there; noted.
- 15b (UI): dev captions carry over between shots (a harness artifact, not play).
