import type { PaintJob, PaintShape } from '../painters';
import { clamp01, mulberry32, wrap } from './noise';

// Texture sets: what a surface wears, painted as one job into one byte buffer, its maps back to back. A texel set is an
// albedo with alpha; then (maps 2 and 3) a normal taken from the painted height, as the mockup's pbr() takes it; then
// (maps 3) its roughness as grey. A relief set (the maze's stone) is the maze mockup's paint(): its albedo keeps the
// painter's mask, its normal is the height's real slope with the height in alpha, for parallax, and its third map holds
// cavity shade and roughness. A card is one map of stamps (leaves, needles) on a clear ground. Each step paints one unit
// (a row of one map, or eight stamps), so the bank can paint a set in a worker or in short slices on the page's thread,
// and the bytes are the same however it is stepped. Pure: no three.js, no DOM, no clock, no Math.random.

/** One texel as a painter leaves it: height, display colour, roughness and alpha, all 0..1. */
export interface Texel { h: number; r: number; g: number; b: number; ro: number; a: number }

/**
 * Paints texel (u, v), u and v in (0, 1) at the texel's centre, v = 0 on row 0 (no canvas flip). It must wrap, so the
 * set tiles. It starts each texel at height 0, colour 0, the set's roughness and alpha 1. layer: the tile of a layered
 * set the texel is in, v then being within that tile; the job says 0 for a set without layers. A caller outside a job
 * (a test) may leave it out.
 */
export type TexelPainter = (u: number, v: number, o: Texel, layer?: number) => void;

/**
 * size: the side (its width) at Texture quality High. height: the height at that size, where it is not square; the
 * shape is kept at any side. fixed: the same size at every quality. data: its map holds numbers, not colour (no colour
 * space). clear: it stands in clear (alpha 0) until painted, as a card always does: a sprite drawn with its alpha.
 * flat: the stand-in colour, 0..255, the painted mean; and for a texel set whose alpha is data (a channel of noise), a
 * fourth value, the alpha it stands in at, its painted mean too.
 */
interface Common {
  size: number; height?: number; fixed?: true; data?: true; clear?: true;
  flat: readonly [number, number, number] | readonly [number, number, number, number];
}

/**
 * A relief: the painted heights' range spans `depth` metres of real stone, and `cavity` gains the shade in hollows
 * against a near and a wide blur of the height (the maze mockup's paint(): its depthM and aoK).
 */
export interface Relief { depth: number; cavity: readonly [number, number] }

/**
 * maps 1: an albedo, keeping its painted alpha. 2: an opaque albedo and a normal; the material takes `rough`. 3: an
 * opaque albedo, a normal and a roughness map. metres: the ground one copy covers. strength: how steeply the height
 * reads (the mockup's pbr strength, scaled by w / 512 so a smooth height leans the same at any side). layers: the
 * height holds this many square tiles, top to bottom, each painted and wrapped on its own, so each map's bytes are the
 * tiles' back to back (a texture array's layers); a tile that is not square is refused (P19). Changing `layers` changes
 * the bytes, so it bumps PAINT_VERSION. layerStandIns: each layer's stand-in, in the layers' order, its painted mean
 * colour and roughness, for a stand-in of one texel a layer; `flat` and `rough` are the whole set's. A layered set is
 * never a relief.
 *
 * relief (maps 3 only; `strength` is ignored): the albedo keeps the painter's alpha, its mask (0 in joints and cracks);
 * the normal is the height's slope in metres, the painted range spanning `depth` over `metres` a copy, with the height,
 * 0..1 over that range, in its alpha; the third map holds the cavity shade in R (1 at none, never under 0.2), the
 * roughness in G and 0 in B, to serve as both an aoMap and a roughnessMap. `rough` is its painted roughness's mean.
 */
export interface TexelSet extends Common {
  kind: 'texels'; maps: 1 | 2 | 3; metres: number; strength: number; rough: number; paint: TexelPainter; relief?: Relief;
  layers?: number; layerStandIns?: readonly LayerStandIn[];
}

