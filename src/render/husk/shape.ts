import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CORE_AT, CORE_R, NECK_Y, SH_Y, TILE_ROOT, TILE_STONE, type V3 } from './pure/frame';

// The Husk's figure, look C ("Cracked monolith"): the approved mockup's geometry, ported vertex for vertex.
// Every part ends with position, normal, uv and aRig; the stone is one merged mesh and the root another.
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

// ---- Geometry: every part ends with position, normal, uv and aRig (part: 0 body, ±1 arm, 2 head; weight; creep; phase)

function tidy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aT'].includes(k)) g.deleteAttribute(k);
  return g;
}
/** A rig's per-vertex function: (x, y, z, creep t) to the aRig vec4 [part, weight, creep, phase]. */
type Rig = (x: number, y: number, z: number, t: number) => readonly [number, number, number, number];
class Parts {
  stone: THREE.BufferGeometry[] = [];
  root: THREE.BufferGeometry[] = [];
  add(kind: 'stone' | 'root', g: THREE.BufferGeometry, rig: Rig | null = null): THREE.BufferGeometry {
    g = tidy(g); const p = g.attributes.position, t = g.attributes.aT, a = new Float32Array(p.count * 4);
    if (rig) for (let i = 0; i < p.count; i++) { const r = rig(p.getX(i), p.getY(i), p.getZ(i), t ? t.getX(i) : 0); if (r) a.set(r, i * 4); }
    g.setAttribute('aRig', new THREE.BufferAttribute(a, 4)); if (t) g.deleteAttribute('aT');
    this[kind].push(g); return g;
  }
  build(): { stone: THREE.BufferGeometry; root: THREE.BufferGeometry } {
    const stone = mergeGeometries(this.stone), root = mergeGeometries(this.root);
    for (const g of [stone, root]) g.computeBoundingSphere();
    return { stone, root };
  }
}
const ARM = (s: number): Rig => (_x, y) => [s, clamp01((SH_Y + 0.02 - y) / 0.18), 0, 0];
const HEAD = (): Rig => (_x, y) => [2, clamp01((y - NECK_Y + 0.02) / 0.1), 0, 0];
const CREEP = (ph: number): Rig => (_x, _y, _z, t) => [0, 0, t, ph];
const ARM_CREEP = (s: number, ph: number): Rig => (_x, y, _z, t) => [s, clamp01((SH_Y + 0.02 - y) / 0.18), t * 0.5, ph];

interface TubeOpts { radial?: number; perM?: number; lump?: number; freq?: number; seed?: number; taper?: number; knots?: number }
interface MassOpts {
  w: number; h: number; d: number; r?: number; seg?: number[]; lump?: number; freq?: number; seed?: number; cuts?: number; cutZ?: number;
  cutK?: number[]; warp?: ((v: THREE.Vector3) => void) | null; uv?: 'cyl' | 'planar'; tile?: number;
}
interface PlateOpts { seed?: number; curve?: number; cuts?: number; lump?: number; seg?: number[]; bend?: number }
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
  const pos = [], uv = [], ts = [], idx = [], P = new THREE.Vector3(), D = new THREE.Vector3();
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
      uv.push((j / radial) * wrapsU, (t * L) / TILE_ROOT + seed * 0.37); ts.push(t);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1)); g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.attributes.normal; // weld the seam's normals
  for (let i = 0; i <= segs; i++) {
    const a = i * (radial + 1), b = a + radial, x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b), l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
