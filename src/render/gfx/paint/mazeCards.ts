import { clamp01, mix } from './noise';
import type { CardSet, SetSpec, TexelSet } from './pbr';

// The maze's cards, by name: its ivy, ferns and weeds, and the dust's puff (stage 3, Task 6), ported from the approved
// mockup's canvas 2D (mockup-maze.html: ivyLeafTex, ivyClusterTex, ivyCurtainTex, fernTex, weedLeafTex) and drawn
// without a canvas: each stamp fills the texels whose centres its shape covers, so every texel is cut out or clear, with
// no fringe, and a stroke or a vein is a line of texels. A stamp draws in canvas coordinates (y down) at the card's High
// size, so row 0 is the top, as the stage 2 cards' (a material flips v); put lands it on the texel at any other side.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

type Rgb = readonly [number, number, number];
type Put = (x: number, y: number, r: number, g: number, b: number) => void;
/** The colour of the texel whose centre is (x, y), in a scratch array that is read before the next call. */
type Colour = (x: number, y: number) => Rgb;

/**
 * Test instrumentation: the candidate texels the stamps have visited so far (each texel a shape's scan looks at, written
 * or not), so a test can bound the work of a step, which a count of texels written cannot (a diagonal line's bounding
 * box is mostly empty).
 */
export const work = { ticks: 0 };

/** The mockup's rgb(c, s): each channel scaled, at most 255, floored. */
const shade = (c: Rgb, s: number): Rgb => [Math.min(255, c[0] * s) | 0, Math.min(255, c[1] * s) | 0, Math.min(255, c[2] * s) | 0];
const hex = (n: number): Rgb => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

/**
 * A line `w` wide from (x0, y0) to (x1, y1), round at both ends, in one colour. Each row looks only at the texels the
 * segment's part within that row's band (the row's centre, r either way) can reach, so a diagonal line costs about the
 * texels it covers, not its bounding box.
 */
function line(put: Put, x0: number, y0: number, x1: number, y1: number, w: number, c: Rgb | Colour): void {
  const r = w / 2, dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
  for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.max(y0, y1) + r; y++) {
    const yc = y + 0.5;
    // The parameters t of the segment whose points lie within r of this row's centre line.
    let t0 = 0, t1 = 1;
    if (dy === 0) {
      if (Math.abs(y0 - yc) > r) continue;
    } else {
      const a = (yc - r - y0) / dy, b = (yc + r - y0) / dy;
      t0 = Math.max(0, Math.min(a, b));
      t1 = Math.min(1, Math.max(a, b));
      if (t0 > t1) continue;
    }
    const xa = x0 + t0 * dx, xb = x0 + t1 * dx;
    const lo = Math.floor(Math.min(xa, xb) - r), hi = Math.max(xa, xb) + r;
    work.ticks += Math.max(0, Math.floor(hi) - lo + 1);
    for (let x = lo; x <= hi; x++) {
      const px = x + 0.5 - x0, py = yc - y0, t = len2 > 0 ? clamp01((px * dx + py * dy) / len2) : 0;
      const ex = px - t * dx, ey = py - t * dy;
      if (ex * ex + ey * ey > r * r) continue;
      const k = typeof c === 'function' ? c(x + 0.5, yc) : c;
      put(x, y, k[0], k[1], k[2]);
    }
  }
}

/** One fern pinna, elliptical, its base at local x = a and its tip at -a. */
function pinna(put: Put, cx: number, cy: number, a: number, b: number, rot: number, c: Rgb): void {
  const co = Math.cos(rot), si = Math.sin(rot), ex = Math.hypot(a * co, b * si), ey = Math.hypot(a * si, b * co);
  for (let y = Math.floor(cy - ey); y <= cy + ey; y++) {
    for (let x = Math.floor(cx - ex); x <= cx + ex; x++) {
      work.ticks++;
      const px = x + 0.5 - cx, py = y + 0.5 - cy, lx = px * co + py * si, ly = -px * si + py * co;
      if ((lx * lx) / (a * a) + (ly * ly) / (b * b) > 1) continue;
      // Side veins fan out from the rib. Warm the tips exposed to the sky
      // and cool the shaded bases where the neighbouring pinnae overlap.
      const tip = -lx / a, across = Math.abs(ly), ridge = Math.max(0, 1 - across * 0.8);
      const phase = (lx + across * 0.72) * 0.23;
      const vein = Math.max(0, 1 - Math.abs(phase - Math.round(phase)) * 4);
      const light = 0.93 + 0.23 * tip + 0.31 * ridge + 0.13 * vein + (ly * co < 0 ? 0.1 : -0.1);
      put(x, y, c[0] * (light + 0.19 * tip + 0.12 * ridge), c[1] * light, c[2] * (light - 0.22 * tip));
    }
  }
}