/** One layer's stand-in: its painted mean colour, 0..255, and its painted roughness's mean, 0..1. */
export interface LayerStandIn { flat: readonly [number, number, number]; rough: number }

/**
 * `count` stamps on a clear ground, drawn by `stamp(i, rand, put)` in order of i, all from the one sequence seeded by
 * `seed`. `put` paints texel (x, y) (floored) opaque in r, g, b (0..255), and ignores texels outside. A stamp draws in
 * the card's texels at its size (High); painted at another side, `put` lands each on the texel there, so the card is
 * the same picture at any side.
 */
export interface CardSet extends Common {
  kind: 'card'; count: number; seed: number;
  stamp(i: number, rand: () => number, put: (x: number, y: number, r: number, g: number, b: number) => void): void;
}

export type SetSpec = TexelSet | CardSet;

/** An RGBA texel, 0..255. */
export type Rgba = readonly [number, number, number, number];

/** How many stamps one step of a card paints. */
export const STAMPS_PER_STEP = 8;

const to8 = (x: number): number => Math.round(clamp01(x) * 255);
const byte = (x: number): number => Math.min(255, Math.max(0, Math.round(x)));

/** The set's shape at a side: that width, its height in the set's proportion, and how many maps its bytes hold. */
export function setShape(spec: SetSpec, side: number): PaintShape {
  const h = spec.height === undefined ? side : Math.max(1, Math.round((side * spec.height) / spec.size));
  return { w: side, h, maps: spec.kind === 'card' ? 1 : spec.maps };
}

/**
 * The set's stand-in texel for each of its maps, until it is painted: its flat colour, at its flat alpha where it has
 * one, else clear for a card or a set marked `clear` (an opaque one would draw a tree, a flame or a puff of smoke as a
 * solid square) and opaque otherwise; a card always clear; a normal facing straight out (a relief's at full height);
 * its roughness as grey, or a relief's as no cavity and its roughness.
 */
export function standIns(spec: SetSpec): Rgba[] {
  const [r, g, b] = spec.flat;
  if (spec.kind === 'card') return [[r, g, b, 0]];
  const out: Rgba[] = [[r, g, b, spec.flat.length === 4 ? spec.flat[3] : spec.clear ? 0 : 255]];
  if (spec.maps > 1) out.push([128, 128, 255, 255]);
  if (spec.maps > 2) {
    const ro = to8(spec.rough);
    out.push(spec.relief ? [255, ro, 0, 255] : [ro, ro, ro, 255]);
  }
  return out;
}

/**
 * The job that paints `spec` at w × h: for a texel set its albedo a span of at most SPAN texels a step, then a row of
 * each later map (a relief's, of each later pass) a step; for a card eight stamps a step and then a row.
 */
export function setJob(spec: SetSpec, w: number, h: number): PaintJob {
  if (spec.kind === 'card') return cardJob(spec, w, h);
  // Before the dispatch: a relief's job would paint the set whole, its layers ignored.
  if (spec.relief && spec.layers !== undefined) throw new Error('a layered set is never a relief: its tiles are painted flat, one by one');
  return spec.relief ? reliefJob(spec, spec.relief, w, h) : texelJob(spec, w, h);
}

/**
 * The most texels of a row that one step paints with the set's painter: on the page's thread a unit must take under
 * SLICE_MS − SLICE_STOP_MS (paintSlices), and at 1024 a row of the maze's wall took 0.4–0.9 ms on a fast machine.
 */
export const SPAN = 256;

/**
 * A job's steps: `h` rows painted in spans of at most SPAN texels (`paint(y, x0, x1)`, x1 excluded), then `passes`
 * passes of a row a step (`pass(p, y)`). It is done once all are taken; another step does nothing and says so.
 */
