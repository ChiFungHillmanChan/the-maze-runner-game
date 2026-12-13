import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BASE_PATHS, BASE_PROPS, BASE_WALL_FACE, footprint, type BaseBox } from '../../../src/core/baseLayout';
import { PLACE_SLOTS, placeSpot } from '../../../src/people/places';
import { SEAT } from '../../../src/render/characters';
import { EDGE_BAND, FIRE_OUT, FIRE_RING, PATH_OUT, PLOTS, RIBBONS, bandOf, buildPaths, dirtShade } from '../../../src/render/base/paths';
import { FIRE_CLEAR, YARD_HALF, grassShare } from '../../../src/render/gfx/paint/baseMask';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { drawCost } from '../drawCost';

// The yard's worn paths and its dirt plots, one soft-edged mesh of dirt.

test('the paths lie just over the ground from gate to gate, soft-edged, one draw', () => {
  const p = buildPaths(new Surfaces('high', null)), box = new THREE.Box3().setFromObject(p), m = p.material as THREE.MeshStandardMaterial;
  expect(box.min.y).toBeGreaterThan(0.002); expect(box.max.y).toBeLessThan(0.02);
  expect(box.max.x - box.min.x).toBeGreaterThan(2 * YARD_HALF - 1); expect(box.max.z - box.min.z).toBeGreaterThan(2 * YARD_HALF - 1);
  expect(m.alphaMap!.channel).toBe(1); expect(m.alphaMap!.colorSpace).toBe(THREE.NoColorSpace); expect(m.transparent && !m.depthWrite).toBe(true);
  expect(drawCost(p)).toMatchObject({ draws: 1, casting: 0 }); expect(p.geometry.getAttribute('uv1')).toBeTruthy();
});

const s = new Surfaces('high', null), paths = buildPaths(s);
paths.updateMatrixWorld(true);
const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
/** Every layer of dirt over (x, z), each with its uv (world metres) and uv1 (along in metres, across 0..1). */
function layers(x: number, z: number): { uv: THREE.Vector2; uv1: THREE.Vector2 }[] {
  ray.set(new THREE.Vector3(x, 5, z), DOWN);
  return ray.intersectObject(paths).map((hit) => ({ uv: hit.uv!, uv1: hit.uv1! }));
}
/** The first layer of dirt over (x, z), or null for none. */
const under = (x: number, z: number): { uv: THREE.Vector2; uv1: THREE.Vector2 } | null => layers(x, z)[0] ?? null;
/** Whole dirt, whatever the edge's noise: pathedge is opaque wherever its v is within 0.025 of the middle (edge ≥ 0.95). */
const whole = (x: number, z: number): boolean => layers(x, z).some((h) => Math.abs(h.uv1.y - 0.5) <= 0.025);
const inset = (b: BaseBox, d: number): BaseBox => ({ minX: b.minX + d, maxX: b.maxX - d, minZ: b.minZ + d, maxZ: b.maxZ - d });
const grid = (b: BaseBox, step: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let x = b.minX; x <= b.maxX + 1e-9; x += Math.min(step, Math.max(b.maxX - b.minX, 1e-3))) {
    for (let z = b.minZ; z <= b.maxZ + 1e-9; z += Math.min(step, Math.max(b.maxZ - b.minZ, 1e-3))) out.push([x, z]);
  }
  return out;
};

test('it wears the dirt, in metres, and the path edge\'s alpha on the second UV set, clamped across', () => {
  const m = paths.material as THREE.MeshStandardMaterial, dirt = s.set('dirt'), edge = s.set('pathedge');
  expect(paths.name).toBe('basePaths');
  expect(m.map).toBe(dirt.map); expect(m.normalMap).toBe(dirt.normalMap); expect(m.roughness).toBe(dirt.rough);
  expect(m.alphaMap).toBe(edge.map); expect(m.alphaMap!.wrapT).toBe(THREE.ClampToEdgeWrapping);
  expect(m.polygonOffset).toBe(true); expect(m.polygonOffsetFactor).toBe(-2); expect(m.polygonOffsetUnits).toBe(-2);
  expect(paths.receiveShadow).toBe(true); expect(paths.castShadow).toBe(false);
  expect(paths.position.y).toBe(0.006);
  // (Minor b) drawn first of the see-through things, so the fire's haze, smoke and sparks lie over the dirt, never under it.
  expect(paths.renderOrder).toBe(-1);
  for (const [x, z] of [[0.3, 20.7], [-31.2, -1.5], [2.5, -40]]) {
    const h = under(x, z)!;
    expect(h.uv.x).toBeCloseTo(x, 4); expect(h.uv.y).toBeCloseTo(-z, 4); // u east, v north, in metres
  }
});