/**
 * Row `y` of the polygon `pts` (x, y pairs): the texels whose centres lie inside it, by the even-odd rule, each coloured
 * by `colour`. The crossings of the row's centre line with the edges are sorted, and each pair bounds a run.
 */
function fillRow(put: Put, pts: readonly number[], y: number, colour: Colour): void {
  const yc = y + 0.5, xs: number[] = [], n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const y0 = pts[2 * j + 1], y1 = pts[2 * i + 1];
    if (y0 <= yc !== y1 <= yc) xs.push(pts[2 * j] + ((yc - y0) / (y1 - y0)) * (pts[2 * i] - pts[2 * j]));
  }
  // Most rows cross a single leaf twice, so skip a full sort there.
  if (xs.length === 2) {
    if (xs[1] < xs[0]) [xs[0], xs[1]] = [xs[1], xs[0]];
  } else if (xs.length > 2) xs.sort((p, q) => p - q);
  work.ticks += n;
  for (let k = 0; k + 1 < xs.length; k += 2) {
    for (let x = Math.ceil(xs[k] - 0.5); x + 0.5 < xs[k + 1]; x++) {
      work.ticks++;
      const c = colour(x + 0.5, yc);
      put(x, y, c[0], c[1], c[2]);
    }
  }
}

/** The polygon `pts` filled, row by row. */
function fillPoly(put: Put, pts: readonly number[], colour: Colour): void {
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < pts.length; i += 2) {
    lo = Math.min(lo, pts[i]);
    hi = Math.max(hi, pts[i]);
  }
  for (let y = Math.floor(lo); y <= hi; y++) fillRow(put, pts, y, colour);
}

/** Cubic bezier segments p0 → p3 (controls p1, p2) appended to `pts` as `STEPS` points each, p0 left to the last curve. */
const STEPS = 12;
function bezier(pts: number[], x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
  for (let k = 1; k <= STEPS; k++) {
    const t = k / STEPS, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    pts.push(a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3);
  }
}

/** A leaf drawn about (cx, cy) turned by `rot`: the outline `local` (x, y pairs in its own frame) filled by `colour` of the local point. */
function turned(put: Put, cx: number, cy: number, rot: number, local: readonly number[], colour: (lx: number, ly: number) => Rgb): void {
  const co = Math.cos(rot), si = Math.sin(rot), pts: number[] = [];
  for (let i = 0; i < local.length; i += 2) pts.push(cx + local[i] * co - local[i + 1] * si, cy + local[i] * si + local[i + 1] * co);
  fillPoly(put, pts, (x, y) => {
    const dx = x - cx, dy = y - cy;
    return colour(dx * co + dy * si, -dx * si + dy * co);
  });
}

/** A stroke between two points of a leaf's own frame, drawn turned and shifted as the leaf is. */
function rib(put: Put, cx: number, cy: number, rot: number, x0: number, y0: number, x1: number, y1: number, w: number, c: Rgb): void {
  const co = Math.cos(rot), si = Math.sin(rot);
  line(put, cx + x0 * co - y0 * si, cy + x0 * si + y0 * co, cx + x1 * co - y1 * si, cy + x1 * si + y1 * co, w, c);
}

/** A curve of `STEPS` segments drawn as a stroke: a quadratic from (x0, y0) by (qx, qy) to (x1, y1). */
function quad(put: Put, x0: number, y0: number, qx: number, qy: number, x1: number, y1: number, w: number, c: Rgb): void {
  let px = x0, py = y0;
  for (let k = 1; k <= STEPS; k++) {
    const t = k / STEPS, u = 1 - t, x = u * u * x0 + 2 * u * t * qx + t * t * x1, y = u * u * y0 + 2 * u * t * qy + t * t * y1;
    line(put, px, py, x, y, w, c);
    px = x;
    py = y;
  }
}

