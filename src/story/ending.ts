import { CONFIG } from '../config';
import { CAST, type NpcId } from '../people/cast';
import { arrived, isAlive, lost } from '../people/lives';
import { trustLevel, type PeopleSave } from '../people/state';
import type { Ending, StoryCtx } from './beat';
import type { StorySave } from './state';

// The final run's people (C24, C25): who follows the player out, and where each of the cast ends up when the door opens.

/** Who is in the base (P4-X20): everyone in `poses` but those out past the gate (`away`). Sleepers are present: they wake and join. */
export function presentIds(c: Pick<StoryCtx, 'poses'>): NpcId[] {
  return c.poses.filter((p) => p.activity !== 'away').map((p) => p.id);
}

/**
 * C24's column: everyone present (`presentIds`: in the base, asleep or not), alive and trusting the player at CONFIG.FINAL.trustLevel or more, the
 * most trusting first. People with the same trust keep the cast's order.
 */
export function columnFor(c: StoryCtx): NpcId[] {
  const here = new Set<NpcId>(presentIds(c));
  return CAST.filter((d) => here.has(d.id) && isAlive(c.people, d.id) && trustLevel(c.people.trust[d.id]) >= CONFIG.FINAL.trustLevel)
    .map((d) => d.id)
    .sort((a, b) => c.people.trust[b] - c.people.trust[a]);
}

/**
 * The roll call (C25). `out` are the column who are alive; `lost` are all the dead, in the cast's order (Phase 3's
 * `lost`); `stayed` is everyone else who has come to the base by the final's day (people/lives arrived). Each of the
 * cast is in one list.
 */
export function endingFor(people: PeopleSave, story: StorySave): Ending {
  const final = story.final;
  const out = (final?.column ?? []).filter((id) => isAlive(people, id));
  const dead = lost(people);
  const gone = new Set<NpcId>([...out, ...dead]);
  const day = final?.day ?? Infinity;
  const stayed = CAST.filter((d) => !gone.has(d.id) && arrived(people, d.id, day)).map((d) => d.id);
  return { out, stayed, lost: dead };
}
