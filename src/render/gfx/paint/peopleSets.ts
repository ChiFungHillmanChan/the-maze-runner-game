import { fbm, smooth, vnoise, wrap } from './noise';
import type { LayerStandIn, SetSpec, Texel, TexelPainter, TexelSet } from './pbr';

// The people's texture set: what the eighteen wear, as one set of five layers (ruling F2). Each is a 512² tile of one
// 512 × 2560 image, top to bottom: skin, hair, a plain weave, a twill and leather, painted and wrapped on its own, so
// each map's bytes are five texture-array layers back to back. The original mockup's weave and palette remain the base.
// Varying colour and roughness together gives the materials depth even when the finest threads fade out in mipmaps.
// Pure: no three.js, no DOM, no clock, no Math.random.

/** The layers of attire, top to bottom: a texel of layer i is in tile i. */
export const ATTIRE_LAYERS = ['skin', 'hair', 'weave', 'twill', 'leather'] as const;

export interface ClothParams {
  /** Threads across one copy, each way. A plain weave needs an even count to tile, a twill a multiple of 4. */
  threads?: number;
  /** A 2/2 twill, its crossings running along (+1, −1) a thread, instead of a plain weave. */
  twill?: boolean;
  seed?: number;
}

/** Plain weave (or twill) cloth over 0.25 m, with soft folds running down it. */
export function clothP({ threads = 44, twill = false, seed = 201 }: ClothParams = {}): TexelPainter {
  // Retain the two dyes' mean albedo and roughness after folding, matching the small stand-ins used at load.
  const dye = twill ? 0.886 : 0.908, nap = twill ? 0.85862 : 0.84375;
  return (u, v, o) => {
    const x = u * threads, y = v * threads, cx = Math.floor(x), cy = Math.floor(y), fx = x - cx, fy = y - cy;
    const over = twill ? wrap(cx + cy, 4) < 2 : wrap(cx + cy, 2) === 0;
    const thread = over ? Math.sin(Math.PI * fx) : Math.sin(Math.PI * fy);
    const folds = fbm(u, v, 2, 1, 4, seed), slub = vnoise(u, v, threads, 4, seed + 3);
    // A broader band of wear follows the folds. The exposed yarn catches light and loses a little dye.
    const crease = 1 - smooth(0.095, 0.405, vnoise(u + 0.38 * folds, v, 5, 2, seed + 4));
    // Crosswise compression folds bend over the long ones. Keep the shadow and its lifted rim on either side
    // of the same contour, broad enough to survive the thread detail fading out at walking distance.
    const bend = vnoise(u, v + 0.65 * (folds - 0.5), 2, 7, seed + 9);
    const pinch = 1 - smooth(0.09, 0.48, bend);
    const rim = smooth(0.49, 0.89, bend);
    o.h = thread * 0.18 + folds * 1.4;
    const val = dye + 0.075 * thread + (slub - 0.5) * 0.09 - (0.5 - folds) * 0.18 - 0.105 * crease
      + 0.052 * rim - 0.106 * pinch;
    o.r = o.g = o.b = val;
    o.ro = nap + 0.08 * (1 - thread) + 0.07 * crease + 0.073 * pinch - 0.055 * rim;
  };
}

/** Rounded creases in leather retain dye and a rougher grain as the ridges wear smooth. */
export const leatherP: TexelPainter = (u, v, o) => {
  const g = vnoise(u, v, 96, 96, 211), c = vnoise(u, v, 40, 40, 213), w = fbm(u, v, 3, 3, 3, 215);
  const crease = smooth(0.54, 0.84, c);
  o.h = g * 0.25 + (1 - crease) * 0.15 + w * 0.6;
  const val = 0.88 + 0.2 * w + (g - 0.5) * 0.1 - 0.14 * crease;
  o.r = o.g = o.b = val;
  o.ro = 0.39 + 0.25 * g + 0.15 * (1 - w) + 0.14 * crease;
};

