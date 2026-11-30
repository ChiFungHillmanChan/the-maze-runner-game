# New people: MakeHuman bodies in the "stylised realism" look

Date: 2026-11-30. Status: approved by the owner on 2026-11-30. Stage 1 is built; the rulings made while building it are in "Stage 1 as built" at the end, and the text below is corrected where they changed it.

## Intent

The owner wants the base's people to look like the people in a big open-world game: drawn with care and characterful, but with the finish of a polished Steam release. The owner's words were "make the human cartoon, but the quality is like steam level realistic design", with GTA as the reference for the bar. No Tripo.

On 2026-11-30 the owner compared four looks on today's bodies, in `docs/superpowers/specs/2026-11-30-people-gta/mockup-people-gta.html`, and picked **3 · B · Stylised realism**:
- realistic light that matches the world;
- skin with light wrapping round and reddening at the shadow edge;
- faces with age lines and stubble;
- cloth with folds, seams and dirt at the hems;
- hair with a sheen, and eyes with a glint and lashes;
- a different build for every person;
- "life": breathing, a shift of weight, the head turning to you, blinking.

I told the owner that B on today's bodies still reads as a toy, because the Quaternius bodies have square heads, tube arms and no fingers, at 2.5k–8.8k triangles each. Shading can't change a shape. The owner then chose to **"do 2 directly"**: new bodies made with MakeHuman, wearing look B.

**What success looks like:** at talking distance, Bram reads as a grown man with a real face, real hands and work clothes, lit like the world around him. The look is still slightly larger than life, not a photo scan. Across the base, the eighteen people are eighteen distinct people.

## Goals

1. **Bodies:** every cast member gets a unique body made with MakeHuman (MPFB2 in Blender), with adult anatomy and slight caricature.
   - **Who:** 19 recipes in all: today's 18 (16 at the start, plus Tove and Arlo), plus **Hollis**.
   - **Why Hollis:** the 20th person in the whole-game redesign. Its cast table, §6.3 of `2026-11-30-maze-of-forgotten-names-design.md` on `design/maze-of-forgotten-names`, is marked "owner accepted".
   - **When he enters the kit:** only once the game's cast includes him. A test keeps the kit's bodies equal to the cast's.
   - *(my call: one extra recipe now is cheap, and he is ready when the story needs him)*
2. **Look:** look B is ported from the mockup into the game's body shader, now with real UVs.
3. **Faces:** faces come from the body itself (real eyes, brows, lashes and mouth), with a blink and a talking jaw. The code-built face layer is retired.
4. **Life:** breathing, a weight shift, the head and eyes turning to the player within about 4 m, blinking, and the jaw moving while talking.
5. **Same behaviour:** every current motion still plays (idle, walk, jog, crouch-walk, talk, chop, dig, carry, sit, lie, hurt, pick up) and every story scene still stages.
6. **Weak machines:** the Low preset costs no more than today. Medium and High stay within the budgets below.
7. **Every person can do every motion** (owner, 2026-11-30: "make of their walk, farm, hide, run, die, jump. everything. different characters have different purpose, but i suggest making all").
   - **The motion library:**
     - the pack's 17 clips, including the 9 the game doesn't use yet (Jump, Roll, StandUp, Run_Carry, Victory, Defeat, Punch, SwordSlash, Shoot_OneHanded);
     - the code-built clips;
     - a curated set from Quaternius' **Universal Animation Library** 1 and 2 (CC0, the free standard downloads).
       - **No payment** (owner, 2026-11-30: "no payment for now"). A motion found only in a paid part is left out and reported.
       - *As built (R11):* strafe (left and right), crawl and hoe are only in the paid parts, so they are left out. Walk backwards, look around, wave and point are code clips, and water is added as a farm motion.
   - **What it covers:**
     - **Stand:** idle, look around, talk, wave, point, cheer, defeat, sit down, sit, stand up.
     - **Move:** walk, walk backwards, strafe, jog, sprint, crouch idle and crouch walk (hide), crawl, jump, roll, climb, fall.
     - **Work:** chop, dig, hoe, plant, harvest, pick up, carry (walk and run), push, drink.
     - **Hurt:** hit, die (forward and back), lie, get up.
   - **Shared by everyone:** one retarget serves every body, so all 19 people get every motion. Which ones a person uses is up to their role and the game.
   - **Wiring:** this work swaps the game's current uses to the better clips where one exists (for example, farm work uses the library's dig, hoe and plant instead of the code-built dig). New behaviours, such as people hiding from Husks or jumping a log, are gameplay and belong to the story design. They are not wired here.

