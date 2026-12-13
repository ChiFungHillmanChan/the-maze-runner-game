import * as THREE from 'three';
import { CONFIG } from '../../config';
import { TREES, treeKind, type TreeKind } from '../../core/baseLayout';
import { hashKey, mulberry32 } from '../../core/rng';
import { FELL_ORDER } from '../../people/duties';
import { makeAware } from '../gfx/aware';
import { leafLight } from '../gfx/leafLight';
import type { GraphicsValues } from '../gfx/settings';
import { sessionSurfaces, type SurfaceSet, type Surfaces } from '../gfx/surfaces';
import { WIND, WIND_GLSL } from '../gfx/wind';

// The forest in look C (the mockup's pineC and broadleafC): three tree shapes, one pine and two broadleaf, each a bark mesh
// (trunk and limbs, the `bark` set) and a foliage mesh (leaf or needle cards), instanced at every tree of TREES, turned,
// scaled and tinted (S9). Six draws on High, three of them casting: bark casts no shadow. Each shape's instances are in
// the order the trees fall, last to fall first, so felling sets the meshes' counts from a table (no matrix is written, no
// upload) and the stumps' count: one more mesh.
// - The cards sway with the session's wind in the vertex shader (WIND, WIND_GLSL), at most SWAY m; their shadows hold
//   still (S10: three's own depth material draws them).
// - Detail distance thins the cards by a draw range and grows those left by a uniform (LEAF_SHARE): no rebuild, no upload,
//   no compile, never `visible`. The cards are written in a seeded order in which every leading share is an even
//   thinning, each tip's (or whorl's) cards taking their turns.
// - Built at load, never per frame; `fell` with the count it has does nothing.
// - The cards are mapped as the mockup's: a bough card's v runs from 0 at the trunk (the needle set's row 0, the stem's
//   end) to 1 at its tip, and a leaf card's corners are quadInto's. The mockup's foliage textures were DataTextures, as
//   these sets are, so row 0 is at v = 0 in both: nothing is flipped.
// - Each trunk and limb is one tube, its joints shared rings, so no light shows between its segments.

/** A trunk's radius at its foot in the shapes as built: an instance is scaled by TREES[i].r / TRUNK_R, its foot the collision circle. */
export const TRUNK_R = 0.3;
/** A stump's height, in metres. */
export const STUMP = 0.4;
/** The furthest a card's far edge moves in the wind, in metres (S10). */
export const SWAY = 0.12;
/** Detail distance: the share of the cards drawn and their scale from each card's centre. */
export const LEAF_SHARE = { near: [0.45, 1.35], medium: [0.7, 1.15], far: [1, 1] } as const;

export { treeKind, type TreeKind };
/** The three shapes: every tree is an instance of one. */
export type TreeShape = 'pine' | 'broadleaf1' | 'broadleaf2';
export const TREE_SHAPES: readonly TreeShape[] = ['pine', 'broadleaf1', 'broadleaf2'];

export interface Forest extends THREE.Group {
  /** Fells the first `count` trees of FELL_ORDER (held to 0..FELL_ORDER.length, a fraction cut, NaN as 0) and stands the rest. */
  fell(count: number): void;
  readonly felled: number;
}

/** Tree `i`'s shape: a pine's is the pine; a broadleaf takes one of the two, seeded by its index. */
function treeShape(i: number): TreeShape {
  if (treeKind(i) === 'pine') return 'pine';
  return mulberry32(hashKey('treeShape', i))() < 0.5 ? 'broadleaf1' : 'broadleaf2';
}

// --- The shapes, at scale 1 ---------------------------------------------------------------------------------------------

/** The mockup's seeds: pineC's and broadleafC's trees 2, 0 and 5 (each was seeded 100 + its index). */
const SEED: Readonly<Record<TreeShape, number>> = { pine: 102, broadleaf1: 100, broadleaf2: 105 };

/** The pine's 27 whorls sit high enough to keep even the enlarged Near boughs out of the ground. */
const PINE = {
  height: 12, segments: 6, wander: 0.25, taper: 6.6, from: 2.62, step: 0.34, whorls: 27, boughs: 8,
  /** The main bough and a narrower crossing spray, in shares of the main length and width. */
  long: 3.4, power: 0.95, least: 0.5, wide: 0.85, tipWidth: 0.65, droop: 0.21,
  crossLong: 0.9, crossWide: 0.66, crossDroop: 0.17, crossTilt: 0.25, crossShade: 0.79,
} as const;

/**
 * The broadleaf, grown as the mockup's: a 3.6 m trunk from 0.3 m under the ground, three segments to a limb, each 0.86 the
 * radius of the last; 4 limbs off the trunk, 3 branches off each limb and 3 twigs off each branch. Its tips are the
 * mockup's 132: two thirds along and at the end of every branch and twig, and a twig's end once more. The mockup drew
 * every twig and hung 13 cards at each tip, about 6,000 triangles a tree, where this forest's hundred-odd broadleaves have
 * 200,000 between them. So the twigs are not drawn (the bark ends at the branches: 480 triangles), and 312 cards are
 * shared out over the tips, 2 or 3 each, 1.5 + R · 0.8 m a side.
 */
