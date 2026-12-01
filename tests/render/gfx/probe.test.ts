import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import { buildGrass, type GrassUniforms } from '../../../src/render/base/grass';
import { bladeAt, bladeHeight, grassDraw, grassInReach, grownShare, maskTexel, maskUv } from '../../../src/render/base/pure/grassField';
import { LEAF_SHARE, TREE_SHAPES, buildForest, buildTree } from '../../../src/render/base/trees';
import { treadPath, troddenMask, unwornMask, wearYard } from '../../../src/render/base/trodden';
import { FRAME_FIT_MS, GPU_FIT_MS, frameMs, medianMs, pickPreset, type Measured } from '../../../src/render/gfx/auto';
import { HELD_DAY, heldIntensity } from '../../../src/render/gfx/envPolicy';
import { Finish, type FinishHold } from '../../../src/render/gfx/finish';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { MASK_SPAN, MASK_TEXELS } from '../../../src/render/gfx/paint/baseMask';
import { GROUND_SETS } from '../../../src/render/gfx/paint/groundSets';
import { setJob, setShape, type CardSet, type SetSpec } from '../../../src/render/gfx/paint/pbr';
import { PLANT_CARDS } from '../../../src/render/gfx/paint/plantCards';
import {
  BUSY_BAND_MAX, BUSY_MAX, BUSY_TARGET_MS, HIGH_PRICE, MEDIUM_PRICE, PROBE_FIGURES, PROBE_HUSKS, PROBE_LOOK, buildProbeScene, busyDraws, busyScale, chipPrice, measureTimes, presetVerdict,
  runProbe,
} from '../../../src/render/gfx/probe';
import { CARD_STAND, PROBE_CARDS, PROBE_SHEET } from '../../../src/render/gfx/probeParts';
import { presetValues, type Device, type GraphicsValues, type Preset } from '../../../src/render/gfx/settings';
import { WARM_LAYER, depthKind } from '../../../src/render/gfx/shadowWarm';
import { WARM_STEP_MIN_IDLE_MS } from '../../../src/render/gfx/startup';
import { SkyDome } from '../../../src/render/gfx/skyDome';
import { skyLight } from '../../../src/render/gfx/skyLight';
import { fogDensity } from '../../../src/render/gfx/skyLook';
import { Surfaces, sessionSurfaces } from '../../../src/render/gfx/surfaces';
import { WIND } from '../../../src/render/gfx/wind';
import { CANYON } from '../../../src/render/maze/stone';
import { HERD_NAME } from '../../../src/render/husk/herd';
import { huskMaterials } from '../../../src/render/husk/materials';
import { HUSK_H } from '../../../src/render/husk/pure/frame';
import { POSED_FLOATS, composeJoints } from '../../../src/render/husk/pure/joints';
import { P, POSE_LEN } from '../../../src/render/husk/pure/motion';
import { HuskMotion } from '../../../src/render/husk/pure/motionDriver';
import { idlePhase } from '../../../src/render/husk/pure/rig';
import { RAG_TRIANGLES, huskShape } from '../../../src/render/husk/shape';
import { skyAt } from '../../../src/render/sky';
import { drawCost, tell } from '../drawCost';
import { fakeRenderer } from '../fakeRenderer';

const desk = { touch: false, shortSide: 1080 };

/**
 * What each aware thing hears (gfx/aware's makeAware, wrapped so each graphics(v) is written down): the thing's name, the
 * values, and how far the rig's log had got when it heard them (`at`: its length then), so a test can tell what the grass
 * and the tree were told before which compile and which frame.
 */
const heard = vi.hoisted(() => ({ log: [] as { name: string; values: unknown; at: number }[], rigLog: [] as string[] }));
vi.mock('../../../src/render/gfx/aware', async (orig) => {
  const real = await orig<typeof import('../../../src/render/gfx/aware')>();
  return {
    ...real,
    makeAware: <T extends THREE.Object3D>(o: T, a: import('../../../src/render/gfx/aware').Aware): T => real.makeAware(o, a.graphics === undefined ? a : {
      ...a,
      graphics: (v: Readonly<GraphicsValues>) => {
        heard.log.push({ name: o.name, values: v, at: heard.rigLog.length });
        a.graphics!(v);
      },
    }),
  };
});

/**
 * The light from the sky's baker and its warm step (gfx/envLight): Node has no WebGL to bake with, so each bake is a
 * map that counts its disposes, and each bake, timed bake and warm step goes into `log` (the rig's, once one is made).
 * The warm step hands back `parts` parts to come (WarmStep), each logged as it runs: none unless a test says.
 */
const envMock = vi.hoisted(() => ({
  log: [] as string[],
  maps: [] as { texture: unknown; disposed: number }[],
  parts: 0,
}));
vi.mock('../../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../../src/render/gfx/envLight')>();
  const THREE = await import('three');
  return {
    ...real,
    warmEnv: () => {
      envMock.log.push('warmEnv');
      let left = envMock.parts;
      const part = (): unknown => (envMock.log.push('warmEnv part'), --left > 0 ? part : undefined);
      return left > 0 ? part : undefined;
    },
    pmremBaker: () => ({
      bake: () => {
        envMock.log.push('bake');
        const map = { texture: new THREE.Texture(), disposed: 0, dispose() { this.disposed++; } };
        envMock.maps.push(map);
        return map;
      },
      timeBake: () => (envMock.log.push('timed'), 1),
      release: () => void envMock.log.push('release'),
    }),
  };
});

/** The sky the test is drawn under: dusk, as the shots tool's dusk views (spec §6.4). */
const DUSK = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 });
/** The least renderer the test's light from the sky is built on: whether it can draw into half-float targets. */
const lightOn = (float: boolean): THREE.WebGLRenderer =>
  ({ extensions: { has: (name: string) => float && name === 'EXT_color_buffer_float' } }) as unknown as THREE.WebGLRenderer;

test('A9: the slabs and the ground come with bounding spheres that hold every instance, so three never computes them', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const meshes = kit.scene.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh);
    expect(meshes.map((m) => m.count)).toEqual([2000, 1, CARD_STAND.length]); // the slabs, the ground, then the card layer (R6-9)
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const part = new THREE.Sphere();
    for (const mesh of meshes) {
      // Set before the first render: three's sort (projectObject) computes a missing one over every instance.
      const sphere = mesh.boundingSphere;
      expect(sphere).not.toBeNull();
      mesh.geometry.computeBoundingSphere();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        expect(sphere!.containsPoint(at.setFromMatrixPosition(m)), `instance ${i}'s position`).toBe(true);
        // The whole instance too, not only its centre: the geometry's own sphere, where the instance puts it.
        part.copy(mesh.geometry.boundingSphere!).applyMatrix4(m);
        expect(part.center.distanceTo(sphere!.center) + part.radius).toBeLessThanOrEqual(sphere!.radius + 1e-6);
      }
    }
  } finally {
    kit.dispose();
  }
});

/**
 * The layers of slab a pixel of the test's view is covered by, from the slab layout alone: a ray through each pixel's
 * centre on a `w` x `h` grid, and each slab whose front face it meets between the camera's near and far planes (each
 * slab, turned or not, is a box aligned with the axes, so a slab test suffices). The mean over the pixels (`mean`), the
 * share of the pixels any slab covers (`covered`), and the mean of the layers shaded (`shaded`): those that pass the
 * depth test as the one draw meets them, in the instances' order, each nearer than every one before it (three's
 * LessEqualDepth).
 */
function slabLayers(kit: ReturnType<typeof buildProbeScene>, w: number, h: number): { mean: number; covered: number; shaded: number } {
  const camera = kit.camera;
  camera.updateMatrixWorld();
  const slabs = kit.scene.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.castShadow)!;
  slabs.geometry.computeBoundingBox();
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  const lo = new Float64Array(slabs.count * 3), hi = new Float64Array(slabs.count * 3);
  for (let i = 0; i < slabs.count; i++) {
    slabs.getMatrixAt(i, m);
    box.copy(slabs.geometry.boundingBox!).applyMatrix4(m);
    box.min.toArray(lo, i * 3);
    box.max.toArray(hi, i * 3);
  }
  const ahead = camera.getWorldDirection(new THREE.Vector3());
  const o = camera.position.toArray();
  const d = new THREE.Vector3();
  let layers = 0, covered = 0, shaded = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      d.set(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      const dir = d.toArray();
      const depthPer = d.dot(ahead); // view depth per unit along the ray
      let n = 0, nearest = Infinity;
      for (let i = 0; i < slabs.count; i++) {
        let near = -Infinity, far = Infinity;
        for (let k = 0; k < 3; k++) {
          const a = (lo[i * 3 + k] - o[k]) / dir[k], b = (hi[i * 3 + k] - o[k]) / dir[k];
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
        const depth = near * depthPer;
        if (near <= far && near > 0 && depth >= camera.near && depth <= camera.far) {
          n++;
          if (depth <= nearest) {
            shaded++;
            nearest = depth;
          }
        }
      }
      layers += n;
      if (n > 0) covered++;
    }
  }
  return { mean: layers / (w * h), covered: covered / (w * h), shaded: shaded / (w * h) };
}

test('R6-8 and P9: the calibrated scene stays as calibrated: its draws, its triangles at each preset, the layers a pixel is covered by and shades, its material, its shadow and its ground', () => {
  // Calibrated against the game's own views timed as the test times its frames (R6-8): the test's High at 1.07 times
  // the game's, Medium at 0.86. A change to the slabs' count, size, height, spacing or order, their material or its
  // map, the sun's shadow box, the ground, the view, the grass and the tree (P9: stage 2's main cost, told each
  // preset's values), or R6-9's card layer and sheet (gfx/probeParts), or B9's herd, moves its cost: it is calibrated again (the
  // like-for-like table in the task 6 report; for the grass and the tree, at the end of stage 2 Task 13; for the card
  // layer and the sheet, R6-9's pairs, the r69card report) and these numbers are pinned anew. The ratios above are of
  // the scene before B9's herd: the herd's (its six Husks, 46,128 triangles) are owed to B9's calibration in W2.
  const kit = buildProbeScene(16 / 9);
  try {
    /** Each shown mesh's draws, casting draws and triangles (drawCost: instances, draw ranges and instanceCount counted). */
    const drawn = (): { name: string; draws: number; casting: number; triangles: number }[] =>
      shownMeshes(kit.scene).map((o) => ({ name: o.name || (o instanceof THREE.InstancedMesh && o.count > 1 ? 'slabs' : 'ground'), ...drawCost(o) }));
    // At dusk the stars and the moon are hidden: the dome, the slabs and the ground; then the grass (one draw on instanced
    // geometry, its instanceCount the preset's blades, five triangles a blade, three for Low's short one) and one pine,
    // its bark (96 triangles) and its cards (432, two triangles each, thinned by Detail distance: all on Far, 70 % on
    // Medium, 45 % on Near); then R6-9's card layer (the cards again, an instance a crown) and the sheet (one quad); then
    // B9's herd (four draws, whatever the preset). Twelve draws at every preset; five cast, the slabs, the cards, the card
    // layer, the herd's stone and its root: the shadow pass's five draws.
    const perPreset = {
      high: { blades: 48_000, perBlade: 5, cards: 432 },
      medium: { blades: 43_760, perBlade: 5, cards: 302 },
      low: { blades: 10_260, perBlade: 3, cards: 194 },
    } as const;
    const totals: Record<string, number> = {};
    for (const p of ['high', 'medium', 'low'] as const) {
      kit.graphics(presetValues(p, desk));
      const { blades, perBlade, cards } = perPreset[p];
      expect(drawn(), p).toEqual([
        { name: 'skyDome', draws: 1, casting: 0, triangles: 12 },
        { name: 'slabs', draws: 1, casting: 1, triangles: 24_000 },
        { name: 'ground', draws: 1, casting: 0, triangles: 2 },
        { name: 'baseGrass', draws: 1, casting: 0, triangles: blades * perBlade },
        { name: 'trees:pine:bark', draws: 1, casting: 0, triangles: 96 },
        { name: 'trees:pine:leaves', draws: 1, casting: 1, triangles: cards * 2 },
        { name: PROBE_CARDS, draws: 1, casting: 1, triangles: cards * 2 * CARD_STAND.length },
        { name: PROBE_SHEET, draws: 1, casting: 0, triangles: 2 },
        // B9's herd: PROBE_HUSKS Husks in five meshes, 6,950 triangles each: lane huskrig's 13 parts (stone 4,168,
        // root 2,570, core 180, halo 2) and stage 4's rag (30).
        { name: `${HERD_NAME}:stone`, draws: 1, casting: 1, triangles: PROBE_HUSKS * 4168 },
        { name: `${HERD_NAME}:root`, draws: 1, casting: 1, triangles: PROBE_HUSKS * 2570 },
        { name: `${HERD_NAME}:core`, draws: 1, casting: 0, triangles: PROBE_HUSKS * 180 },
        { name: `${HERD_NAME}:halo`, draws: 1, casting: 0, triangles: PROBE_HUSKS * 2 },
        { name: `${HERD_NAME}:rag`, draws: 1, casting: 0, triangles: PROBE_HUSKS * RAG_TRIANGLES },
      ]);
      const whole = drawCost(kit.scene);
      expect([whole.draws, whole.casting], p).toEqual([13, 5]);
      totals[p] = whole.triangles;
    }
    // Written out: 327,412 triangles on High (240,000 of them grass, 20,736 the card layer's 24 crowns, 41,700 the herd's six
    // Husks, 46,128 before lane huskrig's 13 parts, 41,520 before stage 4's rags), 299,712 on Medium, 106,292 on Low.
    expect(totals).toEqual({ high: 327_412, medium: 299_712, low: 106_292 });
    // The overdraw: the camera stands in a clear corridor four metres wide, which shows the sky and the ground far
    // off down its middle; either side, wall behind wall.
    const { mean, covered, shaded } = slabLayers(kit, 128, 72);
    expect(mean).toBeCloseTo(3.536, 2); // layers of slab, over every pixel
    expect(covered).toBeCloseTo(0.629, 2); // the pixels any slab covers
    expect(shaded).toBeCloseTo(0.629, 2); // the layers shaded: one where any, the near rows drawn first, so the rest fail the depth test
    // What each shaded layer costs: the slabs' one material and its map, and the ground's share of the same.
    const slabs = kit.scene.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.castShadow)!;
    const ground = kit.scene.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && !o.castShadow)!;
    const mat = slabs.material as THREE.MeshStandardMaterial;
    expect(mat.type).toBe('MeshStandardMaterial');
    expect(ground.material).toBe(mat);
    const map = (mat.map as THREE.DataTexture).image;
    expect([map.width, map.height]).toEqual([512, 512]);
    expect((ground.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 200, height: 200 });
    const at = new THREE.Matrix4();
    ground.getMatrixAt(0, at);
    expect(new THREE.Vector3().setFromMatrixPosition(at).toArray()).toEqual([4, 0, -60]);
    // The shadow pass's box: what of the slabs it draws, and at what texels to the metre.
    const box = kit.sun.shadow.camera;
    expect([box.left, box.right, box.bottom, box.top, box.near, box.far]).toEqual([-60, 60, -60, 60, 1, 250]);
  } finally {
    kit.dispose();
  }
});

/** The probe scene's grass and tree: each named once under its scene, or the test fails. */
function grassAndTree(scene: THREE.Object3D): { grass: THREE.Mesh; tree: THREE.Group; meshes: THREE.Mesh[] } {
  const grasses: THREE.Mesh[] = [], trees: THREE.Group[] = [];
  scene.traverse((o) => {
    if (o.name === 'baseGrass') grasses.push(o as THREE.Mesh);
    if (o.name.startsWith('tree:')) trees.push(o as THREE.Group);
  });
  expect(grasses, 'one grass').toHaveLength(1);
  expect(trees, 'one tree').toHaveLength(1);
  const treeMeshes: THREE.Mesh[] = [];
  trees[0].traverse((o) => {
    if ((o as THREE.Mesh).isMesh) treeMeshes.push(o as THREE.Mesh);
  });
  return { grass: grasses[0], tree: trees[0], meshes: [grasses[0], ...treeMeshes] };
}

/** The probe scene's card layer and sheet (R6-9): each named once under its scene, or the test fails. */
function cardsAndSheet(scene: THREE.Object3D): { cards: THREE.InstancedMesh; sheet: THREE.Mesh } {
  const found: Record<string, THREE.Object3D[]> = { [PROBE_CARDS]: [], [PROBE_SHEET]: [] };
  scene.traverse((o) => found[o.name]?.push(o));
  expect(found[PROBE_CARDS], 'one card layer').toHaveLength(1);
  expect(found[PROBE_SHEET], 'one sheet').toHaveLength(1);
  return { cards: found[PROBE_CARDS][0] as THREE.InstancedMesh, sheet: found[PROBE_SHEET][0] as THREE.Mesh };
}

/** Every mesh stage 2 and R6-9 brought into the test, in the order a preset's first frames bring them in. */
function stagedMeshes(scene: THREE.Object3D): THREE.Mesh[] {
  const { cards, sheet } = cardsAndSheet(scene);
  return [...grassAndTree(scene).meshes, cards, sheet, ...herdMeshes(scene)];
}

/** The probe scene's herd's five meshes (B9), in the order the herd builds them: the stone, the root, the core, the halo, the rag. */
function herdMeshes(scene: THREE.Object3D): THREE.InstancedMesh[] {
  const root = scene.getObjectByName(HERD_NAME);
  return root === undefined ? [] : root.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh);
}

test('R6-9: the scene holds one card layer and one blended sheet, each a part of its own: the cards drawn as the game\'s leaves are, the sheet blended as the fire\'s haze and the mist are', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const { cards, sheet } = cardsAndSheet(kit.scene);
    const leaves = grassAndTree(kit.scene).tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
    // The cards: the tree's own cards and their material (buildTree's foliage: the forest's one program), so they are cut
    // out by alpha-to-coverage, write depth, cast and take shadows, and are coloured per instance, as the forest's are.
    expect(cards).toBeInstanceOf(THREE.InstancedMesh);
    expect(cards.count).toBe(CARD_STAND.length);
    expect(cards.geometry).toBe(leaves.geometry);
    expect(cards.material).toBe(leaves.material);
    const foliage = cards.material as THREE.MeshStandardMaterial;
    expect([foliage.alphaToCoverage, foliage.alphaTest, foliage.transparent, foliage.depthWrite, foliage.side]).toEqual([true, 0.45, false, true, THREE.DoubleSide]);
    expect([cards.castShadow, cards.receiveShadow]).toEqual([true, true]);
    expect(cards.instanceColor).not.toBeNull(); // as the tree's, so the cards' program is the tree's
    // The sheet: one quad, blended over what is behind it, writing no depth, casting and taking no shadow, fogged.
    expect(sheet).not.toBeInstanceOf(THREE.InstancedMesh);
    expect(sheet.geometry.index!.count).toBe(6);
    const haze = sheet.material as THREE.Material;
    expect([haze.transparent, haze.blending, haze.depthWrite, haze.depthTest, haze.side, (haze as THREE.MeshBasicMaterial).fog]).toEqual([true, THREE.NormalBlending, false, true, THREE.FrontSide, true]);
    expect([sheet.castShadow, sheet.receiveShadow]).toEqual([false, false]);
    // Both the probe's to show and free, unculled as every probe mesh (R15j).
    expect([cards.frustumCulled, sheet.frustumCulled]).toEqual([false, false]);
  } finally {
    kit.dispose();
  }
});

