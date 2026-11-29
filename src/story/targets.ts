import { worldToCell, type Dir } from '../core/grid';
import { isYard } from '../core/sectors';
import { npcDef, type NpcId } from '../people/cast';
import type { StoryCtx, StoryTarget } from './beat';
import type { MissionId } from './ids';
import { insideGate, nearestGate, type GateLine } from './sites';

// The places the story points the guide at (StoryHud.target): a gate, and someone to talk to in the Yard. Pure.

/** Each gate as the guide's where line names it. */
export const GATE_NAMES: Readonly<Record<Dir, string>> = { N: 'north gate', E: 'east gate', S: 'south gate', W: 'west gate' };

/** A gate is aimed at this far (m) inside its opening: in the Yard, through the gate. */
const GATE_IN = 2;

/** Gate `g`, aimed at just inside its opening. */
export function gateTarget(g: GateLine, mission?: MissionId): StoryTarget {
  const at = insideGate(g, GATE_IN);
  return { x: at.x, z: at.z, label: GATE_NAMES[g.gate], ...(mission === undefined ? {} : { mission }) };
}

/** The way home from `cell`: the gate nearest it as the crow flies (sites nearestGate). */
export const homeTarget = (cell: number, mission?: MissionId): StoryTarget => gateTarget(nearestGate(cell), mission);

/**
 * `id` to talk to for `mission`, where they stand now: only while they are on stage in the Yard, so the guide never
 * leads into the maze after someone. Null otherwise.
 */
export function personTarget(c: Pick<StoryCtx, 'poses'>, id: NpcId, mission: MissionId): StoryTarget | null {
  const p = c.poses.find((q) => q.id === id && q.onStage);
  if (!p) return null;
  const cell = worldToCell(p.x, p.z);
  return cell >= 0 && isYard(cell) ? { x: p.x, z: p.z, label: npcDef(id).name, mission } : null;
}
