# Touch play, map pen and nightfall scream Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shiftwall plays on phones and iPads held sideways, the journal map takes pen marks while time stands still,
and every Husk screams from its burrow at nightfall.

**Architecture:**
- **Pure logic** sits in small modules with unit tests:
  - `src/core/mapMarks.ts`
  - `src/game/scream.ts`
  - `src/game/touch.ts`
  - `src/render/quality.ts`
- **DOM layers:** the existing pattern, with classes that own a root element under `#ui`.
- **Touch input:** feeds the same `InputFrame` that the keyboard does. Touch "engagement" stands in for the pointer
  lock in `PauseState.locked`.
- **No new dependencies.**

**Tech Stack:** TypeScript 7, three 0.187, Vite 8, Vitest 5 (environment `node`: there is no DOM in tests, so put
every decision in a pure helper and test that).

**Spec:** `docs/superpowers/specs/2026-11-25-touch-pen-scream-design.md`. It is binding; read the part your task
implements.

## Global Constraints

- `src/core/**` stays pure: no `three`, no DOM, randomness only through `rngFor`.
- **Desktop is unchanged** without touch mode:
  - keyboard and mouse bindings, pointer lock, visuals at tier `high`
  - every existing test keeps passing unchanged, except where a task names the test it changes
- **No browser `alert`, `confirm` or `prompt`.** No new npm dependencies.
- **Green gate before every commit:**
  - `npx vitest run`
  - `npx tsc --noEmit`
  - `npx tsc --noEmit -p tsconfig.test.json`
  - `npm run build`
- **Every commit message ends with exactly:**
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5RyQNZaz7tUzS5mz77
  ```
- **Copy:** all player-facing text is plain English. Key hints keep the existing two-space style (`'M  Draw on the
  map'`).
- **Numbers from the spec, used verbatim:**
  - scream stagger 0–1.5 s, pitch ±20%, 1.2–2 s long
  - debug K plays a scream 6 m in front
  - marks limits: 300 strokes, 2000 points per stroke
  - Clear confirms with a second tap within 3 s
  - compact layout at ≤ 500 px tall; layouts must fit from 640×360 to 1366×1024
  - tiers:
    - high: MSAA on, cap 2, shadows 2048
    - medium: MSAA off, cap 1.5, shadows 1024
    - low: MSAA off, cap 1.25, shadows off
  - adaptive scale 0.7–1.0 aiming at ≥ 45 fps: lower after one slow 2 s window, raise after two fast windows
- **New CONFIG values go in `src/config.ts`,** in a block named after the feature (`SCREAM`, `MARKS`, `TOUCH`,
  `QUALITY`).

## Review Focus

1. **A cancelled touch.** iOS sends `pointercancel` when a notification or a system gesture takes the finger. The
   stick must release (forward and strafe 0), or the player walks on alone. Test: Task 4, `touch.test.ts` "cancel
   releases the stick".
2. **Time frozen while drawing.** With a Husk 3 m away, drawing for 10 s must change nothing: no clock, no Husk step,
   no stamina, no air. Test: Task 3, `pause.test.ts` "drawing is a menu pause".
3. **Rotating upright mid-run and back.** It pauses with movement released, and Resume works. Test: Task 5,
   `touch.test.ts` "portrait disengages".
4. **The iOS Low Power 30 fps cap.** The adaptive scale must settle, not oscillate. Test: Task 6, `quality.test.ts`
   "steady 30 fps settles at the floor without flapping".
5. **A stored marks record from another seed, or malformed.** Continue must not show it and must not crash. Test:
   Task 2, `mapMarks.test.ts` "wrong seed or bad data loads as none".

---

### Task 1: The Husks scream at nightfall

**Files:**
- Create: `src/game/scream.ts`, `tests/game/scream.test.ts`
- Modify: `src/audio/audio.ts` (add `scream`), `src/game/nightFlow.ts` (the risen list), `src/game/Game.ts`
  (wiring, debug K), `src/ui/controls.ts` (the debug row), `src/config.ts` (`SCREAM`), `tests/audio/audio.test.ts`,
  `tests/game/nightFlow.test.ts`

