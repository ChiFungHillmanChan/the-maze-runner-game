# How to build in the new look

For the story session, when you add a prop, a scene or a set to the game. Each line says what the code does today, with the line that does it. Where a line gives a number, a test or a picture holds it.

**Quick rules:** light everything with `MeshStandardMaterial`, not `MeshBasicMaterial`. Glow needs the emissive's luminance (its colour times `emissiveIntensity`) over 2.5 in linear light (the code's own windows use an intensity of 9 to 12). Call `dimLights` once per frame, right after `applySky`, and never add or remove a light.

## Making things

1. **A surface is a `MeshStandardMaterial`, and the sky lights it.** Don't use `MeshBasicMaterial` for anything that should sit in the world's light.
   `new THREE.MeshStandardMaterial({ map, roughness, vertexColors: true })`, as `src/render/base/materials.ts:26-50` builds the base's. The sun, the sky's fill and the light from the sky (`applySky`, `src/render/sky.ts:130`) reach it with no code of yours.
2. **Colour is scene light now, not screen colour.** ACES tone mapping (`src/render/scene.ts:188`) and the phase's exposure (`Sky.exposure`, `sky.ts:21`, set at `scene.ts:281`) follow. A colour authored for the screen comes out darker and flatter.
   An unlit piece authored for the screen goes in a group named in `DISPLAY_SETS` (`src/render/gfx/unlit.ts:14`, today `'beyond'` and `'shaft'`): give your group that `name` and add the name to the list. Only a `MeshBasicMaterial` under such a group is held, once, as the group joins the scene (`scene.ts:299`) or at compile (`scene.ts:421`).
3. **To glow, an emissive must pass 2.5 after its colour.** Bloom's threshold is 2.5 in linear light (`src/render/gfx/finishPasses.ts:23`); the pixel's luminance (`emissive` colour times `emissiveIntensity`, in linear light) has to get over it. A saturated colour has a low luminance, so it needs more: the windows' `0xffa040` has a luminance of about 0.5, so at `emissiveIntensity` 4 it reaches only about 2 and does not glow. The code's own value is 9 at dusk and 12 at night (`src/render/base/pure/glow.ts:21`), and the mockup's lamps and windows run about 4 to 12 on lighter colours. Under 2.5 the surface is lit, not glowing. Glow is Medium and up; Low draws straight to the screen with no bloom.
4. **Soft corner shadows read the depth the scene drew.** The plan's `skipsAO` does not exist (R3-2): the AO takes the scene target's depth texture (`src/render/gfx/finish.ts:682-686`). So:
   - a thing that writes no depth (`depthWrite: false`: additive glows, mist, smoke, path edges) is not in it (`src/render/props.ts:102`, `src/render/base/fire.ts:384`, `src/render/maze/mist.ts:91`). The wall's AO still darkens the pixel behind such a thing; only the bright-pixel fade below limits that;
   - `transparent: true` alone does not take a thing out, and an alpha-tested card writes depth, so it gets the soft shadows;
   - the combine fades the shadows out on bright pixels, none above luma 8 and part of them from 3 (`src/render/gfx/finishPasses.ts:119`), so a strong glow is not darkened;
   - `userData.noAO = true` is set on the sky's dome, stars and moon (`skyDome.ts:239`), but nothing reads it. To keep a thing out, set `depthWrite = false`.
5. **Keep the number of lights fixed.** three.js recompiles every material when the count changes, so a new light is in the scene from the start, at intensity 0, and you set its intensity. The lantern pattern: `src/render/scene.ts:330-339`; the trap's light, `src/render/storyProps.ts:220-234`. Never make a light visible or invisible.

## Light and time

6. **A story scene's dark is `dimLights(level)`** (`scene.ts:379-391`). It dims the sun, the sky's fill, the fog's colour, the sky dome with its stars and moon, and the light from the sky, all by one factor with a floor of 5 % (`STORY_DARK_FLOOR`, `scene.ts:110`). It does not dim emissives, the lantern, or a `DISPLAY_SETS` piece. **Call it once per frame, after `applySky`** (`src/game/Game.ts:875`). It multiplies the sun, the fill and the light from the sky in (`hemi.intensity *= k`, `sun.intensity *= k`, `environmentIntensity *= k`, `scene.ts:382-390`), and only `applySky` sets those afresh each frame. Called twice in a frame, or with no `applySky` before it, the lights get k squared. Only `lightShare.dim`, the fog's colour and the dome are written from the sky, and so can't compound.
7. **Light for a fixed moment is `skyAt(thatTimePoint)` into `applySky`,** as the ending does (`src/game/Game.ts:873-874`): `const sky = skyAt(this.beyondShown ? ENDING_LIGHT : tp), look = skyView(sky);` then `applySky(sky, this.view.lights, scene, look.background);` (`ENDING_LIGHT` is `Game.ts:85`; `skyAt` is `sky.ts:100`). `ENDING_LIGHT` is day 1, `'day'`, t 0, the MORNING look.
8. **Sky things draw at `renderOrder` −3 (the dome) and −2 (the stars and the moon)** (`src/render/gfx/skyDome.ts:29-30`). A set's own sky uses −1 or above, as the ending's dawn sky does (`src/render/beyond.ts:116`).

## Making textures

9. **A new painted texture is a texture set, plus a bump of `PAINT_VERSION`.** `painters.ts` holds only the seven legacy names; a set is a `TexelSet` in its family's file under `src/render/gfx/paint/` (the Husk's are `huskSets.ts`), spread into `SETS` at `paint/sets.ts:40`. A change to any painted bytes bumps `PAINT_VERSION` (`src/render/gfx/painters.ts:13`, now 3), or the browser's cache serves the old ones. A set the game draws, which page start paints, is listed in `DRAWN_SETS` (`paint/sets.ts:62`: today the people's; stage 2 Task 13 adds the base's).

## Rules you must hold (each with its number)

10. **The core-green rule (the story session's C4).** A Husk's core, the Husk's or the story prop's, averages G ≥ 1.1 × R and G ≥ 1.2 × B over its disc at night, from 10 m out, on Low and High. Both cores use `emissiveIntensity` 1.3 (`husk.ts:131`, `storyProps.ts:227`), and the margin is thin (Medium reads G/R 1.102). Don't raise either alone.
11. **The ending guard.** After any change to the grade, bloom, ACES, exposure or MORNING, re-shoot `ending` (`node scripts/shots.mjs --presets medium,high --only ending --out <dir>`). The sun's core, 4 × 4 at 1842,688, must read every channel ≥ 250, and the halo at 2083,672 must read ≥ 0.915, on Medium and High.
12. **R8-7: dusk never brightens on its way to night.** From EVENING through DUSK, EMBER, GLOAM and MOONSET to the settled night (night 12 s), no frame mean may rise, and no frame before the settled night may be darker than it. Both count only past the tolerance: more than 3 % and more than 1/255 (one display level). Part A of it is open: see the hand-off's "Open" list (the corridor from EVENING to dusk 12 s).
13. **The night's −15 % bound is brightness, not frame time.** The night views must read no more than 15 % darker than today's, and no more than 10 % brighter: that is Task 8's table (R8-1, R8-1b), measured on Low and High with the shots tool. Frame times have their own figures, in the stage 1b numbers doc.
