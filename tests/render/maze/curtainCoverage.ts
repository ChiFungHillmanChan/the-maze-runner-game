import { mulberry32 } from '../../../src/render/gfx/paint/noise';
import { setJob, setShape } from '../../../src/render/gfx/paint/pbr';
import { setSpec } from '../../../src/render/gfx/paint/sets';
import { CURTAIN_RAG, CURTAIN_REPEAT, CURTAIN_STRIP, CURTAIN_TAPER, curtainShare } from '../../../src/render/maze/farIvy';

// A test helper: how much of a wall an ivy curtain hides, seen face on from 3, 9 and 30 m, ours (one card a face, laid in
// strips by farIvy's shader) against the approved mockup's (`hang`'s curtain cards, M.ivyCurtain). Both wear the same painted
// curtain, sampled as the GPU samples it: its mips by 2 × 2 means, trilinear, wrapped, at the level the distance gives; a
// point is hidden where the filtered alpha passes the cut-out's 0.5 (as alpha-to-coverage passes it, edges aside).

/** The pictures' height in pixels (945 CSS px at dpr 2) and the game's vertical fov. */
const SCREEN_H = 1890;
const FOV = 70;
/** A face of today's IVY_W at scale 1, hanging 22 m (the middle of IVY_DROP). */
const FACE_W = 2.6;
const DROP = 22;
/** The mockup's `hang` for one face: a card every 0.3 m, 0.5–0.7 m wide, 0.3–0.8 of the drop, 1 − 0.55 e² to the edges. */
const MOCK_SPACING = 0.3;
const MOCK_SEEDS = 8;

type Mips = { w: number; h: number; a: Float32Array }[];

let painted: Mips | null = null;

/** The curtain painted whole at High, its alpha as the mip chain a GPU builds (each level the 2 × 2 mean of the last). */
function curtainMips(): Mips {
  if (painted) return painted;
  const spec = setSpec('mazeivycurtain');
  if (!spec || spec.kind !== 'card') throw new Error('no mazeivycurtain card');
  const { w, h } = setShape(spec, spec.size), job = setJob(spec, w, h);
  while (job.step()) { /* paint it whole */ }
  const a = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = job.out[i * 4 + 3] / 255;
  const levels: Mips = [{ w, h, a }];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const p = levels[levels.length - 1], nw = Math.max(1, p.w >> 1), nh = Math.max(1, p.h >> 1), na = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let s = 0, n = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = Math.min(p.w - 1, x * 2 + dx), sy = Math.min(p.h - 1, y * 2 + dy);
        s += p.a[sy * p.w + sx]; n++;
      }
      na[y * nw + x] = s / n;
    }
    levels.push({ w: nw, h: nh, a: na });
  }
  return (painted = levels);
}

const wrap = (i: number, n: number): number => ((i % n) + n) % n;

function bilinear(l: { w: number; h: number; a: Float32Array }, u: number, v: number): number {
  const x = u * l.w - 0.5, y = v * l.h - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i: number, j: number): number => l.a[wrap(j, l.h) * l.w + wrap(i, l.w)];
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

/** The alpha at (u, v) seen at `lod`, trilinear. */
function sample(mips: Mips, u: number, v: number, lod: number): number {
  const l = Math.max(0, Math.min(mips.length - 1, lod)), l0 = Math.floor(l), f = l - l0;
  const a = bilinear(mips[l0], u, v);
  return f > 0 && l0 + 1 < mips.length ? a * (1 - f) + bilinear(mips[l0 + 1], u, v) * f : a;
}

/** The level a texture of `tu` × `tv` texels a metre is read at, face on from `d` metres. */
function lodAt(d: number, tu: number, tv: number): number {
  const pxPerMetre = SCREEN_H / (2 * d * Math.tan((FOV / 2) * Math.PI / 180));
  return Math.log2(Math.max(tu, tv) / pxPerMetre);
}

const smoothstep = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A smooth stand-in for the shader's ragged foot (the noise's blue along the face), 0..1. */
const ragAt = (x: number, salt: number): number => 0.5 + 0.3 * Math.sin(x * 5.1 + salt * 2.3) + 0.2 * Math.sin(x * 13.7 + salt);
const footCut = (len: number, rag: number, down: number, depth = CURTAIN_RAG): number => 1 - smoothstep(len - 0.2 - rag * depth, len - rag * depth, down);
/** A stand-in for the shader's strip hash: any even spread gives the same coverage. */
const hashOf = (k: number, salt: number, seed: number): number => { const r = mulberry32((k * 7919 + salt * 104729 + seed * 15485863) | 0); r(); return r(); };