**Interfaces:**
- Produces:
  - `CONFIG.SCREAM = { stagger: 1.5, pitchSpread: 0.2, minLength: 1.2, maxLength: 2 }`
  - `interface ScreamCue { pos: SoundPos; delay: number; pitch: number; length: number }`
  - `screamPlan(spots: readonly { x: number; z: number }[], rand: () => number): ScreamCue[]`
  - `AudioEngine.scream(pos: SoundPos, opts: { delay: number; pitch: number; length: number }): void`
  - `NightFlow.takeRisen(): readonly { x: number; z: number }[]`: the Husks spawned since the last call (their
    burrow spots), emptied by reading.

- [ ] **Step 1: Write the failing tests**
  - `scream.test.ts` "one cue per Husk, staggered and varied":
    - With `rand` cycling `[0, 0.5, 0.999]` and 3 spots, there are 3 cues, each at its spot's x and z.
    - Every `delay` is in `[0, 1.5]` and every `pitch` is in `[0.8, 1.2]`.
    - Every `length` is in `[1.2, 2]`.
    - `rand = () => 0` gives delay 0, pitch 0.8 and length 1.2.
  - `scream.test.ts` "no Husks, no screams": `screamPlan([], Math.random)` is `[]`.
  - `nightFlow.test.ts` "the Husks that rise at nightfall are taken once":
    - `sync` into night 1 makes `takeRisen()` return `husksOnNight(1)` spots, equal to the burrows of
      `spawnHusks(world, 1)`.
    - A second `takeRisen()` returns `[]`.
    - The next frame's `sync` in the same night adds none.
  - `audio.test.ts` (FakeContext style) "a scream is placed at its spot and fades out within its length":
    - It builds a panner at `pos`.
    - Its output gain settles to 0 by `delay + length + 0.5`.
    - It schedules nothing before `delay`.

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/game/scream.test.ts tests/game/nightFlow.test.ts
  tests/audio/audio.test.ts`. Expected: FAIL (missing exports).

- [ ] **Step 3: Implement**
  - **`screamPlan`:** `delay = rand()*stagger`, `pitch = 1 - spread + 2*spread*rand()`,
    `length = min + (max-min)*rand()`, with one `rand()` per field in that order.
  - **`AudioEngine.scream`:**
    - Two detuned sawtooth voices go through a `WaveShaperNode` for distortion, then two bandpass formants (about
      900 Hz and 2600 Hz, scaled by `pitch`), plus bandpassed noise for the rasp.
    - Pitch path: start at about 420 Hz × `pitch`, rise to about 950 Hz × `pitch` by 0.25 s, then fall to about
      300 Hz × `pitch` by the end. Add an 8–11 Hz waver of about ±6%.
    - Envelope: a 40 ms attack, a hold, and a release over the last 40% of `length`.
    - Falloff: a new `SCREAM_FALLOFF: Falloff = { ref: 8, rolloff: 0.6 }`, so it carries across the maze.
    - Exact timbre is the implementer's call within this recipe.
  - **NightFlow:** `spawnNight` records the spawned Husks' spots in a private list; `takeRisen` returns it and
    clears it.
  - **Game.update:** after `night.sync(tp)` and `night.step`, call
    `for (const c of screamPlan(this.night.takeRisen(), Math.random)) this.audio.scream(c.pos, c)`.
  - **Debug K:** `debug.addKey('K', DEBUG_CONTROLS['K'], …)` plays one scream at the point 6 m ahead
    (`x + 6·sin yaw`, `z − 6·cos yaw`), with delay 0, pitch 1 and length 1.6. Add the row
    `{ keys: 'K', action: 'Play a Husk scream 6 m ahead' }` to `DEBUG_CONTROLS`.

- [ ] **Step 4: Run the tests and see them pass,** then run the full green gate.

- [ ] **Step 5: Commit.** `feat: every Husk screams from its burrow at nightfall`

---

### Task 2: Map marks: the model and its store

**Files:**
- Create: `src/core/mapMarks.ts`, `tests/core/mapMarks.test.ts`
- Modify: `src/core/save.ts` (the marks store; `clearSave` also clears marks), `src/config.ts` (`MARKS`),
  `tests/core/save.test.ts`

**Interfaces:**
- Produces:
  - `CONFIG.MARKS = { maxStrokes: 300, maxPoints: 2000, minStep: 0.12, eraseRadius: 0.6 }`. Units are grid cells:
    the map's own `toGrid` space, 0..N.
  - `type Stroke = number[]`: flat `[x0, y0, x1, y1, …]` in grid units, rounded to 0.01.
  - `startStroke(strokes: Stroke[], x: number, y: number): Stroke | null`: null at maxStrokes. Otherwise it pushes
    and returns a new one-point stroke, clamped to `[0, N]`.
  - `extendStroke(s: Stroke, x: number, y: number): boolean`: false (no change) when the point is closer than
    `minStep` to the last point, or the stroke is at `maxPoints`.
  - `eraseAt(strokes: Stroke[], x: number, y: number): Stroke[]`: a new array without every stroke that has a
    segment (or, for a one-point stroke, a point) within `eraseRadius`.
  - `MARKS_KEY = 'shiftwall.marks.v1'`
  - `saveMarks(kv: KV | null, seed: number, strokes: Stroke[]): boolean`
  - `loadMarks(kv: KV | null, seed: number): Stroke[]`: `[]` when absent, when the seed differs, or when the data
    is malformed.
  - `clearMarks(kv: KV | null): void`

- [ ] **Step 1: Write the failing tests** (`mapMarks.test.ts`):
  - **"a stroke grows only by real steps":** `startStroke` then `extendStroke` by 0.05 returns false, length stays
    2. By 0.2 it returns true, length 4.
  - **"limits hold":** the 301st `startStroke` returns null. A stroke stops at 2000 points (4000 numbers).
  - **"points clamp to the map":** `startStroke(s, -3, 99)` gives `[0, N]`.
  - **"the eraser takes whole strokes it touches":** take two strokes. Erasing at a point 0.5 from the middle of
    stroke A's segment removes A only. Erasing far away removes none.
  - **"marks round-trip by seed":** `saveMarks(kv, 7, s)` then `loadMarks(kv, 7)` deep-equals `s`.
  - **"wrong seed or bad data loads as none"** (Review Focus 5):
    - `loadMarks(kv, 8)` is `[]`.
    - Each of these stored values loads as `[]`: `'{'`, `{seed:7,strokes:'x'}`, `{seed:7,strokes:[[1]]}` (an odd
      count), `{seed:7,strokes:[[NaN,1]]}`, and 301 strokes.
  - **In `save.test.ts`, "clearSave clears the marks too":** after saving marks, `clearSave(kv)` makes
    `loadMarks(kv, seed)` return `[]`.

- [ ] **Step 2: Run the tests and see them fail.**

- [ ] **Step 3: Implement** as listed in Interfaces.
  - **Validation:** `strokes` is an array of at most `maxStrokes` arrays. Each has an even length from 2 to
    `2*maxPoints`, and every number is finite and within `[0, N]`.
  - **Storage:** `{ seed, strokes }` as JSON through the module's existing `read`/`write` helpers.

- [ ] **Step 4: See them pass,** then run the full green gate.

- [ ] **Step 5: Commit.** `feat(core): map marks — strokes in grid units, eraser, store bound to the seed`

---

### Task 3: The pen on the journal map

**Files:**
- Create: `src/ui/pen.ts` (pure pen state and the canvas↔grid mapping), `tests/ui/pen.test.ts`
- Modify:
  - `src/ui/journal.ts` (toolbar, draw mode, pointer events, drawing marks)
  - `src/game/gameUi.ts` (pen glue)
  - `src/game/input.ts` (KeyM edge: `pen`)
  - `src/game/pause.ts` (doc only, if needed)
  - `src/game/Game.ts` (M, the drawing pause, re-lock, persistence)
  - `src/ui/controls.ts` (the M row, plus a "Map pen" section)
  - `src/ui/styles.css`
  - `tests/game/pause.test.ts`, `tests/game/input.test.ts`, `tests/ui/controls.test.ts`

**Interfaces:**
- Consumes (Task 2): `Stroke`, `startStroke`, `extendStroke`, `eraseAt`, `saveMarks`, `loadMarks`.
- Produces:
  - `InputFrame.pen: boolean` (KeyM, once per press).
  - **Pure helpers in `pen.ts`:**
    - `canvasToGrid(px: number, py: number, size: number): { x: number; y: number }` and its inverse
      `gridToCanvas`. They use the map's `PAD` (16) and `cell = (size − 2·PAD)/N`. Move `PAD` into `pen.ts` and
      import it into `journal.ts`, so there is one source.
    - `class PenState`:
      - fields: `tool: 'pen' | 'eraser'`, `strokes: Stroke[]`, `clearArmedAt: number`
      - methods: `down(x, y, now)`, `move(x, y)`, `up(): boolean` (true when a stroke was finished or erased, so
        save), `undo()`, `clear(now): boolean` (true only on the second tap within 3000 ms)
  - **Journal:**
    - `drawing: boolean`
    - `openPen(): void`: opens the map tab in draw mode
    - `closePen(): void`
    - `setMarks(strokes: Stroke[]): void`
    - `onMarksChanged: (strokes: Stroke[]) => void`
    - `onPenDone: (how: 'button' | 'key' | 'esc') => void`
  - **Rules:**
    - `Game` passes `menuOpen: exitPanelOpen || hooks.menuOpen() || ui.journal.drawing` into the pause, so drawing is
      the `'menu'` reason: time frozen, sound held, no pause menu.
    - Esc while drawing leaves draw mode. It is handled by the Journal's own keydown (the game loop is paused).

- [ ] **Step 1: Write the failing tests**
  - `pen.test.ts`:
    - **"canvas and grid map both ways":** `gridToCanvas(canvasToGrid(p))` ≈ p. `canvasToGrid(16, 16, s)` is
      `{x:0, y:0}`.
    - **"pen strokes and eraser":** down/move/up makes one stroke and `up()` is true. In eraser mode, down on it
      removes it.
    - **"undo":** undo removes the last stroke.
    - **"clear needs a second tap within 3 s":** `clear(0)` returns false; `clear(2999)` returns true and empties
      the strokes. `clear(0)` then `clear(3001)` returns false.
  - `pause.test.ts` **"drawing is a menu pause"** (Review Focus 2): `pauseReason({locked:false, tabHidden:false,
    menuOpen:true, status:'playing'})` is `'menu'`, and `soundHeld('menu', {exitPanelOpen:false,
    tabHidden:false})` is `true`.
  - `input.test.ts` **"M is a once-per-press pen key":** it follows the existing edge-key tests.
  - `controls.test.ts`:
    - The game controls contain `{ keys: 'M', action: 'Draw on the map. Time stands still while you draw' }`.
    - The new section "Map pen" lists Pen, Eraser, Undo, Clear (tap twice), and Done / M / Esc.

- [ ] **Step 2: Run the tests and see them fail.**

- [ ] **Step 3: Implement**
  - **Toolbar:** on the Map pane, top right: buttons Draw (shown when not drawing), then Pen, Eraser, Undo, Clear
    and Done (shown while drawing). They use the journal's existing button style. While drawing, the canvas gets
    `cursor: crosshair` and `touch-action: none`.
  - **Pointer events** on the canvas (`pointerdown` / `move` / `up` / `cancel`, with `setPointerCapture`) go through
    `canvasToGrid` into `PenState`. Each `up()` that returns true calls `onMarksChanged`.
  - **Drawing the marks:** after the existing map sketch, stroke each mark in ink `#2a4d9c`.
    - Width `max(2, cell·0.14)`, round caps and joins.
    - A one-point stroke is a dot.
  - **Keep it cheap:** while drawing, cache the base sketch in an offscreen canvas made on `openPen`. On each
    pointer move, blit the cache plus the marks, at most once per animation frame.
  - **Game:**
    - `input.pen` (and not hidden, no overlay open) leads to `ui.journal.openPen()` and
      `doc.exitPointerLock()`.
    - `onPenDone` with `'button'` or `'key'` calls `this.requestLock()`. With `'esc'` it calls nothing.
    - `onMarksChanged` calls `saveMarks(kv, seed, strokes)`.
    - **Construction:** a Continue loads `loadMarks(kv, seed)` into the journal. A new game starts with `[]`.
    - M pressed while drawing is handled by the Journal's keydown and counts as `'key'`.
  - **Controls:**
    - Add the M row to `GAME_CONTROLS` with `short: 'map pen'`. `CONTROLS_LINE` then gains "M map pen"; update
      its test.
    - Add a `PEN_CONTROLS` section, shown in Settings under "Map pen".
  - **Footer:** while drawing, the journal footer reads
    `'Drawing: time stands still  ·  M or Done  back to the maze'`.

