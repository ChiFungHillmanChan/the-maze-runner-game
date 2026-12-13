import { fbm, mix, mulberry32, smooth, vnoise } from './noise';
import type { SetSpec, Texel, TexelPainter, TexelSet } from './pbr';

// The maze's texture sets, by name: the walls' coursed ashlar, the floor's flagstones and the dressed rock of caps,
// plinths and rubble, each a relief set (pbr.ts: a mask, a normal with its height for parallax, cavity and roughness);
// and the noise the maze's shaders weather the stone with. The base layers match mockup-maze.html byte for byte.
// The game finishes the faces in the same paint job, before normals and cavities are derived. The courses wrap in Y
// as they do in X. The wall and the flagstones are 1024 px over 4 m at High, the rock 512 over
// 1.5 m; all square (P19).
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

type Rgb = readonly [number, number, number];

/** The block under a point of a course of stones: its distances to its four sides (metres), its ids, its row and its place. */
export interface Block { dx0: number; dx1: number; dy0: number; dy1: number; ids: readonly number[]; r: number; j: number }

/** One course: its blocks' bounds along the copy (from 0 to M), and the slide it is laid with. */
export interface CourseRow { readonly xs: readonly number[]; readonly off: number }

/** Finds the block under (X, Y) metres, writing it into `c`; `ys` are the courses' bounds up the copy, from 0 to M, `rows` the courses' own. */
export interface Courses {
  (X: number, Y: number, c: Block): void;
  readonly ys: readonly number[];
  readonly rows: readonly CourseRow[];
}

/**
 * Courses of varying height, each split into blocks of random length; all of it tiles over `M` metres (the mockup's
 * courses). n courses of hMin + R · hVar, scaled to fill M; blocks of lMin + R · lVar, each course's scaled to fill M
 * and slid by a random offset.
 */
export function courses(R: () => number, M: number, n: number, hMin: number, hVar: number, lMin: number, lVar: number): Courses {
  const hs: number[] = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const h = hMin + R() * hVar;
    hs.push(h);
    s += h;
  }
  const ys = [0];
  for (const h of hs) ys.push(ys[ys.length - 1] + (h * M) / s);
  const rows = hs.map(() => {
    const L: number[] = [];
    let t = 0;
    while (t < M - lMin * 0.9) {
      const l = lMin + R() * lVar;
      L.push(l);
      t += l;
    }
    const xs = [0];
    for (const l of L) xs.push(xs[xs.length - 1] + (l * M) / t);
    return { xs, off: R() * M, ids: L.map(() => [R(), R(), R()]) };
  });
  const find = (X: number, Y: number, c: Block): void => {
    // The mockup reads Y as it comes, in [0, M) for every texel; taken modulo M (the same Y there), it wraps.
    const yy = Y - M * Math.floor(Y / M);
    let r = 0;
    while (r < rows.length - 1 && yy >= ys[r + 1]) r++;
    const row = rows[r], xx = (((X + row.off) % M) + M) % M;
    let j = 0;
    while (j < row.xs.length - 2 && xx >= row.xs[j + 1]) j++;
    c.dx0 = xx - row.xs[j];
    c.dx1 = row.xs[j + 1] - xx;
    c.dy0 = yy - ys[r];
    c.dy1 = ys[r + 1] - yy;
    c.ids = row.ids[j];
    c.r = r;
    c.j = j;
  };
  return Object.assign(find, { ys, rows: rows.map(({ xs, off }) => ({ xs, off })) });
}

const block = (): Block => ({ dx0: 0, dx1: 0, dy0: 0, dy1: 0, ids: [0, 0, 0], r: 0, j: 0 });

/** The metres one copy of the wall and of the flagstones covers. */
const TILE = 4;

/** The wall's courses for a seed: 7 courses of 0.42–0.76 (before scaling), blocks of 0.7–1.55 m (the mockup's). */
const wallCourses = (seed: number): Courses => courses(mulberry32(seed), TILE, 7, 0.42, 0.34, 0.7, 0.85);

