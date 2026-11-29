# Graphics stage 1a: the baked character kit, and stage 0's leftovers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The page loads the people from one baked file, with no GLTF parse, no `prepareBody` merge and no code-clip build, into a kit identical to today's, and stage 0's leftovers are fixed.

**Architecture:**
- **The bake.** `npm run bake:kit` builds the kit the way the page builds it today (GLTFLoader, then `prepareBody`, then `motionClips`), in Vite's module runner. It writes `src/render/baked/kit.bin`: a header, a JSON index and the typed arrays.
- **The page.** It fetches the kit from a hashed asset URL and rebuilds the three.js objects in about 29 steps of no more than 8 ms each, yielding between steps.
- **The leftovers.** These are small fixes in `render/gfx/*` and `ui/graphics*`. The graphics test's orchestration moves out of `main.ts` into `src/ui/graphicsFlow.ts` first, so the later fixes land in a file the story session doesn't share.

**Tech Stack:** TypeScript, three.js 0.187, Vite 8 (`?url` assets, `runnerImport`), vitest in Node with no DOM, node:zlib for the size gate.

**Spec:**
- `docs/superpowers/specs/2026-11-26-real-world-graphics-design.md`: §2 anti-goals (a slow first start; a bigger download; any hitch over 50 ms), §3, §6.6 and §9 (the hot files).
- The scope: `docs/superpowers/plans/2026-11-27-graphics-stage0-handoff.md`.
- The R-numbers cited below: `docs/superpowers/plans/2026-11-26-real-world-graphics-stage0-rulings.md`.

## Global Constraints

- **Where to work.** Only in the gfx worktree (`.worktrees/gfx`), on `gfx/real-world`. No push and no merge.
- **Out of scope.** Don't touch these files: `src/game/Game.ts`, `src/game/runControl.ts`, `interact.ts`, `player.ts`, `runFlow.ts`, `src/render/props.ts`, `src/render/storyProps.ts`, `src/people/**`, `src/config.ts` and `src/render/maze.ts`. Work that needs them is under "Left for later".
- **Hot files.**
  - `src/main.ts` and `src/ui/styles.css` are shared with the story session. `src/render/scene.ts` is hot too.
  - Each task's Files block marks them **(HOT)**. The controller clears a hot task with desktop-3a before it starts, and sends desktop-3a its SHA after.
  - `characters.ts` and `clips.ts` belong to the graphics session (hand-off). The story session reviews Task 2's identity summary before it merges.
