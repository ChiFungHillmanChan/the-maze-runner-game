import { cellCenter } from '../../core/grid';
import { rescuedFlag } from '../../people/husks';
import { hasFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import type { DevSave } from '../devlog';
import { S5 } from '../script/s5';
import { S9_CLIMB } from '../script/s9climb';
import { STACK } from '../stacks';

// The Up endings' lines that come after their scenes (beta stage 11; spec §12.1, S5, S9): Not Responding's second line,
// the dev's at the next dusk once the crash has sent the run back to day 1 ("Oh, it was you. Why stack so much wood?"),
// and Bram's "…That's enough." at a pile near the crash's height, once he has been rescued. Each once.

/** Not Responding's second line, said at the next dusk: its log id. */
export const CRASH_NEXT_ID = 'end.crash.1';
/** A pile this high or more is "enough" to Bram: ten logs short of the crash. */
export const ENOUGH_AT = STACK.crash - 10;
/** How near the pile you and Bram must both be. */
export const ENOUGH_NEAR = 8;

/**
 * The pass before this one ended in the crash (a crash always sends the run Back to Day 1, so one logged in the last
 * pass ended it), and this pass's dev has not yet said why.
 */
export function crashNextDue(dev: Pick<DevSave, 'pass' | 'log'> | undefined): boolean {
  if (!dev || dev.pass === 0) return false;
  return dev.log.some((e) => e.p === dev.pass - 1 && e.kind === 'crash') && !dev.log.some((e) => e.p === dev.pass && e.kind === 'said' && e.subject === CRASH_NEXT_ID);
}

/** A pile ENOUGH_AT high or more that you and Bram (rescued, on his feet) both stand near, or null. */
function enoughPile(c: StoryCtx): { x: number; z: number } | null {
  if (!hasFlag(c.people, rescuedFlag('bram'))) return null;
  const bram = c.poses.find((p) => p.id === 'bram' && p.onStage);
  if (!bram) return null;
  for (const s of c.story.climb.stacks) {
    if (s.n < ENOUGH_AT) continue;
    const at = cellCenter(s.cell);
    if (Math.hypot(c.player.x - at.x, c.player.z - at.z) <= ENOUGH_NEAR && Math.hypot(bram.x - at.x, bram.z - at.z) <= ENOUGH_NEAR) return at;
  }
  return null;
}

export function endingsABeat(): Beat {
  /** The pass the dusk line was cued in (the log has it only once the caption types it), and whether Bram has spoken. */
  let cued = -1, enough = false;
  return {
    id: 'endingsA',
    step(c, _inputs, out: StoryCue[]) {
      if (c.dev && c.tp.phase === 'dusk' && cued !== c.dev.pass && crashNextDue(c.dev)) {
        cued = c.dev.pass;
        out.push({ kind: 'say', who: 'dev', id: CRASH_NEXT_ID, text: S5.crash.lines[1]!.text });
      }
      if (!enough && enoughPile(c)) {
        enough = true;
        out.push({ kind: 'say', who: 'bram', text: S9_CLIMB['bram.enough'] });
      }
    },
  };
}
