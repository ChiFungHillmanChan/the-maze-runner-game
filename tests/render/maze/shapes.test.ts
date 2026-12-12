import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { lockGeometry } from '../../../src/render/locks';
import {
  CAP_H, CAP_W, PLINTH_END_GAP, PLINTH_H, PLINTH_OUT, ROCK_RADIUS, SUNK, TILE, cardGeo, chunkyBox, pieceGeo, plantGeo, rockBed,
  rockGeo, rockTop, tuftGeo, wallGeo,
} from '../../../src/render/maze/shapes';

// The maze's shapes: the sunk wall with its cap and plinth, rocks, stones, tufts and cards. What each costs, where it stands,
// how it is mapped. UVs are in metres (pre-flight F-6), the cap and plinth scale with the wall's thickness (F-22).

const triangles = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const box = (g: THREE.BufferGeometry): THREE.Box3 => (g.computeBoundingBox(), g.boundingBox!.clone());
function allFinite(g: THREE.BufferGeometry): boolean {
  for (const name of Object.keys(g.attributes)) for (const v of g.getAttribute(name).array) if (!Number.isFinite(v)) return false;
  return true;
}
/** The vertices of `g` whose aPart is `part`, as a box. */
function partBox(g: THREE.BufferGeometry, part: number): THREE.Box3 {
  const p = g.getAttribute('position'), a = g.getAttribute('aPart'), b = new THREE.Box3();
  for (let i = 0; i < p.count; i++) if (a.getX(i) === part) b.expandByPoint(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)));
  return b;
}

test('a wall stands from 1 m under the floor to its height, cap included, in 36 triangles', () => {
  const g = wallGeo(4.57, 0.6, 30, true);
  const b = box(g);
  expect(SUNK).toBe(1);
  expect(b.min.y).toBe(-1);
  expect(b.max.y).toBeCloseTo(30, 5);
  expect(b.max.z).toBeCloseTo(0.47, 5); // the cap overhangs: 0.94 / 2
  expect(b.max.x).toBeCloseTo(4.57 / 2, 5);
  expect(triangles(g)).toBe(36);
  expect(new Set(g.getAttribute('aPart').array)).toEqual(new Set([0, 1, 2]));
});

test('a plain wall is 12 triangles, all part 0, and stands on the same line', () => {
  const g = wallGeo(4.57, 0.6, 30, false);
  const b = box(g);
  expect(triangles(g)).toBe(12);
  expect(new Set(g.getAttribute('aPart').array)).toEqual(new Set([0]));
  expect(b.min.y).toBe(-1);
  expect(b.max.y).toBeCloseTo(30, 5);
  expect(b.max.z).toBeCloseTo(0.3, 5);
});

test('the cap is CAP_H deep under the top, CAP_W wide, and the plinth stands from the floor, PLINTH_OUT proud of the face', () => {
  const g = wallGeo(4.57, 0.6, 30, true);
  const cap = partBox(g, 1), plinth = partBox(g, 2), body = partBox(g, 0);
  expect(CAP_H).toBe(0.38); expect(CAP_W).toBe(0.94); expect(PLINTH_H).toBe(0.44); expect(PLINTH_OUT).toBe(0.07);
  expect([cap.min.y, cap.max.y]).toEqual([expect.closeTo(30 - CAP_H, 5), expect.closeTo(30, 5)]);
  expect(cap.max.z).toBeCloseTo(CAP_W / 2, 5);
  expect([plinth.min.y, plinth.max.y]).toEqual([expect.closeTo(0, 5), expect.closeTo(PLINTH_H, 5)]);
  expect(plinth.max.z).toBeCloseTo(0.3 + PLINTH_OUT, 5);
  expect(body.max.z).toBeCloseTo(0.3, 5);
  expect(body.min.y).toBe(-1);
  // The body ends under the cap: the two never share a plane at the top.
  expect(body.max.y).toBeLessThanOrEqual(30 - CAP_H + 1e-5);
});

