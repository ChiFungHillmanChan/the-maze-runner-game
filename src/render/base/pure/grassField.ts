import { BASE_PATHS } from '../../../core/baseLayout';
import { MASK_SPAN, YARD_HALF } from '../../gfx/paint/baseMask';

// The yard's grass, the arithmetic of its vertex shader (grass.ts says it again in GLSL, step for step): where a blade
// stands round the eye, how tall it grows, whether it is a flower, and whether the eye is near enough the yard to draw
// any. Every blade is made once; the shader stands each in a tile that slides with the eye, at a spot of the world that
// tile has for it, so the grass round a new eye is right on the frame after a cut, from the eye alone (story rule 1).
// There are two tiles, in the same draw: a near tier of narrower blades close round the eye, and the main tile out to the
// Grass density's radius. Pure: no three.js, no DOM, no clock, no Math.random.

/**
 * What each Grass density draws in the main tile: how many blades, out to what radius round the tile's centre, and
 * whether flowers show. Ultra's dense is High's normal twice over; normal leaves room for High's near tier within the
 * 240,000 triangles High drew before it (fix round 1). A lower density sets only the count, the draw range and
 * uniforms: no rebuild, no compile.
 */
export const GRASS = {
  short: { blades: 9_000, radius: 8, flowers: false },
  normal: { blades: 41_520, radius: 20, flowers: true },
  dense: { blades: 83_040, radius: 28, flowers: true },
} as const;
export type GrassDensity = keyof typeof GRASS;

/**
 * The near tier round the eye for each Detail distance: blades, and the radius of its tile. About 35 blades a square
 * metre of its tile on Near and Medium, 45 on Far, each NEAR_WIDTH wide, over the main tile's: the sward close to the feet
 * is thick and fine, as look C's, where the main tile alone was sparse and chunky. Keyed on Detail distance, not the
 * Grass density, since Medium and High share Normal grass (spec §6.1) while their Detail distances are Medium and Far:
 * so Low has 3 m, Medium 4 m, High and Ultra 6 m (the fix round's ruling), and the Grass setting alone moves the main
 * tile. Task 15 tunes these values.
 */
export const NEAR = {
  near: { blades: 1_260, radius: 3 },
  medium: { blades: 2_240, radius: 4 },
  far: { blades: 6_480, radius: 6 },
} as const;
export type NearDetail = keyof typeof NEAR;
/** The near tier's blades are this wide at the foot (the main tile's BLADE.width): look C's 3.4 cm. */
export const NEAR_WIDTH = 0.034;
/** The blades made, once: as many as the most any setting draws, Dense grass with a Far near tier. */
export const MADE = GRASS.dense.blades + NEAR.far.blades;

/** What the grass draws at a Grass density and Detail distance: its tiers, all its blades, flowers, and the short blade. */
export interface GrassDraw {
  /** Instances [0, near) stand in the near tier, of radius nearRadius. */
  readonly near: number;
  readonly nearRadius: number;
  /** Instances [near, near + main) stand in the main tile, of radius `radius`. */
  readonly main: number;
  readonly radius: number;
  /** near + main: the instances drawn. */
  readonly blades: number;
  readonly flowers: boolean;
  /** Whether the short blade (DRAW.short) is drawn, Short grass's, for both tiers. */
  readonly short: boolean;
}

export function grassDraw(grass: GrassDensity, detail: NearDetail): GrassDraw {
  const g = GRASS[grass], n = NEAR[detail];
  return { near: n.blades, nearRadius: n.radius, main: g.blades, radius: g.radius, blades: n.blades + g.blades, flowers: g.flowers, short: grass === 'short' };
}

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
/**
 * The wildflowers (the mockup's, mockup-world.html buildGrass): one instance in `every` is a candidate, and flowers where
 * flowerShows says (in a patch of flowerPatch's noise over `patch`, on its lattice of 1 / `noise` m, `clear` m or more
 * from a path); a flower is a stem `stem` m wide at its foot and a diamond head `head` m across (0.7 to 1.3 times, by
 * its seed), turned to the eye, its middle (`least` + `more` × its height's hash) m up, as the mockup's heads are.
 */
