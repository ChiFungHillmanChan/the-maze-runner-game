import { fbm, vnoise, wrap } from './noise';
import type { LayerStandIn, SetSpec, Texel, TexelPainter, TexelSet } from './pbr';

// The people's texture set: what the eighteen wear, as one set of five layers (ruling F2). Each is a 512² tile of one
// 512 × 2560 image, top to bottom: skin, hair, a plain weave, a twill and leather, painted and wrapped on its own, so
// each map's bytes are five texture-array layers back to back. The painters are the people mockup's, line for line
// (mockup-people.html: skinP, hairP, clothP, leatherP), with the parameters its peopleTextures() gives them, painted in
// grey for the palette to tint; the tests run the mockup's own source against these, texel for texel. The mockup's small
// maths is the world mockup's, so noise.ts serves. SETS (sets.ts) takes every family's sets. A name is a plain word, in
// one family only. Pure: no three.js, no DOM, no clock, no Math.random.

/** The layers of attire, top to bottom: a texel of layer i is in tile i. */
export const ATTIRE_LAYERS = ['skin', 'hair', 'weave', 'twill', 'leather'] as const;

export interface ClothParams {
  /** Threads across one copy, each way. A plain weave needs an even count to tile, a twill a multiple of 4. */
  threads?: number;
  /** A 2/2 twill, its crossings running along (+1, −1) a thread, instead of a plain weave. */
  twill?: boolean;
  seed?: number;
}

/** Plain weave (or twill) cloth over 0.25 m, with soft folds running down it (the mockup's clothP). */
export function clothP({ threads = 44, twill = false, seed = 201 }: ClothParams = {}): TexelPainter {
  return (u, v, o) => {
    const x = u * threads, y = v * threads, cx = Math.floor(x), cy = Math.floor(y), fx = x - cx, fy = y - cy;
    const over = twill ? wrap(cx + cy, 4) < 2 : wrap(cx + cy, 2) === 0;
    const thread = over ? Math.sin(Math.PI * fx) : Math.sin(Math.PI * fy);
    const folds = fbm(u, v, 2, 1, 4, seed), slub = vnoise(u, v, threads, 4, seed + 3);
    o.h = thread * 0.18 + folds * 1.4;
    const val = 0.86 + 0.1 * thread + (slub - 0.5) * 0.1 - (0.5 - folds) * 0.18;
    o.r = o.g = o.b = val;
    o.ro = 0.86 + 0.08 * (1 - thread);
  };
}

/** Leather: a fine grain, creases, and a slow wear across it (the mockup's leatherP). */
export const leatherP: TexelPainter = (u, v, o) => {
  const g = vnoise(u, v, 96, 96, 211), c = vnoise(u, v, 40, 40, 213), w = fbm(u, v, 3, 3, 3, 215);
  o.h = g * 0.25 + (c > 0.7 ? 0.0 : 0.15) + w * 0.6;
  const val = 0.85 + 0.2 * w + (g - 0.5) * 0.1;
  o.r = o.g = o.b = val;
  o.ro = 0.42 + 0.25 * g + 0.15 * (1 - w);
};

/** Skin: fine pores over a soft unevenness, a touch warm (the mockup's skinP). */
export const skinP: TexelPainter = (u, v, o) => {
  const p = vnoise(u, v, 160, 160, 221), q = fbm(u, v, 6, 6, 3, 223);
  o.h = p * 0.3 + q * 0.4;
  const val = 0.94 + (q - 0.5) * 0.1;
  o.r = val;
  o.g = val * 0.99;
  o.b = val * 0.98;
  o.ro = 0.48 + 0.15 * p;
};

/** Hair: strands running along v, in clumps (the mockup's hairP). */
export const hairP: TexelPainter = (u, v, o) => {
  const s = vnoise(u, v, 220, 3, 231), s2 = vnoise(u, v, 90, 2, 233), clump = fbm(u, v, 12, 1, 3, 235);
  o.h = s * 0.4 + s2 * 0.3 + clump * 0.6;
  const val = 0.72 + 0.4 * s + 0.15 * clump;
  o.r = o.g = o.b = val;
  o.ro = 0.4 + 0.2 * (1 - s);
};

/**
 * Each layer's painter and the strength the mockup's pbr() paints it at (peopleTextures; ruling F-9). The set's strength
 * is 1 and each layer's height is multiplied by its own: the slope scales by w / 512 either way, so the normals are the
 * mockup's. standIn: the layer's painted means at 512.
 */
const LAYER: Record<(typeof ATTIRE_LAYERS)[number], { paint: TexelPainter; strength: number; standIn: LayerStandIn }> = {
  skin: { paint: skinP, strength: 0.8, standIn: { flat: [241, 238, 236], rough: 0.5548 } },
  hair: { paint: hairP, strength: 3, standIn: { flat: [244, 244, 244], rough: 0.5012 } },
  weave: { paint: clothP({ threads: 44 }), strength: 2.4, standIn: { flat: [223, 223, 223], rough: 0.8889 } },
  twill: {
    paint: clothP({ threads: 56, twill: true, seed: 205 }), strength: 2.4, standIn: { flat: [234, 234, 234], rough: 0.8887 },
  },
  leather: { paint: leatherP, strength: 2, standIn: { flat: [240, 240, 240], rough: 0.6282 } },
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
  kind: 'texels', maps: 3, size: 512, height: 2560, layers: ATTIRE_LAYERS.length, metres: 0.25, strength: 1, rough: 0.6924,
  flat: [236, 236, 235], layerStandIns: STAND_INS,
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