const WALL_PALETTE: readonly Rgb[] = [[0.63, 0.6, 0.55], [0.66, 0.61, 0.53], [0.6, 0.59, 0.57], [0.58, 0.55, 0.5], [0.67, 0.64, 0.58], [0.62, 0.58, 0.52]];
const LICHEN_YELLOW: Rgb = [0.72, 0.68, 0.48], LICHEN_GREY: Rgb = [0.74, 0.74, 0.7];

// A fracture belongs to the quarried block. Work in its own metres, so the line follows a stone
// across the tile boundary but ends at the mortar. Use the same faults in colour, relief and
// roughness. A trace of pale calcite clings to one lip of the split, iron stains the channel.
function fracture(c: Block, o: Texel, surf: number, med: number, fine: number, grain: number): void {
  const [offset, angle, fill] = c.ids;
  if (fill < 0.36) return;
  const steep = fill > 0.78;
  const x = (c.dx0 - c.dx1) * 0.5, y = (c.dy0 - c.dy1) * 0.5;
  const along = steep ? y : x;
  const line = (steep ? x : y) + (angle - 0.5) * 1.54 * along + (offset - 0.5) * 0.58;
  const d = line + (surf - 0.5) * 0.18 + (med - 0.5) * 0.068 + (fine - 0.5) * 0.019;
  if (Math.abs(d) > 0.066) return;
  // Allow closed veins and short, tapering fractures as well as open seams.
  const strength = o.a * smooth(0.2, 0.57, med * 0.65 + grain * 0.35);
  const open = smooth(0.16, 0.54, Math.abs(offset - 0.5) + 0.44 * surf - 0.21 * along);
  const vein = strength * (1 - smooth(0.001, 0.007 + 0.012 * fill, Math.abs(d - 0.01)));
  const split = strength * open * (1 - smooth(0.001, 0.006 + 0.006 * fine, Math.abs(d + 0.003)));
  const stain = strength * (1 - smooth(0, 0.066, Math.abs(d))) * (1 - fill);
  const shadow = 1 - 0.42 * split;
  o.r = mix(o.r, 0.93, vein * 0.52) * shadow;
  o.g = mix(o.g, 0.88, vein * 0.52) * shadow * (1 - 0.12 * stain);
  o.b = mix(o.b, 0.79, vein * 0.52) * shadow * (1 - 0.2 * stain);
  o.h += 0.012 * vein - 0.12 * split;
  o.ro = mix(mix(o.ro, 0.63, vein), 1, split);
}

/**
 * Coursed ashlar: flat-dressed faces with fine grain, crisp arrises chipped here and there, and dark lime joints recessed
 * behind them. A few spalls and lichen colonies; value varies block to block far more than hue (the mockup's wallPainter).
 */
