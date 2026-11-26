# Real-world graphics, stage 0: the safety net and the Graphics settings — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three-button Graphics row with Steam-style graphics settings (Auto that tests the computer, presets Low to Ultra, Custom, individual settings) and a safety net (pixel budgets, keep-it-smooth, context-loss recovery, crash-safe start, Chrome checks, a benchmark), all running on today's look.

**Architecture:** Pure, Node-tested modules in `src/render/gfx/` decide everything: the settings model and presets, pixel budgets, the Auto verdict, keep-smooth steps and the crash flag. A `GraphicsController` owns the saved settings plus this session's automatic changes, and applies them to the scene through one `SceneKit.applyGraphics`. Browser-only parts are thin: the probe, the context guard, and the menus. Hooks into files the story session also edits stay to a few call sites (design §9).

**Tech Stack:** TypeScript, three.js 0.187 (`WebGLRenderer`), Vite, vitest (Node environment).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` (§3, §6, §7, §8 stage 0, §9, §11).

## Global Constraints

- Work only in `.worktrees/gfx` on `gfx/real-world`. Never touch the main checkout or `lane/*` branches. Never merge into `design/the-living-maze`, never merge to `main`, never push. When a task that edits a hot file is committed, send its SHA to `desktop-3a` (SendMessage).
- **Hot files:** these are safe now: `src/main.ts`, `src/render/scene.ts`, `src/render/quality.ts`, `src/game/nightFlow.ts`, `src/game/runControl.ts`, `src/ui/menus.ts`, and `src/ui/styles.css` except every `.dialogue-*` rule. **`src/game/Game.ts` is untouched until desktop-3a pings that lane AB is in design (Task 11).** `render/base.ts` and the other render builders are not touched in stage 0.
- **Never read, write or clear localStorage save slots 1 and 2** (`shiftwall.save.v2.slot1`, `…slot2`). Tests use in-memory `KV` fakes. Browser runs use a throwaway Chrome profile and slot 3 only. The only keys this work creates are `shiftwall.graphics.v1` and `shiftwall.gfxstart.v1`. `shiftwall.settings.v1`'s `quality` field is read but never written by new code.
- `src/core` and `src/people` stay pure (`tests/purity.test.ts`). Modules under `src/render/gfx/` named as pure in a task import no `three` and no DOM, so Node can test them.
- No new dependencies. No new binary assets. Vite's `chunkSizeWarningLimit` (1000) is not raised.
- three.js stays 0.187 with `WebGLRenderer`. One renderer per session (R19): Smoothing changes take effect on restart.
- Presets (design §6.1). Pixel budgets are **1.0 / 2.2 / 4.0 / 8.0 M pixels** for Low / Medium / High / Ultra.
- Shadow levels: off 0; low 1024 px with radius 1; medium 2048 / 1; high 2048 / 2; ultra 4096 / 2.
- Keep-smooth order: `ao → shadows → grass → detail → glow → fx`. Steps last for the session only. Effects are never raised automatically.
- Copy is plain, in the game's voice, and fixed by the tests below.
- Nothing called every frame (`GraphicsController.frame`, `drawDue`, `KeepSmooth.frame`, the FPS counter's tick) allocates objects or arrays. Reuse fields, so Chrome's garbage collector never pauses play (design §7.6).
- `npm test` and `npm run typecheck` pass at every commit. Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74ZrQnDowSNds9JRYd
  ```

## Review Focus

1. **Corrupt, partial or foreign JSON under `shiftwall.graphics.v1`, or storage blocked (`kv` null).** Load falls back to sensible settings and never throws, and a blocked save reports false. → Task 1.
2. **Moving the window to another monitor, resizing it, or rotating a phone mid-run.** The pixel budget is recomputed from the new size and pixel ratio on every resize, never from stale numbers. → Tasks 2 and 7.
3. **Clicking New Game while the Auto test is still running.** The test stops cleanly, the renderer gets its size and pixel ratio back, and the run uses the device fallback preset. → Tasks 3 and 8.
4. **A frame cap the game can't beat** (iOS Low Power Mode, Chrome Energy Saver at 30 fps, or the player's own 30 limit). No effect is ever stepped down because of the cap. → Task 4.
5. **A tab hidden for minutes, then shown.** One huge frame doesn't count as a slow window, and nothing steps down. → Task 4.

---

### Task 1: The graphics settings model, presets and storage (pure)

**Files:**
- Create: `src/render/gfx/settings.ts`
- Test: `tests/render/gfx/settings.test.ts`

**Interfaces:**
- Consumes: `KV`, `QualitySetting` (types) from `src/core/save.ts`; `Tier` (type) from `src/render/quality.ts`; `CONFIG.QUALITY.tabletShortSide`.
- Produces:
  ```ts
  export type Preset = 'low' | 'medium' | 'high' | 'ultra';
  export type Choice = 'auto' | Preset | 'custom';
  export type ShadowLevel = 'off' | 'low' | 'medium' | 'high' | 'ultra';
  export interface GraphicsValues {
    pixelBudget: number; dynamicRes: boolean; resScale: number; fpsLimit: 30 | 60 | 0; shadows: ShadowLevel;
    ao: boolean; grass: 'short' | 'normal' | 'dense'; detail: 'near' | 'medium' | 'far'; glow: boolean;
    textures: 'low' | 'high'; smoothing: boolean; fx: 'low' | 'high'; faces: number; autoSmooth: boolean; showFps: boolean;
  }
  export type SettingKey = Exclude<keyof GraphicsValues, 'pixelBudget'>;
  export interface AutoRecord { renderer: string; preset: Preset; measured: { preset: Preset; ms: number }[] }
  export interface GraphicsSettings {
    choice: Choice; values: GraphicsValues; auto: AutoRecord | null; firstRunDone: boolean;
    smoothStreak: number; steppedLastSession: boolean;
  }
  export interface Device { touch: boolean; shortSide: number }
  export const GRAPHICS_KEY = 'shiftwall.graphics.v1';
  export const AVAILABLE: ReadonlySet<SettingKey>; // stage 0: dynamicRes, resScale, fpsLimit, shadows, smoothing, autoSmooth, showFps
  export function isPhone(d: Device): boolean;
  export function presetValues(p: Preset, d: Device): GraphicsValues;
  export function loadGraphics(kv: KV | null, d: Device, legacy: QualitySetting, autoPreset: Preset): GraphicsSettings;
  export function saveGraphics(kv: KV | null, s: GraphicsSettings): boolean;
  export function choose(s: GraphicsSettings, c: Choice, d: Device, autoPreset: Preset): GraphicsSettings;
  export function setValue<K extends SettingKey>(s: GraphicsSettings, k: K, v: GraphicsValues[K]): GraphicsSettings;
  export function presetOf(s: GraphicsSettings, autoPreset: Preset): Preset; // auto → autoPreset; custom → by legacyTier
  export function presetBelow(p: Preset): Preset; // ultra→high→medium→low→low
  export function lowerOne(s: GraphicsSettings, d: Device, autoPreset: Preset): GraphicsSettings; // choose(presetBelow(presetOf(s)))
  export function legacyTier(v: GraphicsValues): Tier; // shadows off|low → 'low', medium → 'medium', high|ultra → 'high'
  ```

- [ ] **Step 1: Write the failing tests**

```ts
const desk: Device = { touch: false, shortSide: 1080 }, phone: Device = { touch: true, shortSide: 390 };
const mem = (init: Record<string, string> = {}): KV & { data: Record<string, string> } => { /* get/set/remove over data */ };