test('trim keeps a moving wall\'s cap and plinth inside a static one\'s', () => {
  const a = wallGeo(4.57, 0.58, 30, true, 0.005), b = wallGeo(4.57, 0.6, 30, true);
  expect(box(a).max.z).toBeLessThan(box(b).max.z);
  expect(box(a).max.y).toBeLessThan(box(b).max.y);
  for (const part of [1, 2]) {
    const pa = partBox(a, part), pb = partBox(b, part);
    expect(pa.max.z).toBeLessThan(pb.max.z);
    expect(pa.max.y).toBeLessThan(pb.max.y);
    expect(pa.min.z).toBeGreaterThan(pb.min.z);
  }
});

test('the cap and plinth scale with the thickness, so a wall instanced thinner keeps them inside the thicker parity\'s', () => {
  // A static wall is built at CONFIG.WALL_T and scaled in z per instance to 0.59 / 0.6 on odd parity (F-22): its cap must
  // follow the thickness, CAP_W · thick / WALL_T, not stay at 0.94.
  const thin = wallGeo(4.57, 0.59, 30, true), full = wallGeo(4.57, CONFIG.WALL_T, 30, true);
  expect(partBox(thin, 1).max.z).toBeCloseTo((CAP_W * 0.59) / CONFIG.WALL_T / 2, 5);
  expect(partBox(full, 1).max.z).toBeCloseTo(CAP_W / 2, 5);
  expect(partBox(thin, 1).max.z).toBeLessThan(partBox(full, 1).max.z);
});

test('side UVs are metres along and up, tops are x and z, each face flat on its plane', () => {
  expect(TILE).toBe(4);
  const g = wallGeo(4, 0.6, 8, false), p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  let side = 0, end = 0, top = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(n.getZ(i)) > 0.5) { expect([uv.getX(i), uv.getY(i)]).toEqual([x, y]); side++; }
    else if (Math.abs(n.getX(i)) > 0.5) { expect([uv.getX(i), uv.getY(i)]).toEqual([z, y]); end++; }
    else { expect([uv.getX(i), uv.getY(i)]).toEqual([x, z]); top++; }
  }
  expect([side, end, top]).toEqual([8, 8, 8]);
  // The vertex at x = 2, y = 8 on a z face has uv (2, 8): metres, over 4 m a tile.
  let found = false;
  for (let i = 0; i < p.count; i++) if (p.getX(i) === 2 && p.getY(i) === 8 && n.getZ(i) > 0.5) { expect([uv.getX(i), uv.getY(i)]).toEqual([2, 8]); found = true; }
  expect(found).toBe(true);
});

test('the cap and plinth\'s faces are mapped on their own planes too, so the courses line up from a part to the next', () => {
  const g = wallGeo(4.57, 0.6, 30, true), p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const want = Math.abs(n.getX(i)) > 0.5 ? [z, y] : Math.abs(n.getY(i)) > 0.5 ? [x, z] : [x, y];
    expect([uv.getX(i), uv.getY(i)]).toEqual(want.map((v) => expect.closeTo(v, 5)));
  }
});

test('pieceGeo maps the lock slab without moving a vertex', () => {
  const g = lockGeometry(), p = [...g.getAttribute('position').array];
  const out = pieceGeo(g);
  expect(out).toBe(g); // in place
  expect([...g.getAttribute('position').array]).toEqual(p);
  expect(g.getAttribute('aPart').count).toBe(g.getAttribute('position').count);
  expect(new Set(g.getAttribute('aPart').array)).toEqual(new Set([0]));
  const pos = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const want = Math.abs(n.getX(i)) > 0.5 ? [pos.getZ(i), pos.getY(i)] : Math.abs(n.getY(i)) > 0.5 ? [pos.getX(i), pos.getZ(i)] : [pos.getX(i), pos.getY(i)];
    expect([uv.getX(i), uv.getY(i)]).toEqual(want.map((v) => expect.closeTo(v, 5)));
  }
});

test('a gate, a door or a lock has no plinth to leave behind: pieceGeo is part 0 only, and a wall\'s plinth is in its own geometry', () => {
  // SR-6: the plinth rides a moving piece (it is part of that piece's geometry, so applyPoses moves it) and is absent where a
  // gate or a door slides (pieceGeo has none).
  const door = pieceGeo(new THREE.BoxGeometry(4, 30, 0.3, 1, 1, 1).translate(0, 15, 0));
  expect(Math.max(...door.getAttribute('aPart').array)).toBe(0);
  const shift = wallGeo(4.57, 0.58, 30, true, 0.005);
  expect(partBox(shift, 2).isEmpty()).toBe(false);
  expect(partBox(shift, 2).min.y).toBeGreaterThanOrEqual(-1e-6);
});

