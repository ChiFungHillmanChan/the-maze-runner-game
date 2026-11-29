# Real-world graphics, stage 1b: light and sky — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the game look C's light: a physical sky with clouds, stars and a moon, light from that sky, ACES tone mapping with exposure per phase, exponential fog, the finishing passes (soft corner shadows, glow, colour grade), a night that reads, and textures painted off the main thread and cached.

**Architecture:** Everything new lives in `src/render/gfx/`. One `Finish` per renderer owns the finishing passes; a small *draw route* installed on the renderer sends the run's `renderer.render(scene, camera)` and `renderer.compile(...)` through it, so `Game.ts` is not edited. The route (straight to the screen, or through the passes) follows what the player **chose**; which passes run follows what is **drawn now**, so a keep-smooth step only flips a pass off and never recompiles. All light comes from the `Sky` value that `applySky` is handed, never from the clock, so any `TimePoint`'s light can be drawn at any time (Phase 4's ending does this).

**Tech Stack:** TypeScript, three.js 0.187 (`WebGLRenderer`, and from `three/addons`: `Sky`, `GTAOPass`, `UnrealBloomPass`, `OutputPass`, `Pass`/`FullScreenQuad`), `PMREMGenerator`, a module Web Worker, IndexedDB, Vite, vitest (Node, no DOM).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` (§2, §5.1, §5.2, §5.3 worker and cache, §5.9, §6.1, §6.2, §6.5, §6.6, §7, §9, §11). Reference: `docs/superpowers/specs/2026-11-26-real-world-graphics/` (`mockup-world.html` for technique and numbers; `c-afternoon.jpg`, `c-dusk.jpg`, `c-night.jpg` for the target). Stage 0: `docs/superpowers/plans/2026-11-27-graphics-stage0-handoff.md`.

## Global Constraints

- **Where:** only `.worktrees/gfx` on `gfx/real-world`. Never the main checkout or `lane/*`. Never merge into `design/the-living-maze`, never merge to `main`, never push. Only the story session merges into design.
- **Phase 4 (`lane/p4-int`, 2433298) is not in design yet.** Before Task 1, and again before Task 9, rebase `gfx/real-world` onto `design/the-living-maze` if Phase 4 has merged there. Tasks 1–8 must work on both bases. Read Phase 4 with `git show lane/p4-int:<path>`.
- **Hot files.** Safe to edit: `src/render/scene.ts`, `src/render/quality.ts`, `src/game/nightFlow.ts` (but send the hunk to the story session first: it has +126 lines there), `src/main.ts`, `src/ui/styles.css` outside `.dialogue-*`. **Need the story session's OK before the commit:** `src/render/sky.ts`, `src/render/textures.ts`. Each such edit is its own commit; send its SHA to `desktop-3a`. **Never edit:** `src/game/Game.ts`, `runControl.ts`, `interact.ts`, `player.ts`, `runFlow.ts`, `src/render/props.ts`, `storyProps.ts`, `maze.ts`, `beyond.ts`, `shaft.ts`, `src/people/**`, `src/config.ts` (Task 12 is the one exception, and only with an OK).
- **Edits to `scene.ts` are separate hunks** that stay clear of Phase 4's (`StoryCam`, `placeCamera`, `dimLights`, the fov reset at the end of `placeEye`, and the returned object's last line). Do not touch `placeEye` or that last line. Hooks in hot files are thin calls into `src/render/gfx/`.
- **`skyAt` and `applySky` keep their signatures.** Everything new that depends on the time of day is a field of `Sky` or computed from one. Nothing new reads the clock.
- **Presets (§6.1):** Low draws straight to the screen with no passes, and keeps tone mapping, the sky and the environment light. Soft corner shadows are on for High and Ultra. Glow & colour is on for Medium and up. Smoothing is on for High and Ultra. Texture quality and Fog, smoke & fireflies stay hidden: nothing in stage 1 reads them.
- **Storage:** the only localStorage keys are `shiftwall.graphics.v1` and `shiftwall.gfxstart.v1`. The one new store is the IndexedDB database `shiftwall-textures`. Never read, write or clear save slots 1 and 2; browser runs use slot 3.
- **Browser checks:** a throwaway headless Chrome profile every time (`mktemp -d`, removed after). Never the user's Chrome profile, never the claude-in-chrome extension. The dev server for scripts is port 5199; never 5391.
- **No stall over 50 ms during play** (§2). Every new material and pass is compiled before play through `Game.compileAll`'s existing calls (`renderer.compileAsync` inside `nightFlow.warmUp`), which the draw route extends.
- **No garbage in the frame loop (§7.6):** nothing called per frame allocates. Reuse vectors, colours, arrays and closures. No `readPixels`, `getError` or `finish` in the frame loop (§7.4); one `readPixels` at scene build to time the environment bake is allowed.
- No new dependencies, no new binary assets, three.js stays 0.187. `src/core` and `src/people` stay pure. Modules named pure below import no `three` and no DOM.
- **The gate, at every commit:** `npm run typecheck`, `npm test`, `npm run build` with no chunk over 1000 kB. The three.js chunk is 674 kB today. If it passes **900 kB**, split the passes out: a `manualChunks` rule naming `three/examples/jsm/postprocessing` as `three-post`, and `Finish` loaded by `import()` the first time the route is `passes`.
- **Every task that changes the look ends with screenshots** from `scripts/shots.mjs` in the scratchpad, and names their folder in its report, for the controller to send the user.
- Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74ZrQnDowSNds9JRYd
  ```

## Rulings made in this plan

| # | Ruling | Why |
|---|---|---|
| R1 | Our own pass runner (`Finish`), not `EffectComposer`. The passes are the stock ones in the mockup's order. | `EffectComposer` multisamples both of its buffers: at High's 4.0 M pixels that is about 320 MB and a resolve per pass. Here only the scene target is multisampled. |
| R2 | three 0.187's built-in `outputBufferType` / `setEffects` is not used. | It can only be chosen when the renderer is made, and with it Low could not draw straight to the screen. |
| R3 | The draw route wraps `renderer.render` and `renderer.compile` on the session's renderer while a run's scene is bound. | `Game.ts:643` and `Game.ts:434` call them, and `Game.ts` is frozen. Task 12 swaps the wraps for two call sites if the story session agrees. |
| R4 | `compile` is routed too. | three keys a program by the render target's colour space and tone mapping. Compiled for the canvas, every material would compile again on the first frame drawn into the scene target. |
| R5 | The route follows the chosen values; the passes follow the drawn ones. | A keep-smooth step then only sets `pass.enabled`: at once, no recompile. A route change (a menu choice) recompiles, as a shadow toggle already does. |
| R6 | **Smoothing applies at once.** The WebGL context is always made without antialiasing; MSAA is the scene target's sample count. Smoothing on with no other pass still uses the scene target. | Re-making one render target is simpler than a restart, the test can then measure each preset with its own MSAA (the carried-over item), and the canvas is no longer multisampled twice. |
| R7 | Tone mapping stays off until Task 4. | Tasks 2 and 3 can then be checked against today's look, pixel for pixel in kind. |
| R8 | Environment light: `PMREMGenerator.fromScene` from a copy of the sky with no sun disc. **Live** where one bake costs 8 ms or less, else **held**: a day map and a night map, swapped where the light is lowest (the sun and moon hand-over). | Measured on the M5 in headless Chrome: 6 ms steady, 150–280 ms for the first bake (shader compile). 0.187's PMREM cannot go under 256 px, so a weak GPU cannot make it cheaper; it must make it rarer. |
| R9 | The PMREM generator and the pass materials belong to the renderer, for the session. A run's end frees only render targets. | Their shaders compile once per session, not once per run. |
| R10 | Fog is `FogExp2`, its density set from `fogFar` so 5 % of a thing shows at `fogFar`. | Keeps `skyView`/`viewFar` and every gameplay distance; the far plane still cuts where almost nothing shows. |
| R11 | Cloud drift comes from the light's place on its arc, not from a timer. | It then holds still in a pause and in a story shot, and needs no edit to `placeEye`. |
| R12 | The texture worker's first consumer is today's seven textures (`makeTextures`, 85 ms on the M5 at every run start). The painters move to a pure module. | It removes a real stall now, and stage 2's PBR painters join the same registry. |
| R13 | IndexedDB: database `shiftwall-textures`, store `painted`, key `name@WxH@vN`. | One store; a version bump empties it. |
| R14 | Unlit sets authored as display colours (Phase 4's ending sky and shaft) are held steady against exposure from outside their files, found by name. | Exposure now moves with the phase, and those files are the story session's. |

## Review Focus

1. **A window resized, moved to another monitor, a phone rotated, or a dynamic-resolution step, mid-run.** Every render target follows the drawing buffer; a zero-size container never makes a 0 × 0 target. → Task 2.
2. **The graphics context lost and restored mid-run.** The environment map and every pass target are rebuilt; the scene is never black or unlit. → Tasks 2 and 5.
3. **A clock that jumps or light that ignores the clock:** the debug time keys, sleeping to dawn, the ending's fixed morning light drawn at night. The light is right on the next frame, from the `Sky` value alone. → Tasks 4 and 5.
4. **Storage or workers that fail:** a private window, IndexedDB blocked or hanging, a full quota, no `Worker`, a worker that throws, a cache record from an older version or of the wrong length. Painting falls back to this thread in slices of 8 ms or less; nothing throws. → Task 7.
5. **One run after another** (New Game after a death, Continue after an ending). The route is replaced, never stacked; the last run's targets are freed. → Task 2.

---

### Task 1: The shots tool, and today's look on record

**Files:**
- Create: `src/dev/shots.ts`, `scripts/shots.mjs`
- Modify: `src/main.ts` (hot: safe) — one dev-only block beside the bench page's (`main.ts:556–571`)
- Test: `tests/dev/shots.test.ts`

**Interfaces:**
- Consumes: `bench.BENCH_SLOT`, `bench.BENCH_SEED`, `bench.fixPreset`, `bench.benchDevice`, `bench.corridorYaw` (`src/dev/bench.ts`); `Game`'s `clock`, `player`, `night`, `world`, `run`.
- Produces:
  ```ts
  export type ShotName = 'base-afternoon' | 'base-dusk' | 'base-night' | 'corridor-afternoon' | 'corridor-dusk' | 'corridor-night' | 'corridor-night-lantern' | 'hide-night';
  export const SHOTS: readonly ShotName[];
  export function shotPreset(search: string): Preset | null;            // ?shots=1&preset=<p>, like benchPreset
  export interface Luma { mean: number; p10: number; p90: number }       // sRGB luma 0..1 over the frame
  export function lumaOf(rgba: Uint8ClampedArray): Luma;                  // pure
  export async function runShots(game: Game, canvas: HTMLCanvasElement): Promise<void>;
  ```
  The page logs `SHOT <name> {"mean":…,"p10":…,"p90":…}` when a view has settled for 2 s, waits for `window.__shotTaken()` to be called, then goes to the next, and logs `SHOTS done`.
- `node scripts/shots.mjs --out <dir> [--presets low,medium,high] [--port 5199] [--size 1512,945] [--dpr 2]` writes `<dir>/<preset>-<name>.png` and `<dir>/luma.json`.

- [ ] **Step 1: Write the failing tests**

```ts
test('shotPreset reads ?shots=1&preset=, High by default, null for a bad preset or no shots', () => {
  expect(shotPreset('?shots=1&preset=low')).toBe('low');
  expect(shotPreset('?shots=1')).toBe('high');
  expect(shotPreset('?shots=1&preset=turbo')).toBeNull();
  expect(shotPreset('?bench=1')).toBeNull();
});
test('lumaOf: black, white and a half-and-half frame', () => {
  expect(lumaOf(new Uint8ClampedArray([0, 0, 0, 255]))).toEqual({ mean: 0, p10: 0, p90: 0 });
  expect(lumaOf(new Uint8ClampedArray([255, 255, 255, 255])).mean).toBeCloseTo(1, 5);
  const half = lumaOf(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]));
  expect(half.mean).toBeCloseTo(0.5, 5); expect(half.p10).toBe(0); expect(half.p90).toBeCloseTo(1, 5);
});
test('every base and corridor view comes at afternoon, dusk and night', () => {
  for (const place of ['base', 'corridor']) for (const t of ['afternoon', 'dusk', 'night']) expect(SHOTS).toContain(`${place}-${t}`);
});
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/dev/shots.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/dev/shots.ts` and the `main.ts` block.**
  Views, all on `BENCH_SEED` in slot 3 with the preset fixed as the bench does:
  - base views stand at the spawn looking at the campfire (bench's `FIRESIDE`/`CAMPFIRE`), with the people out;
  - corridor views stand outside the north gate looking down the longest run (`corridorYaw`);
  - `corridor-night` has god mode on and two Husks from `night.debugSpawn`; `corridor-night-lantern` the same with the lantern lit;
  - `hide-night` stands 6 m from `world.hideSpots[0]`'s anchor, facing it.
  Times: afternoon `{ phase: 'day', t: CONFIG.DAY * 0.7 }`, dusk `{ phase: 'dusk', t: CONFIG.DUSK / 3 }`, night `{ phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 }`.
  Luma: draw the WebGL canvas into a 96 × 54 2D canvas in the same task as the frame, and read that.
- [ ] **Step 4: Implement `scripts/shots.mjs`** (Node only, no dependencies). It starts the dev server on the port if none answers (as `scripts/bench.sh` does, refusing 5391), launches headless Chrome with a fresh `--user-data-dir` and `--remote-debugging-port=0`, reads the port from the profile's `DevToolsActivePort`, and over the DevTools WebSocket: on each `SHOT` console line calls `Page.captureScreenshot`, writes the PNG, then evaluates `window.__shotTaken()`. It removes the profile on exit and exits non-zero if `SHOTS done` has not come in 240 s per preset.
- [ ] **Step 5: Run the tests, then the tool.** `npx vitest run tests/dev/shots.test.ts` → PASS. `node scripts/shots.mjs --out "$SCRATCH/shots/0-today"` → 24 PNGs and `luma.json`. These are the "before" pictures.
- [ ] **Step 6: Gate and commit** `feat(dev): a screenshot tool for the base and a corridor at three times of day`. Send the SHA (it touches `main.ts`).

### Task 2: The draw route and the scene target; Smoothing applies at once

**Files:**
- Create: `src/render/gfx/finishPlan.ts` (pure), `src/render/gfx/route.ts`, `src/render/gfx/finish.ts`
- Modify: `src/render/scene.ts` (hot: safe) — `createRenderer` (`:116–125`), `applyGraphicsNow` (`:254–260`), `resize` (`:271–281`), `dispose` (`:282–285`), and the `SceneKit.applyGraphics` doc; `src/render/gfx/controller.ts` (`GraphicsView` `:16–19`, `apply` `:447–449`); `src/main.ts:86–88` (hot: safe); `src/ui/graphicsMenu.ts:45`
- Test: `tests/render/gfx/finishPlan.test.ts`, `tests/render/gfx/route.test.ts`, `tests/render/gfx/finish.test.ts`; extend `tests/render/scene.test.ts`, `tests/render/gfx/controller.test.ts`
- Read only: `src/game/Game.ts:424`, `:432–435`, `:643` (on p4-int `:507`, `:898`)

**Interfaces:**
- Produces:
  ```ts
  // finishPlan.ts (pure)
  export type Route = 'direct' | 'passes';
  export interface FinishPlan { route: Route; samples: 0 | 4; ao: boolean; glow: boolean }
  /** `chosen` picks the route, `v` picks what runs on it. `floatTargets`: the device can draw into half-float targets. */
  export function finishPlan(v: Readonly<GraphicsValues>, chosen: Readonly<GraphicsValues>, floatTargets: boolean): FinishPlan;

  // route.ts
  export interface RouteTarget {
    /** Draws the frame; `direct()` draws the scene to wherever the renderer points now. */
    draw(direct: () => void): void;
    /** Compiles the scene's materials; `plain()` compiles them for wherever the renderer points now. */
    compile(plain: () => Set<THREE.Material>): Set<THREE.Material>;
  }
  /** Sends `renderer.render(scene, …)` to the canvas, and `renderer.compile(scene, …)`, through `to`. Returns the undo. */
  export function routeRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, to: RouteTarget): () => void;

  // finish.ts
  export function floatTargets(renderer: THREE.WebGLRenderer): boolean;   // EXT_color_buffer_float or EXT_color_buffer_half_float
  export class Finish implements RouteTarget {
    static for(renderer: THREE.WebGLRenderer): Finish;                    // one per renderer, for the session
    bind(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
    unbind(): void;                                                       // frees every render target; keeps the materials
    apply(plan: FinishPlan): boolean;                                     // true when the route changed
    setSize(width: number, height: number): void;                         // drawing-buffer pixels
    readonly plan: FinishPlan;
    readonly sceneTarget: THREE.WebGLRenderTarget | null;                 // null on the direct route
    contextRestored(): void;
    draw(direct: () => void): void;
    compile(plain: () => Set<THREE.Material>): Set<THREE.Material>;
  }
  ```
- Changes: `GraphicsView.applyGraphics(v, scale, chosen)` and `SceneKit.applyGraphics(v, scale, chosen = v)`; `createRenderer(container)` loses its `smoothing` parameter.

- [ ] **Step 1: Write the failing tests**

```ts
// finishPlan.test.ts
const of = (p: Preset) => presetValues(p, { touch: false, shortSide: 1080 });
test('Low draws straight to the screen', () =>
  expect(finishPlan(of('low'), of('low'), true)).toEqual({ route: 'direct', samples: 0, ao: false, glow: false }));
test('Medium: glow, no smoothing. High: everything', () => {
  expect(finishPlan(of('medium'), of('medium'), true)).toEqual({ route: 'passes', samples: 0, ao: false, glow: true });
  expect(finishPlan(of('high'), of('high'), true)).toEqual({ route: 'passes', samples: 4, ao: true, glow: true });
});
test('a step turns passes off and never changes the route', () => {
  const h = of('high');
  expect(finishPlan({ ...h, ao: false, glow: false }, h, true)).toEqual({ route: 'passes', samples: 4, ao: false, glow: false });
});
test('Smoothing alone still takes the scene target', () => {
  const v = { ...of('low'), smoothing: true };
  expect(finishPlan(v, v, true)).toEqual({ route: 'passes', samples: 4, ao: false, glow: false });
});
test('no half-float targets: direct, whatever is chosen', () =>
  expect(finishPlan(of('ultra'), of('ultra'), false)).toEqual({ route: 'direct', samples: 0, ao: false, glow: false }));

// route.test.ts — `fake()` is { render, compile, getRenderTarget, info: { autoReset, reset, render: { frame } } } recording calls
test('only the routed scene, drawn to the canvas, goes through the target', () => { /* another scene, or a render target set: the renderer's own render */ });
test('a render from inside a routed draw goes straight through', () => { /* to.draw calls direct(): the renderer's own render runs once, to.draw once */ });
test('compile of the routed scene goes through the target; compileAsync-style `this.compile` does too', () => { /* r.compile(scene, cam) → to.compile */ });
test('a routed frame reads as one frame: info.render.frame +1, autoReset off, reset once', () => { /* … */ });
test('Review Focus 5: routing a routed renderer replaces the first route; the undo restores the renderer\'s own', () => {
  const { r } = fake(); const own = r.render;
  routeRenderer(r, sceneA, a); const undo = routeRenderer(r, sceneB, b);
  r.render(sceneA, cam); expect(a.draws).toBe(0);
  undo(); expect(r.render).toBe(own);
});

// finish.test.ts — on scene.test.ts's fake renderer
test('direct: no render target is made', () => { f.apply(finishPlan(low, low, true)); expect(f.sceneTarget).toBeNull(); });
test('passes: a half-float scene target with the plan\'s samples and a depth buffer', () => {
  expect(f.apply(finishPlan(high, high, true))).toBe(true);
  expect(f.sceneTarget!.texture.type).toBe(THREE.HalfFloatType); expect(f.sceneTarget!.samples).toBe(4);
  expect(f.apply(finishPlan({ ...high, smoothing: false }, high, true))).toBe(false); // same route
  expect(f.sceneTarget!.samples).toBe(0);
});
test('Review Focus 1: setSize follows the drawing buffer and never makes a 0 × 0 target', () => {
  f.setSize(1920, 1080); expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1920, 1080]);
  f.setSize(0, 0); expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1, 1]);
});
test('unbind frees the targets; the next bind and apply make them again', () => { /* sceneTarget null after unbind */ });
test('Review Focus 2: a restored context drops every target, and the next setSize makes them again on the same route', () => {
  const old = f.sceneTarget; f.contextRestored(); f.setSize(1920, 1080);
  expect(f.sceneTarget).not.toBe(old); expect(f.plan.route).toBe('passes'); expect(f.sceneTarget!.samples).toBe(4);
});

