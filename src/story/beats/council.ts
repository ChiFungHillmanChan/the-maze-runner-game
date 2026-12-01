import { BASE_PROPS } from '../../core/baseLayout';
import { CAST, type NpcId } from '../../people/cast';
import { isAlive } from '../../people/lives';
import { placeSpot } from '../../people/places';
import { hasFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue, StoryTarget } from '../beat';
import { presentIds } from '../ending';
import { F } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { personTarget, targetSlot } from '../targets';

// The council (stage 6, Decision 14): once the door is found and the box is open, Rook calls everyone to the fire, and
// his talk after it picks the night. Tomorrow night only: 'Tomorrow night.' sets `story.final` for the next day, and
// 'Not yet.' leaves it for his next talk. The dawn save of that day is written after the council, so an exit ending's
// retry from that dawn needs no second council. The night itself is beats/exit's.
//
// It is held at the evening fire, as its card says: at dusk or by night, with the four wayfinders home. They hold the
// box and say the rule of twenty, and by day they are out past their gates, where a scene would drop their lines (scene
// lineAt). Rook's talk calls it only then (people/lines/rook), and before it the guide's place is the fire, with the word
// to come at dusk.

/** Said as the night is chosen. */
export const TOMORROW_TOAST = 'Tomorrow at dusk, everyone walks to the door with you.';
/** What the guide's card says before the evening fire, in place of the mission's objective. */
export const FIRE_STEP = 'Come to the fire at dusk. Rook calls the council there, once the wayfinders are home.';

/** The four who go out through a gate by day: the wayfinders, who hold the box. */
const WAYFINDERS: readonly NpcId[] = CAST.filter((d) => d.gate !== undefined).map((d) => d.id);
const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;

/** The evening fire's hours: dusk, and the night after it. */
const evening = (c: StoryCtx): boolean => c.tp.phase === 'dusk' || c.tp.phase === 'night';

/** Whether the council can sit: at the evening fire, with every wayfinder who lives in the base. */
function fireMeets(c: StoryCtx): boolean {
  if (!evening(c)) return false;
  const here = presentIds(c);
  return WAYFINDERS.every((id) => here.includes(id) || !isAlive(c.people, id));
}

export function makeCouncilBeats(): Beat[] {
  /** For the guide: Rook's place for the council, written afresh in place (story/targets). */
  const rookAt = targetSlot('council');
  /** For the guide before the evening fire: the fire itself, and the word to come to it at dusk. */
  const fireAt: StoryTarget = { x: FIRE.x, z: FIRE.z, label: 'evening fire', mission: 'council', step: FIRE_STEP };
  /** The council has been cued this session. A reload before the choice plays it once more, at the next evening fire. */
  let cued = false;

  const council: Beat = {
    id: 'council',
    talksOnEnd: (id) => id === 'council', // Rook's talk, on the step after the council ends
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
      // With the player in the base: a scene at the fire never takes them home from the maze.
      if (hasFlag(c.people, F.council) && !cued && c.talking === null && c.player.inBase && fireMeets(c)) {
        cued = true;
        out.push({ kind: 'scene', id: 'council', site: { campfire: placeSpot('campfire', 0), crowd: presentIds(c) } });
      }
    },
    /**
     * For the guide: Rook, to tell and then to answer, until the night is chosen. With the council not yet called he
     * can be told only at the evening fire: at any other hour, or with him gone to bed, the place is the fire, and the
     * card says to come at dusk.
     */
    hud(c) {
      const open = !c.story.final && missionStatus('council', c.people.story.flags, c.tp.day, c.book ?? {}) === 'open';
      if (!open) return {};
      const called = hasFlag(c.people, F.council);
      const rook = called || evening(c) ? personTarget(c, 'rook', rookAt) : null;
      if (rook) return { target: rook };
      return called ? {} : { target: fireAt };
    },
  };

  return [council];
}