test('R6-9: the card layer stands in the view down the corridor and in the sun\'s shadow box; the sheet stands across the view', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const { cards, sheet } = cardsAndSheet(kit.scene);
    const cam = kit.camera, sun = kit.sun;
    cam.updateMatrixWorld();
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    kit.scene.updateMatrixWorld(); // the card layer's and the sheet's world matrices, as a frame's draw makes them
    expect(sheet.matrixWorld.equals(new THREE.Matrix4()), 'the sheet placed').toBe(false);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), reach = new THREE.Sphere();
    const leaves = grassAndTree(kit.scene).tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
    for (const aspect of [4 / 3, 16 / 9, 21 / 9]) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
      for (let i = 0; i < cards.count; i++) {
        cards.getMatrixAt(i, m);
        // Its crown's middle, 6 m up the 12 m pine, in the view at every screen shape.
        p.setFromMatrixPosition(m).setY(6).project(cam);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y)), `crown ${i} at ${aspect.toFixed(2)}`).toBeLessThan(1);
        expect(p.z).toBeLessThan(1);
      }
      // The sheet's middle in the view, its quad facing the eye.
      p.setFromMatrixPosition(sheet.matrixWorld).project(cam);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(1);
    }
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(sheet.quaternion).dot(new THREE.Vector3().subVectors(cam.position, sheet.position))).toBeGreaterThan(0);
    // Every crown's reach (the tree's, at its largest cards, swayed) inside the sun's shadow box, as the tree's is.
    for (let i = 0; i < cards.count; i++) {
      cards.getMatrixAt(i, m);
      reach.copy(leaves.boundingSphere!).applyMatrix4(m);
      p.copy(reach.center).applyMatrix4(sun.shadow.camera.matrixWorldInverse);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y)) + reach.radius, `crown ${i}`).toBeLessThan(60);
      expect(-p.z - reach.radius).toBeGreaterThan(sun.shadow.camera.near);
      expect(-p.z + reach.radius).toBeLessThan(sun.shadow.camera.far);
    }
  } finally {
    kit.dispose();
  }
});

test('R6-9: told each preset, the card layer thins with Detail distance as the tree\'s cards and the forest\'s do; on the card split it wears the painted card too', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const { cards } = cardsAndSheet(kit.scene);
    for (const p of ['low', 'high', 'medium'] as const) {
      const v = presetValues(p, desk);
      kit.graphics(v);
      expect(cards.geometry.drawRange.count, p).toBe(Math.round(LEAF_SHARE[v.detail][0] * 432) * 6);
    }
  } finally {
    kit.dispose();
  }
  const painted = buildProbeScene(16 / 9, 'painted');
  try {
    expect((cardsAndSheet(painted.scene).cards.material as THREE.MeshStandardMaterial).map).toBe(sessionSurfaces().set('needle').map);
  } finally {
    painted.dispose();
  }
});

test('R6-9 and P9: the card layer and the sheet are staged as the grass and the tree are, after them; the sheet, which never casts, is kept out of the shadow warm draws as the grass and the bark are', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    expect(kit.staged.map((m) => m.name).slice(0, 5)).toEqual(['baseGrass', 'trees:pine:bark', 'trees:pine:leaves', PROBE_CARDS, PROBE_SHEET]);
    expect(kit.staged).toEqual(stagedMeshes(kit.scene));
    expect(kit.neverCast.map((m) => m.name).slice(0, 3)).toEqual(['baseGrass', 'trees:pine:bark', PROBE_SHEET]);
  } finally {
    kit.dispose();
  }
});

test('B9: the probe scene draws the herd: 5 colour and 2 shadow calls, PROBE_HUSKS × 6950 colour triangles (the rag\'s 30 since stage 4)', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    expect(PROBE_HUSKS).toBe(6);
    const root = kit.scene.getObjectByName(HERD_NAME)!;
    expect(root.parent).toBe(kit.scene);
    expect(drawCost(root)).toEqual({ draws: 5, casting: 2, triangles: PROBE_HUSKS * (6920 + RAG_TRIANGLES) });
    // The same after a frame's own sync (three's render walks updateMatrixWorld), and at every preset's values.
    for (const p of ['high', 'medium', 'low'] as const) {
      kit.graphics(presetValues(p, desk));
      kit.scene.updateMatrixWorld();
      expect(drawCost(root), p).toEqual({ draws: 5, casting: 2, triangles: PROBE_HUSKS * (6920 + RAG_TRIANGLES) });
    }
  } finally {
    kit.dispose();
  }
});

test('B9: the probe herd is staged with the first frames, and disposing the probe frees it', () => {
  const kit = buildProbeScene(16 / 9);
  const herd = herdMeshes(kit.scene);
  expect(herd, 'one herd, five meshes').toHaveLength(5);
  const shape = huskShape();
  const freed: string[] = [];
  const sessionFreed: string[] = [];
  try {
    // After the sheet, a mesh a frame (each has a program of its own): the stone, the root, the core, the halo, the rag. The
    // stone and the root cast, so they have their shadow warm draws; the core, the halo and the rag never cast, so they are
    // kept out of them.
    expect(kit.staged.map((m) => m.name)).toEqual([
      'baseGrass', 'trees:pine:bark', 'trees:pine:leaves', PROBE_CARDS, PROBE_SHEET,
      `${HERD_NAME}:stone`, `${HERD_NAME}:root`, `${HERD_NAME}:core`, `${HERD_NAME}:halo`, `${HERD_NAME}:rag`,
    ]);
    expect(kit.staged.slice(5)).toEqual(herd);
    expect(kit.neverCast.map((m) => m.name)).toEqual(['baseGrass', 'trees:pine:bark', PROBE_SHEET, `${HERD_NAME}:core`, `${HERD_NAME}:halo`, `${HERD_NAME}:rag`]);
    expect(herd.map((m) => m.castShadow)).toEqual([true, true, false, false, false]);
    expect(herd.map((m) => m.frustumCulled)).toEqual([false, false, false, false, false]); // culled off, as every probe mesh
    // The materials are the session's, shared with a run's own herd: never freed with the probe.
    const materials = huskMaterials(), names = ['stone', 'root', 'core', 'halo', 'depth', 'rag'] as const;
    for (const name of names) materials[name].addEventListener('dispose', () => sessionFreed.push(name));
    expect(Object.keys(materials)).toEqual([...names, 'joints']); // and the six's one uJoints (lane huskrig), which is no material
    herd.forEach((m, i) => {
      m.geometry.addEventListener('dispose', () => freed.push(`geometry ${i}`));
      m.addEventListener('dispose', () => freed.push(`mesh ${i}`));
    });
  } finally {
    kit.dispose();
  }
  expect(kit.scene.getObjectByName(HERD_NAME), 'out of the scene first').toBeUndefined();
  expect(sessionFreed, "the session's husk materials are kept").toEqual([]);
  expect(freed.sort()).toEqual(['geometry 0', 'geometry 1', 'geometry 2', 'geometry 3', 'geometry 4', 'mesh 0', 'mesh 1', 'mesh 2', 'mesh 3', 'mesh 4']);
  // The herd's own geometries let go of the shape's index and attributes before they were freed; the shape still has them.
  expect(herd.every((m) => m.geometry.getAttribute('position') === undefined)).toBe(true);
  expect(shape.stone.getAttribute('position')).toBeDefined();
});

/** The probe's poses as its own lines make them: figure i's motion (seed idlePhase(i)) walking 30 + 7i frames at 2 m/s. */
function probePoses(): Float32Array[] {
  return Array.from({ length: PROBE_HUSKS }, (_, i) => {
    const m = new HuskMotion(idlePhase(i));
    m.play('patrol', true);
    for (let k = 0; k < 30 + 7 * i; k++) m.update(1 / 60, 2 / 60, 0);
    return Float32Array.from(m.packed);
  });
}

test('B9: the probe\'s poses are the motion\'s own, the same each time they are made (deterministic: no clock, no random)', () => {
  expect(probePoses()).toEqual(probePoses());
  expect(POSE_LEN).toBe(20);
});

test('B9: the probe herd packs all PROBE_HUSKS figures: no eye, all above the floor', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const herd = herdMeshes(kit.scene);
    expect(herd, 'one herd, five meshes').toHaveLength(5);
    expect(PROBE_FIGURES).toHaveLength(PROBE_HUSKS);
    expect(herd.map((m) => m.count)).toEqual(Array(5).fill(PROBE_HUSKS)); // built with it, before any frame
    kit.scene.updateMatrixWorld();
    expect(herd.map((m) => m.count)).toEqual(Array(5).fill(PROBE_HUSKS));
    // Six standing figures on the floor: shown, bodies up, cores full, arms down, each its own pulse.
    for (const f of PROBE_FIGURES) {
      expect([f.shown, f.bodyY, f.core, f.armL, f.armR]).toEqual([true, 0, 1, 0, 0]);
      expect(f.bodyY + HUSK_H).toBeGreaterThan(0);
    }
    expect(PROBE_FIGURES.map((f) => f.clock)).toEqual([0, 1.1, 2.2, 3.3, 4.4, 5.5]);
    // Each mid-stride in the walk (lane huskrig: Auto pays the joint fetch the game pays), its own pose made once.
    const want = probePoses();
    PROBE_FIGURES.forEach((f, i) => {
      expect(f.pose, `${i}`).toBeInstanceOf(Float32Array);
      expect(Array.from(f.pose!), `${i}`).toEqual(Array.from(want[i]));
      expect(f.pose![P.sink], `${i}`).toBe(0);
      expect(Math.abs(f.pose![P.hipL] - f.pose![P.hipR]), `${i}: mid-stride, legs apart`).toBeGreaterThan(0.2);
    });
    expect(new Set(PROBE_FIGURES.map((f) => f.pose)).size).toBe(PROBE_HUSKS); // an array each, never the motion's own
    // The herd draws them: its texture (the materials' uJoints since the sync above) rows are their poses' joints.
    const joints = (huskMaterials().joints.value as THREE.DataTexture).image.data as Float32Array;
    const row = new Float32Array(POSED_FLOATS);
    PROBE_FIGURES.forEach((f, i) => {
      composeJoints(f.pose!, 0, row, 0);
      expect(Array.from(joints.subarray(i * POSED_FLOATS, (i + 1) * POSED_FLOATS)), `${i}`).toEqual(Array.from(row));
    });
    // 4 to 24 m from the camera, inside its view (the camera's own frustum holds the figure's feet and its head), each facing it.
    const cam = kit.camera;
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const dists: number[] = [];
    for (const f of PROBE_FIGURES) {
      const d = Math.hypot(f.x - cam.position.x, f.z - cam.position.z);
      dists.push(d);
      expect(d).toBeGreaterThanOrEqual(4 - 1e-9);
      expect(d).toBeLessThanOrEqual(24 + 1e-9);
      expect(frustum.containsPoint(new THREE.Vector3(f.x, 0, f.z)), 'feet').toBe(true);
      expect(frustum.containsPoint(new THREE.Vector3(f.x, HUSK_H, f.z)), 'head').toBe(true);
      // A Husk faces local -z, turned by its yaw.
      const faces = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw);
      const toCamera = new THREE.Vector3(cam.position.x - f.x, 0, cam.position.z - f.z).normalize();
      expect(faces.dot(toCamera), 'faces the camera').toBeCloseTo(1, 6);
    }
    expect(Math.min(...dists)).toBeCloseTo(4, 0);
    expect(Math.max(...dists)).toBeCloseTo(24, 0);
    // Each stands in the corridor's four metres (no slab: the walls stand at x = 2 and 6, a figure's room FIGURE_R is its own
    // margin), 3 m or more clear of the tree at (6, 15), and apart from the others.
    for (const f of PROBE_FIGURES) {
      expect(Math.abs(f.x - cam.position.x), 'in the corridor').toBeLessThanOrEqual(1);
      expect(Math.hypot(f.x - 6, f.z - 15), 'clear of the tree').toBeGreaterThanOrEqual(3);
    }
    for (let i = 0; i < PROBE_FIGURES.length; i++) for (let j = i + 1; j < PROBE_FIGURES.length; j++) {
      expect(Math.hypot(PROBE_FIGURES[i].x - PROBE_FIGURES[j].x, PROBE_FIGURES[i].z - PROBE_FIGURES[j].z)).toBeGreaterThan(2);
    }
  } finally {
    kit.dispose();
  }
});

test('P9: the scene holds one grass and one tree, and told Low, then High, then Low, each costs what buildGrass and buildTree cost at those values', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const { grass, tree } = grassAndTree(kit.scene);
    expect(tree.name).toBe('tree:pine');
    for (const p of ['low', 'high', 'low', 'medium', 'high'] as const) {
      const v = presetValues(p, desk);
      kit.graphics(v);
      const ownGrass = buildGrass(new Surfaces('high', null)), ownTree = buildTree('pine', new Surfaces('high', null));
      tell(ownGrass, v);
      tell(ownTree, v);
      expect(drawCost(grass), p).toEqual(drawCost(ownGrass));
      expect(drawCost(tree), p).toEqual(drawCost(ownTree));
      // The grass's tiers and flowers too (its uniforms), not its count alone; the cards' share by their draw range.
      const u = (grass.material as THREE.Material).userData.grass as GrassUniforms, d = grassDraw(v.grass, v.detail);
      expect([u.uRadius.value, u.uNear.value, u.uNearRadius.value, u.uFlowers.value], p).toEqual([d.radius, d.near, d.nearRadius, d.flowers ? 1 : 0]);
      expect(grass.geometry.drawRange, p).toEqual(ownGrass.geometry.drawRange);
      const leaves = tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
      expect(leaves.geometry.drawRange.count, p).toBe(Math.round(LEAF_SHARE[v.detail][0] * 432) * 6);
      ownGrass.geometry.dispose();
    }
  } finally {
    kit.dispose();
  }
});

test('P9: the grass stands round the eye as round a player in the yard; the tree is the commonest shape, whole in the view, 15 m ahead and 2 m right, casting and taking shadows; both wear the session\'s sets', () => {
  const kit = buildProbeScene(16 / 9);
  try {
    const { grass, tree } = grassAndTree(kit.scene);
    const cam = kit.camera;
    cam.updateMatrixWorld();
    // The grass at the world's origin, as grass.ts draws it (its blades stand round the eye in the shader), in reach of
    // the camera at every preset's radius: the yard round (4, 30), out to the preset's grass radius.
    grass.updateMatrixWorld();
    expect(grass.matrixWorld.equals(new THREE.Matrix4())).toBe(true);
    for (const p of ['high', 'medium', 'low'] as const) {
      const v = presetValues(p, desk);
      expect(grassInReach(cam.position.x, cam.position.z, grassDraw(v.grass, v.detail).radius), p).toBe(true);
    }
    expect([grass.receiveShadow, grass.castShadow, grass.frustumCulled]).toEqual([true, false, false]);
    // The forest's commonest shape: the most instances of the three.
    const forest = buildForest(new Surfaces('high', null));
    const counts = TREE_SHAPES.map((s) => (forest.getObjectByName(`trees:${s}:bark`) as THREE.InstancedMesh).count);
    expect(tree.name).toBe(`tree:${TREE_SHAPES[counts.indexOf(Math.max(...counts))]}`);
    // 15 m ahead of the camera and 2 m to its right, on the ground, unturned and at scale 1: the 12 m pine is whole in
    // the view only from 14.7 m out (70°, the eye 1.7 m up).
    tree.updateMatrixWorld(true);
    expect(tree.position.toArray()).toEqual([6, 0, 15]);
    expect([cam.position.z - tree.position.z, tree.position.x - cam.position.x]).toEqual([15, 2]);
    expect(tree.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(tree.scale.toArray()).toEqual([1, 1, 1]);
    // Whole in the view at every preset's cards (grown on Near), on any screen from 4:3 to 21:9: every vertex drawn.
    const p = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Matrix4();
    for (const aspect of [4 / 3, 16 / 10, 16 / 9, 21 / 9]) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
      for (const preset of ['high', 'medium', 'low'] as const) {
        const v = presetValues(preset, desk);
        kit.graphics(v);
        let checked = 0;
        for (const mesh of shownMeshes(tree) as THREE.InstancedMesh[]) {
          const g = mesh.geometry, pos = g.getAttribute('position'), centre = g.getAttribute('aCentre'), idx = g.index!;
          const grow = centre ? LEAF_SHARE[v.detail][1] : 1;
          mesh.getMatrixAt(0, m);
          for (let k = g.drawRange.start; k < Math.min(idx.count, g.drawRange.start + g.drawRange.count); k++) {
            const i = idx.getX(k);
            p.fromBufferAttribute(pos, i);
            if (centre) p.sub(c.fromBufferAttribute(centre, i)).multiplyScalar(grow).add(c);
            p.applyMatrix4(m).applyMatrix4(mesh.matrixWorld).project(cam);
            expect(Math.max(Math.abs(p.x), Math.abs(p.y)), `${preset} at ${aspect.toFixed(2)}: ${mesh.name}`).toBeLessThan(1);
            checked++;
          }
        }
        expect(checked).toBeGreaterThan(1000);
      }
    }
    // It casts (its cards: the bark casts none, as the forest's) and takes shadows, inside the sun's shadow box.
    const [bark, leaves] = [tree.getObjectByName('trees:pine:bark') as THREE.InstancedMesh, tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh];
    expect([leaves.castShadow, leaves.receiveShadow, bark.castShadow, bark.receiveShadow]).toEqual([true, true, false, true]);
    const sun = kit.sun;
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    const box = new THREE.Box3().setFromObject(tree);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      p.set(x, y, z).applyMatrix4(sun.shadow.camera.matrixWorldInverse);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(60);
      expect(-p.z).toBeGreaterThan(sun.shadow.camera.near);
      expect(-p.z).toBeLessThan(sun.shadow.camera.far);
    }
    // Both are the probe's to show and free; their culling off, as every probe mesh's (R15j).
    expect(shownMeshes(tree).map((o) => o.frustumCulled)).toEqual([false, false]);
    // The bark wears the session's set, never a copy; the mask the grass grows from and the needle card are the probe's
    // own (R12b-1, the next test).
    const s = sessionSurfaces();
    expect((bark.material as THREE.MeshStandardMaterial).map).toBe(s.set('bark').map);
    expect((bark.material as THREE.MeshStandardMaterial).normalMap).toBe(s.set('bark').normalMap);
  } finally {
    kit.dispose();
  }
});

/** A texture's texels' red or alpha, 0..1, at (i, j), wrapping round as RepeatWrapping does. */
function texelsOf(t: THREE.Texture, channel: 0 | 3): { n: number; h: number; at(i: number, j: number): number } {
  const { data, width, height } = t.image as { data: Uint8Array; width: number; height: number };
  const wrap = (k: number, n: number): number => ((k % n) + n) % n;
  return { n: width, h: height, at: (i, j) => data[(wrap(j, height) * width + wrap(i, width)) * 4 + channel] / 255 };
}

/** The share of a `width` × `height` RGBA alpha's boxes of `box` texels a side whose mean alpha passes the cards' alphaTest, 0.45. */
function coverage(alpha: (i: number, j: number) => number, width: number, height: number, box: number): number {
  let boxes = 0, pass = 0;
  for (let y = 0; y + box <= height; y += box) for (let x = 0; x + box <= width; x += box) {
    let sum = 0;
    for (let j = 0; j < box; j++) for (let i = 0; i < box; i++) sum += alpha(x + i, y + j);
    boxes++;
    if (sum / (box * box) >= 0.45) pass++;
  }
  return pass / boxes;
}

/** What a mask grows of the probe's blades that the eye sees (visibleGrowth): each a sum over those blades. */
interface Growth {
  /** How many grow (a height above 0): the blades the graphics chip rasterizes. */
  grown: number;
  /** Their heights over their distances from the eye: how tall they stand on the screen, in all. */
  tall: number;
  /** Their heights over their distances squared: about how much of the screen they cover. */
  cover: number;
}

/**
 * What a mask (`texels`, its red) grows, as grass.ts's shader grows it, of the probe's blades at `values` that its eye
 * sees: its tiers round the eye; a blade in the view (its foot or its tip), and its foot not behind a slab from the eye
 * (the slabs stand from the ground to 30 m, above the eye, so the line from the eye to a foot is behind a slab exactly
 * when it crosses the slab's footprint); its own texel bare or not, the filtered share sampled where it stands.
 */
