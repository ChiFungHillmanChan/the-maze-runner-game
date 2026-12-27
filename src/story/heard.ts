// What the player has heard in this game (docs/superpowers/specs/2026-12-26-continuing-story-design.md, Design 1): the
// dev's lines and the camp's, by their words. A line is said once a game: every chooser of lines asks this first, and
// says nothing rather than say it again. Only New Game empties it: a catch, a rollback, Back to Day 1, a Reinstall and a
// Continue keep it. It is kept beside the save, not in it (core/save loadHeard), because a save is the morning's and a
// line is heard the moment its caption begins. Pure.

/** The memory as it is stored: how many times day 1 has begun in this game, and the key of each line heard. */
export interface HeardSave {
  v: 1;
  starts: number;
  keys: string[];
}

/** The memory as a chooser reads it. */
export interface HeardView {
  /** Whether these words were heard in this game: an English template, with or without its marks. */
  has(template: string): boolean;
}

/** A memory with nothing in it. */
export const NOTHING_HEARD: HeardView = Object.freeze({ has: () => false });

/** The most lines a stored memory may name: the game has under 3,000. */
const MAX_KEYS = 6000;
const MAX_STARTS = 9999;

/** A 53-bit hash of `s` (cyrb53) in base 36: short enough to keep a whole game's lines in a few kB. */
function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const KEYS = new Map<string, string>();

/**
 * A line's key: its words. The typing marks ({p}, {p2}, {next}, {del:N}) and the spacing are left out, so one line written
 * for two slots is one line; a fill ({person}, {n}) stays as its mark, so a line counts once whatever it names.
 */
export function lineKey(template: string): string {
  let k = KEYS.get(template);
  if (k === undefined) {
    k = hash(template.replace(/\{(?:p2?|next|del:\d+)\}/g, ' ').replace(/\s+/g, ' ').trim());
    KEYS.set(template, k);
  }
  return k;
}

/** A game's memory in play. `stored` hears every change, to write it down at once. */
export class Heard implements HeardView {
  /** How many times day 1 has begun in this game: 1 from New Game, one more at each Back to Day 1 and Reinstall. */
  starts: number;
  private readonly keys: Set<string>;

  constructor(save: HeardSave | null = null, private readonly stored: (save: HeardSave) => void = () => {}) {
    this.starts = save?.starts ?? 1;
    this.keys = new Set(save?.keys ?? []);
  }

  has(template: string): boolean {
    return this.keys.has(lineKey(template));
  }

  /** These lines have been heard now. Written down once, and only when one of them is new. */
  add(...templates: readonly string[]): void {
    const before = this.keys.size;
    for (const t of templates) this.keys.add(lineKey(t));
    if (this.keys.size > before) this.stored(this.toJSON());
  }

  /** Day 1 begins again in the same game (Back to Day 1, a Reinstall). */
  again(): void {
    this.starts = Math.min(MAX_STARTS, this.starts + 1);
    this.stored(this.toJSON());
  }

  toJSON(): HeardSave {
    return { v: 1, starts: this.starts, keys: [...this.keys] };
  }
}

/** A stored or exported memory, or null when it is not one. */
export function readHeard(raw: unknown): HeardSave | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { v, starts, keys } = raw as Partial<Record<keyof HeardSave, unknown>>;
  if (v !== 1 || !Number.isInteger(starts) || (starts as number) < 1 || (starts as number) > MAX_STARTS) return null;
  if (!Array.isArray(keys) || keys.length > MAX_KEYS || !keys.every((k) => typeof k === 'string' && /^[0-9a-z]{1,12}$/.test(k))) return null;
  return { v: 1, starts: starts as number, keys: [...new Set(keys as string[])] };
}