- [ ] **Step 4: See them pass,** then run the full green gate.

- [ ] **Step 5: Commit.** `feat: a pen on the journal map — time stands still while you draw`

---

### Task 4: Touch controls and touch pause

**Files:**
- Create:
  - `src/game/touch.ts`: pure stick math, look scaling and touch-mode detection
  - `src/ui/touchControls.ts`: the DOM overlay
  - `tests/game/touch.test.ts`
- Modify:
  - `src/game/input.ts`: merge a touch source into `poll()`
  - `src/game/pause.ts`: doc for engaged
  - `src/game/Game.ts`
  - `src/main.ts`
  - `src/game/gameUi.ts`: touch prompt text and the Use button state
  - `src/ui/overlays.ts`: the page overlay closes on tap
  - `src/ui/journal.ts`: a ✕ close button; the pages pane scrolls in touch mode
  - `src/ui/menus.ts`: Resume taps work without the pointer lock
  - `src/ui/styles.css`
  - `src/config.ts`: `TOUCH`

**Interfaces:**
- Produces:
  - `CONFIG.TOUCH = { stickRadius: 56, sprintAt: 0.95, deadZone: 0.12, lookScale: 1.6 }`
  - `stickVector(dx: number, dy: number): { forward: number; strafe: number; sprint: boolean }`:
    - screen px from the stick origin, with up being −dy
    - magnitude clamped to 1; inside the dead zone gives 0, 0
    - sprint when `|v| ≥ sprintAt` and `forward > 0.5`
  - `touchModeWanted(env: { coarse: boolean; search: string }): boolean`: `coarse || /[?&]touch=1\b/.test(search)`.
  - `class TouchSource`, implemented in `touchControls.ts` with a pure core in `touch.ts`:
    - `poll(): { forward; strafe; sprint; lookDX; lookDY; interact; lantern; journal; pause }`, with the same
      meanings as `InputFrame`
    - `engaged: boolean`, `release(): void` (drops every finger)
    - `setUse(label: string | null): void`
    - `show(on: boolean): void`
  - `Input` gains an optional touch source. `poll()` sums the analog parts (clamped to ±1) and ORs the edges.
  - `Game` gains `touch: boolean`:
    - `requestLock()` in touch mode sets `touch.engaged = true` instead of asking for the pointer lock
    - `PauseState.locked = input.locked || (touch && touchSource.engaged)`
    - the Pause button gives `engaged = false` and `release()`
    - a hidden tab gives `release()`
  - `gameUi.promptFor` takes `touch: boolean`. In touch mode it returns the text without the leading key hint
    (`'Take the page'`, `'Hide'`, `'Step out'`, `'Sleep until dawn'`, `'Use the panel'`). The Use button shows the
    first word.