const BROAD = {
  trunk: 3.6, under: 0.3, taper: 0.86, jitter: 0.35, forks: [4, 3, 3], tilt: [0.65, 0.55, 0.76], tiltMore: 0.35, follow: 0.25,
  shorter: 0.68, shorterMore: 0.12, thinner: 0.68, tipDepth: 2, lastDepth: 3, barkDepth: 2,
  cards: 312, scatter: 1.45, lean: 1.2, size: 1.5, sizeMore: 0.8, bias: 0.75,
} as const;

/** Sides of a limb of radius r at its foot: round where it is seen, a box where it is thin and up in the leaves. */
const sidesFor = (r: number): number => (r >= 0.15 ? 8 : r >= 0.07 ? 6 : 4);
/** The bark's copies round a limb of radius r at its foot, the mockup's: its ridges about 8 cm apart on the trunk. */
const copiesRound = (r: number): number => Math.max(1, Math.round(r * 8));
/**
 * The stump's sides; and its cut face's mapping: the bark's v runs out from the middle, RINGS m of it to a metre out, from
 * PITH m (so the middle is not a ridge's crest). The bark's ridges, ten a copy, then run round as rings, about four.
 */
const STUMP_SIDES = 12;
const RINGS = 2;
const PITH = 0.12;
/** The stump's cut face: pale wood, the bark's colour this many times over (a vertex colour over 1, linear, as three takes it). */
export const CUT: readonly [number, number, number] = [4.4, 3.7, 2.7];
/** The way the wind blows the cards: the mockup's grass leans toward +x and a little +z. */
const WIND_DIR = new THREE.Vector3(1, 0, 0.35).normalize();

const UP = new THREE.Vector3(0, 1, 0);
const GOLDEN = (Math.sqrt(5) - 1) / 2;
/** A pronounced flare at the foot, narrowing just above the height of the stump. */
const ROOT_NECK = TRUNK_R * 0.66;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const v3 = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The bark's buffers as they grow. */
interface BarkBuf { pos: number[]; nrm: number[]; uv: number[]; col: number[]; idx: number[] }

/**
 * A run of limb segments through `pts`, radius `radii[k]` at each (the mockup's `limb`, one a segment), as one tube open
 * at its two ends: each joint is one ring, shared by the segments either side of it and square to the mean of their ways
 * (I1), so no light shows between them. Its sides are its foot's all the way. u runs up it in metres from `u0` (the
 * grain), v round it in metres, the mockup's copies of the bark round (at its foot), whole so it meets itself. Returns u
 * at its end.
 */
function tube(buf: BarkBuf, pts: readonly THREE.Vector3[], radii: readonly number[], u0: number, metres: number): number {
  const n = pts.length, sides = sidesFor(radii[0]), round = copiesRound(radii[0]) * metres, base = buf.pos.length / 3;
  const trunk = u0 === 0;
  // Swell the collar at a fork without changing its side count or the rest of the limb.
  const radius = (k: number): number => !trunk && k === 0 ? radii[k] * 1.14 : radii[k];
  const ways = pts.slice(1).map((p, k) => v3().subVectors(p, pts[k]).normalize());
  // e1 across the tube, carried up ring to ring without a twist; e2 = axis × e1: going round from e1 to e2 is
  // counter-clockwise seen from the tube's end.
  const axis = v3(), e1 = v3(), e2 = v3(), off = v3(), nrm = v3();
  let u = u0;
  for (let k = 0; k < n; k++) {
    axis.copy(ways[Math.min(k, n - 2)]);
    if (trunk && k === 0) axis.copy(UP);
    if (k > 0 && k < n - 1) axis.add(ways[k - 1]).normalize();
    if (k === 0) e1.set(Math.abs(axis.x) < 0.9 ? 1 : 0, 0, Math.abs(axis.x) < 0.9 ? 0 : 1);
    e1.addScaledVector(axis, -e1.dot(axis)).normalize();
    e2.crossVectors(axis, e1);
    if (k > 0) u += pts[k].distanceTo(pts[k - 1]);
    // The normals lean up the tube as it tapers: the slope of its radius across this ring.
    const lo = Math.max(0, k - 1), hi = Math.min(n - 1, k + 1), slope = (radius(lo) - radius(hi)) / pts[lo].distanceTo(pts[hi]);
    for (let j = 0; j <= sides; j++) {
      const phi = (Math.PI * 2 * j) / sides, fold = Math.cos(3 * phi + 0.38 * k + u0);
      // Alternate fluted roots and tight hollows within the trunk's collision circle. The ridges soften up the bole.
      const foot = trunk && k === 0;
      const r = radius(k) * (foot ? 0.88 + 0.12 * fold : 1 + 0.045 * fold);
      off.copy(e1).multiplyScalar(Math.cos(phi)).addScaledVector(e2, Math.sin(phi));
      nrm.copy(axis).multiplyScalar(slope).add(off).normalize();
      buf.pos.push(pts[k].x + off.x * r, pts[k].y + off.y * r, pts[k].z + off.z * r);
      buf.nrm.push(nrm.x, nrm.y, nrm.z);
      // Let the grain bend with the ridges. The angular offset wraps at the seam on each ring.
      buf.uv.push(u, (j / sides) * round + (trunk ? 0.145 : 0.055) * Math.sin(k * 1.7 + phi * 2));
      const moss = trunk && k <= 1 ? (0.5 - 0.5 * fold) * (foot ? 1 : 0.6) : 0;
      const light = (foot ? 0.51 : k === 0 ? 0.68 : 1.22) * (1 + 0.24 * fold);
      buf.col.push(light * (1 - 0.32 * moss), light * (1.04 + 0.37 * moss), light * (1.12 - 0.23 * moss));
    }
  }
  for (let k = 0; k < n - 1; k++) {
    for (let j = 0; j < sides; j++) {
      const b0 = base + k * (sides + 1) + j, b1 = b0 + 1, t0 = b0 + sides + 1, t1 = t0 + 1;
      buf.idx.push(b0, b1, t0, b1, t1, t0);
    }
  }
  return u;
}