const scratch: [number, number, number] = [0, 0, 0];
/** The mockup's linear gradient between two colours at t (0..1, padded beyond), in the shared scratch colour. */
function between(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  scratch[0] = mix(a[0], b[0], k);
  scratch[1] = mix(a[1], b[1], k);
  scratch[2] = mix(a[2], b[2], k);
  return scratch;
}

/**
 * A step paints eight stamps (pbr.ts), and on a page with no worker a step must stay well under the 2 ms slice, so a
 * stamp that is heavy (a leaf, a pair of pinnae) is given `stride` stamps of its own: it is drawn at every `stride`th
 * index, from index / stride, and the stamps between draw nothing and draw no random numbers. A step then holds
 * 8 / stride of them. A card's count is stride times its units.
 */
const paced = (stride: number, stamp: (unit: number, rand: () => number, put: Put) => void): CardSet['stamp'] =>
  (i, rand, put) => {
    if (i % stride === 0) stamp(i / stride, rand, put);
  };

// --- The ivy leaf: one Hedera leaf of five pointed lobes on a 256 card (ivyLeafTex) ------------------------------------

const IVY_SIZE = 256;
/** The lobes: [angle clockwise from up, length, width in radians]. */
const LOBES: readonly (readonly [number, number, number])[] = [[0, 116, 0.62], [1.08, 92, 0.55], [-1.08, 92, 0.55], [2.05, 66, 0.55], [-2.05, 66, 0.55]];
const IVY_CENTRE = 128;
/** No lobe reaches farther than this from the centre, and none comes nearer than LEAF_CORE (the cordate notch). */
const LEAF_REACH = 116;
const LEAF_CORE = 16;
const IVY_BASE = 160; // the veins start here, the petiole's end
const IVY_DEEP = hex(0x25452e);
const IVY_LIGHT = hex(0x608448);
const VEIN = hex(0xb3c689);
const VEIN_ALPHA = 0.75;
const PETIOLE = hex(0x4a5a2a);

/** The leaf's radius at angle th (clockwise from up): the lobes over a base of 40, notched at the back. */
function leafRadius(th: number): number {
  let r = 40;
  for (const [a, L, w] of LOBES) {
    let d = Math.abs(th - a);
    d = Math.min(d, Math.PI * 2 - d);
    r = Math.max(r, L * Math.max(0, 1 - d / w) ** 0.9);
  }
  let d = Math.abs(th - Math.PI);
  d = Math.min(d, Math.PI * 2 - d);
  return r * (1 - 0.6 * Math.exp(-((d / 0.32) ** 2)));
}

const insideLeaf = (x: number, y: number): boolean => {
  const dx = x - IVY_CENTRE, dy = y - IVY_CENTRE;
  return Math.hypot(dx, dy) <= leafRadius(Math.atan2(dx, -dy));
};

/**
 * The mockup's radial gradient (circle 10 at (128, 200) out to circle 140 at (128, 120)): the stop, 0..1, of the largest
 * circle on the way that passes through the point. Always real, for the first circle lies within the second.
 */
function leafStop(x: number, y: number): number {
  const px = x - 128, py = y - 200, dcy = -80, dr = 130, r0 = 10;
  const a = dcy * dcy - dr * dr, b = py * dcy + r0 * dr, c = px * px + py * py - r0 * r0;
  return (b - Math.sqrt(b * b - a * c)) / a;
}

// Unit vectors along the five primary veins. Project onto the nearest one to keep the folds and
// branching veins aligned with its lobe, including the two that grow back toward the stem.
const RIBS = LOBES.map(([a, length]) => {
  const x = Math.sin(a) * length * 0.92, y = IVY_CENTRE - IVY_BASE - Math.cos(a) * length * 0.92;
  const span = Math.hypot(x, y);
  return { x: x / span, y: y / span, span };
});