export function wallPainter(seed: number, finish: 'plain' | 'weathered' = 'plain'): TexelPainter {
  const M = TILE, find = wallCourses(seed), c = block(), pal = WALL_PALETTE;
  return (u, v, o) => {
    find(u * M, v * M, c);
    const [id, id2, id3] = c.ids;
    const d0 = Math.min(c.dx0, c.dx1, c.dy0, c.dy1);
    const grain = vnoise(u, v, 640, 640, seed + 8);
    // Even the widest broken corner and weathering band end within 13 cm of the edge.
    // Skip the mortar and chip noise in the middle of the stone.
    const edge = d0 < 0.13 || finish === 'plain';
    const jw = edge ? 0.007 + (vnoise(u, v, 90, 90, seed + 4) - 0.5) * 0.003 : 0.007;
    const jt = smooth(jw - 0.003, jw + 0.003, d0); // 0 in the joint, 1 on the stone
    const er = edge ? fbm(u, v, 64, 64, 3, seed + 12) : 0, jm = 0.62 + 0.25 * er + 0.08 * grain;
    const jh = 0.04 + 0.1 * er + 0.03 * grain, jr = 0.4 * jm, jg = 0.38 * jm, jb = 0.34 * jm;
    if (jt <= 0) {
      o.h = jh;
      o.r = jr;
      o.g = jg;
      o.b = jb;
      o.ro = 0.97;
      o.a = 0;
      return;
    }
    const surf = fbm(u, v, 12, 12, 5, seed + 5), med = fbm(u, v, 48, 48, 3, seed + 6), fine = fbm(u, v, 192, 192, 2, seed + 7);
    const cn = edge ? fbm(u, v, 40, 40, 4, seed + 3) : 0;
    const chipW = edge ? Math.max(0, cn - 0.52) * 0.16 + Math.max(0, vnoise(u, v, 160, 160, seed + 13) - 0.7) * 0.03 : 0;
    const face = 0.86 + (surf - 0.5) * 0.05 + (med - 0.5) * 0.035 + (fine - 0.5) * 0.045 + (grain - 0.5) * 0.035 + (id - 0.5) * 0.025;
    const arris = smooth(jw - 0.002, jw + 0.005 + 0.004 * id3, d0); // a crisp, slightly worn edge
    let h = mix(0.42, face, arris);
    if (d0 < jw + chipW) {
      // Inside a chip: a rough fracture sloping up to the face.
      const t = Math.max(0, d0 - jw) / Math.max(chipW, 1e-4);
      h = Math.min(h, mix(0.3, face, Math.pow(t, 0.7)) + (fine - 0.5) * 0.08 + (grain - 0.5) * 0.05);
    }
    const pit = vnoise(u, v, 220, 220, seed + 9) * (0.6 + 0.6 * surf), pitD = pit > 0.88 ? smooth(0.88, 0.98, pit) : 0;
    h -= pitD * 0.04;
    let fresh = 0;
    if (id3 > 0.8) {
      const sp = fbm(u, v, 14, 14, 3, seed + 10 + c.r * 7 + c.j);
      if (sp > 0.6) {
        fresh = smooth(0.6, 0.62, sp);
        h -= fresh * 0.06 * (0.7 + 0.6 * fine);
      }
    }
    const p = pal[Math.floor(id2 * pal.length) % pal.length];
    let val = 1 + (id - 0.5) * 0.2;
    val *= 0.88 + 0.24 * surf;
    val *= 0.94 + 0.12 * med;
    val *= 0.94 + 0.12 * fine;
    val *= 0.95 + 0.1 * grain;
    val *= 1 - pitD * 0.15;
    val *= 1 + fresh * 0.07;
    val *= 1 - (1 - arris) * 0.25;
    let r = p[0] * val, g = p[1] * val, bb = p[2] * val;
    const lc = vnoise(u, v, 80, 80, seed + 15), ly = vnoise(u, v, 13, 13, seed + 16);
    if (lc > 0.84 && ly > 0.55) {
      const t = smooth(0.84, 0.92, lc) * 0.3, lcol = ly > 0.72 ? LICHEN_YELLOW : LICHEN_GREY;
      r = mix(r, lcol[0], t);
      g = mix(g, lcol[1], t);
      bb = mix(bb, lcol[2], t);
    }
    o.r = mix(jr, r, jt);
    o.g = mix(jg, g, jt);
    o.b = mix(jb, bb, jt);
    o.h = mix(jh, h, jt);
    o.ro = mix(0.97, 0.82 + 0.1 * surf + 0.06 * grain, jt);
    o.a = smooth(jw, jw + 0.006, d0) * (1 - pitD * 0.6);
    // A mask value that rounds to zero in RGBA8 is entirely mortar.
    if (finish === 'weathered' && o.a >= 0.5 / 255) {
      // Bedding follows the original cut of each block. Its slope and offset restart at the mortar.
      // Use the block's wrapped coordinates so even a cut across the texture seam stays continuous.
      const bed = c.dy0 + id + c.dx0 * (id2 - 0.5) * 0.31 + 0.054 * surf + 0.021 * med;
      const layers = vnoise(u, bed / M, 9, 92, seed + 25);
      const wear = (1 - smooth(0.01, 0.045 + 0.065 * cn, d0)) * smooth(0.31, 0.68, er + 0.16 * (fine - 0.5));
      const seam = smooth(0.64, 0.84, layers + 0.22 * (fine - 0.5)) * (0.35 + 0.65 * id3);
      // Layers of fine and coarse sediment weather at different rates.
      const ridge = smooth(0.62, 0.8, 1 - layers + 0.18 * (fine - 0.5));
      const scale = o.a * (0.035 + 0.08 * (layers - 0.5) + 0.21 * (med - 0.5) - 0.17 * wear - 0.27 * seam + 0.109 * ridge);
      o.r *= 1 + scale;
      o.g *= 1 + scale * 0.94;
      o.b *= 1 + scale * 0.88;
      o.h += o.a * ((layers - 0.5) * 0.045 - 0.04 * seam - 0.073 * wear);
      if (edge) {
        // Knock the corner off at an oblique plane. A broken edge has a bright, rough lip above
        // its shaded hollow. The mortar mask must stay in register with the original courses.
        const corner = Math.min(c.dx0, c.dx1) + Math.min(c.dy0, c.dy1);
        const shoulder = Math.min(d0, 0.78 * corner - (0.012 + 0.051 * id3));
        const depth = jw + 0.008 + Math.max(0, cn + 0.3 * er - 0.45) * 0.11;
        const scar = o.a * (1 - smooth(depth - 0.014, depth + 0.008, shoulder + (fine - 0.5) * 0.021));
        const lip = scar * smooth(0.35, 0.93, shoulder / depth);
        const light = 1 - scar * (0.37 - 0.18 * grain) + 0.53 * lip;
        o.r *= light;
        o.g *= light;
        o.b *= light;
        o.h -= (0.11 + 0.03 * fine) * scar - 0.09 * lip;
        o.ro = mix(o.ro, 0.99, scar);
      }
      fracture(c, o, surf, med, fine, grain);
      // Lichen grows in broken islands. Raised, pale growing margins surround a rough olive centre.
      const colony = ly * 0.56 + lc * 0.24 + fine * 0.13 + grain * 0.07;
      const crust = o.a * smooth(0.7, 0.76, colony);
      const rim = crust * (1 - smooth(0.76, 0.8, colony));
      o.r = mix(o.r, 0.45 + 0.22 * grain, crust * 0.61) + 0.09 * rim;
      o.g = mix(o.g, 0.48 + 0.24 * grain, crust * 0.61) + 0.09 * rim;
      o.b = mix(o.b, 0.31 + 0.19 * grain, crust * 0.61) + 0.08 * rim;
      o.h += 0.045 * crust + 0.018 * rim;
      o.ro = mix(o.ro, 0.99, Math.max(crust, wear * o.a));
      // Flatten the proudest points where the mason dressed the surface.
      if (o.h > 0.89) o.h = 0.89 + (o.h - 0.89) * 0.45;
    }
  };
}