function visibleGrowth(kit: ReturnType<typeof buildProbeScene>, grass: THREE.Mesh, values: GraphicsValues, texels: ReturnType<typeof texelsOf>): Growth {
  const seeds = (grass.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute).array as Float32Array;
  const cam = kit.camera, n = texels.n, d = grassDraw(values.grass, values.detail);
  cam.updateMatrixWorld();
  const eye = cam.position, fwd = cam.getWorldDirection(new THREE.Vector3()), p = new THREE.Vector3();
  const shown = (x: number, y: number, z: number): boolean => {
    p.set(x, y, z).project(cam);
    return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1;
  };
  // The slabs' footprints, from the scene's own instances (each turned a quarter or not, so its box is its footprint),
  // those within the grass's reach of the eye.
  const slabs = kit.scene.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).count === 2000) as THREE.InstancedMesh;
  slabs.geometry.computeBoundingBox();
  const feet: [number, number, number, number][] = [], m = new THREE.Matrix4(), box = new THREE.Box3(), reach = 2 * d.radius;
  for (let i = 0; i < slabs.count; i++) {
    slabs.getMatrixAt(i, m);
    box.copy(slabs.geometry.boundingBox!).applyMatrix4(m);
    if (box.max.x > eye.x - reach && box.min.x < eye.x + reach && box.max.z > eye.z - reach && box.min.z < eye.z + reach) feet.push([box.min.x, box.min.z, box.max.x, box.max.z]);
  }
  /** Whether the line from the eye to (x, z) on the ground crosses a slab's footprint (seen from above: slab test). */
  const hidden = (x: number, z: number): boolean => {
    const dx = x - eye.x, dz = z - eye.z;
    return feet.some(([x0, z0, x1, z1]) => {
      let lo = 0, hi = 1;
      for (const [o, dd, a, b] of [[eye.x, dx, x0, x1], [eye.z, dz, z0, z1]]) {
        if (Math.abs(dd) < 1e-12) {
          if (o < a || o > b) return false;
          continue;
        }
        const t0 = (a - o) / dd, t1 = (b - o) / dd;
        lo = Math.max(lo, Math.min(t0, t1));
        hi = Math.min(hi, Math.max(t0, t1));
      }
      return lo <= hi;
    });
  };
  const sampled = (x: number, z: number): number => { // bilinear, as the shader's textureLod at level 0
    const { u, v } = maskUv(x, z), fx = u * n - 0.5, fy = v * n - 0.5, i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
    return (texels.at(i, j) * (1 - a) + texels.at(i + 1, j) * a) * (1 - b) + (texels.at(i, j + 1) * (1 - a) + texels.at(i + 1, j + 1) * a) * b;
  };
  const out: Growth = { grown: 0, tall: 0, cover: 0 };
  for (let k = 0; k < d.blades; k++) {
    const b = bladeAt(k, seeds[k * 4], seeds[k * 4 + 1], eye.x, eye.z, fwd.x, fwd.z, d);
    if (!shown(b.x, 0, b.z) && !shown(b.x, bladeHeight(seeds[k * 4 + 2], 1, b.fade), b.z)) continue;
    if (hidden(b.x, b.z)) continue;
    const { i, j } = maskTexel(b.x, b.z, n);
    const share = Math.max(Math.abs(b.x), Math.abs(b.z)) <= MASK_SPAN / 2 ? grownShare(texels.at(i, j), sampled(b.x, b.z)) : 0;
    const height = bladeHeight(seeds[k * 4 + 2], share, b.fade), dist = Math.hypot(b.x - eye.x, eye.y, b.z - eye.z);
    if (height > 0) out.grown++;
    out.tall += height / dist;
    out.cover += height / (dist * dist);
  }
  return out;
}

/** A set painted whole at w × h, as the painters paint it: its RGBA bytes. */
function painted(spec: SetSpec, w: number, h: number): Uint8Array {
  const job = setJob(spec, w, h);
  while (job.step());
  return job.out;
}

test('R12b-1: the grass grows from the probe\'s own mask, and the cards wear its own needle card, standing in for the painted ones at their coverage', () => {
  const s = sessionSurfaces();
  const sessionMask = s.set('basemask').map, sessionNeedle = s.set('needle').map;
  const kit = buildProbeScene(16 / 9);
  try {
    const { grass, tree } = grassAndTree(kit.scene);
    const mask = ((grass.material as THREE.Material).userData.grass as GrassUniforms).uMask.value;
    const leaves = tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
    const cards = (leaves.material as THREE.MeshStandardMaterial).map!;
    // Its own: small CPU textures, never the session's sets, which stay as they were (none was put into them).
    for (const [own, session] of [[mask, sessionMask], [cards, sessionNeedle]] as const) {
      expect(own).toBeInstanceOf(THREE.DataTexture);
      expect(own).not.toBe(session);
      expect([(own.image as ImageData).width, (own.image as ImageData).height]).toEqual([64, 64]);
      // Sampled as the session's is, so its programs and its filtering are a run's.
      expect([own.wrapS, own.wrapT, own.magFilter, own.minFilter, own.generateMipmaps, own.anisotropy, own.colorSpace, own.channel, own.flipY])
        .toEqual([session.wrapS, session.wrapT, session.magFilter, session.minFilter, session.generateMipmaps, session.anisotropy, session.colorSpace, session.channel, session.flipY]);
      expect(own.repeat.equals(session.repeat)).toBe(true);
      expect(own.version, 'marked for upload').toBeGreaterThan(0);
    }
    expect([s.set('basemask').map, s.set('needle').map]).toEqual([sessionMask, sessionNeedle]);
    // Nor the yard's wear: the test's grass reads a mask of none, so it draws the same blades whether a base has been
    // built (and the people's ways laid in the session's trodden mask) or not, and whatever the guide trail has trodden.
    const trod = ((grass.material as THREE.Material).userData.grass as GrassUniforms).uTrod;
    expect(trod.value).toBe(unwornMask());
    wearYard();
    treadPath([{ x: 4, z: 20 }], 1);
    const later = buildProbeScene(16 / 9);
    try {
      const again = ((grassAndTree(later.scene).grass.material as THREE.Material).userData.grass as GrassUniforms).uTrod.value;
      expect(again).toBe(unwornMask());
      expect(again).not.toBe(troddenMask());
      expect([...((again as THREE.DataTexture).image.data as Uint8Array)]).toEqual([0]);
    } finally {
      later.dispose();
      treadPath([], 0);
    }
    // Fix round 2: the blades the mask grows that the eye sees (in the view, their feet not behind a slab) stand at least
    // as tall on the screen as the painted yard mask's do, at High and Medium (whose times Auto picks by): their heights
    // over their distances, in all, 0.97 to 1.10 of the painted's. Never fewer of them, nor less of the screen covered:
    // a stand-in that reads cheaper than the painted yard would let Auto pick a preset the machine cannot hold.
    const yard = painted(GROUND_SETS.basemask, MASK_TEXELS, MASK_TEXELS);
    const yardTex = { image: { data: yard, width: MASK_TEXELS, height: MASK_TEXELS } } as unknown as THREE.Texture;
    for (const preset of ['high', 'medium'] as const) {
      const v = presetValues(preset, desk), want = visibleGrowth(kit, grass, v, texelsOf(yardTex, 0)), got = visibleGrowth(kit, grass, v, texelsOf(mask, 0));
      expect(want.grown, `${preset}: the painted yard's blades seen`).toBeGreaterThan(2000);
      expect(got.tall / want.tall, `${preset}: height over distance`).toBeGreaterThanOrEqual(0.97);
      expect(got.tall / want.tall, `${preset}: height over distance`).toBeLessThanOrEqual(1.1);
      expect(got.grown / want.grown, `${preset}: blades grown`).toBeGreaterThanOrEqual(0.97);
      expect(got.cover / want.cover, `${preset}: screen covered`).toBeGreaterThanOrEqual(0.97);
    }
    // The card covers the painted needle card's share (alpha past the alphaTest), and keeps it at every mip level a
    // card is drawn at, as the painted card does: its cover is solid, not a fine dither that a mip would blur away.
    const needle = PLANT_CARDS.needle as CardSet, { w, h } = setShape(needle, needle.size), paintedCard = painted(needle, w, h);
    const want = coverage((i, j) => paintedCard[(j * w + i) * 4 + 3] / 255, w, h, 1);
    expect(want).toBeGreaterThan(0.25);
    const own = texelsOf(cards, 3);
    for (const box of [1, 2, 4, 8]) expect(coverage(own.at, own.n, own.h, box), `mip ${Math.log2(box)}`).toBeCloseTo(want, 1);
    expect(Math.abs(coverage(own.at, own.n, own.h, 1) - want)).toBeLessThan(0.01);
  } finally {
    kit.dispose();
  }
});

test('ledger 249, the card split (dev only): asked for the painted card, the cards wear the session\'s needle card and the probe makes no card of its own nor frees the session\'s', () => {
  const session = sessionSurfaces().set('needle').map;
  const freed = vi.fn();
  session.addEventListener('dispose', freed);
  const made = vi.spyOn(THREE.DataTexture.prototype, 'dispose');
  try {
    const painted = buildProbeScene(16 / 9, 'painted');
    const cards = grassAndTree(painted.scene).tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
    expect((cards.material as THREE.MeshStandardMaterial).map).toBe(session);
    painted.dispose();
    expect(freed).not.toHaveBeenCalled();
    // Its own textures freed: the slabs' noise, the grass's mask and its herd's joint texture (lane huskrig: JOINT_LEN · 3
    // by PROBE_HUSKS); no card of its own was made to free.
    const ownFreed = made.mock.instances.map((t) => [(t as THREE.DataTexture).image.width, (t as THREE.DataTexture).image.height]);
    expect(ownFreed.sort()).toEqual([[512, 512], [64, 64], [39, PROBE_HUSKS]].sort());
    // Asked for nothing, its own (R12b-1).
    const own = buildProbeScene(16 / 9);
    expect(((grassAndTree(own.scene).tree.getObjectByName('trees:pine:leaves') as THREE.Mesh).material as THREE.MeshStandardMaterial).map).not.toBe(session);
    own.dispose();
  } finally {
    made.mockRestore();
    session.removeEventListener('dispose', freed);
  }
});

test('each preset is measured with its own passes and its own smoothing', () => {
  const s = buildProbeScene(16 / 9);
  try {
    expect(s.finishFor(presetValues('high', desk), true)).toEqual({ route: 'passes', samples: 4, ao: true, glow: true, float: true });
    expect(s.finishFor(presetValues('medium', desk), true)).toEqual({ route: 'passes', samples: 0, ao: false, glow: true, float: true });
    expect(s.finishFor(presetValues('low', desk), true).route).toBe('direct');
  } finally {
    s.dispose();
  }
});

test('R6-3: without half-float targets every preset is measured straight to the screen, as the game draws it there (R4-A2)', () => {
  const s = buildProbeScene(16 / 9);
  try {
    for (const p of ['high', 'medium', 'low'] as const) expect(s.finishFor(presetValues(p, desk), false).route).toBe('direct');
  } finally {
    s.dispose();
  }
});

test('the test scene is lit as a run is: a sky dome, exponential fog, an environment', () => {
  envMock.log = [];
  envMock.maps = [];
  const s = buildProbeScene(16 / 9);
  try {
    expect(s.sky).toBeInstanceOf(SkyDome);
    expect(s.scene.children).toContain(s.sky.group); // the dome, its stars and its moon
    const sun = s.sky.dayMaterial.uniforms.sunPosition.value as THREE.Vector3;
    expect(sun.toArray()).toEqual([DUSK.sunDir.x, DUSK.sunDir.y, DUSK.sunDir.z]); // at dusk
    expect(s.scene.fog).toBeInstanceOf(THREE.FogExp2);
    const fog = s.scene.fog as THREE.FogExp2;
    expect(fog.color.getHex()).toBe(DUSK.fogColor);
    expect(fog.density).toBeCloseTo(fogDensity(DUSK.fogFar), 12);
    expect([s.sun.color.getHex(), s.sun.intensity]).toEqual([DUSK.sunColor, DUSK.sunIntensity]); // applySky's lights
    expect(s.scene.environment).toBeNull(); // the light from the sky is built later (prepare, R6-2)
    s.light(lightOn(true));
    // Held: the day map and the night map, and no timed bake; the dome the warm step kept is not let go here (R5-14).
    expect(envMock.log).toEqual(['bake', 'bake']);
    expect(s.scene.environment).toBe(envMock.maps[0].texture); // dusk holds the day's map, scaled to dusk's light
    expect(s.scene.environmentIntensity).toBeCloseTo(heldIntensity(DUSK.env, skyLight(DUSK), skyLight(skyAt(HELD_DAY))), 12);
    expect(sun.toArray()).toEqual([DUSK.sunDir.x, DUSK.sunDir.y, DUSK.sunDir.z]); // back at dusk after baking the night
    s.light(lightOn(true));
    expect(envMock.log).toHaveLength(2); // once
  } finally {
    s.dispose();
  }
  expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
  expect(s.scene.environment).toBeNull();
});

test('R5-10: without half-float targets the test bakes nothing, as a run there does: the hemisphere carries the sky\'s share', () => {
  envMock.log = [];
  envMock.maps = [];
  const s = buildProbeScene(16 / 9);
  try {
    const hemi = s.scene.children.find((o): o is THREE.HemisphereLight => o instanceof THREE.HemisphereLight)!;
    const ambient = hemi.intensity;
    expect(ambient).toBe(DUSK.ambient);
    s.light(lightOn(false));
    expect(envMock.log).toEqual([]);
    expect(s.scene.environment).toBeNull();
    expect(hemi.intensity).toBeGreaterThan(ambient);
  } finally {
    s.dispose();
  }
});

test("the graphics chip's times: a preset stopped early by one huge time never gets a time under the limit", () => {
  const samples = [...Array<number>(9).fill(9), 220]; // mean 30 ms: over twice the 12 ms limit
  expect(frameMs(samples)).toBeLessThan(GPU_FIT_MS); // the trim alone would call it fitting
  expect(presetVerdict(samples, true, true)).toBeGreaterThan(GPU_FIT_MS);
  expect(presetVerdict(samples, false, true)).toBe(frameMs(samples)); // run to its end: the trimmed mean
});

test('R22b: frame times are judged by their median, so one hitch is not the pace', () => {
  const hitch = [...Array<number>(59).fill(16.7), 214];
  expect(presetVerdict(hitch, false, false)).toBe(16.7);
  expect(presetVerdict(hitch, true, false)).toBe(16.7);
  expect(medianMs([3, 1, 2])).toBe(2);
  expect(medianMs([4, 1, 3, 2])).toBe(2.5);
  expect(medianMs([...Array<number>(5).fill(17), ...Array<number>(5).fill(214)])).toBeCloseTo(115.5, 5); // half slow is slow
});

test('medianMs with a Float64Array scratch gives the same medians, however big the scratch', () => {
  const s = new Float64Array(4);
  expect(medianMs([3, 1, 2], s)).toBe(2);
  expect(medianMs([4, 1, 3, 2], s)).toBe(2.5);
  expect(medianMs([5, 4, 3, 2, 1, 0], s)).toBe(2.5); // bigger than the scratch
  expect(medianMs([], s)).toBe(Infinity);
  expect(medianMs([9, 7, 8], new Float64Array(90))).toBe(8); // the probe's: most of it spare
  expect(presetVerdict([...Array<number>(59).fill(16.7), 214], false, false, new Float64Array(90))).toBe(16.7);
});

test("r69card resume 3: only the chip's times for High and Medium are priced; Low's and every frame time are not", () => {
  expect([chipPrice('high', true), chipPrice('medium', true), chipPrice('low', true)]).toEqual([1.22, 1.19, 1]);
  // Frame times are held to the display (16.7 ms at 60 Hz whatever the frame cost), so a price would push every 60 Hz
  // screen without a chip timer over FRAME_FIT_MS (16.7 x 1.19 = 19.9 > 18.2): they stay as measured.
  for (const p of ['high', 'medium', 'low'] as const) expect(chipPrice(p, false)).toBe(1);
});

test('no samples never fit', () => {
  for (const gpu of [true, false]) {
    expect(presetVerdict([], true, gpu)).toBe(Infinity);
    expect(presetVerdict([], false, gpu)).toBe(Infinity);
  }
  expect(medianMs([])).toBe(Infinity);
});

// runProbe end to end in Node: a stand-in renderer (the Finish's fake, which draws nothing, with no GPU timer unless
// asked, so frames are timed by the clock), a window and a document, and animation frames on fake timers at a chosen
// frame time. The test draws through the renderer's real Finish.

interface Rigged {
  r: THREE.WebGLRenderer;
  /** The stand-in under it: every draw it was asked for, the passes' too. */
  fake: ReturnType<typeof fakeRenderer>;
  /** The renderer's Finish, which the test draws through. */
  finish: Finish;
  /** In order: 'q+' and 'q-' (a GPU query opened and closed), 'S' (a frame's scene drawn), 'O' (the output pass on the canvas). */
  spans: string[];
  doc: EventTarget & { hidden: boolean };
  /**
   * The milliseconds each animation frame takes, preset by preset (the last repeats). A fraction (1000 / 120) is kept in
   * the frame's time stamp, though the fake clock steps whole milliseconds.
   */
  setFrameMs(...ms: number[]): void;
  /** The milliseconds each compileAsync takes, preset by preset (the last repeats). */
  setCompileMs(ms: number[]): void;
  /** How long each preset's first frame takes (it compiles what compileAsync missed): the next frame comes that much later. */
  setFirstFrameMs(ms: number): void;
  /**
   * How long each of a preset's frames 1 to `frames` takes (stageFirstFrames: each brings one of stage 2's meshes in,
   * its first draw): the frame after each comes that much later.
   */
  setStagedFrameMs(ms: number, frames: number): void;
  /** Runs inside each preset's first frame. */
  onFirstDraw(act: () => void): void;
  /** Runs inside every frame's scene draw (not the shadow pass's warm draw), with the frame's number since its preset's compile (0: its first). */
  onDraw(act: (scene: THREE.Scene, since: number) => void): void;
  /** The frame after the first preset's `afterDraws`-th draw comes `ms` later, once: a long task on the main thread. */
  setHitch(afterDraws: number, ms: number): void;
  /** The pixel ratio and size calls, in order. */
  sizes: string[];
  /**
   * What happened, in order: 'compile' (the scene's), 'quad' (a pass's program compiled ahead), 'warm' (a pass drawn
   * into a target before the preset's first frame: the warm-up), 'shadow' (the shadow pass's warm draw), 'first' (a
   * preset's first frame drawn), 'draw' (any other), 'ask' (a frame asked for), 'idle' (an idle slice asked for, when
   * the page has idle callbacks: idleSlices).
   */
  log: string[];
  /**
   * Gives the page idle callbacks, each logged as 'idle' and called back in a task of its own, with `slices`' deadlines
   * in turn (the ms left in the slice, whether its timeout fired, and `meanwhile`, called just before it), then 50 ms
   * left.
   */
  idleSlices(slices?: { left: number; timedOut?: boolean; meanwhile?: () => void }[]): void;
  /** Each idle callback's timeout, as asked. */
  idleTimeouts: number[];
  /** The scene of each shadow pass's warm draw, in order. */
  warmed: THREE.Object3D[];
  /** At each shadow pass's warm draw, in order: the meshes it draws, shown and casting then (shadowWarm casts the new ones). */
  casters: THREE.Mesh[][];
  /** At each compileAsync of a scene, in order: the meshes shown in it, each with its material and the material's version. */
  compiled: { scene: THREE.Scene; meshes: { mesh: THREE.Mesh; material: THREE.Material; version: number }[] }[];
  /** Runs at each compileAsync of a scene, before it compiles. */
  onCompile(act: (scene: THREE.Scene) => void): void;
  /** The scene last drawn. */
  scene(): THREE.Object3D | null;
  /** Each animation frame, in order: its preset (0: the first measured, by the compiles so far) and its scene draws. */
  frames: { preset: number; draws: number }[];
}

/** The meshes shown under `root` (each of its ancestors shown too), in traversal order. */
/**
 * How many kinds of depth program (depthKind) the test scene's meshes as it was before stage 2 have (P9): its sky's,
 * its slabs' and ground's (not stage 2's grass and tree, nor R6-9's card layer and sheet). Its shadow warm draws them a
 * kind a draw, a slice each, more than one.
 */
