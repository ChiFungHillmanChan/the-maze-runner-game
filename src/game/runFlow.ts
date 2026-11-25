import type { TimePoint } from '../core/clock';
import { caughtEndsRun, wakeCycleAfterCaught, type RunState } from '../core/rules';
import { shouldAutosave } from '../core/save';
import { isYard } from '../core/sectors';

// A run's turning points: dawns, catches, sleep, the end. runFlow decides what each one does and Game carries the
// actions out in order (rulings R4, R20). Nothing here touches the clock, the scene, the DOM or storage.

export type FlowEvent =
  /** A dawn came or was crossed: the clock's own, a wake, or a debug jump over one. `cycle` is the night it ends. */
  | { kind: 'dawn'; cycle: number }
  /** A vault door has shut, with the player in `playerCell` (FlowState). God mode is never sealed in. */
  | { kind: 'vaultClosed'; vaultCell: number; god: boolean }
  /** The fade after a catch (in the open, or sealed in a vault) on night `night` is black. */
  | { kind: 'caught'; night: number }
  /** The fade after lying down on the bedroll on night `night` is black. */
  | { kind: 'sleep'; night: number }
  /** The clock ran out at the last dawn. */
  | { kind: 'timeUp' }
  /** The exit door has sunk. */
  | { kind: 'win' };

export interface FlowState {
  status: RunState['status'];
  /** The player's cell now, -1 off the grid. */
  playerCell: number;
  /** Caught since the last dawn. */
  caughtTonight: boolean;
}

export type FlowAction =
  /** Start the caught fade ("Taken in the night."). */
  | { kind: 'catch' }
  /** One more catch, and every Husk gone. */
  | { kind: 'countCaught' }
  /** The clock to the dawn of `cycle`; `toYard` also puts the player, out of any hide spot, at the Yard centre. */
  | { kind: 'wake'; cycle: number; toYard: boolean }
  /** The Husks sink away and the lantern goes out; `nightOutside` adds a night survived outside the Yard. */
  | { kind: 'dawn'; nightOutside: boolean }
  /** Autosave, resuming at the dawn of `cycle`. */
  | { kind: 'save'; cycle: number }
  | { kind: 'clearSave' }
  | { kind: 'end'; won: boolean };

/** What `e` does to the run, in the order Game carries it out. Nothing follows an `end`. */
export function runFlow(e: FlowEvent, s: FlowState): FlowAction[] {
  switch (e.kind) {
    case 'dawn':
      return dawn(e.cycle, s.status, s.playerCell >= 0 && !isYard(s.playerCell) && !s.caughtTonight);
    case 'vaultClosed':
      return s.playerCell === e.vaultCell && !e.god ? [{ kind: 'catch' }] : [];
    case 'caught': {
      if (caughtEndsRun(e.night)) return [{ kind: 'countCaught' }, ...end(false)];
      const cycle = wakeCycleAfterCaught(e.night);
      return [{ kind: 'countCaught' }, { kind: 'wake', cycle, toYard: true }, ...dawn(cycle, s.status, false)];
    }
    case 'sleep':
      return [{ kind: 'wake', cycle: e.night, toYard: false }, ...dawn(e.night, s.status, false)];
    case 'timeUp':
      return end(false);
    case 'win':
      return end(true);
  }
}

/** Every dawn the same way: a night outside counts, then the autosave, except at the last dawn (ruling R20). */
function dawn(cycle: number, status: RunState['status'], nightOutside: boolean): FlowAction[] {
  return [{ kind: 'dawn', nightOutside }, shouldAutosave(cycle, status) ? { kind: 'save', cycle } : { kind: 'clearSave' }];
}

const end = (won: boolean): FlowAction[] => [{ kind: 'clearSave' }, { kind: 'end', won }];

/**
 * The cycle of the last dawn a clock jump from `from` to `to` went over, or null when it crossed none. A dawn the
 * clock already stood in at `from` came through when it began, so it does not count again.
 */
export function dawnCrossed(from: TimePoint, to: TimePoint): number | null {
  const first = from.phase === 'dawn' ? from.day + 1 : from.day;
  const last = to.phase === 'dawn' ? to.day : to.day - 1;
  return last >= first ? last : null;
}
