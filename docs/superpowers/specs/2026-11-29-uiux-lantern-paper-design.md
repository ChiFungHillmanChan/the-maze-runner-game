# Shiftwall: the UI/UX pass in look A, "Lantern & Paper" (design)

Date: 2026-11-29. Status: draft for the owner's approval.
Builds on: the living maze (`2026-11-26-living-maze-design.md`), the merged Phase 4 story, and the graphics upgrade's settings screen (`2026-11-26-real-world-graphics/graphics-settings.jpg`, already built in this look).
Parks: `2026-11-28-missions-and-endings-design.md` (not committed). Its mission board, HUD pin with a direction, endings collection and ending card are not part of this pass.

Marks used below: **(owner)** is a decision the owner made. *(my call)* is mine and can be revisited.

## 1. Intent

The owner wants the base game finished, with very good UI/UX, before any new story work starts (owner: "the one with plan is not doing now as i want the base finish with UIUX").

Three directions were mocked up on five screens (title, play, talk, journal, phone). The mockup page is `2026-11-29-uiux-lantern-paper/mockup.html`, and look A is the "A ·" row on each screen. The owner picked **A, "Lantern & Paper"**: today's look, cleaned up and made consistent.

How closely to follow it *(my call)*:
- The five mocked screens match look A's layout and values, except where §5.3 places an element differently.
- Every other screen takes the same tokens and patterns, and the owner judges it from pictures (§6). The owner then picked the **full pass in two waves** (owner):

- **Wave 1** restyles and re-lays every screen in look A, and adds the improvements that need only UI code.
- **Wave 2** adds the few improvements that need game data, built together with the story session.

What the player should feel: one game, not twenty screens made at different times. At any moment they should know what time it is, how long until the gates close, what to do next and where it is. The base and the maze stay the stars, and the UI never costs a frame.

## 2. Goals, non-goals, anti-goals

**Goals**
- One look across every screen the player sees (§5.4 lists them all): the same colours, type, spacing, buttons, chips and paper.
- The HUD laid out in three corners on one spacing grid, with no element placed by adding up other elements' pixel sizes.
- A countdown on the clock (wave 1), counts on the journal tabs (wave 1), and the use prompt drawn as a keycap (wave 1).
- An objective card that says where to go and how far, with a marker on the compass (wave 2).
- Trust shown on the dialogue name plate (wave 2).
- Save slots that say what they hold: pages, role and when last played (wave 2).
- Desktop, iPad and phone all first-class, with touch targets of at least 44 px. Desktop is tested first (owner, standing rule).

**Non-goals**
- The mission board, endings collection, ending cards and HUD direction pin from the parked missions spec.
- New mechanics, new screens or new settings, except where §5 names them.
- Rewording the game. Every existing string stays unless §5 gives a new one.
- Sound.
- The Graphics settings tab's layout, which already follows the approved mockup. It only moves onto the tokens.

**Anti-goals** (failure even if it works)
- **Any GPU or frame cost.** No `backdrop-filter` or blur anywhere. No CSS animation running during play other than today's. No per-frame style writes beyond today's. The countdown's text changes at most once a second.
- **Looking generic.** The paper journal, the pencil map and the serif voice are this game's character, and they stay.
- **A restyle that changes behaviour.** Keys, taps, pauses, what time stands still for, and save rules all stay as they are today.
- **Breaking touch play** or the compact layout at 640 × 360.
- **Recreating Maze Runner IP.** The living maze's list stands, and `tests/ip-names.test.ts` keeps scanning.

## 3. Constraints

