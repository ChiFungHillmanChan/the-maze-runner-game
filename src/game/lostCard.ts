import type { TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import type { LostHud } from '../story/beat';
import { GATES_OPEN, GATES_UNTIL } from '../story/beats/loop';
import { LIFT_SPOT } from '../story/lift';
import { homeTarget, gateTarget } from '../story/targets';
import { gateLines } from '../story/sites';
import { CENTRE_HOLD_SECONDS, CENTRE_NIGHT } from '../story/todos';
import { HOME_WARN, OR_PASS_TIME, PASS_TIME, bare, type Guide, type GuideStep, type GuideTarget } from './guide';
import { CONFIG } from '../config';

// The first name on the Today card (story/lostName; design 2026-12-27): something to do for whoever wants it, never one
// of the day's tests. By day it takes the place of lying down to wait for the evening, and stands under anything else
// the day asks; the nights the name can be called it is the card; and with them behind you it is the card until they are
// in the lift. Put on guideFor's card before the coach's own (game/guideCoach). Pure.

const north = gateTarget(gateLines().find((g) => g.gate === 'N')!);
const plain = (t: { x: number; z: number; label: string; reach?: number }): GuideTarget => ({ ...t, label: bare(t.label) });
const todo = (text: string): GuideStep => ({ text, state: 'todo' });

export function withLost(g: Guide, lost: LostHud | undefined, tp: TimePoint, player: { readonly x: number; readonly z: number }): Guide {
  if (!lost || g.source === 'story') return g;
  const { phase, t, day } = tp;
  const cell = worldToCell(player.x, player.z), inMaze = cell >= 0 && !isYard(cell);
  const card = (steps: GuideStep[], target: GuideTarget | null, more: Partial<Guide> = {}): Guide =>
    ({ title: lost.title, label: 'Now', steps, how: null, target, source: 'free', mission: null, ...more });
  const under = (text: string): Guide => (g.source === 'none' || g.source === 'home' ? g : { ...g, steps: [...g.steps, todo(text)] });

  if (lost.stage === 'home') {
    if (inMaze) return card([{ text: lost.text, state: 'now' }], homeTarget(cell), { source: 'home' }); // the footprints lead in
    const [first, ...rest] = [...lost.door, { text: lost.text, target: { ...LIFT_SPOT, label: 'Lift' } }];
    return card([{ text: first.text, state: 'now' }, ...rest.map((s) => todo(s.text))], plain(first.target));
  }

  if (lost.stage === 'call') {
    if (phase === 'night') {
      if (t >= GATES_UNTIL) return g; // the gates are shut: tomorrow night
      if (day === CENTRE_NIGHT && t <= CENTRE_HOLD_SECONDS + 1 && g.source === 'todo') return under(lost.text);
      return card([{ text: lost.text, state: 'now' }], inMaze ? null : north);
    }
    const next = under(lost.text);
    return phase === 'dusk' && next !== g && !g.lead ? { ...next, lead: GATES_OPEN } : next;
  }

  if (phase !== 'day' || t >= CONFIG.DAY - HOME_WARN) return g;
  const out = g.source === 'todo' && g.target !== null && !isYard(worldToCell(g.target.x, g.target.z));
  if (inMaze && g.source !== 'home' && !out) {
    // Off the chalk the footprints lead back to where it starts.
    return card([{ text: lost.follow, state: 'now' }], lost.onChalk ? null : plain(lost.gate), { label: 'Today', viaGate: true });
  }
  const waits = g.lead === OR_PASS_TIME || g.steps[0]?.text === PASS_TIME;
  if (!waits && g.source !== 'free') return under(lost.text);
  const later = waits ? [...g.steps.filter((s) => s.state === 'todo'), todo(OR_PASS_TIME)] : [];
  return card([{ text: lost.text, state: 'now' }, ...later], plain(lost.gate), { label: 'Today', lead: lost.follow });
}