// scene.test.ts
test('applyGraphics answers true when the route changes, and the context is made without antialiasing', () => { /* low → high: true; high → high with ao off: false */ });
// controller.test.ts
test('the view is handed the chosen values beside the drawn ones', () => {
  /* after a keep-smooth step on ao: applyGraphics's first argument has ao false, its third has ao true */
});
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/render/gfx/finishPlan.test.ts tests/render/gfx/route.test.ts tests/render/gfx/finish.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement `finishPlan.ts`.** `route` is `passes` when `floatTargets && (chosen.ao || chosen.glow || chosen.smoothing)`. On `direct` the rest are 0 and false.
- [ ] **Step 4: Implement `route.ts`.** A call is routed when its scene is the routed one, it is not inside a routed call already, and (for `render`) `renderer.getRenderTarget()` is null. Around a routed frame: `info.autoReset` is false, `info.reset()` runs once, and `info.render.frame` ends one higher than it began, so `FrameStats` and the bench still count frames, calls and triangles per frame. The undo restores `render`, `compile` and `info.autoReset`.
- [ ] **Step 5: Implement `finish.ts` for the bare route.**
  - `direct`: `draw` calls `direct()`; `compile` calls `plain()`.
  - `passes`: the scene target is `WebGLRenderTarget(w, h, { type: HalfFloatType, samples, depthBuffer: true })` (no depth texture: GTAO draws its own). `draw` sets it, calls `direct()`, then draws `OutputPass` from it to the canvas. `compile` sets the scene target, calls `plain()`, restores the target, then draws the output pass once into a 1 × 1 scratch target, so nothing touches the canvas.
  - Two single-sample half-float targets for the passes to ping-pong on are made here, unused until Task 3.
  - `contextRestored()` drops every target; the next draw remakes them.
  - No allocation in `draw`.
