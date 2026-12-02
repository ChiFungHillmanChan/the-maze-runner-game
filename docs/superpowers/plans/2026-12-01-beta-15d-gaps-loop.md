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
10. **Full suite, build, chunk sizes, the plan's status.** All ten built (commits 6d63f84d to the head).

## Decisions for the owner

Each is the smallest reading of the spec or script that holds; each is one constant or one rule to change.

1. **The edges.** Recycle Bin only on Release's night (`_cut/` is emptied only then). Everyone is re-read at the
   deadline's hold: a cut, a deletion or anyone left in `_cut/` after the pick makes the dawn Release. A rollback that
   undoes a cut takes that person's Husk back out of the run. A person back from `_cut/` today is not cut by P5 that
   night (P5's two days were not theirs). A door-tool trip whose shut time comes while the build is held (its doors
   still stand) moves on to the next build. `cutStillHas` still counts the one waiting (they are not back yet: back is
   on the roster or in reserve).
2. **S9's five questions** (`story/askLines.ts`, wording added to S9 marked `(added by gaps-loop)`): Mara's at trust
   70 (the Strike's own bar), the other four at any trust; each is offered until asked once this run (`asked.<id>`);
   the answer is the person's S9 line and the talk ends on one reply.
3. **P4, P9, P10, P11's numbers** (`story/patchEffects.ts`): P4 is 3 new lines a fix, but `P4_LINES` is empty, so it
   says nothing yet (a line written there plays first, once). P9 opens the vaults 0.8 as long a window a fix, no cap
   (the close at 03:00 is unchanged). P10 makes house doors take ×1.5 strikes a fix, 3 fixes at most. P11 is ×0.8 of
   the truck's top speed a fix, 3 fixes at most.
4. **The day sleep** (`game/daySleep.ts`): offered in your room by day and at dusk where the story allows sleep; the
   clock runs 10× (`DAY_SLEEP_SCALE`); any key, button or tap gets you up but the look and the pause; 21:00 gets you
   up, so the night's "awake" is never touched by a day's sleep. It logs each whole game second as `sleep` in the base;
   `sleep` now merges by part of the day, so P7's 60%, `lunch.sleep` and `dusk.sleep` read it as they read the night's.
5. **§6 lead** (`story/lead.ts`): a Husk chasing you within 8 m (`LEAD_NEAR`) of a person, still chasing you once it
   is 25 m (`LEAD_FAR`) from them, is one lead (+2), the person its subject. Each Husk pays once a night for each
   person (the rule pays every entry, so this is the farm guard); a Husk that stops chasing loses it. People off stage
   do not count.
6. **Night 2's ten things** (`stir`, 7 s): heard only when 21:00 is crossed in a step while you stand within 6 m of
   the base centre (day 2's second line), placed at the centre. A jump over 21:00 plays nothing.
7. **The north gate's wheel** (`story/northGate.ts`): by the gate's east post, 0.8 m into the Yard; a swing takes 2.5 s
   (`GATE_TURN`); one of the five is shut all the way and then open all the way (turned back half-way counts nothing).
   By day only: at dusk the hand lets go and the clock has the gates. The count is the day's and is not saved (a
   reload mid-way starts it again). Shut by hand, its edge is a wall in `wallsAt` (the map, the paths) and its leaves
   block you, as the clock's gates do.
8. **The mementos** (`story/mementos.ts`): six, one by a landmark of each zone (Ashen Reach's statue, Mossdeep's
   fountain, Sunscar's arch, Chalkfield's stones, Thornwall's tree, Duskmere's eye), each knocked off 1.4 m from its
   landmark and put back on it. One carried at a time. Each morning they are knocked off again, so day 4's five are
   that day's (not saved across a reload). Taking Cass's, Oren's or Fen's teaches the name (taking replaced "Look
   closer" at those three).
9. **`todo_fast` on every route.** 3a: a 3 s stop while out counts (hiding counts as stopping). 7a: stops count from
   your first move after the build, not while the walls move. 4a: from the first memento taken to the fifth put back.
   `todo_fast` goes with a line's first doing only: a second vault trip with no stop after a first with one no longer
   logs it.

## Deviations

- Task 3: the plan's `doorStrikes(dev)` is `doorStrength(dev)` (a scale, not a count); `p4Line` was added so the P4
  lines (none yet) would open a talk.
- Task 2: the question test is through the cast system (`tests/game/cast.test.ts`), not the Game rig.
- Task 4: `game/betaLog.ts` needed no change: the night's sleep was already one `sleep` entry with `n` and `place`.
- Task 7: tested by the beat's and the sound's own tests, no Game rig test (the sound cue path is the existing one).
- Task 9: the memento beat is `story/beats/mementos.ts`, registered with the loop's in `makeLoopBeats`; `landmarkAt`
  is now exported from `story/huskNames.ts` for it. The wheel and proof Game tests run with the loop's beats alone
  (`fakes.story.make`), so the opening scene stays out.

## Meets other lanes

- `render/maze.ts` applyPoses and `game/collision.ts` (each gate's pose by direction: `gatePoseOf`), and
  `core/timeline.ts` wallsAt and blockingKey (the key gains `:hand` while the north gate is shut by hand).
- `core/mazeGen.ts` BaseMaze gains `northHand?` (the run's own, never saved).
- Hot files, registration lines only: `game/Game.ts` (PatchEffects, LeadWatch, DaySleep with its veil, the breaks'
  `strikesScale` and the truck's `topSpeed`), `story/beat.ts` (five StoryUseKinds), `ui/styles.css` (two imports),
  `ui/styles/14-scene-touch.css` (`.day-sleep` in the hide rule). Also `story/beats/index.ts` (one line),
  `story/ids.ts` (`stir`, `wheel`), `render/deepProps.ts` (three lines).
- `story/beats/huskNames.ts` (stage 06): its three landmark places are the mementos' now.
- `story/devlog.ts`: `sleep` merges by part of the day; `lead`'s subject is the person.
- Lane 14 (e2e): new prompts in a play-through: "Lie down" in your room by day, "Turn the gate wheel" in the Yard,
  "Take the memento" by six landmarks; the north gate can be shut by day.
- The Game rig's dispose count is 25 (PatchEffects, LeadWatch, DaySleep).

## Tests deleted or rewritten

None deleted. Rewritten:
- `tests/game/carry.test.ts`, the run's Husks: the restored people now need `dropped.pell` for Pell's Husk to stay, and
  day 1's save keeps no extra Husk (keepCut).
- `tests/game/lastNights.test.ts`, Everyone: the roster must be met (reserves in, Remy back) for Everyone to hold; the
  crowd is then 19.
- `tests/game/game.test.ts`: the Everyone test uses the new `everyoneNight` helper; the dispose count 22 → 25.
- `tests/story/nightSix.test.ts`: the one waiting is still in `_cut/`.
- `tests/story/scriptUse.test.ts`: UNSAID is empty (the five question lines are said).
- `tests/story/huskNames.test.ts`: the beat's uses and props are its three places, not six.
- `tests/ui/stylesheet.test.ts` (`.day-sleep` in the hide rule), `tests/ui/uiGallery.test.ts` (`day-sleep`),
  `tests/render/deepProps.test.ts` (`wheel`): extended lists.
