import { CAST, type NpcId } from '../../people/cast';
import { hasFlag, setFlag, type PeopleState } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { F, mission } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { OPENING_SCENES } from '../scenes/opening';
import { personTarget, targetSlot } from '../targets';
import { TOUR_STOPS, newTour, stepTour, tourRoute, type TourState } from '../tour';

// Beats 1 and 2 (Found, then Rook's talk and his tour): the scene system's proof. Found, then Rook's talk; the dusk
// count he tells of marks the arrival done; the tour is his walk round the base once he has offered it.

/** Found's own cast: Cass and Mara who find you, and Kit and Rook in front of the watchers. */
const FOUND_CAST: readonly NpcId[] = OPENING_SCENES.found!.cast.map((m) => m.who);
/** Everyone who is in the base on day 1 and not in Found's cast: the watchers across the yard. The newcomers have not come yet. */
export const WATCHERS: readonly NpcId[] = CAST.filter((d) => d.arrivesOn === undefined && !FOUND_CAST.includes(d.id)).map((d) => d.id);

/**
 * A run opens on Found on day 1 of a save that has not seen it: a New Game, or a Continue of its start save. (The mark
 * is still the old trailer mission's flag, so saves from before the rename keep it.)
 */
export function foundDue(people: PeopleState, day: number): boolean {
  return day === 1 && !hasFlag(people, mission('trailer'));
}

/**
 * The opening: Found on a new game's first day, then Rook's talk. Only day 1 plays it, and a save that has seen it (or
 * one past it) carries the mark. `asked` is this run's memory that the scene was already cued, so a frame that finds it
 * still unseen does not cue it again; a reload starts it fresh, which is right, as no save is taken until Found is
 * over (the start save is written again then, and at the arrival: game/story).
 */
function openingBeat(): Beat {
  const asked = { found: false };
  /** Rook's place, for the guide: the beat's own, written afresh at each step (story/targets). */
  const rookAt = targetSlot('arrival');
  return {
    id: 'opening',
    opensOnScene: foundDue,
    talksOnEnd: (id) => id === 'found', // Rook's talk, on the step after Found ends
    step(c, inputs, out: StoryCue[]) {
      const day = c.tp.day;
      for (const input of inputs) {
        // Skipped or watched, the same state: beats act on the end of a scene and never on how it ended.
        if (input.kind === 'sceneDone' && input.id === 'found') {
          out.push({ kind: 'talk', npc: 'rook' });
          completeMission(c.people, 'trailer', day);
        }
      }
      if (!asked.found && foundDue(c.people, day)) {
        asked.found = true;
        out.push({ kind: 'scene', id: 'found', site: { crowd: WATCHERS } });
      }
      if (hasFlag(c.people, F.rules)) completeMission(c.people, 'arrival', day);
    },
    /** Rook, to hear about the dusk count from, for the guide while the arrival is open. */
    hud(c) {
      const rook = missionStatus('arrival', c.people.story.flags, c.tp.day) === 'open' ? personTarget(c, 'rook', rookAt) : null;
      return rook ? { target: rook } : {};
    },
  };
}

/** Flag: the tour reached its last stop. */
export const TOUR_DONE = 'tour.done';
/** Flag: the day Rook last offered an unfinished tour again. */
export const TOUR_ASKED = 'tour.asked';
/** What Rook says as he offers an unfinished tour again, on a later day. */
export const TOUR_AGAIN_LINE = "There's light left. Walk with me, and I'll show you the rest of the place.";
/** Metres from Rook within which he offers an unfinished tour again. */
export const TOUR_AGAIN_REACH = 4;

/**
 * Rook's tour. It runs in the daytime of the day `rook.tour` was set (by his talk, or by his offer again). He guides leg
 * by leg: a stop's line plays once you are both there; the last stop, walking off, or the end of the day ends it. Dusk
 * ends it for that day: the day phase never comes back on the same day, so a dusk save's Continue finds the tour over
 * and Rook is let go for the night. A tour that never reached its last stop is not lost: on a later day, by day, before
 * the runner test is passed, Rook offers it again (once a day) when you come up to him, and it starts afresh.
 */
function tourBeat(): Beat {
  let tour: { day: number; state: TourState } | null = null;
  const live = (c: StoryCtx): TourState | null => {
    if (c.people.story.flags[F.tour] !== c.tp.day) return null;
    if (tour?.day !== c.tp.day) tour = { day: c.tp.day, state: newTour() };
    if (c.tp.phase !== 'day') tour.state.over = true;
    return tour.state.over ? null : tour.state;
  };
  /** On a later day, an unfinished tour offered again as you come up to Rook: it starts now, from the first stop. */
  const offerAgain = (c: StoryCtx, rook: { x: number; z: number } | null, out: StoryCue[]): void => {
    const flags = c.people.story.flags, day = c.tp.day, begun = flags[F.tour];
    if (begun === undefined || begun >= day || hasFlag(c.people, TOUR_DONE) || flags[TOUR_ASKED] === day) return;
    if (c.tp.phase !== 'day' || c.talking !== null || c.runner.passedOn !== null || rook === null) return;
    if (Math.hypot(rook.x - c.player.x, rook.z - c.player.z) > TOUR_AGAIN_REACH) return;
    setFlag(c.people, TOUR_ASKED, day);
    setFlag(c.people, F.tour, day);
    out.push({ kind: 'say', who: 'rook', text: TOUR_AGAIN_LINE });
  };
  return {
    id: 'tour',
    step(c, _inputs, out: StoryCue[]) {
      const rook = c.poses.find((p) => p.id === 'rook' && p.onStage) ?? null;
      const state = live(c);
      if (!state) {
        offerAgain(c, rook, out);
        return;
      }
      const line = stepTour(state, c.player, rook, c.dt);
      if (line !== null) out.push({ kind: 'say', who: 'rook', text: line });
      if (state.over && state.stop >= TOUR_STOPS.length) setFlag(c.people, TOUR_DONE, c.tp.day);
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
