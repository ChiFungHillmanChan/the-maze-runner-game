import { CONFIG } from '../config';
import { DIRS, SIDE_UNIT, cellCenter, edgeOfSide, neighbor, type Dir, type Walls } from '../core/grid';
import { segmentClear } from '../core/los';
import { bfsDistances } from '../core/pathfind';
import type { World } from '../core/world';
import type { DevSave } from './devlog';
import type { HeardView } from './heard';
import { pieceSites } from './setPieces';
import { BEHIND, NOTE_ORDER, S22, isKits, isMazeNote, type MazeNoteId } from './script/s22maze';

// Which note hangs where in the maze (S22; design docs/superpowers/specs/2026-12-27-maze-by-day-design.md). The places
// are the world's (core/placements placeNotes) and never change; the words are given out as the player comes near, in
// S22's order, so the notes read on from each other whichever way you walk. One nobody has read is let go again once the
// player is far off; one that was read stays where it was read (the dev log's `note` entries) and is met nowhere else in
// the game (story/heard, which a Reinstall leaves, as it leaves the dev's lines). Pure: the caller says where the player
// is, and logs what is read.

/** A wall this many steps off gets its words: before it can be seen, round the corner. */
export const GIVE_WITHIN = 9;
/** An unread note this many steps off is let go. */
export const KEEP_WITHIN = 14;
/** A bare wall in plain sight this near (m) stays bare: words never appear in front of you. */
const POP_NEAR = 34;
/** The most notes up at once: the view keeps this many (render/mazeNotes). */
export const MAX_UP = 8;
/** From this near (m), looked at, a note is read: also by whoever runs past one on a side wall (at 6 m that was not long enough). */
export const READ_WITHIN = 10;
/** Looked at from this near (m) it was seen, read or not: it stays on its wall (blind play, round 7: one text on two walls). */
export const SEEN_WITHIN = 24;

/** A note on its wall: where its middle is, and the way it faces, out from the wall. */
export interface HungNote {
  id: MazeNoteId;
  text: string;
  /** Kit's chalk; else the dev's comment. */
  chalk: boolean;
  cell: number;
  side: Dir;
  x: number;
  z: number;
  /** Out from the wall, as a unit step. */
  nx: number;
  nz: number;
}

/** The face of a wall, metres from its cell's centre. */
const FACE = CONFIG.CELL / 2 - CONFIG.WALL_T / 2;

/** Note `id` on `cell`'s side `side`, its paper `off` m out from the stone. */
export function hang(id: MazeNoteId, cell: number, side: Dir, off = 0.05): HungNote {
  const c = cellCenter(cell), [ux, uz] = SIDE_UNIT[side];
  return { id, text: S22[id], chalk: isKits(id), cell, side, x: c.x + ux * (FACE - off), z: c.z + uz * (FACE - off), nx: 0 - ux, nz: 0 - uz };
}

/** The notes read in this game, by the cell each hangs in, from the dev log: every pass's, since a text is met once a game. */
export function readNotes(dev: Pick<DevSave, 'log'>): Map<number, MazeNoteId> {
  const out = new Map<number, MazeNoteId>();
  for (const e of dev.log) {
    if (e.kind !== 'note' || e.subject === undefined || !isMazeNote(e.subject)) continue;
    const cell = Number(e.place);
    if (Number.isInteger(cell) && !out.has(cell)) out.set(cell, e.subject);
  }
  return out;
}