function spanSteps(w: number, h: number, passes: number, paint: (y: number, x0: number, x1: number) => void, pass: (p: number, y: number) => void): () => boolean {
  const spans = Math.ceil(w / SPAN), first = h * spans, units = first + passes * h;
  let unit = 0;
  return () => {
    if (unit >= units) return false;
    if (unit < first) {
      const y = Math.floor(unit / spans), x0 = (unit - y * spans) * SPAN;
      paint(y, x0, Math.min(w, x0 + SPAN));
    } else {
      const k = unit - first, p = Math.floor(k / h);
      pass(p, k - p * h);
    }
    unit++;
    return unit < units;
  };
}

function texelJob(spec: TexelSet, w: number, h: number): PaintJob {
  const n = w * h, maps = spec.maps;
  // Each tile of a layered set is lh rows, and square (P19: the normal takes one texel size both ways); a set without
  // layers is one tile of all h.
  const layers = spec.layers ?? 1, lh = h / layers;
  if (!(Number.isInteger(layers) && layers >= 1 && Number.isInteger(lh))) throw new Error(`${h} rows are not ${layers} whole tiles`);
  if (spec.layers !== undefined && lh !== w) throw new Error(`a layered set's tiles are square (P19), not ${w} × ${lh}`);
  const out = new Uint8Array(n * 4 * maps);
  // What the albedo rows leave for the later maps: each texel's height, and its roughness as the byte it is drawn as.
  const height = maps > 1 ? new Float32Array(n) : null;
  const rough = maps > 2 ? new Uint8Array(n) : null;
  const o: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0, a: 1 };
  const k = spec.strength * (w / 512);

  const albedo = (y: number, x0: number, x1: number): void => {
    const layer = Math.floor(y / lh), v = (y - layer * lh + 0.5) / lh;
    for (let x = x0; x < x1; x++) {
      o.h = 0;
      o.r = o.g = o.b = 0;
      o.ro = spec.rough;
      o.a = 1;
      spec.paint((x + 0.5) / w, v, o, layer);
      const i = y * w + x, j = i * 4;
      out[j] = to8(o.r);
      out[j + 1] = to8(o.g);
      out[j + 2] = to8(o.b);
      out[j + 3] = maps === 1 ? to8(o.a) : 255;
      if (height) height[i] = o.h;
      if (rough) rough[i] = to8(o.ro);
    }
  };
  // The mockup's: the slope to the neighbours either side, each wrapped across the seam (a layer's own, rows above and
  // below wrapping within its tile).
  const normal = (y: number, H: Float32Array): void => {
    const top = Math.floor(y / lh) * lh, local = y - top;
    const row = y * w, above = (top + wrap(local - 1, lh)) * w, below = (top + wrap(local + 1, lh)) * w;
    for (let x = 0; x < w; x++) {
      let nx = (H[row + wrap(x - 1, w)] - H[row + wrap(x + 1, w)]) * k;
      let ny = (H[above + x] - H[below + x]) * k;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const j = (n + row + x) * 4;
      out[j] = to8(nx * 0.5 + 0.5);
      out[j + 1] = to8(ny * 0.5 + 0.5);
      out[j + 2] = to8(nz * 0.5 + 0.5);
      out[j + 3] = 255;
    }
  };
  const roughness = (y: number, R: Uint8Array): void => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = (2 * n + i) * 4;
      out[j] = out[j + 1] = out[j + 2] = R[i];
      out[j + 3] = 255;
    }
  };

  const step = spanSteps(w, h, maps - 1, albedo, (p, y) => {
    if (p === 0) normal(y, height!);
    else roughness(y, rough!);
  });
  return { out, step };
}

/**
 * One row of the maze mockup's blur(): a box `2r + 1` wide along row y of the w-wide field `src`, wrapping, into `dst`.
 * Its running sum is the mockup's, term for term, so the bytes painted from it are the mockup's.
 */