function kindsBeforeStage2(scene: THREE.Object3D): number {
  const meshes = stagedMeshes(scene);
  const kinds = new Set<string>();
  scene.traverse((o) => {
    // Of the casters alone: the warm draw builds no depth program for a mesh that casts nothing (jtidy item 9).
    if ((o as THREE.Mesh).isMesh && o.castShadow && !meshes.includes(o as THREE.Mesh)) kinds.add(depthKind(o as THREE.Mesh));
  });
  expect(kinds.size).toBeGreaterThan(0);
  return kinds.size;
}

function shownMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)';

/**
 * `gpuMs`: the context is WebGL2 with a GPU timer, its results ready two looks after the frame ends (they lag, as a real
 * timer's do). A query reads the chip's time for the frame scenes drawn in it: `gpuMs` for each, or, as a function, its
 * value for a query of `draws` of them in preset `preset` (0: the first measured), for a chip whose speed follows its
 * load (lane busyprobe). A query of one draw reads `gpuMs`, as before the busy frame. Without it the context has no timer.
 */
function rigProbe(opts: { gpuMs?: number | ((draws: number, preset: number) => number); float?: boolean } = {}): Rigged {
  const float = opts.float ?? true;
  const frameLog: Rigged['frames'] = [];
  let frames = [16];
  /** What the frames' time stamps are ahead of the fake clock: the fractions of their milliseconds so far. */
  let drift = 0;
  /**
   * The fake clock at the rig's making: a frame's stamp counts from it, as a page's rAF stamps count from its load. The
   * clock itself reads the date (about 1.7e12 ms), where a double holds a millisecond's fraction only to 2.4e-4.
   */
  const origin = Date.now();
  let hitch: { after: number; ms: number } | null = null;
  const sizes: string[] = [];
  let ratio = 2;
  let compiles = [0];
  let firstMs: number | null = null;
  let staged: { ms: number; frames: number } | null = null;
  let firstAct: (() => void) | null = null;
  let drawAct: ((scene: THREE.Scene, since: number) => void) | null = null;
  let compiled = 0;
  let drawnSince = 0; // frames drawn since the last compile
  let scene: THREE.Object3D | null = null;
  const log: string[] = [];
  const idleTimeouts: number[] = [];
  const spans: string[] = [];
  const warmed: THREE.Object3D[] = [];
  const casters: THREE.Mesh[][] = [];
  const compiledScenes: Rigged['compiled'] = [];
  let compileAct: ((scene: THREE.Scene) => void) | null = null;
  envMock.log = log;
  envMock.maps = [];
  envMock.parts = 0;
  heard.rigLog = log;
  const TIMER = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  /** Each query: how many looks (getQueryParameter for availability) it has had since it ended; -1 while open. */
  const looks = new Map<object, number>();
  /** Each query's frame scenes drawn while it was open, and the preset it began in. */
  const held = new Map<object, { draws: number; preset: number }>();
  let openQuery: object | null = null;
  const perDraw = (draws: number, preset: number): number => (typeof opts.gpuMs === 'function' ? opts.gpuMs(draws, preset) : (opts.gpuMs as number));
  const timerGl = {
    QUERY_RESULT_AVAILABLE: 0x8867,
    QUERY_RESULT: 0x8866,
    createQuery: () => ({}),
    deleteQuery: () => {},
    beginQuery: (_t: number, q: object) => {
      looks.set(q, -1);
      held.set(q, { draws: 0, preset: Math.max(compiled - 1, 0) });
      openQuery = q;
      spans.push('q+');
    },
    endQuery: () => {
      for (const [q, n] of looks) if (n === -1) looks.set(q, 0);
      openQuery = null;
      spans.push('q-');
    },
    getQueryParameter: (q: object, p: number) => {
      if (p === 0x8866) {
        const { draws, preset } = held.get(q)!;
        return perDraw(draws, preset) * draws * 1e6;
      }
      const n = looks.get(q) ?? -1;
      if (n < 0) return false;
      looks.set(q, n + 1);
      return n + 1 > 2;
    },
  };
  const gl: Record<string, unknown> = {
    RENDERER: 0x1f01,
    COLOR_BUFFER_BIT: 0x4000,
    colorMask: () => {}, // the Finish ends each frame with an alpha-only clear (finishOpaque.test.ts holds what it sends)
    clear: () => {},
    getExtension: (name: string) => (opts.gpuMs !== undefined && name === 'EXT_disjoint_timer_query_webgl2' ? TIMER : null),
    getParameter: (p: number) => (p === TIMER.GPU_DISJOINT_EXT ? false : APPLE),
  };
  if (opts.gpuMs !== undefined) {
    class WebGL2RenderingContext {}
    vi.stubGlobal('WebGL2RenderingContext', WebGL2RenderingContext);
    Object.setPrototypeOf(gl, WebGL2RenderingContext.prototype);
    Object.assign(gl, timerGl);
  }
  const fake = fakeRenderer({ float });
  const base = fake.renderer as unknown as {
    setPixelRatio(x: number): void;
    setSize(w: number, h: number): void;
    render(s: THREE.Object3D, c: THREE.Camera): void;
    compile(s: THREE.Object3D, c: THREE.Camera): Set<THREE.Material>;
  };
  base.setPixelRatio(ratio); // the ratio the test finds
  const baseRatio = base.setPixelRatio.bind(base), baseSize = base.setSize.bind(base), baseRender = base.render.bind(base);
  let width = 300, height = 150; // a canvas's size before anything sizes it
  const r = Object.assign(fake.renderer, {
    getContext: () => gl,
    getSize: (v: THREE.Vector2) => v.set(width, height),
    setPixelRatio: (x: number) => {
      ratio = x;
      baseRatio(x);
      sizes.push(`ratio ${x}`);
    },
    setSize: (w: number, h: number) => {
      width = w;
      height = h;
      baseSize(w, h);
      sizes.push(`size ${w}x${h}`);
    },
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    renderLists: { dispose: () => {} },
    // A frame's scene is logged, and so are the shadow pass's warm draw (its camera on WARM_LAYER alone) and the
    // warm-up's pass draws (once a run of them); a frame's pass draws are not.
    render: (s: THREE.Object3D, c: THREE.Camera) => {
      if (s instanceof THREE.Scene && c.layers.mask !== 1 << WARM_LAYER) {
        scene = s;
        log.push(drawnSince === 0 ? 'first' : 'draw');
        spans.push('S');
        if (openQuery !== null) held.get(openQuery)!.draws++;
        if (frameLog.length > 0) frameLog[frameLog.length - 1].draws++;
        drawAct?.(s, drawnSince);
        if (drawnSince++ === 0) firstAct?.();
      } else if (s instanceof THREE.Scene) {
        log.push('shadow');
        warmed.push(s);
        casters.push(shownMeshes(s).filter((m) => m.castShadow));
      } else if (fake.renderer.getRenderTarget() === null && (s as Partial<THREE.Mesh>).material !== undefined) {
        spans.push('O');
      } else if (drawnSince === 0 && log.at(-1) !== 'warm') {
        log.push('warm');
      }
      baseRender(s, c);
    },
    compileAsync: (s: THREE.Object3D, c: THREE.Camera) => {
      if (!(s instanceof THREE.Scene)) { // a pass's quad, compiled ahead (compileQuads): at once, as three's with the program ready
        if (log.at(-1) !== 'quad') log.push('quad');
        base.compile(s, c);
        return Promise.resolve(s);
      }
      log.push('compile');
      drawnSince = 0;
      compileAct?.(s);
      compiledScenes.push({ scene: s, meshes: shownMeshes(s).map((mesh) => ({ mesh, material: mesh.material as THREE.Material, version: (mesh.material as THREE.Material).version })) });
      base.compile(s, c); // recorded with the target in use, as three compiles for it
      return new Promise<void>((done) => setTimeout(done, compiles[Math.min(compiled++, compiles.length - 1)]));
    },
  }) as unknown as THREE.WebGLRenderer;
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
    log.push('ask');
    let ms = drawnSince === 1 && firstMs !== null ? firstMs : frames[Math.min(Math.max(compiled - 1, 0), frames.length - 1)];
    if (staged && drawnSince >= 2 && drawnSince <= 1 + staged.frames) ms = staged.ms; // asked after staged frame drawnSince - 1
    if (hitch && compiled === 1 && drawnSince === hitch.after) {
      ms = hitch.ms;
      hitch = null;
    }
    const whole = Math.floor(ms);
    drift += ms - whole; // the fake clock's timers step whole milliseconds: the stamp keeps the rest
    return setTimeout(() => {
      frameLog.push({ preset: Math.max(compiled - 1, 0), draws: 0 });
      cb(Date.now() - origin + drift);
    }, whole);
  });
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  return {
    r,
    fake,
    finish: Finish.for(r),
    spans,
    doc,
    setFrameMs: (...ms) => (frames = ms),
    setCompileMs: (ms) => (compiles = ms),
    setFirstFrameMs: (ms) => (firstMs = ms),
    setStagedFrameMs: (ms, n) => (staged = { ms, frames: n }),
    onFirstDraw: (act) => (firstAct = act),
    onDraw: (act) => (drawAct = act),
    setHitch: (after, ms) => (hitch = { after, ms }),
    sizes,
    log,
    warmed,
    casters,
    compiled: compiledScenes,
    onCompile: (act) => (compileAct = act),
    idleTimeouts,
    idleSlices: (slices = []) => vi.stubGlobal('requestIdleCallback', (cb: (d: IdleDeadline) => void, o?: IdleRequestOptions) => {
      log.push('idle');
      idleTimeouts.push(o?.timeout ?? Infinity);
      const { left, timedOut = false, meanwhile } = slices.shift() ?? { left: 50 };
      return setTimeout(() => {
        meanwhile?.();
        cb({ didTimeout: timedOut, timeRemaining: () => left });
      }, 0);
    }),
    scene: () => scene,
    frames: frameLog,
  };
}

/** Every preset's frames take `ms`. */
const rigFrames = (rig: Rigged, ms: number): void => rig.setFrameMs(ms);

/** Runs the test to its end on the fake clock; `after` lets something happen at `at` ms. */
async function probeFor(
  rig: Rigged, signal: AbortSignal = new AbortController().signal, at?: { ms: number; act: () => void }, d: Device = { touch: false, shortSide: 900 },
): Promise<{ out: Measured[]; ms: number }> {
  const start = Date.now();
  let out: Measured[] | null = null;
  void runProbe(rig.r, d, signal).then((m) => (out = m));
  if (at) {
    await vi.advanceTimersByTimeAsync(at.ms);
    at.act();
  }
  for (let i = 0; i < 400 && out === null; i++) await vi.advanceTimersByTimeAsync(100);
  if (out === null) throw new Error('the test never ended');
  return { out, ms: Date.now() - start };
}

