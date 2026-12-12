import { CONFIG } from '../../config';
import { RUN_DAYS } from '../../core/hours';
import type { Beat, StoryCtx, StoryCue } from '../beat';

// The demo's deadline (beta spec §2, §12 Release; beta stage 01): night 7 is the last. The beat holds it (the clock stands
// at CONFIG.FINAL.holdAt, so no dawn comes) and, at the hold, reaches Release (`ship`): "the default when a week ends with
// no other ending". Later stages' night-7 endings step ahead of it and win (one ending a run: Game's mayBegin refuses
// this one then). It cues once a run.

/** Whether `c` is in the deadline's night: night 7 (or later, after a debug jump). */
export const deadlineNight = (c: Pick<StoryCtx, 'tp'>): boolean => c.tp.day >= RUN_DAYS && c.tp.phase === 'night';

export function deadlineBeat(): Beat {
  let cued = false;
  return {
    id: 'deadline',
    rules(c) {
      if (!deadlineNight(c)) return {};
      // Only the week's last bedroll skips Release. Older campaigns can continue well past day seven.
      return c.tp.day === RUN_DAYS ? { holdNight: true, sleep: false } : { holdNight: true };
    },
    step(c: StoryCtx, _inputs, out: StoryCue[]) {
      if (cued || !deadlineNight(c) || c.tp.t < CONFIG.FINAL.holdAt - 1e-6) return;
      cued = true;
      out.push({ kind: 'ending', id: 'ship' });
    },
  };
}