- [ ] **Step 6: Hook `scene.ts`, the controller, `main.ts` and the menu.**
  - `createRenderer`: `antialias: false`, always.
  - `createScene`: `Finish.for(renderer).bind(scene, camera)` and `routeRenderer(renderer, scene, finish)`; `applyGraphicsNow` applies `finishPlan(v, chosen, floatTargets(renderer))` and ORs its answer in; it and `resize` call `finish.setSize` with `renderer.getDrawingBufferSize`; a `webglcontextrestored` listener on the canvas calls `finish.contextRestored()`; `dispose` undoes the route, removes the listener and unbinds.
  - `controller.ts`: `apply()` passes `this.base` as the third argument.
  - `main.ts:86–88`: `createRenderer(app)`; drop the comment about the context.
  - `graphicsMenu.ts:45`: the hint becomes `'Removes jagged edges (anti-aliasing).'`.
- [ ] **Step 7: Run the gate.** `npm run typecheck && npm test && npm run build`. Expected: PASS; note the three.js chunk's size in the report.
- [ ] **Step 8: Check it in the browser.** `node scripts/shots.mjs --out "$SCRATCH/shots/2-route"`. The pictures match `0-today` by eye on all three presets (tone mapping is still off). Then `scripts/bench.sh high low`: no frame over 50 ms after the start settles, and High's first frame after the start is not a compile (the bench's `start` settles as fast as before, within noise).
- [ ] **Step 9: Commit** `feat(gfx): the draw route and the scene target; Smoothing applies at once`. Send the SHA.

### Task 3: Soft corner shadows and Glow & colour

**Files:**
- Create: `src/render/gfx/finishPasses.ts`
- Modify: `src/render/gfx/finish.ts`, `src/render/gfx/settings.ts:77–85` (`AVAILABLE`), `src/dev/shots.ts` (a step drill)
- Test: `tests/render/gfx/finishPasses.test.ts`; extend `tests/render/gfx/finish.test.ts`, `tests/render/gfx/settings.test.ts`, `tests/dev/shots.test.ts`

**Interfaces:**
- Consumes: `Finish`, `FinishPlan` (Task 2).
- Produces:
  ```ts
  // finishPasses.ts
  export const FINISH_LOOK: {
    ao: { radius: 0.7; distanceExponent: 1; thickness: 1; scale: 1; samples: 16; distanceFallOff: 1 };
    denoise: { lumaPhi: 10; depthPhi: 2; normalPhi: 3; radius: 6; rings: 2; samples: 16 };
    aoBlend: 1; aoScale: 1;                              // aoScale: the AO buffers' share of the drawing buffer
    bloom: { strength: 0.3; radius: 0.5; threshold: 2.5 };
    grade: { saturation: 1.12; contrast: 1.1; vignette: 0.32; gain: readonly [1.04, 1.0, 0.95] };
  };
  export const COMBINE_FRAGMENT: string;                  // beauty × AO, guarded
  export const GRADE_FRAGMENT: string;                    // saturation, contrast round 0.18, vignette
  /** An object GTAO must not see: `userData.noAO`, a transparent or alpha-tested material, a sprite. */
  export function skipsAO(o: THREE.Object3D): boolean;
  ```
- `Finish` gains `readonly passes: { ao: Pass; bloom: Pass; grade: Pass }` (`Pass` from `three/addons/postprocessing/Pass.js`); the rest of its shape does not change. `AVAILABLE` gains `'ao'` and `'glow'`.
- `shots.ts` gains `export async function stepDrill(game, graphics): Promise<void>`, logging `STEP {"ao":ms,"glow":ms,"undo":ms,"route":ms}`: the longest frame in the 30 frames after each change.

- [ ] **Step 1: Write the failing tests**