test('every path is dirt from end to end, whole down its middle, and ragged only at its sides', () => {
  for (const b of BASE_PATHS) {
    for (const [x, z] of grid(inset(b, 0.02), 1.5)) expect(under(x, z), `${x}, ${z}`).not.toBeNull();
    // Whole once the soft band is crossed: EDGE_BAND from the ribbon's side, which is PATH_OUT outside the box.
    const alongX = b.maxX - b.minX > b.maxZ - b.minZ, band = EDGE_BAND - PATH_OUT + 0.01;
    const middle = alongX ? { ...b, minZ: b.minZ + band, maxZ: b.maxZ - band } : { ...b, minX: b.minX + band, maxX: b.maxX - band };
    for (const [x, z] of grid(inset(middle, 0.02), 1.5)) expect(whole(x, z), `${x}, ${z}`).toBe(true);
  }
});

test('the edge\'s noise runs along each path in metres: a copy a metre, as pathedge is painted', () => {
  const a = under(-0.3, 30.25)!, b = under(-0.3, 31.25)!, c = under(30.25, 1.1)!, d = under(31.25, 1.1)!;
  expect(Math.abs(b.uv1.x - a.uv1.x)).toBeCloseTo(1, 4);
  expect(Math.abs(d.uv1.x - c.uv1.x)).toBeCloseTo(1, 4);
  expect(a.uv1.y).toBeCloseTo(0.5, 6);
});

test('each ribbon is its path grown PATH_OUT across; a spur runs on EDGE_BAND into the cross path, so its square end never shows', () => {
  expect(RIBBONS.length).toBe(BASE_PATHS.length);
  BASE_PATHS.forEach((b, i) => {
    const r = RIBBONS[i], alongX = b.maxX - b.minX > b.maxZ - b.minZ;
    expect(r.along).toBe(alongX ? 'x' : 'z');
    const [lo, hi] = alongX ? [r.box.minZ, r.box.maxZ] : [r.box.minX, r.box.maxX];
    const [blo, bhi] = alongX ? [b.minZ, b.maxZ] : [b.minX, b.maxX];
    expect(lo).toBeCloseTo(blo - PATH_OUT, 9); expect(hi).toBeCloseTo(bhi + PATH_OUT, 9);
    const [a0, a1] = alongX ? [r.box.minX, r.box.maxX] : [r.box.minZ, r.box.maxZ];
    const [b0, b1] = alongX ? [b.minX, b.maxX] : [b.minZ, b.maxZ];
    if (i < 2) { // the cross paths: gate to gate, and no further
      expect([a0, a1]).toEqual([b0, b1]);
      return;
    }
    // A spur: its end nearer the centre line runs EDGE_BAND into the cross path, its door end PATH_OUT under the door.
    const inner = Math.abs(b0) < Math.abs(b1) ? 0 : 1;
    expect(inner === 0 ? b0 - a0 : a1 - b1).toBeCloseTo(EDGE_BAND, 9);
    expect(inner === 0 ? a1 - b1 : b0 - a0).toBeCloseTo(PATH_OUT, 9);
    // And where it ends, the cross path's dirt is whole.
    const mid = alongX ? (b.minZ + b.maxZ) / 2 : (b.minX + b.maxX) / 2, end = inner === 0 ? a0 : a1;
    expect(whole(alongX ? end : mid, alongX ? mid : end)).toBe(true);
  });
});

test('P2: a plot of whole dirt under every field and under the herb bed, ragged round its edge, in the same draw', () => {
  for (const kind of ['field', 'herbBed'] as const) {
    for (const p of BASE_PROPS.filter((q) => q.kind === kind)) {
      const b = footprint(p);
      for (const [x, z] of grid(b, 0.75)) expect(whole(x, z), `${p.id} at ${x}, ${z}`).toBe(true);
      // Its edge is soft beyond the footprint, and gone a band's width out.
      // Its south side (the fields stand 3 m apart east and west, where their plots meet).
      expect(under(p.x, b.maxZ + PATH_OUT + 0.1)).not.toBeNull();
      expect(whole(p.x, b.maxZ + PATH_OUT + 0.1)).toBe(false);
      expect(under(p.x, b.maxZ + PLOTS.find((q) => q.id === p.id)!.out + 0.05)).toBeNull();
    }
  }
  expect(PLOTS.map((q) => q.id)).toEqual(expect.arrayContaining(['field1', 'field2', 'field3', 'field4', 'herbBed']));
  expect(drawCost(paths).draws).toBe(1);
});

