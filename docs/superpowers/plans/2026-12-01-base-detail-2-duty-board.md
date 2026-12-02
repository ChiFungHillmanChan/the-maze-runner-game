# Duty Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The duty board becomes a real village notice board with readable words (today's notice, the duty list, standing notices, a "DUTIES" header), the Chart House map gets its title, zone letters and compass, and E at the board opens its papers to read close.

**Architecture:** A small painter (G2, `render/gfx/wordPainter.ts`) paints paper shapes and words onto one canvas, once its font is in, and records the words under tests. One new mesh, `baseWords`, of two quads (the board's face and the Chart House's parchment) on one standard material with that canvas texture, joins the composed base for one draw. The words are worded once in `people/dutyBoard.ts`; the duties tell the base the board's words when they change and open the Chart House board's panel on the duty board's papers on E.

**Tech Stack:** TypeScript, three.js 0.187 (`CanvasTexture`, `MeshStandardMaterial` with `alphaTest`), Canvas 2D, the CSS Font Loading API, Vitest (node, no `document`).

**Spec:** `docs/superpowers/specs/2026-12-01-base-detail-design.md`, sections "G2. Words on a mesh" and "Part 2. Duty board", with Constraints, Performance and Delivery.

## Global Constraints

- The board stays at the `dutyBoard` prop (−10, 10), 2.4 × 0.3 m, footprint unchanged. Below 2 m it stays on its footprint (the yard test's 0.12 m).
- Look C, grounded realistic: two oak posts with a small shingled pent roof; a header board with "DUTIES" readable from 15 m; a plank backing with papers of different sizes and tones, some fresh, one old and torn, each held by iron nails; a lantern hook.
- Words: English, ink on paper, EB Garamond (italic for handwriting). No new font: only the shipped `src/ui/styles/fonts.css` faces.
- Today's notice: `Day N.` and today's line (`boardText`: "Today: Farming with Bram.", "No duty today.", or `RUNNER_BOARD` on a runner day). The duty list from `DUTY_WITH`. Two standing notices, 12 words or fewer each (signature counted), stating only what the game states (the dusk bell, the gates, meals), naming only people in `CAST`, revealing no story secret.
- E at the board still toasts today's line (unchanged words) and marks the duty known, and also opens a reading panel in the Lantern & Paper style, closed with E or Escape (a tap in touch mode), like the Chart House board panel.
- The Chart House map board gets the title "THE CHART", the zone letters A–F at their zones' bearings (A at the top, clockwise) and a compass mark, painted the same way, in the same texture.
- Cost: the words are one mesh with one canvas texture, 1024 × 512 (512 × 256 when Texture quality is low, as Low sets it), 1 draw, casting no shadow. `BASE_CALLS_HIGH` goes 28 → 29 (draws ≤ 19, casting ≤ 8 on High; Low draws ≤ 18).
- G2: paints only once its font has loaded (`document.fonts.load`), and again if a font arrives late; repaints only when its page changes, never per frame; under tests (no `document`) it makes a plain texture and records the words it would paint.
- Readability (third person, 1080p, High): today's notice from 2.5 m, the header from 15 m.
- Third person's rules: nothing new reads `settings.view`; no per-frame allocation; the light count never changes (no lantern light, no new glass); house materials stay unpatched; the panel reuses `.chart-board`, so no new element under `.game-ui` needs the scene hide rule.
- Low frame time: this part's share is 1% (running total against main at e057f764).
- No keys, `.env` content, local paths or usernames in commits. Merge to `main` only on the owner's word.

## Review Focus

1. **A run that starts before EB Garamond is in** (cold cache, slow line): the papers show at once, blank; the words come in the fallback face after `FONT_WAIT_MS` at most, and again in EB Garamond when it lands. Pinned in Task 2.
2. **The longest notice (a runner day's) on Low's 512 × 256 canvas**: it wraps and shrinks inside its paper and never spills over a paper's edge or the header. Pinned in Task 2 (wrap and shrink) and Task 4 (the runner day's page).
3. **Texture quality switched in play** (High ↔ Low): a new texture of the new size, the old one freed, the words repainted, and no program compiled (the material's version unchanged). Pinned in Task 5.
4. **The duty board's panel open when the map tick turns the night over**: it is never swapped for the Chart House board, and it closes when the player walks off its own reach. Pinned in Task 6.
5. **A run ended while the font is still loading**: the disposed painter paints nothing when the font lands, and a second run's base paints its own words. Pinned in Task 2 (dispose) and Task 5 (two bases).

---

## File Structure

- Create `src/people/dutyBoard.ts`: the board's words, worded once (pure; moved out of `game/duties.ts`).
- Create `src/render/gfx/wordPainter.ts`: G2, the painter (page types, font wait, canvas and no-canvas paths).
- Modify `src/render/base/yard.ts`: the board rebuilt; `BOARD_SHEET` and `boardSheet()`.
- Modify `src/render/base/vec3.ts`: the `Quad` type.
- Create `src/render/base/words.ts`: the regions, `boardPage()`, and the `BaseWords` mesh.
- Modify `src/render/base/houses.ts`: `MAP_LINES` exported, `chartSheet()`, the map's ink boxes removed (painted now).
- Modify `src/render/base/compose.ts`, `src/render/base.ts`: the mesh joins the base; `showDutyBoard`.
- Modify `src/ui/chartBoard.ts`, `src/ui/styles/05-panels.css`, `src/game/gameUi.ts`, `src/dev/uiGalleryFixtures.ts`: the reading panel.
- Modify `src/game/duties.ts`, `src/game/Game.ts`: the duties tell the board.
- Modify `src/dev/shots.ts`: three new views (controller).

---

### Task 1: The board's words, worded once

**Files:**
- Create: `src/people/dutyBoard.ts`
- Modify: `src/game/duties.ts:35-47` (DUTY_WORK, dutyLabel, boardText, RUNNER_BOARD move out), `:122-124` (BOARD_FACE), `:251` (the toast)
- Test: `tests/people/dutyBoard.test.ts`

**Interfaces:**
- Produces (all in `src/people/dutyBoard.ts`):
  - `DUTY_WORK: Readonly<Record<DutyId, string>>`, `dutyLabel(d: DutyId): string`, `boardText(d: DutyId | null): string`, `RUNNER_BOARD: string`: moved verbatim from `game/duties.ts`;
  - `noticeLine(duty: DutyId | null, runner: boolean): string`: `runner ? RUNNER_BOARD : boardText(duty)` (the toast's words);
  - `interface StandingNotice { readonly lines: readonly string[]; readonly by: NpcId }` and `STANDING_NOTICES: readonly StandingNotice[]`;
  - `interface DutyBoardWords { readonly notice: readonly string[]; readonly duties: readonly string[]; readonly standing: readonly (readonly string[])[] }`;
  - `dutyBoardWords(day: number, duty: DutyId | null, runner: boolean): DutyBoardWords`;
  - `DUTY_BOARD_FACE: { x: number; z: number }`: `toWorld(dutyBoard, 0, d / 2)`, where E at the board answers (today's private `BOARD_FACE`).
- `game/duties.ts` keeps exporting `dutyLabel` and `boardText` (`export { boardText, dutyLabel } from '../people/dutyBoard'`).

- [ ] **Step 1: Write the failing tests** in `tests/people/dutyBoard.test.ts`:
  - **`today's notice: the day, then what the board says`**:
    - `dutyBoardWords(7, 'farmer', false).notice` equals `['Day 7.', 'Today: Farming with Bram.']`;
    - `dutyBoardWords(3, null, false).notice` equals `['Day 3.', 'No duty today.']`;
    - `dutyBoardWords(9, null, true).notice` equals `['Day 9.', 'Runners run. Your zone is on the Chart House board.']`.
  - **`the duty list names each duty and who leads it, in the board's order`**: `.duties` equals `['Farming: Bram', 'Woodcutting: Bram', 'Cooking: Tamsin', 'Healing: Juno', 'Building: Ewan', 'Herding: Fen']`, the same on every day and duty.
  - **`the standing notices: short, signed by people of the cast`**:
    - there are 2 or 3;
    - each one's words (`/[A-Za-z']+/g` over its lines and its signature) number 12 or fewer;
    - `npcDef(n.by)` does not throw;
    - `.standing[i]` is `[...n.lines, '— ' + npcDef(n.by).name]`.
  - **`the toast reads as it did`**: `noticeLine('farmer', false)` is `'Today: Farming with Bram.'`; `noticeLine('cook', true)` is `RUNNER_BOARD`.
  - **`E answers at the board's face`**: `DUTY_BOARD_FACE` equals `toWorld(dutyBoard, 0, 0.15)`.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/people/dutyBoard.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `src/people/dutyBoard.ts`.**
  - It imports only `./cast`, `./duties` and `../core/baseLayout` (the purity test holds people/ to that).
  - `STANDING_NOTICES` is exactly:
    - `{ lines: ['In before the dusk bell.', 'The gates close at dusk.'], by: 'rook' }` (11 words);
    - `{ lines: ['Breakfast and supper at the cookhouse.', 'Eat once a day.'], by: 'tamsin' }` (11 words).
  - Header comment: the words state only what the game already states (the dusk bell, "At dusk the gates close", "Eat at breakfast or supper, once a day").
  - `duties` follows `BOARD_DUTIES`.
- [ ] **Step 4: Rewire `game/duties.ts`.** Import from `../people/dutyBoard`; the board's toast becomes `this.host.notify(noticeLine(duty, this.runsToday(day)))`; `BOARD_FACE` becomes `DUTY_BOARD_FACE`. Re-export `boardText` and `dutyLabel`.
- [ ] **Step 5: Run.** Run `npx vitest run tests/people tests/game/duties.test.ts tests/purity.test.ts && npm run typecheck`. Expected: PASS; exit 0 (the duties tests' toasts are unchanged).
- [ ] **Step 6: Full suite.** Run `npm test` in the foreground. Expected: PASS.
- [ ] **Step 7: Commit** `src/people/dutyBoard.ts`, `src/game/duties.ts` and the test: "feat(people): the duty board's words, worded once for the board, its toast and its reading panel [dutyBoard.ts, duties.ts]", with the two trailer lines.

### Task 2: Words on a mesh: the painter (G2)

**Files:**
- Create: `src/render/gfx/wordPainter.ts`
- Test: `tests/render/gfx/wordPainter.test.ts`

**Interfaces:**
- Produces:
  - `DESIGN_W = 1024`, `DESIGN_H = 512`. Every page is laid out in these design px; the painter scales to its canvas.
  - The page types (all fields readonly):
    - `Line { text: string; em: number; hand?: boolean; bold?: boolean; centre?: boolean }`;
    - `Sheet { x: number; y: number; w: number; h: number; tone: string; ink?: string; tilt?: number; torn?: boolean; nails?: 0 | 1 | 2 | 4; pad?: number; lines: readonly Line[] }`;
    - `Mark { text: string; x: number; y: number; em: number; ink: string; bold?: boolean; hand?: boolean }`;
    - `Stroke { x0: number; y0: number; x1: number; y1: number; width: number; ink: string }`;
    - `Rose { x: number; y: number; r: number; ink: string }`;
    - `Page { sheets: readonly Sheet[]; strokes?: readonly Stroke[]; roses?: readonly Rose[]; marks?: readonly Mark[] }`.
  - `interface WordsEnv { canvas(w: number, h: number): HTMLCanvasElement | null; fonts(): Promise<unknown>; after(ms: number, fn: () => void): void }`.
  - `NO_CANVAS: WordsEnv` (canvas null, fonts resolved, after a no-op), and `domEnv(): WordsEnv | null` (null without `document`).
  - `FONT_FACES = ['32px "EB Garamond"', 'italic 32px "EB Garamond"']`, `FONT_WAIT_MS = 2000`.
  - `class WordPainter`:
    - `constructor(scale = 1, env: WordsEnv = domEnv() ?? NO_CANVAS)`;
    - `texture: THREE.Texture`, replaced by `setScale`;
    - `get size(): { w: number; h: number }`, which is `DESIGN × scale`;
    - `get painted(): readonly string[]`: the words of the last paint that had words. Each sheet's lines in order, then the marks in order.
    - `get paints(): number`: the paints with words so far;
    - `show(page: Page): void`;
    - `setScale(scale: number): boolean`: true when the texture was replaced;
    - `dispose(): void`.

- [ ] **Step 1: Write the failing tests** in `tests/render/gfx/wordPainter.test.ts`, with this fake environment (a canvas whose context records `fillText`):

```ts
function fakeEnv() {
  const texts: { text: string; x: number; y: number; px: number }[] = [];
  let done: ((yes: boolean) => void) | null = null, timer: (() => void) | null = null;
  const ctx: Record<string, unknown> = { font: '' };
  const px = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(ctx.font))?.[1] ?? 10);
  const rec = new Proxy(ctx, {
    get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: s.length * px() * 0.5 })
      : k === 'fillText' ? (s: string, x: number, y: number) => void texts.push({ text: s, x, y, px: px() }) : () => {}),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  const env: WordsEnv = {
    canvas: (w, h) => ({ width: w, height: h, getContext: () => rec }) as unknown as HTMLCanvasElement,
    fonts: () => new Promise((ok, no) => void (done = (yes) => (yes ? ok(undefined) : no(new Error('no font'))))),
    after: (_ms, fn) => void (timer = fn),
  };
  return { env, texts, fontsIn: () => done?.(true), fontsFail: () => done?.(false), waitOut: () => timer?.() };
}
const settle = (): Promise<void> => new Promise((go) => setTimeout(go, 0));
```

  Tests:
  - **`without a canvas it records the words it would paint, and its texture is a plain one`**:
    - `new WordPainter(1, NO_CANVAS)` shown a page of two sheets (lines `a`, `b`, then `c`) and one mark `M`;
    - `painted` equals `['a', 'b', 'c', 'M']` and `paints` is 1;
    - its `texture.isDataTexture` is true.
  - **`the same page again paints nothing; a changed page repaints`**: show it twice: `paints` is 1. Show one with a changed line: `paints` is 2.
  - **`before the fonts are in, the papers but no words; with them, the words`** (fakeEnv):
    - after `show`: no `texts`, and `paints` is 0;
    - `fontsIn()`, then `await settle()`: `texts` holds every line and mark, and `paints` is 1.
  - **`a font that never comes: the fallback paints the words at the wait's end; the font landing late paints them again`**:
    - `show`, then `waitOut()`: `paints` is 1;
    - `fontsIn()`, then `await settle()`: `paints` is 2.
    - And with `fontsFail()` in place of the wait: `paints` is 1, in the fallback.
  - **`long lines wrap to the sheet and shrink together until they fit, never past its edges`**:
    - one sheet `{ x: 0, y: 0, w: 200, h: 120, pad: 10, tone: '#eee', lines: [{ text: 'Runners run. Your zone is on the Chart House board.', em: 28 }] }`, fonts in;
    - more than one `fillText`, all at the same px, which is ≤ 28;
    - each piece has `x ≥ 10`, `x + width ≤ 190` and `y ≤ 110` (sheet-local coordinates).
  - **`Low halves the canvas: a new texture, the old one freed, the words painted again`**:
    - fonts in and a page shown;
    - `setScale(0.5)` returns true, and `size` is `{ w: 512, h: 256 }`;
    - the old texture heard `dispose`, `texture` is a new object, and `paints` went up by 1;
    - `setScale(0.5)` again returns false.
  - **`disposed, a font landing later paints nothing`**: `show`, `dispose()`, then `fontsIn()` and `await settle()`: no `texts`, and `paints` is 0.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/render/gfx/wordPainter.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `src/render/gfx/wordPainter.ts`.**
  - **Texture:**
    - with a canvas: a `CanvasTexture`, `SRGBColorSpace`, `anisotropy = SET_ANISOTROPY` (`gfx/surfaces`), mipmapped, `ClampToEdgeWrapping`, flipY as three's default (canvas row 0 is v = 1);
    - without one: a 1 × 1 transparent `DataTexture`, and every `show` records at once.
  - **Font wait:**
    - The constructor calls `env.fonts()` and `env.after(FONT_WAIT_MS, …)` at once. State: `waiting` → `in` (resolved) or `fallback` (rejected, or the wait ran out).
    - In `waiting` a paint draws the sheets with no lines or marks, which does not count in `paints`. `in` or `fallback` paints everything.
    - The font resolving after `fallback` paints again.
  - **Changes:** `show` compares `JSON.stringify(page)` with the last; only a change paints. It is called a few times a session, never per frame.
  - **Order of a paint:**
    - clear the canvas to transparent;
    - `setTransform(scale, 0, 0, scale, 0, 0)`;
    - sheets: the paper shape, its nails, its lines;
    - then strokes, roses, marks;
    - `texture.needsUpdate = true`.
  - **A sheet:**
    - It is drawn in its own frame: translated to its top-left, turned by `tilt` about its middle, and clipped to its shape, so no word leaves it.
    - Paper: its tone with a faint darker edge and grain. `torn`: a jagged bottom edge and a corner missing, from a hash of the sheet's x and y, never `Math.random`, so a repaint tears it the same. Nails: iron heads about 4.5 px across with a highlight; 1 at the top middle, 2 at the top corners, 4 at all corners.
    - Lines: flowed from the top with `pad` (default 12) all round, each 1.25 em tall, greedily wrapped by `measureText` to `w − 2·pad`. If they don't fit, every em shrinks together by steps of 0.05 down to a floor of 0.6 of its own size.
    - Text: `textAlign 'left'`, `textBaseline 'alphabetic'`, a centred line given its x by its measure. Font: `${hand ? 'italic ' : ''}${bold ? '700 ' : ''}${em}px "EB Garamond", Georgia, serif`. Ink: `sheet.ink ?? '#2b2520'`.
  - **Marks:** in page coordinates, `textAlign 'center'`, `textBaseline 'middle'`.
  - **Strokes:** round caps.
  - **Rose:** a four-point star with a solid north point.
  - **`setScale`:**
    - on a change, a new canvas and texture at the new size, the old texture disposed, and a repaint of the last page;
    - before the first upload as well (the graphics values come when the mesh joins the scene).
  - **`dispose`:** frees the texture and marks the painter gone, so a font or wait arriving later does nothing.
  - **Header comment:** state G2's contract, the font wait, and that nothing here runs per frame.
- [ ] **Step 4: Run.** Run `npx vitest run tests/render/gfx/wordPainter.test.ts && npm run typecheck`. Expected: PASS; exit 0.
- [ ] **Step 5: Full suite.** Run `npm test`. Expected: PASS.
- [ ] **Step 6: Commit:** "feat(render): words on a mesh: a painter that paints papers and words onto a canvas once its font is in, and records them under tests [wordPainter.ts]", with the trailer lines.

### Task 3: The board built anew

**Files:**
- Modify: `src/render/base/yard.ts:117-127` (`board`), `src/render/base/vec3.ts` (the `Quad` type)
- Test: `tests/render/base/yard.test.ts:185-188` (the board half of the "three papers" test), `:251-257` (the board's slots)

**Interfaces:**
- Produces:
  - `type Quad = readonly [Vec3, Vec3, Vec3, Vec3]` in `vec3.ts`: corners bottom-left, bottom-right, top-right, top-left seen from the front (counter-clockwise from outside);
  - `BOARD_SHEET = { x0: -1.02, x1: 1.02, y0: 1.025, y1: 2.3, z: 0.056, header: 0.3 } as const` in `yard.ts`, in the board prop's frame (x along its front, +z out). It is 2.04 × 1.275 m, aspect 1.6, the top 0.3 m being the header;
  - `boardSheet(): Quad`: those corners in the world (`frameOf(dutyBoard)`).

- [ ] **Step 1: Write the failing tests** in `tests/render/base/yard.test.ts`, replacing the board's half of the "three papers" test with:
  - **`the board: oak posts under a shingled pent roof, a plank backing and a header board, a lantern hook; its papers are painted, not built`**. In the prop's frame:
    - no plaster slot (`meshOf(board, 'plaster')` is undefined);
    - wood reaches above 2.6 m at both posts (|x| within 0.1 of 1.1);
    - the roof: wood above 2.5 m reaches z ≥ 0.35 and |x| ≥ 1.3. Its highest vertex has z < 0 (it falls to the front);
    - the backing's face: wood vertices at z = 0.05 (±1e-6) span x −1.02..1.02 and y 0.95..2.3;
    - the hook: stone-slot vertices of colour `IRON` (0x3a3c3e), above 2.2 m and out to z ≥ 0.25.
  - **`the board's sheet lies 6 mm before its backing, inside the posts, header at the top`**:
    - `boardSheet()` in the prop's frame is (±1.02, 1.025 / 2.3, 0.056) in the order BL, BR, TR, TL;
    - its normal (BR−BL × TL−BL) is +z.
  - In **`each prop wears its own slots`**: `board: ['stone', 'wood']`.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/render/base/yard.test.ts`. Expected: the board tests FAIL.
- [ ] **Step 3: Rebuild `board(s, p)`.** All numbers are in the prop's frame.
  - **Posts:** two oak posts (`OAK`, `PLANK_BAND`), 0.16 square, at x = ±1.1, z = 0, from the ground to 2.72 (under the roof).
  - **Backing:** five planks between the posts (x −1.02..1.02), stacked from y 0.95 to 2.0, each 0.1 deep centred on z = 0 (face at z 0.05), tinted `BOARD` with a small jitter per plank, and each a different plank band.
  - **Header board:** x −1.02..1.02, y 2.0..2.3, the same depth, oak. Its face is painted over by the words (Task 5).
  - **Cap moulding:** y 2.3..2.36, x ±1.08, z −0.07..0.08.
  - **Ledge rail:** at the foot, y 0.92..0.98, z −0.06..0.11.
  - **Pent roof:**
    - a roof board sloping from y 2.78 at z −0.2 down to 2.58 at z 0.42, x ±1.35;
    - over it, four overlapping rows of wood shingles (about 0.225 m wide, 0.025 thick), staggered, with jittered length and tint (darker weathered oak, e.g. 0x9a8670 to 0xb09a80);
    - a brace from each post (y 2.3) up to the roof's front underside.
  - **Lantern hook:** in the stone slot, `IRON`. An arm from the right post's front at y 2.42..2.44 out to z 0.32, and a hook hanging 0.1 m from its end. No lantern, no glass, no light.
  - Keep the triangle count modest (the yard's total stays under 30,000, pinned).
  - The doc comment names the parts and says the papers, the header's letters and the nails are painted (`render/base/words.ts`).
  - Add `boardSheet()`, using `frameOf(BASE_PROPS` `dutyBoard)`.
- [ ] **Step 4: Run.** Run `npx vitest run tests/render/base/yard.test.ts && npm run typecheck`. Expected: PASS (the footprint, ground, slot-set and triangle tests too); exit 0.
- [ ] **Step 5: Full suite.** Run `npm test`. Expected: PASS.
- [ ] **Step 6: Commit:** "feat(render): the duty board is a village notice board: oak posts under a shingled pent roof, a plank backing with a header board and a lantern hook [yard.ts, vec3.ts]", with the trailer lines.

### Task 4: The board's and the Chart House map's page

**Files:**
- Create: `src/render/base/words.ts` (the layout half)
- Modify: `src/render/base/houses.ts:123` (export `MAP_LINES`)
- Test: `tests/render/base/words.test.ts`

**Interfaces:**
- Consumes:
  - `Page`, `Sheet`, `Mark`, `Stroke`, `Rose`, `DESIGN_W` and `DESIGN_H` (Task 2);
  - `DutyBoardWords` and `dutyBoardWords` (Task 1);
  - `SECTORS` (`core/sectors`);
  - `MAP_LINES` and `PARCHMENT` (houses).
- Produces:
  - `BOARD_REGION = { x: 0, y: 0, w: 640, h: 400 }` and `CHART_REGION = { x: 640, y: 0, w: 384, h: 262 }`, in design px;
  - `chartPx(sx: number, sy: number): { x: number; y: number }`: a point on the parchment (metres from its middle, sx right, sy up; the sheet is 1.9 × 1.3 m) in design px;
  - `boardPage(words: DutyBoardWords | null): Page`. With null, the notice paper is blank and the rest is as `dutyBoardWords` gives it.

- [ ] **Step 1: Write the failing tests** in `tests/render/base/words.test.ts`:
  - **`the board's page: the header, today's notice, the duty list, the standing notices`**:
    - `boardPage(dutyBoardWords(7, 'farmer', false))`'s line and mark texts include `'DUTIES'`, `'Day 7.'`, `'Today: Farming with Bram.'`, all six duty rows, every standing line and signature;
    - the notice's sheet has the largest area of the board's papers;
    - exactly one paper is `torn`;
    - every paper has `nails ≥ 1`;
    - there are at least three different tones.
  - **`before the words are told, the notice is blank and the rest stands`**: `boardPage(null)` has the notice sheet with no lines, and still `'DUTIES'`, `'Duties'` and the Chart House words.
  - **`everything stays in its region, and no paper overlaps another or the header`**:
    - for the farmer, free and runner days, each sheet, stroke end, mark and rose lies inside `BOARD_REGION` or `CHART_REGION`;
    - the board's papers' boxes, grown by 4 px for their tilt, overlap neither each other nor the header band (y < 94).
  - **`readable sizes`**, at `BOARD_REGION.w / 2.04` px a metre:
    - the notice's body em is ≥ 0.085 m;
    - the header's mark em is ≥ 0.25 m.
  - **`the chart: its title, the zone letters at their bearings, a compass, and the map's lines`**:
    - a mark `'THE CHART'`;
    - one mark per `SECTORS` letter, at `chartPx(0.62 sin b, 0.36 cos b)` (±0.5 px) with `b = id × 60°`;
    - A is the highest letter and D the lowest, with B and C to the right of the middle and E and F to its left, so A is at the top and the rest go clockwise;
    - a rose and a mark `'N'`;
    - one stroke per `MAP_LINES` entry, at `chartPx` of its ends;
    - a parchment sheet covering `CHART_REGION` exactly, with no tilt.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/render/base/words.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the layout in `src/render/base/words.ts`.** The board region is 640 × 400 px for the sheet's 2.04 × 1.275 m (313.7 px a metre). Sheets, in this order:

  | Sheet | x, y, w, h (px) | tone | tilt | torn | nails | lines |
  |---|---|---|---|---|---|---|
  | header | 0, 0, 640, 94 | `#3a2d22` (dark stain, faint grain) | 0 | no | 0 | none (its word is a mark) |
  | notice | 20, 110, 250, 272, pad 16 | `#f2ead5` | −0.012 | no | 2 | `notice[0]` em 34 bold; `notice[1]` em 28 |
  | duty list | 284, 114, 164, 236, pad 12 | `#e9dfc4` | 0.008 | no | 2 | `Duties` em 22 bold centre; rows em 17 |
  | standing 1 | 462, 108, 162, 132, pad 10 | `#d6c49a` (old) | 0.035 | yes | 1 | its lines, em 16, hand |
  | standing 2 | 464, 252, 160, 128, pad 10 | `#ede4cb` | −0.02 | no | 2 | its lines, em 16, hand |
  | parchment | `CHART_REGION`, pad 0 | `#d8c9a0` (`PARCHMENT`) | 0 | no | 4 | none |

  - **Marks:**
    - `DUTIES` at (320, 47), em 84, bold, ink `#efe4c8` (cream paint);
    - `THE CHART` at `chartPx(0, 0.575)`, em 20, bold;
    - each zone letter at `chartPx(0.62 sin b, 0.36 cos b)` with `b = id × 60°`, em 26, bold;
    - `N` at `chartPx(−0.72, −0.575)`, em 14, bold.
    - The chart's ink is `#3a3026`.
  - **Strokes:** each `MAP_LINES` entry, width 3, at `chartPx` of its ends.
  - **Rose:** at `chartPx(−0.82, −0.575)`, r 10.
- [ ] **Step 4: Run.** Run `npx vitest run tests/render/base/words.test.ts && npm run typecheck`. Expected: PASS; exit 0.
- [ ] **Step 5: Full suite.** Run `npm test`. Expected: PASS.
- [ ] **Step 6: Commit:** "feat(render): the duty board's and the Chart House map's page: today's notice, the duty list, the standing notices, the chart's title, zone letters and compass [words.ts, houses.ts]", with the trailer lines.

### Task 5: The words join the base, at 29 calls

**Files:**
- Modify: `src/render/base/words.ts` (the mesh), `src/render/base/houses.ts:397-404` (`mapBoard`'s ink boxes go; `chartSheet()`), `src/render/base/compose.ts:23-76`, `src/render/base.ts:651-685` (`BaseProps`)
- Test: `tests/render/base/words.test.ts`, `tests/render/base/houses.test.ts`, `tests/render/base/compose.test.ts:32-45`, `tests/render/base.test.ts`

**Interfaces:**
- Consumes:
  - `boardSheet()` and `Quad` (Task 3);
  - `boardPage`, `BOARD_REGION` and `CHART_REGION` (Task 4);
  - `WordPainter` and `WordsEnv` (Task 2).
- Produces:
  - `CHART_SHEET_Z = 0.095` and `chartSheet(): Quad` in `houses.ts`. The parchment's corners (`MAP_U ± 0.95`, `MAP_Y ± 0.65`) in the Chart House front wall's frame (`faceFrame(frameOf(p), 'front', W, D)`), 5 mm over the parchment's face, in the world.
  - In `words.ts`:
    - `class BaseWords extends THREE.Mesh { readonly painter: WordPainter; show(words: DutyBoardWords): void; dispose(): void }`;
    - `buildBaseWords(env?: WordsEnv): BaseWords`.
  - `BaseLook.words: BaseWords` (`compose.ts`), and `BASE_CALLS_HIGH = 29`.
  - `BaseProps.showDutyBoard(words: DutyBoardWords): void` (`render/base.ts`).

- [ ] **Step 1: Write the failing tests.**
  - In `tests/render/base/words.test.ts`:
    - **`one mesh of two quads on the board's sheet and the Chart House's parchment, mapping their regions`**:
      - `buildBaseWords()` is named `'baseWords'`, with 8 positions equal to `boardSheet()` then `chartSheet()`;
      - its UVs are the regions' (u = x / 1024, v = 1 − y / 512): the board's in [0, 0.625] × [0.21875, 1], the chart's in [0.625, 1] × [1 − 262/512, 1].
    - **`one draw, no shadow cast, a lit material left unpatched`**:
      - `drawCost(mesh)` is `{ draws: 1, casting: 0 }`;
      - `receiveShadow` is true;
      - the material is a `MeshStandardMaterial` with `alphaTest` 0.5, no `onBeforeCompile`, and `map === painter.texture`.
    - **`it paints the header and the chart from its build, and today's words when shown, once`**:
      - right after the build, `painter.painted` holds `'DUTIES'` and `'THE CHART'`;
      - after `show(dutyBoardWords(3, 'cook', false))`, it holds `'Day 3.'`; showing the same words again leaves `paints` unchanged.
    - **`Texture quality low paints at 512 × 256, high at 1024 × 512, and compiles nothing`** (Review Focus 3):
      - `tell(mesh, LOW)` gives `painter.size` `{ w: 512, h: 256 }`, with `material.map === painter.texture`;
      - the old texture heard `dispose`;
      - `material.version` is unchanged;
      - `tell(mesh, HIGH)` puts it back.
  - In `tests/render/base/houses.test.ts`, **`the Chart House map's words lie 5 mm over its parchment`**: `chartSheet()` in the house's frame has x {1.65, 3.55}, y {1.1, 2.4}, z = d/2 − 0.1 + 0.095, ordered BL, BR, TR, TL.
  - In `tests/render/base/compose.test.ts`:
    - the ledger test: `BASE_CALLS_HIGH` is 29, `draws ≤ 19`, `casting ≤ 8`;
    - Low: `draws ≤ 18`;
    - add **`the base's words are its own mesh, drawn and not casting`**: `look.getObjectByName('baseWords')` has `castShadow` false, and `look.words` is it;
    - add **`a second base paints its own words`** (Review Focus 5): two `composeBase` on one `Surfaces` have different `words.painter.texture`s, and `show` on one leaves the other's `paints` alone.
  - In `tests/render/base.test.ts`: **`showDutyBoard paints the day's words on the board`**: `buildBase(makeTextures()).showDutyBoard(dutyBoardWords(4, null, false))`, then the `baseWords` mesh's `painter.painted` contains `'Day 4.'` and `'No duty today.'`.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/render/base tests/render/base.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - **`houses.ts`:**
    - `mapBoard` keeps the dark frame and the parchment, and drops the `MAP_LINES` ink boxes (and `INK` if unused): the lines are painted now.
    - Its comment says so.
    - Add `chartSheet()`.
  - **`words.ts`, `BaseWords`:**
    - **Geometry:** `position`, `normal` (each quad's own, from its corners), `uv` and index `[0,1,2, 0,2,3, 4,5,6, 4,6,7]`, with the bounds computed.
    - **Material:** `MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.9, metalness: 0 })`. The papers are opaque and the gaps between them cut out, so the real backing shows.
    - **Shadows:** `castShadow = false`, `receiveShadow = true`.
    - **Graphics:** `makeAware(mesh, { graphics: (v) => { if (painter.setScale(v.textures === 'low' ? 0.5 : 1)) material.map = painter.texture; } })`. Never `needsUpdate` on the material: the map stays a map, so the program stays.
    - It shows `boardPage(null)` at build.
    - `show(words)` is `painter.show(boardPage(words))`.
    - `dispose()` frees the painter, geometry and material.
  - **`compose.ts`:**
    - build it and add it to the look;
    - `BaseLookGroup` carries it as `words`;
    - `BASE_CALLS_HIGH = 29`, with the ledger comment gaining "the board's and the Chart House's words (1, casting none)".
  - **`render/base.ts`:** `showDutyBoard(words)` → `this.look.words.show(words)`.
- [ ] **Step 4: Run.** Run `npx vitest run tests/render tests/dev/baseExhibits.test.ts && npm run typecheck`. Expected: PASS; exit 0.
- [ ] **Step 5: Full suite.** Run `npm test`. Expected: PASS.
- [ ] **Step 6: Commit:** "feat(render): the base's words are one mesh on one canvas texture, painted on the duty board and the Chart House map; the base's budget goes to 29 calls [words.ts, houses.ts, compose.ts, base.ts]", with the trailer lines.

### Task 6: The reading panel

**Files:**
- Modify: `src/ui/chartBoard.ts:140-203`, `src/ui/styles/05-panels.css` (after `.chart-board-line`), `src/game/gameUi.ts` (`walkedOffBoard` ~131, `openBoard` ~311, `stepMap` ~378-397), `src/dev/uiGalleryFixtures.ts` (~575, a screen)
- Test: `tests/ui/chartBoard.test.ts`, `tests/game/gameUi.test.ts`

**Interfaces:**
- Consumes: `DutyBoardWords` and `DUTY_BOARD_FACE` (Task 1).
- Produces:
  - `CHART_TITLE = 'The Chart House board'` and `DUTY_TITLE = 'The duty board'`;
  - `ChartBoardPanel.openDuty(words: DutyBoardWords): void`;
  - `walkedOffDutyBoard(x: number, z: number): boolean`: past `CONFIG.DUTIES.reach + BOARD_WALK_OFF` from `DUTY_BOARD_FACE`;
  - `GameUi.openDutyBoard(words: DutyBoardWords): void`.

- [ ] **Step 1: Write the failing tests.**
  - In `tests/ui/chartBoard.test.ts` (the `El` fake), **`the duty board's panel shows its papers; the Chart House board after it shows only its own`**:
    - `panel.openDuty(dutyBoardWords(7, 'farmer', false))`: the texts include `'The duty board'`, `'Day 7.'`, `'Today: Farming with Bram.'`, `'Duties'`, `'Herding: Fen'`, `'— Rook'`; the root's `className` contains `duty-board`; `isOpen` is true;
    - then `panel.open(['No new locks.'])`: the title is `'The Chart House board'`, `'Day 7.'` is gone, and the `className` no longer contains `duty-board`.
  - In `tests/game/gameUi.test.ts`, give the fake `Board` an `openDuty(w)` that records `w`, sets `isOpen` and counts `opened`. Then:
    - **`walking off the duty board puts it away; standing at it keeps it`**: `walkedOffDutyBoard` at 0, at `reach`, at `reach + 1 − 0.01` is false; at `reach + 1 + 0.01` it is true, on six bearings round `DUTY_BOARD_FACE`.
    - **`the duty board opens on its words, and a walk off closes it`**:
      - `ui.openDutyBoard(w)`: `board.duty` is `w`;
      - `stepMap` with the player at `DUTY_BOARD_FACE`: still open;
      - with the player 4 m off: closed.
    - **`an open duty board is never swapped for the Chart House board at the map tick`** (Review Focus 4): with `boardUi()` and the player standing at `DUTY_BOARD_FACE` (so no walk-off closes it), call `openDutyBoard`, then `stepMap` at a tp whose board view turns over (nightfall). `board.opened` is still 1, `board.duty` is still `w`, and `isOpen` is true.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/ui/chartBoard.test.ts tests/game/gameUi.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`ChartBoardPanel`:**
    - keep the title element;
    - `open(lines)` sets `CHART_TITLE` and `className = 'chart-board'`;
    - `openDuty(words)` sets `DUTY_TITLE` and `className = 'chart-board duty-board'`. Its list holds papers:
      - a `div.chart-board-paper.chart-board-notice` of `chart-board-line`s for `words.notice`;
      - a `div.chart-board-paper` with a `div.chart-board-paper-head` "Duties" and a line per `words.duties`;
      - one `div.chart-board-paper.chart-board-hand` per standing notice.
    - Both share the fit loop (move it to a private `fit()`).
  - **CSS** (`05-panels.css`, from the existing tokens):
    - `.chart-board-paper`: `--c-paper` ground, a little padding and margin, a soft shadow;
    - `.chart-board-notice`: about 1.25 em;
    - `.chart-board-hand`: italic;
    - `.chart-board-paper-head`: small caps-spaced, as `.chart-board-title`.
    - Touch and compact rules apply as they stand (`.chart-board` is unchanged).
  - **`GameUi`:**
    - a private `reading: 'chart' | 'duty'`;
    - `openBoard` sets `'chart'`;
    - `openDutyBoard` sets `'duty'` and `boardShown = null`, calls `board.openDuty(words)` and hides the mini map, as `openBoard` does;
    - `stepMap`'s walk-off uses `walkedOffDutyBoard` while reading the duty board;
    - the night's refresh (~395) runs only while reading the Chart House board.
  - **Gallery:** `runScreen('duty-board', 'day', 'base', 'both', …)` opens `l.board.openDuty(dutyBoardWords(s.tp.day, 'woodcutter', false))` and draws the run as the `board` screen does.
- [ ] **Step 4: Run.** Run `npx vitest run tests/ui tests/game/gameUi.test.ts && npm run typecheck`. Expected: PASS; exit 0.
- [ ] **Step 5: Full suite.** Run `npm test`. Expected: PASS.
- [ ] **Step 6: Commit:** "feat(ui): E at the duty board opens its papers to read, in the Chart House board's panel [chartBoard.ts, gameUi.ts, 05-panels.css, uiGalleryFixtures.ts]", with the trailer lines.

### Task 7: The duties tell the board

**Files:**
- Modify: `src/game/duties.ts` (`DutyHost` ~141-164, `use` ~248-252, `draw` ~398-403), `src/game/Game.ts:503-506`
- Test: `tests/game/duties.test.ts` (the rig ~28-104 and new tests), `tests/game/game.test.ts`

**Interfaces:**
- Consumes:
  - `dutyBoardWords` and `noticeLine` (Task 1);
  - `BaseProps.showDutyBoard` (Task 5);
  - `GameUi.openDutyBoard` (Task 6).
- Produces, on `DutyHost`:
  - `boardWords(w: DutyBoardWords): void`: the board's words changed (Game: `this.base.showDutyBoard(w)`);
  - `readBoard(w: DutyBoardWords): void`: E at the board (Game: `this.ui.openDutyBoard(w)`).

- [ ] **Step 1: Write the failing tests** in `tests/game/duties.test.ts`. The rig's host records `boards: DutyBoardWords[]` and `reads: DutyBoardWords[]`, and the rig gains `setDay(d)` (`tp = { day: d, phase: 'day', t: 100 }`).
  - **`nothing is told before the first step`**: `sys.draw()` on a fresh rig leaves `boards` empty.
  - **`the board is told its words once a day, and again only when they change`**:
    - after `frame({}, null)` ×5 on day 1: `boards` has length 1, and `boards[0]` equals `dutyBoardWords(1, 'farmer', false)`;
    - after `setDay(2)` and one frame: length 2, and `boards[1].notice[0]` is `'Day 2.'`.
  - **`E at the board reads it: the toast as before, and its papers`**:
    - the toast is `'Today: Farming with Bram.'`;
    - `reads` equals `[dutyBoardWords(1, 'farmer', false)]`;
    - `boards` did not grow: knowing the duty changes nothing painted.
  - **`a runner day's board says to run, painted and read alike`**: with `runsToday = (d) => d === 1`, `boards.at(-1)!.notice[1]` and `reads[0].notice[1]` are both `RUNNER_BOARD`.
  - In `tests/game/game.test.ts`, **`the duty board's words are on the base's board from the first frames of play`**: after `r.tick(0); r.tick();`, `(g as unknown as { base: THREE.Object3D }).base.getObjectByName('baseWords')`'s `painter.painted` contains `` `Day ${g.clock.timePoint().day}.` ``.
- [ ] **Step 2: Run to fail.** Run `npx vitest run tests/game/duties.test.ts tests/game/game.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`DutySystem.draw()`** ends with a private `tellBoard()`:
    - nothing while `this.day === 0`;
    - otherwise it compares `this.day`, `this.duty` and `this.runsToday(this.day)` with three fields it keeps (`toldDay`, `toldDuty`, `toldRunner`), and only on a change sets them and calls `host.boardWords(dutyBoardWords(…))`.
    - It makes nothing on a frame with no change.
  - **`use()`** on the board: computes `runner = this.runsToday(day)` once, toasts `noticeLine(duty, runner)` and calls `host.readBoard(dutyBoardWords(day, duty, runner))`.
  - **`Game.ts`:** the `DutySystem` host gets `boardWords: (w) => this.base.showDutyBoard(w)` and `readBoard: (w) => this.ui.openDutyBoard(w)`.
  - **Class comment:** the board is told its words on the draw after a change, and read close on E.
- [ ] **Step 4: Run.** Run `npx vitest run tests/game && npm run typecheck`. Expected: PASS; exit 0.
- [ ] **Step 5: Full suite.** Run `npm test`. Expected: PASS.
- [ ] **Step 6: Commit:** "feat(game): the duties tell the board its words when they change and open its papers on E [duties.ts, Game.ts]", with the trailer lines.

### Task 8: Shots, frame time, gate, smoke and the PR

Done by the controller.

**Files:**
- Modify: `src/dev/shots.ts` (a `BOARD_VIEWS` block), `tests/dev/shots.test.ts`

- [ ] **Step 1: Add three views.**
  - `BOARD_VIEWS = ['board-near', 'board-far', 'chart-map'] as const`, added to `ShotName` and appended to `SHOTS`. Pin it in `tests/dev/shots.test.ts`: `SHOTS` ends with `BOARD_VIEWS`, and every name is unique.
  - All three are in the afternoon, built from `BASE_PROPS` and `toWorld` only, so the same diff applies at e057f764:
    - **board-near:** standing at `toWorld(dutyBoard, 0, d/2 + 2.5)`, facing `toWorld(dutyBoard, 0, d/2)`, pitch 0;
    - **board-far:** the same from 15 m, pitch 0.03;
    - **chart-map:** standing at `toWorld(chartHouse, 2.6, d/2 + 4)` (houses.ts `MAP_U`), facing the map.
  - Commit: "test(dev): board-near, board-far and chart-map shots [shots.ts]", with the trailer lines.
- [ ] **Step 2: Before.**
  - Export e057f764 with `git archive` into the session scratchpad, apply Step 1's `src/dev/shots.ts` diff with `git apply`, and symlink `node_modules`.
  - From the export, run `arch -arm64 node scripts/shots.mjs --out <scratch>/before --presets low,medium,high --port 5198 --only board-near,board-far,chart-map,base-afternoon,base-dusk --query env=held`.
  - Then run `board-near,board-far` again with `--query 'env=held&view=third'`.
- [ ] **Step 3: After.** The same two runs from this branch, `--port 5197`, into `<scratch>/after`. Check them:
  - **board-near** (third person): the notice is readable;
  - **board-far:** "DUTIES" is readable;
  - **chart-map:** the title and letters read.
- [ ] **Step 4: The reading panel's pictures.** Run `node scripts/ui-shots.mjs --out <scratch>/ui --port 5197 --only duty-board,board --sizes 1440x900,844x390t`.
- [ ] **Step 5: Low frame time.**
  - Run `PORT=5198 arch -arm64 scripts/bench.sh low` from the export and `PORT=5197 arch -arm64 scripts/bench.sh low` from the branch, alternated A, B, A, B in one session (Low holds the sky's light). The owner must not be gaming.
  - Pass when the base scenes' mean frame time is ≤ the export's × 1.01: the board's 1%, with part 1's 0% before it.
  - Write both numbers in the PR.
- [ ] **Step 6: Full gate.** Run `npm run typecheck && npm test && npm run build`. Expected: exit 0.
- [ ] **Step 7: Browser smoke** of the production build:
  - Serve `dist` with `npx vite preview --port 5195 --strictPort` and drive it in headless Chrome under `arch -arm64`, on a throwaway profile, using save slot 3 only. Never port 5391, never `/usr/local/bin/timeout`.
  - Play a new game and walk to the board.
  - The board shows the header and the notice's words.
  - E toasts today's line and opens "The duty board" with `Day 1.`; Esc closes it.
  - The Chart House map shows its title and letters.
  - The console shows no errors.
- [ ] **Step 8: The PR.**
  - Push `feat/duty-board` and open a PR to `main`, titled "Duty board: real words on a village notice board (base detail, part 2)".
  - The body carries:
    - what changed, and the budget 28 → 29;
    - the Low numbers;
    - the before/after shots and panel pictures;
    - the rulings below;
    - the attribution lines.
  - The PR also carries the spec and this plan.
  - Send the owner the pictures and ask to merge. Do not merge.
  - After a merge, watch `main`'s deploy go green, then tell the beta session that `yard.ts`'s board, `houses.ts`'s map board, `compose.ts` (`words`, 29 calls) and `game/duties.ts`'s host changed.

---

## Rulings on the spec (for the ledger)

1. **"One quad"** became one mesh of two quads (the board's sheet and the Chart House parchment) on one material: one draw, as the spec's cost says.
2. **The header's "DUTIES"** is painted cream on a dark-stained signboard band, opaque, in the board's region. Letters cut out on bare wood would erode under mipmapping and alpha test before 15 m.
3. **The Chart House region** is opaque: parchment, its map lines, title, letters and compass are all painted. The old 4 cm ink boxes leave `houses.ts`; the parchment and frame stay geometry. This avoids the same erosion.
4. **Repaint triggers.** "The duty state" is read as the notice's inputs: the day, today's duty and a runner day. Knowing the duty (E) changes nothing painted, since the board is public. E still marks it known and opens the panel. Fonts and a Texture quality change also repaint.
5. **"Paints only after the font has loaded"**: the papers paint blank at once, and the words wait for the font up to `FONT_WAIT_MS` (2 s), then come in the fallback, and paint again when the font lands.
6. **"512 × 256 on Low"** follows the Texture quality setting, which Low sets to low. It switches in play with a new texture and no compile.
7. **Papers:**
   - four papers: notice, duty list, and two standing notices, the old torn one among them;
   - the nails are painted;
   - the lantern hook carries no lantern (no glass, no light).
8. **The duty list** follows `BOARD_DUTIES`' order, not the spec's example order.
9. **The notice paints `Day N.`** above the toast's line. The toast itself is unchanged (pinned tests).
10. **The reading panel is the Chart House board's panel** opened on the duty board's papers. Every rule that closes, hides or waits on `ui.board` holds with no new element. It closes on a walk off its own reach.
11. **The board is read by day and dusk only**, as today: the board's anchor is offered only then.

## Self-Review

- **Spec coverage:**
  - place and look: Task 3;
  - words: Tasks 1 and 4;
  - repaint: Tasks 2 and 7;
  - close-up panel: Tasks 6 and 7;
  - Chart House words: Tasks 4 and 5;
  - cost and 29 calls: Task 5;
  - readability: Task 4 (sizes) and Task 8 (shots);
  - tests ("three papers" pin, recorded words): Tasks 3 and 5;
  - G2: Task 2;
  - Low share, gate, smoke and PR: Task 8.
- **Names:** `boardSheet`/`chartSheet`, `BaseWords`/`buildBaseWords`, `boardPage`, `dutyBoardWords`, `openDuty`/`openDutyBoard` and `showDutyBoard` are used alike in every task that names them.
