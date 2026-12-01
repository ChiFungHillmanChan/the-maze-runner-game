import { CELL_COUNT, DIRS, EDGE_COUNT, type Dir } from '../core/grid';
import { LAST_DAY, isWhole } from '../people/state';

// What the world keeps in a save (beta stage 08, spec §3.2, §10.2): the shortcuts the dev sealed (P3), the door-tool
// doors standing until the next build (P8), the door tool in your hands, and the night Husks came in through the base
// north wall (Rook's line the next morning). A block of the story's (StorySave.world), read leniently.

/** A wall the door tool cut, by its top's id (story/tops): `e<edge>` a wall of the grid, `b<cell><side>` the outer wall. */
export type WallId = string;

export interface WorldSave {
  /** Edges the dev sealed (P3), in the order sealed; each was a shortcut with a way round it. */
  sealed: number[];
  /** The door-tool doors standing, until the next build. */
  doors: WallId[];
  /** The door tool is yours (vault 2). */
  tool: boolean;
  /** The night (by its day) Husks came in through the base north wall, and whether Rook has said so since. */
  raid: { day: number; said: boolean } | null;
}

/** The most seals a save keeps: past this the oldest give way. */
export const MAX_SEALS = 64;
/** The most doors standing at once. */
export const MAX_DOORS = 16;

export function newWorldSave(): WorldSave {
  return { sealed: [], doors: [], tool: false, raid: null };
}

/** A wall id's parts, or null: `e<edge>` with an edge on the grid, `b<cell><side>` with a cell on it and a side. */
export function parseWallId(id: string): { edge: number } | { cell: number; side: Dir } | null {
  const e = /^e(\d{1,6})$/.exec(id);
  if (e) {
    const edge = Number(e[1]);
    return edge < EDGE_COUNT ? { edge } : null;
  }
  const b = /^b(\d{1,6})([NESW])$/.exec(id);
  if (b) {
    const cell = Number(b[1]);
    return cell < CELL_COUNT && (DIRS as readonly string[]).includes(b[2]) ? { cell, side: b[2] as Dir } : null;
  }
  return null;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A saved block, never a reason to refuse a save: anything damaged takes its blank value on its own. */
export function readWorldSave(raw: unknown): WorldSave {
  const out = newWorldSave();
  if (!isObject(raw)) return out;
  if (Array.isArray(raw.sealed)) {
    const seen = new Set<number>();
    for (const e of raw.sealed) if (isWhole(e, 0, EDGE_COUNT - 1) && !seen.has(e)) seen.add(e);
    out.sealed = [...seen].slice(-MAX_SEALS);
  }
  if (Array.isArray(raw.doors)) {
    out.doors = [...new Set(raw.doors.filter((d): d is string => typeof d === 'string' && parseWallId(d) !== null))].slice(-MAX_DOORS);
  }
  out.tool = raw.tool === true;
  const r = raw.raid;
  out.raid = isObject(r) && isWhole(r.day, 1, LAST_DAY) && typeof r.said === 'boolean' ? { day: r.day, said: r.said } : null;
  return out;
}

export function copyWorldSave(w: WorldSave): WorldSave {
  return { sealed: [...w.sealed], doors: [...w.doors], tool: w.tool, raid: w.raid && { ...w.raid } };
}
