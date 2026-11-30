import { placeSpot } from '../../people/places';
import { hasFlag } from '../../people/state';
import type { Beat, StoryCue } from '../beat';
import { presentIds } from '../ending';
import { F } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { personTarget, targetSlot } from '../targets';

// The council (stage 6, Decision 14): once the door is found and the box is open, Rook calls everyone to the fire, and
// his talk after it picks the night. Tomorrow night only: 'Tomorrow night.' sets `story.final` for the next day, and
// 'Not yet.' leaves it for his next talk. The dawn save of that day is written after the council, so an exit ending's
// retry from that dawn needs no second council. The night itself is beats/exit's.

/** Said as the night is chosen. */
export const TOMORROW_TOAST = 'Tomorrow at dusk, everyone walks to the door with you.';

export function makeCouncilBeats(): Beat[] {
  /** For the guide: Rook's place for the council, written afresh in place (story/targets). */
  const rookAt = targetSlot('council');
  /** The council has been cued this session. A reload before the choice plays it once more. */
  let cued = false;

  const council: Beat = {
    id: 'council',
    step(c, inputs, out: StoryCue[]) {
      const flags = c.people.story.flags;
      if (inputs.some((i) => i.kind === 'sceneDone' && i.id === 'council')) out.push({ kind: 'talk', npc: 'rook' });
      if (c.story.final) return;
      // A stale flag (set on an earlier day) never puts the night in the past: it counts from today.
      if (hasFlag(c.people, F.tomorrow)) {
        const on = Math.max(flags[F.tomorrow]!, c.tp.day);
        c.story.final = { day: on + 1, live: false, column: [], taken: [] };
        completeMission(c.people, 'council', c.tp.day, undefined, c.book ?? {});
        out.push({ kind: 'toast', text: TOMORROW_TOAST });
        return;
      }
      if (hasFlag(c.people, F.council) && !cued && c.talking === null) {
        cued = true;
        out.push({ kind: 'scene', id: 'council', site: { campfire: placeSpot('campfire', 0), crowd: presentIds(c) } });
      }
    },
    /** For the guide: Rook, to tell and then to answer, until the night is chosen. */
    hud(c) {
      const open = !c.story.final && missionStatus('council', c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';
      const rook = open ? personTarget(c, 'rook', rookAt) : null;
      return rook ? { target: rook } : {};
    },
  };

  return [council];
}