- **Coordination.** The story session (desktop-3a) is the only one that merges into `design/the-living-maze`. This work happens on branch `ui/lantern-paper` and is handed over as SHAs. Nothing is pushed, and nothing touches `main`.
  - **Hot shared files:** `src/ui/styles.css`, `src/ui/menus.ts`, `src/main.ts`, `src/config.ts`, `src/game/**` (including `gameUi.ts`), `src/people/**`, `src/story/**` and `src/core/save.ts`. Each change to one of these goes to the story session as a hunk first.
  - After the split (§5.2), the menus' stylesheet stays hot, because `menus.ts` is.
  - The other per-screen stylesheets become free, once the story session agrees *(my call, to confirm with them)*.
  - **Free to change:** the rest of `src/ui/**` (hud.ts, taskHud.ts, journal.ts, missionsTab.ts, peopleTab.ts, miniMap.ts, mapSketch.ts, pen.ts, dialogue.ts, cutscene.ts, chartBoard.ts, exitPanel.ts, nameEntry.ts, overlays.ts, graphicsCard.ts, graphicsMenu.ts, touchControls.ts, rotateGate.ts, runEntry.ts, fpsCounter.ts) and new files under `src/ui/`.
- **The view models are the contract.** Pure functions such as `HudState`, `TalkView`, `taskPanel()`, `boardLines()`, `peopleRows()`, `missionRows()`, `ExitPanelModel` and `cardLine()` keep their meaning. This pass changes the DOM builders and the CSS. Wave 2 adds fields; it never changes the meaning of existing ones.
- **No scrolling under pointer lock.** Journal panes shrink their text to fit (the `--fit` scales) and must keep doing so.
- **Tests.** The existing suite (about 4,400 tests) stays green. Class names that tests select on are kept, or the tests move with them in the same commit.
- **Browser testing rules:**
  - Use a throwaway Chrome profile and save slot 3 only. Never touch slots 1 and 2.
  - Use ports the graphics controller assigns.
  - Run Chrome as ARM64, never under `/usr/local/bin/timeout`.
  - Take no screenshots or timings while a GPU timing window is open or the owner is playing a game.
- **Static hosting.** Everything the game needs ships with the build, so fonts are self-hosted (§5.1).

## 4. Approaches

1. **Full pass in two waves** (chosen by the owner). Restyle in place on today's DOM builders, with tokens and a per-screen stylesheet. Wave 1 is UI-only, and wave 2 adds three data fields with the story session. Most improvement for the risk, and wave 1 runs without blocking anyone.
2. **Look only.** Swap colours, fonts and spacing on every screen with no new information. Fastest, but it leaves the countdown, the objective's where-and-how-far, trust in talk and the richer save slots behind.
3. **Rebuild the UI layer** on a component system, then style it. Cleanest in the long run, but slowest. It adds runtime cost on weak machines and collides with the story session's work in progress on the same screens. Rejected.

## 5. The design

### 5.1 Tokens and type

All colours, fonts, sizes, spaces, radii, shadows and layers become CSS custom properties on `:root`. Today `styles.css` holds about 129 colour literals and no colour tokens.

