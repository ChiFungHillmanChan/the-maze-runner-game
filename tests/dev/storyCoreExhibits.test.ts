import * as THREE from 'three';
import { expect, test } from 'vitest';
import { WALL_FACE } from '../../src/core/grid';
import type { Exhibit, LookRegion } from '../../src/dev/exhibit';
import { LOOK_DEVICE, LOOK_TIMES } from '../../src/dev/look';
import { MASK_LAYER, maskMeshes, maskObject, onMaskLayer } from '../../src/dev/lookMask';
import figures from '../../src/dev/mazeExhibits/figures';
import storycore from '../../src/dev/mazeExhibits/storycore';
import storydoor3 from '../../src/dev/mazeExhibits/storydoor3';
import storydoor5 from '../../src/dev/mazeExhibits/storydoor5';
import storyhand from '../../src/dev/mazeExhibits/storyhand';
import storyloose5 from '../../src/dev/mazeExhibits/storyloose5';
import { MAZE_TIMES, mazeViewTime } from '../../src/dev/mazeViews';
import { boxCorners, rectOf } from '../../src/dev/regions';
import { HAND, buildStoryCores, storyOverrides, type StoryCore } from '../../src/dev/storyCoreExhibit';
import { presetValues } from '../../src/render/gfx/settings';
import { VIEW_FOV, disposeObjects, viewFar } from '../../src/render/scene';
import { skyAt } from '../../src/render/sky';
import { StoryPropsView } from '../../src/render/storyProps';

// The story's core on the maze look page (stage 5 Task 8, fix round 1; H13): its three looks as storyProps.ts draws them
// (StoryPropsView, imported, never edited), loose 10 m and 20 m down the corridor from the figures' eye, socketed in its
// socket 3 m and 5 m away, and carried at the door's in-hand distance; read on the crystal's own silhouette (a mask render
// of the crystal alone, lookMask.ts) for C4's disc rule.

const values = presetValues('high', LOOK_DEVICE);
const STORY = [storycore, storydoor3, storydoor5, storyhand, storyloose5];
const W = 1512, H = 945;

/** StoryPropsView's own materials and geometry, which it keeps private. */
interface ViewInside { coreMaterial: THREE.MeshStandardMaterial; glowMaterials: Map<unknown, THREE.MeshBasicMaterial>; glowPlanes: THREE.BufferGeometry }
const inside = (v: StoryPropsView): ViewInside => v as unknown as ViewInside;
const viewOf = (root: THREE.Object3D): StoryPropsView => root.userData.storyProps as StoryPropsView;

const meshesNamed = (root: THREE.Object3D, name: string): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name === name) out.push(o as THREE.Mesh); });
  return out;
};

/** Whether `r` lands wholly in a W × H frame from `e`'s eye with the far plane at `far`. */
function wholly(e: Exhibit, r: LookRegion, far: number): boolean {
  const camera = new THREE.PerspectiveCamera(e.fov ?? VIEW_FOV, W / H, 0.1, far);
  camera.position.set(...e.eye);
  camera.lookAt(...e.target);
  camera.updateMatrixWorld();
  const corners = boxCorners(r.min, r.max).map((p) => {
    const v = new THREE.Vector3(...p).project(camera);
    return [v.x, v.y, v.z] as [number, number, number];
  });
  return rectOf(corners, W, H) !== null && corners.every(([x, y, z]) => Math.abs(x) <= 1 && Math.abs(y) <= 1 && z <= 1 && z >= -1);
}

/** The world centre of the crystal masked by `r`. */
function crystalAt(root: THREE.Object3D, r: LookRegion): THREE.Vector3 {
  root.updateMatrixWorld(true);
  return maskObject(root, r.mask!)!.getWorldPosition(new THREE.Vector3());
}

test('the story exhibits\' regions lie wholly in the frame at every light\'s far plane; each core has a mask region', () => {
  const fars = MAZE_TIMES.map((t) => viewFar(skyAt(LOOK_TIMES[mazeViewTime(`x-${t}`).time]).fogFar));
  expect(storycore.regions!.map((r) => r.name)).toEqual(['core10', 'core20', 'wall10', 'wall20']);
  for (const e of [storydoor3, storydoor5, storyhand, storyloose5]) expect(e.regions!.map((r) => r.name), e.name).toEqual(['core']);
  for (const e of STORY) {
    expect(e.eye, e.name).toEqual(figures.eye);
    for (const r of e.regions!) for (const far of fars) expect(wholly(e, r, far), `${e.name} ${r.name} at far ${far}`).toBe(true);
  }
});