```ts
test('the combine pass guards NaN and huge values; the grade clamps before pow (§5.2)', () => {
  expect(COMBINE_FRAGMENT).toMatch(/isnan/); expect(COMBINE_FRAGMENT).toMatch(/min\(\s*c\.rgb\s*,\s*vec3\(\s*64\.0\s*\)\s*\)/);
  const pow = GRADE_FRAGMENT.indexOf('pow('); expect(pow).toBeGreaterThan(0);
  expect(GRADE_FRAGMENT.slice(0, pow)).toMatch(/max\([^;]*0\.0\s*\)/);
});
test('GTAO skips what glows through, what is see-through, and what asks to be skipped', () => {
  const m = (p: THREE.MeshStandardMaterialParameters) => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(p));
  expect(skipsAO(m({}))).toBe(false);
  expect(skipsAO(m({ transparent: true }))).toBe(true);
  expect(skipsAO(m({ alphaTest: 0.5 }))).toBe(true);
  const o = m({}); o.userData.noAO = true; expect(skipsAO(o)).toBe(true);
  expect(skipsAO(new THREE.Sprite())).toBe(true);
});
test('the plan turns passes on and off without remaking anything', () => {
  f.apply(finishPlan(high, high, true)); const t = f.sceneTarget;
  f.apply(finishPlan({ ...high, ao: false }, high, true)); expect(f.passes.ao.enabled).toBe(false); expect(f.passes.bloom.enabled).toBe(true);
  f.apply(finishPlan({ ...high, glow: false }, high, true)); expect(f.passes.bloom.enabled).toBe(false); expect(f.passes.grade.enabled).toBe(false);
  expect(f.sceneTarget).toBe(t);
});
test('Soft corner shadows and Glow & colour are shown now', () =>
  expect([...AVAILABLE].sort()).toEqual(['ao', 'autoSmooth', 'dynamicRes', 'fpsLimit', 'glow', 'resScale', 'shadows', 'showFps', 'smoothing']));
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/render/gfx/finishPasses.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the passes in `Finish`,** in this order: AO (`GTAOPass`, `output = Off`) → combine → `UnrealBloomPass` → grade → `OutputPass`. Glow & colour off turns bloom and grade off together.
  - **AO** draws its own normals and depth, as the mockup does. Around that draw: hide every visible object `skipsAO` names (one stored callback and one reused array per frame, no closure made), and set `renderer.shadowMap.autoUpdate = false`, so the shadow map is not drawn a second time; restore both after.
  - **Combine** multiplies the picture by the denoised AO, with the AO fading out where the picture's luminance is between 3 and 8 (glowing things are never darkened), NaN read as no AO, and the colour held to 0..64.
  - **Grade** works on `max(colour, 0)`: saturation, then contrast as `0.18 × pow(c / 0.18, contrast)`, then the vignette.
  - AO's buffers are `aoScale` of the drawing buffer; bloom's follow the drawing buffer.
- [ ] **Step 4: Extend `Finish.compile` to warm the passes.** On the `passes` route it runs every pass once, all enabled whatever the plan, with the output going to the 1 × 1 scratch target. That compiles each pass's program and GTAO's normal material for every kind of object in the scene (plain, instanced, skinned), while `nightFlow.warmUp` has the Husks and the veil shown. Nothing reaches the canvas.
- [ ] **Step 5: Add the step drill to `shots.ts`** (`?shots=1&preset=high&drill=1`): at `base-dusk`, `graphics.set('ao', false)`, then `set('glow', false)`, then both back on, then `choose('low')` (a route change). The first three keep the route, since Smoothing is still on.
- [ ] **Step 6: Run the gate, then the browser checks.**
  - `node scripts/shots.mjs --out "$SCRATCH/shots/3-passes"`. High shows darker corners where walls meet the ground and under roofs; nothing has black blobs; Low matches `0-today`.
  - The drill on the M5: `ao`, `glow` and `undo` under 50 ms each, and the next screenshot differs. Report `route` as measured (it recompiles; it is a menu action).
  - Glow has little to light yet: today's emissives are under the 2.5 threshold. It shows on the sun and moon from Task 4, and on windows and fire in stage 2. Say so in the report; do not lower the threshold to force it.
- [ ] **Step 7: Commit** `feat(gfx): soft corner shadows, glow and the colour grade, stepped without a recompile`.

### Task 4: The sky, the fog and tone mapping

**Files:**
- Create: `src/render/gfx/skyHook.ts` (pure), `src/render/gfx/skyLook.ts` (pure), `src/render/gfx/skyDome.ts`
- Modify: `src/render/sky.ts` (**hot: needs the story session's OK**; two commits) — `Look` (`:23`), the keyframes (`:25–36`), `mixLook` (`:71–80`), `applySky`'s last line (`:133`); `src/render/scene.ts` (hot: safe) — `createRenderer`, the fog line (`:174`), and the hook's registration after it
- Test: `tests/render/gfx/skyLook.test.ts`, `tests/render/gfx/skyDome.test.ts`; extend `tests/render/sky.test.ts`, `tests/render/scene.test.ts`
- Read only: `Game.ts:626–627` (p4-int `:874–876`: `skyAt(this.beyondShown ? ENDING_LIGHT : tp)`, `applySky`, `dimLights`)

**Interfaces:**
- Produces:
  ```ts
  // sky.ts: Sky and Look gain three blended numbers
  exposure: number;   // tone-mapping exposure
  env: number;        // the environment light's intensity (Task 5 reads it)
  night: number;      // 0 a day sky … 1 a night sky

  // skyHook.ts (pure)
  export const skyHooks: WeakMap<object, (sky: Sky) => void>;   // keyed by the scene; applySky calls the scene's

  // skyLook.ts (pure)
  export const FOG_LEFT_AT_FAR = 0.05;
  export function fogDensity(fogFar: number): number;            // sqrt(-ln(FOG_LEFT_AT_FAR)) / max(1, fogFar)
  export function hazeOf(fogFar: number): number;                // 0 by day … 1 once the fog is FAR_PLANE.blend m in: skyView's own blend
  export interface SkyParams { turbidity: number; rayleigh: number; mieCoefficient: number; mieDirectionalG: number; scale: number; cloudTime: number; stars: number }
  export function skyParams(sky: Sky, out: SkyParams): SkyParams;

  // skyDome.ts
  export class SkyDome {
    readonly group: THREE.Group;        // the day dome, the night dome, the stars and the moon
    readonly envScene: THREE.Scene;     // the same two domes with no sun disc, moon or stars (Task 5)
    readonly dayMaterial: THREE.ShaderMaterial;
    set(sky: Sky): void;                // every uniform, from the Sky value alone; allocates nothing
    dispose(): void;
  }
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// skyLook.test.ts
test('the fog leaves 5 % at fogFar, by day and by night', () => {
  for (const far of [110, 25]) expect(Math.exp(-((fogDensity(far) * far) ** 2))).toBeCloseTo(0.05, 3);
});
test('the haze follows skyView: none by day, full at night', () => {
  expect(hazeOf(CONFIG.FOG_DAY)).toBe(0); expect(hazeOf(CONFIG.FOG_NIGHT)).toBe(1);
});
test('a high sun is a clear sky, a low sun a dusk sky; the night sky has no day in it', () => {
  const noon = skyParams(skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), blank());
  expect(noon).toMatchObject({ turbidity: 4, rayleigh: 1.3, mieCoefficient: 0.004, mieDirectionalG: 0.8, stars: 0 });
  const low = skyParams(skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 }), blank());
  expect(low.turbidity).toBeGreaterThan(noon.turbidity); expect(low.rayleigh).toBeGreaterThan(noon.rayleigh);
  const night = skyParams(skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 }), blank());
  expect(night.scale).toBe(0); expect(night.stars).toBe(1);
});
test('Review Focus 3: clouds drift with the light, so a fixed TimePoint is a still sky, and the sun never jumps them', () => {
  const at = (t: number) => skyParams(skyAt({ day: 1, phase: 'day', t }), blank()).cloudTime;
  expect(at(100)).toBe(at(100)); expect(at(101)).toBeGreaterThan(at(100));
  const duskStart = skyParams(skyAt({ day: 1, phase: 'dusk', t: 0 }), blank()).cloudTime;
  expect(duskStart).toBeCloseTo(at(CONFIG.DAY), 6);
});
test('a Sky with a zero sun vector or no fog distance gives finite numbers', () => {
  const odd = { ...skyAt({ day: 1, phase: 'day', t: 0 }), sunDir: { x: 0, y: 0, z: 0 }, fogFar: 0 };
  for (const x of Object.values(skyParams(odd, blank()))) expect(Number.isFinite(x)).toBe(true);
  expect(Number.isFinite(fogDensity(0))).toBe(true);
});

// sky.test.ts
test('every keyframe carries an exposure, an environment level and a night amount, blended like the rest', () => {
  const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), night = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 });
  expect(noon).toMatchObject({ exposure: 0.78, env: 0.42, night: 0 });
  expect(night).toMatchObject({ exposure: 1.6, env: 0.6, night: 1 });
});
test('applySky calls the scene\'s hook with the sky it was given, and does nothing more without one', () => { /* skyHooks.set(scene, spy) */ });

// skyDome.test.ts
test('the day dome is three\'s Sky, patched: it still carries the scale and the haze', () => {
  const d = new SkyDome(); expect(d.dayMaterial.fragmentShader).toMatch(/skyScale/); expect(d.dayMaterial.fragmentShader).toMatch(/hazeColor/);
});
test('everything in the sky sits behind the world and Phase 4\'s dawn sky, and GTAO skips it', () => {
  new SkyDome().group.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) {
    expect(o.renderOrder).toBeLessThan(-1); expect(o.frustumCulled).toBe(false); expect(o.userData.noAO).toBe(true);
    const m = (o as THREE.Mesh).material as THREE.Material; expect(m.depthWrite).toBe(false); expect((m as THREE.ShaderMaterial).fog).toBeFalsy();
  } });
});
test('Review Focus 3: set() is the Sky value and nothing else: the ending\'s morning light after a night', () => {
  const d = new SkyDome(); const morning = skyAt({ day: 1, phase: 'day', t: 0 });
  d.set(skyAt({ day: 3, phase: 'night', t: 60 })); d.set(morning); const a = snapshot(d); // snapshot: every uniform's value, the stars' opacity, the moon's place
  const fresh = new SkyDome(); fresh.set(morning); expect(a).toEqual(snapshot(fresh));
});
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/render/gfx/skyLook.test.ts tests/render/gfx/skyDome.test.ts tests/render/sky.test.ts`. Expected: FAIL.
- [ ] **Step 3: `sky.ts`, commit A (ask first; send the SHA).** Add `exposure`, `env` and `night` to `Look`, give each keyframe its values, blend them in `mixLook`, and make `skyHooks.get(scene)?.(sky)` the last line of `applySky`. Change no other number in this commit. Starting values:

  | Keyframe | exposure | env | night |
  |---|---|---|---|
  | MORNING | 0.85 | 0.42 | 0 |
  | NOON | 0.78 | 0.42 | 0 |
  | EVENING | 0.85 | 0.45 | 0 |
  | DUSK | 1.0 | 0.6 | 0 |
  | EMBER | 1.15 | 0.5 | 0.35 |
  | GLOAM | 1.35 | 0.4 | 0.8 |
  | NIGHT | 1.6 | 0.6 | 1 |
  | MOONSET | 1.6 | 0.15 | 1 |
  | DAWN | 1.1 | 0.5 | 0.5 |

  Commit `feat(sky): each keyframe carries exposure, environment level and night amount; applySky calls the scene's hook`.