- [ ] **Step 1: Write the failing tests** (`touch.test.ts`):
  - **"the stick reads analog and sprints at full tilt":**
    - `stickVector(0, -56)` gives forward 1, strafe 0, sprint true.
    - `stickVector(0, -28)` gives forward ≈ 0.5, sprint false.
    - `stickVector(56, 0)` gives strafe 1, sprint false.
    - `stickVector(3, 3)` gives 0, 0 (dead zone).
    - `stickVector(0, -500)` gives a magnitude of 1.
  - **"cancel releases the stick"** (Review Focus 1). Drive the pure finger tracker in `touch.ts`
    (`FingerTracker`: `down(id, x, y, zone)`, `move`, `up`, `cancel`, `release`):
    - a stick finger down then moved forward gives forward 1
    - `cancel(id)` then gives forward 0
    - a look finger and a stick finger move independently by `pointerId`
  - **"look scales with the drag":** a look finger moving by 10 px gives `lookDX = 10 · lookScale`.
  - **"touch mode is wanted on coarse pointers or ?touch=1":** cover both cases, plus false otherwise.
  - In `pause.test.ts` or a Game-free test of the locked expression: **"touch engagement counts as the lock"**.
  - **Prompt text:** `promptFor(t, true)` has no `'E  '` prefix.

