import type { TimePoint } from '../core/clock';
import { anchorOf, worldToCell, type Dir } from '../core/grid';
import { BEDROLL_ANCHOR } from '../core/placements';
import { exitUnlocked, isOvertime, type RunState } from '../core/rules';
import { coreDoorSide } from '../core/sealed';
import { gatePoseAt } from '../core/timeline';
import type { World } from '../core/world';
import type { PlayerState } from './player';

export type Interaction =
  | { kind: 'page'; page: number }
  | { kind: 'hide'; spot: number }
  | { kind: 'exit' }
  | { kind: 'bedroll' }
  | { kind: 'coreDoor' };

/** A target counts within this many metres of its anchor... */
export const REACH = 1.6;
/** ...and within this angle either side of where the player faces. */
export const VIEW_HALF_ANGLE = Math.PI / 3;

const COS_VIEW = Math.cos(VIEW_HALF_ANGLE);

/** Sleep is allowed at night, or at dusk once the gates are fully shut; never in overtime, where a night must be lived. */
export function canSleep(tp: TimePoint): boolean {
  if (isOvertime(tp.day)) return false;
  return tp.phase === 'night' || (tp.phase === 'dusk' && gatePoseAt(tp) >= 1);
}

/**
 * The target the player would use with E: the nearest anchor within REACH and inside the view cone. A wall-mounted
 * target answers only from inside its own cell, so nothing is ever used through the wall behind it. (From any other
 * cell its anchor is out of reach anyway, or behind that wall.)
 */
export function findInteraction(p: PlayerState, world: World, run: RunState, tp: TimePoint): Interaction | null {
  const here = worldToCell(p.x, p.z);
  const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  let best: Interaction | null = null;
  let bestDist = Infinity;

  /** True, and the new best distance, when the anchor at (x, z) is in reach, in view and nearer than the best. */
  const better = (x: number, z: number): boolean => {
    const dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > REACH || d >= bestDist) return false;
    // Standing on the anchor counts as facing it.
    if (d > 1e-6 && (dx * fx + dz * fz) / d < COS_VIEW) return false;
    bestDist = d;
    return true;
  };
  const onWall = (cell: number, side: Dir): boolean => {
    if (cell !== here) return false;
    const a = anchorOf(cell, side);
    return better(a.x, a.z);
  };

  for (const pp of world.pages) if (!run.pages[pp.page - 1] && onWall(pp.cell, pp.side)) best = { kind: 'page', page: pp.page };
  for (const h of world.hideSpots) if (onWall(h.cell, h.side)) best = { kind: 'hide', spot: h.id };
  if (onWall(world.exit.cell, world.exit.side)) best = { kind: 'exit' };
  // Phase 1 placeholder: holding all six pages opens the core door. Phase 4 replaces this with the Husk core.
  const sealed = world.base.sealed;
  if (exitUnlocked(run.pages) && !run.coreDoorOpen && onWall(sealed.outside, coreDoorSide(sealed))) best = { kind: 'coreDoor' };
  if (canSleep(tp) && better(BEDROLL_ANCHOR.x, BEDROLL_ANCHOR.z)) best = { kind: 'bedroll' };
  return best;
}
