import { hasFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import { NAME_REACH, learnedFlag, nameSpots, sourceOwner, type NameSpot } from '../huskNames';
import { KEEPSAKE_PRIORITY } from '../memories';
import { MEMENTO_SOURCES } from '../mementos';
import { NAME_LOOK, NAME_LOOK_VERB } from '../script/s10';

// The six places this stage puts a Husk's name (beta spec §8.5; story/huskNames nameSpots): Ivo's map tube, the
// mementos by three landmarks, the v0.1 sheet at the old camp and the carving on the base fence. Each stands all run;
// the three mementos are beats/mementos' since beta 15d (taking one teaches its name), so this beat keeps the other three.
// looked at closer while its name is not learned this run, it cues `learn` (the run's flag, the names book and the
// toast are HuskSystem's). A pure step over the story's flags.

const unread = (c: StoryCtx, s: NameSpot): boolean => !hasFlag(c.people, learnedFlag(sourceOwner(s.source)));
/** The places this beat looks after: the three by landmarks are the mementos' (beta 15d, beats/mementos: taken, not looked at). */
const own = (world: StoryCtx['world']): readonly NameSpot[] => nameSpots(world).filter((s) => !MEMENTO_SOURCES.has(s.source));

function uses(c: StoryCtx): readonly StoryUse[] {
  return own(c.world)
    .filter((s) => unread(c, s))
    .map((s) => ({ use: 'nameRead', x: s.x, z: s.z, reach: NAME_REACH, priority: KEEPSAKE_PRIORITY, prompt: NAME_LOOK, verb: NAME_LOOK_VERB }));
}

/** The nearest place in reach whose name is not learned this run. */
function nearest(c: StoryCtx): NameSpot | null {
  let best: NameSpot | null = null, bestD = NAME_REACH;
  for (const s of own(c.world)) {
    const d = Math.hypot(s.x - c.player.x, s.z - c.player.z);
    if (d <= bestD && unread(c, s)) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
  for (const input of inputs) {
    if (input.kind !== 'use' || input.use !== 'nameRead') continue;
    const s = nearest(c);
    if (s) out.push({ kind: 'learn', source: s.source });
  }
}

function props(c: StoryCtx): readonly PropView[] {
  const out: PropView[] = [];
  for (const s of own(c.world)) if (s.prop) out.push({ id: s.prop.id, key: `name.${s.source}`, state: s.prop.state, x: s.x, z: s.z, yaw: 0 });
  return out;
}

/** The places a Husk's name is learned, this stage's six. */
export function huskNamesBeat(): Beat {
  return { id: 'huskNames', step, uses, props };
}