/** One card: four corners counter-clockwise, and what each carries. */
interface Card {
  readonly pos: THREE.Vector3[];
  readonly nrm: THREE.Vector3[];
  readonly uv: (readonly [number, number])[];
  readonly col: (readonly [number, number, number])[];
  /** 0 where the card meets its limb, 1 at its far edge. */
  readonly sway: number[];
  /** The tip or whorl it grows from: the thinning takes each group's cards in turn. */
  readonly group: number;
}

/** A shape as built: its bark and its cards, both in the tree's own frame (its foot at the origin, scale 1). */
interface ShapeParts { readonly bark: BarkBuf; readonly cards: Card[]; readonly seed: number }

/**
 * The mockup's pineC at scale 1, its foot TRUNK_R round (the mockup's was 0.34), each bough card one quad (a whole card is
 * six indices, so the thinning cuts on one): its tip droops in a straight line, where the mockup bent each card in four.
 */
function pineParts(metres: number): ShapeParts {
  const R = mulberry32(SEED.pine), P = PINE, H = P.height, bark: BarkBuf = { pos: [], nrm: [], uv: [], col: [], idx: [] }, cards: Card[] = [];
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= P.segments; i++) {
    const t = i / P.segments;
    pts.push(v3((R() - 0.5) * P.wander * t, i === 1 ? 0.43 : t * H, (R() - 0.5) * P.wander * t));
  }
  const radii = pts.map((_, i) => i === 0 ? TRUNK_R : ROOT_NECK * ((P.taper - i) / (P.taper - 1)));
  tube(bark, pts, radii, 0, metres);

  /** A bough card from `o` along `dir`, `side` across it, its tip `droop` down; the stem end (v = 0) at the trunk. */
  const card = (o: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, L: number, W: number, droop: number, shade: number, group: number): void => {
    const pos: THREE.Vector3[] = [], nrm: THREE.Vector3[] = [], uv: [number, number][] = [], col: [number, number, number][] = [], sway: number[] = [];
    // Corners: the trunk end's two (t = 0), then the tip's two (t = 1), counter-clockwise round the quad.
    for (const [t, sgn] of [[0, -1], [0, 1], [1, 1], [1, -1]] as const) {
      const c = o.clone().addScaledVector(dir, L * t);
      c.y -= droop * t;
      const q = c.addScaledVector(side, ((sgn * W) / 2) * (1 - t * (1 - P.tipWidth)));
      const rn = v3(q.x, 0, q.z);
      if (rn.lengthSq() > 1e-12) rn.normalize().multiplyScalar(0.8);
      rn.y = 0.49 + 0.45 * t + 0.09 * sgn;
      pos.push(q);
      nrm.push(rn.normalize());
      uv.push([sgn < 0 ? 0 : 1, t]);
      // Blue-green interior needles and the brighter, warmer current year's growth at the sun-facing tips.
      const v = shade * (0.62 + 0.87 * t) * (1 + sgn * 0.13);
      col.push([v * (0.77 + 0.32 * t), v, v * (0.98 - 0.26 * t)]);
      sway.push(t);
    }
    cards.push({ pos, nrm, uv, col, sway, group });
  };

  for (let whorl = 0; whorl < P.whorls; whorl++) {
    const y = P.from + whorl * P.step;
    const f = (y - P.from) / (H - P.from), full = P.long * Math.pow(1 - f, P.power) + P.least;
    const shade = (0.94 + 0.39 * f) * (0.95 + 0.16 * Math.cos(whorl * 2.4));
    // Anchor the pair to the local trunk centre rather than a straight line through the foot.
    const k = pts.findIndex(p => p.y > y);
    const centre = pts[k - 1].clone().lerp(pts[k], (y - pts[k - 1].y) / (pts[k].y - pts[k - 1].y));
    for (let i = 0; i < P.boughs; i++) {
      const a = (i / P.boughs) * Math.PI * 2 + R() * 0.8 + y * 1.7;
      const extent = i % 4 === 0 ? 1 : 0.71 + 0.27 * R();
      const L = full * extent, W = L * P.wide;
      const dir = v3(Math.cos(a), -0.09 - 0.09 * R(), Math.sin(a)).normalize();
      const side = v3().crossVectors(dir, UP).normalize(), o = centre.clone();
      o.y += (R() - 0.5) * 0.24;
      const tint = shade * (0.81 + 0.35 * R());
      // Roll the sprays independently so looking through overlapping whorls does not show parallel edges.
      const spread = side.clone().addScaledVector(UP, Math.sin(a * 3 + y) * 0.42).normalize();
      card(o, dir, spread, L, W, L * P.droop, tint, whorl);
      card(o, dir, UP.clone().addScaledVector(side, P.crossTilt).normalize(), L * P.crossLong, W * P.crossWide, L * P.crossDroop, tint * P.crossShade, whorl);
    }
  }
  return { bark, cards, seed: SEED.pine };
}