describe('runProbe ends with an answer (R15h, R15i, R15j)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("1b final review Minor 3: a staged mesh's shadow warm still in flight holds the test: no frame is drawn until it settles", async () => {
    const rig = rigProbe();
    rig.idleSlices();
    rigFrames(rig, 16);
    // The second compileSteps is the first staged mesh's (the first is the preset's compile): its shadow warm, the last
    // step, made to stay in flight, as one with a kind a slice does.
    const real = Finish.prototype.compileSteps;
    let calls = 0, release: (() => void) | null = null;
    const held = vi.spyOn(Finish.prototype, 'compileSteps').mockImplementation(function (this: Finish, ...args) {
      const steps = real.apply(this, args);
      if (++calls !== 2) return steps;
      const last = steps.at(-1)!;
      return [...steps.slice(0, -1), () => {
        void last();
        return new Promise<void>((go) => (release = go));
      }];
    });
    try {
      let out: Measured[] | null = null;
      void runProbe(rig.r, { touch: false, shortSide: 900 }, new AbortController().signal).then((m) => (out = m));
      for (let i = 0; i < 200 && release === null; i++) await vi.advanceTimersByTimeAsync(10);
      expect(release, 'the staged warm was reached').not.toBeNull();
      const frames = (): number => rig.log.filter((e) => e === 'first' || e === 'draw').length;
      const before = frames();
      await vi.advanceTimersByTimeAsync(2000);
      expect(frames()).toBe(before); // nothing drawn, nothing timed, while it is in flight
      release!();
      for (let i = 0; i < 400 && out === null; i++) await vi.advanceTimersByTimeAsync(100);
      expect(out).not.toBeNull();
      expect(frames()).toBeGreaterThan(before);
    } finally {
      held.mockRestore();
    }
  });

  test('a slow first compile is not counted: fast frames after it still measure and fit', async () => {
    const rig = rigProbe();
    rig.setCompileMs([7500, 0]); // past the old 8 s from the call (the M5 spent about 5 s)
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(1);
    expect(out[0].preset).toBe('high');
    expect(out[0].ms).toBeLessThanOrEqual(FRAME_FIT_MS);
  });

  test('frames too slow for 8 s of measuring: the preset in progress does not fit, with a finite time', async () => {
    const rig = rigProbe();
    // Under twice the limit, so no preset stops early: each takes 69 frames that count, 2.484 s (its first frame, the one
    // after it and the ten that bring the staged meshes in, B9's herd's five among them, do not count), and one long task
    // in High's adds 600 ms, so the 8 s run out near Low's end.
    rig.setFrameMs(36);
    rig.setHitch(40, 636);
    const { out, ms } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    const low = out[2];
    expect(Number.isFinite(low.ms)).toBe(true);
    expect(low.ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(low.ms).toBeCloseTo(2 * FRAME_FIT_MS, 5);
    expect(low.cut).toBe(true); // so the answer is confirmed on the next load (R22d)
    expect(out[0]).not.toHaveProperty('cut');
    // Ended by the measuring deadline (8 s of frames that count, then each preset's twelve that do not and the steps
    // between), a few frames before Low's end.
    expect(ms).toBeLessThan(9500);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('a compile that never ends in time trips the 20 s cap: the first preset does not fit', async () => {
    const rig = rigProbe();
    rig.setCompileMs([25_000]);
    const { out, ms } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 2 * FRAME_FIT_MS, gpu: false, cut: true }]);
    expect(ms).toBeGreaterThanOrEqual(20_000);
    expect(ms).toBeLessThan(20_200);
  });

  test('an abort, or the page hidden, ends with the renderer as it was found (M12), keeping what it measured (R22s)', async () => {
    const stop = new AbortController();
    const first = rigProbe();
    const aborted = await probeFor(first, stop.signal, { ms: 1000, act: () => stop.abort() });
    // 16 ms frames: High had measured enough of them to count, in part.
    expect(aborted.out).toEqual([{ preset: 'high', ms: 16, gpu: false, cut: true }]);
    // The test drew at the window's size (1280 x 720, at the preset's ratio); it puts back the ratio of 2 and the
    // 300 x 150 it found, last of all.
    expect(first.sizes).toContain('size 1280x720');
    expect(first.sizes.slice(-2)).toEqual(['ratio 2', 'size 300x150']);
    vi.unstubAllGlobals();
    const rig = rigProbe();
    rig.setFrameMs(34);
    const hidden = await probeFor(rig, undefined, {
      ms: 4000, // High measured, Medium under way with more than MIN_EARLY frame times
      act: () => {
        rig.doc.hidden = true;
        rig.doc.dispatchEvent(new Event('visibilitychange'));
      },
    });
    expect(hidden.out).toEqual([{ preset: 'high', ms: 34, gpu: false }, { preset: 'medium', ms: 34, gpu: false, cut: true }]);
    expect(rig.sizes.slice(-2)).toEqual(['ratio 2', 'size 300x150']);
  });

  /**
   * Stops the test with `act` (an abort, or the page hidden) in a task of its own just after the frame `since` (0: its
   * first) of its `preset`-th preset (1: the first) is drawn: between two frames, as a click on Play or a hidden page does.
   * The frame after the twentieth warm-up frame is the first measured one, so after frame 20 + n it has n frame times.
   */
  function stopAfter(rig: Rigged, preset: number, since: number, act: () => void): void {
    let compiles = 0;
    rig.onCompile(() => compiles++);
    rig.onDraw((_s, n) => {
      if (compiles === preset && n === since) setTimeout(act, 0);
    });
  }
  /** A probe on `rig` stopped by `act` after frame `since` of its `preset`-th preset, run to its end. */
  async function stoppedProbe(rig: Rigged, preset: number, since: number, act: (stop: AbortController) => void): Promise<Measured[]> {
    const stop = new AbortController();
    stopAfter(rig, preset, since, () => act(stop));
    return (await probeFor(rig, stop.signal)).out;
  }
  const abortIt = (stop: AbortController): void => stop.abort();

  test('R22s: a stop answers at once, in the task that stopped it: no timer or frame runs between the abort and the answer', async () => {
    const rig = rigProbe();
    const stop = new AbortController();
    let out: Measured[] | null = null;
    void runProbe(rig.r, { touch: false, shortSide: 900 }, stop.signal).then((m) => (out = m));
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toBeNull();
    const frames = rig.log.length;
    stop.abort('a run started');
    await Promise.resolve(); // its then, a microtask: no timer has run
    expect(out).toEqual([{ preset: 'high', ms: 16, gpu: false, cut: true }]);
    expect(rig.log.length).toBe(frames); // nothing drawn or asked for since
    expect(rig.sizes.slice(-2)).toEqual(['ratio 2', 'size 300x150']); // the renderer already put back
  });

  test('R22s: a stop after High was measured as not fitting keeps that result, not []', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 16); // High measures slow (under twice the limit, so in full) and does not fit; Medium's would fit
    const out = await stoppedProbe(rig, 2, 25, abortIt); // Medium has 5 frame times: too few to count
    expect(out).toEqual([{ preset: 'high', ms: 34, gpu: false }]);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
    expect(rig.sizes.slice(-2)).toEqual(['ratio 2', 'size 300x150']); // the renderer put back as found (M12)
  });

  test('R22s: a stop mid-Medium with MIN_EARLY or more frame times counts Medium at what it measured so far, cut', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 16);
    const out = await stoppedProbe(rig, 2, 30, abortIt); // Medium has 10 frame times
    expect(out).toEqual([{ preset: 'high', ms: 34, gpu: false }, { preset: 'medium', ms: 16, gpu: false, cut: true }]);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('medium');
    // Its median, as the walk judges frame times: not cutShort's floor of twice the limit, so a slow one does not fit
    // either. The page hidden stops it the same way.
    const slow = rigProbe();
    slow.setFrameMs(34, 30);
    const hidden = await stoppedProbe(slow, 2, 33, () => {
      slow.doc.hidden = true;
      slow.doc.dispatchEvent(new Event('visibilitychange'));
    });
    expect(hidden).toEqual([{ preset: 'high', ms: 34, gpu: false }, { preset: 'medium', ms: 30, gpu: false, cut: true }]);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, hidden)).toBe('low');
  });

  test('R22s: a stop mid-Medium with fewer than MIN_EARLY frame times does not count Medium', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 16);
    const out = await stoppedProbe(rig, 2, 29, abortIt); // 9 frame times
    expect(out).toEqual([{ preset: 'high', ms: 34, gpu: false }]);
  });

  test('R22s: a stop before anything was measured resolves []', async () => {
    const early = rigProbe();
    expect(await stoppedProbe(early, 1, 5, abortIt)).toEqual([]); // High still warming up
    vi.unstubAllGlobals();
    const few = rigProbe();
    expect(await stoppedProbe(few, 1, 29, abortIt)).toEqual([]); // High with 9 frame times: too few to count
  });

  test("R22s: with the chip's timer, the preset in progress counts on its chip times alone, priced as the walk prices them", async () => {
    // 10 ms a frame on the chip: High priced (12.2 ms) does not fit, Medium priced (11.9 ms) does.
    const rig = rigProbe({ gpuMs: 10 });
    const out = await stoppedProbe(rig, 2, 40, abortIt);
    expect(out.map((m) => [m.preset, m.gpu, m.cut])).toEqual([['high', true, undefined], ['medium', true, true]]);
    expect(out[0].ms).toBeCloseTo(10 * HIGH_PRICE, 5);
    expect(out[1].ms).toBeCloseTo(10 * MEDIUM_PRICE, 5);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('medium');
    // Ten frame times but fewer than MIN_EARLY chip times (they come in a few frames late): Medium is not counted, though
    // its frame times alone would have been enough without a timer.
    vi.unstubAllGlobals();
    const lagging = rigProbe({ gpuMs: 10 });
    const few = await stoppedProbe(lagging, 2, 31, abortIt);
    expect(few.map((m) => m.preset)).toEqual(['high']);
  });

  test('a slow compile of the second preset is not counted: it still measures, and fits', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 16); // High measures slow (80 frames, 2.7 s) and does not fit; Medium's frames fit
    rig.setCompileMs([0, 7000]);
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeLessThanOrEqual(FRAME_FIT_MS);
    expect(out[1].ms).toBeCloseTo(16, 5); // measured, not the cut's 2 x the limit
  });

  test("P9: a preset's staged first frames are not counted against the deadline: each 3 s, the preset still gets its whole measured window", async () => {
    const rig = rigProbe();
    rig.setFrameMs(16); // High's frames fit
    // The grass's, the bark's, the tree's cards', the card layer's and the sheet's first draws, a frame each: 15 s, past the 8 s.
    rig.setStagedFrameMs(3000, 5);
    const { out, ms } = await probeFor(rig);
    expect(out).toHaveLength(1);
    expect(out[0].preset).toBe('high');
    expect(out[0]).not.toHaveProperty('cut'); // measured in full: the deadline's clock starts after the last staged frame
    expect(out[0].ms).toBeCloseTo(16, 5);
    expect(ms).toBeGreaterThan(15_000 + 80 * 16); // the staged frames, then the warm-up and measured frames
  });

  test("a slow first frame of each preset is not counted: the test still walks to an answer", async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium measure slow and do not fit; Low fits
    rig.setFirstFrameMs(3000); // each preset's first frame compiles what compileAsync missed
    const { out, ms } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1].ms).toBeLessThan(2 * FRAME_FIT_MS); // measured, not cut short
    expect(out[2].ms).toBeCloseTo(16, 5);
    expect(ms).toBeGreaterThan(9000 + 6000); // three 3 s first frames, and about 6.6 s of frames that measure
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('frames of 250 ms still trip the 8 s of measuring: the preset in progress does not fit, with a finite time', async () => {
    const rig = rigProbe();
    // Over twice the limit: High stops after 10 measured frames, about 5 s counted in all (its first frame, the one after it
    // and the ten staged frames, B9's herd's five among them, do not count). Medium counts from its twelfth frame, and the
    // 8 s run out after a few measured frames, fewer than MIN_EARLY, so its time is those frames' median, 250 ms.
    rig.setFrameMs(250);
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[0].ms).toBeGreaterThan(FRAME_FIT_MS);
    expect(out[1]).toEqual({ preset: 'medium', ms: 250, gpu: false, cut: true }); // cut in its first measured frames
    expect(Number.isFinite(out[0].ms)).toBe(true);
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low'); // as when 34 ms frames trip it
  });

  test('frames of 300 ms trip the 8 s of measuring in the next preset\'s warm-up, before it has a measured frame: its time is twice the limit', async () => {
    const rig = rigProbe();
    // High: 19 counted frames since stage 4's rag (one more staged frame), about 5.7 s. Medium's counted frames add 300 ms
    // each: the 8 s run out a few frames before its measuring starts (after its twentieth).
    rig.setFrameMs(300);
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(out[1]).toEqual({ preset: 'medium', ms: 2 * FRAME_FIT_MS, gpu: false, cut: true });
    expect(pickPreset('apple', { touch: false, shortSide: 900 }, out)).toBe('low');
  });

  test('a preset draws its first frame, then 20 warm-up frames, then 60 measured ones', async () => {
    const rig = rigProbe();
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 16, gpu: false }]);
    expect(rig.log.filter((e) => e === 'first')).toHaveLength(1);
    expect(rig.log.filter((e) => e === 'draw')).toHaveLength(20 + 60);
  });

  test("each preset's first frame ends its task: what it queued runs before the next frame is asked for", async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16);
    rig.onFirstDraw(() => setTimeout(() => rig.log.push('task'), 0)); // input, or the title's own work
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(3);
    const after = rig.log.flatMap((e, i) => (e === 'first' ? [rig.log.slice(i + 1).find((x) => x === 'task' || x === 'ask')] : []));
    expect(after).toEqual(['task', 'task', 'task']);
  });

  test('the test meshes skip frustum culling: each is one draw, always in view; the sky\'s are at infinity, unculled too', async () => {
    const rig = rigProbe();
    await probeFor(rig);
    const meshes: THREE.Mesh[] = [];
    rig.scene()!.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const own = meshes.filter((m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh);
    // The slabs and the ground, as before the new look (R6-5); then the tree's bark and cards, one instance each (P9); then
    // the card layer, a crown an instance (R6-9).
    expect(own.map((m) => m.count)).toEqual([2000, 1, 1, 1, CARD_STAND.length]);
    expect(meshes.map((m) => m.name).filter(Boolean)).toEqual(['skyDome', 'skyMoon', 'baseGrass', 'trees:pine:bark', 'trees:pine:leaves', PROBE_CARDS, PROBE_SHEET]);
    expect(meshes).toHaveLength(9);
    expect(meshes.map((m) => m.frustumCulled)).toEqual(meshes.map(() => false));
  });

  test('R6-2: the light from the sky is built after the first task break, once the warm step has run, before the first compile', async () => {
    const rig = rigProbe();
    let out: Measured[] | null = null;
    void runProbe(rig.r, { touch: false, shortSide: 900 }, new AbortController().signal).then((m) => (out = m));
    expect(rig.log).toEqual([]); // nothing in the call's own task: the title paints first
    for (let i = 0; i < 400 && out === null; i++) await vi.advanceTimersByTimeAsync(100);
    expect(out).toHaveLength(1);
    // The warm step first, so the PMREM shaders compile once (warmWhenIdle holds it while the test runs); held, two
    // bakes and no timed one; then the scene's compile.
    expect(rig.log.slice(0, 4)).toEqual(['warmEnv', 'bake', 'bake', 'compile']);
    expect(rig.log.filter((e) => e === 'bake' || e === 'timed' || e === 'release')).toEqual(['bake', 'bake']);
  });

  test("the warm step's parts to come (its staged draws), each in an idle slice of its own, before the light's bakes", async () => {
    const rig = rigProbe();
    envMock.parts = 2;
    rig.idleSlices();
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(1);
    expect(rig.log.slice(0, rig.log.indexOf('compile') + 1)).toEqual([
      'idle', 'warmEnv', 'idle', 'warmEnv part', 'idle', 'warmEnv part', 'idle', 'bake', 'bake', 'idle', 'compile',
    ]);
  });

  test('R6-7: before its first frame the test builds its programs a step per idle slice: the scene\'s, the passes\' ahead, their warm draws, the shadow warm draw', async () => {
    const rig = rigProbe();
    rig.idleSlices();
    rig.setFrameMs(40, 16); // High does not fit: Medium too, whose passes are warmed already
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium']);
    const firstPreset = rig.log.slice(0, rig.log.indexOf('first'));
    const head = [
      'idle', 'warmEnv', // applied, and the title has painted
      'idle', 'bake', 'bake',
      'idle', 'compile', // the scene's, off the page
      'idle', 'quad', // every pass's program, off the page
    ];
    expect(firstPreset.slice(0, head.length)).toEqual(head);
    expect(firstPreset.at(-1)).toBe('ask');
    // Each pass's draw alone (its pipeline), a slice each, then the warm-up's draws in a slice of their own; then the
    // shadow pass's depth programs, a slice a draw: the scene's as it was before stage 2, a kind of depth program a draw
    // (its sky's meshes, its slabs and ground), then the tree's cards' (P9), then the card layer's (R6-9), then the herd's
    // stone's and its root's (B9); the grass, the bark, the sheet, the core and the halo, which never cast, have none.
    const rest = firstPreset.slice(head.length, -1);
    const warms = rest.slice(0, rest.indexOf('shadow') - 1), shadows = rest.slice(warms.length);
    expect(warms.length / 2).toBeGreaterThan(2);
    expect(warms).toEqual(warms.map((_, i) => (i % 2 === 0 ? 'idle' : 'warm')));
    expect(shadows.length / 2).toBe(kindsBeforeStage2(rig.scene()!) + 4);
    expect(shadows).toEqual(shadows.map((_, i) => (i % 2 === 0 ? 'idle' : 'shadow')));
    const second = rig.log.slice(rig.log.lastIndexOf('compile') - 2);
    expect(second.slice(0, second.indexOf('first'))).toEqual(['idle', 'idle', 'compile', 'idle', 'idle', 'idle', 'ask']); // nothing left to warm
  });

  test('fix round 1, M-2: a step waits for an idle slice with WARM_STEP_MIN_IDLE_MS left, or for the slice\'s timeout', async () => {
    const rig = rigProbe();
    // the page's clock, moved on by the waits for the slices alone: the machine's own time between two slices is not in
    // it (each comes a real task later, and on a busy machine that task alone has been 20 ms), so the timeouts read the
    // same on a slow machine as on a fast one. A whole-number start keeps the sums below exact.
    let ahead = 0;
    const start = Math.ceil(performance.now());
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => start + ahead);
    const waited = (ms: number) => (): void => void (ahead += ms);
    // the first two slices are nearly spent, the third has timed out though spent: the first step runs in the third
    rig.idleSlices([
      { left: WARM_STEP_MIN_IDLE_MS - 2, meanwhile: waited(60) },
      { left: 0, meanwhile: waited(60) },
      { left: 0, timedOut: true, meanwhile: waited(80) },
    ]);
    const { out } = await probeFor(rig).finally(() => clock.mockRestore());
    expect(out).toHaveLength(1);
    expect(rig.log.slice(0, rig.log.indexOf('warmEnv') + 1)).toEqual(['idle', 'idle', 'idle', 'warmEnv']);
    expect(rig.log.slice(rig.log.indexOf('warmEnv'), rig.log.indexOf('compile') + 1)).toEqual(['warmEnv', 'idle', 'bake', 'bake', 'idle', 'compile']);
    // the waits for one step never add up past IDLE_WAIT_MS (200 ms): a page never idle long still gets its test
    const [a, b, c, d] = rig.idleTimeouts;
    expect(a).toBeLessThanOrEqual(200);
    expect(a).toBeGreaterThan(190);
    expect(b).toBeLessThanOrEqual(140); // the 60 ms the first slice came after are off it
    expect(b).toBeGreaterThan(130);
    expect(c).toBeLessThanOrEqual(80);
    expect(c).toBeGreaterThan(70);
    expect(d).toBeGreaterThan(190); // the next step's wait starts afresh
  });

  test('R6-7: a run\'s kit compiling during Test again compiles for the run and warms the run\'s scene, never the test\'s', async () => {
    const rig = rigProbe();
    rig.r.shadowMap.enabled = true; // the run's shadows are on
    const run = runOn(rig.finish);
    const sun = new THREE.DirectionalLight(); // the run's sun, casting (jtidy item 9: the warm draw draws only under one)
    sun.castShadow = true;
    run.scene.add(sun);
    const figures = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    figures.castShadow = true; // a caster: one that casts nothing is no kind (jtidy item 9)
    let into: unknown = 'none';
    const warmsOf = (s: THREE.Object3D): number => rig.warmed.filter((w) => w === s).length;
    const { out } = await probeFor(rig, undefined, {
      ms: 1000,
      act: () => {
        run.scene.add(figures); // the people's kit arrives mid-test, and compiles
        void rig.finish.compile(() => {
          into = rig.r.getRenderTarget();
          return Promise.resolve();
        });
      },
    });
    expect(out).toHaveLength(1);
    expect(into).not.toBeNull(); // the run's High draws into a scene target: so its kit compiled
    expect(into).not.toBe('none');
    const testScene = rig.scene()!;
    // The test's own warm draws alone: its scene's, a kind of depth program a draw, then the tree's cards' (P9), then the
    // card layer's (R6-9), then the herd's stone's and its root's (B9).
    expect(warmsOf(testScene)).toBe(kindsBeforeStage2(testScene) + 4);
    expect(warmsOf(run.scene)).toBe(1); // the run's kit, warmed for the run once it had it back
    expect(rig.finish.hold().bound!.scene).toBe(run.scene);
  });

  test('R6-2: the light from the sky and the sky dome are freed on every way out', async () => {
    const domes = vi.spyOn(SkyDome.prototype, 'dispose');
    const done = rigProbe();
    await probeFor(done);
    expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
    expect(domes).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    const stop = new AbortController();
    const aborted = rigProbe();
    rigFrames(aborted, 34);
    await probeFor(aborted, stop.signal, { ms: 1000, act: () => stop.abort() });
    expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
    expect(domes).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
    const thrown = rigProbe();
    thrown.onFirstDraw(() => {
      throw new Error('a lost draw');
    });
    expect((await probeFor(thrown)).out).toEqual([]);
    expect(envMock.maps.map((m) => m.disposed)).toEqual([1, 1]);
    expect(domes).toHaveBeenCalledTimes(3);
    domes.mockRestore();
  });

  test('P9: at each preset it measures, the grass and the tree hear exactly its values, once, after its graphics are applied and before it compiles: Low, then High, then Low', async () => {
    const phone = { touch: true, shortSide: 390 }, wide = { touch: false, shortSide: 900 };
    const wind = WIND.uTime.value;
    const runs: [Device, Preset[]][] = [[phone, ['low']], [wide, ['high']], [phone, ['low']], [wide, ['high', 'medium', 'low']]];
    for (const [d, presets] of runs) {
      heard.log = [];
      const rig = rigProbe();
      if (presets.length === 3) rig.setFrameMs(34, 34, 16); // High and Medium do not fit: the whole walk
      const firsts: { grass: unknown; tree: unknown; blades: number; cards: number; wind: number }[] = [];
      rig.onFirstDraw(() => {
        const { grass, tree } = grassAndTree(rig.scene()!);
        const last = (name: string): unknown => heard.log.filter((h) => h.name === name).at(-1)?.values;
        const leaves = tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
        firsts.push({
          grass: last(grass.name), tree: last(tree.name), blades: (grass.geometry as THREE.InstancedBufferGeometry).instanceCount,
          cards: leaves.geometry.drawRange.count / 6, wind: WIND.uTime.value,
        });
      });
      const { out } = await probeFor(rig, undefined, undefined, d);
      const label = presets.join(' ');
      expect(out.map((m) => m.preset), label).toEqual(presets);
      // Each preset's first frame draws them as told that preset's values, the wind's time held where it was.
      expect(firsts, label).toEqual(presets.map((p) => {
        const v = presetValues(p, d);
        return { grass: v, tree: v, blades: grassDraw(v.grass, v.detail).blades, cards: Math.round(LEAF_SHARE[v.detail][0] * 432), wind };
      }));
      // Told once a preset, nothing else and nothing more; each time after the last preset's frames and before its compile.
      for (const name of ['baseGrass', 'tree:pine']) {
        const told = heard.log.filter((h) => h.name === name);
        expect(told.map((h) => h.values), `${label}: ${name}`).toEqual(presets.map((p) => presetValues(p, d)));
        const compiles = rig.log.flatMap((e, i) => (e === 'compile' ? [i] : []));
        const firstFrames = rig.log.flatMap((e, i) => (e === 'first' ? [i] : []));
        told.forEach((h, k) => {
          expect(h.at, `${label}: ${name} told ${presets[k]} before its compile`).toBeLessThanOrEqual(compiles[k]);
          if (k > 0) expect(h.at, `${label}: ${name} told ${presets[k]} after ${presets[k - 1]}'s frames`).toBeGreaterThan(firstFrames[k - 1]);
        });
      }
      // Nothing else hears it: B9's herd and its canyon node share the session's husk materials and the canyon's uniforms,
      // which the probe must not write (the test below).
      expect(heard.log.map((h) => h.name).sort(), label).toEqual([...presets.map(() => 'baseGrass'), ...presets.map(() => 'tree:pine')].sort());
      vi.unstubAllGlobals();
    }
    expect(WIND.uTime.value).toBe(wind);
  });

  test("B9: the probe leaves the session's husk materials and the canyon's uniforms as it found them: its sky and its presets reach only what it built", async () => {
    const m = huskMaterials();
    /** A uniform's value as plain numbers. */
    const plain = (v: unknown): unknown => (Array.isArray(v) ? v.map(plain) : typeof v === 'object' && v !== null ? Array.from((v as THREE.Vector4).toArray()) : v);
    /** The material's glow uniform, as its patch would hand it to a program; `to` sets all four of its numbers first. */
    const held = (mat: THREE.MeshStandardMaterial, to?: number): unknown => {
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      mat.onBeforeCompile(shader as unknown as Parameters<typeof mat.onBeforeCompile>[0], {} as THREE.WebGLRenderer);
      const glow = shader.uniforms.uGlow.value as THREE.Vector4;
      if (to !== undefined) glow.set(to, to, to, to);
      return plain(glow);
    };
    const snapshot = (): unknown => ({
      normal: [plain(m.stone.normalScale), plain(m.root.normalScale)],
      glow: [held(m.stone), held(m.root)],
      halo: m.halo.uniforms.uI.value,
      canyon: Object.fromEntries(Object.entries(CANYON).map(([k, u]) => [k, plain((u as THREE.IUniform).value)])),
    });
    // Sentinels first, none a value any preset or sky writes, so an earlier test's leavings cannot make this one pass.
    m.stone.normalScale.set(9, 9);
    m.root.normalScale.set(8, 8);
    held(m.stone, 7);
    held(m.root, 6);
    m.halo.uniforms.uI.value = 5;
    CANYON.uRelief.value = 0.5;
    CANYON.uReliefFade.value.set(1, 2);
    CANYON.uReliefSteps.value.set(1, 2, 3);
    CANYON.uVisMin.value = 0.123;
    CANYON.uWet.value = 0.456;
    CANYON.uSheets.value = 0.789;
    CANYON.uMist.value.set(0.1, 0.2, 0.3, 0.4);
    const before = JSON.stringify(snapshot());
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium do not fit: the whole walk, each preset told its values, the dusk sky told
    const { out } = await probeFor(rig);
    expect(out.map((r) => r.preset)).toEqual(['high', 'medium', 'low']);
    expect(JSON.stringify(snapshot())).toBe(before);
  });

  test('R12b-2 and R6-9: the shadow pass\'s warm draws warm the slabs, the cards and the card layer, and never the grass, the bark or the sheet, which never cast in the test: the cards cast, the bark and the grass receive only', async () => {
    const rig = rigProbe();
    rig.idleSlices();
    rig.setFrameMs(34, 34, 16); // High and Medium do not fit: all three presets, each with its compile's warm step
    const compiledWithGrass: boolean[] = [], compiledWithBark: boolean[] = [];
    const treeWhole = (tree: THREE.Object3D): boolean => tree.children.map((o) => o.name).join(',') === 'trees:pine:bark,trees:pine:leaves';
    const herdSeen: THREE.InstancedMesh[] = []; // the herd's five, as the first compile found them (the probe frees its scene at the end)
    rig.onCompile((scene) => {
      if (herdSeen.length === 0) herdSeen.push(...herdMeshes(scene));
      const { grass, tree } = grassAndTree(scene);
      compiledWithGrass.push(grass.parent === scene);
      compiledWithBark.push(treeWhole(tree));
    });
    const backForFrames: boolean[] = [];
    rig.onDraw((scene) => {
      const { grass, tree } = grassAndTree(scene);
      backForFrames.push(grass.parent === scene && treeWhole(tree));
    });
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    const { grass, tree } = grassAndTree(rig.scene()!);
    const bark = tree.getObjectByName('trees:pine:bark') as THREE.InstancedMesh, cards = tree.getObjectByName('trees:pine:leaves') as THREE.InstancedMesh;
    const { cards: layer, sheet } = cardsAndSheet(rig.scene()!);
    const slabs = rig.scene()!.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).count === 2000);
    expect(slabs).toBeDefined();
    // As built, and as every frame draws them: the cards and the card layer cast, the bark and the grass receive only, the
    // sheet neither.
    expect([cards.castShadow, cards.receiveShadow, bark.castShadow, bark.receiveShadow, grass.castShadow, grass.receiveShadow])
      .toEqual([true, true, false, true, false, true]);
    expect([layer.castShadow, sheet.castShadow, sheet.receiveShadow]).toEqual([true, false, false]);
    // Every warm draw, at every preset: the slabs among the casters of their kind's draw, the cards' and the card layer's;
    // the cards in the draw that brings them in and the card layer's after it; the card layer in its own, the last; the
    // grass, the bark and the sheet in none, so no depth program is built for one that no draw of the test would use. The
    // scene as it was before stage 2, a kind of depth program a draw, then the cards, then the card layer, then B9's herd's
    // stone and its root (its core, its halo and its rag never cast: in none either).
    const [stone, root, core, halo, rag] = herdSeen;
    expect(herdSeen).toHaveLength(5);
    expect(rig.casters).toHaveLength(kindsBeforeStage2(rig.scene()!) + 4);
    expect(rig.casters.filter((c) => c.includes(slabs as THREE.Mesh))).toHaveLength(5);
    for (const c of rig.casters) {
      expect(c).not.toContain(grass);
      expect(c).not.toContain(bark);
      expect(c).not.toContain(sheet);
      expect(c).not.toContain(core);
      expect(c).not.toContain(halo);
      expect(c).not.toContain(rag);
    }
    expect(rig.casters.at(-1)).toContain(slabs);
    expect(rig.casters.at(-4)).toContain(cards);
    expect(rig.casters.at(-3)).toContain(layer);
    expect(rig.casters.at(-2)).toContain(stone);
    expect(rig.casters.at(-1)).toContain(root);
    for (const c of rig.casters.slice(0, -4)) expect(c).not.toContain(cards);
    for (const c of rig.casters.slice(0, -3)) expect(c).not.toContain(layer);
    for (const c of rig.casters.slice(0, -2)) expect(c).not.toContain(stone);
    for (const c of rig.casters.slice(0, -1)) expect(c).not.toContain(root);
    // Yet every compile still builds their own programs, and every frame draws them in their places.
    expect(compiledWithGrass).toEqual([true, true, true]);
    expect(compiledWithBark).toEqual([true, true, true]);
    expect(backForFrames.length).toBeGreaterThan(60);
    expect(backForFrames.every(Boolean)).toBe(true);
    expect([grass.castShadow, bark.castShadow, sheet.castShadow]).toEqual([false, false, false]); // nothing left any casting
  });

  test('P9 and R6-9: the grass\'s, the tree\'s, the card layer\'s and the sheet\'s programs are built in the warm path, before each preset\'s first frame: none is built in a measured frame', async () => {
    const rig = rigProbe();
    rig.idleSlices();
    rig.setFrameMs(34, 34, 16); // High and Medium do not fit: all three presets
    const atFirst: { material: THREE.Material; version: number }[][] = [];
    const herdSeen: THREE.InstancedMesh[] = []; // the herd's five (the probe frees its scene at the end, and takes the herd out of it)
    rig.onFirstDraw(() => {
      if (herdSeen.length === 0) herdSeen.push(...herdMeshes(rig.scene()!));
      atFirst.push(stagedMeshes(rig.scene()!).map((m) => ({ material: m.material as THREE.Material, version: (m.material as THREE.Material).version })));
    });
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    // Each preset's compile (compileAsync, a step of its own in an idle slice) is of a scene holding the grass, the tree's
    // bark and cards, the card layer and the sheet, shown, with the materials and material versions its frames draw with:
    // their programs, at that preset's route and shadows, are built there, not in a frame.
    expect(rig.compiled).toHaveLength(3);
    const meshes = [...stagedMeshes(rig.compiled[0].scene), ...herdSeen];
    expect(meshes.map((m) => m.name)).toEqual([
      'baseGrass', 'trees:pine:bark', 'trees:pine:leaves', PROBE_CARDS, PROBE_SHEET, ...['stone', 'root', 'core', 'halo', 'rag'].map((p) => `${HERD_NAME}:${p}`),
    ]);
    rig.compiled.forEach((c, k) => {
      for (const mesh of meshes) {
        const seen = c.meshes.find((x) => x.mesh === mesh);
        expect(seen, `${out[k].preset}: ${mesh.name} compiled`).toBeDefined();
        expect([seen!.material, seen!.version], `${out[k].preset}: ${mesh.name}`).toEqual([atFirst[k][meshes.indexOf(mesh)].material, atFirst[k][meshes.indexOf(mesh)].version]);
      }
    });
    // The shadow pass's warm draws, before the first frame, each a step of its own: the scene as it was before stage 2,
    // a kind of depth program a draw, then the cards, casting, in a draw of their own, so no draw builds more than one
    // kind's depth programs (the cards' alpha-tested one), then the card layer, the cards' kind, in one of its own. The
    // grass, the bark and the sheet, which never cast, are in none (the next test). The later presets have nothing new
    // to warm.
    // Then B9's herd's stone and its root, a draw each (its core, its halo and its rag never cast: in none).
    const [grassMesh, barkMesh, cardsMesh, layerMesh, sheetMesh, stoneMesh, rootMesh, coreMesh, haloMesh, ragMesh] = meshes;
    const before = kindsBeforeStage2(rig.scene()!);
    expect(rig.casters).toHaveLength(before + 4);
    for (const c of rig.casters.slice(0, -4)) for (const mesh of meshes) expect(c, mesh.name).not.toContain(mesh);
    expect(rig.casters.at(-4), 'the staged draw: the cards').toContain(cardsMesh);
    expect(rig.casters.at(-4), 'the staged draw: the cards').not.toContain(layerMesh);
    expect(rig.casters.at(-3), 'the staged draw: the card layer').toContain(layerMesh);
    expect(rig.casters.at(-3), 'the staged draw: the card layer').not.toContain(stoneMesh);
    expect(rig.casters.at(-2), 'the staged draw: the herd\'s stone').toContain(stoneMesh);
    expect(rig.casters.at(-2), 'the staged draw: the herd\'s stone').not.toContain(rootMesh);
    expect(rig.casters.at(-1), 'the staged draw: the herd\'s root').toContain(rootMesh);
    for (const c of rig.casters) for (const mesh of [grassMesh, barkMesh, sheetMesh, coreMesh, haloMesh, ragMesh]) expect(c, mesh.name).not.toContain(mesh);
    const shadows = rig.log.flatMap((e, i) => (e === 'shadow' ? [i] : []));
    expect(shadows).toHaveLength(before + 4);
    for (const i of shadows) expect(rig.log[i - 1]).toBe('idle');
    expect(shadows.at(-1)!).toBeLessThan(rig.log.indexOf('first'));
    expect(rig.log.slice(shadows.at(-1)! - 1, shadows.at(-1)! + 2)).toEqual(['idle', 'shadow', 'ask']);
    // And every frame finds them back in their places: the grass, the card layer and the sheet in the scene, the bark then
    // the cards in the tree.
    const back = grassAndTree(rig.scene()!);
    expect(back.grass.parent).toBe(rig.scene());
    expect(back.tree.children.map((o) => o.name)).toEqual(['trees:pine:bark', 'trees:pine:leaves']);
    expect(stagedMeshes(rig.scene()!)).toEqual(meshes.slice(0, 5)); // the herd is out of the scene by now (freed with it)
    expect([layerMesh.parent, sheetMesh.parent]).toEqual([rig.scene(), rig.scene()]);
    expect(herdSeen.map((m) => m.parent?.name)).toEqual(Array(5).fill(HERD_NAME)); // and its five stand in its root, as built
  });

  test('P9 and R6-9: each preset\'s first frames bring the staged meshes in one a frame, the grass, the bark, the cards, the card layer, the sheet, then the herd\'s five, so no frame holds more than one\'s first draw; every measured frame draws them all', async () => {
    const rig = rigProbe();
    rig.idleSlices();
    rig.setFrameMs(34, 34, 16); // High and Medium do not fit: all three presets
    /** Per preset (a compile starts one), at each frame: whether each staged mesh is drawn (shown, with every ancestor). */
    const seen: boolean[][][] = [];
    const drawn = (m: THREE.Object3D): boolean => {
      for (let p: THREE.Object3D | null = m; p !== null; p = p.parent) if (!p.visible) return false;
      return true;
    };
    rig.onDraw((scene, since) => {
      if (since === 0) seen.push([]);
      seen.at(-1)!.push(stagedMeshes(scene).map(drawn));
    });
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(seen).toHaveLength(3);
    seen.forEach((frames, k) => {
      // Ten staged meshes: the grass, the bark, the cards, the card layer, the sheet, then B9's herd's stone, root, core,
      // halo and rag (stage 4).
      const ten = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
      expect(frames.slice(0, 11), out[k].preset).toEqual([...ten, 10].map((n) => ten.map((i) => i < n)));
      // The rest, the warm-up's last frames and every measured one, draw all ten.
      expect(frames.length, out[k].preset).toBeGreaterThan(20);
      expect(frames.slice(11).every((f) => f.every(Boolean)), out[k].preset).toBe(true);
    });
    // Each preset's compile and the shadow pass's warm draw found them all shown: their programs are built ahead.
    rig.compiled.forEach((c) => expect(stagedMeshes(c.scene).every((m) => c.meshes.some((x) => x.mesh === m))).toBe(true));
  });

  test('P9 and R6-9: the grass, the tree, the card layer and the sheet are freed on every way out (finished, aborted, a lost context, hidden, thrown), their own mask and card with them (R12b-1), each once, and no session texture', async () => {
    const s = sessionSurfaces();
    const shared: [string, THREE.Texture][] = [
      ['basemask', s.set('basemask').map], ['bark', s.set('bark').map], ['bark normals', s.set('bark').normalMap!], ['needle', s.set('needle').map],
    ];
    for (const way of ['finished', 'aborted', 'lost context', 'hidden', 'thrown'] as const) {
      const rig = rigProbe();
      const freed: string[] = [], expected: string[] = [], texturesFreed: string[] = [];
      const onTexture = shared.map(([name, t]) => {
        const fn = (): void => void texturesFreed.push(name);
        t.addEventListener('dispose', fn);
        return () => t.removeEventListener('dispose', fn);
      });
      rig.onCompile((scene) => {
        if (expected.length > 0) return; // the first compile's: the scene as built
        const { grass, tree } = grassAndTree(scene);
        const own: [string, THREE.Texture][] = [
          ['probe mask', ((grass.material as THREE.Material).userData.grass as GrassUniforms).uMask.value],
          ['probe card', ((tree.getObjectByName('trees:pine:leaves') as THREE.Mesh).material as THREE.MeshStandardMaterial).map!],
        ];
        for (const [name, t] of own) {
          t.addEventListener('dispose', () => void freed.push(name));
          expected.push(name);
        }
        for (const mesh of grassAndTree(scene).meshes) {
          const name = mesh.name;
          mesh.geometry.addEventListener('dispose', () => void freed.push(`${name} geometry`));
          (mesh.material as THREE.Material).addEventListener('dispose', () => void freed.push(`${name} material`));
          expected.push(`${name} geometry`, `${name} material`);
          if (mesh instanceof THREE.InstancedMesh) { // its instance matrices and colours
            mesh.addEventListener('dispose', () => void freed.push(`${name} instances`));
            expected.push(`${name} instances`);
          }
        }
        // The card layer's own instance matrices and colours (its cards and their material are the tree's, freed once
        // with the tree's); the sheet's quad and material (its map is the slabs' noise, freed with the slabs').
        const { cards, sheet } = cardsAndSheet(scene);
        cards.addEventListener('dispose', () => void freed.push('card layer instances'));
        sheet.geometry.addEventListener('dispose', () => void freed.push('sheet geometry'));
        (sheet.material as THREE.Material).addEventListener('dispose', () => void freed.push('sheet material'));
        expected.push('card layer instances', 'sheet geometry', 'sheet material');
      });
      const stop = new AbortController();
      if (way !== 'finished' && way !== 'thrown') rig.setFrameMs(34);
      // A lost context aborts the test as Settings closing does (graphicsFlow's context.lost): here mid-compile.
      if (way === 'lost context') rig.setCompileMs([3000]);
      if (way === 'thrown') rig.onFirstDraw(() => { throw new Error('a lost draw'); });
      const act = way === 'hidden'
        ? () => { rig.doc.hidden = true; rig.doc.dispatchEvent(new Event('visibilitychange')); }
        : () => stop.abort();
      const { out } = await probeFor(rig, stop.signal, way === 'finished' || way === 'thrown' ? undefined : { ms: 1000, act });
      expect(out.length > 0, way).toBe(way === 'finished');
      // The probe's mask and card, the grass's two, the bark's three, the cards' three; the card layer's one, the sheet's two.
      expect(expected, way).toHaveLength(13);
      expect([...freed].sort(), way).toEqual([...expected].sort()); // each once
      expect(texturesFreed, way).toEqual([]);
      for (const off of onTexture) off();
      vi.unstubAllGlobals();
    }
  });

  test('R22b: one 214 ms hitch among fast frames no longer fails a preset', async () => {
    const rig = rigProbe();
    rig.setFrameMs(17); // fits: 17 ms is under 18.2
    rig.setHitch(25, 214); // the fifth measured frame: a long task on the main thread, in the first ten
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 17, gpu: false }]);
  });

  test('R22b: uniformly slow frames still fail, and stop their preset early', async () => {
    const rig = rigProbe();
    rig.setFrameMs(40, 40, 17); // over twice the limit at High and Medium
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(out[0].ms).toBe(40);
    expect(out[1].ms).toBe(40);
    expect(out[2].ms).toBe(17);
    expect(rig.log.filter((e) => e === 'draw')).toHaveLength(2 * (20 + 10) + 20 + 60); // ten measured frames each, then Low's sixty
  });

  test("R22b: with a GPU timer, the early stop waits for the chip's own times, so a hitch in the frame times before they come in fails nothing", async () => {
    const rig = rigProbe({ gpuMs: 5 });
    rig.setFrameMs(17);
    rig.setHitch(23, 214); // the second measured frame, while no GPU result has come in yet
    const { out } = await probeFor(rig);
    // High's chip time, priced (r69card resume 3), measured busy at 4 draws a frame (busyprobe: floor(24 / 5)).
    expect(out).toEqual([{ preset: 'high', ms: 5 * HIGH_PRICE, gpu: true, k: 4 }]);
  });

  test("R22b: with a GPU timer, a chip that is slow on its own times still stops early", async () => {
    const rig = rigProbe({ gpuMs: 30 }); // over twice the 12 ms limit
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    // Each preset's chip time, priced (r69card resume 3): Low is unpriced.
    expect(out.map((m) => [m.preset, m.ms, m.gpu])).toEqual([['high', 30 * HIGH_PRICE, true], ['medium', 30 * MEDIUM_PRICE, true], ['low', 30, true]]);
    expect(rig.log.filter((e) => e === 'draw').length).toBeLessThan(3 * (20 + 20)); // each stopped near its tenth GPU time
  });

  // r69card resume 3: the chip's time for High and Medium is priced before the fit test, by the work-rate calibration
  // (R6-9 resume 2: uncapped, the test clears High's frames at 0.88x the game's rate and Medium's at 0.90x). Low is unpriced.
  // A desktop starts at High; a tablet at Medium (R22a).
  const tablet: Device = { touch: true, shortSide: 820 };
  const onChip = async (gpuMs: number, d?: Device): Promise<{ out: Measured[]; rig: Rigged }> => {
    vi.unstubAllGlobals();
    const rig = rigProbe({ gpuMs });
    rig.setFrameMs(17);
    const { out } = await probeFor(rig, undefined, undefined, d);
    return { out, rig };
  };

  test("r69card resume 3: Medium's chip time is priced x1.19 against the 12 ms line: 10.08 ms fits, 10.09 does not (12 / 1.19 = 10.084)", async () => {
    expect(GPU_FIT_MS).toBe(12);
    const fits = (await onChip(10.08, tablet)).out;
    expect(fits.map((m) => m.preset)).toEqual(['medium']);
    expect(fits[0].ms).toBeCloseTo(10.08 * 1.19, 9);
    expect(fits[0].ms).toBeLessThanOrEqual(GPU_FIT_MS);
    const over = (await onChip(10.09, tablet)).out;
    expect(over.map((m) => m.preset)).toEqual(['medium', 'low']);
    expect(over[0].ms).toBeCloseTo(10.09 * 1.19, 9);
    expect(over[0].ms).toBeGreaterThan(GPU_FIT_MS);
    expect(over[1].ms).toBeCloseTo(10.09, 9); // Low is unpriced
  });

  test("r69card resume 3: High's chip time is priced x1.22 against the 12 ms line: 9.83 ms fits, 9.84 does not (12 / 1.22 = 9.836)", async () => {
    const fits = (await onChip(9.83)).out;
    expect(fits.map((m) => m.preset)).toEqual(['high']);
    expect(fits[0].ms).toBeCloseTo(9.83 * 1.22, 9);
    expect(fits[0].ms).toBeLessThanOrEqual(GPU_FIT_MS);
    const over = (await onChip(9.84)).out;
    expect(over.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(over[0].ms).toBeCloseTo(9.84 * 1.22, 9);
    expect(over[0].ms).toBeGreaterThan(GPU_FIT_MS);
    expect(over[1].ms).toBeCloseTo(9.84 * 1.19, 9); // Medium at its own price fits
  });

  test("r69card resume 3: Auto's pick follows the priced times: a chip reading of 10.2 ms picks Low, and 10.0 picks Medium", async () => {
    const desk900: Device = { touch: false, shortSide: 900 }; // probeFor's device
    const slow = (await onChip(10.2)).out; // High 12.44 and Medium 12.14, priced: neither fits
    expect(slow.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    expect(pickPreset('apple', desk900, slow)).toBe('low');
    const fast = (await onChip(10.0)).out; // High 12.2, over; Medium 11.9, under
    expect(fast.map((m) => m.preset)).toEqual(['high', 'medium']);
    expect(pickPreset('apple', desk900, fast)).toBe('medium');
  });

  test("r69card resume 3: the early stop sees the priced time: 21 ms on the chip stops Medium early (x1.19 is 25, over twice 12), not Low", async () => {
    const { out, rig } = await onChip(21, tablet);
    expect(out.map((m) => m.preset)).toEqual(['medium', 'low']);
    expect(out[0].ms).toBeCloseTo(21 * 1.19, 9);
    expect(out[1].ms).toBeCloseTo(21, 9);
    const draws: number[] = [];
    for (const e of rig.log) {
      if (e === 'first') draws.push(0);
      else if (e === 'draw' && draws.length > 0) draws[draws.length - 1]++;
    }
    expect(draws).toHaveLength(2);
    expect(draws[0]).toBeLessThan(20 + 20); // Medium: stopped near its tenth GPU time
    expect(draws[1]).toBeGreaterThanOrEqual(20 + 60); // Low, unpriced, under twice 12: its whole window
  });

  test('each preset draws through its own plan: the scene into the scene target at its smoothing, its passes, then the output on the canvas', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium do not fit: all three are drawn
    const seen: { plan: object; into: boolean; size: number[] | null }[] = [];
    rig.onFirstDraw(() => {
      const t = rig.finish.sceneTarget;
      seen.push({ plan: { ...rig.finish.plan }, into: rig.r.getRenderTarget() === t && t !== null, size: t && [t.width, t.height] });
    });
    const { out } = await probeFor(rig);
    expect(out.map((m) => m.preset)).toEqual(['high', 'medium', 'low']);
    // At the window's size (1280 x 720 at a ratio of 1): what the drawing buffer is.
    expect(seen).toEqual([
      { plan: { route: 'passes', samples: 4, ao: true, glow: true, float: true }, into: true, size: [1280, 720] },
      { plan: { route: 'passes', samples: 0, ao: false, glow: true, float: true }, into: true, size: [1280, 720] },
      { plan: { route: 'direct', samples: 0, ao: false, glow: false, float: false }, into: false, size: null },
    ]);
    // Bound with all the light, so High's frames take its soft corner shadows too: at dusk a run's share asks none
    // (aoFor), but the test is of the preset's whole cost, "at dusk with all finishing passes" (spec §6.4).
    const gtao = rig.fake.draws.filter((d) => (d.material as THREE.ShaderMaterial | undefined)?.defines?.PERSPECTIVE_CAMERA !== undefined);
    expect(gtao.length).toBeGreaterThan(80); // in every High frame, and the compile's warm-up
  });

  test('R6-3: without half-float targets every preset is drawn straight to the screen, with no scene target', async () => {
    const rig = rigProbe({ float: false });
    rig.setFrameMs(34, 34, 16);
    const routes: string[] = [];
    rig.onFirstDraw(() => routes.push(`${rig.finish.plan.route} ${rig.finish.sceneTarget === null}`));
    const { out } = await probeFor(rig);
    expect(out).toHaveLength(3);
    expect(routes).toEqual(['direct true', 'direct true', 'direct true']);
  });

  test('with a GPU timer, a measured frame is timed whole: its scene, its passes and the output pass on the canvas', async () => {
    const rig = rigProbe({ gpuMs: 5 });
    const { out } = await probeFor(rig);
    // High's chip time, priced (r69card resume 3), measured busy at 4 draws a frame (busyprobe: floor(24 / 5)).
    expect(out).toEqual([{ preset: 'high', ms: 5 * HIGH_PRICE, gpu: true, k: 4 }]);
    const timed = rig.spans.join(' ').match(/q\+ [^q]*q-/g) ?? [];
    expect(timed).toHaveLength(13 + 18); // every measured frame: 13 at one draw, then 18 at 4 to its 15 busy times (busyprobe)
    for (const span of timed) expect(span).toMatch(/^q\+ (S O )+q-$/); // whole frames: once, or k times (busyprobe)
  });

  /** A run bound to the Finish and drawing through it on High, compiled: what Test again finds (R6-1). */
  function runOn(f: Finish): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; light: { night: number; dim: number; sun: number }; held: FinishHold } {
    const run = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), light: { night: 0, dim: 1, sun: 1 } };
    f.bind(run.scene, run.camera, run.light);
    f.setSize(2560, 1440);
    f.apply(finishPlan(presetValues('high', desk), presetValues('high', desk), true));
    f.compile(() => new Set<THREE.Material>());
    return { ...run, held: f.hold() };
  }

  test('R6-1: a scene bound and routed before the test still is after it: finished, aborted and thrown', async () => {
    for (const way of ['finished', 'aborted', 'thrown'] as const) {
      const rig = rigProbe();
      const run = runOn(rig.finish);
      expect([run.held.runCompiled, run.held.passesDue]).toEqual([true, false]);
      const during: (THREE.Scene | undefined)[] = [];
      rig.onFirstDraw(() => {
        during.push(rig.finish.hold().bound?.scene);
        if (way === 'thrown') throw new Error('a lost draw');
      });
      const stop = new AbortController();
      if (way === 'aborted') rig.setFrameMs(34);
      const { out } = await probeFor(rig, stop.signal, way === 'aborted' ? { ms: 1000, act: () => stop.abort() } : undefined);
      expect(out.length > 0, way).toBe(way === 'finished');
      expect(during[0], way).toBe(rig.scene()); // the test drew bound to its own scene
      const back = rig.finish.hold();
      expect(back.bound!.scene, way).toBe(run.scene);
      expect(back.bound!.camera, way).toBe(run.camera);
      expect(back.bound!.light, way).toBe(run.light);
      expect(back.plan, way).toBe(run.held.plan);
      expect([back.width, back.height, back.runCompiled, back.passesDue], way).toEqual([2560, 1440, true, false]);
      expect(rig.finish.sceneTarget!.samples, way).toBe(4);
      expect([rig.finish.sceneTarget!.width, rig.finish.sceneTarget!.height], way).toEqual([2560, 1440]);
      vi.unstubAllGlobals();
    }
  });

  test('fix round 1, M-4: a run that lets the Finish go during the test leaves it unbound, the test\'s targets freed; one that takes it keeps it', async () => {
    for (const meanwhile of ['unbind', 'bind'] as const) {
      const rig = rigProbe();
      runOn(rig.finish);
      const next = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), light: { night: 0, dim: 1, sun: 1 } };
      const { out } = await probeFor(rig, undefined, {
        ms: 1000,
        act: () => (meanwhile === 'unbind' ? rig.finish.unbind() : rig.finish.bind(next.scene, next.camera, next.light)),
      });
      expect(out, meanwhile).toHaveLength(1);
      if (meanwhile === 'unbind') {
        expect(rig.finish.hold().bound, meanwhile).toBeNull();
        expect(rig.finish.sceneTarget, meanwhile).toBeNull(); // the targets the test's later frames made are freed
      } else {
        expect(rig.finish.hold().bound!.scene, meanwhile).toBe(next.scene); // the run that took it keeps it
      }
      vi.unstubAllGlobals();
    }
  });

  test('R6-1: with nothing bound before, the test leaves the Finish unbound and its targets freed', async () => {
    const rig = rigProbe();
    const plan = rig.finish.plan;
    expect(rig.finish.hold().bound).toBeNull();
    let target: THREE.WebGLRenderTarget | null = null;
    const freed = vi.fn();
    rig.onFirstDraw(() => {
      target = rig.finish.sceneTarget;
      target?.addEventListener('dispose', freed);
    });
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 16, gpu: false }]);
    expect(target).not.toBeNull(); // High drew into a scene target
    expect(freed).toHaveBeenCalled();
    expect(rig.finish.hold().bound).toBeNull();
    expect(rig.finish.sceneTarget).toBeNull();
    expect(rig.finish.plan).toBe(plan);
  });

  test('ledger 249, the card split: on the dev server, ?probecard=painted has the test\'s cards wear the session\'s painted needle card; without it, its own', async () => {
    const session = sessionSurfaces().set('needle').map;
    const worn: THREE.Texture[] = [];
    for (const search of ['?probecard=painted', '']) {
      const rig = rigProbe();
      vi.stubGlobal('location', { search });
      rig.onFirstDraw(() => {
        const cards = grassAndTree(rig.scene()!).tree.getObjectByName('trees:pine:leaves') as THREE.Mesh;
        worn.push((cards.material as THREE.MeshStandardMaterial).map!);
      });
      expect((await probeFor(rig)).out).toHaveLength(1);
      vi.unstubAllGlobals();
    }
    expect(worn[0]).toBe(session);
    expect(worn[1]).not.toBe(session);
  });

  test('R22a: on a phone the test measures Low only, and on a tablet it starts at Medium', async () => {
    const phone = await probeFor(rigProbe(), undefined, undefined, { touch: true, shortSide: 390 });
    expect(phone.out.map((m) => m.preset)).toEqual(['low']);
    vi.unstubAllGlobals();
    const rig = rigProbe();
    rig.setFrameMs(40, 17);
    const tablet = await probeFor(rig, undefined, undefined, { touch: true, shortSide: 820 });
    expect(tablet.out.map((m) => m.preset)).toEqual(['medium', 'low']);
  });

  // Lane busyprobe: while a preset measures on the chip, each frame draws the scene k times in one query (busyDraws).
  // On the rig, a chip result comes in at the third frame after its own: so a preset's tenth (MIN_EARLY) is in at its
  // 13th measured frame, k is chosen at that frame's end, the three still in flight at one draw are dropped, and the
  // first time at k comes in at the 17th. The preset ends at measureTimes(k) of those, the same 60 draws: at k 2, 30
  // (the 46th measured frame); at k 3, 20 (the 36th); at k 4, 15 (the 31st). Before it: the first frame and 20 warm-up
  // frames, one draw each, as today. The walk's last preset, Low, is never busy (fix round 1, I1).

  /** The scene draws of each frame, preset by preset. */
  const drawsBy = (rig: Rigged): number[][] => {
    const out: number[][] = [];
    for (const f of rig.frames) (out[f.preset] ??= []).push(f.draws);
    return out;
  };
  /** `n` frames of `draws` draws each. */
  const each = (n: number, draws: number): number[] => Array<number>(n).fill(draws);
  /** The timed spans: each query's opening, what it timed, and its close. */
  const timedSpans = (rig: Rigged): string[] => rig.spans.join(' ').match(/q\+ [^q]*q-/g) ?? [];

  test('busyprobe: a fast chip, 4 ms a draw, is measured busy: from its tenth chip time on, each measured frame draws the scene 4 times (BUSY_MAX) in its one query, and High is judged at 4 ms a draw', async () => {
    const rig = rigProbe({ gpuMs: 4 });
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 4 * HIGH_PRICE, gpu: true, k: 4 }]); // floor(24 / 4) = 6, held to 4
    // The first frame, 20 warm-up frames and 13 measured ones at one draw; then 18 measured at 4, to its 15 busy times.
    expect(drawsBy(rig)).toEqual([[...each(1 + 20 + 13, 1), ...each(18, 4)]]);
    expect(timedSpans(rig)).toEqual([...Array<string>(13).fill('q+ S O q-'), ...Array<string>(18).fill('q+ S O S O S O S O q-')]);
  });

  test('busyprobe: a chip whose clock follows its load reads 5.5 ms a draw idling and 4 busy: the times at one draw, and the three in flight when k rises, are dropped, so High is judged at 4', async () => {
    const rig = rigProbe({ gpuMs: (draws) => (draws === 1 ? 5.5 : 4) }); // floor(24 / 5.5) = 4
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    // Kept, the ten at 5.5 would lift the trimmed mean over 4; the three in flight, kept, would end it three frames
    // sooner (28 measured frames, not 31).
    expect(out).toEqual([{ preset: 'high', ms: 4 * HIGH_PRICE, gpu: true, k: 4 }]);
    expect(drawsBy(rig)).toEqual([[...each(1 + 20 + 13, 1), ...each(18, 4)]]);
  });

  test('busyprobe (R1): the M5\'s idle Medium, 9.5 ms a draw (10.2 too, which picks Low idle: 12.14 priced), is measured busy at 2 draws a frame and judged at its busy 5 ms a draw: Medium fits', async () => {
    const tablet: Device = { touch: true, shortSide: 820 }; // starts at Medium (R22a), as the M5's walk reaches it
    for (const idle of [9.5, 10.2]) {
      const rig = rigProbe({ gpuMs: (draws) => (draws === 1 ? idle : 5) }); // floor(24 / 9.5) = floor(24 / 10.2) = 2
      rig.setFrameMs(17);
      const { out } = await probeFor(rig, undefined, undefined, tablet);
      expect(out, `${idle}`).toEqual([{ preset: 'medium', ms: 5 * MEDIUM_PRICE, gpu: true, k: 2 }]);
      expect(pickPreset('apple', tablet, out), `${idle}`).toBe('medium');
      expect(drawsBy(rig), `${idle}`).toEqual([[...each(34, 1), ...each(33, 2)]]); // to its 30 busy times
      vi.unstubAllGlobals();
    }
  });

  test('busyprobe and R15k: a chip whose one draw already misses BUSY_BAND_MAX (13.7 ms), 13.75 or 14, stays at one draw a frame all preset long, in every preset, as today', async () => {
    for (const ms of [13.75, 14]) {
      const rig = rigProbe({ gpuMs: ms });
      rig.setFrameMs(17);
      const { out } = await probeFor(rig);
      // Today's frames, each preset: the first, 20 warm-up and 63 measured (the 60th chip time is in at the 63rd), one
      // draw each. High and Medium through their passes and the output pass; Low straight to the screen.
      expect(drawsBy(rig), `${ms}`).toEqual([each(1 + 20 + 63, 1), each(1 + 20 + 63, 1), each(1 + 20 + 63, 1)]);
      expect(timedSpans(rig), `${ms}`).toEqual([...Array<string>(2 * 63).fill('q+ S O q-'), ...Array<string>(63).fill('q+ S q-')]);
      // No fit at High or Medium (priced 16.78, 16.36; 17.08, 16.66), nor at Low: the answer is Low.
      expect(out, `${ms}`).toEqual([
        { preset: 'high', ms: ms * HIGH_PRICE, gpu: true, k: 1 },
        { preset: 'medium', ms: ms * MEDIUM_PRICE, gpu: true, k: 1 },
        { preset: 'low', ms, gpu: true, k: 1 },
      ]);
      vi.unstubAllGlobals();
    }
  });

  test('busyprobe: a chip slow enough to stop early (30 ms a draw) stops each preset as early as today, in frames and in chip ms', async () => {
    const rig = rigProbe({ gpuMs: 30 });
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out.map((m) => [m.preset, m.ms, m.gpu])).toEqual([['high', 30 * HIGH_PRICE, true], ['medium', 30 * MEDIUM_PRICE, true], ['low', 30, true]]);
    // Each preset: its first frame, 20 warm-up frames and 13 measured (its tenth chip time is in at the 13th, and
    // stops it), one draw each: 34 draws, 1,020 ms of the chip's work, 13 of them timed (390 ms).
    const draws = drawsBy(rig);
    expect(draws).toEqual([each(34, 1), each(34, 1), each(34, 1)]);
    expect(draws.map((d) => d.reduce((sum, n) => sum + n, 0) * 30)).toEqual([1020, 1020, 1020]);
    // High and Medium through their passes and the output pass; Low straight to the screen.
    expect(timedSpans(rig)).toEqual([...Array<string>(2 * 13).fill('q+ S O q-'), ...Array<string>(13).fill('q+ S q-')]);
    expect(out.map((m) => m.k)).toEqual([1, 1, 1]);
  });

  test('busyprobe: k starts at one in every preset: High busy at 4, then Medium chooses its own, 3; each preset\'s warm-up and first measured frames are one draw', async () => {
    // High: 5 ms a draw idling (k 4), then 10.5 a draw busy (priced 12.81: no fit, not slow). Medium: 7 ms either way (k 3).
    const rig = rigProbe({ gpuMs: (draws, preset) => (preset === 0 ? (draws === 1 ? 5 : 10.5) : 7) });
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out).toEqual([
      { preset: 'high', ms: 10.5 * HIGH_PRICE, gpu: true, k: 4 },
      { preset: 'medium', ms: 7 * MEDIUM_PRICE, gpu: true, k: 3 },
    ]);
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(18, 4)], [...each(34, 1), ...each(23, 3)]]); // 15 and 20 busy times
  });

  test('busyprobe: the early stop and the fit read a draw\'s time, not the query\'s: four draws in 36 ms are 9 ms a draw (priced 10.98), so High runs its whole window and fits', async () => {
    const rig = rigProbe({ gpuMs: (draws) => (draws === 1 ? 4 : 9) }); // the arithmetic, not a chip: busy, it reads slower
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 9 * HIGH_PRICE, gpu: true, k: 4 }]); // 36 x 1.22 would be over twice 12
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(18, 4)]]);
  });

  // The two cuts below: a preset's first twelve frames do not count against the 8 s (its first, the one after it and the
  // ten that bring the staged meshes in, the herd's rag among them since stage 4). So with n counted frames in before the
  // one that trips it, 12 + n frames are drawn: 34 at one draw (above), the rest busy.

  test('busyprobe: cut short while busy (208 ms frames run out the 8 s with 13 busy times in), the preset in progress says its k, at twice the limit', async () => {
    const rig = rigProbe({ gpuMs: 4 });
    rig.setFrameMs(208); // 38 counted frames are 7,904 ms; the 39th, the 30th measured, trips the 8 s
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 2 * GPU_FIT_MS, gpu: true, k: 4, cut: true }]);
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(12 + 38 - 34, 4), 0]]); // 16 busy frames; the one that trips it draws nothing
  });

  test('fix round 1, I2: the early stop still reads within the shorter busy count: busy at 4 and 25 ms a draw (priced over 24), High and Medium stop at their 10th busy time, before their 15th', async () => {
    const rig = rigProbe({ gpuMs: (draws) => (draws === 1 ? 4 : 25) }); // the arithmetic, not a chip: busy, it reads slower
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out).toEqual([
      { preset: 'high', ms: 25 * HIGH_PRICE, gpu: true, k: 4 },
      { preset: 'medium', ms: 25 * MEDIUM_PRICE, gpu: true, k: 4 },
      { preset: 'low', ms: 4, gpu: true, k: 1 }, // never busy (I1): it reads its one draw
    ]);
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(13, 4)], [...each(34, 1), ...each(13, 4)], each(1 + 20 + 63, 1)]);
  });

  test('fix round 1, M5 (busyfix fix round 1): cut a few busy frames after the rise, before MIN_EARLY busy times are in, the preset reads the ten times at one draw that chose k, as a stop does: the chip\'s, k 1, at twice the limit', async () => {
    const rig = rigProbe({ gpuMs: 4 });
    rig.setFrameMs(290); // 27 counted frames are 7,830 ms; the 28th, the 19th measured, trips the 8 s
    const { out } = await probeFor(rig);
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(12 + 27 - 34, 4), 0]]); // 5 busy frames after the rise, 2 busy times in
    // Not the frame times' 290 ms, gpu false: a chip with a timer keeps a chip's record (4 x 1.22, under the floor).
    expect(out).toEqual([{ preset: 'high', ms: 2 * GPU_FIT_MS, gpu: true, k: 1, cut: true }]);
  });

  test('fix round 1, I1: the walk\'s last preset, Low, is never busy: its spans read one draw all preset long, after busy High and Medium, and on a phone\'s Low-only walk with a timer', async () => {
    // 11 ms a draw: High and Medium busy at 2 (priced 13.42 and 13.09, neither fits); Low at one draw, and fits.
    const rig = rigProbe({ gpuMs: 11 });
    rig.setFrameMs(17);
    const { out } = await probeFor(rig);
    expect(out).toEqual([
      { preset: 'high', ms: 11 * HIGH_PRICE, gpu: true, k: 2 },
      { preset: 'medium', ms: 11 * MEDIUM_PRICE, gpu: true, k: 2 },
      { preset: 'low', ms: 11, gpu: true, k: 1 },
    ]);
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(33, 2)], [...each(34, 1), ...each(33, 2)], each(1 + 20 + 63, 1)]);
    expect(timedSpans(rig).slice(-63)).toEqual(Array<string>(63).fill('q+ S q-'));
    vi.unstubAllGlobals();
    // A phone with a timer: the walk is [low]; 5 ms a draw would be k 4 at any other preset.
    const phone = rigProbe({ gpuMs: 5 });
    phone.setFrameMs(17);
    const low = await probeFor(phone, undefined, undefined, { touch: true, shortSide: 390 });
    expect(low.out).toEqual([{ preset: 'low', ms: 5, gpu: true, k: 1 }]);
    expect(drawsBy(phone)).toEqual([each(1 + 20 + 63, 1)]);
    expect(timedSpans(phone)).toEqual(Array<string>(63).fill('q+ S q-'));
  });

  /**
   * A chip that reads 11 ms a draw idling (High priced 13.42: no fit; k 2) and, busy, a draw's time from a cycle of 4, 5,
   * 6 and 7 ms: `busy` holds every busy draw's time the timer has handed out, in order.
   */
  function idleThenBusy(): { rig: Rigged; busy: number[] } {
    const busy: number[] = [];
    const rig = rigProbe({
      gpuMs: (draws) => {
        if (draws === 1) return 11;
        busy.push(4 + (busy.length % 4));
        return busy[busy.length - 1];
      },
    });
    rig.setFrameMs(17);
    return { rig, busy };
  }
  const mean = (xs: readonly number[]): number => xs.reduce((sum, x) => sum + x, 0) / xs.length;
  /**
   * stopAfter's `since` for High's measured frame `n` (its first: 1) when k rose to 2 at its 13th: it counts the scene's
   * draws, and from the 14th each frame holds two.
   */
  const drawOfBusy2 = (n: number): number => (n <= 13 ? 20 + n : 34 + 2 * (n - 14));

  test('busyprobe and R22s: a stop mid-busy-pass counts the preset in progress at its busy times, each a draw\'s, every one in and none at one draw, priced as the walk prices them, with its k', async () => {
    const { rig, busy } = idleThenBusy();
    const out = await stoppedProbe(rig, 1, drawOfBusy2(36), abortIt); // High's 36th measured frame: 20 busy times in, of 30
    expect(busy.length).toBe(20);
    // The mean of the twenty, a draw's each (5.5): not the query's (11), and not lifted by the ten at one draw (11).
    expect(out).toEqual([{ preset: 'high', ms: mean(busy) * HIGH_PRICE, gpu: true, k: 2, cut: true }]);
    expect(out[0].ms).toBeCloseTo(5.5 * HIGH_PRICE, 9);
    expect(pickPreset('apple', desk, out)).toBe('high');
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(23, 2)]]);
  });

  test('busyprobe and R22s: stopped after k rose but before MIN_EARLY busy times are in (counted a query each, as the early stop counts them), the preset in progress counts at the ten times at one draw that chose k, as it would have without the busy frame: never [] and the fallback over what it measured', async () => {
    // 7 busy times, 14 draws: MIN_EARLY draws, but not MIN_EARLY chip times. High at its idle 11 a draw, k 1: no fit, Low.
    const seven = idleThenBusy();
    const out = await stoppedProbe(seven.rig, 1, drawOfBusy2(23), abortIt);
    expect(seven.busy.length).toBe(7);
    expect(out).toEqual([{ preset: 'high', ms: 11 * HIGH_PRICE, gpu: true, k: 1, cut: true }]);
    expect(pickPreset('apple', desk, out)).toBe('low'); // [] would stand at the fallback, one under the cap: Medium
    vi.unstubAllGlobals();
    // The tenth busy time in: the busy times count, at k 2.
    const ten = idleThenBusy();
    const busy = await stoppedProbe(ten.rig, 1, drawOfBusy2(26), abortIt);
    expect(ten.busy.length).toBe(10);
    expect(busy).toEqual([{ preset: 'high', ms: mean(ten.busy) * HIGH_PRICE, gpu: true, k: 2, cut: true }]);
    vi.unstubAllGlobals();
    // At the rise itself (its tenth time at one draw in, at the 13th measured frame): the ten at one draw. One frame
    // before it, nine: nothing counts, as on main.
    const rise = idleThenBusy();
    expect(await stoppedProbe(rise.rig, 1, drawOfBusy2(13), abortIt)).toEqual([{ preset: 'high', ms: 11 * HIGH_PRICE, gpu: true, k: 1, cut: true }]);
    expect(rise.busy).toEqual([]);
    vi.unstubAllGlobals();
    const nine = idleThenBusy();
    expect(await stoppedProbe(nine.rig, 1, drawOfBusy2(12), abortIt)).toEqual([]);
  });

  test('busyprobe and R22s: the times at one draw that chose a preset\'s k are its own: stopped in Medium before its tenth chip time, after a busy High, Medium does not count', async () => {
    // High: 11 a draw idling (k 2), 10.5 busy (priced 12.81: no fit). Medium: 11 a draw.
    const rig = rigProbe({ gpuMs: (draws, preset) => (preset === 0 ? (draws === 1 ? 11 : 10.5) : 11) });
    rig.setFrameMs(17);
    const out = await stoppedProbe(rig, 2, 32, abortIt); // Medium's 12th measured frame: 9 chip times
    expect(out).toEqual([{ preset: 'high', ms: 10.5 * HIGH_PRICE, gpu: true, k: 2 }]);
  });

  // R15k, the guard's band: a preset not the walk's last whose one draw reads from the fit line (12) to BUSY_BAND_MAX
  // (13.7) is timed at 2 draws a frame, whatever floor(24 / it) gives. The busy budget and the band are 60 Hz values,
  // scaled by min(1, the median of the preset's first ten frames / (1000 / 60)).
  // `tablet` (above): the walk [medium, low], so Medium is not its last.

  test('R15k: Medium at 12.5 ms a draw idling, not the walk\'s last, is timed at 2 draws a frame at 60 Hz: a chip caught in its slow clock (busy, 5 a draw) is read at its work and fits', async () => {
    const rig = rigProbe({ gpuMs: (draws) => (draws === 1 ? 12.5 : 5) }); // floor(24 / 12.5) = 1
    rig.setFrameMs(1000 / 60);
    const { out } = await probeFor(rig, undefined, undefined, tablet);
    expect(out).toEqual([{ preset: 'medium', ms: 5 * MEDIUM_PRICE, gpu: true, k: 2 }]);
    expect(pickPreset('apple', tablet, out)).toBe('medium');
    expect(drawsBy(rig)).toEqual([[...each(34, 1), ...each(33, 2)]]);
  });

  test('R15k: a chip truly that slow, 12.5 ms a draw at work at any k, reads no better at 2 draws and still fails: Low, as before the band', async () => {
    const rig = rigProbe({ gpuMs: 12.5 });
    rig.setFrameMs(1000 / 60);
    const { out } = await probeFor(rig);
    expect(out).toEqual([
      { preset: 'high', ms: 12.5 * HIGH_PRICE, gpu: true, k: 2 },
      { preset: 'medium', ms: 12.5 * MEDIUM_PRICE, gpu: true, k: 2 },
      { preset: 'low', ms: 12.5, gpu: true, k: 1 }, // the walk's last: one draw
    ]);
    expect(pickPreset('apple', desk, out)).toBe('low');
  });

  test('R15k: Medium at 13.9 ms a draw idling stays at one draw (over BUSY_BAND_MAX), and so does Low, the walk\'s last, at 12.5; at 11, Medium takes the busy rule\'s 2', async () => {
    const over = rigProbe({ gpuMs: (draws, preset) => (preset === 0 ? (draws === 1 ? 13.9 : 5) : draws === 1 ? 12.5 : 3) });
    over.setFrameMs(1000 / 60);
    const { out } = await probeFor(over, undefined, undefined, tablet);
    expect(out.map((m) => [m.preset, m.gpu, m.k])).toEqual([['medium', true, 1], ['low', true, 1]]);
    expect(out[0].ms).toBeCloseTo(13.9 * MEDIUM_PRICE, 9);
    expect(out[1].ms).toBe(12.5);
    expect(drawsBy(over)).toEqual([each(1 + 20 + 63, 1), each(1 + 20 + 63, 1)]);
    vi.unstubAllGlobals();
    const under = rigProbe({ gpuMs: (draws) => (draws === 1 ? 11 : 5) });
    under.setFrameMs(1000 / 60);
    expect((await probeFor(under, undefined, undefined, tablet)).out).toEqual([{ preset: 'medium', ms: 5 * MEDIUM_PRICE, gpu: true, k: 2 }]);
  });

  test('R15k (fix round 1): at 60 Hz frames, exact boundaries hold through the float noise in the frames\' median: 8 ms a draw is k 3 (24 / 8), and 12, the band\'s foot, is k 2', async () => {
    const eight = rigProbe({ gpuMs: (draws) => (draws === 1 ? 8 : 5) });
    eight.setFrameMs(1000 / 60);
    expect((await probeFor(eight, undefined, undefined, tablet)).out).toEqual([{ preset: 'medium', ms: 5 * MEDIUM_PRICE, gpu: true, k: 3 }]);
    expect(drawsBy(eight)).toEqual([[...each(34, 1), ...each(23, 3)]]);
    vi.unstubAllGlobals();
    const twelve = rigProbe({ gpuMs: (draws) => (draws === 1 ? 12 : 5) });
    twelve.setFrameMs(1000 / 60);
    expect((await probeFor(twelve, undefined, undefined, tablet)).out).toEqual([{ preset: 'medium', ms: 5 * MEDIUM_PRICE, gpu: true, k: 2 }]);
    expect(drawsBy(twelve)).toEqual([[...each(34, 1), ...each(33, 2)]]);
  });

  test('R15k: at 120 Hz (8.33 ms frames) the busy budget is 12 and the band empty: Medium at 9 a draw is timed at one draw, as main times it; at 4, at 3 (floor(12 / 4), through the float noise in the frames\' median); at 12.5, at one', async () => {
    const hz120 = 1000 / 120;
    const nine = rigProbe({ gpuMs: (draws) => (draws === 1 ? 9 : 5) });
    nine.setFrameMs(hz120);
    const { out } = await probeFor(nine, undefined, undefined, tablet);
    expect(out).toEqual([{ preset: 'medium', ms: 9 * MEDIUM_PRICE, gpu: true, k: 1 }]); // 10.71: fits, as on main
    expect(drawsBy(nine)).toEqual([each(1 + 20 + 63, 1)]);
    vi.unstubAllGlobals();
    const fast = rigProbe({ gpuMs: (draws) => (draws === 1 ? 4 : 3) });
    fast.setFrameMs(hz120);
    expect((await probeFor(fast, undefined, undefined, tablet)).out).toEqual([{ preset: 'medium', ms: 3 * MEDIUM_PRICE, gpu: true, k: 3 }]);
    expect(drawsBy(fast)).toEqual([[...each(34, 1), ...each(23, 3)]]);
    vi.unstubAllGlobals();
    // Frames a hair under 120 Hz's (float noise, a part in 10^10): still 3, not 2.
    const hair = rigProbe({ gpuMs: (draws) => (draws === 1 ? 4 : 3) });
    hair.setFrameMs(hz120 - 1e-9);
    expect((await probeFor(hair, undefined, undefined, tablet)).out).toEqual([{ preset: 'medium', ms: 3 * MEDIUM_PRICE, gpu: true, k: 3 }]);
    vi.unstubAllGlobals();
    const band = rigProbe({ gpuMs: (draws) => (draws === 1 ? 12.5 : 5) });
    band.setFrameMs(hz120);
    expect((await probeFor(band, undefined, undefined, tablet)).out[0]).toEqual({ preset: 'medium', ms: 12.5 * MEDIUM_PRICE, gpu: true, k: 1 });
  });

  test('R15k: the frame is the median of the preset\'s first ten measured frames: one hitch among them (at 120 Hz) moves nothing, and a preset at 60 Hz after one at 120 Hz takes its own', async () => {
    // High at 120 Hz with a 100 ms hitch in its first ten measured frames: still the 120 Hz rule (10 a draw: one draw,
    // priced 12.2, no fit; the ten's mean, 17.5, would be the 60 Hz rule's 2, and a busy 4 a draw would fit). Medium then
    // at 60 Hz: the 60 Hz rule (10 a draw: two).
    const rig = rigProbe({ gpuMs: (draws, preset) => (draws === 1 ? 10 : preset === 0 ? 4 : 5) });
    rig.setFrameMs(1000 / 120, 1000 / 60);
    rig.setHitch(25, 100); // the frame after High's 25th draw, its 5th measured, takes 100 ms (a mean of the ten would be 60 Hz)
    const { out } = await probeFor(rig);
    expect(out).toEqual([{ preset: 'high', ms: 10 * HIGH_PRICE, gpu: true, k: 1 }, { preset: 'medium', ms: 5 * MEDIUM_PRICE, gpu: true, k: 2 }]);
  });

  /** FNV-1a, 32 bits, of `s`: a fingerprint of a whole run's record. */
  const fnv = (s: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  };

  test('busyprobe: without a timer nothing changes: a walk of all three presets is byte for byte today\'s, its answer, its time, its log, its draws and its sizes', async () => {
    const rig = rigProbe();
    rig.setFrameMs(34, 34, 16); // High and Medium measure slow and do not fit; Low fits
    const { out, ms } = await probeFor(rig);
    expect(JSON.stringify(out)).toBe('[{"preset":"high","ms":34,"gpu":false},{"preset":"medium","ms":34,"gpu":false},{"preset":"low","ms":16,"gpu":false}]');
    expect(ms).toBe(6900);
    expect(drawsBy(rig)).toEqual([each(81, 1), each(81, 1), each(81, 1)]); // the first frame, 20 warm-up and 60 measured
    // The whole record as today's test wrote it (the lane's base): every log entry, every scene and output draw, every
    // size, in order.
    const record = JSON.stringify({ log: rig.log, spans: rig.spans, sizes: rig.sizes });
    expect([record.length, fnv(record)]).toEqual([5007, '1f3c0615']);
  });
});

