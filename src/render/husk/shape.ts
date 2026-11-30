import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CORE_AT, CORE_R, TILE_ROOT, TILE_STONE, type V3 } from './pure/frame';
import { JOINT_LEN, PART, type Part } from './pure/joints';

// The Husk's figure, look C ("Cracked monolith"): the approved motion mockup's huskC (docs/superpowers/specs/2026-11-29-
// husk-motion/mockup-motion.html, re-rigged from mockup-husks.html into 13 rigid parts), ported vertex for vertex.
// Every piece goes into a named part (pure/joints.ts JOINTS) and ends with position, normal, uv and aPart, its part's index:
// the stone is one merged mesh and the root another, authored in figure rest space, and each vertex moves with its part's
// joint in the shader (materials.ts). The roots no longer creep: the motion mockup cut the floor-reaching ones short (the
// feet's go with the feet, the back's tendrils hang) and split the leg and arm roots at the knee and the elbow.
// Pure of the game: no randomness (the mockup's seeds stay, `sd` from 500), nothing here reads the clock.

// ---- Small maths (the mockup's, as written) ------------------------------------------------------------------------

function mulberry32(a: number): () => number { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash2(x: number, y: number, s: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function noise3(x: number, y: number, z: number, s = 1): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const h = (a: number, b: number, c: number) => hash2(xi + a + Math.imul(zi + c, 1619), yi + b + Math.imul(zi + c, 31337), s);
  const x00 = mix(h(0, 0, 0), h(1, 0, 0), u), x10 = mix(h(0, 1, 0), h(1, 1, 0), u);
  const x01 = mix(h(0, 0, 1), h(1, 0, 1), u), x11 = mix(h(0, 1, 1), h(1, 1, 1), u);
  return mix(mix(x00, x10, v), mix(x01, x11, v), w);
}

const v3 = (a: V3 | number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const TAU = 2 * Math.PI;

// ---- Geometry: every part ends with position, normal, uv and aPart (its JOINTS index: the joint it moves with)

function tidy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  return g;
}
/** The mockup's Parts: each piece goes into a named part; the stone's pieces are one mesh and the root's another, each vertex marked with its part. */
class Parts {
  stone: THREE.BufferGeometry[] = [];
  root: THREE.BufferGeometry[] = [];
  add(kind: 'stone' | 'root', part: Part, g: THREE.BufferGeometry): THREE.BufferGeometry {
    g = tidy(g);
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(PART[part]), 1));
    this[kind].push(g); return g;
  }
  build(): { stone: THREE.BufferGeometry; root: THREE.BufferGeometry } {
    const stone = mergeGeometries(this.stone), root = mergeGeometries(this.root);
    for (const g of [stone, root]) g.computeBoundingSphere();
    return { stone, root };
  }
}

interface TubeOpts { radial?: number; perM?: number; lump?: number; freq?: number; seed?: number; taper?: number; knots?: number }
interface MassOpts {
  w: number; h: number; d: number; r?: number; seg?: number[]; lump?: number; freq?: number; seed?: number; cuts?: number; cutZ?: number;
  cutK?: number[]; warp?: ((v: THREE.Vector3) => void) | null; uv?: 'cyl' | 'planar'; tile?: number;
}
interface BlobOpts {
  rx: number; ry: number; rz: number; detail?: number; lump?: number; freq?: number; seed?: number; cuts?: number; cutK?: number[]; taper?: number; tile?: number;
}

