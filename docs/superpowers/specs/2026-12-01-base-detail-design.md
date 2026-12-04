# The base brought to life: design

Date: 2026-12-01. Status: **approved by the owner** on 2026-12-01 ("build now"). The houses part (choice B) and the approach (choice C) were picked by the owner. The houses playback was approved ("its good"). Lines marked *(my call)* are the designer's choices, made in the owner's place.

The owner's answers on the calls (2026-12-01):

- "goats are correct";
- the night: "husk good. we might have another ending that gate dont close and husk come in. but not now". Not built here, but nothing in part 6 may assume Husks can never be in the base: a door's opening rule takes "anyone near", so a Husk could be added later;
- which work moves indoors: "all of them", every move listed in 6.9. The beta session is designing that side too, so it is told;
- the Low budget: "good"; Tripo trial and limit: "good"; the lift on the beta branch: "ok".

## Intent

The owner looked at the base and found it fake. In their words:

- "i need to add some walking effects, running, and working. as well as some details on the grass, wall, house details, board and elevator"
- "grass for farming and the food, sheep is soo fake. you can focus on the movement and 3D better"
- "the house is lack of detail, door, window cannot opened. and not like a realistic house at all. for more details like even cooking, it had to be detail like real game life. standard is like GTA or Stanley parable"
- "same as the mission board. no words and nothing look good"
- "change the husk sound to real scary roar instead of joker sound"
- On the houses: "B" (every house walk-in, huts too) "and window also can see."

The bar is **GTA or The Stanley Parable**: places that look and behave like real places, where things you'd expect to work do work, and people visibly live there. It serves the game's Steam ambition: it must "stun and wow", realistic and not "minecraft and fake", without burning weak computers.

## What the base is today (from the code, 2026-12-01, main at e057f764)

- **Houses:** each house is a closed shell on a solid 0.55 m stone plinth. Its walls are single boxes facing outward. The door is planks stuck on the front, and the glass is an opaque dark quad with a glow. There is no interior. Collision treats each footprint as one solid block. The open shelter is the only walk-in building. All houses are merged into one mesh per material slot for the whole base.
- **Duty board** (`render/base/yard.ts`, the look C board, not the legacy `render/base.ts board(k)`): two posts, a plank, and three blank papers. No words anywhere on a mesh in the game.
- **Lift:** the hatch's stone curb, two posts, a beam and a pulley disc. The `CageView` car is a box of bars with a rope.
- **People:** they walk, run and work with empty hands, a rule from the people-motion job (PR #17). Sleeping people vanish off stage "in their hut". The cook works at the cookhouse door step; no hearth is drawn.
- **Farm:** wheat is yellow cones, cabbages are icosahedrons, squash are dodecahedrons. Crops don't move in the wind. Meals and stores are numbers only; no food is ever drawn.
- **Animals:** five goats built from boxes and cones, one instanced draw, gliding round ellipses. The game's text always calls them goats (Fen's five, "the grey one, with the torn ear").
- **Footsteps:** one synthesised step for the player, on a timer, the same on every surface. People make no steps. There is no foot dust.
- **Husk scream:** two detuned saws through a distortion curve and two formants, with an 8–11 Hz waver of ±100 cents. The fast waver is what makes it sound like a cackle.
- **Night:** Husks never enter the Yard (`core/husk.ts offLimits`). The player sleeps on the shelter's bedroll.

## Goals

Seven parts, each its own PR to `main`:

1. **Husk roar:** a real, deep, scary roar replaces the synthesised scream, with the same timing.
2. **Duty board:** a good-looking village notice board with real, readable words.
3. **Lift:** a detailed working lift: frame, winch, sheave, rope, cage.
4. **Movement:** footsteps by surface for the player and people, foot dust, tools in hand while working, and carrying.
5. **Farm:** real crops that sway, food you can see, and real animated goats.
6. **Houses:** every house walk-in, with doors that swing, windows you can see through, furnished rooms, people living inside, and cooking done for real.
7. **Walls:** the huge maze walls round the base read as real, weathered stone from the base, not flat grey (owner, 2026-12-01: "yes please" to adding this part).

**Shipping order:** 1 → 2 → 3 → 7 → 4 → 5 → 6. Part 7 needs no generated models, so it goes before the parts that wait on Tripo.

## Non-goals

- No change to the night, the Husks' rules, missions, story beats, dialogue, the endings, or the people's looks (the original people stay, as the owner decided on 2026-11-30).
- No new hiding places and no new mechanics in the houses: no looting, no sleeping in huts, and the bedroll stays in the shelter.
- No first-person hands or tools: first person stays as it is.
- The Husk burning wail (`storySounds.ts` `burn`) is unchanged; only the scream is replaced.
- The shelter is unchanged.
- Nothing on `feat/forgotten-beta` or its lanes is touched.

## Anti-goals

The work fails, even if it technically works, if:

- the game runs worse on a weak computer: Low must not lose frame time beyond the budget in "Performance";
- it looks like a mix of styles: every new object must look like it belongs to one world, look C (grounded realistic);
- something already working breaks: a duty, the night, a scene, third person's rules, or saves;
- the Husk still sounds silly or comic in any form, including its fallback.

## Constraints

