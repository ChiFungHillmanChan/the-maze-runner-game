import { CONFIG } from '../../config';
import { isAlive } from '../../people/lives';
import { hasFlag, type PeopleSave } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { F, mission, type MissionId } from '../ids';
import { completeMission, GRAPH } from '../missions';
import { MAX_OUT_ROW } from '../state';
import { fastPass } from '../testHooks';
import { trustLow } from '../warnings';

// The feats (spec 9.6): the nights-out count Rest reads, the four hidden missions, and Rook's word when trust runs low.
// Each feat is judged on the step its deed happens, never on a state the run started in: what is watched (both pages
// held, the exit door reached, trust low) fires only on a change between two steps, and the first step only records.
// So a chapter start or an old save earns none.

/** The toast a hidden mission gives the step it is done. */
export const featToast = (title: string): string => `Hidden mission: ${title}`;

/** Rook's word, said once each time trust in the newcomer runs low (Mend fences goes up). */
export const MEND_WORD = "People have stopped trusting you. Work beside them, eat with them. Mend it before it sets hard.";

/** What the previous step saw. */
interface Seen {
  people: PeopleSave;
  pages: boolean;
  exit: boolean;
  low: boolean;
}

/** Both whisperers' pages held, each by trust (`page.<id>`) or by confronting (`confront.<id>`). */
const pagesHeld = (p: PeopleSave): boolean =>
  (hasFlag(p, F.pageDace) || hasFlag(p, F.confrontDace)) && (hasFlag(p, F.pageWren) || hasFlag(p, F.confrontWren));

/** Marks a hidden mission done and, the step it is, toasts it. */
function feat(c: StoryCtx, id: MissionId, out: StoryCue[]): void {
  if (completeMission(c.people, id, c.tp.day)) out.push({ kind: 'toast', text: featToast(GRAPH.def(id).title) });
}

/** The one feat beat. Stepped last (makeBeats), so it sees what every other beat did this step. */
export function makeFeatBeats(): Beat[] {
  let seen: Seen | null = null;
  return [{
    id: 'feats',
    step(c, inputs, out) {
      // A beta run (its dev memory there): the old line's hidden missions and Rook's old word are retired (beta 15a);
      // Rook warns with his S9 line (rook.trustlow) instead.
      if (c.dev !== undefined) return;
      const st = c.people, day = c.tp.day;
      for (const i of inputs) {
        if (i.kind === 'dawn') {
          // Rest's count moves only at a dawn: one more greeted outside the base, or back to none inside it.
          if (c.player.inBase) c.story.outRow = 0;
          else {
            c.story.outRow = Math.min(MAX_OUT_ROW, c.story.outRow + 1);
            feat(c, 'allnight', out);
          }
        } else if (i.kind === 'test' && fastPass(i.e)) feat(c, 'quickfeet', out);
      }
      const now: Seen = { people: st, pages: pagesHeld(st), exit: hasFlag(st, mission('exit')), low: trustLow(st) };
      // A run's first step, or a step on another people block, only records.
      if (seen !== null && seen.people === st) {
        if (now.pages && !seen.pages && !hasFlag(st, 'spied.dace') && !hasFlag(st, 'spied.wren')) feat(c, 'unseen', out);
        if (now.exit && !seen.exit && day <= CONFIG.STORY.earlyOut) feat(c, 'earlyout', out);
        if (now.low && !seen.low && isAlive(st, 'rook')) out.push({ kind: 'say', who: 'rook', text: MEND_WORD });
      }
      seen = now;
    },
  }];
}