const leafColour: Colour = (x, y) => {
  const dx = x - IVY_CENTRE, dy = y - IVY_BASE;
  let nearest = RIBS[0], along = -Infinity;
  for (const rib of RIBS) {
    const d = dx * rib.x + dy * rib.y;
    if (d > along) { along = d; nearest = rib; }
  }
  const across = dy * nearest.x - dx * nearest.y, width = Math.abs(across);
  // Side veins sweep toward the tip, fading before the next lobe. The fold reads through small mips.
  const phase = (along - width * (0.48 + 0.018 * width)) / (nearest.span * 0.16);
  const branch = Math.max(0, 1 - Math.abs(phase - Math.round(phase)) * 9);
  const light = Math.max(0, 1 - width / 23) * ((across > 0 ? 0.16 : -0.16) + branch * 0.38);
  // The oldest part of the blade is a cooler green. Short ochre streaks
  // follow each side vein out toward the thinner growing edge.
  const margin = clamp01(along / nearest.span + width * 0.017 - 0.57) * (0.8 + branch);
  between(IVY_LIGHT, IVY_DEEP, leafStop(x, y));
  scratch[0] += light * 76 + 52 * margin;
  scratch[1] += light * 93 + 36 * margin;
  scratch[2] += light * 46 - 12 * margin;
  return scratch;
};

/** The veins and the petiole are a stamp of their own each, this many stamps apart: one to a step. */
const VEIN_STRIDE = 8;

/**
 * The leaf in the mockup's order: stamps 0 to 255 the leaf's rows, filled; then, one to a step, the five veins, pale at
 * three quarters over the leaf (alone, where they start below it); then the petiole.
 */
function ivyLeafStamp(i: number, _rand: () => number, put: Put): void {
  if (i < IVY_SIZE) {
    const y = i + 0.5;
    for (let x = 0; x < IVY_SIZE; x++) {
      const dx = x + 0.5 - IVY_CENTRE, dy = y - IVY_CENTRE, d2 = dx * dx + dy * dy;
      // Only the texels between the core and the reach need the lobes' sum.
      if (d2 > LEAF_REACH * LEAF_REACH || (d2 > LEAF_CORE * LEAF_CORE && Math.sqrt(d2) > leafRadius(Math.atan2(dx, -dy)))) continue;
      const c = leafColour(x + 0.5, y);
      put(x, i, c[0], c[1], c[2]);
    }
    work.ticks += IVY_SIZE;
    return;
  }
  const k = (i - IVY_SIZE) / VEIN_STRIDE;
  if (!Number.isInteger(k)) return;
  if (k < LOBES.length) {
    const [a, L] = LOBES[k];
    const tint: [number, number, number] = [0, 0, 0];
    line(put, 128, IVY_BASE, IVY_CENTRE + Math.sin(a) * L * 0.92, IVY_CENTRE - Math.cos(a) * L * 0.92, 2.6, (x, y) => {
      const under = insideLeaf(x, y) ? leafColour(x, y) : null;
      for (let j = 0; j < 3; j++) tint[j] = under ? mix(under[j], VEIN[j], VEIN_ALPHA) : VEIN[j];
      return tint;
    });
  } else {
    quad(put, 128, 256, 124, 210, 128, 166, 4, PETIOLE);
  }
}

/**
 * The blade and its veins fill this box of the card, in texels at its High size, row 0 the top of the picture: x0..x1
 * and y0..y1, the far edges excluded. The leaf is about a third of the card, so a quad that shows one leaf crops its
 * corners, and its UVs, to it. The petiole runs below the box, down the middle (bending a few texels left), from row 164
 * to the last.
 *
 * Which v that is depends on the texture. The game gets every set as a THREE.DataTexture (Surfaces; flipY false), where
 * row 0 is v = 0 and texel row y is at v = y / 256: the box is then v 0.0508 (y0 = 13, the leaf's tip) to 0.629 (y1 =
 * 161, its base), u 0.1836 to 0.8164, and in a quad whose v runs up the leaf is upside down unless the consumer maps v
 * to 1 - v (as the ground exhibit does for the stage 2 cards). `ivyLeafUV` gives those numbers. (A CanvasTexture, flipY
 * true, would put row 0 at v = 1, and y0 at 0.949; no maze card reaches one: textures.ts makes only the seven legacy
 * textures that way, and Task 10's vine, drawn by `curtainStamp`, is the only card-like one among them.)
 */
export const IVY_LEAF_BOX = { x0: 47, y0: 13, x1: 209, y1: 161 } as const;

