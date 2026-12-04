import { BASE_PROPS, ROOM_WAKE } from '../core/baseLayout';
import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import { ROSTER_START, poolOnly, type RosterSave } from '../people/roster';
import type { SceneSite } from './beat';
import { goneFrom } from './endingVariants';
import { exitSites } from './exitStand';
import type { BookId } from './ids';

// Where the Stay and Dev endings' scenes are filmed (beta stage 12, scenes/endingsStay and endingsDev), whoever reached
// them: the `// TODO` cell's door (`exit`, `beyond`), your room (`site`: where you wake, facing out of its open front),
// those of the ten not in the base (`gone`: cut and not back, or deleted), and who walks out (`crowd`). Game hands each
// of these endings this site (game/lastNights siteFor), with the trigger's own anchors over it. Pure.

/** The lift's hatch, the `cage` anchor its car is posed on (the shaft drawn under it). */
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;

/** The endings whose scenes this site is for. */
export const B_ENDINGS: readonly BookId[] = Object.freeze(['ship', 'all', 'coop', 'strike', 'clear', 'idle', 'axed', 'scare', 'dc', 'late'] as BookId[]);

/** Everyone the roster has back in the base: on it by name, or waiting as a reserve. */
export function presentNamed(r: Pick<RosterSave, 'slots' | 'reserves'>): NpcId[] {
  const on = poolOnly(r.slots.map((s) => (s.who === 'unnamed' ? null : s.who))); // Remy (beta 15e) is no actor of the pool
  return [...new Set([...on, ...poolOnly(r.reserves)])];
}

/** Who walks out: everyone back (Everyone), only the ten still here (Co-Developer: the exit is wide enough for ten). */
export function crowdFor(id: BookId, r: Pick<RosterSave, 'slots' | 'reserves'>): NpcId[] | undefined {
  if (id === 'all') return presentNamed(r);
  if (id === 'coop') return presentNamed(r).filter((p) => ROSTER_START.includes(p));
  return undefined;
}

/** Ending `id`'s site, for one of B_ENDINGS; `cue` is the trigger's own, whose anchors win. Other endings: `cue` as given. */
export function endingSite(id: BookId, world: Pick<World, 'exit'>, roster: RosterSave, cue: SceneSite = {}): SceneSite {
  if (!B_ENDINGS.includes(id)) return { ...cue };
  const crowd = crowdFor(id, roster);
  return {
    ...exitSites(world.exit),
    site: { x: ROOM_WAKE.x, z: ROOM_WAKE.z, yaw: ROOM_WAKE.yaw },
    cage: { x: HATCH.x, z: HATCH.z, yaw: 0 },
    gone: goneFrom(roster),
    ...(crowd ? { crowd } : {}),
    ...cue,
  };
}
