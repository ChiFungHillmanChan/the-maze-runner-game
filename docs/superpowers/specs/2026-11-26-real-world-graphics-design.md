# Shiftwall: the world made real (graphics design)

Date: 2026-11-26. Status: approved by the user ("starts now"), to be built in parallel with the story session (§9).

Reference material, kept next to this file in `2026-11-26-real-world-graphics/`:

| File | What it is |
|---|---|
| `today-world.jpg`, `people-today-close.jpg` | The game as it draws now (recreated in the mockup). |
| `c-afternoon.jpg`, `c-dusk.jpg`, `c-night.jpg` | **Look C**, the look the user picked. |
| `people-option4-close.jpg`, `people-option4-dusk.jpg` | **People option 4**, the treatment the user picked. |
| `graphics-settings.jpg` | The Graphics settings screen mockup. |
| `mockup-world.html`, `mockup-people.html`, `mockup-graphics-settings.html` | The throwaway mockup pages themselves. They load three.js 0.187 from a CDN and the character files from `./files/`. They are a **reference for how each effect was made**, not code to copy as is. |

## 1. Intent

The user's words: the game today "looks like minecrafts and fake", above all "the trees, house details, and the ground". They want something that "looks stun and wow", "Steam level", and that people "can play". They do not want to "burn our rendering process for users with a bad computer", want the settings "in the beginning", and asked what can be done so "it doesn't lag on Chrome".

So there are two halves, and both are required:

1. **Wow.** The base, the maze, the sky and light, the people and the Husks move from flat boxes and cones to the grounded, realistic look C (sun and sky lighting, stone, plaster, timber and tile with real surface relief, dense wind-blown grass, real trees, glowing windows and firelight). People keep their models and animations but get natural materials, adult proportions and real faces.
2. **Plays everywhere.** Like a proper PC game, it measures the computer at the start, picks a preset, offers a full Graphics menu, keeps itself smooth, and never freezes or crashes the tab. A weak laptop gets a lighter version of the same look, not a slideshow.

Why now: the game's systems (the living maze, people, story) are growing, and the look is what people see first. The user's verdict on the mockups: "C is soooo good. That's what I want." For people: "4 is the best."

## 2. Goals, non-goals, anti-goals

**Goals**

- On High, the game looks like the look C mockups at afternoon, dusk and night, across the base and the maze.
- People look like option 4: smooth shading, cloth, leather, skin and hair materials, heads about a third smaller and hands a fifth smaller, real faces (eyes with whites, irises and lids, brows, nose and mouth), their own eye colour, and blinking.
- Husks are rebuilt in the same realistic style.
- A Graphics menu with presets Low, Medium, High, Ultra, Auto and Custom, plus individual settings (§6).
- On the first start, the game tests the computer and offers the Graphics choice before play (§6.3).
- It stays smooth: High holds 60 fps on the user's M5 Mac in Chrome, and Low holds 30 fps or more on the floor devices (§3).
- It never freezes: a lost graphics context, an out-of-memory error or a crash on start falls back to a lower preset (§6.6).

**Non-goals**

- WebGPU or three.js's node materials (TSL). They may come later; nothing here blocks that.
- Downloaded textures or models. Everything stays generated in code, except the people's existing CC0 models.
- Rounder heads, talking mouths (lip sync) and new animations.
- Any change to gameplay, the clock, the maze layout or the story.

**Anti-goals** (a failure even if everything else works)

- **A muddy, unreadable look** (from the original spec). Walls, paths, hiding spots, people and Husks must stay easy to tell apart, at night most of all. The night in the C mockup is too dark in places; tune it for readability.
- **Stutter.** Anything below a steady 60 fps on the M5 Mac in Chrome on High (from the original spec), and any hitch over 50 ms during play on any preset (a shader compiling, a texture uploading, garbage collection).
- **A weak computer gets a slideshow or a frozen tab.**
- **A slow first start.** Generating textures must not freeze the page or make the first load feel broken.
- **A bigger download.** No new binary assets beyond what is in `public/` today.

## 3. Constraints