## Non-goals

- Motion capture and hand-keyed animation. Motions come only from the CC0 libraries above and the code-built clips.
- Moving fingers. Hands hold one relaxed pose.
- Lip sync to voice (there is no voice), cloth or hair physics, a first-person body.
- The Husks, the animals and the player. None of them change.
- Names, roles, routines or dialogue. Each person keeps their colours from `paletteFor`, so they stay recognisable.

## Anti-goals (failure even if it "works")

- **Uncanny realism:** dead-eyed, photo-real faces in a slightly stylised world. B is stylised realism, not a scan.
- **Hurting weak machines.** The owner's standing rule: never burn weak machines.
- **Any asset that isn't CC0** in the public repo.
- **Imitating a specific game's characters.** GTA is a quality bar only; these are our own people.
- **Unbounded download growth:** see the budgets.
- **Clones:** two people with the same face and build.

## Constraints

- **Engine:** three.js 0.187, TypeScript, Vite. The people load from the baked kit `src/render/baked/kit.bin`; the page never fetches a GLB (`src/render/kitLoad.ts`). Bodies are baked by `npm run bake:kit` (`scripts/bake-kit.mjs`, then `scripts/bakeKit.ts`).
- **Draws:** one skinned draw per person (`tests/render/people.test.ts:170`, `:534`). The faces' one extra instanced draw goes away with the face layer.
- **Kit format:** no textures; only vector and quaternion tracks; f32/u8/u16/u32 attributes; one SkinnedMesh per body; at most 8 parts per body (`PART_SLOTS`). The kit format may be extended (bump `KIT_VERSION`), but the "no image files" rule stays. See Approaches, choice 5.
- **Public repo:** no local paths, usernames or keys in committed files. Only CC0 assets.
- **Blender:** Blender.app is installed on the owner's Mac; MakeHuman isn't needed. MPFB 2.0.18 or newer comes from Blender's extensions. The MakeHuman asset packs are downloaded **once**, by hand or one scripted fetch, into a gitignored cache. The MakeHuman site bans bots by IP range for repeated downloads, so CI never fetches them and CI never runs Blender.
- **GPU timing:** runs only when the owner isn't gaming (`pgrep -il hearthstone`), in a throwaway headless Chrome profile, never under `/usr/local/bin/timeout`.
- **Hot files:** with the graphics session closed, this work owns `src/render/characters.ts`, `src/render/clips.ts`, `src/render/people.ts`, `src/render/figure/*` and `src/people/*`.

## Budgets

| What | Today | Budget |
|---|---|---|
| Triangles per person, near LOD (LOD0) | 2.5k–8.8k body + 5.2k face | **≤ 20k**, everything included |
| Triangles per person, far LOD (LOD1) | same | **≤ 5k** |
| The kit, gzipped | about 2.2 MB | **≤ 6 MB** |
| The kit, raw | 3.76 MB | **≤ 14 MB** |
| `public/characters/` plus `public/humans/` (source GLBs, not deployed) | 7.6 MB | **≤ 25 MB** |
| Low preset: `base-noon` and `story` bench scenes, mean frame | — | **within +0.1 ms of main** |
| Medium/High: the same scenes, mean frame | — | **within +1.0 ms of main**, no new long tasks over 50 ms |
| Draws for 18 people | 18 + 1 face draw | **18** |
| The motion library in the kit, gzipped | about 0.4 MB (12 clips) | **≤ 3 MB** (resampled to 30 keys/s, quantised quaternions) |

