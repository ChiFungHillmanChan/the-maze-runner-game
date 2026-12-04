// The small maths the texture sets are painted with: the mockup's (mockup-world.html, "Small maths") line for line, so
// a painter ported from it paints the same texels. Pure: no three.js, no DOM, no clock, no Math.random.

/** A seeded sequence of numbers in [0, 1): the mockup's, the same sequence as src/core/rng's. */
export function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A hash of a lattice point and a seed, in [0, 1). Each is taken as a whole number (`| 0`). */
export function hash2(x: number, y: number, s: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const wrap = (i: number, p: number): number => ((i % p) + p) % p;
export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Value noise with px × py lattice cells over the unit square, wrapping so a texture tiles. */
export function vnoise(u: number, v: number, px: number, py: number, s: number): number {
  const x = u * px, y = v * py, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const xa = wrap(x0, px), xb = wrap(x0 + 1, px), ya = wrap(y0, py), yb = wrap(y0 + 1, py);
  const a = hash2(xa, ya, s), b = hash2(xb, ya, s), c = hash2(xa, yb, s), d = hash2(xb, yb, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal value noise, 0..1: the lattice doubles each octave, and octave o is seeded s + o · 17. */
export function fbm(u: number, v: number, px: number, py: number, oct: number, s: number): number {
  let sum = 0, amp = 0.5, n = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise(u, v, px << o, py << o, s + o * 17);
    n += amp;
    amp *= 0.5;
  }
  return sum / n;
}

/** One corner of noise3's lattice cell: the hash of the point (xi + a, yi + b), shifted by the layer zi + c, and the seed. */
function corner(xi: number, yi: number, zi: number, a: number, b: number, c: number, s: number): number {
  return hash2(xi + a + Math.imul(zi + c, 1619), yi + b + Math.imul(zi + c, 31337), s);
}

/** Value noise in 3D, 0..1, on a unit lattice (it does not wrap). Makes nothing per call: its corners are `corner`, not a closure. */
export function noise3(x: number, y: number, z: number, s = 1): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const x00 = mix(corner(xi, yi, zi, 0, 0, 0, s), corner(xi, yi, zi, 1, 0, 0, s), u), x10 = mix(corner(xi, yi, zi, 0, 1, 0, s), corner(xi, yi, zi, 1, 1, 0, s), u);
  const x01 = mix(corner(xi, yi, zi, 0, 0, 1, s), corner(xi, yi, zi, 1, 0, 1, s), u), x11 = mix(corner(xi, yi, zi, 0, 1, 1, s), corner(xi, yi, zi, 1, 1, 1, s), u);
  return mix(mix(x00, x10, v), mix(x01, x11, v), w);
}
