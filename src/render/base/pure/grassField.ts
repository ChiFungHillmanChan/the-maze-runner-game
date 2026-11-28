import { MASK_SPAN, YARD_HALF } from '../../gfx/paint/baseMask';

// The yard's grass, the arithmetic of its vertex shader (grass.ts says it again in GLSL, step for step): where a blade
// stands round the eye, how tall it grows, and whether the eye is near enough the yard to draw any. Every blade is made
// once; the shader stands each in a tile that slides with the eye, at a spot of the world that tile has for it, so the
// grass round a new eye is right on the frame after a cut, from the eye alone (story rule 1). Pure: no three.js, no DOM,
// no clock, no Math.random.

/**
 * What each Grass density draws: how many blades, out to what radius round the tile's centre, and whether one in
 * FLOWER_EVERY flowers. A lower density sets only the count, the draw range and uniforms: no rebuild, no compile.
 */
export const GRASS = {
  short: { blades: 9_000, radius: 8, flowers: false },
  normal: { blades: 48_000, radius: 20, flowers: true },
  dense: { blades: 96_000, radius: 28, flowers: true },
} as const;
export type GrassDensity = keyof typeof GRASS;

/** The tile's centre leads the eye by this share of the radius, so more of the grass lies where the eye looks. */
export const FORWARD = 0.45;
/** A blade is whole out to this share of the radius from the tile's centre, and none at the radius (bladeFade). */
export const FADE_FROM = 0.75;
/** The grass is drawn while the eye is within the radius and this many metres more of the yard's square. */
export const YARD_REACH = 4;

/**
 * One blade (the mockup's look C blade, at the brief's width): `width` m across at its foot, its tip `bend` m over from
 * its foot, leaning `lean` m a unit of wind at its tip (windAt, weighted by the height squared); `least` + `more` ×
 * patch m tall, patch its seed's own share; its normal, in its own frame, the mockup's, a little toward its bend, kept on
 * both faces.
 */
export const BLADE = { width: 0.05, bend: 0.16, lean: 0.2, least: 0.24, more: 0.4, normal: [0, 0.94, 0.34] } as const;
/** How the blade narrows from its foot: its width at a share t of its height is width × (1 − t)^NARROW. */
export const NARROW = 0.85;
/**
 * A blade's foot is the ground's own colour at this share (a little shaded, where the blades stand close), rising to the
 * blade's colour at its tip along t^0.8, the mockup's ramp. So a blade grows out of whatever ground it stands on, today's
 * yard grass or look C's: over a bright ground the mockup's dark feet (a third of the blade's colour) stood out as dark
 * stakes between the blades.
 */
export const FOOT_SHADE = 0.8;
/** The draw ranges of the blade's index: the tall blade of 5 triangles, and the short one (Low) of 3. */
export const DRAW = { tall: { start: 0, count: 15 }, short: { start: 15, count: 9 } } as const;

/** The mockup's look C greens (the first four) and its two dry tones, which shorter patches mostly wear. */
export const PALETTE = [0x5a7a2c, 0x6b8a34, 0x4d6a28, 0x7a8f3e, 0x8f9450, 0x9a9558] as const;
/** The mockup's look C wildflowers: white, yellow, pale violet. */
export const FLOWER_COLOURS = [0xf2f0e6, 0xe8d36a, 0xd9d4f0] as const;
/** One blade in this many is a flower: its top third in a flower's colour, FLOWER_WIDE times as wide there. */
export const FLOWER_EVERY = 107;
export const FLOWER_WIDE = 2.2;

/**
 * The mask's share, as the shader samples it from the 256-px `basemask`, is cut: none below MASK_CUT[0], rising to the
 * whole share by MASK_CUT[1]. A texel is 0.625 m, wider than the 0.25 m a footprint is grown by (P7), so filtering would
 * otherwise stand short blades on a footprint's edge. The least share a blade grows at elsewhere is a trunk's 0.5.
 */
export const MASK_CUT = [0.45, 0.5] as const;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** GLSL's smoothstep. */
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** GLSL's mod: x − y·floor(x / y), in [0, y). */
const mod = (x: number, y: number): number => x - y * Math.floor(x / y);

/**
 * The centre of the tile of blades for an eye at (eyeX, eyeZ): the eye plus the view's forward on the ground (fwdX, fwdZ),
 * times FORWARD × radius. The forward on the ground is the view's forward with its height dropped, not made whole again:
 * as the view tips toward straight down it shrinks, and the centre comes smoothly in to the eye, with no jump.
 *   GLSL: vec2 centre = cameraPosition.xz + fwd * (FORWARD * uRadius);
 */
