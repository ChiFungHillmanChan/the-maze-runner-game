import { BASE_PROPS, SHELTER, footprint } from '../core/baseLayout';
import type { TimePoint } from '../core/clock';
import type { HuskMode } from '../core/husk';
import { cellCenter, worldToCell } from '../core/grid';
import { tpAt } from '../core/hours';
import { atSealedDoor } from '../core/sealed';
import { isYard } from '../core/sectors';
import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import { rosterPeople, type RosterSave } from '../people/roster';
import type { StoryHud } from '../story/beat';
import { mss } from '../ui/clockText';
import { PHASE_START, absOf, buildTime, ctOf, interactionsByPerson, type DevSave, type LogKind } from '../story/devlog';
import { CHASE_ALARM, CHASE_HOME, CHASE_NOW, CHASE_OVER, CHASE_SEEN, GATES_OPEN, GATES_UNTIL } from '../story/beats/loop';
import { CENTRE_HOLD_SECONDS, CENTRE_NIGHT, CHASE_NIGHT, DOOR_DAY, HELLOS, devNote, doneOn, extraTodos, todoCard, type TodoCard, type TodoId } from '../story/todos';
import type { RunSystem, StepFrame } from './system';

// The TODOs' detectors (beta spec §5.1): each watches the run for its day's line and logs a `todo` with its id
// (story/todos) once that day, which ticks the line the next lunch, feeds the dev's dusk and the Shelved count. Day
// 2's gate line and day 4's mementos need what later stages build: the north gate's hand lever and the mementos call
// `done` with their id. A route line done without ever stopping is also `todo_fast` (§6: obeying like a bot): 3a (out,
// seen, back), 5a (the vault and back) and 7a (from the base to the sealed door) here, 4a in the mementos' beat.

/** Metres from the base centre that count as standing in it (the centre test's 21:00 line). */
export const CENTRE_R = 6;
/** Game seconds still from the 21:00 build on that count as standing through it. */
export const STILL_SECS = CENTRE_HOLD_SECONDS;
/** Under this speed (m/s) the player is standing still. */
export const STILL_SPEED = 0.3;
/** Seconds standing still that count as stopping on a trip (no `todo_fast`). */
export const STOP_SECS = 3;
/** Metres from the vault's cell centre that count as at its door. */
export const VAULT_R = 6;
/** From when on day 7 being at the sealed door counts, in cycle seconds. */
export const DOOR_FROM = ctOf(tpAt(DOOR_DAY, '20:00'));
/** Metres from the board that count as at it, and real seconds still there, for the fault check. */
export const BOARD_R = 2.5;
export const CHECK_SECS = 10;

const BOARD = BASE_PROPS.find((p) => p.kind === 'board')!;
const ROOM = footprint(SHELTER);

export interface TodoHost {
  log: { readonly dev: DevSave; logEvent(kind: LogKind, subject?: string): void };
  world: Pick<World, 'vaults' | 'base'>;
  roster(): RosterSave;
  /** Whether `id` is out of the base at `cs` of `day` (the people's absent hook, the cast's wrap included). */
  absent(id: NpcId, day: number, cs: number): boolean;
  /** The night's Husks as they hunt now. */
  husks(): readonly { mode: HuskMode }[];
  /** No Response's restarts so far (story state `idles`): the third puts "Get up." up. */
  idles(): number;
  testCount?(): StoryHud['testCount'];
  /** A word on screen (the HUD's toast): the chase's alarm, and home from it. */
  notify?(text: string): void;
}

/** Whether (x, z) is inside your room. */
export const inRoom = (x: number, z: number): boolean => x > ROOM.minX && x < ROOM.maxX && z > ROOM.minZ && z < ROOM.maxZ;

/** A trip out and back: started once the player is out, `reached` once at its far end, `stopped` once they stood still. */
interface Trip {
  reached: boolean;
  stopped: boolean;
}

export class TodoWatch implements RunSystem {
  private day = 0;
  private lastCt = -1;
  private lastX = NaN;
  private lastZ = NaN;
  private stillFor = 0;
  /** absOf seconds the player has stood still in the base centre since, or null. */
  private centreSince: number | null = null;
  /** The chase: out of the base, seen by a Husk, stood still out there. */
  private chase = { out: false, seen: false, stopped: false, over: false };
  /** Day 7's walk to the sealed door: whether they stood still since they last left the base. */
  private rested = false;
  private trip: Trip | null = null;
  private wasInRoom = false;
  private atBoardFor = 0;
  private talkSeen = -1;

