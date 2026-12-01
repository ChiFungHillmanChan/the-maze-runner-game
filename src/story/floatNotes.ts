import { CONFIG } from '../config';
import { BASE_PROPS } from '../core/baseLayout';
import { MID, cellCenter, cellIdx } from '../core/grid';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import type { World } from '../core/world';
import { defaultPinkZone } from './patches';
import { S11, type NoteId } from './script/s11';
import { gateLines } from './sites';
import { WHITE_RING } from './tops';

// Where the floating dev notes hang (beta spec §9.4, script S11): in the air over what each is about, seen only from a
// wall top (Game shows them only while the story holds you up there). Each faces the base's centre, so the notes over
// the maze read from the tops round it. The bench's note waits for the bench (after day 3), and the TODO cell's for The
// First Game. Pure: the same notes for a seed, in S11's order; render/floatNotes draws them.

export interface FloatNote {
  id: NoteId;
  text: string;
  x: number;
  y: number;
  z: number;
  /** Pink: the pink stretch's note, in the dev's pink; the rest in the dev's cream. */
  pink: boolean;
}

const C = CONFIG.CELL, ABOVE = CONFIG.WALL_H + 6;
/** The base's prop of `kind`, as a place. */
const baseProp = (kind: string): { x: number; z: number } => {
  const p = BASE_PROPS.find((b) => b.kind === kind)!;
  return { x: p.x, z: p.z };
};
/** The point `ring` cells out from the centre on compass bearing `deg` (0 north, clockwise), on the square ring. */
function onRing(ring: number, deg: number): { x: number; z: number } {
  const a = (deg * Math.PI) / 180, dx = Math.sin(a), dz = -Math.cos(a), k = ring / Math.max(Math.abs(dx), Math.abs(dz));
  return { x: dx * k * C, z: dz * k * C };
}

/**
 * The notes for `world`: `bench` where the dev's sunset bench stands (null before it), `first` once The First Game has
 * been reached (the note on the `// TODO` cell).
 */
export function floatNotes(world: World, seed: number, bench: { x: number; z: number; y: number } | null, first: boolean): FloatNote[] {
  const rng = rngFor(seed, 'notes');
  const landmark = (zone: number, kind: string): { x: number; z: number } => {
    const l = world.landmarks.find((m) => m.zone === zone && m.kind === kind) ?? world.landmarks.find((m) => m.zone === zone)!;
    return cellCenter(l.cell);
  };
  const zoneAt = (name: string): number => Math.max(0, SECTORS.findIndex((s) => s.name === name));
  const exit = cellCenter(world.exit.cell), gate = gateLines()[0];
  const junction = cellCenter(cellIdx(MID + 20 + rng.int(10), MID - 20 - rng.int(10)));
  const places: Partial<Record<NoteId, { x: number; y: number; z: number }>> = {
    'note.cass': { ...landmark(0, 'statue'), y: ABOVE },
    'note.oren': { ...landmark(1, 'fountain'), y: ABOVE },
    'note.ivo': { ...baseProp('chartHouse'), y: ABOVE - 3 },
    'note.exit': { x: exit.x, z: exit.z, y: ABOVE },
    'note.pink': { ...onRing(MID - 0.5, zoneAt(defaultPinkZone(seed)) * 60), y: ABOVE },
    'note.sky': { x: 0, z: 0, y: 90 },
    'note.trees': { ...onRing(45, rng.int(360)), y: ABOVE - 4 },
    'note.base': { x: gate.x, z: gate.z, y: ABOVE },
    'note.lift': { x: 0, z: 0, y: ABOVE },
    'note.walls': { x: junction.x + C / 2, z: junction.z + C / 2, y: ABOVE },
    'note.eat': { ...baseProp('cookhouse'), y: ABOVE - 3 },
    'note.white': { ...onRing(WHITE_RING + 8, rng.int(360)), y: ABOVE },
    'note.gray': { ...onRing(MID + 6, rng.int(360)), y: ABOVE - 4 },
  };
  if (bench) places['note.bench'] = { x: bench.x, z: bench.z, y: bench.y + 2.2 };
  if (first) places['note.first'] = { x: exit.x, z: exit.z, y: 3 };
  return (Object.keys(S11) as NoteId[]).flatMap((id) => {
    const at = places[id];
    return at ? [{ id, text: S11[id], x: at.x, y: at.y, z: at.z, pink: id === 'note.pink' }] : [];
  });
}
