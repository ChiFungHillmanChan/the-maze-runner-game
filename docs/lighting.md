# Lighting the maze

The same Three.js scene runs in the browser and in the offline game. WebGL draws the picture on every preset. The expensive room lighting is calculated when building the assets. When the maze changes, the game recalculates the light near the changed walls.

## Tuning the picture

The sky and fogged surfaces share a gradient in linear light. The camera-relative direction is interpolated across each face and normalized per pixel. In daylight a shallow band of warm mist near the ground gives way to blue skylight above the roofs. It fades into the dawn and dusk colours as the air thickens. The fog distance, grey zone and night transition are unchanged. The sky continues the outline of the yard walls past the far plane and softens the air above their rim. Cloud edges and shaded folds reuse the existing density samples. Low skips the cloud noise. The environment used for reflections keeps its original sky.

Compare `dawn-east`, `dusk-west` and `yard-dusk-tops` with `gate-dusk` in the shot runner. Check both presets, including a view from outside the yard looking in. The `seat-close` and `coat-close` views show sawn wood and cloth at arm's length. Their shape is built into the meshes. The low sun catches the edges without a cloth simulation or extra lighting pass.

- **Low** keeps the room colours, shading under furniture, nearby character contact shadows and indirect light between maze walls. This is the phone starting point.
- **Medium** adds the High effects setting, including material detail, highlights and shafts of light at room openings. The colour pass lifts cool fill in shadow and rolls off bright daylight before tone mapping. The added grade fades out by dusk and follows story dimming.
- **High** combines High effects and Far detail for directional sky reflections in damp paving and scattering in low sun. **Ultra** strengthens the sun glint and raises the existing shadow and resolution budgets. Custom settings can mix these controls.
- **Detailed skylight (WebGPU)** under Settings → Graphics is optional on supported devices. It lasts for this session. The same option can be requested with `?webgpu=1`. A 48-direction compute pass estimates sky visibility for the maze. Moving through a corridor does not dispatch it again. The game keeps drawing the CPU estimate while waiting for a changed layout. Turning it off releases the GPU job. A missing adapter or failed job leaves CPU lighting available.

The wet floor reflects the environment and the visible strip of sky. With High effects and Far detail it also looks up the nearest wall in the reflection direction, checking up to five cells within 12 metres. The wall mask follows the same gates and slides as the maze lighting. This approximation reuses the masonry texture and cannot mirror a passing character. Low and Medium skip the wall search. The shafts approximate light passing through real openings without tracing moving objects.

Wall shadows share the contact atlas with the floor. The wall geometry and shadow shapes use the same beam and opening positions in `insideWall`. Firelight is attenuated at the edges of the hearth opening. The walls and furniture cast fixed contact shadows while the window projection varies with the sun.

## Close views

Use `stone-rake`, `stone-corner` and `stone-lantern` to check how the course edges, cracks and mineral seams catch light. Fixed wall returns shade indirect light in the corner. The floor uses the spare layout byte to find nearby wall ends without reading neighbouring cells. During No Walls the new foot shading fades with the first metre of exposed wall. Old stains stay on the flags.

Check `paving-close`, `paving-glint` and `paving-lantern` while crossing a cell boundary. Rocks and fern roots shade the paving from their actual placement. The single-channel 192 × 192 contact map covers the central nine cells and updates on cell or detail changes. It fades out between 3 and 3.9 metres. Pooled water smooths the same surface normal for direct light and reflections. The extra wall search still requires High effects and Far detail.

Compare `gate-close-lantern`, `shift-iron-day` and `shift-track` with the open gate. Both sides of a leaf carry fittings within the existing collision slab. Its mesh stops submitting the fittings inside the wall pocket. Check `hide-day`, `hide-close`, `hide-lantern`, `ivy-close`, `ivy-up` and `fern-close` for leaf spacing and the sightline into a hiding place.

Compare `portrait-shade` and `portrait-night` for the same backlit face. A broad reflection of the available sky light shapes the brow and cheeks as daylight fades. It falls away at a room probe and goes dark with the light. Check the eyelid and cheek in `portrait-eyes` and the direction of the highlights in `portrait-profile` and `portrait-beard`. The skin pattern follows each face through a blink or a turn, varies with the character palette and fades before individual spots are smaller than a pixel. The ear folds use triangles saved on the hidden halves of the eyes. At build time the hair uses vertices from straight sections of each lock for fine tapered strands. Run `npm run bake:kit` after changing the hair in `scripts/groom.ts`.