/** The mockup's broadleafC at scale 1 (its twigs undrawn and fewer cards, see BROAD), its cards by quadInto. */
function broadleafParts(shape: 'broadleaf1' | 'broadleaf2', metres: number): ShapeParts {
  const R = mulberry32(SEED[shape]), B = BROAD, bark: BarkBuf = { pos: [], nrm: [], uv: [], col: [], idx: [] }, tips: THREE.Vector3[] = [];
  const grow = (p: THREE.Vector3, d: THREE.Vector3, len: number, r: number, depth: number, u0: number): void => {
    const cur = p.clone(), dir = d.clone(), pts = [p.clone()], radii = [r];
    let rr = r;
    for (let i = 0; i < 3; i++) {
      const jitter = depth >= B.tipDepth ? B.jitter * 1.36 : B.jitter;
      dir.add(v3(R() - 0.5, (R() - 0.3) * 0.4, R() - 0.5).multiplyScalar(jitter)).normalize();
      cur.addScaledVector(dir, len / 3);
      rr *= B.taper;
      pts.push(cur.clone());
      radii.push(rr);
      if (depth >= B.tipDepth && i > 0) tips.push(cur.clone());
    }
    if (depth === 0) {
      // Move the first joint towards the roots. The crown and forks keep their original attachment points.
      pts[0].y = -0.04;
      pts[1].lerp(pts[0], 0.5);
      radii[1] = ROOT_NECK;
      radii[2] = (ROOT_NECK + radii[3]) / 2;
    }
    const u = depth <= B.barkDepth ? tube(bark, pts, radii, u0, metres) : u0;
    if (depth >= B.lastDepth) {
      tips.push(cur.clone());
      return;
    }
    const kids = B.forks[depth];
    for (let k = 0; k < kids; k++) {
      const yaw = (k / kids) * Math.PI * 2 + R() * 1.2, tilt = B.tilt[depth] + R() * B.tiltMore;
      const nd = v3(Math.sin(tilt) * Math.cos(yaw), Math.cos(tilt), Math.sin(tilt) * Math.sin(yaw)).lerp(dir, B.follow).normalize();
      grow(cur, nd, len * (B.shorter + R() * B.shorterMore), rr * B.thinner, depth + 1, u);
    }
  };
  grow(v3(0, -B.under, 0), v3(0.05, 1, 0.02).normalize(), B.trunk, TRUNK_R, 0, 0);

  const centre = tips.reduce((s, t) => s.add(t), v3()).multiplyScalar(1 / tips.length);
  const rad = Math.max(...tips.map((t) => t.distanceTo(centre)));
  const tint = (q: THREE.Vector3, light: number): [number, number, number] => {
    const up = clamp01(((q.y - centre.y) / rad) * 0.72 + 0.5), out = clamp01(q.distanceTo(centre) / rad);
    const v = light * (0.5 + 0.65 * up + 0.34 * out);
    return [v * (0.75 + 0.5 * up), v, v * (1.03 - 0.3 * up)];
  };
  const cards: Card[] = [];
  tips.forEach((tip, group) => {
    // Adjacent tips share the same flush of young leaves. Vary the outline in clusters across the crown.
    const flush = Math.sin(1.3 * tip.x + tip.z) * Math.cos(1.6 * tip.z - 0.7 * tip.x);
    const light = 0.97 + 0.25 * flush;
    // The cards shared out evenly along the tips, 2 or 3 to each.
    const here = Math.floor(((group + 1) * B.cards) / tips.length) - Math.floor((group * B.cards) / tips.length);
    for (let i = 0; i < here; i++) {
      const p = tip.clone().add(v3(R() - 0.5, R() - 0.4, R() - 0.5).multiplyScalar(B.scatter));
      p.y += 0.65 * flush;
      const n = p.clone().sub(centre).normalize().add(v3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(B.lean)).normalize();
      const size = B.size + R() * B.sizeMore;
      // quadInto: a card of `size` about p, square to n, turned at random in its own plane.
      const t = v3(R() - 0.5, R() - 0.5, R() - 0.5).cross(n).normalize(), b = v3().crossVectors(n, t);
      const a = R() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const tt = t.clone().multiplyScalar(ca).addScaledVector(b, sa), bb = b.clone().multiplyScalar(ca).addScaledVector(t, -sa);
      const pos: THREE.Vector3[] = [], nrm: THREE.Vector3[] = [], col: [number, number, number][] = [], far: number[] = [];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const q = p.clone().addScaledVector(tt, (su * size) / 2).addScaledVector(bb, (sv * size) / 2);
        pos.push(q);
        nrm.push(n.clone().lerp(q.clone().sub(centre).normalize(), B.bias).addScaledVector(UP, 0.33).normalize());
        col.push(tint(q, light));
        far.push(q.distanceTo(tip));
      }
      // 0 at the corner nearest the tip it hangs from, 1 at the farthest.
      const near = Math.min(...far), span = Math.max(...far) - near;
      const sway = far.map((d) => (span > 1e-9 ? (d - near) / span : d === near ? 0 : 1));
      cards.push({ pos, nrm, uv: [[0, 0], [1, 0], [1, 1], [0, 1]], col, sway, group });
    }
  });
  return { bark, cards, seed: SEED[shape] };
}