test('every shape is finite, and costs what it should', () => {
  expect(triangles(rockGeo(5))).toBe(80);
  expect(triangles(chunkyBox(3))).toBeLessThanOrEqual(108);
  expect(triangles(tuftGeo())).toBe(42);
  expect(triangles(plantGeo())).toBe(48);
  expect(triangles(cardGeo())).toBe(2);
  for (const g of [rockGeo(5), rockGeo(18), chunkyBox(3), chunkyBox(11), tuftGeo(), plantGeo(), cardGeo(), cardGeo(true), wallGeo(4.57, 0.6, 30, true)]) {
    expect(allFinite(g)).toBe(true);
  }
});

test('a rock lies on a flat bed and fits a sphere of 1.22 m (the lump); two seeds differ', () => {
  for (const seed of [5, 18, 31, 44]) {
    const g = rockGeo(seed), p = g.getAttribute('position');
    let lo = Infinity, r2 = 0;
    for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getY(i)); r2 = Math.max(r2, p.getX(i) ** 2 + p.getY(i) ** 2 + p.getZ(i) ** 2); }
    let onBed = 0;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - lo) < 1e-5) onBed++;
    expect(onBed).toBeGreaterThanOrEqual(3); // a face's worth of vertices at the lowest height: a bed, not a point
    expect(lo).toBeLessThan(-0.2);
    expect(Math.sqrt(r2)).toBeLessThanOrEqual(1.22 + 1e-6); // noise pushes at most 1 + lump out; the cuts and the squash only pull in
  }
  const a = [...rockGeo(5).getAttribute('position').array], b = [...rockGeo(18).getAttribute('position').array];
  expect(a).not.toEqual(b);
  expect([...rockGeo(5).getAttribute('position').array]).toEqual(a); // and the same seed gives the same rock
});

test('a rock has a uv and a normal on every vertex, mapped per triangle', () => {
  const g = rockGeo(5);
  expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
  expect(g.getAttribute('normal').count).toBe(g.getAttribute('position').count);
});

test('a chunky box is a unit box, a touch rounded and chipped; two seeds differ', () => {
  const a = chunkyBox(3), b = chunkyBox(11), bb = box(a);
  for (const s of ['x', 'y', 'z'] as const) {
    expect(bb.max[s]).toBeGreaterThan(0.45);
    expect(bb.max[s]).toBeLessThan(0.53);
  }
  expect([...a.getAttribute('position').array]).not.toEqual([...b.getAttribute('position').array]);
});

test('one upper corner of the plinth stone is cut back on each front', () => {
  const p = chunkyBox(3).getAttribute('position');
  for (const side of [-1, 1]) {
    const tips = [-1, 1].map(end => Math.max(...Array.from({ length: p.count }, (_, i) =>
      side * p.getZ(i) > 0.44 && end * p.getX(i) > 0.44 ? p.getY(i) : 0)));
    expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(0.04);
  }
});

test('a tuft is six blades from one root, with the wind\'s aT (0 at the root) and a colour ramp', () => {
  const g = tuftGeo(), p = g.getAttribute('position'), t = g.getAttribute('aT'), c = g.getAttribute('color');
  expect(t.count).toBe(p.count);
  expect(c.count).toBe(p.count);
  expect(c.itemSize).toBe(3);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < t.count; i++) { lo = Math.min(lo, t.getX(i)); hi = Math.max(hi, t.getX(i)); }
  expect([lo, hi]).toEqual([0, 1]);
  // every root vertex (aT 0) stands at the origin's height and within a blade's width of the root
  for (let i = 0; i < p.count; i++) if (t.getX(i) === 0) { expect(p.getY(i)).toBe(0); expect(Math.hypot(p.getX(i), p.getZ(i))).toBeLessThan(0.02); }
  expect(box(g).max.y).toBeCloseTo(1, 5);
  // fanned: the tips lie in more than one direction
  const dirs = new Set<string>();
  for (let i = 0; i < p.count; i++) if (t.getX(i) === 1) dirs.add(`${Math.round(p.getX(i) * 20)},${Math.round(p.getZ(i) * 20)}`);
  expect(dirs.size).toBe(6);
});

