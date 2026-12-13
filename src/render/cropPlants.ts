import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// The fields' plants as code-built shapes (base detail part 5): each one plant (or a bean pole's tuft of vine) standing
// on its foot at the origin, +y up, in metres, vertex-coloured, for the fields' instanced meshes (render/crops). Leaves
// are curved, cupped strips; the rounded things (a cabbage's head, a squash) are polyhedra given smooth normals. Every
// leaf's normal is pulled a little toward the sky, as the grass's are, so a leaf seen from below reads as a leaf in
// shade, not a black cut-out. None passes a few hundred triangles.
//
// The ripe cabbages, bean vines and squash are placeholders until their Tripo models are baked into the props file; the
// seedlings, weeds and stubble are code-built for good.

type Rgb = readonly [number, number, number];
const rgb = (hex: number): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const lerp = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A small mesh builder: vertices with colours, triangles, and a matrix for the part being added. */
export class Shape {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];
  /** Vertices whose normals are pulled toward the sky (leaves), by index. */
  private readonly soft: number[] = [];
  private m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();

  /** Parts added from now on are placed by `m` (a copy is kept). */
  at(m: THREE.Matrix4): this {
    this.m = m.clone();
    return this;
  }

  /** Back to no placing. */
  home(): this {
    this.m.identity();
    return this;
  }

  vert(x: number, y: number, z: number, c: Rgb, soft = false): number {
    this.v.set(x, y, z).applyMatrix4(this.m);
    this.pos.push(this.v.x, this.v.y, this.v.z);
    this.col.push(c[0], c[1], c[2]);
    const i = this.pos.length / 3 - 1;
    if (soft) this.soft.push(i);
    return i;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  /** `g` (three's), placed by the current matrix, in colour `c` (or by `paint`, from its local position), smooth. */
  solid(g: THREE.BufferGeometry, c: Rgb, paint?: (p: THREE.Vector3) => Rgb): void {
    const bare = g.clone();
    for (const name of Object.keys(bare.attributes)) if (name !== 'position') bare.deleteAttribute(name);
    const merged = mergeVertices(bare, 1e-5);
    const pos = merged.getAttribute('position'), index = merged.getIndex()!;
    const base = this.pos.length / 3, p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      this.vert(p.x, p.y, p.z, paint ? paint(p) : c);
    }
    for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    g.dispose();
    bare.dispose();
    merged.dispose();
  }

  /** Vertices added so far. */
  get vertexCount(): number {
    return this.pos.length / 3;
  }

  get triangles(): number {
    return this.idx.length / 3;
  }

  /** The shape as an indexed geometry: position, smooth normals (leaves' pulled `softUp` toward +y), colour. */
  geometry(softUp = 0.35): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const n = g.getAttribute('normal') as THREE.BufferAttribute, v = new THREE.Vector3();
    for (const i of this.soft) {
      v.fromBufferAttribute(n, i);
      if (v.y < 0) v.negate(); // a leaf's two faces share one normal, the sky's side
      v.lerp(UP, softUp).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** How a leaf is shaped: its length and width, how steeply it rises and how far it droops, how cupped it is. */
export interface LeafShape {
  len: number;
  width: number;
  /** Its angle up from the ground at its foot (rad), and how much that falls by its tip (rad). */
  rise: number;
  droop: number;
  /** The middle's dip under its edges, as a share of the half-width. */
  cup?: number;
  /** Segments along it. */
  segs?: number;
  /** Its outline: 'oval' (widest in the middle), 'heart' (widest near the foot), 'blade' (a grass blade), 'round'. */
  outline?: 'oval' | 'heart' | 'blade' | 'round';
  /** Colour at its foot and at its tip; its edges `edge` lighter. */
  foot: Rgb;
  tip: Rgb;
  edge?: number;
  /** A wavy edge's height (m), for a cabbage's or a squash's crinkled leaf. */
  wave?: number;
}

function widthAt(outline: LeafShape['outline'], t: number): number {
  switch (outline) {
    case 'heart': return Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.12)), 0.7) * (t < 0.06 ? t / 0.06 : 1);
    case 'blade': return 1 - t * 0.92;
    case 'round': return Math.pow(Math.sin(Math.PI * (0.08 + t * 0.9)), 0.5);
    default: return Math.pow(Math.sin(Math.PI * t), 0.75);
  }
}