export const FLOWER = { every: 12, patch: 0.55, noise: 0.2, clear: 1.6, head: 0.06, stem: 0.005, least: 0.3, more: 0.2 } as const;

/**
 * The mask's share, as the shader samples it from the 256-px `basemask`, is cut: none below MASK_CUT[0], rising to the
 * whole share by MASK_CUT[1]. A texel is 0.625 m, wider than the 0.25 m a footprint is grown by (P7), so filtering would
 * otherwise stand short blades on a footprint's edge. The least share a blade grows at elsewhere is a trunk's 0.5.
 */
export const MASK_CUT = [0.45, 0.5] as const;

/**
 * The trodden mask's share (render/base/trodden: the guide trail's prints, stamped as pure/trodden's soft discs, a half
 * at their radius), as the shader samples it at the blade's foot, is cut: none below TROD_CUT[0], whole by TROD_CUT[1].
 * Its middle is the stamp's half, so the worn path's edge is about the disc's radius from the prints' line, and whole
 * along it, however the texels fall.
 */
export const TROD_CUT = [0.4, 0.6] as const;
/**
 * A trodden blade is pressed down to this share of its height (and its sway in the wind with it), its bend kept: so it
 * lies over, short and slanting, and the prints show between the blades along the worn path.
 */
export const TROD_HEIGHT = 0.25;
/**
 * The people's own wear (pure/wear: the same mask, held under TROD_CUT[0]) is cut lower: none below WORN_CUT[0], a
 * well-worn way's from WORN_CUT[1]. So the trail's stamp is worn before it is trodden, and its pressed path has a
 * shoulder of worn grass a pace wide, not a ruled edge.
 */
export const WORN_CUT = [0.12, 0.34] as const;
/** On a well-worn way a blade stands at this share of its height: grazed and trampled short, but standing. */
export const WORN_HEIGHT = 0.5;
/** ...and this share of the blades are gone (wornStands): the sward is thin there, not mown. */
export const WORN_THIN = 0.55;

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
 *   GLSL: vec2 centre = uEye + fwd * (FORWARD * uRadius);   (uEye: the eye on the ground, render/base/grass)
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

/** The tiers the shader stands the blades in (grassDraw's): its uniforms uNear, uNearRadius and uRadius. */
export interface GrassTiers {
  readonly near: number;
  readonly nearRadius: number;
  readonly radius: number;
}

/**
 * Where instance `index`, of seed (seedX, seedZ), stands for an eye at (eyeX, eyeZ) looking along (fwdX, fwdZ) on the
 * ground, whether it is in the near tier, and how much of it stands: the first `near` instances in the near tier's tile,
 * the rest in the main tile, each tile round its own centre (tileCentre at its own radius), each blade faded by its
 * distance from its own tile's centre, so none at its own tile's every edge (P10, in each tier).
 *   GLSL: float gNear = step(float(gl_InstanceID) + 0.5, uNear);
 *         float gRadius = mix(uRadius, uNearRadius, gNear);
 *         vec2 gCentre = uEye + gFwd * (FORWARD * gRadius);
 *         float gSide = 2.0 * gRadius; vec2 gLo = gCentre - gRadius;
 *         vec2 gSpot = gLo + mod(aSeed.xy * gSide - gLo, gSide);
 *         float gFade = 1.0 - smoothstep(FADE_FROM * gRadius, gRadius, distance(gSpot, gCentre));
 */