test('a plant is six arched cards: uv 0..1 on each card, v from tip (0) to base (1), the card\'s own row order, rising from one root', () => {
  const g = plantGeo(), p = g.getAttribute('position'), uv = g.getAttribute('uv');
  expect(p.count).toBe(6 * 2 * 5); // 4 segments: five rungs of two vertices a card
  for (let k = 0; k < 6; k++) {
    const us = new Set<number>(), vs = new Set<number>();
    for (let i = k * 10; i < k * 10 + 10; i++) { us.add(uv.getX(i)); vs.add(uv.getY(i)); }
    expect([...us].sort()).toEqual([0, 1]);
    expect([...vs].sort()).toEqual([0, 0.25, 0.5, 0.75, 1]);
    // Along the frond, v falls from the root to the tip: the card's row 0 (its tip, a texture unflipped) is the frond's end.
    const far = (v: number) => {
      let d = 0;
      for (let i = k * 10; i < k * 10 + 10; i++) if (uv.getY(i) === v) d = Math.max(d, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
      return d;
    };
    for (const [a, b] of [[1, 0.75], [0.75, 0.5], [0.5, 0.25], [0.25, 0]]) expect(far(b), `card ${k}`).toBeGreaterThan(far(a));
  }
  let rootMax = 0;
  for (let i = 0; i < p.count; i++) if (uv.getY(i) === 1) rootMax = Math.max(rootMax, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
  expect(rootMax).toBeLessThan(0.17); // the cards' bases are half a card (0.16) from the root at most
  // it arches over: a tip is lower than the crest
  expect(box(g).max.y).toBeGreaterThan(0.5);
});

test('a card is a unit quad, its origin at the bottom centre, or its top centre hanging down; v runs down it, the card\'s own row order', () => {
  const up = box(cardGeo()), down = box(cardGeo(true));
  expect([up.min.x, up.max.x, up.min.y, up.max.y]).toEqual([-0.5, 0.5, 0, 1]);
  expect([down.min.x, down.max.x, down.min.y, down.max.y]).toEqual([-0.5, 0.5, -1, 0]);
  for (const g of [cardGeo(), cardGeo(true)]) {
    const uv = g.getAttribute('uv'), p = g.getAttribute('position'), top = box(g).max.y;
    // u runs left to right and v from the card's top (0, the texture's row 0: a DataTexture, flipY false) to its foot (1),
    // whichever way the card hangs
    for (let i = 0; i < p.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(p.getX(i) + 0.5, 6);
      expect(uv.getY(i)).toBeCloseTo(top - p.getY(i), 6);
    }
  }
});

test('the plinth stops short of the body\'s ends, so no two end faces share a plane (a free end, a gate gap)', () => {
  const g = wallGeo(4.57, 0.6, 30, true), plinth = partBox(g, 2), body = partBox(g, 0), cap = partBox(g, 1);
  expect(PLINTH_END_GAP).toBeGreaterThanOrEqual(0.0015);
  expect(body.max.x - plinth.max.x).toBeGreaterThanOrEqual(0.0015);
  expect(plinth.min.x - body.min.x).toBeGreaterThanOrEqual(0.0015);
  expect(plinth.max.x - plinth.min.x).toBeCloseTo(4.57 - 2 * PLINTH_END_GAP, 5);
  // the cap is over the body's top and never beside its end faces: it has no coplanar end face to fight with either
  expect(cap.min.y).toBeGreaterThanOrEqual(body.max.y - 1e-5);
});

test('a rock\'s extents are a contract: within ROCK_RADIUS of its origin, its bed and top known per seed', () => {
  expect(ROCK_RADIUS).toBe(1.22);
  const beds: number[] = [];
  for (let seed = 1; seed <= 60; seed++) {
    const g = rockGeo(seed), b = box(g), p = g.getAttribute('position');
    expect(rockBed(g)).toBeCloseTo(-b.min.y, 6);
    expect(rockTop(g)).toBeCloseTo(b.max.y, 6);
    expect(rockBed(g)).toBeGreaterThan(0.2); // the origin is the lump's centre: the bed lies below it, never at it
    expect(rockTop(g)).toBeLessThan(ROCK_RADIUS);
    let reach = 0;
    for (let i = 0; i < p.count; i++) reach = Math.max(reach, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
    expect(reach).toBeLessThanOrEqual(ROCK_RADIUS);
    beds.push(rockBed(g));
  }
  expect(new Set(beds.map((v) => v.toFixed(3))).size).toBeGreaterThan(10); // the bed differs from seed to seed
  expect(rockBed(rockGeo(5).clone())).toBe(rockBed(rockGeo(5))); // a clone keeps it
});

/** The triangles' own face normals (from the winding) agree with the normals stored on the vertices (a triangle the cuts have flattened to nothing has no side to disagree). */
function windingDisagreements(g: THREE.BufferGeometry): number {
  let bad = 0;
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), idx = g.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), f = new THREE.Vector3(), s = new THREE.Vector3();
  for (let t = 0; t < (idx ? idx.count : p.count) / 3; t++) {
    const [i, j, k] = idx ? [idx.getX(3 * t), idx.getX(3 * t + 1), idx.getX(3 * t + 2)] : [3 * t, 3 * t + 1, 3 * t + 2];
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j); c.fromBufferAttribute(p, k);
    f.crossVectors(b.sub(a), c.sub(a));
    if (f.lengthSq() < 1e-10) continue;
    s.fromBufferAttribute(n, i).add(new THREE.Vector3().fromBufferAttribute(n, j)).add(new THREE.Vector3().fromBufferAttribute(n, k));
    if (f.dot(s) <= 0) bad++;
  }
  return bad;
}
const windingAgrees = (g: THREE.BufferGeometry): boolean => windingDisagreements(g) === 0;

