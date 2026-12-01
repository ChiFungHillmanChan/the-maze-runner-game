# Beta stage 15a `review-story`: the story and the rules, reviewed and fixed

Lane plan for stage 15 (part a) of `2026-12-01-beta-roadmap.md`. A whole-branch review of the story and the rules
(correctness and script fidelity) against the spec (§2–§12, §15, §16) and the script, then the fixes, worst first.
Area: `src/story`, `src/people`, `src/core`, and the story-running systems in `src/game` (cast, lastNights,
liftSystem, huskSystem, breaks, worldSystem, grey, deleteTool, loadWindow, roomSystem, carry, save, runFlow). Branch
`fb/review-story`, cut from `feat/forgotten-beta` at 1d46539e (waves 1–4). No new features: where the spec needs
something, the closest working design; where the spec and the script don't decide, the reading closest to the
script's own lines, listed under "Decisions for the owner".

Severity: **run** = a player hits it in a normal run; **edge** = an edge case; **cosmetic**.

## Findings

### Blockers and endings out of reach
1. **Old act 1's gate blocks stop every walk out by day** (`story/beats/act1.ts` gateBeat). A beta run never passes
   the old runner test (`runner.passedOn` stays null), so each crossing of a base gate outward by day or dusk plays an
   old gate scene (Rook with Bram, Kit with Fen, Tamsin with Ewan, Juno with Rook: four of them Husks now), costs trust
   and puts you back inside the gate. TODO 5, the maze by day, the vaults' routes: all blocked. **run**.
2. **Pages 1 and 2 are never in your pocket** (`game/runFlow.ts` startSave takes `newRun()`'s all-false pages; the old
   whisper beat gives them only through Dace's and Wren's old flags, and Wren is a Husk). §10.5 / S14: both in your
   pocket at the start. So the terminal never opens (Write Yourself out of reach) and Remy's page-2 name source never
   fires. **run**.
3. **Husks walk on night 7** (`people/husks.ts` huskIdsOut has no night-7 rule) while `story/cutBeds.ts` bedTime puts
   them all in bed that night (§7.4, §12.2 Recycle Bin: "on night 7 Husks stay in bed"). Release's walk to the
   `// TODO` cell is under chase, and the Husks are in two places at once. **run**.
4. **"Let me go." opens nothing** (§11.1, S7.3 "OK. I'll open the door."). The night-6 walk-out anchor is on the
   `// TODO` cell inside the sealed zone, whose door only opens on night 7 (`beats/world.ts`). White by that choice
   needs another way in. **run** (on that choice).
5. **A second rescue while one waits overwrites them** (`people/roster.ts` arrive sets `waiting` without looking).
   The first one waiting loses their place: rescued, yet on no slot and no bench, so "Everyone, together." stays
   greyed. **run** (Everyone route).
6. **A rescued Arlo never appears in the base** (`people/lives.ts` arrived: Arlo's `arrivesOn` 34, and no
   `came.arlo`; `roster.ts` presence 'routine' defers to it). §7.5: a rescued person takes the free slot. **run**
   (after any cut, Arlo rescued).
7. **The fifth ladder step never prints from the route §9.3 gives** (`story/patches.ts` P1 reads only `climb`, logged
   on finished tops; white-model and root climbs log `texture`). §9.3 step 5: "Climb a white-model wall or a root
   wall"; Kit's step-4 line sends you there. No Walls is out of reach by the spec's route. **run** (No Walls route).
8. **`dusk.sunset3` ("I won't fix that spot. It's yours.") is never said** (`story/sunset.ts` sunsetThirdToday looks
   for today's sunset at 18:00, before the 30 s sit is logged; by the next dusk P19's bench is in the notes). **run**
   (Sunset route).
9. **The day rescue fails for far beds** (`story/lift.ts` the car returns to the top 60 s after it is left at the
   bottom; from below nothing calls it back; leaving by the shaft or the branch sends the followers back to bed).
   §8.6: the day rescue in `_cut/` is the safer one. **run** (that route).