test('each look stands where the review asks: loose 10 m and 20 m, socketed 3 m and 5 m, carried at the door\'s in-hand distance', () => {
  const at = (e: Exhibit, name: string): number => {
    const root = e.build({ values }), r = e.regions!.find((x) => x.name === name)!;
    const d = crystalAt(root, r).distanceTo(new THREE.Vector3(...e.eye));
    disposeObjects(root);
    return d;
  };
  expect(at(storycore, 'core10')).toBeCloseTo(10, 6);
  expect(at(storycore, 'core20')).toBeCloseTo(20, 6);
  expect(at(storydoor3, 'core')).toBeCloseTo(3, 6);
  expect(at(storydoor5, 'core')).toBeCloseTo(5, 6);
  // By day, near: the loose core 5 m out (the story session's day view).
  expect(at(storyloose5, 'core')).toBeCloseTo(5, 6);
  // In the hand (act34.ts's door scene: the core `player(0.5)`, 0.5 m ahead, at the carried look's height, 1.0 m; the
  // eye 1.7 m up): sqrt(0.5² + 0.7²).
  expect(HAND.fwd).toBe(0.5);
  expect(at(storyhand, 'core')).toBeCloseTo(Math.hypot(0.5, figures.eye[1] - 1.0), 6);
  // The door and the hand look at the core; the loose ones are seen from the figures' view.
  expect(storycore.target).toEqual(figures.target);
  for (const e of [storydoor3, storydoor5, storyhand, storyloose5]) {
    const root = e.build({ values }), c = crystalAt(root, e.regions![0]);
    expect(new THREE.Vector3(...e.target).distanceTo(c), e.name).toBeLessThan(1e-9);
    disposeObjects(root);
  }
  // Each wall region is on the corridor's face nearer its core, level with it.
  for (const k of ['10', '20']) {
    const root = storycore.build({ values }), c = crystalAt(root, storycore.regions!.find((r) => r.name === `core${k}`)!);
    const w = storycore.regions!.find((r) => r.name === `wall${k}`)!, x = (w.min[0] + w.max[0]) / 2, z = (w.min[2] + w.max[2]) / 2;
    expect(Math.abs(x), k).toBeCloseTo(WALL_FACE, 9);
    expect(Math.sign(x), k).toBe(Math.sign(c.x - 0) || 1);
    expect(z, k).toBeCloseTo(c.z, 9);
    disposeObjects(root);
  }
});

test('the exhibits draw storyProps\' own core and glow card: StoryPropsView\'s material, glow material and planes, not copies', () => {
  const states = {
    storycore: ['loose', 'loose'], storydoor3: ['socketed'], storydoor5: ['socketed'], storyhand: ['carried'], storyloose5: ['loose'],
  } as const;
  const opacity = { loose: 0.5, carried: 0.7, socketed: 0.8 } as const;
  for (const e of STORY) {
    const root = e.build({ values }), view = viewOf(root);
    expect(view, e.name).toBeInstanceOf(StoryPropsView);
    const v = inside(view), bodies = meshesNamed(root, 'story-core'), glows = meshesNamed(root, 'storyGlow');
    expect(bodies, e.name).toHaveLength(states[e.name as keyof typeof states].length);
    expect(glows, e.name).toHaveLength(bodies.length);
    for (const b of bodies) expect(b.material, e.name).toBe(v.coreMaterial);
    expect(v.coreMaterial.emissiveIntensity).toBe(0.9);
    expect(v.coreMaterial.emissive.getHex()).toBe(0xbfff9a);
    for (const g of glows) {
      expect([...v.glowMaterials.values()], e.name).toContain(g.material);
      expect(g.geometry, e.name).toBe(v.glowPlanes);
      expect(g.visible, e.name).toBe(true);
      const m = g.material as THREE.MeshBasicMaterial;
      expect(m.blending).toBe(THREE.AdditiveBlending);
      expect(m.opacity, e.name).toBe(opacity[states[e.name as keyof typeof states][0]]);
    }
    // The door's core sits in the socket the story fills.
    expect(root.getObjectByName('storyProp-socket-s'), e.name).toEqual(e.name.startsWith('storydoor') ? expect.anything() : undefined);
    view.dispose();
    disposeObjects(root);
  }
});

test('the mask covers the crystal parts and nothing else: each region\'s mask is its own core\'s body alone, three crystals', () => {
  for (const e of STORY) {
    const root = e.build({ values }), v = inside(viewOf(root));
    root.updateMatrixWorld(true);
    const masked = e.regions!.filter((r) => r.mask);
    expect(masked.length, e.name).toBe(meshesNamed(root, 'story-core').length);
    const seen = new Set<THREE.Object3D>();
    for (const r of masked) {
      const meshes = maskMeshes(maskObject(root, r.mask!)!);
      expect(meshes, `${e.name} ${r.name}`).toHaveLength(1);
      const [m] = meshes;
      expect(m.name).toBe('story-core');
      expect(m.material).toBe(v.coreMaterial);
      // coreParts: three octahedra (detail 0, non-indexed: 8 faces × 3 vertices each), merged
      expect(m.geometry.getAttribute('position').count).toBe(3 * 24);
      expect(seen.has(m), `${e.name} ${r.name} has its own core`).toBe(false);
      seen.add(m);
      // On the mask's layer only these are drawn: not the glow card, the socket, the corridor or the other core.
      const undo = onMaskLayer(meshes), cam = new THREE.Camera();
      cam.layers.set(MASK_LAYER);
      const drawn: THREE.Object3D[] = [];
      root.traverse((o) => { if (((o as THREE.Mesh).isMesh || (o as THREE.InstancedMesh).isInstancedMesh) && o.layers.test(cam.layers)) drawn.push(o); });
      expect(drawn, `${e.name} ${r.name}`).toEqual(meshes);
      undo();
      expect(m.layers.isEnabled(MASK_LAYER)).toBe(false);
      expect(m.layers.isEnabled(0)).toBe(true);
    }
    viewOf(root).dispose();
    disposeObjects(root);
  }
});