/**
 * A leaf along +z from the origin, rising and drooping as `s` says, three vertices across (edge, middle, edge), its
 * middle dipped by the cup.
 */
export function leaf(sh: Shape, s: LeafShape): void {
  const segs = s.segs ?? 4, cup = s.cup ?? 0.25, edge = s.edge ?? 0.12;
  let y = 0, z = 0;
  const rows: number[][] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, a = s.rise - s.droop * t;
    if (i > 0) {
      const step = s.len / segs;
      y += Math.sin(a) * step;
      z += Math.cos(a) * step;
    }
    const half = (s.width / 2) * widthAt(s.outline, t), c = lerp(s.foot, s.tip, t);
    // Softer yellow-green rims thin toward the tip. A slightly lighter
    // central ridge uses the vertices already shaping the leaf's cup.
    const rim = lerp(c, [0.42, 0.49, 0.16], edge * (0.55 + t * 0.65));
    const rib = lerp(c, [0.49, 0.57, 0.20], edge * (0.75 - t * 0.5));
    const wave = (s.wave ?? 0) * Math.sin(t * 9) * (half > 0.005 ? 1 : 0);
    rows.push([
      sh.vert(-half, y + half * cup + wave, z, rim, true),
      sh.vert(0, y, z, rib, true),
      sh.vert(half, y + half * cup - wave, z, rim, true),
    ]);
  }
  for (let i = 0; i < segs; i++) {
    const [a0, b0, c0] = rows[i], [a1, b1, c1] = rows[i + 1];
    sh.quad(a0, b0, b1, a1);
    sh.quad(b0, c0, c1, b1);
  }
}

/** A tube along the points `pts`, `r` thick (tapering to `rEnd`), `sides` round. */
export function tube(sh: Shape, pts: readonly THREE.Vector3[], r: number, rEnd: number, sides: number, foot: Rgb, tip: Rgb): void {
  const rings: number[][] = [];
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
    t.subVectors(c, a).normalize();
    n.set(0, 1, 0);
    if (Math.abs(t.y) > 0.9) n.set(1, 0, 0);
    b.crossVectors(t, n).normalize();
    n.crossVectors(b, t).normalize();
    const k = i / (pts.length - 1), rr = r + (rEnd - r) * k, col = lerp(foot, tip, k), ring: number[] = [];
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2;
      q.copy(pts[i]).addScaledVector(n, Math.cos(ang) * rr).addScaledVector(b, Math.sin(ang) * rr);
      ring.push(sh.vert(q.x, q.y, q.z, col));
    }
    rings.push(ring);
  }
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      sh.quad(rings[i][j], rings[i][j1], rings[i + 1][j1], rings[i + 1][j]);
    }
  }
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
/** A placing: at (x, y, z), turned `yaw` about y, after tipping `tilt` about x. */
const place = (x: number, y: number, z: number, yaw: number, tilt = 0, scale = 1): THREE.Matrix4 =>
  M.compose(V.set(x, y, z), Q.setFromEuler(E.set(tilt, yaw, 0, 'YXZ')), S.setScalar(scale));

/** A cheap hash in 0..1, for a shape's own small variety (the same every build). */
const h = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// ---- colours

const CABBAGE_OUTER: Rgb = rgb(0x557f58);
const CABBAGE_OUTER_TIP: Rgb = rgb(0x8fb486);
const CABBAGE_WRAP: Rgb = rgb(0x7ea56a);
const CABBAGE_HEART: Rgb = rgb(0xa6c780);
const BEAN_LEAF: Rgb = rgb(0x3f6e2c);
const BEAN_LEAF_TIP: Rgb = rgb(0x5f8e3c);
const BEAN_VINE: Rgb = rgb(0x5a7a32);
const BEAN_POD: Rgb = rgb(0x7aa23e);
const SQUASH_LEAF: Rgb = rgb(0x355e2a);
const SQUASH_LEAF_TIP: Rgb = rgb(0x5b8640);
const SQUASH_VINE: Rgb = rgb(0x6c8a3a);
const SQUASH_FRUIT: Rgb = rgb(0xd8731e);
const SQUASH_FRUIT_TOP: Rgb = rgb(0xe89a3a);
const SEED_GREEN: Rgb = rgb(0x5f9a3a);
const SEED_LIGHT: Rgb = rgb(0x94c25a);
const WEED: Rgb = rgb(0x587e2e);
const WEED_TIP: Rgb = rgb(0x9ab44e);
const DRY: Rgb = rgb(0x8a7444);
const DRY_PALE: Rgb = rgb(0xb8a066);
const WILT: Rgb = rgb(0x9a9a48);
const STUMP: Rgb = rgb(0xa8b27c);