/**
 * Ours at (x, down) on the face of `seed`: farIvy's strips (n a pitch apart, inset a pitch), two layers, each at its own
 * phase down the texture and cut at its own length (`share` of the reach by its hash, tapered), the card at DROP.
 */
function oursAt(mips: Mips, x: number, down: number, lod: number, seed: number, share: (h: number) => number): number {
  const n = Math.max(1, Math.round((2 * FACE_W) / CURTAIN_STRIP) - 1), pitch = FACE_W / (n + 1), half = FACE_W / 2;
  const c = (x + half) / (2 * pitch);
  let best = 0;
  for (const [s, layer] of [[c, 0], [c - 0.5, 1]] as const) {
    const j = Math.floor(s), k = 2 * j + layer;
    if (j < 0 || k > n - 0.5) continue;
    let u = s - j;
    if (hashOf(k, 1, seed) < 0.5) u = 1 - u;
    const v = down / CURTAIN_REPEAT + hashOf(k, 4, seed);
    const e = Math.min(Math.abs(pitch * (k + 1) - half) / half, 1);
    const len = DROP * (1 - CURTAIN_TAPER * e * e) * share(hashOf(k, 2, seed));
    best = Math.max(best, sample(mips, u, v - Math.floor(v), lod) * footCut(len, ragAt(x + seed, layer), down));
  }
  return best * footCut(DROP, ragAt(x + seed, 7), down);
}

interface Card { centre: number; width: number; len: number }

/** The mockup's curtain cards for one face (hang's first loop), from its own stream. */
function mockCards(seed: number): Card[] {
  const R = mulberry32(seed), n = Math.round(FACE_W / MOCK_SPACING), out: Card[] = [];
  for (let k = 0; k < n; k++) {
    const centre = ((k + 0.5) / n - 0.5) * FACE_W + (R() - 0.5) * 0.15, e = Math.abs(centre) / (FACE_W / 2);
    const len = DROP * (0.3 + 0.5 * R()) * (1 - 0.55 * e * e);
    R(); R(); R(); // the card's top and its tilted normal
    out.push({ centre, width: 0.5 + R() * 0.2, len });
    R(); // its tone
  }
  return out;
}

/** The mockup at (x, down): any card whose filtered alpha passes; its rows run up from the canvas's foot, as canvasTex flips them. */
function mockAt(mips: Mips, cards: Card[], x: number, down: number, d: number): number {
  const v = down / CURTAIN_REPEAT;
  let best = 0;
  for (const card of cards) {
    const u = (x - card.centre) / card.width + 0.5;
    if (u < 0 || u >= 1) continue;
    const lod = lodAt(d, 256 / card.width, 768 / CURTAIN_REPEAT);
    best = Math.max(best, sample(mips, u, 1 - (v - Math.floor(v)), lod) * footCut(card.len, ragAt(x, 3), down));
  }
  return best;
}

/**
 * The mockup's strands for one face (hang's third loop, its strand count for this width as for its 3 m faces), as the wall
 * their leaves hide: each leaf a disc 0.28 of its card across the blade (the leaf box is 0.6 of the card, its lobes fill
 * about 0.7 of that), at any distance. An estimate, for the report: the mockup's whole ivy is its curtains and these.
 */
function mockStrands(seed: number, step: number): Uint8Array {
  const R = mulberry32(seed), nx = Math.round(FACE_W / step), ny = Math.round(DROP / step), hit = new Uint8Array(nx * ny);
  const strands = Math.round((46 * FACE_W) / 3), H = 30;
  for (let k = 0; k < strands; k++) {
    const s0 = (R() - 0.5) * FACE_W * (1 - 0.3 * R()), e = Math.abs(s0) / (FACE_W / 2);
    const L = DROP * (0.35 + 0.65 * Math.pow(R(), 0.4)) * (1 - 0.45 * e * e), ph = R() * 6.28, amp = 0.05 + R() * 0.12;
    for (let d = 0.4; d < L;) {
      const y = H - 0.3 - d, size = (0.1 + 0.14 * smoothstep(3, 18, y)) * (0.75 + R() * 0.5) * (d > L - 1.2 ? 0.75 : 1);
      const side = R() < 0.5 ? -1 : 1, x = s0 + Math.sin(d * 0.45 + ph) * amp + Math.sin(d * 1.3 + ph * 2) * 0.03 + side * size * 0.15;
      const r = 0.28 * size, down = 0.3 + d;
      for (let j = Math.max(0, Math.floor((down - r) / step)); j <= Math.min(ny - 1, Math.floor((down + r) / step)); j++) {
        for (let i = Math.max(0, Math.floor((x - r + FACE_W / 2) / step)); i <= Math.min(nx - 1, Math.floor((x + r + FACE_W / 2) / step)); i++) {
          const cx = -FACE_W / 2 + (i + 0.5) * step, cy = (j + 0.5) * step;
          if ((cx - x) ** 2 + (cy - down) ** 2 <= r * r) hit[j * nx + i] = 1;
        }
      }
      for (let n = 0; n < 9; n++) R(); // the leaf's normal, tip, size and tint
      if (d > L - 0.3 && R() < 0.5) break;
      d += size * (0.28 + R() * 0.3);
    }
  }
  return hit;
}

