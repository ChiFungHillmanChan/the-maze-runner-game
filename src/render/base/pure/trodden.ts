import { MASK_SPAN, YARD_HALF } from '../../gfx/paint/baseMask';

// The trodden mask's stamp: where the guide trail's prints wear the yard's grass down, over the wear the yard's people
// have left of their own (pure/wear). The grass (render/base/grass) samples the mask at each blade's foot, as it samples
// `basemask` (grassField's maskUv: u east, v south, MASK_SPAN across): a trodden blade lies down (grassField's
// troddenShare and trodPress), a worn one is shorter and one of fewer (wornShare). The mask is TROD_TEXELS a side,
// 0.625 m a texel as `basemask` is, so a footpath is a footpath's width and not a cart track's: each print stamps a soft
// disc into the texels round it, over the base wear, the most of any kept. Pure: no three.js, no DOM, no clock, no
// Math.random; stampTrodden makes nothing (render/base/trodden calls it at each re-lay of the trail).

/** The trodden mask's texels a side, over MASK_SPAN as `basemask` is: 0.625 m a texel, 64 KB of R8. */
export const TROD_TEXELS = 256;
/**
 * A print treads the grass this far round it: its stamp is half here (trodAt), which is where the shader's cut
 * (grassField's TROD_CUT) puts the worn path's edge.
 */
export const TROD_RADIUS = 0.8;
/**
 * The stamp falls to none at this distance from the print, twice the radius: well over a texel, so whichever way the
 * texels fall about a print, the filtered stamp holds the whole disc.
 */
export const TROD_REACH = 2 * TROD_RADIUS;
/** A texel's side, in metres. */
const TEXEL = MASK_SPAN / TROD_TEXELS;
/**
 * A print further than this from the yard's middle, in x or z, treads nothing a blade could show: the grass grows only in
 * the yard's square (baseMask's grassShare), and a texel's filtered reach is a texel. It is inside MASK_SPAN, so every
 * print outside the span (and every one out in the maze) is skipped, and the mask stays clear there.
 */
export const TROD_BOUND = YARD_HALF + TROD_REACH + TEXEL;
/** A base of no wear: what a stamp starts from where the yard has none of its own (a test, a page with no people). */
export const NO_WEAR: Uint8Array = new Uint8Array(TROD_TEXELS * TROD_TEXELS);

/** A print's place on the ground, in world metres (the trail's Print is one). */
export interface TreadPoint {
  readonly x: number;
  readonly z: number;
}

// ---- the re-lay path
/** The stamp's share `d` m from a print: 1 at the print, a half at TROD_RADIUS, none from TROD_REACH (a smoothstep). */
export function trodAt(d: number): number {
  const t = d <= 0 ? 0 : d >= TROD_REACH ? 1 : d / TROD_REACH;
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Stamps the first `count` prints into `out` (TROD_TEXELS² bytes, row j at z, as a DataTexture's rows lie), which starts
 * from `base` (the yard's own wear, as many bytes; none by default), the last stamp's prints gone: each texel whose
 * middle is within TROD_REACH of a print takes the most of its base and what trodAt gives it of any print, as a byte.
 * A print outside TROD_BOUND (or not a number) is skipped. Makes nothing.
 */
export function stampTrodden(out: Uint8Array, prints: ArrayLike<TreadPoint>, count: number, base: Uint8Array = NO_WEAR): void {
  out.set(base);
  const half = MASK_SPAN / 2, reach2 = TROD_REACH * TROD_REACH, last = TROD_TEXELS - 1;
  for (let p = 0; p < count; p++) {
    const x = prints[p].x, z = prints[p].z;
    if (!(Math.abs(x) <= TROD_BOUND && Math.abs(z) <= TROD_BOUND)) continue; // NaN too
    // The texels whose middles ((i + 0.5) TEXEL - half) may be within reach, inside the mask.
    const i0 = Math.max(0, Math.floor((x - TROD_REACH + half) / TEXEL - 0.5));
    const i1 = Math.min(last, Math.ceil((x + TROD_REACH + half) / TEXEL - 0.5));
    const j0 = Math.max(0, Math.floor((z - TROD_REACH + half) / TEXEL - 0.5));
    const j1 = Math.min(last, Math.ceil((z + TROD_REACH + half) / TEXEL - 0.5));
    for (let j = j0; j <= j1; j++) {
      const dz = (j + 0.5) * TEXEL - half - z;
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * TEXEL - half - x, d2 = dx * dx + dz * dz;
        if (d2 >= reach2) continue;
        const v = Math.round(255 * trodAt(Math.sqrt(d2))), k = j * TROD_TEXELS + i;
        if (v > out[k]) out[k] = v;
      }
    }
  }
}
// ---- end of the re-lay path