/** A root: a lumpy tube along a curve through `pts`, radius r0 to r1, with knots. UVs: round it and along it, in metres. */
function tube(pts: number[][], r0: number, r1: number, o: TubeOpts = {}): THREE.BufferGeometry {
  const { radial = 6, perM = 15, lump = 0.18, freq = 11, seed = 1, taper = 1, knots = 1 } = o;
  const curve = new THREE.CatmullRomCurve3(pts.map(v3), false, 'centripetal');
  const L = curve.getLength(), segs = Math.max(2, Math.ceil(L * perM)), fr = curve.computeFrenetFrames(segs, false);
  const wrapsU = Math.max(1, Math.round((2 * Math.PI * (r0 + r1) * 0.5) / TILE_ROOT));
  const R = mulberry32(seed * 31 + 7), kn = Array.from({ length: knots }, () => [0.15 + R() * 0.7, 0.18 + R() * 0.3]);
  const pos = [], uv = [], idx = [], P = new THREE.Vector3(), D = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; curve.getPointAt(t, P);
    const N = fr.normals[i], B = fr.binormals[i];
    let r = r0 + (r1 - r0) * Math.pow(t, taper);
    for (const [kt, ka] of kn) r *= 1 + ka * Math.exp(-((((t - kt) * L) / (r0 * 1.6 + 0.01)) ** 2));
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      D.copy(N).multiplyScalar(-Math.cos(a)).addScaledVector(B, Math.sin(a));
      const n = noise3(P.x * freq + D.x * 1.4, P.y * freq + D.y * 1.4, P.z * freq + D.z * 1.4, seed);
      const rr = r * (1 + (n - 0.5) * 2 * lump);
      pos.push(P.x + D.x * rr, P.y + D.y * rr, P.z + D.z * rr);
      uv.push((j / radial) * wrapsU, (t * L) / TILE_ROOT + seed * 0.37);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.attributes.normal; // weld the seam's normals
  for (let i = 0; i <= segs; i++) {
    const a = i * (radial + 1), b = a + radial, x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b), l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
/** A closed-ish loop of root round an axis: centre c, radii [rx, rz], from y0 to y1 over `turns` turns. */
function helix(c: number[], rx: number, rz: number, y0: number, y1: number, turns: number, r: number, o: TubeOpts & { ph?: number } = {}): THREE.BufferGeometry {
  const pts = [], n = Math.max(10, Math.ceil(turns * 14)), ph = o.ph || 0;
  for (let i = 0; i <= n; i++) { const t = i / n, a = ph + t * turns * Math.PI * 2; pts.push([c[0] + Math.sin(a) * rx, y0 + (y1 - y0) * t, c[2] - Math.cos(a) * rz]); }
  return tube(pts, r, r * 0.8, { radial: 5, lump: 0.25, ...o });
}

/** UVs in metres: 'cyl' wraps round local y (seam at the back, a whole number of tiles round), 'planar' looks down z. */
function massUV(g: THREE.BufferGeometry, mode: 'cyl' | 'planar', sx: number, sz: number, tile: number, seed: number): void {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2), ou = (seed * 0.137) % 1, ov = (seed * 0.291) % 1;
  const per = 2 * Math.PI * Math.sqrt((sx * sx + sz * sz) / 2), nU = Math.max(1, Math.round(per / tile));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv[2 * i] = mode === 'planar' ? x / tile + ou : (Math.atan2(x / sx, -z / sz) / (2 * Math.PI) + 0.5) * nU + ou;
    uv[2 * i + 1] = y / tile + ov;
  }
  if (mode !== 'planar') for (let t = 0; t < p.count; t += 3) { // a triangle across the seam: unwrap it
    const a = uv[2 * t], b = uv[2 * t + 2], c = uv[2 * t + 4];
    if (Math.max(a, b, c) - Math.min(a, b, c) > nU / 2) for (let k = 0; k < 3; k++) if (uv[2 * (t + k)] < ou + nU / 2) uv[2 * (t + k)] += nU;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
/** A rounded, chipped, lumpy block w × h × d; `cuts` cleave flat fractures off it (`cutZ` 0 keeps them to its outline). */
function mass({ w, h, d, r = 0.03, seg = [3, 6, 2], lump = 0.01, freq = 6, seed = 1, cuts = 0, cutZ = 1, cutK = [0.72, 0.92], warp = null, uv = 'cyl', tile = TILE_STONE }: MassOpts): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1, seg[0], seg[1], seg[2]); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
  const p = g.attributes.position, hx = w / 2, hy = h / 2, hz = d / 2, R = mulberry32(seed * 13 + 5), planes: [THREE.Vector3, number][] = [];
  r = Math.min(r, hx * 0.95, hy * 0.95, hz * 0.95);
  for (let k = 0; k < cuts; k++) {
    const n = new THREE.Vector3(R() - 0.5, R() - 0.5, (R() - 0.5) * cutZ).normalize();
    planes.push([n, (Math.abs(n.x) * hx + Math.abs(n.y) * hy + Math.abs(n.z) * hz) * (cutK[0] + R() * (cutK[1] - cutK[0]))]);
  }
  const v = new THREE.Vector3(), q = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) * w, p.getY(i) * h, p.getZ(i) * d);
    q.set(Math.min(hx - r, Math.max(r - hx, v.x)), Math.min(hy - r, Math.max(r - hy, v.y)), Math.min(hz - r, Math.max(r - hz, v.z)));
    dir.subVectors(v, q); const l = dir.length();
    if (l > 1e-7) { dir.divideScalar(l); v.copy(q).addScaledVector(dir, r); }
    const n1 = noise3(v.x * freq + seed, v.y * freq, v.z * freq, seed) - 0.5, n2 = noise3(v.x * freq * 3.1, v.y * freq * 3.1 + seed, v.z * freq * 3.1, seed + 1) - 0.5;
    v.addScaledVector(dir, (n1 * 2 + n2 * 0.8) * lump);
    for (const [pn, d0] of planes) { const e = v.dot(pn) - d0; if (e > 0) v.addScaledVector(pn, -e); }
    if (warp) warp(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); g = g.toNonIndexed(); massUV(g, uv, hx, hz, tile, seed);
  return g;
}
/** A lumpy stone: an icosphere pushed about by noise, cleaved by `cuts` planes, tapering to `taper` at its top. */
function blob({ rx, ry, rz, detail = 2, lump = 0.15, freq = 1.6, seed = 1, cuts = 0, cutK = [0.55, 0.9], taper = 1, tile = TILE_STONE }: BlobOpts): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1, detail); ico.deleteAttribute('normal'); ico.deleteAttribute('uv');
  let g: THREE.BufferGeometry = mergeVertices(ico);
  const p = g.attributes.position, R = mulberry32(seed * 7 + 1), planes: [THREE.Vector3, number][] = [], v = new THREE.Vector3();
  for (let k = 0; k < cuts; k++) planes.push([new THREE.Vector3(R() - 0.5, (R() - 0.5) * 1.2, R() - 0.5).normalize(), cutK[0] + R() * (cutK[1] - cutK[0])]);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = noise3(x * freq + seed, y * freq, z * freq, seed) * 0.7 + noise3(x * freq * 2.7 + seed, y * freq * 2.7, z * freq * 2.7, seed + 1) * 0.3;
    const s = 1 + (n - 0.5) * 2 * lump; v.set(x * s, y * s, z * s);
    for (const [pn, d0] of planes) { const e = v.dot(pn) - d0; if (e > 0) v.addScaledVector(pn, -e); }
    const tp = mix(1, taper, clamp01((v.y + 1) / 2));
    p.setXYZ(i, v.x * rx * tp, v.y * ry, v.z * rz * tp);
  }
  g.computeVertexNormals(); g = g.toNonIndexed(); massUV(g, 'cyl', rx, rz, tile, seed);
  return g;
}
/** Places g with its local +y along `up` and its face (local -z) toward `face`, at `pos`. */
function orient(g: THREE.BufferGeometry, pos: number[], up: number[] = [0, 1, 0], face: number[] = [0, 0, -1]): THREE.BufferGeometry {
  const y = v3(up).normalize(), z = v3(face).multiplyScalar(-1);
  z.addScaledVector(y, -z.dot(y)); if (z.lengthSq() < 1e-6) z.set(1, 0, 0).addScaledVector(y, -y.x);
  z.normalize(); const x = new THREE.Vector3().crossVectors(y, z);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos[0], pos[1], pos[2]));
}
/** A shard of stone from `base` along `dir`, `len` long. */
function shard(base: number[], dir: number[], len: number, wid: number, seed: number, o: { flat?: number; cuts?: number; taper?: number; face?: number[] } = {}): THREE.BufferGeometry {
  const d = v3(dir).normalize(), c = v3(base).addScaledVector(d, len * 0.5);
  return orient(blob({ rx: wid, ry: len / 2, rz: wid * (o.flat ?? 0.7), detail: 1, lump: 0.12, seed, cuts: o.cuts ?? 6, cutK: [0.45, 0.85], taper: o.taper ?? 0.18 }),
    c.toArray(), d.toArray(), o.face || [d.z * 0.3 + 0.01, 0, -1]);
}


