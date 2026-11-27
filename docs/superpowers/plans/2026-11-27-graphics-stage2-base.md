# Real-world graphics, stage 2: the base — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw the base in look C: houses of plaster, timber and tile on stone plinths, pines and broadleaf trees with leaf cards that sway, dense grass and wildflowers round the player, dirt paths with soft edges, a fire with embers and smoke, windows and lamps that glow at dusk and night — on every preset, at its own cost.

**Architecture:** Every new thing is a builder in a new file (`src/render/base/` for geometry, `src/render/gfx/paint/` for pure painters), tested in Node and seen on a dev *look page* before the game uses it, so ten tasks run as parallel lanes that never share a file. Textures are *sets* (albedo, normal from height, roughness) painted by the existing worker, cached, and uploaded by the existing pacer. The game takes the new base last, through one small edit to `base.ts` that keeps every position, footprint and role.

**Tech Stack:** TypeScript, three.js 0.187 (`MeshStandardMaterial` with `onBeforeCompile`, `InstancedMesh`, `DataTexture`), the stage 1b texture worker, IndexedDB cache and upload pacer, Vite, vitest (Node, no DOM).

**Spec:** `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md` (§2, §5.3, §5.4, §5.8, §5.9, §6.1, §6.5, §7, §9, §11). Reference: `docs/superpowers/specs/2026-11-26-real-world-graphics/` — `mockup-world.html` holds the technique and the numbers to port (functions are named in each task; anchor on the names, the line numbers drift); `c-afternoon.jpg`, `c-dusk.jpg`, `c-night.jpg` are the target. Stage 1b: `docs/superpowers/plans/2026-11-27-graphics-stage1b-light-sky.md`.

## Global Constraints

- **Where:** each task has its own worktree and branch (`lane/gfx2-tN`) cut from the head of `gfx/real-world`. The controller merges lanes into `gfx/real-world` one at a time. Never the main checkout. Never merge into `design/the-living-maze` or `main`, never push. Only the story session (`desktop-3a`) merges into design.
- **Lane-ready** means: the task needs nothing from stage 1b's unmerged work, and edits none of the files 1b's remaining tasks edit — `src/render/scene.ts`, `src/render/sky.ts`, `src/main.ts`, `src/dev/shots.ts`, `src/dev/bench.ts`, `scripts/shots.mjs`, `scripts/bench.sh`, `src/render/gfx/settings.ts`, `controller.ts`, `finish*.ts`, `skyDome.ts`, `skyLook.ts`, the `env*` files. A lane that finds it needs one of them stops and tells the controller.
- **Ownership.** Never edit `src/story/**`, `src/people/**`, `src/game/**`, `src/render/props.ts`, `src/render/runnerProps.ts`, `src/render/storyProps.ts`, `src/render/maze.ts`, `src/render/textures.ts`. Hot files (`src/render/base.ts`, `crops.ts`, `animals.ts`) are edited only in Tasks 13 and 14, each hunk sent to `desktop-3a` before its commit, each in its own commit.
- **Positions, footprints and roles hold.** Everything is placed from `src/core/baseLayout.ts` (`BASE_PROPS`, `footprint`, `frontOf`, `toWorld`, `TREES`, `BASE_PATHS`, `SHELTER`, `BEDROLL_ANCHOR`). Below head height (2 m) every solid prop is drawn within 0.12 m of its footprint and reaches within 0.3 m of each side. Buildings stay under 10 m; the bell tower is 14 m. `baseLayout.ts` is not edited.
- **What each preset draws** (§6.1; the settings are Texture quality, Grass density, Detail distance, Fog, smoke & fireflies):

  | Thing | Low | Medium | High | Ultra |
  |---|---|---|---|---|
  | Texture sets | half size: 256 px | the mockup's size: 512 px | 512 px | 512 px |
  | Grass | `short`: 9,000 blades of 3 triangles within 8 m, no flowers | `normal`: 48,000 blades of 5 triangles within 20 m, about 450 of them flowers | `normal` | `dense`: 96,000 within 28 m, about 900 flowers |
  | Tree leaf cards | `near`: 45 % of the cards, each 1.35× | `medium`: 70 %, 1.15× | `far`: all | `far` |
  | Fire and air | `low`: flames and embers | `high`: + sparks, smoke from the fire and the chimneys, mist, motes | `high` | `high` |
  | Shadows, soft corner shadows, glow | as stage 1b: none on Low | | | |

