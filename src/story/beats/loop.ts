import type { Beat, PropView, StoryUse } from '../beat';
import { absOf, buildTime, ctOf } from '../devlog';
import { GATE_PAIRS, WHEEL_REACH, newNorthGate, stepGate, turnWheel, wheelSpot } from '../northGate';
import { LOOP_UI } from '../script/s18loop';
import { mementosBeat } from './mementos';
import { doneOn } from '../todos';

// The daily loop's beats (beta 15d): night 2's ten things waking under the base centre (§5.1 day 2's second line: you
// stand in the centre through the 21:00 build, and under you ten things wake, the run's first hint of the Husks under
// the base), and the north gate's wheel (day 2's first line, story/northGate).

/** Metres from the base centre that count as standing in it: todoWatch CENTRE_R's six. */
export const STIR_R = 6;
/** The longest step that still counts as crossing 21:00, in game seconds: a jump is not a crossing. */
const CROSS_MAX = 5;
const CENTRE = Object.freeze({ x: 0, z: 0 });

/** Night 2's 21:00, crossed in a step while you stand in the base centre: the `stir` sound under it, once. */
export function stirBeat(): Beat {
  let last = -1;
  return {
    id: 'stir',
    step(c, _inputs, out) {
      const now = absOf(c.tp.day, ctOf(c.tp)), build = buildTime(2, 1);
      const crossed = c.tp.day === 2 && last >= 0 && last < build && now >= build && now - last <= CROSS_MAX;
      last = now;
      if (crossed && Math.hypot(c.player.x - CENTRE.x, c.player.z - CENTRE.z) <= STIR_R) out.push({ kind: 'sound', id: 'stir', at: CENTRE });
    },
  };
}

/**
 * The wheel beside the north gate (TODO 2a): offered by day, each Use sends the gate the other way; the hand's pose goes
 * on the world for the walls, the render and the collision; the fifth time shut and opened again on day 2 logs the
 * line done (once that day).
 */
export function northGateBeat(): Beat {
  const gate = newNorthGate();
  return {
    id: 'northGate',
    uses(c): readonly StoryUse[] {
      if (c.tp.phase !== 'day') return [];
      const s = wheelSpot(c.world);
      return [{ use: 'gateWheel', x: s.x, z: s.z, reach: WHEEL_REACH, priority: 0, ...LOOP_UI.wheel }];
    },
    step(c, inputs, out) {
      const byDay = c.tp.phase === 'day';
      if (byDay && inputs.some((i) => i.kind === 'use' && i.use === 'gateWheel')) turnWheel(gate);
      const pair = stepGate(gate, c.dt, c.tp.day, byDay);
      c.world.base.northHand = gate.hand;
      if (pair && gate.pairs === GATE_PAIRS && c.tp.day === 2 && (c.dev === undefined || !doneOn(c.dev, 'todo.2.a', 2))) {
        out.push({ kind: 'log', log: 'todo', subject: 'todo.2.a' });
      }
    },
    hud(c) {
      return c.tp.day === 2 ? { testCount: { id: 'todo.2.a', current: gate.pairs, total: GATE_PAIRS } } : {};
    },
    props(c): readonly PropView[] {
      const s = wheelSpot(c.world);
      return [{ id: 'wheel', state: '*', x: s.x, z: s.z, yaw: s.yaw }];
    },
  };
}

/** The loop's beats, in their order in makeBeats: the mementos are beats/mementos'. */
export function makeLoopBeats(): Beat[] {
  return [stirBeat(), northGateBeat(), mementosBeat()];
}
