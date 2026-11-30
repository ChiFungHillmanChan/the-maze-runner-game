import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { SIDE_UNIT, WALL_FACE, cellCenter } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { SUN_CORE_GAIN, createBeyond, slopeHeight } from '../../src/render/beyond';
import { SLOPE_SET } from '../../src/render/cutscene/slopeLook';
import { PROJECT_UV_KEY } from '../../src/render/gfx/projectUv';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { DISPLAY_GAIN, DISPLAY_HOLD_KEY, holdDisplay, holdDisplaySets, isHeld } from '../../src/render/gfx/unlit';
import { createShaft } from '../../src/render/shaft';
import { STAND } from '../../src/story/exitStand';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';

const W = createWorld(7);

/** How far `p` lies from the exit cell's centre, out through the exit's side. */
const outward = (p: THREE.Vector3): number => {
  const c = cellCenter(W.exit.cell);
  const [nx, nz] = SIDE_UNIT[W.exit.side];
  return (p.x - c.x) * nx + (p.z - c.z) * nz;
};

function vertices(o: THREE.Object3D): THREE.Vector3[] {
  o.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

describe('the world beyond the exit', () => {
  test('it is hidden until the ending', () => {
    const b = createBeyond(W.exit);
    expect(b.group.visible).toBe(false);
  });

  test('the slope lies outside the maze, beyond the exit side', () => {
    const { group } = createBeyond(W.exit);
    group.updateMatrixWorld(true);
    // The sky is left out: a whole dome round the door, a backdrop that never writes depth (the test below).
    const verts = [group.getObjectByName('slope')!, group.getObjectByName('dawnSun')!].flatMap(vertices);
    expect(verts.length).toBeGreaterThan(0);
    // Nothing of it stands inside the outer wall: the outer face is the grid's edge plus the wall's thickness.
    for (const v of verts) expect(outward(v)).toBeGreaterThanOrEqual(CONFIG.CELL / 2 - 1e-6);
    const reach = Math.max(...verts.map(outward));
    expect(reach).toBeGreaterThan(WALL_FACE + 40); // it runs a good way out
  });

  test('the dawn sky surrounds the door: from the ending\'s eyes every way above the horizon meets it, past the wall\'s line too', () => {
    // ending-out's eye stands 5 m out beside the door, looking along the outer wall: a ray just past the wall's far end
    // crosses behind the wall's line, and with a half dome the scene's own blue sky showed there (W-C1's sliver).
    const { group } = createBeyond(W.exit);
    group.visible = true;
    group.updateMatrixWorld(true);
    const sky = group.getObjectByName('dawnSky') as THREE.Mesh;
    const ray = new THREE.Raycaster();
    const eyes = [[5, 1.6, 5], [-5, 1.6, 5], [0, 1.6, 15], [0, 1.6, -1]]; // along, out from the door; -1 is in the doorway
    for (const [x, y, z] of eyes) {
      const eye = new THREE.Vector3(x, y, CONFIG.CELL / 2 + z).applyMatrix4(group.matrixWorld);
      for (let k = 0; k < 16; k++) {
        for (const up of [0.03, 0.5]) {
          const a = (k / 16) * Math.PI * 2;
          const dir = new THREE.Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up)).transformDirection(group.matrixWorld);
          ray.set(eye, dir);
          expect(ray.intersectObject(sky).length, `eye ${x},${z} yaw ${k}/16 up ${up}`).toBeGreaterThan(0);
        }
      }
    }
  });

  test('it holds grass and open sky, in few draws, and the slope falls away from the door', () => {
    const { group } = createBeyond(W.exit);
    group.visible = true;
    const meshes: THREE.Mesh[] = [];
    group.traverse((m) => { if (m instanceof THREE.Mesh) meshes.push(m); });
    expect(meshes.length).toBeGreaterThanOrEqual(2);
    expect(meshes.length).toBeLessThanOrEqual(4);
    const slope = group.getObjectByName('slope') as THREE.Mesh;
    const sky = group.getObjectByName('dawnSky') as THREE.Mesh;
    expect(slope).toBeDefined();
    expect(sky).toBeDefined();
    group.updateMatrixWorld(true); // the slope's own world matrix is only as good as its parent's
    const s = vertices(slope);
    const near = s.filter((v) => outward(v) < CONFIG.CELL / 2 + 1);
    const far = s.filter((v) => outward(v) > CONFIG.CELL / 2 + 60);
    expect(Math.max(...near.map((v) => Math.abs(v.y)))).toBeLessThan(0.3); // flush with the floor at the door
    expect(Math.max(...far.map((v) => v.y))).toBeLessThan(-2);
    // The sky is not fogged and does not write depth: it is only a backdrop.
    const mat = sky.material as THREE.MeshBasicMaterial;
    expect(mat.fog).toBe(false);
    expect(mat.depthWrite).toBe(false);
  });

  test('the slope faces up, so it is drawn to an eye above it, as every eye in the ending is (Task 18)', () => {
    const slope = createBeyond(W.exit).group.getObjectByName('slope') as THREE.Mesh;
    expect((slope.material as THREE.Material).side).toBe(THREE.FrontSide);
    const pos = slope.geometry.getAttribute('position'), index = slope.geometry.getIndex()!;
    const v = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, index.getX(k));
    for (let t = 0; t < index.count; t += 3) {
      // A front face winds counter-clockwise seen from its front: its normal by the right hand points up.
      const a = v(t), n = new THREE.Vector3().crossVectors(v(t + 1).sub(a), v(t + 2).sub(a));
      expect(n.y, `face ${t / 3}`).toBeGreaterThan(0);
    }
    const normals = slope.geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0);
  });

  test('dispose frees what it built', () => {
    const b = createBeyond(W.exit);
    let disposed = 0;
    b.group.traverse((m) => {
      if (m instanceof THREE.Mesh) m.geometry.addEventListener('dispose', () => disposed++);
    });
    b.dispose();
    expect(disposed).toBeGreaterThanOrEqual(2);
  });

  test('look C: the slope wears the meadow, compiled with the beyond at build; the sky and the sun stay as they are', () => {
    const b = createBeyond(W.exit);
    const slope = b.group.getObjectByName('slope') as THREE.Mesh, m = slope.material as THREE.MeshStandardMaterial;
    expect(m.map).toBe(sessionSurfaces().set(SLOPE_SET).map);
    expect(m.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
    expect(slope.receiveShadow).toBe(true);
    let meshes = 0;
    b.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; }); // every mesh, hidden or not: compile links each, MainWarm draws each (desktop-3a final read, F1)
    expect(meshes).toBe(3); // no new draw
    const scene = new THREE.Scene();
    scene.add(b.group);
    expect(holdDisplaySets(scene)).toBe(2); // the sky and the sun, as before (the slope is lit, never held)
    b.dispose();
  });
});