const FLAG_PALETTE: readonly Rgb[] = [[0.53, 0.51, 0.47], [0.56, 0.52, 0.46], [0.5, 0.49, 0.47], [0.54, 0.51, 0.45], [0.52, 0.5, 0.46]];

/**
 * Flagstones in random-length rows: flat, foot-polished slabs with narrow worn arrises, slight tilts, a few hairline
 * cracks and stains, and soil, grit and moss packed in the joints (the mockup's flagPainter).
 */
export function flagPainter(seed: number, finish: 'plain' | 'worn' = 'plain'): TexelPainter {
  const M = TILE, find = courses(mulberry32(seed), M, 5, 0.6, 0.45, 0.75, 0.8), c = block(), pal = FLAG_PALETTE;
  return (u, v, o) => {
    find(u * M, v * M, c);
    const [id, id2, id3] = c.ids;
    // The irregular margin is at most 4 cm either side of the cut. Even its widest
    // dirt band fades by 9.6 cm, so an interior texel needs no joint distortion.
    const d0 = Math.min(c.dx0, c.dx1, c.dy0, c.dy1), jw = 0.016;
    const wob = d0 < 0.136 ? (fbm(u, v, 10, 10, 3, seed + 3) - 0.5) * 0.06 + (vnoise(u, v, 80, 80, seed + 4) - 0.5) * 0.02 : 0;
    const e = d0 + wob, med = fbm(u, v, 32, 32, 3, seed + 6);
    const jt = smooth(jw - 0.004, jw + 0.004, e); // 0 in the joint, 1 on the slab
    // Grit and moss are only visible where the stone exposes the joint.
    const exposed = jt < 1 || finish === 'plain';
    const pb = exposed ? vnoise(u, v, 300, 300, seed + 11) : 0, grit = pb > 0.66 ? smooth(0.66, 0.9, pb) : 0;
    const g2 = exposed ? fbm(u, v, 16, 16, 3, seed + 12) : 0, jm = 0.8 + 0.4 * med;
    let jr = 0.2 * jm, jg = 0.17 * jm, jb = 0.13 * jm;
    jr = mix(jr, 0.36, grit * 0.6);
    jg = mix(jg, 0.34, grit * 0.6);
    jb = mix(jb, 0.31, grit * 0.6);
    if (g2 > 0.58) {
      const t = smooth(0.58, 0.7, g2) * 0.85;
      jr = mix(jr, 0.22, t);
      jg = mix(jg, 0.27, t);
      jb = mix(jb, 0.12, t);
    }
    const jh = 0.14 + grit * 0.05 + med * 0.04;
    if (jt <= 0) {
      o.r = jr;
      o.g = jg;
      o.b = jb;
      o.h = jh;
      o.ro = 1;
      o.a = 0;
      return;
    }
    const surf = fbm(u, v, 8, 8, 5, seed + 5), fine = fbm(u, v, 160, 160, 2, seed + 7);
    const grain = vnoise(u, v, 640, 640, seed + 8);
    const worn = smooth(jw - 0.004, jw + 0.045 + 0.03 * id3, e);
    const fx = c.dx0 / (c.dx0 + c.dx1) - 0.5, fy = c.dy0 / (c.dy0 + c.dy1) - 0.5;
    const tilt = (id - 0.5) * 0.06 + fx * (id2 - 0.5) * 0.06 + fy * (id3 - 0.5) * 0.06;
    let h = 0.4 + 0.35 * Math.sqrt(worn) + tilt + (surf - 0.5) * 0.12 + (med - 0.5) * 0.06 + (fine - 0.5) * 0.045 + (grain - 0.5) * 0.015;
    const pit = vnoise(u, v, 200, 200, seed + 9) * (0.6 + 0.6 * surf), pitD = pit > 0.88 ? smooth(0.88, 0.98, pit) : 0;
    h -= pitD * 0.06;
    let crack = 0;
    if (id3 > 0.86) {
      const cr = Math.abs(fbm(u, v, 4, 4, 4, seed + 20 + c.r * 5 + c.j) - 0.5);
      if (cr < 0.006) crack = 1 - cr / 0.006;
    }
    h -= crack * 0.15;
    const p = pal[Math.floor(id2 * pal.length) % pal.length];
    let val = 0.95 + (id - 0.5) * 0.18;
    val *= 0.8 + 0.4 * surf;
    val *= 0.9 + 0.2 * med;
    val *= 0.93 + 0.14 * fine;
    val *= 0.94 + 0.12 * grain;
    val *= 1 - pitD * 0.3;
    val *= 1 - crack * 0.35;
    let r = p[0] * val, g = p[1] * val, b = p[2] * val;
    const speckle = fbm(u, v, 24, 24, 3, seed + 30);
    const lk = speckle * 1.15 > 0.62 ? speckle * (0.55 + 0.6 * fbm(u, v, 5, 5, 3, seed + 31)) : 0;
    if (lk > 0.62) {
      const t = smooth(0.62, 0.78, lk) * 0.22;
      r *= 1 - t;
      g *= 1 - t * 0.95;
      b *= 1 - t * 0.9;
    }
    const d = (1 - smooth(jw, jw + 0.08, e)) * 0.4;
    r = mix(r, 0.32, d);
    g = mix(g, 0.27, d);
    b = mix(b, 0.21, d);
    const st = fbm(u, v, 5, 5, 4, seed + 13);
    if (st > 0.6) {
      const t = smooth(0.6, 0.74, st) * 0.22;
      r *= 1 - t;
      g *= 1 - t;
      b *= 1 - t * 1.1;
    }
    o.r = mix(jr, r, jt);
    o.g = mix(jg, g, jt);
    o.b = mix(jb, b, jt);
    o.h = mix(jh, h, jt);
    o.ro = mix(1, 0.86 + 0.08 * fine - 0.13 * smooth(0.08, 0.3, d0) * (0.6 + 0.4 * surf), jt);
    o.a = (1 - crack * 0.8) * smooth(jw - 0.002, jw + 0.004, e);
    if (finish === 'worn' && o.a >= 0.5 / 255) {
      // Flakes break off the sloped shoulders of a slab. The high spots in the walking surface
      // catch a polish, while deeper pits gather dark sediment. Reuse the stone's own grain.
      const flake = (1 - worn) * smooth(0.42, 0.72, 0.6 * med + 0.4 * fine);
      const sediment = smooth(0.54, 0.74, 0.7 * (1 - surf) + 0.3 * med) * (1 - 0.45 * worn);
      const polish = worn * smooth(0.47, 0.74, surf * 0.72 + med * 0.28) * (1 - pitD);
      // An exposed flake breaks along a bedding plane, leaving a short sunken ledge.
      const bed = c.dy0 + (id3 - 0.5) * c.dx0 + id + 0.14 * surf + 0.045 * med;
      const strata = vnoise(u, bed / M, 10, 57, seed + 26);
      const ledge = smooth(0.54, 0.65, strata + (fine - 0.5) * 0.12) * (1 - polish) * (1 - 0.61 * worn);
      const scale = o.a * (0.02 + 0.19 * (fine - 0.5) + 0.11 * polish - 0.32 * flake - 0.21 * sediment
        + 0.18 * (strata - 0.5) - 0.24 * ledge);
      o.r *= 1 + scale;
      o.g *= 1 + scale;
      o.b *= 1 + scale * 0.9;
      o.h -= o.a * (0.13 * flake + 0.028 * sediment + 0.1 * ledge);
      o.ro = mix(mix(o.ro, 0.98, ledge * o.a), 0.5, o.a * polish);
      fracture(c, o, surf, med, fine, grain);
    }
  };
}