- three.js **0.187** with `WebGLRenderer`, Vite, TypeScript and vitest. `src/core` and `src/people` stay pure, with no three.js and no DOM (`tests/purity.test.ts`). New decision logic (presets, the auto test's verdict, the auto-adjust order, the crash-safe start) goes somewhere Node can test it.
- **One renderer per session** (ruling R19). Smoothing (MSAA) belongs to the WebGL context, so changing it takes effect on restart.
- **World scale** (living-maze §5.1): a 155 × 155-cell maze (620 m), a 140 m base, 30 m walls, fog ending at 110 m by day and 25 m at night. The maze is instanced in 16-cell chunks (`render/chunks.ts`).
- **People** are the Quaternius CC0 models (`public/characters/`), 18 in the cast, tinted by `paletteFor`, animated by the pack's clips plus code clips (`render/clips.ts`) on the same skeleton. The sitting height is measured from the SitDown clip (`render/characters.ts`).
- **Devices:** desktop and laptop browsers (Chrome first), iPads and phones with touch controls. Today Auto picks by device (desktop High, tablet Medium, phone Low) and an adaptive render scale (`render/quality.ts` RenderScale) holds 45 fps or more.
- **Floor devices** *(my call)*: a 2017-era Windows laptop with Intel UHD 620 graphics, in Chrome; and an iPhone 11. Low must hold 30 fps or more on both.
- **Test devices (user):** besides the M5 Mac, the user can test on an **older or budget Windows laptop** and an **iPhone or iPad**. Low and Medium are tuned on those over `npm run dev:lan`, and each stage's plan ends with a short checklist for the user to run on them. If either device is stronger than the floor above, the gap is covered by a run in Chrome's software renderer (the worst case) and the benchmark's numbers.
- **Settings save:** `shiftwall.settings.v1` holds `quality: 'auto' | 'high' | 'low'`. The new graphics settings live under their own key and read that field once (§9).
- **No Maze Runner IP** (`tests/ip-names.test.ts`).
- **Work in flight:** the living-maze project's Phase 2 (people) is committed on `design/the-living-maze`, which is 74 commits ahead of `main`. Phase 3 (runner life and the map) is being built now in parallel worktrees (`lane/p3-*`), and the Phase 4 (story) plan is written. Phase 3 changes `save.ts` (save v4), `Game.ts` and `runControl.ts`. Phase 4 changes `menus.ts`, `scene.ts`, `nightFlow.ts`, `pause.ts` and `runControl.ts`. This work touches the same files. See §9.
- **The user's screens:** the M5 Mac (base M5, 10-core GPU) drives a Dell S2722QC set to look like 3360 × 1890, a device pixel ratio of 2, so 6720 × 3780 real pixels, as well as its built-in screen. At a pixel-ratio cap of 2, a full-screen game on the Dell would draw about 25 M pixels, far more than the mockups (about 1.8 M). So presets cap **total pixels**, not just the pixel ratio (§6.1).

## 4. Approaches

### How to build it (user picked 1)

1. **Upgrade the current WebGL renderer** *(picked)*. This is how the mockups were made: a physically based sky and environment light, finishing passes (soft corner shadows, glow, colour grading), textures generated in code with surface relief, and new builders for every kind of thing. It is proven by the mockups and runs on every browser, older iPhones included. The cost is that dense grass and particles are dearer than they would be on WebGPU.
2. **Move to three.js's WebGPU renderer.** Grass and particles could be simulated on the GPU, and the post-processing is newer. But every material and effect would be rewritten in TSL, WebGPU is missing on some devices, and the WebGL2 fallback is slower than today's renderer. Rejected: more risk and time for the same look.
3. **Downloaded scanned textures and models.** This is the fastest route to photoreal, but it adds tens of MB and breaks the rule that everything is made in code. The mockups show code-made art is enough. Rejected.

### The look (user picked C)

The mockup compared **A** (today), **B** (rich stylised: storybook, rounded, painted sky) and **C** (grounded realistic). The user picked C.

### The people (user picked restyle, option 4)

New realistic models were offered and declined in favour of restyling the current ones. Of the four restyles shown, the user picked **4**: materials, proportions and faces together.

## 5. The look in detail

On **High**, the target is the C mockups. Sections 5.1 to 5.8 describe High; §6.1 says what each lower preset drops. The mockup pages hold working versions of each technique, with the parameters that produced the reference images.

### 5.1 Light and sky

- **Sky:** three.js `Sky` (Preetham), with clouds, and with the sun and moon positioned by the game clock. Stars and a moon disc at night.
- **Environment light:** generated from the sky with `PMREMGenerator.fromScene`, and regenerated when the time of day has moved enough to show (not every frame). Set `scene.environment` and `environmentIntensity` per phase.
- **Sun or moon:** one directional light with shadows following the player, as today (`followShadow`). Dusk sun is low and warm; night is a cool, dim moon.
- **Tone mapping:** ACES Filmic, with exposure per phase (day, dusk, night, dawn) blended as the clock moves.
- **Fog:** exponential fog coloured to match the sky at the horizon. Keep today's far-plane and fog rules (`skyView`, `viewFar`), retuned for the new sky colours.
- **Night readability** (an anti-goal): the moonlight and exposure are tuned so walls, paths, hiding spots and Husks read at night at fog distance. Lit windows, the campfire, the lantern and the Husks' cores are the warm accents.

### 5.2 Finishing passes (post-processing)

The chain is `EffectComposer` with a half-float render target, MSAA when Smoothing is on, then:

1. **Soft corner shadows** (ambient occlusion): `GTAOPass` with its output off, combined into the image by a custom pass. Glowing things and grass are left out of it.
2. **Glow:** `UnrealBloomPass`, mainly for lamps, windows, the fire and the Husks' cores.
3. **Colour grade:** saturation, contrast around mid-grey, and a soft vignette.
4. **Output:** `OutputPass`, which applies the tone mapping and the sRGB conversion.

A lesson from the mockup: raising saturation above 1 can push a channel below zero, and `pow()` of a negative number gives NaN, which glow then spreads into black blobs. **Clamp to ≥ 0 before any `pow`**, and guard the combine pass against NaN and very large values.

### 5.3 Materials

- All surfaces use `MeshStandardMaterial` or `MeshPhysicalMaterial`. Textures are generated in code as **albedo, normal (from a height map) and roughness** sets, tileable, in metre-based UVs.
- The set needed: wall stone blocks with grime, rain streaks and moss near the ground, per-zone tint kept; cap stones; flagstones; worn dirt path; plaster; timber; roof tiles; thatch if any; bark (broadleaf and pine); leaf and needle cards with alpha; cloth (plain weave and twill); leather; skin; hair; rock and root for Husks.
- **Generation must never freeze the page:** painters run in a **Web Worker** (pure functions writing typed arrays), and their output is cached in IndexedDB by version and size so later starts skip it. Textures upload a few per frame behind the loading screen. Sizes depend on Texture quality (§6.2).

### 5.4 The base

- **Houses** (cottages, the cookhouse, the healer's house, the workshop, the Chart House, the huts): timber frames with plaster panels, stone plinths, tiled roofs with depth (rows of tiles, ridge, eaves), framed windows with glass that glows from inside at dusk and night, plank doors, chimneys with smoke, small details (flower boxes, barrels, firewood). Each building keeps its role, position and footprint from `base.ts`. Only how it is built changes.
- **Trees:** broadleaf trees with a branching trunk and limbs, and leaf clusters as alpha-to-coverage cards. Pines with tiers of needle cards. Both sway in the wind (vertex shader). Shadows from leaves use the cards' alpha.
- **Ground:** dense instanced grass blades with wind and gusts, varied in height and colour, with small wildflowers. Grass is drawn only around the player (Grass setting, §6.2), in tiles that move with the player and fade out at their edge. Beyond that, a grass-coloured ground with a matching texture.
- **Paths:** worn dirt ribbons with pebbles and edges blending into the grass, following the routes people walk.
- **Fields, pen, forest, campfire, cage:** rebuilt in the same materials. The campfire gets flickering light, glowing embers, sparks and smoke.

### 5.5 The maze

- **Walls:** the stone block material at 30 m, with a darker, wetter, mossier base, rain streaks from the cap, and the zone's tint. Cap stones along the top. Shift walls and gates match, and kick up dust while grinding.
- **Detail near the player only** (Detail distance, §6.2): hanging ivy in strands, rubble and fallen stones at wall bases, weeds in floor cracks. Far walls are the plain material.
- **Floors:** flagstones with worn edges and dirt in the joints.
- **Mist** in corridors at dawn and dusk (Fog, smoke & fireflies setting).
- Chunked instancing stays (`render/chunks.ts`). The new detail meshes are instanced per chunk the same way.

### 5.6 People (option 4)

On top of each `SkinnedMesh` from `prepareBody` (`render/characters.ts`), with the same models and clips:

- **Smooth shading:** weld vertices (`mergeVertices`) and recompute normals, once per body type, cached.
- **Materials by part** (the `PART_ROLE` mapping): skin with a soft reddish sheen; shirts in plain weave and trousers in twill, both with folds; belts, shoes and hats in leather; hair with strands. Colours come from `paletteFor` as today.
- **Proportions:** the Head bone scaled to 0.68 and both Fist bones to 0.8, applied every frame after the mixer, and the whole figure scaled up 1.1 so people still stand about 1.75 m. Re-measure the sitting height (`SitDown` rest point) and the talk camera framing after scaling.
- **Faces** (they replace the model's `Face` part): eyeball whites, an iris in the person's own colour, a pupil, upper and lower lids, brows in the hair colour, a nose and a mouth. They are built in the model's own space and attached to the Head bone through its bind matrix, so they follow every clip. Eye colour is seeded per person like the palette.
- **Blinking:** the lids close for about 120 ms every 2 to 6 s, at random times per person (seeded).
- People beyond the Detail distance can use the plain material with no face meshes (their faces are too small to see).

### 5.7 Husks

Rebuilt in code in the same realistic style: tall, thin and faceless, of stone and root with real surface relief, and a glowing core. Each kind must stay easy to tell apart from a person and from the walls at night by silhouette and core glow. The exact design is the builder's, within those rules.

### 5.8 Everything else the game draws

Everything drawn gets the new look, including what the living-maze Phases 3 and 4 add: corridor locks, runner course props, the Chart House board, the shaft, story props, the cutscenes' sets, and the grass slope beyond the exit under an open dawn sky. Each is restyled in the stage that covers its place: base things in stage 2, maze things in stage 3, and the shaft, the cutscene sets and the ending in stage 5. If a phase adds something after its stage has landed, it is built with the new materials directly (§9). The ending's open sky uses the same sky and light, with fog pushed far out, and is checked like any other view.

### 5.9 Where the look must not slip

- Whatever the preset, a player can tell walls, paths, hiding spots, people and Husks apart, by day and by night.
- The base is safe and warm at night (lit windows, the fire); the maze is cold and dim. That contrast stays.

## 6. Graphics settings and staying smooth

### 6.1 Presets

| Setting | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Render resolution | dynamic, at most 1.0 M pixels | dynamic, at most 2.2 M pixels | dynamic, at most 4.0 M pixels | fixed 100 %, at most 8.0 M pixels |
| Frame rate limit | 60 (30 on phones) | 60 | 60 | no limit |
| Shadows | Low (1024; Off on phones) | Medium (2048) | High (2048, softer) | High (4096) |
| Soft corner shadows | Off | Off | On | On |
| Grass | Short | Normal | Normal | Dense |
| Detail distance | Near | Medium | Far | Far |
| Glow & colour | Off (tone mapping only) | On | On | On |
| Texture quality | Low (512) | High (1024) | High | High |
| Smoothing | Off | Off | On | On |
| Fog, smoke & fireflies | Low | High | High | High |
| People detail | faces within 8 m | 15 m | 25 m | 40 m |

- **Pixel budget:** the drawing buffer is the window's CSS size times the screen's pixel ratio, scaled down until it fits the preset's total. The browser then stretches it to fill the screen. On a small window or a phone, the budget never pushes the ratio above the screen's own. Dynamic resolution works within the budget. 4.0 M pixels is about 2560 × 1560: High on the user's Dell at full screen draws at about 0.8 of its CSS size, which keeps the cost close to what the mockups measured.
- **Low draws straight to the screen with no finishing passes.** Tone mapping, the sky, PBR materials, trees, grass and faces all stay, so it is still clearly the new look.
- The numbers here are starting points *(my call)*. The builder tunes them against the floor devices and the M5 Mac.

### 6.2 The Graphics menu

As in `graphics-settings.jpg`, opened from the title screen and the pause menu:

- **This computer:** the graphics chip's name, the screen size, and what the last test measured, with a **Test again** button.
- **Presets:** Auto (shows which one it picked), Low, Medium, High, Ultra, Custom. Changing any single setting switches to Custom.
- **Individual settings:** Render resolution (Dynamic on or off, plus a 50 to 100 % slider), Frame rate limit (30, 60, no limit), Shadows (Off, Low, Medium, High), Soft corner shadows (Off, On), Grass (Short, Normal, Dense), Detail distance (Near, Medium, Far), Glow & colour (Off, On), Texture quality (Low, High), Smoothing (Off, On, applies on restart), Fog, smoke & fireflies (Low, High), Keep it smooth automatically (Off, On), Show frame rate (Off, On).
- Each setting carries a cost tag (light, medium, heavy, memory) and a one-line plain explanation.
- **A load bar** shows how hard the current choice works this computer, scaled by the measured test, with the expected frame rate. Mark it as an estimate.
- Changes apply at once while the game keeps drawing behind the menu (except Smoothing).
- The menu works on touch (big targets, scrollable) and fits a phone in landscape.
- The Settings panel gets tabs (Game, Controls, Graphics, Sound) *(my call)*. The existing rows move under them unchanged.

### 6.3 First start: settings at the beginning

On the very first start, and again whenever the graphics chip or the browser's renderer string changes:

1. While the title screen loads, the game runs the **test** (§6.4) behind it. It takes about 3 to 5 s and shows a small "Testing your graphics…" line, not a blocking wait.
2. Before the first New game begins, a one-time **Graphics** card appears: "We tested this computer: Intel UHD Graphics 620. We picked **Medium**." It shows a picture strip or short description of each preset, plus two buttons, **Play** and **Change settings** (which opens the full menu).
3. The choice is saved. Later starts skip the card, but the title screen keeps a Settings button that leads to the same menu.
4. If the test can't run (no timer support, or the tab is hidden), or Play stops it before it has measured anything, Auto falls back to the device rules used today, made more cautious: one preset under the cap, never below Low (Medium for an Apple, discrete or unknown chip; Low for an integrated chip, a tablet or a phone) (ruling R22s). If Play, or the tab being hidden, stops it part-way, the run takes what it measured so far, and asks to be confirmed on the next load, as an answer in doubt (R22d): a stopped test confirms nothing.

### 6.4 The test (Auto)

- **Read the graphics chip** from `WEBGL_debug_renderer_info` (`UNMASKED_RENDERER_WEBGL`). In Chrome this reads like `ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 …)`.
  - A **software renderer** (`SwiftShader`, `llvmpipe`, `Microsoft Basic Render Driver`) means Low, plus the Chrome notice in §7.
  - **Integrated graphics** (Intel HD/UHD/Iris, AMD Radeon Vega/Graphics in APUs, older Mali or Adreno) start no higher than Medium before measuring.
  - **Unknown** chips: measure only.
- **Measure:** draw a fixed test scene offscreen at the screen's real size: a stretch of maze corridor with walls, ivy and floor, and a base view with a house, trees and grass, at dusk with all finishing passes. Draw it at High, then Medium, then Low until one fits. Time GPU work with `EXT_disjoint_timer_query_webgl2` where available, otherwise frame times over about 60 frames after warming up. A preset **fits** when it leaves headroom (about 12 ms per frame for 60 fps) *(my call)*.
- **Today's Auto changes:** a desktop no longer means High. Laptops with integrated graphics in Chrome get Medium or Low by measurement.
- The verdict logic (chip classification, picking a preset from timings) is a pure function with unit tests. The drawing part lives in the renderer.

### 6.5 Keeping it smooth while playing

This extends today's `RenderScale`:

1. **Resolution first.** As today, slow windows step the render scale down and fast windows raise it. The Render resolution slider is the ceiling: the scale starts there and is never raised above it. With Dynamic on, it goes at most 0.3 below the slider and never under 50 % (from 100 %, down to 0.7; at 50 % it has no room). The hold rules are unchanged.
2. **Then effects, one step at a time,** when the scale is already at its floor and the game is still below about 45 fps (25 on a 30 fps limit) for two windows. The order is Soft corner shadows → Shadows one step → Grass one step → Detail distance one step → Glow & colour → Fog, smoke & fireflies. Each step shows a short message: "Graphics: Grass turned down to keep the game smooth. Undo it in Settings → Graphics." Undo puts it back and stops the automatic steps for that setting.
   *Where Undo lives:* Undo for an automatic step lives in Settings → Graphics, because the pointer is locked during play. The notice still names the setting.
3. **Effects are never raised automatically** (only resolution is), so the game never flips back and forth. The player raises them in the menu.
4. A **frame cap the game can't beat** (iOS Low Power Mode, or Chrome's Energy Saver at 30 fps) is detected the way today's hold works: a step down that gains nothing is undone, and nothing more is lowered.
5. "Keep it smooth automatically" off turns off step 2 only. Dynamic resolution has its own switch.
6. **Steps last for the session only.** Nothing they lower is saved, and the menu shows the preset as "High (lowered this session)". Undo's "stop lowering this setting" also lasts for the session. A new session starts at the chosen preset again, so one bad session (a background download, a hot laptop) never quietly lowers a player's graphics for good. If the same step is needed at the start of three sessions running, the game suggests the lower preset once, and the player decides.
7. The stepping order and rules are pure, unit-tested logic beside `RenderScale`.

### 6.6 Never freezing

- **Lost graphics context** (driver reset, GPU out of memory, or Chrome killing the GPU process): listen for `webglcontextlost`, call `preventDefault`, pause the game with a "Graphics restarting…" overlay, and on `webglcontextrestored` rebuild GPU resources at **one preset lower**, with a message saying so. If the context hasn't come back within about 5 s, offer a **Reload** button. The run's state is in memory and the last dawn save remains.
- **Crash-safe start:** before building a run's scene, write "starting at preset X" to storage, and clear it after 10 s of play. If it is still there on the next load, the last start crashed or hung, so start one preset lower and say so once.
- **Memory:** every preset has a texture and render-target budget. Dispose everything on run end (as `SceneKit.dispose` does today). Phones never get 4096 shadow maps or 1024 textures on more than the near set.
- **No compile stalls:** after a run's scene is built, compile every material for every phase it will meet (day, night, lantern on, shadows on and off for the preset), with `renderer.compileAsync` behind the loading screen. `KHR_parallel_shader_compile` makes this run without blocking Chrome. Today's `compileAll` and `nightFlow.warmUp` keep that job; they become async. Keep the number of lights fixed, as the lantern pattern does today.

## 7. Chrome specifically: what keeps it from lagging

1. **Graphics acceleration off.** If Chrome's "Use graphics acceleration when available" is off, or the GPU is blocklisted, WebGL runs in software (SwiftShader) and everything crawls. Detect it from the renderer string (§6.4), force Low, and show a one-time notice: how to turn it on (Settings → System) and restart Chrome.
2. **The discrete GPU on dual-GPU laptops:** keep `powerPreference: 'high-performance'` (already set).
3. **Pixel ratio caps** per preset (§6.1). A Retina or 4K screen at full device pixel ratio draws 4 to 9 times the pixels for little visible gain.
4. **No synchronous GPU checks in production:** set `renderer.debug.checkShaderErrors = false` outside dev builds, because the check forces Chrome to finish compiling each shader before carrying on. Never call `readPixels`, `getError` or `finish` in the frame loop.
5. **Parallel shader compiling:** `compileAsync` (§6.6) so Chrome compiles on its own threads.
6. **No garbage in the frame loop:** reuse vectors, matrices, arrays and closures. Chrome's garbage collector pausing mid-frame is a common source of hitches. Check with Chrome's Performance panel that the heap doesn't saw-tooth during play.
7. **Few draw calls:** instance everything that repeats (grass, flowers, ivy, rubble, stones, leaves), merge static parts per chunk, and cull by chunk. Budget *(my call)*: under about 400 draw calls and 1.5 M triangles on High in the busiest views (the base at noon, a corridor at a wall wave). The builder confirms these by measurement.
8. **Texture work off the main thread:** painters run in a Worker, with an IndexedDB cache (§5.3), and uploads are spread over frames.
9. **Hidden tab:** rendering stops (as today, `runControl`).
10. **Energy Saver:** Chrome caps the frame rate at 30 on battery with Energy Saver on. That is handled as a cap, not as slowness (§6.5).
11. **A benchmark page for regressions** (dev only): it flies a fixed camera path through the base and a maze corridor at noon, dusk and night with 6 Husks and a wall wave, on each preset. It records frame times with the existing `FrameStats` and reports the average, 95th percentile and worst frame. It runs in headless Chrome from a script, like the mockup screenshots, so a change that slows the game shows up before it ships.

## 8. Build order

Each stage ends in a playable game and gets its own build plan.

0. **The safety net and the settings** (first, as the user asked). Graphics settings under their own key (reading the old `quality` once), presets, the Graphics menu with tabs, the first-start card, the test and the new Auto, keep-it-smooth stepping, context-loss recovery, the crash-safe start, the Chrome checks of §7, and the benchmark page. It ships with today's look: settings for effects that don't exist yet are shown but have nothing to change, or are hidden until their stage lands *(builder's choice)*.
1. **Light and sky.** Sky, environment light, tone mapping, fog, the finishing passes, the per-phase exposure, and night readability tuning. The texture worker and cache are built here too.
2. **The base.** Houses, trees, grass, wildflowers, paths, fields, pen, forest, campfire and cage.
3. **The maze.** It starts with a **throwaway mockup** of a corridor at afternoon, dusk and night, like the base mockups, for the user to approve before the real build. The mockups only glimpse the maze, and the maze is most of what a player sees. Then: walls, caps, floors, near detail, mist and grinding dust.
4. **People.** Option 4 and blinking.
5. **Husks and the final night tuning.** It starts with a throwaway mockup of the Husks at night for the user to approve. Then a full readability and performance pass on all presets and devices.

## 9. Fitting with the living-maze work

**The user's decision (revised 2026-11-26): start now, in parallel with the story session**, which is building living-maze Phases 3 and 4 and changing the save format. The two sessions talk to each other so their work queues instead of colliding ("he is doing the story and changing format; you change UI/UX").

- **Where:** this work happens in its own worktree, `.worktrees/gfx`, on branch `gfx/real-world`, cut from `design/the-living-maze`. It never touches the main checkout or the story session's lanes.
- **New files first.** As much as possible lands in new files the story session never edits: `src/render/gfx/` (sky, post-processing, texture worker), pure modules for presets, the Auto verdict and keep-smooth, the Graphics menu, the benchmark page, and their tests.
- **Graphics settings get their own storage key**, `shiftwall.graphics.v1`, read once from the old `quality` field in `shiftwall.settings.v1` on first start. That keeps this work out of `save.ts` and the story session's format changes. The old `quality` field is left alone until the story session agrees to retire it.
- **Hot files** (edited by both): `main.ts`, `render/scene.ts`, `render/quality.ts`, `game/Game.ts`, `game/nightFlow.ts`, `game/runControl.ts`, `ui/menus.ts`, `ui/styles.css`; and in later stages the render builders (`base.ts`, `maze.ts`, `characters.ts`, `people.ts`, `husk.ts`, `textures.ts`, `sky.ts`, `props.ts`, `landmarks.ts`, `crops.ts`, `animals.ts`). For each one, the graphics session asks the story session for a quiet window, lands its change as one small commit rebased on the story session's latest tip with the full test suite passing, and merges only with the story session's OK. It messages before touching a hot file and after every merge.
- **Agreed with the story session (2026-11-26):**
  - Only the story session merges into `design/the-living-maze`. The graphics session sends it a branch and SHA, and it merges at a quiet point after its full test gate.
  - Nobody merges to `main` or pushes.
  - Safe to edit now: `main.ts`, `render/scene.ts`, `render/quality.ts`, `game/nightFlow.ts`, `game/runControl.ts`, `ui/menus.ts`, and `ui/styles.css` outside the `.dialogue-*` rules. Phase 4 edits most of these later, so land those hooks early.
  - `Game.ts` waits for the story session's lane AB merge, with hooks kept to a couple of call sites.
  - `render/base.ts` waits for Phase 3's T10 (the runners' board) to land.
  - **Never read, overwrite or clear localStorage save slots 1 and 2** (the user's rule). Browser tests use slot 3 and remove only keys this work created.
- **Keeping small hooks small:** changes to hot files are thin calls into the new modules, so the story session's diffs and ours rarely meet on the same lines.
- This graphics work rewrites how things are drawn, not where they are or what they do. Positions, footprints, roles, the clock and the save data come from the living-maze code.
- Things Phases 3 and 4 add while this work runs (§5.8) are restyled in the stage that covers their place. If the stage has already landed, the story session builds them with the new materials. The graphics session hands over a short "how to build in the new look" note when stage 1 lands.

## 10. What is left to the builder

- Every shader parameter, painter setting and texture size beyond §6.1's starting points, tuned against the reference images.
- The exact geometry of houses, trees, ivy and Husks, within §5's rules.
- The grass tiling and fade scheme, the chunk detail streaming, and the levels of detail.
- The test scene's contents and timing method, and the headroom threshold.
- The IndexedDB cache format and versioning.
- Whether settings for not-yet-built effects are hidden or inert during stage 0.
- The wording of messages and notices, in the game's plain voice.

## 11. Verification

- **Unit tests** (Node) for the pure parts: graphics settings reading the old `quality` field, preset resolution and Custom, the chip classification, the test verdict from timings, the keep-it-smooth stepping order with Undo and caps, the crash-safe start flag, seeded eye colours and blink timing.
- **Render tests** for the builders: geometry is finite (no NaN; the mockup hit this), materials are present per role, the face attaches to the Head bone, and the counts of instanced detail per chunk stay within budget.
- **Visual checks:** headless Chrome screenshots of the base and a corridor at afternoon, dusk and night on Low, Medium and High, compared by eye against the reference images, and checked for readability at night.
- **Performance:** on the M5 Mac in Chrome, full screen on both the Dell monitor and the built-in screen, High holds 60 fps at noon in the base, at nightfall in the maze, and during a wall wave with 6 Husks, with dynamic resolution staying at 0.85 or above. On the floor devices, Low holds 30 fps or more in the same places. No frame over 50 ms on the benchmark path after loading.
- **Failure drills:** force a context loss with `WEBGL_lose_context` and check the recovery; simulate a crash on start and check the next start is a preset lower; run with Chrome's graphics acceleration off and check the notice and Low.

## 12. Calls I made (check these)

1. The **floor devices**: a 2017 Intel UHD 620 laptop in Chrome, and an iPhone 11 (§3).
2. The **preset table** values (§6.1), including Low having no finishing passes at all.
3. **Auto measures** and caps integrated graphics at Medium before measuring, so a desktop no longer means High (§6.4).
4. Keep-it-smooth **lowers effects but never raises them** by itself (§6.5).
5. Settings get **tabs** (Game, Controls, Graphics, Sound) (§6.2).
6. Textures are made **in a Worker and cached** in the browser, so later starts are quick (§5.3).
7. Graphics settings live under their **own storage key** (`shiftwall.graphics.v1`), so this work stays out of the save format the story session is changing (§9). *(Your answers: start now, in parallel with the story session, coordinated by messages, §9; tested on your older Windows laptop and iPhone or iPad, §3.)*
8. **Blinking** is in; talking mouths and rounder heads are out (§2).
9. Presets cap **total pixels** (1.0, 2.2, 4.0 and 8.0 M) so a large Retina or 4K monitor can't multiply the cost. The M5 target means full screen on your Dell (§3, §6.1).
10. Keep-it-smooth steps **last for the session only** and are never saved (§6.5).
11. **Everything drawn** gets the new look, including what Phases 3 and 4 add (§5.8).
12. The maze and the Husks each get a **mockup for you to approve** before they are built (§8).
