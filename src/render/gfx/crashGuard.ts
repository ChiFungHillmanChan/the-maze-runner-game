import type { KV } from '../../core/save';

// The crash-safe start flag: before a run builds its scene the game writes the choice it starts at ('test' for the
// load's graphics test); once the run is built and has had 10 s, it clears the mark. A mark still there on the next load means the last start crashed or hung. Pure, so it runs in
// Node: no three.js, no DOM. Nothing here throws: blocked storage reads as no crash and refused writes are ignored.

export const START_KEY = 'shiftwall.gfxstart.v1';

/** How long a start must run before the caller clears its mark; this module only exports it. */
export const START_OK_MS = 10_000;

/** Marks that a start at `label` has begun. A refused write is ignored. */
export function markStarting(kv: KV | null, label: string): void {
  if (!kv) return;
  try {
    kv.setItem(START_KEY, label);
  } catch {
    // Storage refused the write: the next load simply will not see a crash.
  }
}

/** Clears the mark once a start has run its 10 s. A refused removal is ignored. */
export function markStarted(kv: KV | null): void {
  if (!kv) return;
  try {
    kv.removeItem(START_KEY);
  } catch {
    // Storage refused the removal: the mark may stay, which at worst costs one step lower.
  }
}

/**
 * What the last start marked and never cleared, so it crashed or hung: 'test' for the load's graphics test, else the
 * choice a run started at (R22n). Null when nothing did, with no storage, or on a failed read.
 */
export function lastStartLabel(kv: KV | null): string | null {
  if (!kv) return null;
  try {
    return kv.getItem(START_KEY);
  } catch {
    return null;
  }
}

/** True when a start was marked and never cleared: the last run crashed or hung. False with no storage or a failed read. */
export function crashedLastStart(kv: KV | null): boolean {
  return lastStartLabel(kv) !== null;
}