// ---- ripe (placeholders)

/**
 * A ripe cabbage: a pale, tight head wrapped in cupped leaves, its broad outer leaves splayed flat round it, about 0.5 m
 * across and 0.3 m tall.
 * PLACEHOLDER (code-built) until the Tripo model is baked: `cabbage` in the props file.
 * `lite`: Low's build, under half the triangles (two-segment leaves, fewer of them, a coarser heart).
 */
export function cabbage(lite = false): THREE.BufferGeometry {
  const sh = new Shape(), segs = lite ? 2 : 4;
  sh.at(M.makeTranslation(0, 0.13, 0));
  sh.solid(new THREE.IcosahedronGeometry(0.09, lite ? 0 : 1).scale(1, 0.85, 1), CABBAGE_HEART, (p) => lerp(CABBAGE_WRAP, CABBAGE_HEART, Math.min(1, Math.max(0, (p.y + 0.06) / 0.14))));
  const inner = lite ? 4 : 5, outer = lite ? 5 : 7;
  for (let i = 0; i < inner; i++) {
    sh.at(place(0, 0.03, 0, (i / inner) * Math.PI * 2 + 0.3, 0));
    leaf(sh, { len: 0.19, width: 0.17, rise: 1.25, droop: 1.2, cup: 0.5, segs, outline: 'round', foot: CABBAGE_OUTER, tip: CABBAGE_WRAP, wave: 0.006 });
  }
  for (let i = 0; i < outer; i++) {
    sh.at(place(0, 0.02, 0, (i / outer) * Math.PI * 2 + h(i, 3) * 0.5, 0));
    leaf(sh, { len: 0.24 + 0.04 * h(i, 1), width: 0.2, rise: 0.55, droop: 0.75, cup: 0.35, segs, outline: 'round', foot: CABBAGE_OUTER, tip: CABBAGE_OUTER_TIP, wave: 0.008 });
  }
  return sh.geometry();
}

/** A bean pole's tuft of vine this tall: one turn of vine round the pole, three leaves and two pods hanging. */
export const TUFT_HEIGHT = 0.26;

/**
 * A tuft of runner bean on its pole: the vine twining once round the pole (its axis the y axis) over TUFT_HEIGHT, three
 * heart-shaped leaves on short stalks, and two pods hanging. A pole carries three, one above another.
 * PLACEHOLDER (code-built) until the Tripo model is baked: `beanVine` in the props file (a whole pole and its plant).
 * `lite`: Low's build (two-segment leaves, a coarser vine, one pod).
 */
export function beanTuft(lite = false): THREE.BufferGeometry {
  const sh = new Shape(), segs = lite ? 2 : 4, turns = lite ? 5 : 10;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= turns; i++) {
    const t = i / turns, a = t * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.03, t * TUFT_HEIGHT, Math.sin(a) * 0.03));
  }
  tube(sh, pts, 0.006, 0.005, 3, BEAN_VINE, BEAN_VINE);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4, y = 0.05 + i * 0.08;
    sh.at(place(Math.cos(a) * 0.03, y, Math.sin(a) * 0.03, Math.PI / 2 - a, 0));
    leaf(sh, { len: 0.13, width: 0.11, rise: 0.5, droop: 1.3, cup: 0.25, segs, outline: 'heart', foot: BEAN_LEAF, tip: BEAN_LEAF_TIP });
  }
  for (let i = 0; i < (lite ? 1 : 2); i++) {
    const a = (i / 2) * Math.PI * 2 + 1.2, x = Math.cos(a) * 0.045, z = Math.sin(a) * 0.045, top = 0.2 - i * 0.07;
    const pod = [0, 1, 2, 3, 4].map((k) => new THREE.Vector3(x + k * 0.006 * Math.cos(a), top - k * 0.035, z + k * 0.006 * Math.sin(a)));
    sh.home();
    tube(sh, pod, 0.007, 0.004, 4, BEAN_POD, BEAN_POD);
  }
  return sh.geometry();
}