test('presets match the design table', () => {
  expect(presetValues('low', desk)).toMatchObject({ pixelBudget: 1.0, dynamicRes: true, fpsLimit: 60, shadows: 'low', ao: false, grass: 'short', detail: 'near', glow: false, textures: 'low', smoothing: false, fx: 'low', faces: 8, autoSmooth: true });
  expect(presetValues('medium', desk)).toMatchObject({ pixelBudget: 2.2, shadows: 'medium', ao: false, grass: 'normal', detail: 'medium', glow: true, textures: 'high', smoothing: false, faces: 15 });
  expect(presetValues('high', desk)).toMatchObject({ pixelBudget: 4.0, shadows: 'high', ao: true, detail: 'far', smoothing: true, faces: 25 });
  expect(presetValues('ultra', desk)).toMatchObject({ pixelBudget: 8.0, dynamicRes: false, fpsLimit: 0, shadows: 'ultra', grass: 'dense', autoSmooth: false, faces: 40 });
});
test('Low on a phone: no shadows and a 30 fps limit', () => {
  expect(presetValues('low', phone)).toMatchObject({ shadows: 'off', fpsLimit: 30 });
});
test('first start reads the old Graphics row once: high → High, low → Low, auto → Auto', () => {
  expect(loadGraphics(mem(), desk, 'high', 'medium').choice).toBe('high');
  expect(loadGraphics(mem(), desk, 'low', 'medium').choice).toBe('low');
  const a = loadGraphics(mem(), desk, 'auto', 'medium');
  expect(a.choice).toBe('auto');
  expect(a.values).toEqual(presetValues('medium', desk));
  expect(a.firstRunDone).toBe(false);
});
test('save and load round-trip; Auto follows the current auto preset on load', () => { /* save choice auto at medium, load with autoPreset 'high' → values = high */ });
test('Review Focus 1: corrupt, partial or foreign JSON never throws', () => {
  for (const raw of ['{', 'null', '[]', '"x"', '{"choice":"turbo"}', '{"choice":"custom","values":{"shadows":"giant","resScale":7}}'])
    expect(() => loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'auto', 'medium')).not.toThrow();
  const s = loadGraphics(mem({ [GRAPHICS_KEY]: '{"choice":"custom","values":{"shadows":"giant","resScale":7}}' }), desk, 'auto', 'medium');
  expect(s.values.shadows).toBe('medium');   // bad field → the medium preset's
  expect(s.values.resScale).toBe(1);         // out of 0.5..1 → the preset's
  expect(loadGraphics(null, desk, 'auto', 'low').values).toEqual(presetValues('low', desk));
  expect(saveGraphics(null, s)).toBe(false);
});
test('changing one setting makes the choice Custom and keeps the rest', () => {
  const s = setValue(choose(loadGraphics(mem(), desk, 'auto', 'high'), 'high', desk, 'high'), 'shadows', 'low');
  expect(s.choice).toBe('custom');
  expect(s.values).toEqual({ ...presetValues('high', desk), shadows: 'low' });
});
test('lowerOne: Ultra→High→Medium→Low→Low; Auto lowers from the auto preset; Custom from its tier', () => { /* … */ });
test('legacyTier maps shadows to the old tiers', () => { /* off|low → low, medium → medium, high|ultra → high */ });
test('only stage 0 settings are shown', () => {
  expect([...AVAILABLE].sort()).toEqual(['autoSmooth', 'dynamicRes', 'fpsLimit', 'resScale', 'shadows', 'showFps', 'smoothing']);
});
```

- [ ] **Step 2: Run them and see them fail**
  Run: `npx vitest run tests/render/gfx/settings.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/render/gfx/settings.ts`**
  Validation is per field, against the allowed values. Anything else takes the value from the choice's preset (Custom falls back to Medium). `resScale` must be within 0.5–1, in 0.05 steps. `choose` stores the preset's values; `'custom'` keeps the current values. JSON is wrapped in try/catch, and `saveGraphics` returns false on a null kv or when `setItem` throws.
- [ ] **Step 4: Run them and see them pass**
  Run: `npx vitest run tests/render/gfx/settings.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(gfx): graphics settings model, presets and their own storage key`

### Task 2: Pixel budgets (pure)

**Files:**
- Create: `src/render/gfx/budget.ts`
- Test: `tests/render/gfx/budget.test.ts`

**Interfaces:**
- Produces: `export function pixelRatioForBudget(cssW: number, cssH: number, dpr: number, budgetMpx: number, scale: number): number`. It returns `max(0.5, min(dpr, sqrt(budgetMpx·1e6 / max(1, cssW·cssH)))) × scale`.

- [ ] **Step 1: Write the failing tests**

```ts
test('the user\'s Dell at full screen on High draws at about 0.79', () =>
  expect(pixelRatioForBudget(3360, 1890, 2, 4.0, 1)).toBeCloseTo(0.794, 3));