- **Draw calls: under 250 on High** at base-noon and at breakfast with everyone at the cookhouse (today 195–227 and 227). A draw on High is one call, and one more if it casts a shadow; soft corner shadows read the depth and add none. The new base's ledger, pinned in Task 11's test at **28 calls** (today's base: at most 18):

  | Part | draws | of them casting |
  |---|---|---|
  | Structures merged across the whole base, one mesh per material slot: plaster, wood, tile, thatch, stone | 5 | 5 |
  | Glass (window panes and lamps) | 1 | 0 |
  | Trees: one pine shape and two broadleaf shapes, each a bark mesh and a foliage mesh | 6 | 3 (foliage) |
  | Stumps | 1 | 0 |
  | Grass with its flowers | 1 | 0 |
  | Paths | 1 | 0 |
  | Fire and air: flames, sparks, haze | 3 | 0 |
  | The bell (as today) | 1 | 1 |

- **Triangles:** the whole frame stays under 1.5 M (§7). Caps: houses 40,000; yard things 30,000; forest 200,000 at `far`; grass 240,000 at `normal` and 480,000 at `dense`; fire and air 3,000.
- **No frame over 50 ms after the start settles.** Nothing is built, painted or compiled in play. Every new material is in the scene, shown, when `Game.compileAll` runs, so its program and (through stage 1b's shadow warm draw) its shadow program compile at load. A material's textures never change from none to some: stand-ins are real 1 × 1 textures.
- **Lowering never flips `visible`.** A change of Grass density, Detail distance or Fog, smoke & fireflies sets an instance `count`, a draw range or a uniform — no rebuild, no upload, no compile — so keep-smooth can step them in play and undo them.
- **The worker paints every texture.** Painters are pure jobs (`PaintJob`: a bounded piece of work per `step()`), reached through the `TextureBank`, cached in IndexedDB, uploaded by the `UploadPacer`. The only main-thread painting is the bank's existing sliced fallback. No canvas 2D.
- **No allocation per frame.** Wind, sway, flicker, smoke and the grass's place round the camera are computed in vertex shaders from one time uniform and three's `cameraPosition`. Nothing called per frame makes an object, array or closure.
- **Story rule 1:** nothing carries frame history. After a hard cut the next frame is right from the camera and the `Sky` value alone. **Story rule 2:** no automatic exposure; nothing here reads the clock or changes exposure. `skyAt` and `applySky` keep their signatures.
- **No new lights.** The campfire's `PointLight` stays the base's only light. Windows, lamps and flames are emissive and pass 2.5 where they should glow.
- **Storage:** the only stores are the two localStorage keys of stage 0 and the IndexedDB database `shiftwall-textures`. Never read, write or clear save slots 1 and 2; browser runs use slot 3.
- **Browser checks:** a throwaway headless Chrome profile every time (`mktemp -d`, removed after), never the user's profile or the Chrome extension. Each lane gets a port pair in 5191–5199 from the controller; never 5391.
- **Committed text** holds no home path, no `~/` path, no username and no scratch-folder path. Reports name picture folders; commits do not.
- No new dependencies, no binary assets, three.js stays 0.187. Modules named *pure* import no `three`, no DOM, no `Math.random`, no `performance.now`; they may import `src/core` and `src/config`.
- **The gate, at every commit:** `npm run typecheck && npm test && npm run build`, no chunk over 1000 kB (today: three 660 kB, index 700 kB). If the index chunk passes 900 kB, add a `manualChunks` rule that puts `src/render/base/` in its own chunk.
- **Pictures in every task.** A task that draws something ends with `scripts/shots.mjs` pictures of it at afternoon, dusk and night on High and Low, in the session's scratch folder under `shots/s2-<task>-<name>/`. The implementer opens them beside `c-afternoon.jpg`, `c-dusk.jpg`, `c-night.jpg`, says in the report what differs, and names the folder for the controller to send the user.
- Every commit message ends with the two attribution lines of the implementer's own session (`Co-Authored-By:` and `Claude-Session:`).

## Rulings made in this plan

| # | Ruling | Why |
|---|---|---|
| S1 | The base's solid things are merged across the whole base into one mesh per material slot (five textured slots and glass). Cloth, paper and rope use the plaster slot with a colour; metal uses stone. | High has 23 calls to spare at breakfast. Per-building meshes would spend them ten times over. |
| S2 | A set is one byte buffer under one bank key, its maps back to back; textures are views of it, never copies. | One cache record and one worker message per set; no second copy in memory. |
| S3 | A set is the mockup's size on Texture quality High and half that a side on Low. Everything the base wears is 512 px in the mockup, so 256 px on Low; §6.1's 1024 and 512 are the maze's stone, in stage 3. A change applies at once, paced by the `UploadPacer`. | A 256 px set costs a quarter of the memory and upload. |
| S4 | A set's stand-in is a real 1 × 1 texture per map in its flat colour. | The material's program is the same before and after the paint lands: no compile in play. |
| S5 | With no bank (Node, the line-up) a `Surfaces` stays in its stand-in colours and paints nothing. | Builders' tests would otherwise paint megabytes each. Painters have their own tests. |
| S6 | One `Surfaces` for the session. A run's end frees GPU copies only (`disposeObjects`); the bytes stay and three uploads them again at the next run's start. | No per-run lifetime to get wrong; `BedsView`, `Goats` and `CageView` are made with no arguments by game code we cannot edit. |
| S7 | The legacy `grass` texture is repainted as look C's ground. | `maze.ts`'s yard ground turns green with no edit to a story file, and matches the blades where they end. |
| S8 | The grass is one instanced mesh whose blades wrap round the camera in the vertex shader. Its mask (no grass on paths, floors, fields, the fire) is a texture painted from `baseLayout`. | No CPU per frame, no frame history: a hard cut shows grass round the new camera at once. |
| S9 | Three tree shapes (one pine, two broadleaf), 180 instances turned, scaled and tinted. Bark casts no shadow. | Each shape costs 3 calls on High. |
| S10 | Leaf shadows come from three's own depth material and hold still; the sway is at most 0.12 m. | A swaying shadow needs a custom depth material per foliage mesh and its own warm-up. |
| S11 | The look page is reached through a dev-server-only rewrite of `/?look=1…`. | `scripts/shots.mjs` then shoots it unchanged; that script is being edited by stage 1b. |
| S12 | Windows and lamps take their glow from a pure function of the `Sky` value, by the sun's height and `night`. | Nothing reads the clock; the ending's fixed light and a story's dark both come out right. |
| S13 | Smoke, mist, sparks and motes are instanced quads, not `Points`. | An instanced mesh with `count` 0 draws nothing and still compiles at load. |

## Review Focus

1. **Texture quality changed while sets are still painting, or twice in a row.** The last choice wins; an older paint that lands later is dropped; no material's program changes; nothing throws. → Task 2.
2. **A hard cut, a respawn, a debug jump, or standing far out in the maze.** The grass stands round the new camera on the next frame with no pop from the old place, and costs no draw when the yard is out of reach. → Task 9.
3. **Keep-smooth lowering and its undo, in play.** Grass, leaf cards and smoke change by count, draw range and uniform only: the same geometry and material objects, still `visible`, no upload. → Tasks 8, 9, 10.
4. **Felled counts at the edges:** a save with every tree felled, a count over the list, a negative or `NaN` count, the same count every frame, a new run after a run with felled trees. → Tasks 8 and 11.
5. **One run after another, and a restored graphics context.** The second run's base shares the session's textures, stacks no listener, and shows painted sets, not stand-ins; a restore uploads the bytes again because they were never freed. → Tasks 2 and 11.

## Order

```
now, in parallel:      1 look page     2 paint kit      3 solid kit
then, in parallel:     4 building surfaces (after 2)    5 ground and plant paints (after 2)    10 fire and air (after 2)
then, in parallel:     6 houses (3, 4)   7 yard things (3, 4)   8 trees (5)   9 grass and paths (5)
then:                  11 the whole base, composed (6–10)      <- the first whole-base pictures, before any wiring
after stage 1b merges: 12 scene hooks   13 the swap in base.ts   14 fields, goats, cage   15 tune, measure, hand off
```

Tasks 1–11 are lanes. Picture steps in Tasks 2–10 need Task 1 on `gfx/real-world`; a lane cut before it merges `gfx/real-world` in before that step.

In the tests below, a helper that no Interfaces block names (`placedTrees`, `mean`, `seamStep`, `named`, …) is local to its test file and does what its name says; a test body shown as `…` is fully said by its title and the comment beside it. Until it is told the graphics values, every builder draws as `normal` grass, `far` detail and `high` fx.

---

### Task 1: The look page — lane-ready now

A dev page that shows one builder's work at three times of day on a preset, speaking the shots protocol, so every lane has pictures without the game.

**Files:**
- Create: `baselook.html`, `src/dev/baselook.ts`, `src/dev/look.ts` (pure helpers and types), `src/dev/exhibits/check.ts`, `src/render/gfx/aware.ts`, `src/render/gfx/wind.ts`, `tests/render/drawCost.ts` (a test helper)
- Modify: `vite.config.ts` (one dev-only plugin), `tests/purity.test.ts` (one test)
- Test: `tests/dev/look.test.ts`, `tests/render/gfx/aware.test.ts`, `tests/render/drawCost.test.ts`

**Interfaces:**
- Consumes: `createRenderer`, `createScene`, `applySky`, `skyAt`, `presetValues`, `lumaOf` and `shotPreset` from `src/dev/shots.ts`, the `SHOT` / `SHOTS done` / `SHOTS failed` protocol as `src/dev/shots.ts` speaks it, `startSessionBank` and `pageBankDeps` as `src/main.ts` uses them.
- Produces:
  ```ts
  // src/dev/look.ts
  export interface LookContext { readonly values: Readonly<GraphicsValues> }
  export interface Exhibit {
    readonly name: string;                              // the file's name and the views' prefix
    readonly eye: readonly [number, number, number];
    readonly target: readonly [number, number, number];
    build(ctx: LookContext): THREE.Object3D;
  }
  export const LOOK_TIMES: Record<'afternoon' | 'dusk' | 'night', TimePoint>;   // the three src/dev/shots.ts uses for its base views
  export function lookViews(exhibits: readonly string[], only: string | null): string[];  // '<exhibit>-<time>'
  export function lookRoute(url: string): string | null;
  // src/render/gfx/aware.ts
  export interface Aware { sky?(s: Sky): void; graphics?(v: Readonly<GraphicsValues>): void }
  export function makeAware<T extends THREE.Object3D>(o: T, a: Aware): T;
  export function awareIn(root: THREE.Object3D): Aware[];   // allocates: call when a thing is added, never per frame
  // src/render/gfx/wind.ts
  export const WIND: { readonly uTime: { value: number } };
  export function setWindTime(seconds: number): void;
  export const WIND_GLSL: string;   // float windAt(vec3 worldPos): the mockup's gust and flutter, about -0.2 to 1.2
  // tests/render/drawCost.ts
  export function drawCost(root: THREE.Object3D): { draws: number; casting: number; triangles: number };
  export const HIGH: Readonly<GraphicsValues>, LOW: Readonly<GraphicsValues>;        // presetValues('high' | 'low', DESKTOP)
  export function tell(root: THREE.Object3D, v: Readonly<GraphicsValues>): void;      // graphics(v) to every aware thing under root
  export function tellSky(root: THREE.Object3D, s: Sky): void;
  ```
  Each exhibit file's default export is an `Exhibit`. `drawCost` counts shown meshes with something to draw (an `InstancedMesh` of `count` 0 is none; a material array counts one per group); `triangles` multiplies by the instance count and honours the draw range.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/dev/look.test.ts
test('a shots URL that asks for the look page is sent to it, once', () => {
  expect(lookRoute('/?shots=1&preset=high&only=check-dusk&look=1')).toBe('/baselook.html?shots=1&preset=high&only=check-dusk&look=1');
  expect(lookRoute('/?shots=1&preset=high')).toBeNull();
  expect(lookRoute('/baselook.html?look=1')).toBeNull();
  expect(lookRoute('/src/dev/look.ts?look=1')).toBeNull();
});
test('views are every exhibit at afternoon, dusk and night; only= picks some; an unknown name is an error', () => {
  expect(lookViews(['a', 'b'], null)).toEqual(['a-afternoon', 'a-dusk', 'a-night', 'b-afternoon', 'b-dusk', 'b-night']);
  expect(lookViews(['a', 'b'], 'b-night,a-dusk')).toEqual(['a-dusk', 'b-night']);
  expect(() => lookViews(['a'], 'c-dusk')).toThrow(/c-dusk/);
});
test('the look times are the game shots times', () => {
  expect(LOOK_TIMES).toEqual({
    afternoon: { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 },
    dusk: { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 },
    night: { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 },
  });
});
// tests/render/gfx/aware.test.ts
test('awareIn finds every aware thing under a root, the root included, each once', () => {
  const root = makeAware(new THREE.Group(), { sky: () => {} }), kid = makeAware(new THREE.Mesh(), { graphics: () => {} });
  root.add(new THREE.Group().add(kid));
  expect(awareIn(root)).toHaveLength(2);
  expect(awareIn(new THREE.Group())).toEqual([]);
});
test('the wind keeps one uniform object for the session', () => {
  const u = WIND.uTime; setWindTime(3.5);
  expect(WIND.uTime).toBe(u); expect(u.value).toBe(3.5);
});
// tests/render/drawCost.test.ts
test('drawCost counts what is drawn', () => {
  const g = new THREE.Group(), box = new THREE.BoxGeometry(), m = new THREE.MeshStandardMaterial();
  const a = new THREE.Mesh(box, m); a.castShadow = true;
  const none = new THREE.InstancedMesh(box, m, 4); none.count = 0;
  const some = new THREE.InstancedMesh(box, m, 4); some.count = 3;
  const hidden = new THREE.Mesh(box, m); hidden.visible = false;
  g.add(a, none, some, hidden);
  expect(drawCost(g)).toEqual({ draws: 2, casting: 1, triangles: 12 + 36 });
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/dev/look.test.ts tests/render/gfx/aware.test.ts tests/render/drawCost.test.ts` — FAIL, the modules do not exist.
- [ ] **Step 3: Write `look.ts`, `aware.ts`, `wind.ts`, `drawCost.ts`.** `WIND_GLSL` ports the wind of the mockup's `windGrass`: `gust = sin(uTime*0.6 + p.x*0.05 + p.z*0.03)`, `w = (sin(uTime*1.7 + p.x*0.23 + p.z*0.15)*0.6 + sin(uTime*3.3 + p.x*0.9 - p.z*0.7)*0.25 + 0.35) * (0.5 + gust)`. `makeAware` stores the `Aware` under one `userData` key.
- [ ] **Step 4: Add the dev-only plugin to `vite.config.ts`:** `{ name: 'look-page', apply: 'serve', configureServer }` whose middleware sets `req.url = lookRoute(req.url)` when it is not null. The build is untouched; `npm run build` must not emit `baselook.html`.
- [ ] **Step 5: Write `baselook.html` and `src/dev/baselook.ts`** after `lineup.html` and `src/dev/lineup.ts`. The page: starts the session bank as `main.ts` does (honouring `?nocache=1&noworker=1`); reads `preset` and `only`; finds exhibits with `import.meta.glob('./exhibits/*.ts', { eager: true })`; makes one renderer and, per exhibit, a scene from `createScene(renderer, presetValues(preset, DESKTOP))` with a 60 m ground slab in the legacy grass texture (`makeTextures().grass` at `TEXTURE_METRES.grass`) and the exhibit's root; for each view applies `skyAt(LOOK_TIMES[time])` with `applySky`, copies the sun's direction, calls `followShadow`, tells every `awareIn(root)` thing the sky and the graphics values, awaits `view.compile()`, draws 30 frames with `setWindTime` advancing a sixtieth each, then logs `SHOT <view> {…lumaOf, "calls":…, "triangles":…}` from `renderer.info.render` and waits for `window.__shotTaken()`. It ends with `SHOTS done`, or `SHOTS failed <why>` on any throw. With no `shots=1` it shows the first exhibit and cycles the time on a key.
- [ ] **Step 6: Write `src/dev/exhibits/check.ts`:** a 2 m box, a 1 m sphere and a 3 m wall in a grey `MeshStandardMaterial`, eye `[0, 1.7, 9]`, target `[0, 1.2, 0]`.
- [ ] **Step 7: Extend `tests/purity.test.ts`** with one test: every file under `src/render/gfx/paint/` and `src/render/base/pure/` (each directory if it exists), and `src/dev/look.ts`, has no impurities. Later tasks put pure modules in those directories and never edit this test.
- [ ] **Step 8: Run the tests and the gate.** PASS; `dist/` holds no `baselook.html`.
- [ ] **Step 9: Pictures.** `node scripts/shots.mjs --port <lane port> --query look=1 --only check-afternoon,check-dusk,check-night --presets high,low --out <scratch>/shots/s2-1-look`. Six pictures; the grey box is lit by the sky, shadowed on High, unshadowed on Low. If the script refuses the view names, stop and tell the controller: do not edit it.
- [ ] **Step 10: Commit** `feat(dev): a look page for stage 2's builders, shot by scripts/shots.mjs`.

---

### Task 2: The paint kit: texture sets through the worker — lane-ready now

**Files:**
- Create: `src/render/gfx/paint/noise.ts`, `src/render/gfx/paint/pbr.ts`, `src/render/gfx/paint/sets.ts`, four empty family files `src/render/gfx/paint/buildingSets.ts`, `groundSets.ts`, `plantCards.ts`, `fxCards.ts` (each `export const …: Record<string, SetSpec> = {}`), `src/render/gfx/surfaces.ts`
- Modify: `src/render/gfx/painters.ts`, `paintCache.ts`, `paintWorker.ts`, `textureBank.ts`
- Test: `tests/render/gfx/paintSets.test.ts`, `tests/render/gfx/surfaces.test.ts`; extend `tests/render/gfx/textureBank.test.ts` and `paintCache.test.ts`

**Interfaces:**
- Consumes: `PaintJob`, `paintJob`, `PAINT_SIZE`, `TextureBank`, `UploadPacer`, `sessionBank`, `cacheKey` (stage 1b Task 7). After Task 1: the look page.
- Produces (all in `src/render/gfx/paint/` are pure):
  ```ts
  // noise.ts — the mockup's mulberry32, hash2, vnoise, fbm, noise3, unchanged (its fbm offsets octaves by o * 17)
  // pbr.ts
  export interface Texel { h: number; r: number; g: number; b: number; ro: number; a: number }  // height, display colour, roughness, alpha: all 0..1
  export type TexelPainter = (u: number, v: number, o: Texel) => void;                           // u, v in [0, 1); must wrap
  interface Common { size: number; height?: number; fixed?: true; data?: true; flat: readonly [number, number, number] }
  // size: the side at High. flat: the stand-in, 0..255. data: its map holds numbers, not colour (no colour space)
  export interface TexelSet extends Common { kind: 'texels'; maps: 1 | 2 | 3; metres: number; strength: number; rough: number; paint: TexelPainter }
  export interface CardSet extends Common { kind: 'card'; count: number;
    stamp(i: number, rand: () => number, put: (x: number, y: number, r: number, g: number, b: number) => void): void }
  export type SetSpec = TexelSet | CardSet;
  export function setJob(spec: SetSpec, w: number, h: number): PaintJob;
  // sets.ts
  export type Quality = 'low' | 'high';
  export const SETS: Readonly<Record<string, SetSpec>>;          // 'check' and the four family files' sets
  export function setKey(name: string, q: Quality): PaintKey;    // `${name}@${side}`: size at High, half (never under 32) at Low, size again if fixed.
                                                                 // Any side is a valid key (tests paint at 64); a set with a height keeps its shape
  export function setKeys(q: Quality): PaintKey[];
  // painters.ts
  export const PAINT_VERSION = 2;
  export type PaintKey = PaintName | `${string}@${number}`;
  export function paintShape(key: PaintKey): { w: number; h: number; maps: number };
  export function paintJob(key: PaintKey): PaintJob;             // paintAll likewise
  // surfaces.ts (three)
  export interface SurfaceSet { readonly map: THREE.DataTexture; readonly normalMap: THREE.DataTexture | null;
    readonly roughnessMap: THREE.DataTexture | null; readonly metres: number; readonly rough: number }
  export class Surfaces {
    constructor(quality?: Quality, bank?: TextureBank | null);   // the session bank by default; null: stand-ins only
    set(name: string): SurfaceSet;                               // the same object every time
    setQuality(q: Quality): void;
    settled(): Promise<void>;                                    // every set asked for so far is painted and uploaded
  }
  export function sessionSurfaces(): Surfaces;
  ```
  Byte layout of a key: `maps` RGBA images of `w × h` back to back — albedo with alpha; then the normal; then roughness as grey. A card has one map; it and any one-map set give a `SurfaceSet` with `map` only, and a card's `metres` is 1. `TextureBank.prepare`, `ready` and `whenReady` take a `PaintKey`; `whenReady` returns a function that cancels it; `UploadPacer.add(take, cost = 1)`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/gfx/paintSets.test.ts
const step: TexelSet = { kind: 'texels', maps: 3, size: 64, metres: 1, strength: 4, rough: 0.5, flat: [128, 128, 128],
  paint: (u, _v, o) => { o.h = u < 0.5 ? 0 : 1; o.r = o.g = o.b = 0.5; o.ro = 0.25; o.a = 1; } };
test('a set is its maps back to back, one row of one map a step', () => {
  expect(paintShape('check@64')).toEqual({ w: 64, h: 64, maps: 3 });
  const job = paintJob('check@64'); let steps = 1; while (!job.step()) steps++;
  expect(job.out.length).toBe(64 * 64 * 4 * 3); expect(steps).toBe(64 * 3);
});
test('the normal leans away from a rise, is flat where the height is, and roughness is grey', () => {
  const job = setJob(step, 64, 64); while (!job.step());
  const n = 64 * 64 * 4, at = (map: number, x: number, y: number) => [...job.out.subarray(map * n + (y * 64 + x) * 4, map * n + (y * 64 + x) * 4 + 4)];
  expect(at(1, 32, 8)[0]).toBeLessThan(100);                // the height rises with u here: the normal leans back
  expect(at(1, 0, 8)[0]).toBeGreaterThan(156);              // and falls across the seam: the neighbours wrap
  expect(at(1, 16, 8)).toEqual([128, 128, 255, 255]);       // flat
  expect(at(2, 5, 5)).toEqual([64, 64, 64, 255]);           // roughness 0.25
});
test('keys carry the side: half at Low, never under 32, the same when fixed', () => {
  expect(setKey('check', 'high')).toBe('check@64'); expect(setKey('check', 'low')).toBe('check@32');
  expect(setKeys('high')).toContain('check@64');
});
test('a card stamps 8 a step, then gives its see-through texels the mean colour of the rest', () => {
  const card: CardSet = { kind: 'card', size: 32, count: 20, flat: [0, 0, 0], stamp: (i, _r, put) => put(i, i, 200, 100, 50) };
  const job = setJob(card, 32, 32); let steps = 1; while (!job.step()) steps++;
  expect(steps).toBe(3 + 32);                                   // 3 steps of stamps, then a row a step
  expect([...job.out.subarray(0, 4)]).toEqual([200, 100, 50, 255]);
  expect([...job.out.subarray(4, 8)]).toEqual([200, 100, 50, 0]);
});
test('the seven legacy textures are untouched by the new keys', () => {
  expect(PAINT_VERSION).toBeGreaterThanOrEqual(2);
  expect(paintShape('stone')).toEqual({ ...PAINT_SIZE.stone, maps: 1 });
});
// tests/render/gfx/paintCache.test.ts (added)
test('cache keys', () => {
  expect(cacheKey('stone')).toBe(`stone@${PAINT_SIZE.stone.w}x${PAINT_SIZE.stone.h}@v${PAINT_VERSION}`);
  expect(cacheKey('check@64')).toBe(`check@64@64x64x3@v${PAINT_VERSION}`);
});
// tests/render/gfx/surfaces.test.ts — `bank` is a TextureBank on the fakes textureBank.test.ts already has; `paint(key)` settles a key
test('with no bank a set is its stand-ins: real 1 x 1 textures in the flat colour', () => {
  const s = new Surfaces('high', null).set('check');
  expect(s.map.image.width).toBe(1); expect(s.normalMap!.image.data.slice(0, 3)).toEqual(new Uint8Array([128, 128, 255]));
  expect(s.map.colorSpace).toBe(THREE.SRGBColorSpace); expect(s.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
  expect(s.map.wrapS).toBe(THREE.RepeatWrapping);
});
test('the painted bytes land in the same texture objects, as views of the bank\'s buffer, through the pacer', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check'), map = s.map, v0 = map.version;
  await paint('check@64'); await drawFrames(4);
  expect(surfaces.set('check').map).toBe(map);
  expect(map.image.width).toBe(64); expect(map.version).toBeGreaterThan(v0);
  expect(map.image.data.buffer).toBe(bank.ready('check@64')!.buffer);
  expect(s.normalMap!.image.data.byteOffset).toBe(64 * 64 * 4);
});
test('quality changed twice while painting: the last wins, the older paint is dropped (Review Focus 1)', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  surfaces.setQuality('low'); surfaces.setQuality('high'); surfaces.setQuality('low');
  await paint('check@64'); await paint('check@32'); await drawFrames(6);
  expect(s.map.image.width).toBe(32);
  await expect(surfaces.settled()).resolves.toBeUndefined();
});
test('freed at a run\'s end, a set still holds its bytes for the next upload (Review Focus 5)', async () => {
  const surfaces = new Surfaces('high', bank), s = surfaces.set('check');
  await paint('check@64'); await drawFrames(4); s.map.dispose();
  expect(s.map.image.data.length).toBe(64 * 64 * 4);
});
// tests/render/gfx/textureBank.test.ts (added)
test('a key asked for twice is painted once; a cancelled whenReady never fires', …);
test('the worker gets longer for more bytes', () => {
  expect(paintWait('stone')).toBe(WORKER_PAINT_MS);
  expect(paintWait('check@64')).toBe(WORKER_PAINT_MS);               // never less
  expect(paintWait('bigprobe@1024' as PaintKey, { w: 1024, h: 1024, maps: 3 })).toBe(WORKER_PAINT_MS * 12);
});
test('the pacer spends at most UPLOADS_PER_DRAW of cost a draw; a dearer one goes alone', …);
```

- [ ] **Step 2: Run them.** FAIL: no `paintShape`, no `Surfaces`.
- [ ] **Step 3: Write `noise.ts` and `pbr.ts`.** `setJob` for texels: the albedo rows also keep each texel's height and roughness in two `Float32Array`s; the normal row of texel (x, y) is `nx = (h(x−1, y) − h(x+1, y))·k`, `ny = (h(x, y−1) − h(x, y+1))·k`, `nz = 1`, normalised, with `k = strength · (w / 512)` and both neighbours wrapped (the mockup's `pbr`, written for row 0 at v = 0: there is no canvas flip here). A set of `maps` 1 keeps the painted alpha; a set of 2 has no roughness image and uses `rough`. For a card: `count` stamps, 8 a step, through `put` (which writes alpha 255 and ignores texels outside); then one row a step that writes the mean colour of the opaque texels into every texel of alpha 0 (the mockup's `foliageTex` does this so mipmaps never fringe).
- [ ] **Step 4: Write `sets.ts`** with one built-in set, `check`: `{ kind: 'texels', maps: 3, size: 64, metres: 1, strength: 3, rough: 0.8 }`, a checker of four squares a side, light squares raised and smoother.
- [ ] **Step 5: Widen `painters.ts`, `paintCache.ts`, `paintWorker.ts`, `textureBank.ts` to `PaintKey`.** A legacy name behaves as before (its pins in `tests/render/texturePins.ts` must pass unedited); a set key's shape comes from `SETS`. `cacheKey` of a set key is `${key}@${w}x${h}x${maps}@v${PAINT_VERSION}`; the cache's length check uses `w·h·4·maps`. The bank's wait for the worker (find it by `WORKER_PAINT_MS`) becomes `paintWait(key, shape = paintShape(key)) = WORKER_PAINT_MS × max(1, w·h·maps / 512²)`. `prepare` of a key already asked for is a no-op.
- [ ] **Step 6: Write `surfaces.ts`.** Stand-ins per S4. When a key's bytes are ready, each texture takes `{ data: bytes.subarray(…), width, height }`, is disposed and marked for upload inside `uploads.add(take, cost)` with `cost = max(0.25, w·h / 512²)`. A set of the wrong quality that lands late is ignored (cancel the older `whenReady`). Textures repeat, generate mipmaps, `anisotropy` 4; the albedo is sRGB unless the set is `data`; `metres` goes to each texture's `repeat` as `1 / metres`.
- [ ] **Step 7: Run the tests and the gate.** PASS.
- [ ] **Step 8: Commit** `feat(gfx): texture sets — albedo, normal and roughness through the worker, sized by Texture quality`.
- [ ] **Step 9 (once Task 1 is on `gfx/real-world`; merge it into the lane): show it.** In `src/dev/exhibits/check.ts` give the box, sphere and wall the `check` set from `sessionSurfaces()`; in `src/dev/baselook.ts` call `sessionSurfaces().setQuality(values.textures)` before the exhibits build and `await sessionSurfaces().settled()` before the first shot. Shoot `check-*` on High and Low into `shots/s2-2-kit`: the checker shows relief under the sun, and Low is visibly coarser. Then run the page once with `&nocache=1&noworker=1`: the pictures match. Commit `feat(dev): the look page waits for its texture sets`.

---

### Task 3: The solid kit: shapes by material slot — lane-ready now

**Files:**
- Create: `src/render/base/solid.ts`
- Test: `tests/render/base/solid.test.ts`

**Interfaces:**
- Consumes: `BaseProp`, `frontOf`, `toWorld` from `src/core/baseLayout.ts`.
- Produces:
  ```ts
  export type Slot = 'plaster' | 'wood' | 'tile' | 'thatch' | 'stone' | 'glass';
  export const SLOTS: readonly Slot[];
  export interface ShapeOpts { color?: number; turnY?: number; band?: readonly [number, number] }
  export function frameOf(p: BaseProp): THREE.Matrix4;   // x along the front, +z out of it, as base.ts's frameMatrix
  export class Solid {
    at(frame: THREE.Matrix4): this;                       // the frame the next shapes are given in
    box(slot: Slot, x: number, y: number, z: number, w: number, h: number, d: number, o?: ShapeOpts): this;   // centre x, z; base y
    quad(slot: Slot, corners: readonly [Vec3, Vec3, Vec3, Vec3], o?: ShapeOpts): this;                         // counter-clockwise seen from outside
    gable(slot: Slot, x: number, y: number, z: number, w: number, h: number, d: number, o?: ShapeOpts): this;  // a triangle end to end along x
    roof(slot: Slot, x: number, y: number, z: number, w: number, d: number, rise: number, o?: ShapeOpts & { overhang?: number; thick?: number }): this;
    cyl(slot: Slot, x: number, y: number, z: number, r: number, h: number, sides: number, o?: ShapeOpts & { top?: number }): this;
    bounds(below: number): THREE.Box3;                    // of every vertex under y = below since the last at(), in that frame
    meshes(materials: Readonly<Record<Slot, THREE.Material>>): THREE.Mesh[];   // one per slot in use, named `base:<slot>`
    readonly triangles: number;
  }
  ```
  UVs are in metres along each face (the materials' textures repeat by `1 / metres`). With `band: [v0, v1]` the face's short side maps into `v0..v1` and its long side stays in metres: a beam cut from one plank. Colours default to white. Every mesh casts and takes shadows except glass, which does neither.

- [ ] **Step 1: Write the failing test**

```ts
test('a wall is UV-mapped in metres with unit outward normals', () => {
  const [m] = new Solid().box('plaster', 0, 0, 0, 4, 2, 0.3).meshes(mats);
  const uv = m.geometry.getAttribute('uv'), n = m.geometry.getAttribute('normal');
  let maxU = 0, maxV = 0; for (let i = 0; i < uv.count; i++) { maxU = Math.max(maxU, uv.getX(i)); maxV = Math.max(maxV, uv.getY(i)); }
  expect(maxU).toBeCloseTo(4); expect(maxV).toBeCloseTo(2);
  for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1);
  expect(m.name).toBe('base:plaster'); expect(m.castShadow && m.receiveShadow).toBe(true);
});
test('a band keeps a beam inside one plank', () => {
  const [m] = new Solid().box('wood', 0, 0, 0, 3, 0.2, 0.2, { band: [0.03, 0.17] }).meshes(mats), uv = m.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) { expect(uv.getY(i)).toBeGreaterThanOrEqual(0.03 - 1e-6); expect(uv.getY(i)).toBeLessThanOrEqual(0.17 + 1e-6); }
});
test('one mesh per slot in use, whatever the frames; glass casts nothing', () => {
  const s = new Solid();
  for (const p of BASE_PROPS) s.at(frameOf(p)).box('stone', 0, 0, 0, 1, 1, 1).box('glass', 0, 1, 0, 0.5, 0.5, 0.02);
  const ms = s.meshes(mats);
  expect(ms.map((m) => m.name).sort()).toEqual(['base:glass', 'base:stone']);
  expect(ms.find((m) => m.name === 'base:glass')!.castShadow).toBe(false);
  expect(s.triangles).toBe(BASE_PROPS.length * 24);
});
test('frameOf is base.ts\'s frame', () => { for (const p of BASE_PROPS) frameOf(p).elements.forEach((e, k) => expect(e).toBeCloseTo(frameMatrix(p).elements[k], 9)); });
test('bounds reads only what is under a height, in the frame', () => {
  const b = new Solid().at(frameOf(BASE_PROPS[0])).box('stone', 0, 0, 0, 2, 1, 2).roof('tile', 0, 3, 0, 6, 6, 2).bounds(2);
  expect(b.max.x - b.min.x).toBeCloseTo(2); expect(b.max.y).toBeCloseTo(1);
});
test('every position, normal and uv is finite; a roof and a gable close without a gap', …);
```

- [ ] **Step 2: Run it.** FAIL: no module.
- [ ] **Step 3: Write `solid.ts`.** Shapes append to growing typed arrays per slot (position, normal, uv, colour), transformed by the current frame as they are added; `meshes` builds one indexed `BufferGeometry` per slot, with a 32-bit index past 65,535 vertices. `roof` is the mockup's `roofSlabs` (two slabs with thickness, overhanging by `overhang`), `gable` its `gablePrism`. The test imports `frameMatrix` from `src/render/base.ts`; `solid.ts` itself must not import `base.ts`.
- [ ] **Step 4: Run the test and the gate.** PASS.
- [ ] **Step 5: Commit** `feat(base): the solid kit — shapes in metres, merged by material slot`. (No picture: Tasks 6 and 7 show it.)

---

### Task 4: Building surfaces and the base's materials — lane-ready after Task 2

**Files:**
- Modify: `src/render/gfx/paint/buildingSets.ts`
- Create: `src/render/base/materials.ts`, `src/dev/exhibits/swatches.ts`
- Test: `tests/render/gfx/buildingSets.test.ts`, `tests/render/base/materials.test.ts`

**Interfaces:**
- Consumes: `TexelSet`, the noise helpers, `Surfaces`, `SurfaceSet`, `paintJob`, `setKey` (Task 2); `Slot` (Task 3; until it merges, declare the same union locally and say so in the report).
- Produces: sets `masonry`, `plaster`, `timber`, `rooftile`, `thatch` in `BUILDING_SETS`;
  ```ts
  export type BaseMaterials = Readonly<Record<Slot, THREE.MeshStandardMaterial>>;
  export function baseMaterials(s?: Surfaces): BaseMaterials;   // sessionSurfaces() by default; new materials each call, the session's textures
  ```

The sets, ported from the mockup's painters with the parameters `materialsBC('c')` passes (search for each painter's name):

| Set | Painter | size, maps, metres, strength | Parameters |
|---|---|---|---|
| `masonry` | `stoneP` | 512, 3, 2, 6 | the mockup's stone, with `metres: 2, rows: 5` so a 0.55 m plinth shows more than one course: `{ k: 3, joint: 0.016, bevel: 0.06, chip: 0.05, base: [0.55, 0.52, 0.47], vary: 0.16, hue: 0.06, lichen: 0.38, streak: 0.28, seed: 2 }` |
| `plaster` | `plasterP` | 512, 2, 2, 1.6 | as the mockup; `rough` 0.9 |
| `timber` | `woodP` | 512, 3, 2, 3 | `{ planks: 5, base: [0.4, 0.29, 0.19], grey: 0.35, seed: 75 }`. Beams use one plank through a `band`; the mockup's darker oak is a vertex colour of `0xd9c4ae` |
| `rooftile` | `tileP` | 512, 3, 2, 4 | as the mockup |
| `thatch` | `thatchP` | 512, 2, 2, the strength the mockup gives it | as the mockup; `rough` 0.95 |

Materials (the mockup's `materialsBC`): each textured slot is a `MeshStandardMaterial` with `map`, `normalMap`, `roughnessMap` where the set has one, else `roughness: set.rough`, `vertexColors: true`, `metalness: 0`. Glass is `{ color: 0x10161c, emissive: 0xffa040, emissiveIntensity: 0, roughness: 0.25 }`. The stone slot takes `masonry`, wood `timber`, tile `rooftile`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/gfx/buildingSets.test.ts
const NAMES = ['masonry', 'plaster', 'timber', 'rooftile', 'thatch'] as const;
const BASE = { masonry: [0.55, 0.52, 0.47], plaster: null, timber: [0.4, 0.29, 0.19], rooftile: null, thatch: null };
describe.each(NAMES)('%s', (name) => {
  const { w, h, maps } = paintShape(`${name}@64`), px = paintAll(`${name}@64`), n = w * h * 4;
  test('is opaque and whole', () => { for (let i = 3; i < n; i += 4) expect(px[i]).toBe(255); expect(px.length).toBe(n * maps); });
  test('tiles: the seam differs no more than three times what neighbours inside do', () => {
    expect(seamStep(px, w, h)).toBeLessThanOrEqual(3 * innerStep(px, w, h) + 2);   // mean |Δ| per channel, left-right and top-bottom
  });
  test('its normals are unit and face out', () => {
    for (let i = n; i < 2 * n; i += 4) {
      const x = px[i] / 127.5 - 1, y = px[i + 1] / 127.5 - 1, z = px[i + 2] / 127.5 - 1;
      expect(Math.hypot(x, y, z)).toBeGreaterThan(0.95); expect(z).toBeGreaterThan(0.3);
    }
  });
  test('is the colour the mockup gives it', () => { if (BASE[name]) BASE[name]!.forEach((c, k) => expect(Math.abs(mean(px, n, k) / 255 - c)).toBeLessThan(0.12)); });
  test('paints the same bytes every time', () => expect(fnv(px)).toBe(PINS[name]));   // PINS: literals in this file, from the first green run
});
test('SETS[name].flat is within 12 of the painted mean, so the stand-in does not flash', …);
// tests/render/base/materials.test.ts
test('a material per slot, textured from the session\'s sets', () => {
  const s = new Surfaces('high', null), m = baseMaterials(s);
  expect(Object.keys(m).sort()).toEqual([...SLOTS].sort());
  for (const slot of ['plaster', 'wood', 'tile', 'thatch', 'stone'] as const) {
    expect(m[slot].map).toBeTruthy(); expect(m[slot].normalMap).toBeTruthy(); expect(m[slot].vertexColors).toBe(true);
  }
  expect(m.tile.roughnessMap).toBe(s.set('rooftile').roughnessMap); expect(m.plaster.roughnessMap).toBeNull();
  expect(m.stone.map!.repeat.x).toBeCloseTo(1 / 2);
  expect(m.glass.emissive.getHex()).toBe(0xffa040); expect(m.glass.emissiveIntensity).toBe(0);
  expect(baseMaterials(s).wood).not.toBe(m.wood); expect(baseMaterials(s).wood.map).toBe(m.wood.map);
});
```

- [ ] **Step 2: Run them.** FAIL: the sets are not registered.
- [ ] **Step 3: Port the five painters** into `buildingSets.ts` as `TexelPainter`s (the mockup's write `o.h`, colour and roughness the same way). Set each `flat` to the painted mean.
- [ ] **Step 4: Write `materials.ts`.**
- [ ] **Step 5: Write `src/dev/exhibits/swatches.ts`:** five 2.4 m panels in a row, one per textured slot, each a wall with a 0.2 m beam across it and a sphere of 0.5 m in front, and a sixth of glass. Eye `[0, 1.7, 7.5]`, target `[0, 1.3, 0]`.
- [ ] **Step 6: Run the tests and the gate.** PASS. Write the pins.
- [ ] **Step 7: Pictures.** `swatches-afternoon,swatches-dusk,swatches-night` on High and Low into `shots/s2-4-surfaces`. Against `c-afternoon.jpg`: the plaster reads as plaster, the tiles show rows with relief, the stone shows courses, joints and lichen, the timber shows grain along the beam.
- [ ] **Step 8: Commit** `feat(base): look C's building surfaces — masonry, plaster, timber, roof tile, thatch`.

---

### Task 5: Ground and plant paints — lane-ready after Task 2

**Files:**
- Modify: `src/render/gfx/paint/groundSets.ts`, `plantCards.ts`, `src/render/gfx/painters.ts` (the `grass` painter, `PAINT_FLAT.grass` and `PAINT_VERSION` only), `tests/render/texturePins.ts` (the `grass` pin only)
- Create: `src/render/gfx/paint/baseMask.ts`, `src/dev/exhibits/ground.ts`
- Test: `tests/render/gfx/groundSets.test.ts`, `tests/render/gfx/baseMask.test.ts`

**Interfaces:**
- Consumes: Task 2's kit; `BASE_PROPS`, `footprint`, `BASE_PATHS`, `TREES` from `src/core/baseLayout.ts`; `CONFIG.YARD_MIN`, `YARD_MAX`, `CELL`.
- Produces: sets `dirt`, `soil`, `bark`, `pathedge`, `basemask` in `GROUND_SETS`; cards `leaf`, `needle` in `PLANT_CARDS`; the legacy `grass` texture repainted;
  ```ts
  // src/render/gfx/paint/baseMask.ts (pure)
  export const MASK_SPAN = 160;                         // metres across the mask, centred on the yard
  export const YARD_HALF: number;                       // half the yard's side in metres, from CONFIG as maze.ts's buildYardGrass has it
  export function grassShare(x: number, z: number): number;   // 0 no grass .. 1 full height, at a world spot
  ```

| Set | From the mockup | size, maps, metres, strength |
|---|---|---|
| legacy `grass` | `groundP()`, albedo only, at the legacy size, tinted so its mean is within 0.05 of (0.30, 0.38, 0.17): the grass seen from far | — |
| `dirt` | `dirtP()` | 512, 2, 3, 3; `rough` 0.95 |
| `soil` | `dirtP()` at 0.72 of its colour, with furrows: `h += 0.35 · sin(2π · 8u)` | 512, 2, 4, 3; `rough` 1 |
| `bark` | `barkP({ base: [0.42, 0.35, 0.28] })` | 512, 2, 1.5, 4; `rough` 0.9 |
| `pathedge` | `pathAlpha`: 1 in the middle of v, ragged to 0 at both edges, tiling in u; the value in every channel (three's `alphaMap` reads green) | 256 × 64, 1, `data` |
| `basemask` | `grassShare` at `((u − 0.5) · MASK_SPAN, (v − 0.5) · MASK_SPAN)` in every channel | 256, 1, `fixed`, `data` |
| `leaf` | `foliageTex({ kind: 'leaf', count: 170, len: [46, 84], palette: [[70,98,42],[88,112,46],[60,84,38],[104,116,52]], seed: 5 })` | 512, card |
| `needle` | `foliageTex({ kind: 'needle', size: 256, h: 512, palette: [[46,70,40],[58,84,46],[38,60,36],[70,92,52]], seed: 6 })` | 256 × 512, card |

`grassShare`: 0 outside the yard square; 0 on a path (its edge ragged by ±0.4 m of noise); 0 on any solid prop's footprint grown by 0.25 m and on every field; 0.3 in the pen; 0 within 3.5 m of the campfire; 0.5 within 1.2 m of a trunk; elsewhere 0.55–1 in patches about 6 m across.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/gfx/baseMask.test.ts
test('no grass where people walk, build, farm or burn', () => {
  for (const r of BASE_PATHS) expect(grassShare(...centreOf(r))).toBe(0);
  for (const p of BASE_PROPS.filter((q) => q.solid || q.kind === 'field')) expect(grassShare(p.x, p.z), p.id).toBe(0);
  const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;
  expect(grassShare(fire.x + 3, fire.z)).toBe(0);
});
test('none outside the yard; plenty inside', () => {
  expect(grassShare(YARD_HALF + 1, 0)).toBe(0); expect(grassShare(0, -YARD_HALF - 1)).toBe(0);
  let grown = 0, all = 0;
  for (let x = -YARD_HALF + 1; x < YARD_HALF; x += 2) for (let z = -YARD_HALF + 1; z < YARD_HALF; z += 2) { all++; if (grassShare(x, z) >= 0.5) grown++; }
  expect(grown / all).toBeGreaterThan(0.4);
  expect(MASK_SPAN).toBeGreaterThanOrEqual(2 * YARD_HALF);
});
test('the mask texture is grassShare, texel by texel', () => {
  const px = paintAll('basemask@256'), at = (x: number, z: number) => px[(Math.floor((z / MASK_SPAN + 0.5) * 256) * 256 + Math.floor((x / MASK_SPAN + 0.5) * 256)) * 4];
  expect(setKey('basemask', 'low')).toBe('basemask@256');
  expect(at(YARD_HALF + 4, 0)).toBe(0);
  const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!; expect(at(fire.x, fire.z)).toBe(0);
});
// tests/render/gfx/groundSets.test.ts
test.each(['dirt', 'soil', 'bark'])('%s tiles, is opaque, has unit normals, and paints the same bytes every time', …);   // as Task 4's
test('the yard ground is the far grass\'s green, and its stand-in is its mean', () => {
  const px = paintAll('grass'), n = px.length;
  [0.30, 0.38, 0.17].forEach((c, k) => expect(Math.abs(mean(px, n, k) / 255 - c)).toBeLessThan(0.05));
  PAINT_FLAT.grass.slice(0, 3).forEach((c, k) => expect(Math.abs(c - mean(px, n, k))).toBeLessThan(12));
});
test('a path edge is solid in the middle, clear at both edges, and tiles along the path', () => {
  const px = paintAll('pathedge@256'), a = (x: number, y: number) => px[(y * 256 + x) * 4 + 1];   // green
  for (let x = 0; x < 256; x += 16) { expect(a(x, 32)).toBe(255); expect(a(x, 0)).toBe(0); expect(a(x, 63)).toBe(0); }
});
test.each([['leaf', 512, 512, 0.35, 0.8], ['needle', 256, 512, 0.2, 0.7]])('the %s card is cut out, with no fringe', (name, w, h, lo, hi) => {
  const px = paintAll(`${name}@${w}`); let open = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i < w * h * 4; i += 4) if (px[i + 3] === 255) { open++; r += px[i]; g += px[i + 1]; b += px[i + 2]; } else expect(px[i + 3]).toBe(0);
  expect(open / (w * h)).toBeGreaterThan(lo); expect(open / (w * h)).toBeLessThan(hi);
  const clear = firstClear(px); expect(Math.abs(px[clear] - r / open)).toBeLessThanOrEqual(1);
  expect(g / open).toBeGreaterThan(r / open);          // green
});
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `baseMask.ts` and the ground sets.** Update the `grass` pin in `tests/render/texturePins.ts` to the new bytes; the other six pins must not move. Bump `PAINT_VERSION` to 3: a cached `grass` is stale.
- [ ] **Step 4: Write the two cards.** `stamp(i, rand, put)` rasterises leaf `i` of the mockup's `foliageTex` without a canvas: a leaf is a filled, turned ellipse of the given length, darker along its midrib and toward its base; a needle sprig is a stem down the card with paired needles a pixel or two wide. Keep the mockup's counts, lengths and palettes.
- [ ] **Step 5: Write `src/dev/exhibits/ground.ts`:** the page's ground; a 3 m × 10 m strip of `dirt` with `pathedge` on its second UV set; a 4 m × 4 m bed of `soil`; a 0.4 m trunk of `bark`, 3 m tall; a leaf card and a needle card of 1.5 m standing upright (`alphaTest: 0.45`, double-sided); and a 4 m panel showing `basemask`. Eye `[0, 1.7, 9]`.
- [ ] **Step 6: Run the tests and the gate.** PASS.
- [ ] **Step 7: Pictures** `ground-*` on High and Low into `shots/s2-5-ground`. The ground is green, not brown; the path's edge is ragged, not ruled; the cards show leaves with clean edges and no dark halo.
- [ ] **Step 8: Commit** `feat(gfx): ground, dirt, soil, bark, leaf and needle cards, and the yard's grass mask`. Tell the controller the yard ground's colour changed in the game (a note for `desktop-3a`).

---

### Task 6: Houses — lane-ready after Tasks 3 and 4

**Files:**
- Create: `src/render/base/houses.ts`, `src/render/base/pure/glow.ts`, `src/dev/exhibits/houses.ts`
- Test: `tests/render/base/houses.test.ts`, `tests/render/base/glow.test.ts`

**Interfaces:**
- Consumes: `Solid`, `frameOf`, `Slot` (Task 3); `baseMaterials`, `BaseMaterials` (Task 4); `BASE_PROPS`, `footprint`, `SHELTER`, `SHELTER_WALL` from `baseLayout`; `makeAware` (Task 1); `Sky`.
- Produces:
  ```ts
  export const HOUSE_KINDS = ['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut', 'shelter'] as const;
  export function addHouse(s: Solid, p: BaseProp): void;                 // sets the frame itself
  export function chimneyTops(): readonly { x: number; y: number; z: number }[];   // world; one per house with a chimney
  export function glassAware(m: BaseMaterials): Aware;                   // sky(s): m.glass.emissiveIntensity = windowGlow(s)
  // pure/glow.ts
  export const LOW_SUN: readonly [number, number];                       // [0.22, 0.34]
  export function windowGlow(sky: Pick<Sky, 'night' | 'sunDir' | 'isMoon'>): number;
  ```
  `windowGlow`: `dark = max(night, isMoon ? 1 : 1 − smoothstep(LOW_SUN[0], LOW_SUN[1], sunDir.y))`; the glow is `dark × (9 + 3 × night)` — the mockup's `LOOKS.c` windows: 0 by day, 9 at dusk, 12 at night.

Each house keeps today's outer size (`p.w × p.d`), role, door side (`frontOf`) and, within 0.5 m, today's height: read today's builder of the same kind in `base.ts` first. The construction is the mockup's `cottage` (with `windowAt`, `roofSlabs`, `gablePrism`): a `stone` plinth 0.55 m high; `wood` corner posts, sill and head beams 0.2 m thick, cut from one plank (`band: [0.03, 0.17]`, colour `0xd9c4ae`); `plaster` panels set 0.04 m back from the beams; a `wood` plank door 0.06 m proud of the front; windows of a `glass` pane in a `wood` frame with a sill; a roof rising 2.5 m with a 0.5 m overhang above 2 m; a lamp by each door (a `glass` box 0.18 m on a `stone` bracket). Walls sit 0.1 m inside the footprint so beams and the door stay within 0.12 m of it.

| Kind | Walls | Roof (vertex colour) | Also |
|---|---|---|---|
| cookhouse | plaster and frame | tile (`0xffffff`) | a `stone` chimney; two front windows |
| healer | plaster and frame | tile (`0xcfd3d6`) | one window; a herb rack of `wood` under the eave |
| workshop | `wood` planks, the front half open on posts | tile (`0xe6d2c0`) | a bench inside |
| chartHouse | plaster and frame | tile (`0xffffff`) | a tall window; a chimney |
| hut | plaster and frame | thatch | one window |
| shelter | posts and the back wall of `SHELTER_WALL` | thatch, one slope | open sides, as today |
| bellTower | a `stone` shaft to 9.9 m | a four-sided tile spire whose point is 14 m up | as today's `bellTower`: an open belfry of four `wood` posts and a rail, the beam at `BELL_PIVOT` that today's bell hangs from; no lamp |

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/base/glow.test.ts
const at = (phase: Phase, t: number) => windowGlow(skyAt({ day: 1, phase, t }));
test('windows are dark by day, lit through dusk, full at night', () => {
  expect(at('day', CONFIG.DAY / 2)).toBe(0);
  expect(at('day', 0)).toBeLessThan(2.5);                       // lit, not glowing
  expect(at('dusk', CONFIG.DUSK / 2)).toBeGreaterThan(8); expect(at('dusk', CONFIG.DUSK / 2)).toBeLessThanOrEqual(12);
  expect(at('night', CONFIG.NIGHT / 2)).toBeGreaterThan(11);
  expect(windowGlow({ night: 0, isMoon: false, sunDir: { x: 1, y: 0.1, z: 0 } })).toBe(9);
  expect(windowGlow({ night: 1, isMoon: true, sunDir: { x: 0, y: 0.9, z: 0 } })).toBe(12);
  expect(at('dusk', 20)).toBe(at('dusk', 20));                  // a function of the sky alone
});
// tests/render/base/houses.test.ts
const HOUSES = BASE_PROPS.filter((p) => (HOUSE_KINDS as readonly string[]).includes(p.kind));
test.each(HOUSES)('$id stands on its footprint', (p) => {
  const s = new Solid(); addHouse(s, p); const b = s.bounds(2), fp = footprintInFrame(p);   // half-width and half-depth in the prop's frame
  for (const [lo, hi, half] of [[b.min.x, b.max.x, fp.halfW], [b.min.z, b.max.z, fp.halfD]] as const) {
    expect(hi).toBeLessThanOrEqual(half + 0.12); expect(lo).toBeGreaterThanOrEqual(-half - 0.12);
    if (p.solid) { expect(hi).toBeGreaterThanOrEqual(half - 0.3); expect(lo).toBeLessThanOrEqual(-half + 0.3); }
  }
});
test.each(HOUSES)('$id is the right height', (p) => {
  const top = topOf(p);   // highest vertex of this house
  if (p.kind === 'bellTower') { expect(top).toBeGreaterThan(13.8); expect(top).toBeLessThanOrEqual(14.2); } else expect(top).toBeLessThan(10);
});
test('every walled house has a door proud of its front, a window, and a lamp; the tower leaves room for the bell', …);
  // door: wood that starts under 1 m, within 1.5 m of the front's middle, more than 0.04 m out of the wall; belfry: nothing within 0.6 m of the middle between 10.2 m and 12 m
test('the slots each kind uses', () => {
  expect(slotsOf('cookhouse')).toEqual(expect.arrayContaining(['stone', 'wood', 'plaster', 'tile', 'glass']));
  expect(slotsOf('hut')).toContain('thatch'); expect(slotsOf('bellTower')).not.toContain('glass');
});
test('all the houses: six draws at most, under 40,000 triangles, a chimney top above each chimney', () => {
  const s = new Solid(); for (const p of HOUSES) addHouse(s, p);
  expect(s.meshes(mats).length).toBeLessThanOrEqual(6); expect(s.triangles).toBeLessThan(40_000);
  expect(chimneyTops().length).toBeGreaterThanOrEqual(2); for (const c of chimneyTops()) expect(c.y).toBeGreaterThan(4);
});
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `pure/glow.ts`, then `houses.ts`** from a shared `cottage(s, w, d, wallH, opts)` helper and one small function per kind.
- [ ] **Step 4: Write `src/dev/exhibits/houses.ts`:** every house prop at its own place, on `baseMaterials()`, made aware with `glassAware`. Eye at the campfire side, about `[8, 1.7, 8]`, looking at the cookhouse (take its place from `BASE_PROPS`).
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Pictures** `houses-*` on High and Low into `shots/s2-6-houses`. Against `c-afternoon.jpg` and `c-night.jpg`: a timber frame over plaster on a stone plinth under a tiled roof with an overhang; at dusk and night the windows and lamps are lit and, on High, they glow.
- [ ] **Step 7: Commit** `feat(base): houses in look C — plinth, frame, plaster, tile and thatch, lit windows`.

---

### Task 7: Yard things — lane-ready after Tasks 3 and 4

**Files:**
- Create: `src/render/base/yard.ts`, `src/dev/exhibits/yardthings.ts`
- Test: `tests/render/base/yard.test.ts`

**Interfaces:**
- Consumes: `Solid`, `frameOf` (Task 3); `baseMaterials` (Task 4); `BASE_PROPS`, `BEDROLL_ANCHOR`, `BED_OFFSET` from `baseLayout`; `SEAT` from `src/render/characters.ts`; the seat spots as `fireSeats()` in `base.ts` finds them.
- Produces:
  ```ts
  export const YARD_KINDS = ['pen', 'campfire', 'board', 'woodpile', 'herbBed', 'field'] as const;
  export function addYardThing(s: Solid, p: BaseProp): void;
  export function addSeats(s: Solid): void;       // a log under every campfire slot
  export function addBedroll(s: Solid): void;
  ```

What each is (the mockup's `props` and `campfire`): **pen** — a post-and-rail fence of `wood` round the footprint, posts every 2 m, two rails, a braced gate on the front; **campfire** — a ring of twelve `stone` blocks and four crossed `wood` logs (the flames are Task 10's); **board** — two posts, a plank board, three `plaster`-slot papers; **woodpile** — stacked `cyl` logs of `wood` between two stakes, ends lighter (`0xe8d2b0`); **herbBed** — a `wood` frame 0.25 m high (the plants are `crops.ts`'s); **field** — a frame of four `wood` edging boards 0.12 m high and nothing inside; **seats** — `cyl` logs lying down, `SEAT.height` high as today; **bedroll** — a `plaster`-slot roll in today's colours.

- [ ] **Step 1: Write the failing test.** Port these from `tests/render/base.test.ts`, asserting on a `Solid` instead of `propParts`: the footprint rule for every solid prop of `YARD_KINDS` (as Task 6's first test); the pen's gate is braced; a seat under every campfire slot at `SEAT.height`; the bedroll by its anchor. Add:

```ts
test('the yard things: no slot beyond wood, stone and plaster; under 30,000 triangles', () => {
  const s = new Solid(); for (const p of BASE_PROPS) if ((YARD_KINDS as readonly string[]).includes(p.kind)) addYardThing(s, p);
  addSeats(s); addBedroll(s);
  expect(s.meshes(mats).map((m) => m.name).sort()).toEqual(['base:plaster', 'base:stone', 'base:wood']);
  expect(s.triangles).toBeLessThan(30_000);
});
test('a field is only its edging: nothing over 0.15 m, nothing inside the boards', …);
```

- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Write `yard.ts`.**
- [ ] **Step 4: Write `src/dev/exhibits/yardthings.ts`** (every yard thing at its own place; eye `[8, 1.7, 8]` looking at the campfire) **and run the tests and the gate.** PASS.
- [ ] **Step 5: Pictures** `yardthings-*` on High and Low into `shots/s2-7-yard`. Against `c-afternoon.jpg`: the fence and the woodpile read as wood with grain; the fire ring as stone.
- [ ] **Step 6: Commit** `feat(base): the pen, fire ring, board, woodpile and beds in look C`.

---

### Task 8: Trees and stumps — lane-ready after Task 5

**Files:**
- Create: `src/render/base/trees.ts`, `src/dev/exhibits/trees.ts`
- Test: `tests/render/base/trees.test.ts`

**Interfaces:**
- Consumes: `Surfaces` (`bark`, `leaf`, `needle`), `WIND`, `WIND_GLSL`, `makeAware`, `drawCost`; `TREES` from `baseLayout`; `FELL_ORDER` from `src/people/duties` (import only).
- Produces:
  ```ts
  export const TRUNK_R = 0.3, STUMP = 0.4, SWAY = 0.12;
  export const LEAF_SHARE = { near: [0.45, 1.35], medium: [0.7, 1.15], far: [1, 1] } as const;   // share of the cards, their scale
  export type TreeKind = 'pine' | 'broadleaf';
  export function treeKind(i: number): TreeKind;          // seeded by the tree's index; about half each
  export interface Forest extends THREE.Group { fell(count: number): void; readonly felled: number }
  export function buildForest(s?: Surfaces): Forest;      // aware: graphics(v) applies LEAF_SHARE[v.detail]
  ```

One pine shape from the mockup's `pineC` (height 12 at scale 1, whorls every 0.36, 8 boughs a whorl, two crossed `needle` cards a bough, drooping) and two broadleaf shapes from `broadleafC` (a 3.6 trunk, limbs by `limb`, 13 `leaf` cards a tip, sized `1.5 + R · 0.8`), built with `quadInto` / `accGeo`'s approach. Each shape is two geometries: bark (trunk and limbs, `bark` set, no shadow cast) and foliage (cards). Six `InstancedMesh`es named `trees:<shape>:bark|leaves`; tree `i` is an instance of its kind's shape at `(TREES[i].x, TREES[i].z)`, scaled by `TREES[i].r / TRUNK_R` (so its trunk is the collision circle), turned by a seeded yaw, tinted ±8 % by `instanceColor`. The foliage material is the mockup's: `alphaTest: 0.45`, double-sided, `vertexColors`, `roughness: 0.78`, `alphaToCoverage: true`, patched in `onBeforeCompile` with `WIND_GLSL`: a card vertex moves by `windAt(worldPos) × SWAY × aSway` (`aSway` is 0 at the limb, 1 at the card's far edge) and scales from its card's centre (`aCentre`) by the uniform `uCard`. The cards are written in a seeded shuffle so any leading share of them is an even thinning. A felled tree's instances take a zero matrix and a stump (a `bark` cylinder `STUMP` high, radius `TREES[i].r`) joins the `trees:stumps` mesh, whose `count` is the number felled.

- [ ] **Step 1: Write the failing test**

```ts
const forest = buildForest(new Surfaces('high', null));
test('a tree stands on every trunk circle, its trunk the circle\'s size', () => {
  const seen = placedTrees(forest);                      // { x, z, scale } of every instance with a non-zero matrix, bark meshes only
  expect(seen).toHaveLength(TREES.length);
  TREES.forEach((t) => { const m = seen.find((s) => Math.hypot(s.x - t.x, s.z - t.z) < 1e-6)!; expect(m.scale * TRUNK_R).toBeCloseTo(t.r); });
});
test('both kinds grow, and no tree outgrows the walls', () => {
  const pines = TREES.filter((_, i) => treeKind(i) === 'pine').length;
  expect(pines / TREES.length).toBeGreaterThan(0.3); expect(pines / TREES.length).toBeLessThan(0.7);
  expect(new THREE.Box3().setFromObject(forest).max.y).toBeLessThan(20);
});
test('six draws, three of them casting, and a seventh once a tree is felled; under 200,000 triangles', () => {
  const c = drawCost(forest); expect(c.draws).toBe(6); expect(c.casting).toBe(3); expect(c.triangles).toBeLessThan(200_000);
  forest.fell(1); expect(drawCost(forest).draws).toBe(7); forest.fell(0);
});
test('felling makes stumps in FELL_ORDER and takes the trees away; unfelling brings them back', () => {
  forest.fell(3);
  expect(stumps(forest).map((s) => [s.x, s.z])).toEqual(FELL_ORDER.slice(0, 3).map((i) => [TREES[i].x, TREES[i].z]));
  expect(placedTrees(forest)).toHaveLength(TREES.length - 3); expect(stumps(forest)[0].height).toBeCloseTo(STUMP);
  forest.fell(0); expect(placedTrees(forest)).toHaveLength(TREES.length); expect(stumps(forest)).toHaveLength(0);
});
test('a felled count at the edges (Review Focus 4)', () => {
  for (const [given, want] of [[999, FELL_ORDER.length], [-4, 0], [NaN, 0], [2.9, 2]] as const) { forest.fell(given); expect(forest.felled).toBe(want); }
  forest.fell(5); const before = matrixVersions(forest); forest.fell(5); expect(matrixVersions(forest)).toEqual(before);   // the same count again uploads nothing
});
test('Detail distance thins the leaves by draw range and a uniform, nothing else (Review Focus 3)', () => {
  const leaves = leafMeshes(forest), geo = leaves.map((m) => m.geometry), mat = leaves.map((m) => m.material), all = leaves.map((m) => m.geometry.index!.count);
  tell(forest, { ...HIGH, detail: 'near' });
  leaves.forEach((m, k) => { expect(m.geometry).toBe(geo[k]); expect(m.material).toBe(mat[k]); expect(m.visible).toBe(true);
    expect(m.geometry.drawRange.count / all[k]).toBeCloseTo(0.45, 1); });
  expect(cardScale(forest)).toBe(1.35);
  tell(forest, { ...HIGH, detail: 'far' }); leaves.forEach((m, k) => expect(m.geometry.drawRange.count).toBe(all[k]));
});
test('the sway is tied to the limb: aSway is 0 where a card meets it and never over 1; the wind uniform is the session\'s', …);
```

- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Write `trees.ts`.** Give the patched material a `customProgramCacheKey`. The draw range must cut on a whole card (six indices).
- [ ] **Step 4: Write `src/dev/exhibits/trees.ts`:** the whole forest at its own place with the first six of `FELL_ORDER` felled; eye at the yard's middle looking north-west at the trees, 1.7 m up.
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Pictures** `trees-*` on High and Low into `shots/s2-8-trees`, and read `calls` and `triangles` from the `SHOT` lines into the report. Against `c-afternoon.jpg`: pines with drooping boughs and broadleaf crowns you cannot see through at a glance; leaf shadows dapple the ground on High; Low's thinner trees still read as trees, with no bare limbs.
- [ ] **Step 7: Commit** `feat(base): pines and broadleaf trees of leaf cards that sway; stumps where they are felled`.

---

### Task 9: Grass, wildflowers and paths — lane-ready after Task 5

**Files:**
- Create: `src/render/base/pure/grassField.ts`, `src/render/base/grass.ts`, `src/render/base/paths.ts`, `src/dev/exhibits/grass.ts`
- Test: `tests/render/base/grassField.test.ts`, `tests/render/base/grass.test.ts`, `tests/render/base/paths.test.ts`

**Interfaces:**
- Consumes: `Surfaces` (`basemask`, `dirt`, `pathedge`), `MASK_SPAN`, `YARD_HALF` (Task 5), `WIND`, `WIND_GLSL`, `makeAware`, `drawCost`; `BASE_PATHS`.
- Produces:
  ```ts
  // pure/grassField.ts — the vertex shader's arithmetic, in JS, so it can be tested
  export const GRASS = { short: { blades: 9_000, radius: 8, flowers: false }, normal: { blades: 48_000, radius: 20, flowers: true },
    dense: { blades: 96_000, radius: 28, flowers: true } } as const;
  export const FORWARD = 0.45;                                                   // the tile's centre leads the eye by this share of the radius
  export function tileCentre(eyeX: number, eyeZ: number, fwdX: number, fwdZ: number, radius: number): { x: number; z: number };
  export function bladeSpot(seedX: number, seedZ: number, cx: number, cz: number, radius: number): { x: number; z: number };
  export function bladeFade(dist: number, radius: number): number;               // 1 inside 0.75 radius, 0 at the radius
  export function grassInReach(eyeX: number, eyeZ: number, radius: number): boolean;   // within radius + 4 m of the yard square
  // grass.ts
  export function buildGrass(s?: Surfaces): THREE.InstancedMesh;                 // 'baseGrass'; aware: graphics(v) applies GRASS[v.grass]
  // paths.ts
  export function buildPaths(s?: Surfaces): THREE.Mesh;                          // 'basePaths'
  ```

**The grass** (the mockup's `buildGrass`, `keepNormals` and `windGrass`). One blade geometry of seven vertices at heights 0, ⅓, ⅔ and the tip: indices 0–14 are the tall blade (two quads and a tip, 5 triangles), indices 15–23 the short one (one quad to ⅔ and a tip, 3 triangles); `short` draws range (15, 9), the others (0, 15). 96,000 instances are made once, in seeded random order, each with `aSeed` (x and z in 0..1, a hash, a palette index) and `aFlower`; `count` picks how many are drawn. In the vertex shader: the tile's side is twice the radius; its centre is `cameraPosition.xz` plus the view's forward on the ground times `FORWARD × radius`; a blade stands at `bladeSpot`, so it keeps its place in the world while the tile slides under it; its height is `(0.24 + 0.4 × patch) × mask × bladeFade`, the mask read from `basemask` at `xz / MASK_SPAN + 0.5`; it bends 0.16 and leans by `windAt × 0.2`, weighted by height squared; its normal is the mockup's `(0, 0.94, 0.34)`. Width 0.05 m at the base. Colours: the mockup's palette `[0x5a7a2c, 0x6b8a34, 0x4d6a28, 0x7a8f3e, 0x8f9450, 0x9a9558]`, darker at the foot; a seeded one instance in 107 is a flower (`aFlower`): it paints its top third in one of `[0xf2f0e6, 0xe8d36a, 0xd9d4f0]` and is 2.2× as wide there, unless the uniform `uFlowers` is 0 (`short`). `MeshStandardMaterial` patched in `onBeforeCompile`, `roughness: 0.82`. It casts no shadow, takes shadows, is never frustum-culled, and its `onBeforeRender` sets `count` to 0 when `grassInReach` is false for the camera, else to the preset's blades — reading the camera's matrix elements, making nothing.

**The paths** (the mockup's `buildGround` ribbons). One mesh over `BASE_PATHS` at y 0.006: `dirt` on UVs in world metres, `alphaMap` = `pathedge` on a second UV set (`alphaMap.channel = 1`; u in metres along the path, v across it), `transparent`, `depthWrite: false`, `polygonOffset` with factor −2. It takes shadows and casts none.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/render/base/grassField.test.ts
test('a blade keeps its place in the world while the tile slides', () => {
  for (const [ex, ez] of [[0, 6], [3.7, -11.2], [-40, 22]]) for (const seed of [[0.1, 0.9], [0.5, 0.5], [0.99, 0.01]]) {
    const c = tileCentre(ex, ez, 0, -1, 20), p = bladeSpot(seed[0], seed[1], c.x, c.z, 20);
    expect(Math.abs(p.x - c.x)).toBeLessThanOrEqual(20); expect(Math.abs(p.z - c.z)).toBeLessThanOrEqual(20);
    const k = (p.x - seed[0] * 40) / 40; expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);   // seed × side, plus whole tiles
  }
});
test('a hard cut: the grass is round the new eye at once, from the eye alone (Review Focus 2)', () => {
  const far = tileCentre(500, -300, 1, 0, 20), p = bladeSpot(0.3, 0.7, far.x, far.z, 20);
  expect(Math.hypot(p.x - far.x, p.z - far.z)).toBeLessThanOrEqual(20 * Math.SQRT2);
  expect(bladeSpot(0.3, 0.7, far.x, far.z, 20)).toEqual(p);
  expect(far).toEqual({ x: 500 + 20 * FORWARD, z: -300 });
});
test('blades fade out before the edge', () => { expect(bladeFade(14, 20)).toBe(1); expect(bladeFade(20, 20)).toBe(0); expect(bladeFade(25, 20)).toBe(0); expect(bladeFade(18, 20)).toBeGreaterThan(0); });
test('out in the maze the grass is out of reach', () => {
  expect(grassInReach(0, 6, 20)).toBe(true); expect(grassInReach(YARD_HALF + 23, 0, 20)).toBe(true); expect(grassInReach(YARD_HALF + 25, 0, 20)).toBe(false);
});
test('what each density draws', () => expect(GRASS).toEqual({ short: { blades: 9000, radius: 8, flowers: false }, normal: { blades: 48000, radius: 20, flowers: true }, dense: { blades: 96000, radius: 28, flowers: true } }));
// tests/render/base/grass.test.ts
const grass = buildGrass(new Surfaces('high', null));
test('one draw, no shadow cast, never culled', () => {
  tell(grass, HIGH); expect(drawCost(grass)).toEqual({ draws: 1, casting: 0, triangles: 48_000 * 5 });
  expect(grass.frustumCulled).toBe(false); expect(grass.receiveShadow).toBe(true);
});
test('density changes the count, the draw range and uniforms only (Review Focus 3)', () => {
  const geo = grass.geometry, mat = grass.material;
  tell(grass, { ...HIGH, grass: 'short' });
  expect(grass.geometry).toBe(geo); expect(grass.material).toBe(mat); expect(grass.visible).toBe(true);
  expect(drawCost(grass).triangles).toBe(9_000 * 3); expect(radiusOf(grass)).toBe(8);
  tell(grass, { ...HIGH, grass: 'dense' }); expect(drawCost(grass).triangles).toBe(96_000 * 5);
});
test('it draws nothing from out in the maze, and comes back at the gate (Review Focus 2)', () => {
  tell(grass, HIGH); render(grass, cameraAt(YARD_HALF + 60, 0)); expect(grass.count).toBe(0);
  render(grass, cameraAt(0, 6)); expect(grass.count).toBe(48_000);          // render(): calls onBeforeRender as three does
});
// tests/render/base/paths.test.ts
test('the paths lie just over the ground from gate to gate, soft-edged, one draw', () => {
  const p = buildPaths(new Surfaces('high', null)), box = new THREE.Box3().setFromObject(p), m = p.material as THREE.MeshStandardMaterial;
  expect(box.min.y).toBeGreaterThan(0.002); expect(box.max.y).toBeLessThan(0.02);
  expect(box.max.x - box.min.x).toBeGreaterThan(2 * YARD_HALF - 1); expect(box.max.z - box.min.z).toBeGreaterThan(2 * YARD_HALF - 1);
  expect(m.alphaMap!.channel).toBe(1); expect(m.alphaMap!.colorSpace).toBe(THREE.NoColorSpace); expect(m.transparent && !m.depthWrite).toBe(true);
  expect(drawCost(p)).toMatchObject({ draws: 1, casting: 0 }); expect(p.geometry.getAttribute('uv1')).toBeTruthy();
});
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write `pure/grassField.ts`,** then `grass.ts` with a shader that says the same arithmetic (keep the two side by side in comments), then `paths.ts`.
- [ ] **Step 4: Write `src/dev/exhibits/grass.ts`:** the grass and the paths with nothing else, eye at the spawn `[0, 1.7, 6]` looking along a path. **Run the tests and the gate.** PASS.
- [ ] **Step 5: Pictures** `grass-*` on High and Low into `shots/s2-9-grass`, with `calls` and `triangles` in the report. Against `c-afternoon.jpg`: thick grass to the middle distance that meets the far ground without a line; a path of pebbled dirt with a ragged edge and no grass on it; on Low, a short sward close to the feet. Then open the page by hand once and turn round: no blade pops as the view turns.
- [ ] **Step 6: Commit** `feat(base): grass and wildflowers round the player, and dirt paths with soft edges`.

---

### Task 10: Fire and air — lane-ready after Task 2

**Files:**
- Modify: `src/render/gfx/paint/fxCards.ts`
- Create: `src/render/base/pure/flicker.ts`, `src/render/base/fire.ts`, `src/dev/exhibits/fire.ts`
- Test: `tests/render/base/fire.test.ts`, `tests/render/gfx/fxCards.test.ts`

**Interfaces:**
- Consumes: Task 2's kit, `WIND`, `makeAware`, `drawCost`, `Sky`.
- Produces: sets `flame` (the mockup's `flameTex`, 128 × 256, 1 map with alpha) and `softdot` (`softDot`, 64, 1 map with alpha) in `FX_CARDS`;
  ```ts
  // pure/flicker.ts
  export function fireFlicker(seconds: number): number;      // about 0.82..1.18, mean 1: sines at 2.3, 5.9, 11 and 17.3 Hz; no random
  // fire.ts
  export const FX = { embers: 40, sparks: 60, motes: 300, puffs: 14, mist: 24 } as const;
  export interface FireFx extends THREE.Group {}
  export function buildFireFx(at: { fire: Vec3; chimneys: readonly Vec3[] }, s?: Surfaces): FireFx;   // aware: sky(s), graphics(v)
  ```

Three instanced meshes of camera-facing quads, each one draw, none casting, none writing depth, all moved in the vertex shader from `WIND.uTime` and a per-instance phase (the mockup's `campfire`, `smokeColumn` and `motes`):
- `fireFlames` — 6 crossed `flame` cards over the fire, additive, colour `0xff5a10 × 4` (it glows), their tops wavering.
- `fireSparks` — additive `softdot` quads: `embers` that pulse on the logs, then `sparks` that rise 2.5 m and die, then `motes` adrift within 30 m of the fire below 4 m. `count` is `embers` on `fx: 'low'`, all on `high`. The motes' brightness follows the mockup's `LOOKS.c` (0.25 by day, 0.5 at dusk, 0 at night) through `sky(s)`.
- `fireHaze` — alpha-blended `softdot` quads: `puffs` rising 6 m from the fire and from each chimney, growing and fading, then `mist` cards 5 m wide lying under 0.8 m among the trees. Their colour is the sky's fog colour, set in `sky(s)` (so they sit in the world's light); the mist's alpha is `0.25 × max(night, low sun)` and 0 by day. `count` is 0 on `fx: 'low'`.

- [ ] **Step 1: Write the failing tests**

```ts
test('the flicker is steady on average, lively, and the same for the same second', () => {
  let sum = 0, lo = 9, hi = 0; for (let t = 0; t < 60; t += 1 / 60) { const f = fireFlicker(t); sum += f; lo = Math.min(lo, f); hi = Math.max(hi, f); }
  expect(sum / 3600).toBeCloseTo(1, 1); expect(lo).toBeGreaterThan(0.78); expect(hi).toBeLessThan(1.22); expect(hi - lo).toBeGreaterThan(0.2);
  expect(fireFlicker(12.34)).toBe(fireFlicker(12.34));
});
const fx = buildFireFx({ fire: { x: 12, y: 0, z: 12 }, chimneys: [{ x: 0, y: 6, z: -20 }, { x: 20, y: 6, z: 0 }] }, new Surfaces('high', null));
test('three draws on high, two on low, none casting; nothing is hidden to get there (Review Focus 3)', () => {
  tell(fx, HIGH); expect(drawCost(fx)).toMatchObject({ draws: 3, casting: 0 }); expect(drawCost(fx).triangles).toBeLessThan(3000);
  const mats = meshes(fx).map((m) => m.material);
  tell(fx, { ...HIGH, fx: 'low' });
  expect(drawCost(fx).draws).toBe(2); expect(named(fx, 'fireSparks').count).toBe(FX.embers); expect(named(fx, 'fireHaze').count).toBe(0);
  meshes(fx).forEach((m, k) => { expect(m.visible).toBe(true); expect(m.material).toBe(mats[k]); });
  tell(fx, HIGH); expect(named(fx, 'fireHaze').count).toBe(FX.puffs * 3 + FX.mist);
});
test('the flames glow; the haze takes the fog\'s colour; the mist is gone by day', () => {
  expect(brightest(named(fx, 'fireFlames'))).toBeGreaterThan(2.5);
  const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), night = skyAt({ day: 1, phase: 'night', t: 60 });
  tellSky(fx, noon); expect(hazeColour(fx).getHex()).toBe(noon.fogColor); expect(mistAlpha(fx)).toBe(0);
  tellSky(fx, night); expect(mistAlpha(fx)).toBeGreaterThan(0.2);
});
test('nothing writes depth; every attribute is finite; the time uniform is the session\'s wind', …);
// tests/render/gfx/fxCards.test.ts
test('the flame and the dot fade to nothing at their edges', …);   // alpha 0 along every border texel; alpha over 200 at the dot's centre
```

- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Write the two cards, `pure/flicker.ts`, then `fire.ts`.** `sky(s)` copies into existing colours and uniforms: it runs every frame and must make nothing.
- [ ] **Step 4: Write `src/dev/exhibits/fire.ts`:** the fire effects over a plain ring of grey stones with two posts 6 m tall as chimneys; eye `[8, 1.7, 8]` looking at `[12, 1, 12]`. **Run the tests and the gate.** PASS.
- [ ] **Step 5: Pictures** `fire-*` on High and Low into `shots/s2-10-fire`. Against `c-dusk.jpg` and `c-night.jpg`: flames that glow on High, sparks above them, smoke that thins as it rises and is not a white disc at night; on Low, flames and embers only.
- [ ] **Step 6: Commit** `feat(base): flames, embers, sparks, smoke, mist and motes, moved by the shader`.

---

### Task 11: The whole base, composed — lane-ready after Tasks 6–10

The first pictures of the whole base in look C. Nothing in the game changes yet.

**Files:**
- Create: `src/render/base/compose.ts`, `src/dev/exhibits/whole.ts`, `src/dev/exhibits/fireside.ts`
- Test: `tests/render/base/compose.test.ts`

**Interfaces:**
- Consumes: `Solid`, `frameOf`, `baseMaterials`, `addHouse`, `HOUSE_KINDS`, `chimneyTops`, `glassAware`, `addYardThing`, `YARD_KINDS`, `addSeats`, `addBedroll`, `buildForest`, `Forest`, `buildGrass`, `buildPaths`, `buildFireFx`, `sessionSurfaces`, `makeAware`, `drawCost`.
- Produces:
  ```ts
  export const BASE_CALLS_HIGH = 28;      // the ledger in Global Constraints, the bell included
  export interface BaseLook extends THREE.Group { readonly forest: Forest; readonly glass: THREE.MeshStandardMaterial }
  export function composeBase(s?: Surfaces): BaseLook;   // 'baseLook': everything but the bell, the cage, the crops and the goats
  ```

- [ ] **Step 1: Write the failing test**

```ts
const look = composeBase(new Surfaces('high', null));
test('the base costs what the ledger says on High', () => {
  tell(look, HIGH); look.forest.fell(1);
  const c = drawCost(look);
  expect(c.draws + c.casting + 2).toBeLessThanOrEqual(BASE_CALLS_HIGH);       // + 2: the bell, drawn and casting, stays base.ts's
  expect(c.draws).toBeLessThanOrEqual(18); expect(c.casting).toBeLessThanOrEqual(8);
  expect(c.triangles).toBeLessThan(40_000 + 30_000 + 200_000 + 240_000 + 3_000 + 2_000);
});
test('Low draws less: short grass, thin leaves, no haze', () => {
  tell(look, LOW); const c = drawCost(look);
  expect(c.triangles).toBeLessThan(40_000 + 30_000 + 120_000 + 27_000 + 3_000 + 2_000); expect(c.draws).toBeLessThanOrEqual(17);
});
test('every prop of the base is built once: houses and yard things, and no cage', () => {
  const kinds = new Set(BASE_PROPS.map((p) => p.kind)); kinds.delete('cage');
  expect([...kinds].every((k) => (HOUSE_KINDS as readonly string[]).includes(k) || (YARD_KINDS as readonly string[]).includes(k))).toBe(true);
  expect(look.getObjectByName('base:tile')).toBeTruthy(); expect(look.getObjectByName('baseGrass')).toBeTruthy();
  expect(look.getObjectByName('basePaths')).toBeTruthy(); expect(look.getObjectByName('fireFlames')).toBeTruthy();
});
test('one light of glass for the whole base, lit by the sky', () => {
  tellSky(look, skyAt({ day: 1, phase: 'night', t: 60 })); expect(look.glass.emissiveIntensity).toBeGreaterThan(11);
  tellSky(look, skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 })); expect(look.glass.emissiveIntensity).toBe(0);
});
test('a second base is its own: its trees stand, and it shares the session\'s textures (Review Focus 4 and 5)', () => {
  const s = new Surfaces('high', null), a = composeBase(s), b = composeBase(s);
  a.forest.fell(9); expect(b.forest.felled).toBe(0);
  expect(mapOf(a, 'base:tile')).toBe(mapOf(b, 'base:tile')); expect(a.getObjectByName('base:tile')!.material).not.toBe(b.getObjectByName('base:tile')!.material);
});
test('nothing in it is a light, and every geometry is finite', …);
```

- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Write `compose.ts`:** one `Solid` for every house and yard thing, its meshes on one `baseMaterials(s)`; the forest, the grass, the paths, the fire effects at the campfire prop with `chimneyTops()`; `glassAware` on the group.
- [ ] **Step 4: Write `src/dev/exhibits/whole.ts`:** `composeBase()` and nothing else, eye at the spawn `[0, 1.7, 6]` turned to see the cookhouse and the trees. Add a second exhibit file `src/dev/exhibits/fireside.ts`: the same, from `[8, 1.7, 8]` looking at the campfire (the game shots' base view).
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Pictures** `whole-*` and `fireside-*` on High, Medium and Low into `shots/s2-11-base`; put `calls` and `triangles` for each in the report. Set them beside `c-afternoon.jpg`, `c-dusk.jpg`, `c-night.jpg` and list what still differs, most visible first. These go to the user.
- [ ] **Step 7: Commit** `feat(base): the whole base composed in look C, on the look page`.

---

### Task 12: Scene hooks — after stage 1b merges

**Files:**
- Modify: `src/render/scene.ts` (three thin hunks), `src/main.ts` (one line), `src/dev/baselook.ts`
- Test: `tests/render/scene.test.ts`

**Interfaces:**
- Consumes: `awareIn`, `Aware` (Task 1); `sessionSurfaces`, `setKeys` (Task 2).
- Produces: a scene that tells every aware thing added to it the drawn graphics values (at once, and at each change) and the sky (at each `applySky`); Texture quality reaches `sessionSurfaces()`.

- [ ] **Step 1: Write the failing test** in `tests/render/scene.test.ts`, with its existing fake renderer:

```ts
test('an aware thing hears the graphics values when it is added and when they change, and the sky at each applySky', () => {
  const kit = createScene(renderer, presetValues('high', DESKTOP)), heard: string[] = [];
  const thing = makeAware(new THREE.Group(), { graphics: (v) => heard.push(`g:${v.grass}`), sky: (s) => heard.push(`s:${s.night}`) });
  kit.scene.add(new THREE.Group().add(thing));
  expect(heard).toEqual(['g:normal']);
  applySky(skyAt({ day: 1, phase: 'night', t: 60 }), kit.lights, kit.scene); expect(heard.at(-1)).toMatch(/^s:/);
  kit.applyGraphics(presetValues('low', DESKTOP), 1); expect(heard.at(-1)).toBe('g:short');
});
test('a thing taken out of the scene hears no more; a second scene keeps its own list', …);
test('a thing is told once per applySky however many times it is called: nothing stacks', …);   // 1,000 applySky calls -> 1,000 sky() calls on each thing
test('Texture quality reaches the session\'s surfaces', …);              // applyGraphics with textures: 'low' -> sessionSurfaces() is at 'low'
```

- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Edit `scene.ts`.** In `onChildAdded` (found by name): push each of `awareIn(e.child)` onto a list and tell it the values in force. A `childremoved` listener takes them off. In the sky hook's body (`skyHooks.set`): walk the list by index and call `sky`. In `applyGraphicsNow`: walk it and call `graphics(v)` with the drawn values, and call `sessionSurfaces().setQuality(v.textures)`. Keep each hunk clear of the story session's (`StoryCam`, `placeCamera`, `dimLights`, `placeEye`, the returned object's last line).
- [ ] **Step 4: Edit `main.ts`:** after the bank prepares `PAINT_NAMES`, it prepares `setKeys(<the chosen Texture quality>)`, so the sets paint from the page's start. Remove the look page's own telling of sky and graphics where the scene now does it (leave `setWindTime`).
- [ ] **Step 5: Run the tests, the gate, and the look page's `whole-*` shots on High and Low** into `shots/s2-12-hooks`: they match Task 11's.
- [ ] **Step 6: Commit** `feat(gfx): the scene tells what it draws the sky and the graphics values` and send the SHA to `desktop-3a`.

---

### Task 13: The swap in `base.ts` — after stage 1b merges and Tasks 11 and 12; with the story session's OK

**Files:**
- Modify: `src/render/base.ts` (the body of `buildBase` and of `BaseProps`' `setFelled` and `update`; nothing exported changes), `tests/render/base.test.ts`, `src/render/gfx/settings.ts` (`AVAILABLE`)
- Test: `tests/render/base.test.ts`, `tests/render/gfx/settings.test.ts`

**Interfaces:**
- Consumes: `composeBase`, `BaseLook`, `BASE_CALLS_HIGH` (Task 11); `setWindTime` (Task 1); `fireFlicker` (Task 10).
- Produces: `buildBase(tex: Textures): BaseProps` as before — the same group name, `fire` (the one `PointLight`, `FIRE_INTENSITY`, `FIRE_RANGE`, no shadow), `bell`, `setFelled(count)`, `update(seconds)` — drawing look C. `CageView`, `propYaw`, `frameMatrix`, `jitter`, `SOIL_RIDGE`, `TIMBER_LIGHT`, `propParts`, `cagePose` are untouched.

- [ ] **Step 1: Record today's numbers** (before any edit): game shots `base-afternoon`, `base-dusk`, `base-night`, `base-breakfast` on High, Medium and Low into `shots/s2-13-before`, and `scripts/bench.sh high medium low`. Note `calls` at `base-breakfast` on High (from `luma.json`) and the bench's `calls` at base-noon.
- [ ] **Step 2: Change the tests first** in `tests/render/base.test.ts`. Keep every invariant that still names something `base.ts` draws (the frame lands where `toWorld` puts it; one fire light casting no shadow; the bell inside the tower between 10 and 13 m; the cage's poses; crates clear of paths). Replace the ones Tasks 6–9 now own with:

```ts
test('the base is the composed look, the bell and the fire light', () => {
  const g = buildBase(makeTextures());
  expect(g.getObjectByName('baseLook')).toBeTruthy();
  for (const gone of ['baseStone', 'baseTimber', 'treeTrunks', 'treeCanopies', 'fireSeats', 'bedroll']) expect(g.getObjectByName(gone), gone).toBeUndefined();
  const lights: THREE.Object3D[] = []; g.traverse((o) => { if ((o as THREE.Light).isLight) lights.push(o); }); expect(lights).toEqual([g.fire]);
  const c = drawCost(g); expect(c.draws + c.casting).toBeLessThanOrEqual(BASE_CALLS_HIGH);
});
test('setFelled fells the forest; update moves the wind and flickers the fire without chance', () => {
  const g = buildBase(makeTextures()); g.setFelled(4); expect((g.getObjectByName('baseLook') as BaseLook).forest.felled).toBe(4);
  g.update(7.25); expect(WIND.uTime.value).toBe(7.25); const a = g.fire.intensity; g.update(7.25); expect(g.fire.intensity).toBe(a);
  expect(a / FIRE_INTENSITY).toBeGreaterThan(0.78);
});
test('two runs, one after the other (Review Focus 5)', () => {
  const a = buildBase(makeTextures()); a.setFelled(6); const b = buildBase(makeTextures());
  expect((b.getObjectByName('baseLook') as BaseLook).forest.felled).toBe(0);
});
```

- [ ] **Step 3: Run them.** FAIL: the base still draws its old meshes.
- [ ] **Step 4: Edit `base.ts`,** as little as passes: `buildBase` adds `composeBase()` in place of the stone and timber merges, the trees, the seats, the paths, the bedroll and the flame mesh; `setFelled` calls the forest's `fell`; `update(seconds)` is `setWindTime(seconds)` and `fire.intensity = FIRE_INTENSITY * fireFlicker(seconds)`. Leave the old builders in the file in this commit.
- [ ] **Step 5: Run the tests and the gate.** PASS.
- [ ] **Step 6: Send the hunk to the story session before committing:** `git diff -- src/render/base.ts` to the controller for `desktop-3a`. Commit only on their OK: `feat(base): the base is drawn in look C [base.ts]` — `base.ts` and its test, nothing else.
- [ ] **Step 7: Show the settings.** Test first: `AVAILABLE` has `grass`, `detail`, `textures` and `fx`. Add them; the menu's rows are already written. Open the Graphics screen in a throwaway profile, shoot it, and send the picture. Commit `feat(gfx): Grass density, Detail distance, Texture quality and Fog, smoke & fireflies are live`.
- [ ] **Step 8: Pictures and counts.** The same game shots and bench as Step 1 into `shots/s2-13-after`. `calls` on High at `base-breakfast` and at base-noon must be under 250; if not, stop and take Task 15's levers in order before going on.
- [ ] **Step 9: A second commit removes from `base.ts` what nothing calls now** (the old tree, seat, path, bedroll and flame builders; keep `Kit`, `propParts` and everything exported). Send its diff to `desktop-3a` first. `refactor(base): the old base builders go [base.ts]`.

---

### Task 14: Fields, goats and the cage in the new materials — after Task 13; with the story session's OK

**Files:**
- Modify: `src/render/crops.ts`, `src/render/animals.ts`, `src/render/base.ts` (`CageView`'s materials only)
- Test: `tests/render/crops.test.ts`, `tests/render/animals.test.ts`, `tests/render/base.test.ts`

**Interfaces:**
- Consumes: `baseMaterials`, `sessionSurfaces` (Tasks 2 and 4).
- Produces: the same classes and methods (`BedsView.update(beds)`, `Goats.update(seconds)`, `CageView.pose`, `storyPose`, `dispose`), drawn in look C's materials. No geometry moves.

- [ ] **Step 1: Write the failing tests:** the beds' soil meshes use a `MeshStandardMaterial` whose `map` is `sessionSurfaces().set('soil').map`, with UVs in metres; plants, goats and the cage's timber are `MeshStandardMaterial`s with smooth normals (no `flatShading`), the cage's timber on the `timber` set; the number of meshes each class draws is what it is today (count them before the edit and pin the number); shadow casting is as today.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Make the three edits,** each the smallest that passes: a material swap, UVs where the soil needs them, computed vertex normals.
- [ ] **Step 4: Run the tests and the gate.** PASS.
- [ ] **Step 5: Send each file's hunk to `desktop-3a`; commit each on its own** on their OK: `feat(base): the fields' soil and crops in look C [crops.ts]`, `… the goats [animals.ts]`, `… the cage [base.ts]`.
- [ ] **Step 6: Pictures.** Game shots of the base views on High and Low into `shots/s2-14-fields`; `calls` on High at `base-breakfast` unchanged from Task 13.
- [ ] **Step 7: Offer the story session one hunk for their own file:** `partsMaterial()` in `src/render/props.ts` as a smooth `MeshStandardMaterial`, so the runners' and the story's props sit in the same light. Write it as a patch in the scratch folder and send it; do not commit it.

---

### Task 15: Tune, measure, hand off — after Task 14

**Files:**
- Modify: values only, in `src/render/base/pure/glow.ts`, `src/render/base/fire.ts`, `src/render/base/pure/grassField.ts`, `src/render/base/trees.ts`, `src/render/gfx/paint/*Sets.ts` (each with its test and, for a painter, a `PAINT_VERSION` bump); `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md`, `docs/superpowers/plans/2026-11-27-graphics-new-look-howto.md`
- Create: `docs/superpowers/plans/2026-11-27-graphics-stage2-handoff.md`

- [ ] **Step 1: Tune against the reference.** Game shots of `base-afternoon`, `base-dusk`, `base-night`, `base-breakfast` on Low, Medium and High, beside `c-afternoon.jpg`, `c-dusk.jpg`, `c-night.jpg`. Tune, one value a commit, with before and after pictures: the window and lamp glow (`windowGlow`'s 9 and 12) against stage 1b's night; the fire light's `FIRE_INTENSITY` only if `desktop-3a` agrees (it is a `base.ts` constant); the grass palette against the ground's green where they meet; whether soft corner shadows dirty the grass (if so, lift the blades' base colour, do not add a pass). If `c-night.jpg`'s pools of lamplight are missed, add soft dots under the lamps to `fireSparks` (no new draw, no light).
- [ ] **Step 2: Measure.** `scripts/bench.sh high medium low`, then again with `VSYNC=1`. Record against Task 13's Step 1: the average and 95th-percentile frame; the worst frame after the start settles (**none over 50 ms**, judged from the `VSYNC=1` run); the start's time; `calls` at base-noon and (from the game shots' `luma.json`) at `base-breakfast` on High (**under 250**); triangles on High (**under 1.5 M**); the texture bank's summary line on a first start and on a second (everything from the cache).
- [ ] **Step 3: If a line is crossed, take levers in this order,** re-measuring after each: (1) one broadleaf shape instead of two (−3 calls); (2) the bell casts no shadow (−1); (3) thatch roofs take the tile slot with a straw vertex colour (−2); (4) `normal` grass to 40,000 blades; (5) `far` leaves to 85 % of the cards. Each lever is a ruling in the hand-off with its cost to the look.
- [ ] **Step 4: Check Low on the floor.** With `?preset=low`: the pictures show short grass near the feet, thin but whole trees, flames and no smoke, 256 px sets; the bench's Low rows are no slower than Task 13's "before" by more than 1 ms a frame. If they are, Low's grass goes to 0 blades and the hand-off says so.
- [ ] **Step 5: Leak scan.** the controller's leak scan over stage 2's commits (`git log -p --format='COMMIT %h %s%n%b' <stage 2 base>..HEAD`, grepped for home paths, `~/` paths, `/private/tmp`, the username and scratch-folder paths) prints nothing.
- [ ] **Step 6: Write the device rows** in the checklist for the Windows laptop and the iPhone or iPad: on Low the base shows houses, trees and short grass with no hitch walking gate to gate; a first start shows flat colours turning to textures without a freeze; changing Texture quality in the menu does not freeze; Grass density and Detail distance change at once.
- [ ] **Step 7: Add to the how-to** (one line each, with the line of code): a new base thing is shapes on a `Solid` in a material slot, not a new mesh; a new surface is a `SetSpec` in a family file and a `PAINT_VERSION` bump; anything that moves with the wind reads `WIND` in its vertex shader; anything that changes with the preset or the sky is `makeAware`; lowering sets a count, a draw range or a uniform, never `visible`; a thing that should glow at night takes its level from `windowGlow`.
- [ ] **Step 8: Write the hand-off:** what landed; rulings S1–S13 and any lever taken, each with its cost if wrong; the numbers from Step 2; what is carried into stage 3 (the maze's walls and floor on `masonry`-kind sets at 1024 px; the runners' and story's props if `props.ts` was not changed; device results still owed).
- [ ] **Step 9: Commit** `docs: stage 2 hand-off, device rows, and the how-to's new lines`.

---

## Not in this plan

- The maze: walls, floor, doors, vines, landmarks, the yard's ground mesh itself (stage 3). Only the legacy `grass` texture it wears changes here.
- People, faces, Husks and the lantern (stages 4 and 5).
- New lights, light from windows on the ground, swaying leaf shadows, weather, water.
- Far-tree impostors and any level of detail beyond the leaf-card share.
- Geometry changes to `crops.ts`, `animals.ts`, the cage, the bell, the runners' props and the story's props.
- Stage 1b's Task 12 (`Game.ts` calling the scene directly).