- **Production:** a merge to `main` deploys to the live site (Cloudflare, via GitHub Actions). Merge only green, smoke-passed work, and only on the owner's word for each PR.
- **The light count never changes in play** (R12, `render/scene.ts`): adding a three.js light recompiles every material. Room light is made in the material, not with new lights.
- **Draw-call budget:** today `BASE_CALLS_HIGH = 28` (`compose.test.ts`) counts draws plus shadow-pass calls, for the composed base and the bell only. The crops, the goats and the cage are outside it. This design keeps that meaning: what goes into the composed base raises `BASE_CALLS_HIGH`; the crops, the goats and the cage get their own pinned counts (draws plus shadow calls), each set by the part that changes them. *(my call)*
- **Third person's rules** (`docs/superpowers/specs/2026-11-30-third-person-design.md` §7 and §11) hold everywhere, including indoors. Changes to them are named in part 6.
- **Determinism:** the goats stay a pure function of time (`goatSpot`), and people's routines stay a pure function of seed and time (nothing new is saved).
- **Cover:** a crop never stands over 1 m, because sown and ripe fields hide a crouched player (`people/cover.ts`).
- **No secrets or local paths in commits.** API keys stay in `.env`, which is never committed.
- **Credits:** each new asset source is credited in `CREDITS.md`. AI-made assets are named as such, for Steam's AI disclosure.
- **The beta branch** (`feat/forgotten-beta`) edits the same base files and replaces the lift with a plank landing. Part 3 therefore improves the live game only. After each merge, the beta session is told what changed on `main`.
- **Paid tools:** Tripo had a balance of 0 on 2026-12-01. When Tripo or ElevenLabs runs out, the step that needs it stops and the owner is told ("if finished token, tell me and ill update before you continue"). Parts that don't need it carry on. The owner named no spending limit; the whole job stays within about 150 Tripo generations, and going past that is asked first. *(my call)*

## Approaches

Where the new objects (furniture, pots, food, tools, crops, animals) come from. Structure (walls, doors, windows, the board, the lift) is built in code in every approach.

- **A. All in code**, as the base is today. One consistent look, a small download, nothing to license. But furniture, food and above all animals keep the "made of boxes" look the owner rejects; a convincing animated animal in code is very hard.
- **B. Free CC0 models** (Quaternius, Poly Haven, OpenGameArt). Real shapes, and animals come rigged. But no single free set covers a hearth, pots, food and tools; mixing sources risks a jumble of styles. Quaternius's free farm pack may not even include a goat.
- **C. AI-generated models from Tripo** for the objects, in one prompted style, each cleaned and shrunk for weak computers; animals from Tripo (with its quadruped rig) or a CC0 rigged goat, whichever looks better. The Husk roar from ElevenLabs; footsteps from Earshot (non-AI, MIT). Costs: Tripo credits and a Steam AI disclosure, both already accepted in the Steam plan (D3, "AI-light ok": Tripo for base clutter, ElevenLabs for a few organic sounds).

**Picked: C** (owner, "C. use them"). It is the only approach that gives real shapes for everything the owner named, in one style.

## Shared groundwork

Three pieces are needed by more than one part. Each lands with the first part that needs it.

### G1. Sound samples (with part 1)

- **What exists:** the game plays one audio file, the base music, through the music bus, gated by the Music setting. Everything else is synthesised.
- **New: a sound-effect sample path.**
  - Files are imported with Vite's `?url`, are mono, and are levelled to one loudness, encoded as AAC `.m4a` (the format the repo already handles; the `ip-names` test already treats `.m4a` as binary).
  - They are fetched and decoded once the audio graph exists, whatever the Music setting.
  - They play through the sound bus, not the music bus, so they are never ducked as music.
  - Every buffer source is pushed to `sourceLog`, so `hushStory` cuts a story's scream as it does the synth's.
  - A sound that has not decoded yet, or failed to, falls back to code (named per sound).

### G2. Words on a mesh (with part 2)

- **What exists:** nothing draws text on a mesh. The only `CanvasTexture` (`render/textures.ts`) has a `DataTexture` fallback for tests, which run without a `document`.
- **New:** a small painter that draws text and paper shapes onto a canvas and makes a texture of it.
  - It paints only after the font it uses has loaded (`document.fonts.load`), and again if a font arrives late.
  - It repaints only when its words change, never per frame.
  - Under tests (no `document`) it gives a plain texture and records the words it would paint, so tests can check the words.
  - Fonts: EB Garamond (already shipped, Latin subset). *(my call: no new font)*

### G3. Props file and the model pipeline (with part 4)

- **What exists:** the game loads no GLB at runtime. People come from one baked file (`src/render/baked/kit.bin`, 4 MB), built by `npm run bake:kit` and decoded in small time slices at load.
- **New pipeline**, in order:
  1. **Generate** with Tripo from a written prompt per object, in one shared style line: grounded realistic, hand-crafted rustic, matte, game-ready, look C. Prompts are kept in the repo, so any object can be made again.
   - **Style target:** the houses (look C), with shapes slightly simplified and colours slightly softened, so the objects also sit with the Quaternius people who hold them. *(my call)*
   - **Trial batch first:** before the main batch, 3–5 objects (a hoe, a bowl, a stool, a bed, a goat) are made, placed in the base, and shown to the owner as screenshots. The main batch waits for the owner's yes on the style.
   - **Retries:** each object gets up to 3 generations before the best one is kept. *(my call)*
  2. **Clean** with Blender headless (installed on the build Mac): decimate to the object's triangle budget, fix the scale to metres and the origin to its base, and bake its textures into one shared atlas (2048 px; 1024 px on Low).
  3. **Bake** every object into one props file, beside `kit.bin`, with the same baking and time-sliced loading.
  4. **Keep the sources:** the cleaned source GLBs live in the repo outside `public/`, not deployed, as the people's source GLBs are.
- **Budgets:**
  - Each object has a triangle budget: small things ≤ 1,500, furniture ≤ 4,000, a goat ≤ 6,000.
  - The props file (models, atlas and goat clips together) is ≤ 8 MB on disk.
  - The file loads after the first frame. Until it arrives, the base shows as it does today, with houses closed and rooms not yet drawn.
- **Credits:** each model is credited as Tripo-generated in `CREDITS.md`.
- **Out of credit:** generation stops and the owner is told. Objects already made are kept.

## Part 1. Husk roar

- **The sound:**
  - A deep, throaty, animal roar: a sharp intake or snarl to open, a chest-deep body with a growl, a tearing upper edge, and a wet, rasping tail.
  - No wobble or vibrato faster than 5 Hz, since that waver is what reads as a cackle.
  - It should be scary in a dark corridor, not cartoonish.
- **Making it:**
  - Generate 8 or more candidates with ElevenLabs' sound-effects API, each about 3 s.
  - Keep 3 as variants. Each cue picks one by a hash of its position and time, so neighbouring Husks at nightfall don't sound identical.
  - Level and trim them, and encode them as mono `.m4a`.
  - Every clip must hold usable sound for at least 2.6 s, because a 2 s scream played at pitch 1.2 needs 2.4 s of clip.