test('1080p on High: under the screen ratio, so the budget decides', () =>
  expect(pixelRatioForBudget(1920, 1080, 2, 4.0, 1)).toBeCloseTo(1.389, 3));
test('a small window never draws above the screen\'s own ratio', () =>
  expect(pixelRatioForBudget(800, 600, 2, 8.0, 1)).toBe(2));
test('dynamic resolution scales the result', () =>
  expect(pixelRatioForBudget(1920, 1080, 1, 4.0, 0.7)).toBeCloseTo(0.7, 5));
test('never below 0.5 however big the window', () =>
  expect(pixelRatioForBudget(7680, 4320, 2, 1.0, 1)).toBe(0.5));
test('Review Focus 2: a zero-size container (mid-resize) never divides by zero', () =>
  expect(Number.isFinite(pixelRatioForBudget(0, 0, 2, 4.0, 1))).toBe(true));
```

- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run tests/render/gfx/budget.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(gfx): pixel budgets per preset`

### Task 3: Auto — reading the graphics chip and picking a preset (pure)

**Files:**
- Create: `src/render/gfx/auto.ts`
- Test: `tests/render/gfx/auto.test.ts`

**Interfaces:**
- Consumes: `Preset`, `Device`, `AutoRecord`, `isPhone` (Task 1).
- Produces:
  ```ts
  export type ChipClass = 'software' | 'integrated' | 'apple' | 'discrete' | 'unknown';
  export function classifyRenderer(s: string): ChipClass;
  export function chipName(s: string): string;
  export function fallbackPreset(chip: ChipClass, d: Device): Preset;   // software|phone → low; tablet|integrated → medium; else high
  export function autoCap(chip: ChipClass): Preset;                     // software → low; integrated → medium; else high (Auto never picks Ultra)
  export const FRAME_FIT_MS: number;                                    // 1000 / 55
  export const GPU_FIT_MS = 12;
  export function frameMs(samples: readonly number[]): number;          // mean after dropping the slowest and fastest 10%
  export interface Measured { preset: Preset; ms: number; gpu: boolean }
  export function pickPreset(chip: ChipClass, d: Device, measured: readonly Measured[]): Preset;
  export function needsTest(record: AutoRecord | null, renderer: string): boolean;
  ```
- Rules: test `discrete` before `integrated`, so Intel Arc counts as discrete. `pickPreset` returns the highest measured preset at or below `autoCap(chip)` whose `ms` fits (`GPU_FIT_MS` when `gpu`, otherwise `FRAME_FIT_MS`). If nothing measured fits it returns `'low'`. **With an empty list (the test was stopped or never ran) it returns `fallbackPreset`.**

- [ ] **Step 1: Write the failing tests**

```ts
test.each([
  ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'Intel(R) UHD Graphics 620'],
  ['ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Intel(R) Arc(TM) A770 Graphics'],
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'NVIDIA GeForce RTX 3060'],
  ['ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) Graphics'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)', 'apple', 'Apple M5'],
  ['Apple GPU', 'apple', 'Apple GPU'],
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'software', 'SwiftShader'],
  ['Mali-G78', 'integrated', 'Mali-G78'],
  ['', 'unknown', 'Unknown graphics'],
])('%s', (s, cls, name) => { expect(classifyRenderer(s)).toBe(cls); expect(chipName(s)).toBe(name); });

test('Auto picks the best preset that fits, never above the chip cap', () => {
  const m = (preset: Preset, ms: number): Measured => ({ preset, ms, gpu: false });
  expect(pickPreset('discrete', desk, [m('high', 15), m('medium', 9)])).toBe('high');
  expect(pickPreset('discrete', desk, [m('high', 24), m('medium', 16)])).toBe('medium');
  expect(pickPreset('integrated', desk, [m('high', 10), m('medium', 10)])).toBe('medium');
  expect(pickPreset('discrete', desk, [m('high', 40), m('medium', 30), m('low', 25)])).toBe('low');
});
test('Review Focus 3: a stopped test (nothing measured) uses the device fallback', () => {
  expect(pickPreset('unknown', desk, [])).toBe('high');
  expect(pickPreset('integrated', desk, [])).toBe('medium');
  expect(pickPreset('unknown', { touch: true, shortSide: 390 }, [])).toBe('low');
});
test('frameMs ignores the slowest and fastest tenth', () =>
  expect(frameMs([16, 16, 16, 16, 16, 16, 16, 16, 16, 500])).toBeCloseTo(16, 5));
test('retest when the renderer string changes or there is no record', () => { /* needsTest */ });
```

- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run tests/render/gfx/auto.test.ts`.
- [ ] **Step 3: Implement it.** `chipName` strips the `ANGLE (Vendor, ` wrapper, `ANGLE Metal Renderer: `, ` (0x…)`, ` Direct3D…`, ` vs_…`, `, Unspecified Version` and trailing `, D3D11)`. For SwiftShader it returns `SwiftShader`.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(gfx): read the graphics chip and pick the Auto preset`

### Task 4: Keep it smooth (pure), with RenderScale taught floors and caps

**Files:**
- Modify: `src/render/quality.ts` (`RenderScale`)
- Create: `src/render/gfx/smooth.ts`
- Test: `tests/render/quality.test.ts` (existing tests unchanged; add one), `tests/render/gfx/smooth.test.ts`

**Interfaces:**
- Consumes: `GraphicsValues`, `SettingKey`, `AVAILABLE` (Task 1).
- Produces:
  - `RenderScale` gains `constructor(o?: { minScale?: number; maxScale?: number; lowFps?: number; highFps?: number })`, defaulting to `CONFIG.QUALITY`'s values and a max of 1. It also gains `get lastFps(): number | null` (the frame rate of the last closed window) and `get isHeld(): boolean`.
  - In `src/render/gfx/smooth.ts`:
    ```ts
    export const STEP_ORDER: readonly SettingKey[] = ['ao', 'shadows', 'grass', 'detail', 'glow', 'fx'];
    export function nextStep(v: GraphicsValues, blocked: ReadonlySet<SettingKey>, available: ReadonlySet<SettingKey>): { key: SettingKey; to: GraphicsValues[SettingKey] } | null;
    export class KeepSmooth {
      constructor(v: GraphicsValues);              // floor 0.7 when dynamic, else min = max = resScale; thresholds 45/55, or 25/28 at a 30 limit
      readonly scale: number;
      frame(dt: number, v: GraphicsValues, blocked: ReadonlySet<SettingKey>, available: ReadonlySet<SettingKey>):
        { kind: 'scale'; scale: number } | { kind: 'step'; key: SettingKey; to: GraphicsValues[SettingKey] } | null;
    }
    ```