test('autostamp: the look the test draws is stamped by a positive integer', () => {
  expect(Number.isInteger(PROBE_LOOK)).toBe(true);
  expect(PROBE_LOOK).toBeGreaterThanOrEqual(1);
  // 2: R6-9's card layer and blended sheet joined the scene (r69card). 3: B9, the herd of PROBE_HUSKS Husks. 4: lane
  // huskrig, the herd posed from its joint texture (the fetch the game pays). 5: lane busyprobe, the busy frame (the
  // chip timed at work, k draws a query), so every record re-tests once. Bump with a materially costlier test scene, or a
  // change to how it is timed, and say why in the commit.
  expect(PROBE_LOOK).toBe(5);
});

test('busyprobe (R1): busyDraws fills BUSY_TARGET_MS (24) with a chip\'s draws, at most BUSY_MAX (4), under the fit line (GPU_FIT_MS) a draw; from BUSY_BAND_MAX on (R15k), or unread, one', () => {
  expect([BUSY_TARGET_MS, BUSY_MAX, GPU_FIT_MS]).toEqual([24, 4, 12]);
  expect(BUSY_TARGET_MS).toBe(2 * GPU_FIT_MS);
  // Fix round 1, I2: a preset ends at the times that hold 60 draws, never fewer than MIN_EARLY (10).
  expect([1, 2, 3, 4].map(measureTimes)).toEqual([60, 30, 20, 15]);
  for (let k = 1; k <= BUSY_MAX; k++) expect(measureTimes(k) * k).toBeGreaterThanOrEqual(60);
  expect([4, 5, 6, 6.01, 7, 8, 8.01, 9.5, 10.2, 10.42, 11.99, 3, 0.5, 0].map((ms) => busyDraws(ms))).toEqual([4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 2, 4, 4, 4]);
  // A chip whose one draw misses BUSY_BAND_MAX (R15k: the fit line until then), or is unread: never more than today's one.
  expect([13.7, 13.71, 14, 30, 1000, Infinity, NaN, -1].map((ms) => busyDraws(ms))).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  // Under the line, at least two, and never more chip time in a busy frame than the target, by the time a draw read when
  // k was chosen; in the band (R15k), two.
  for (let ms = 0.05; ms < 40; ms += 0.05) {
    const k = busyDraws(ms);
    expect(Number.isInteger(k) && k >= 1 && k <= BUSY_MAX, `${ms}`).toBe(true);
    expect(k >= 2, `${ms}`).toBe(ms < BUSY_BAND_MAX);
    if (k > 1 && ms < GPU_FIT_MS) expect(k * ms, `${ms}`).toBeLessThanOrEqual(BUSY_TARGET_MS * (1 + 1e-9)); // float noise only
    if (ms >= GPU_FIT_MS && ms < BUSY_BAND_MAX) expect(k, `${ms}`).toBe(2);
  }
});