test('the fire\'s ring of trodden earth and the goats\' pen are dirt too', () => {
  const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!, pen = BASE_PROPS.find((p) => p.kind === 'pen')!;
  // The mask grows no grass within FIRE_CLEAR of the fire (Task 11 raised it from 3.5 m to clear the seats), and the
  // ring was that wide: FIRE_RING was pinned to FIRE_CLEAR, 3.8. But its last EDGE_BAND is its soft edge, and the first
  // blades stand up to a texel's diagonal past FIRE_CLEAR, so a ring of bare lawn showed between the dirt and the grass.
  // The ground pass moved the pin on purpose: the ring now runs FIRE_OUT past the clear, so the dirt is whole to within
  // 0.1 m of it and its soft edge lies under the first blades, as a path's does (PATH_OUT).
  expect(FIRE_CLEAR).toBe(3.8);
  expect(FIRE_RING).toBeCloseTo(FIRE_CLEAR + FIRE_OUT, 12);
  expect(FIRE_RING).toBeCloseTo(4.7, 12);
  expect(FIRE_OUT).toBeGreaterThanOrEqual((160 / 256) * Math.SQRT2); // a texel's diagonal: where the first blades may stand
  expect(FIRE_RING - EDGE_BAND).toBeGreaterThan(FIRE_CLEAR - 0.15); // whole as far as no grass grows, all but
  // It reaches no building: the shelter is the nearest thing to the fire.
  for (const p of BASE_PROPS) {
    if (p === fire) continue;
    const b = footprint(p), dx = Math.max(b.minX - fire.x, 0, fire.x - b.maxX), dz = Math.max(b.minZ - fire.z, 0, fire.z - b.maxZ);
    expect(Math.hypot(dx, dz), p.id).toBeGreaterThan(FIRE_RING);
  }
  for (let a = 0; a < 12; a++) {
    const t = (a / 12) * Math.PI * 2;
    expect(whole(fire.x + 2 * Math.cos(t), fire.z + 2 * Math.sin(t))).toBe(true);
    expect(whole(fire.x + 3.6 * Math.cos(t), fire.z + 3.6 * Math.sin(t)), 'under the seats').toBe(true);
    expect(under(fire.x + (FIRE_RING - 0.1) * Math.cos(t), fire.z + (FIRE_RING - 0.1) * Math.sin(t))).not.toBeNull();
    expect(under(fire.x + (FIRE_RING + 0.1) * Math.cos(t), fire.z + (FIRE_RING + 0.1) * Math.sin(t))).toBeNull();
  }
  for (const [x, z] of grid(footprint(pen), 1)) expect(whole(x, z), `pen at ${x}, ${z}`).toBe(true);
});

/** How far (x, z) is from the box `b` (0 inside it). */
const outside = (b: BaseBox, x: number, z: number): number =>
  Math.hypot(Math.max(0, b.minX - x, x - b.maxX), Math.max(0, b.minZ - z, z - b.maxZ));

test('a plot\'s band meets itself all round: u runs on round its corners and closes on a whole metre', () => {
  for (const plot of PLOTS) {
    const band = bandOf(plot), first = band[0], last = band.at(-1)!;
    expect([last.x, last.z, last.ox, last.oz]).toEqual([first.x, first.z, first.ox, first.oz]);
    expect(first.u).toBe(0);
    expect(Math.abs(last.u - Math.round(last.u))).toBeLessThan(1e-9);
    expect(last.u).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < band.length; i++) {
      const a = band[i - 1], b = band[i];
      // u grows by the middle of the band's own step, give or take the rounding to a whole metre.
      const step = Math.hypot((a.x + a.ox) / 2 - (b.x + b.ox) / 2, (a.z + a.oz) / 2 - (b.z + b.oz) / 2);
      expect(step, plot.id).toBeGreaterThan(1e-5);
      expect(b.u - a.u, plot.id).toBeGreaterThanOrEqual(step * 0.95);
      expect(b.u - a.u, plot.id).toBeLessThanOrEqual(step * 1.05 + 1e-9);
    }
    for (const b of band) {
      expect(outside(plot.core, b.x, b.z)).toBeCloseTo(plot.out - EDGE_BAND, 9);
      expect(outside(plot.core, b.ox, b.oz)).toBeCloseTo(plot.out, 9);
    }
  }
  // Midway round its band, the plot's own dirt is half way through its soft edge.
  const field = PLOTS.find((p) => p.id === 'field1')!, h = layers(field.core.minX + 3.3, field.core.maxZ + field.out - EDGE_BAND / 2);
  expect(h.length).toBe(1);
  expect(h[0].uv1.y).toBeCloseTo(0.25, 6);
});