- Rules: one level down per step. Shadows go `ultra→high→medium→low` and never to `off`. Grass goes `dense→normal→short`, detail `far→medium→near`, and `ao`/`glow` true→false, `fx` high→low. A step happens only when `v.autoSmooth` is on, the scale is at its floor, the scale isn't held, and two windows in a row at the floor were slow. After a step, the count restarts.

- [ ] **Step 1: Write the failing tests**

```ts
test('RenderScale honours a custom floor and ceiling', () => { /* minScale 0.85: slow windows stop at 0.85; maxScale 0.9: fast windows stop at 0.9 */ });
test('effects step only after resolution is at its floor, two slow windows each, in order', () => {
  const v = presetValues('high', desk), k = new KeepSmooth(v), steps: string[] = [];
  for (let i = 0; i < 60 * 40; i++) { const e = k.frame(1 / 30, v2, new Set(), ALL); if (e?.kind === 'step') { steps.push(e.key); v2 = { ...v2, [e.key]: e.to }; } }
  expect(steps.slice(0, 3)).toEqual(['ao', 'shadows', 'shadows']); // ALL = every key available
});
test('unavailable or blocked settings are skipped; shadows stop at low', () => { /* nextStep */ });
test('autoSmooth off: resolution still adapts, effects never step', () => { /* … */ });
test('Review Focus 4: a frame cap it can\'t beat never steps effects', () => {
  // fps pinned at 30 whatever the scale (iOS Low Power, Energy Saver): the step down is undone and held, no 'step' ever
});
test('Review Focus 4: the player\'s own 30 limit is not slowness', () => {
  const v = { ...presetValues('high', desk), fpsLimit: 30 as const }; /* steady 30 fps for 60 s → null every frame */
});
test('Review Focus 5: one 300 s frame (a hidden tab) is one slow frame, not a step', () => { /* … */ });
```

- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run tests/render/quality.test.ts tests/render/gfx/smooth.test.ts`.
- [ ] **Step 3: Implement both.** `RenderScale.judge` uses `this.o.lowFps` etc. in place of `CONFIG.QUALITY.lowFps`; `moveTo` clamps to `[minScale, maxScale]`.
- [ ] **Step 4: Run and see them pass**, with every existing `quality.test.ts` test still passing.
- [ ] **Step 5: Commit** `feat(gfx): keep it smooth — effects step down after resolution, never past a cap`

### Task 5: Crash-safe start (pure)

**Files:**
- Create: `src/render/gfx/crashGuard.ts`
- Test: `tests/render/gfx/crashGuard.test.ts`

**Interfaces:**
- Produces: `export const START_KEY = 'shiftwall.gfxstart.v1'; export const START_OK_MS = 10_000;` and `markStarting(kv: KV | null, label: string): void`, `markStarted(kv: KV | null): void`, `crashedLastStart(kv: KV | null): boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
test('a start that never reached 10 s of play is reported once on the next load', () => {
  const kv = mem(); markStarting(kv, 'high');
  expect(crashedLastStart(kv)).toBe(true);
  markStarted(kv); expect(crashedLastStart(kv)).toBe(false);
});
test('only its own key is touched', () => {
  const kv = mem({ 'shiftwall.save.v2.slot1': 'A', 'shiftwall.save.v2.slot2': 'B' });
  markStarting(kv, 'low'); markStarted(kv);
  expect(kv.data).toEqual({ 'shiftwall.save.v2.slot1': 'A', 'shiftwall.save.v2.slot2': 'B' });
});
test('blocked storage: no throw, never reports a crash', () => { expect(crashedLastStart(null)).toBe(false); });
```

- [ ] **Step 2: Run and see them fail.** **Step 3: Implement it.** **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(gfx): crash-safe start flag`

### Task 6: The GraphicsController

