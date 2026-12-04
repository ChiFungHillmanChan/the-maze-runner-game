import { CELL_COUNT } from '../core/grid';
import { isWhole } from '../people/state';
import { STACK, type Stack } from './stacks';

// What the climb keeps in a run's save (beta stage 05), in two blocks. `climb`: where you are up (a top, how high,
// sitting), the stacks, the log in your hands and Mara's gloves; a rollback gives this morning's. `climbKept`: what
// outlives a rollback and Back to day 1 (game/carry DAY1_CARRY): the stack cap (P12: "for this seed forever"), the pass
// No Walls was reached in, and the dev's bench. Lenient readers: a damaged field takes its blank on its own.

export interface ClimbSave {
  /** On a top: where, the feet's height, and sitting. Null on the ground (a climb on a face is never saved). */
  up: { x: number; z: number; y: number; sit: boolean } | null;
  stacks: Stack[];
  carry: 'log' | null;
  gloves: boolean;
  /** The ladder step whose line Kit said last (beta 15a): said once, not again after a reload. None before her first. */
  kit?: number;
}

export interface ClimbKept {
  stackCap: boolean;
  /** The dev pass No Walls was reached in, -1 for none: the fifth fix answers once a pass. */
  nowallPass: number;
  /** The sunset bench the dev placed (P19): where, its seat's height. */
  bench: { x: number; z: number; y: number } | null;
  /** Beta stage 11: the dev pass No Walls' flat morning was shown in (story/noWalls); none before it. */
  flatPass?: number;
}

export const newClimb = (): ClimbSave => ({ up: null, stacks: [], carry: null, gloves: false });
export const newClimbKept = (): ClimbKept => ({ stackCap: false, nowallPass: -1, bench: null });

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
/** The world's half-width and then some: no saved place lies past it. */
const FAR = 400;
/** The ladder's steps (story/patches LADDER_STEPS): Kit's step is one of 0 to this. */
const KIT_STEPS = 5;

export function readClimb(raw: unknown): ClimbSave {
  const out = newClimb();
  if (!isObject(raw)) return out;
  const u = raw.up;
  if (isObject(u) && isNum(u.x, -FAR, FAR) && isNum(u.z, -FAR, FAR) && isNum(u.y, 0, 100)) out.up = { x: u.x, z: u.z, y: u.y, sit: u.sit === true };
  if (Array.isArray(raw.stacks)) {
    for (const s of raw.stacks) {
      if (out.stacks.length >= STACK.kept) break;
      if (isObject(s) && isWhole(s.cell, 0, CELL_COUNT - 1) && isWhole(s.n, 1, STACK.crash) && !out.stacks.some((k) => k.cell === s.cell)) out.stacks.push({ cell: s.cell, n: s.n });
    }
  }
  out.carry = raw.carry === 'log' ? 'log' : null;
  out.gloves = raw.gloves === true;
  if (isWhole(raw.kit, 0, KIT_STEPS)) out.kit = raw.kit;
  return out;
}

export function readClimbKept(raw: unknown): ClimbKept {
  const out = newClimbKept();
  if (!isObject(raw)) return out;
  out.stackCap = raw.stackCap === true;
  out.nowallPass = isWhole(raw.nowallPass, 0, 1_000_000) ? raw.nowallPass : -1;
  const b = raw.bench;
  if (isObject(b) && isNum(b.x, -FAR, FAR) && isNum(b.z, -FAR, FAR) && isNum(b.y, 0, 100)) out.bench = { x: b.x, z: b.z, y: b.y };
  if (isWhole(raw.flatPass, 0, 1_000_000)) out.flatPass = raw.flatPass;
  return out;
}

export function copyClimb(c: ClimbSave): ClimbSave {
  const out: ClimbSave = { up: c.up && { ...c.up }, stacks: c.stacks.map((s) => ({ ...s })), carry: c.carry, gloves: c.gloves };
  if (c.kit !== undefined) out.kit = c.kit;
  return out;
}

export function copyClimbKept(k: ClimbKept): ClimbKept {
  const out: ClimbKept = { stackCap: k.stackCap, nowallPass: k.nowallPass, bench: k.bench && { ...k.bench } };
  if (k.flatPass !== undefined) out.flatPass = k.flatPass;
  return out;
}