/** Dressed stone with no joints, for caps, plinths, quoins and rubble (the mockup's rockPainter). */
export function rockPainter(seed: number): TexelPainter {
  return (u, v, o) => {
    const a = fbm(u, v, 3, 3, 5, seed), rg = 1 - Math.abs(2 * fbm(u, v, 7, 7, 4, seed + 1) - 1), f = vnoise(u, v, 160, 160, seed + 2);
    const med = fbm(u, v, 24, 24, 3, seed + 3);
    let h = 0.5 + (a - 0.5) * 0.3 + rg * 0.08 + (med - 0.5) * 0.08 + (f - 0.5) * 0.07;
    const pit = vnoise(u, v, 90, 90, seed + 4) * (0.6 + 0.6 * a), pitD = pit > 0.88 ? smooth(0.88, 0.98, pit) : 0;
    h -= pitD * 0.06;
    const val = (0.84 + 0.32 * a) * (0.92 + 0.16 * med) * (0.95 + 0.1 * f) * (1 - pitD * 0.25);
    let r = 0.6 * val, g = 0.57 * val, b = 0.52 * val;
    const li = fbm(u, v, 6, 6, 4, seed + 5);
    if (li > 0.62) {
      const t = smooth(0.62, 0.72, li) * 0.4;
      r = mix(r, 0.6, t);
      g = mix(g, 0.61, t);
      b = mix(b, 0.5, t);
    }
    o.r = r;
    o.g = g;
    o.b = b;
    o.h = h;
    o.ro = 0.8 + 0.14 * med;
    o.a = smooth(0.25, 0.45, h);
  };
}