**Files:**
- Create: `src/render/gfx/controller.ts`, `src/render/gfx/copy.ts`
- Test: `tests/render/gfx/controller.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4 and 5.
- Produces:
  ```ts
  // copy.ts
  export const SETTING_LABEL: Record<SettingKey, string>; // 'Soft corner shadows', 'Shadows', 'Grass', 'Detail distance', 'Glow & colour', 'Fog, smoke & fireflies', …
  export const PRESET_LABEL: Record<Preset, string>;     // 'Low' | 'Medium' | 'High' | 'Ultra'
  export const stepNotice = (k: SettingKey): string => `Graphics: ${SETTING_LABEL[k]} turned down to keep the game smooth. Undo it in Settings → Graphics.`;
  export const streakNotice = (p: Preset): string => `The game has often needed lowering. The ${PRESET_LABEL[p]} preset may run better.`;
  export const crashNotice = (p: Preset): string => `Shiftwall didn't start properly last time, so graphics are now ${PRESET_LABEL[p]}.`;
  export const restoredNotice = (p: Preset): string => `Graphics restarted at ${PRESET_LABEL[p]}.`;
  // controller.ts
  export interface GraphicsView { applyGraphics(v: GraphicsValues, scale: number): boolean } // true when shadows turned on or off
  export class GraphicsController {
    constructor(kv: KV | null, s: GraphicsSettings, d: Device, autoPreset: () => Preset, notify: (text: string) => void);
    get settings(): GraphicsSettings;                // as saved
    effective(): GraphicsValues;                     // saved values with this session's automatic steps on top
    lowered(): SettingKey[];                         // settings stepped down this session
    get scale(): number;
    choose(c: Choice): void;                         // saves; clears steps, blocks and KeepSmooth
    set<K extends SettingKey>(k: K, v: GraphicsValues[K]): void; // saves (→ Custom); drops k's step
    undo(k: SettingKey): void;                       // drops k's step and blocks k for the session
    lowerOne(): Preset;                              // saves one preset lower; returns it
    setAuto(r: AutoRecord): void;                    // saves the record; Auto's values follow r.preset
    markFirstRunDone(): void;
    attach(view: GraphicsView | null): void;         // applies at once
    frame(played: number): boolean;                  // steps KeepSmooth and applies changes; true when shadows toggled
    drawDue(now: number): boolean;                   // the frame-rate limit
    subscribe(fn: () => void): () => void;
  }
  ```
- Rules: steps are never saved. When this session's first step happens, `smoothStreak` goes up by one (or restarts at 1 if `steppedLastSession` was false at load) and `steppedLastSession` is saved as true. At a streak of 3, it sends `streakNotice(presetBelow(presetOf(settings, autoPreset())))` once and resets the streak to 0. At load, `steppedLastSession` is read, then saved as false. `drawDue` at a limit of 30 draws when `now − last ≥ 1000/30 − 2`, and at 60 when `≥ 1000/60 − 2`. With no limit it always draws.

- [ ] **Step 1: Write the failing tests** (with a fake view that records `applyGraphics` calls, a fake kv, and a `notices: string[]` list)

```ts
test('attach applies the effective values at once', () => { /* view.calls[0] = [values, 1] */ });
test('choosing a preset saves it and applies it', () => { /* kv has choice 'medium'; view got medium values */ });
test('an automatic step is applied and announced, but never saved', () => {
  // drive frame() with 1/30 s frames until a step; effective().ao false; saved values.ao true; notices[0] === stepNotice('ao')
});
test('Undo restores the setting and stops stepping it this session', () => { /* … */ });
test('three sessions running that needed a step suggest the lower preset once', () => { /* three controllers on one kv */ });
test('frame-rate limit: 30 draws every other 60 Hz frame; no limit draws every frame', () => { /* drawDue */ });
test('lowerOne saves the next preset down and returns it', () => { /* high → medium */ });
```

- [ ] **Step 2: Run and see them fail.** **Step 3: Implement it.** **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(gfx): GraphicsController — saved choices, session steps, frame-rate limit`

### Task 7: The scene applies graphics values (hot files: scene.ts, nightFlow.ts)

**Files:**
- Modify: `src/render/scene.ts`, `src/game/nightFlow.ts:296-303`
- Test: `tests/render/scene.test.ts`, `tests/game/nightFlow.test.ts`

**Interfaces:**
- Consumes: `GraphicsValues`, `presetValues`, `legacyTier` (Task 1); `pixelRatioForBudget` (Task 2).
- Produces:
  - `export const SHADOW_LEVELS: Record<ShadowLevel, { size: number; radius: number }>` with the values from Global Constraints.
  - `createRenderer(container: HTMLElement, smoothing: boolean): THREE.WebGLRenderer` sets `antialias: smoothing`, keeps `powerPreference: 'high-performance'`, and sets `renderer.debug.checkShaderErrors = import.meta.env.DEV`.
  - `applyGraphics(renderer, sun, v: GraphicsValues, scale: number, cssW: number, cssH: number): boolean` sets the pixel ratio from the budget, the shadow map size and radius from `SHADOW_LEVELS`, and frees a map whose size changed. It returns true when shadows turned on or off.
  - `SceneKit.applyGraphics(v: GraphicsValues, scale: number): boolean` and `SceneKit.quality: { tier: Tier; scale: number }`, where tier = `legacyTier(v)`.
  - **For the time being** (removed in Task 11), `createScene(renderer, start: Tier | GraphicsValues)` and `SceneKit.setQuality(tier, scale)` keep working. A `Tier` maps to the same-named preset on a desktop device. `setQuality` reapplies the last values at the new scale, because tier now comes from values.
  - `resize()` recomputes the ratio from the current container size, `window.devicePixelRatio`, the last values and the last scale (Review Focus 2).
  - `NightFlow.warmUp<T>(compile: () => T): T` reveals the figures only for the synchronous call and returns what `compile` returns, so the caller can await `compileAsync`.

- [ ] **Step 1: Write the failing tests**

```ts
test('shadow levels', () => expect(SHADOW_LEVELS).toEqual({ off: { size: 0, radius: 1 }, low: { size: 1024, radius: 1 }, medium: { size: 2048, radius: 1 }, high: { size: 2048, radius: 2 }, ultra: { size: 4096, radius: 2 } }));
test('applyGraphics: budget ratio, shadow size and radius; true only when shadows toggle', () => {
  // a fake renderer { getPixelRatio, setPixelRatio, shadowMap: { enabled } } and a real THREE.DirectionalLight
  // with window.devicePixelRatio stubbed to 2 (vi.stubGlobal) for 1920×1080:
  // high → ratio ≈ 1.389, mapSize 2048, radius 2, returns true (off → on); medium after high → false
});
test('warmUp returns what compile returns and hides the figures again', () => { /* … */ });
```

- [ ] **Step 2: Run and see them fail.** **Step 3: Implement it.** Update `src/main.ts`'s one `createRenderer` call to pass `CONFIG.QUALITY.tiers[settingTier(autoTier, settings.quality)].msaa` for now, so the build compiles. Task 9 replaces it.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(gfx): the scene applies graphics values; warmUp can await compileAsync`, then send the SHA to desktop-3a, since it touches scene.ts and nightFlow.ts.

### Task 8: The Auto test and the context guard (browser parts)

