import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, N, SIDE_UNIT, WALL_FACE, cellCenter, cellIdx } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { HAZE_FROM, HAZE_FULL, SUN_CORE_GAIN, createBeyond, slopeHaze, slopeHeight } from '../../src/render/beyond';
import { SLOPE_SET, slopeKey } from '../../src/render/cutscene/slopeLook';
import { FOG_FIRST_TONEMAPPING, STOCK_TONEMAPPING } from '../../src/render/gfx/fogFirst';
import { PROJECT_UV_KEY } from '../../src/render/gfx/projectUv';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { DISPLAY_GAIN, DISPLAY_HOLD_KEY, holdDisplay, holdDisplaySets, isHeld } from '../../src/render/gfx/unlit';
import { WIND } from '../../src/render/gfx/wind';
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
    // Nothing of it stands inside the outer wall: out through the exit's side, or (BG-4) past the maze's corner beside
    // the door, where the ground goes on beside the maze. Either way it is at or past the grid's edge.
    const gridEdge = (N / 2) * CONFIG.CELL;
    for (const v of verts) expect(Math.max(outward(v) - CONFIG.CELL / 2, Math.max(Math.abs(v.x), Math.abs(v.z)) - gridEdge)).toBeGreaterThanOrEqual(-1e-6);
    expect(verts.some((v) => outward(v) < CONFIG.CELL / 2 - 1)).toBe(true); // this world's door is in a corner cell: there is ground beside the maze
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
    expect(m.customProgramCacheKey()).toBe(slopeKey(HAZE)); // projected, with its haze: a program of its own, built with the beyond (BG-4)
    expect(m.customProgramCacheKey().startsWith(`${PROJECT_UV_KEY}:`)).toBe(true);
    expect(slope.receiveShadow).toBe(true);
    let meshes = 0;
    b.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; }); // every mesh, hidden or not: compile links each, MainWarm draws each (desktop-3a final read, F1)
    expect(meshes).toBe(4); // sky, slope, sun, and the landscape in one batch
    const scene = new THREE.Scene();
    scene.add(b.group);
    expect(holdDisplaySets(scene)).toBe(2); // the sky and the sun, as before (the slope is lit, never held)
    b.dispose();
  });

  test('the dawn landscape stays outside, leaves the landing clear, and shares the session wind', () => {
    const b = createBeyond(W.exit);
    const land = b.group.getObjectByName('dawnLandscape') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const g = land.geometry, p = g.getAttribute('position'), motion = g.getAttribute('aMotion');
    expect(land.material.uniforms.uTime).toBe(WIND.uTime);
    expect(g.groups).toHaveLength(0);
    expect(g.index!.count / 3).toBeLessThan(34000);
    expect(motion.count).toBe(p.count);
    let blades = 0, birds = 0, peaks = 0, nearest = Infinity, tallest = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i) + land.position.z - CONFIG.CELL / 2;
      nearest = Math.min(nearest, z);
      if (z <= STAND.landing && Math.abs(x) <= STAND.side) tallest = Math.max(tallest, y);
      if (motion.getY(i) > 0) birds++;
      else if (motion.getX(i) > 0 && z < STAND.landing) blades++;
      else if (y > 12 && z > 60) peaks++;
    }
    expect(nearest).toBeGreaterThan(0);
    expect(tallest).toBeLessThan(0.9);
    expect(blades).toBeGreaterThan(1000);
    expect(birds).toBeGreaterThan(0);
    expect(peaks).toBeGreaterThan(0);
    let disposed = 0;
    for (const resource of [g, land.material]) resource.addEventListener('dispose', () => disposed++);
    b.dispose();
    expect(disposed).toBe(2);
  });
});

// BG-4: the slope was 160 m by 80 m and ended in its own edge: seen from beside the maker's house, a flat top (the
// landing's side) and a line falling away from it (the slope's), with the far end's fogged grey under them against the
// gold sky. It is wider and longer now, and before any outer edge the dawn's own haze has taken all of it: the colour
// of the sky behind it, at and under the horizon. So no edge of it can be told from the sky, from any eye.
const HAZE = 0xf2d6b8;
/** A door in the middle of the north side: no corner of the maze within sight of it. */
const MID_DOOR = { cell: cellIdx(MID, 0), side: 'N', sector: 0 } as const;

