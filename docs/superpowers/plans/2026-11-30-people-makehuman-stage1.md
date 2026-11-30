# New People, Stage 1 (Bram end to end) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **As built:** ruling R2 moved this plan's outputs to `public/humans/` and `public/humans/motions/`: `public/characters/people/bram.glb` is `public/humans/bram.glb`, and `public/characters/motions/ual.glb` is `public/humans/motions/ual.glb`. The tasks below keep the old paths; the spec's "Stage 1 as built" section lists the rulings.

**Goal:** Stage 1 builds Bram as a MakeHuman body in look B, with blink, jaw, gaze and life, and gives him the whole motion library (spec goal 7). He is drawn by the game's own renderer on a dev look page, next to today's Bram, so the owner can approve the look before the other 17 people are made.

**Architecture:**
- **Blender:** a script (MPFB2) writes `public/characters/people/bram.glb`. It holds a 23-bone skeleton with the pack's bone names and its rest directions, two LODs, UVs, parts named by role, and `blink`/`jaw` morph targets.
- **New game-side modules** under `src/render/human/`:
  - normalise that skeleton to translation-only rest bones;
  - retarget the pack's clips onto it once, so the clips are shared by every new body;
  - turn the morph targets into attributes;
  - paint look B in the body shader;
  - add a life layer after the mixer.
- **What stays the same:** Stage 1 changes nothing the game runs. `characters.ts`, `people.ts`, `kitFile.ts` and the kit are untouched; only a dev exhibit uses the new modules. Stage 2 gets its own plan after the owner's gate.

**Tech Stack:** Blender 5.2.2 LTS with MPFB 2.0.18 (Python, headless); three.js 0.187; TypeScript; vitest; the dev look page (`baselook.html` at `/?look=1`) and `scripts/shots.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-30-people-makehuman-design.md`. It's approved; read it first. This plan covers its **Stage 1** only.

## Global Constraints

- **Assets:** CC0 only. Every MakeHuman asset used, and every garment we make, is listed in `tools/people/assets.lock.json`. Our own garments are licence CC0, source `ours`.
- **Public repo:** no local paths, usernames or keys in committed files. Before each commit, run the leak scan: `git diff origin/main | grep -cE '^\+.*(/Us[e]rs/|/priv[a]te/tmp|scr[a]tchpad)'` (the brackets stop the line matching itself) must print `0`, and the added lines must not contain the owner's username either.
- **MakeHuman packs and the Universal Animation Library downloads:**
  - downloaded **once** into `.cache/makehuman/`, which is gitignored;
  - never fetched in a loop, a test or CI (the site bans bots by IP);
  - CI never runs Blender, and the GLBs are committed.
- **No image textures** reach the game. Look B is painted in code.
- **Budgets per person:** LOD0 ≤ 20,000 triangles; LOD1 ≤ 5,000 triangles.
- **Bram's measurements:** he stands 1.70–1.80 m in Idle, and his eyes are within 8 cm of `EYE_LINE.stand` = 1.49 m.
- **Skeleton:** the 23 pack joint names, as GLTFLoader gives them (dots dropped):
  `Bone FootL Body Hips Abdomen Torso Neck Head ShoulderL UpperArmL LowerArmL FistL ShoulderR UpperArmR LowerArmR FistR UpperLegL LowerLegL UpperLegR LowerLegR PoleTargetL FootR PoleTargetR`
  - **One hierarchy change from the pack:** `Foot.L`/`Foot.R` are children of `LowerLeg.L`/`LowerLeg.R`, not of `Bone`.
- **Orientation:** the model faces +Z, feet at y = 0, and units are metres.
- **The game is untouched in Stage 1.** Don't change `src/render/characters.ts`, `src/render/people.ts`, `src/render/kitFile.ts`, `src/render/baked/kit.bin`, `src/people/cast.ts` or `src/people/bodies.ts`.
- **Browser runs:**
  - in a throwaway Chrome profile, never under `/usr/local/bin/timeout`;
  - skipped while `pgrep -il hearthstone` finds anything;
  - never touching save slots 1–2;
  - never on port 5391.
- **Work happens in the worktree** `.worktrees/people` on branch `feat/people-makehuman`, cut from `origin/main`.

## Review Focus