- [ ] **Step 2: Run the tests and see them fail.**

- [ ] **Step 3: Implement**
  - **Zones:** the left 45% of the screen is the stick zone and the rest is the look zone. Buttons sit above both
    and do not start a look.
  - **Stick visual:** a ring, plus a knob at the clamped offset. It is shown only while a stick finger is down.
  - **Buttons:** Use is about 84 px, bottom right, inside the safe area. Lantern is about 60 px, left of Use.
    Journal and Pause are about 48 px, top right under the pages chip.
  - **Event handling:** `pointerdown` with `preventDefault`. `touch-action: none` on the overlay.
  - **Hidden:** the overlay is hidden when not in touch mode, and while any menu, the exit panel or the end screen
    is up. A pen session leaves it up but under the journal.
  - **Turning touch mode on:**
    - `main.ts` decides it at load with `touchModeWanted({ coarse: matchMedia('(pointer: coarse)').matches, search:
      location.search })`.
    - A `touchstart` anywhere on the document turns it on for the session.
    - It is passed to each `Game`.
  - **Menus:** the PauseMenu's resume and the TitleScreen's New Game and Continue call `game.requestLock()`, which in
    touch mode engages.
  - **The page overlay:** a tap on it closes it, the same as Use.
  - **The journal:**
    - a ✕ button in its top-right corner closes it (all modes)
    - in touch mode, `.journal-pages` gets `overflow-y: auto` and the hint-fit loop stops at the normal size
      instead of shrinking
    - the footer reads `'Journal button  close  ·  tap a tab to turn'`