How the swap is staged *(my call)*:
- L0 only defines the tokens.
- Each lane swaps its own screens' literals for these tokens as part of its restyle, so each colour change belongs to the lane that owns that screen.
- Literals that have no matching token (state colours such as air blue or the story meter's lilac) become tokens named for their role, at today's values.

Values are taken from the mockup and today's palette *(my call)*. Some are deliberately a little different from today: the HUD chip `rgba(10,8,6,.5)` becomes `.66` with a warmer base, and the HUD text `#f2ead6` becomes `#f1e7cf`.

| Token | Value | Used for |
|---|---|---|
| `--c-text` | `#f1e7cf` | HUD, dialogue, menu text |
| `--c-muted` | `#b9ad92` | labels, hints |
| `--c-faint` | `#8f8570` | footers |
| `--c-panel` | `#211d18` | menu boxes |
| `--c-panel-2` | `#2b251e` | wells, tabs, segmented controls |
| `--c-line` | `#4a4136` | panel borders and hairlines |
| `--c-button` / `--c-button-hover` | `#3e3830` / `#544c40` | buttons |
| `--c-accent` | `#d4ab5a` | focus rings, the objective edge, the selected reply, the compass caret |
| `--c-accent-bg` / `--c-accent-text` | `#73603a` / `#fff3d0` | primary buttons |
| `--c-danger` | `#b8492f` | armed or confirm buttons and wrong codes |
| `--c-warn` | `#f0a46a` | the countdown at dusk, stamina low |
| `--c-chip` | `rgba(18,15,12,.66)` | HUD chips |
| `--c-scrim` | `rgba(6,5,4,.62)` | menu backdrops (`.88` for covers) |
| `--c-paper` / `--c-paper-2` / `--c-paper-3` | `#eadfc3` / `#e6d6b2` / `#ddd0ac` | journal, page sheet, board |
| `--c-ink` / `--c-pencil` / `--c-pen` | `#2a1d12` / `#a33a2c` / `#2a4d9c` | ink, red pencil, the player's blue ink |
| phase colours | day `#e8c860`, dusk `#d8703a`, night `#3a4a82`, dawn `#c88aa0` | the clock dial (today's values, kept) |

- **Type:** `--font-serif: 'EB Garamond', Georgia, serif` for headings, the day, the journal, dialogue lines, captions and the logo. `--font-ui: 'Figtree', system-ui, sans-serif` for buttons, labels, prompts, replies and hints. `--font-mono: ui-monospace, Menlo, monospace` for the seed, values and key chips.
- **Type scale (px):** 12, 13, 15, 17, 19, 22, 30, 40, and the logo clamp(44, 9vw, 92).
- **Fonts are self-hosted:** woff2, Latin subset, `font-display: swap`, with the fallbacks above. The budget for all font files together is **250 KB at most** *(my call)*. Both families are under the SIL Open Font Licence, so they go in `CREDITS.md`.
- **Spacing scale (px):** 4, 8, 12, 16, 24, 32. **Radius:** 4 for buttons and chips, 6 for panels, 50% for dials and touch buttons.
- **Layers:** today's z-index values become named tokens, in the same order. Today's order is:

  | z | Layer |
  |---|---|
  | 4 | touch |
  | 5 | journal and board |
  | 6 | HUD |
  | 10 | dialogue, page and exit |
  | 15 | toast |
  | 18 / 19 | cutscene |
  | 20 | fade |
  | 40 | debug |
  | 45 | fps |
  | 50 | menus |
  | 55 | title |
  | 58 | card |
  | 60 | settings |
  | 90 | entering |
  | 95 | graphics lost |
  | 100 | rotate |
- `index.html`'s `theme-color` changes from navy `#0a1428` to the title's dark, `#0d0c0a`.

### 5.2 The stylesheet, split by screen

`src/ui/styles.css` (3,485 lines) is split into one file per screen group under `src/ui/styles/`, imported in today's order so the cascade doesn't change. The groups are:

- `tokens`
- `base`
- `hud`
- `task`
- `journal` (map, pen and tabs)
- `dialogue`
- `overlays` (page and fade)
- `board`
- `exit`
- `menus` (title, pause, settings, card, covers, end and name entry)
- `graphics`
- `touch` (touch controls and the rotate gate)
- `cutscene`
- `compact` (the ≤500 px-tall rules)

Today's file is not grouped by screen. HUD rules sit in three places, journal rules in two, cutscene rules in two, and the ≤500 px rules in four blocks. The split therefore runs in two steps *(my call)*:

1. **L0, a pure move by contiguous slices.** Each file is one run of today's lines, named for what that run mostly holds. A screen may span several files, plus a mixed tail for now. A test checks that the joined files equal today's file byte for byte, so the cascade is unchanged by construction. L0 also adds the tokens file, which nothing uses yet. It needs the story session's OK and a moment when nobody holds a styles.css hunk.
2. **In each lane, the screen's stray rules move into that screen's file** as part of its restyle. This is checked by the lane's pictures, which change on purpose anyway. Moving them can reorder the cascade, so a lane must check its screen's compact and touch states too.

### 5.3 Layout: corners, not pixel sums

The HUD is laid out in five groups, each a flex column (or row) with `gap` from the spacing scale:

| Group | Holds |
|---|---|
| **Top-left stack** | clock chip, objective card, duty/run line, task panel |
| **Top centre** | compass |
| **Top-right stack** | pages chip, then the mini map |
| **Prompt group** | anchored where today's prompt sits, 22% up the screen: the story meter above the prompt. It never moves when the bottom group changes. |
| **Bottom group** | air timer, stamina, crouch, items |

This removes today's hand-summed offsets inside the HUD: the duty line at `10+48+6`, the task panel at `…+26+6`, and the objective dropping 100 px while a task shows. When an element hides, its stack closes up on its own.

Elements in other layers keep their layer *(my call)*:
- The fps counter stays at z 45, outside the HUD.
- The touch Journal and Pause buttons stay in the touch layer, at z 4.

They are placed from shared size tokens (`--hud-top`, `--chip-h`, `--mini-size`, `--gap`, `--touch-use`, `--touch-small`) instead of typed numbers like `52+132+8` and `20+84+16+60+12`. This keeps §5.1's layer order and needs no CSS anchor positioning, which older iPad Safari lacks.

Safe-area insets keep working through `--safe-*`.

### 5.4 Screen by screen

Each screen keeps the content and behaviour it has today, and takes look A. What changes beyond the look:

**Wave 1 (UI code only)**

- **Title:**
  - The most recently saved resumable slot is listed first visually as the "recent" row, with an accent border, and its Continue is the primary button.
  - The seed field moves under a "New game options" disclosure, closed by default. Enter in it still starts a New Game in the first empty slot.
  - The controls line stays, at 12 px.
  - "Recent" needs a saved-at time; until wave 2 adds it, wave 1 marks the slot with the highest day *(my call)*.
- **Pause, Settings, Graphics card, covers, End screen, Name entry:** look A. No content changes. The Graphics tab only moves to tokens.
- **HUD:**
  - **Clock:** the day dial (today's arcs and hand) plus "Day N" in the serif. Under it is a countdown line, worked out from `HudState.phase` and `phaseProgress` with the phase lengths in `config.ts`:

    | Phase | Countdown line |
    |---|---|
    | Day | "Dusk in 3:10" |
    | Dusk, before the gates start to close | "Gates close in 0:42" (in `--c-warn`) |
    | Dusk, the last `GATE_CLOSE` seconds | "Gates closing" |
    | Night | "Dawn in 1:40" |
    | Dawn | "Gates opening" |

    The text updates when the shown second changes.

    **The final run** holds the night at `FINAL.holdAt` and never reaches dawn, so there the countdown line hides *(my call)*. That needs one new field, `HudState.clockHeld`, set in `gameUi.ts`. It is the only wave-1 change outside `src/ui/`: a one-line hunk sent to the story session.
  - **Objective card:** today's story objective text, in a chip with an accent left edge and a small "Now" label. Wave 2 adds the where-and-how-far line.
  - **Prompt:** the key as a keycap (E on a light key), then the verb. On touch there is no keycap, as today.
  - **Compass, pages, mini map, stamina, air, crouch, items, toast, crosshair:** look A, placed by the stacks above.
- **Task HUD:** look A. It sits in the top-left stack under the objective, so the objective no longer jumps.
- **Dialogue:**
  - Look A, with a name plate showing the name and job. The job is `dutyLabel` from the cast, which the UI can read today; if it can't be reached without touching people code, it waits for wave 2.
  - Replies are numbered, and the focused or hovered one gets an accent edge.
  - "Esc Walk away" (touch: ×) is always shown.
- **Cutscene:** subtitles and title cards in the serif. Speaker names are in `--c-accent`.
- **Journal:**
  - Paper look A. Tabs are in the italic serif with the red-pencil underline.
  - **Tab counts:** Pages `3/6`, People (met), Missions (open). They come from data the journal already reads.
  - People cards get an initial disc. Pages, Code, Schedule and Missions keep their content.
  - The pen toolbar and zoom buttons move to tokens.
- **Page sheet, Chart House board, Exit panel:** look A, with no content change.
- **Touch:**
  - Use is 86 px (today 84) and named by its verb. Crouch and Lantern are 58 px. Journal and Pause are 44 px, top right.
  - The stick zone stays as it is.
  - Compact rules are kept, and checked at 640 × 360, 844 × 390 and 1180 × 820 (iPad).
  - **Target sizes** *(my call)*:
    - In touch mode at full size (iPad, large phones), every touch target is at least 44 px.
    - In the compact layout (≤500 px tall), the five touch controls stay at 44 px or more.
    - Elsewhere in compact, targets that can't fit 44 px keep today's sizes, never below 32 px: the journal's side column, zoom buttons, the journal close and the title's slot buttons. The compact journal is not re-laid out.
- **Rotate gate, fps counter, debug:** tokens only.

**Wave 2 (game data, with the story session)**

1. **Where and how far.** `StoryHud` gains an optional `target: { x, z, label }` that the active beat may fill in.
   - The HUD shows "↗ label · 140 m" under the objective, using the bearing from the player's yaw, rounded to 10 m.
   - The compass draws a marker at that bearing.
   - Beats with no target show no line.
   - The story session owns which beats set a target and what the labels say.
2. **Trust on the name plate.** The plate shows exactly what that person's People-tab card shows, using the same helper so the two can never disagree:
   - the 5-segment bar, which is raw trust ÷ 20;
   - the `TrustLevel` word from `TRUST_WORDS` (Wary / Knows you / Trusts you / Close).

   `TalkView` gains the raw trust value. Owner of the field: the story session (`src/people/talk`).
3. **Richer save slots.** `SlotSummary` gains `pages`, `role` (today's duty label, or "Runner") and `savedAt` (ms).
   - The title shows "Day 14, evening · Runner · Pages 3 / 6 · played today".
   - A save without the new fields shows what it has. Old saves still load, read leniently as today.
   - Owner of the format: the story session.

### 5.5 Readability and access

- HUD text sits on `--c-chip` with today's text shadow. It must read at 4.5 : 1 or better over the brightest base-afternoon frame and the darkest maze night.
- Menus keep visible focus rings in `--c-accent`.
- `prefers-reduced-motion` turns off the pause fade, the card fade and the rotate animation.

## 6. Verification

- **Gate:** the full vitest gate stays green, and typecheck and build stay clean. The index bundle grows by under 5 KB, not counting fonts. Fonts stay inside the 250 KB budget.
- **New pure functions get unit tests:**
  - the countdown text for each phase, including its boundaries;
  - the tab counts;
  - the recent slot;
  - wave 2's distance and bearing text.
- **Pictures:** before and after for every screen in §5.4 at desktop 1440 × 900, iPad 1180 × 820 (touch) and phone 844 × 390 (touch), taken in as few picture windows as possible.
  - **Who approves them (owner):** the owner OKs the first batch's pictures (the HUD lane, L2), which sets the bar.
  - Later batches merge after code review. Their pictures go to the owner as they land, and the owner can still ask for changes.
  - Desktop pictures must exist before a merge. iPad and phone rows are owed and never block a merge (owner's standing rule).
- **Timing:** one A/B of play-frame time on Low, in base and maze, inside a quiet window the graphics controller opens. There must be no regression beyond the window's noise band.
- **Leak scan** of every patch before a SHA is handed over: no local paths, usernames or keys.

## 7. Order and lanes

1. **L0 tokens + split.** The pure move first, then the literal colours swapped for tokens (pictures must match today's). Needs the story session's OK on `styles.css`.
2. **After L0, five lanes in parallel**, each with its own files:
   - **L1** menus: `menus.ts` is hot, so its hunks go to the story session.
   - **L2** HUD, task, prompt, mini map and touch.
   - **L3** journal, pen, page sheet and board.
   - **L4** dialogue, cutscene, name entry and exit panel.
   - **L5** fonts, `index.html`'s theme-color and `CREDITS.md`.
3. One review per batch of lanes that don't overlap. Only Critical and Important findings block a merge; minors go to a tidy lane at the end.
4. **Wave 2** starts after wave 1 merges, as three small pieces with the story session.

## 8. Left to the builder

- Exact token names beyond those listed.
- Font subsetting and how the files are loaded.
- File names under `src/ui/styles/`.
- Pixel values within the scales.
- Test helpers.
- How the recent slot is shown before wave 2.
- Which hunks go to the story session as one batch.