1. **A rest pose that differs from the pack's** (MakeHuman's A-pose against the pack's rest) makes every retargeted clip bend the arms wrong. Task 2's test pins every bone's rest direction to within 3° of the pack's.
2. **Twisting at wrists, shoulders and knees** from the merged weights, in the extreme clips (SitDown, Death/lie, crouchWalk, chop). Task 3's test bounds every skinned vertex's distance from its main bone in every key of those clips, and Task 8 shoots the poses.
3. **Blink and jaw deltas applied after skinning** would swim with the head's turn. Task 6's test checks the deltas are added before `#include <skinning_vertex>`.
4. **The player behind or beside Bram:** the head must not snap or flip at ±180°. Task 7's test walks the eye in a full circle round him.
5. **An asset pack updated upstream** would silently change a file. Task 1's lock pins each file's sha256, and Task 2's script refuses a mismatch.

---

### Task 1: Worktree, cache and the asset lock

**Files:**
- Create: `.worktrees/people` (`git worktree add -b feat/people-makehuman .worktrees/people origin/main`)
- Copy in and commit: `docs/superpowers/specs/2026-11-30-people-makehuman-design.md` and this plan.
- Modify: `.gitignore` (add `.cache/`)
- Create: `tools/people/README.md`, `tools/people/assets.lock.json`, `tools/people/lock.ts`
- Test: `tests/people/assetsLock.test.ts`

**Interfaces:**
- Produces: `tools/people/lock.ts`:
  - `export interface LockedAsset { id: string; pack: string; file: string; sha256: string | null; licence: 'CC0'; source: 'makehuman' | 'ours' }`
  - `export function readLock(path?: string): LockedAsset[]`, which throws on any entry whose `licence !== 'CC0'`.

- [ ] **Step 1: Set up MPFB and the packs, once.**
  - Install MPFB 2.0.18 into Blender 5.2.2 as an extension, enabled for background runs, using Blender's extension command line or `bpy.ops.extensions`.
  - Download `makehuman_system_assets` (CC0, about 267 MB) and `faceunits01` (CC0) **once** into `.cache/makehuman/`, then load them into MPFB's library.
  - Verify: `/Applications/Blender.app/Contents/MacOS/Blender --background --python-expr "import sys; print([m for m in sys.modules if 'mpfb' in m][:1])"` prints a non-empty list.
  - Write the exact commands that worked into `tools/people/README.md`, along with the pinned versions and the "download once, never in CI" rule.
- [ ] **Step 2: Write the failing test** `tests/people/assetsLock.test.ts`:
  ```ts
  test('every locked asset is CC0, unique, and a MakeHuman file carries its sha256', () => {
    const lock = readLock();
    expect(lock.length).toBeGreaterThan(0);
    expect(new Set(lock.map((a) => a.id)).size).toBe(lock.length);
    for (const a of lock) {
      expect(a.licence).toBe('CC0');
      if (a.source === 'makehuman') expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
  test('readLock refuses a non-CC0 entry', () => { /* write a temp lock with licence 'CC-BY' → expect(() => readLock(tmp)).toThrow(/CC0/) */ });
  ```
- [ ] **Step 3:** Run `npx vitest run tests/people/assetsLock.test.ts`. It should FAIL, because `lock.ts` doesn't exist yet.
- [ ] **Step 4: Implement `readLock`, and fill `assets.lock.json`** with the assets Bram will use (Task 2 adds to it as it picks). Take each sha256 from the cached file, and confirm each one's CC0 licence on its pack page.
- [ ] **Step 5:** Run the test. It should PASS.
- [ ] **Step 6:** Run the leak scan, which must print 0. Then commit: `git add .gitignore tools/people tests/people/assetsLock.test.ts docs/superpowers/specs/2026-11-30-people-makehuman-design.md docs/superpowers/plans/2026-11-30-people-makehuman-stage1.md && git commit -m "feat(people): MakeHuman asset lock, CC0 only, and the people design and stage 1 plan"`

### Task 2: Bram's recipe and the Blender script