/** C, the cracked monolith: the motion mockup's huskC, each piece in its part (the seeds run on from 500 as its do). */
function huskC(): { stone: THREE.BufferGeometry; root: THREE.BufferGeometry } {
  const P = new Parts(); let sd = 500;
  const S = (part: Part, g: THREE.BufferGeometry) => P.add('stone', part, g), Rt = (part: Part, g: THREE.BufferGeometry) => P.add('root', part, g);
  // The torso: one tall slab narrowing to the waist, hunched a little, the core sunk in a broken hollow in its chest.
  const TY = 1.555, TH = 0.93;
  S('torso', orient(mass({ w: 0.46, h: TH, d: 0.26, r: 0.05, seg: [8, 16, 4], lump: 0.018, freq: 7, seed: sd++, cuts: 5, cutK: [0.8, 0.95],
    warp: (v) => {
      const t = clamp01((v.y + TH / 2) / TH); v.x *= 0.7 + 0.3 * smooth(0, 0.75, t); v.z *= 0.86 + 0.14 * t;
      v.z -= 0.05 * t * t;
      const cx = v.x, cy = v.y - (CORE_AT[1] - TY), dc = Math.hypot(cx, cy);
      if (v.z < 0 && dc < 0.15) v.z += (0.15 - dc) * 0.85 * smooth(0, 0.1, -v.z);
    } }), [0, TY, 0.0]));
  for (const s of [-1, 1]) {
    const X = s < 0 ? 'L' : 'R';
    S('torso', orient(blob({ rx: 0.11, ry: 0.085, rz: 0.12, seed: sd++, cuts: 3 }), [s * 0.25, 1.98, -0.01]));
    // Arms: stone upper arm and elbow; forearm, wrist stone and three long stone fingers.
    S(`upper${X}`, orient(mass({ w: 0.1, h: 0.6, d: 0.105, r: 0.03, seg: [2, 6, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.29, 1.62, 0.02], [s * 0.06, 1, -0.02]));
    S(`upper${X}`, orient(blob({ rx: 0.065, ry: 0.06, rz: 0.065, seed: sd++, cuts: 3 }), [s * 0.31, 1.29, 0.03]));
    S(`fore${X}`, orient(mass({ w: 0.085, h: 0.62, d: 0.09, r: 0.028, seg: [2, 6, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.305, 0.94, -0.01], [s * -0.03, 1, 0.1]));
    S(`fore${X}`, orient(blob({ rx: 0.055, ry: 0.05, rz: 0.065, seed: sd++, cuts: 3 }), [s * 0.295, 0.6, -0.05]));
    for (let k = 0; k < 3; k++) S(`fore${X}`, shard([s * 0.295, 0.58, -0.05], [s * (-0.15 + k * 0.15), -1, -0.1 + 0.08 * (k % 2)], 0.32, 0.022, sd++, { taper: 0.3, cuts: 4 }));
    // Legs: stone thigh with the knee stone; shin; foot stone.
    S(`thigh${X}`, orient(mass({ w: 0.13, h: 0.46, d: 0.14, r: 0.035, seg: [2, 5, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.12, 0.8, -0.01], [s * -0.03, 1, 0.05]));
    S(`thigh${X}`, orient(blob({ rx: 0.07, ry: 0.065, rz: 0.07, seed: sd++, cuts: 3 }), [s * 0.125, 0.56, -0.04]));
    S(`shin${X}`, orient(mass({ w: 0.11, h: 0.48, d: 0.12, r: 0.03, seg: [2, 5, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.12, 0.3, 0.0]));
    S(`foot${X}`, orient(mass({ w: 0.12, h: 0.075, d: 0.25, r: 0.03, seg: [2, 1, 3], lump: 0.006, seed: sd++, cuts: 2 }), [s * 0.115, 0.038, -0.05]));
    // The two roots climbing each leg, cut at the knee: the shin keeps the lower turns, the thigh the upper.
    const c = [s * 0.12, 0, -0.005], ph1 = s, ph2 = s + 2.6;
    Rt(`shin${X}`, helix(c, 0.085, 0.09, 0.0, 0.54, 2.4 * 0.514, 0.02, { seed: sd++, ph: ph1 }));
    Rt(`thigh${X}`, helix(c, 0.085, 0.09, 0.58, 1.05, 2.4 * 0.448, 0.02, { seed: sd++, ph: ph1 + 2.4 * 0.552 * TAU }));
    Rt(`shin${X}`, helix(c, 0.09, 0.085, 0.0, 0.54, 1.7 * 0.771, 0.016, { seed: sd++, ph: ph2 }));
    Rt(`thigh${X}`, helix(c, 0.09, 0.085, 0.58, 0.7, 1.7 * 0.171, 0.016, { seed: sd++, ph: ph2 + 1.7 * 0.829 * TAU }));
    // The root spiralling down the arm, cut at the elbow.
    const armPt = (t: number) => { const a = t * Math.PI * 4.2 + 1, y = 1.95 - t * 1.25; return [s * (0.3 + Math.sin(a) * 0.065), y, 0.01 - Math.cos(a) * 0.065]; };
    const span = (t0: number, t1: number, n: number) => [...Array(n + 1)].map((_, i) => armPt(t0 + ((t1 - t0) * i) / n));
    Rt(`upper${X}`, tube(span(0, 0.5, 7), 0.016, 0.014, { seed: sd++, radial: 5 }));
    Rt(`fore${X}`, tube(span(0.555, 1, 7), 0.014, 0.012, { seed: sd++, radial: 5 }));
    // Roots spreading from the foot, shortened so they go with it (they reached across the floor).
    for (const [ex, ez] of [[0.36, -0.32], [0.24, 0.3], [0.05, -0.46]]) Rt(`foot${X}`, tube([[s * 0.11, 0.06, -0.03], [s * (0.11 + ex * 0.16), 0.03, -0.03 + ez * 0.2], [s * (0.11 + ex * 0.36), 0.012, -0.03 + ez * 0.42]], 0.024, 0.005, { seed: sd++, radial: 5 }));
    // Two roots gripping the chest either side of the hollow, over the shoulder and down the back.
    Rt('torso', tube([[s * 0.17, 1.08, -0.1], [s * 0.2, 1.4, -0.14], [s * 0.13, 1.78, -0.155], [s * 0.1, 2.0, -0.06], [s * 0.1, 2.02, 0.08], [s * 0.15, 1.6, 0.15], [s * 0.12, 1.2, 0.13]], 0.022, 0.016, { seed: sd++, radial: 6 }));
  }
  S('pelvis', orient(mass({ w: 0.34, h: 0.17, d: 0.22, r: 0.04, seg: [3, 2, 2], lump: 0.008, seed: sd++, cuts: 2 }), [0, 1.07, 0.0]));
  S('head', orient(mass({ w: 0.1, h: 0.17, d: 0.1, r: 0.035, seg: [2, 2, 2], lump: 0.006, seed: sd++ }), [0, 2.09, 0.0]));
  // The head: a tall smooth stone, faces cleaved flat, leaning forward.
  S('head', orient(blob({ rx: 0.11, ry: 0.205, rz: 0.13, detail: 3, lump: 0.05, freq: 1.3, seed: sd++, cuts: 3, cutK: [0.8, 0.93] }), [0, 2.38, -0.05], [0, 1, -0.15], [0, -0.05, -1]));
  Rt('torso', helix([0, 0, 0.0], 0.2, 0.15, 1.14, 1.2, 1.05, 0.02, { seed: sd++ }));
  // Tendrils off the back (they ran to the floor; now they hang).
  for (const [x0, y0, x1] of [[-0.1, 1.25, -0.35], [0.08, 1.5, 0.3]]) Rt('torso', tube([[x0, y0, 0.13], [x0 + (x1 - x0) * 0.3, y0 - 0.2, 0.26], [x0 + (x1 - x0) * 0.5, y0 - 0.42, 0.3]], 0.026, 0.006, { seed: sd++, radial: 5 }));
  return P.build();
}

// ---- The rag: what each Husk wears of its person's (stage 4) ----------------------------------------------------------

/** The rag's triangles: the ring's 24 and the tail's 6. */
export const RAG_TRIANGLES = 30;

/**
 * The rag round the neck, every vertex on the torso (it moves with the chest): an open ring (radius 0.15 at the top, 0.19
 * at the bottom, 0.12 m high, 12 segments) at (0, 2.0, −0.05), and a tail 0.07 × 0.32 m hanging down the back from y 1.98,
 * at x 0.05, z 0.15, facing +z. Position, normal and aPart only, unindexed. The herd tints it per Husk (instance colour).
 */
function rag(): THREE.BufferGeometry {
  const ring = new THREE.CylinderGeometry(0.15, 0.19, 0.12, 12, 1, true).translate(0, 2.0, -0.05);
  const tail = new THREE.PlaneGeometry(0.07, 0.32, 1, 3).translate(0.05, 1.98 - 0.16, 0.15);
  const pieces = [ring, tail].map((g) => {
    const o = g.toNonIndexed();
    o.deleteAttribute('uv');
    o.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(o.attributes.position.count).fill(PART.torso), 1));
    return o;
  });
  const g = mergeGeometries(pieces);
  g.computeBoundingSphere();
  return g;
}

// ---- The figure -----------------------------------------------------------------------------------------------------

export interface HuskShape {
  /** position, normal (figure rest space), uv (metres), aPart float: the part each vertex moves with (pure/joints.ts PART). */
  readonly stone: THREE.BufferGeometry;
  readonly root: THREE.BufferGeometry;
  /** IcosahedronGeometry(CORE_R, 2) moved to CORE_AT: 180 triangles (the mockup's label said 320; it is wrong). */
  readonly core: THREE.BufferGeometry;
  /** PlaneGeometry(1, 1): 2 triangles; the halo's shader places it at the core, toward the eye. */
  readonly halo: THREE.BufferGeometry;
  /** The rag round the neck (stage 4): RAG_TRIANGLES, position, normal and aPart (all the torso's), in its person's colour. */
  readonly rag: THREE.BufferGeometry;
}

let built: HuskShape | null = null;
let spheres: Float32Array | null = null;

/** The mockup's UVs are in tile units; ours are metres (Surfaces' sets repeat once per UV metre). */
function toMetres(g: THREE.BufferGeometry, tile: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute, a = uv.array as Float32Array;
  for (let i = 0; i < a.length; i++) a[i] *= tile;
  uv.needsUpdate = true;
  return g;
}

/**
 * Built on the first call; the same object after (the session's). Never dispose these geometries: each herd's own
 * geometries hold their attribute objects, so the vertices go up once a session (herd.ts). A herd disposed frees those
 * buffers on the GPU, and the next herd's draw puts them back.
 */
export function huskShape(): HuskShape {
  if (built) return built;
  const { stone, root } = huskC();
  const core = new THREE.IcosahedronGeometry(CORE_R, 2);
  core.translate(CORE_AT[0], CORE_AT[1], CORE_AT[2]);
  built = { stone: toMetres(stone, TILE_STONE), root: toMetres(root, TILE_ROOT), core, halo: new THREE.PlaneGeometry(1, 1), rag: rag() };
  return built;
}

/**
 * Each of the 13 parts' bounding sphere in figure rest space, four floats a part in JOINTS' order: its centre (the middle
 * of its stone's and root's box) and its radius (the farthest of their vertices from it); the torso's holds the core's
 * sphere too. What the herd's floor cull reads under a pose (a part's sphere goes where its transform puts the centre).
 * Built on the first call from the session's shape; the same array after.
 */
export function huskSpheres(): Float32Array {
  if (spheres) return spheres;
  const shape = huskShape(), lo = new Float64Array(JOINT_LEN * 3).fill(Infinity), hi = new Float64Array(JOINT_LEN * 3).fill(-Infinity);
  const each = (fn: (k: number, x: number, y: number, z: number) => void): void => {
    for (const g of [shape.stone, shape.root]) {
      const p = g.getAttribute('position'), a = g.getAttribute('aPart');
      for (let i = 0; i < p.count; i++) fn(a.getX(i), p.getX(i), p.getY(i), p.getZ(i));
    }
  };
  each((k, x, y, z) => {
    const o = k * 3;
    lo[o] = Math.min(lo[o], x); lo[o + 1] = Math.min(lo[o + 1], y); lo[o + 2] = Math.min(lo[o + 2], z);
    hi[o] = Math.max(hi[o], x); hi[o + 1] = Math.max(hi[o + 1], y); hi[o + 2] = Math.max(hi[o + 2], z);
  });
  const out = new Float32Array(JOINT_LEN * 4), r = new Float64Array(JOINT_LEN);
  for (let k = 0; k < JOINT_LEN; k++) for (let c = 0; c < 3; c++) out[k * 4 + c] = (lo[k * 3 + c] + hi[k * 3 + c]) / 2;
  const far = (k: number, x: number, y: number, z: number, more: number): void => {
    const dx = x - out[k * 4], dy = y - out[k * 4 + 1], dz = z - out[k * 4 + 2];
    r[k] = Math.max(r[k], Math.sqrt(dx * dx + dy * dy + dz * dz) + more);
  };
  each((k, x, y, z) => far(k, x, y, z, 0));
  far(PART.torso, CORE_AT[0], CORE_AT[1], CORE_AT[2], CORE_R); // the core's sphere, in the torso's
  for (let k = 0; k < JOINT_LEN; k++) out[k * 4 + 3] = r[k] * (1 + 1e-6) + 1e-6; // float32's rounding of the centre: never short
  spheres = out;
  return out;
}
