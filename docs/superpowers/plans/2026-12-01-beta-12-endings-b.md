# Beta stage 12 `endings-b`: the Stay and Dev endings, nights 6 and 7, and the egg

Builds the scenes of the five Stay endings (`ship`, `all`, `coop`, `strike`, `clear`), the four Dev endings (`idle`,
`axed`, `scare`, `dc`) and the egg (`late`), the outcomes of night 6's question and the variants of night 7, and the
triggers that were missing (Everyone's night, Co-Developer's editor night, Strike's stand at the fire, Shelved's three
days). Spec §11, §12.4, §12.5, §12.8, §15, §17.5, §17.10, §17.12; script S5, S5.1, S5.2, S6.1, S6.2, S7.3–S7.5.

## Shape
- **Pure (story chunk):** the lines as data (`script/s7night.ts`, `script/s5b.ts`, `script/s18b.ts`); the rules of the
  last nights (`story/lastNights.ts`: which build is held, the NEXT line's build, night 7's mode, the lines said, the
  count `_cut/` empties, the talk's times, Strike's readiness, Shelved's three days); the editor night's model
  (`story/editorNight.ts`); the variant tags a scene's dev line may carry (`story/endingVariants.ts`); each ending's
  site (`story/endingSites.ts`); a beat (`story/beats/strike.ts`: who stands at the fire); the scenes
  (`story/scenes/endingsStay.ts`, `story/scenes/endingsDev.ts`, shared helpers in `story/scenes/endingsBits.ts`).
- **Scene format:** two new cue kinds, shared with lane 11: `dev` (a dev line typed in the dev's caption, with an
  optional variant tag) and `screen` (a 2D special screen over the world, §17.10).
- **Game:** `game/lastNights.ts` `LastNights` (RunSystem): the build plan handed to BetaLog, the night lines handed to
  DevVoice, the sky's `_cut/` bar, the exit's uses, the editor and the talk, Strike's and Shelved's triggers, the dc
  Husks in walls and A Week Late's world. Thin hooks only in the hot files.
- **UI:** `ui/endingScreens.ts` (the special screens), `ui/editorNight.ts` (the editor), `ui/nightTalk.ts` (the talk's
  card on the duty board); CSS `styles/23-endings-b.css`, `styles/tokens-endings-b.css`; gallery entries in
  `dev/galleryEndingsB.ts`.

## Tasks

### 1. The plan (this file)

### 2. Script data
- `script/s7night.ts`: S7.3 (after each choice, coop's first-seen extra), S7.4 (six exchanges: the dev's line, three
  replies, three answers), S7.5 (night 7's line by stage, and k after "You decide.").
- `script/s5b.ts`: S5.2's texts for these endings as plain templates (`EMPTIED  _cut/ ({n} items)`, `REMOVED  Roster
  cap.`, `REMOVED  All characters (reason: deleted by test bot).`, `ERROR  All characters unresponsive.`, the sky bar
  `Emptying _cut/ ({n} items)`, the uninstall window, the folder).
- `script/s18b.ts`: the editor's and the exit's UI words, added to the script's S18 as `(added by endings-b)`.
- Tests: each string is the script's (row by row, as the other lanes' script tests do).

### 3. Two scene cues and the variant tags
- `story/scene.ts` SceneCue: `{ kind: 'dev'; id; text; only? }`, `{ kind: 'screen'; id; state }`. `game/cutscene.ts`
  fires them once each at their time (as the sound cues), through `CutsceneHost.dev` / `.screen`; a scene's end (watched
  or skipped) clears every screen.
- `story/endingVariants.ts`: the tags (`clean`, `notclean`, `bot`, `knows`, `first`, `letgo`) and whether each holds
  for the run as it stands (`variantHolds`).
- Game: `dev` → `voice.sayCue` when its tag holds; `screen` → `EndingScreens.set`.
- Tests: the cues fire once, skipped scenes clear the screens, the tags.

### 4. The special screens (`ui/endingScreens.ts`)
- Screens by id: `cutbar` (the sky's `_cut/` bar), `slip` (the last notes: ship, all, clear), `title` (the title-screen
  tableau's logo), `error` (Strike's red line), `folder` (Shelved), `uninstall` (Too Soon's slow window), `rows` (the
  black closing row by row), `flicker` (No Response), `dust` (A Week Late), `roster` (Nobody Left: your slot only).
- Its own layer (never under the filming hide rule), no input taken. Fills (`{n}`) from `EndingScreens.facts`.
- CSS slice + tokens; gallery entries; tests on the fake document.

### 5. The Stay scenes (`story/scenes/endingsStay.ts`)
- `end.ship`: the sky's bar, the last slip, the tableau (nine in promo poses behind you, the cut one gone by
  `site.gone`), the logo; lines by variant (clean / not clean / knows).
- `end.all`: the slip `REMOVED  Roster cap.`, the door at the `// TODO` cell (the exit's anchors), everyone walking out
  (crowd), your Husk beside you, the lift rising empty, the high shot.
- `end.coop`: the ten out of your exit, then your room: two seats, the dev's lines (+ "Like my first one.").
- `end.strike`: everyone at the fire, the walls stopped mid-build (the scene starts mid-slide), the red ERROR, the fire.
- `end.clear`: the silent base (people hidden), the roster with your slot only, the lift rising empty, the fire alone,
  the slip.
- Each: a third track where the body is in the shot; both views framed; checkScene clean on the probe worlds.

### 6. The Dev scenes and the egg (`story/scenes/endingsDev.ts`)
- `end.idle` (the flicker, the room), `end.axed` (the ten frozen mid-motion at supper, Tamsin at the cookhouse, the
  folder), `end.scare` (the long quiet, the rows, the uninstall window), `end.dc` (the broken maze from above, its Husks
  stuck in walls), `end.late` (the dust, the board's slips).
- Registered in `scenes/index.ts` after the placeholders (one line); `tests/story/movies.test.ts` follows.

### 7. Night 6
- `BetaLog.buildPlan(day, build)` hook: a held build prints nothing; NEXT moves to the 00:00 build when 21:00 is held.
- Asked (§11.1): build 1 held, `n6.intro` said in place of the build call (`DevVoice.buildCallFor`), the board as the
  HUD's target; the pick's S7.3 line(s) said once.
- "Let me go.": the `// TODO` cell offers Walk out → White (`letgo` tag for lane 11's scene). "You decide.": Release
  later, with S7.5's k line. Remy back (`rescuedFlag('you')`) wired into the question's reason.

### 8. Night 7
- Release (default): S7.5's line; the 21:00 build's first line `EMPTIED  _cut/ ({n} items)`; the sky's bar for its 10 s;
  the `// TODO` cell's exit (Walk out → `ship`, filmed there); the deadline hold stays the default.
- Everyone: no build all night; the talk on the board (six exchanges, each opened by the dev's caption); at the hold,
  `all` filmed at the exit with everyone in the crowd.
- Co-Developer: no build; `coop.cap` said at 21:00; the room's editor (sit at the desk → the editor: top-down grid of the
  sealed zone's corner, wall and door tools, undo, Done only while seated, which needs an exit on the `// TODO` side);
  Done → `coop`.

### 9. Strike
- Those told "Don't move tonight." today stand at the fire from dusk (the beat's stage calls); at 21:00, with 8 of the
  ten so told and you at the fire, still for 3 s: the build is held, `strike` logged (+5 Humanity, carried by the
  rollback), `strike` reached at the fire mid-slide.

### 10. Shelved
- A new log kind `inbase` (a day's share in the base, 06:00–21:00, logged at 21:00); `axedDue`: this day and the two
  before with no TODO done and at least half in the base; at that 21:00 the build is held and `axed` reached.

### 11. The Dev endings' world
- Nobody Left's scene hides the people; Shelved's freezes them (`PeopleSystem.frozen`, by the scene's `freeze` screen cue).
- Disconnected: the broken maze stays through its scene (`LoadWindow.broken` holds to the restart); Husks stood in the
  floating walls through the window and the scene (`NightFlow.standAll`).
- A Week Late: dust over the window, three of the ten gone and the unnamed in their place (put back by the rollback),
  the sealed door open.

### 12. Triggers end to end, and the dev remembering
- Game-level tests: each of the ten reaches its ending (and its card's black) from play; S6.1 and S6.2 for each on the
  next waking.

### 13. The gate
- Full suite, build; chunk sizes reported. Shots on ask only. The Low bench measures the heaviest scene of each kind
  (`SCENE=endings-b scripts/bench.sh low`).

## Meets other lanes
- **Lane 11 (endings-a):** the two scene cue kinds are shared: `{ kind: 'dev'; id; text; only? }` (typed in the dev's
  caption, said only when its variant tag holds) and `{ kind: 'screen'; id; state }`. White's scene can carry the
  `letgo` tag for its "Let me go." lines; White itself is reached here, by Walk out at the `// TODO` cell on night 6
  after "Let me go." (`LastNights.use` → `letGoOut`, filmed on `exitSites`). Lane 11's endings keep their own sites
  (`endingSite` passes any other id's cue through).
- **Lane 13 (endings book, card, credits, title):** the card look is untouched (`ui/endingCard.ts`). Co-Developer's
  two-name "Developed by" line: the run's flag `CO_DEVELOPER` (`story/lastNights.ts`, read with `coDeveloped(flags)`)
  is set as the editor's Done reaches `coop`, so the live save onRestart hands over carries it; at the merge the
  credits call `developedBy(name, coDeveloped(live.people.story.flags))` (lane 13's `story/credits.ts`), computed
  before reinstallSave as now. Release's variant facts are `variantFacts(dev, roster, book, letGo)` (story/endingVariants:
  `knows`, `passedFour`, `todosAll`, `cutObeyed`, `firstSeen`), so a title variant can read the same.
- **Stage 10 (broken Continue):** `LoadWindow.broken` now stays true after Disconnected's window ends, so its scene
  films the broken maze; the restart under the black clears it.

## Deviations
- Promo poses use the people's existing motions (idle, talk, sit, carry...); no new clips.
- The Husk turning back into the old protagonist (Release's knows variant) is not drawn; the dev's line carries it.
- Tamsin's tea at the cup's lip is her frozen `tend` motion at the cookhouse (no cup prop).
- "No build" means no notes and no build call's notes; the timeline's wall shifts still run (they are the maze's).
- Release's clean variant counts days 1 to 6's TODO (day 7's is done by walking out).
- Strike's red ERROR is a screen over the picture at the board's place, not drawn on the board's mesh.
- Too Soon's uninstall bar stops at 99 %; the card comes first.
- Night 7's six exchanges open at 21:00, then every 80 minutes (to 03:40); the board answers them by night (it is shut
  by night otherwise), and a reply is said as the dev's caption.
- The editor is a 9 × 7 tile grid of the sealed zone's corner, the `// TODO` stretch on its outer side; Done needs a
  door in that stretch and you seated (standing up closes it, keeping the edits).
- The night holds while the editor or the talk is open (`RunSystem.holding`).
- Shelved's "mostly in the base" is at least 50 % of a day's 06:00–21:00, logged at 21:00 as a new log kind `inbase`.
- Shelved's day-3 20:59 build call is still said (the day's share is only known at 21:00).
- The Strike's stand needs 8 of the ten told that day (STRIKE_NEED); you within 4.5 m of the fire, still for 3 s.
- No Response, Shelved and A Week Late are filmed in the base; Too Soon and Disconnected from over the north gate,
  looking out on the maze (Disconnected's Husks stuck in the walls one cell out of each of the four gates).
- The bench films both scenes at day 1's nightfall: Everyone's comes at night 7's dawn in play, and a jump there would
  run the week and its deadline.

## Hooks for later stages
- `game/lastNights.ts` `LastNights` (RunSystem, before the duties and the story): `plan(day, build)`,
  `callFor(day)`, `picked(choice)`, `siteFor(id, cue?)`, `sceneDev(id, text, only?)`, `sceneScreen(id, state)`,
  `screensOff()`, `screenState(id)`, `facts(name)`; exports `stuckHusks()`, `lateRoster(people, day, seed)`.
- `game/betaLog.ts` `BetaLog.buildPlan` (hold / next / first line); `game/cast.ts` `CastSystem.onPicked`;
  `game/people.ts` `PeopleSystem.frozen`; `game/cutscene.ts` `CutsceneHost.dev` / `.screen` / `.screensOff`.
- `story/lastNights.ts`: `buildPlan`, `lastCall`, `lastMode`, `afterPick`, `cutItems`, `strikers`, `strikeReady`,
  `inBaseShare`, `axedDue`, `talkOpen`, `TALK_AT`. `story/endingVariants.ts`: `variantFacts`, `variantHolds`,
  `releaseClean`, `goneFrom`. `story/endingSites.ts`: `endingSite`, `crowdFor`, `B_ENDINGS`.
- `ui/endingScreens.ts` `EndingScreens` (ids in `SCREEN_IDS`), `ui/editorNight.ts` `EditorPanel`, `ui/nightTalk.ts`
  `NightTalkPanel`. Story uses `shipOut`, `letGoOut`, `editorSit`; log kind `inbase`.
- Bench: the named scene `endings-b`; `storyPhase(name, ids, setOf)` films any scenes.