**Files:**
- Create: `tools/people/people.json` (Bram's entry only), `tools/people/make_people.py`, `public/characters/people/bram.glb`
- Test: `tests/people/humanFile.test.ts`

**Interfaces:**
- Consumes: `tools/people/assets.lock.json` (Task 1). The script refuses any asset whose sha256 differs from its lock entry.
- Produces: `public/characters/people/<id>.glb`. Task 5 relies on this contract:
  - **The armature:** a root named `CharacterArmature` holding the 23 bones above (as Blender names them, with dots).
    - Foot.L/Foot.R sit under LowerLeg.L/LowerLeg.R.
    - Every bone's rest direction (head to the child it leads to) is within 3° of the same bone's in the pack's `Casual_Male.glb` bind pose.
  - **Two SkinnedMeshes on that armature,** `lod0` and `lod1`, each with:
    - UV0;
    - primitives whose material names are each one of `skin hair shirt trousers accent features eyes spare`;
    - no textures.
  - **Morph targets:** `lod0` has `blink` (both eyes shut) and `jaw` (jaw open about 20°); `lod1` has `blink`.
  - **Placement:** metres, feet at y = 0, facing +Z.
- `people.json` entry shape:
  `{ "id": "bram", "sex": "male", "macros": { "gender", "age", "muscle", "weight", "height", "proportions", "african", "asian", "caucasian" }, "targets": [{ "path", "weight" }], "clothes": [assetId], "hair": assetId | {"shell": params}, "eyes": assetId, "eyebrows": assetId, "eyelashes": assetId, "look": { "stubble": 0..1, "ageLines": 0..1, "dirt": 0..1 } }`
  - Bram's brief, from the spec: a lumberjack and farmer, about 45, broad, friendly, in workwear (shirt, work trousers, a vest or apron), with stubble and medium dirt. His skin and hair match `paletteFor('bram')`'s colours.
  - His `race.*` macros agree with that skin tone.

- [ ] **Step 1: Write the failing test** `tests/people/humanFile.test.ts`. Load the GLB with GLTFLoader in Node the way `tests/render/characterFiles.test.ts` does, then assert:
  - the bone-name set equals the 23 names;
  - `FootL.parent.name === 'LowerLegL'`, and `FootR.parent.name === 'LowerLegR'`;
  - every bone's rest direction is within 3° of `Casual_Male.glb`'s;
  - lod0 triangles ≤ 20,000 and lod1 ≤ 5,000;
  - every material name is in the role list;
  - both meshes have a `uv` attribute;
  - lod0's `morphTargetDictionary` has `blink` and `jaw`, and lod1's has `blink`;
  - his height from the bounding box is in [1.70, 1.80];
  - the centroid of the `eyes` part has z > the Head bone's world z (he faces +Z), and its y is within 0.08 m of 1.49;
  - `readLock()` holds every asset id named in `people.json`.
- [ ] **Step 2:** Run `npx vitest run tests/people/humanFile.test.ts`. It should FAIL, because the GLB is missing.
- [ ] **Step 3: Implement `tools/people/make_people.py`.** It runs as `Blender --background --python tools/people/make_people.py -- --only bram --out public/characters/people`, without `--factory-startup`. In order:
  1. `HumanService.create_human`, then set the macros and load the targets.
  2. Add the clothes, hair, eyes, brows and lashes with `material_type="GAMEENGINE"`, then refit.
  3. Add the `game_engine` rig, and load `faceunits01`.
  4. Build the Export copy with `bake_masks` and `remove_helpers`.
  5. Pose the armature so every mapped bone points along the pack's rest direction, then apply that as the rest pose.
  6. Build the 23-bone armature at those joints. Merge the `game_engine` vertex groups into it: spine_01→Abdomen; spine_02 and spine_03→Torso; neck_01→Neck; head→Head; clavicle→Shoulder; upperarm→UpperArm; lowerarm→LowerArm; hand plus every finger bone→Fist; thigh→UpperLeg; calf→LowerLeg; foot plus ball→Foot; pelvis→Hips.
  7. Keep `eyeBlinkLeft` + `eyeBlinkRight` as `blink` and `jawOpen` as `jaw`, and delete the other shape keys.
  8. Join each LOD's objects into one mesh, with material slots renamed to roles. LOD1 is a decimated copy, or the `male1591` proxy with simplified clothes (your call).
  9. Strip the images, apply transforms, and export GLB with `export_morph=True` and `export_skins=True`.
  - If the system pack has no fitting garment, model it here and lock it as `source: "ours"`. Hair must be an opaque shell, not alpha cards.
- [ ] **Step 4:** Run the Blender command, then the test. It should PASS. Report Bram's LOD0 and LOD1 triangle counts and the GLB's size.
- [ ] **Step 5:** Run the leak scan, which must print 0. Commit: `git add tools/people public/characters/people tests/people/humanFile.test.ts && git commit -m "feat(people): Bram made with MakeHuman (MPFB2): 23-bone pack skeleton, two LODs, blink and jaw"`

### Task 3: Translation-only rest and the shared retarget

**Files:**
- Create: `src/render/human/rig.ts`
- Test: `tests/render/human/rig.test.ts`

**Interfaces:**
- Consumes: `bram.glb` (Task 2), `public/characters/anims.glb`, and `motionClips` from `src/render/characters.ts` (unchanged).
- Produces:
  - `export const HUMAN_JOINTS: readonly string[]`: the 23 loader names above.
  - `export interface HumanRig { readonly root: THREE.Object3D; readonly bones: ReadonlyMap<string, THREE.Bone>; readonly hipHeight: number }`
  - `export function normaliseRig(root: THREE.Object3D, meshes: readonly THREE.SkinnedMesh[]): HumanRig`
    - Every bone's rest becomes identity rotation and unit scale, with position = its rest world offset from its parent.
    - Each mesh's `boneInverses` are rebuilt from the bones' world rest positions, then rebound.
    - `hipHeight` is `Body`'s rest world y.
  - `export interface SourceRig { readonly root: THREE.Object3D; readonly worldRest: ReadonlyMap<string, THREE.Quaternion>; readonly align: ReadonlyMap<string, THREE.Quaternion>; readonly hipHeight: number }`
    - `align` holds, per joint, the shortest-arc rotation from the **pack's** rest direction of our joint to the source's rest direction of its mapped bone.
    - It is identity for the pack itself. Every new body's rest is within 3° of the pack's (Task 2), so the pack's directions stand for all bodies and one clip fits them all.
  - `export type JointMap = Readonly<Record<string, string>>`: our joint name to the source's bone name.
    - `export const PACK_MAP: JointMap` is the identity over `HUMAN_JOINTS` minus the PoleTargets.
    - The `Body` entry names the source's pelvis bone.
  - `export function sourceRig(root: THREE.Object3D, map: JointMap, packRoot: THREE.Object3D): SourceRig`
  - `export function retargetClip(clip: THREE.AnimationClip, src: SourceRig, map: JointMap): THREE.AnimationClip`
    - It samples the source rig at the clip's key times, resampled to 30 keys/s when the source has more.
    - For each of our joints with a mapped bone, the world rotation is W(t)·W_rest⁻¹·align. The new local is the parent's world⁻¹·world in the **new** hierarchy, where Foot's parent is LowerLeg.
    - Joints with no mapped bone hold identity.
    - **Output:** quaternion tracks for every mapped joint, plus one position track, `Body.position` = the source pelvis' world position ÷ `src.hipHeight`. No scale tracks.
  - `export function applyHip(rig: HumanRig): void`: after the mixer, it multiplies `Body.position` by `rig.hipHeight`.

- [ ] **Step 1: Write the failing tests** in `tests/render/human/rig.test.ts`:
  - `normaliseRig keeps the rest mesh`: after normalising, every bone's quaternion is identity and its scale is (1, 1, 1). Every lod0 vertex's skinned position at rest (`SkinnedMesh.getVertexPosition`) equals its pre-normalise position within 1e-5 m.
  - `retarget matches the pack's motion bone for bone`: for every clip of `anims.glb` (all 17) and every motion in `motionClips(pack)` (the code clips too), retargeted with `PACK_MAP`, check every 5th key. Each joint's world delta on Bram's rig equals the pack's within 1e-4 rad (`q.angleTo`).
  - `align is identity for the pack`: every `sourceRig(pack…).align` quaternion is within 1e-6 of identity.
  - `only Body moves by position, and nothing scales`: across all retargeted clips, the tracks are `.quaternion` tracks plus exactly one `Body.position`, and none is `.scale`.
  - `Bram's feet meet the ground`:
    - In Idle at t = 0, after `applyHip`, the lowest vertex of the Foot-weighted region has y in [-0.01, 0.01].
    - Over all of Walk, the per-key minimum foot y stays in [-0.02, 0.03].
  - `Bram sits on the seat`: in SitDown's last key, the lowest vertex weighted to Hips or UpperLeg has y within 0.03 of `SEAT.height` (0.251).
  - `no limb twists apart`: in every key of SitDown, Death, crouchWalk and chop, every lod0 vertex stays within 0.35 m of its highest-weight bone's world position.
- [ ] **Step 2:** Run `npx vitest run tests/render/human/rig.test.ts`. It should FAIL, because `rig.ts` doesn't exist yet.
- [ ] **Step 3: Implement `rig.ts`.** Allocation is fine here; this runs once at load.
- [ ] **Step 4:** Run the test. It should PASS.
- [ ] **Step 5:** Commit: `git add src/render/human/rig.ts tests/render/human/rig.test.ts && git commit -m "feat(human): translation-only rest rigs and one retarget of the pack's clips for every new body"`

### Task 4: The motion library: every motion, for every body

**Files:**
- Create:
  - `src/render/human/motions.ts`
  - `scripts/pack-motions.mjs`
  - `public/characters/motions/ual.glb` (the chosen Universal Animation Library clips on their own rig, trimmed, CC0)
- Modify: `tools/people/assets.lock.json` (the two UAL downloads, CC0, with sha256)
- Test: `tests/render/human/motions.test.ts`

**Interfaces:**
- Consumes: `sourceRig`, `retargetClip`, `PACK_MAP`, `JointMap` and `normaliseRig` (Task 3); `motionClips` from `src/render/characters.ts`.
- Produces:
  - `export type HumanMotion =` the union of the names in `MOTION_LIBRARY`.
  - `export const MOTION_LIBRARY: readonly { readonly name: string; readonly from: 'pack' | 'code' | 'ual'; readonly clip: string; readonly loop: boolean; readonly kind: 'stand' | 'move' | 'work' | 'hurt' }[]`
    - It covers at least these names, as in spec goal 7:
      - **stand:** `idle lookAround talk wave point cheer defeat sitDown sit standUp`
      - **move:** `walk walkBack strafeL strafeR jog sprint crouchIdle crouchWalk crawl jump roll climb fall`
      - **work:** `chop dig hoe plant harvest pickUp carry carryRun push drink`
      - **hurt:** `hurt dieForward dieBack lie getUp`
    - Where the pack and UAL both have a motion, the plan picks the UAL one when it looks better on Bram (your call, noted in the file). Otherwise the pack's.
    - `talk`, `chop`, `dig` and `crouchWalk` may stay code-built.
  - `export const UAL_MAP: JointMap`: our 23 joints mapped to UAL's bones. Its fingers are dropped.
  - `export function humanMotions(pack: readonly THREE.AnimationClip[], packRoot: THREE.Object3D, ual: { root: THREE.Object3D; clips: readonly THREE.AnimationClip[] }): Map<string, THREE.AnimationClip>`: every library entry, retargeted.

- [ ] **Step 1: Fetch the UAL downloads once.** Download Universal Animation Library 1 and 2, the **free standard downloads** (CC0), **once** into `.cache/ual/`. Lock both with their sha256.
  - If a needed motion is only in a paid part, report it and leave it out, since buying is the owner's call.
  - List their clip names, and pick one per library entry.
- [ ] **Step 2: Implement `scripts/pack-motions.mjs`** (Node, GLTFLoader and GLTFExporter, like `scripts/pack-characters.mjs`). It writes `public/characters/motions/ual.glb` holding only the UAL skeleton and the chosen clips, resampled to 30 keys/s. Target: ≤ 6 MB on disk.
- [ ] **Step 3: Write the failing tests:**
  - every `MOTION_LIBRARY` name is unique, and every `kind` holds at least the names listed above;
  - `humanMotions(...)` returns a clip for every entry;
  - every clip's tracks are quaternions plus one `Body.position`, and none is `.scale`.
  - **On Bram** (Task 2), for every motion:
    - in every 5th key, every lod0 vertex stays within 0.35 m of its highest-weight bone (Review Focus 2);
    - for `idle lookAround talk wave point cheer`, the lowest foot vertex in key 0 is in [-0.01, 0.01];
    - for `crouchIdle crouchWalk`, Body's world y stays below 0.75 × `hipHeight` in every key;
    - for `jump`, Body's highest world y is above 1.1 × `hipHeight`;
    - for `dieForward dieBack lie`, the last key's Head is below 0.5 m.
  - The motions' JSON size (`clip.toJSON` of all of them), gzipped, is under 3 MB: the kit's motion budget.
- [ ] **Step 4:** Run `npx vitest run tests/render/human/motions.test.ts`. It should FAIL.
- [ ] **Step 5: Implement `motions.ts`.** Build each source rig once and retarget each clip once.
- [ ] **Step 6:** Run the test. It should PASS.
- [ ] **Step 7:** Run the leak scan, which must print 0. Commit: `git add src/render/human/motions.ts scripts/pack-motions.mjs public/characters/motions tools/people/assets.lock.json tests/render/human/motions.test.ts && git commit -m "feat(human): the motion library: the pack's 17 clips, the code clips and Universal Animation Library motions, retargeted for every body"`

### Task 5: Preparing a human: one mesh per LOD, roles and deltas

**Files:**
- Create: `src/render/human/prepare.ts`
- Test: `tests/render/human/prepare.test.ts`

**Interfaces:**
- Consumes: `normaliseRig` and `HumanRig` (Task 3), and `Palette` from `src/people/bodies.ts`.
- Produces:
  - `export const HUMAN_ROLES = ['skin', 'hair', 'shirt', 'trousers', 'accent', 'features', 'eyes', 'spare'] as const; export type HumanRole = (typeof HUMAN_ROLES)[number];`
  - `export interface HumanTemplate { readonly root: THREE.Object3D; readonly rig: HumanRig; readonly lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh] }`
  - `export function prepareHuman(gltfScene: THREE.Object3D): HumanTemplate`
    - Each LOD is merged into one SkinnedMesh with the attributes `position, normal, uv, skinIndex, skinWeight, part (Uint8, the index in HUMAN_ROLES), blinkDelta (f32×3), jawDelta (f32×3), eyeCentre (f32×3)`.
    - **Deltas:** they come from the `blink` and `jaw` morph targets and are zero where a target is absent. LOD1's jawDelta is all zero.
    - **eyeCentre:** each eye vertex holds its own eyeball's centroid (left or right, split by sign of x); other vertices hold zero.
    - The morph targets themselves are removed.
  - `export function makeHuman(t: HumanTemplate): { person: THREE.Object3D; rig: HumanRig; lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh] }`: a `SkeletonUtils.clone`, with its own rig.
  - `export function setHumanLod(lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh], lod: 0 | 1): void`

- [ ] **Step 1: Write the failing tests:**
  - every attribute listed above is present on both LODs;
  - `part` values are all below 8, and each role the GLB names maps to its own index;
  - every vertex with |blinkDelta| > 1e-4 lies within 0.06 m of an `eyeCentre`;
  - every vertex with |jawDelta| > 1e-4 is below the eyes' centroid y and within 0.15 m of the Head bone;
  - LOD1's jawDelta is all zero;
  - two `makeHuman` clones have different `Bone` objects but share their geometry;
  - `setHumanLod(lods, 1)` hides lod0 and shows lod1.
- [ ] **Step 2:** Run `npx vitest run tests/render/human/prepare.test.ts`. It should FAIL.
- [ ] **Step 3: Implement `prepare.ts`.** Reuse `weldPart`'s approach from `characters.ts` by importing it; don't copy it.
- [ ] **Step 4:** Run the test. It should PASS.
- [ ] **Step 5:** Commit: `git add src/render/human/prepare.ts tests/render/human/prepare.test.ts && git commit -m "feat(human): a human's LODs as one mesh each, with role parts, UVs and blink, jaw and eye attributes"`

### Task 6: Look B, the human body material

**Files:**
- Create: `src/render/human/lookB.ts`
- Test: `tests/render/human/lookB.test.ts`

**Interfaces:**
- Consumes: `HumanTemplate`, `HUMAN_ROLES` (Task 5), and `Palette`.
- Produces:
  - `export const HUMAN_PROGRAM = 'humanBodyB'`
  - `export interface HumanLook { readonly age: number; readonly stubble: number; readonly ageLines: number; readonly dirt: number; readonly undertone: number }`. Values are 0..1, taken from `people.json`'s macros and look fields.
  - `export interface HumanUniforms { readonly blink: { value: number }; readonly jaw: { value: number }; readonly gaze: { value: THREE.Vector2 } }`
  - `export function dressHuman(person: THREE.Object3D, p: Palette, look: HumanLook): HumanUniforms`
    - Gives each person one `MeshPhysicalMaterial` with `onBeforeCompile`. Every person shares one program key, `HUMAN_PROGRAM`.
    - Colours come from `p` by role: features `FEATURE_COLOUR`, eyes white with a painted iris.
  - `export function humanDepthMaterial(m: THREE.MeshPhysicalMaterial): THREE.MeshDepthMaterial`: shadows that see the same deltas.
- **The look:** port `mockup-people-gta.html` variant B, as its constants stand, keyed on `vUv` instead of the bind-pose wrap:
  - skin wrap and terminator redness, a per-person undertone, soft spec;
  - age lines scaled by `ageLines`, stubble by `stubble`, blush;
  - a cloth fold normal, stitching and edge wear, hem dirt by `dirt`;
  - a hair strand normal and anisotropic sheen;
  - an eye iris and glint, and lash and brow cutout (`discard`) on `features` only.
  - **Vertex stage:** `transformed += blinkDelta * uBlink + jawDelta * uJaw;`. Eye vertices (part == eyes) rotate about `eyeCentre` by `uGaze` (yaw, pitch), clamped to ±0.35 and ±0.25 rad.

- [ ] **Step 1: Write the failing tests**, in the style of `tests/render/figure/bodyMaterial.test.ts`, running `onBeforeCompile` on a fake shader:
  - The vertex source holds the delta line **before** `#include <skinning_vertex>`.
  - The gaze rotation applies only when `part` equals the eyes index.
  - Two persons' materials return the same `customProgramCacheKey()`.
  - `dressHuman`'s uniforms are the ones the material's shader reads, so changing `blink.value` shows in `shader.uniforms.uBlink.value`.
  - The fragment source has `discard` only inside the features branch.
  - The depth material carries the same delta line.
- [ ] **Step 2:** Run `npx vitest run tests/render/human/lookB.test.ts`. It should FAIL.
- [ ] **Step 3: Implement `lookB.ts`.**
- [ ] **Step 4:** Run the test. It should PASS. Then run `npm run typecheck`, which should be clean.
- [ ] **Step 5:** Commit: `git add src/render/human/lookB.ts tests/render/human/lookB.test.ts && git commit -m "feat(human): look B in the body shader: skin, face, cloth, hair, eyes; blink, jaw and gaze in bind space"`

### Task 7: Life: breathing, weight shift, look-at and blink

**Files:**
- Create: `src/render/human/pure/life.ts`, `src/render/human/life.ts`
- Test: `tests/render/human/life.test.ts`

**Interfaces:**
- Consumes: `HumanRig` and `applyHip` (Task 3), `HumanUniforms` (Task 6), and `blinkAmount` from `src/people/faces.ts`.
- Produces:
  - **`pure/life.ts`** (no three.js, allocates nothing per call):
    - `export const LIFE = { range: 4, headYawMax: 1.0, headPitchMax: 0.45, neckShare: 0.4, eyeYawMax: 0.35, eyePitchMax: 0.25, easeS: 0.35, behind: 2.1 } as const`
      - `behind` is in radians: past this angle off the facing, there is no look.
    - `export interface LifeState { yaw: number; pitch: number; eyeYaw: number; eyePitch: number }`
    - `export interface LifeOut { breath: number; sway: number; neckYaw: number; neckPitch: number; headYaw: number; headPitch: number; eyeYaw: number; eyePitch: number; blink: number }`
    - `export function lifeStep(s: LifeState, t: number, dt: number, seed: number, dx: number, dy: number, dz: number, facing: number, standing: boolean, out: LifeOut): void`
      - `(dx, dy, dz)` is the eye minus the head, in world space.
      - The eyes lead and the head follows by exponential ease (`easeS`).
      - Sway is 0 when not standing.
  - **`life.ts`:** `export function applyLife(rig: HumanRig, out: LifeOut, u: HumanUniforms): void`
    - Runs after the mixer and after `applyHip`.
    - Breath scales the Torso (1 + 0.012·breath) and lifts the Shoulders.
    - Sway turns Hips and Body.
    - Neck and Head are premultiplied by yaw and pitch.
    - It sets `u.gaze` and `u.blink`.

- [ ] **Step 1: Write the failing tests** for `lifeStep`:
  - **Eye at 5 m, in front:** the targets are 0, and from a held look the angles ease back toward 0 with no step bigger than `dt/easeS` of the gap.
  - **Eye at 2 m, 30° to the side:** after 2 s, headYaw + neckYaw is within 0.02 of 30° (0.524 rad). The eyes reach their share sooner than the head.
  - **Eye walked round a full circle at 2 m** in 1° steps (Review Focus 4): no frame's headYaw changes by more than 0.05 rad, and |headYaw| never exceeds `headYawMax`.
  - **Behind:** past `behind` (2.1 rad), the target is 0.
  - **Sitting:** `standing = false` gives `sway` = 0.
  - **No allocation:** a source scan finds no `new `, `[`-literal or `{`-literal inside `lifeStep`'s body (the pattern of `tests/render/husk/joints.test.ts`).
  - For `applyLife`, on a synthetic rig: Torso scale y equals 1 + 0.012·breath, and `u.gaze.value` equals (eyeYaw, eyePitch).
- [ ] **Step 2:** Run `npx vitest run tests/render/human/life.test.ts`. It should FAIL.
- [ ] **Step 3: Implement both files.** Blink: `out.blink = blinkAmount(seed, t)`.
- [ ] **Step 4:** Run the test. It should PASS.
- [ ] **Step 5:** Commit: `git add src/render/human tests/render/human/life.test.ts && git commit -m "feat(human): life after the mixer: breath, weight shift, eyes then head to the player within 4 m, blink"`

### Task 8: The dev exhibits and the owner's gate

**Files:**
- Create: `src/dev/exhibits/human-bram.ts`, `src/dev/exhibits/human-bram-poses.ts`, `src/dev/exhibits/human-bram-motions.ts`
- Report: written to a temporary folder outside the repo, not committed. It holds the shots and numbers for the owner.

**Interfaces:**
- Consumes everything above, plus `Exhibit` from `src/dev/exhibit.ts`, and `loadKit`, `makePerson`, `dressPerson`, `applyProportions` as `src/dev/exhibits/bodies.ts` uses them (for today's Bram).
- **`human-bram`** (name equals the file name):
  - **Placement:** new Bram on the left and today's Bram (`Worker_Male`, `paletteFor('bram')`) on the right, 1.2 m apart, both in Idle.
  - **Camera:** at talking distance, eye at (0, 1.6, 2.2), target (0, 1.45, 0).
  - **Life:** on, with the camera position as the eye.
  - **Loading:** it fetches `/characters/people/bram.glb` and `/characters/anims.glb` with GLTFLoader (a dev page only; the game still never fetches a GLB), and `settled()` waits for both.
- **`human-bram-motions`:** every `MOTION_LIBRARY` motion, one Bram each, in a grid of rows by `kind`, all playing live.
  - In shots, each one is frozen at 40 % of its clip.
  - The page logs the grid's order, so the report can name each one.
  - `human-bram-motions` is the view the owner opens to watch them move.
- **`human-bram-poses`:** four new Brams in a row, frozen at Walk mid-stride, chop mid-swing, SitDown's last key and Death's last key, shot from three-quarter front. This covers Review Focus 2.

- [ ] **Step 1: Write the exhibits.** Run `npm run typecheck`; it should be clean. The look page imports every exhibit eagerly, so run `npx vitest run tests/dev` too; it should pass.
- [ ] **Step 2: Run the full gate:** `npm run typecheck && npx vitest run && npm run build`. All of it must pass, and `index-*.js` must not grow by more than 1 kB, since the exhibits are dev only. Run the leak scan, which must print 0.
- [ ] **Step 3: Shoot the views** (if `pgrep -il hearthstone` finds nothing):
  ```
  node scripts/shots.mjs --out <tmp>/bram-gate --presets low,high --port 5342 --query 'look=1' --only human-bram-day,human-bram-dusk,human-bram-night,human-bram-poses-day,human-bram-motions-day
  ```
  Each view must print a SHOT line with `settled: true`. Note each view's `calls` and `triangles`.
- [ ] **Step 4: Commit:** `git add src/dev/exhibits/human-bram.ts src/dev/exhibits/human-bram-poses.ts src/dev/exhibits/human-bram-motions.ts && git commit -m "feat(dev): the new Bram beside today's, and his poses, on the look page"`. Then push the branch: `git push -u origin feat/people-makehuman`. There is no PR in Stage 1.
- [ ] **Step 5: The gate.** Send the owner the high and low shots, in Cantonese, with:
  - LOD0 and LOD1 triangles, and the GLB size;
  - the calls and triangles of `human-bram-day` against today's Bram alone;
  - the dev page URL to look for themselves;
  - one question: is this the face, head size, skin, hair and clothes to make the other 17 by, and what should change?

  Their answers become the defaults in `people.json` for Stage 2's plan.
