export interface Rng {
  next(): number;
  int(n: number): number;
  pick<T>(a: readonly T[]): T;
  shuffle<T>(a: T[]): T[];
}

export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit over the parts joined with "|". Returns an unsigned 32-bit integer. */
export function hashKey(...parts: (string | number)[]): number {
  const s = parts.join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The seed a typed seed stands for: null (pick a random one) for blank text; all ASCII digits read as a number
 * modulo 2^32, so "007" and "7" agree; anything else hashes. Spaces at either end never change the maze.
 */
export function seedFromText(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  if (/^[0-9]+$/.test(t)) return Number(BigInt(t) % 2n ** 32n);
  return hashKey('seed', t);
}

export function rngFor(seed: number, ...keys: (string | number)[]): Rng {
  const next = mulberry32(hashKey(seed, ...keys));
  const int = (n: number) => Math.floor(next() * n);
  return {
    next,
    int,
    pick<T>(a: readonly T[]): T {
      return a[int(a.length)];
    },
    shuffle<T>(a: T[]): T[] {
      for (let i = a.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
  };
}