### Rules
10. **Cut timing** (known, DECIDED): the cut said at dusk (`dusk.cut`) could still be undone by a talk before 21:00
    (`game/cast.ts` duskExtra at 18:00 vs `story/cast.ts` cutHandler at 21:00). **edge**.
11. **No-build nights still say the build call** (Shelved's day 3, Too Soon's night; `story/lastNights.ts` lastCall
    covers nights 6 and 7 only). S4.4 is "the build call (at 20:59)"; with no build it should not be said. **run**
    (those endings).
12. **Kit's announced ladder step is not saved** (`beats/climb.ts` `kitSaid` lives in the closure): after a reload Kit
    says that step's chalk line again. **edge**.
13. **`failingTonight` (07) and `failingNow` (08) are one rule read twice** (`story/lift.ts`, `story/threeAm.ts`).
    cosmetic (code).
14. **A called Husk is lost on reload** (`game/nightFlow.ts` keeps a called Husk through the dawn, but the dawn save has
    no field for it). **edge**.
15. **P12's note never prints** (`story/patches.ts`: Not Responding's "Back to day 1" starts a new pass, and P12 reads
    this pass only; the cap itself carries). **run** (after Not Responding).
16. **Five name sources never fire** (`story/huskNames.ts` `ivo.note`, `cass.note`, `oren.note`, `fen.tamsin`,
    `wren.tape`; §8.5 two places each). Each name still has its other source. **run** (cosmetic for reachability).
17. **S8.2 replies are never spoken** (`story/messages.ts` messageReplies has no caller; the script: "at dusk, stuck
    under the slip; also spoken"). **run**.
18. **The old `REMOVED  9 characters.` slip is never on the board** (§16.4, S17 `patch.first_old`). **run**.
19. **Rook's board line on day 1 has a 25 s window** (§16.3 "Rook tells you to look at the duty board"; `castLines.ts`
    needs `morning`, before 12:30, and day 1 starts at 12:00). **run**.
20. **The old-story leftovers that a beta run still shows**: the act-1 `firstNight` scene (known; once on day 2 at
    12:24); "Hidden mission: Out all night" and the other feat toasts and Rook's old MEND_WORD (`beats/feats.ts`);
    "Ewan mended … overnight." (`people/breakRules.ts`; Ewan is a Husk); day 7's "A wreck came down… Rook and Ewan
    brought in seeds…" beside the lift's own supplies trip (`game/baseLife.ts`); act 1's duty-partner target (Bram,
    Juno, Ewan, Fen). **run**.
21. **`nameEntry` cue and act 1's `name.take` beat** are unused since the terminal names you (known). cosmetic (code).
22. **The Everyone keepsake has no stored credits** (§13, S12 `all` "The special credits"). **run** (after Everyone).

### Script fidelity
23. **Unused script ids** (nothing in `src` says them): `mara.lena`, `pell.todo`, `hollis.camp`, `lio.drive`,
    `sol.leaves` (S9 question lines: no talk asks them); `tamsin.fen`, `dace.tape` (see 16); S6.2's `idle` row (the
    S2 lines `open.idle2`/`open.idle3` are said instead, as S6.1 says); S10's extra sleep talk for seven of the ten;
    `patch.first_old` (see 18); `book.unfound` (the book shows `???`); `sign.cut`, `lift.case`, `axe.label` (drawn
    with no text); `bed.plate` name (`plateOf` builds the same text). A test lists them (task 21).
24. **Hard-coded beta text in the climb beat**: "Climb Kit's route", "Reach for the mark", "Climb down", Kit's coaching
    lines, "Grip" (`beats/climb.ts`), and in `beats/burrow.ts` "Climb back up", "The lantern is dry.", "Stirring",
    "Oil". The build's own climb and burrow strings, kept; not in the script. cosmetic.