Every preset draws LOD0 within the people-detail distance and LOD1 beyond it. That distance is the one today's code faces use: `settings.ts` gives Low 8 m, Medium 15 m, High 25 m and Ultra 40 m, and Custom uses its own slider.
- So Low keeps what it has today: blinking, talking faces within 8 m, which covers the talk partner and cutscene close-ups.
- LOD1 carries the blink too. The lids are part of the face, so it costs nothing extra.
- Swapping LOD swaps geometry, not draws.
- *(my call: this matches today's behaviour and the existing People detail setting)*

## Approaches considered

1. **Look B on today's bodies.** Fastest, about two days. The owner saw it in the mockup: it stays toy-like. Not chosen.
2. **Look B on new MakeHuman bodies.** Chosen by the owner ("do 2 directly").
3. **B first, then a MakeHuman pilot.** I recommended it to stage the risk. The owner chose to go straight to 2.

**Within 2, the calls I made, each with its reason:**

1. **Keep the 23-bone pack skeleton and its bone names.** Fit its joints to each new body and give the MakeHuman mesh weights for those 23 bones. MPFB's `game_engine` rig provides weights for 53 bones; merge its vertex groups down to ours (for example spine_01→Abdomen, spine_02+03→Torso, hand plus all finger bones→Fist, ball→Foot).
   - **Why:** every clip, `clips.ts`' code-built motions, the story's scene motions and every `'Head'`/`'Fist'` lookup keep working. A new rig would mean rewriting the gesture axes, the crouch IK and many tests for no visible gain, since fingers don't move.
2. **Retarget the pack clips in the bake, not in Blender.** Rotations carry each bone's motion relative to its rest pose. Position tracks are dropped, except two:
   - the pelvis, scaled by the ratio of new to old hip height;
   - the `Foot.*` IK bones, recomputed from the new legs so the feet land where the new legs reach.

   Scale tracks are dropped too, since the new bodies need no head or fist shrink.
   - *As built:* only the pelvis track (`Body.position`) is kept, in hip heights (R15, R19). No foot tracks are recomputed: the body is grounded each frame by `groundBody` instead (R13, R16, R20, R29, R32).
   - **Why:** one set of clips drives 18 different heights and builds, and the bake stays the single place clips are made. three.js' `SkeletonUtils.retargetClip` may be used, or the same math written directly in `clips.ts`.
   - **The new skeleton's rest:** it is normalised to translation-only bones (identity rest rotations), so one retargeted clip fits every body.
   - **Source rigs:** the retarget takes any of them (the pack's, or the Universal Animation Library's) through a joint map onto our 23 joints.
     - Where a source's rest pose differs (an A-pose against the pack's), a per-bone shortest-arc alignment from our rest direction to the source's is applied.
       - *As built:* only the eight limb joints align this way; every other joint inherits its parent's alignment (R18). The trunk is mapped by height share, not joint for joint (R30, R31).
     - Finger bones in a source are dropped; hands keep their relaxed pose.
3. **One body per person:** 18 in the kit today, and 19 recipes with Hollis. `BODY_IDS` become person ids.
   - **Why:** MakeHuman's point is individual faces and builds. Sharing bodies brings back the clones.
4. **Faces live in the body mesh.** Retire `faceLayer.ts`, `faceGeometry.ts`, `FACE_REF` and `faceFit`.
   - **Blink and jaw:** bake them as two per-vertex delta attributes, `blinkDelta` and `jawDelta`, taken from MPFB's `faceunits01` shape keys (eyeBlinkLeft plus eyeBlinkRight, and jawOpen). The body shader applies them with per-person uniforms.
   - **Gaze:** the eyes turn about their own centres in the vertex shader, from a per-person gaze uniform.
   - **Why:** this needs no morph tracks in the kit, costs no extra draw, and is LOD0 only.
5. **No image textures.** Look B stays painted in code (`src/render/gfx/paint/peopleSets.ts`), now laid out on MakeHuman's real UVs instead of today's bind-pose wrap.
   - **What this rules out:** MakeHuman's skin, eye and clothing PNGs are not used.
   - **Why:** one consistent look, a small download, and no new loader path. If the Bram gate shows the skin too plain, the fallback is one shared CC0 skin-detail texture. That is a new decision for the owner, not something the builder adds on their own.