Use `hut-eaves`, `cook-eaves` and their `-dusk` variants to inspect the thatch repairs, tile ends and roof shadows. These details share the building meshes. Only fully covered wall and timber faces should be removed. Check both sides of every window and door when changing the joins.

## Landmarks and door details

Compare `statue-face` and `statue-lamp` in the same crouched pose. Inspect the cloth folds in `statue-drape` and the whole figure in `statue-dusk`. The five stone landmarks use the exit's rock maps with a lighter normal scale. The bare tree uses the existing bark set. Surface wear is painted into the merged vertices at construction. Check `fountain-day`, `fountain-lamp`, `arch-day`, `standing-stones`, `sun-day` and `tree-relic` for seams and colour shifts.

Use `vault-glyph-day`, `vault-glyph-night` and `vault-glyph-lamp` to check the recessed glass at eye level from the corridor. Both sides must show the full warning symbol. A two-texel ramp shades the bevel without adding a light. Compare `roots-grown` and `root-lamp` with `roots-burnt` for the transition from grey bark to ash. Both socket close-ups stage the burnt root required by the scene and put the original flag back afterwards.

## Rebuilding the light

Run `npm run bake:lighting` after changing the house forms, openings, large furniture, lamps or the solver. The full `npm run bake` includes this step. Keep the generated `src/render/base/irradiance.json` with its inputs. No external modelling software is needed.

The offline solver in `scripts/lighting/rooms.ts` uses patches and simplified blockers to compute three diffuse bounces. Each grid stores independent sky, lamp and hearth RGB contributions. Six huts share one grid. The game samples the results when building room meshes and interpolates at chest height for moving figures. Body and face share a sample. Contact shadows under objects come from an atlas. Nearby bodies and planted feet share one small instanced draw.

Run `npm run bake:kit` after changing the body fit, source characters or head proportions. This shapes each character in the T-pose and corrects the normals under the face for the head scale. Commit `src/render/baked/kit.bin` with those changes. Check the eye line and the shadow across the jaw in `portrait-front` and `portrait-turn`.

The same bake fits leather boots to the ankle rings and adjusts the clips for the longer soles. Both boots stay in the body draw. If the foot contact timing changes, rebuild the kit and check `dust-run` with `--query 'view=third&verifyShaders=1'`.

The maze uses a separate grid. Each cell stores four corner samples in one RGBA texel. Two diffuse transfers follow open passages. Gates, edits and sliding walls follow the game's blocking state, including the interval when a slide occupies both edges. The sun and direct shadows still follow the actual geometry. The horizon estimate changes at the blocking boundaries, so its transition can be discrete.

## Checking a change

Use a disposable browser profile with the existing screenshot tool. It exercises the actual game and writes its own test save. Use a new output directory for each run.

```sh
node scripts/shots.mjs --port 5194 --size 1280,720 --presets low,high --only cook-door,cook-prep,cook-hearth,room-cook,corridor-afternoon,corridor-night-lantern,maze-dusk,people-breakfast,base-afternoon,base-night,ivy-long-day,gate-night-5-lantern --query verifyShaders=1 --out output/playwright/lighting-review
```

For the optional compute path, use `--query 'webgpu=1&verifyShaders=1'` on a compatible device. Look for the WebGPU horizon message. Compare the same views, especially the floor under people, the daylight beside the hearth, corners of the maze and the lantern at night. Character poses and moving effects can vary.

The visibility mask changes when the eye changes cell or the blocking layout changes. It leaves moving passages open for culling and keeps occluded chunks in the sun's shadow pass, including during shader warm-up. Recesses, vine curtains and burrow marks follow the same padded cell mask. Carvings fit inside their own cells. For an eye outside the yard, every turn checks the view against reachable openings in the perimeter, including temporary cuts. This can skip buildings, trees and goats without hiding their shadows or changing lights. Crops retain their own visibility checks. Overhead and special story views bypass the mask.

Static scene and maze roots reuse world transforms until a placement changes. The No Walls sequence refreshes the affected batches as the wall level changes. The scene skips hidden people and updates their full bone hierarchy on the first visible frame. Name labels measure the screen only when a tag projects into view. A drop in submitted triangles or draw calls shows less scene work. Use the [device profiler](performance.md) to check frame intervals and sustained play separately.
