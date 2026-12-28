import type { TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import type { LostHud } from '../story/beat';
import { ANY_GATE_OPEN, GATES_UNTIL } from '../story/beats/loop';
import { CHAIN_AT, LIFT } from '../story/lift';
import { homeTarget } from '../story/targets';
import { CENTRE_HOLD_SECONDS, CENTRE_NIGHT } from '../story/todos';
import { HOME_WARN, OR_PASS_TIME, PASS_TIME, bare, type Guide, type GuideStep, type GuideTarget } from './guide';
import { CONFIG } from '../config';

// The first name on the Today card (story/lostName; design 2026-12-27): something to do for whoever wants it, never one
// of the day's tests. By day it takes the place of lying down to wait for the evening, and stands under anything else
// the day asks. Its name learned, the card says so all the way home and keeps it second from then on (blind play, round 7:
// the day's herbs took the card in the moment of the find, and the name was the fourth line); the nights the name can be called it is the card; and with them behind you it is the card until they are
// in the lift. Put on guideFor's card before the coach's own (game/guideCoach). Pure.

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
    if (inMaze) return card([{ text: lost.text, state: 'now' }], homeTarget(cell), { source: 'home', lead: phase === 'night' && t >= GATES_UNTIL ? lost.opens : undefined }); // the footprints lead in
    const [first, ...rest] = [...lost.door, { text: lost.text, target: { ...CHAIN_AT, label: 'Lift', reach: LIFT.chainReach } }]; // the door: they walk in by themselves
    return card([{ text: first.text, state: 'now' }, ...rest.map((s) => todo(s.text))], plain(first.target));
  }

  if (lost.stage === 'call') {
    const [head, ...others] = g.steps;
    const second = (): Guide => (g.source === 'none' || !head ? g : { ...g, steps: [head, todo(lost.text), ...others] });
    if (phase === 'night') {
      // The gates are shut. Out there with it, the name can still be called, and brings a way in; the night's own card
      // comes under it (blind play, round 7: at 01:00 the name went off the card, and was called at 01:47).
      if (t >= GATES_UNTIL) return inMaze ? card([{ text: lost.text, state: 'now' }, ...g.steps.filter((s) => s.state !== 'done').map((s) => todo(s.text))], null) : g;
      if (day === CENTRE_NIGHT && t <= CENTRE_HOLD_SECONDS + 1 && g.source === 'todo') return second();
      return card([{ text: lost.text, state: 'now' }], inMaze ? null : plain(lost.gate)); // every gate is open: the one they know. The nearest changed as they walked (blind play, round 7)
    }
    const out = g.target !== null && !isYard(worldToCell(g.target.x, g.target.z));
    if (phase === 'day' && inMaze && g.source !== 'home' && !out) return card([{ text: lost.text, state: 'now' }], homeTarget(cell), { label: 'Today', viaGate: true });
    const next = second();
    return phase === 'dusk' && next !== g && !g.lead ? { ...next, lead: ANY_GATE_OPEN } : next;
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