/** IVY_LEAF_BOX in texture coordinates of a DataTexture (flipY false): row 0 at v = 0, so v0 is the leaf's tip. */
export function ivyLeafUV(): { u0: number; v0: number; u1: number; v1: number } {
  const { x0, y0, x1, y1 } = IVY_LEAF_BOX;
  return { u0: x0 / IVY_SIZE, v0: y0 / IVY_SIZE, u1: x1 / IVY_SIZE, v1: y1 / IVY_SIZE };
}

const ivyLeaf: CardSet = {
  kind: 'card', size: IVY_SIZE, count: IVY_SIZE + VEIN_STRIDE * LOBES.length + 1, seed: 1, flat: [89, 120, 66], stamp: ivyLeafStamp,
};

// --- The ivy mass: 70 leaves round the middle of a 512 card, on 7 stems (ivyClusterTex) ------------------------------------

const MASS_SIZE = 512;
const MASS_STEMS = 7;
const MASS_LEAVES = 70;
/** Stamps to a stem or a leaf: a step paints two leaves (see `paced`). */
const MASS_STRIDE = 4;
const MASS_PALETTE: readonly Rgb[] = [[42, 66, 34], [52, 78, 40], [36, 58, 30], [60, 82, 42]];
const MASS_STEM = hex(0x3a3020);

/** The leaf's outline in its own frame: pointed at both ends, a bezier either side (the mockup's two curves). */
function massOutline(L: number): number[] {
  const W = L * 0.75, pts = [-L / 2, 0];
  bezier(pts, -L / 2, 0, -L / 3, -W, L / 6, -W * 1.1, L / 2, 0);
  bezier(pts, L / 2, 0, L / 6, W * 1.1, -L / 3, W, -L / 2, 0);
  return pts;
}

/** Unit 0 to 6 the stems, each out from the middle by a bend; units 7 to 76 the leaves, each from the sequence in the mockup's order. */
function massUnit(i: number, rand: () => number, put: Put): void {
  const m = MASS_SIZE / 2;
  if (i < MASS_STEMS) {
    const a = rand() * Math.PI * 2;
    quad(put, m, m, m + Math.cos(a + 0.4) * 100, m + Math.sin(a + 0.4) * 100, m + Math.cos(a) * 220, m + Math.sin(a) * 220, 2, MASS_STEM);
    return;
  }
  const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 215, x = m + Math.cos(a) * d, y = m + Math.sin(a) * d;
  const L = 40 + rand() * 34, rot = a + (rand() - 0.5) * 1.3;
  const c = MASS_PALETTE[(rand() * MASS_PALETTE.length) | 0], s = 0.72 + rand() * 0.42;
  const dark = shade(c, s * 0.7), light = shade(c, s * 1.12);
  turned(put, x, y, rot, massOutline(L), (lx) => between(dark, light, (lx + L / 2) / L));
  rib(put, x, y, rot, -L / 2, 0, L / 2.2, 0, 1.1, shade(c, s * 1.4));
}

const ivyMass: CardSet = {
  kind: 'card', size: MASS_SIZE, count: MASS_STRIDE * (MASS_STEMS + MASS_LEAVES), seed: 8, flat: [40, 60, 31], stamp: paced(MASS_STRIDE, massUnit),
};

// --- The ivy curtain: 520 leaves hanging on 9 stems, denser down the middle, wrapped top to bottom (ivyCurtainTex) ---------

const CURTAIN_W = 256;
const CURTAIN_H = 768;
const CURTAIN_STEMS = 9;
const CURTAIN_LEAVES = 520;
/** Stamps to a stem or a leaf: a step paints two leaves (see `paced`). */
const CURTAIN_STRIDE = 4;
const CURTAIN_PALETTE: readonly Rgb[] = [[47, 80, 56], [71, 101, 44], [36, 64, 40], [92, 112, 45], [48, 89, 48]];
const BRONZE: Rgb = [128, 94, 47];
const CURTAIN_STEM = hex(0x3e3a30);

/** The leaf's outline in its own frame: its tip at -L / 2 and its base at L / 2. */
function curtainOutline(L: number): number[] {
  const W = L * 0.8, pts = [0, L / 2];
  bezier(pts, 0, L / 2, -W, L / 4, -W * 0.8, -L / 3, 0, -L / 2);
  bezier(pts, 0, -L / 2, W * 0.8, -L / 3, W, L / 4, 0, L / 2);
  return pts;
}

