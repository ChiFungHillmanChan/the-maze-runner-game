import { clamp01, smooth } from './noise';
import type { SetSpec, TexelPainter, TexelSet } from './pbr';

// The fire's and the air's sprites, by name: a flame and a soft dot, ported from look C's mockup (mockup-world.html:
// flameTex, softDot). Each is one map of colour with alpha, drawn with its alpha (additive for the flame and the sparks,
// blended for the smoke), so each is marked `clear` and stands in clear until it is painted: an opaque stand-in would
// draw a flame as a solid square.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

/**
 * The mockup's flameTex: a teardrop of colour, red all through and yellower where it is hot (low and near its middle),
 * its alpha 1 across a width that swells and then narrows to the tip, fading in at the foot and out at the tip. v = 0 is
 * the foot (row 0). It is painted from u and v alone, so it is the same picture at any side.
 */
const flamePaint: TexelPainter = (u, v, o) => {
  const x = u - 0.5;
  const width = 0.42 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.15)), 0.8) * (1 - v * 0.55);
  const heat = clamp01(1 - v * 1.2 - Math.abs(x) * 1.4);
  o.r = 1;
  o.g = 0.45 + 0.55 * heat;
  o.b = 0.12 + 0.6 * heat * heat;
  o.a = clamp01(1 - Math.abs(x) / Math.max(width, 1e-3)) * smooth(1, 0.55, v) * smooth(0, 0.08, v);
};

/** The mockup's softDot: white, its alpha falling from 1 at the middle to 0 at the rim, as (1 - r) to the 1.6. */
const dotPaint: TexelPainter = (u, v, o) => {
  const r = Math.hypot(u - 0.5, v - 0.5) * 2;
  o.r = o.g = o.b = 1;
  o.a = Math.pow(clamp01(1 - r), 1.6);
};

/** The flame: 128 × 256 (the mockup's 64 × 128, twice as fine), its foot at the bottom row. */
const flame: TexelSet = {
  kind: 'texels', maps: 1, size: 128, height: 256, clear: true, metres: 1, strength: 0, rough: 1, flat: [255, 142, 46], paint: flamePaint,
};
/** A soft round dot, 64 square: sparks, embers, motes, smoke and mist. */
const softdot: TexelSet = {
  kind: 'texels', maps: 1, size: 64, clear: true, metres: 1, strength: 0, rough: 1, flat: [255, 255, 255], paint: dotPaint,
};

export const FX_CARDS: Readonly<Record<string, SetSpec>> = { flame, softdot };