function partsOf(shape: TreeShape, metres: number): ShapeParts {
  return shape === 'pine' ? pineParts(metres) : broadleafParts(shape, metres);
}

/**
 * The order the cards are written in: each group's cards in a seeded shuffle, the k-th of a group of n placed at
 * (k + the group's offset) / n, so any leading share of the whole takes about that share of every group. A group's odd
 * card (a tip holds 2 or 3) goes by its offset: the offsets step by the golden ratio through the groups from the lowest
 * to the highest, so the odd cards are kept in turn up the crown, not as chance falls.
 */
function evenOrder(cards: readonly Card[], seed: number): number[] {
  const R = mulberry32(hashKey('treeCards', seed)), groups = new Map<number, number[]>(), key = new Float64Array(cards.length);
  cards.forEach((c, k) => {
    const list = groups.get(c.group);
    if (list) list.push(k);
    else groups.set(c.group, [k]);
  });
  const height = (list: readonly number[]): number => list.reduce((t, k) => t + cards[k].pos.reduce((y, p) => y + p.y, 0), 0) / list.length;
  const lists = [...groups.values()].map((list) => ({ list, y: height(list) })).sort((a, b) => a.y - b.y);
  const start = R();
  lists.forEach(({ list }, g) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const off = (start + g * GOLDEN) % 1;
    list.forEach((k, rank) => { key[k] = (rank + off) / list.length; });
  });
  return cards.map((_, k) => k).sort((a, b) => key[a] - key[b]);
}

function barkGeometry(buf: BarkBuf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  g.setIndex(buf.idx);
  g.computeBoundingSphere();
  return g;
}

