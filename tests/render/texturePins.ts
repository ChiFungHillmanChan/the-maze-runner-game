// Every painted texture's bytes, pinned: the FNV-1a hash of each as makeTextures() painted it in Node before the painters
// moved out of textures.ts. Wherever they are painted now (at once, in slices, in a worker, or read back from the
// browser's cache), the bytes must hash the same.

/** FNV-1a, 32-bit, over the bytes. */
export function fnv(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export const PINNED = {
  stone: 0x95881338,
  floor: 0x2528ee52,
  grass: 0xd893ae01, // repainted as look C's far grass (PAINT_VERSION 3)
  groove: 0x1718e2e3,
  burrow: 0x4ab317be,
  vine: 0x649b8e84,
  paper: 0x3a9c4bad,
} as const;