- [ ] **Step 4: See them pass,** then run the full green gate.

- [ ] **Step 5: Commit.** `feat: touch controls — stick, look, Use and Lantern buttons; touch pause without pointer lock`

---

### Task 5: Sideways only, layout and device polish

**Files:**
- Create:
  - `src/ui/rotateGate.ts`: the upright card
  - `src/ui/fullscreen.ts`: best-effort full screen and landscape lock
  - `public/manifest.webmanifest`
- Modify: `index.html`, `src/ui/styles.css`, `src/main.ts`, `src/game/Game.ts` (portrait disengages),
  `package.json` (`dev:lan`), `tests/game/touch.test.ts`

**Interfaces:**
- Produces:
  - `shouldGate(env: { touch: boolean; portrait: boolean }): boolean` (in `touch.ts`): `touch && portrait`.
  - `goFullscreenLandscape(doc: Document): Promise<void>`. It never throws or rejects, and it calls neither API
    where it is missing.

- [ ] **Step 1: Write the failing tests:**
  - **"portrait disengages"** (Review Focus 3): with `shouldGate` true, the Game-free engage rule gives
    `engaged = false` and the stick is released. Back in landscape, it stays disengaged until Resume.
  - **"fullscreen helper is safe":** with a fake doc that has no `requestFullscreen` and a throwing
    `screen.orientation.lock`, it resolves without throwing.

- [ ] **Step 2: Run the tests and see them fail.**

- [ ] **Step 3: Implement**
  - **`index.html`:**
    - viewport `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover`
    - `apple-mobile-web-app-capable` set to yes, plus status bar `black-translucent`
    - `theme-color` set to the sky's dark value
    - a link to `manifest.webmanifest`: name "Shiftwall", `display: fullscreen`, `orientation: landscape`,
      `background_color`, `theme_color`, `start_url: "."`; no icons
  - **`styles.css`:**
    - `html, body`: `overscroll-behavior: none`, `-webkit-user-select: none`, `user-select: none`,
      `-webkit-touch-callout: none`, `touch-action: none` on the game surface
    - full-height containers use `100dvh` with a `100vh` fallback
    - HUD and overlay edges are offset by `env(safe-area-inset-*)`
    - `@media (max-height: 500px)`: compact HUD chips, the compass, menus, Settings (scrolls), the journal (tabs and
      pane fill the height), the page overlay and the exit panel. Everything must fit at 640×360 and 844×390.
  - **The rotate card:** full screen, "Turn your device sideways to play", with a simple CSS phone-rotate glyph.
    - Shown by `shouldGate`, checked on `resize` and `orientationchange`.
    - While shown, the game disengages (and so pauses), with every finger released.
  - **Start and Resume taps in touch mode** call `goFullscreenLandscape(document)`, inside the same gesture.
  - **`package.json`:** `"dev:lan": "vite --host"`.
  - **Gestures:** `gesturestart` gets `preventDefault` for iOS pinch.

- [ ] **Step 4: See them pass,** then run the full green gate. Then the controller checks layouts in a headless
  browser at 640×360, 667×375, 844×390, 1024×768, 1180×820 and 1366×1024, landscape and portrait, with touch
  emulation.

- [ ] **Step 5: Commit.** `feat: sideways-only on touch devices, compact layout, safe areas, full screen where allowed`

---

