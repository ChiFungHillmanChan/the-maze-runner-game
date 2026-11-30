import { CELL_COUNT, worldToCell, type Dir } from '../core/grid';
import { isYard } from '../core/sectors';
import { npcDef, type NpcId } from '../people/cast';
import type { StoryCtx, StoryTarget } from './beat';
import type { MissionId } from './ids';
import { insideGate, nearestGate, type GateLine } from './sites';

// The places the story points the guide at (StoryHud.target): a gate, and someone to talk to in the Yard. Pure. A beat
// keeps a target of its own (targetSlot), made once, and has these write the place into it at each step, so a story step
// makes no new one: the guide copies what it reads of it (game/guide), and nothing holds on to it from step to step.

/** Each gate as the guide's where line names it. */
export const GATE_NAMES: Readonly<Record<Dir, string>> = { N: 'north gate', E: 'east gate', S: 'south gate', W: 'west gate' };

/** A gate is aimed at this far (m) inside its opening: in the Yard, through the gate. */
const GATE_IN = 2;

/** Each gate's aim, just inside its opening, and the gate nearest each cell: each worked out once, at its first ask. */
const GATE_AT: Partial<Record<Dir, { readonly x: number; readonly z: number }>> = {};
const NEAREST: (GateLine | undefined)[] = new Array<GateLine | undefined>(CELL_COUNT);

/** A target for a beat to keep (for `mission` when given) and have written afresh at each step: made once, at the beat's making. */
export const targetSlot = (mission?: MissionId): StoryTarget =>
  mission === undefined ? { x: 0, z: 0, label: '' } : { x: 0, z: 0, label: '', mission };

/** Writes a place, (x, z) called `label`, into `out` (a targetSlot: its mission stays as it was) and returns it. */
export function aim(out: StoryTarget, x: number, z: number, label: string): StoryTarget {
  out.x = x;
  out.z = z;
  out.label = label;
  return out;
}

/** Gate `g`, aimed at just inside its opening: written into `out`, or into a new target with no mission. */
export function gateTarget(g: GateLine, out: StoryTarget = targetSlot()): StoryTarget {
  const at = (GATE_AT[g.gate] ??= insideGate(g, GATE_IN));
  return aim(out, at.x, at.z, GATE_NAMES[g.gate]);
}

/** The way home from `cell`: the gate nearest it as the crow flies (sites nearestGate), as gateTarget writes it. */
export const homeTarget = (cell: number, out: StoryTarget = targetSlot()): StoryTarget =>
  gateTarget(cell >= 0 && cell < CELL_COUNT ? (NEAREST[cell] ??= nearestGate(cell)) : nearestGate(cell), out);

/**
 * `id` to talk to, where they stand now, written into `out` (the slot of the mission they are talked to for): only while
 * they are on stage in the Yard, so the guide never leads into the maze after someone. Null otherwise.
 */
export function personTarget(c: Pick<StoryCtx, 'poses'>, id: NpcId, out: StoryTarget): StoryTarget | null {
  const poses = c.poses;
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    if (p.id !== id || !p.onStage) continue;
    const cell = worldToCell(p.x, p.z);
    return cell >= 0 && isYard(cell) ? aim(out, p.x, p.z, npcDef(id).name) : null;
  }
  return null;
}
