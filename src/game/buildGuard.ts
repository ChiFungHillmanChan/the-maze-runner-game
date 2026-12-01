import { loadPlayed } from '../core/keep';
import type { KV } from '../core/save';

// The detectors a Continue reads (beta stage 10, §12): Disconnected and A Week Late. The crash guard's pattern
// (render/gfx/crashGuard): while a night's build runs its 10 s (core/hours buildUnderWay), the run marks
// `shiftwall.building.v1` with its slot and seed, and clears it once the build is over (or the run ends). A mark still
// there at the next load means the game or the tab was closed mid-build: a Continue of that slot and seed opens on the
// broken maze (game/loadWindow 'dc'). The last time played (core/keep PLAYED_KEY, written at every start and pagehide)
// read before this start writes its own: a Continue seven or more days later is A Week Late ('late'). Nothing here
// throws: blocked storage reads as no mark and refused writes are ignored. The mark is per page, not a save: Export
// and Import leave it.

export const BUILDING_KEY = 'shiftwall.building.v1';
/** Days between two plays that make A Week Late (§12.8). */
export const LATE_DAYS = 7;
const DAY_MS = 86_400_000;

/** What a Continue opens on, when it is not the run as saved: the broken maze, or a week late. */
export type Broken = 'dc' | 'late';

/** The run on `slot` and `seed` has a build under way: marked, so a close now is seen at the next load. */
export function markBuilding(kv: KV | null, slot: number, seed: number): void {
  if (!kv) return;
  try {
    kv.setItem(BUILDING_KEY, JSON.stringify({ slot, seed }));
  } catch {
    // Storage refused the write: a close now goes unseen.
  }
}

/** The build is over (or the run): the mark goes. */
export function clearBuilding(kv: KV | null): void {
  if (!kv) return;
  try {
    kv.removeItem(BUILDING_KEY);
  } catch {
    // Storage refused the removal: the mark stays, and the next Continue of this run opens broken. Rare, and harmless.
  }
}

/** The mark left by a build that never ended: its slot and seed, or null (none, unreadable, or blocked storage). */
export function lastBuilding(kv: KV | null): { slot: number; seed: number } | null {
  if (!kv) return null;
  try {
    const raw: unknown = JSON.parse(kv.getItem(BUILDING_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const { slot, seed } = raw as Record<string, unknown>;
    return Number.isInteger(slot) && Number.isInteger(seed) ? { slot: slot as number, seed: seed as number } : null;
  } catch {
    return null;
  }
}

/**
 * What a start opens on (main.ts, before it writes this start's time played): only a Continue (`resumed`: a saved run,
 * not a reload or a New Game) can be broken. Seven days or more since the last play is A Week Late, which wins; else a
 * mark from this slot and seed's build is Disconnected. The mark is cleared at every start, whatever it opens on.
 */
export function brokenStart(kv: KV | null, slot: number, seed: number, resumed: boolean, now: number): Broken | null {
  const mark = lastBuilding(kv), last = loadPlayed(kv);
  clearBuilding(kv);
  if (!resumed) return null;
  if (last !== null && now - last >= LATE_DAYS * DAY_MS) return 'late';
  return mark !== null && mark.slot === slot && mark.seed === seed ? 'dc' : null;
}