/** Four tiling noises for the shaders, each spread about 0.5: R vertical streaks, G blotches, B fine, A macro (the mockup's detail). */
export function detailPainter(seed: number): TexelPainter {
  return (u, v, o) => {
    o.r = (fbm(u, v, 36, 2, 4, seed) - 0.5) * 1.6 + 0.5;
    o.g = (fbm(u, v, 6, 6, 5, seed + 1) - 0.5) * 1.5 + 0.5;
    o.b = (fbm(u, v, 24, 24, 3, seed + 2) - 0.5) * 1.5 + 0.5;
    o.a = (fbm(u, v, 3, 3, 4, seed + 3) - 0.5) * 1.5 + 0.5;
  };
}

/** The seed the wall is painted with (the mockup's). */
const WALL_SEED = 2;
/** The wall painter's own courses, rows and all: the stone's far tone (stone.ts) finds the painted block in these. */
export const WALL_GRID: Courses = wallCourses(WALL_SEED);
/** How far a bed joint reaches into the course either side of its line, at most (the wall's jw is 0.0055–0.0085 m). */
const BED_JOINT = 0.01;

/**
 * Metres up the wall's 4 m copy: its tallest course, less the bed joint's 1 cm at either side, read off the wall's own
 * courses. A cap's or a plinth's faces show this band of the wall set, so they wear one whole course and no joint (M2).
 */