**Files:**
- Create: `src/render/gfx/probe.ts`, `src/render/gfx/contextGuard.ts`
- Test: `tests/render/gfx/contextGuard.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3, plus `SHADOW_LEVELS` and `applyGraphics` (Task 7).
- Produces:
  ```ts
  // probe.ts
  export function rendererString(r: THREE.WebGLRenderer): string; // WEBGL_debug_renderer_info's UNMASKED_RENDERER_WEBGL, else gl.RENDERER, else ''
  export function runProbe(r: THREE.WebGLRenderer, d: Device, signal: AbortSignal): Promise<Measured[]>;
  // contextGuard.ts
  export function guardContext(canvas: EventTarget, h: { lost(): void; restored(): void; gaveUp(): void }, giveUpMs?: number): () => void; // default 5000
  ```
- Probe: it builds its own scene, at the start or with a fixed camera. The scene is 2,000 instanced 4 × 30 × 0.5 m wall slabs laid out as corridors, a 200 m ground, a directional light with shadows, and fog. The material is `MeshStandardMaterial` with a 512 px `DataTexture` of noise (the probe's own, disposed after). For High, then Medium, then Low (stopping at the first that fits), it applies that preset's budget and shadow level, draws 20 warm-up frames, then 60 measured frames. Each frame is timed with `EXT_disjoint_timer_query_webgl2` when present (`gpu: true`), otherwise with requestAnimationFrame intervals. It stops early on `signal.aborted` or `document.hidden`. **It always restores the renderer's pixel ratio, size, shadow map state and render target before resolving**, then disposes its scene. While it runs, the canvas is hidden behind the title.
- Guard: on `webglcontextlost` it calls `preventDefault()` and `lost()`, then starts a timer. On `webglcontextrestored` it clears the timer and calls `restored()`. If the timer fires first, it calls `gaveUp()`. The returned function removes the listeners and clears the timer.

- [ ] **Step 1: Write the failing guard tests** (Node's `EventTarget` and `vi.useFakeTimers()`):

```ts
test('a lost context is caught (default prevented) and restored in time', () => { /* lost once, restored once, gaveUp never */ });
test('no restore within 5 s gives up once', () => { /* advance 5000 → gaveUp */ });
test('the returned stop removes everything', () => { /* no calls after stop */ });
```

- [ ] **Step 2: Run and see them fail.** **Step 3: Implement both.** **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(gfx): the Auto test scene and the context-loss guard`

### Task 9: Settings get tabs and a Graphics tab (hot files: menus.ts, styles.css, main.ts)

