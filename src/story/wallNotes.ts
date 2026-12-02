import { BASE_PROPS } from '../core/baseLayout';
import { DIRS, cellCenter, cellIdx, edgeCells, edgeCenterInto, edgeIsVertical, edgeOfSide, gridIndex, inBounds } from '../core/grid';
import type { World } from '../core/world';
import type { NameSource } from './huskNames';
import { S11, type NoteId } from './script/s11';
import { isWhite, wallTopY } from './tops';

// The three wall-top name notes (beta 15e, spec §8.5's second source for Ivo, Cass and Oren): a folded note on the wall
// top nearest each place the table names (above the Chart House, by the Ashen Reach statue, by the Mossdeep fountain),
// read from that top (stage 05's climb). Its words are the place's S11 note. Pure: the same three for a world.

export interface WallNote {
  source: Extract<NameSource, 'ivo.note' | 'cass.note' | 'oren.note'>;
  note: NoteId;
  text: string;
  /** The top's centre (the wall's edge), world metres. */
  x: number;
  z: number;
  /** Along the wall: 0 for a wall running north-south, a quarter turn for one running east-west. */
  yaw: number;
  /** The wall's two cells, for its top's height (story/tops wallTopY). */
  white: boolean;
}

/** Within this many metres of a note, standing on its top, you read it. */
export const NOTE_REACH = 1.5;
/**
 * How many rings of cells out from a place a wall is looked for: the yard has no maze walls inside it, so Ivo's (the
 * Chart House's) lies on the yard's own wall where it is nearest the Chart House, some 13 cells out.
 */
const SEARCH = 24;

/** The nearest wall that never moves to (x, z): the first ring of cells out that has one, and the ring past it. */
function nearestWall(world: Pick<World, 'fixed'>, x: number, z: number): number {
  const cx = gridIndex(x), cz = gridIndex(z), at = { x: 0, z: 0 };
  let best = -1, bestD = Infinity, foundAt = -1;
  for (let r = 0; r <= SEARCH && (foundAt < 0 || r <= foundAt + 1); r++) {
    for (let gz = cz - r; gz <= cz + r; gz++) {
      for (let gx = cx - r; gx <= cx + r; gx++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gz - cz)) !== r || !inBounds(gx, gz)) continue;
        const c = cellIdx(gx, gz);
        for (const d of DIRS) {
          const e = edgeOfSide(c, d);
          if (e < 0 || world.fixed[e] !== 1) continue;
          edgeCenterInto(e, at);
          const dd = (at.x - x) ** 2 + (at.z - z) ** 2;
          if (dd < bestD || (dd === bestD && e < best)) {
            best = e;
            bestD = dd;
          }
          if (foundAt < 0) foundAt = r;
        }
      }
    }
  }
  return best;
}

const memo = new WeakMap<object, readonly WallNote[]>();

/** The three notes for `world`, in plate order (Ivo, Cass, Oren). */
export function wallNotes(world: Pick<World, 'fixed' | 'landmarks'>): readonly WallNote[] {
  const kept = memo.get(world);
  if (kept) return kept;
  const landmark = (zone: number, kind: string): { x: number; z: number } => {
    const l = world.landmarks.find((m) => m.zone === zone && m.kind === kind) ?? world.landmarks.find((m) => m.zone === zone)!;
    return cellCenter(l.cell);
  };
  const chart = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
  const places: [WallNote['source'], NoteId, { x: number; z: number }][] = [
    ['ivo.note', 'note.ivo', { x: chart.x, z: chart.z }],
    ['cass.note', 'note.cass', landmark(0, 'statue')],
    ['oren.note', 'note.oren', landmark(1, 'fountain')],
  ];
  const out = places.flatMap(([source, note, at]): WallNote[] => {
    const e = nearestWall(world, at.x, at.z);
    if (e < 0) return [];
    const c = edgeCenterInto(e, { x: 0, z: 0 }), [a, b] = edgeCells(e);
    return [{ source, note, text: S11[note], x: c.x, z: c.z, yaw: edgeIsVertical(e) ? 0 : Math.PI / 2, white: isWhite(a, b) }];
  });
  memo.set(world, out);
  return out;
}

/** A note's height: its wall's top (raised once the ladder's first fix is in). */
export const noteY = (n: Pick<WallNote, 'white'>, raised: boolean): number => wallTopY(n.white, raised);