test('R15k: a one-draw time from the fit line to BUSY_BAND_MAX (13.7 ms at 60 Hz) is a chip caught in its slow clock: two draws a frame, whatever floor(24 / it) gives; from BUSY_BAND_MAX on, one; under the line, the busy rule', () => {
  expect(BUSY_BAND_MAX).toBe(13.7);
  expect([12, 12.12, 12.5, 12.68, 13, 13.69].map((ms) => busyDraws(ms))).toEqual([2, 2, 2, 2, 2, 2]); // floor(24 / them) is 1
  expect([13.7, 13.9, 14.23].map((ms) => busyDraws(ms))).toEqual([1, 1, 1]);
  expect(busyDraws(11)).toBe(2); // floor(24 / 11)
  expect(busyDraws(11.99)).toBe(2);
});

test('R15k: the busy budget (24 ms) and BUSY_BAND_MAX are 60 Hz values, scaled by min(1, the frame / (1000 / 60)): at 120 Hz the budget is 12 and the band empty; at 60 Hz or slower, nothing changes', () => {
  const hz120 = 1000 / 120;
  expect(busyDraws(9, hz120)).toBe(1); // floor(12 / 9): one draw, as main times it
  expect(busyDraws(4, hz120)).toBe(3); // floor(12 / 4)
  expect(busyDraws(3, hz120)).toBe(4);
  expect([12, 12.5, 13, 13.69].map((ms) => busyDraws(ms, hz120))).toEqual([1, 1, 1, 1]); // the band is empty
  // 60 Hz, and any slower frame (the scale stops at 1): the 60 Hz rule.
  for (let ms = 0.05; ms < 40; ms += 0.05) {
    for (const frame of [1000 / 60, 17, 20, 1000 / 30, Infinity]) expect(busyDraws(ms, frame), `${ms} ${frame}`).toBe(busyDraws(ms));
  }
  // Any faster frame: never more draws than at 60 Hz, never none, and never more chip time in a busy frame than the
  // scaled budget (in the scaled band, two).
  for (const frame of [1000 / 75, 1000 / 90, hz120, 1000 / 144, 1000 / 240, 1]) {
    const scale = frame / (1000 / 60);
    for (let ms = 0.05; ms < 40; ms += 0.05) {
      const k = busyDraws(ms, frame);
      expect(Number.isInteger(k) && k >= 1 && k <= busyDraws(ms), `${ms} ${frame}`).toBe(true);
      if (k > 1 && ms < GPU_FIT_MS) expect(k * ms, `${ms} ${frame}`).toBeLessThanOrEqual(BUSY_TARGET_MS * scale + 1e-9);
      if (ms >= GPU_FIT_MS) expect(k, `${ms} ${frame}`).toBe(ms < BUSY_BAND_MAX * scale ? 2 : 1);
    }
  }
  expect(busyDraws(11, 1000 / 144)).toBe(1); // a budget of 10 under one draw's 11: one, not none
  // A frame not read (none, or no time between frames): one draw.
  expect([NaN, 0, -16].map((frame) => busyDraws(5, frame))).toEqual([1, 1, 1]);
});