export function tileCentre(eyeX: number, eyeZ: number, fwdX: number, fwdZ: number, radius: number): { x: number; z: number } {
  return { x: eyeX + fwdX * (FORWARD * radius), z: eyeZ + fwdZ * (FORWARD * radius) };
}

/**
 * Where the blade of seed (seedX, seedZ), each 0..1, stands in the tile round (cx, cz), twice `radius` a side: at the seed
 * times the side plus whole tiles, so it keeps its place in the world as the tile slides under it, and leaves one side of
 * the tile for the other only at an edge, where it is none (bladeFade).
 *   GLSL: vec2 lo = centre - uRadius; vec2 spot = lo + mod(aSeed.xy * side - lo, side);
 */
export function bladeSpot(seedX: number, seedZ: number, cx: number, cz: number, radius: number): { x: number; z: number } {
  const side = 2 * radius, loX = cx - radius, loZ = cz - radius;
  return { x: loX + mod(seedX * side - loX, side), z: loZ + mod(seedZ * side - loZ, side) };
}

/**
 * How much of a blade stands at `dist` m from the tile's centre (P10: from the centre, not the eye): whole within
 * FADE_FROM × radius, none at the radius and beyond, so none at every edge of the tile, where blades change sides.
 *   GLSL: float fade = 1.0 - smoothstep(FADE_FROM * uRadius, uRadius, distance(spot, centre));
 */
export function bladeFade(dist: number, radius: number): number {
  return 1 - smoothstep(FADE_FROM * radius, radius, dist);
}

/**
 * Whether an eye at (eyeX, eyeZ) draws any grass: within radius + YARD_REACH m of the yard's square. Out in the maze the
 * grass costs no draw (its count is 0).
 */
export function grassInReach(eyeX: number, eyeZ: number, radius: number): boolean {
  const dx = Math.max(0, Math.abs(eyeX) - YARD_HALF), dz = Math.max(0, Math.abs(eyeZ) - YARD_HALF);
  return Math.hypot(dx, dz) <= radius + YARD_REACH;
}

/**
 * Where on the `basemask` texture the spot (x, z) is: u east, v south, the yard's centre in the middle.
 *   GLSL: vec2 maskUv = spot / MASK_SPAN + 0.5;
 */
export function maskUv(x: number, z: number): { u: number; v: number } {
  return { u: x / MASK_SPAN + 0.5, v: z / MASK_SPAN + 0.5 };
}

/**
 * The texel of a `size`-px mask the spot (x, z) stands in (the far edges in the last texel).
 *   GLSL: ivec2 texel = clamp(ivec2(floor(maskUv * size)), ivec2(0), size - 1);
 */
export function maskTexel(x: number, z: number, size: number): { i: number; j: number } {
  const { u, v } = maskUv(x, z), last = size - 1;
  return { i: Math.min(last, Math.max(0, Math.floor(u * size))), j: Math.min(last, Math.max(0, Math.floor(v * size))) };
}

/**
 * The filtered share a blade grows at, from the mask's share sampled where it stands: cut below MASK_CUT (see there).
 *   GLSL: share *= smoothstep(MASK_CUT0, MASK_CUT1, share);
 */
export function maskShare(sampled: number): number {
  return sampled * smoothstep(MASK_CUT[0], MASK_CUT[1], sampled);
}

/**
 * The share a blade grows at: none where the texel it stands in (`own`, unfiltered) is bare, else the cut of the filtered
 * share. The cut alone would still stand a few blades up to 0.14 m in from a footprint's edge, at its corners above all,
 * where three of the four texels round it are grass; its own texel's being bare keeps every blade off every footprint
 * (P7). The filtered share gives the edges elsewhere (the paths' ragged ones) their smooth line, not the texels' steps.
 *   GLSL: share = step(0.5 / 255.0, own) * maskShare(sampled);
 */
export function grownShare(own: number, sampled: number): number {
  return own > 0 ? maskShare(sampled) : 0;
}

/**
 * A blade's height in metres: (least + more × patch) × share × fade, patch its seed's own 0..1, share the cut mask's
 * (maskShare), fade bladeFade's.
 *   GLSL: float height = (LEAST + MORE * aSeed.z) * grow;   // grow = share * fade
 */
export function bladeHeight(patch: number, share: number, fade: number): number {
  return (BLADE.least + BLADE.more * patch) * share * fade;
}