**Files:**
- Create: `src/ui/graphicsMenu.ts`
- Modify: `src/ui/menus.ts` (export `Layer`, `el`, `button`; restructure `SettingsPanel`; remove `GRAPHICS_CHOICES` and `GRAPHICS_NOTE`), `src/ui/styles.css` (new `.menu-tabs`, `.gfx-*` rules only), `src/main.ts` (build the controller and pass it in)
- Test: `tests/ui/graphicsMenu.test.ts`; `tests/ui/menus.test.ts` (drop the old Graphics row's assertions)

**Interfaces:**
- Consumes: `GraphicsController`, `AVAILABLE`, `SETTING_LABEL`, `PRESET_LABEL`, `chipName`.
- Produces:
  - `export type SettingsTab = 'game' | 'controls' | 'graphics' | 'sound';` and `export const SETTINGS_TABS: readonly [SettingsTab, string][]` = Game, Controls, Graphics, Sound.
  - `SettingsPanel` constructor becomes `(uiRoot, settings, onChange, graphics: GraphicsController, debug = false)`, and `open(tab: SettingsTab = 'game')`. Game holds sensitivity and invert Y, Sound holds master volume, Controls holds the control lists, and Graphics is `buildGraphicsTab(doc, graphics, info)`.
  - In `graphicsMenu.ts`:
    ```ts
    export interface ChipInfo { name: string; line: string } // line: "Tested at first start: 41 fps on High, 63 fps on Medium. Auto chose Medium."
    export interface RowSpec { key: SettingKey; label: string; cost: 'light' | 'medium' | 'heavy' | 'memory' | 'saves power' | null; hint: string; options: readonly [GraphicsValues[SettingKey], string][] | 'scale' }
    export const ROWS: readonly RowSpec[];          // every design §6.2 setting, in that order, with the mockup's hints
    export function visibleRows(available: ReadonlySet<SettingKey>): RowSpec[];
    export function presetButtonLabel(choice: Choice, autoPreset: Preset, lowered: boolean): string; // 'Auto (Medium)', 'High (lowered this session)'
    export function testedLine(r: AutoRecord | null): string;
    export function estimate(r: AutoRecord | null, p: Preset): { fps: number; load: number } | null; // from r.measured for p: fps = round(1000/ms), load = min(1, ms / FRAME_FIT_MS); null when unmeasured
    export function buildGraphicsTab(doc: Document, g: GraphicsController, info: () => ChipInfo, onTest: () => void): HTMLElement;
    ```
  - The tab shows: the "This computer" box with **Test again** (`onTest`); the preset buttons (Auto, Low, Medium, High, Ultra, Custom); the visible rows as segmented buttons (Render resolution is the Dynamic checkbox plus a 50–100 % slider in 5 % steps); the load bar (`estimate(auto, presetOf(settings))`, marked "estimate", hidden when null); and, when `g.lowered()` isn't empty, a "Lowered this session" line with an **Undo** per setting. It refreshes through `g.subscribe`. Smoothing's hint says "Takes effect on restart." Everything works by touch and scrolls on a phone held landscape.
  - `main.ts`: after `loadSettings`, it builds `device`, the fallback preset (`fallbackPreset(classifyRenderer(''), device)` until the probe knows the chip), `loadGraphics(kv, device, settings.quality, fallback)` and the controller with `notify` going to `console.info` for now. It passes the controller to `SettingsPanel`, and the title's and pause menu's Settings open the `'game'` tab.

- [ ] **Step 1: Write the failing tests**

```ts
test('the tabs', () => expect(SETTINGS_TABS.map(([, t]) => t)).toEqual(['Game', 'Controls', 'Graphics', 'Sound']));
test('rows follow the design, and stage 0 shows only what exists', () => {
  expect(ROWS.map((r) => r.label)).toEqual(['Render resolution', 'Frame rate limit', 'Shadows', 'Soft corner shadows', 'Grass', 'Detail distance', 'Glow & colour', 'Texture quality', 'Smoothing', 'Fog, smoke & fireflies', 'Keep it smooth automatically', 'Show frame rate']);
  expect(visibleRows(AVAILABLE).map((r) => r.key)).toEqual(['resScale', 'fpsLimit', 'shadows', 'smoothing', 'autoSmooth', 'showFps']);
});
test('preset button labels', () => {
  expect(presetButtonLabel('auto', 'medium', false)).toBe('Auto (Medium)');
  expect(presetButtonLabel('high', 'medium', true)).toBe('High (lowered this session)');
});
test('the estimate comes from the test, or is absent', () => {
  const r = { renderer: 'x', preset: 'medium' as const, measured: [{ preset: 'medium' as const, ms: 1000 / 63 }] };
  expect(estimate(r, 'medium')).toEqual({ fps: 63, load: expect.closeTo((1000 / 63) / FRAME_FIT_MS, 5) });
  expect(estimate(r, 'ultra')).toBeNull();
  expect(estimate(null, 'medium')).toBeNull();
});
test('the tested line', () => expect(testedLine({ renderer: 'x', preset: 'medium', measured: [{ preset: 'high', ms: 1000 / 41 }, { preset: 'medium', ms: 1000 / 63 }] }))
  .toBe('Tested at first start: 41 fps on High, 63 fps on Medium. Auto chose Medium.'));
```

- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run tests/ui`.
- [ ] **Step 3: Implement it.** The styles follow the mockup (`docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-graphics-settings.html`) using the menu's existing colours. Add no `.dialogue-*` rules.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Then in `npm run dev`, open Settings from the title in Chrome. Expected: four tabs. Graphics changes apply at once in a run (pixel ratio and shadows), and Smoothing says "restart".
- [ ] **Step 5: Commit** `feat(ui): Settings tabs and the Graphics tab`, then send the SHA to desktop-3a (it touches menus.ts, styles.css and main.ts).

### Task 10: First start, the test on load, the guards and the counter (hot files: main.ts, menus.ts)

**Files:**
- Create: `src/ui/graphicsCard.ts`, `src/ui/fpsCounter.ts`
- Modify: `src/main.ts`, `src/ui/menus.ts` (`TitleScreen.setStatus(text: string): void`, a status line under the logo's tag), `src/ui/styles.css`
- Test: `tests/ui/graphicsCard.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  ```ts
  // graphicsCard.ts
  export const TESTING_LINE = 'Testing your graphics…';
  export const SOFTWARE_NOTICE = "Your browser is drawing the game without the graphics card, so it will run slowly. In Chrome: Settings → System → turn on \"Use graphics acceleration when available\", then restart Chrome.";
  export const LOST_LINE = 'Graphics restarting…';
  export function cardText(chip: string, p: Preset): string; // 'We tested this computer: Intel(R) UHD Graphics 620. We picked Medium.'
  export class GraphicsCard extends Layer { show(text: string, play: () => void, change: () => void): void }   // Play, Change settings
  export class GraphicsOverlay extends Layer { lost(): void; gaveUp(reload: () => void): void; restored(): void } // the context-loss cover
  // fpsCounter.ts
  export class FpsCounter { constructor(uiRoot: HTMLElement, frames: () => number); setVisible(on: boolean): void; dispose(): void }
  ```
- The wiring in `main.ts`, in order:
  1. If `crashedLastStart(kv)`, then `graphics.lowerOne()` and `notify(crashNotice(p))`.
  2. `createRenderer(app, graphics.effective().smoothing)`. Read `rendererString`. If its class is `'software'`, show `SOFTWARE_NOTICE` on the title.
  3. If `needsTest(graphics.settings.auto, rendererString)`, put `TESTING_LINE` on the title and `runProbe(renderer, device, abort.signal)`. Then `graphics.setAuto({ renderer, preset: pickPreset(chip, device, measured), measured })` and clear the line.
  4. `startRun` first calls `abort.abort()` (Review Focus 3), then `markStarting(kv, choice)`, and after `START_OK_MS` (a timer cleared by `closeRun`) `markStarted(kv)`. After `new Game(...)`, it calls `graphics.attach(game.view)`. `closeRun` calls `graphics.attach(null)`.
  5. The title's New Game and Continue go through `firstStart(go)`. If `!graphics.settings.firstRunDone`, it shows `GraphicsCard` with `cardText`. **Play** marks it done and calls `go()`. **Change settings** opens the Graphics tab, and the card stays up behind it.
  6. `guardContext(renderer.domElement, …)`: on lost, `game?.stop()` and `overlay.lost()`. On restored, `notify(restoredNotice(graphics.lowerOne()))`, `overlay.restored()` and `game?.start()`. On gave up, `overlay.gaveUp(() => location.reload())`.
  7. `new FpsCounter(ui, () => renderer.info.render.frame)`, visible while `graphics.effective().showFps`. `notify` shows on the title's status line when no run is open, and through `game.ui.notify` during a run.
- Until Task 11, Game still gets `autoTier`, now as `legacyTier(graphics.effective())`. A player whose old `settings.quality` is `'high'` or `'low'` keeps that tier for people's animation distances until Task 11. That's acceptable for a few hours.

- [ ] **Step 1: Write the failing tests**

```ts
test('the card', () => expect(cardText('Intel(R) UHD Graphics 620', 'medium')).toBe('We tested this computer: Intel(R) UHD Graphics 620. We picked Medium.'));
test('the fixed lines', () => { expect(TESTING_LINE).toBe('Testing your graphics…'); expect(LOST_LINE).toBe('Graphics restarting…'); expect(SOFTWARE_NOTICE).toContain('Use graphics acceleration when available'); });
```

- [ ] **Step 2: Run and see them fail.** **Step 3: Implement it.**
- [ ] **Step 4: Verify in Chrome** with a throwaway profile (`--user-data-dir=$(mktemp -d)`), `npm run dev`. Expected:
  - "Testing your graphics…" shows on the title, then clears within about 5 s, with the page responsive. A `Measured[]` is logged in DEV.
  - The first New Game shows the card with the chip's name and a preset. Play starts the run in **slot 1 of the throwaway profile** (fine there; the real profile's slots are never opened).
  - A second New Game shows no card.
  - Show frame rate turns the counter on and off.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. **Commit** `feat(gfx): first-start test and card, crash-safe start, context guard, frame counter`, then send the SHA to desktop-3a.

### Task 11: Game.ts hooks — GATED until desktop-3a pings that lane AB is in design

**Files:**
- Modify: `src/game/Game.ts` (only the four call sites below), `src/game/runControl.ts` (an optional draw gate), `src/render/scene.ts` and `src/render/quality.ts` (remove what is left over), `src/main.ts`
- Test: `tests/render/quality.test.ts`, `tests/game/*` as affected

