# Beta stage 12 `endings-b`: the Stay and Dev endings, nights 6 and 7, and the egg

Builds the scenes of the five Stay endings (`ship`, `all`, `coop`, `strike`, `clear`), the four Dev endings (`idle`,
`axed`, `scare`, `dc`) and the egg (`late`), the outcomes of night 6's question and the variants of night 7, and the
triggers that were missing (Everyone's night, Co-Developer's editor night, Strike's stand at the fire, Shelved's three
days). Spec §11, §12.4, §12.5, §12.8, §15, §17.5, §17.10, §17.12; script S5, S5.1, S5.2, S6.1, S6.2, S7.3–S7.5.

## Shape
- **Pure (story chunk):** the lines as data (`script/s7night.ts`, `script/s5b.ts`, `script/s18b.ts`); the rules of the
  last nights (`story/lastNights.ts`: which build is held, the NEXT line's build, night 7's mode, the lines said, the
  count `_cut/` empties, Release's clean/not-clean/knows variant); Strike's readiness (`story/strike.ts`); Shelved's three
  days (`story/shelved.ts`); the editor night's model (`story/editorNight.ts`); the night-7 talk's model
  (`story/nightTalk.ts`); the variant tags a scene's dev line may carry (`story/endingVariants.ts`); a beat
  (`story/beats/lastNights.ts`: who stands at the fire, Everyone at the dawn hold); the scenes
  (`story/scenes/endingsStay.ts`, `story/scenes/endingsDev.ts`).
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
- `story/endingVariants.ts`: the tags (`clean`, `notclean`, `knows`, `first`, `letgo`, `door`) and whether each holds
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
- Nobody Left's scene hides the people; Shelved's freezes them (`PeopleSystem.hold`).
- Disconnected: the broken maze stays through its scene (`LoadWindow.broken` holds to the restart); Husks stood in the
  floating walls through the window and the scene (`NightFlow.standAll`).
- A Week Late: dust over the window, three of the ten gone and the unnamed in their place (put back by the rollback),
  the sealed door open.

### 12. Triggers end to end, and the dev remembering
- Game-level tests: each of the ten reaches its ending (and its card's black) from play; S6.1 and S6.2 for each on the
  next waking.

### 13. The gate
- Full suite, build; chunk sizes reported. Shots and the Low bench on ask only.

## Meets other lanes

## Deviations

## Hooks for later stages
