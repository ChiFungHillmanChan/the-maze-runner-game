# Beta stage 15d `gaps-loop`: the daily loop's missing pieces and the review's edges

Lane plan for stage 15 (part d) of `2026-12-01-beta-roadmap.md`. Branch `fb/gaps-loop`, cut from `feat/forgotten-beta`
at c3b3a532 (waves 1–4, 15a and 15b in). The spec features 15a left ("Left, with why") that are this lane's: the north
gate by hand (TODO 2a), the landmark mementos (TODO 4), the day sleep and P7, §6's "lead", `todo_fast` on every route
TODO, night 2's ten things waking, S9's five question lines, the effects of P4, P9, P10 and P11, and the six edges.
Main sections: §4, §5, §6, §7, §11, §12.4–§12.5; script S2, S4, S9, S17, S18.

Each task: a test that fails first, `npm run typecheck`, the tests near it, a commit. Gameplay tasks also get one test
through the real Game rig (`tests/game/game.test.ts`) or the beat's own test.

## Tasks

1. **The edges** (each with its own test).
   - *Recycle Bin on Release's night only.* `story/beats/burrow.ts`: the bin cue needs `lastMode(flags) === 'release'`
     (`_cut/` is emptied only then, §11.2). Test: `tests/story/burrowBeat.test.ts` (no bin after "Everyone, together."
     or "I want to help you finish it.").
   - *Everyone re-checked at the hold.* `game/lastNights.ts` step: at the deadline's hold in mode `all`, Everyone only
     while `everyoneMet` (new, `story/nightSix.ts`: no cut, no deletion, nobody left in `_cut/`); otherwise the
     deadline's Release comes. Test: game rig, a cut on day 7 after "Everyone, together." ends in `ship`.
   - *`husks.extra` across a rollback that undoes a cut.* `story/huskRun.ts` `keepCut(run, people)` keeps only the
     extra Husks whose `dropped.<id>` the restored people block holds; `game/carry.ts` applies it in rollbackSave and
     day1Save. Tests: `tests/story/huskRun.test.ts`, `tests/game/carry.test.ts`.
   - *A just-returned person cut that night.* `story/cast.ts` cutTonight skips a slot whose `since` is today (they
     were in `_cut/` yesterday: P5's two days are not theirs). Test: `tests/story/cast.test.ts`.
   - *A door-tool Off the Map on a night with no build.* `game/grey.ts` step: a door trip's shut time that comes while
     the door-tool doors still stand (the build was held) moves on to the next build (`shutsAt`). Test:
     `tests/game/grey.test.ts`.
   - *`cutStillHas` counts the one waiting as back.* `story/nightSix.ts`: back means on the roster or in reserve
     (§11.1); the one waiting is still counted. Test: `tests/story/nightSix.test.ts` (rewritten case, see below).
2. **S9's five question lines.** `story/askLines.ts` (new): `askOption(id, ctx)`: Mara (trust ≥ 70: the box), Pell
   (the exit), Hollis (the old camp), Lio (the truck), Sol (the trees), each until asked once this run (flag
   `asked.<id>`). `story/castLines.ts` decorateOpening takes the option at index −4; `game/cast.ts` answers it with
   the S9 line and one reply that ends the talk. Five option lines added to S9 (marked `(added by gaps-loop)`).
   `tests/story/scriptUse.test.ts`'s UNSAID loses the five. Tests: `tests/story/askLines.test.ts`, game rig (Pell).
3. **P4, P9, P10, P11's effects.** Pure readers in `story/patchEffects.ts` (new): `newLines(dev, id)` (P4: 3 a fix;
   `P4_LINES` empty, so silent), `vaultWindow(dev)` (P9: 0.8 per fix), `doorStrikes(dev)` (P10: ×1.5 a fix, 3 fixes
   at most), `truckTop(dev)` (P11: 0.8 a fix, 3 at most). `core/vaults.ts` Vault gets `window?` and
   `core/timeline.ts` vaultDoorPoseAt opens late by it (03:00's close unchanged); `game/patchEffects.ts` (new
   RunSystem) writes it each step; `game/breaks.ts` host `strikesScale(kind)`; `game/truck.ts` host `topSpeed()`.
   Tests: `tests/story/patchEffects.test.ts`, `tests/core/timeline.test.ts`, a breaks and a truck test.
