import { cellCenter } from '../../core/grid';
import { cameFlag, isAlive } from '../../people/lives';
import { onRoster, rosterOf } from '../../people/roster';
import type { Spot } from '../../people/places';
import { hasFlag, setFlag } from '../../people/state';
import type { Beat, Pt, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryTarget } from '../beat';
import { completeMission } from '../missions';
import {
  CRY_EVERY, GREET_UNTIL, NEWCOMERS, NEWCOMER_REACH, NEWCOMER_STEPS, dueDay, foundToast, newcomerOut, type Newcomer,
} from '../newcomers';
import { LIFT_OUT, TOVE_DAY, TRIP_AT, toveUp, upAt } from '../lift';
import { cellsOut, gateLines, insideGate } from '../sites';
import { aim, targetSlot } from '../targets';

// The newcomers (stage 3): the night before, when one lies out in the maze and cries; ending 17 for the player who
// reaches them first, out of the base; the dawn they are found at a gate; and the greeting, where the finder waits
// with them inside the gate. `came.<id>` (the day they came) and `met.<id>` are the story's record; the rest is the
// beat's own, for the night it is about, and goes with a reload. Beta stage 07: Tove (`lift`) never lies out; she comes
// up in the lift on day 2 (her trip's hour, story/lift), untold, and waits by its door until she is met, her finder
// (Mara) beside her (beta 15e).

/** The newcomer waits this far (m) inside their gate's opening on their first day. */
const GREET_IN = 3;
/** The finder stands this far (m) to the newcomer's side. */
const FINDER_SIDE = 1.2;

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);

const metFlag = (n: Newcomer): string => `met.${n.id}`;

/** One newcomer's night out, as the beat keeps it: the cell picked for the night, and the cry's count. */
interface Night {
  day: number;
  cell: number | null;
  cry: number;
}

/** Beta stage 07: one who comes up in the lift waits a step off its door, to its west, facing the yard. */
const BY_LIFT: Spot = Object.freeze({ x: LIFT_OUT.x - 1, z: LIFT_OUT.z + 0.6, yaw: LIFT_OUT.yaw });
/** Beta 15e: their finder waits with them, FINDER_SIDE further from the door, facing as they do. */
const FINDER_BY_LIFT: Spot = Object.freeze({ x: BY_LIFT.x - FINDER_SIDE, z: BY_LIFT.z, yaw: BY_LIFT.yaw });
/** Seconds into their day one who comes in the lift is up: their trip's (story/lift). */
const UP_AT = upAt(TRIP_AT.tove);

/** Where `n` and their finder wait inside the gate on the first day: the newcomer, then the finder to their side. */
function greetSpots(n: Newcomer): [Spot, Spot] {
  if (n.lift) return [BY_LIFT, FINDER_BY_LIFT];
  const line = gateLines().find((g) => g.gate === n.gate)!;
  const at = insideGate(line, GREET_IN);
  const side = { x: -line.out.z * FINDER_SIDE, z: line.out.x * FINDER_SIDE };
  return [at, { x: at.x + side.x, z: at.z + side.z, yaw: at.yaw }];
}

/** Whether `n` waits at the gate now: their first day, before GREET_UNTIL, until they are met. */
function greeting(c: StoryCtx, n: Newcomer): boolean {
  const flags = c.people.story.flags;
  const came = flags[cameFlag(n.id)];
  const from = n.lift ? UP_AT : 0; // one who comes in the lift waits from when it is up
  return came !== undefined && c.tp.day === came && c.tp.phase === 'day' && c.tp.t >= from && c.tp.t < from + GREET_UNTIL && !hasFlag(c.people, metFlag(n));
}

/** The newcomers the roster holds a slot for (beta stage 04): one cut before the test never comes. */
const due = (c: StoryCtx): readonly Newcomer[] => NEWCOMERS.filter((n) => onRoster(rosterOf(c.people), n.id));