/** Skin keeps the character's own colour. Rougher pores sit between smoother, broader highlights. */
export const skinP: TexelPainter = (u, v, o) => {
  const p = vnoise(u, v, 160, 160, 221), q = fbm(u, v, 6, 6, 3, 223);
  o.h = p * 0.3 + q * 0.4;
  const val = 0.94 + (q - 0.5) * 0.1;
  o.r = val;
  o.g = val * 0.99;
  o.b = val * 0.98;
  // Keep mean roughness at 0.5548, shared with the instanced nose and eyelids.
  o.ro = 0.7369 - 0.15 * p - 0.2 * q;
};

/** Hair: fine strands along v, with the broader ridges bending around each clump. */
export const hairP: TexelPainter = (u, v, o) => {
  const clump = fbm(u, v, 12, 1, 3, 235);
  const bend = u + 0.1 * (vnoise(u, v, 3, 2, 239) - 0.5);
  const lock = vnoise(bend, v, 21, 2, 237);
  const s = vnoise(u, v, 220, 3, 231), s2 = vnoise(bend + 0.018 * (lock - 0.5), v, 90, 2, 233);
  o.h = s * 0.22 + s2 * 0.38 + clump * 0.4 + lock * 1.12;
  const val = 0.72 + 0.4 * s + 0.15 * clump;
  o.r = o.g = o.b = val;
  o.ro = 0.49786 + 0.1 * (0.5 - s) + 0.23 * (0.5 - lock) + 0.11 * (0.5 - s2);
};

/**
 * Each layer's painter and the strength the mockup's pbr() paints it at (peopleTextures; ruling F-9). The set's strength
 * is 1 and each layer's height is multiplied by its own: the slope scales by w / 512 either way, so the normals are the
 * mockup's. standIn: the layer's painted means at 512.
 */
const LAYER: Record<(typeof ATTIRE_LAYERS)[number], { paint: TexelPainter; strength: number; standIn: LayerStandIn }> = {
  skin: { paint: skinP, strength: 0.8, standIn: { flat: [241, 238, 236], rough: 0.5548 } },
  hair: { paint: hairP, strength: 3, standIn: { flat: [244, 244, 244], rough: 0.5012 } },
  weave: { paint: clothP({ threads: 44 }), strength: 2.4, standIn: { flat: [222, 222, 222], rough: 0.8924 } },
  twill: {
    paint: clothP({ threads: 56, twill: true, seed: 205 }), strength: 2.4, standIn: { flat: [235, 235, 235], rough: 0.8848 },
  },
  leather: { paint: leatherP, strength: 2, standIn: { flat: [238, 238, 238], rough: 0.6307 } },
};
const PAINT = ATTIRE_LAYERS.map((name) => LAYER[name].paint), STRENGTH = ATTIRE_LAYERS.map((name) => LAYER[name].strength);
/** Each layer's stand-in, in ATTIRE_LAYERS order: the set's layerStandIns, made once and frozen. */
const STAND_INS: readonly LayerStandIn[] = Object.freeze(ATTIRE_LAYERS.map((name) => LAYER[name].standIn));

/**
 * The five layers, 0.25 m a copy (the cloth's density). Every layer paints its own roughness, so the 0.9 the mockup's
 * pbr() starts a texel at never shows. rough and flat: the painted roughness's and albedo's means at 512 over all five,
 * the set's stand-in; layerStandIns: each layer's own means at 512 (its stand-in in a texture array), in ATTIRE_LAYERS
 * order.
 */
const attire: TexelSet = {
  kind: 'texels', maps: 3, size: 512, height: 2560, layers: ATTIRE_LAYERS.length, metres: 0.25, strength: 1, rough: 0.6928,
  flat: [236, 235, 235], layerStandIns: STAND_INS,
  paint: (u: number, v: number, o: Texel, layer = 0) => {
    PAINT[layer](u, v, o);
    o.h *= STRENGTH[layer];
  },
};

export const PEOPLE_SETS: Readonly<Record<string, SetSpec>> = { attire };

/**
 * The attire set's stand-ins (its layerStandIns), typed, for a reader that needs them before the paint lands: the one
 * frozen table the set holds, in ATTIRE_LAYERS order (the body material's ROLE_INDEX order), so it needs neither a cast
 * to TexelSet nor a `!`. Pure: the same table every call, nothing made.
 */
export function attireStandIns(): readonly LayerStandIn[] {
  return STAND_INS;
}