/**
 * The curtain's stamp for a card `ht` texels tall (768; the legacy vine's card is 512), CURTAIN_STAMPS of them: units 0 to
 * 8 the stems, each a wavering line the whole height, two turns of a sine, so it meets itself over the seam; then the
 * 520 leaves, each drawn again a card's height above and below where it reaches over the edge, so the curtain tiles.
 * Each unit has CURTAIN_STRIDE stamps (see `paced`).
 */
export function curtainStamp(ht: number): CardSet['stamp'] {
  const W = CURTAIN_W;
  return paced(CURTAIN_STRIDE, (i, rand, put) => {
    if (i < CURTAIN_STEMS) {
      const x0 = 20 + rand() * (W - 40), ph = rand() * 6.3;
      let px = 0, py = 0;
      for (let y = -10; y <= ht + 10; y += 12) {
        const x = x0 + Math.sin((y / ht) * Math.PI * 2 * 2 + ph) * 8;
        if (y > -10) line(put, px, py, x, y, 2, CURTAIN_STEM);
        px = x;
        py = y;
      }
      return;
    }
    const x = W / 2 + ((rand() + rand() + rand() - 1.5) / 1.5) * W * 0.52, y = rand() * ht, L = 30 + rand() * 26, rot = (rand() - 0.5) * 2.2 + Math.PI;
    // The first leaves sit behind the later ones. Keep their centres in
    // shade, leaving occasional older bronze leaves between the fresh tips.
    const age = rand(), depth = (i - CURTAIN_STEMS) / CURTAIN_LEAVES;
    const c = age < 0.038 ? BRONZE : CURTAIN_PALETTE[(age * CURTAIN_PALETTE.length) | 0];
    const sc = 0.53 + 0.31 * depth + rand() * 0.45;
    const tip = shade(c, sc * 1.29), base = shade(c, sc * 0.54), vein = shade(c, sc * 1.48), outline = curtainOutline(L);
    for (const dy of [-ht, 0, ht]) {
      if (!(y + dy > -40 && y + dy < ht + 40)) continue;
      turned(put, x, y + dy, rot, outline, (lx, ly) => {
        // Paint in leaf space so its two sides and the veins meet across the vertical wrap.
        const t = 0.5 - ly / L, side = Math.abs(lx) / L;
        // A pair of notches either side of the growing tip. Darken the
        // recessed parts over the layer beneath without opening new gaps.
        const notch = Math.min(1, Math.max(0, (side - 0.17 - Math.abs(t - 0.67) * 0.88) * 6));
        const arc = t - side * (0.35 + 0.45 * side);
        const rib = Math.max(0, 1 - Math.min(Math.abs(arc - 0.22), Math.abs(arc - 0.46)) * L * 0.66);
        return between(base, tip, t + (1 - side * 1.6) * ((lx > 0 ? 0.24 : -0.21) + 0.8 * rib) - 0.61 * notch);
      });
      rib(put, x, y + dy, rot, 0, L / 2, 0, -L / 2.4, 1, vein);
    }
  });
}

/** The curtain's stamps at the 768 card. */
export const CURTAIN_STAMPS = CURTAIN_STRIDE * (CURTAIN_STEMS + CURTAIN_LEAVES);

const ivyCurtain: CardSet = {
  kind: 'card', size: CURTAIN_W, height: CURTAIN_H, count: CURTAIN_STAMPS, seed: 21, flat: [55, 79, 40],
  stamp: curtainStamp(CURTAIN_H),
};

// --- The fern: pairs of pinnae shrinking to the tip, on a 128 × 512 card (fernTex) -----------------------------------------

const FERN_W = 128;
const FERN_H = 512;
const FERN_PALETTE: readonly Rgb[] = [[66, 108, 40], [80, 122, 46], [58, 96, 36], [92, 130, 52]];
const RACHIS = hex(0x4c5a2c);
/** Stamps to a pair of pinnae: a step paints two pairs (see `paced`). */
const FERN_STRIDE = 4;
/** The mockup's `for (t = 0.06; t < 0.98; t += 0.032)`, its float steps and all: a pair of pinnae each. */
const FERN_T: readonly number[] = (() => {
  const ts: number[] = [];
  for (let t = 0.06; t < 0.98; t += 0.032) ts.push(t);
  return ts;
})();

