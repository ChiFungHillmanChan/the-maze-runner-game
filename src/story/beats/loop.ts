import type { Beat, PropView, StoryCtx, StoryUse } from '../beat';
import { CONFIG } from '../../config';
import { edgeCenter, worldToCell } from '../../core/grid';
import { tpAt } from '../../core/hours';
import { isYard } from '../../core/sectors';
import { PHASE_START, absOf, buildTime, ctOf } from '../devlog';
import { GATE_PAIRS, WHEEL_REACH, newNorthGate, settled, stepGate, turnWheel, wheelSpot } from '../northGate';
import { LOOP_UI } from '../script/s18loop';
import { mementosBeat } from './mementos';
import { firstLost, lostStage } from '../lostName';
import { CENTRE_NIGHT, CHASE_NIGHT, doneOn } from '../todos';

// The daily loop's beats (beta 15d): the ten things waking under the base centre on the centre test's night (§5.1: you
// stand in the centre through the 21:00 build, and under you ten things wake), the gates held open on the chase's night,
// so that whoever goes out to be seen can run home through one, and the north gate's wheel (day 2, story/northGate).

/** Metres from the base centre that count as standing in it: todoWatch CENTRE_R's six. */
export const STIR_R = 6;
/** The longest step that still counts as crossing 21:00, in game seconds: a jump is not a crossing. */
const CROSS_MAX = 5;
const CENTRE = Object.freeze({ x: 0, z: 0 });

/** Seconds out of the Yard on the chase's night before a Husk comes to meet you, and between one coming and the next. */
export const MEET_AFTER = 2;
export const MEET_EVERY = 20;

/**
 * The chase's night brings the Husk (TODO "get seen by a Husk"): while its gates are open and you are out in the maze, one
 * comes to meet you, again every MEET_EVERY s until one has given chase. Blind play, 2026-12-27: two of two players who
 * went out walked the maze until dawn and met nobody.
 */
export function chaseMeetBeat(): Beat {
  let wait = MEET_AFTER, seen = false;
  return {
    id: 'chaseMeet',
    step(c, _inputs, out) {
      if (c.tp.day !== CHASE_NIGHT || c.tp.phase !== 'night') {
        wait = MEET_AFTER;
        seen = false;
        return;
      }
      seen ||= c.husks.some((h) => h.mode === 'chase');
      const cell = worldToCell(c.player.x, c.player.z);
      if (seen || c.tp.t < CONFIG.NIGHTS.riseAt + CONFIG.HUSK.emerge || c.tp.t >= GATES_UNTIL || cell < 0 || isYard(cell)) return;
      wait -= c.dt;
      if (wait > 0) return;
      wait = MEET_EVERY;
      out.push({ kind: 'meet', id: firstLost(c.world).husk }); // the one whose name is looked for from tomorrow
    },
  };
}

/** Seconds out in the maze by night, no errand in hand, before a Husk comes to meet you. */
export const MEET_OUT = 25;

/**
 * Whoever is out in the maze by night for no errand meets one Husk too, once a night: the title, the board and the dev
 * all say they are out there, and a player who stayed out two whole nights with the lantern lit met none (blind play,
 * round 7). Not while the chase's or the first name's own meeting is on, nor with one of them walking home behind you.
 */
export function nightMeetBeat(): Beat {
  let wait = MEET_OUT, seen = false;
  return {
    id: 'nightMeet',
    step(c, _inputs, out) {
      const { phase, t, day } = c.tp;
      if (phase !== 'night') {
        wait = MEET_OUT;
        seen = false;
        return;
      }
      seen ||= c.husks.some((h) => h.mode === 'chase');
      const cell = worldToCell(c.player.x, c.player.z), errand = t < GATES_UNTIL && (day === CHASE_NIGHT || lostStage(c.world, c.people, day, false) === 'call');
      if (seen || errand || t < CONFIG.NIGHTS.riseAt + CONFIG.HUSK.emerge || cell < 0 || isYard(cell) || c.husks.some((h) => h.mode === 'called')) return;
      if ((wait -= c.dt) > 0) return;
      wait = MEET_EVERY;
      out.push({ kind: 'meet' });
    },
  };
}