- [ ] **Step 4: Implement `skyLook.ts`.** The Preetham numbers blend by the sun's height: at 30° up or more `4, 1.3, 0.004, 0.8`; at 8° or less `9, 3, 0.008, 0.9`. `scale` is `0.5 × (1 − night)`. `stars` is `night`. `cloudTime` is the light's angle along its arc (`atan2(hypot(y, z), x)`, 0 at rising) times 246 s per radian, the day's own pace.
- [ ] **Step 5: Implement `skyDome.ts`.**
  - The **day dome** is `three/addons/objects/Sky.js` with its fragment patched (as the mockup's `scaleSky` does) to multiply by `skyScale` and blend toward `hazeColor` by a mask; clouds on (`cloudCoverage 0.4`, `cloudDensity 0.5`), `time` from `cloudTime`. It is drawn additively over the night dome.
  - The **night dome** is the mockup's gradient dome (top `0x040a1c`, horizon `0x121c34`, below `0x080a12`, cloud `0x1a2236`, cover 0.25), times `night`, with the same haze.
  - **Haze:** below about 45° both domes are the fog colour by `hazeOf(fogFar)`, fading out by 70°, so a wall the fog has swallowed never stands out against the sky (ruling R17's seam).
  - **Stars:** 2,400 points on a seeded upper dome (seed 17), colour `(1.6, 1.6, 1.8)`, opacity `stars`. **Moon:** a disc about 1° across, colour `(3.5, 3.4, 3.1)`, on `sunDir` when `isMoon`.
  - Everything is at infinity: a rotation-only view, depth at the far plane (`gl_Position.z = gl_Position.w`), no fog, no depth write, `frustumCulled = false`, `renderOrder = -3` (night dome) and `-2` (the rest), `userData.noAO = true`. The night's far plane is 35 m, so nothing here may depend on it.
  - `envScene` holds a second pair of domes sharing the uniforms, with `showSunDisc` 0.
- [ ] **Step 6: Hook `scene.ts`.** `createRenderer`: `renderer.toneMapping = THREE.ACESFilmicToneMapping`. `createScene`: `scene.fog = new THREE.FogExp2(SKY, fogDensity(CONFIG.FOG_DAY))`; add the dome's group; register the scene's hook, which sets `renderer.toneMappingExposure = sky.exposure`, the fog's colour and `fogDensity(sky.fogFar)`, and calls `dome.set(sky)`. `dispose` removes the hook and disposes the dome. Update `scene.test.ts` for the fog's type.
- [ ] **Step 7: `sky.ts`, commit B (ask first; send the SHA): the light's numbers.** Retune the existing fields toward the mockup's look C: the sun at NOON `0xfff1dc` at 4.2, at DUSK `0xff9050` at 3.2, at NIGHT `0x9fb6ff` at 1.0; fog colours NOON `0xb4c2cc`, DUSK `0xc08a70`, NIGHT `0x0c1424`; the others blended between by eye. Leave `ambient` alone until Task 5. Update the pinned values in `tests/render/sky.test.ts`. Commit `feat(sky): the sun, moon and fog retuned for the physical sky and ACES`.
- [ ] **Step 8: Run the gate, then shoot.** `node scripts/shots.mjs --out "$SCRATCH/shots/4-sky"`. Check against `c-afternoon.jpg` and `c-dusk.jpg`: a blue sky with clouds and a sun, an orange dusk, stars and a moon at night; no seam where far walls meet the sky at any time; Low shows the same sky and tone as High. The ambient is still flat; Task 5 fixes that.
- [ ] **Step 9: Commit** `feat(gfx): a physical sky with clouds, stars and a moon, exponential fog and ACES with exposure per phase`. Send the SHA.

### Task 5: Light from the sky (the environment)

**Files:**
- Create: `src/render/gfx/envPolicy.ts` (pure), `src/render/gfx/envLight.ts`
- Modify: `src/render/scene.ts` (hot: safe) — the hook from Task 4, the route's target and the context-restored listener from Task 2; `src/render/sky.ts` (**hot: needs OK**; one numbers-only commit: `ambient`); `src/main.ts:547` (hot: safe) — one idle warm step; `src/dev/shots.ts` (a 60 s dusk)
- Test: `tests/render/gfx/envPolicy.test.ts`, `tests/render/gfx/envLight.test.ts`

**Interfaces:**
- Consumes: `SkyDome.envScene`, `Sky.env`, `Sky.night` (Task 4).
- Produces:
  ```ts
  // envPolicy.ts (pure)
  export const ENV_LIVE_MS = 8, ENV_MIN_GAP_MS = 4000, ENV_SUN_DEG = 3, ENV_LEVEL = 0.04, ENV_JUMP = 4;
  export type EnvMode = 'live' | 'held';
  export function envMode(bakeMs: number): EnvMode;                         // ≤ ENV_LIVE_MS → live
  export interface EnvKey { x: number; y: number; z: number; night: number; r: number; g: number; b: number }
  export function envKey(sky: Sky, out: EnvKey): EnvKey;                    // the light's direction, the night amount, the sun's colour 0..1
  /** How far the sky has moved, in thresholds: 1 is enough to show. */
  export function envMoved(last: EnvKey, now: EnvKey): number;
  export function envDue(last: EnvKey, now: EnvKey, sinceMs: number): boolean; // moved ≥ ENV_JUMP, or moved ≥ 1 and sinceMs ≥ ENV_MIN_GAP_MS
  export function heldMap(sky: Sky): 'day' | 'night';                       // by sky.isMoon

  // envLight.ts
  export interface EnvBaker {
    bake(envScene: THREE.Scene): { texture: THREE.Texture; dispose(): void };
    /** One more bake, timed to the end of the graphics chip's work, in ms. */
    timeBake(envScene: THREE.Scene): number;
  }
  export function pmremBaker(renderer: THREE.WebGLRenderer): EnvBaker;      // one PMREMGenerator per renderer, for the session
  export class EnvLight {
    constructor(scene: THREE.Scene, dome: SkyDome, baker: EnvBaker, mode?: EnvMode);
    build(day: Sky, night: Sky): void;      // once, behind the loading: bakes both, times a third, picks the mode
    readonly built: boolean;
    update(sky: Sky, nowMs: number): void;  // per frame: environmentIntensity always; once built, the map, and a bake when due (live)
    readonly mode: EnvMode;
    readonly bakes: number;                 // how many since build
    contextRestored(): void;
    dispose(): void;
  }
  export function warmEnv(renderer: THREE.WebGLRenderer): void;   // one throwaway bake, for the idle warm steps
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('a bake of 8 ms or less runs live; a dearer one is held', () => {
  expect(envMode(6)).toBe('live'); expect(envMode(8)).toBe('live'); expect(envMode(8.1)).toBe('held'); expect(envMode(Infinity)).toBe('held');
});
test('the sky has moved enough to show after 3° of sun, or 0.04 of night or colour', () => {
  const a = key({ x: 1, y: 0, z: 0 }), turned = key(rotate(a, 3)), barely = key(rotate(a, 1));
  expect(envMoved(a, turned)).toBeGreaterThanOrEqual(1); expect(envMoved(a, barely)).toBeLessThan(1);
  expect(envMoved(a, { ...a, night: a.night + 0.04 })).toBeGreaterThanOrEqual(1);
});
test('a small move waits out the gap; nothing moves, nothing bakes', () => {
  expect(envDue(a, turned, 1000)).toBe(false); expect(envDue(a, turned, 4000)).toBe(true); expect(envDue(a, a, 1e9)).toBe(false);
});
test('Review Focus 3: a jump (a debug time key, sleeping to dawn, the ending\'s light) bakes at once', () =>
  expect(envDue(key(skyAt({ day: 1, phase: 'night', t: 60 })), key(skyAt({ day: 1, phase: 'day', t: 0 })), 0)).toBe(true));
test('held: the day map by sun, the night map by moon', () => {
  expect(heldMap(skyAt({ day: 1, phase: 'dusk', t: 50 }))).toBe('day'); expect(heldMap(skyAt({ day: 1, phase: 'night', t: 1 }))).toBe('night');
});
// envLight.test.ts — with a counting EnvBaker in place of pmremBaker
test('held never bakes after build; live bakes when due and frees the map it replaces', () => { /* bakes stays 2 in held over a whole day of update(); in live it grows, and each replaced target is disposed once */ });
test('the intensity is the Sky\'s, every frame, in both modes, built or not; before build nothing is baked', () => { /* scene.environmentIntensity === sky.env; bakes 0 */ });
test('Review Focus 2: after a restored context the next update bakes again, in both modes', () => { /* contextRestored(); update → bakes grows, scene.environment is a new texture */ });
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/render/gfx/envPolicy.test.ts tests/render/gfx/envLight.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `envPolicy.ts`.** `envMoved` is the largest of: the angle between the two directions over `ENV_SUN_DEG`, the night difference over `ENV_LEVEL`, and each colour channel's difference over `ENV_LEVEL`.
- [ ] **Step 4: Implement `envLight.ts`.** `pmremBaker` keeps one `PMREMGenerator` per renderer for the session (a `WeakMap`), so its shaders compile once. A bake is `fromScene(dome.envScene, 0, 0.1, 1000)` after `dome.set(sky)`; the map it replaces is disposed once the new one is on the scene. `build` bakes the day map and the night map, then sets the mode from `timeBake` (one more bake and a single 1 × 1 `readPixels`); the constructor's `mode` overrides, and `?env=live|held` on the dev server passes it. Once built, `scene.environment` is never null again: a null would change every material's program. In `held`, `update` only picks `heldMap(sky)`'s map; the swap falls on the sun and moon hand-over, where `env` is 0.15 and the directional light almost nothing. `update` allocates nothing unless it bakes.
- [ ] **Step 5: Hook `scene.ts` and `main.ts`.** In `createScene`: make the `EnvLight` with `pmremBaker(renderer)`. The route's target becomes a small object there whose `compile` first builds the environment if it is not built (with `skyAt` of noon and of mid-night), then calls `finish.compile`: the map must be on the scene before its materials compile, and `Game` compiles before the first frame, behind the loading. `createScene` itself bakes nothing, so it still runs in Node. The Task 4 hook ends with `env.update(sky, performance.now())`; the context-restored listener calls `env.contextRestored()`; `dispose` disposes it. In `main.ts`, the list handed to `warmWhenIdle` becomes one const array of `WARM_STEPS` plus `() => warmEnv(renderer)`, so the first run does not pay the 150–280 ms compile.
- [ ] **Step 6: `sky.ts`, numbers-only commit (ask first; send the SHA).** With the sky now lighting the scene, cut each keyframe's `ambient` to a fill: a quarter of today's as the start (NOON 0.33, NIGHT 0.09), then by eye against the references. Commit `feat(sky): the hemisphere light is a fill now that the sky lights the scene`.
- [ ] **Step 7: Measure the bake on the M5.** Add to the dev server a console line per bake, `ENV {mode, ms}` (the frame interval of the frame that baked). Run `node scripts/shots.mjs --presets high --out "$SCRATCH/shots/5-env"` with the clock left running through one dusk (`?shots=1&preset=high&dusk=1`: 60 s at `base-dusk`). Expected: `mode` is `live`; no baked frame over 25 ms (the hard limit is 50). If one is, raise `ENV_MIN_GAP_MS` and `ENV_SUN_DEG` until none is, and record the numbers. Then run it once with `?env=held` and check dusk still reads warm.
- [ ] **Step 8: Run the gate, shoot all three presets, compare with `c-afternoon.jpg` and `c-dusk.jpg`,** and tune `env`, `ambient` and `exposure` (in `sky.ts`, under the same OK) until afternoon and dusk match by eye. Night is Task 8's.
- [ ] **Step 9: Commit** `feat(gfx): light from the sky, baked live where it is cheap and held where it is not`. Send the SHA.

### Task 6: The test draws what the game draws

**Files:**
- Modify: `src/render/gfx/probe.ts` (`buildProbeScene` `:96`, `prepare`/`begin` `:333–365`, the frame's draw)
- Test: extend `tests/render/gfx/probe.test.ts`

**Interfaces:**
- Consumes: `Finish`, `finishPlan`, `floatTargets`, `routeRenderer` (Task 2); `SkyDome` (Task 4); `EnvLight` with mode `'held'` (Task 5).
- Produces: `ProbeScene` gains `finishFor(values: GraphicsValues): FinishPlan`. `runProbe`'s signature and what it resolves are unchanged.

- [ ] **Step 1: Write the failing test**

```ts
test('each preset is measured with its own passes and its own smoothing', () => {
  const s = buildProbeScene(16 / 9);
  expect(s.finishFor(presetValues('high', desk))).toEqual({ route: 'passes', samples: 4, ao: true, glow: true });
  expect(s.finishFor(presetValues('medium', desk))).toEqual({ route: 'passes', samples: 0, ao: false, glow: true });
  expect(s.finishFor(presetValues('low', desk)).route).toBe('direct');
});
test('the test scene is lit as a run is: a sky dome, exponential fog, an environment', () => { /* a SkyDome group in the scene; scene.fog is FogExp2 */ });
```

- [ ] **Step 2: Run it and see it fail.** `npx vitest run tests/render/gfx/probe.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement it.** The test scene gets a `SkyDome` set to dusk (spec §6.4: "at dusk with all finishing passes") and a held `EnvLight`. For each preset, `begin` binds the session's `Finish` to the test scene, applies `finishFor(values)` and sizes it; the routed `compileAsync` in `prepare` compiles and warms it; frames draw through the route. On every way out (finished, aborted, hidden, lost context) the probe undoes its route, unbinds, and restores what it changed, as it does the size and pixel ratio today. A run that starts mid-test binds after the probe has let go (the existing abort path).
- [ ] **Step 4: Run the gate, then the browser.** Open the title page in a throwaway profile (first start) and let the test run: it settles on a preset, the title still paints during it, and the bench after it (`scripts/bench.sh high`) starts as fast as before. Record the times it measured for High, Medium and Low on the M5 beside stage 0's.
- [ ] **Step 5: Commit** `feat(gfx): the graphics test measures each preset through its own passes and smoothing`.

### Task 7: The texture worker and its cache

**Files:**
- Create: `src/render/gfx/painters.ts` (pure), `src/render/gfx/paintSlices.ts` (pure), `src/render/gfx/paintCache.ts`, `src/render/gfx/paintWorker.ts`, `src/render/gfx/textureBank.ts`
- Modify: `src/render/textures.ts` (**hot: needs the story session's OK**; two commits) — the painters (`:53–265`) move out, then `makeTextures` (`:21–31`) and `toTexture` (`:33–51`) read from the bank; `src/main.ts` (hot: safe) — start the bank at load
- Test: `tests/render/gfx/painters.test.ts`, `tests/render/gfx/paintSlices.test.ts`, `tests/render/gfx/paintCache.test.ts`, `tests/render/gfx/textureBank.test.ts`; extend `tests/render/textures.test.ts`, `tests/purity.test.ts`
- Read only: `Game.ts:223` (p4-int `:263`): `makeTextures()` is called with no arguments and must stay synchronous

**Interfaces:**
- Produces:
  ```ts
  // painters.ts (pure): today's painters, byte for byte, as jobs that can be stopped between units
  export const PAINT_VERSION = 1;
  export type PaintName = 'stone' | 'floor' | 'grass' | 'groove' | 'burrow' | 'vine' | 'paper';
  export const PAINT_SIZE: Record<PaintName, { w: number; h: number }>;
  export const PAINT_FLAT: Record<PaintName, readonly [number, number, number, number]>;   // a stand-in colour, 0..255
  export interface PaintJob { readonly out: Uint8Array<ArrayBuffer>; step(): boolean }      // one row, or one group of stamps; false when done
  export function paintJob(name: PaintName): PaintJob;
  export function paintAll(name: PaintName): Uint8Array<ArrayBuffer>;

  // paintSlices.ts (pure)
  export const SLICE_MS = 8, SLICE_STOP_MS = 6;
  export function paintSliced(job: PaintJob, now: () => number, rest: () => Promise<void>): Promise<Uint8Array<ArrayBuffer>>;

  // paintCache.ts
  export const TEXTURE_DB = 'shiftwall-textures', TEXTURE_STORE = 'painted', CACHE_OPEN_MS = 1500;
  export const cacheKey = (name: PaintName): string;                                        // `${name}@${w}x${h}@v${PAINT_VERSION}`
  export interface PaintCache { get(name: PaintName): Promise<Uint8Array<ArrayBuffer> | null>; put(name: PaintName, data: Uint8Array): Promise<void> }
  export function openPaintCache(idb: IDBFactory | undefined): Promise<PaintCache | null>;  // null when blocked, hanging or absent; never rejects

  // textureBank.ts
  export interface PaintWorker { paint(name: PaintName): Promise<Uint8Array<ArrayBuffer>>; close(): void }
  export interface BankDeps { cache: Promise<PaintCache | null>; worker: (() => PaintWorker) | null; now(): number; rest(): Promise<void> }
  export class TextureBank {
    constructor(deps: BankDeps);
    prepare(names: readonly PaintName[]): Promise<void>;        // cache → worker → slices on this thread; never rejects
    ready(name: PaintName): Uint8Array<ArrayBuffer> | null;
    whenReady(name: PaintName, fn: (data: Uint8Array<ArrayBuffer>) => void): void;
  }
  export function sessionBank(): TextureBank | null;
  export function startSessionBank(deps: BankDeps): TextureBank;
  ```

- [ ] **Step 1: Pin today's pixels (before any move).** Add to `tests/render/textures.test.ts` an FNV-1a hash of each of the seven textures' bytes as `makeTextures()` gives them in Node today, written as literals. Run it: PASS. Commit `test(textures): pin every painted texture's bytes`.
- [ ] **Step 2: Write the failing tests**

```ts
// painters.test.ts
test('each job paints the pinned bytes, however it is stepped', () => {
  for (const n of NAMES) { expect(fnv(paintAll(n))).toBe(PINNED[n]); const j = paintJob(n); let steps = 0; while (j.step()) steps++; expect(fnv(j.out)).toBe(PINNED[n]); expect(steps).toBeGreaterThan(8); }
});
// paintSlices.test.ts — a fake clock that each step() advances by 1.5 ms
test('no slice runs 8 ms: it rests once 6 ms have gone', async () => {
  const data = await paintSliced(job, now, rest);
  expect(Math.max(...sliceLengths)).toBeLessThanOrEqual(SLICE_MS); expect(rests).toBeGreaterThan(10); expect(fnv(data)).toBe(PINNED.stone);
});
// paintCache.test.ts — a small in-memory IDBFactory fake
test('Review Focus 4: no IndexedDB, an open that throws, and an open that never answers all give null', async () => {
  expect(await openPaintCache(undefined)).toBeNull(); expect(await openPaintCache(throwing)).toBeNull(); expect(await openPaintCache(hanging)).toBeNull(); // after CACHE_OPEN_MS on fake timers
});
test('Review Focus 4: a record of the wrong length, or from an older version, reads as none', async () => { /* get → null; the old version's records are gone after open */ });
test('a put that the quota refuses is swallowed', async () => { /* put resolves */ });
// textureBank.test.ts
test('from the cache when it is there: the worker is never started', async () => { /* … */ });
test('painted by the worker, then put in the cache', async () => { /* … */ });
test('Review Focus 4: no Worker, a worker that throws on start, and one whose paint rejects all fall back to slices', async () => {
  for (const worker of [null, () => { throw new Error('blocked'); }, () => ({ paint: () => Promise.reject(new Error('died')), close() {} })]) {
    const bank = new TextureBank({ cache: Promise.resolve(null), worker, now, rest }); await bank.prepare(['grass']);
    expect(fnv(bank.ready('grass')!)).toBe(PINNED.grass); expect(Math.max(...sliceLengths)).toBeLessThanOrEqual(SLICE_MS);
  }
});
test('whenReady answers at once for bytes in hand, later for bytes still being painted', async () => { /* … */ });
// textures.test.ts
test('with no bank (Node, the dev line-up) makeTextures paints at once, the pinned bytes', () => { /* as today */ });
test('with a bank not ready yet, a texture starts as its flat colour and takes its pixels when they come', async () => { /* image is PAINT_FLAT; after prepare(), the pinned bytes and a bumped version */ });
```

- [ ] **Step 3: Run them and see them fail.** `npx vitest run tests/render/gfx/painters.test.ts tests/render/gfx/paintSlices.test.ts tests/render/gfx/paintCache.test.ts tests/render/gfx/textureBank.test.ts`. Expected: FAIL.
- [ ] **Step 4: `textures.ts`, commit A (ask first; send the SHA): move the painters.** `painters.ts` takes `paint`, the helpers and every painter unchanged, reshaped as jobs: a texel painter's unit is one row; `vine`'s units are its crown and each strand, sharing one seeded sequence. `textures.ts` keeps `Textures`, `TEXTURE_METRES`, `makeTextures` and `toTexture`, and paints with `paintAll`. Add `src/render/gfx/painters.ts` and `paintSlices.ts` to the purity test's list. The pin test still passes. Commit `refactor(textures): the painters are a pure module, as jobs that can stop between rows`.
- [ ] **Step 5: Implement `paintSlices.ts`, `paintCache.ts`, `paintWorker.ts` and `textureBank.ts`.**
  - The worker is a module worker (`new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module' })`) that imports only `painters.ts`, answers `{ id, name }` with `{ id, data }` and transfers the buffer.
  - The bank asks the cache first, then the worker, one texture at a time; anything that fails falls to `paintSliced` on this thread, resting on `requestIdleCallback` (a `setTimeout` where there is none).
  - Opening the cache empties the store of every key not ending in `@v${PAINT_VERSION}`.
- [ ] **Step 6: `textures.ts`, commit B (ask first; send the SHA): read from the bank.** `makeTextures` asks `sessionBank()` for each texture. Bytes in hand: as today. No bank: `paintAll`, as today. A bank still painting: a canvas of the right size filled with `PAINT_FLAT[name]`, then `whenReady` puts the pixels in and sets `needsUpdate`, at most two textures per animation frame (§5.3). Orientation, colour space, wrapping and mipmaps stay as they are. `main.ts` calls `startSessionBank` right after the renderer is made, and `prepare`s all seven. Commit `feat(textures): painted in a worker, cached in the browser, and never on the frame that starts a run`.
- [ ] **Step 7: Run the gate, then the browser checks,** each in a fresh throwaway profile:
  - A first start: Chrome's Performance panel (or the bench's long-task list) shows no long task from painting; the build's worker chunk is under 20 kB.
  - A second start in the same profile: nothing is painted (a dev console line `[shiftwall] textures: 7 cached`).
  - `--incognito`, and once with `indexedDB` deleted from `window` before load and once with `Worker` deleted (a dev-only `?nocache=1&noworker=1`): the game starts, the textures appear, and no long task is over 50 ms.
  - `scripts/bench.sh high`: the start settles sooner than Task 6's by about the 85 ms the painting took.
- [ ] **Step 8: Commit** `feat(gfx): the texture worker and its IndexedDB cache, with a sliced fall-back`. Send the SHA. Stage 2 adds its PBR painters (albedo, normal, roughness) to `painters.ts`'s registry and bumps `PAINT_VERSION`.

### Task 8: A night that reads

**Files:**
- Modify: `src/render/sky.ts` (**hot: needs OK**; numbers only, one commit), `src/render/gfx/skyLook.ts` (`FOG_LEFT_AT_FAR`), `src/render/gfx/skyDome.ts` (the night dome's colours), `src/render/scene.ts` (hot: safe; `LANTERN_INTENSITY` `:96` only)
- Test: extend `tests/render/sky.test.ts`, `tests/dev/shots.test.ts`

**Interfaces:**
- Consumes: `scripts/shots.mjs` and `luma.json` (Task 1).
- Produces: `export const NIGHT_FLOORS = { mean: [0.06, 0.25], spread: 0.12 } as const` and `export function reads(l: Luma): boolean` in `src/dev/shots.ts`: a night frame reads when its mean luma is within the range and `p90 − p10` is at least the spread.

- [ ] **Step 1: Write the failing tests**

```ts
test('a night frame reads when it is neither black nor flat', () => {
  expect(reads({ mean: 0.1, p10: 0.02, p90: 0.2 })).toBe(true);
  expect(reads({ mean: 0.03, p10: 0.01, p90: 0.2 })).toBe(false);   // too dark
  expect(reads({ mean: 0.1, p10: 0.08, p90: 0.14 })).toBe(false);   // muddy
});
test('the night is the dimmest time and the moon is cool', () => {
  const night = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 }), noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
  expect(night.sunIntensity * night.exposure).toBeLessThan(noon.sunIntensity * noon.exposure);
  expect(night.sunColor & 255).toBeGreaterThan((night.sunColor >> 16) & 255); // bluer than red
});
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run tests/dev/shots.test.ts tests/render/sky.test.ts`. Expected: FAIL on `reads`.
- [ ] **Step 3: Shoot the night as it stands.** `node scripts/shots.mjs --out "$SCRATCH/shots/8-night-before"`. Read the four night views on Low, Medium and High, and `luma.json`.
- [ ] **Step 4: Tune, reshoot, repeat,** until every line below holds on Low, Medium and High. The levers, in the order to reach for them: the moon's intensity and the night's `env` (NIGHT keyframe); the night fog's colour, lighter and bluer than the walls so things stand against it; `FOG_LEFT_AT_FAR`; the night's `exposure`; the night dome's horizon colour; `LANTERN_INTENSITY`. Do not move `fogFar` (25 m is a game rule).
  - `corridor-night`: both walls, the floor and where they meet are plain at 10 m, and the corridor's far end fades into fog with no hard edge.
  - `corridor-night`: both Husks stand out from the wall by outline and by their cores, the nearer more than the farther.
  - `hide-night`: the hiding spot is found at 6 m without the lantern.
  - `corridor-night-lantern`: the lantern lights the walls warm to about 15 m and nothing burns white.
  - `base-night`: the people by the fire and the fire itself are the brightest things; the base reads warmer than the corridor (§5.9).
  - `reads(luma)` is true for all four night views on all three presets.
  - Afternoon and dusk still match Task 5's pictures.
  If the Husks do not stand out with every lever tried, stop and report: their core's brightness is one constant in `src/render/husk.ts:131`, a later-stage hot file, and changing it needs the story session's quiet window.
- [ ] **Step 5: Run the gate. Commit `sky.ts` alone first (ask first; send the SHA):** `feat(sky): the night's light tuned to read`, then the rest: `feat(gfx): night readability on every preset`.
- [ ] **Step 6: Leave `$SCRATCH/shots/8-night-before` and `$SCRATCH/shots/8-night` and a line per check in the report,** for the controller to send the user.

### Task 9: Fit Phase 4 (after it is in design)

**Blocked until** `lane/p4-int` has merged into `design/the-living-maze` and this branch is rebased onto it.

**Files:**
- Create: `src/render/gfx/unlit.ts`
- Modify: `src/render/scene.ts` (hot: safe) — one line in `dimLights`, and the routed compile's hook; `src/dev/shots.ts` (three views)
- Test: `tests/render/gfx/unlit.test.ts`; extend `tests/render/scene.test.ts`
- Read only: `src/render/beyond.ts` (`group.name = 'beyond'`, `dawnSky`, `dawnSun`), `src/render/shaft.ts` (`group.name = 'shaft'`), `src/render/storyProps.ts`, `src/render/props.ts`, `src/render/maze.ts`, `Game.ts:874–898`

**Interfaces:**
- Produces:
  ```ts
  // unlit.ts
  /** The names of sets whose unlit colours were authored for the screen: they hold steady whatever the exposure. */
  export const DISPLAY_SETS: readonly string[];                 // ['beyond', 'shaft']
  export const DISPLAY_GAIN = 1;                                // tuned in Step 5
  // As landed: DISPLAY_GAIN is a define's name ('DISPLAY_GAIN'), not a number; beyond.ts sets it on the sun alone,
  // to SUN_CORE_GAIN (4.5), once at build, and the hold is in the shader (DISPLAY_HELD_GLSL), not on the colours.
  export class DisplayHold {
    /** Finds DISPLAY_SETS under `root` and remembers their MeshBasicMaterials and each one's own colour. Call again when the scene grows. */
    find(root: THREE.Object3D): void;
    /** Each held material's colour = its own colour × DISPLAY_GAIN / exposure. Allocates nothing. */
    apply(exposure: number): void;
    readonly held: number;
  }
  ```

- [ ] **Step 1: Rebase, and run the whole gate** before changing anything. Fix only what the rebase broke.
- [ ] **Step 2: Write the failing tests**

```ts
test('a story scene\'s dark dims the sky\'s light too', () => {
  const kit = createScene(renderer, high); applySky(skyAt(noon), kit.lights, kit.scene);
  const env = kit.scene.environmentIntensity; kit.dimLights(0);
  expect(kit.scene.environmentIntensity).toBeCloseTo(env * 0.05, 6);     // STORY_DARK_FLOOR
});
test('placeCamera, dimLights and the fov reset are all still there', () => { /* the three exist and behave as Phase 4's own tests say */ });
test('the ending\'s sky and the shaft hold their colours whatever the exposure', () => {
  const hold = new DisplayHold(); const root = new THREE.Group(); root.add(createBeyond(exit).group, createShaft().group); hold.find(root);
  expect(hold.held).toBeGreaterThan(0);
  const sky = root.getObjectByName('dawnSky') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  hold.apply(1.6); expect(sky.material.color.r).toBeCloseTo(DISPLAY_GAIN / 1.6, 6);
  hold.apply(0.78); expect(sky.material.color.r).toBeCloseTo(DISPLAY_GAIN / 0.78, 6);
});
test('the names it looks for are the ones Phase 4 builds', () => {
  expect(createBeyond(exit).group.name).toBe('beyond'); expect(createShaft().group.name).toBe('shaft');
});
test('a set that is not in the scene is no error', () => { const h = new DisplayHold(); h.find(new THREE.Group()); h.apply(1); expect(h.held).toBe(0); });
```

- [ ] **Step 3: Run them and see them fail.** `npx vitest run tests/render/gfx/unlit.test.ts tests/render/scene.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement it.** In `dimLights`, after its two lines: `scene.environmentIntensity *= k;`. `DisplayHold.find(scene)` runs in the route target's `compile` in `createScene`, beside the environment's build (Game compiles after it builds, and again when the scene grows); `apply(sky.exposure)` runs in the sky hook. Emissive things and glows are not dimmed by `dimLights`: they are not lights, and Phase 4 does not dim them today.
- [ ] **Step 5: Shoot Phase 4's sets and compare with Phase 4 alone.** Add three views to `shots.ts`: `ending` (the door open on the slope), `shaft` (inside the lift), and `story-dark` (a scene at `lights: 0`). Reach them through Phase 4's own debug keys or scene player (read `src/game/debugKeys.ts` and the story scenes on the rebased branch; add nothing to those files). Shoot on High and Low, and shoot the same three on `design/the-living-maze` itself from a second worktree. Check:
  - `ending`: the dawn sky and sun are not washed out or grey; the slope's far end is not lost in fog; our dome does not show through or over theirs. Tune `DISPLAY_GAIN` until the sky matches Phase 4's own by eye.
  - `shaft`: the walls, cages and bulbs match Phase 4's own at day and at night (exposure 0.78 and 1.6).
  - `story-dark`: dark is dark. Nothing is lit by the sky.
  - Story props' emissives (`storyProps.ts:227`, intensity 1.3), the vault glyphs, the pages and the exit's daylight look as they do on design, with no black blobs and no halo they did not have.
  If the slope's fog cannot be fixed from outside (`beyond.ts` sets no `fog: false` on it), report it with the picture: the fix is one property in `beyond.ts` and **needs the story session's OK**.
- [ ] **Step 6: Run the gate. Commit** `feat(gfx): Phase 4's sets under the new light: the dark dims the sky, and unlit sets hold their colours`. Send the SHA and the pictures' folder.

### Task 10: Performance, before and after

**Files:**
- Modify: `src/render/gfx/finishPasses.ts` (`FINISH_LOOK`), `src/render/gfx/envPolicy.ts` (the constants), only if a target is missed
- Create: `docs/superpowers/plans/2026-11-27-graphics-stage1b-numbers.md`

**Interfaces:**
- Consumes: `scripts/bench.sh` and its `BENCH` line (stage 0); the step drill (Task 3); the `ENV` line (Task 5).

- [ ] **Step 1: Set up A and B side by side.** `git worktree add "$SCRATCH/bench-a" <the commit this plan started from>`, link its `node_modules` to this worktree's, and serve it on 5198 (`PORT=5198 scripts/bench.sh` from there). B is this branch on 5199. The machine is shared and noisy: run A and B in turn, three rounds each of `high medium low`, within one session, and take each scene's median. Note the load averages the script prints.
- [ ] **Step 2: Check the targets** at the bench's size (1512 × 945 at 2×) and once at the Dell's (`SIZE=3360,1890 DPR=2`):
  - High: every scene's average is 16.7 ms or less, and its 95th percentile under 20 ms.
  - No frame over 50 ms in any scene on any preset, after the start has settled.
  - Low costs no more than A's Low plus 10 %: it gained a sky and tone mapping, not the passes.
  - The start settles no later than A's plus 300 ms.
- [ ] **Step 3: Check what the bench does not see,** in headed Chrome on a throwaway profile, with the frame counter on:
  - The step drill: `ao`, `glow` and `undo` under 50 ms.
  - A resolution step (drag Render resolution from 100 % to 70 % mid-run): the frame that remakes the targets is under 50 ms.
  - A whole dusk on High: no `ENV` frame over 25 ms.
  - Chrome's Performance panel over 30 s of play at High: the JS heap does not saw-tooth. If it does, find what allocates per frame; the stock passes are suspects, and a pass that allocates is wrapped or its allocation hoisted.
  - `?drill=lose-context` on High: the picture comes back lit, with a sky.
- [ ] **Step 4: If High misses 60 fps, pull these levers one at a time,** re-running A/B after each: `aoScale` 1 → 0.5; AO `samples` 16 → 8 and denoise `samples` 16 → 8; bloom's buffers at half the drawing buffer; `ENV_MIN_GAP_MS` up. Stop at the first set that meets the targets, and reshoot High to confirm the look held.
- [ ] **Step 5: Write `2026-11-27-graphics-stage1b-numbers.md`:** the A/B table (preset × scene: average, 95th percentile, worst), the three.js chunk's size, the bake's cost and mode, the drill's times, the levers pulled, and anything that missed. Run the gate. Commit `perf(gfx): stage 1b measured against stage 0; <levers pulled, or "no change needed">`.

### Task 11: Hand-off: how to build in the new look

**Files:**
- Create: `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md`, `docs/superpowers/plans/2026-11-27-graphics-stage1b-handoff.md`
- Modify: `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md`

- [ ] **Step 1: Write the how-to for the story session (§9), one page.** What a builder must know, each with the one line of code:
  - Surfaces are `MeshStandardMaterial`; the sky lights them. No `MeshBasicMaterial` for anything that should sit in the world's light.
  - Colour is scene light now, not screen colour: ACES and the phase's exposure follow. An unlit set authored for the screen goes in `DISPLAY_SETS` (name its group).
  - To glow, an emissive must pass 2.5 after its colour (`emissiveIntensity` about 4 to 12, as the mockup's lamps and windows); under that it is lit, not glowing.
  - Anything see-through, alpha-tested or glowing is skipped by soft corner shadows by itself; anything else that must be skipped sets `userData.noAO = true`.
  - Keep the number of lights fixed (the lantern pattern); a new light is in the scene dark from the start.
  - A story scene's dark is `dimLights`; it dims the sun, the fill and the sky's light, not emissives.
  - Light for a fixed moment is `skyAt(thatTimePoint)` into `applySky`, as the ending does.
  - Sky things draw at `renderOrder` −3 and −2; a set's own sky uses −1 or above.
  - A new painted texture is a painter in `painters.ts` plus a bump of `PAINT_VERSION`.
- [ ] **Step 2: Write the stage 1b hand-off:** what landed, every ruling above with its cost if wrong, what is carried into stage 2 (the PBR painters and Texture quality; windows, lamps and fire that pass the glow threshold; mist for Fog, smoke & fireflies; M8 and M13, which need `Game.ts`; Task 12 if it was not done), and the device results still owed.
- [ ] **Step 3: Add stage 1's rows to the device checklist** for the Windows laptop and the iPhone or iPad: Low shows the sky, clouds and stars; dusk passes with no hitch; the night reads in a corridor; the dev console's `ENV` mode (expected `held` on the laptop); the textures appear on a first start with no freeze.
- [ ] **Step 4: Commit** `docs: stage 1b hand-off, and how to build in the new look`.

### Task 12: (Only with the story session's OK) `Game.ts` calls the scene, and the route's wraps go

**Skip this task unless the story session has agreed to the two call sites below. Nothing depends on it.**

**Files:**
- Modify: `src/game/Game.ts` (**hot: needs the story session's OK**), `src/render/scene.ts` (hot: safe), `src/render/gfx/route.ts`, `src/render/gfx/probe.ts`
- Test: extend `tests/render/scene.test.ts`, `tests/render/gfx/route.test.ts`

**Interfaces:**
- Produces: `SceneKit.draw(): void` and `SceneKit.compile(): Promise<unknown>`; `routeRenderer` is deleted.

**The exact call sites:**
- `Game.draw`'s last line, `renderer.render(scene, camera);` (`Game.ts:643` on this branch, `:898` on p4-int) becomes `this.view.draw();`.
- `Game.compileAll`'s body (`Game.ts:434`, `:507` on p4-int), `void this.night.warmUp(() => renderer.compileAsync(scene, camera)).catch(() => this.night.warmUp(() => renderer.compile(scene, camera)));` becomes `void this.night.warmUp(() => this.view.compile());`.

- [ ] **Step 1: Write the failing test:** `kit.draw()` draws through the `Finish`; `kit.compile()` compiles through it and resolves; `renderer.render` and `renderer.compile` are the renderer's own after `createScene`.
- [ ] **Step 2: Run it and see it fail.** `npx vitest run tests/render/scene.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement it.** `draw` is `finish.draw(() => renderer.render(scene, camera))` with the frame bookkeeping the route did; `compile` is `finish.compile` round `renderer.compileAsync`, falling back to `renderer.compile` as `compileAll` did. The probe calls its own `Finish` the same way. Delete `routeRenderer` and its tests.
- [ ] **Step 4: Run the gate, `scripts/bench.sh high low` and the shots.** Numbers and pictures match Task 10's.
- [ ] **Step 5: Commit** `refactor(gfx): Game calls the scene to draw and compile; the renderer is no longer wrapped`. Send the SHA.

---

## Not in this plan

- Texture quality and Fog, smoke & fireflies stay hidden: their first users are stage 2's PBR sets and mist.
- Brighter windows, lamps, fire and Husk cores (what glow is for) come with their builders in stages 2 and 5.
- M8 (recompile hidden materials after a restored context) and M13 (a loading cover that waits for the compile) need `Game.ts` and stay carried.
- The kit bake, the old-tier clean-up and the other items in the stage 0 hand-off.