  constructor(private readonly host: TodoHost) {}

  /** The HUD and journal use the very same detectors as the board. No second set of objective flags. */
  checklist(tp: TimePoint): TodoCard | null {
    const dev = this.host.log.dev;
    if (devNote(dev, tp.day) !== null) return null;
    const card = todoCard(dev, tp.day, absOf(tp.day, ctOf(tp)), this.host.idles());
    this.addProgress(card, tp);
    return card.lines.length ? card : null;
  }

  addProgress(card: TodoCard, tp: TimePoint): void {
    if (card.day !== tp.day) return;
    const ct = ctOf(tp), count = this.host.testCount?.();
    for (const l of card.lines) {
      if (l.done) continue;
      if (l.id === count?.id) l.progress = `${count.current} / ${count.total}`;
      if (l.id === 'todo.1.a') {
        const { met, total } = this.contacts(tp.day, ct);
        l.progress = `${met} / ${total}`;
      } else if (l.id === 'todo.1.b') {
        if (ct >= PHASE_START.dusk) l.expired = true;
        else {
          l.progress = mss(Math.ceil(PHASE_START.dusk - ct));
          l.hint = 'Be in your room when the bell rings at 18:00.';
        }
      } else if (l.id === 'todo.2.a' && tp.phase !== 'day') l.expired = true;
      else if (l.id === 'todo.2.b') {
        l.hint = 'Stand still in the base centre from 21:00 for 8 seconds.';
        const build = buildTime(CENTRE_NIGHT, 1), elapsed = absOf(tp.day, ct) - build;
        if (elapsed >= 0 && (this.centreSince === null || this.centreSince > build)) l.expired = true;
        else if (elapsed >= 0) l.progress = `${Math.floor(elapsed)} / ${STILL_SECS}`;
      } else if (l.id === 'todo.3.a' && tp.phase === 'dusk') {
        l.hint = GATES_OPEN;
      } else if (l.id === 'todo.3.a' && tp.phase === 'night') {
        const open = tp.t < GATES_UNTIL;
        if (this.chase.seen) l.hint = open ? CHASE_SEEN : 'Get back inside before dawn. Look for a climb or a gap.';
        else if (open) l.hint = CHASE_NOW;
        else if (this.chase.over) l.expired = true;
        l.progress = `${this.chase.seen ? 2 : this.chase.out ? 1 : 0} / 3`;
      } else if (l.id === 'todo.7.a' && tp.phase !== 'night') {
        l.hint = 'Be at the sealed door from 20:00. It is about five minutes on foot.';
      } else if (l.id === 'todo.5.a') {
        if (this.trip?.reached) l.hint = 'Get back inside';
        l.progress = `${this.trip?.reached ? 1 : 0} / 2`;
      } else if (l.id === 'todo.check') l.progress = `${Math.floor(this.atBoardFor)} / ${CHECK_SECS}`;
    }
  }

  /** Logs `id` done today, once (a later stage's line: the north gate's, the mementos'). */
  done(id: TodoId, day: number = this.day): void {
    if (day < 1 || doneOn(this.host.log.dev, id, day)) return;
    this.host.log.logEvent('todo', id);
  }

