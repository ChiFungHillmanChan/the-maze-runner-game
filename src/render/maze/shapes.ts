import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CONFIG } from '../../config';
import { mulberry32, noise3 } from '../gfx/paint/noise';

// The maze's shapes (stage 3 Task 5): the builders the later tasks place. The wall with its cap and plinth, a lumpy rock, a
// chunky stone, a tuft of grass, a fern, and a card. Each is built once at load (nothing here runs per frame), seeded where it
// varies, and costs what its comment says. The wall's parts are told apart by the vertex attribute `aPart`, which the stone's
// shader reads (0 wall, 1 cap, 2 plinth); texture sets and tints are the materials' business, not these.

/** A wall stands this far under the floor, so nothing shows beneath it. */
export const SUNK = 1;
/** The cap (the coping) is this deep, and CAP_W wide on a wall CONFIG.WALL_T thick; its top is the wall's top. */
export const CAP_H = 0.38;
export const CAP_W = 0.94;
/** The plinth stands from the floor this high, and this far proud of each face. */
export const PLINTH_H = 0.44;
export const PLINTH_OUT = 0.07;
/** The plinth stops this far short of the body's end at each end. */
export const PLINTH_END_GAP = 0.002;
/** The stone's courses repeat every TILE metres (the cap and plinth's course maths); UVs themselves are in metres. */
export const TILE = 4;

/** `g`'s UVs, each face mapped flat on its plane in metres: sides along and up, ends across and up, tops x and z. */
function mapMetres(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  let uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) g.setAttribute('uv', (uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2)));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const [u, v] = Math.abs(nor.getX(i)) > 0.5 ? [z, y] : Math.abs(nor.getY(i)) > 0.5 ? [x, z] : [x, y];
    uv.setXY(i, u, v);
  }
}

/** A `len` × (`top` − `bottom`) × `width` box along x, between y = `bottom` and `top`, one part of a wall (aPart `part`). */
function part(len: number, bottom: number, top: number, width: number, aPart: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1), p = g.getAttribute('position');
  // The corners of a unit box set where they belong, not translated there, so the heights are exact in float32.
  for (let i = 0; i < p.count; i++) p.setXYZ(i, Math.sign(p.getX(i)) * len / 2, p.getY(i) > 0 ? top : bottom, Math.sign(p.getZ(i)) * width / 2);
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(p.count).fill(aPart), 1));
  return g;
}

/**
 * A wall `len` long along x, `thick` thick and `height` tall, from y = -SUNK to `height`, centred on x = z = 0. UVs are in
 * metres (sides along and up, ends across and up, tops x and z), each face flat on its plane as render/maze.ts's stone is
 * mapped. They are local to the piece (its own x, y and z): whether a mesh samples the stone by these or by its world position,
 * so courses line up from wall to wall, is Task 7's patch to decide. The attribute `aPart` marks 0 the wall, 1 the cap, 2 the plinth.
 *
 * `dressed` adds the cap over the top CAP_H (the top stays at `height`), CAP_W · `thick` / WALL_T wide, and the plinth from the
 * floor to PLINTH_H, `thick` + 2 · PLINTH_OUT wide and PLINTH_END_GAP shorter at each end (so its end faces are never coplanar with the
 * body's: no z-fight on a free end or beside a gate gap), so a wall costs 12 triangles bare and 36 dressed; the body then ends where
 * the cap begins, so no two faces share a plane. `trim` makes the cap and plinth that much narrower each side and lower, for
 * a piece that moves: it never shares a face with a static neighbour's. The plinth is part of the wall's own geometry, so it
 * rides the piece wherever applyPoses takes it (SR-6a); a gate, a door or a lock, which have none, are pieceGeo.
 */
export function wallGeo(len: number, thick: number, height: number, dressed: boolean, trim = 0): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (!dressed) parts.push(part(len, -SUNK, height, thick, 0));
  else {
    const capTop = height - trim, capBottom = capTop - CAP_H;
    parts.push(part(len, -SUNK, capBottom, thick, 0));
    parts.push(part(len, capBottom, capTop, (CAP_W * thick) / CONFIG.WALL_T - 2 * trim, 1));
    parts.push(part(len - 2 * PLINTH_END_GAP, 0, PLINTH_H - trim, thick + 2 * PLINTH_OUT - 2 * trim, 2));
  }
  const g = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  for (const p of parts) if (p !== g) p.dispose();
  mapMetres(g);
  return g;
}