- **Timing unchanged:** every cue keeps its delay, length and pitch.
  - Nightfall: delay 0–1.5 s, pitch 0.8–1.2, length 1.2–2 s.
  - Spot hold: delay 0.35 s, pitch 1.12 ±0.06, length 1.3 s.
  - Story cue: 1.6 s.
  - Debug K: 1.6 s.
- **Playing a cue:**
  - Pitch becomes `playbackRate`.
  - Length is shaped by today's envelope: a 0.04 s attack, hold to 60% of the length, fall to 30% by 85%, silence at the end.
  - It plays through the same HRTF panner and `SCREAM_FALLOFF`.
  - Its peak loudness matches today's scream within ±1.5 dB, measured with the same meter (`scripts/loudness.mjs` or equivalent).
- **Fallback** (before the files decode, or if they fail): the synth, retuned so it can't cackle. The waver goes to 0, and the voice drops about an octave (from 420 → 210, peak 950 → 480, sag 820 → 400, to 300 → 150). *(my call)*
- **Tests:** the pinned synth tests (two saws, the curve hash, peaks at 950×pitch) are rewritten for the sample path and the retuned fallback. The story hush test keeps its meaning: a story scream is cut by `hushStory`.
- **Credits:** a new "Sounds" section in `CREDITS.md` says the roar was generated with ElevenLabs. The two lines that say every other sound is made in code are corrected.
- **Out of credit:** if ElevenLabs refuses for lack of credit, the owner is told; the part waits.

## Part 2. Duty board

- **Where:** `render/base/yard.ts` `board`, at the `dutyBoard` prop (−10, 10), 2.4 × 0.3 m. The footprint is unchanged.
- **The look**, a proper village notice board:
  - two oak posts with a small shingled pent roof over the board;
  - a header plank with "DUTIES" painted in letters readable from 15 m;
  - a plank backing with papers of different sizes and tones, some fresh, one old and torn, each held by iron nails;
  - a lantern hook. *(my call: details)*
- **The words** (English, ink on paper, in EB Garamond; italic for handwriting):
  - **Today's notice**, the biggest paper:
    - the day and today's duty, from `boardText` (for example "Day 7. Today: Farming with Bram.");
    - "No duty today." on a free day;
    - `RUNNER_BOARD`'s line for a runner.
    - It repaints when the day or the duty state changes.
  - **The duty list:** each duty with who leads it, from `DUTY_WITH` ("Farming: Bram", "Cooking: Tamsin", "Healing: Juno", "Building: Ewan", "Herding: Fen", "Woodcutting: Bram").
  - **Standing notices**, two or three short ones (12 words or fewer each), written for the game:
    - They state only what the game already states: the dusk bell, the gates, meals.
    - They name only people in `CAST`, and reveal no story secret.
    - Their wording is left to the builder within those rules.
- **Close-up:** pressing E at the board still gives today's toast and marks the duty known. It also opens a reading panel that shows the board's papers large, in the Lantern & Paper style, closed with E or Escape, like the Chart House board panel. *(my call: small text on a phone needs it)*
- **The Chart House map board** (on its front, `houses.ts`) gets words too: the title "THE CHART", the zone letters in their places and a compass mark, painted the same way. *(my call: it is the base's other board with no words)*
- **Cost:**
  - The board's papers are one quad with one canvas texture (1024 × 512; 512 × 256 on Low), for 1 draw. It casts no shadow (the plank behind it does).
  - The Chart House map's words go in the same texture as a second region, so it adds no draw.
  - `BASE_CALLS_HIGH` goes 28 → 29.
- **Readability:** in third person at 1080p on High, today's notice is readable from 2.5 m and the header from 15 m.
- **Tests:** `yard.test.ts`'s "three papers" pin is updated, and the words are checked through G2's recorded words.

## Part 3. Lift

The lift's place, size, timing and story role are unchanged (`CONFIG.CAGE`, the opening scene, `cagePose`). Only its look and its moving details change. It is built in code.

- **Headframe:** the two posts become braced legs: each a pair of timbers with a cross brace, iron strap plates and bolt heads, joined by a capping beam.
- **Sheave:** a spoked pulley wheel on an axle in iron bearings at today's `PULLEY_Y`. It turns while the cage moves, at the rope speed ÷ its radius.
- **Winch:** beside the curb, opposite the side people step out on.
  - A timber frame holding a drum with rope wound on it, two crank handles, and a ratchet gear with its pawl.
  - The drum turns while the cage moves.
  - It must not stand in the way-out gap the opening test keeps open (R11).
- **Rope:** a thick twisted rope runs from the drum over the sheave down to a yoke over the cage. Four short chains hang from the yoke to the cage's corners.
- **Cage:**
  - an iron frame with corner posts and top and bottom bands;
  - wire-grid panels between bars;
  - a gate with hinges and a latch, and rivet heads;
  - a floor of worn planks;
  - the delivered stores (crates and sacks) lashed inside when it carries them.
  - Every car iron part stays a box, because `tests/story/opening.test.ts` requires it.
- **Curb and hatch:** dressed stone with an iron edge; the hatch's two leaves get iron straps and ring handles.
- **Small things:** a signal bell on the frame and an oil lamp on a hook. They make no new sounds; today's `cageLift` sound stays.
- **Shaft** (`render/shaft.ts`, seen in the opening): two guide rails down its walls, and the rope above the cage, so the rise reads as the same machine.
- **Cost:** the new static parts merge into the yard's existing slots (no new draw in `BASE_CALLS_HIGH`). The turning sheave and drum are one new mesh outside the composed base: 1 draw plus 1 shadow call on High, pinned beside the cage's own count.
- **Tests:** the four-cage-mesh pin, the box rule, the way-out raycasts, the late-materials rule and the pinned `CURB`/`PULLEY_Y` all hold, or are changed with the reason written in the test.

## Part 4. Movement: steps, dust, tools, carrying

### 4.1 Footsteps

- **Surface under a point:** a new pure function, `surfaceAt(x, z)`, returns `grass`, `dirt` (paths, plots, the fire ring), `soil` (fields and herb bed), `plank` (house floors after part 6, the shelter, the cage), or `stone` (the maze's flagstones, stone floors).
  - It is built from what exists: path ribbons and plots, the grass share, `isYard`, and the floors.
  - It is tested at known points.
- **Sounds:**
  - 4 to 6 recorded variants per surface, walking and running, from Earshot (the non-AI, MIT library the Steam plan picked).
  - The licence is read before any file is used.
  - A surface Earshot lacks is made with ElevenLabs.
  - They play through G1.
- **The player:**
  - In third person, steps sound on the body's real foot contacts in its walk and run clips (two per cycle, at the clip's foot-down times).
  - In first person, they keep today's timer rhythm (0.5 s walking, 0.33 s sprinting).
  - Crouching is quieter, and the surface is chosen per step.
  - Today's synthesised step stays only as the fallback before samples decode.
  - The duty rhythm beat that reuses the step (`duties.ts`) keeps the synthesised one. *(my call)*
- **People:** positional steps on their own clips' foot contacts, for people within 15 m, at most 3 voices at once (the nearest), following the pattern of `TOOL_VOICES`.
- **Goats:** soft hoof steps, at most 1 voice, within 10 m.

### 4.2 Foot dust

- **Where:** on `dirt` and `soil`, a small puff at each foot contact, faint when walking and fuller when running or stopping sharply. Nothing on grass, plank or stone.
- **For whom:** the player in third person and people within 20 m.
- **How:** one pooled particle system, following the moving-wall grit pool (`render/maze.ts`).
- **Low preset** (`fx` low): only running makes dust, with half the puffs.

### 4.3 Tools in hand

This lifts the "empty hands" rule (`people/work.ts:10` and the four other places that state it). The owner asked for working effects and real-life detail, which is their yes to tools. The comments are updated to the new rule.

- **Attaching:** tools hang from the rig's `Fist.R` / `Fist.L` bones, cancelling the fists' 0.8 rescale. A tool shows during a work stroke and is put away (hidden) when the work ends.
- **What each job holds** (people by their task kind and place; the player by `STEP_WORK`):

  | Work | In hand |
  |---|---|
  | Farm, till | hoe (two hands) |
  | Farm, plant | seed bag at the hip, sowing hand |
  | Farm, water | wooden watering can or bucket |
  | Farm, harvest | sickle, basket at the bed's edge filling |
  | Wood, fell | axe (two hands) |
  | Wood, resin | knife and small pot |
  | Cook | knife at the chopping board, ladle at the pot |
  | Heal | mortar and pestle |
  | Build / mend | hammer, with nails or a plank |
  | Herd, feed | bucket of feed |
  | Ring the bell | the bell rope is drawn, from the bell to the ringer's hands (where the ringer stands today; part 6 moves the ringer inside the tower's ground room, with the rope through the ceiling hole) |
  | Chart | pencil at the map table |
  | Lookout, scan | nothing |