6. **Opaque geometry only, except brows and lashes.** Brows and lashes may use alpha cutout (discard) in the body shader's features part. Hair is an opaque sculpted shell, not alpha cards.
   - **Why:** blended cards need sorting and cost overdraw on weak GPUs. Cutout on two small parts is cheap.
7. **Clothes start from MakeHuman's CC0 system clothes,** with the body under them deleted (MPFB's mask bake).
   - **Making our own:** the system pack has few outfits, so the builder **may adapt them and model simple garments** in Blender (an apron, cook's whites, a healer's coat, a work vest, a cap).
   - **How they're recorded:** our own garments are CC0 too. They're made in the script or from `.blend` sources committed under `tools/people/`, and recorded in `assets.lock.json` as source "ours".
   - **Recognisable outfits:** every person keeps one at a glance: Tamsin's cook's whites, Juno's healer's coat, Pell neat, Rook and Wren older and classic, Bram and Fen in workwear.
   - **Tint:** parts are tinted per person from `paletteFor`'s roles (skin, hair, shirt, trousers, accent, features, eyes, plus one spare), which keeps within `PART_SLOTS = 8`.
   - *(my call: otherwise people share outfits and differ only by colour, which is the clones anti-goal)*
8. **Appearance per person:**
   - **Clothes:** follow each person's base duty.
   - **Age, build and face:** follow today's body type, the cast spec (`2026-11-26-living-maze-design.md` §6.2) and the redesign's "Outside" column (§6.3). For example: Rook is an older head teacher, Wren a retired gardener, Arlo a young vet student, Bram a lumberjack, Cass a firefighter and Hollis the oldest-serving.
   - **Face shape:** MakeHuman's race sliders are set to agree with each person's existing skin tone.
   - **Caricature:** slight. Heads at about 1.00–1.08× realistic, a touch larger hands, and expressive brows. Tuned at the Bram gate.
9. **Heights stay in today's band.** Everyone stands 1.70–1.80 m in Idle, with their eyes 1.55–1.70 m up (R1). People differ instead by build, shoulders, weight, age and face.
   - **What stays:** one `SEAT`, one `EYE_LINE` and one `FACE_UP`, each one constant shared by everyone.
   - **What moves:** today's `EYE_LINE` (1.49 m) and `SEAT` (0.251 m) were measured on the pack's bodies, whose heads are big. Stage 2 re-measures both on the new bodies (R1, R14), and the yard's seats, the talk camera and the story cameras follow those constants.
   - *(my call: realistic 10–15 cm spreads would push per-person eye lines and seats into the story and yard code, outside this work, for little visible gain)*

## The design

### The making pipeline (outside the game build)

- **`tools/people/`** (new):
  - **`make_people.py`:** a Blender Python script, run as `blender --background --python tools/people/make_people.py -- <out>`. It doesn't use `--factory-startup`, since MPFB must load.
  - **`people.json`:** one recipe per person, editable. It holds the macros (gender, age, muscle, weight, height, proportions, race), the detail targets with weights, the clothes, hair, eyes, brows and lashes, and the seed.
  - **`assets.lock.json`:** every MakeHuman asset used, with its pack, file, sha256 and licence.
  - **`README.md`:**
    - the pinned Blender and MPFB versions;
    - how to fetch the packs once into `.cache/makehuman/` (gitignored), namely makehuman_system_assets (CC0, 267 MB) and faceunits01 (CC0);
    - how to rebuild one person or all of them.
- **Output:** one GLB per person in `public/humans/` (R2), and the library's motions in `public/humans/motions/ual.glb`, beside the existing `public/characters/anims.glb`. Both LODs are in each GLB. `public/.assetsignore` keeps `public/humans/` off the deploy. Each GLB holds:
  - one skinned mesh per LOD on the 23-bone skeleton;
  - per-vertex `part` ids by material role;
  - UVs;
  - the two delta attributes on LOD0.