/** The centre test's 21:00, crossed in a step while you stand in the base centre: the `stir` sound under it, once. */
export function stirBeat(): Beat {
  let last = -1;
  return {
    id: 'stir',
    step(c, _inputs, out) {
      const now = absOf(c.tp.day, ctOf(c.tp)), build = buildTime(CENTRE_NIGHT, 1);
      const crossed = c.tp.day === CENTRE_NIGHT && last >= 0 && last < build && now >= build && now - last <= CROSS_MAX;
      last = now;
      if (crossed && Math.hypot(c.player.x - CENTRE.x, c.player.z - CENTRE.z) <= STIR_R) out.push({ kind: 'sound', id: 'stir', at: CENTRE });
    },
  };
}

/** Night seconds the chase's gates stay open until: 01:00. */
export const GATES_UNTIL = ctOf(tpAt(CHASE_NIGHT, '01:00')) - PHASE_START.night;
/** The chase at dusk, as the card says it: what comes next, and until when. */
export const GATES_OPEN = 'When night falls, go out the north gate. It stays open until 01:00.';
/** The same on the nights the first name can be called, when every gate is held (beats/lostName). */
export const ANY_GATE_OPEN = 'When night falls, go out by any gate. They stay open until 01:00.';
/** The chase, as the card says it while its gates are open: what to do, and until when. */
export const CHASE_NOW = 'Go out, let a Husk see you, run back. The gates shut at 01:00.';
/** The chase once a Husk has seen you: the card's step, and the word on screen the moment it does. */
export const CHASE_SEEN = 'It saw you. Run back inside.';
export const CHASE_ALARM = 'A Husk saw you. Run back to the gate!';
/** On screen as you come home from it. */
export const CHASE_HOME = 'You made it back. The chase test is done.';
/** ...and at 01:00 with nobody seen: the test is over, and says so. */
export const CHASE_OVER = 'The gates are closing. The chase test was not done.';
/** Metres from every gate at which it may shut behind the player: it shuts at once, so never where they would see it. */
export const GATE_CLEAR = 14;
/** The player is that near one. */
export const byGate = (c: Pick<StoryCtx, 'world' | 'player'>): boolean => Object.values(c.world.base.gateEdges).some((e) => {
  const g = edgeCenter(e);
  return Math.hypot(c.player.x - g.x, c.player.z - g.z) < GATE_CLEAR;
});

/**
 * The gates on the chase's night (story/todos CHASE_NIGHT): held open from the moment they would shut, until the player
 * has been out, seen and home again, or 01:00, and then only once no gate is near them. Husks wait at the line, as on
 * any held night (NightFlow.step).
 */
export function chaseGatesBeat(): Beat {
  let held = false;
  return {
    id: 'chaseGates',
    step(c) {
      const { phase, t, day } = c.tp;
      if (day !== CHASE_NIGHT || (phase !== 'night' && !(phase === 'dusk' && t >= CONFIG.DUSK - CONFIG.GATE_CLOSE))) {
        held = false;
        return;
      }
      const due = phase === 'dusk' || (t < GATES_UNTIL && !(c.dev && doneOn(c.dev, 'todo.3.a', day)));
      held = due || (held && byGate(c));
    },
    rules: () => (held ? { gatesHeld: true } : {}),
  };
}

/**
 * The wheel beside the north gate (TODO 2a): offered by day while the gate stands still, each Use sends it the other way; the hand's pose goes
 * on the world for the walls, the render and the collision; the fifth time shut and opened again on day 2 logs the
 * line done (once that day).
 */
export function northGateBeat(): Beat {
  const gate = newNorthGate();
  return {
    id: 'northGate',
    uses(c): readonly StoryUse[] {
      if (c.tp.phase !== 'day' || !settled(gate)) return [];
      const s = wheelSpot(c.world);
      return [{ use: 'gateWheel', x: s.x, z: s.z, reach: WHEEL_REACH, priority: 0, ...LOOP_UI.wheel }];
    },
    step(c, inputs, out) {
      const byDay = c.tp.phase === 'day';
      if (byDay && inputs.some((i) => i.kind === 'use' && i.use === 'gateWheel') && settled(gate)) turnWheel(gate);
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
  return [stirBeat(), chaseGatesBeat(), chaseMeetBeat(), nightMeetBeat(), northGateBeat(), mementosBeat()];
}
