# UI/UX pass in look A, wave 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle and re-lay every screen of Shiftwall in look A, "Lantern & Paper", and add the UI-only improvements: the clock countdown, the keycap prompt, the HUD in corner stacks, journal tab counts, the dialogue name plate's job, and the title's recent slot and seed disclosure.

**Architecture:**
- The DOM builders in `src/ui/**` stay, and so do their view models.
- The stylesheet becomes one entry file that `@import`s per-screen files, plus a tokens file.
- Each screen's lane swaps its colour literals for tokens and restyles that screen.
- A dev-only UI gallery page draws every screen from fixture data over a still picture, with no WebGL. A small script photographs it, giving before and after pictures without playing the game.

**Tech Stack:** TypeScript 7, Vite 8, vitest 5 (jsdom where tests already use it), plain CSS with custom properties, and Node-only scripts driving headless Chrome over the DevTools protocol.

**Spec:** `docs/superpowers/specs/2026-11-29-uiux-lantern-paper-design.md`, with the mockup in `docs/superpowers/specs/2026-11-29-uiux-lantern-paper/mockup.html`. Read both before starting a task.

## Global Constraints

**Coordination**
- Work on branch `ui/lantern-paper` (worktree `.worktrees/ui`).
- Never push, never merge into `design/the-living-maze`, and never touch `main`. The story session (desktop-3a) merges SHAs it is sent.
- **Hot files** (send the diff to desktop-3a and commit only after its OK, each alone and byte-for-byte as sent):
  - `src/ui/menus.ts`, `src/main.ts`, `src/config.ts`, `src/game/**`, `src/people/**`, `src/story/**`, `src/core/save.ts` and `index.html`;
  - `src/ui/styles.css` until Task 2 lands;
  - after Task 2, `src/ui/styles/menus*.css`;
  - tests under `tests/game/**`.
- **Free files:** the rest of `src/ui/**`, new files under `src/ui/` and `src/dev/`, `tests/ui/**`, and `scripts/ui-shots.mjs`.
- **Graphics files:** `src/ui/graphicsMenu.ts`, `graphicsCard.ts` and `graphicsFlow.ts` are the graphics controller's. Tokens only, and tell it first.

**Never cost a frame**
- No `backdrop-filter` or `filter: blur` anywhere.
- No new CSS animation in play.
- The HUD writes the DOM only when a shown value changes, and the countdown's text at most once a second.

