import { CAST, type NpcId } from '../../people/cast';
import { hasFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { F, mission } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { OPENING_SCENES } from '../scenes/opening';
import { personTarget, targetSlot } from '../targets';
import { newTour, stepTour, tourRoute, type TourState } from '../tour';

// Beats 1 and 2 (the trailer, then the arrival and Rook's tour): the scene system's proof. Trailer, arrival, then
// Rook's talk; the rules mark the arrival done; the tour is his walk round the base once he has offered it.

/** Everyone who is in the base on day 1 and not already in the arrival's cast (Rook and the two with a word): the watchers across the base. The cage's later arrivals are not there yet. */
const ARRIVAL_CAST: readonly NpcId[] = OPENING_SCENES.arrival!.cast.map((m) => m.who);
const WATCHERS: readonly NpcId[] = CAST.filter((d) => d.arrivesOn === undefined && !ARRIVAL_CAST.includes(d.id)).map((d) => d.id);

/**
 * The opening: the trailer on a new game's first day, then the arrival, then Rook's talk. Only day 1 plays it, and a save
 * that has seen it (or one past it) carries the mark. `asked` is this run's memory that a scene was already cued, so a
 * frame that finds the trailer still unseen does not cue it again; a reload starts it fresh, which is right, as no save
 * is taken until the opening is over.
 */
function openingBeat(): Beat {
  const asked = { trailer: false };
  /** Rook's place, for the guide: the beat's own, written afresh at each step (story/targets). */
  const rookAt = targetSlot('arrival');
  return {
    id: 'opening',
    step(c, inputs, out: StoryCue[]) {
      const day = c.tp.day;
      for (const input of inputs) {
        if (input.kind !== 'sceneDone') continue;
        // Skipped or watched, the same state: beats act on the end of a scene and never on how it ended.
        if (input.id === 'trailer') {
          completeMission(c.people, 'trailer', day);
          out.push({ kind: 'scene', id: 'arrival', site: { crowd: WATCHERS } });
        } else if (input.id === 'arrival') {
          out.push({ kind: 'talk', npc: 'rook' });
        }
      }
      if (day === 1 && !asked.trailer && !hasFlag(c.people, mission('trailer'))) {
        asked.trailer = true;
        out.push({ kind: 'scene', id: 'trailer' });
      }
      if (hasFlag(c.people, F.rules)) completeMission(c.people, 'arrival', day);
    },
    /** Rook, to hear the rules from, for the guide while the arrival is open. */
    hud(c) {
      const rook = missionStatus('arrival', c.people.story.flags, c.tp.day) === 'open' ? personTarget(c, 'rook', rookAt) : null;
      return rook ? { target: rook } : {};
    },
  };
}

/**
 * Rook's tour. It runs in the daytime of the day his talk set `rook.tour` (a flag from an earlier day is a finished tour,
 * so a reload on the next day never restarts it). He guides leg by leg: a stop's line plays once you are both there; the
 * last stop, walking off, or the end of the day ends it. Dusk ends it for good: the day phase never comes back on the same
 * day, so a dusk save's Continue finds the tour over and Rook is let go for the night.
 */
function tourBeat(): Beat {
  let tour: { day: number; state: TourState } | null = null;
  const live = (c: StoryCtx): TourState | null => {
    if (c.people.story.flags[F.tour] !== c.tp.day) return null;
    if (tour?.day !== c.tp.day) tour = { day: c.tp.day, state: newTour() };
    if (c.tp.phase !== 'day') tour.state.over = true;
    return tour.state.over ? null : tour.state;
  };
  return {
    id: 'tour',
    step(c, _inputs, out: StoryCue[]) {
      const state = live(c);
      if (!state) return;
      const rook = c.poses.find((p) => p.id === 'rook' && p.onStage) ?? null;
      const line = stepTour(state, c.player, rook, c.dt);
      if (line !== null) out.push({ kind: 'say', who: 'rook', text: line });
    },
    stage(c) {
      const state = live(c);
      return state ? [{ id: 'rook', role: { kind: 'guide', route: tourRoute(state.stop) } }] : [];
    },
  };
}

export function makeOpeningBeats(): Beat[] {
  return [openingBeat(), tourBeat()];
}