/** The cards, in their even order, four vertices and six indices each; and their local reach grown to the largest cards. */
function cardGeometry(cards: readonly Card[], seed: number): { geo: THREE.BufferGeometry; reach: THREE.Sphere } {
  const n = cards.length, pos = new Float32Array(n * 12), nrm = new Float32Array(n * 12), col = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8), centre = new Float32Array(n * 12), sway = new Float32Array(n * 4), idx: number[] = [];
  const grown: THREE.Vector3[] = [], grow = LEAF_SHARE.near[1];
  evenOrder(cards, seed).forEach((k, w) => {
    const c = cards[k], mid = c.pos.reduce((s, p) => s.add(p), v3()).multiplyScalar(0.25);
    for (let j = 0; j < 4; j++) {
      const at = 4 * w + j;
      pos.set([c.pos[j].x, c.pos[j].y, c.pos[j].z], at * 3);
      nrm.set([c.nrm[j].x, c.nrm[j].y, c.nrm[j].z], at * 3);
      col.set(c.col[j], at * 3);
      uv.set(c.uv[j], at * 2);
      centre.set([mid.x, mid.y, mid.z], at * 3);
      sway[at] = c.sway[j];
      grown.push(c.pos[j].clone().sub(mid).multiplyScalar(grow).add(mid));
    }
    const b = 4 * w;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aCentre', new THREE.BufferAttribute(centre, 3));
  g.setAttribute('aSway', new THREE.BufferAttribute(sway, 1));
  g.setIndex(idx);
  g.setDrawRange(0, idx.length);
  g.computeBoundingSphere();
  // Where the cards reach at their largest: the box of their grown corners, and the farthest of them from its middle.
  const box = new THREE.Box3().setFromPoints(grown), mid = box.getCenter(v3());
  let r = 0;
  for (const p of grown) r = Math.max(r, p.distanceTo(mid));
  return { geo: g, reach: new THREE.Sphere(mid, r) };
}

/**
 * The stump, TRUNK_R round and STUMP tall: its side bark (u up it in metres, the trunk's foot's copies round), open at its
 * foot, and its cut face pale, mapped so the bark's ridges run round it as rings.
 */
function stumpGeometry(metres: number): THREE.BufferGeometry {
  const buf: BarkBuf = { pos: [], nrm: [], uv: [], col: [], idx: [] }, n = STUMP_SIDES;
  const round = copiesRound(TRUNK_R) * metres, arc = (2 * Math.PI * TRUNK_R) / n;
  for (let i = 0; i <= n; i++) {
    const phi = (Math.PI * 2 * i) / n, c = Math.cos(phi), s = Math.sin(phi), v = (i / n) * round;
    for (const y of [0, STUMP]) {
      buf.pos.push(TRUNK_R * c, y, TRUNK_R * s);
      buf.nrm.push(c, 0, s);
      buf.uv.push(y, v);
      buf.col.push(1, 1, 1);
    }
  }
  for (let i = 0; i < n; i++) {
    const b0 = 2 * i, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3;
    buf.idx.push(b1, b0, t0, b1, t0, t1); // round from +x toward +z, counter-clockwise seen from outside
  }
  // The cut face: a fan, a centre of its own for each wedge; v is the distance out from the middle (rings), u along the rim.
  for (let i = 0; i < n; i++) {
    const base = buf.pos.length / 3, p0 = (Math.PI * 2 * i) / n, p1 = (Math.PI * 2 * (i + 1)) / n;
    for (const [x, z, u, v] of [
      [0, 0, (i + 0.5) * arc, PITH],
      [TRUNK_R * Math.cos(p0), TRUNK_R * Math.sin(p0), i * arc, PITH + TRUNK_R * RINGS],
      [TRUNK_R * Math.cos(p1), TRUNK_R * Math.sin(p1), (i + 1) * arc, PITH + TRUNK_R * RINGS],
    ] as const) {
      buf.pos.push(x, STUMP, z);
      buf.nrm.push(0, 1, 0);
      buf.uv.push(u, v);
      buf.col.push(CUT[0], CUT[1], CUT[2]);
    }
    buf.idx.push(base, base + 2, base + 1); // counter-clockwise seen from above
  }
  return barkGeometry(buf);
}

// --- Materials ----------------------------------------------------------------------------------------------------------

/** The patched foliage program's key (P5): every forest's cards share the one program, and no other material does. */
const FOLIAGE_KEY = 'trees:foliage';
/** three's normal_fragment_begin without the back face's flip: a card's two faces keep the normal it was given (the mockup's keepNormals). */
const NORMAL_BEGIN_NO_FLIP = THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');
const f3 = (x: number): string => x.toFixed(3);

const VERTEX_HEAD = /* glsl */ `#include <common>
uniform float uTime;
uniform float uCard;
attribute vec3 aCentre;
attribute float aSway;
${WIND_GLSL}`;

/**
 * After begin_vertex: the card grows from its centre by uCard, then its vertex moves with the wind at its place in the
 * world, windAt held to ±1, by SWAY m at the card's far edge (aSway 1) and none where it meets its limb. The move is
 * along the world's wind, taken back into the shape's frame (its instance's turn and uniform scale undone).
 */
const VERTEX_SWAY = /* glsl */ `#include <begin_vertex>
transformed = aCentre + ( transformed - aCentre ) * uCard;
mat3 swayFrame = mat3( modelMatrix );
vec4 swayAt = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  swayFrame = swayFrame * mat3( instanceMatrix );
  swayAt = instanceMatrix * swayAt;
#endif
swayAt = modelMatrix * swayAt;
vec3 swayMove = vec3( ${f3(WIND_DIR.x)}, ${f3(WIND_DIR.y)}, ${f3(WIND_DIR.z)} ) * ( clamp( windAt( swayAt.xyz ), -1.0, 1.0 ) * ${f3(SWAY)} * aSway );
// A little variation in stiffness along the boughs. The factor never
// exceeds one, so the same reach bound is valid at every detail level.
swayMove *= 0.76 + 0.24 * fract(dot(aCentre.xz, vec2(2.97, 4.31)));
transformed += transpose( swayFrame ) * swayMove / max( dot( swayFrame[ 0 ], swayFrame[ 0 ] ), 1e-8 );`;

/**
 * The far edge of the foliage fade, in metres from the camera (R32): a card nearer the camera than it fades out over the
 * CHASE.see.band m before it, so a third-person camera standing in a pine's boughs shows you, not needles. One object
 * for good, as WIND.uTime: both card materials hold its uniform by reference. Game writes it each frame it places the
 * camera (the subject's distance plus CHASE.see.past in third person, 0 in first); a page that never writes it keeps 0,
 * at which the fade's factor is exactly 1.0 for every fragment.
 */
export const FOLIAGE_SEE: { readonly uSee: { value: number } } = { uSee: { value: 0 } };

const FRAGMENT_HEAD = /* glsl */ `#include <common>
uniform float uSee;`;

/**
 * Before three's alpha test: the card's alpha times 0 nearer the camera than uSee − band, 1 from uSee on (vViewPosition
 * is the standard material's own varying, the fragment in the camera's frame). So the alpha test (alphaToCoverage's too)
 * sees the faded alpha, and the shadow pass, with its own depth materials, keeps the needles.
 */
const FRAGMENT_SEE = /* glsl */ `diffuseColor.a *= smoothstep( uSee - ${f3(CONFIG.CHASE.see.band)}, uSee, length( vViewPosition ) );
#include <alphatest_fragment>`;

/** The mockup's foliage material on a card set, its wind, Detail distance and third-person fade (R32) patched in. */
function foliageMaterial(set: SurfaceSet, uCard: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: set.map, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.78, metalness: 0, alphaToCoverage: true,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = WIND.uTime;
    sh.uniforms.uCard = uCard;
    sh.uniforms.uSee = FOLIAGE_SEE.uSee;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', VERTEX_HEAD).replace('#include <begin_vertex>', VERTEX_SWAY);
    const foliage = sh.fragmentShader
      .replace('#include <common>', FRAGMENT_HEAD)
      .replace('#include <normal_fragment_begin>', NORMAL_BEGIN_NO_FLIP)
      .replace('#include <alphatest_fragment>', FRAGMENT_SEE);
    sh.fragmentShader = leafLight(foliage, 'smoothstep(0.0, 0.08, diffuseColor.g - diffuseColor.r)');
  };
  mat.customProgramCacheKey = () => FOLIAGE_KEY;
  return mat;
}