function boxRow(src: Float32Array, dst: Float32Array, w: number, y: number, r: number): void {
  const row = y * w, width = 2 * r + 1;
  let acc = 0;
  for (let k = -r; k <= r; k++) acc += src[row + wrap(k, w)];
  for (let x = 0; x < w; x++) {
    dst[row + x] = acc / width;
    acc += src[row + wrap(x + r + 1, w)] - src[row + wrap(x - r, w)];
  }
}

/**
 * A relief set's job: the maze mockup's paint(), h · ceil(w / SPAN) + 3 · h steps. The albedo rows, in spans of SPAN
 * texels, keep each texel's height (as a 32-bit float, as the mockup's field does) and roughness, and the range of the
 * heights (a min and a max, the same in any order); then the two blurs' passes along each row; then the normal rows;
 * then the third map's rows, each finishing the blurs down the columns with a running sum a column. The heights are
 * blurred at radii of w / 200 and w / 40 texels (at least 2 and 4): the same ground at any side. Square (P19): the
 * normal and the blurs take one texel size both ways.
 */
function reliefJob(spec: TexelSet, relief: Relief, w: number, h: number): PaintJob {
  if (spec.maps !== 3) throw new Error('a relief set has three maps: albedo, normal, and cavity with roughness');
  if (w !== h) throw new Error(`a relief set is square (P19), not ${w} × ${h}`);
  const n = w * h, out = new Uint8Array(n * 4 * 3);
  const height = new Float32Array(n), rough = new Uint8Array(n);
  const r1 = Math.max(2, Math.round(w / 200)), r2 = Math.max(4, Math.round(w / 40));
  const across1 = new Float32Array(n), across2 = new Float32Array(n);
  const down1 = new Float64Array(w), down2 = new Float64Array(w);
  const [c0, c1] = relief.cavity;
  const o: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0, a: 1 };
  let lo = Infinity, hi = -Infinity, span = 0, k = 0;

  const albedo = (y: number, x0: number, x1: number): void => {
    for (let x = x0; x < x1; x++) {
      o.h = 0;
      o.r = o.g = o.b = 0;
      o.ro = spec.rough;
      o.a = 1;
      spec.paint((x + 0.5) / w, (y + 0.5) / h, o);
      const i = y * w + x, j = i * 4;
      out[j] = to8(o.r);
      out[j + 1] = to8(o.g);
      out[j + 2] = to8(o.b);
      out[j + 3] = to8(o.a);
      height[i] = o.h;
      rough[i] = to8(Math.fround(o.ro));
      const hv = height[i];
      if (hv < lo) lo = hv;
      if (hv > hi) hi = hv;
    }
  };
  const blurAcross = (y: number): void => {
    boxRow(height, across1, w, y, r1);
    boxRow(height, across2, w, y, r2);
  };
  // The slope to the neighbours either side, each wrapped across the seam, in metres a metre: the painted range is
  // `depth` metres, and neighbours stand 2 · metres / w apart. A field with no range is flat, at full height.
  const normal = (y: number): void => {
    if (y === 0) {
      span = hi - lo;
      k = relief.depth / (2 * (spec.metres / w)) / Math.max(1e-6, span);
    }
    const row = y * w, above = wrap(y - 1, h) * w, below = wrap(y + 1, h) * w;
    for (let x = 0; x < w; x++) {
      let nx = (height[row + wrap(x - 1, w)] - height[row + wrap(x + 1, w)]) * k;
      let ny = (height[above + x] - height[below + x]) * k;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const j = (n + row + x) * 4;
      out[j] = to8(nx * 0.5 + 0.5);
      out[j + 1] = to8(ny * 0.5 + 0.5);
      out[j + 2] = to8(nz * 0.5 + 0.5);
      out[j + 3] = span > 0 ? to8((height[row + x] - lo) / span) : 255;
    }
  };
  // Shade where the height lies under its blurs: a near hollow (a joint, a pit) and a wide one (a course set back).
  const cavity = (y: number): void => {
    if (y === 0) {
      for (let x = 0; x < w; x++) {
        let a1 = 0, a2 = 0;
        for (let t = -r1; t <= r1; t++) a1 += across1[wrap(t, h) * w + x];
        for (let t = -r2; t <= r2; t++) a2 += across2[wrap(t, h) * w + x];
        down1[x] = a1;
        down2[x] = a2;
      }
    }
    const next1 = wrap(y + r1 + 1, h) * w, last1 = wrap(y - r1, h) * w, next2 = wrap(y + r2 + 1, h) * w, last2 = wrap(y - r2, h) * w;
    for (let x = 0; x < w; x++) {
      const b1 = Math.fround(down1[x] / (2 * r1 + 1)), b2 = Math.fround(down2[x] / (2 * r2 + 1));
      down1[x] += across1[next1 + x] - across1[last1 + x];
      down2[x] += across2[next2 + x] - across2[last2 + x];
      const i = y * w + x, hv = height[i];
      const shade = span > 0 ? (Math.max(0, b1 - hv) * c0 + Math.max(0, b2 - hv) * c1) / span : 0;
      const j = (2 * n + i) * 4;
      out[j] = to8(1 - Math.min(0.8, shade));
      out[j + 1] = rough[i];
      out[j + 2] = 0;
      out[j + 3] = 255;
    }
  };

  const step = spanSteps(w, h, 3, albedo, (p, y) => {
    if (p === 0) blurAcross(y);
    else if (p === 1) normal(y);
    else cavity(y);
  });
  return { out, step };
}

