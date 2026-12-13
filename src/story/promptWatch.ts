// The dev prompting its bot (S19.2; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md, "Prompt and
// disobey"): each of today's TODOs is said as a prompt once it can be done (its window opens), and while it is not done
// the dev climbs a ladder spread over the window (say it again, rephrase it, lower the bar), giving up at the window's
// end — which logs `ignored` (P21: the next build's notes retrain the bot). Done after the prompt: `done`, or `late`
// once a rung was said. At the Knows stage the prompt is a request, said once, and nothing follows it. What was said is
// read back from the dev log (this pass, today), so a reload neither repeats a prompt nor skips one. Pure.

import { tpAt } from '../core/hours';
import type { TimePoint } from '../core/clock';
import { absOf, ctOf, type DevSave } from './devlog';
import type { HumanityStage } from './humanity';
import { todoKey, type Rung } from './liveIds';
import { saidOnDay, type Want } from './liveLines';
import { PROMPTS } from './script/s19live';
import { CENTRE_HOLD_SECONDS, doneOn, type TodoId } from './todos';

/** When each TODO can be done (its prompt) and when the dev gives up on it, as clock times on its day. */
export const TODO_WINDOW: Readonly<Record<string, { from: string; until: string }>> = {
  'todo.1.b': { from: '17:00', until: '18:00' },
  'todo.2.b': { from: '20:30', until: '21:00' },
  'todo.3.a': { from: '21:00', until: '05:00' },
  'todo.7.a': { from: '21:00', until: '04:30' },
  'todo.getup': { from: '06:30', until: '12:00' },
};
const ANY_TIME = { from: '06:30', until: '20:00' } as const;
/** The least game seconds between a prompt and a rung, or two rungs. */
export const RUNG_GAP = 120;
/** Where the ladder's rungs fall in the window, as fractions of it; give-up is its end. */
const RUNG_AT: readonly [Rung, number][] = [['again', 0.3], ['rephrase', 0.55], ['lower', 0.8]];

/** What the watch asks for this step: lines to offer, and TODOs to log as ignored. */
export interface PromptStep {
  wants: Want[];
  ignored: TodoId[];
}

/** The window of `id` on `day`, in absolute game seconds (absOf); a window that ends after midnight ends that night. */
export function windowOf(id: TodoId, day: number): { from: number; until: number } {
  const w = TODO_WINDOW[id] ?? ANY_TIME;
  const from = absOf(day, ctOf(tpAt(day, w.from)));
  let until = absOf(day, ctOf(tpAt(day, w.until)));
  if (id === 'todo.2.b') until += CENTRE_HOLD_SECONDS;
  if (until <= from) until = from + 1;
  return { from, until };
}

/** The rungs of `id` that fit its window, with when each falls; give-up last, at the window's end. */
export function rungsOf(id: TodoId, from: number, until: number): { rung: Rung; at: number }[] {
  const p = PROMPTS[id];
  if (!p) return [];
  const out: { rung: Rung; at: number }[] = [];
  let last = from;
  for (const [rung, f] of RUNG_AT) {
    if (!p[rung]) continue;
    const at = from + (until - from) * f;
    if (at - last >= RUNG_GAP && until - at >= RUNG_GAP) {
      out.push({ rung, at });
      last = at;
    }
  }
  out.push({ rung: 'giveUp', at: until });
  return out;
}

/**
 * Today's prompts at `tp`: for each TODO of `todos` with lines, the prompt once its window is open (and the run has been
 * going `settled` s, so day 1's wake has had its say), each rung as its time passes, the reply once it is done, and the
 * give-up (with its `ignored`) at the window's end.
 */
export function promptStep(tp: TimePoint, dev: DevSave, stage: HumanityStage, todos: readonly TodoId[], settledFrom: number): PromptStep {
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
    const { from, until } = windowOf(id, tp.day);
    const open = Math.max(from, settledFrom);
    if (now < open) continue;
    const done = doneOn(dev, id, tp.day);
    if (stage === 'k') {
      if (!done && !said('request') && now < until) out.wants.push({ kind: 'prompt', todo: id, rung: 'request' });
      continue;
    }
    const asked = said('ask');
    if (done) {
      if (!asked || said('done') || said('late')) continue;
      const laddered = rungsOf(id, open, until).some((r) => r.rung !== 'giveUp' && said(r.rung));
      if (!said('giveUp')) out.wants.push({ kind: 'prompt', todo: id, rung: laddered ? 'late' : 'done' });
      continue;
    }
    if (!asked) {
      if (now < until) out.wants.push({ kind: 'prompt', todo: id, rung: 'ask' });
      continue;
    }
    if (said('giveUp')) continue;
    // In order: the first rung due and not yet said; the give-up once the window ends, whatever was missed before it.
    const due = rungsOf(id, open, until).filter((r) => r.at <= now && !said(r.rung));
    const top = due.find((r) => r.rung === 'giveUp') ?? due[0];
    if (!top) continue;
    out.wants.push({ kind: 'prompt', todo: id, rung: top.rung });
    if (top.rung === 'giveUp' && !dev.log.some((e) => e.kind === 'ignored' && e.p === dev.pass && e.day === tp.day && e.subject === id)) out.ignored.push(id);
  }
  return out;
}