- **Steps per person in `make_people.py`:**
  1. create the human and set the macros and targets;
  2. add the clothes, hair, eyes, brows and lashes, then refit;
  3. add the `game_engine` rig for its weights;
  4. load faceunits01 and interpolate it onto the assets;
  5. make the export copy, baking the masks and removing the helpers;
  6. build the 23-bone armature at the fitted joints and merge the weights into its groups;
  7. extract the blink and jaw deltas;
  8. join the parts into one mesh per LOD, with LOD1 from decimation or a lighter proxy;
  9. apply transforms (MakeHuman is authored in decimetres) and export the GLB.
- **CI never runs Blender.** The GLBs are committed (CC0), and the kit is baked from them as today.
- **Licence test:** a new test reads `assets.lock.json` and fails on any licence other than CC0 or a missing sha.

### The bake and the kit

- **`scripts/pack-characters.mjs`:** replaced by the Blender output. Keep `checkRig`'s idea: every body has the same 23 joints in the same order.
- **`scripts/bakeKit.ts` / `src/render/characters.ts` `prepareBody`:**
  - keep `uv`, `blinkDelta` and `jawDelta` along with the current attributes;
  - carry LOD1 as a second geometry on the same skeleton;
  - `PROPORTIONS` becomes `{ head: 1, fist: 1, grow: measured }` or goes away;
  - re-measure `EYE_LINE`, `FIGURE_BOUNDS` and `SEAT`, and keep `FACE_UP` equal to `EYE_LINE`.
- **`src/render/kitFile.ts`:** new attributes and the LOD geometry, and bump `KIT_VERSION`. Normal and delta attributes may be quantised to fit the budget; adding i8 or i16 normalised types is allowed.
- **`src/render/clips.ts`:**
  - retarget as in call 2;
  - the bone-name fragments stay valid because the names stay;
  - re-measure the gesture axes only if a test shows they now point wrong.

### Drawing and look B

- **`src/render/figure/bodyMaterial.ts`:** port the mockup's variant B (`mockup-people-gta.html`), keyed on real UVs:
  - **skin:** wrap and terminator redness, a per-person undertone, soft spec;
  - **face:** age lines scaled by age, stubble where the recipe says, blush;
  - **cloth:** a fold normal, stitching, edge wear, dirt at the hems by duty;
  - **hair:** strand normal, anisotropic sheen;
  - **eyes:** painted iris, glint, gaze offset;
  - **brows and lashes:** cutout.