/**
 * Any wall-like geometry made to wear the maze's stone: the same UVs as a wall's (metres, each face flat) and `aPart` 0 on
 * every vertex (no cap and no plinth: a gate, a door or a lock is flush wherever it slides, SR-6). Done in place, no vertex
 * moved; returns `g`.
 */
export function pieceGeo<G extends THREE.BufferGeometry>(g: G): G {
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  mapMetres(g);
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
  return g;
}

/** Every rock fits in a sphere this big about its origin (the mockup's noise pushes a vertex out by at most 1 + lump, 1.22; the
 * cuts and the squash only pull in). In practice a rock reaches about 1.14 across and 0.94 up, so this is the safe size. */
export const ROCK_RADIUS = 1.22;

/**
 * The mockup's rockGeo(seed, 0.85, 0.22, 1, 6): an icosahedron of 80 triangles pushed about by noise, cut by six planes and a
 * flat bed to lie on, squashed to 0.85 high, with smooth normals and UVs box-projected per triangle (no smearing).
 *
 * Its origin is the lump's CENTRE, not the floor, and its size is within ROCK_RADIUS of it (never "radius 1"). The flat bed it
 * lies on is below the origin by a distance that differs from seed to seed (about 0.26 to 0.42): it is `rockBed(geometry)`, in
 * the unscaled geometry's units, so a rock scaled by `s` stands on the floor with its origin `s · rockBed(g)` up, and its top is
 * `s · rockTop(g)` above that origin. Wall clearance, rubble sizes and burrow clearance use ROCK_RADIUS · s from the origin.
 */
export function rockGeo(seed: number): THREE.BufferGeometry {
  const flat = 0.85, lump = 0.22, cuts = 6;
  const g0 = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv'));
  const p0 = g0.getAttribute('position');
  const R = mulberry32(seed * 7 + 1), planes: [THREE.Vector3, number][] = [], v = new THREE.Vector3();
  for (let k = 0; k < cuts; k++) planes.push([new THREE.Vector3(R() - 0.5, (R() - 0.5) * 1.4, R() - 0.5).normalize(), 0.42 + R() * 0.4]);
  planes.push([new THREE.Vector3(0, -1, 0), 0.3 + R() * 0.2]); // a flat bed to lie on
  for (let i = 0; i < p0.count; i++) {
    const x = p0.getX(i), y = p0.getY(i), z = p0.getZ(i);
    const n = noise3(x * 1.6 + seed, y * 1.6, z * 1.6, seed) * 0.7 + noise3(x * 4 + seed, y * 4, z * 4, seed + 1) * 0.3;
    const s = 1 + (n - 0.5) * 2 * lump;
    v.set(x * s, y * s, z * s);
    for (const [pn, d] of planes) {
      const e = v.dot(pn) - d;
      if (e > 0) v.addScaledVector(pn, -e);
    }
    p0.setXYZ(i, v.x, v.y * flat, v.z);
  }
  g0.computeVertexNormals();
  const g = g0.toNonIndexed();
  g0.dispose();
  const p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let t = 0; t < p.count; t += 3) {
    a.fromBufferAttribute(p, t);
    b.fromBufferAttribute(p, t + 1);
    c.fromBufferAttribute(p, t + 2);
    fn.crossVectors(b.sub(a), c.sub(a)).normalize();
    const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
    for (let k = 0; k < 3; k++) {
      const x = p.getX(t + k), y = p.getY(t + k), z = p.getZ(t + k);
      const [u, w] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
      uv[2 * (t + k)] = u * 0.45 + seed * 0.13;
      uv[2 * (t + k) + 1] = w * 0.45;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingBox();
  g.userData.rockBed = -g.boundingBox!.min.y;
  g.userData.rockTop = g.boundingBox!.max.y;
  return g;
}

/** How far below its origin the rock `g` (a rockGeo's geometry or a clone of it) has its flat bed, unscaled: always positive. */
export const rockBed = (g: THREE.BufferGeometry): number => g.userData.rockBed as number;
/** How far above its origin the rock `g`'s top is, unscaled. */
export const rockTop = (g: THREE.BufferGeometry): number => g.userData.rockTop as number;

/**
 * The mockup's chunkyBox on a RoundedBoxGeometry(1, 1, 1, 1, 0.035) (108 triangles): a unit stone, its corners rounded, its
 * faces and edges chipped by noise along the normals, seeded.
 */
export function chunkyBox(seed: number): THREE.BufferGeometry {
  const amt = 0.012;
  const g = new RoundedBoxGeometry(1, 1, 1, 1, 0.035), p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (noise3(x * 3.1 + seed, y * 3.1, z * 3.1, seed) - 0.5) * 2 * amt + (noise3(x * 9 + seed, y * 9, z * 9, seed + 1) - 0.5) * amt * 0.6;
    const edge = Math.max(0, Math.abs(x) + Math.abs(y) + Math.abs(z) - 1.1), d = k - edge * 0.03;
    // Knock a corner off each outward face. Shear every copy of the corner together
    // so the bevel remains watertight without subdividing the stones.
    const corner = y > 0 && x * z * (seed % 2 ? 1 : -1) > 0;
    const chip = corner ? 0.065 + 0.45 * Math.max(0, Math.abs(x) + Math.abs(z) - 0.93) : 0;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d - chip, z + n.getZ(i) * d);
  }
  g.computeVertexNormals();
  return g;
}