test('normals point out: a wall\'s winding agrees with its stored normals, a rock\'s and a stone\'s face away from the centre', () => {
  for (const g of [wallGeo(4.57, 0.6, 30, true), wallGeo(4.57, 0.6, 30, false), wallGeo(4.57, 0.58, 30, true, 0.005)]) expect(windingAgrees(g)).toBe(true);
  const outward = (g: THREE.BufferGeometry): number => {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    let worst = Infinity;
    for (let i = 0; i < p.count; i++) worst = Math.min(worst, n.getX(i) * p.getX(i) + n.getY(i) * p.getY(i) + n.getZ(i) * p.getZ(i));
    return worst;
  };
  for (const seed of [1, 5, 18, 31, 44, 60]) {
    expect(outward(rockGeo(seed))).toBeGreaterThanOrEqual(0);
  }
  // The mockup's plane cuts fold a triangle or two on 3 seeds in 60 (never more than 2 of the 80): pinned, not fixed (the rock is verbatim).
  for (let seed = 1; seed <= 60; seed++) expect(windingDisagreements(rockGeo(seed))).toBeLessThanOrEqual(2);
  for (const seed of [3, 11]) {
    expect(outward(chunkyBox(seed))).toBeGreaterThanOrEqual(0);
    expect(windingAgrees(chunkyBox(seed))).toBe(true);
  }
});

test('a tuft\'s hand-written normals lean up (y > 0) and are unit, as the blades they sit on face', () => {
  const g = tuftGeo(), n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) {
    expect(n.getY(i)).toBeGreaterThan(0);
    expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 2);
  }
});

test('a plant\'s normals are unit and each card\'s face looks up and out: its stored normal agrees with its winding', () => {
  const g = plantGeo(), n = g.getAttribute('normal');
  expect(windingAgrees(g)).toBe(true);
  for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 5);
  // at each card's root (v = 1) the card rises steeply and arches over, so its normal looks mostly outward from the root
  const uv = g.getAttribute('uv');
  for (let i = 0; i < n.count; i++) if (uv.getY(i) === 1) expect(Math.hypot(n.getX(i), n.getZ(i))).toBeGreaterThan(0.5);
});