test('the dirt is shaded in patches larger than its 2 m copy, so a long path shows no checker', () => {
  expect((paths.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
  const c = paths.geometry.getAttribute('color'), pos = paths.geometry.getAttribute('position');
  const fire = BASE_PROPS.find(p => p.kind === 'campfire')!;
  let lo = Infinity, hi = -Infinity, sum = 0;
  for (let i = 0; i < c.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), base = dirtShade(x, z);
    const r = c.getX(i), g = c.getY(i), b = c.getZ(i);
    expect((r + b) / 2).toBeCloseTo(g, 6);
    if (Math.hypot(x - fire.x, z - fire.z) < FIRE_RING - EDGE_BAND) {
      expect(g / base).toBeGreaterThanOrEqual(0.17);
      expect(g / base).toBeLessThanOrEqual(1.000001);
    } else {
      // Verify the original broad dirt variation still drives each vertex under the additional damp tint.
      const damp = (1 - r / g) / 0.12;
      expect(damp).toBeGreaterThanOrEqual(0);
      expect(damp).toBeLessThanOrEqual(1);
      if (r === g && Math.abs(g - base) < 0.001) expect(g).toBeCloseTo(base, 6);
      else expect(g / (1.04 - 0.38 * damp)).toBeCloseTo(base, 5);
    }
    lo = Math.min(lo, base); hi = Math.max(hi, base); sum += base;
  }
  expect(lo).toBeGreaterThanOrEqual(0.84); expect(hi).toBeLessThanOrEqual(1.16);
  expect(hi - lo).toBeGreaterThan(0.15);
  expect(Math.abs(sum / c.count - 1)).toBeLessThan(0.05);
  // Down the cross path, spots a copy apart (the same texels) are often shaded apart.
  let apart = 0, all = 0;
  for (let z = -60; z < 60; z += 2, all++) if (Math.abs(dirtShade(0.3, z) - dirtShade(0.3, z + 2)) > 0.03) apart++;
  expect(apart / all).toBeGreaterThan(0.3);
  // Its cells are at most CELL (1 m) along a path, so the shade follows the patches.
  const a = under(-0.3, 30.25)!, b = under(-0.3, 30.75)!;
  expect(a).not.toBeNull(); expect(b).not.toBeNull();
});

test('the path shader turns relief and colour together, leaving the edge alone, and shades damp clay without another read', () => {
  const m = paths.material as THREE.MeshStandardMaterial, lib = THREE.ShaderLib.standard;
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) } as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const { vertexShader: v, fragmentShader: f } = shader;
  expect(m.customProgramCacheKey()).toBe('yardPaths');
  const [a, b, c, d] = /pathTurn = mat2\(([^)]+)\)/.exec(v)![1].split(',').map(Number);
  expect(Math.abs(b)).toBeGreaterThan(0.2);
  expect(a).toBe(d); expect(c).toBe(-b);
  expect(a * d - b * c).toBeCloseTo(1, 4);
  expect(v).toContain('vMapUv = pathTurn * vMapUv;');
  expect(v).toContain('vNormalMapUv = pathTurn * vNormalMapUv;');
  expect(v).not.toContain('vAlphaMapUv =');
  expect(f).not.toMatch(/texture\w*\s*\(/);
  expect(f.indexOf('float pathWet')).toBeGreaterThan(f.indexOf('#include <map_fragment>'));
  expect(f.indexOf('float pathWet')).toBeLessThan(f.indexOf('#include <color_fragment>'));
  expect(f).toContain('vColor.b - vColor.r');
  expect(f.indexOf('roughnessFactor -= 0.46 * pathWet;')).toBeGreaterThan(f.indexOf('#include <roughnessmap_fragment>'));
});

test('the edges are cooler than the compacted strip, with different alpha patterns at metre intervals', () => {
  const c = paths.geometry.getAttribute('color'), pos = paths.geometry.getAttribute('position');
  const phases = new Set<number>(), edge = RIBBONS[0].box.minX;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i) - edge) > 1e-5 || pos.getZ(i) < 10) continue;
    if (paths.geometry.getAttribute('uv1').getY(i) !== 0) continue;
    expect(c.getX(i)).toBeLessThan(c.getZ(i));
    expect(c.getY(i)).toBeLessThan(dirtShade(edge, pos.getZ(i)));
    phases.add(Math.round((paths.geometry.getAttribute('uv1').getX(i) - pos.getZ(i)) * 10));
  }
  expect(phases.size).toBeGreaterThan(4);
});

