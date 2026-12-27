// The dev prompting its bot (S19.2; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md, "Prompt and
// disobey"; asked less since 2026-12-26-continuing-story-design.md): each of today's TODOs is said as a prompt once it
// can be done (its window opens), and once more in other words while it is not done. The window's end logs `ignored`
// (P21: the next build's notes retrain the bot), whether or not the prompt was spoken: the screen always shows the TODO,
// and no rule may hang on a caption. Done after the prompt: `done`, or `late` once the reminder was said. At the Knows
// stage the prompt is a request, said once, and nothing follows it. What was said is read back from the dev log (this
// pass, today), so a reload neither repeats a prompt nor skips one. Pure.

import { tpAt } from '../core/hours';
import type { TimePoint } from '../core/clock';
import { absOf, ctOf, type DevSave } from './devlog';
import { humanityOf, type HumanityStage } from './humanity';
import { NOTHING_HEARD, type HeardView } from './heard';
import { livePool, todoKey, type Rung } from './liveIds';
import { REMINDERS, saidOnDay, type Want } from './liveLines';
import { PROMPTS } from './script/s19live';
import { CENTRE_HOLD_SECONDS, doneOn, type TodoId } from './todos';

/**
 * When each TODO can be done (its prompt) and when the dev gives up on it, as clock times on its day; `remind`: its
 * reminder's own hour.
 */
export const TODO_WINDOW: Readonly<Record<string, { from: string; until: string; remind?: string }>> = {
  'todo.1.b': { from: '17:00', until: '18:00' },
  'todo.2.b': { from: '20:30', until: '21:00' },
  'todo.3.a': { from: '21:00', until: '05:00' },
  'todo.7.a': { from: '06:30', until: '04:30', remind: '18:00' }, // asked in the morning: the walk there is long
  'todo.getup': { from: '06:30', until: '12:00' },
};
const ANY_TIME = { from: '06:30', until: '20:00' } as const;
/** The least game seconds between the prompt and its reminder, and from the reminder to the window's end. */
export const REMIND_GAP = 120;
/** Where in the window the reminder falls, as a fraction of it. */
const REMIND_AT = 0.55;

/** What the watch asks for this step: lines to offer, and TODOs to log as ignored. */
export interface PromptStep {
  wants: Want[];
  ignored: TodoId[];
}

/** The window of `id` on `day`, in absolute game seconds (absOf); a window that ends after midnight ends that night. */
export function windowOf(id: TodoId, day: number): { from: number; until: number; remind: number | null } {
  const w: { from: string; until: string; remind?: string } = TODO_WINDOW[id] ?? ANY_TIME;
  const from = absOf(day, ctOf(tpAt(day, w.from)));
  let until = absOf(day, ctOf(tpAt(day, w.until)));
  if (id === 'todo.2.b') until += CENTRE_HOLD_SECONDS;
  if (until <= from) until = from + 1;
  return { from, until, remind: w.remind === undefined ? null : absOf(day, ctOf(tpAt(day, w.remind))) };
}

/** When the one reminder falls in a window from `from` to `until`, or null in a window too short for one. */
export function remindAt(from: number, until: number): number | null {
  const at = from + (until - from) * REMIND_AT;
  return at - from >= REMIND_GAP && until - at >= REMIND_GAP ? at : null;
}

/**
 * Today's prompts at `tp`: for each TODO of `todos` with lines, the prompt once its window is open (and the run has been
 * going `settled` s, so day 1's wake has had its say), its one reminder, the reply once it is done, and at the window's
 * end the give-up and its `ignored`. `heard`: what was heard in this game.
 */
export function promptStep(tp: TimePoint, dev: DevSave, stage: HumanityStage, todos: readonly TodoId[], settledFrom: number, heard: HeardView = NOTHING_HEARD): PromptStep {
  const now = absOf(tp.day, ctOf(tp));
  const out: PromptStep = { wants: [], ignored: [] };
  for (const id of todos) {
    if (!PROMPTS[id]) continue;
    const key = todoKey(id);
    const said = (rung: Rung | 'request' | 'refuse'): boolean => saidOnDay(dev, rung === 'request' ? `prompt.request.${key}` : `prompt.${rung}.${key}.`, tp.day);
    // "Don't" is an answer. Never re-prompt or retrain someone who deliberately declined the cut.
    if (id === 'todo.6.a' && dev.log.some((e) => e.p === dev.pass && e.day === tp.day && e.kind === 'refuse_cut') && !doneOn(dev, id, tp.day)) {
      if (!said('refuse')) out.wants.push({ kind: 'prompt', todo: id, rung: 'refuse' });
      continue;
    }
    const { from, until, remind } = windowOf(id, tp.day);
    const open = Math.max(from, settledFrom);
    if (now < open) continue;
    const done = doneOn(dev, id, tp.day);
    if (stage === 'k') {
      // The last night is decided by the choice pinned on night 6, not by a walk.
      if (id === 'todo.7.a') continue;
      if (!done && !said('request') && now < until) out.wants.push({ kind: 'prompt', todo: id, rung: 'request' });
      continue;
    }
    // A Continue takes the day back to its dawn, and the ask, once heard, is not said again: it was asked all the same.
    const askedBefore = dev.pass === 0 && livePool(PROMPTS[id].ask, stage).every((t) => heard.has(t));
    const asked = said('ask') || askedBefore, reminded = REMINDERS.some(said);
    if (done) {
      if (asked && !said('done') && !said('late') && !said('giveUp')) out.wants.push({ kind: 'prompt', todo: id, rung: reminded ? 'late' : 'done' });
    } else if (now >= until) {
      if (asked && !said('giveUp')) out.wants.push({ kind: 'prompt', todo: id, rung: 'giveUp' });
      // The fault check comes up in the middle of the day it is first due: that day it is never late.
      const fresh = id === 'todo.check' && humanityOf(dev).reached.o === tp.day;
      if (!fresh && !dev.log.some((e) => e.kind === 'ignored' && e.p === dev.pass && e.day === tp.day && e.subject === id)) out.ignored.push(id);
    } else if (!asked) {
      out.wants.push({ kind: 'prompt', todo: id, rung: 'ask' });
    } else if (!reminded) {
      const at = remind ?? remindAt(open, until);
      if (at !== null && now >= at) out.wants.push({ kind: 'prompt', todo: id, rung: 'rephrase' });
    }
  }
  return out;
}