/** The note behind the button's wall, on the side you face as you come through, with the edge that must be open for it; or null in a maze with no button. */
export function behindNote(world: World): { note: HungNote; edge: number } | null {
  const s = pieceSites(world).find((p) => p.id === 'button');
  if (s?.passage === undefined) return null;
  // The button stands against the wall it opens, facing out of it: the way on is behind it.
  const side: Dir = Math.abs(Math.sin(s.yaw)) > 0.5 ? (Math.sin(s.yaw) > 0 ? 'W' : 'E') : Math.cos(s.yaw) > 0 ? 'S' : 'N';
  const first = neighbor(s.cell, side);
  // Straight on to the first wall that never moves, a few cells at most: it is read from the hole.
  for (let i = 0, cell = first; i < 4 && cell >= 0; i++) {
    const e = edgeOfSide(cell, side);
    if (e < 0) break;
    if (world.fixed[e] === 1) return { note: hang(BEHIND, cell, side, OFF_IVY), edge: s.passage };
    cell = neighbor(cell, side);
  }
  // Nothing ahead: on a wall beside the first cell in.
  const beside = DIRS.find((d) => d !== side && neighbor(first, d) !== s.cell && world.fixed[edgeOfSide(first, d)] === 1);
  return beside ? { note: hang(BEHIND, first, beside, OFF_IVY), edge: s.passage } : null;
}
/** Out past the ivy, which that wall may have: the dev's comments hang in the air anyway. */
const OFF_IVY = 0.45;

export class NoteTrail {
  /** The words given out and not read yet, by cell. */
  private given = new Map<number, MazeNoteId>();
  /** The cells of the given ones that were seen (keep). */
  private readonly seen = new Set<number>();
  private readonly read: Map<number, MazeNoteId>;
  private readonly spots: ReadonlyMap<number, Dir>;
  private readonly behind: ReturnType<typeof behindNote>;

  constructor(world: World, dev: Pick<DevSave, 'log'>, private readonly heard: HeardView) {
    this.read = readNotes(dev);
    this.behind = behindNote(world);
    // A set piece may have taken the cell, or opens the wall: its own words are enough there.
    const sites = pieceSites(world), cells = new Set(sites.map((p) => p.cell)), opens = new Set(sites.map((p) => p.passage));
    if (this.behind) cells.add(this.behind.note.cell);
    this.spots = new Map(world.notes.filter((n) => !cells.has(n.cell) && !opens.has(edgeOfSide(n.cell, n.side))).map((n) => [n.cell, n.side]));
  }

  /** The notes up round someone in `cell`, as the walls stand: the nearest MAX_UP. Asked when the cell changes. */
  near(cell: number, walls: Walls): readonly HungNote[] {
    if (cell < 0) return [];
    const d = bfsDistances(walls, [cell], KEEP_WITHIN), here = cellCenter(cell);
    for (const at of [...this.given.keys()]) if (d[at] < 0 && !this.seen.has(at)) this.given.delete(at);
    const used = new Set([...this.read.values(), ...this.given.values()]);
    const fresh = NOTE_ORDER.filter((id) => !used.has(id) && !this.heard.has(S22[id]));
    const close = [...this.spots.keys()].filter((c) => d[c] >= 0).sort((a, b) => d[a] - d[b] || a - b);
    for (const c of close) {
      if (fresh.length === 0) break;
      if (d[c] > GIVE_WITHIN || this.read.has(c) || this.given.has(c)) continue;
      const p = cellCenter(c);
      if (Math.hypot(p.x - here.x, p.z - here.z) < POP_NEAR && segmentClear(walls, here.x, here.z, p.x, p.z)) continue;
      this.given.set(c, fresh.shift()!);
    }
    const up: HungNote[] = [];
    const b = this.behind;
    if (b && walls[b.edge] === 0 && d[b.note.cell] >= 0) up.push(b.note);
    for (const c of close) {
      const id = this.read.get(c) ?? this.given.get(c);
      if (id !== undefined && up.length < MAX_UP) up.push(hang(id, c, this.spots.get(c)!));
    }
    return up;
  }

  /** `n` was seen, if not read: its words stay on that wall, and are given to no other. */
  keep(n: HungNote): void {
    if (this.given.get(n.cell) === n.id) this.seen.add(n.cell);
  }

  /** `n` was read now: it stays there. False when it had been read before. */
  take(n: HungNote): boolean {
    if (this.read.get(n.cell) === n.id) return false;
    this.given.delete(n.cell);
    this.read.set(n.cell, n.id);
    return true;
  }
}
