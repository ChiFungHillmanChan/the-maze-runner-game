# Beta 15b: the UI/UX review (review-ui)

The whole-branch UI/UX review of the beta build (`feat/forgotten-beta` at 1d46539e), on `fb/review-ui`. The owner's bar:
"the UIUX has to be great". The look is Lantern & Paper for the people's things and the dev's layer (mono, cream on
near-black, pink #ff5cb4) for the dev's (§17).

**How it was reviewed.** Every gallery screen (`uigallery.html?screen=<id>`, `scripts/ui-shots.mjs`) was pictured at
1440x900 and at 568x320 in touch mode (172 pictures), and every picture was looked at. Then §17 was walked screen by
screen: layout, legibility (about 12 px or more on the phone), contrast, overlap, clipping, alignment, keyboard and touch
(and the book's gamepad), focus order, every new HUD element in the filming hide rule (`14-scene-touch.css`), and no
banned word. The pictures are kept out of the repo (the scratchpad's `ui-review/before` and `ui-review/after`).

Severity: **normal run** (every player meets it), **edge** (one ending, one setting, one device class), **cosmetic**.

## Findings

### A. The HUD still speaks for the old story (normal run)
1. `game/gameUi.ts` `hudPin`: the old mission board's pin ("★ Settle in") shows under the duty board's Today card. The
   beta replaced the missions graph (§2: "its missions graph chapters … are replaced by this spec"). **Normal run.**
2. `game/guide.ts` `fromMission`: once the duty is done the Today card falls to the old missions ("Settle in", "Late
   from the maze"). Same cause as A1. **Normal run.**
3. `game/guide.ts` `freeTime`: at night the card says "Sleep on your bedroll in the shelter once the Husks have
   screamed". The beta rewards staying awake (§6: +1 Humanity for no sleep 21:00–06:00; P7 punishes sleeping). **Normal run.**
4. `ui/hud.ts`: the pages chip reads `Pages n / 6` and never counts page 7 (printed by the terminal, held on
   `StorySave.lift.door`). **Normal run** (Write Yourself's route).
5. `game/gameUi.ts`: in the grey zone the Today card still points at the duty board, "duty board · 3985 m", and the
   trail is laid towards it. **Edge** (the grey zone).

### B. The phone's top band (normal run on the phone)
The phone's corners hold the task card (left) and the mini map (right, about 352–456 px across at 568 wide).
1. `17-voice.css` `.dev-caption`: the dev's caption runs under the mini map.
2. `22-lift.css` `.cut-plate`: the bed's plate runs under the mini map.
3. `20-husks.css` `.husk-plates`: the plates sit under the task card and the mini map; their lines are about 10 px.
4. `20-husks.css` `.call-ring`: the ring's top names hide under the task card ("Remy") and the mini map; on desktop the
   ring's own plate (NPC_02) overlaps the world plate.

### C. The patch slip (normal run)
1. `17-voice.css` `.patch-slip` on the phone: clipped at the bottom (the KNOWN line is cut) and it covers the Lantern
   button. **Normal run on the phone.**
2. The tags (`FIXED` …) are about 8 px on desktop and 6 px on the phone. **Normal run.**

### D. The duty board on the phone (normal run on the phone)
1. `17-duty-board.css`: not full screen on the phone (§17.4: "A cork board, full screen"); the touch buttons (Pause,
   Crouch, Use) and the HUD show round it, and the board's content has little room.
2. The board's pink tab underline breaks across the tag's spaces ("Patch notes"). **Cosmetic.**
3. The gallery's board header says day 5 while its HUD says day 6, and the Today tab shows the old info lines. **Cosmetic** (gallery).

### E. The dev's screens
1. `ui/nightTalk.ts`: night 7's long talk uses the terminal look; S7.4 says "Board UI, handwritten". **Edge** (Everyone).
2. `22-lift.css` `.dev-console`: the "……" log line is about 6 px. **Edge.**
3. `22-lift.css` `.dev-terminal` on the phone: page 7's sheet is clipped below the fold. **Edge.**
4. `ui/editorNight.ts` / `24-endings-b.css` on the phone: the grid fills the panel and the tools and Done are below the
   fold. **Edge** (Co-Developer on a phone).

### F. The keepsake close-up (normal run on the phone)
1. `23-book.css` `.closeup`: the touch buttons show through it.
2. The `E · Esc` key hint shows in touch mode, where there are no keys. **Normal run on the phone.**
3. `story/script/s12.ts`: the Shelved keepsake's name carries the script's markdown backticks: "Folder
   \`forgotten_names_final_v3\`". **Normal run** (Shelved's card, the close-up, the book).

### G. The ending card (every ending)
1. `ui/endingCard.ts` / `13-name-end.css`: the group colour bar (§17.10) is not drawn: the box is a centred flex column
   and the bar has no width, so it collapses to nothing. **Normal run.**

### H. The two `_cut/` bars (normal run)
1. `ui/endingFx.ts` `.endfx-bar` (Recycle Bin): a boxed plate, centred, its label above the bar. `ui/endingScreens.ts`
   `.end-cutbar` (Release): a full-width bar across the sky, its label to the left, no plate. Two looks for one bar.

### I. The ending screens
1. `.end-release` on the phone: the "EMPTIED _cut/ (11 items)" plate overlaps the title. **Normal run on the phone.**
2. `.endfx-credits` (The First Game): the tiny game's credits are about 10–11 px. **Edge.**
3. `.endfx-monitor` (Not Responding): the orange power light overlaps the "Hold Space to skip" hint. **Edge.**
4. `.endfx-white` (White): the skip hint is cream on white, so it cannot be read. **Edge.**

### J. The endings book
1. `ui/bookPages.ts` / `23-book.css` map page: on desktop the web fills only the top two thirds of the page; its labels
   are about 10 px. On the phone it is tiny. **Normal run.**
2. On touch the map's names are too small to read and cannot be asked for. **Normal run on the phone.**
3. The title's book on the phone: its Close button overlaps the map. **Normal run on the phone.**

### K. The title
1. `16-title.css` `.title-test`: `Test #004` touches the third tile's caption on desktop and overlaps the captions on the
   phone. **Normal run.**
2. The phone's "reinstalled" variant pushes the menu's last row (Endings) under the footer hint. **Edge.**
3. The Shelved folder icon touches the "S" of NAMES. **Cosmetic.**
4. The tagline "Six pages hold the way out. The walls move at night." is the old story's. No script line replaces it:
   **for the owner** (below).

### L. The journal
1. The Pages tab is labelled `Pages n/6` (as A4).
2. The Missions tab still lists the old missions. **Normal run**, but the tab is the story's (15a); see "Meets other lanes".
3. The page overlay and the Pages tab still mix the S14 texts with the old page notes ("Glyph 3 of 6 for the way out").
   15a's; see "Meets other lanes".
4. The Log tab's width in the tab row's fit is estimated, not measured; there is no UI-scale token (§17.1: "text size
   follows the UI scale"). **Edge.**

### M. The gallery
1. Most fixtures still show the old HUD ("Day 6 / Dusk in 3:48", "Day 16 / Gates close in 0:18", the NOW card "Late
   from the maze", "Duty: Farming with Bram", "Pages n / 6"); only `hud-clock` shows the beta clock. **Cosmetic** (the
   gallery is how the UI is reviewed, so it should show the build).
2. The old day recap caption in the fixtures says "The cage came up" (a banned word). It is in the gallery only (no live
   code says it). **Cosmetic.**

### O. The endings' two layers (from lanes 11 and 12, added by the orchestrator)
1. `ui/endingScreens.ts` (stage 12's `screen` cue) and `ui/endingFx.ts` (stage 11's `fx` cue) are both at z 17: which
   is on top is the DOM's order, not a choice. **Edge** (no scene uses both today).
2. Their slips are three looks: the run's patch slip (a receipt), Release's last notes (cream on near-black, framed) and
   the board's log in an ending (board paper, a pink pin, tilted). **Normal run** (every Stay ending, Stand-In, Off the Map).
3. Release's last notes (top left, 18 px down) and its title (9vh down) sit under the scene's top bar (12% of the
   height, z 18), so the bar hides the slip and cuts the title. The gallery drew them with no scene, so the pictures
   did not show it. **Normal run** (Release; the same rule for every screen near the top).
4. Checked against the rest: the scene's bars, subtitles and skip ring (18), the filming caption (19), the fade (20),
   the ending card and its credits roll (58) all stand over both layers; the keepsake close-up (17, in `#ui`) ties with
   the effects but opens only from the room's shelf, never in a scene. The `freeze` overlap is 15c's.

### P. Found in the after pictures
1. `10-compact.css` `.toast` on a phone: centred at 16% a toast ran over the clock chip and the card (before and after
   alike); while the dev spoke it stood at 30% and its top line was under the caption. **Normal run on the phone.**
2. `09-touch.css` keeps the mission board short of Pause's column in touch mode, so the full-screen board (D1's fix)
   still showed a strip of the world, the pages chip and the touch buttons at the right. **Normal run on the phone.**
3. The gallery showed Release's slip and title together; the scene never does (0.6–7.5 s, then 9 s on). **Cosmetic.**

### N. Checked and fine
The HUD clock (§17.2: ticks, the pink 03:00 tick, `building…`, `release`), the dev's caption on desktop, the Log tab,
the board's Today/Patch notes/Roster/Message on desktop, the roster's cut confirm, the night-6 question (two-step pick,
pencil reasons), the terminal and console on desktop, the tool HUD (`shots 20`, raise/lower), the climb HUD, the keypad,
the book's ending pages, names page, games page and secret page, the four extra card groups, the title's v1.0 sticker,
grass and empty variants, Not Responding's dialog, Too Soon's uninstall window, Shelved's folder, Strike's error,
OUT OF BOUNDS. Every wave 2–4 HUD element is in the filming hide rule (the cut plate, plates, ring, tool HUD and slip).
No banned word on any live screen.

## Fixes
Worst first. Each has its failing test first (layout as stylesheet text in `tests/ui/reviewLayout.test.ts`).

1. **A1–A5, L1, the HUD in a beta run** (`e2d1cd18`). `GameUi.beta` (a `BetaHud` that Game.ts sets: the
   day's TODO, the grey zone, page 7) makes the guide run the beta's order: a task, the duty, then the day's TODO
   (`TODO · day n`, S18's first line not done), and at night the TODO or no card at all (never "sleep"). No old
   mission, no pin. The TODO steps aside once the dev knows (`devNote`). In the grey zone: no card, no trail, no duty
   line. The pages chip and the Pages tab read `n / 6` until page 7 prints, then `7 / 7`.
2. **B1–B4, C1–C2, D1, E3, E4, F1–F2, G1, the phone's screens and the card's bar** (`a4865909`). On a phone the
   caption, the bed's plate and the call ring each own the middle of the top band: the card (and in touch mode the mini
   map) step aside while one is up; the ring hides the world's plates at every size. The slip stands right of the
   touch buttons, one row a patch with an ellipsis; its tags are capitals at 0.85em. The duty board is full screen on a
   phone (over the HUD and the touch buttons, safe areas kept). The close-up hides the touch buttons and its key hint on
   touch. Page 7's sheet: the locked fields step aside on a short screen. The editor: the grid at the left at the
   screen's height, the tools in two columns beside it. The ending card's group bar spans the card.
3. **F3, the Shelved keepsake's name** (`61f4c3be`): `Folder "forgotten_names_final_v3"`, script row changed to match.
4. **H1, I1–I4, the endings' screens** (`66bf2efe`): one `_cut/` bar (`ui/cutBar.ts`, `.cut-bar`) for Recycle Bin and
   Release; Release's title below its slip on a phone; the tiny game's credits 14 px (12 on a phone); the monitor's
   light at the left, clear of the skip hint; White's skip hint on a dark pill.
5. **J1–J3, the book's map** (`10e86dad`): the web fills the journal's pane; on a phone the labels are 20 px (17 for an
   unfound one) and the title's book hides its heading so the map clears Close. Label lines step in em.
6. **K1–K3, the title** (`d90c3a5f`): the scenes' row stands clear of `Test #004`; a phone's reinstalled title drops
   the tag so Endings is in view; the Shelved folder sits beside the name, not on its S.
7. **E1, night 7's talk** (`fe39d0c3`): on the board (S7.4 "Board UI, handwritten"): cork, a paper card, the dev's
   line in their blue pen, the replies and Close the board's buttons.
8. **E2, the console's "……"** (`ca39f4e0`): 1.6em and spaced, so it reads as a log, not a 6 px speck.
9. **M1–M2, D3 (the gallery)** (`734f13d5`): the run screens show the beta HUD (the dev's clock, the day's TODO card,
   days 1–7, no pin); the board's HUD is on the board's own day; the cage toast is now s10's `NAME_LEARNED`.
10. **D2, the board's underline** (`c3853924`): one unbroken pink line under the line you caused (offset, no ink skip).
11. **O1–O3, the endings' layers** (`f089c81f`): a set order, the screens (16) under the effects (17): the screens are
    put up in the picture, the effects are how it is seen (a monitor's glass, a camera, a crash, White). The toast and
    the dev's caption step down one (14, 15) to make room under the scene (18). One slip look: `.dev-slip` (the patch
    slip's receipt) for all three slips; each keeps its place and size. Release's slip and title stand inside
    `--cutscene-bar`. The gallery's special screens now stand in the run's box under a filming scene, with the scene's
    bars where `story/scenes` gives it bars.
12. **P1–P3, from the after pictures** (`f9dcdf6b`): on a phone a toast's top edge is under the clock chip and the card
    and task step aside while it is up; under the dev's caption it stands at 34%. The touch board reaches the right
    edge. Release's slip and title are a gallery screen each (`end-release`, `end-title`), and the phone rule that kept
    the title under the slip is gone.
13. **The picture script** (`73a92f41`): the first after run hung at 37 of 172 (the fixtures were edited under its dev
    server; it does not happen on a rerun). Each shot now has 25 s in all; past that it is `FAIL <file> timeout`, its tab
    is closed and the run goes on in a fresh one.
14. **J1–J2 on a phone, again** (`9816137c`, `4ddff808`, `207d82ac`, `92f49301`, after the first merge): the journal's
    book sized its web from `--map`, the Map tab's square, which on a phone is the pane less both zoom strips, so the
    web was a 70 x 40 px thumbnail. It now takes the height under the HUD row (`--map-h`) less the page bar, the head and
    a tap line. By touch the tap line names the node tapped (`Name · tap again to open`); a second tap opens its page,
    and a mouse still opens at once. On a short screen under 700 px wide (the web under about 400 px, labels under 11
    px) the labels give way to the tap line; at 844x390 they stay (about 12 px). The page's touch class is `book-touch`:
    `touch` took the touch layer's root rule. The title's book leaves the tap line its room above Close.

## Left
1. **L4, a UI-scale token.** §17.1 says "text size follows the UI scale", but the game has no UI scale setting to
   follow (Settings has sensitivity, invert, volume, quality, guide trail, music, view and instant text). Adding one is
   a new setting (save field, menu row, every slice's px sizes), not a review fix. For the owner (decision 2).
2. **L4, the Log tab's width** stays estimated in `tests/ui/journalColumn.test.ts` (Node measures no text). The after
   pictures at 568x320 in touch mode show the eighth tab in the column; measuring it means a Chrome step in a unit
   test, which the suite does not have.
3. **L2, L3, the Missions tab and the old page notes**: the story's (15a), see "Meets other lanes".
4. **D3, the board's foot lines** ("Today: Farming with …", "Night n (tonight): …"): the live board shows what
   `Game.openMissionBoard` hands it (the duty's line and the Chart House's lines). They are the story's wiring (15a),
   not the board's look; the gallery now matches the live board.
5. **K4, the title's tagline**: for the owner (decision 1).
6. **The beta clock chip on a phone** is about 6 px taller than the old one and sits over the journal page's top
   padding (the text is clear). Moving the journal down takes the column's room, which `journalColumn.test.ts` counts
   to the pixel with eight tabs; not worth it for padding.
7. **The board's heading** ("Day 5 · gates close in 3:45") counts to the gates while the HUD counts to the build. Both
   are true in the beta (§1: the gates close at the end of dusk), so it stays.
8. **Some gallery screens keep an old story objective** on the card (`hud-dusk-task`'s long line is the card's length
   test, pinned in `uiGallery.test.ts`); the card's layout is the same whatever it says.

## Tests and build
- `nice -n 19 npx vitest run --maxWorkers=3`: 7523 passed, 11 failed, all on time (9 timeouts and one 8 s plan bound at
  8.5 s) while other sessions held the machine at a load of 15–17. The nine files again, one at a time with a long
  timeout: 366 passed, 1 failed, `herd.test.ts` BR1 (its own 30 s limit, 37 s); it fails on `feat/forgotten-beta` too
  under the same load (49.7 s). No file this review touched is among them, and `src/render`, `src/core` and `src/people`
  are untouched.
- `npm run build`: green; index 491.80 kB, the largest chunk (three) 670.00 kB.
- Pictures: 174 after (1440x900, and 568x320 in touch mode), all taken; the scratchpad's `ui-review/after`.

## Decisions for the owner
1. The title's tagline (K4) is the old story's; the script has no title line. Proposed: leave it until the owner writes
   one (it is not ours to write).
2. A UI scale (L4): §17.1 asks the dev's text to follow it, but there is no such setting. Proposed: a Settings › Game
   "Text size" (100 / 115 / 130 %) as one root token every slice reads, after the beta.

## Decisions made here (no owner needed)
- Pages: `Pages n / 6` until page 7 prints, then `7 / 7` (page 7 is the seventh of seven, not a bonus page).
- The beta's Today card: a task, then the duty, then the day's TODO; at night the TODO or no card; no old missions or
  pin; no TODO once the dev knows (the board says it then).
- The duty board is full screen on a phone only; the desktop keeps the centred sheet over the world (§17.4's cork).
- On a phone in touch mode the mini map steps aside while the caption, the bed's plate or the call ring is up.
- The book's map on a phone: bigger labels, not tap-to-name (a found node already opens its page on a tap).
- The Shelved folder's name in quotes; the title's test number stays bottom right with the scenes lifted.
- The endings' order: the special screens under the effects; one slip look, the run's patch slip's.

## Meets other lanes
- **15a (story rules):** the Missions tab (L2) and the page overlay's old notes (L3) are the old story's; pages 1–2 are
  "in your pocket at the start" (§10.5) but `run.pages` starts empty, so the HUD reads `Pages 0 / 6` on day 1. The
  board's foot lines (Left 4). `GameUi.beta` reads `story.lift.door` and `story.name` for page 7, and `devNote` /
  `nextTodo` for the TODO: if 15a moves those, `Game.ts`'s one line that sets `ui.beta` follows.
- **15c (render, third person):** the `freeze` screen's overlap is theirs. The z order moved: `--z-toast` 14, `--z-dev`
  15, `--z-ending-screens` 16, `--z-endfx` 17; `reviewLayout.test.ts` checks the order has no ties, so a layer added
  between 14 and 18 needs a place of its own.
- **14 (smoke, e2e):** `scripts/ui-shots.mjs` no longer hangs on a screen that never answers (25 s a shot, then a
  fresh tab). The gallery has a new screen, `end-title`. None of the HUD's new rules needs a smoke change. A smoke that reads the Today card in a beta
  run sees `TODO · day n` (or no card at night), never a mission; the pages chip reads `n / 6`.

## Deviations
1. The patch slip's tags are uppercase at 0.85em, not small caps: the mono face has none, so Chrome drew synthesized
   ones at about 8 px (6 on a phone).
2. One script line changed (the Shelved keepsake's name, row marked "changed by review-ui"): the backticks were the
   script's markdown, shown as text in the game.
3. Night 7's talk is no longer a `dev-screen` (the terminal look): it is the board's (`night-talk-box`, `-card`,
   `duty-button`). Its words and keys are as before.
4. The gallery's day toast uses s10's `NAME_LEARNED` in place of the old cage toast, and its dusk and night are day 6's
   (were day 16's, past the beta's seven days).
5. The board's log slip in an ending lost its pink pin and its tilt (one look, the receipt's). `--z-toast` and `--z-dev`
   are one lower (14, 15): integers leave no room between the caption (16) and the scene (18) for two layers.
