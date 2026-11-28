import type { PaintJob, PaintShape } from '../painters';
import { clamp01, mulberry32, wrap } from './noise';

// Texture sets: what a surface wears, painted as one job into one byte buffer, its maps back to back. A texel set is an
// albedo with alpha; then (maps 2 and 3) a normal taken from the painted height, as the mockup's pbr() takes it; then
// (maps 3) its roughness as grey. A card is one map of stamps (leaves, needles) on a clear ground. Each step paints one
// unit (a row of one map, or eight stamps), so the bank can paint a set in a worker or in short slices on the page's
// thread, and the bytes are the same however it is stepped. Pure: no three.js, no DOM, no clock, no Math.random.

/** One texel as a painter leaves it: height, display colour, roughness and alpha, all 0..1. */
export interface Texel { h: number; r: number; g: number; b: number; ro: number; a: number }

/**
 * Paints texel (u, v), u and v in (0, 1) at the texel's centre, v = 0 on row 0 (no canvas flip). It must wrap, so the
 * set tiles. It starts each texel at height 0, colour 0, the set's roughness and alpha 1.
 */
export type TexelPainter = (u: number, v: number, o: Texel) => void;

/**
 * size: the side (its width) at Texture quality High. height: the height at that size, where it is not square; the
 * shape is kept at any side. fixed: the same size at every quality. data: its map holds numbers, not colour (no colour
 * space). clear: it stands in clear (alpha 0) until painted, as a card always does: a sprite drawn with its alpha.
 * flat: the stand-in colour, 0..255, the painted mean.
 */
interface Common {
  size: number; height?: number; fixed?: true; data?: true; clear?: true; flat: readonly [number, number, number];
}

/**
 * maps 1: an albedo, keeping its painted alpha. 2: an opaque albedo and a normal; the material takes `rough`. 3: an
 * opaque albedo, a normal and a roughness map. metres: the ground one copy covers. strength: how steeply the height
 * reads (the mockup's pbr strength, scaled by w / 512 so a smooth height leans the same at any side).
 */
export interface TexelSet extends Common { kind: 'texels'; maps: 1 | 2 | 3; metres: number; strength: number; rough: number; paint: TexelPainter }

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
 * The set's stand-in texel for each of its maps, until it is painted: its flat colour, clear for a card or a set marked
 * `clear` (an opaque one would draw a tree, a flame or a puff of smoke as a solid square) and opaque otherwise; a normal
 * facing straight out; its roughness as grey.
 */
export function standIns(spec: SetSpec): Rgba[] {
  const [r, g, b] = spec.flat;
  if (spec.kind === 'card') return [[r, g, b, 0]];
  const out: Rgba[] = [[r, g, b, spec.clear ? 0 : 255]];
  if (spec.maps > 1) out.push([128, 128, 255, 255]);
  if (spec.maps > 2) {
    const ro = to8(spec.rough);
    out.push([ro, ro, ro, 255]);
  }
  return out;
}

/** The job that paints `spec` at w × h: a row of one map a step, or for a card eight stamps a step and then a row. */
export function setJob(spec: SetSpec, w: number, h: number): PaintJob {
  return spec.kind === 'card' ? cardJob(spec, w, h) : texelJob(spec, w, h);
}

function texelJob(spec: TexelSet, w: number, h: number): PaintJob {
  const n = w * h, maps = spec.maps;
  const out = new Uint8Array(n * 4 * maps);
  // What the albedo rows leave for the later maps: each texel's height, and its roughness as the byte it is drawn as.
  const height = maps > 1 ? new Float32Array(n) : null;
  const rough = maps > 2 ? new Uint8Array(n) : null;
  const o: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0, a: 1 };
  const k = spec.strength * (w / 512);

  const albedo = (y: number): void => {
    for (let x = 0; x < w; x++) {
      o.h = 0;
      o.r = o.g = o.b = 0;
      o.ro = spec.rough;
      o.a = 1;
      spec.paint((x + 0.5) / w, (y + 0.5) / h, o);
      const i = y * w + x, j = i * 4;
      out[j] = to8(o.r);
      out[j + 1] = to8(o.g);
      out[j + 2] = to8(o.b);
      out[j + 3] = maps === 1 ? to8(o.a) : 255;
      if (height) height[i] = o.h;
      if (rough) rough[i] = to8(o.ro);
    }
  };
  // The mockup's: the slope to the neighbours either side, each wrapped across the seam.
  const normal = (y: number, H: Float32Array): void => {
    const row = y * w, above = wrap(y - 1, h) * w, below = wrap(y + 1, h) * w;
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

  const units = h * maps;
  let unit = 0;
  return {
    out,
    step() {
      if (unit >= units) return false;
      const map = Math.floor(unit / h), y = unit - map * h;
      if (map === 0) albedo(y);
      else if (map === 1) normal(y, height!);
      else roughness(y, rough!);
      unit++;
      return unit < units;
    },
  };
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
  let fill: readonly number[] | null = null;
  return {
    out,
    step() {
      if (unit >= units) return false;
      if (unit < stampSteps) {
        const end = Math.min(spec.count, (unit + 1) * STAMPS_PER_STEP);
        for (let i = unit * STAMPS_PER_STEP; i < end; i++) spec.stamp(i, rand, put);
      } else {
        // The clear texels take the mean colour of the opaque ones, so mipmaps never fringe (the mockup's foliageTex).
        fill ??= open > 0 ? [Math.round(sr / open), Math.round(sg / open), Math.round(sb / open)] : spec.flat;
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