/**
 * A squash plant sprawling on the ground, about 1 m across: five broad leaves held up on stalks, two creeping vines,
 * and an orange squash half under the leaves.
 * PLACEHOLDER (code-built) until the Tripo model is baked: `squash` in the props file.
 * `lite`: Low's build (two-segment leaves, four of them, a coarser squash).
 */
export function squashPlant(lite = false): THREE.BufferGeometry {
  const sh = new Shape(), segs = lite ? 2 : 4, leaves = lite ? 4 : 5;
  for (let i = 0; i < 2; i++) {
    const a = i * Math.PI + 0.5;
    const pts = [0, 1, 2, 3, 4, 5].map((k) => new THREE.Vector3(Math.cos(a) * k * 0.1 + Math.sin(k) * 0.03, 0.02, Math.sin(a) * k * 0.1 + Math.cos(k * 1.3) * 0.03));
    sh.home();
    tube(sh, pts, 0.012, 0.006, 3, SQUASH_VINE, SQUASH_VINE);
  }
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + h(i, 9) * 0.4, out = 0.12 + 0.1 * h(i, 2);
    sh.home();
    tube(sh, [new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(Math.cos(a) * out * 0.6, 0.16, Math.sin(a) * out * 0.6), new THREE.Vector3(Math.cos(a) * out, 0.24 + 0.08 * h(i, 5), Math.sin(a) * out)], 0.008, 0.006, 3, SQUASH_VINE, SQUASH_VINE);
    sh.at(place(Math.cos(a) * out, 0.24 + 0.08 * h(i, 5), Math.sin(a) * out, Math.PI / 2 - a, 0));
    leaf(sh, { len: 0.3, width: 0.32, rise: 0.35, droop: 0.7, cup: 0.3, segs, outline: 'round', foot: SQUASH_LEAF, tip: SQUASH_LEAF_TIP, edge: 0.08, wave: 0.012 });
  }
  sh.at(M.makeTranslation(0.16, 0.085, -0.12));
  sh.solid(new THREE.IcosahedronGeometry(0.11, lite ? 0 : 1).scale(1.15, 0.78, 1), SQUASH_FRUIT, (p) => lerp(SQUASH_FRUIT, SQUASH_FRUIT_TOP, Math.min(1, Math.max(0, (p.y + 0.08) / 0.16))));
  return sh.geometry();
}

// ---- sown (seedlings)

/** A cabbage's rosette: five small rounded leaves round a heart, about 0.14 m across. */
export function cabbageRosette(): THREE.BufferGeometry {
  const sh = new Shape();
  for (let i = 0; i < 5; i++) {
    sh.at(place(0, 0, 0, (i / 5) * Math.PI * 2, 0));
    leaf(sh, { len: 0.1, width: 0.08, rise: 0.95, droop: 0.9, cup: 0.4, segs: 3, outline: 'round', foot: SEED_GREEN, tip: rgb(0x7fae78) });
  }
  return sh.geometry();
}

/** A bean seedling at a pole's foot: a stem 0.13 m up, two heart seed-leaves and a first pair of leaves above them. */
export function beanSeedling(): THREE.BufferGeometry {
  const sh = new Shape();
  tube(sh, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.004, 0.07, 0), new THREE.Vector3(0, 0.13, 0.004)], 0.004, 0.003, 3, SEED_GREEN, SEED_GREEN);
  for (const [y, len, a] of [[0.07, 0.04, 0], [0.07, 0.04, Math.PI], [0.13, 0.06, Math.PI / 2], [0.13, 0.06, -Math.PI / 2]] as const) {
    sh.at(place(0, y, 0, a, 0));
    leaf(sh, { len, width: len * 0.8, rise: 0.5, droop: 0.6, cup: 0.2, segs: 2, outline: 'heart', foot: SEED_GREEN, tip: SEED_LIGHT });
  }
  return sh.geometry();
}

/** A squash's seed-leaves: two broad ovals low on a short stem, and its first leaf coming between them. */
export function squashSeedleaves(): THREE.BufferGeometry {
  const sh = new Shape();
  tube(sh, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.05, 0.003)], 0.005, 0.004, 3, SEED_GREEN, SEED_GREEN);
  for (const a of [0, Math.PI]) {
    sh.at(place(0, 0.05, 0, a, 0));
    leaf(sh, { len: 0.07, width: 0.045, rise: 0.3, droop: 0.4, cup: 0.15, segs: 2, outline: 'oval', foot: SEED_GREEN, tip: SEED_LIGHT });
  }
  sh.at(place(0, 0.05, 0, Math.PI / 2, 0));
  leaf(sh, { len: 0.07, width: 0.07, rise: 1.0, droop: 1.0, cup: 0.3, segs: 3, outline: 'round', foot: SEED_GREEN, tip: rgb(0x4d7d34), wave: 0.003 });
  return sh.geometry();
}