- **`src/render/people.ts`:**
  - pick the LOD by preset and distance;
  - drive the blink, jaw and gaze uniforms;
  - add the life layer after the mixer (the mockup's B: breath, weight shift, head and eye look-at within about 4 m, clamped and eased);
  - the life layer runs only in the "animate" tier, never on far figures.
- **Retired:** the face layer and its one draw. `faces.ts`' blink timing and eye colour logic are kept and fed into the uniforms.

### Dev pages and docs

- **Dev pages:** `src/dev/exhibits/faces.ts` (it hard-codes ids), `bodies.ts`, `seated.ts`, `fire.ts`, `src/dev/lineup.ts` and `src/dev/huskExhibit.ts` follow the new ids.
- **`CREDITS.md`:** replace the Quaternius bodies entry. The clips stay Quaternius CC0, and the bodies are MakeHuman CC0, made with MPFB. `tests/ip-names.test.ts` must pass.
- **`README.md:198`** and the kit-size comment in `vite.config.ts` get updated.

## Stages and gates

1. **Bram, end to end (gate: the owner's eye).**
   - **Build:** the pipeline, Bram's recipe, his GLB, the retargeted clips and look B.
   - **Show:** a dev page in the game (a new exhibit under `src/dev/exhibits/`) that draws the new Bram with the game's own renderer, kit, body shader and yard. It covers talking distance and the group view, afternoon, dusk and night, with life on.
     - The report sets those shots beside the mockup's "1 · Today" Bram, framed the same way.
     - The stage-1 kit may hold Bram alone, as a dev-only kit; that's the builder's call. *As built (R25):* no kit; the dev page loads Bram's GLB and the motions directly.
     - *(my call: the owner approves the picture the game itself makes, and the retarget and look B are built once, in the game, not twice)*
   - **Report:** Bram's triangle counts (LOD0 and LOD1) and his share of the kit size.
   - **The owner approves the look:** head size, caricature, skin, hair and clothes. Their answers set the recipe defaults for the rest.
2. **The other 17 people (plus Hollis' recipe), plus game integration.** All recipes; the kit; retiring the face layer; the life layer; LOD by preset; every test listed in "Tests" moved to the new bodies; the dev pages and credits.
3. **Timing and ship.**
   - **Timing:** GPU bench on this machine against main, on Low, Medium and High: the `base-noon` and `story` scenes, plus a people close-up shot set. Check against the budgets.
   - **Ship:** a branch from `origin/main`, then a PR to main. The owner merges or approves the merge; a push to main deploys through Cloudflare.

## Tests

**Expect these to move to the new bodies, not be deleted:**
- `tests/render/characterFiles.test.ts`, `prepareBodyReal.test.ts`, `proportions.test.ts`, `clips.test.ts` (the pack-rig part), `kitBake.test.ts`, `base/seatFit.test.ts`, `peopleLook.test.ts`, `characters.test.ts`, `kitFile.test.ts`, `kitLoad.test.ts`;
- `tests/build/kitGzip.test.ts`, `tests/story/faceUp.test.ts`, `tests/game/people.test.ts`.

**The face-layer tests are retired with the layer:**
- `tests/render/figure/faceGeometry.test.ts` and `faceLayer.test.ts`.
- New tests replace them: the delta attributes exist on LOD0 only, and the blink closes the lids without poking through.

**New tests:**
- **Licence:** every entry in `assets.lock.json` is CC0 and has a sha.
- **Budgets:** triangles per LOD per person, kit size raw and gzipped, 18 draws.
- **Retarget:**
  - over every frame of every clip, each bone's world direction on the new rig is within 5° of the pack rig's (as built, the trunk joints are held instead to the source's trunk lean, within 1.5°: R30);
  - in Idle, the feet are on the ground within 1 cm;
  - SitDown rests at a chair's height, 0.40–0.50 m, with both feet on the ground (R14; `SEAT` is re-measured in Stage 2);
  - crouch-walk's IK still reaches.
- **Uniqueness:** no two people share a recipe's macro set.
- **The motion library:**
  - every listed motion exists, and every motion retargets onto every body;
  - in every key, no vertex's distance to its main bone changes by more than 0.10 m from its rest distance (a fixed 0.35 m fails at rest, since a shin is 0.45 m long);
  - in standing motions, the feet are within 1 cm of the ground;
  - crouch keeps the pelvis below 0.75 of hip height;
  - jump lifts the pelvis.
- **Cast match:** the kit's bodies equal the cast's ids, so Hollis is baked only once he is in `CAST`.

## Left to the builder

- **Picks:** the exact MakeHuman clothes, hair and targets per person, within the roles and colours above.
- **LOD1:** decimation or a lighter proxy.
- **Quantisation:** the scheme that meets the kit budget.
- **Retarget method:** `SkeletonUtils.retargetClip` or hand-written math.
- **Hair shells:** how they're made, as long as they're opaque.
- **Tuning:** the look B constants, starting from the mockup's numbers.

## Stage 1 as built

The rulings made while building Stage 1 that change or fill in this design, one line each. The R numbers are the ones the code and tests cite.

- **R1:** Bram's eyes are 1.55–1.70 m up, not within 8 cm of `EYE_LINE` (1.49 m, from the pack's big heads). The 1.70–1.80 m height band holds, and Stage 2 re-measures `EYE_LINE` and `FACE_UP` on the new bodies, still one constant each.
- **R2:** the new GLBs go under `public/humans/` (`bram.glb`, `motions/ual.glb`), not `public/characters/`, and `public/.assetsignore` lists `humans`, so they are never deployed and today's character files and tests stay untouched.
- **R11:** no paid motions. Walk backwards, look around, wave and point are code clips; strafe left and right, crawl and hoe are only in paid parts and are left out; water is added to the farm work.
- **R13:** feet are grounded at run time, after `applyHip`: a foot below the ground is lifted by a two-bone leg IK that keeps the knee's bend plane and the foot's turn, or the foot is pitched if the leg can't reach. Each body's contact points are measured once.
- **R14:** Bram sits at a chair's height: the lowest hip or thigh vertex is 0.40–0.50 m up at the end of the sit, with both feet within 3 cm of the ground. `SEAT` and the world's seats are re-measured in Stage 2.
- **R15:** `Body.position` is held in hip heights, in the clips and the normalised rest alike, and `applyHip` scales it by each body's own hip height.
- **R16:** planting: when both feet float, the body drops by the lower foot's height, at most 6 cm, so a planted foot meets the ground. Airborne motions skip it.
- **R17:** jog, sprint and run-carrying count as airborne (their feet leave the ground); the deaths stay grounded.
- **R18:** only the eight limb joints (upper and lower arms and legs) align a source's rest pose by direction; every other joint takes its parent's alignment, so the torso, neck, head and shoulders are untouched.
- **R19:** the pelvis track is re-based sideways onto our rest pelvis, so clips from different sources stand in the same place; its height stays the source's, in hip heights.
- **R20:** the body has contact points too, on every fleshed bone except the shins and feet. A body below the ground is raised first, so it lies on the ground, not in it. The step is renamed `groundBody`.
- **R21:** each motion has a ground mode: 'off' for fall (the game places the body in the air), 'lift' for jump, roll, climb, jog, sprint and run-carrying (kept out of the ground, never lowered), 'plant' for the rest.
- **R22:** `groundBody`'s body pass is made cheap before it reaches the game: one transform per bone, a per-bone early-out, one matrix update per call. A standing or walking body transforms no contact points.
- **R23:** look B's cloth and hair darken towards a per-vertex hem distance, worked out once per body on a welded copy, so UV seams aren't hems. The face paint is placed in MakeHuman's UV layout, which every body shares.
- **R24:** the per-frame order is the mixer, then `applyHip`, then life, then `groundBody`. Grounding is last because life's sway moves the feet.
- **R25:** the Stage 1 look page loads `/humans/bram.glb`, `/humans/motions/ual.glb` and two of the pack's files, with no kit. Its smoke check requires no shader error and no exception. GPU timing, including the cost of the brows' and lashes' cutout, moves to Stage 3; Stage 1 reports only draw calls and triangles.
- **R26:** a pose guard: `restorePose` before the mixer update and `savePose` after it. three's mixer skips a write when its value hasn't changed, so without the guard last frame's edits would build up on held poses. The frame is restorePose, mixer update, savePose, applyHip, life, groundBody.
- **R27:** the look page's views use its own times of day (afternoon, dusk, night). Live motion runs in the R26 order. For screenshots, each person is frozen at 40% of their clip, so the shots are the same every run.
- **R28:** the branch is pushed only after the final whole-branch review and a leak scan of the whole branch, because the repo is public. The owner's gate report is kept outside the repo.
- **R29:** 'plant' stands an upright body on its lower foot: the body moves up or down, at most 6 cm, until that foot meets the ground. The knees keep the clip's bend instead of the IK bending them further.
- **R30:** the trunk (hips, abdomen, torso) is retargeted by height share along the spine, not joint for joint, so a long segment isn't tipped by a short one's turn. Bram's trunk leans as the source's does, within 1.5°.
- **R31:** each trunk joint takes its twist from the source segment at the top of its span, so Bram's chest faces as the source's does. The shoulders follow the source's chest, so the upper arms stay on Bram's chest. The neck keeps its world turn.
- **R32:** a fourth ground mode, 'settle' (the plant before R29: lower only, never raise), for the hurt motions that fall or rise, since R29's raise switched on and off in single keys there. Every 'plant' motion's ground offset changes by at most 1.5 cm from key to key at 30 keys a second; the farm `plant` motion is the one listed exception.
- **R33:** `hurt`, the standing flinch, moves to 'plant': its ground offset changes by 0.22 cm at most from key to key. A switch from idle to hurt and back no longer jumps between ground modes. The other hurt motions stay on 'settle'.