export function bladeAt(
  index: number, seedX: number, seedZ: number, eyeX: number, eyeZ: number, fwdX: number, fwdZ: number, tiers: GrassTiers,
): { near: boolean; x: number; z: number; fade: number } {
  const near = index < tiers.near, r = near ? tiers.nearRadius : tiers.radius;
  const c = tileCentre(eyeX, eyeZ, fwdX, fwdZ, r), p = bladeSpot(seedX, seedZ, c.x, c.z, r);
  return { near, x: p.x, z: p.z, fade: bladeFade(Math.hypot(p.x - c.x, p.z - c.z), r) };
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
 * How trodden a blade's foot is, 0..1, from the trodden mask's share sampled there: the cut of TROD_CUT (see there).
 *   GLSL: float gTrodden = textureLod(uTrod, gUv, 0.0).r;
 *         float gTrod = smoothstep(TROD_CUT0, TROD_CUT1, gTrodden);
 */
export function troddenShare(sampled: number): number {
  return smoothstep(TROD_CUT[0], TROD_CUT[1], sampled);
}

/**
 * How worn the ground at a blade's foot is, 0..1, from the same sample: the cut of WORN_CUT (see there). Whole wherever
 * the foot is trodden at all, since the trail's cut is the higher.
 *   GLSL: float gWorn = smoothstep(WORN_CUT0, WORN_CUT1, gTrodden);
 */
export function wornShare(sampled: number): number {
  return smoothstep(WORN_CUT[0], WORN_CUT[1], sampled);
}

/**
 * Whether a blade still stands on ground worn `worn` (wornShare's) and trodden `trod` (troddenShare's): WORN_THIN of
 * the blades are gone where the ground is worn through, fewer where less, and none under the trail's press, where the
 * grass is all there, lying down. Which go is told by `shade`, the blade's own shade of its green (0..1, the fraction
 * of aSeed.w), a draw every blade already has: the darkest go first, so what is left on a worn way is a little paler,
 * and the vertex shader makes no draw more for it.
 *   GLSL: gShare *= step(WORN_THIN * gWorn * (1.0 - gTrod), fract(aSeed.w));
 */
export function wornStands(worn: number, trod: number, shade: number): boolean {
  return shade >= WORN_THIN * worn * (1 - trod);
}

/**
 * What a blade keeps of its height and its sway on ground trodden `trod` (troddenShare's) and worn `worn` (wornShare's):
 * all of it on fresh ground, WORN_HEIGHT on a well-worn way, TROD_HEIGHT under the trail's prints whatever the wear.
 *   GLSL: float gPress = mix(mix(1.0, WORN_HEIGHT, gWorn), TROD_HEIGHT, gTrod);
 */
export function trodPress(trod: number, worn = 0): number {
  const stood = 1 + (WORN_HEIGHT - 1) * worn;
  return stood + (TROD_HEIGHT - stood) * trod;
}

/**
 * A blade's height in metres: (least + more × patch) × share × fade × press, patch its seed's own 0..1, share the cut
 * mask's (maskShare), fade bladeFade's, press trodPress's of how trodden and how worn its foot is (neither: 1).
 *   GLSL: float height = (LEAST + MORE * aSeed.z) * grow * gPress;   // grow = share * fade
 */
export function bladeHeight(patch: number, share: number, fade: number, trod = 0, worn = 0): number {
  return (BLADE.least + BLADE.more * patch) * share * fade * trodPress(trod, worn);
}

const fract = (x: number): number => x - Math.floor(x);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Dave Hoskins' hash12, no sine (so a GPU's sin precision does not matter): 0 ≤ h < 1, even.
 *   GLSL: float gHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33);
 *                               return fract((p3.x + p3.y) * p3.z); }
 */
export function hash12(x: number, y: number): number {
  const a = fract(x * 0.1031), b = fract(y * 0.1031), c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  return fract((a + d + b + d) * (c + d));
}

/**
 * The offsets of a blade's own draws from its seed's x and z (seedHash): its turn about the vertical, its tilt about x
 * and z, whether it wears a dry tone and which, and a flower's size. Each is its own, and none is its height's hash
 * (aSeed.z): blades of a height do not turn alike (fix round 1, Minor d).
 */
export const SEED_HASH = { yaw: [1, 7], tiltX: [11, 2], tiltZ: [3, 13], dry: [7, 19], tone: [17, 5], size: [5, 3] } as const;

/**
 * A blade's draw `key` from its seed's x and z, 0..1.
 *   GLSL: gHash(aSeed.xy * 4096.0 + vec2(SEED_HASH[key]))
 */