// ---- bare (weeds) and cut (stubble)

/** A weed: a tuft of narrow blades and a small rosette of broad leaves, about 0.15 m. */
export function weed(): THREE.BufferGeometry {
  const sh = new Shape();
  for (let i = 0; i < 6; i++) {
    sh.at(place(0, 0, 0, (i / 6) * Math.PI * 2 + h(i, 4), 0));
    leaf(sh, { len: 0.1 + 0.07 * h(i, 7), width: 0.012, rise: 1.25, droop: 1.1 * h(i, 8), cup: 0, segs: 2, outline: 'blade', foot: WEED, tip: WEED_TIP });
  }
  for (let i = 0; i < 3; i++) {
    sh.at(place(0.03, 0, 0.02, (i / 3) * Math.PI * 2, 0));
    leaf(sh, { len: 0.06, width: 0.035, rise: 0.4, droop: 0.4, cup: 0.2, segs: 2, outline: 'oval', foot: WEED, tip: rgb(0x6f8a3a) });
  }
  return sh.geometry();
}

/** A cut cabbage's stump: its stalk cut off over the ground, and two yellowed leaves left lying round it. */
export function cabbageStump(): THREE.BufferGeometry {
  const sh = new Shape();
  tube(sh, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.06, 0)], 0.022, 0.019, 6, rgb(0x7f9a5e), STUMP);
  for (let i = 0; i < 3; i++) {
    sh.at(place(0, 0.01, 0, (i / 3) * Math.PI * 2 + 0.7, 0));
    leaf(sh, { len: 0.2, width: 0.15, rise: 0.15, droop: 0.3, cup: 0.2, segs: 3, outline: 'round', foot: rgb(0x8c9a4e), tip: WILT, wave: 0.006 });
  }
  return sh.geometry();
}

/** A bean plant cut at its pole's foot: the dry vine's stub and a few withered leaves. */
export function beanStubble(): THREE.BufferGeometry {
  const sh = new Shape();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * Math.PI * 1.2;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.03, (i / 5) * 0.2, Math.sin(a) * 0.03));
  }
  tube(sh, pts, 0.006, 0.004, 3, DRY, DRY_PALE);
  for (let i = 0; i < 3; i++) {
    sh.at(place(0.03 * Math.cos(i * 2.1), 0.01, 0.03 * Math.sin(i * 2.1), i * 2.1, 0));
    leaf(sh, { len: 0.09, width: 0.07, rise: 0.1, droop: 0.2, cup: 0.4, segs: 2, outline: 'heart', foot: DRY, tip: rgb(0x6e5a34) });
  }
  return sh.geometry();
}

/** A squash plant after the harvest: its vines dried flat on the ground and two leaves wilting on them. */
export function squashVinesDead(): THREE.BufferGeometry {
  const sh = new Shape();
  for (let i = 0; i < 2; i++) {
    const a = i * Math.PI + 0.5;
    const pts = [0, 1, 2, 3, 4].map((k) => new THREE.Vector3(Math.cos(a) * k * 0.11 + Math.sin(k) * 0.03, 0.015, Math.sin(a) * k * 0.11 + Math.cos(k * 1.3) * 0.03));
    tube(sh, pts, 0.01, 0.005, 3, DRY, DRY_PALE);
  }
  for (let i = 0; i < 2; i++) {
    sh.at(place(0.1 * Math.cos(i * 3 + 0.5), 0.02, 0.1 * Math.sin(i * 3 + 0.5), i * 2.5, 0));
    leaf(sh, { len: 0.22, width: 0.22, rise: 0.05, droop: 0.15, cup: 0.5, segs: 3, outline: 'round', foot: WILT, tip: DRY, wave: 0.01 });
  }
  return sh.geometry();
}

/** The code-built shapes by name, for tests (each one plant, foot at the origin). */
export const PLANT_SHAPES = {
  cabbage, beanTuft, squashPlant, cabbageRosette, beanSeedling, squashSeedleaves, weed, cabbageStump, beanStubble, squashVinesDead,
} as const;