### Task 6: Graphics tiers, adaptive render scale and the Graphics setting

**Files:**
- Create: `src/render/quality.ts`, `tests/render/quality.test.ts`
- Modify:
  - `src/render/scene.ts`: `createRenderer(container, tier)`, `applyQuality`
  - `src/core/save.ts`: `Settings.quality`
  - `src/ui/menus.ts`: the Graphics row
  - `src/game/Game.ts`: feed frames, apply scale
  - `src/main.ts`
  - `src/config.ts`: `QUALITY`
  - `tests/core/save.test.ts`, `tests/ui/menus.test.ts` (if menus has pure parts)

**Interfaces:**
- Produces:
  - `type Tier = 'high' | 'medium' | 'low'`
  - `CONFIG.QUALITY`:
    - `tiers: { high: { msaa: true, cap: 2, shadow: 2048 }, medium: { msaa: false, cap: 1.5, shadow: 1024 },
      low: { msaa: false, cap: 1.25, shadow: 0 } }`
    - `minScale: 0.7`, `step: 0.1`, `window: 2`, `lowFps: 45`, `highFps: 55`
  - `tierFor(env: { touch: boolean; shortSide: number }, setting: 'auto' | 'high' | 'low'): Tier`:
    - `'high'` and `'low'` override
    - auto gives `'high'` without touch, `'medium'` on touch with `shortSide ≥ 700` CSS px, and `'low'` otherwise
  - `class RenderScale`:
    - `scale = 1`
    - `frame(dtSeconds): boolean`: true when the scale changed
    - after each 2 s window: average fps < 45 lowers by 0.1 (not below 0.7); two windows in a row > 55 raise by 0.1
      (not above 1)
  - `applyQuality(renderer, sun, tier, scale)`:
    - `setPixelRatio(min(devicePixelRatio, cap) · scale)`
    - shadows: `renderer.shadowMap.enabled = shadow > 0`, `sun.castShadow = shadow > 0`, map size set and the old
      map disposed when it changes
  - `Settings.quality: 'auto' | 'high' | 'low'`, default `'auto'`. `loadSettings` defaults a missing or bad value;
    `saveSettings` stores it.

- [ ] **Step 1: Write the failing tests** (`quality.test.ts`):
  - **"tiers by device and setting":**
    - `tierFor({touch:false, shortSide:900}, 'auto')` is `'high'`
    - `{touch:true, 820}` is `'medium'`
    - `{touch:true, 390}` is `'low'`
    - `'low'` overrides on desktop, and `'high'` overrides on a phone
  - **"slow frames lower the scale, fast ones raise it slowly":**
    - 2 s at 30 fps lowers to 0.9
    - one fast window keeps it at 0.9; a second raises it to 1.0
    - it never goes below 0.7
  - **"steady 30 fps settles at the floor without flapping"** (Review Focus 4): 60 s at 30 fps ends at 0.7, with no
    rise in between.
  - **`save.test.ts`, "graphics setting defaults to auto and round-trips":** cover default, store and load, and a bad
    value giving `'auto'`.

- [ ] **Step 2: Run the tests and see them fail.**

- [ ] **Step 3: Implement**
  - **`main.ts`:** works out the tier at load (touch mode from Task 4, plus the screen's short side), creates the
    renderer with `antialias = tiers[tier].msaa`, and passes the tier to each Game.
  - **`Game`:** feeds `RenderScale.frame(elapsed)` each unpaused frame. On a change, and when the Graphics setting
    changes (it is read each frame), it calls `applyQuality`.
  - **`scene.ts`:**
    - the `resize` handler uses the current cap times the scale instead of `min(dpr, 2)`
    - the sun shadow map size comes from the tier
  - **Settings panel:** a "Graphics" row with three buttons or a select (Auto, High, Low), saved like the other
    settings. Below it, a note line: "Auto picks by device. Smoothing changes on reload."
  - **Measure and report:** in headless Chrome at 844×390, `deviceScaleFactor` 3, touch emulation and CPU throttle
    4×, report fps and `renderer.info.render.calls` for the `low` tier against the `high` tier, over 10 s of
    walking. Read them from the debug overlay or from `window.game.view.renderer.info`.

- [ ] **Step 4: See them pass,** then run the full green gate.

- [ ] **Step 5: Commit.** `feat: graphics tiers by device, adaptive render scale, Graphics setting`