test('crystaltone scales the crystal\'s vertex colour after the mix, crystalrough sets its roughness: on the exhibit\'s own view only', () => {
  const cores: StoryCore[] = [{ key: 'a', state: 'carried', x: 0, z: -1 }];
  const colours = (root: THREE.Object3D): number[] => [...(meshesNamed(root, 'story-core')[0].geometry.getAttribute('color').array as Float32Array)];
  const plain = buildStoryCores(cores, storyOverrides('')), base = colours(plain);
  expect(inside(viewOf(plain)).coreMaterial.roughness).toBe(0.35); // storyProps' own
  // tone alone: every channel of every vertex × s; roughness as asked
  const toned = buildStoryCores(cores, storyOverrides('?crystaltone=0.3&crystalrough=0.7'));
  colours(toned).forEach((c, i) => expect(c).toBeCloseTo(base[i] * 0.3, 6));
  expect(inside(viewOf(toned)).coreMaterial.roughness).toBe(0.7);
  // after the mix: the mixed colour (the core's own green) × s
  const both = buildStoryCores(cores, storyOverrides('?crystalmix=1&crystaltone=0.5')), e = inside(viewOf(both)).coreMaterial.emissive;
  const col = meshesNamed(both, 'story-core')[0].geometry.getAttribute('color');
  for (let i = 0; i < col.count; i++) {
    expect(col.getX(i)).toBeCloseTo(e.r * 0.5, 6);
    expect(col.getY(i)).toBeCloseTo(e.g * 0.5, 6);
    expect(col.getZ(i)).toBeCloseTo(e.b * 0.5, 6);
  }
  // A view of its own (the game's) is untouched.
  const game = new StoryPropsView(new THREE.Scene());
  game.apply([{ id: 'core', state: 'carried', x: 0, z: 0, yaw: 0 }]);
  expect(inside(game).coreMaterial.roughness).toBe(0.35);
  const gameCol = (game as unknown as { geometries: Map<unknown, THREE.BufferGeometry> }).geometries.values().next().value!.getAttribute('color');
  for (let i = 0; i < gameCol.count; i++) expect(gameCol.getX(i)).toBeCloseTo(base[3 * i], 6);
  game.dispose();
  for (const r of [plain, toned, both]) {
    viewOf(r).dispose();
    disposeObjects(r);
  }
});

test('the levers are read from the page\'s query and applied to the exhibit\'s own view only (H13: measured here, patched by the story)', () => {
  expect(storyOverrides('')).toEqual({
    glow: true, glowOpacity: null, glowColor: null, crystalMix: 0, crystalTone: 1, crystalRough: null, emissive: null,
  });
  expect(storyOverrides('?look=maze&storyglow=0&glowop=0.3&glowcol=a0ff60&crystalmix=0.5&crystaltone=0.3&crystalrough=0.7&emissive=1.1'))
    .toEqual({ glow: false, glowOpacity: 0.3, glowColor: 0xa0ff60, crystalMix: 0.5, crystalTone: 0.3, crystalRough: 0.7, emissive: 1.1 });
  const cores: StoryCore[] = [{ key: 'a', state: 'loose', x: 0, z: -5 }];
  const root = buildStoryCores(cores, storyOverrides('?storyglow=0&glowop=0.3&glowcol=a0ff60&crystalmix=1&emissive=1.1'));
  const v = inside(viewOf(root)), [body] = meshesNamed(root, 'story-core'), [glow] = meshesNamed(root, 'storyGlow');
  expect(glow.visible).toBe(false);
  expect((glow.material as THREE.MeshBasicMaterial).opacity).toBe(0.3);
  expect((glow.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xa0ff60);
  expect(v.coreMaterial.emissiveIntensity).toBe(1.1);
  // crystalmix 1: every vertex the core's own green (its emissive colour, linear)
  const col = body.geometry.getAttribute('color'), e = v.coreMaterial.emissive;
  for (let i = 0; i < col.count; i++) {
    expect(col.getX(i)).toBeCloseTo(e.r, 6);
    expect(col.getY(i)).toBeCloseTo(e.g, 6);
    expect(col.getZ(i)).toBeCloseTo(e.b, 6);
  }
  // A view of its own (the game's) is untouched.
  const game = new StoryPropsView(new THREE.Scene());
  game.apply([{ id: 'core', state: 'loose', x: 0, z: 0, yaw: 0 }]);
  expect(inside(game).coreMaterial.emissiveIntensity).toBe(0.9);
  const gameCol = (game as unknown as { geometries: Map<unknown, THREE.BufferGeometry> }).geometries.values().next().value!.getAttribute('color');
  expect(gameCol.getX(0)).not.toBeCloseTo(e.r, 3);
  game.dispose();
  viewOf(root).dispose();
  disposeObjects(root);
});
