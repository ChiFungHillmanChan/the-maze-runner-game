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

### N. Checked and fine
The HUD clock (§17.2: ticks, the pink 03:00 tick, `building…`, `release`), the dev's caption on desktop, the Log tab,
the board's Today/Patch notes/Roster/Message on desktop, the roster's cut confirm, the night-6 question (two-step pick,
pencil reasons), the terminal and console on desktop, the tool HUD (`shots 20`, raise/lower), the climb HUD, the keypad,
the book's ending pages, names page, games page and secret page, the four extra card groups, the title's v1.0 sticker,
grass and empty variants, Not Responding's dialog, Too Soon's uninstall window, Shelved's folder, Strike's error,
OUT OF BOUNDS. Every wave 2–4 HUD element is in the filming hide rule (the cut plate, plates, ring, tool HUD and slip).
No banned word on any live screen.

## Fixes
(Filled in as each lands, worst first.)

## Left
(Filled in at the end, each with why.)

## Decisions for the owner
1. The title's tagline (K4) is the old story's; the script has no title line. Proposed: leave it until the owner writes
   one (it is not ours to write).

## Meets other lanes
- **15a (story rules):** the Missions tab (L2) and the page overlay's old notes (L3) are the old story's; pages 1–2 are
  "in your pocket at the start" (§10.5) but `run.pages` starts empty, so the HUD reads `Pages 0 / 6` on day 1.
- **14 (smoke, e2e):** none of the HUD's new rules needs a smoke change.

## Deviations
(Filled in as they happen.)