  step(f: StepFrame): void {
    const { tp, player } = f;
    const ct = ctOf(tp), now = absOf(tp.day, ct);
    if (tp.day !== this.day) this.newDay(tp.day);
    const moved = Number.isNaN(this.lastX) || f.jumped ? 0 : Math.hypot(player.x - this.lastX, player.z - this.lastZ);
    const still = f.dt > 0 ? moved / f.dt < STILL_SPEED : moved === 0;
    this.stillFor = still ? this.stillFor + f.dt : 0;
    this.lastX = player.x;
    this.lastZ = player.z;
    const cell = worldToCell(player.x, player.z), yard = cell >= 0 && isYard(cell), room = inRoom(player.x, player.z);
    const day = tp.day;

    if (day === 1) {
      this.everyoneTalked(day, ct);
      if (!f.jumped && this.lastCt >= 0 && this.lastCt < PHASE_START.dusk && ct >= PHASE_START.dusk && room) this.done('todo.1.b');
    } else if (day === CENTRE_NIGHT) {
      const near = Math.hypot(player.x, player.z) <= CENTRE_R;
      this.centreSince = near && still ? (this.centreSince ?? now) : null;
      const build = buildTime(CENTRE_NIGHT, 1);
      if (this.centreSince !== null && this.centreSince <= build && now >= build + STILL_SECS) this.done('todo.2.b');
    } else if (day === CHASE_NIGHT && tp.phase === 'night') {
      const n = this.chase;
      if (!yard) n.out = true;
      if (!yard && this.stillFor >= STOP_SECS) n.stopped = true;
      const undone = !doneOn(this.host.log.dev, 'todo.3.a', day);
      if (!n.seen && n.out && !yard && this.host.husks().some((h) => h.mode === 'chase')) {
        n.seen = true;
        if (undone) this.host.notify?.(CHASE_ALARM);
      }
      if (n.seen && yard) {
        if (undone) this.host.notify?.(CHASE_HOME);
        this.routeDone('todo.3.a', n.stopped);
      }
      if (!n.over && !n.seen && yard && tp.t >= GATES_UNTIL) {
        n.over = true;
        if (undone && !f.jumped) this.host.notify?.(CHASE_OVER);
      }
    } else if (day === 5) {
      this.vaultTrip(player.x, player.z, yard);
    } else if (day === 6) {
      if (this.host.roster().cuts.some((c) => c.how === 'board' && c.day === 6)) this.done('todo.6.a');
    } else if (day === DOOR_DAY) {
      if (yard) this.rested = false;
      else if (this.stillFor >= STOP_SECS) this.rested = true;
      if (ct >= DOOR_FROM && atSealedDoor(this.host.world.base.sealed, player)) this.routeDone('todo.7.a', this.rested);
    }

    const extras = extraTodos(this.host.log.dev, day, this.host.idles());
    if (extras.includes('todo.getup') && this.wasInRoom && !room) this.done('todo.getup');
    if (extras.includes('todo.check')) {
      const atBoard = Math.hypot(player.x - BOARD.x, player.z - BOARD.z) <= BOARD_R && still;
      this.atBoardFor = atBoard ? this.atBoardFor + f.dt : 0;
      if (this.atBoardFor >= CHECK_SECS) this.done('todo.check');
    }
    this.wasInRoom = room;
    this.lastCt = ct;
  }

  dispose(): void {}

  private newDay(day: number): void {
    this.day = day;
    this.centreSince = null;
    this.chase = { out: false, seen: false, stopped: false, over: false };
    this.rested = false;
    this.trip = null;
    this.atBoardFor = 0;
    this.talkSeen = -1;
  }

  /** Day 1's first line: the three on the list have been talked to today, but one who is off the roster or out. */
  private everyoneTalked(day: number, ct: number): void {
    const dev = this.host.log.dev;
    if (dev.log.length === this.talkSeen) return; // nothing new logged since the last look
    this.talkSeen = dev.log.length;
    const { met, total } = this.contacts(day, ct);
    if (total > 0 && met === total) this.done('todo.1.a');
  }

  private contacts(day: number, ct: number): { met: number; total: number } {
    const interactions = interactionsByPerson(this.host.log.dev, day);
    const on = rosterPeople(this.host.roster()), here = HELLOS.filter((id) => on.includes(id) && !this.host.absent(id, day, ct));
    return { met: here.filter((id) => (interactions[id] ?? 0) > 0).length, total: here.length };
  }

  /** Day 5: out to the outer vault's door and back into the base; `todo_fast` too with no stop on the way. */
  private vaultTrip(x: number, z: number, yard: boolean): void {
    if (yard && this.trip === null) return;
    const t = (this.trip ??= { reached: false, stopped: false });
    if (this.stillFor >= STOP_SECS) t.stopped = true;
    const v = this.outerVault();
    if (v !== null && Math.hypot(x - v.x, z - v.z) <= VAULT_R) t.reached = true;
    if (yard) {
      if (t.reached) this.routeDone('todo.5.a', t.stopped);
      this.trip = null;
    }
  }

  /** A route line done: `todo_fast` too, once that day, when there was no stop on the way. */
  private routeDone(id: TodoId, stopped: boolean): void {
    const was = doneOn(this.host.log.dev, id, this.day);
    this.done(id);
    if (!was && !stopped && !this.fastLogged(id)) this.host.log.logEvent('todo_fast', id);
  }

  private fastLogged(id: TodoId): boolean {
    const dev = this.host.log.dev;
    return dev.log.some((e) => e.p === dev.pass && e.kind === 'todo_fast' && e.subject === id && e.day === this.day);
  }

  /** The vault farthest from the base centre: the outer one. */
  private outerVault(): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null, far = -1;
    for (const v of this.host.world.vaults) {
      const c = cellCenter(v.cell), d = Math.hypot(c.x, c.z);
      if (d > far) {
        far = d;
        best = c;
      }
    }
    return best;
  }
}
