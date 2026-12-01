import type { TimePoint } from '../core/clock';
import { sideKey } from '../core/wallEdits';
import type { DevSave } from './devlog';
import { inThreeAm, patchedTonight } from './patches';
import { parseWallId } from './worldSave';

// The 03:00 rule (beta spec §7.1): everything the dev changed tonight has no collision from 03:00 to 05:00, until the
// dawn hotfix. Pure: read from tonight's patched set (story/patches recordBuild) and the time. The lift's four things
// (chain, button, lid, glass) read it through `failingNow` too (story/lift); the walls are read here.

/**
 * Whether `id` (a tonight id: `wall:e12`, `chain`, `door:b40N`...) fails now: patched tonight, and 03:00 to 05:00. The
 * one reader of the rule (beta 15a folded the lift's own into it); no dev memory (an old rig) fails nothing.
 */
export function failingNow(dev: Pick<DevSave, 'tonight'> | undefined, tp: TimePoint, id: string): boolean {
  return dev !== undefined && inThreeAm(tp) && patchedTonight(dev, tp.day).includes(id);
}

/** What the 03:00 rule opens now. */
export interface ThreeAmHoles {
  /** Edges of the grid with no collision: walls climbed (and walked) tonight, and doors removed tonight. */
  edges: number[];
  /** Outer-wall sides (core/wallEdits sideKey) with none: outer stretches climbed tonight, outer doors removed. */
  sides: number[];
  /** Shortcuts sealed tonight whose seal fails: open again. */
  seals: number[];
}

const NONE: ThreeAmHoles = Object.freeze({ edges: [], sides: [], seals: [] }) as ThreeAmHoles;

/**
 * The walls the 03:00 rule opens at `tp`, from tonight's set: `wall:<top>` (P1, P2: a stretch climbed) and `door:<wall>`
 * (P8: the door the dev removed comes back) open their edge or outer side; `shortcut:e<edge>` (P3) opens the seal. A
 * shift wall's or a stack's top (`s`, `k`) opens nothing: it is no fixed wall. Empty outside 03:00–05:00.
 */
export function threeAmHoles(dev: Pick<DevSave, 'tonight'>, tp: TimePoint): ThreeAmHoles {
  if (!inThreeAm(tp)) return NONE;
  const ids = patchedTonight(dev, tp.day);
  if (ids.length === 0) return NONE;
  const edges = new Set<number>(), sides = new Set<number>(), seals = new Set<number>();
  for (const id of ids) {
    const colon = id.indexOf(':');
    if (colon < 0) continue;
    const kind = id.slice(0, colon), wall = parseWallId(id.slice(colon + 1));
    if (!wall || (kind !== 'wall' && kind !== 'door' && kind !== 'shortcut')) continue;
    if ('edge' in wall) (kind === 'shortcut' ? seals : edges).add(wall.edge);
    else if (kind !== 'shortcut') sides.add(sideKey(wall.cell, wall.side));
  }
  return { edges: [...edges], sides: [...sides], seals: [...seals] };
}