/** n roots twisting round a centre line (`turns` turns), `spread` m (or [from, to]) off it. */
function strands(center: number[][], n: number, spread: number | number[], turns: number, r0: number, r1: number, o: TubeOpts & { phase?: number } = {}): THREE.BufferGeometry[] {
  const curve = new THREE.CatmullRomCurve3(center.map(v3), false, 'centripetal');
  const K = Math.max(8, Math.ceil(curve.getLength() * 10)), fr = curve.computeFrenetFrames(K, false), out = [];
  const [s0, s1] = Array.isArray(spread) ? spread : [spread, spread];
  for (let k = 0; k < n; k++) {
    const pts = [];
    for (let i = 0; i <= K; i++) {
      const t = i / K, P = curve.getPointAt(t), th = (k / n) * Math.PI * 2 + turns * Math.PI * 2 * t + (o.phase || 0), s = s0 + (s1 - s0) * t;
      pts.push(P.addScaledVector(fr.normals[i], Math.cos(th) * s).addScaledVector(fr.binormals[i], Math.sin(th) * s).toArray());
    }
    out.push(tube(pts, r0 * (0.85 + 0.3 * hash2(k, n, 3)), r1, { ...o, seed: (o.seed || 1) + k * 7 }));
  }
  return out;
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
/** A stone plate: thin along z, its face toward -z, curved back at the edges, its outline chipped. */
function plate(w: number, h: number, d: number, { seed = 1, curve = 2, cuts = 3, lump = 0.005, seg = [4, 5, 1], bend = 0 }: PlateOpts = {}): THREE.BufferGeometry {
  return mass({ w, h, d, r: d * 0.45, seg, lump, freq: 8, seed, cuts, cutZ: 0, cutK: [0.8, 0.97], uv: 'planar',
    warp: (v: THREE.Vector3) => { v.z += curve * v.x * v.x + bend * v.y * v.y; } });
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


function huskC(): { stone: THREE.BufferGeometry; root: THREE.BufferGeometry } {
  const P = new Parts(); let sd = 500;
  const S = (g: THREE.BufferGeometry, rig?: Rig) => P.add('stone', g, rig), Rt = (g: THREE.BufferGeometry, rig?: Rig) => P.add('root', g, rig);
  // The torso: one tall slab narrowing to the waist, hunched a little, the core sunk in a broken hollow in its chest.
  const TY = 1.555, TH = 0.93;
  S(orient(mass({ w: 0.46, h: TH, d: 0.26, r: 0.05, seg: [8, 16, 4], lump: 0.018, freq: 7, seed: sd++, cuts: 5, cutK: [0.8, 0.95],
    warp: (v) => {
      const t = clamp01((v.y + TH / 2) / TH); v.x *= 0.7 + 0.3 * smooth(0, 0.75, t); v.z *= 0.86 + 0.14 * t;
      v.z -= 0.05 * t * t;
      const cx = v.x, cy = v.y - (CORE_AT[1] - TY), dc = Math.hypot(cx, cy);
      if (v.z < 0 && dc < 0.15) v.z += (0.15 - dc) * 0.85 * smooth(0, 0.1, -v.z);
    } }), [0, TY, 0.0]));
  for (const s of [-1, 1]) {
    S(orient(blob({ rx: 0.11, ry: 0.085, rz: 0.12, seed: sd++, cuts: 3 }), [s * 0.25, 1.98, -0.01]));
    // Arms: stone upper arm and forearm, an elbow, a wrist stone, three long stone fingers.
    S(orient(mass({ w: 0.1, h: 0.6, d: 0.105, r: 0.03, seg: [2, 6, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.29, 1.62, 0.02], [s * 0.06, 1, -0.02]), ARM(s));
    S(orient(blob({ rx: 0.065, ry: 0.06, rz: 0.065, seed: sd++, cuts: 3 }), [s * 0.31, 1.29, 0.03]), ARM(s));
    S(orient(mass({ w: 0.085, h: 0.62, d: 0.09, r: 0.028, seg: [2, 6, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.305, 0.94, -0.01], [s * -0.03, 1, 0.1]), ARM(s));
    S(orient(blob({ rx: 0.055, ry: 0.05, rz: 0.065, seed: sd++, cuts: 3 }), [s * 0.295, 0.6, -0.05]), ARM(s));
    for (let k = 0; k < 3; k++) S(shard([s * 0.295, 0.58, -0.05], [s * (-0.15 + k * 0.15), -1, -0.1 + 0.08 * (k % 2)], 0.32, 0.022, sd++, { taper: 0.3, cuts: 4 }), ARM(s));
    // Legs: stone thigh and shin, knee and foot stones.
    S(orient(mass({ w: 0.13, h: 0.46, d: 0.14, r: 0.035, seg: [2, 5, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.12, 0.8, -0.01], [s * -0.03, 1, 0.05]));
    S(orient(blob({ rx: 0.07, ry: 0.065, rz: 0.07, seed: sd++, cuts: 3 }), [s * 0.125, 0.56, -0.04]));
    S(orient(mass({ w: 0.11, h: 0.48, d: 0.12, r: 0.03, seg: [2, 5, 2], lump: 0.008, seed: sd++, cuts: 2 }), [s * 0.12, 0.3, 0.0]));
    S(orient(mass({ w: 0.12, h: 0.075, d: 0.25, r: 0.03, seg: [2, 1, 3], lump: 0.006, seed: sd++, cuts: 2 }), [s * 0.115, 0.038, -0.05]));
    // Roots climbing each leg from the floor, one spiralling down each arm, and roots spreading from the feet.
    Rt(helix([s * 0.12, 0, -0.005], 0.085, 0.09, 0.0, 1.05, 2.4, 0.02, { seed: sd++, ph: s }));
    Rt(helix([s * 0.12, 0, -0.005], 0.09, 0.085, 0.0, 0.7, 1.7, 0.016, { seed: sd++, ph: s + 2.6 }));
    Rt(tube([...Array(13)].map((_, i) => { const t = i / 12, a = t * Math.PI * 4.2 + 1, y = 1.95 - t * 1.25; return [s * (0.3 + Math.sin(a) * 0.065), y, 0.01 - Math.cos(a) * 0.065]; }), 0.016, 0.012, { seed: sd++, radial: 5 }), ARM(s));
    Rt(tube([[s * 0.31, 0.75, 0.0], [s * 0.38, 0.4, 0.15], [s * 0.45, 0.012, 0.36]], 0.013, 0.003, { seed: sd++, radial: 4 }), ARM_CREEP(s, sd * 0.11));
    for (const [ex, ez] of [[0.36, -0.32], [0.24, 0.3], [0.05, -0.46]]) Rt(tube([[s * 0.11, 0.06, -0.02], [s * (0.1 + ex * 0.35), 0.022, ez * 0.4], [s * ex, 0.01, ez]], 0.03, 0.005, { seed: sd++, radial: 5 }), CREEP(sd * 0.23));
    // Two roots gripping the chest either side of the hollow, over the shoulder and down the back.
    Rt(tube([[s * 0.17, 1.08, -0.1], [s * 0.2, 1.4, -0.14], [s * 0.13, 1.78, -0.155], [s * 0.1, 2.0, -0.06], [s * 0.1, 2.02, 0.08], [s * 0.15, 1.6, 0.15], [s * 0.12, 1.2, 0.13]], 0.022, 0.016, { seed: sd++, radial: 6 }));
  }
  S(orient(mass({ w: 0.34, h: 0.17, d: 0.22, r: 0.04, seg: [3, 2, 2], lump: 0.008, seed: sd++, cuts: 2 }), [0, 1.07, 0.0]));
  S(orient(mass({ w: 0.1, h: 0.17, d: 0.1, r: 0.035, seg: [2, 2, 2], lump: 0.006, seed: sd++ }), [0, 2.09, 0.0]));
  // The head: a tall smooth stone, faces cleaved flat, leaning forward.
  S(orient(blob({ rx: 0.11, ry: 0.205, rz: 0.13, detail: 3, lump: 0.05, freq: 1.3, seed: sd++, cuts: 3, cutK: [0.8, 0.93] }), [0, 2.38, -0.05], [0, 1, -0.15], [0, -0.05, -1]), HEAD());
  Rt(helix([0, 0, 0.0], 0.2, 0.15, 1.14, 1.2, 1.05, 0.02, { seed: sd++ }));
  for (const [x0, y0, x1, z1] of [[-0.1, 1.25, -0.35, 0.9], [0.08, 1.5, 0.3, 1.1]]) Rt(tube([[x0, y0, 0.13], [x0 + (x1 - x0) * 0.4, y0 * 0.45, 0.38], [x1, 0.012, z1]], 0.026, 0.005, { seed: sd++, radial: 5 }), CREEP(sd * 0.29));
  return P.build();
}

// ---- The figure -----------------------------------------------------------------------------------------------------

export interface HuskShape {
  /** position, normal, uv (metres), aRig vec4: part (0 body, ±1 an arm by its side, 2 the head), weight, creep t, phase. */
  readonly stone: THREE.BufferGeometry;
  readonly root: THREE.BufferGeometry;
  /** IcosahedronGeometry(CORE_R, 2) moved to CORE_AT: 180 triangles (the mockup's label said 320; it is wrong). */
  readonly core: THREE.BufferGeometry;
  /** PlaneGeometry(1, 1): 2 triangles; the halo's shader places it at the core, toward the eye. */
  readonly halo: THREE.BufferGeometry;
}

let built: HuskShape | null = null;

/** The mockup's UVs are in tile units; ours are metres (Surfaces' sets repeat once per UV metre). */
function toMetres(g: THREE.BufferGeometry, tile: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute, a = uv.array as Float32Array;
  for (let i = 0; i < a.length; i++) a[i] *= tile;
  uv.needsUpdate = true;
  return g;
}

/** Built on the first call; the same object after (the session's). */
export function huskShape(): HuskShape {
  if (built) return built;
  const { stone, root } = huskC();
  const core = new THREE.IcosahedronGeometry(CORE_R, 2);
  core.translate(CORE_AT[0], CORE_AT[1], CORE_AT[2]);
  built = { stone: toMetres(stone, TILE_STONE), root: toMetres(root, TILE_ROOT), core, halo: new THREE.PlaneGeometry(1, 1) };
  return built;
}
