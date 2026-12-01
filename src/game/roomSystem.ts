import { loadRoom, savePlaced, type PlacedItem, type Room } from '../core/keep';
import type { KV } from '../core/save';
import type { LogKind } from '../story/devlog';
import type { EndingId } from '../story/ids';
import { cellToWorld, inRoom, lookedAt, putCell, spotOf } from '../story/room';
import { KEEPSAKES } from '../story/script/s12';
import { BOOK_UI } from '../story/script/s18book';
import type { StorySave } from '../story/state';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem } from './system';

// Your room in play (beta spec §13, §17.13; beta stage 13): the keepsakes found stand on the shelter's shelves (kept
// across a Reinstall, core/keep's room); the one the look is on can be used (Look), and its close-up turns before the
// camera, its hint typed under it, while time holds as in a talk. A log carried in from the workshop's pile can be put
// down on the room's 0.5 m grid (Put; +1 Humanity once a day, the log's `room` entry) and picked up again (Take). The
// room's look is render/roomView's, the close-up's words ui/keepsakeCloseUp's; this only says what is where.

/** What the room's look is told (render/roomView, behind Game's adapter, which gives it the camera). */
export interface RoomLook {
  setShelf(shelf: readonly EndingId[]): void;
  setPlaced(placed: readonly PlacedItem[]): void;
  closeUp(id: EndingId | null): void;
  frame(dt: number, seconds: number): void;
  dispose(): void;
}

/** The close-up's panel (ui/keepsakeCloseUp). */
export interface CloseUpPanel {
  readonly isOpen: boolean;
  open(id: EndingId, onDone: () => void): void;
  tick(ms: number): void;
  dispose(): void;
}

export interface RoomParts {
  player: PlayerState;
  story: StorySave;
  kv: KV | null;
  /** Where the eye is (the camera: first person's or third's), which the look's line starts from. */
  eye(): Readonly<{ x: number; y: number; z: number }>;
  look: RoomLook | null;
  /** The close-up's panel, made the first time a keepsake is used (none on a test's stand-in root). */
  closeUp(): CloseUpPanel | null;
  log(kind: LogKind, subject?: string): void;
  /** The input let go and the pointer freed for the panel's button; and the lock asked for again once it is put back. */
  release(): void;
  relock(): void;
}

/** A keepsake is used from this near (metres, from the player's feet); a thing put down or picked up from this near. */
export const LOOK_USE_REACH = 2.4;
export const PUT_REACH = 1.6;

const NONE: readonly UseAnchor[] = Object.freeze([]);

export class RoomSystem implements RunSystem {
  private readonly room: Room;
  private seconds = 0;
  private panel: CloseUpPanel | null = null;
  /** One target per keepsake, made once: its prompt is the keepsake's name (S18 room.look). */
  private readonly lookTargets = new Map<EndingId, Interaction>();
  private readonly putTarget: Interaction = { kind: 'story', use: 'roomPlace', prompt: BOOK_UI.place.prompt, verb: BOOK_UI.place.verb };
  private readonly takeTarget: Interaction = { kind: 'story', use: 'roomTake', prompt: BOOK_UI.take.prompt, verb: BOOK_UI.take.verb };
  private readonly list: UseAnchor[] = [];
  /** The cell this step's Put would fill, and the placed thing this step's Take would lift. */
  private putAt: { gx: number; gz: number; turn: PlacedItem['turn'] } | null = null;
  private takeAt = -1;

  constructor(private readonly p: RoomParts) {
    this.room = loadRoom(p.kv);
    p.look?.setShelf(this.room.shelf);
    p.look?.setPlaced(this.room.placed);
  }

  /** The keepsakes on the shelves and the things put down, as this run found them (and has put down since). */
  get state(): Readonly<Room> {
    return this.room;
  }

  /** The close-up is up: time waits for it, as for a talk. */
  holding(): boolean {
    return this.panel?.isOpen ?? false;
  }