test('R15k (fix round 1): k is the exact arithmetic\'s through the float noise in a frames\' median, whole quotients included, and never more', () => {
  // Frame stamps summed in floats can give a median a hair short: 8.333333333328 for 120 Hz (scale 0.4999999999997),
  // and 12 / 4 is still 3; 24 / 8 at a 60 Hz median a hair short is still 3, and 24 / 6 still 4.
  expect(busyDraws(4, 8.333333333328)).toBe(3);
  expect(busyDraws(8, 16.66666666666)).toBe(3);
  expect(busyDraws(6, 1000 / 60 - 1e-11)).toBe(4);
  expect(busyDraws(8)).toBe(3);
  // A frame really shorter (8.3 or 16.6 ms, a real measurement, not noise) is not lifted: the slack is a part in 10^9.
  expect(busyDraws(4, 8.3)).toBe(2);
  expect(busyDraws(8, 16.6)).toBe(2);
  // Over draw times under the line and frames at every rate: never fewer draws than floor(budget / draw) (held to 1 to
  // BUSY_MAX), and never more chip time in a busy frame than the scaled budget beyond a part in 10^9.
  for (const frame of [1000 / 60, 16.66666666666, 16.6, 1000 / 75, 1000 / 90, 1000 / 120, 8.333333333328, 1000 / 144, 1]) {
    const budget = BUSY_TARGET_MS * busyScale(frame);
    for (let i = 1; i < 1200; i++) {
      const ms = i / 100; // 0.01 to 11.99, each the nearest float to its hundredths
      const k = busyDraws(ms, frame);
      expect(k, `${ms} ${frame}`).toBeGreaterThanOrEqual(Math.max(1, Math.min(BUSY_MAX, Math.floor(budget / ms))));
      if (k > 1) expect(k * ms, `${ms} ${frame}`).toBeLessThanOrEqual(budget * (1 + 1e-9));
    }
  }
});
