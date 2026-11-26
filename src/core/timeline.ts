import { CONFIG } from '../config';
import type { TimePoint } from './clock';
import type { Walls } from './grid';
import { planThrough, type Layout } from './layout';
import { vaultOpensOn } from './rules';
import { wallsForState, type RunWalls } from './shiftWalls';
import type { Vault } from './vaults';

const WAVES = CONFIG.WAVE_TIMES.length;
/** Vault doors open with wave 2 and close with wave 3. */
const VAULT_OPEN_AT = CONFIG.WAVE_TIMES[1];
const VAULT_CLOSE_AT = CONFIG.WAVE_TIMES[2];

/**
 * A vault door or the core door blocks the way while its pose is above this, for the player's collision and the
 * Husks' paths alike. A door's top stands pose * WALL_H up, so this is CONFIG.DOORS.blockAbove metres of it (M1).
 */
export const DOOR_BLOCKS_ABOVE = CONFIG.DOORS.blockAbove / CONFIG.WALL_H;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/** Index into `layout.states` in force at `tp`. Walls step at a wave's start; the slide is cosmetic. */
export function stateIndexAt(tp: TimePoint): number {
  const before = (tp.day - 1) * WAVES;
  switch (tp.phase) {
    case 'day':
    case 'dusk':
      return before;
    case 'night':
      return before + CONFIG.WAVE_TIMES.filter((at) => at <= tp.t).length;
    case 'dawn':
      return tp.day * WAVES;
  }
}

/** Per shift wall, 0..1 from edges[0] to edges[1]. Walls a wave changes ease over SHIFT_DURATION. */
export function shiftPoseAt(layout: Layout, tp: TimePoint): Float32Array {
  planThrough(layout, tp.day);
  const k = stateIndexAt(tp);
  const to = layout.states[k];
  const pose = Float32Array.from(to);
  const wave = tp.phase === 'night' ? k - (tp.day - 1) * WAVES : 0;
  if (wave === 0) return pose;
  const u = (tp.t - CONFIG.WAVE_TIMES[wave - 1]) / CONFIG.SHIFT_DURATION;
  if (u >= 1) return pose;
  const from = layout.states[k - 1];
  const eased = smoothstep(clamp01(u));
  // Only walls in shiftedSectors[k] can differ between k-1 and k, so every other wall holds its state.
  for (const sw of layout.shiftWalls) {
    const a = from[sw.id], b = to[sw.id];
    if (a !== b) pose[sw.id] = a + (b - a) * eased;
  }
  return pose;
}

/**
 * 0 = open. Gates close over the last GATE_CLOSE s of dusk, stay shut all night and reopen over the start of dawn,
 * every night without end.
 */
export function gatePoseAt(tp: TimePoint): number {
  switch (tp.phase) {
    case 'day':
      return 0;
    case 'dusk':
      return clamp01((tp.t - (CONFIG.DUSK - CONFIG.GATE_CLOSE)) / CONFIG.GATE_CLOSE);
    case 'night':
      return 1;
    case 'dawn':
      return 1 - clamp01(tp.t / CONFIG.GATE_CLOSE);
  }
}

const isVaultNight = (vault: Vault, tp: TimePoint): boolean => tp.phase === 'night' && vaultOpensOn(vault, tp.day);

/** 1 = closed. On a vault night the door opens over VAULT_DOOR_TIME from wave 2 and closes likewise from wave 3. */
export function vaultDoorPoseAt(vault: Vault, tp: TimePoint): number {
  if (!isVaultNight(vault, tp)) return 1;
  if (tp.t < VAULT_CLOSE_AT) return 1 - clamp01((tp.t - VAULT_OPEN_AT) / CONFIG.VAULT_DOOR_TIME);
  return clamp01((tp.t - VAULT_CLOSE_AT) / CONFIG.VAULT_DOOR_TIME);
}

/**
 * 1 = closed. The core door stands shut until the run opens it (`openedAt` null), then sinks over SEALED.doorTime real
 * seconds from `openedAt` and stays open. Both times are the same real-seconds clock, so debug jumps and sleep never
 * move it.
 */
export function coreDoorPoseAt(openedAt: number | null, now: number): number {
  if (openedAt === null) return 1;
  return 1 - clamp01((now - openedAt) / CONFIG.SEALED.doorTime);
}

/** True from VAULT_WARN s before the door starts closing until it has shut. */
export function vaultWarningAt(vault: Vault, tp: TimePoint): boolean {
  return isVaultNight(vault, tp) && tp.t >= VAULT_CLOSE_AT - CONFIG.VAULT_WARN && tp.t < VAULT_CLOSE_AT + CONFIG.VAULT_DOOR_TIME;
}

/** Bit i is set while vault i's door is down to DOOR_BLOCKS_ABOVE: open to the player and to the Husks' paths. */
export function openVaultsAt(layout: Layout, tp: TimePoint): number {
  let bits = 0;
  layout.vaults.forEach((v, i) => {
    if (vaultDoorPoseAt(v, tp) <= DOOR_BLOCKS_ABOVE) bits |= 1 << i;
  });
  return bits;
}

/**
 * Logical walls at `tp`: gates count as closed from pose 0.5, and a vault as open only while its door is down to
 * DOOR_BLOCKS_ABOVE, as the player finds it (M11). A shift wall that is mid-slide blocks both of its edges, so
 * nothing passes where it still stands. `run` is the run's own (RunState): the core door is open once it has opened it.
 */
export function wallsAt(layout: Layout, tp: TimePoint, run: Readonly<RunWalls>): Walls {
  planThrough(layout, tp.day);
  const open = openVaultsAt(layout, tp);
  const openVaults = layout.vaults.flatMap((_, i) => (((open >> i) & 1) === 1 ? [i] : []));
  const walls = wallsForState(layout, layout.states[stateIndexAt(tp)], { gatesClosed: gatePoseAt(tp) >= 0.5, openVaults, coreDoorOpen: run.coreDoorOpen });
  const pose = shiftPoseAt(layout, tp);
  for (const sw of layout.shiftWalls) {
    if (pose[sw.id] > 0 && pose[sw.id] < 1) for (const e of sw.edges) walls[e] = 1;
  }
  return walls;
}
