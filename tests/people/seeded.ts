import type { Phase } from '../../src/core/clock';
import type { Script, TalkNode } from '../../src/people/talk';

// Seeded faults for checkScript (scripts.test.ts's pin, and scripts/seeded-reference.mjs, which takes the pin's digests
// from the walk before the memo). Each kind puts faults where the walk goes, so the faults map where it first reaches
// each place, and a walk that checks less, or in another order, finds other faults.

/**
 * The kinds of seeded fault, each a mark in front of every opener's node and after every reply that has a condition,
 * leading on to where the opener or the reply led: `few` a mark of one reply ("shows 1 reply"), `many` a mark of five
 * ("shows 5 replies"), `end` a mark of two whose second goes round a loop with no way out ("cannot reach the end"). And
 * `none`: every opener and the silent line kept off the dawn, so no opener holds then ("no opener or silent line").
 */
export type SeedKind = 'few' | 'many' | 'end' | 'none';
export const SEED_KINDS: readonly SeedKind[] = ['few', 'many', 'end', 'none'];

const NOT_DAWN: readonly Phase[] = ['day', 'dusk', 'night'];

/** `s` with faults of one kind seeded through it. */
export function seeded(s: Script, kind: SeedKind = 'few'): Script {
  if (kind === 'none') {
    const off = <T extends { when: Script['openers'][number]['when'] }>(o: T): T =>
      ({ ...o, when: { ...o.when, phase: (o.when.phase ?? NOT_DAWN).filter((p) => p !== 'dawn') } });
    return { ...s, openers: s.openers.map(off), ...(s.silent ? { silent: off(s.silent) } : {}) };
  }
  const nodes: Record<string, TalkNode> = {};
  const mark = (id: string, next: string): string => {
    if (kind === 'few') nodes[id] = { lines: ['Seed.'], replies: [{ text: 'On.', next }] };
    if (kind === 'many') nodes[id] = { lines: ['Seed.'], replies: Array.from({ length: 5 }, (_, i) => ({ text: `On ${i}.`, next })) };
    if (kind === 'end') {
      nodes[id] = { lines: ['Seed.'], replies: [{ text: 'On.', next }, { text: 'Round.', next: `${id}.loop` }] };
      nodes[`${id}.loop`] = { lines: ['Round.'], replies: [{ text: 'Round.', next: `${id}.loop` }, { text: 'Again.', next: `${id}.loop` }] };
    }
    return id;
  };
  const openers = s.openers.map((o, i) => ({ ...o, node: mark(`seed.o${i}`, o.node) }));
  for (const [id, n] of Object.entries(s.nodes)) {
    nodes[id] = { lines: n.lines, replies: n.replies.map((r, i) => (r.when ? { ...r, next: mark(`seed.${id}.${i}`, r.next) } : r)) };
  }
  return { ...s, openers, nodes };
}

/** What each kind's faults say, and nothing else (a script without a fault of its own). */
export const SEED_FAULT: Record<SeedKind, RegExp> = {
  few: /^node "seed\.[^"]+" shows 1 reply at /,
  many: /^node "seed\.[^"]+" shows 5 replies at /,
  end: /^node "seed\.[^"]+\.loop" cannot reach the end at /,
  none: /^no opener or silent line holds at .*\bdawn\b/,
};

/** A list of faults, in order, as a short digest (32-bit FNV-1a). */
export function digest(faults: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of faults.join('\n')) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** One script's seeded faults, each kind as [how many, digest]. */
export type SeededRow = Record<SeedKind, [number, string]>;
export function seededRow(check: (s: Script) => string[], s: Script): SeededRow {
  return Object.fromEntries(SEED_KINDS.map((k) => {
    const faults = check(seeded(s, k));
    return [k, [faults.length, digest(faults)]];
  })) as SeededRow;
}