/** Trunks, limbs and stumps: the bark set, unpatched (three's standard program), its colour the vertex colour. */
function barkMaterial(set: SurfaceSet): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughness: set.rough, metalness: 0, vertexColors: true });
}

interface Materials { bark: THREE.MeshStandardMaterial; leaf: THREE.MeshStandardMaterial; needle: THREE.MeshStandardMaterial; metres: number }

/** A forest's materials: its foliage shares one uCard. */
function materials(s: Surfaces, uCard: { value: number }): Materials {
  const bark = s.set('bark');
  return { bark: barkMaterial(bark), leaf: foliageMaterial(s.set('leaf'), uCard), needle: foliageMaterial(s.set('needle'), uCard), metres: bark.metres };
}

// --- Instances ------------------------------------------------------------------------------------------------------------

/** One shape's two meshes, with `count` instances. */
interface ShapeMeshes {
  readonly bark: THREE.InstancedMesh;
  readonly leaves: THREE.InstancedMesh;
  /** Its cards: the draw range takes a share of them, six indices each. */
  readonly cards: number;
  /** The leaves' reach in the shape's frame, at the largest cards. */
  readonly reach: THREE.Sphere;
}

function shapeMeshes(shape: TreeShape, m: Materials, count: number): ShapeMeshes {
  const parts = partsOf(shape, m.metres), { geo, reach } = cardGeometry(parts.cards, parts.seed);
  const bark = new THREE.InstancedMesh(barkGeometry(parts.bark), m.bark, count);
  const leaves = new THREE.InstancedMesh(geo, shape === 'pine' ? m.needle : m.leaf, count);
  bark.name = `trees:${shape}:bark`;
  leaves.name = `trees:${shape}:leaves`;
  bark.castShadow = false;
  leaves.castShadow = true;
  bark.receiveShadow = leaves.receiveShadow = true;
  return { bark, leaves, cards: parts.cards.length, reach };
}

/** Sets a fixed culling sphere (P4): `local` about every instance's matrix as set now, grown by `margin` m. */
function fixSphere(mesh: THREE.InstancedMesh, local: THREE.Sphere, margin: number): void {
  const out = new THREE.Sphere(), one = new THREE.Sphere(), m = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    one.copy(local).applyMatrix4(m);
    if (i === 0) out.copy(one);
    else out.union(one);
  }
  out.radius += margin;
  mesh.boundingSphere = out;
}

/** Fixes both meshes' spheres for the instances set now: the leaves' at their largest cards and swayed. */
function fixSpheres(s: ShapeMeshes): void {
  fixSphere(s.bark, s.bark.geometry.boundingSphere!, 0);
  fixSphere(s.leaves, s.reach, SWAY);
}

/** Thins every shape's cards to Detail distance `detail`'s share, and sets their scale. */
function thin(shapes: readonly ShapeMeshes[], uCard: { value: number }, detail: GraphicsValues['detail']): void {
  const [share, scale] = LEAF_SHARE[detail];
  for (const s of shapes) s.leaves.geometry.setDrawRange(0, Math.round(share * s.cards) * 6);
  uCard.value = scale;
}