export interface Coverage {
  /** The share of the face's width hidden under the coping, down to 4 m (where every card of both hangs). */
  top: number;
  /** The share of the face's width × its drop hidden. */
  whole: number;
  /** The same by 4 m bands down the face (0–4, 4–8, ...). */
  bands: number[];
}

/** Whether (x, down) is hidden: a function of the point, or a grid of `step` from mockStrands. */
type Hidden = (x: number, down: number) => boolean;

/** The share of points hidden over x across the face and `down` from `from` to `to`, on a grid of `step` m. */
function share(hidden: Hidden, from: number, to: number, step: number): number {
  let hit = 0, n = 0;
  for (let down = from + step / 2; down < to; down += step) for (let x = -FACE_W / 2 + step / 2; x < FACE_W / 2; x += step) {
    if (hidden(x, down)) hit++;
    n++;
  }
  return hit / n;
}

const BAND = 4;
const STEP = 0.02;

function measure(hidden: Hidden): Coverage {
  const bands: number[] = [];
  for (let from = 0; from < DROP; from += BAND) bands.push(share(hidden, from, Math.min(DROP, from + BAND), STEP));
  return { top: share(hidden, 0.3, 4.3, 0.01), whole: share(hidden, 0, DROP, STEP), bands };
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000;
const mean = (cs: Coverage[]): Coverage => ({
  top: round3(cs.reduce((s, c) => s + c.top, 0) / cs.length),
  whole: round3(cs.reduce((s, c) => s + c.whole, 0) / cs.length),
  bands: cs[0].bands.map((_, i) => round3(cs.reduce((s, c) => s + c.bands[i], 0) / cs.length)),
});

type ByDistance = Record<3 | 9 | 30, Coverage>;

/**
 * Ours, the mockup's curtain cards (M.ivyCurtain) and the mockup's whole ivy on a face (its curtains and its strands' leaves,
 * an estimate) at 3, 9 and 30 m, each the mean of MOCK_SEEDS faces. `share` is farIvy's unless a fit asks for another.
 */
export function curtainCoverage(share: (h: number) => number = curtainShare): { ours: ByDistance; mockup: ByDistance; mockupIvy: ByDistance } {
  const mips = curtainMips();
  const ours = {} as ByDistance, mockup = {} as ByDistance, mockupIvy = {} as ByDistance;
  const strands = Array.from({ length: MOCK_SEEDS }, (_, s) => mockStrands(s * 53 + 11, STEP));
  const nx = Math.round(FACE_W / STEP), ny = Math.round(DROP / STEP);
  const stranded = (s: number, x: number, down: number): boolean => {
    const i = Math.floor((x + FACE_W / 2) / STEP), j = Math.floor(down / STEP);
    return i >= 0 && i < nx && j >= 0 && j < ny && strands[s][j * nx + i] === 1;
  };
  for (const d of [3, 9, 30] as const) {
    const n = Math.max(1, Math.round((2 * FACE_W) / CURTAIN_STRIP) - 1), lod = lodAt(d, (256 * (n + 1)) / (2 * FACE_W), 768 / CURTAIN_REPEAT);
    ours[d] = mean(Array.from({ length: MOCK_SEEDS }, (_, s) => measure((x, y) => oursAt(mips, x, y, lod, s * 17 + 5, share) >= 0.5)));
    const cards = Array.from({ length: MOCK_SEEDS }, (_, s) => mockCards(s * 31 + 7));
    mockup[d] = mean(cards.map((c) => measure((x, y) => mockAt(mips, c, x, y, d) >= 0.5)));
    mockupIvy[d] = mean(cards.map((c, s) => measure((x, y) => stranded(s, x, y) || mockAt(mips, c, x, y, d) >= 0.5)));
  }
  return { ours, mockup, mockupIvy };
}