### Checked and right (no change)
§2 clock and phases (825 s, 12:00 start waiting for input, lunch at 325, builds 0/56/113); §3 vault nights, the pink
stretch, the room's +1; §4 the log kept by rollback and Back to day 1, cleared by Reinstall, KNOWN last, NEXT on
night 6, P1–P3, P5, P6's speed, P8, P13–P20; §5 ticks at lunch, one message a day, Too Soon under 10, +5 at 10+,
notes once known, TODOs 1a, 1b, 2b, 3, 5, 6, 7, the fault check; §6 every row but "lead" (see Left); §7.1 the tonight
set and its window, the base raid and Rook's line; §7.3 catches; §7.5 one cut a night, unnamed at dawn, "Don't" +3,
Cut/Wait; §7.6 12 m, the ring, +2, ×1.15; §8.1–§8.4 trips, Tove, supplies, chain, P13–P16, beds, stir, +2; §9 the
fall, the crash and P12's cap, ladder steps 1–4, the bench, seven dusks; §10 grey worlds, Sit, MAZE!!, 30 m, terminal
replies, console Take over and its lock, pages 3–6, LICO/MICO, 20 shots, the tenth deletion; §11 the question at 15,
builds from 00:00, the talk, the editor, Release's bar; §12 all twenty "After" kinds and the 19 links; §15 openers,
repeats, title variants; §16 steps 1, 2, 5, 6, 7 (night 1 prints a slip: the pink stretch and KNOWN when nothing was
climbed; the browser run's missing slip was the clock jump). Carry: rollback keeps the log and `DAY1_CARRY`; saves
and keys: lenient readers, Export/Import and smoke's KEYS carry the four kept keys. "Don't move tonight." sets
`strike.<id>`, which the Strike stand reads (`story/lastNights.ts`).

## Fixes (tasks, worst first)

Each: a test that fails before the fix, `npm run typecheck`, the nearby tests, a commit. Status after each: **done**
(landed as planned), **done, changed** (see Deviations), or **left** (see Left).

1. **Retire act 1's old-line beats in a beta run** (findings 1, 20, 21). `beats/act1.ts`: the gate blocks, the first
   night and the duty partners do nothing in a beta run (`StoryCtx.dev` set, as the world beat reads it); the
   `name.take` beat and the `nameEntry` cue go, with their tests. `beats/feats.ts`: no toasts and no MEND_WORD in a beta
   run. Tests: a beta rig crossing a gate by day gets no scene and no `place`; day 1's night plays no `firstNight`.
   **done.**
2. **Pages 1–2 in your pocket** (finding 2). `game/runFlow.ts` startSave: `pages[0]`, `pages[1]` true. Test: a new
   save holds pages 1 and 2, and the terminal counts 2/6. **done.**
3. **Husks in bed on night 7** (finding 3). `people/husks.ts` huskIdsOut: none on day ≥ RUN_DAYS. Test. **done.**
4. **"Let me go." opens the sealed door** (finding 4). `beats/world.ts`: on night 6 with `n6.white` pinned, the core
   door opens (the same `coreDoor` cue as day 7's). Test. **done.**
5. **Cut fixed at dusk** (finding 10, decided). `story/cast.ts` cutTonight takes a cut-off: once `dusk.cut` has been
   said on that day, the day's talks count only up to 18:00. Test: say `dusk.cut`, talk to them at 19:00, the 21:00
   build still cuts them; without the line, the talk saves them. **done** (`cutFixedAt`).
6. **A second arrival while one waits** (finding 5). `people/roster.ts` arrive: with someone waiting already, the
   newcomer sits with the reserves ('full' still told). Test. **done.**
7. **A rescued newcomer comes** (finding 6). `game/cast.ts` arrive sets `came.<id>` for one with `arrivesOn`. Test.
   **done.**
8. **The fifth step from a white-model or root climb** (finding 7). `story/patches.ts` P1: at step 5 a `texture`
   entry counts too. Test. **done, changed.**
9. **`dusk.sunset3` at the third sunset** (finding 8). `beats/climb.ts`: when the sunset logged makes the run reach
   the bench (and no P19 yet), the dev says `dusk.sunset3` then (a `say` cue, the dev's stage). Test. **done.**
10. **No build call on a night with no build** (finding 11). `story/lastNights.ts` lastCall: Shelved's and Too Soon's
    nights say nothing at 20:59 (`game/lastNights.ts` callFor passes what it knows). Test. **done, changed.**
11. **The car waits below for a day rescue** (finding 9). `story/lift.ts`: the 60 s return does not run while the
    player is below with a Husk following. Test. **done, changed.**
12. **Kit's step saved** (finding 12). `StorySave.climb.kit` (lenient), read by the climb beat. Test. **done.**
13. **One 03:00 reading** (finding 13). `story/lift.ts` reads `failingNow`; `failingTonight` goes. Tests follow.
    **done.**
14. **P12's note after Not Responding** (finding 15). P12 fires at the first build of the pass after a crash. Test.
    **done.**
15. **Old-story leftovers** (finding 20): Ewan mends only when he is in the base; the wreck toast only when Ewan is.
    Tests. **done** (`inBase` hooks).
16. **S8.2 replies spoken at dusk** (finding 17): the reply to yesterday's message is said after the dusk lines. Test.
    **done, changed.**
17. **The old slip on day 1's board** (finding 18): `patch.first_old` pinned as the oldest note. Test. **done.**
18. **Rook's day-1 board line** (finding 19): on day 1 his first talk counts as morning. Test. **done.**
19. **Name sources** (finding 16): the three wall-top notes teach their names when read from a top; Tamsin's and
    Dace's talk options (`fen.tamsin`, `wren.tape`). Tests. **done, changed** (the talk options; the wall-top notes
    left).
20. **The Everyone keepsake's credits** (finding 22): the room keeps the credits of the Everyone run; a reader for the
    close-up (15b's panel). Test. **done.**
21. **A called Husk across a reload** (finding 14): the dawn save keeps the followers' owners; Continue raises them
    beside you. Test (or Left, with why). **left.**
22. **Unused script ids** (finding 23): a test that lists them, so a new one shows up. **done** (S9 and S17).

## Left, with why
- **P7 (asleep 60% of the day), `dusk.sleep`, `lunch.sleep`.** The bedroll works only at night (from night s 14), so a
  cycle holds at most ~140 s of sleep, never 495. Needs a day sleep (a new mechanic); "Get up" still comes from the
  third No Response.
- **§6 "Lead a chasing Husk away from a person" (+2).** No log site: people are in the base at night, where Husks only
  come through the raid, and "away from a person" has no rule to read. Needs a design.
- **TODO 2a (the north gate by hand) and TODO 4 (mementos back to landmarks).** No gate lever and no memento carry
  exist; both are new mechanics. Day 2 is still done by 2b. Day 4 has no line that can be done, so the clean Release
  (which wants a TODO every day 1–6) is out of reach: see Decisions.
- **`todo_fast` only on day 5's trip.** The other TODOs are not routes.
- **P4, P9, P10, P11 change nothing but their notes** (P10's trust charge happens). P4 has no lines in the script.
- **Night 2's "ten things wake under your feet".** No sound for it.
- **Stage 07's: the axe on a Husk (P6), NPC_05's "stop" (`bram.wood`), Remy restored as a flag only, Tove by time,
  the delete tool and `_cut/`'s sleepers.** Each needs a new interaction; listed for the owner.
- **Edges** (reported by the review, not fixed here): Recycle Bin fires on night 7 in every mode; Everyone is not
  re-checked at the hold; `husks.extra` carries over a rollback that undoes a cut; a just-returned person can be cut
  that night; a door-tool Off the Map on a night with no build; `cutStillHas` counts the one waiting.
- **Script fidelity, finding 24.** The build's climb and burrow prompts stay as they are.
- **A called Husk across a reload (task 21).** Kept through the dawn in play (NightFlow keepCalled) but not saved. Saving
  it needs a new save field and a daytime spawn path in NightFlow (the night's figures, the render lane's). What a
  reload loses is small: by day the Husk is back in its `_cut/` bed (cutBeds bedTime) and walks again at night, so
  calling it again (in the maze, or at its bed) brings it back. Not lost for the run.
- **The three wall-top name notes** (`ivo.note`, `cass.note`, `oren.note`). Each needs a note drawn on a wall top
  (a new prop, the render lane's) and a place by its landmark; each name keeps its other source (the tube, the two
  mementos).
- **S9's five question lines** (`mara.lena`, `pell.todo`, `hollis.camp`, `lio.drive`, `sol.leaves`). No beta talk
  asks them; `tests/story/scriptUse.test.ts` lists them, so whoever adds the asking takes them off.
- **Unsaid-line test scope.** It covers S9 and S17, whose ids are looked up by name. S2/S4/S16 pools are built by
  slot and index and the rest of finding 23 (S6.2's `idle` row, S10's extra sleep talk, `book.unfound`, `sign.cut`,
  `lift.case`, `axe.label`, `bed.plate`) is drawn or built elsewhere; not listed by the test.

## Decisions for the owner
- **Cut timing:** once `dusk.cut` has been said at dusk, that night's cut is fixed; a talk before 21:00 no longer
  saves them (S4's "Cutting.", "You could've stopped it."). `dusk.cut_warn` stays the warning.
- **Pages 1–2** are in the pocket from the start (§10.5), so the journal shows them on day 1.
- **"Let me go."** opens the sealed zone's door that night, as the line says.
- **No Walls' fifth step** counts a white-model or root climb (§9.3's "how to beat it"), nothing else.
- **The car waits below** while you are in `_cut/` (§8.1's 60 s is for a car left empty). Spawn trips queue at
  the top until it comes up.
- **Shelved and Too Soon nights:** the dev says nothing at 20:59 (no build follows). The Strike's night keeps the
  call: the stand is decided at 21:00 at the fire.
- **P12's note** prints once, in the pass right after the crash; later passes keep the cap without a note.
- **Ewan a Husk:** no dawn mends and no wreck toast (the stores still come up in the cage); brought back, both return.
- **Day 1's old slip** is headed `Patch 0.0.1`, the build before night 1's (no new string), and stays at the foot of
  Patch notes all run.
- **Fen's line to Tamsin** is her extra sleep talk, "No ice. Less sweet." (S10), offered once you have been down in
  `_cut/`, where it is heard; Tamsin's own "Iced lemon tea, less sweet." could not tell them apart. Dace's option is
  "The tape?" (added by review-story). Both answers end on "…".
- **Clean Release** is out of reach while day 4's TODO has no detector.

## Meets other lanes
- 15b: the Everyone keepsake close-up reads `everyoneCredits(room)`; the old missions' "The newcomer" request ("Cass
  found someone…") and the HUD's mission chip are the journal's and the HUD's.
- 14: the e2e flows that cross a base gate by day no longer meet a gate scene.

## Deviations
- **Task 8:** from the fifth step P1 reads only a white or root face climbed (`wall` white/root) or a white top
  reached (`texture`); a finished-wall walk no longer counts there. The plan said a `texture` entry "too"; the
  Decision above says "nothing else", and a white-model climb logs `wall: white` before any `texture`. The ladder test
  fixtures climb a white wall on day 5.
- **Task 10:** the 20:59 call is cut in `LastNights.callFor` with a new pure `endsAtBuild` (story/lastNights), not in
  `lastCall`; Shelved is foretold from today's share in the base so far (`axedDue` takes it).
- **Task 11:** the car waits while you are below at all, not only with a Husk following: a far bed's walk outlasts
  60 s before any call, so the hold had to start on arrival.
- **Task 16:** the reply is spoken as it comes up (CastSystem.step), so on a dusk it may come before or after the dusk
  lines. A reply left after dusk while the board holds the frame is caught by reading from the last step's second and
  keeping each spoken once.
- **Task 19:** the three wall-top notes are left (see Left).
- **Task 21:** left (see Left).
- **Retired name entry:** `ui/nameEntry.ts` and its gallery fixture stay; nothing in the game opens it now (15b/15c
  may remove them).
- **Hooks added on hot files:** Game.ts gets `inBase` on BaseLife and BreakSystem, `say` and `learn` on CastSystem,
  and loses the name entry; main.ts one `keepEveryoneCredits` line.