function cardJob(spec: CardSet, w: number, h: number): PaintJob {
  const out = new Uint8Array(w * h * 4);
  const rand = mulberry32(spec.seed);
  // The opaque texels' colour summed as they are painted (a texel painted over counts as last painted), so the fill
  // after the stamps needs no pass of its own.
  let sr = 0, sg = 0, sb = 0, open = 0;
  // The stamps draw at the card's size; at another side each lands on the texel there.
  const sx = w / spec.size, sy = h / (spec.height ?? spec.size);
  const put = (x: number, y: number, r: number, g: number, b: number): void => {
    const xi = Math.floor(x * sx), yi = Math.floor(y * sy);
    if (!(xi >= 0 && xi < w && yi >= 0 && yi < h)) return;
    const j = (yi * w + xi) * 4;
    if (out[j + 3] === 255) {
      sr -= out[j];
      sg -= out[j + 1];
      sb -= out[j + 2];
    } else {
      open++;
    }
    out[j] = byte(r);
    out[j + 1] = byte(g);
    out[j + 2] = byte(b);
    out[j + 3] = 255;
    sr += out[j];
    sg += out[j + 1];
    sb += out[j + 2];
  };
  const stampSteps = Math.max(0, Math.ceil(spec.count / STAMPS_PER_STEP));
  const units = stampSteps + h;
  let unit = 0;
  let fill: readonly [number, number, number] | null = null;
  return {
    out,
    step() {
      if (unit >= units) return false;
      if (unit < stampSteps) {
        const end = Math.min(spec.count, (unit + 1) * STAMPS_PER_STEP);
        for (let i = unit * STAMPS_PER_STEP; i < end; i++) spec.stamp(i, rand, put);
      } else {
        // The clear texels take the mean colour of the opaque ones, so mipmaps never fringe (the mockup's foliageTex).
        fill ??= open > 0 ? [Math.round(sr / open), Math.round(sg / open), Math.round(sb / open)] : [spec.flat[0], spec.flat[1], spec.flat[2]];
        const row = (unit - stampSteps) * w * 4;
        for (let j = row; j < row + w * 4; j += 4) {
          if (out[j + 3] !== 0) continue;
          out[j] = fill[0];
          out[j + 1] = fill[1];
          out[j + 2] = fill[2];
        }
      }
      unit++;
      return unit < units;
    },
  };
}