/** The newcomers: due by progress or by day, out the night before, found at dawn, greeted at the gate. */
export function newcomersBeat(): Beat {
  const nights = new Map<Newcomer['id'], Night>();
  const slots = new Map<Newcomer['id'], StoryTarget>(NEWCOMERS.map((n) => [n.id, targetSlot(n.mission)]));

  /** The night `n` is out on, picked once: a fresh one on a new day. */
  function nightOf(c: StoryCtx, n: Newcomer): Night {
    let night = nights.get(n.id);
    if (!night || night.day !== c.tp.day) {
      const cell = cellsOut(c.world, c.walls, n.gate, NEWCOMER_STEPS, c.seed, n.id, c.tp.day);
      night = { day: c.tp.day, cell, cry: 0 };
      nights.set(n.id, night);
    }
    return night;
  }

  /** The dawn ending cycle `cycle`: a newcomer due by the coming day is found, and the base is told. */
  function dawn(c: StoryCtx, cycle: number, out: StoryCue[]): void {
    for (const n of due(c)) {
      if (n.lift || hasFlag(c.people, cameFlag(n.id))) continue; // one who comes in the lift is up with it (step)
      const due = dueDay(n, c.people.story.flags);
      if (due > cycle + 1) continue;
      setFlag(c.people, cameFlag(n.id), Math.min(due, cycle + 1));
      out.push({ kind: 'toast', text: foundToast(n) });
    }
  }

  /** The night before: the cry every CRY_EVERY s, until the player out of the base reaches them. */
  function out(c: StoryCtx, n: Newcomer, cues: StoryCue[]): void {
    const night = nightOf(c, n);
    if (night.cell === null) return;
    const at = cellCenter(night.cell);
    night.cry += c.dt;
    while (night.cry >= CRY_EVERY) {
      night.cry -= CRY_EVERY;
      cues.push({ kind: 'sound', id: 'cry', at: { x: at.x, z: at.z } });
    }
  }

  function step(c: StoryCtx, inputs: readonly StoryInput[], cues: StoryCue[]): void {
    for (const input of inputs) if (input.kind === 'dawn') dawn(c, input.cycle, cues);
    const flags = c.people.story.flags;
    for (const n of due(c)) {
      const came = cameFlag(n.id);
      // The catch-up, for old saves and chapter starts: one already due came on their day, untold. One who comes this
      // very morning waits at the gate, so the base is told as the dawn tells it: their mission was done after that
      // dawn had its word (Ivo walked in as the gates opened).
      if (!hasFlag(c.people, came) && n.lift) {
        if (toveUp(c.tp)) setFlag(c.people, came, TOVE_DAY); // up in the lift on her day (§8.1), untold: the lift is the news
      } else if (!hasFlag(c.people, came)) {
        const due = dueDay(n, flags);
        if (due <= c.tp.day) {
          setFlag(c.people, came, due);
          if (greeting(c, n)) cues.push({ kind: 'toast', text: foundToast(n) });
        }
      }
      if (newcomerOut(n, flags, c.tp)) out(c, n, cues);
      if (hasFlag(c.people, came) && flags[came] <= c.tp.day && hasFlag(c.people, metFlag(n))) {
        completeMission(c.people, n.mission, c.tp.day);
      }
    }
  }

  function stage(c: StoryCtx): readonly StageCall[] {
    const calls: StageCall[] = [];
    for (const n of due(c)) {
      if (newcomerOut(n, c.people.story.flags, c.tp)) {
        const cell = nightOf(c, n).cell;
        if (cell !== null) calls.push({ id: n.id, role: { kind: 'hold', spot: { ...cellCenter(cell), yaw: 0 }, motion: 'lie' } });
      } else if (greeting(c, n)) {
        const [them, finder] = greetSpots(n);
        calls.push({ id: n.id, role: { kind: 'hold', spot: them, motion: 'idle' } });
        // The finder waits with them (beta 15e: by the lift too), while alive and in the base (on the roster).
        if (isAlive(c.people, n.finder) && onRoster(rosterOf(c.people), n.finder)) calls.push({ id: n.finder, role: { kind: 'hold', spot: finder, motion: 'idle' } });
      }
    }
    return calls;
  }

  /** On their first day, the guide points at the newcomer waiting inside the gate: not by name, which they have not given yet. */
  function hud(c: StoryCtx): Partial<StoryHud> {
    for (const n of due(c)) {
      if (!greeting(c, n)) continue;
      const [them] = greetSpots(n);
      return { target: aim(slots.get(n.id)!, them.x, them.z, 'The newcomer') };
    }
    return {};
  }

  return { id: 'newcomers', step, stage, hud };
}
