# Maze Walls From the Base Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From anywhere in the base, on every preset, the 30 m maze walls read as huge, old, weathered stone: blocks with depth, varied tone over 5–20 m, bold weathering, long mossy cracks and fuller ivy on the faces that look into the base.

**Architecture:** Everything but the ivy happens in the stone's existing program (`src/render/maze/stone.ts`), in the wall kinds only, by uniforms and fixed constants: no new program, key, draw or light. A far relief bends the normal by the screen slope of the height the normal map's one read already took. A far tone keys a per-block hash on the wall set's own courses (ported into GLSL from the painter's grid) at the map's UV, so a moving wall carries it. Bolder weathering grows with distance and on Yard faces. Cracks are placed per face from the layout map's cell byte, on walls that never move. The Yard's extra ivy is more instances of today's curtain, chosen by a hash after today's seeded stream, in chunks that already hold a curtain.

**Tech Stack:** TypeScript, three.js 0.187 (`onBeforeCompile` patches, GLSL ES 3.00), Vitest (node environment, no WebGL: GLSL is checked as text, by line-for-line ports, and in the browser by `scripts/shots.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-01-base-detail-design.md`, "Part 7. The maze walls, seen from the base", with Constraints, Performance and Delivery.

## Global Constraints

- One program per kind of stone; its key stays `'mz:' + JSON.stringify(options)`, and no option is added: the wall, riding and floor keys stay exactly as `stone.test.ts` pins them today. A setting changed in play compiles nothing: every Detail-distance difference is a uniform.
- Moving walls carry their stone (M3). Nothing new that places a pattern on a riding kind (block, patch or crack) reads `vWPos` or the layout map. The camera's distance (`stoneFar`, the far relief's fade) and today's `stoneOpen` may set strengths, as today's mist and sky share do.
- The approved look C stays: near the camera (stoneFar 0) and off the Yard (stoneOpen 0), every weathering term is today's number. The near look changes only by the block tone and the cracks.
- The corridors gain the same far detail: it is the walls' stone. The flagstone floor, rubble, near-detail stones, cards and curtains get none of it.
- No new draw: `MAZE_ADDED_CALLS_HIGH` (8) and `BASE_CALLS_HIGH` (28) are unchanged, and the ivy's chunk meshes stay as many as today's.
- At most one new texture read per wall pixel (the tone's patch noise). The far relief and the cracks read no texture.
- Low's frame-time share for this part is **1%** of the base's mean frame time (spec "Performance"), measured as the running total against e057f764: 1% if this branch holds only part 7; the sum of the merged parts' shares if parts 1–3 are merged in first (roar 0 + board 1 + lift 1 + walls 1 = 3%).
- The light count never changes (R12). No per-frame allocation. No new material: the Yard's extra curtains are instances of today's curtain material.
- No local paths, usernames or scratchpad paths in any committed file; scratch output goes under the session scratchpad, written here as `<scratchpad>`.
- **Commits:** in the repo's style (`feat(render): … [files]`), and every commit message ends with these two lines:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FhFR5PgihvfsnZZuEW6n3y
  ```
- **Tests:** `npx vitest run <path>` for focused runs, `npm run typecheck` (exit 0), and the full `npm test` once per task before its commit, always in the foreground.
- Browser runs: before every Chrome launch, `ps -axo comm | grep -i -E "hearthstone|battle\.net"` must print nothing (no `head` in the pipe). Never port 5391; this lane uses **5198**. Chrome goes through `arch -arm64`, never through `/usr/local/bin/timeout`. `scripts/shots.mjs` makes its own throwaway profile and plays slot 3.

## Decisions (the brief's five, in order)

1. **Far relief, one height sample, any distance, Low too.** The normal map is read on every preset already (`textureGrad( normalMap, pUv, gUx, gUy )`, its alpha the painted height). That read's texel is kept (`stoneNm`), and the far relief bends the normal by `dFdx`/`dFdy` of `stoneNm.a` against the view-space position's derivatives (three's `perturbNormalArb` shape, with a gain). No sample is added, and no loop. The gain grows with distance (`clamp( d / ref, lo, hi )`), because a joint's height step per pixel shrinks as 1/distance. It fades in over the range where the parallax fades out: Low 3→8 m (Low has no parallax), Medium 5→10 m, High 7→14 m. The derivatives run outside every branch.
2. **5–20 m variation's source.** A per-block hash from the course grid, plus one patch-noise read. `WALL_GRID` (the wall painter's own courses) is written into GLSL as constant arrays. `wallBlock( vMapUv )` finds the painted block (course, block, copy) exactly. A hash of (block, copy, face plane) gives each block its value, a few replaced blocks and some darker course runs. One `tDetail` read at the stone's own metres (`q / FAR_PATCH`) gives paler and darker patches. Both read only the map's UV and `STONE_P`, which ride with a moving wall (M3). Shift walls share one geometry, so every shift wall shows the same tone, as today's weathering already does.
3. **Cracks, no geometry.** `stoneCrack` draws up to `FAR.cracks` long cracks per face. Each crack is a wandering line down the face with a dark core and a mossy halo. Its draws come from `stoneHash` of the front cell's own byte (`cells` B: `hash2(seed, cell)`, already in the layout map), the side's wall bit, the crack's index and the cell's grid place. There are none on a face the layout keeps bare, none on a top, and none on any riding kind, because a wall that moves leaves its cells behind.
4. **Fuller ivy on the faces that look into the base.** A face looks into its own cell, so "looks into the base" means `isYard(face.cell)`: the 136 inner faces of the Yard's ring in world 7. In the shader the same faces are `stoneOpen` (the front cell's zone 0). Today's stream picks the same faces as today (M10). Those in the Yard become fuller (scale 1.1–1.3, slide clamped) and longer (drop 22–29 m, climb 6–12 m, by the same hash as today's reach). Then more Yard faces are added by a hash of (seed, face), not the stream, up to a 0.55 share, and only in chunks that already hold a curtain. The near kit never fills Yard cells, so no near leaf has to agree with the longer reach.
5. **Tests that pin keys and uniforms.** `stone.test.ts` keeps its key pins (wall, riding, floor, rock) unchanged, as proof that no program was added. `uFarRelief` is held by reference (the CANYON loop), written in place (the no-allocation test) and set per Detail distance with the same text and key at every level. New pins: the normal map is read once, the far relief has no `if`, and it appears on the wall kinds only. `wallBlock` is ported line for line and checked against the painter's grid under a SHA pin. The FAR numbers in GLSL are `FAR`'s. Each bolder term is pinned as written. The browser's `maze-programs` view checks that nothing compiles mid-run.

## Review Focus

1. **A shift wall sliding at night** keeps its tone fixed to its stone and shows no crack that jumps between cells. Pinned in Task 2 (the riding tone reads no `vWPos`) and Task 3 (no `stoneCrack` on riding kinds).
2. **Detail distance changed in play** (Low ↔ High) changes uniforms only. Pinned in Task 1 (the same text and key at every level) and Task 5 (`maze-programs`: programs before = after).
3. **A face kept bare** (a page, hide spot, exit, landmark, lock or door face) gets no crack and no added ivy. Pinned in Task 3 (the bare-bit test in `stoneCrack`) and Task 4 (no reserved face clothed).
4. **The Yard's extra ivy in a chunk with no curtain yet** would be a new draw. Pinned in Task 4 (chunks equal to today's, `m.ivy` length unchanged) by construction, for any seed.
5. **The derivative normal far off on Low** must not sparkle or crawl on long walls seen at a slant, and the floor must stay untouched. The floor is pinned in Task 1. Sparkle is checked by eye in Task 5's shots, and the gain is kept at the lowest value that still reads.

## File Structure

- `src/render/maze/stone.ts`: `uFarRelief`, `FAR_RELIEF`, `FAR`, `stoneHash`, `wallBlock`, `stoneCrack`, the far relief and the far tone in the wall kinds' fragment. The file's head lists the new rules.
- `src/render/gfx/paint/mazeSets.ts`: `Courses.rows`, `WALL_GRID` (the painter's grid, unchanged texels).
- `src/render/maze/pure/layout.ts`: `IvyFace.yard`, the Yard reach in `ivyReach`/`ivyReachInto`, `faceDraw`, `FACE_SALT`, `YARD_IVY_DROP`, `YARD_IVY_CLIMB`.
- `src/render/maze/farIvy.ts`: `ivyReach(face, hanging, seed, yard)`; `placeCurtain` reads `f.yard`.
- `src/render/maze.ts`: `ivyFacesOf` exported, the Yard's fuller and added faces, `YARD_IVY`.
- Tests: `tests/render/maze/stone.test.ts`, `tests/render/gfx/mazeSets.test.ts`, `tests/render/maze/layout.test.ts`, `tests/render/maze/farIvy.test.ts`, `tests/render/maze.test.ts`.

---

### Task 1: The far relief

**Files:**
- Modify: `src/render/maze/stone.ts`. The head (16–33). `Canyon` (40–63) and `CANYON` (68–82). `RELIEF` (93–97) and `HEARS.graphics` (114–119). `fragmentPars` (456–469). `patchFragment` (511–572): the `normal_fragment_maps` swap (520) and the `clearcoat_normal_fragment_begin` swap (553).
- Test: `tests/render/maze/stone.test.ts`

**Interfaces:**
- Produces:
  - `Canyon.uFarRelief: { value: THREE.Vector4 }`: x the gain, y and z the fade-in's metres from and to, w the reference distance (m) where the gain is x.
  - `export const FAR_RELIEF = { gain: 1.6, ref: 30, lo: 0.3, hi: 3 } as const`.
  - `RELIEF[detail].far: readonly [number, number]`: `near` [3, 8], `medium` [5, 10], `far` [7, 14].
  - In the wall kinds' fragment (`k.parts`): `vec4 stoneNm` (the normal map's texel as read), `vec4 stoneKeepNm( vec4 t )`, `vec3 stoneFarNormal( vec3 n, vec3 sx, vec3 sy, float hx, float hy, float k )`, `uniform vec4 uFarRelief;` and the consts `FAR_GAIN_LO` and `FAR_GAIN_HI` (from `FAR_RELIEF.lo` and `.hi`).

- [ ] **Step 1: Write the failing tests** in `stone.test.ts`, in a new `describe('part 7: the far relief', …)`:
  - **`Detail distance sets the far relief by uniform alone, Low included`:**
    - `tell(g, LOW)`: `CANYON.uFarRelief.value.toArray()` is `[FAR_RELIEF.gain, 3, 8, FAR_RELIEF.ref]`;
    - `{ ...HIGH, detail: 'medium' }`: `[gain, 5, 10, ref]`; `HIGH`: `[gain, 7, 14, ref]`;
    - `compiled(M.wall).fragmentShader` and `M.wall.customProgramCacheKey()` are the same at all three;
    - `compiled(M.wall).uniforms.uFarRelief` is `CANYON.uFarRelief`.
  - **`the far relief takes no sample of its own, on the wall kinds only`**, for `M.wall`, `M.riding`, `M.piece(0x5a5550)` and `M.staticWall(SECTORS[2].wallColor)`:
    - the fragment contains `stoneKeepNm( textureGrad( normalMap, pUv, gUx, gUy ) )`;
    - `f.match(/normalMap, pUv/g)` has length 1;
    - it contains `dFdx( stoneNm.a )`, `dFdy( stoneNm.a )` and `smoothstep( uFarRelief.y, uFarRelief.z,`;
    - the slice from `// far relief (part 7)` to `normal = normalize( mix( normal, nonPerturbedNormal, mossAmt * 0.45 + wetAmt * 0.4 ) );` is non-empty and has no `/\bif\s*\(/`, so its derivatives run in uniform control flow and moss and water flatten it after.
    - For `M.floor`, `M.rock`, `M.stones`, `M.tuft`, `M.leaf` and `M.plant`, the fragment contains neither `stoneNm` nor `uFarRelief`.
  - **Extend `the canyon writes into its own objects`:** add `CANYON.uFarRelief.value` to both lists.
  - **In `each kind of stone has its own program key`:** add the comment "part 7 adds no option, so no program". The pinned keys stay as they are.
- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/render/maze/stone.test.ts`. Expected: the new tests FAIL (`uFarRelief` undefined; no `stoneKeepNm`).
- [ ] **Step 3: Implement.**
  - `CANYON.uFarRelief` starts at `new THREE.Vector4(FAR_RELIEF.gain, 7, 14, FAR_RELIEF.ref)`. `HEARS.graphics` sets it in place: `.set(FAR_RELIEF.gain, r.far[0], r.far[1], FAR_RELIEF.ref)`.
  - For `k.parts` only, the `normal_fragment_maps` swap's replacement becomes `stoneKeepNm( textureGrad( normalMap, pUv, gUx, gUy ) )`. Other relief kinds keep `tex('normalMap')`. `stoneKeepNm` stores `t` in the global `stoneNm`, initialised `vec4( 0.0, 0.0, 1.0, 1.0 )`, and returns it.
  - For `k.parts` only, the `clearcoat_normal_fragment_begin` swap puts this block before today's moss/wet flatten line:
    ```glsl
    { // far relief (part 7): the slope across the pixel of the height the normal map's one read took
      float fhx = dFdx( stoneNm.a ), fhy = dFdy( stoneNm.a );
      vec3 fsx = normalize( dFdx( - vViewPosition ) ), fsy = normalize( dFdy( - vViewPosition ) );
      float fd = length( vWPos - cameraPosition );
      float fk = uFarRelief.x * smoothstep( uFarRelief.y, uFarRelief.z, fd ) * clamp( fd / uFarRelief.w, FAR_GAIN_LO, FAR_GAIN_HI );
      normal = stoneFarNormal( normal, fsx, fsy, fhx, fhy, fk );
    }
    ```
  - `stoneFarNormal` is three's `perturbNormalArb` with a gain. Walls are front-sided, so it has no `faceDirection`:
    ```glsl
    vec3 stoneFarNormal( vec3 n, vec3 sx, vec3 sy, float hx, float hy, float k ) {
      vec3 r1 = cross( sy, n ), r2 = cross( n, sx );
      float det = dot( sx, r1 );
      return normalize( abs( det ) * n - k * sign( det ) * ( hx * r1 + hy * r2 ) );
    }
    ```
  - **The file's head:** add a bullet. Part 7's far relief needs no Detail-distance compile: it reuses the normal map's one read, bends the normal by its height's screen slope beyond the parallax, and is Low's only relief.
- [ ] **Step 4: Run the stone tests.** Run `npx vitest run tests/render/maze/stone.test.ts tests/render/gfx/hideRecess.test.ts`. Expected: PASS.
- [ ] **Step 5: Typecheck.** Run `npm run typecheck`. Expected: exit 0.
- [ ] **Step 6: Browser compile check.**
  - Run the game check (Global Constraints), then `arch -arm64 node scripts/shots.mjs --out <scratchpad>/p7-t1 --presets low,high --port 5198 --only corridor-ns-noon,base-afternoon`.
  - Expected: exit 0, "2 pictures" per preset.
  - Open the four PNGs with the Read tool. The walls are drawn as stone, not missing, black or magenta. A GLSL error leaves the walls undrawn.
- [ ] **Step 7: Full suite.** Run `npm test` (foreground). Expected: all PASS.
- [ ] **Step 8: Commit** with the message below, ending with the two trailer lines.
  ```
  feat(render): the maze walls keep a relief at any distance and on Low: the normal map's one read, bent by its height's slope across the pixel [stone.ts]
  ```

### Task 2: The wall set's blocks, and the stone's tone over 5–20 m

**Files:**
- Modify: `src/render/gfx/paint/mazeSets.ts`: `Courses` (21–24), `courses` (31–70), `WALL_COURSE` (285–290).
- Modify: `src/render/maze/stone.ts`: `fragmentPars`, `WEATHER.wall` (370–409), `patchFragment`.
- Test: `tests/render/gfx/mazeSets.test.ts`, `tests/render/maze/stone.test.ts`

**Interfaces:**
- Consumes: Task 1's wall-kind fragment.
- Produces:
  - `export interface CourseRow { readonly xs: readonly number[]; readonly off: number }`, and `Courses.rows: readonly CourseRow[]`;
  - `export const WALL_GRID: Courses`, which is `wallCourses(WALL_SEED)`. `WALL_COURSE` is derived from it.
  - `export const FAR` in `stone.ts`, a frozen object; Task 3 adds keys. The tone's keys: `{ block: 0.14, course: 0.1, courseShare: 0.15, courseRun: 12, swapShare: 0.05, swapTone: [1.14, 1.08, 0.97], patch: 37, pale: 0.12, dark: 0.1 }`.
  - GLSL in the wall kinds: `float stoneHash( vec4 p )` and `vec4 wallBlock( vec2 t )` (x the course, y the block, zw the copy), with the consts `WALL_M`, `WALL_YS[]`, `WALL_OFF[]`, `WALL_K` and `WALL_XS[]`.
  - Each `FAR` key is written as a GLSL const: `FAR_BLOCK`, `FAR_COURSE`, `FAR_COURSE_SHARE`, `FAR_COURSE_RUN`, `FAR_SWAP_SHARE`, `FAR_SWAP_TONE` (a `vec3`), `FAR_PATCH`, `FAR_PALE` and `FAR_DARK`.

- [ ] **Step 1: Write the failing tests.**
  - **`mazeSets.test.ts`, `WALL_GRID is the wall painter's own courses, rows and all`:**
    - with `find = courses(mulberry32(2), 4, 7, 0.42, 0.34, 0.7, 0.85)`: `WALL_GRID.ys` equals `find.ys` and `WALL_GRID.rows` equals `find.rows`; there are 7 rows;
    - each row's `xs` starts at 0, rises, and ends at 4 (within 1e-12), with `0 ≤ off < 4`;
    - for 2000 seeded points (X, Y) in [−8, 8]², `WALL_GRID` and `find` give the same `r` and `j`.
  - **`stone.test.ts`, `wallBlock, ported line for line from its GLSL, finds the block the wall painter laid`**, after the `wallDist` port's pattern:
    - slice `vec4 wallBlock( vec2 t ) {` to its closing `\n}\n` and pin its SHA-1, cut to 12, as `WALL_BLOCK_SHA`. Record the value when the port passes.
    - Read `WALL_M`, `WALL_K` and the arrays `WALL_YS`, `WALL_OFF` and `WALL_XS` from the text, in the form `const float NAME[ n ] = float[ n ]( a, b, … );`.
    - The JS port:
      ```ts
      const port = (u: number, v: number) => {
        const cx = Math.floor(u), cy = Math.floor(v), mx = (u - cx) * WM, my = (v - cy) * WM;
        let r = 0; for (let i = 1; i < YS.length - 1; i++) if (my >= YS[i]) r = i;
        const s = mx + OFF[r], xx = s - WM * Math.floor(s / WM);
        let j = 0; for (let i = 1; i < K - 1; i++) if (xx >= XS[r * K + i]) j = i;
        return [r, j, cx, cy];
      };
      ```
    - For 20000 seeded (u, v) in [−40, 40]², `WALL_GRID((u − ⌊u⌋)·4, (v − ⌊v⌋)·4, c)` gives `c.r` and `c.j` equal to the port's r and j, and the copy is (⌊u⌋, ⌊v⌋).
  - **`the far tone rides on the stone's own UV and place, on the wall kinds only (M3)`**, for `M.wall`, `M.riding` and `M.piece(0x5a5550)`:
    - the slice from `// far tone (part 7)` to `// far tone end` contains `wallBlock( vMapUv )` and `texture2D( tDetail, q / FAR_PATCH`, and no `vWPos`;
    - `M.floor`, `M.rock` and `M.stones` contain no `wallBlock(`.
  - **`the far numbers in the GLSL are FAR's`:** for every tone key, the wall fragment holds `const float FAR_<KEY> = <value>;` written by `glf`. `swapTone` is written as `const vec3 FAR_SWAP_TONE = vec3( 1.14, 1.08, 0.97 );`.
- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/render/gfx/mazeSets.test.ts tests/render/maze/stone.test.ts`. Expected: FAIL (`WALL_GRID` and `rows` undefined; no `wallBlock`).
- [ ] **Step 3: Implement.**
  - **`courses()`** attaches `rows: rows.map(({ xs, off }) => ({ xs, off }))` beside `ys`. Texels are unchanged: the mockup byte-for-byte pins must still pass.
  - **`WALL_BLOCK_GLSL`** is generated once from `WALL_GRID`, in this form:
    - `const float WALL_M = 4.0;` and `const int WALL_K = <the most blocks in a course + 1>;` (5 today);
    - `WALL_YS` holds the 8 course bounds and `WALL_OFF` the 7 offsets;
    - `WALL_XS` holds 7 × `WALL_K` values: each row's `xs[0..n−1]`, then `10000.0` for every slot from index n on. The row's own end bound 4.0 is replaced too, so a `mod` that rounds to 4.0 can never step past the last block.
    - Numbers are printed with `glf` (full precision).
    - The body is the port's algorithm: `vec2 cp = floor( t ), m = ( t - cp ) * WALL_M;`, the course loop `for ( int i = 1; i < 7; i ++ )`, `float xx = mod( m.x + WALL_OFF[ r ], WALL_M );`, the block loop `for ( int i = 1; i < WALL_K - 1; i ++ )` over `WALL_XS[ r * WALL_K + i ]`, and `return vec4( float( r ), float( j ), cp );`.
  - **`stoneHash`** is sine-free, as farIvy's hashes are: `p = fract( p * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) ); p += dot( p, p.wzxy + 33.33 ); return fract( ( p.x + p.y ) * ( p.z + p.w ) );`.
  - **`WEATHER.wall`** becomes `wallWeather(k: Kind): string`. For `k.parts` only, it writes this block right after `vec3 col = diffuseColor.rgb * ( 0.8 + 0.4 * dC.a );`. Every other line stays as today, and `stones` keeps today's text.
    ```glsl
    { // far tone (part 7): the wall set's own blocks, at the map's UV and the stone's own place (a riding wall carries it)
      vec4 blk = wallBlock( vMapUv );
      float plane = floor( dot( STONE_P, Nw ) + 0.5 ); // two parallel faces differ
      float hB = stoneHash( vec4( blk.zw, blk.x * 8.0 + blk.y, plane ) );
      float hC = stoneHash( vec4( blk.w, blk.x, floor( along / FAR_COURSE_RUN ), plane + 0.5 ) );
      col *= 1.0 + FAR_BLOCK * ( hB - 0.5 );
      col *= 1.0 - FAR_COURSE * step( 1.0 - FAR_COURSE_SHARE, hC );
      col = mix( col, col * FAR_SWAP_TONE, step( 1.0 - FAR_SWAP_SHARE, fract( hB * 61.7 ) ) );
      vec4 dF = texture2D( tDetail, q / FAR_PATCH + vec2( 0.17, 0.53 ) );
      col *= 1.0 + FAR_PALE * smoothstep( 0.55, 0.75, dF.a ) - FAR_DARK * smoothstep( 0.55, 0.75, dF.g );
    } // far tone end
    ```
  - **The file's head:** add the far tone's rule (keyed on the map's UV and `STONE_P`; M3).
- [ ] **Step 4: Run the tests.** Run `npx vitest run tests/render/gfx tests/render/maze`. Expected: PASS, the mockup byte pins included.
- [ ] **Step 5: Typecheck.** Run `npm run typecheck`. Expected: exit 0.
- [ ] **Step 6: Browser compile check.** As in Task 1, with `--out <scratchpad>/p7-t2`. Expected: exit 0; walls drawn, blocks varying in tone.
- [ ] **Step 7: Full suite.** Run `npm test` (foreground). Expected: all PASS.
- [ ] **Step 8: Commit** with the message below, ending with the two trailer lines.
  ```
  feat(render): the walls' stone varies over 5–20 m, block by block on the painter's own courses, and a moving wall carries it [stone.ts, mazeSets.ts]
  ```

### Task 3: Weathering read from afar, and cracks

**Files:**
- Modify: `src/render/maze/stone.ts`: `wallWeather`, the `color_fragment` swap (528–541), `fragmentPars`, `FAR`.
- Test: `tests/render/maze/stone.test.ts`

**Interfaces:**
- Consumes: `FAR`, `stoneHash` and `wallWeather` (Task 2).
- Produces:
  - `FAR` gains: `{ near: 12, full: 45, streakLong: 0.6, streakMore: 0.08, streakDark: 0.15, grime: 0.1, damp: 0.1, moss: 0.45, cracks: 3, crackShare: [0.75, 0.45, 0.2], crackTop: [10, 29], crackLen: [5, 15], crackX: 1.2, crackSlant: 0.12, crackWander: 0.18, crackStep: 1.4, crackW: 0.012, crackHalo: 0.12, crackDark: 0.75, crackStain: 0.25, crackMoss: 0.6 }`. Each key becomes a GLSL const: `FAR_NEAR`, `FAR_FULL`, `FAR_STREAK_LONG`, …. `cracks` is a loop bound, so it is written `const int FAR_CRACKS = 3;`. `crackShare` is written as `float[ 3 ]`, and the pairs as `vec2`.
  - Fragment globals, for every stone kind: `float stoneFar = 0.0;` (0 nearer than `FAR.near`, 1 past `FAR.full`) and `vec4 stoneCell = vec4( 0.0 );` (the front cell, as `sCell` reads it).
  - GLSL in kinds with `k.bare` (world-mapped wall kinds: fixed walls, `staticWall`, plaques): `float stoneCrack( vec3 P, vec3 N, float fw, out float halo )`, returning the core's coverage in 0..1.

- [ ] **Step 1: Write the failing tests** in `stone.test.ts`:
  - **`near and off the Yard the weathering is today's: each bolder term is nothing at stoneFar 0 and stoneOpen 0`.** The wall fragment contains each of these lines exactly:
    - `stoneFar = smoothstep( FAR_NEAR, FAR_FULL, length( vWPos - cameraPosition ) );`
    - `float sLen = mix( 5.0, 40.0, sCol * sCol ) * ( 1.0 + FAR_STREAK_LONG * stoneOpen );`
    - `float more = FAR_STREAK_MORE * max( stoneOpen, stoneFar );`
    - `float streak = smoothstep( 0.5 - more, 0.72 - more, sN ) * exp( - max( uWallH - y, 0.0 ) / sLen ) * side;`
    - `col *= 1.0 - ( 0.5 + FAR_STREAK_DARK * stoneFar ) * streak;`
    - `col *= 1.0 - ( 0.32 + FAR_GRIME * stoneFar ) * smoothstep( uWallH - 2.8, uWallH - 0.25, y ) * side;`
    - `col *= mix( 1.0, 0.52 - FAR_DAMP * stoneFar, damp );`
    - `m += FAR_MOSS * stoneFar * ( 1.0 - smoothstep( 0.2, 1.2 + 1.5 * dB.g, y ) ) * smoothstep( 0.35, 0.6, dB.g );`

    `compiled(M.stones).fragmentShader` holds the same lines, since `stones` shares the wall weathering. The lime and salt pins stay as they are.
  - **`cracks are placed by the layout's seed on walls that never move; none on a bare face, a top, or a wall that moves (M3)`.**
    - The wall fragment contains `float stoneCrack(`, `stoneCell = sCell;`, `floor( stoneCell.b * 255.0 + 0.5 )` and `float bare = layoutHas( floor( stoneCell.r * 255.0 + 0.5 ), bit * 16.0 );`.
    - It contains `float crackFw = max( fwidth( abs( Nw.z ) > abs( Nw.x ) ? vWPos.x : vWPos.z ), 1e-4 );`, placed before the first `stoneCrack( vWPos`.
    - It contains `col *= 1.0 - FAR_CRACK_DARK * crack;`, `col *= 1.0 - FAR_CRACK_STAIN * crackHalo;` and `m += FAR_CRACK_MOSS * crackHalo`, the last before `m = clamp( m, 0.0, 1.0 );`.
    - `M.staticWall(SECTORS[2].wallColor)` and `M.piece(0x7a6248, 0, 1, false)` (a plaque) contain `float stoneCrack(`.
    - `M.riding`, `M.piece(0x5a5550)`, `M.floor`, `M.rock` and `M.stones` do not.
  - **Extend `the far numbers in the GLSL are FAR's`** to every new key.
- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/render/maze/stone.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **The `color_fragment` swap.** Inside today's `sCell` block, add `stoneCell = sCell;`. For `weather === 'wall'` kinds, then set `stoneFar` (the pinned line). The pinned `sCell` lines stay word for word.
  - **`wallWeather(k)`.** Rewrite today's streak, grime and damp lines as the pinned lines; `more` is declared just before `streak`. Add the `FAR_MOSS` line after today's three `m` lines, before `m = clamp( m, 0.0, 1.0 );`. For `k.bare` only:
    - at the top of the block (uniform flow, before any branch), compute `crackFw` (the pinned line);
    - right after the far tone, write `float crackHalo = 0.0; float crack = stoneCrack( vWPos, Nw, crackFw, crackHalo );` and the two `col *=` lines;
    - add the crack moss line `m += FAR_CRACK_MOSS * crackHalo * smoothstep( 0.3, 0.6, dB.g + 0.25 );` before the clamp.
  - **`stoneCrack(P, N, fw, halo)`**, declared in `fragmentPars` after `LAYOUT_GLSL` and `stoneHash`, which it calls, with no texture read and no derivative inside (it may return early):
    - **The face:**
      - it runs along x when `abs( N.z ) > abs( N.x )`, else along z;
      - the front cell is `g = layoutGrid( P.xz + N.xz * 0.1 )` and its middle `( g - LAYOUT_MID ) * LAYOUT_CELL`;
      - `a` is the metres along the face from that middle;
      - `bit` is the side the wall stands on, as `PULL`'s (looking +x is `LAYOUT_WALL_W`, −x `_E`, +z `_N`, −z `_S`).
    - **None:** on a bare face (the pinned `bare` line, > 0.5) or a top (`abs( N.y ) > 0.5`): `halo = 0.0`, return 0.
    - **Crack i** (0 to `FAR_CRACKS − 1`):
      - its first draw is `h = stoneHash( vec4( floor( stoneCell.b * 255.0 + 0.5 ), bit, float( i ), g.x + 157.0 * g.y ) )`, and its other draws are `fract( h * prime )`;
      - it exists when `h < FAR_CRACK_SHARE[ i ]`;
      - its top lies in `FAR_CRACK_TOP` and its length in `FAR_CRACK_LEN`; its middle `x0` is within ±`FAR_CRACK_X` and its slant within ±`FAR_CRACK_SLANT` (metres per metre);
      - along its run (`top − len ≤ P.y ≤ top`, with `s = ( top − P.y ) / len`), its line is at `x0 + slant · ( top − P.y ) + FAR_CRACK_WANDER · ( 2 · n( P.y / FAR_CRACK_STEP + 37 · h ) − 1 )`, where `n` is an ALU value noise (two `stoneHash` reads and a smoothstep);
      - its half-width is `w = FAR_CRACK_W · sin( π s )`, thin at both ends, and `d = abs( a − line )`.
    - **Core:** `( 1 − smoothstep( 0, max( w, fw ), d ) ) · min( 1, w / fw )`. It is drawn at least a pixel wide, at its true share of darkness, so far off it thins to a faint line and neither vanishes nor crawls.
    - **Halo:** `1 − smoothstep( 0, FAR_CRACK_HALO · ( 0.4 + 0.6 · sin( π s ) ) + fw, d )`.
    - Return the largest core over the cracks, and write the largest halo into `halo`.
  - **The file's head:** add the crack rule (layout cell byte; fixed walls only; bare faces and tops none).
- [ ] **Step 4: Run the stone tests.** Run `npx vitest run tests/render/maze tests/render/gfx/hideRecess.test.ts`. Expected: PASS.
- [ ] **Step 5: Typecheck.** Run `npm run typecheck`. Expected: exit 0.
- [ ] **Step 6: Browser compile check.** As in Task 1, with `--out <scratchpad>/p7-t3`. Expected: exit 0; walls drawn, with long dark cracks on some faces in `base-afternoon`.
- [ ] **Step 7: Full suite.** Run `npm test` (foreground). Expected: all PASS.
- [ ] **Step 8: Commit** with the message below, ending with the two trailer lines.
  ```
  feat(render): the walls' weathering reads from afar and from the base, and long mossy cracks run down the walls that never move [stone.ts]
  ```

### Task 4: Fuller, longer ivy on the faces that look into the base

**Files:**
- Modify: `src/render/maze/pure/layout.ts`: `IvyFace` (28), `ivyReach` and `ivyReachInto` (61–78), a new `faceDraw`.
- Modify: `src/render/maze/farIvy.ts`: `ivyReach` (66–68), `placeCurtain` (88–94).
- Modify: `src/render/maze.ts`: the constants at 160–163, `ivyFacesOf` (642–662).
- Test: `tests/render/maze/layout.test.ts`, `tests/render/maze/farIvy.test.ts`, `tests/render/maze.test.ts` (the far ivy tests, 762–825).

**Interfaces:**
- Produces:
  - **In `layout.ts`:**
    - `IvyFace.yard?: boolean` (true on a face whose cell is in the Yard);
    - `export const YARD_IVY_DROP = [22, 29] as const, YARD_IVY_CLIMB = [6, 12] as const`;
    - `export const FACE_SALT = { hang: 1, climb: 2, yardPick: 3, yardScale: 4, yardHang: 5, yardSlide: 6 } as const`;
    - `export function faceDraw(seed: number, cell: number, side: Dir, salt: number): number`, in [0, 1): `hash2(hash2(seed, faceOf(cell, side)), salt) / 4294967296`;
    - `ivyReach(seed, cell, side, hanging, yard = false)` and `ivyReachInto(out, i, seed, cell, side, hanging, yard = false)`. With `yard`, the same draw `u` maps into the Yard's ranges: `22 + u · 7` hanging, `6 + u · 6` climbing.
  - **In `farIvy.ts`:** `ivyReach(face: number, hanging: boolean, seed: number, yard = false): number`. `placeCurtain` passes `f.yard === true`.
  - **In `maze.ts`:**
    - `export const YARD_IVY = { share: 0.55, scale: [1.1, 1.3] } as const`;
    - `export function ivyFacesOf(world: World, fixedEdges: readonly number[], boundarySides: readonly { cell: number; side: Dir }[]): IvyFace[]`, exported for its test.

- [ ] **Step 1: Write the failing tests.**
  - **`layout.test.ts`, `a face looking into the Yard reaches further, by the same draw`:**
    - `YARD_IVY_DROP` equals [22, 29] and `YARD_IVY_CLIMB` equals [6, 12];
    - for faces 0–499 with seed 7:
      - the Yard's hanging reach lies in [22, 29] and its climbing reach in [6, 12];
      - `(ivyReach(7, c, s, true, true) − 22) / 7` is close (to 12 places) to `(ivyReach(7, c, s, true) − 14) / 15`;
      - `ivyReachInto` with `yard` writes the same number.
  - **`layout.test.ts`, `faceDraw is the face's own draw`:**
    - it lies in [0, 1) and is the same on every call;
    - the seed, cell, side and salt each change it;
    - `faceDraw(7, c, s, FACE_SALT.hang)` is exactly the `u` that `ivyReach(7, c, s, true)` is built from: `(reach − 14) / 15`, to 12 places.
  - **`farIvy.test.ts`, `a Yard face's curtain hangs to the Yard's reach`:**
    - `placeCurtain({ cell: 400, side: 'N', hanging: true, slide: 0, scale: 1.2, yard: true }, 7, o)` gives `o.scale.y === ivyReach(1600, true, 7, true)`, at least 22;
    - the same face without `yard` gives `ivyReach(1600, true, 7)`.
  - **`maze.test.ts`**, with `faces = ivyFacesOf(w, fixedEdges, boundarySides)`; `boundarySides` is built as `maze.ts` builds it.
    - **`every face outside the Yard wears today's ivy, draw for draw (M10)`:**
      - each face of `todaysIvy(w)` that is not in the Yard is in `faces` with the same `hanging`, `slide` and `scale` (today's `s`), and no `yard`;
      - the count of non-Yard faces is the same;
      - the "today's draws" pin (11143 faces, fnv 512427551) is unchanged.
    - **`the faces looking into the base wear more ivy, fuller and longer, by the seed's hash and not the stream`:**
      - world 7 has 136 Yard faces;
      - between 0.45 and 0.7 of them are clothed;
      - every clothed Yard face has `yard === true`, `scale` in [1.1, 1.3] and `|slide| + IVY_W · scale / 2 ≤ IVY_REACH + 1e-9`;
      - every Yard face of `todaysIvy(w)` is still clothed, with its `hanging`;
      - no reserved face (a page, hide spot or the exit) is clothed;
      - a second `ivyFacesOf` call gives an equal list.
    - **`no new draw: every Yard curtain is in a chunk that held one already`:** `new Set(faces.map(f => chunkOfCell(f.cell)))` equals today's set, and `m.ivy.length` equals its size.
    - **Update `ivy hangs where it hung`:**
      - `want` is built from `faces` (width `IVY_W · f.scale`);
      - the reach is `ivyReach(face, f.hanging, w.seed, f.yard === true)`;
      - `seen.size` equals `faces.length`.
    - **Update `the layout map holds the same ivy`** to `mazeLayout(w, faces)`.
- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/render/maze/layout.test.ts tests/render/maze/farIvy.test.ts tests/render/maze.test.ts`. Expected: FAIL (`faceDraw`, `ivyFacesOf` and `yard` missing).
- [ ] **Step 3: Implement.**
  - **`ivyReachInto`** keeps its inline hash (a call on the near kit's update path hands back no number) and only picks the range by `yard`. `kit.ts` is unchanged: it never fills a Yard cell.
  - **`ivyFacesOf`:**
    - It keeps today's stream loop untouched.
    - It then maps each chosen face whose cell `isYard` to `{ ...f, yard: true, scale, slide }`:
      - `scale = 1.1 + faceDraw(seed, cell, side, FACE_SALT.yardScale) · 0.2`;
      - `slide` is today's, clamped to `±max(0, IVY_REACH − IVY_W · scale / 2)`.
    - It then appends, in `faces` order, every Yard face that is not reserved and not already chosen, when:
      - `faceDraw(…, yardPick) < (YARD_IVY.share − IVY_SHARE) / (1 − IVY_SHARE)`, and
      - `chunkOfCell(cell)` is among the chunks of the stream's chosen faces.
    - Each appended face takes `hanging = faceDraw(…, yardHang) < 0.7`, the same scale rule, and `slide = (2 · faceDraw(…, yardSlide) − 1) · max(0, IVY_REACH − IVY_W · scale / 2)`.
  - **Comments:** update the `ivyFacesOf` and `farIvy.ivyReach` comments. The near leaves agree with the curtain wherever they are drawn; Yard faces have none.
- [ ] **Step 4: Run the tests.** Run `npx vitest run tests/render/maze tests/render/maze.test.ts tests/dev/mazeIvyExhibit.test.ts`. Expected: PASS. The fixture's ivy is unchanged: it has no `yard` faces.
- [ ] **Step 5: Typecheck.** Run `npm run typecheck`. Expected: exit 0.
- [ ] **Step 6: Full suite.** Run `npm test` (foreground). Expected: all PASS.
- [ ] **Step 7: Commit** with the message below, ending with the two trailer lines.
  ```
  feat(render): the walls that look into the base wear more ivy, fuller and longer, by the seed and in no new draw [layout.ts, farIvy.ts, maze.ts]
  ```

### Task 5: Tune, show, measure, ship (the controller's)

**Files:**
- Modify: `src/render/maze/stone.ts` (`FAR`, `FAR_RELIEF`) and `src/render/maze.ts` (`YARD_IVY`), only as tuning needs.
- No new shot view: the spec's views cover the base (60–100 m) and the corridors (0–30 m of the same stone).

- [ ] **Step 1: Trees.**
  - **Pictures' "before":** `git archive <base> | tar -x -C <scratchpad>/p7-before`, then `ln -s <worktree>/node_modules <scratchpad>/p7-before/node_modules`. `<base>` is `9b4c5269` (e057f764's code with the spec), or `origin/main` as merged in if parts 1–3 have landed, so the pictures differ by the walls alone.
  - **Frame time's "before":** an export of `e057f764`, the same way, in `<scratchpad>/p7-e057`.
  - If `origin/main` has moved, merge it into `feat/wall-detail` first and run `npm test`.
- [ ] **Step 2: Shots.** After the game check, run the same command in both trees, one after the other:
  ```
  arch -arm64 node scripts/shots.mjs --out <dir> --presets low,medium,high --port 5198 --only base-afternoon,base-dusk,yard-dusk-tops,corridor-ns-noon,corridor-afternoon,maze-dusk,ivy-long-day --query env=held
  ```
  `<dir>` is `<scratchpad>/p7-shots/before` or `/after`. Expected: exit 0, 7 pictures a preset.
- [ ] **Step 3: Tune**, comparing pairs. Commit any change as "tune(render): …".
  - **From the base** (`base-afternoon`, `base-dusk`, `yard-dusk-tops`, every preset):
    - course lines read as lines of light and shade;
    - blocks differ in tone, with some darker course runs and paler patches;
    - streaks show under the caps, and the damp and moss band at the foot;
    - cracks read as dark mossy lines;
    - the Yard's ring is visibly overgrown, yet stone shows between curtains.
  - **Near** (`corridor-afternoon`, `corridor-ns-noon`): the stone looks as before (look C), apart from block tone and cracks.
  - **What to change:**
    - sparkle or grain on far walls (Low and High) means lower `FAR_RELIEF.gain` or `hi`;
    - cracks that are too loud mean lower `crackDark` or `crackShare`;
    - too much ivy means lower `YARD_IVY.share`.
  - Re-run the focused tests after any change (the GLSL pins read `FAR`).
- [ ] **Step 4: Compile check.** Run `--only maze-programs` alone, on `low,high`. Expected: in `luma.json`, programs before equal programs after.
- [ ] **Step 5: Low frame time.**
  - Only with no game running and a load average under 8.
  - Alternate `PORT=5198 arch -arm64 bash scripts/bench.sh low` in `<scratchpad>/p7-e057` and in the worktree, three runs each.
  - Read the `base-noon` and `base-dusk` means. Low holds its env already; `bench.sh` takes no query.
  - Expected: the running total over e057f764 stays within this part's allowance (Global Constraints).
  - If it is over, cut in this order:
    1. `FAR.cracks` 3 → 2;
    2. the tone's patch read: reuse today's `dC` in place of `dF`;
    3. an early return in `stoneCrack` before the noise when no crack exists.

    The far relief is never turned off on Low: it is Low's only relief.
  - Write the numbers into the PR body.
- [ ] **Step 6: Full gate.** Run `npm run typecheck && npm test && npm run build`. Expected: exit 0.
- [ ] **Step 7: Browser smoke** of the production build (`npx vite preview --port 5198 --strictPort`), in headless Chrome with a throwaway profile on slot 3, after the game check:
  - continue a run;
  - stand in the Yard and look at its ring wall;
  - the walls draw;
  - the console has no `Shader Error` or `WebGLProgram` line.

  Stop the server afterwards.
- [ ] **Step 8: PR.**
  - Push `feat/wall-detail` and open a PR to `main`: "Maze walls from the base: far relief, weathered stone, cracks and fuller ivy (base detail, part 7)".
  - The body carries the before/after pairs (Low, Medium, High), the frame-time numbers and the compile check.
  - Send the owner the pictures and ask to merge. Never merge without their word.
  - After a merge, watch `main`'s run until its deploy is green, then tell the beta session what changed (`stone.ts`, `farIvy.ts`, `layout.ts`, `maze.ts`).

## Self-Review

- **Spec coverage:**

  | Spec line | Task |
  |---|---|
  | Far relief (one sample, any distance, Low) | 1 |
  | Big-scale variation (courses, patches, replaced blocks) | 2 |
  | Weathering from afar, more and longer on base-facing walls | 3 |
  | Cracks, by the layout's seed, with moss | 3 |
  | Ivy fuller and longer on base faces, by the seed | 4 |
  | Rules kept (one program, no compile, M3, look C, corridors) | Global Constraints; pinned in 1–3 |
  | Cost (no draws, few reads; Low 1%) | Global Constraints; 4 and 5 |
  | Tests (key and uniform pins, the maze shots) | 1–4 and 5 |
  | Check (before/after from the base and a corridor at noon, three presets, to the owner) | 5 |

- **Names across tasks:** `stoneNm`, `uFarRelief`, `FAR_RELIEF` (1); `FAR`, `stoneHash`, `wallBlock`, `wallWeather`, `WALL_GRID` (2, used in 3); `stoneFar`, `stoneCell`, `stoneCrack`, `crackFw` (3); `faceDraw`, `FACE_SALT`, `YARD_IVY`, `ivyFacesOf` (4).
- **Left to the builder:** the crack's prime multipliers, the value noise's form, and the final tuned numbers. Each has a rule above.