- **Strokes:** today's code-built work strokes are reworked to grip the tool (two-handed swings meet on the haft) at the same tempo, so tool sounds still land on strikes.
- **Carrying:** someone carrying plays `Walk_Carry` or `Run_Carry` (in the pack, unused today) with the thing held:
  - a bowl when `hands = 'meal'`;
  - a basket of crops to the store;
  - a log on the shoulder to the builder;
  - a feed bucket to the trough.
  The player's carry steps show it in third person.
- **First person** shows no tools. *(my call; non-goal)*
- **Models:** from Tripo through G3, one style, ≤ 1,500 triangles each.

## Part 5. Farm: crops, food, goats

### 5.1 Crops

The four fields keep their crops (wheat, cabbages, beans on poles, squash), their stages (bare, tilled, sown, ripe), their logic (`people/crops.ts`), their walkability, and the 1 m cover limit.

- **Bare:** rough soil with clods, a few stones and weeds (today's, refined).
- **Tilled:** clean ridges.
- **Sown:** seedlings of the right kind per crop: wheat's green shoots, cabbage rosettes, bean seedlings at the poles' feet, squash seed-leaves.
- **Ripe:**
  - **Wheat:** dense golden stalks with drooping ears, drawn by a shader like the grass's blades (clumps, not cones), up to 0.9 m.
  - **Cabbages:** layered heads with outer leaves splayed.
  - **Beans:** vines climbing the poles, with leaves and hanging pods.
  - **Squash:** broad leaves on sprawling vines, with orange squash under them.
- **Harvested:** a bed shows stubble or cut stems until it is tilled again.
- **Everything sways** with the shared wind (`gfx/wind.ts`), as the grass does.
- **Variety:** per plant scale, turn, lean and colour, and a few gaps. Rows follow the ridges.
- **Models:** wheat in a shader; the leafy crops from Tripo models cut to ≤ 300 triangles, instanced. *(my call)*
- **Low preset:** half density; Medium three quarters.
- **Draws:** instanced per crop and stage, replacing today's merged meshes. On screen, the fields' draws plus shadow calls rise by no more than 4 over today's; the crops' own pinned count is updated.
- **Tests:** `crops.test.ts`'s mesh count changes with the reason; "nothing passes 1 m" and walkability stay.

### 5.2 Food you can see

- **The store:** the harvest stands in baskets, as many as the stores' crop count (up to a cap).
- **The serve table:** meals stand as bowls.
- **The hearth** (part 6): a pot.
- **People holding a meal** (`hands = 'meal'`) hold a bowl.
- **Bread and vegetables** on the cookhouse tables (part 6).
- **Models:** from Tripo through G3.

### 5.3 Goats

- **Five real goats:** one rigged goat model in five coats, with horns, a beard and hooves.
  - The grey one has a torn ear, as Fen says. *(my call: the owner said "sheep"; the game's text says goats throughout, so they stay goats)*
- **Motion:**
  - It stays `goatSpot`: deterministic, under 1.2 m/s, inside the pen, five goats.
  - The clip is chosen by speed (walk; graze, head down and chewing; idle), and the legs keep pace with the ground.
  - Facing is smoothed. Small life: a tail flick, an ear twitch, a head turn.
- **Source:** Tripo's model with its quadruped rig and walk preset, or a CC0 rigged goat, whichever looks better at the pen. Grazing made by posing the neck down if no clip has it.
- **Sound:** a rare positional bleat (an Earshot or ElevenLabs sample).
- **Cost:**
  - Five skinned meshes: 5 draws, plus 5 shadow calls on High only (people cast only on High, `tierCasts`, and the goats follow that rule). Today's goats cost 1 draw and 1 shadow call. The goats' own pinned count is updated.
  - Animated within 20 m on Low, 30 m on Medium, 35 m on High, as people are (`DRAW.animate`); held beyond that.
  - The first-draw warm-up (`gfx/mainWarm.ts`) covers them.

## Part 6. Walk-in houses

This is the largest part. It may ship as two PRs: **6a**, the houses themselves (structure, doors, glass, rooms, light); and **6b**, people living in them and cooking.

### 6.1 Which houses

The cookhouse, healer, workshop, Chart House, bell tower and huts 1–6: eleven buildings. The shelter is unchanged.

### 6.2 Structure

- **The outside stays the approved look C:** each house keeps its footprint, door side, role, height and roof. It now has real glass and moving doors and shutters.
- **Walls:**
  - Real walls about 0.2 m thick, with both faces: outside as today, inside plaster between exposed timber.
  - They are cut around the door and window openings, so the jambs and reveals show.
- **Floors:**
  - Planks in the huts, healer, workshop and Chart House; flagstones in the cookhouse and bell tower.
  - The floor is at y = 0.02, so figures stand on it with no height system.
  - The stone plinth stays as the outer course round the walls (outside unchanged), and the threshold becomes flush (≤ 0.03 m). *(my call: the game has no height)*
- **Ceiling:** exposed rafters, a ridge beam and the roof's underside boards. The bell tower's ground room has a ceiling with a ladder hatch.
- **Hearths:** a real hearth inside where a house has a chimney: the cookhouse's big one, and a small fireplace in the Chart House. The huts have no chimney, so they have no hearth; their light is a candle and a lamp.
- **Door width:** every door's clear width is at least 1.1 m (the huts' are widened from 0.95 m), so people (radius 0.35) and the chase camera pass. *(my call)*

### 6.3 Doors

- **The door:** a hinged plank door with ledges and braces, strap hinges, a ring handle and a latch.
- **Opening and closing:**
  - It swings 100° inward when the player or a person comes within 2.0 m of the doorway on either side, heading toward it, in 0.5 s eased.
  - It closes 1.5 s after nobody is within 2.0 m.
  - It creaks and its latch clicks (samples through G1). *(my call, as owner-approved: "swing open as anyone walks through and close behind them, with no button")*
- **Collision:** leaves have no collision. They open before anyone reaches them, and open, they lie along the inner wall, clear of furniture.
- **Cost:** all leaves are one instanced mesh (1 draw).

### 6.4 Windows

- **Real glass:** slightly tinted and reflective, seen through from both sides (owner: "window also can see"). All panes are one transparent mesh (1 draw), drawn after the opaque interiors, with no depth write.
- **Shutters and curtains:**
  - The houses that have shutters today keep them, now hinged and moving. They stand open by day.
  - The huts have no shutters (there is no room between the corner post and the door frame, `houses.ts`), and their approved front stays as it is. Instead they get **curtains inside**, open by day.
  - At bed time (690 s game time), not at dusk, the huts' curtains are drawn; the lamp glows softly through them. Through the evening the lit rooms glow out through clear glass.
  - The cookhouse, healer, workshop and Chart House shutters stay open all night.
  - *(my call: refines "close at dusk", which the owner approved, so that "at night the lamp or fire glows through", and keeps the huts' approved front)*
  - Shutters are one instanced mesh (1 draw) and swing on hinges. Curtains are part of the interior objects.
- **From inside**, you see the world outside through the glass.

### 6.5 Rooms

Each house is furnished for whoever uses it, all objects from Tripo in one style (G3), lived in rather than staged: a mug left out, a blanket half off, scuffs on the floor.

- **Cookhouse** (12 × 8 m):
  - a stone hearth with fire, an iron pot on a hook and chain, a pan;
  - a chopping table with board, knife and vegetables;
  - shelves of jars, sacks of grain, hanging herbs and onions, a water barrel, bread on a board;
  - a long dining table with benches and bowls;
  - the pantry corner, where the store moves inside.
- **Healer** (10 × 7 m): two cots with blankets, a herb drying rack, jars and bottles on shelves, a mortar and pestle on a worktable, a basin and towels, a chair, a lamp.
- **Workshop** (12 × 9 m): a workbench with a vice, tools on a peg wall, a sawhorse with a plank, offcuts and shavings, barrels of nails, rope, a grindstone, an unfinished chair.
- **Chart House** (10 × 7 m): a big map table with the chart, stools, map scrolls in racks, a desk with ink and quill, a lamp, a small fireplace, the runners' gear on pegs.
- **Bell tower** (4.5 × 4.5 m): the ground room with a ladder to a closed hatch, the bell rope down through a hole, a bench, a lantern, a coil of rope. You can't climb.
- **Huts** (5 × 4.5 m, three people each):
  - three beds (a bunk pair and a single, or three cots) with blankets and pillows;
  - a small table with a candle, stools, a chest at each bed, pegs with clothes, a rug, a water jug;
  - one or two belongings for each person, taken from things their lines already mention. *(my call: no new lore)*

### 6.6 Light inside

The light count never changes (R12). Interiors use their own material family, unpatched house materials stay as they are, and the room's light is made in the shader:

- **Light sources:**
  - **Daylight** through the windows and door: an ambient term scaled by the sky's brightness and the time of day, falling off from each opening. Weights are worked out per vertex when the room is built.
  - **The room's fire or lamp:** a warm point term from one or two positions per house, passed as uniforms. A fire flickers.
  - **Ambient occlusion** baked into vertex colours: corners, under tables, behind beds.
- **What is excluded:** no sun and no sky environment light, so a room is never as bright as outdoors and never sunlit through its roof.
- **When rooms are lit:**
  - Lamps from dusk to bed time.
  - The cookhouse hearth from the cook's start to after the evening meal.
  - The healer's lamp all night. *(my call)*
- **People inside** are dimmed by an indoor factor, so they don't look sunlit indoors. The builder finds the cleanest route through the people's materials. If none exists without new programs, it is a written known limit.
- **From outside at night:** the lit room shows through the glass; today's glass glow is tuned down to suit.

### 6.7 Collision, sight and the camera

- **Hollow houses:**
  - A house's footprint is no longer one solid block. Its walls become wall boxes with the door gap, as the shelter's are.
  - Big furniture (beds, tables, the hearth, benches, shelves, barrels) gets its own boxes.
- **Every reader of "footprint = solid" changes together:**
  - collision (`BASE_SOLIDS` → wall boxes);
  - whisperer cover (`people/cover.ts`): the walls block sight, the door and windows don't;
  - name tags (`ui/nameTags.ts`): walls hide tags;
  - the walk graph's clear-line test;
  - the bedroll's inside test.
- **Camera indoors** (changes to third person's §7):
  - House walls always cut the chase arm. The "thin box" exception (≤ 0.8 m) does not apply to them, so short wall pieces between a door and a window still stop the camera.
  - While the pivot is inside a house, the camera stays under the ceiling: its height is capped at the eave height minus 0.3 m.
  - **Doorway flicker guard:** a frame turned first person by a short arm indoors stays first person until the arm has had room for at least 0.9 m for 0.25 s. *(my call)*
  - In a hut the arm is short (1–2 m), as indoor cameras are in GTA. First person in a tight corner is expected.
  - All other rules of §7 and §11 hold.
- **Seen from outside:** walls hide whoever is inside; you see in through the door and windows.

### 6.8 Cost and culling

- **Interiors are drawn only when near and in view:** within 30 m of the camera on High, 20 m on Medium, 15 m on Low, and only when the house is in the frame. Beyond that, windows show the glass and its glow only.
- **Before the props file arrives:** the rooms are drawn as their code-built shells (walls, floors, ceilings, hearths), and the doors, glass and collision work. Only the furniture and small things are missing, and they appear when the file is in. Furniture's collision boxes come from the layout, not the models, so collision is the same either way.
- **Draws** (into `BASE_CALLS_HIGH`, draws plus shadow calls):
  - all houses' inner shells: one merged mesh per material, ≤ 3 draws, no shadow calls (the outer walls and roof already cast);
  - furniture and small things: ≤ 2 draws, no shadow calls *(my call: the room light is made in the shader and has no shadow map)*;
  - door leaves: 1 draw, 1 shadow call;
  - glass: 1 draw;
  - shutters: 1 draw, 1 shadow call.
  - That is at most 10 new calls. `BASE_CALLS_HIGH` goes 29 → 39, with a matching Low budget set from measurement.
- **Triangles:** all interiors together are ≤ 150k on High, and ≤ 60k on Low (simplified objects).

### 6.9 People living inside (6b)

- **Sleep:**
  - At bed time (690 s) each person walks to their hut, through its door, to their own bed, and lies down under the blanket (the `lie` motion). The lookout, who goes to bed later (700 s), sleeps in their own hut as the cast says.
  - Sleeping people stay on stage (drawn, within the people's draw distance) and can't be talked to.
  - At wake (810 s) they get up and walk out.
  - Bed and wake times stay as today.
- **Indoor work** *(my call: which duty spots move)*:
  - **Moves inside:**
    - the cook's `hearth` → the cookhouse's indoor hearth;
    - the healer's spot (`healerDoor`, herbs and bandaging) → the healer's worktable;
    - the hurt person → an indoor cot at the healer's;
    - the `workbench` (repair and resin) → the workshop's bench;
    - the chart work → the Chart House map table;
    - the bell ringer → the bell tower's ground room.
  - **Stays outside:**
    - the shared `store` off the cookhouse's east wall (seed, crops in, feed), drawn as a lean-to store with sacks and baskets. Farming and herding stay outdoors, and the cook's first step fetches crops from it and carries them in;
    - `serve` at the cookhouse front, so the meal line is unchanged;
    - farming, woodcutting, herding and running.
  - Every task still takes 1–3 minutes (the pinned test), with the indoor walk counted. The guide's paths follow the new spots through the doors.
- **Cooking, done for real** (the cook, and the player's cook duty), in order:
  1. take crops from the store outside and carry them in to the pantry;
  2. chop at the table: knife, chopping sound, pieces appear on the board;
  3. into the pot over the fire: stir with the ladle, steam rising, bubbling;
  4. ladle into bowls on the dining table;
  5. carry the bowls out to serve.
  - The player's `cook.meal` keeps its count of steps and its rewards (2 crops → 4 meals). Each of its steps happens at the matching indoor spot, with the tool and a visible result. The builder maps the exact steps from `tasks.ts`.
- **Meals:** people eat where they eat today. *(my call: moving meals indoors would change the routine's timing)* They now hold real bowls.
- **Walk graph:**
  - Each door gets a node outside and one inside, plus nodes in each room.
  - The graph and spots are re-baked, and their pinned tests updated.
  - Routine times stay. Travel indoors fits inside the existing windows; people are already in by `BED_BY`.
- **Talking:** people inside can be talked to as outside, except when asleep.

### 6.10 You in the houses

- You can walk into every house at any time, and doors open for you.
- Nothing new to press, except where a duty's spots moved inside.
- The night is unchanged: Husks never enter the Yard, and you sleep on the shelter's bedroll.

## Part 7. The maze walls, seen from the base

- **Why they look flat today:**
  - Up close, the maze stone is rich already (`render/maze/stone.ts`): parallax relief, rain streaks from the caps, rising damp, a salt line, moss in the joints, ivy curtains and near detail.
  - But the relief fades out by 10 m (Medium) or 14 m (High), and is off on Low.
  - The walls round the base are 20–80 m from where you stand, so from the base they read as a flat grey sheet with faint course lines (screenshot `base-afternoon`, 2026-12-01).
- **Goal:** from anywhere in the base, on every preset, the walls read as huge, old, weathered stone: blocks with depth, a lived surface, and the base's scale.
- **What changes**, in the stone's existing program, by uniforms only:
  - **Far relief:** beyond the parallax's reach, the walls keep a cheap relief: a normal taken from the set's painted height in one sample (no loop), so block edges and joints catch the sun and cast soft shade at any distance. On Low it is the only relief, at that one sample's cost.
  - **Big-scale variation:** colour and value vary over 5–20 m (some courses darker, patches of paler stone, a few replaced blocks of another tone), so a 30 m face is never one even grey.
  - **Weathering read from afar:** the rain streaks under the caps, the damp at the foot and the moss band are made bold enough to read at 50 m, with more and longer streaks on the walls that face the base.
  - **Cracks:** a few long cracks per face, running through blocks and joints, with moss in them, placed by the layout's seed.
  - **Ivy:** the ivy curtains on the faces that look into the base are fuller and longer (more faces carry ivy, by the layout's seed), so the walls look overgrown and old.
- **Rules kept:**
  - One program per kind of stone, and a setting changed in play never compiles anything (the stone's own rule).
  - Moving walls carry their stone as today (M3).
  - The approved look C stays; this only carries it to a distance.
  - The corridors gain the same far detail, since it is the same stone. *(my call)*
- **Cost:** no new draws; the far relief's single sample and the variation are a few texture reads per wall pixel. Part of the Low frame-time share below.
- **Tests:** the stone's shader-key and uniform tests, and the maze shots, are updated with the reason.
- **Check:** before/after shots from the base (`base-afternoon`, `base-dusk`, `yard-dusk-tops`) and a corridor at noon, on Low, Medium and High, sent to the owner.

## Performance

- **Weak computers come first.**
  - On the Low preset, the base's mean frame time must not rise more than **10% in total over all seven parts**, measured against main at e057f764, A/B in the same session on the same machine (`scripts/bench.sh` or the shots page's timings), with `env=held`. *(my call: the total, not per part)*
  - The 10% is shared out: roar 0%, board 1%, lift 1%, walls 1%, movement 2%, farm 2%, houses 3%. A part that uses less leaves the rest to the later ones. Each PR measures the running total against e057f764.
  - High may rise more, but stays inside its own frame budget.
- **Draw calls:**
  - `BASE_CALLS_HIGH` (draws plus shadow calls, composed base and bell) goes 28 → 39: board +1, houses +10.
  - The lift's moving parts, the crops and the goats have their own pinned counts, set by their parts.
  - Low is measured and pinned per part.
- **Download:** the props file is ≤ 8 MB and loads after the first frame. The title screen and first frame never wait on it.
- **Ground rules:**
  - No per-frame allocation in chase, body, door or goat code (the third-person rule).
  - Everything new reacts to the graphics settings (`makeAware`).

## Delivery

- **Branches:**
  - one per part, each cut from the newest `origin/main`: `feat/husk-roar`, `feat/duty-board`, `feat/lift-detail`, `feat/wall-detail`, `feat/movement-fx`, `feat/farm-life`, `feat/walk-in-houses` (possibly 6a and 6b);
  - each in a worktree only while it runs, removed after merge.
  - This design doc goes on `feat/base-detail`.
- **Each PR passes, before the owner is asked to merge:**
  - `npm run typecheck`, `npm test`, `npm run build`;
  - before/after shots on Low, Medium and High, plus new views for the part: board close-up, lift close-up, goats, ripe crops close, a hut by day and night, the cookhouse while cooking, a doorway in third person;
  - a production-build smoke in headless Chrome (throwaway profile, save slot 3 only);
  - the Low frame-time check.
- **The owner sees screenshots** of each part before the merge question. Merging is their word, per PR, because merging deploys.
- **After each merge:** watch `main`'s own run until the deploy job is green, then tell the beta session (`feat/forgotten-beta`) what changed in the base files.

## Left to the builder

- Exact prompts, the chosen variants, and the triangle split within the budgets.
- The board's standing notices' wording (within part 2's rules).
- The exact work strokes for each tool, and the cook steps' mapping to `tasks.ts`.
- The interior layouts within each room's list, and each person's belongings from their lines.
- The surface lookup's internals, and the dust's look.
- How to dim people indoors, or the written limit if it can't be done cleanly.
- Whether part 6 ships as one PR or two.

## Calls made in the owner's place

1. The roar is generated by ElevenLabs, with 3 variants, and the fallback synth is retuned an octave down with no waver.
2. The board gets a pent roof, a "DUTIES" header and a close-up reading panel on E. The Chart House map board gets words too.
3. The lift gets a winch beside the curb, a turning sheave and drum, chains, and guide rails in the shaft.
4. First person shows no tools. The duty rhythm beat keeps its synthesised step.
5. Wheat is drawn in a shader; the leafy crops are Tripo models.
6. The animals stay goats, with one grey goat with a torn ear.
7. House floors are flush with the ground at 0.02 m, the threshold is flush, and doors are at least 1.1 m wide.
8. Doors open within 2.0 m in 0.5 s and close after 1.5 s. The huts get inside curtains (no room for shutters on their approved front), drawn at bed time, not dusk; the working houses' shutters stay open.
9. The healer's lamp burns all night. Meals are eaten where they are today.
10. Indoor camera: house walls always cut the arm, a ceiling cap, and the doorway flicker guard.
11. The props file is ≤ 8 MB and arrives after the first frame. Interiors are drawn within 30/20/15 m.
12. Each house's belongings come only from what the game's lines already mention.
13. Generated objects aim at the houses' look C, slightly simplified to sit with the people; a 3–5 object trial batch is shown to the owner before the main batch; up to 3 generations per object.
14. Draw budgets keep today's meaning (draws plus shadow calls; crops, goats and cage counted on their own).
15. Low's 10% frame-time limit is for all seven parts together, shared out per part.
16. Moving inside: the hearth, the healer's spot and the hurt person's cot, the workbench, the chart work and the bell ringer. Staying outside: the shared store, serve, and the outdoor duties.
17. Before the props file arrives, rooms show as code-built shells with working doors and glass; furniture appears when it loads.
18. The walls' far detail (part 7) reaches the corridors too, since it is the same stone. Part 7 ships before the parts that wait on Tripo.
19. The whole job stays within about 150 Tripo generations; past that, the owner is asked.

## Adapted to the beta world (2026-12-04)

The beta (`feat/unsupervised`, PR #35) replaces main. Parts 5 and 6 are built on it, and where the beta's world differs from main's at e057f764, the beta wins. What changes from the sections above:

### Who lives and works where

- **The cast is ten:** Rook, Mara, Pell, Kit, Hollis, Lio, Tamsin, Sol, Dace and Tove. The others in `people/cast.ts` (Ivo, Oren, Ewan, Bram, Fen, and so on) are cut before the game starts, or are Husks.
- **The board gives four duties:** farmer (Sol), cook (Tamsin), healer (Mara) and builder (Hollis). Woodcutting and herding are not on the board. Their tasks (`wood.*`, `herd.*`) are still defined and their stations still take work, so their tools and spots stay.
- **The huts:**
  - hut1: Rook, Pell and Kit.
  - hut2: Mara.
  - hut3: nobody of the ten. It was Ivo's, Oren's and Ewan's, and is left as they left it: furnished, beds made, no candle lit. *(my call: no new lore, the beds and belongings say it)*
  - hut4: Tamsin.
  - hut5: Sol and Tove.
  - hut6: Lio and Dace.
  - **Hollis sleeps in the workshop.** The workshop gets a cot in its back corner (6a builds it, 6b puts him in it).
- **Each hut keeps three beds.** A bed nobody of the ten sleeps in is stripped to its straw mattress and folded blanket. *(my call)*
- **The cage's arrival is gone.** Wrecks bring the stores in its place (`people/wrecks`, `story/truck`). The stores still stand at the store off the cookhouse, so part 5's baskets count them as they are, whatever brought them.
- **The beta's lift** replaces main's lift. Neither part touches it.

### Part 5 in the beta

- **5.1 Crops:** unchanged. Sol works them; the farmer's duty is the player's most common one.
  - **Harvested:** a bed shows stubble from its harvest until it is tilled again. That needs to know a bare bed was cut, so `Bed` gains an optional `cut` flag: harvest sets it, till clears it. Old saves lack it and read as uncut. No migration.
  - **Before the props file arrives,** the cabbages, bean vines and squash are code-built placeholders. They are instanced and swaying, at the spec's density, and are swapped for the Tripo models when they come. Wheat is a shader of blades at every stage and needs no model.
- **5.2 Food:** as written.
  - The baskets stand at the store, one per crop in the stores, up to 8.
  - The serve table shows a bowl per meal in the stores (`stores.meals`), up to 6.
  - **People holding a meal already hold a bowl (part 4).**
  - The cookhouse's pot, bread and vegetables come with part 6.
- **5.3 Goats:** five goats stay in the pen, though no one has the herder's duty. Nobody in the ten speaks Fen's line about the grey goat's torn ear, but the grey goat keeps it. *(my call: it costs nothing and the line may come back)*
  - **Until the rigged model is in,** the goats are code-built and animated in the vertex shader, one instanced draw (as today's 1 draw and 1 shadow call):
    - the legs swing at the pace of the ground;
    - grazing puts the head down and chews;
    - an idle goat turns its head and flicks its tail and ears.
  - **The rigged Tripo goat** needs its own bake: `scripts/props/clean.py` drops armatures. It is a skinned model with a rig and clips, baked like the people's kit. When it comes, the code goat stays as the Low preset's goat if the skinned five cost more than the spec's 5 draws on Low. *(my call)*
  - **The bleat** is a rare positional sample, generated with ElevenLabs.

### Part 6 in the beta

- **The houses** are the same eleven. The beta changed no footprint.
- **Doors that break** (the beta's `people/breakables`, `render/breakables`):
  - An intact house door is the hinged leaf of §6.3 and swings as written. It is drawn by the doors' instanced mesh in place of the breakables' intact look.
  - A broken or burnt door has no leaf: the breakables' broken or burnt look shows, and the doorway stays open.
  - **A strike lands on a door whether the leaf is open or shut.** The breakable's box is the doorway's, not the leaf's.
  - **For the owner to decide:** whether a door swings open for someone coming to strike it. Today it does: anyone heading for the doorway within 2.0 m opens it. *(my call until then: it does, as the rule is the same for everyone)*
- **6.9 Indoor work** (6b), for the beta's four duties:
  - The cook's hearth moves inside the cookhouse (Tamsin, and the player's `cook.meal`).
  - The healer's spot moves to the healer's worktable, and the hurt person to an indoor cot (Mara, `heal.*`).
  - The workbench moves inside the workshop (Hollis, `build.repair`).
  - The bell ringer moves to the bell tower's ground room (Kit).
  - **The chart work stays where the beta has it:** no runner duty is on the board, so nothing walks to the map table. The map table is furnished all the same.
  - **Sleeping:** each of the ten sleeps in the hut above at bed time. Hollis sleeps in the workshop.
- **The night** is the beta's and part 6 changes none of it.

### Branches, budgets and models

- **Branches:** `feat/farm-detail` (part 5) and `feat/house-detail` (part 6, possibly 6a and 6b), in place of the names under Delivery. Each starts from `feat/movement-fx` until the beta is on main, then from main.
- **Frame time:** measured against the beta, not e057f764, with the same shares: farm 2%, houses 3%. GPU time comes from `EXT_disjoint_timer_query_webgl2`, A/B in alternated runs, not from the bench's mean alone.
- **The models (Tripo, batch 2):**
  - **35 objects:** 3 crops, the goat, 6 kinds of food and kitchenware, and 25 pieces of furniture and household things. They are in `scripts/props/prompts.json`.
  - **The atlas has 43 free cells.** Only the goat and the workbench get 2 × 2 blocks; the other 33 get one cell each, 41 cells in all.
  - **Every object has a code-built placeholder,** marked as one in the code, until its model is baked. The bake skips an object whose clean model is missing, so a placeholder is what shows.
