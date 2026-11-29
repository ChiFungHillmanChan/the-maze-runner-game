# Graphics stage 1b: hand-off to stages 2, 3 and 5

Stage 1b, the sky, the light and the finishing passes, is on `gfx/real-world`. It is **not merged into `design/the-living-maze`**. The story session merges once: all of `gfx/real-world` into design, after this hand-off and the final review of stage 1b. Nothing here was merged by an agent.

- **The build story:** how to build in the new look is `2026-11-27-graphics-new-look-howto.md`, next to this file. The numbers against stage 0 are `2026-11-27-graphics-stage1b-numbers.md`. The device sheet is `2026-11-27-graphics-device-checklist.md`.
- **Written at** `gfx/real-world` d47c702 (Task 10's merge). The tasks still to land are named under "In flight".
- **Stage 4 (the people)** is the story session's own, with its own hand-off (`2026-11-28-graphics-stage4-handoff.md`). It is in `gfx/real-world`, and is not repeated here.

## What landed

| Task | What | Where it is |
|---|---|---|
| 0 | An Auto record from another graphics chip never draws above today's guess; the kit decode yields every 6 ms of work, not every step | e329a82, 27b0e38 |
| 1 | The shots tool and today's look on record (`scripts/shots.mjs`, `src/dev/shots.ts`) | 1e298c7, f6742c7, 08ebdd2 |
| 2 | The draw route (`Finish`), the scene target, and Smoothing that applies at once; fog mixed in display space | ccafdf3, 73c14cd |
| 2b | The plan's Task 12: Game draws and compiles through the scene kit, so the render wraps are gone. There is no separate Task 12 | 70be5e2 |
| 7 | Textures painted in a worker and cached in the browser (IndexedDB `shiftwall-textures`) | 44bee71 |
| 4 | A physical sky with clouds, stars and moon; fog first; ACES with an exposure per phase | 9af4b1e |
| 9 (A) | Phase 4 fitted to the new look: the dust takes the drawn fog; the texture worker outlasts a blocked page | 61e8f09 |
| 3 | Soft corner shadows (GTAO), Glow & colour (bloom and grade), the shadow pass warmed at the start | 92bf225 |
| 4b | The Graphics menu greys out what a device can't draw; keep-smooth skips it | 39084cb |
| 5 | Light from the sky: the environment baked live where cheap, held where not; daylight ambients as a fill | 71645a2 |
| 9 (B) | The night shaft, core prop, vault glyph and exit in the shots tool; the ending's sun keeps a bright core on the scene target | 954ad68 |
| 6 | The first-start graphics test draws the new look, each preset through its own passes and smoothing | 4c10598 |
| 10 | Stage 1b measured against stage 0: the numbers doc and the device rows | d47c702 |
| mini-lanes | surfr (paced uploads off screen) ec02611; wkr (a slow paint worker comes back) 6eb5585; opq (the picture on screen is opaque) a2af8cb; term (faces stop shadowing themselves, `TERMINATOR_K` 5; cost: a slightly flatter neck shadow) 318c868; term-face (a shared terminator; the face layer's lids and nose; cost: the faint hatch stays until the user calls it) 7103d1a; jank (the title never stalls) 08397bb; audio-defer (the story session's) 53c3463; autostamp (Auto's record carries the look it measured, `PROBE_LOOK`) 4dc7880 | as listed |
| stage 2, where it touches 1b | Task 12, the scene hooks (7c6daa4), and Task 12b, the grass and a pine in the first-start test (38f43be) | as listed |
| 8 | A night that reads: the night and dusk's fills, the lantern held at its night strength, the night fog's tail, and the Husk's core green from 10 m. Its lane commits are fc8189e, 6f57187, 84c6dcc, 262de6d, f7690f9, 02710fc, bfd74c5, 6bff193, fc541ed, 58650b5, 2002915 and e2a03bb, met with `gfx/real-world` at a2a62bf | 95e5747 |

**In flight, not landed:**
- **cachew,** the texture cache moving into the paint worker, so the main thread holds no clone of 15.7 MB.

**What Task 8 landed (its rulings, as final):**
- **The night:** NIGHT sun 1.6, ambient 0.68, env 2.45, exposure 0.97, fog colour 0x1e2a48. DUSK ambient 1.55, env 0.68, exposure 0.48. MOONSET follows NIGHT, with its env at 0.15 and its ambient at 1.33. GLOAM ambient 0.86, EMBER 0.8. Fog's share left at the far plane is 0.05 by day and 0.12 at night (fog far 25 or less), linear between.
- **The lantern:** intensity 12 (only while lit), multiplied by the night's exposure over the frame's, so it holds its night strength on screen through dusk (2002915).
- **The night's fog tail** (02710fc): `fogFactor` is lifted to 1 by `smoothstep(1.85, 2.03, density × depth)`, so a Husk's core fades out between 31.8 m and 34.85 m at night, with no pop.
- **The Husk's core** stays at emissive 1.3 and `CORE_LIGHT` 3.0 (e2a03bb), matching the story prop's core.
- **The pages' night glow** gain is 0.34, so a page glow over a dark wall at night reads as Low's does within 0.05 luma.
- **The bounds** the night had to meet, on Low and High, against today (73c14cd): no night view more than 15 % darker or 10 % brighter, and the lantern's lift within 10 % of today's ratio. Every bound passes on Low and High, except what the story session accepted or carried: those are the rows marked "the story session's call" in the rulings below, R8-7 Part A and the dawn, under "Open".

## Every ruling, with its cost if wrong

| Ruling | Why | Cost if wrong |
|---|---|---|
| The mockup's bloom threshold, 2.5, is kept (R3-3) | Look C's own value | Stage 1's glow is subtle: it shows on the sun and moon only, until stage 2's windows, lamps and fire pass it |
| The game's 25 m night fog outranks the mockup's far walls | Spec §5.1 keeps today's fog rules | The night shows less far |
| The light from the sky is held (two maps, swapped where it is lowest) on weak GPUs, and always on Low and where no half-float targets (R5-3, R5-9, R5-10) | "Never burn weak machines" | Low's light changes only at the sun and moon hand-over, with no live sun-angle tint |
| Held light follows the sky's brightness through a pure twin (R5-8) | A held map must not pop or brighten | The twin drifts from live by a few per cent |
| Routes are a per-renderer list, the newest active, an undo removing its own (R2-1) | Out-of-order run disposal and the probe both work | More code than a single slot |
| Fog first: fog mixes in linear light before tone mapping on both routes, and `fogParity` is gone (R4-A1) | Low and Medium+ are equal by construction | A hazier day (`FOG_LEFT_AT_FAR` is tunable); the dimmed story scenes were re-looked |
| Devices without half-float targets draw direct, whatever the preset (R4-A2) | An 8-bit target clips before ACES | Smoothing has no effect there; the menu greys the row (Task 4b) |
| `dimLights` also dims the fog colour, the sky dome and the light from the sky by the same factor (R4-A3, R5-2) | The story's dark stays dark, not black | A story scene's dark is a little deeper than the lights alone gave |
| AO reads the scene target's depth; no second scene draw, no `skipsAO` (R3-2) | The README's 250-draw-call line | AO is a little rougher at edges; the prepass is the documented fallback. It differs from the plan's text: see the how-to's line 4 |
| AO's values 0.5 / 8 / 8 (R3-14); its strength goes with the light share squared, as the vignette does (R3-17, 8d1f04c) | The 60 fps High budget; the lantern must not be darkened | Slightly softer AO; no contact shadows at night on High |
| The grade is neutral in the dark: contrast lifts only above its pivot (R3-4) | A Husk must be as easy to see on Medium+ as on Low | None known |
| The shadow warm is a generic module in the compile path, not hooks in Game or people (R3-15) | No hot story files | A few extra depth programs at load |
| Page glows get a fixed night gain from the Sky on the scene target only (R4-A14) | Pages are hidden on purpose, so no preset may find them more easily | Pages are a touch easier to spot on Medium+ than at 0.18, at Low's level |
| R6-4: the first-start test measures through the new look, and its verdict's 12 ms and pixel budgets stay | Measure, don't retune: the safe direction for weak machines | The new look's times rise, so Auto moves toward lower presets |
| R6-7: the test scene is calibrated, not the verdict | A test 2x pessimistic is as wrong as an optimistic one, and would push a machine that can run Medium down to Low | Auto's picks shift with the scene |
| R6-8: the yardstick is the game's own views timed the probe's way, not `bench.sh`'s wall clock | The two compare unlike things; no scene change could reach R6-7's band on the wall clock | The laptop's pick is one preset off, if the test under-prices the game there |
| R6-9: no scene change; the calibration is re-run when the new content is in the game's views, on one statistic, 5 or more alternating pairs, load under 8 | The first evidence was too thin and mixed statistics | One more calibration pass, and under-pricing Medium is the failure the user can't forgive (Medium reads 0.93x: see "Open") |
| The game's frame is cleared to alpha 1 at the end of each screen draw (opq) | No draw call or program, and it covers every route | One full-screen alpha write per frame (not measured on the iPad) |
| Night rule: a rise counts only if it is more than 3 % and more than 1/255 (the nightfall rule, R8-7) | A one-level rise is quantisation | A faint lift at nightfall in the corridor |
| DUSK is a lever: ambient, env and exposure only (R8-5); MOONSET, GLOAM and EMBER's fills are lifted for R8-7 | A player sees a brightening dusk, or a black gloam before a brighter night, as bugs | A re-tune of four presets' ambient and env |
| **The story session's call:** the Husk's core stays at emissive 1.3 | The highest value at which the core's disc holds G ≥ 1.1 R and G ≥ 1.2 B from 10 m out, and the story prop's own | The margin is 0.4 to 1.1 % at 10 m; another GPU could land under it |
| **The story session's call:** the wall wash at 10 m is accepted at −14.3 % (Low) and −15.0 % (High) | `CORE_LIGHT` is at its 3.0 cap; about 3.55 would reach −10 % | A Husk lights the wall round a corner a little less than today |
| **The story session's call:** the lantern's floor pool at dusk 20 s is accepted at −19 / −16 %, and at GLOAM at −11 / −12 % | ACES's slope at dusk's brighter base, which a multiply can't undo; over the whole frame it is within −8 % | The pool the lantern throws at dusk is a little smaller than at night |
| **The story session's call:** story-dark and story-dark-night get no lift (story-dark −71 % against today; the night one is black, 0.0004 against 0.0544) | They force every scene light to 0, which no scene plays; the real dim cues are the shaft (0.08), `firstNight`'s 0.6 dip (0.2 s) and `dawnSafe` / `dawnLost` (0.3 / 0.25, at dawn) | A story scene's dark is darker than today's on the scenes that do dim; `people-scream` (the 0.6 dip) is shot to show the people still read |
| **The story session's call:** EMBER is kept at −33 % / −58 % against today (R8-5 freezes it), on this condition: on Low the burrow's rim stays visible and the floor's lines read near the player. If Low loses the burrow, the burrow is lifted (a story-prop light or its emissive), not the preset | EMBER still reads as the red warning it is | The gate and burrow frames at EMBER are darker than today's; Low was checked (`ember-burrow`) and needed no prop light |
| **The story session's call:** the High burn scene's core bloom is accepted (173 px at 0.6 luma or more, twice today's width; the white core is the same 85 px) | Bloom is the glow; the core still reads as a core | A wider halo on High's burning Husk |
| **The story session's call:** vault-glyph-night is accepted at +14 to +16 % brighter than today (p10 +27 %) | It is not one of R8-1b's capped views | The vault's glyph is easier to see at night |
| **The story session's call:** dusk on live env is accepted at −15.1 % (corridor-dusk p10) and −15.5 to −15.9 % (base-dusk p10) with a frozen clock and a freshly baked map, against the −15 % bound; the views as the tool shoots them pass | The bound is missed by under a point, on one condition of the bake | Dusk's shadows are a little darker than the bound on Medium and High |
| **The story session's call:** base-night p10 is re-based on the merged content | Measured on the merged content, p10 is −20.3 % (Low), −14.6 % (Medium) and −15.6 % (High) against today, a miss. The drop is the villagers' dark hair (stage 4), not light: the 6 x 6 split puts it in two cells, and before the merge the deltas were −14.1 / −9.4 % (Low / High). The re-based figures are −14.1 / −7.8 / −9.4 %: they carry the pre-merge delta across by a content factor of 0.938, an estimate | The factor depends on the light (−33 % under 1b's light, −6 to −7 % under Task 8's), so the pass is an estimate until base-night is re-measured when c62e15a's shadows meet the lane; a later change of attire moves it again |
| The ending's mean is −0.0049 and Medium's base-afternoon p10 is +0.0075, both accepted by the story session | The sun (3b) and the content | None known |
| The ending sun's core carries its own gain, `SUN_CORE_GAIN` 4.5 (`beyond.ts:47`), applied through the display hold's `DISPLAY_GAIN` define (Task 9) | Without it the core is 251 against 250 by one 8-bit step | A sun that reads white by one step; the ending guard watches it |
| The paint worker's cache keys hold `PAINT_VERSION`; textures fall back to this thread in slices of 8 ms or less | A browser with no worker, or no storage, still plays | A private window repaints each start |
| The design merge is one merge, after the final review | Stage 2 and 3's merged work is dormant in play; shared infrastructure goes in whole | A larger single diff for the story session to read |

## Carried

**Into stage 2:**
- **The PBR painters and Texture quality** (sets in `src/render/gfx/paint/`, the Texture quality setting): painted by Tasks 2a, 4, 5, and followed in play by Task 12's `followTextureQuality`. Their visible use is Task 13's swap in `base.ts`.
- **Windows, lamps and fire that pass the glow threshold:** the windows and lamps (`windowGlow`, 9 at dusk and 12 at night) are in; the swap in `base.ts` (Task 13) is what shows them.
- **Mist for Fog, smoke & fireflies:** built in Task 10; shown by Task 13.
- **Task 13's calibration (R6-9):** re-run Auto's test against the game's views with the grass, trees and fire in them, timed the test's way, with the same statistic on both sides, at least 5 alternating pairs at a load under 8, and Medium judged as strictly as High (the 1.0 to 1.3x band). If Medium's test reads under 1.0x, a layer of alpha-tested cards and one blended sheet joins the test's scene before Auto ships. Save each view's raw frame times.
- **Task 13/14 grow `DRAWN_SETS`:** `surfaces.ts` withdraws and re-asks a set whose key is the same at both qualities, and loses its queue place. Skip the withdraw when the keys match.
- **M8** (recompile hidden materials after a restored context) and **M13** (a loading cover that waits for the compile) need `Game.ts`, and stay carried from stage 0. Ask the story session first.

**Into stage 3:**
- **Task 13, Auto's test corridor:** R6-9's calibration again, with the corridor's cards.
- **Task 15, the corridor's fog at low sun:** R8-7 Part A (see "Open"). Also dusk's colours: corridor-dusk reads a saturated brick red against the mockup's cool violet shade, and base-dusk a salmon haze against the blue zenith. R8-5 locks them for 1b.
- **Task 16 and every later stage:** the ending guard (the how-to's line 11).

**Into stage 5:**
- **Part B's night pass:** dawn 3 s is brighter, base +9 to +11 % and corridor +44 %, because MOONSET sits at the night's level. Accepted: dawn is not a night view.
- **Task 9's scream picture:** the dip view stays scratch.

**Into stage 4 / the story session:**
- The `audio.ts` proposal (build the sound graph one task after the gesture) went to its owner. The audio-defer lane has since landed it; the tap's task is now made of the `AudioContext` itself.
- The face's faint hatch at 1:1 to x3, after term-face (k5 residue), goes to the user as a small optional call with crops.
- **The heap saw-tooth** (Task 10's carry 5): landed with the story session's lane/perf-start (b087922). `edgeCenterInto` in `core/grid.ts` fills a scratch point, and `core/wallBoxes.ts`'s `shiftWallCenter` and `gateLeafCenter` use it. Those are what ran every frame (4326 calls, about 26,000 objects), since collision calls them every step; `maze.ts` builds with `edgeCenter` once and is untouched. Still allocating each frame, to stage 3 Task 14: `shiftWallCenter`'s returned `{x, z}` (2159 a frame), `shiftPoseAt`'s new `Float32Array` (`timeline.ts:42`, about 8.6 KB a frame), `locksAt`'s arrays, and `applyPoses`' two `forEach` closures.
- **`new AudioContext()` left the tap's task** (Task 10's carry 6): landed with lane/perf-start (b087922). `AudioEngine.prewarm()` is the first step of `WARM_ALL` at idle after load, and the tap only resumes; for up to 250 ms while that resume settles, one-shots count the context as running. Desktop Chrome now logs "AudioContext was not allowed to start" at idle: expected, a warning. **Resolved, and kept** (the story session's measurement and ruling): the tap's task went from 79 to 105 ms to 0.1 to 0.3 ms; the cost is now one idle task of 79 to 88 ms on the title; the resume settles 35 to 41 ms after the tap, inside the 250 ms window. The prewarm never runs while the graphics test measures (`warmWhenIdle`'s busy test is `flow.testing`, in `main.ts`), so Auto's verdict can't take it. On the title it can show only as a late hover, so the device sheet's laptop step 38 hovers the title's buttons 1 to 2 s in: the highlight may lag once, and must never freeze for longer than New Game used to.
- **Pin the Husk core's emissive equal to `storyProps`' core** (Task 8's deferred minor; both are 1.3 and nothing pins them): to stage 5 Task 8. Its pinned disc test already reads `storyProps`' own material.

**Deferred minors** (small, none blocking; the final review triages them):
- **Task 0:** a kit slice can overrun `KIT_SLICE_MS` by one step (1.3 ms on the M5; the floor laptop's figure comes from the device check). No test of the menu or card with a foreign record.
- **Task 1:** the ending's anchors mirror `story/beats/final.ts`'s private `exitSites` by hand. `--query bench=1` would run the bench. A corrupt `luma.json` throws. `filmScene`'s catch leaves `cut.play` queued after a 60 s gate block. Skip handling in `shots.mjs` has no unit test.
- **Task 2:** every draw in a frame must share a frame number (done in Task 12's R12-8). Finish's bind and plan don't stack like routes. A compile routed by the target scene is untested.
- **Task 2b:** a pass that forgets `numbered()` silently reuses frame + 1. A compile still counts a frame. The commit subject differs from the brief. One step of the R12-5 test can't fail. `SceneKit.compile`'s doc says its fallback twice.
- **Task 3:** the R3-12 guard covers `_fsQuad` only. The dead 8-bit target branch in `finish.ts` `make()`. The step drill's ao and undo no longer exercise AO at base-dusk. The scoped warm keys on material identity. The lowFirst test doesn't isolate `make()`. (Fixed in the final review's wave: a throw in the deferred warm's `.then` was an unhandled rejection, and nothing tested a context lost between the compile and the warm.) The deferred warm adds 1 to `info.render.frame` between frames.
- **Task 4:** scene hooks are thicker than thin calls. The night clouds curve about 156 degrees over a night. The moon is additive, so clouds show through its disc.
- **Task 4b:** the greyed rows use native `disabled`, so keyboard and screen-reader users can't reach the row to hear why (consider `aria-disabled`). A disabled row's stored "On" still reads `aria-pressed`. No menu test of a preset click on a float-less device.
- **Task 5:** on a live restore frame the `envKey` is short-circuited, so one extra live bake (8 ms or less) can follow a restore. `SKY_LIGHT_MS` runs on real time.
- **Task 7:** the ivy crown is one 1.34 ms unit. Callbacks from ended runs upload onto disposed textures. The purity guard doesn't follow imports. Test-order dependence on the session bank. `textureBank.ts` mixes four concerns. Untested IndexedDB edge paths. Two 6 ms slices 0.5 ms apart on an idle title. A context restore resets the draw counter.
- **term:** `THREE_DIR_OFFSET`, `BODY_DIR_OFFSET` and `bodyTerminator` are file-private; the offset is linear in 1 − N·L, so a very thin occluder over a 55 degree surface could be lost. **term-face:** `terminator.ts:16`'s comment refers to a face-only k that is not built; reword at the next touch.
- **jank:** on a lost context `warmEnv` returns undefined and the test goes on as if warm. A context lost between the `lost()` check and the draw consumes that kind's `drawn`. (Closed: `WARM_ALL`'s type, fixed with lane/perf-start, b087922. Fixed in the final review's wave: the probe's stage-2 call now awaits the last step; Part 1's compiles are heard when a later one throws; `envLight.ts`'s doc now says only the graphics test asks again after a restore.)
- **Task 10:** the moon step lacks "look up". The first bake's timing is 0.8 s against 0.2 s after the build, unreconciled. The dusk pass rests on one run. The kit sizes are in the doc but not the report. (Closed: the audio-defer "7 to 11 ms" inference, superseded by the story session's measurement, above. Fixed in the final review's wave: checklist step 23's Esc clause; Low's pass line, which now says that at 30 to 44 fps Low has nothing to turn down and should show no message.) The calibration's statistic should be labelled "median" against "all frames". "The people's share is none" leans on noisy High rounds.
- **Stale comments and docs:** `SceneKit.compile`'s doc says its fallback twice, and `terminator.ts:16`'s comment (term-face, above); both are in the story session's files, for the next touch. (Fixed in the final review's wave: `skyDome.ts`'s header, `unlit.ts`'s note on `beyond.ts`, the stage 1b plan's Task 9 `DISPLAY_GAIN`, Task 4's held-fog test, and the how-to's line numbers, now with a symbol beside each.)

## Open

- **R8-7 Part A: the corridor brightens +20–29 % from EVENING to dusk 12 s on Medium and High (about 5/255). Re-judged under the canyon light in stage 3 Task 15; it must be fixed, or re-ruled by the story session, before stage 3's corridor light reaches design.** On Low the rise is +5 % (+1.22/255).
- **base-night is re-measured after the people's shadows (c62e15a) merge.** Measured on the merged content, its p10 is −20.3 % (Low), −14.6 % (Medium) and −15.6 % (High) against today. The story session's ruling re-bases it to −14.1 / −7.8 / −9.4 %, with the 6 x 6 split and the pre-merge −14.1 / −9.4 % beside it. The re-base carries the pre-merge delta across by a content factor of 0.938, an estimate, and the factor depends on the light (−33 % under 1b's light, −6 to −7 % under Task 8's), so it is re-measured when c62e15a's shadows meet it. Task 8's lane lacks c62e15a, which has every person cast a shadow on High, so base-night moves again when the lane meets it.
- **Low base-night p10 sits at the re-based −14.1 %** (the pre-merge delta carried across, above), 0.9 points inside the bound. **The core-green margin is thin:** Medium's G/R is 1.102, and High's and Low's 10 m margin is 0.4 to 1.1 %. Another GPU could land under it; an emissive of 1.2 for both cores (the story session's option) would buy margin, at a little Husk brightness.
- **Medium's Auto calibration reads 0.93x** (R6-9; its three quiet pairs 0.54, 0.95 and 0.93; High reads 1.28x), carried to stage 2 Task 13.
- **Low base-dusk is at its line:** +10.5 % by median over nine rounds against A's Low, −1.3 % by mean. The people's share is 2.3 % or less. The Windows laptop's Low row decides.
- **The ending guard passes at Task 8's final head (e2a03bb),** re-shot because the fog tail, the sky constants and the lantern multiply came after its last shot. On Medium and High the sun's core (4 x 4 at 1842,688) reads 255/255/251, and the halo (2083,672) reads 0.9578 on Medium and 0.9574 on High. Against 954ad68, Medium and Low are pixel-identical, and High with the env held differs on 0.135 % of pixels, by at most 1/255.
- **The committed `ending` view is a day clock, so it can't show the lit-lantern ending** (to the final review). In the game, after a night win with the lantern lit, the lantern runs at 13.694 under MORNING's exposure. A scratch view showed the frame +0.3 % (near grass only) and the guard unmoved. Add a guarded view only if the lit ending should be guarded.
- **Dawn 3 s is brighter** (base +9 to +11 %, corridor +44 %), carried to stage 5 Part B.
- **The run's first live light bake is 35 to 39 ms,** about 0.2 s after the build, in the start and not in a dusk. Split the bake if the laptop shows it.
- **The uncapped start settles 540 to 900 ms after stage 0's.** It is one GPU wait as the painted textures go up, and not the people's. With vsync it is within 82 ms. It is not a target miss under the bench's rule.
- **Two small corridor rises** (EMBER to dusk 50 s, +4.4 to +5.4 %, about 0.6/255; GLOAM to dusk 56.8 s, +2.2 %) pass R8-7 only because they stay under one display level.
- **Task 8's moonrise** (night 0 to 6 s) is level in the numbers: MOONSET 0.0431 to night 12 s 0.0423 in the corridor. The devices judge it.

## Device results still owed

The user runs the sheet on the older Windows laptop and the iPhone or iPad (`2026-11-27-graphics-device-checklist.md`). Its numbers set what is still open:
- **The Windows laptop's Low row:** whether Low holds 30 fps or more in the base, at dusk and at night, and whether it sits under the +10 % line.
- **Auto's pick holds in play** on the laptop and the iPad (R6-8): the counter at 30 or more when Auto picked Low, and 45 or more when it picked Medium or High. If Medium is picked and does not hold, the test under-prices Medium there: raise its overdraw for every preset, and re-pin.
- **The first-start test on the title:** no freeze while "Testing your graphics…" shows. Keep the long-task observer on the device runs.
- **The masked alpha clear on the iPad:** time it. If it shows, the follow-up is a pre-made context with `alpha: false` handed to three (`scene.ts:185`, hot: the story session's OK), else the output pass writes alpha 1 on the passes route and the clear stays on the direct route only.
- **Dusk without a hitch, the night in a corridor, the moonrise, and the `ENV` mode** (expected `held` on the laptop): the sheet's new rows.
- **On an idle M5,** Auto should pick High. The Mac was never idle during Task 10.
- **Task 8's own device look,** the night in the corridor on both devices.

## The design merge

The story session merges once, from `gfx/real-world` into `design/the-living-maze`, after this hand-off and the final review of stage 1b. That review (the story session's, on 9bdac8b..e331cfb) found nothing Critical or Important and five Minors, all fixed in its one wave, with the deferred minors it pulled in (marked "Fixed in the final review's wave" above). The story session's two blockers stand as follows. The first, the AO's first-frame stall at base noon on High, passed in Task 10 (the worst frame after the build was the first live bake, 24.9 and 33.4 ms; the jump to noon stayed at 17.7 ms or less). The second, the night views within 15 % of today's, is settled as a pass, with base-night's p10 re-based by the story session's ruling (see "Open"). Stage 2 and 3's merged work is dormant in play: nothing outside `render/base`, `render/maze` and the dev tools imports it. Nothing here merges anything.
