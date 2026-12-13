import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, toWorld } from '../../../src/core/baseLayout';
import { frameMatrix } from '../../../src/render/base';
import { SLOTS, Solid, frameOf, type Slot } from '../../../src/render/base/solid';

const mats = Object.fromEntries(SLOTS.map((s) => [s, new THREE.MeshBasicMaterial() as THREE.Material])) as unknown as Record<Slot, THREE.Material>;

/** Every vertex of a mesh's geometry, as [x, y, z]. */
function points(m: THREE.Mesh): THREE.Vector3[] {
  const p = m.geometry.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
}

/** Whether every edge of the mesh's triangles (by position) is used an even number of times: no hole in the skin. */
function closed(m: THREE.Mesh): boolean {
  const p = points(m), idx = m.geometry.getIndex()!, k = (v: THREE.Vector3): string => [v.x, v.y, v.z].map((c) => Math.round(c * 1e5)).join(',');
  const edges = new Map<string, number>();
  for (let t = 0; t < idx.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = k(p[idx.getX(t + e)]), b = k(p[idx.getX(t + ((e + 1) % 3))]);
      if (a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  return [...edges.values()].every((n) => n % 2 === 0);
}

/** The signed volume of the mesh: positive when every triangle winds counter-clockwise seen from outside. */
function volume(m: THREE.Mesh): number {
  const p = points(m), idx = m.geometry.getIndex()!;
  let v = 0;
  for (let t = 0; t < idx.count; t += 3) v += p[idx.getX(t)].dot(new THREE.Vector3().crossVectors(p[idx.getX(t + 1)], p[idx.getX(t + 2)])) / 6;
  return v;
}

describe('the solid kit', () => {
  test('a wall split into bays keeps a closed shell and continuous UVs without any internal caps', () => {
    const s = new Solid(), uvOf = [-1, 1, 0, 2, -.2, 0] as const;
    for (const x of [-.5, .5]) for (const y of [0, 1]) {
      const buried = { left: x > 0, right: x < 0, top: y === 0, bottom: y === 1 };
      s.box('plaster', x, y, -.1, 1, 1, .2, { uvOf, buried });
    }
    const [wall] = s.meshes(mats);
    expect(closed(wall)).toBe(true);
    expect(volume(wall)).toBeCloseTo(.8);
    expect(s.triangles).toBe(32);
    const uv = wall.geometry.getAttribute('uv'), normal = wall.geometry.getAttribute('normal');
    points(wall).forEach((p, i) => {
      if (normal.getZ(i) !== 1) return;
      expect(uv.getX(i)).toBeCloseTo(p.x + 1);
      expect(uv.getY(i)).toBeCloseTo(p.y);
    });
  });

  test('weathering subdivisions preserve the whole tile pattern in metres on both slopes', () => {
    const [roof] = new Solid().roof('tile', 0, 3, 0, 7.3, 8, 3, { topGrid: [4, 2] }).meshes(mats);
    const uv = roof.geometry.getAttribute('uv'), normal = roof.geometry.getAttribute('normal');
    const spans = new Set<string>();
    points(roof).forEach((p, i) => {
      if (normal.getY(i) < .79) return;
      const sign = Math.sign(p.z);
      expect(uv.getX(i)).toBeCloseTo(4 + sign * p.x);
      expect(uv.getY(i)).toBeCloseTo(5.5 - (Math.abs(p.z) - .14 * .6) / .8);
      spans.add([sign, uv.getX(i), uv.getY(i)].join());
    });
    expect(spans.size).toBe(2 * 5 * 3);
  });

  test('a tint sees the turned vertex in its local frame and starts fresh on every face', () => {
    const s = new Solid().at(new THREE.Matrix4().makeTranslation(0, 10, 0));
    const shade = { rot: [0, 0, Math.PI / 2] as const, tint: (p: { y: number }, c: THREE.Color) => c.multiplyScalar(.25 * p.y) };
    s.box('wood', 0, 1, 0, 2, 1, 1, shade);
    s.cyl('wood', 0, 1, 0, .7, 1, 6, shade);
    s.box('wood', 0, 5, 0, 1, 1, 1);
    const g = s.geometry('wood')!, p = g.getAttribute('position'), c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) - 10;
      expect(c.getX(i)).toBeCloseTo(y >= 5 ? 1 : .25 * y, 5);
    }
  });

  test('a wall is UV-mapped in metres with unit outward normals', () => {
    const [m] = new Solid().box('plaster', 0, 0, 0, 4, 2, 0.3).meshes(mats);
    const uv = m.geometry.getAttribute('uv'), n = m.geometry.getAttribute('normal');
    let maxU = 0, maxV = 0;
    for (let i = 0; i < uv.count; i++) { maxU = Math.max(maxU, uv.getX(i)); maxV = Math.max(maxV, uv.getY(i)); }
    expect(maxU).toBeCloseTo(4); expect(maxV).toBeCloseTo(2);
    for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1);
    expect(m.name).toBe('base:plaster'); expect(m.castShadow && m.receiveShadow).toBe(true);
    expect(volume(m)).toBeCloseTo(4 * 2 * 0.3);
    // the front (+z) face looks out, +x too
    const p = m.geometry.getAttribute('position');
    for (let i = 0; i < n.count; i++) {
      const out = new THREE.Vector3(p.getX(i) / 2, (p.getY(i) - 1) / 1, p.getZ(i) / 0.15);
      expect(out.dot(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)))).toBeGreaterThan(0);
    }
  });

  test('a band keeps a beam inside one plank', () => {
    const [m] = new Solid().box('wood', 0, 0, 0, 3, 0.2, 0.2, { band: [0.03, 0.17] }).meshes(mats), uv = m.geometry.getAttribute('uv');
    let maxU = 0;
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0.03 - 1e-6); expect(uv.getY(i)).toBeLessThanOrEqual(0.17 + 1e-6);
      maxU = Math.max(maxU, uv.getX(i));
    }
    expect(maxU).toBeCloseTo(3); // the long side stays in metres
  });

  test('a band on a tall post puts its short side in the band and the long side in metres', () => {
    const [m] = new Solid().box('wood', 0, 0, 0, 0.2, 3, 0.2, { band: [0.1, 0.3] }).meshes(mats), uv = m.geometry.getAttribute('uv');
    let maxU = 0;
    for (let i = 0; i < uv.count; i++) { expect(uv.getY(i)).toBeGreaterThanOrEqual(0.1 - 1e-6); expect(uv.getY(i)).toBeLessThanOrEqual(0.3 + 1e-6); maxU = Math.max(maxU, uv.getX(i)); }
    expect(maxU).toBeCloseTo(3);
  });

  test('one mesh per slot in use, whatever the frames; glass casts nothing', () => {
    const s = new Solid();
    for (const p of BASE_PROPS) s.at(frameOf(p)).box('stone', 0, 0, 0, 1, 1, 1).box('glass', 0, 1, 0, 0.5, 0.5, 0.02);
    const ms = s.meshes(mats);
    expect(ms.map((m) => m.name).sort()).toEqual(['base:glass', 'base:stone']);
    const glass = ms.find((m) => m.name === 'base:glass')!;
    expect(glass.castShadow).toBe(false); expect(glass.receiveShadow).toBe(false);
    expect(ms.find((m) => m.name === 'base:stone')!.castShadow).toBe(true);
    expect(s.triangles).toBe(BASE_PROPS.length * 24);
    expect(glass.material).toBe(mats.glass);
  });

  test("frameOf is base.ts's frame", () => {
    for (const p of BASE_PROPS) frameOf(p).elements.forEach((e, k) => expect(e).toBeCloseTo(frameMatrix(p).elements[k], 9));
  });

  test("a shape is placed in its prop's frame: x along the front, +z out of it", () => {
    for (const p of BASE_PROPS) {
      const [m] = new Solid().at(frameOf(p)).box('stone', 1.5, 0, 2, 0.5, 1, 0.5).meshes(mats);
      m.geometry.computeBoundingBox();
      const c = m.geometry.boundingBox!.getCenter(new THREE.Vector3()), w = toWorld(p, 1.5, 2);
      expect(c.x).toBeCloseTo(w.x); expect(c.z).toBeCloseTo(w.z); expect(c.y).toBeCloseTo(0.5);
    }
  });

  test('bounds reads only what is under a height, in the frame', () => {
    const b = new Solid().at(frameOf(BASE_PROPS[0])).box('stone', 0, 0, 0, 2, 1, 2).roof('tile', 0, 3, 0, 6, 6, 2).bounds(2);
    expect(b.max.x - b.min.x).toBeCloseTo(2); expect(b.max.y).toBeCloseTo(1);
  });

  test('bounds start again at each prop frame, and a sub-frame keeps counting in the prop frame', () => {
    const p = BASE_PROPS.find((q) => q.kind === 'hut')!, s = new Solid();
    s.at(frameOf(BASE_PROPS[0])).box('stone', 40, 0, 40, 1, 1, 1);
    s.at(frameOf(p)).box('stone', 0, 0, 0, 2, 1, 2);
    const sub = frameOf(p).multiply(new THREE.Matrix4().makeTranslation(1.5, 0, 0));
    s.at(sub, true).box('stone', 0, 0, 0, 1, 1, 1);
    const b = s.bounds(10);
    expect(b.min.x).toBeCloseTo(-1); expect(b.max.x).toBeCloseTo(2); expect(b.max.z).toBeCloseTo(1);
    // in the world the sub-frame shape stands where the prop's frame says
    const world = s.meshes(mats)[0];
    world.geometry.computeBoundingBox();
    expect(world.geometry.boundingBox!.containsPoint(new THREE.Vector3(toWorld(p, 1.5, 0).x, 0.5, toWorld(p, 1.5, 0).z))).toBe(true);
  });

  test('bounds of nothing is empty', () => { expect(new Solid().bounds(5).isEmpty()).toBe(true); });

  test('every position, normal and uv is finite; a roof and a gable close without a gap', () => {
    const s = new Solid().at(frameOf(BASE_PROPS[3]));
    s.box('plaster', 0, 0, 0, 5, 2.5, 4).gable('plaster', 0, 2.5, 0, 5, 2, 4).roof('tile', 0, 2.5, 0, 5, 4, 2, { overhang: 0.5, thick: 0.14 })
      .cyl('stone', 1, 0, 1, 0.4, 3, 12).cyl('wood', -1, 0, 1, 0.4, 2, 8, { top: 0 }).cyl('wood', 2, 0, 2, 0.3, 2, 8, { top: 0.1 })
      .quad('wood', [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }])
      .box('wood', 0, 0, 0, 0, 1, 1); // a flat box must not poison the buffers
    for (const m of s.meshes(mats)) for (const name of ['position', 'normal', 'uv', 'color']) {
      const a = m.geometry.getAttribute(name);
      for (let i = 0; i < a.count * a.itemSize; i++) expect(Number.isFinite(a.array[i])).toBe(true);
    }
    for (const m of s.meshes(mats).filter((q) => q.name !== 'base:wood')) {
      const n = m.geometry.getAttribute('normal');
      for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1);
    }
  });

  test('a gable is a closed prism, apex at its height', () => {
    const s = new Solid().gable('plaster', 1, 2, 3, 5, 2, 4), [m] = s.meshes(mats), ps = points(m);
    expect(closed(m)).toBe(true); expect(s.triangles).toBe(8);
    expect(volume(m)).toBeCloseTo(0.5 * 4 * 2 * 5);
    expect(Math.max(...ps.map((v) => v.y))).toBeCloseTo(4); expect(Math.min(...ps.map((v) => v.y))).toBeCloseTo(2);
    expect(Math.min(...ps.map((v) => v.x))).toBeCloseTo(-1.5); expect(Math.max(...ps.map((v) => v.x))).toBeCloseTo(3.5);
    expect(ps.some((v) => Math.abs(v.y - 4) < 1e-9 && Math.abs(v.z - 3) < 1e-9)).toBe(true);
  });

  test('a cylinder, a tapered one and a cone are closed, wind outward, and count their triangles', () => {
    for (const [top, tris] of [[undefined, 4 * 10 - 4], [0.1, 4 * 10 - 4], [0, 2 * 10 - 2]] as const) {
      const s = new Solid().cyl('stone', 0, 0, 0, 0.5, 2, 10, top === undefined ? {} : { top }), [m] = s.meshes(mats);
      expect(closed(m)).toBe(true); expect(s.triangles).toBe(tris); expect(volume(m)).toBeGreaterThan(0);
      const n = m.geometry.getAttribute('normal'), p = m.geometry.getAttribute('position');
      for (let i = 0; i < n.count; i++) {
        if (Math.abs(n.getY(i)) > 0.999) continue; // a cap
        expect(n.getX(i) * p.getX(i) + n.getZ(i) * p.getZ(i)).toBeGreaterThanOrEqual(-1e-9);
      }
    }
    const [m] = new Solid().cyl('stone', 0, 0, 0, 0.5, 2, 10).meshes(mats), n = m.geometry.getAttribute('normal'), p = m.geometry.getAttribute('position');
    for (let i = 0; i < n.count; i++) if (Math.abs(n.getY(i)) > 0.999) expect(Math.sign(n.getY(i))).toBe(p.getY(i) > 1 ? 1 : -1);
  });

  test('a roof closes on its gable: the slabs meet at the ridge and rest on the eaves', () => {
    const w = 6, d = 5, rise = 2, over = 0.5, t = 0.14, s = d / 2, hyp = Math.hypot(s, rise);
    const sol = new Solid().roof('tile', 0, 3, 0, w, d, rise, { overhang: over, thick: t });
    const [m] = sol.meshes(mats), ps = points(m);
    expect(closed(m)).toBe(true); expect(sol.triangles).toBe(24);
    // both slabs' undersides meet in the line (y = top + rise, z = 0) the gable's apex stands on
    expect(ps.filter((v) => Math.abs(v.y - 5) < 1e-6 && Math.abs(v.z) < 1e-6).length).toBeGreaterThanOrEqual(4);
    // a slab's underside passes through the eave line (y = top, z = ±d / 2), where the gable's feet stand
    const n = m.geometry.getAttribute('normal'), p = m.geometry.getAttribute('position');
    for (const sz of [1, -1]) {
      let i = 0;
      for (; i < n.count; i++) if (n.getY(i) < -0.7 && Math.sign(n.getZ(i)) === -sz) break;
      const dist = n.getX(i) * (0 - p.getX(i)) + n.getY(i) * (3 - p.getY(i)) + n.getZ(i) * (sz * s - p.getZ(i));
      expect(Math.abs(dist)).toBeLessThan(1e-6);
    }
    // the box the roof fills, from the geometry of the slabs
    const b = sol.bounds(100);
    expect(b.max.y).toBeCloseTo(3 + rise + (t * s) / hyp, 6);
    expect(b.min.y).toBeCloseTo(3 - (over * rise) / hyp, 6);
    expect(b.max.z).toBeCloseTo(s + (over * s) / hyp + (t * rise) / hyp, 6);
    expect(b.min.z).toBeCloseTo(-b.max.z, 6);
    expect(b.max.x).toBeCloseTo(w / 2 + 0.35, 6);
  });

  test('a roof\'s v runs up the slope, eave to ridge, on both slabs, and neither slab is mirrored (P20)', () => {
    const w = 6, d = 5, rise = 2, over = 0.5, len = Math.hypot(d / 2, rise) + over, pitch = Math.atan2(rise, d / 2);
    const [m] = new Solid().roof('tile', 0, 3, 0, w, d, rise, { overhang: over }).meshes(mats);
    const pos = m.geometry.getAttribute('position'), nor = m.geometry.getAttribute('normal'), uv = m.geometry.getAttribute('uv');
    for (const sz of [1, -1]) {
      // The slab's outer face: its normal square to the slope, up and out toward its own eave.
      const top = [...Array(pos.count).keys()].filter((i) => nor.getY(i) * Math.cos(pitch) + nor.getZ(i) * sz * Math.sin(pitch) > 0.999);
      expect(top.length, `slab ${sz}`).toBe(4);
      const byY = [...top].sort((a, b) => pos.getY(a) - pos.getY(b)), [e0, e1] = byY, [r0, r1] = byY.slice(2);
      for (const eave of [e0, e1]) for (const ridge of [r0, r1]) expect(uv.getY(ridge) - uv.getY(eave), `slab ${sz}`).toBeCloseTo(len, 6);
      // Seen from outside, u runs to the right on both: along +x on the +z slab, along -x on the -z slab.
      const [a, b] = [e0, e1].sort((i, j) => pos.getX(i) - pos.getX(j));
      expect(Math.sign(uv.getX(b) - uv.getX(a)), `slab ${sz}`).toBe(sz);
    }
  });

  test('a lying log: rot turns a cylinder about its centre', () => {
    const s = new Solid().cyl('wood', 0, 0, 0, 0.2, 2, 16, { rot: [0, 0, Math.PI / 2] }), b = s.bounds(10), [m] = s.meshes(mats);
    expect(b.min.x).toBeCloseTo(-1); expect(b.max.x).toBeCloseTo(1);
    expect(b.min.y).toBeCloseTo(0.8); expect(b.max.y).toBeCloseTo(1.2);
    expect(b.min.z).toBeCloseTo(-0.2); expect(b.max.z).toBeCloseTo(0.2);
    expect(volume(m)).toBeGreaterThan(0); expect(closed(m)).toBe(true);
    const n = m.geometry.getAttribute('normal'), p = m.geometry.getAttribute('position');
    for (let i = 0; i < n.count; i++) if (Math.abs(n.getX(i)) < 0.5) expect(n.getX(i) * 0 + n.getY(i) * (p.getY(i) - 1) + n.getZ(i) * p.getZ(i)).toBeGreaterThanOrEqual(-1e-9);
  });

  test('the bounds of a rotated shape are the rotated vertices, in the frame; the frame still comes after', () => {
    const p = BASE_PROPS.find((q) => q.kind === 'hut')!;
    const s = new Solid().at(frameOf(p)).box('wood', 2, 0, 1, 2, 1, 1, { rot: [0, Math.PI / 2, 0] });
    const b = s.bounds(10);
    expect(b.min.x).toBeCloseTo(1.5); expect(b.max.x).toBeCloseTo(2.5); expect(b.min.z).toBeCloseTo(0); expect(b.max.z).toBeCloseTo(2);
    const [m] = s.meshes(mats); m.geometry.computeBoundingBox();
    const w = new THREE.Box3().setFromPoints([toWorld(p, 1.5, 0), toWorld(p, 2.5, 2)].map((q) => new THREE.Vector3(q.x, 0, q.z)));
    expect(m.geometry.boundingBox!.min.x).toBeCloseTo(w.min.x); expect(m.geometry.boundingBox!.max.x).toBeCloseTo(w.max.x);
    expect(m.geometry.boundingBox!.min.z).toBeCloseTo(w.min.z); expect(m.geometry.boundingBox!.max.z).toBeCloseTo(w.max.z);
  });

  test('turnY turns a shape about its own vertical axis', () => {
    const b = new Solid().box('wood', 5, 0, 5, 4, 1, 2, { turnY: Math.PI / 2 }).bounds(10);
    expect(b.min.x).toBeCloseTo(4); expect(b.max.x).toBeCloseTo(6); expect(b.min.z).toBeCloseTo(3); expect(b.max.z).toBeCloseTo(7);
  });

  test('a tilted roof slab (rot on a roof) tips the whole roof about its centre', () => {
    const flat = new Solid().roof('tile', 0, 0, 0, 4, 4, 1).bounds(100), tilt = new Solid().roof('tile', 0, 0, 0, 4, 4, 1, { rot: [0, 0, 0.3] }).bounds(100);
    expect(tilt.max.y - tilt.min.y).toBeGreaterThan(flat.max.y - flat.min.y + 0.5);
    expect(tilt.max.z - tilt.min.z).toBeCloseTo(flat.max.z - flat.min.z, 6);
  });

  test('a quad takes its corners in the frame, counter-clockwise from outside', () => {
    const [m] = new Solid().quad('plaster', [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 2, y: 3, z: 0 }, { x: 0, y: 3, z: 0 }], { color: 0xff0000 }).meshes(mats);
    const n = m.geometry.getAttribute('normal'), uv = m.geometry.getAttribute('uv'), c = m.geometry.getAttribute('color');
    expect(n.getZ(0)).toBeCloseTo(1);
    let mu = 0, mv = 0; for (let i = 0; i < uv.count; i++) { mu = Math.max(mu, uv.getX(i)); mv = Math.max(mv, uv.getY(i)); }
    expect(mu).toBeCloseTo(2); expect(mv).toBeCloseTo(3);
    expect(c.getX(0)).toBeCloseTo(1); expect(c.getY(0)).toBeCloseTo(0);
  });

  test('colours default to white', () => {
    const [m] = new Solid().box('wood', 0, 0, 0, 1, 1, 1).meshes(mats), c = m.geometry.getAttribute('color');
    for (let i = 0; i < c.count; i++) expect([c.getX(i), c.getY(i), c.getZ(i)]).toEqual([1, 1, 1]);
  });

  test('the index goes 32-bit past 65,535 vertices, and stays 16-bit below', () => {
    const small = new Solid().box('stone', 0, 0, 0, 1, 1, 1).meshes(mats)[0], big = new Solid();
    for (let i = 0; i < 2900; i++) big.box('stone', i, 0, 0, 1, 1, 1);
    expect(small.geometry.getIndex()!.array).toBeInstanceOf(Uint16Array);
    const m = big.meshes(mats)[0];
    expect(m.geometry.getAttribute('position').count).toBeGreaterThan(65535);
    expect(m.geometry.getIndex()!.array).toBeInstanceOf(Uint32Array);
    const ix = m.geometry.getIndex()!;
    expect(ix.getX(ix.count - 1)).toBe(m.geometry.getAttribute('position').count - 1); // the last vertex is reached
  });

  test('a Solid with nothing in it makes no mesh', () => { expect(new Solid().meshes(mats)).toEqual([]); });

  test('solid.ts does not import the old base', () => {
    const src = readFileSync(new URL('../../../src/render/base/solid.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from '\.\.\/base'|from '\.\.\/base\.ts'|render\/base'/);
  });

  test('a cylinder\'s grain runs along its length: u along the axis, v round it, both in metres', () => {
    const r = 0.25, [m] = new Solid().cyl('wood', 0, 0, 0, r, 2, 12).meshes(mats), uv = m.geometry.getAttribute('uv'), p = m.geometry.getAttribute('position'), n = m.geometry.getAttribute('normal');
    let maxV = 0;
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(n.getY(i)) > 0.999) continue; // a cap
      expect(uv.getX(i)).toBeCloseTo(p.getY(i)); // u is the height
      maxV = Math.max(maxV, uv.getY(i));
    }
    expect(maxV).toBeCloseTo(2 * Math.PI * r * (Math.sin(Math.PI / 12) / (Math.PI / 12)), 1); // the way round, near 2 pi r
    const log = new Solid().cyl('wood', 0, 0, 0, r, 2, 12, { rot: [0, 0, Math.PI / 2] }).meshes(mats)[0], lp = log.geometry.getAttribute('position'), lu = log.geometry.getAttribute('uv'), ln = log.geometry.getAttribute('normal');
    for (let i = 0; i < lu.count; i++) if (Math.abs(ln.getX(i)) < 0.999) expect(lu.getX(i)).toBeCloseTo(1 - lp.getX(i)); // a lying log: u runs along x (its foot turned to +x)
  });

  test('UVs stay in metres on a shape turned by rot and turnY together', () => {
    const [m] = new Solid().box('plaster', 3, 0, 4, 4, 2, 0.3, { rot: [0.4, 0.2, 0.1], turnY: 1 }).meshes(mats), uv = m.geometry.getAttribute('uv');
    let maxU = 0, maxV = 0;
    for (let i = 0; i < uv.count; i++) { maxU = Math.max(maxU, uv.getX(i)); maxV = Math.max(maxV, uv.getY(i)); }
    expect(maxU).toBeCloseTo(4); expect(maxV).toBeCloseTo(2);
  });
});