const BLADES = 6;
const FAN = (Math.PI * 2) / BLADES;

/**
 * One grass blade of the mockup (4 segments: a tapering strip bent forward, 7 triangles, a tip), `aT` 0 at the root to 1 at
 * the tip for the wind, a grey `color` ramp for the tone, its normal tilted up and forward, turned `yaw` about the root.
 */
function pushBlade(pos: number[], at: number[], col: number[], nrm: number[], idx: number[], yaw: number): void {
  const segs = 4, w0 = 0.022, bend = 0.18, base = pos.length / 3, c = Math.cos(yaw), s = Math.sin(yaw);
  const put = (x: number, y: number, z: number): void => { pos.push(x * c + z * s, y, -x * s + z * c); nrm.push(0.34 * s, 0.94, 0.34 * c); };
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = w0 * Math.pow(1 - t, 0.85) * (i === segs ? 0 : 1), z = bend * t * t, ramp = 0.32 + (1 - 0.32) * Math.pow(t, 0.8);
    if (i < segs) { put(-w / 2, t, z); put(w / 2, t, z); at.push(t, t); col.push(ramp, ramp, ramp, ramp, ramp, ramp); }
    else { put(0, t, z); at.push(t); col.push(ramp, ramp, ramp); }
    const a = base + i * 2;
    if (i < segs - 1) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else if (i === segs - 1) idx.push(a, a + 1, a + 2);
  }
}

/** A tuft of grass: six of the mockup's blades fanned from one root (42 triangles), attributes `aT` and `color`. */
export function tuftGeo(): THREE.BufferGeometry {
  const pos: number[] = [], at: number[] = [], col: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let k = 0; k < BLADES; k++) pushBlade(pos, at, col, nrm, idx, k * FAN);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  return g;
}

/**
 * A plant: six cards fanned from one root, each arched over as the mockup's frond (rising along +z and bending down, 0.32 m
 * wide) in 4 segments, 48 triangles. uv is 0..1 over a card, u across and v from its tip (0) to its base (1).
 *
 * A card's geometry carries the card texture's own row order: the sets are painted row 0 first and uploaded unflipped
 * (flipY false), so row 0, the top of the painted card (a fern's tip), is at v 0.
 */
export function plantGeo(): THREE.BufferGeometry {
  const segs = 4, half = 0.5 * 0.32, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let k = 0; k < BLADES; k++) {
    const yaw = k * FAN, c = Math.cos(yaw), s = Math.sin(yaw), base = pos.length / 3;
    let y = 0, z = 0, ang = 1.3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      for (const x of [-half, half]) pos.push(x * c + z * s, y, -x * s + z * c);
      uv.push(0, 1 - t, 1, 1 - t); // the tip at v 0: the card's row 0
      if (i < segs) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      y += Math.sin(ang) / segs;
      z += Math.cos(ang) / segs;
      ang -= 1.9 / segs;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * A unit quad facing +z, u across (0 on the left) and v down from its top edge (0) to its foot (1): its origin at the bottom
 * centre, or, with `top`, at the top centre, hanging down. Two triangles.
 *
 * v carries the card texture's own row order, as plantGeo's does: the sets are painted row 0 first and uploaded unflipped
 * (a DataTexture, flipY false), so row 0, the top of the painted card (a curtain's hanging edge), is at the drawn card's top.
 */
export function cardGeo(top = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1).translate(0, top ? -0.5 : 0.5, 0), uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); // PlaneGeometry's v runs up: the card's top at v 0
  return g;
}