/** Unit k the pair at t = FERN_T[k], left then right, each its green and its brightness in turn; the last unit the rachis. */
function fernUnit(i: number, rand: () => number, put: Put): void {
  if (i >= FERN_T.length) {
    line(put, 64, FERN_H, 64, 12, 3, RACHIS);
    return;
  }
  const t = FERN_T[i], y = FERN_H - t * 500, L = 60 * Math.sin(Math.PI * (0.12 + 0.88 * t)) * (1 - 0.5 * t) + 4;
  for (const s of [-1, 1]) {
    const c = FERN_PALETTE[(rand() * FERN_PALETTE.length) | 0], k = 0.85 + rand() * 0.3, th = s * (Math.PI / 2 - 0.5);
    // The mockup's ellipse at (0, -L / 2) of its frame turned by th: its long axis, L / 2, runs along the turned y.
    pinna(put, 64 + (L / 2) * Math.sin(th), y - (L / 2) * Math.cos(th), L / 2, L * 0.13 + 2, th + Math.PI / 2, shade(c, k));
  }
}

const fern: CardSet = {
  kind: 'card', size: FERN_W, height: FERN_H, count: FERN_STRIDE * (FERN_T.length + 1), seed: 4, flat: [77, 114, 44], stamp: paced(FERN_STRIDE, fernUnit),
};

// --- The weed: a toothed leaf on a 64 × 256 card, its base at the bottom (weedLeafTex) -----------------------------------

const WEED_W = 64;
const WEED_H = 256;
const WEED_BASE = hex(0x5d7a33);
const WEED_TIP = hex(0x4b6e2a);
const MIDRIB = hex(0xa7b07a);

/** The leaf's half-width at t up it, 0..1: a tooth's wave of its own phase. */
const tooth = (t: number, phase: number): number => 27 * Math.sin(Math.PI * Math.pow(t, 0.75)) * (0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 4.5 + phase)));

/** The mockup's outline: the right edge up in 61 steps, then the left edge, its teeth a little out of step, back down. */
const WEED_OUTLINE: readonly number[] = (() => {
  const pts = [32, 256];
  for (let i = 0; i <= 60; i++) pts.push(32 + tooth(i / 60, 0), 256 - (i / 60) * 250);
  for (let i = 60; i >= 0; i--) pts.push(32 - tooth(i / 60, 0.6), 256 - (i / 60) * 250);
  return pts;
})();

const weedColour: Colour = (_x, y) => between(WEED_BASE, WEED_TIP, (256 - y) / 256);

/** Stamps 0 to 255 the leaf's rows; stamp 256 the midrib, from the base to row 20. */
function weedStamp(i: number, _rand: () => number, put: Put): void {
  if (i < WEED_H) fillRow(put, WEED_OUTLINE, i, weedColour);
  else line(put, 32, 256, 32, 20, 2, MIDRIB);
}

const weed: CardSet = {
  kind: 'card', size: WEED_W, height: WEED_H, count: WEED_H + 1, seed: 1, flat: [90, 121, 52], stamp: weedStamp,
};

// --- The puff: the dust's soft round dot, 64 whatever the quality (puffTexture in maze.ts) --------------------------------

/**
 * White, its alpha the legacy puff's, (1 - d)² of the radius d out from the middle: a card's alpha is only ever 0 or 255,
 * so it is a texel set (ruling F-25). It stands in clear: a flat square of dust would show before it is painted.
 */
const puff: TexelSet = {
  kind: 'texels', maps: 1, size: 64, fixed: true, clear: true, metres: 1, strength: 0, rough: 1, flat: [255, 255, 255],
  paint: (u, v, o) => {
    const d = Math.hypot(u - 0.5, v - 0.5) * 2;
    o.r = o.g = o.b = 1;
    o.a = Math.max(0, 1 - d) ** 2;
  },
};

export const MAZE_CARDS: Readonly<Record<string, SetSpec>> = {
  mazeivyleaf: ivyLeaf, mazeivymass: ivyMass, mazeivycurtain: ivyCurtain, mazefern: fern, mazeweed: weed, mazepuff: puff,
};