describe("the slope ends in the dawn's haze (BG-4)", () => {
  const b = createBeyond(MID_DOOR);
  const slope = b.group.getObjectByName('slope') as THREE.Mesh, sky = b.group.getObjectByName('dawnSky') as THREE.Mesh;
  const pos = slope.geometry.getAttribute('position'), haze = slope.geometry.getAttribute('aHaze');
  /** A vertex's place in the slope's own frame: x along the wall, z out from the maze's edge. */
  const at = (i: number) => ({ x: pos.getX(i), z: pos.getZ(i) - CONFIG.CELL / 2 });

  test('wider and longer than it was: the old edges, 80 m off, are inside it', () => {
    const xs = Array.from({ length: pos.count }, (_, i) => at(i).x), zs = Array.from({ length: pos.count }, (_, i) => at(i).z);
    expect(Math.min(...xs)).toBeLessThanOrEqual(-HAZE_FULL - 5);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(HAZE_FULL + 5);
    expect(Math.max(...zs)).toBeGreaterThanOrEqual(HAZE_FULL + 5);
    expect(Math.min(...zs)).toBeCloseTo(0, 6); // still from the maze's edge
    // The same lattice as before under the old ground (5 m by 3 1/3 m): the landing, the rolls and the house's ground are where they were.
    for (const [x, z] of [[-80, 0], [0, 80], [35, 50], [80, 80]]) {
      expect(xs.some((vx, i) => Math.abs(vx - x) < 1e-4 && Math.abs(zs[i] - z) < 1e-4), `${x}, ${z}`).toBe(true);
    }
    expect(slope.geometry.getIndex()!.count / 3).toBe(48 * 36 * 2); // 3,456 triangles, one draw as before
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(-1e-6); // no corner near: nothing of it lies back beside the maze
  });

  test('every vertex carries its haze: none near the door and the house, all of it at HAZE_FULL and on every outer edge', () => {
    expect(haze).toBeDefined();
    expect(haze.count).toBe(pos.count);
    expect([HAZE_FROM, HAZE_FULL]).toEqual([40, 110]);
    const xs = Array.from({ length: pos.count }, (_, i) => at(i).x), zs = Array.from({ length: pos.count }, (_, i) => at(i).z);
    const maxX = Math.max(...xs), maxZ = Math.max(...zs);
    let edge = 0, near = 0, part = 0;
    for (let i = 0; i < pos.count; i++) {
      const { x, z } = at(i), h = haze.getX(i), r = Math.hypot(x, z);
      expect(h).toBeCloseTo(slopeHaze(z, x), 6);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(1);
      if (Math.abs(Math.abs(x) - maxX) < 1e-4 || Math.abs(z - maxZ) < 1e-4) { edge++; expect(h, `edge ${x}, ${z}`).toBe(1); }
      if (r >= HAZE_FULL) expect(h, `${x}, ${z}`).toBe(1);
      if (r <= HAZE_FROM) { near++; expect(h, `${x}, ${z}`).toBeLessThan(1e-12); } // 0, but for a vertex a rounding past the line
      if (h > 0 && h < 1) part++;
    }
    expect(edge).toBeGreaterThan(100);
    expect(near).toBeGreaterThan(100);
    expect(part).toBeGreaterThan(300); // it comes in over 70 m, not at a line
    expect(slopeHaze(13, 12)).toBe(0); // the maker's house stands on grass as green as it was
    expect(slopeHaze(30, 0)).toBe(0); // and so do the people who walk out
    for (const r of [50, 65, 80, 95]) expect(slopeHaze(r, 0)).toBeGreaterThan(slopeHaze(r - 15, 0)); // rising all the way
  });

  test("past a corner of the maze near the door the ground goes on beside the maze, back into the haze: its edge on the wall's line is not seen", () => {
    // The door is cut near a corner of the maze (seed 7: in the corner cell itself). Past the corner there is no wall on
    // the door's line, and the ground ended there in a straight edge with the sky behind it, seen from beside the house.
    const edge = (N / 2) * CONFIG.CELL;
    for (const seed of [1, 7, 42, 2026]) {
      const w = createWorld(seed), near = createBeyond(w.exit);
      const g = (near.group.getObjectByName('slope') as THREE.Mesh).geometry, p = g.getAttribute('position'), hz = g.getAttribute('aHaze');
      const c = cellCenter(w.exit.cell), [nx, nz] = SIDE_UNIT[w.exit.side], along = c.x * nz - c.z * nx;
      const lo = -edge - along, hi = edge - along; // the maze's two corners on the door's side, along the wall from the door
      expect(Math.min(Math.abs(lo), Math.abs(hi)), `seed ${seed}`).toBeLessThan(HAZE_FULL); // one is in sight
      let back = 0, far = 0, corner = false;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i) - CONFIG.CELL / 2;
        if (Math.abs(x - (Math.abs(lo) < Math.abs(hi) ? lo : hi)) < 1e-4 && Math.abs(z) < 1e-4) corner = true;
        if (z >= -1e-6) continue;
        back++;
        expect(x <= lo + 1e-4 || x >= hi - 1e-4, `seed ${seed}: ${x}, ${z}`).toBe(true); // beside the maze, never in it
        expect(p.getY(i)).toBe(0); // level with the floor
        expect(hz.getX(i)).toBeCloseTo(slopeHaze(z, x), 6);
        if (Math.hypot(x, z) >= HAZE_FULL) far++;
      }
      expect(corner, `seed ${seed}`).toBe(true); // a vertex at the corner itself: the two grounds meet edge to edge, no seam
      expect(back, `seed ${seed}`).toBeGreaterThan(100);
      expect(far, `seed ${seed}`).toBeGreaterThan(20); // it runs back until the haze has all of it
      expect(g.getIndex()!.count / 3, `seed ${seed}`).toBeLessThan(6000);
      // Every edge of the whole ground is in the haze, or on a wall's line (the door's side between the corners, or the side wall past a corner).
      const idx = g.getIndex()!, seen = new Map<string, [number, number]>();
      for (let t = 0; t < idx.count; t += 3) for (let k = 0; k < 3; k++) {
        const a = idx.getX(t + k), b2 = idx.getX(t + ((k + 1) % 3)), key = a < b2 ? `${a},${b2}` : `${b2},${a}`;
        if (seen.has(key)) seen.delete(key); else seen.set(key, [a, b2]);
      }
      let open = 0;
      for (const [a, b2] of seen.values()) for (const i of [a, b2]) {
        const x = p.getX(i), z = p.getZ(i) - CONFIG.CELL / 2;
        const onDoorWall = Math.abs(z) < 1e-4 && x >= lo - 1e-4 && x <= hi + 1e-4;
        const onSideWall = z <= 1e-4 && (Math.abs(x - lo) < 1e-4 || Math.abs(x - hi) < 1e-4);
        if (onDoorWall || onSideWall) continue;
        open++;
        expect(hz.getX(i), `seed ${seed}: ${x}, ${z}`).toBe(1);
      }
      expect(open, `seed ${seed}`).toBeGreaterThan(200);
      near.dispose();
    }
  });

  test("the haze is the sky's own colour at and under the horizon, mixed in after the fog and before the tone mapping", () => {
    // The sky's colour wherever the far ground is seen against it: at the horizon and below.
    const sp = sky.geometry.getAttribute('position'), sc = sky.geometry.getAttribute('color');
    const want = new THREE.Color(HAZE);
    let low = 0;
    for (let i = 0; i < sp.count; i++) {
      if (sp.getY(i) > 1e-6) continue;
      low++;
      expect(Math.hypot(sc.getX(i) - want.r, sc.getY(i) - want.g, sc.getZ(i) - want.b)).toBeLessThan(1e-6);
    }
    expect(low).toBeGreaterThan(64);
    // The slope's program, patched as three patches it, with fog first in force (scene.ts installs it before any compile).
    const m = slope.material as THREE.MeshStandardMaterial, lib = THREE.ShaderLib.standard;
    const had = THREE.ShaderChunk.tonemapping_fragment;
    const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    THREE.ShaderChunk.tonemapping_fragment = FOG_FIRST_TONEMAPPING;
    try {
      m.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    } finally {
      THREE.ShaderChunk.tonemapping_fragment = had;
    }
    const f = shader.fragmentShader, v = shader.vertexShader;
    expect(v).toContain('attribute float aHaze;');
    expect(v).toContain('vSlopeHaze = aHaze;');
    expect(f).not.toContain('#include <tonemapping_fragment>'); // opened, so the haze can come between its fog and its tone mapping
    const line = `gl_FragColor.rgb = mix( gl_FragColor.rgb, displayHeld( vec3( ${want.r.toFixed(6)}, ${want.g.toFixed(6)}, ${want.b.toFixed(6)} ) ), vSlopeHaze );`;
    const fog = f.indexOf('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogLinear, fogFactor );'), mix = f.indexOf(line), tone = f.indexOf(STOCK_TONEMAPPING);
    expect(fog).toBeGreaterThan(-1);
    expect(mix).toBeGreaterThan(fog); // after the fog: all haze is the sky's colour, whatever the fog's is
    expect(tone).toBeGreaterThan(mix); // and before the tone mapping, as the held sky's own colour is (gfx/unlit): the same on Low and on the scene target
    expect(f.split(STOCK_TONEMAPPING)).toHaveLength(2);
    expect(f).toContain('vec3 displayHeld( vec3 c )');
    expect(f).toContain('vProjP'); // still projected from above
    expect(m.fog).toBe(true); // the Sky's fog stays on it (desktop-3a's ruling (b))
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
