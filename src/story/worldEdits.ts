import type { TimePoint } from '../core/clock';
import { MID, N, cellIdx, cellXY, edgeCells, type Dir } from '../core/grid';
import { SECTORS, isYard } from '../core/sectors';
import { sideKey, type WallEdits } from '../core/wallEdits';
import type { World } from '../core/world';
import { absOf, buildTime, type DevSave } from './devlog';
import { inThreeAm } from './patches';
import { threeAmHoles } from './threeAm';
import { parseWallId, type WorldSave } from './worldSave';

// The world's edits now (beta stage 08): the dev's seals, the door tool's doors, the 03:00 holes and the pink stretch,
// as one WallEdits for the run (core/wallEdits). Pure: Game's world system sets the result on the run each step.

/** How many sides of the outer wall the pink stretch spans. */
export const PINK_SIDES = 3;

/** A side of the outer wall: its cell and the side facing out. */
export interface OuterSide {
  cell: number;
  side: Dir;
}

const pinkMemo = new Map<string, readonly OuterSide[]>();

/**
 * The pink stretch (spec §3.2): PINK_SIDES sides of the outer wall where it crosses the bearing of zone `zone`'s middle
 * (zone A north, then clockwise every 60°), where its S11 note `note.pink` hangs. Steps along the wall clear of the
 * `// TODO` cell. The same for a seed and a zone.
 */
export function pinkStretch(world: Pick<World, 'exit'>, zone: string): readonly OuterSide[] {
  const key = `${world.exit.cell}${world.exit.side}|${zone}`;
  const known = pinkMemo.get(key);
  if (known) return known;
  const z = Math.max(0, SECTORS.findIndex((s) => s.name === zone));
  const a = (z * 60 * Math.PI) / 180, dx = Math.sin(a), dz = -Math.cos(a), k = MID / Math.max(Math.abs(dx), Math.abs(dz));
  const clamp = (v: number): number => Math.min(N - 1, Math.max(0, Math.round(v)));
  let x = clamp(MID + dx * k), y = clamp(MID + dz * k);
  const ew = Math.abs(dx) >= Math.abs(dz);
  const side: Dir = ew ? (dx > 0 ? 'E' : 'W') : dz > 0 ? 'S' : 'N';
  // Along the wall: y for the east and west walls, x for the north and south; kept a cell clear of the corners.
  const lo = 1 + (PINK_SIDES >> 1), hi = N - 2 - (PINK_SIDES >> 1);
  const along = (v: number): number => Math.min(hi, Math.max(lo, v));
  if (ew) y = along(y);
  else x = along(x);
  const make = (): OuterSide[] => Array.from({ length: PINK_SIDES }, (_, i) => {
    const o = i - (PINK_SIDES >> 1);
    return { cell: ew ? cellIdx(x, y + o) : cellIdx(x + o, y), side };
  });
  let out = make();
  for (let tries = 0; tries < 8 && out.some((s) => s.cell === world.exit.cell && s.side === world.exit.side); tries++) {
    if (ew) y = along(y + PINK_SIDES);
    else x = along(x + PINK_SIDES);
    out = make();
  }
  const frozen = Object.freeze(out);
  pinkMemo.set(key, frozen);
  return frozen;
}

/** Whether the pink stretch flickers: the latest night's first build listed it as a known issue (`patch.pink`). */
export function pinkShown(dev: Pick<DevSave, 'notes'>): boolean {
  for (let i = dev.notes.length - 1; i >= 0; i--) {
    const n = dev.notes[i];
    if (n.build === 1) return n.lines.some((l) => l.id === 'patch.pink');
  }
  return false;
}

/** What the world's edits are made from. */
export interface WorldEditInput {
  world: World;
  save: Readonly<WorldSave>;
  dev: Pick<DevSave, 'tonight' | 'notes'>;
  tp: TimePoint;
  /** The pink stretch's zone (BetaLog.pinkZone, else story/patches defaultPinkZone). */
  pinkZone: string;
  /** S20: the set pieces' edits (story/setPieces fixedEdits: the Two Doors' doorways, the fixes' seals), from day 2. */
  pieces?: { readonly open: readonly number[]; readonly closed: readonly number[] };
  /** S20: the set pieces' live edits (beats/setPieces PieceRun): a doorway the dev seals in front of you. */
  live?: { readonly open: readonly number[]; readonly closed: readonly number[] };
}

const byNumber = (a: number, b: number): number => a - b;

/**
 * The edits now: the seals shut (but a seal failing at 03:00), the door-tool doors open, the 03:00 holes open, and the
 * pink stretch open from 03:00 to 05:00 every night. Sorted, so an unchanged world gives equal edits.
 */
export function worldEdits(i: WorldEditInput): WallEdits {
  const holes = threeAmHoles(i.dev, i.tp);
  const failing = new Set(holes.seals);
  const open = new Set(holes.edges), sides = new Set(holes.sides);
  for (const d of i.save.doors) {
    const w = parseWallId(d);
    if (!w) continue;
    if ('edge' in w) open.add(w.edge);
    else sides.add(sideKey(w.cell, w.side));
  }
  if (inThreeAm(i.tp)) for (const s of pinkStretch(i.world, i.pinkZone)) sides.add(sideKey(s.cell, s.side));
  const liveShut = new Set(i.live?.closed ?? []);
  for (const e of [...(i.pieces?.open ?? []), ...(i.live?.open ?? [])]) if (!liveShut.has(e)) open.add(e);
  const shut = new Set([...i.save.sealed.filter((e) => !failing.has(e) && !open.has(e)), ...liveShut, ...(i.pieces?.closed ?? [])]);
  return {
    open: [...open].sort(byNumber),
    closed: [...shut].sort(byNumber),
    sides: [...sides].sort(byNumber),
  };
}

/**
 * An open edge in the base's wall (one cell in the Yard, one out) whose outer cell lies north of the Yard: where the
 * Husks come in (§7.1: a climbed north wall fails at 03:00). The first such edge, else -1.
 */
export function baseHole(world: Pick<World, 'fixed'>, edits: WallEdits): number {
  for (const e of edits.open) {
    if (world.fixed[e] !== 1) continue;
    const [a, b] = edgeCells(e);
    if (isYard(a) === isYard(b)) continue;
    const out = isYard(a) ? b : a, inside = out === a ? b : a;
    if (cellXY(out)[1] < cellXY(inside)[1]) return e;
  }
  return -1;
}

/**
 * The white-model and missing-ring stretches the dev has textured (P2: "ADDED  Textures, outer ring"): every stretch
 * this pass's log has climbed onto (`texture`, its top's id the subject) with a build since that printed P2's line.
 * Their wall ids (story/worldSave), the oldest first; render/worldLooks lays the stone on them.
 */
export function texturedWalls(dev: Pick<DevSave, 'pass' | 'log' | 'notes'>): string[] {
  const p2 = dev.notes.filter((n) => n.lines.some((l) => l.rule === 'P2')).map((n) => buildTime(n.day, n.build));
  if (p2.length === 0) return [];
  const last = Math.max(...p2), out = new Set<string>();
  for (const e of dev.log) {
    if (e.p !== dev.pass || e.kind !== 'texture' || !e.subject || !parseWallId(e.subject)) continue;
    if (absOf(e.day, e.tp) < last) out.add(e.subject);
  }
  return [...out];
}