test('each seat has a baked contact directly under the log, clear between seats even on Low', () => {
  const fire = BASE_PROPS.find(p => p.kind === 'campfire')!;
  const c = paths.geometry.getAttribute('color'), pos = paths.geometry.getAttribute('position');
  const low = buildPaths(new Surfaces('low', null));
  expect(low.geometry.getAttribute('color').array).toEqual(c.array);
  expect(low.geometry.getAttribute('position').array).toEqual(pos.array);
  expect(drawCost(low)).toMatchObject({ draws: 1, casting: 0 });
  const light = (x: number, z: number): number => {
    let nearest = Infinity, k = -1;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - x, pos.getZ(i) - z);
      if (d < nearest) { nearest = d; k = i; }
    }
    expect(nearest).toBeLessThan(1e-5);
    return c.getY(k) / dirtShade(x, z);
  };
  for (let i = 0; i < PLACE_SLOTS.campfire; i++) {
    const sp = placeSpot('campfire', i);
    const x = sp.x - Math.sin(sp.yaw) * SEAT.behind, z = sp.z + Math.cos(sp.yaw) * SEAT.behind;
    expect(light(x, z)).toBeCloseTo(0.2, 5);
    const a = 2 * Math.PI * (i + 1) / PLACE_SLOTS.campfire, r = Math.hypot(x - fire.x, z - fire.z);
    expect(light(fire.x + r * Math.cos(a), fire.z + r * Math.sin(a))).toBeCloseTo(1, 5);
    // On both sides the contact has already softened at the bark, while the ends still sit in deep shade.
    const angle = Math.atan2(z - fire.z, x - fire.x);
    for (const sign of [-1, 1]) {
      const side = r + sign * 0.125, end = angle + sign * 2 * Math.PI / (3 * PLACE_SLOTS.campfire);
      const edge = light(fire.x + side * Math.cos(angle), fire.z + side * Math.sin(angle));
      expect(edge).toBeGreaterThan(0.4);
      expect(edge).toBeLessThan(0.6);
      expect(light(fire.x + r * Math.cos(end), fire.z + r * Math.sin(end))).toBeLessThan(0.3);
    }
  }
  expect(light(fire.x + 0.91, fire.z)).toBeLessThan(0.35);
  expect(light(fire.x + 1.26, fire.z)).toBeCloseTo(0.84, 5);
});

test('the opaque fire plot uses constant edge-mask UVs all the way to the rim to avoid grass leaking through distant mips', () => {
  const fire = BASE_PROPS.find(p => p.kind === 'campfire')!;
  const pos = paths.geometry.getAttribute('position'), edge = paths.geometry.getAttribute('uv1'), index = paths.geometry.index!;
  let rim = 0;
  for (let j = 0; j < index.count; j += 3) {
    const tri = [index.getX(j), index.getX(j + 1), index.getX(j + 2)];
    const radii = tri.map(k => Math.hypot(pos.getX(k) - fire.x, pos.getZ(k) - fire.z));
    if (Math.max(...radii) > FIRE_RING - EDGE_BAND + 1e-5) continue;
    if (Math.max(...radii) > FIRE_RING - EDGE_BAND - 1e-5) rim++;
    for (const k of tri) expect([edge.getX(k), edge.getY(k)]).toEqual([0, 0.5]);
  }
  expect(rim).toBeGreaterThan(0);
});

test('nothing beyond the base\'s walls, and nothing but flat ground', () => {
  const box = new THREE.Box3().setFromObject(paths);
  expect(box.min.x).toBeGreaterThanOrEqual(-BASE_WALL_FACE - 1e-6); expect(box.max.x).toBeLessThanOrEqual(BASE_WALL_FACE + 1e-6);
  expect(box.min.z).toBeGreaterThanOrEqual(-BASE_WALL_FACE - 1e-6); expect(box.max.z).toBeLessThanOrEqual(BASE_WALL_FACE + 1e-6);
  const n = paths.geometry.getAttribute('normal');
  for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBe(1);
  const uv1 = paths.geometry.getAttribute('uv1');
  for (let i = 0; i < uv1.count; i++) expect(uv1.getY(i) >= 0 && uv1.getY(i) <= 1).toBe(true);
});