  anchors(): readonly UseAnchor[] {
    const pl = this.p.player, list = this.list;
    this.putAt = null;
    this.takeAt = -1;
    if (this.holding() || !inRoom(pl.x, pl.z)) return NONE;
    list.length = 0;
    const id = lookedAt(this.p.eye(), pl.yaw, pl.pitch, this.room.shelf);
    if (id !== null) {
      const s = spotOf(id);
      list.push({ x: s.x, z: s.z, reach: LOOK_USE_REACH, priority: 2, target: this.lookTarget(id) });
    }
    const carry = this.p.story.climb.carry;
    if (carry === 'log') {
      const cell = putCell(pl.x, pl.z, pl.yaw, this.room.placed);
      if (cell) {
        const w = cellToWorld(cell.gx, cell.gz);
        this.putAt = cell;
        list.push({ x: w.x, z: w.z, reach: PUT_REACH, priority: 2, target: this.putTarget });
      }
    } else if (carry === null) {
      this.takeAt = this.nearestPlaced(pl);
      if (this.takeAt >= 0) {
        const q = this.room.placed[this.takeAt], w = cellToWorld(q.gx, q.gz);
        list.push({ x: w.x, z: w.z, reach: PUT_REACH, priority: 2, target: this.takeTarget });
      }
    }
    return list.length > 0 ? list : NONE;
  }

  use(t: Interaction): boolean {
    if (t.kind !== 'story') return false;
    if (t === this.putTarget) return this.put();
    if (t === this.takeTarget) return this.take();
    if (t.use !== 'keepsake') return false;
    for (const [id, target] of this.lookTargets) if (target === t) return this.look(id);
    return false;
  }

  draw(_dt: number, realDt: number): void {
    this.seconds += realDt;
    this.panel?.tick(realDt * 1000);
    this.p.look?.frame(realDt, this.seconds);
  }

  dispose(): void {
    this.panel?.dispose();
    this.panel = null;
    this.p.look?.dispose();
  }

  private lookTarget(id: EndingId): Interaction {
    let t = this.lookTargets.get(id);
    if (!t) {
      t = { kind: 'story', use: 'keepsake', prompt: BOOK_UI.look.prompt.replace('{name}', KEEPSAKES[id].name), verb: BOOK_UI.look.verb };
      this.lookTargets.set(id, t);
    }
    return t;
  }

  /** The close-up of keepsake `id`: the pointer freed for its button, and given back when it is put back. */
  private look(id: EndingId): boolean {
    const panel = (this.panel ??= this.p.closeUp());
    if (!panel || panel.isOpen) return true;
    this.p.release();
    this.p.look?.closeUp(id);
    panel.open(id, () => {
      this.p.look?.closeUp(null);
      this.p.relock();
    });
    return true;
  }

  /** The log carried, put down in the cell before the player, turned to the look. */
  private put(): boolean {
    const cell = this.putAt;
    if (!cell || this.p.story.climb.carry !== 'log') return true;
    this.room.placed = [...this.room.placed, { item: 'log', ...cell }];
    this.p.story.climb.carry = null;
    this.saved();
    this.p.log('room', 'log');
    return true;
  }

  /** The placed log nearest the player taken up again: carried, as from the pile. */
  private take(): boolean {
    const at = this.takeAt;
    if (at < 0 || this.p.story.climb.carry !== null) return true;
    this.room.placed = this.room.placed.filter((_, i) => i !== at);
    this.p.story.climb.carry = 'log';
    this.saved();
    return true;
  }

  private saved(): void {
    savePlaced(this.p.kv, this.room.placed);
    this.p.look?.setPlaced(this.room.placed);
  }

  /** The placed thing nearest the player within PUT_REACH, or -1. */
  private nearestPlaced(pl: Readonly<PlayerState>): number {
    let best = -1, bestD = PUT_REACH;
    this.room.placed.forEach((q, i) => {
      const w = cellToWorld(q.gx, q.gz), d = Math.hypot(w.x - pl.x, w.z - pl.z);
      if (d <= bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  }
}
