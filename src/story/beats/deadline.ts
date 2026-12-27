import { CONFIG } from '../../config';
import { RUN_DAYS } from '../../core/hours';
import { atSealedDoor } from '../../core/sealed';
import { isYard } from '../../core/sectors';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { lastMode } from '../lastNights';

// The demo's deadline (beta spec §2, §12 Release; beta stage 01): night 7 is the last. The beat holds it (the clock stands
// at CONFIG.FINAL.holdAt, so no dawn comes) and, at the hold, reaches Release (`ship`): "the default when a week ends with
// no other ending". Whoever is out in the maze on Release's night as it falls is on the way to the sealed door, a walk of
// minutes: for them it waits, until they come home (since 2026-12-26). Later stages' night-7 endings step ahead of it and win (one ending a run: Game's mayBegin refuses
// this one then). It cues once a run.

/** Whether `c` is in the deadline's night: night 7 (or later, after a debug jump). */
export const deadlineNight = (c: Pick<StoryCtx, 'tp'>): boolean => c.tp.day >= RUN_DAYS && c.tp.phase === 'night';

/** Seconds into the night Release comes for a player out in the maze: this long after the sealed door, or at the last. */
export const DOOR_WAIT = 10;
export const OUT_WAIT = 420;

export function deadlineBeat(): Beat {
  let cued = false;
  /** Seconds since 21:00, counted past the hold; null: not that night yet. */
  let since: number | null = null;
  let afield = false;
  let door: number | null = null;
  return {
    id: 'deadline',
    rules(c) {
      if (!deadlineNight(c)) return {};
      // Only the week's last bedroll skips Release. Older campaigns can continue well past day seven.
      return c.tp.day === RUN_DAYS ? { holdNight: true, sleep: false } : { holdNight: true };
    },
    step(c: StoryCtx, _inputs, out: StoryCue[]) {
      if (cued) return;
      if (!deadlineNight(c)) {
        since = door = null;
        return;
      }
      if (since === null) {
        since = c.tp.t;
        afield = c.tp.day === RUN_DAYS && c.player.cell >= 0 && !isYard(c.player.cell) && lastMode(c.people.story.flags) === 'release';
      } else since = Math.max(c.tp.t, since + c.dt);
      if (afield && door === null && atSealedDoor(c.world.base.sealed, c.player)) door = since;
      const walking = afield && !isYard(c.player.cell); // home again, there is nothing to wait for
      if (since < (walking ? Math.min(OUT_WAIT, (door ?? OUT_WAIT) + DOOR_WAIT) : CONFIG.FINAL.holdAt - 1e-6)) return;
      cued = true;
      out.push({ kind: 'ending', id: 'ship' });
    },
  };
}
