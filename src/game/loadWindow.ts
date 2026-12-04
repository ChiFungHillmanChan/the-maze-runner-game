import type { TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { buildUnderWay } from '../core/hours';
import type { KV } from '../core/save';
import { inSealed, type Sealed } from '../core/sealed';
import type { NoteSlip } from '../story/dutyBoard';
import type { NameSource } from '../story/huskNames';
import type { BookId } from '../story/ids';
import { LATE_SLIPS } from '../story/script/s18tools';
import { clearBuilding, markBuilding, type Broken } from './buildGuard';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// What a broken Continue opens on (beta stage 10, §12): the two real minutes before its ending, with the clock held.
// - Disconnected (`dc`): the game was closed mid-build (game/buildGuard). The maze is stuck mid-build: the shift walls
//   float or are sunk and walk through, and the passages' locks and the sealed door are no bar (Game hands `broken` to
//   the collision and the maze's poses). Two minutes are enough to reach the sealed zone, where Arlo's name is learned
//   (S10's `arlo.dc`); then the ending, a rollback to this day's dawn, which keeps the name.
// - A Week Late (`late`, the egg): a week or more since the last play. The board's Patch notes tab has seven slips you
//   have never seen (S5.2 late.board); the ending comes as the board is put away after being read, or at two minutes.
// It also keeps the build mark for the next load: marked while a build's 10 s run, cleared once over or at the run's end.

/** Real seconds of play the window lasts (§12: "2 real minutes"). */
export const WINDOW_SECONDS = 120;

export interface LoadWindowHost {
  /** What this start opens on (GameOptions.broken), or null for the run as saved. */
  broken: Broken | null;
  kv: KV | null;
  slot: number;
  seed: number;
  player: PlayerState;
  /** The sealed zone (World.base.sealed). */
  sealed: Sealed;
  /** A Husk's name learned (HuskSystem.learn). */
  learn(source: NameSource): void;
  reachEnding(id: BookId): void;
  /** The duty board is open (A Week Late's read). */
  boardOpen(): boolean;
  /** Pins slips on the duty board's Patch notes tab (CastSystem.pinned). */
  pin(slips: readonly NoteSlip[]): void;
}

export class LoadWindow implements RunSystem {
  private left = WINDOW_SECONDS;
  private over: boolean;
  private building = false;
  private read = false;
  private arlo = false;

  constructor(private readonly host: LoadWindowHost) {
    this.over = host.broken === null;
    if (host.broken === 'late') host.pin(LATE_SLIPS);
  }

  /** The window is on: the clock stands still. */
  get active(): boolean {
    return !this.over;
  }

  /**
   * The maze is broken now (Disconnected's window): the shift walls, the locks and the sealed door walk through. It stays
   * broken once the window has ended in the ending, so its scene films the maze as it was (beta stage 12); the run
   * restarts under the black after it.
   */
  get broken(): boolean {
    return (!this.over || this.ended) && this.host.broken === 'dc';
  }

  /** The window ran out and reached its ending. */
  private ended = false;

  /** Real seconds left of the window (0 once it is over). */
  get secondsLeft(): number {
    return this.over ? 0 : Math.max(0, this.left);
  }

  step(f: StepFrame): void {
    this.markBuild(f.tp);
    if (this.over) return;
    const h = this.host;
    this.left -= f.dt;
    if (h.broken === 'dc' && !this.arlo && inSealed(h.sealed, worldToCell(h.player.x, h.player.z))) {
      this.arlo = true;
      h.learn('arlo.dc');
    }
    if (h.broken === 'late') {
      if (h.boardOpen()) this.read = true;
      else if (this.read) return this.end();
    }
    if (this.left <= 0) this.end();
  }

  dispose(): void {
    if (this.building) clearBuilding(this.host.kv);
  }

  private end(): void {
    this.over = true;
    this.ended = true;
    this.host.reachEnding(this.host.broken!);
  }

  /** The build mark follows the build: set as its 10 s start, cleared as they end. */
  private markBuild(tp: TimePoint): void {
    const now = buildUnderWay(tp) !== null;
    if (now === this.building) return;
    this.building = now;
    if (now) markBuilding(this.host.kv, this.host.slot, this.host.seed);
    else clearBuilding(this.host.kv);
  }
}