// Task 3b (R9-4): on the scene target (Medium and up) the sun's light is added in linear light and tone-mapped with the
// sky behind it, so it read as a soft glow with no core. A fixed gain, carried by DisplayHold's DISPLAY_GAIN define,
// brings the white core back there; the canvas (Low) never sees it.
describe('the ending\'s sun keeps a bright core on the scene target (Task 3b)', () => {
  const sunOf = (root: THREE.Object3D): THREE.MeshBasicMaterial =>
    (root.getObjectByName('dawnSun') as THREE.Mesh).material as THREE.MeshBasicMaterial;

  /** Every material under `root`, once each. */
  function materials(root: THREE.Object3D): Set<THREE.Material> {
    const out = new Set<THREE.Material>();
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m) for (const x of [m].flat()) out.add(x);
    });
    return out;
  }

  test('the sun carries DISPLAY_GAIN = SUN_CORE_GAIN as a float literal, from its build; no other held material does', () => {
    expect(SUN_CORE_GAIN).toBeGreaterThan(1); // it brightens the sun
    const beyond = createBeyond(W.exit), shaft = createShaft();
    const sun = sunOf(beyond.group);
    expect(sun.defines).toEqual({ [DISPLAY_GAIN]: SUN_CORE_GAIN.toFixed(3) });
    expect(sun.defines?.[DISPLAY_GAIN]).toMatch(/^\d+\.\d{3}$/); // GLSL reads it as a float
    const scene = new THREE.Scene();
    scene.add(beyond.group, shaft.group);
    holdDisplaySets(scene);
    const held = [...materials(scene)].filter(isHeld);
    expect(held).toContain(sun);
    for (const m of materials(scene)) if (m !== sun) expect(m.defines?.[DISPLAY_GAIN], m.name || m.type).toBeUndefined();
    beyond.dispose();
    shaft.dispose();
  });

  test('the sun stays held, its define as built: held again or not, it is never changed (that would recompile in play)', () => {
    const beyond = createBeyond(W.exit);
    const sun = sunOf(beyond.group), defines = sun.defines;
    const scene = new THREE.Scene();
    scene.add(beyond.group);
    expect(holdDisplaySets(scene)).toBe(2); // the sky and the sun
    expect(isHeld(sun)).toBe(true);
    expect(sun.onBeforeCompile).toBe(holdDisplay);
    expect(sun.customProgramCacheKey()).toBe(DISPLAY_HOLD_KEY);
    expect(holdDisplaySets(scene)).toBe(0);
    expect(sun.defines).toBe(defines);
    expect(sun.defines).toEqual({ [DISPLAY_GAIN]: SUN_CORE_GAIN.toFixed(3) });
    beyond.dispose();
  });

  test('the sun\'s program key is its own: three\'s key differs from that of the same held material without the define', () => {
    const scene = new THREE.Scene();
    const gained = createBeyond(W.exit), plain = createBeyond(W.exit);
    const sun = sunOf(gained.group), twin = sunOf(plain.group);
    twin.defines = undefined;
    scene.add(gained.group, plain.group);
    holdDisplaySets(scene);
    expect(isHeld(twin)).toBe(true);
    // three's own getProgramCacheKey. getParameters hands it the material's defines and customProgramCacheKey() as
    // they are, beside the parameters the two materials share (same type, map, blending and the rest).
    const programs = new WebGLPrograms(
      { outputColorSpace: THREE.SRGBColorSpace } as unknown as THREE.WebGLRenderer, {} as never, {} as never,
      { logarithmicDepthBuffer: false } as never, {} as never, {} as never,
    );
    const key = (m: THREE.Material): string => programs.getProgramCacheKey({
      shaderID: 'basic', isRawShaderMaterial: false, defines: m.defines, customProgramCacheKey: m.customProgramCacheKey(),
    } as unknown as THREE.WebGLProgramParameters);
    expect(key(sun)).not.toBe(key(twin));
    expect(key(sun)).toContain(`${DISPLAY_GAIN},${SUN_CORE_GAIN.toFixed(3)}`);
    for (const k of [key(sun), key(twin)]) expect(k.endsWith(`,${DISPLAY_HOLD_KEY}`)).toBe(true);
    gained.dispose();
    plain.dispose();
  });
});

// Stage 6, Task 6: the stand's Husks and walkers stand beyond the door, so the first STAND.landing m are flat.
describe('the landing beyond the door', () => {
  test('slopeHeight is flat over the landing and falls past it', () => {
    for (const z of [0, 8, 16]) for (const x of [-60, -7, 0, 3.3, 40]) expect(slopeHeight(z, x)).toBe(0);
    expect(slopeHeight(40, 0)).toBeLessThan(0);
    expect(STAND.landing).toBe(16);
  });

  test('every slope vertex on the landing lies at the floor', () => {
    const slope = createBeyond(W.exit).group.getObjectByName('slope') as THREE.Mesh;
    const pos = slope.geometry.getAttribute('position');
    let on = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) > STAND.landing + CONFIG.CELL / 2) continue;
      on++;
      expect(pos.getY(i)).toBe(0);
    }
    expect(on).toBeGreaterThan(0);
  });
});