export function seedHash(seedX: number, seedZ: number, key: keyof typeof SEED_HASH): number {
  const [a, b] = SEED_HASH[key];
  return hash12(seedX * 4096 + a, seedZ * 4096 + b);
}

/**
 * The flowers' patches: value noise of hash12 on a lattice FLOWER.noise a metre (5 m), smoothed, 0..1. A flower shows
 * where it is FLOWER.patch or more, as the mockup's noise3 at 0.2 does.
 *   GLSL: float flowerPatch(vec2 p) { vec2 q = p * FLOWER_NOISE; vec2 i = floor(q), f = q - i;
 *           vec2 s = f * f * (3.0 - 2.0 * f);
 *           return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), s.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0)), s.x), s.y); }
 */
export function flowerPatch(x: number, z: number): number {
  const u = x * FLOWER.noise, v = z * FLOWER.noise, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
  return mix(mix(hash12(i, j), hash12(i + 1, j), su), mix(hash12(i, j + 1), hash12(i + 1, j + 1), su), sv);
}

/**
 * How far (x, z) is from the nearest of the yard's paths (BASE_PATHS, their boxes), in metres; 0 on one.
 *   GLSL: for each path, vec2 q = abs(p - PATHS[k].xy) - PATHS[k].zw; d = min(d, length(max(q, 0.0)));
 */
export function pathDistance(x: number, z: number): number {
  let d = Infinity;
  for (const b of BASE_PATHS) {
    const qx = Math.abs(x - (b.minX + b.maxX) / 2) - (b.maxX - b.minX) / 2, qz = Math.abs(z - (b.minZ + b.maxZ) / 2) - (b.maxZ - b.minZ) / 2;
    d = Math.min(d, Math.hypot(Math.max(qx, 0), Math.max(qz, 0)));
  }
  return d;
}

/**
 * Whether a blade is a flower: a candidate (one instance in FLOWER.every) of the main tier, flowers on (the density's),
 * where the grass grows (`share`, grownShare's, over 0) on ground not worn at all (`worn`, wornShare's, 0: so not
 * trodden either), in a patch (flowerPatch at least FLOWER.patch) and FLOWER.clear m or more from a path
 * (pathDistance), as the mockup keeps them.
 *   GLSL: if (aFlower > 0.5 && uFlowers > 0.5 && gNear < 0.5 && gShare > 0.0 && gWorn <= 0.0)
 *           gFlower = step(FLOWER_PATCH, flowerPatch(gSpot)) * step(FLOWER_CLEAR, pathDistance(gSpot));
 */
export function flowerShows(candidate: boolean, near: boolean, flowersOn: boolean, share: number, x: number, z: number, worn = 0): boolean {
  return candidate && !near && flowersOn && share > 0 && worn <= 0 && flowerPatch(x, z) >= FLOWER.patch && pathDistance(x, z) >= FLOWER.clear;
}

/**
 * A flower's vertex `vertex` (0–6, the blade's: rows 0, ⅓, ⅔ and the tip) across and up, [x, y] in metres, for a head
 * `size` across with its middle `head` up: 0 and 1 the stem's foot, FLOWER.stem wide at a FLOWER.head head (thinner with a
 * smaller one); 2 and 3 both the head's foot, the stem's top (the blade's triangles 1-3-2 and 2-3-4 have none); 4 and 5
 * the head's sides; 6 its top. So the stem is triangle 0-1-2 and the head 3-5-4 and 4-5-6, a diamond.
 *   GLSL: gLocal = position.y < 0.1 ? vec3(sign(position.x) * 0.5 * gStem, 0.0, 0.0) : position.y < 0.5 ? ... (grass.ts)
 */
export function flowerShape(vertex: number, head: number, size: number): [number, number] {
  const side = vertex === 0 || vertex === 4 ? -1 : 1, stem = (FLOWER.stem * size) / FLOWER.head;
  if (vertex <= 1) return [(side * stem) / 2, 0];
  if (vertex <= 3) return [0, head - size / 2];
  if (vertex <= 5) return [(side * size) / 2, head];
  return [0, head + size / 2];
}
