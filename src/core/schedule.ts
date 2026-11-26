import { CONFIG } from '../config';
import type { TimePoint } from './clock';
import { cellXY, edgeCells } from './grid';
import { planThrough, type Layout } from './layout';
import { vaultOpensOn } from './rules';
import { SECTORS, nearestLandmark } from './sectors';
import { lockChanges, locksOfNight } from './timeline';

// What the nights ahead hold, for the Chart House board and the journal. Every night is planned from the seed alone
// (planThrough), so the schedule is known as far ahead as anyone is let to read it, and is the same every time.

const WAVES = CONFIG.WAVE_TIMES.length;

/** What one night does: the zones that move, the passages it locks, the ones it lets go, the vaults it opens. */
export interface NightView {
  night: number;
  /** The zones (SECTORS indexes) any of its three waves shifts, ascending. */
  zones: number[];
  /** Its locked passages, as edges, ascending. */
  locks: number[];
  /** The last night's locks that this night does not lock again, ascending. */
  unlocks: number[];
  /** The indexes of the vaults that open that night. */
  vaults: number[];
}

/** Night `night` (1 or more) as the schedule has it. */
export function nightView(world: Layout, night: number): NightView {
  planThrough(world, night);
  const zones = new Set<number>();
  for (let k = (night - 1) * WAVES + 1; k <= night * WAVES; k++) for (const z of world.shiftedSectors[k]) zones.add(z);
  return {
    night,
    zones: [...zones].sort((a, b) => a - b),
    locks: [...locksOfNight(world, night)],
    unlocks: lockChanges(world, night).sinking,
    vaults: world.vaults.flatMap((v, i) => (vaultOpensOn(v, night) ? [i] : [])),
  };
}

/** The night the board looks to: tonight's by day and at dusk, and the next one from nightfall on. */
export function nextNight(tp: TimePoint): number {
  return tp.phase === 'day' || tp.phase === 'dusk' ? tp.day : tp.day + 1;
}

/** Squared distance between two cells' coordinates. */
function cellGap(a: number, b: number): number {
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
  return (ax - bx) ** 2 + (ay - by) ** 2;
}

/**
 * A lock's name for the board: `the B–C passage by the dead tree`, the zones' letters ascending and then the landmark
 * nearest the passage, the nearer of the two sides' own-zone landmarks (the first side's on a tie).
 */
export function lockLabel(world: Layout, edge: number): string {
  const passage = world.passages.find((p) => p.edge === edge);
  if (!passage) throw new Error(`edge ${edge} is not a border passage`);
  const [a, b] = edgeCells(edge);
  const beside = nearestLandmark(world, a), across = nearestLandmark(world, b);
  const landmark = cellGap(b, across.cell) < cellGap(a, beside.cell) ? across : beside;
  return `the ${SECTORS[passage.zones[0]].letter}–${SECTORS[passage.zones[1]].letter} passage by the ${landmark.name}`;
}

/** Each vault's next `count` open nights from night `from` on, with the zone it stands in. */
export function vaultNights(world: Layout, from: number, count: number): { vault: number; zone: number; nights: number[] }[] {
  return world.vaults.map((v, vault) => {
    const nights: number[] = [];
    for (let n = Math.max(1, from); nights.length < count; n++) if (vaultOpensOn(v, n)) nights.push(n);
    return { vault, zone: v.sector, nights };
  });
}