4. **Day sleep, P7, `dusk.sleep`, `lunch.sleep`.** `game/daySleep.ts` (new RunSystem): by day and dusk the bedroll
   offers "Lie down" (S18, added); asleep, the clock runs DAY_SLEEP_SCALE (10×) fast, a dim veil is up, any key or tap
   (not the look) gets you up; 21:00 gets you up too (the night's own bedroll is unchanged). Each second asleep is
   logged as `sleep` with place `base` (merged per part of the day: `sleep` becomes a merge kind), so P7's 60%, lunch
   and dusk read it. `game/betaLog.ts` logs the night's sleep in the same shape. Keep `awake`: a day sleep is never in
   21:00–06:00. UI: `ui/daySleepVeil.ts`, `styles/26-loop.css` + `styles/tokens-loop.css`, the hide rule, a gallery
   entry. Tests: `tests/game/daySleep.test.ts`, `tests/story/devlog.test.ts` (P7 from a day's sleep), game rig.
5. **`todo_fast` on every route TODO.** The route lines: 3a (out, seen, back), 4a (the five mementos), 5a (vault and
   back, as now) and 7a (into the sealed zone after 21:00). `game/todoWatch.ts` reuses the trip's `stopped` for 3a and
   7a; the memento beat keeps its own. Not routes: 1a (talks), 1b (a time), 2a (the wheel), 2b (standing), 6a (the
   board). Tests: `tests/game/todoWatch.test.ts`.
6. **§6 "Lead a chasing Husk away from a person".** `story/lead.ts` (new, pure): a Husk chasing you within LEAD_NEAR
   (8 m) of a person, then still chasing you LEAD_FAR (25 m) from them, logs `lead` (subject: the person). Once per
   approach. `game/leadWatch.ts` (new RunSystem) feeds it the night's Husks and the people as shown. Tests:
   `tests/story/lead.test.ts`, a game test.
7. **Night 2's ten things waking.** A new story sound `stir` (`audio/storySounds.ts`: ten muffled low knocks and
   breaths, staggered over 7 s, under the floor); `story/beats/loop.ts` cues it at the base centre on night 2's 21:00
   when you stand within CENTRE_R of it. Tests: `tests/audio/storySounds.test.ts`, the beat's test.
8. **TODO 2a, the north gate by hand.** `story/northGate.ts` (pure): the wheel's spot beside the north gate inside
   the yard, the hand's pose (GATE_TURN s to shut or open), pairs counted (shut all the way, then open all the way =
   one). `story/beats/loop.ts` northGateBeat: by day the wheel is offered ("Turn the gate wheel", S18 added), its prop
   (`wheel`, `render/loopProps.ts`), `todo.2.a` logged at 5 pairs on day 2 (both lines of day 2 tick the day, §5.1).
   The hand's pose goes on `world.base.northHand`, read by `render/maze.ts` applyPoses and `game/collision.ts` for the
   north gate's leaves. Tests: `tests/story/northGate.test.ts`, game rig (5 turns there and back on day 2).
9. **TODO 4, the landmark mementos.** `story/mementos.ts` (pure): six mementos, one by a landmark of each zone (the
   three with names keep theirs: Cass's statue, Oren's fountain, Fen's stones; new ones at Sunscar's arch, Thornwall's
   tree, Duskmere's eye). `story/beats/mementos.ts`: take one (one at a time; its name on the HUD's items line),
   put it back at its own place spot; taking a named one teaches its name (the `learn` cue, as reading it did; the
   huskNames beat leaves those three to this beat). Five put back on day 4 logs `todo.4.a` (and `todo_fast` with no
   stop). Tests: `tests/story/mementos.test.ts`, game rig. **The clean Release proof:** a game test plays days 1–6's
   TODOs through the rig (`zeroTodoDays` empty, `releaseClean` true with the day-6 cut).
10. **Full suite, build, chunk sizes, the plan's status.**

## Decisions for the owner
(Filled in as built.)

## Deviations
(Filled in as built.)

## Meets other lanes
(Filled in as built.)

## Tests deleted or rewritten
(Filled in as built.)