export const WALL_COURSE: { readonly lo: number; readonly hi: number } = (() => {
  const { ys } = WALL_GRID;
  let tallest = 0;
  for (let r = 1; r < ys.length - 1; r++) if (ys[r + 1] - ys[r] > ys[tallest + 1] - ys[tallest]) tallest = r;
  return Object.freeze({ lo: ys[tallest] + BED_JOINT, hi: ys[tallest + 1] - BED_JOINT });
})();

/**
 * A relief set (pbr.ts). strength is ignored by a relief; rough is the painted roughness's mean and flat the painted
 * albedo's, at High: what its stand-ins wear (F-19).
 */
export const relief = (
  size: number, metres: number, depth: number, cavity: readonly [number, number], rough: number, flat: Rgb, paint: TexelPainter,
): TexelSet => ({ kind: 'texels', maps: 3, size, metres, strength: 0, rough, flat, relief: { depth, cavity }, paint });

export const MAZE_SETS: Readonly<Record<string, SetSpec>> = {
  // The walls' ashlar and the floor's flagstones, 4 m a copy; Low paints them at 512.
  mazewall: relief(1024, TILE, 0.026, [1.8, 0.9], 0.9, [154, 146, 133], wallPainter(WALL_SEED, 'weathered')),
  mazeflags: relief(1024, TILE, 0.05, [1.4, 1.0], 0.83, [115, 110, 99], flagPainter(9, 'worn')),
  // Caps, plinths, quoins and rubble: dressed stone with no joints, 1.5 m a copy.
  mazerock: relief(512, 1.5, 0.022, [1.2, 1.0], 0.87, [158, 151, 137], rockPainter(5)),
  // The shaders' weathering noise: data, the same 512 at every quality. Its alpha is a channel of noise too, so it stands
  // in at its mean, as the others do, not at 1.
  mazenoise: {
    kind: 'texels', maps: 1, size: 512, fixed: true, data: true, metres: 1, strength: 0, rough: 1, flat: [119, 109, 125, 128],
    paint: detailPainter(13),
  },
};