/** Tree `i`'s matrix, turned by a seeded yaw and scaled so its trunk is its collision circle; `tall` scales its height (a stump's 1). */
function treeMatrix(i: number, tall?: number): THREE.Matrix4 {
  const t = TREES[i], s = t.r / TRUNK_R, yaw = mulberry32(hashKey('treeYaw', i))() * Math.PI * 2;
  return new THREE.Matrix4().compose(v3(t.x, 0, t.z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), v3(s, tall ?? s, s));
}

/** Tree `i`'s tint: up to ±6 % brighter or darker and ±2 % warmer or cooler, so no channel strays over ±8 %. */
function treeTint(i: number): THREE.Color {
  const R = mulberry32(hashKey('treeTint', i)), light = (R() * 2 - 1) * 0.06, warm = (R() * 2 - 1) * 0.02;
  return new THREE.Color(1 + light + warm, 1 + light, 1 + light - warm);
}

class ForestGroup extends THREE.Group implements Forest {
  private down = 0;

  /** `standing[k][s]`: how many of shape s's instances stand with the first k of FELL_ORDER felled. */
  constructor(private readonly shapes: readonly ShapeMeshes[], private readonly standing: readonly (readonly number[])[], private readonly stumps: THREE.InstancedMesh) {
    super();
  }

  get felled(): number {
    return this.down;
  }

  fell(count: number): void {
    const to = Number.isNaN(count) ? 0 : Math.max(0, Math.min(FELL_ORDER.length, Math.floor(count)));
    if (to === this.down) return;
    this.shapes.forEach((s, k) => { s.bark.count = s.leaves.count = this.standing[to][k]; });
    this.stumps.count = to;
    this.down = to;
  }
}

/**
 * The forest: a tree of its kind on every trunk circle of TREES, and a stump for every tree of FELL_ORDER, drawn as many
 * as are felled (none at first). Wears `s`'s bark, leaf and needle sets (the session's by default, asked for as it is
 * built). Until told the graphics values, it draws as `far`: every card, at its size.
 */
export function buildForest(s: Surfaces = sessionSurfaces()): Forest {
  const uCard = { value: 1 }, m = materials(s, uCard);
  const shapeOf = TREES.map((_, i) => TREE_SHAPES.indexOf(treeShape(i)));
  const shapes = TREE_SHAPES.map((shape, k) => shapeMeshes(shape, m, shapeOf.filter((x) => x === k).length));
  // Each shape's instances: its trees never felled, then those of FELL_ORDER from the last felled to the first. The first
  // k felled are then every shape's last instances, and felling k draws each shape's first standing[k][shape].
  const falls = new Set(FELL_ORDER), slots = TREE_SHAPES.map(() => 0), tints = TREES.map((_, i) => treeTint(i));
  for (const i of [...TREES.keys()].filter((i) => !falls.has(i)).concat(FELL_ORDER.slice().reverse())) {
    const sm = shapes[shapeOf[i]], slot = slots[shapeOf[i]]++, at = treeMatrix(i);
    for (const mesh of [sm.bark, sm.leaves]) {
      mesh.setMatrixAt(slot, at);
      mesh.setColorAt(slot, tints[i]);
    }
  }
  shapes.forEach(fixSpheres);
  const standing = [slots];
  FELL_ORDER.forEach((i, k) => standing.push(standing[k].map((n, sh) => (sh === shapeOf[i] ? n - 1 : n))));

  const stumps = new THREE.InstancedMesh(stumpGeometry(m.metres), m.bark, FELL_ORDER.length);
  stumps.name = 'trees:stumps';
  stumps.castShadow = false;
  stumps.receiveShadow = true;
  FELL_ORDER.forEach((i, k) => {
    stumps.setMatrixAt(k, treeMatrix(i, 1));
    stumps.setColorAt(k, tints[i]);
  });
  fixSphere(stumps, stumps.geometry.boundingSphere!, 0);
  stumps.count = 0;

  const forest = new ForestGroup(shapes, standing, stumps);
  forest.name = 'trees';
  for (const sm of shapes) forest.add(sm.bark, sm.leaves);
  forest.add(stumps);
  return makeAware(forest, { graphics: (v) => thin(shapes, uCard, v.detail) });
}

/**
 * One tree of `shape` alone, at the origin at scale 1, untinted: the forest's meshes and materials with one instance, aware
 * of Detail distance as the forest is. For the probe scene (P9), which measures what one shape costs at each preset.
 */
export function buildTree(shape: TreeShape, s: Surfaces = sessionSurfaces()): THREE.Group {
  const uCard = { value: 1 }, sm = shapeMeshes(shape, materials(s, uCard), 1), white = new THREE.Color(1, 1, 1), at = new THREE.Matrix4();
  for (const mesh of [sm.bark, sm.leaves]) {
    mesh.setMatrixAt(0, at);
    mesh.setColorAt(0, white);
  }
  fixSpheres(sm);
  const g = new THREE.Group();
  g.name = `tree:${shape}`;
  g.add(sm.bark, sm.leaves);
  return makeAware(g, { graphics: (v) => thin([sm], uCard, v.detail) });
}