**Copy**
- Every existing string stays unless a task gives new copy. New strings, exactly:
  - "Dusk in M:SS", "Gates close in M:SS", "Gates closing", "Dawn in M:SS", "Gates opening";
  - "Now" (the objective label);
  - "New game options" (the title's seed disclosure).
- No Maze Runner names or terms. `tests/ip-names.test.ts` stays green.

**Look A values**
- Colours, type, space, radius and layers come from the spec's §5.1 tables. Tokens are named there: `--c-text`, `--c-muted`, `--c-faint`, `--c-panel`, `--c-panel-2`, `--c-line`, `--c-button`, `--c-button-hover`, `--c-accent`, `--c-accent-bg`, `--c-accent-text`, `--c-danger`, `--c-warn`, `--c-chip`, `--c-scrim`, `--c-paper`, `--c-paper-2`, `--c-paper-3`, `--c-ink`, `--c-pencil`, `--c-pen`, `--c-day`, `--c-dusk`, `--c-night`, `--c-dawn`, `--font-serif`, `--font-ui` and `--font-mono`.
- **Space:** `--s-1`..`--s-6` = 4, 8, 12, 16, 24, 32 px.
- **Radius:** `--r-1` 4 px, `--r-2` 6 px.
- **Layers:** `--z-touch` 4, `--z-journal` 5, `--z-hud` 6, `--z-panel` 10, `--z-toast` 15, `--z-cutscene` 18, `--z-handback` 19, `--z-fade` 20, `--z-debug` 40, `--z-fps` 45, `--z-menu` 50, `--z-title` 55, `--z-card` 58, `--z-settings` 60, `--z-entering` 90, `--z-lost` 95, `--z-rotate` 100.

**Fonts**
- EB Garamond and Figtree, self-hosted woff2, Latin subset, `font-display: swap`.
- At most 250 KB for all font files together.
- Fallbacks: `Georgia, 'Times New Roman', serif` and `system-ui, sans-serif`.

**Touch**
- In touch mode at full size, every target is at least 44 px.
- In compact (≤500 px tall), the five touch controls stay at 44 px or more, and other targets keep today's size and are never under 32 px.
- Use is 86 px, Crouch and Lantern 58 px, Journal and Pause 44 px.

**Slice files**
- A lane that gathers its screen's rules may rename a slice file, or delete one that becomes empty.
- In the same commit, it updates the list in `the entry imports tokens then the slices, in order` (Task 2's test).
- The cascade order between screens stays as in Task 2's table.

**Testing**
- **Gate after every task:** `npm run typecheck && npx vitest run --maxWorkers=3 && npm run build`, all green.
- **Browser rules:**
  - Use a throwaway Chrome profile and save slot 3 only, and never read or write slots 1–2.
  - Use ports the graphics controller gives (default ask: 5330–5339).
  - Run Chrome as ARM64, never under `/usr/local/bin/timeout`.
  - Run no Chrome at all while a GPU timing window is open or the owner is playing a game (`pgrep -il hearthstone`).
- **Commits:** no local paths, usernames or scratchpad paths. Before handing over any SHA, run:

  ```
  git log -p --format='%h %s%n%b' <base>..HEAD | grep -i -E "/Users/|/private/tmp|~/|scratchpad"
  ```

  It must print nothing.

## Review Focus

1. **A short window (640 × 360, compact):**
   - **Inputs:** a task running, a long objective and the duty line, all in the top-left stack.
   - **Expected:** the stack must not run under the prompt group or off the bottom.
   - **Pinned by:** `hud stack fits at 640x360 with a task running` (Task 5), which checks the compact max-heights and widths in the CSS text.
2. **Touch mode's top-right corner:**
   - **Inputs:** the pages chip and mini map (HUD stack), with the Journal and Pause buttons (touch layer).
   - **Expected:** they never overlap.
   - **Pinned by:** `touch top-right: mini map starts below Journal and Pause` (Task 9), from the size tokens.
3. **The fonts arrive after the journal has fitted its text:**
   - **Input:** a slow or offline font load.
   - **Expected:** a pane fitted in Georgia must refit when EB Garamond lands, or the text overflows the page under pointer lock, where nothing scrolls.
   - **Pinned by:** `journal refits once fonts finish loading` (Task 6).
4. **`hidden` beaten by a new `display` rule:**
   - **Input:** a wrapper or chip given `display: flex` in look A.
   - **Expected:** it must still disappear when the code sets `hidden`.
   - **Pinned by:** `a global [hidden] rule wins` (Task 3), plus each lane's DOM test asserting hidden children.
5. **Long text:**
   - **Inputs:** a 16-letter name on the name plate, the longest objective line (`story/beats/rescue.ts`), a toast of joined lines, and "Slot 3 · Can't be read".
   - **Expected:** each wraps or ellipsises inside its box and never widens the screen.
   - **Pinned by:** `long strings stay inside their boxes` in Tasks 5, 7 and 8, as width and overflow rules checked in the CSS text, plus gallery fixtures that carry the long strings.

## Before you start (controller, no code)

- [ ] Confirm with desktop-3a:
  - (a) a quiet point for Task 2 (no pending `styles.css` hunk anywhere);
  - (b) that after Task 2 the non-menu files under `src/ui/styles/` are free;
  - (c) that it will wire `HudState.clockHeld` (Task 4's hunk).
- [ ] Ask the graphics controller for ports and the picture windows: one before Task 2 for the "before" set, then one per batch.
- [ ] Record both answers in the ledger.

Task 1 may start at once; it touches only free files.

---

### Task 1: The UI gallery and the UI shots script

**Files:**
- Create: `uigallery.html` (repo root, dev only, like `baselook.html`; not a build input)
- Create: `src/dev/uiGallery.ts`
- Create: `src/dev/uiGalleryFixtures.ts`
- Create: `scripts/ui-shots.mjs`
- Test: `tests/ui/uiGallery.test.ts`

**Interfaces:**
- Produces:
  - `GALLERY_SCREENS: readonly GalleryScreen[]` in `uiGalleryFixtures.ts`, where `interface GalleryScreen { id: string; touchToo: boolean; mount(root: HTMLElement, doc: Document): void }`.
  - The page `uigallery.html?screen=<id>&touch=0|1`, which logs `UISHOT ready <id>` once the screen is mounted, `document.fonts.ready` has resolved and two frames have passed.
  - `node scripts/ui-shots.mjs --out <dir> --port <p> [--only <ids>] [--sizes 1440x900,1180x820t,844x390t]` writes `<dir>/<id>-<w>x<h>[-touch].png`. A `t` suffix on a size means touch=1.

**Screen ids**, each mounted with the real UI class and fixture data. Backgrounds are an `<img>` of `docs/superpowers/specs/2026-11-26-real-world-graphics/c-dusk.jpg` (base), `maze-afternoon.jpg` (maze by day) or `maze-night-lantern.jpg` (night).

| Group | Screen ids |
|---|---|
| Title and menus | `title`, `title-armed`, `pause`, `pause-confirm`, `settings-game`, `settings-controls`, `settings-graphics`, `card`, `entering`, `lost`, `name`, `end-won` |
| HUD | `hud-day`, `hud-dusk-task`, `hud-night-hide` |
| Talk and scenes | `dialogue`, `cutscene` |
| Journal | `journal-map`, `journal-schedule`, `journal-pages`, `journal-code`, `journal-people`, `journal-missions`, `pen` |
| Panels | `page`, `board`, `exit`, `fade-caught`, `rotate` |
| Touch | `touch-play` (touch only) |

The fixtures carry Review Focus 5's long strings: the rescue objective, a 16-letter name, a three-toast join and an unreadable slot.

- [ ] **Step 1: Write the failing test** `tests/ui/uiGallery.test.ts`:
  - `every gallery screen id is unique and mounts without throwing` (jsdom: each `mount` into a fresh root; `root.children.length > 0`);
  - `the gallery touches no save slot` (spy on `localStorage.setItem`/`getItem` across all mounts: no key matching `/slot[12]/`).
- [ ] **Step 2: Run** `npx vitest run tests/ui/uiGallery.test.ts`. Expected: FAIL, the module is not found.
- [ ] **Step 3: Implement the fixtures and the page.**
  - For the journal's world, use the game's own world generator for seed `20261129` (find where `Game` builds `r.world`).
  - People rows come from `peopleRows`, and missions from `missionRows` over a fixture story state.
  - The page sets `html.touch-input` and the `.touch-mode` classes when `touch=1`, as `main.ts` does.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Write `scripts/ui-shots.mjs`.**
  - Copy only the DevTools-protocol plumbing from `scripts/shots.mjs`: the Chrome launch with a fresh temporary profile (removed after), the port check, and the `UISHOT` line wait.
  - Refuse port 5391.
  - Use a 20 s timeout per screen, with no shell `timeout`.
  - Exit 0 when every screen is shot, and 1 otherwise.
- [ ] **Step 6: Shoot the "before" set** in the window the controller opens: `node scripts/ui-shots.mjs --out <scratch>/before --port <p>`. Expected: one PNG per screen and size, and exit 0. Don't commit the PNGs. Send the contact sheet to the owner.
- [ ] **Step 7: Gate, then commit:** `git add uigallery.html src/dev/uiGallery.ts src/dev/uiGalleryFixtures.ts scripts/ui-shots.mjs tests/ui/uiGallery.test.ts` and `git commit -m "feat(dev): a UI gallery that draws every screen from fixtures, and a script that photographs it"`.

### Task 2: L0, the stylesheet split by contiguous slices

Needs desktop-3a's OK and its quiet point (see "Before you start").

**Files:**
- Create: `src/ui/styles/tokens.css` and 13 slice files (below)
- Modify: `src/ui/styles.css`, which becomes only a header comment and `@import` lines
- Modify: `tests/ui/css.ts` (`STYLES` becomes the joined sheet)
- Modify: `tests/ui/boardLayout.test.ts:10` and `tests/ui/dialogueLayout.test.ts:8`, which use `STYLES`
- Modify (hot, hunk to desktop-3a): `tests/game/cutscene.test.ts:306`, which uses `STYLES` from `../ui/css`
- Test: `tests/ui/styleSplit.test.ts`

**Slices** (lines of today's `styles.css` at `4cc0b37`, inclusive, in this order):

| File | Lines | Holds |
|---|---|---|
| `01-base.css` | 1–108 | safe areas, html/body, touch-input, game surface, `.game-ui` |
| `02-hud.css` | 109–473 | HUD chips, mini map, meters, duty, task panel, prompt, toast |
| `03-journal.css` | 474–863 | journal, tabs, map, toolbar, zoom, pages, schedule, people |
| `04-dialogue.css` | 864–1000 | dialogue |
| `05-panels.css` | 1001–1290 | page sheet, board, exit panel, fade |
| `06-menus.css` | 1291–1793 | menus, title, slots, card, covers, fps counter, pause, settings |
| `07-graphics.css` | 1794–2139 | Settings → Graphics |
| `08-menus-touch.css` | 2140–2196 | touch-size settings targets, end screen |
| `09-touch.css` | 2197–2438 | touch controls, rotate gate |
| `10-compact.css` | 2439–3013 | short-screen board block, compact block |
| `11-cutscene.css` | 3014–3179 | cutscene, reduced motion |
| `12-story.css` | 3180–3316 | story HUD lines, missions, overheard |
| `13-name-end.css` | 3317–3434 | name entry, roll call |
| `14-scene-touch.css` | 3435–3485 | touch while filming, crosshair in scene, handback |

`06-menus.css` and `08-menus-touch.css` are hot from here on.

- [ ] **Step 1: Write the failing tests** in `tests/ui/styleSplit.test.ts`:
  - `the entry imports tokens then the 14 slices, in order`: parse `@import` lines in `src/ui/styles.css` and expect exactly `['./styles/tokens.css', './styles/01-base.css', …, './styles/14-scene-touch.css']`.
  - `every slice balances its braces on its own`: `cssDepth(file)` gives `{unclosed: 0, stray: 0}` for each file.
  - `tokens.css defines every Global Constraints token, on :root only`: each name listed in Global Constraints appears as `--name:` inside a single `:root {}`.
- [ ] **Step 2: Run** `npx vitest run tests/ui/styleSplit.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cut the slices** with `sed -n 'A,Bp'` from the file at `4cc0b37` into the files above. Write `tokens.css` with §5.1's values. Replace `styles.css` with the header and imports. Point `tests/ui/css.ts`'s `STYLES` at a reader that inlines each `@import` in order.
- [ ] **Step 4: Check the move is byte-exact.**

  ```
  cat src/ui/styles/[01]*.css | cmp - <(git show 4cc0b37:src/ui/styles.css)
  ```

  Expected: no output, exit 0.

  If a slice fails the balance test, its boundary fell inside a block. Move the boundary to the nearest top-level comment line, then say so in the commit message.
- [ ] **Step 5: Run the gate.** Expected: all green, including the moved layout tests.
- [ ] **Step 6: Check the build.** `npm run build`, then confirm the emitted CSS contains `.hud-chip`, `.journal-book` and `.cutscene-skip`. Its size must be within 2 KB of the pre-split build's plus tokens.
- [ ] **Step 7: Hand over.**
  1. Send the `tests/game/cutscene.test.ts` one-line hunk to desktop-3a.
  2. After its OK, commit everything: `git commit -m "refactor(ui): the stylesheet split into contiguous slices behind one entry, byte-equal; a tokens file nothing uses yet"`.
  3. Send the SHA for merge.

### Task 3: Fonts, a global `[hidden]`, and the theme colour

**Files:**
- Create: `public/fonts/eb-garamond-latin.woff2`, `public/fonts/eb-garamond-italic-latin.woff2`, `public/fonts/figtree-latin.woff2`
- Create: `src/ui/styles/fonts.css` (imported right after `tokens.css`)
- Modify: `src/ui/styles/01-base.css`, to add `[hidden] { display: none !important; }`
- Modify: `CREDITS.md` (both fonts, SIL OFL 1.1)
- Modify (hot, hunk): `index.html` `theme-color` → `#0d0c0a`
- Test: `tests/ui/fonts.test.ts`, `tests/ui/styleSplit.test.ts`

- [ ] **Step 1: Write the failing tests:**
  - `font files exist and total at most 250 KB`;
  - `every @font-face url points at a file in public/fonts and uses font-display: swap`;
  - `a global [hidden] rule wins`: a top-level `[hidden]` rule with `display: none !important`, via `ruleHeads` and `enclosingBlock`.
  - Update the import-order test to expect `fonts.css` second.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Fetch the fonts.**
  - Get the variable woff2 files for the Latin subset from the Google Fonts css2 API (EB Garamond wght 400–700, roman and italic; Figtree wght 400–700).
  - Commit them under `public/fonts/` and write `fonts.css`.
  - If the files come to more than 250 KB, drop the italic's upper weights first.
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 5: Commit**, after desktop-3a OKs the `index.html` hunk. Commit that hunk alone first. `git commit -m "feat(ui): look A's fonts, self-hosted under 250 KB; hidden always hides; the page's theme colour matches the title"`.

### Task 4: The clock's countdown

**Files:**
- Create: `src/ui/clockText.ts`
- Modify: `src/ui/hud.ts` (`HudState` gains `clockHeld?: boolean`, documented "true while the story holds the night; absent means false")
- Test: `tests/ui/clockText.test.ts`

**Interfaces:**
- Consumes: `PHASE_LENGTH` (as `hud.ts` imports it) and `CONFIG.GATE_CLOSE` (15).
- Produces: `countdownText(phase: Phase, phaseProgress: number, clockHeld?: boolean): { text: string; warn: boolean } | null`.

- [ ] **Step 1: Write the failing test** `tests/ui/clockText.test.ts`, with exact values:

  | Input | Expected |
  |---|---|
  | `('day', 0)` | `{ text: 'Dusk in 10:00', warn: false }` |
  | `('day', 410/600)` | `'Dusk in 3:10'` |
  | `('day', 599.5/600)` | `'Dusk in 0:01'` (seconds round up) |
  | `('dusk', 0)` | `{ text: 'Gates close in 0:45', warn: true }` |
  | `('dusk', 18/60)` | `'Gates close in 0:27'` |
  | `('dusk', 45/60)` | `{ text: 'Gates closing', warn: true }` |
  | `('night', 0)` | `'Dawn in 2:30'` |
  | `('night', 148/150)` | `'Dawn in 0:02'` |
  | `('night', 148/150, true)` | `null` |
  | `('dawn', 0.5)` | `{ text: 'Gates opening', warn: false }` |
  | `('dusk', 1.2)` (a progress over 1) | `'Gates closing'` |

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement `countdownText`.** Remaining seconds = `(1 − clamp(p)) × PHASE_LENGTH[phase]`. At dusk, subtract `GATE_CLOSE` before formatting. Format as `M:SS`, using `Math.ceil` on the seconds.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Request the wiring.** Send desktop-3a the request to set `clockHeld: rules.holdNight` (it picks where: `Game.ts` and `gameUi.ts` `updateHud`). Until it lands, the final run reads "Dawn in 0:02", which is acceptable.
- [ ] **Step 6: Gate, then commit:** `git commit -m "feat(ui): the clock's countdown text, by phase, hidden while the story holds the night"`.

### Task 5: The HUD in corner stacks, in look A (first batch: the owner approves its pictures)

**Files:**
- Modify: `src/ui/hud.ts`, `src/ui/taskHud.ts`, `src/ui/miniMap.ts`
- Modify: `src/ui/styles/02-hud.css`, `12-story.css`, `10-compact.css` (HUD rules only) and `14-scene-touch.css` (crosshair only). Gather every HUD rule into `02-hud.css`, renamed `hud.css`, and fix the import list.
- Test: `tests/ui/hud.test.ts`, `tests/ui/taskHud.test.ts`, `tests/ui/hudLayout.test.ts` (new)

**Interfaces:**
- Consumes: `countdownText` (Task 4).
- Produces:
  - `Hud` builds four containers directly under its root, created in its constructor in this order: `.hud-stack-tl`, `.hud-stack-tr`, `.hud-prompt-group` and `.hud-bottom`. The compass stays a direct child.
  - `MiniMap`'s constructor mounts into `parent.querySelector(':scope > .hud-stack-tr') ?? parent`, and `TaskHud`'s into `.hud-stack-tl` the same way. `gameUi.ts` builds `Hud` before both, so `gameUi.ts` stays unchanged.
  - `promptParts(prompt: string): { key: string | null; verb: string }` (splits today's `'E  '` prefix).

**Placement and look:**

| Element | Placement | Look |
|---|---|---|
| Clock chip | in `.hud-stack-tl` | dial (today's arcs), `.hud-day-text`, and a new `.hud-countdown`; `.warn` while `warn` is set |
| Objective | under the clock in `.hud-stack-tl` | a `.hud-objective` card: `.hud-objective-label` "Now", then the text |
| Duty line, task panel | next in `.hud-stack-tl` | chips |
| Pages chip, then mini map | in `.hud-stack-tr` | |
| Story meter, then prompt | in `.hud-prompt-group`, anchored 22% up the screen | `.prompt` holds `.prompt-key` (keycap) and `.prompt-verb`; no keycap when `promptParts` gives `key: null` |
| Air timer, stamina, crouch, items | in `.hud-bottom` | |

Look A values come from the spec's §5.1 and the mockup's "A · Playing" frame.

- [ ] **Step 1: Write the failing tests:**
  - `hud.test.ts`:
    - `the HUD's corner stacks hold their parts in order` (the children's class lists of each stack);
    - `the countdown writes only when its text changes` (two `update` calls 0.2 s apart in one second: one write to `.hud-countdown`);
    - `the countdown hides while clockHeld`;
    - `a prompt splits into keycap and verb` (`promptParts('E  Talk to Mara')` → `{key:'E', verb:'Talk to Mara'}`, and `promptParts('Talk to Mara')` → `{key:null, verb:'Talk to Mara'}`);
    - `a hidden objective hides its card`.
  - `taskHud.test.ts`: `the task panel mounts in the top-left stack when the HUD exists`.
  - `hudLayout.test.ts`, on the CSS text:
    - `no HUD rule places an element by summed pixel offsets` (no `top:` or `bottom:` with a `calc` of three or more px terms in `hud.css`);
    - `hud stack fits at 640x360 with a task running` (`.hud-stack-tl` has a compact `max-width` ≤ 260 px and `max-height` ≤ `calc(77vh - …)`, i.e. its bottom stays above the prompt group's 22% line);
    - `long strings stay inside their boxes` (`.hud-objective`, `.toast` and `.hud-items` have a `max-width` and wrap, or `text-overflow: ellipsis`);
    - `no backdrop-filter or blur in any stylesheet`;
    - `HUD text reads at 4.5:1 on a chip over a white frame` (`--c-text` against `--c-chip` composited over `#ffffff`, by the WCAG relative-luminance formula, ≥ 4.5).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Build the stacks in `Hud`, mount `TaskHud` and `MiniMap` into them, add the countdown, objective label and keycap, gather the HUD rules into `hud.css`, and swap the HUD's literals for tokens.
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 5: Get the owner's approval.**
  1. Shoot `hud-day`, `hud-dusk-task`, `hud-night-hide` and `touch-play` at all three sizes, in a window.
  2. Send the before/after sheet to the owner. **This batch needs the owner's OK** (spec §6).
  3. Fold their changes in before committing.
- [ ] **Step 6: Commit:** `git commit -m "feat(ui): the HUD in corner stacks in look A: a countdown under the day, the objective as a card, the prompt's key as a keycap"`.

### Task 6: The journal, pen, page sheet and board, in look A, with tab counts

**Files:**
- Modify: `src/ui/journal.ts`, `src/ui/peopleTab.ts`, `src/ui/missionsTab.ts`, `src/ui/pen.ts` (styles only), `src/ui/overlays.ts` (page sheet only) and `src/ui/chartBoard.ts`
- Modify: gather journal, page and board rules into `src/ui/styles/journal.css` and `panels.css`, from `03`, `05`, `10-compact.css` and `12-story.css`
- Modify: `src/ui/mapSketch.ts` (inks come from the `--c-ink`, `--c-pencil` and `--c-pen` hex values; same colours as today)
- Test: `tests/ui/journal.test.ts` (new or existing), `tests/ui/peopleTab.test.ts`

**Interfaces:**
- Produces:
  - `tabCounts(c: { pagesHeld: number; pagesTotal: number; peopleMet: number; missionsOpen: number }): Partial<Record<JournalTab, string>>`, giving `pages` as `'3/6'` always, `people` only when > 0, and `missions` only when > 0.
  - Each tab button gets a `<b class="journal-tab-count">`.
  - `personInitial(name: string): string` (first letter, upper case).

- [ ] **Step 1: Write the failing tests:**
  - `tabCounts gives Pages always, People and Missions only when there are any`, with exact values `({3,6,9,2})` → `{pages:'3/6', people:'9', missions:'2'}` and `({0,6,0,0})` → `{pages:'0/6'}`;
  - `render fills the tab counts from what it is given` (jsdom);
  - `journal refits once fonts finish loading` (a fake `document.fonts` firing `loadingdone` calls the active pane's fit once more);
  - `a person card leads with an initial disc`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Counts are computed in `render` from its arguments: `run.pages`, the people rows and the story view's open missions. Refit on `document.fonts`' `loadingdone`, removing the listener in `dispose`. Restyle to look A (paper, italic serif tabs, red-pencil underline) and swap literals for tokens.
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 5: Shoot** the `journal-*`, `pen`, `page` and `board` screens at all sizes, then send them to the owner after merge (no approval needed).
- [ ] **Step 6: Commit:** `git commit -m "feat(ui): the journal, page and board in look A; tab counts; a refit when the fonts land"`.

### Task 7: Dialogue, cutscene, name entry and exit panel, in look A

**Files:**
- Modify: `src/ui/dialogue.ts`, `src/ui/cutscene.ts`, `src/ui/nameEntry.ts` and `src/ui/exitPanel.ts`
- Modify: gather their rules into `dialogue.css`, `cutscene.css`, `name.css` and `exit.css`
- Test: `tests/ui/dialogue.test.ts`, `tests/ui/dialogueLayout.test.ts`, `tests/ui/cutscene.test.ts`

**Interfaces:**
- Produces: `namePlate(npc: NpcId): { name: string; job: string | null }` in `dialogue.ts`, reading `CAST` the way `peopleTab.ts` does. Newcomers with no `dutyLabel` give `job: null`.
- The plate is `.dialogue-plate` > `.dialogue-name`, `.dialogue-job`. A reply's key stays as today.

- [ ] **Step 1: Write the failing tests:**
  - `namePlate gives Mara's job as Lead runner, and null for a newcomer with none`;
  - `the dialogue shows the plate once, above the first line`;
  - `Walk away is always shown` (desktop "Esc", touch "×");
  - `long strings stay inside their boxes` (`.dialogue-name` has `overflow-wrap:anywhere` or an ellipsis at a 16-letter name, checked in the CSS text).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement and restyle.** Cutscene subtitles and title cards go in `--font-serif`, with speaker names in `--c-accent`.
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 5: Shoot** `dialogue`, `cutscene`, `name` and `exit`, then send them after merge.
- [ ] **Step 6: Commit:** `git commit -m "feat(ui): dialogue, cutscene, name entry and exit panel in look A; the name plate carries the job"`.

### Task 8: Menus in look A, the recent slot and the seed disclosure (hot: hunks to desktop-3a)

**Files:**
- Modify (hot): `src/ui/menus.ts`, `src/ui/styles/06-menus.css` and `08-menus-touch.css` (gathered into `menus.css` and `menus-touch.css`)
- Modify (tokens only; tell the graphics controller): `07-graphics.css`, `src/ui/graphicsCard.ts` (no DOM change)
- Test: `tests/ui/menus.test.ts`

**Interfaces:**
- Produces:
  - `recentSlot(slots: readonly SlotState[]): number | null`: the resumable slot with the highest `day + (evening ? 0.5 : 0)`; a tie goes to the lowest slot number; null if none.
  - The recent row gets the class `.menu-slot.recent`, and its Continue gets `.menu-primary`.
  - The seed field and its label move into a `<details class="menu-seed">` with a `<summary>` "New game options", closed by default.

- [ ] **Step 1: Write the failing tests:**
  - `recentSlot picks the furthest run, evening after the same day's dawn, ties to the lower slot`: `[{day:14}, {day:14,evening:true}, null]` → 2; `[{day:3}, {unreadable}, {day:3}]` → 1; `[null, null, null]` → null;
  - `the recent slot's Continue is the primary button`;
  - `Enter in the seed field still starts a New Game in the first empty slot` (with the disclosure closed or open);
  - `long strings stay inside their boxes` (the slot label cell has `min-width:0` and an ellipsis).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement and restyle** in the lane.
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 5: Hand the hunks over.** Send desktop-3a the `menus.ts`, `menus.css` and `menus-touch.css` hunks, with the pictures of `title`, `title-armed`, `pause`, `pause-confirm`, `settings-*`, `card`, `entering`, `lost` and `end-won`. Commit each file's hunk alone after its OK.
- [ ] **Step 6: Commit:** `git commit -m "feat(ui): the menus in look A; the furthest save leads the title; the seed waits under New game options"`.

### Task 9: Touch, compact, rotate gate and the fps counter, placed from size tokens

**Files:**
- Modify: `src/ui/touchControls.ts` (class names only if needed), `src/ui/rotateGate.ts` and `src/ui/fpsCounter.ts`
- Modify: gather into `touch.css` and `compact.css` (whatever compact rules remain after Tasks 5–8). The fps rule moves to `hud.css`, still at `--z-fps`.
- Modify: `tokens.css`, adding `--hud-top: 16px`, `--chip-h: 32px`, `--mini-size: 132px`, `--mini-size-touch: 104px`, `--gap: var(--s-2)`, `--touch-use: 86px`, `--touch-mid: 58px` and `--touch-small: 44px`
- Test: `tests/ui/touchLayout.test.ts` (new)

- [ ] **Step 1: Write the failing tests:**
  - `touch targets: Use 86, Crouch and Lantern 58, Journal and Pause 44, at full size and compact`;
  - `touch top-right: mini map starts below Journal and Pause` (the touch mini map's `top` is a `calc` of `--hud-top`, `--touch-small` and `--gap`, with no literal sums);
  - `fps counter sits under the mini map from tokens, at --z-fps`;
  - `no target in touch mode under 32 px in compact` (every touch-mode width or height in `compact.css` ≥ 32 px).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement and restyle.**
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 5: Shoot** `touch-play` and `rotate` at all sizes, plus `hud-day` at 640 × 360 touch.
- [ ] **Step 6: Commit:** `git commit -m "feat(ui): touch controls, compact layout, rotate card and frame counter placed from size tokens"`.

### Task 10: The literal sweep, full pictures, timing, hand-off

**Files:**
- Modify: any `src/ui/styles/*.css` still holding colour literals
- Test: `tests/ui/styleSplit.test.ts`

- [ ] **Step 1: Write the failing tests:**
  - `no colour literal outside tokens.css`. No `#[0-9a-f]{3,8}\b`, `rgb(` or `rgba(` in any `src/ui/styles/*.css` but `tokens.css`. Allow `transparent` and `currentColor`, plus a written allowlist of at most 10 entries, each with the reason in a comment.
  - `reduced motion stops the pause fade, the card fade and the turning phone`: a top-level `@media (prefers-reduced-motion: reduce)` block sets `animation: none` (or `transition: none`) on `.menu-pause`, `.menu-card` and the rotate card's phone.
  - `menus show a focus ring in the accent`: a `:focus-visible` rule for `.menu-button` uses `var(--c-accent)`.
- [ ] **Step 2: Run.** Expected: FAIL, listing what's left.
- [ ] **Step 3: Move each literal to a role token** in `tokens.css`, at today's value unless §5.1 gives one.
- [ ] **Step 4: Run.** Expected: PASS. Then run the gate.
- [ ] **Step 4b: Check the bundle.** `npm run build` at `4cc0b37` and at the head. The index JS and CSS together may grow by less than 5 KB; the font files are not counted.
- [ ] **Step 5: Take the full set.** Shoot every gallery screen at all three sizes and send the before/after sheet to the owner. iPad and phone rows never block a merge.
- [ ] **Step 6: Run the timing A/B** in the graphics controller's quiet window. Measure play-frame time on Low in base and maze, at `4cc0b37` against this branch's head, using the bench page the graphics work uses (ask the controller for the exact command). Expected: no difference beyond the window's noise band.
- [ ] **Step 7: Hand over.**
  1. Run the leak scan (Global Constraints).
  2. Send desktop-3a the SHA, with a per-file summary and the hunk list it already OK'd.
  3. Commit: `git commit -m "refactor(ui): every colour from a token"`.

---

Wave 2 (where-and-how-far plus the compass marker, trust on the name plate, richer save slots) is planned separately, with the story session, after this wave merges.