- **Storage.** The only localStorage keys this work may write are `shiftwall.graphics.v1` and `shiftwall.gfxstart.v1`. Never read or touch save slots 1 and 2. Browser checks use slot 3 and throwaway Chrome profiles.
- **Purity.** `src/core` and `src/people` stay pure (`tests/purity.test.ts`).
- **The gate.** For every task: `npm run typecheck`, `npm test` and `npm run build` (no chunk over 1000 kB).
- **Dev servers.** Use ports 5191–5199 only (`scripts/bench.sh` uses 5199), never 5391, and stop each server after use.
- **Timings.** Headless timings are noisy: load averages swing them by up to 5×. Compare A/B only within one session, and print the load averages next to the numbers.
- **Dependencies and assets.**
  - No new dependencies.
  - The only new binary is the kit. Its bytes, raw and gzipped, are no more than the GLBs it replaces on the wire (Task 1's size test).
  - The page never fetches a `.glb`.
- **Per-frame allocation.** Nothing called every frame allocates: `FramePace.due`, `GraphicsController.frame` and `drawDue`, and `medianMs` given a scratch.
- **Copy.** Copy is fixed word for word by the tests below.
- **Commits.** Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01ERkp74ZrQnDowSNds9JRYd
  ```

## Rulings (one line of why each)

- **The format** is one GLB-like file: a 20-byte header, a JSON index, then the raw arrays. The file is its own memory layout, so decoding is slicing, with nothing to parse but a small index.
- **No Worker.** Fetching runs off the main thread already, and three.js objects must be built on it. Each of the ~29 steps should be about 1 ms on the M5 (a few hundred KB to copy and sum), and Task 2 checks it is ≤ 8 ms. So a worker would buy nothing for its file, protocol and tests.
- **Each array is copied out of the file** (`ArrayBuffer.slice`), so each owns its buffer as `prepareBody`'s attributes do today, and the 7 MB file can be collected.
- **`part` and `color` are stored as runs**, not arrays. `color` alone would be 1.6 MB raw, and some hosts don't gzip `application/octet-stream`.
- **The 9 pack clips no motion uses aren't shipped** (Run_Carry, Roll, Jump, StandUp, Victory, Defeat, Punch, SwordSlash, Shoot_OneHanded). `CharacterKit.clips` is keyed by `Motion`, so nothing can reach them.
- **The bake generators stay.** `prepareBodySteps`, `mergeParts` and the `codeClip` generators are kept as they are, drained by `finish()`. They now run only at bake time and in tests, and rewriting them would risk the pinned bits.
- **A missing or broken kit is neither a crash-guard start nor a `startFailed`.** It isn't a graphics crash, and lowering the preset wouldn't bring the file back.
  - It is a `KitError` in the console, naming the URL, the reason and `npm run bake:kit`.
  - The title shows `PEOPLE_FAILED`.
  - Runs play without figures (C8).
  - The page never falls back to the GLBs.
- **The GLBs stay in `public/characters/`.** They are deployed but never fetched. Moving them touches `people/bodies.ts` comments (out of scope).
- **The `quiet` gate times out at `QUIET_TIMEOUT_MS = 10_000`.**
  - After the bake, `quiet` only waits for a 7 MB download (about 6 Mbit/s in 10 s), which runs off the main thread.
  - A stalled download still gets the load test while the player reads the title.
  - Any decode steps during the test are ≤ 8 ms. The R22b median shrugs them off, and the GPU timer path never sees them.
- **`set()` during a session drop** saves Custom from the dropped values, without the software cap and without keep-smooth steps. Those are what is drawn for good reasons. The cap and the steps are session-only and must not be saved.
- **The frame counter in conversations is fixed without Game.ts.** RunControl asks `drawDue` whenever the view isn't held, so a frame that `drawDue` let through counts as played.
- **The card names both** the choice and, when it differs, the preset in force ("Right now it runs at Low."). Saying only one of them is wrong in one of the two cases.
- **AMD APUs.** "Radeon(TM) RX Vega 10/11 Graphics" is integrated, which a regex tested before `DISCRETE` decides. `chipName` drops Mesa's "(radeonsi, …)" tail.
- **Intel Macs: no change.** R22h's `METAL` rule already classifies `ANGLE (Apple, ANGLE Metal Renderer: Intel(R) UHD Graphics 630…)` as integrated by the name after "Metal Renderer:" (pinned at `tests/render/gfx/auto.test.ts:31`).

## Review Focus

1. **The story session changes `BODY_IDS`, `CLIP_NAMES`, a GLB, `characters.ts`'s merge or `clips.ts` without re-baking.** `npm test` goes red with "src/render/baked/kit.bin is stale: run npm run bake:kit". A deployed kit whose bodies or motions differ fails loudly instead of showing the wrong figures. → Task 1.
2. **A bit of the decoded kit differs from today's.** Examples: the `-0` an Euler gets from a default quaternion, a field three.js sets that the bake doesn't carry, a shared times array that is no longer shared. The bake refuses to write, and the identity test names the field. → Task 1.
3. **The kit's URL answers with something else.** Examples: an SPA fallback's `index.html` with status 200, a Git LFS pointer, a 404, a cut-off download. The people never appear, the console names the URL and the reason, the title says so, and nothing fetches a GLB. → Task 2.
4. **A slow or stalled kit download** (hotel Wi-Fi). Play still starts at once without people. The load test starts within 10 s anyway, and Test again never hangs on it. → Task 6.
5. **An old cached kit next to a new bundle, or the reverse.** The URL carries the file's hash, and a kit of another version fails as in 3. → Tasks 1 and 2.

---

## What the bake replaces (the lead-in)

| Today | Called from | After |
|---|---|---|
| `loadCharacters(baseUrl, bodies)` | `main.ts:114`, `dev/lineup.ts:123` | `loadKit(KIT_URL, BODY_IDS, …)` (Task 2) |
| `buildKit`, `prepareBodyYielding`, `motionClipsYielding`, `paced`, `SLICE_MS` | `loadCharacters` only | deleted (Task 2) |
| `codeClipYielding`, `Turn` (`clips.ts:111,159`) | `motionClipsYielding` only | deleted (Task 2) |
| `prepareBodySteps`, `mergeParts`, the `codeClip` generators | `prepareBody`, `motionClips` (drained) | kept, run by the bake and the tests only |
| `yieldToBrowser`, `YieldNow` | `loadCharacters` | moved to `src/render/kitLoad.ts` |
| `WARM_STEPS`, `warmWhenIdle` | `main.ts` | untouched: they warm places, the walk graph and landmarks, never the people (the story's file) |

---

### Task 1: The kit file and its bake

**Files:**
- Create: `src/render/kitFile.ts`, which encodes and decodes the kit (three.js, no DOM, no fetch).
- Create: `scripts/kitPrint.ts`, `scripts/bakeKit.ts`, `scripts/bake-kit.mjs`.
- Create: `src/render/baked/kit.bin` (written by `npm run bake:kit`), and `.gitattributes` with the line `src/render/baked/*.bin binary`, so a Windows checkout's autocrlf never touches the kit.
- Modify: `src/render/characters.ts:215`, which exports `figureMaterial()` and uses it in `prepareBody` (graphics-owned).
- Modify: `package.json` (the scripts).
- Test: `tests/render/kitFile.test.ts` (a synthetic kit; fast), `tests/render/kitBake.test.ts` (the real GLBs).

**Interfaces:**
- Consumes: `CharacterKit`, `BodyTemplate`, `prepareBody`, `motionClips`, `CLIP_NAMES` (characters.ts), `Steps` and `finish` (clips.ts), `BODY_IDS` and `BodyId` (people/bodies.ts).
- Produces:
```ts
// src/render/kitFile.ts
export const KIT_MAGIC = 0x544b5753;          // the bytes "SWKT", read as a little-endian u32
export const KIT_VERSION = 1;
export class KitError extends Error { constructor(reason: string, readonly url: string | null = null) }
// message: `kit${url ? ' ' + url : ''}: ${reason} (npm run bake:kit makes it)`
export function encodeKit(kit: CharacterKit, bodies: readonly BodyId[]): Uint8Array;
export function decodeKitSteps(file: ArrayBuffer, bodies: readonly BodyId[]): Steps<CharacterKit>;
export function decodeKit(file: ArrayBuffer, bodies: readonly BodyId[]): CharacterKit; // finish(decodeKitSteps(…))
// src/render/characters.ts
export function figureMaterial(): THREE.MeshStandardMaterial; // { vertexColors: true, flatShading: true }
// scripts/kitPrint.ts
export function printKit(kit: CharacterKit): unknown;          // JSON-able; equal prints = identical kits
export const PRINT_SKIPS: Readonly<Record<string, readonly string[]>>; // per class: own keys not printed, with why
// scripts/bakeKit.ts
export const KIT_PATH = 'src/render/baked/kit.bin';
export function kitFromGlbs(dir?: string, bodies?: readonly BodyId[]): Promise<CharacterKit>; // default public/characters, BODY_IDS
export function bakedKit(): Promise<{ path: string; bytes: Uint8Array }>;
```
- **The `KitError` reasons** (the tests match these):
  - `not a kit file (it starts "<the first 16 characters>")`
  - `cut short (N of M bytes)`
  - `version V; this page reads version 1`
  - `the index fails its checksum`
  - `array N fails its checksum`
  - `array N is out of range`
  - `holds bodies A,B; this page wants C,D`
  - `holds motions …; this page wants …`

**The file.** The signatures don't decide this layout, so it is given here.
- **Header** (20 bytes, little-endian u32s): `KIT_MAGIC`, `KIT_VERSION`, the index's byte length, the data's byte length, and the FNV-1a 32 of the index bytes.
- **Index.** UTF-8 JSON, padded with spaces to a multiple of 8.
- **Data.** Every array starts at an 8-aligned offset and is zero-padded to a multiple of 8.
  - A typed array is stored once, by identity. A second use is the same ref, which is how a pack clip's shared times stay shared.
  - A ref is `{ k: 'f32'|'f64'|'u8'|'u16'|'u32', o, n, s }`: the kind, the byte offset in the data, the element count, and the FNV-1a 32 over the padded bytes read as u32 words.
- **Numbers.** Every non-integer JS number goes in f64 arrays: node position, quaternion and scale (10 doubles per node), `bindMatrix`, `boneInverses` and clip durations. The JSON holds only strings, integers, booleans and `userData`.
- **A body** stores:
  - `parts`;
  - its node tree in traversal order: `{ type: 'Group'|'Object3D'|'Bone'|'SkinnedMesh', name, userData, t, q, children }`;
  - the mesh's attributes in order (`name`, ref, `itemSize`), without `part` and `color`;
  - the index ref;
  - the skeleton's bone node indices and its inverses ref;
  - the `bindMatrix` ref;
  - the `part`/`color` runs: a u32 count, a u8 part and three f32 colour values per run, read from the merged attributes. The decoder refills both from them.
- **A clip** stores its motion, name, duration, `blendMode`, `userData`, and its tracks: `{ type: 'vector'|'quaternion', name, times, values, interpolation }`.
- **The Euler rule.**
  - The decoder sets a node's quaternion only when its quaternion or its rotation isn't exactly the default (`Object.is` per component). Setting `(0,0,0,1)` gives rotation `(-0, 0, -0)`: a decomposed mesh has that, a fresh Group doesn't.
  - The encoder replays the rule on a fresh `Object3D` and throws if the rotation it gets isn't the node's own bits.
- **Defaults.** Every other own field must be the value a fresh object has, or the encoder throws `kit: <path> <key> is not the default: carry it in kitFile.ts`. This covers every Object3D, the geometry (groups, morph attributes, `morphTargetsRelative`, draw range, bounds), each attribute (normalized, usage, gpuType, name), the Euler order, and each track and clip. Only Float32Array times and values are accepted, and only Vector and Quaternion tracks.
- **Steps.** Step 0 reads the header and the index. Then there is one step per body (in `bodies` order), then one per motion, in `CLIP_NAMES` order. A step slices each array it uses (cached by ref, so a shared array is sliced once) and checks its sum.
- **Rebuilding a body.**
  - The tree is built from the nodes.
  - `new THREE.SkinnedMesh(geometry, figureMaterial())`.
  - `new THREE.Skeleton(bones, boneInverses)`.
  - `mesh.bind(skeleton, bindMatrix)`.
  - `root.updateMatrixWorld(true)`, last, as `prepareBody` does.

- [ ] **Step 1: Measure the number to beat.** Run:
  ```bash
  node -e "const fs=require('fs'),z=require('zlib');let r=0,g=0;for(const f of fs.readdirSync('public/characters'))if(f.endsWith('.glb')){const b=fs.readFileSync('public/characters/'+f);r+=b.length;g+=z.gzipSync(b).length}console.log({raw:r,gzip:g})"
  ```
  Expected: two byte counts for the 17 GLBs. Write them down: they go in the commit message and in Task 2's summary. The size test computes them again from the files, so nothing is hard-coded. Also note the sizes of `npm run build`'s chunks; Task 2 compares against them.

- [ ] **Step 2: Write the failing tests** in `tests/render/kitFile.test.ts`. The kit is `synthBody(['Body', 'Head'])` through `prepareBody`, plus one two-track clip whose tracks share one times array, as `Casual_Male`/`idle`.
  ```ts
  test('a kit decodes to the kit it was made from', () =>
    expect(printKit(decodeKit(enc(kit), ids))).toEqual(printKit(kit)));
  test('a times array shared in the kit is shared after, and no other array is', () => {
    const [a, b] = decodeKit(enc(kit), ids).clips.get('idle')!.tracks;
    expect(a.times).toBe(b.times);
    expect(a.values).not.toBe(b.values);
  });
  test("the -0 rule: the mesh keeps rotation (-0, 0, -0), the root keeps (0, 0, 0)", () => {
    const t = decodeKit(enc(kit), ids).bodies.get('Casual_Male')!;
    expect([Object.is(t.mesh.rotation.x, -0), Object.is(t.mesh.rotation.z, -0)]).toEqual([true, true]);
    expect(Object.is(t.root.rotation.x, 0)).toBe(true);
  });
  test("every array owns its buffer, as prepareBody's do", () => {
    for (const a of allArrays(decodeKit(enc(kit), ids))) expect([a.byteOffset, a.buffer.byteLength]).toEqual([0, a.byteLength]);
  }); // allArrays: every attribute's, the index's and every track's times and values
  test('the encoder refuses what it does not carry', () => {
    // a node with castShadow true; a Float64 attribute; a NumberKeyframeTrack
    expect(() => enc(withCastShadow)).toThrow(/castShadow is not the default/);
    expect(() => enc(withF64Attribute)).toThrow(/Float64Array/);
    expect(() => enc(withNumberTrack)).toThrow(/track/);
  });
  test('the encoding is the same each time', () => expect(enc(kit)).toEqual(enc(kit)));
  test.each([
    ['an HTML page', utf8('<!doctype html><html>…'), /not a kit file \(it starts "<!doctype html>/],
    ['a Git LFS pointer', utf8('version https://git-lfs.github.com/spec/v1\noid sha256:…'), /not a kit file/],
    ['an empty file', new Uint8Array(0), /not a kit file/],
    ['a cut-off file', file.slice(0, file.length - 1), /cut short/],
    ['another version', withVersion(file, 2), /version 2; this page reads version 1/], // Review Focus 5
    ['a ref past the end', withRefOffset(file, 1e9), /out of range/],
    ['a flipped data byte', flip(file, file.length - 8), /checksum/],
    ['a flipped index byte', flip(file, 24), /index fails its checksum/],
  ])('%s is a KitError', (_, bytes, msg) => {
    expect(() => decodeKit(buf(bytes), ids)).toThrow(KitError);
    expect(() => decodeKit(buf(bytes), ids)).toThrow(msg);
  });
  test('a kit of other bodies, or other motions, is a KitError (Review Focus 1)', () => {
    expect(() => decodeKit(buf(file), ['Casual_Male', 'Chef_Female'])).toThrow(/holds bodies Casual_Male; this page wants Casual_Male,Chef_Female/);
    expect(() => decodeKit(buf(encodeKit(withoutMotion('talk'), ids)), ids)).toThrow(/motions/);
  });
  ```
  The decoder checks the motions against `Object.keys(CLIP_NAMES)`. `withoutMotion` encodes a kit missing one motion, which the encoder allows. `withVersion`, `withRefOffset` and `flip` are local helpers that edit the bytes. `withRefOffset` rewrites the JSON and fixes its sum, so the range check, not the checksum, is what fires.
- [ ] **Step 3: Run it.** Run: `npx vitest run tests/render/kitFile.test.ts`. Expected: FAIL (cannot resolve `../../src/render/kitFile`).
- [ ] **Step 4: Write `printKit` and `PRINT_SKIPS`** in `scripts/kitPrint.ts`, with its guard test at the end of `kitFile.test.ts`.
  - The guard: for a fresh `Object3D`, `Group`, `Bone`, `SkinnedMesh`, `BufferGeometry`, `BufferAttribute`, `Skeleton`, `AnimationClip`, `VectorKeyframeTrack` and `QuaternionKeyframeTrack`, every own key is printed or listed in `PRINT_SKIPS`. It fails the day three.js adds a field.
  - What the print gives:
    - **arrays:** `{ type, length, sha256 }` (node:crypto) and the place each was first seen, so sharing compares;
    - **numbers:** the hex of their 64 bits, so `-0` and NaN compare;
    - **objects:** the class name (so a `Uint16BufferAttribute` index can't pass for the plain `BufferAttribute` that `mergeParts` gives) and every own key, walked; the material as `toJSON()` without `uuid`.
  - What it skips: `uuid` and `id` (global counters), and `parent`, which is walked as the tree.
- [ ] **Step 5: Implement `figureMaterial()` and `src/render/kitFile.ts`** to the layout above.
- [ ] **Step 6: Run it.** Run: `npx vitest run tests/render/kitFile.test.ts tests/render/prepareBodyReal.test.ts tests/render/characters.test.ts`. Expected: PASS. prepareBody's PINNED fingerprints are unchanged by `figureMaterial()`.
- [ ] **Step 7: Write the failing tests** in `tests/render/kitBake.test.ts`. A `beforeAll` builds `kitFromGlbs()` once.
  ```ts
  test('the committed kit is the one the GLBs and the code make', async () => {
    const { path, bytes } = await bakedKit();
    expect(Buffer.compare(Buffer.from(bytes), readFileSync(path)) === 0, `${path} is stale: run npm run bake:kit`).toBe(true);
  });
  test('the committed kit decodes to the kit built from the GLBs, bit for bit (Review Focus 2)', () =>
    expect(printKit(decodeKit(committed(), BODY_IDS))).toEqual(printKit(fromGlbs)));
  test('it holds every body and every motion', () => {
    expect([...decoded.bodies.keys()]).toEqual(BODY_IDS);
    expect([...decoded.clips.keys()]).toEqual(Object.keys(CLIP_NAMES));
  });
  test('no machine detail in the index', () => expect(indexText(committed())).not.toMatch(/\/Users\/|\/tmp\/|\\\\|file:/));
  test('it is no bigger than the GLBs it replaces, raw and gzipped', () => {
    expect(kit.length).toBeLessThanOrEqual(sum(glbs.map((b) => b.length)));
    expect(gzipSync(kit).length).toBeLessThanOrEqual(sum(glbs.map((b) => gzipSync(b).length)));
  });
  ```
- [ ] **Step 8: Run it.** Run: `npx vitest run tests/render/kitBake.test.ts`. Expected: FAIL (cannot resolve `../../scripts/bakeKit`).
- [ ] **Step 9: Implement `scripts/bakeKit.ts` and `scripts/bake-kit.mjs`, and the package.json scripts.**
  - `kitFromGlbs` parses each GLB with `new GLTFLoader().parseAsync(arrayBuffer, '')`, as `prepareBodyReal.test.ts` does. It needs no shim in Node: the GLBs carry no images (asset, scene, nodes, meshes, materials, skins, accessors, buffers only). A GLB that gains a texture fails the bake loudly.
  - `bakedKit` encodes, then decodes its own bytes. It throws `kit: the decoded kit differs at <first differing path>` unless `isDeepStrictEqual(printKit(decoded), printKit(kit))` (node:util), so a kit that fails the round trip is never written.
  - `bake-kit.mjs` mirrors `bake-people.mjs`. It writes only if the bytes changed and logs `unchanged src/render/baked/kit.bin (N bytes)` or `wrote     …`.
  - `"bake": "npm run bake:people && npm run bake:kit"`, `"bake:kit": "node scripts/bake-kit.mjs"`.
- [ ] **Step 10: Bake.** Run `npm run bake:kit` twice. Expected: `wrote` the first time, then `unchanged`.
- [ ] **Step 11: Run it.** Run: `npx vitest run tests/render/kitBake.test.ts`. Expected: PASS.
  - If only the gzip assertion fails, apply the fallback: store each f32 array's four byte planes one after another, unshuffle them in its step, and re-bake. `KIT_VERSION` stays 1, since nothing has shipped yet.
  - If the gzip test still fails after that, stop and report the numbers.
- [ ] **Step 12: Run the gate.** Expected: all pass, and the build is unchanged (nothing imports the kit yet).
- [ ] **Step 13: Commit** `feat(gfx): npm run bake:kit bakes the people's kit, pinned bit for bit to the GLB build`. Put the body in the message: today's raw and gzip GLB bytes, and the kit's.

### Task 2: The page loads the kit, and the identity summary

**Files:**
- Create: `src/render/kitLoad.ts`, `src/render/baked/kitUrl.ts`, `scripts/kit-identity.mjs`, `docs/superpowers/plans/2026-11-27-graphics-stage1a-kit-identity.md`.
- Modify: `src/main.ts:13,109-120` **(HOT)**, `src/dev/lineup.ts:123`.
- Modify: `src/render/characters.ts` (delete `loadCharacters`, `buildKit`, `prepareBodyYielding`, `motionClipsYielding`, `paced`, `SLICE_MS`, `yieldToBrowser`, `YieldNow` and the GLTFLoader imports).
- Modify: `src/render/clips.ts` (delete `codeClipYielding` and `Turn`).
- Modify: `scripts/bench.sh` (print the page's kit line under each preset's row), `README.md:173`, and `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md` (one line).
- Test: `tests/render/kitLoad.test.ts`. `tests/render/characters.test.ts` gains the `mergeParts` vs `mergeGeometries` `test.each`. `tests/render/clips.test.ts` loses the three `codeClipYielding` tests (308–360).
- Delete: `tests/render/loadKit.test.ts`. Its `yieldToBrowser` test moves to `kitLoad.test.ts`, and its `mergeParts` test to `characters.test.ts`.

**Interfaces:**
- Consumes: `decodeKitSteps`, `decodeKit`, `KitError` (Task 1); `printKit` (Task 1, tests only).
- Produces:
```ts
// src/render/kitLoad.ts
export type YieldNow = () => Promise<void>;
export const yieldToBrowser: YieldNow;                    // moved unchanged from characters.ts
export const PEOPLE_FAILED = 'The people could not be loaded. Reload the page to try again.';
export interface KitTiming { steps: number; longestMs: number; totalMs: number }
export function loadKit(url: string, bodies: readonly BodyId[], yieldNow?: YieldNow,
  timed?: (t: KitTiming) => void, now?: () => number): Promise<CharacterKit>; // rejects only with a KitError naming url
// src/render/baked/kitUrl.ts
export const KIT_URL: string;                              // import kitUrl from './kit.bin?url'
```

- [ ] **Step 1: Write the failing tests** in `tests/render/kitLoad.test.ts`, with `vi.stubGlobal('fetch', …)` serving the committed kit.
  ```ts
  test('the page fetches the kit and nothing else, and gets the kit the file holds', async () => {
    const kit = await loadKit('/k.bin', BODY_IDS, async () => {});
    expect(fetched).toEqual(['/k.bin']);
    expect(printKit(kit)).toEqual(printKit(decodeKit(committed(), BODY_IDS)));
  });
  test('it yields between every two steps and reports the longest', async () => {
    let yields = 0; let t: KitTiming | null = null;
    await loadKit('/k.bin', BODY_IDS, async () => { yields++; }, (x) => (t = x), fakeClock(/* +1 ms per call */));
    expect(t!.steps).toBe(1 + BODY_IDS.length + Object.keys(CLIP_NAMES).length);
    expect(yields).toBe(t!.steps - 1);
  });
  test.each([
    ['a 404', () => new Response('nope', { status: 404 }), /kit \/k\.bin: answered 404/],
    ['no network', () => Promise.reject(new TypeError('Failed to fetch')), /could not be downloaded \(Failed to fetch\)/],
    ['the SPA fallback page with 200', () => new Response('<!doctype html><html>'), /not a kit file/],
    ['an LFS pointer', () => new Response('version https://git-lfs.github.com/spec/v1'), /not a kit file/],
  ])('%s rejects with a KitError naming the URL, and nothing else is fetched (Review Focus 3)', async (_, answer, msg) => {
    await expect(loadKit('/k.bin', BODY_IDS, async () => {})).rejects.toThrow(msg);
    expect(fetched).toEqual(['/k.bin']);
  });
  test('no source file loads a GLB', () => {
    // every src/**/*.ts, comments stripped as tests/purity.test.ts strips them
    for (const f of files) expect(code(f), f).not.toMatch(/GLTFLoader|FileLoader|\.glb\b/);
  });
  ```
- [ ] **Step 2: Run it.** Run: `npx vitest run tests/render/kitLoad.test.ts`. Expected: FAIL (cannot resolve `kitLoad`).
- [ ] **Step 3: Implement `loadKit` and `KIT_URL`.**
  - `loadKit`: `fetch`, then `arrayBuffer()`, then it drives `decodeKitSteps`, timing each `next()` and awaiting `yieldNow` between steps.
  - A network error, a non-OK status, or anything thrown in decoding becomes a `KitError` with `url` set. One thrown as a `KitError` keeps its reason; anything else becomes `is broken (<message>)`.
- [ ] **Step 4: Switch the page over.**
  - In `main.ts`:
    - The load becomes:
      ```ts
      const characters = loadKit(KIT_URL, BODY_IDS, yieldToBrowser, import.meta.env.DEV
        ? (t) => console.info(`[shiftwall] kit: ${t.steps} steps, longest ${t.longestMs.toFixed(1)} ms, ${Math.round(t.totalMs)} ms in all`)
        : undefined);
      ```
    - The catch becomes `console.error('[shiftwall] the people could not be loaded; runs go on without them', e)`, followed by `peopleFailed = true; notify(PEOPLE_FAILED)`.
    - When the load test ends, it puts `PEOPLE_FAILED` back on the title where it would clear `TESTING_LINE`.
    - Say in a comment that this is neither the crash guard nor `startFailed`, and why (Rulings).
    - Update the comment on `quiet`: it now waits for the download and ≤ 8 ms steps, not seconds of parsing.
  - `lineup.ts` calls `loadKit(KIT_URL, BODY_IDS)`.
- [ ] **Step 5: Delete the old load path** (the Files list). Move the `mergeParts` `test.each` and the `yieldToBrowser` test, and delete `tests/render/loadKit.test.ts`.
- [ ] **Step 6: Run the gate.** Expected: all pass.
- [ ] **Step 7: Check the build.**
  - `ls dist/assets/kit-*.bin` shows one file, the size of `src/render/baked/kit.bin`.
  - `grep -l '\.glb' dist/assets/*.js` prints nothing.
  - Note the chunk sizes against Task 1 Step 1's. GLTFLoader leaves the bundle, so the chunk that held it shrinks.
- [ ] **Step 8: Time the steps in Chrome.** Run `uptime; scripts/bench.sh low` (port 5199, a fresh profile, slot 3).
  - Expected: the kit line prints, `longest` is ≤ 8 ms on the M5, and no step is over 50 ms. A step over 50 ms is a failure: split that step.
  - Record the line and the load averages.
- [ ] **Step 9: Check the page in a browser.**
  - Start `npx vite --port 5193 --strictPort`, and open Chrome with `--user-data-dir=$(mktemp -d)`. Then, in slot 3:
    - New Game: the people appear. DevTools → Network shows `kit.bin` and no `.glb`.
    - Block `kit.bin` in DevTools (Network → Block request URL) and reload. The console shows the `KitError` with the URL, and the title says `PEOPLE_FAILED`. A New Game plays without people.
  - Stop the server, and delete the profile.
- [ ] **Step 10: Write the identity summary.**
  - `scripts/kit-identity.mjs` uses `runnerImport` with `scripts/bakeKit.ts`, as `bake-people.mjs` does. It prints Markdown tables:
    - per body: vertices, indices, each attribute's type and item size, bones, parts, `root.scale`, and "same" or the first differing print path;
    - per motion: tracks, keys, duration, same or not;
    - sizes: the GLBs' raw and gzip bytes against the kit's.
  - Write `docs/superpowers/plans/2026-11-27-graphics-stage1a-kit-identity.md` with those tables, plus these sections:
    - **What differs on purpose:**
      - uuids and ids;
      - a pack clip's times and values were views into the GLB's buffers, and now each owns its buffer (the same bytes);
      - the 9 unused pack clips aren't shipped;
      - Safari now gets Node's code clips: JavaScriptCore's `Math.sin`/`cos` may differ from V8's by an ulp, so iOS's code clips may have differed by a float32 ulp before;
      - the Euler rule.
    - **APIs removed:** the lead-in table.
    - **What is unchanged:** `CharacterKit`, `BodyTemplate`, `makePerson`, `disposePerson`, `Game`'s `characters` promise, and C8.
    - **The failure path.**
    - **The kit line from Step 8.**
    - **When to re-bake:** `npm run bake`, after a change to `BODY_IDS`, `CLIP_NAMES`, a GLB, `characters.ts`'s merge or `clips.ts`.
  - Add this line to the device checklist: "Network shows `kit-<hash>.bin` and no `.glb`; copy the console's `kit:` line (dev:lan)". Update README:173: the people are baked by `npm run bake:kit` into `src/render/baked/kit.bin`, which the page loads.
- [ ] **Step 11: Commit** `feat(gfx): the page loads the baked kit; no GLTF parse, merge or code-clip build at load`. The controller sends the identity summary to desktop-3a for review before the merge.

### Task 3: Pacing and the controller's session rules

**Files:**
- Modify: `src/render/gfx/pace.ts` (`due`).
- Modify: `src/render/gfx/controller.ts` (`set`, `contextRestored`, `frame`, `drawDue`, a private `settle`).
- Modify: `src/render/gfx/auto.ts:83-93` (`medianMs`), `src/render/gfx/probe.ts:70-71,249-250`.
- Test: `tests/render/gfx/pace.test.ts`, `tests/render/gfx/controller.test.ts`, `tests/render/gfx/probe.test.ts`.

**Interfaces:**
- Produces: `export function medianMs(samples: ArrayLike<number>, scratch?: Float64Array): number`. With no scratch, or one smaller than `samples`, it allocates one for that call only.
- Produces: `GraphicsController.framesPlayed` also counts a frame that `drawDue` let through, even when it played no time (a conversation). There is no new public API.

- [ ] **Step 1: Write the failing tests.**
  ```ts
  // pace.test.ts
  test('after a long slow spell, a limit at or above the display rate lets every frame through', () => {
    // one FramePace: 3 s of 30 Hz timestamps, then 1 s of 60 Hz with ±1.5 ms jitter (seeded), limit 60
    expect(drawnAfterSwitch).toBe(shownAfterSwitch);
  });
  // controller.test.ts — the existing 'b' case at :323-326 becomes:
  b.c.set('shadows', 'ultra');
  expect(b.c.effective()).toEqual({ ...presetValues('medium', desk), shadows: 'ultra' }); // from what is drawn
  expect(b.kv.saved().values).toEqual({ ...presetValues('medium', desk), shadows: 'ultra' });
  test("a tap during a session drop never saves the software chip's cap", () => {
    // High saved; capSession('low'); contextRestored(CHIP, false); set('grass', 'dense')
    expect(kv.saved().values.shadows).toBe('medium');
  });
  test('a restored context keeps the steps still below the new base, and what Undo blocked', () => {
    // High: play (the file's `play` helper, slow) until c.lowered() includes 'grass'. Then ao is off, shadows is
    // 'low' (keep-smooth never steps shadows below low) and grass is 'short'. Then c.undo('grass').
    c.contextRestored(CHIP, false);                        // draws Medium
    expect(c.lowered()).toEqual(['shadows']);              // ao's step is not below Medium's ao, so it goes
    expect(c.effective().shadows).toBe('low');
    play(c, slow, () => c.lowered().includes('detail'));
    expect(c.effective().grass).toBe('normal');            // still blocked
  });
  test('the second loss, which saves one lower, keeps them too', () => {
    // Ultra; a first loss (it draws High's values, so keep-smooth is on); play until grass steps; c.undo('grass')
    c.contextRestored(CHIP, false);                        // the second: saves High, draws Medium
    expect(c.settings.choice).toBe('high');
    expect(c.lowered()).toEqual(['shadows']);
    play(c, slow, () => c.lowered().includes('detail'));
    expect(c.effective().grass).toBe('normal');
  });
  test('a frame drawDue let through counts as played, though no time was played (a conversation)', () => {
    const before = c.framesPlayed;
    c.drawDue(1000); c.frame(0);
    expect(c.framesPlayed).toBe(before + 1);
    c.frame(0); // a held view: the gate was not asked
    expect(c.framesPlayed).toBe(before + 1);
  });
  // probe.test.ts
  test('medianMs with a Float64Array scratch gives the same medians, however big the scratch', () => {
    const s = new Float64Array(4);
    expect(medianMs([3, 1, 2], s)).toBe(2);
    expect(medianMs([4, 1, 3, 2], s)).toBe(2.5);
    expect(medianMs([5, 4, 3, 2, 1, 0], s)).toBe(2.5);     // bigger than the scratch
    expect(medianMs([], s)).toBe(Infinity);
  });
  ```
- [ ] **Step 2: Run them.** Run: `npx vitest run tests/render/gfx`. Expected: the new tests FAIL. The old ones pass, except the rewritten 'b' case.
- [ ] **Step 3: Implement the fixes.**
  - **`FramePace.due`:** when `n === 1`, it records the frame and returns true.
  - **`set()`:** when `sessionDrop > 0` and `k !== 'showFps'`, it starts from `droppedValues()`. That is a private `capValues(s.values, presetValues(droppedPreset(), d))`, where `droppedPreset()` is `sessionTarget()`'s preset before the cap is applied. `sessionTarget()` reuses it.
  - **`contextRestored`, in both branches:** it calls a private `settle()` in place of `restart()`. `settle()` sets `lastStep = null`, then runs `pace.restart()`, `refresh()` and `rebuildSmooth()`, keeping `steps` and `blocked`. The second loss saves through a private `lowerSaved(renderer, settle)`. The public `lowerOne` still restarts.
  - **`drawDue`:** it sets a private `gated` flag to its answer. `frame()` counts played when `played > 0 || gated`, then clears `gated`.
  - **`medianMs`:** `scratch.set(samples)`, fill the rest with `Infinity`, sort in place, then read the middle. The probe keeps one `Float64Array(MEASURE + 30)` for the whole test and passes it from `presetVerdict` too.
- [ ] **Step 4: Run them.** Run: `npx vitest run tests/render/gfx`. Expected: PASS.
- [ ] **Step 5: Run the gate, then commit** `fix(gfx): pacing lets every frame through at n = 1; a lost context keeps steps and blocks; set() starts from what is drawn; conversations count`.

### Task 4: Auto's chip names and old records

**Files:**
- Modify: `src/render/gfx/auto.ts` (the APU rule, `DISCRETE`, `chipName`, and the new `cappedRecord`).
- Modify: `src/render/gfx/controller.ts:82-97` (the constructor).
- Modify: `src/render/gfx/crashGuard.ts` (delete `crashedLastStart`; re-wrap the comment at line 4).
- Test: `tests/render/gfx/auto.test.ts`, `tests/render/gfx/controller.test.ts`, `tests/render/gfx/crashGuard.test.ts`.

**Interfaces:**
- Produces: `export function cappedRecord(r: AutoRecord, d: Device): AutoRecord`. It clamps `r.preset` to `autoCap(classifyRenderer(r.renderer), d)` and keeps `measured` and `confirm`. It returns the same object when the record is already within the cap.

- [ ] **Step 1: Write the failing tests.** Add these rows to the `test.each` at `auto.test.ts:20`. The strings are recalled from public reports, not read off devices (see Left for later).
  ```ts
  ['ANGLE (AMD, AMD Radeon(TM) RX Vega 10 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) RX Vega 10 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) RX Vega 11 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) RX Vega 11 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) Vega 8 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) Graphics'],
  ['ANGLE (AMD, AMD Radeon 780M Graphics (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon 780M Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) 890M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) 890M Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) 610M Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) 610M'],
  ['ANGLE (AMD, AMD Custom GPU 0405 (radeonsi, vangogh, LLVM 15.0.7, DRM 3.54, 6.1.52-valve16-1-neptune-61), OpenGL 4.6)', 'integrated', 'AMD Custom GPU 0405'],
  ['ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 15.0.7, DRM 3.49, 6.1.0), OpenGL 4.6)', 'integrated', 'AMD Radeon Graphics'],
  // discrete controls
  ['ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'AMD Radeon RX 6600'],
  ['ANGLE (AMD, AMD Radeon RX 6600 (radeonsi, navi23, LLVM 15.0.7, DRM 3.49, 6.1.0), OpenGL 4.6)', 'discrete', 'AMD Radeon RX 6600'],
  ['ANGLE (AMD, Radeon RX Vega Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Radeon RX Vega'],
  ['ANGLE (AMD, Radeon (TM) RX 480 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Radeon (TM) RX 480 Graphics'],
  ['ANGLE (Apple, ANGLE Metal Renderer: AMD Radeon Pro Vega 20, Unspecified Version)', 'discrete', 'AMD Radeon Pro Vega 20'],
  ```
  Then the record tests:
  ```ts
  test('cappedRecord brings a record saved before R22a down to its chip\'s cap, and keeps what it measured', () => {
    const r = { renderer: UHD620, preset: 'ultra' as const, measured: [m], confirm: true as const };
    expect(cappedRecord(r, desk)).toEqual({ ...r, preset: 'medium' });
    const ok = { ...r, preset: 'medium' as const };
    expect(cappedRecord(ok, desk)).toBe(ok);
  });
  // controller.test.ts
  test('a saved Auto record above its cap loads capped, and is saved capped', () => {
    // rig({ settings: Auto with a UHD 620 record at 'ultra' })
    expect(c.autoPreset()).toBe('medium');
    expect(kv.saved().auto.preset).toBe('medium');
  });
  ```
  In `crashGuard.test.ts`, the four `crashedLastStart(kv)` checks become `lastStartLabel(kv) !== null`.
- [ ] **Step 2: Run them.** Run: `npx vitest run tests/render/gfx/auto.test.ts tests/render/gfx/controller.test.ts`. Expected: the Vega 10/11, RX 480, Steam Deck, renoir and navi23 rows and both record tests FAIL. The existing rows pass, the Intel Mac row at `:31` among them.
- [ ] **Step 3: Implement the fixes.**
  - `const APU = /radeon\s*(\(tm\))?\s+(rx\s+)?vega\s+\d{1,2}\s+graphics/i` is tested before `DISCRETE` and answers integrated.
  - `DISCRETE`'s Radeon part becomes `radeon\s*(\(tm\))?\s+(rx|pro)\b`.
  - `chipName` drops a Mesa tail, `.replace(/\s*\([a-z0-9_]+,\s.*$/i, '')`, before its comma rule.
  - `cappedRecord` as in Interfaces. The constructor applies it to `s.auto` before Auto's `choose`, and the `save()` already there saves it.
  - Delete `crashedLastStart`, and re-wrap crashGuard.ts's comment at 120 columns.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Run the gate, then commit** `fix(gfx): AMD APUs read as integrated; records saved before R22a are re-capped; crashGuard tidied`.

### Task 5: The graphics test's orchestration moves out of main.ts

**Files:**
- Create: `src/ui/graphicsFlow.ts`, `tests/ui/graphicsFlow.test.ts`.
- Modify: `src/main.ts:124-143,159-161,222-263,265-376,429-434,445-457,497-526` **(HOT)**. This task changes no behaviour, and `main.ts` keeps only the wiring.

**Interfaces:**
- Consumes: `GraphicsController`, `LoadTest`, `testRecord`, `lostDuringTest`, `markStarting`, `markStarted`, `START_OK_MS`, `crashNotice`, `cardLine`, `TESTING_LINE`, and `PEOPLE_FAILED` (Task 2).
- Produces:
```ts
// src/ui/graphicsFlow.ts
export interface FlowRun { stop(): void; start(): void; readonly view: { resize(): void } } // Game fits as is
export interface FlowDeps {
  kv: KV | null; graphics: GraphicsController; rendererName: string; chip: string; device: Device;
  legacyQuality: QualitySetting;                          // core/save: the old row's choice, for "kept"
  probe(signal: AbortSignal): Promise<Measured[]>;        // runProbe(renderer, device, signal)
  quiet: Promise<void>;
  title: { setStatus(text: string): void; clearStatus(text: string): void };
  card: { readonly isOpen: boolean; show(text: string, play: () => void, settings: () => void): void; setText(text: string): void; hide(): void };
  overlay: { lost(): void; restored(): void; gaveUp(reload: () => void): void };
  settings: { readonly isOpen: boolean; open(tab: 'graphics'): void };
  run(): FlowRun | null;
  page: { hidden(): boolean; exitPointerLock(): void; reload(): void };
  idle(fn: () => void, timeout: number): void;
  later(fn: () => void, ms: number): () => void;          // returns a cancel
  standingLine(): string | null;                           // PEOPLE_FAILED once the kit failed
  log?(line: string): void;                                // DEV: what the test measured
}
export interface GraphicsFlow {
  readonly context: { lost(): void; restored(): void; gaveUp(): void }; // guardContext's handlers
  readonly testing: boolean;                               // warmWhenIdle's "never while the test measures"
  armLoadTest(enabled: boolean): void;                     // plan.test && !benchPage
  visibilityChanged(): void; pageHiding(): void; settingsClosed(): void;
  testAgain(): Promise<void>; firstStart(go: () => void): void; refreshCard(): void;
  stopTests(): void;                                       // startRun's first lines
  runBuilding(): void;                                     // markStarting(kv, choice), just before buildRun
  runBuilt(): void;                                        // runFrom and the START_OK_MS timer
  runClosed(): void;                                       // a pending start mark cleared
  runFailed(): string;                                     // lowerOne + markStarted; the notice
}
export function createGraphicsFlow(deps: FlowDeps): GraphicsFlow;
```

- [ ] **Step 1: Write the failing tests.** Use a real `GraphicsController` on the in-memory `FakeKV` the gfx tests use, and fakes for everything else (the idle and `later` queues run by hand, and the probe resolved by hand). Each test pins today's behaviour.
  ```ts
  test('the load test starts once quiet has settled and the page has had its idle moment, marked as the test', ...)
    // expect(kv.get(START_KEY)).toBe('test'); expect(status).toBe(TESTING_LINE); expect(probes).toBe(1)
  test('when it ends, the mark and the line go, the card names the pick, and the standing line comes back', ...)
  test('a run starting stops it: the signal aborts and the load test is cancelled', ...)
  test('a context lost during it charges it (R18j): Auto is Low and unmeasured, the mark is cleared, the restore lowers nothing more', ...)
  test('pagehide during it clears its mark; after 30 drawn frames of a run, the run\'s', ...)
  test('Test again waits for quiet, stops the run, measures, resizes the same run and starts it; closing Settings stops it', ...)
  test('the first start shows the card until Play, which marks the first run done and goes', ...)
  test('a build that throws lowers one preset, clears the mark and returns the notice', ...)
  ```
- [ ] **Step 2: Run them.** Run: `npx vitest run tests/ui/graphicsFlow.test.ts`. Expected: FAIL (cannot resolve the module).
- [ ] **Step 3: Implement `createGraphicsFlow`** by moving main.ts's state (`abort`, `testing`, `contextLost`, `testMarked`, `testFromSettings`, `startOk`, `runFrom`, `lossCharged`) and its functions (`cardFacts`, `refreshCard`, `runTest`, the `LoadTest`, the pagehide body, `testAgain`, `firstStart`, the guard handlers, `startFailed`'s graphics half). Move them unchanged. `LOAD_TEST_IDLE_MS` and `RUN_ALIVE_FRAMES` move with them.
- [ ] **Step 4: Wire `main.ts`.** Build the flow after the panels; the panels' callbacks reach it through arrows. Then:
  - `guardContext(renderer.domElement, flow.context)`;
  - `warmWhenIdle(…, () => flow.testing, …)`;
  - `startRun` calls `flow.stopTests()` at the top, `flow.runBuilding()` before `buildRun`, and `flow.runBuilt()` after it;
  - `closeRun` calls `flow.runClosed()`;
  - `startFailed` calls `notify(flow.runFailed())` after its `closeRun`/`toTitle`;
  - `standingLine: () => (peopleFailed ? PEOPLE_FAILED : null)` replaces Task 2's inline status fix.
- [ ] **Step 5: Run the gate.** Expected: all pass.
- [ ] **Step 6: Check in a browser.** Use port 5194 and a throwaway profile, in slot 3.
  - The title shows "Testing your graphics…", then clears.
  - Settings → Test again during a run measures, then the run draws again.
  - `?drill=lose-context` covers the run, then restores it at Medium.
  - Stop the server.
- [ ] **Step 7: Commit** `refactor(gfx): the graphics test's orchestration leaves main.ts for ui/graphicsFlow.ts`.

### Task 6: The flow's fixes: quiet timeout, the test cover, build-failure copy, one bench parser

**Files:**
- Modify: `src/render/gfx/startup.ts` (`settleWithin`, `QUIET_TIMEOUT_MS`), `src/ui/graphicsFlow.ts`, `src/render/gfx/copy.ts` (`buildFailedNotice`).
- Modify: `src/dev/bench.ts` (`benchRequested`), `src/main.ts:61` and the `testCover` wiring **(HOT)**.
- Modify: `src/ui/styles.css:1580-1581` (delete the old `.fps-counter` comment) and add a rule after `.menu-settings` at 1631 **(HOT)**.
- Test: `tests/render/gfx/startup.test.ts`, `tests/ui/graphicsFlow.test.ts`, the `copy` block in `tests/render/gfx/controller.test.ts:88`, `tests/dev/bench.test.ts`.

**Interfaces:**
- Consumes: `FlowDeps` and `createGraphicsFlow` (Task 5).
- Produces:
```ts
// src/render/gfx/startup.ts
export const QUIET_TIMEOUT_MS = 10_000;
export function settleWithin(p: Promise<unknown>, ms: number, later: (fn: () => void, ms: number) => () => void): Promise<void>;
// src/render/gfx/copy.ts
export function buildFailedNotice(to: LoweredTo): string;
// src/dev/bench.ts
export function benchRequested(search: string): boolean;   // URLSearchParams: bench === '1'
// FlowDeps gains:
testCover(on: boolean): void;                               // main: <html>.classList.toggle('gfx-testing', on)
```

- [ ] **Step 1: Write the failing tests.**
  ```ts
  test('settleWithin settles with the promise, or at the timeout, whichever is first, and clears its timer', ...)
  test('a kit that never arrives still gets the load test, 10 s in (Review Focus 4)', ...)   // quiet never settles; run later() to 10_000
  test('Test again waits for quiet no longer than 10 s', ...)
  test('Test again covers the Settings panel while it measures, and uncovers it after, even when the test throws (M18)', ...)
    // expect(covers).toEqual([true, false])
  test('a build that throws says so, not "last time"', () => {
    expect(buildFailedNotice('medium')).toBe("The run couldn't be set up, so graphics are now Medium. Try again.");
    expect(buildFailedNotice('custom')).toBe("The run couldn't be set up, so your Custom graphics are now turned down. Try again.");
    expect(buildFailedNotice('lowest')).toBe("The run couldn't be set up. Graphics are already at their lowest.");
  });
  test('the flow\'s runFailed uses it', ...)
  test('one ?bench= parser', () => {
    expect(benchRequested('?bench=1&preset=low')).toBe(true);
    expect(benchRequested('?bench=%31')).toBe(true);
    expect(benchRequested('?bench=10')).toBe(false);
    expect(benchRequested('?drill=lose-context')).toBe(false);
  });
  ```
- [ ] **Step 2: Run them.** Expected: FAIL (missing exports).
- [ ] **Step 3: Implement them.**
  - The flow waits on `settleWithin(deps.quiet, QUIET_TIMEOUT_MS, deps.later)` in `armLoadTest` and in `testAgain`.
  - `testAgain` calls `testCover(true)` before `runTest` and `testCover(false)` in its `finally`.
  - `runFailed` returns `buildFailedNotice(…)`.
  - `benchPreset` uses `benchRequested`, and so does `main.ts:61`.
  - Add `html.gfx-testing .menu-settings { background: #060504; }` (the `.menu` backdrop's colour, made opaque).
  - Delete the stale two-line comment at `styles.css:1580`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Run the gate, and check in a browser.** Use port 5195 and a throwaway profile, in slot 3. During a run, Pause → Settings → Test again: no test scene shows through the panel. Stop the server.
- [ ] **Step 6: Commit** `fix(gfx): the load test waits for the people at most 10 s; Test again covers Settings; a failed build says so`.

### Task 7: What the card and the menu say

**Files:**
- Modify: `src/ui/graphicsCard.ts` (`CardFacts.inForce`, `cardLine`), `src/ui/graphicsFlow.ts` (`cardFacts`).
- Modify: `src/ui/graphicsMenu.ts:268-285,309` (Undo focus, the load bar).
- Test: `tests/ui/graphicsCard.test.ts`, `tests/ui/graphicsFlow.test.ts`, `tests/ui/graphicsMenu.test.ts`.

**Interfaces:**
- Produces: `CardFacts` gains `inForce: Preset | null`. That is the preset drawn this session when it isn't the one the choice stands on (a session drop, a software chip's cap), and null otherwise.
- Produces: `export function focusAfterUndo(at: number, left: number): number | null` in `graphicsMenu.ts`. Given the pressed Undo's index and the Undos left after the re-render, it returns the index to focus, or null when none are left.

- [ ] **Step 1: Write the failing tests.**
  ```ts
  // graphicsCard.test.ts — facts() gains inForce: null
  test('the card says what is drawn when it is not the choice (hand-off: the software chip)', () => {
    expect(cardLine(facts({ source: 'kept', preset: 'high', inForce: 'low', measured: false })))
      .toBe("We couldn't test this computer yet. We kept your earlier choice: High. Right now it runs at Low.");
    expect(cardLine(facts({ preset: 'high', inForce: 'medium' })))
      .toBe('We tested this computer: Intel(R) UHD Graphics 620. We picked High. Right now it runs at Medium.');
    expect(cardLine(facts({ testing: true, inForce: 'low' }))).toBe(TESTING_LINE);
  });
  // graphicsFlow.test.ts
  test('a software chip with the old row\'s High: the card keeps High and says it runs at Low', ...)
  // graphicsMenu.test.ts
  test('after a keyboard Undo, focus goes to the next Undo, else the last, else none', () => {
    expect(focusAfterUndo(0, 2)).toBe(0);
    expect(focusAfterUndo(2, 2)).toBe(1);
    expect(focusAfterUndo(0, 0)).toBeNull();
  });
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement them.**
  - `cardLine` appends `` ` Right now it runs at ${PRESET_LABEL[inForce]}.` `` when `inForce` is set, and not while testing.
  - The flow's `cardFacts` sets `inForce` to `graphics.presetInForce()` when that differs from `presetOf(s, graphics.autoPreset())`.
  - The load bar reads `estimate(s.auto, g.presetInForce())`. It is a one-argument change in the DOM render, so Step 5's browser check covers it.
  - An Undo button that had focus when pressed hands it on after the re-render: to `focusAfterUndo`'s Undo, or, when that is null, to the preset button whose `aria-pressed` is true.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Run the gate, and check in a browser.** Use port 5196 and a throwaway profile, in slot 3. Lose the context once with the drill. Settings → Graphics: the load bar names the lowered preset. Tab to an Undo and press Enter: focus lands on the next Undo. Stop the server.
- [ ] **Step 6: Commit** `fix(gfx): the card and the load bar name the preset in force; a keyboard Undo keeps focus`.

### Task 8: A pixel-ratio change re-sizes the view (M11)

**Files:**
- Create: `src/render/gfx/pixelRatio.ts`, `tests/render/gfx/pixelRatio.test.ts`.
- Modify: `src/render/scene.ts:280-285` **(HOT)**.
- Modify: `docs/superpowers/plans/2026-11-27-graphics-device-checklist.md` (one line).

**Interfaces:**
- Produces:
```ts
export interface RatioWindow {
  readonly devicePixelRatio: number;
  matchMedia?(query: string): { addEventListener(t: 'change', fn: () => void, o: { once: true }): void; removeEventListener(t: 'change', fn: () => void): void };
}
export function watchPixelRatio(win: RatioWindow, onChange: () => void): () => void; // returns stop
```

- [ ] **Step 1: Write the failing tests** with a fake window whose `matchMedia` records its queries and handlers.
  ```ts
  test('a change of ratio calls back once, then watches the new ratio', () => {
    // dpr 2: query '(resolution: 2dppx)'; set dpr 1 and fire → onChange once; next query '(resolution: 1dppx)'
  });
  test('stop removes the handler, and no call follows', ...)
  test('a window with no matchMedia, or one that throws, gets a stop that does nothing', ...)
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `watchPixelRatio`.** In `createScene`, add `const stopRatio = watchPixelRatio(window, resize)` beside the `resize` listener; `dispose` calls `stopRatio()`.
- [ ] **Step 4: Run them, then the gate.** Expected: PASS.
- [ ] **Step 5: Add a line to the device checklist:** "Mid-run, move the window to the other screen: the picture stays sharp, and Settings → Graphics names the new screen size."
- [ ] **Step 6: Commit** `fix(gfx): a change of screen pixel ratio re-sizes the view (M11)`.

---

## Left for later (with the reason)

- **The `menus.ts` ↔ `graphicsMenu.ts` import cycle.** Moving `el`, `button` and `Layer` to `ui/dom.ts` edits `menus.ts`, the story session's hot file.
- **M8** (recompile hidden materials after a restore) needs a hook in `Game.ts`. **M13** (a loading cover that waits for `compileAsync`) lives in Game and runFlow. Both are out of scope.
- **CPU-bound detection, RenderScale's own settle window, MSAA on the composer's target, and the old-tier clean-up** (`SceneKit.setQuality`, the `Tier` overload, `CONFIG.QUALITY.tiers` and its use in lineup). These need the device numbers, `Game.ts` or `config.ts`.
- **Moving the GLBs out of `public/`** (they are deployed but never fetched). That touches the `people/bodies.ts` comments, `CREDITS.md` and every test that reads `public/characters`.
- **`PEOPLE_FAILED` during a run.** `people.ts` swallows the rejection by design (C8), and `src/game/people.ts` is the story session's. The title says it once at load.
- **The floor laptop's kit step timing**, for the next device check (the checklist line in Task 2).
- **The AMD strings** were recalled, not read off devices. The device check should copy any AMD laptop's string. Two misses are known and on the safe side: "Radeon R9 200 Series" and Strix Halo's "Radeon 8060S" both read as integrated, so Auto caps them at Medium.
- **Each re-bake adds about 7 MB to the git history**, as a GLB change would.