**Interfaces:**
- Consumes: `GraphicsController` (Task 6), `legacyTier` (Task 1), `NightFlow.warmUp<T>` (Task 7).
- Changes:
  1. `GameOptions.autoTier: Tier` becomes `graphics: GraphicsController`.
  2. `graphicsTier()` returns `legacyTier(this.opts.graphics.effective())`. `createScene(renderer, this.opts.graphics.effective())`.
  3. `keepQuality(played)` becomes `if (this.opts.graphics.frame(played)) this.compileAll();`, and the `renderScale` field goes. The controller is attached to `this.view` by main.ts (Task 10), or Game attaches it in its constructor and detaches in `dispose`. Pick one and remove the other.
  4. `compileAll()` becomes `void this.night.warmUp(() => renderer.compileAsync(scene, camera)).catch(() => renderer.compile(scene, camera));`.
  5. `RunControl`'s host gains `drawGate?: (now: number) => boolean`, and `drawDue` returns `this.redraw.due(now, held) && (this.h.drawGate?.(now) ?? true)`. Game passes `(now) => this.opts.graphics.drawDue(now)`.
- Then remove `SceneKit.setQuality`, the `Tier` overload of `createScene`, and `tierFor`, `settingTier` and `pixelRatioFor` (with their tests) wherever nothing uses them any more. `RenderScale` stays, used by `KeepSmooth`.

- [ ] **Step 1: Wait** for desktop-3a's message that lane AB is in `design/the-living-maze`. Then `git rebase design/the-living-maze` and run `npm test` (expected: all pass).
- [ ] **Step 2: Write the failing test** in `tests/game/pause.test.ts`: `RunControl.drawDue` honours a `drawGate` returning false on alternate frames, and draws every frame with no gate.
- [ ] **Step 3: Make the five changes and the removals.** **Step 4: Run** `npm test && npm run typecheck` (expected: all pass). Then in Chrome, a run at a 30 limit draws at 30 fps (the counter shows about 30), and changing presets mid-run applies at once.
- [ ] **Step 5: Commit** `feat(gfx): the run follows the GraphicsController`, then send the SHA to desktop-3a with a note that Phase 3's T10 and T13 will meet these Game.ts lines: `GameOptions.graphics`, `graphicsTier`, `keepQuality`, `compileAll`, and the RunControl host.

### Task 12: The benchmark page (dev only)

**Files:**
- Create: `src/dev/bench.ts`, `scripts/bench.sh`
- Modify: `src/main.ts` (DEV only: `?bench=1&preset=<p>` starts a New Game in **slot 3** on seed `BENCH_SEED = 20261126` with that preset chosen, then runs the bench)
- Test: `tests/dev/bench.test.ts` (the pure report maths)

**Interfaces:**
- Produces:
  ```ts
  export interface PhaseReport { name: string; frames: number; avgMs: number; p95Ms: number; worstMs: number }
  export function summarise(name: string, intervalsMs: readonly number[]): PhaseReport;
  export function runBench(game: Game): Promise<PhaseReport[]>; // logs `BENCH ${JSON.stringify({ preset, phases })}`
  ```
- Phases, about 8 s each after 2 s of settling:
  - `base-noon`: at the spawn, noon (`game.clock.jumpTo`), turning 360°.
  - `maze-nightfall`: just outside the N gate, the first night just after its wave starts, `night.god = true`, six `night.debugSpawn` calls, looking down the corridor.
  - `base-dusk`: the campfire at dusk.
  Use only what Game already exposes publicly (`clock`, `player`, `night`, `world`). If something needed isn't public, stop and ask desktop-3a rather than editing Game.ts.
- `scripts/bench.sh [preset…]` starts `npx vite --port 5199` if needed, then for each preset runs headless Chrome. It uses `--user-data-dir` set to a fresh temp dir (the real profile and its save slots are never opened), `--use-angle=metal`, `--enable-gpu` and `--enable-logging=stderr`. It greps the `BENCH` line and prints a table.

- [ ] **Step 1: Write the failing test:** `summarise('x', [10, 10, 10, 10, 10, 10, 10, 10, 10, 50])` gives `avgMs 14`, `p95Ms 50`, `worstMs 50` and `frames 10`.
- [ ] **Step 2: Run and see it fail.** **Step 3: Implement it.** **Step 4: Run** `scripts/bench.sh high medium low`. Expected: three rows with numbers. Note them in the commit message as the stage 0 baseline on the M5.
- [ ] **Step 5: Commit** `feat(dev): the benchmark page and script (baseline: …)`

### Task 13: Failure drills and the stage 0 check

**Files:**
- Modify: `src/main.ts` (DEV only: `?drill=lose-context` loses the context 5 s into a run through `WEBGL_lose_context` and restores it 2 s later)
- Modify: `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` §6.5. Record that Undo lives in Settings → Graphics, because the pointer is locked during play.

- [ ] **Step 1: Context loss.** Headless Chrome with a throwaway profile on `?drill=lose-context`. Expected console: the overlay line, then `Graphics restarted at <one preset lower>`, and the run carries on.
- [ ] **Step 2: Software renderer.** Headless Chrome with `--use-angle=swiftshader`. Expected: `SOFTWARE_NOTICE` on the title and Auto at Low.
- [ ] **Step 3: Crash-safe start.** In a throwaway profile, set `shiftwall.gfxstart.v1` by hand in DevTools, then reload. Expected: `crashNotice` and the preset one lower.
- [ ] **Step 4: The real devices.** Send the user a checklist for the older Windows laptop and the iPhone or iPad, over `npm run dev:lan`. On each: open the title, note the Auto pick and the chip name, play 2 minutes in the base and 2 in the maze at night, and read the frame counter. Their numbers go into the stage 1 plan.
- [ ] **Step 5: Run** `npm test && npm run typecheck && npm run build` (expected: all pass; no chunk over 1000 kB). **Commit** `docs+dev: failure drills; Undo lives in Settings`, then send desktop-3a the final SHA of stage 0 with a one-paragraph summary of what changed in each hot file.
