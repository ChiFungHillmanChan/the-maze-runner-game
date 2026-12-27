import { CONFIG } from '../config';
import type { TimePoint } from './clock';
import type { Dir, Walls } from './grid';
import { planThrough, type Layout } from './layout';
import { vaultOpensOn } from './rules';
import { wallsForState, type RunWalls } from './shiftWalls';
import { vaultStart, type Vault } from './vaults';
import { applyEdits } from './wallEdits';

const WAVES = CONFIG.WAVE_TIMES.length;
/** Vault doors open with wave 2 and close with wave 3. */
const VAULT_CLOSE_AT = CONFIG.WAVE_TIMES[2];

/**
 * A vault door or the core door blocks the way while its pose is above this, for the player's collision and the
 * Husks' paths alike. A door's top stands pose * WALL_H up, so this is CONFIG.DOORS.blockAbove metres of it (M1).
 */
export const DOOR_BLOCKS_ABOVE = CONFIG.DOORS.blockAbove / CONFIG.WALL_H;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/** Index into `layout.states` in force at `tp`. The new state is known at take-off. Both edges block until lock. */
export function stateIndexAt(tp: TimePoint): number {
  const before = (tp.day - 1) * WAVES;
  switch (tp.phase) {
    case 'day':
    case 'dusk':
      return before;
    case 'night':
      for (let i = WAVES - 1; i >= 0; --i) if (tp.t >= CONFIG.WAVE_TIMES[i]) return before + i + 1;
      return before;
    case 'dawn':
      return tp.day * WAVES;
  }
}

/** Destination state of the current slide, including its first instant and excluding lock. */
export function activeShift(tp: TimePoint): number {
  if (tp.phase !== 'night') return -1;
  const k = stateIndexAt(tp);
  const i = k - (tp.day - 1) * WAVES - 1;
  return i >= 0 && tp.t < CONFIG.WAVE_TIMES[i] + CONFIG.SHIFT_DURATION ? k : -1;
}

/** The map and paths must see the start AND the end of a wave, even between regular refreshes. */
export function wallEpoch(tp: TimePoint, held = false): number {
  return stateIndexAt(tp) * 4 + (activeShift(tp) > 0 ? 2 : 0) + Number(gatePoseAt(tp, held) >= 0.5);
}

const changes = new WeakMap<Layout, Map<number, readonly number[]>>();
/** Planned states are append-only. Cache a small window, including the next wave's warning. */
export function shiftingIds(layout: Layout, k: number): readonly number[] {
  if (k < 1) return [];
  let recent = changes.get(layout);
  if (!recent) changes.set(layout, recent = new Map());
  const known = recent.get(k);
  if (known) return known;
  planThrough(layout, Math.ceil(k / WAVES));
  const from = layout.states[k - 1], to = layout.states[k], ids: number[] = [];
  for (let i = 0; i < to.length; i++) if (from[i] !== to[i]) ids.push(i);
  if (recent.size >= 6) recent.delete(recent.keys().next().value!);
  recent.set(k, Object.freeze(ids));
  return ids;
}

const snapshots = new WeakMap<Layout, { k: number; elapsed: number; pose: Float32Array }>();
/**
 * Read-only snapshot shared by collision, top support and rendering. Key by values because the
 * clock can advance in place. Never recycle a previous buffer underneath a rider.
 */
export function shiftPoseAt(layout: Layout, tp: TimePoint): Float32Array {
  planThrough(layout, tp.day);
  const k = stateIndexAt(tp), active = activeShift(tp);
  const elapsed = active < 0 ? -1 : tp.t - CONFIG.WAVE_TIMES[(active - 1) % WAVES];
  const last = snapshots.get(layout);
  if (last && last.k === k && last.elapsed === elapsed) return last.pose;
  const to = layout.states[k], pose = new Float32Array(to);
  if (active > 0) {
    const eased = smoothstep(clamp01(elapsed / CONFIG.SHIFT_DURATION));
    const from = layout.states[k - 1];
    for (const id of shiftingIds(layout, k)) pose[id] = from[id] + (to[id] - from[id]) * eased;
  }
  snapshots.set(layout, { k, elapsed, pose });
  return pose;
}

/**
 * 0 = open. Gates close over the last GATE_CLOSE s of dusk, stay shut all night and reopen over the start of dawn,
 * every night without end. `held` (RunWalls.gatesHeld) keeps them open at every hour.
 */
export function gatePoseAt(tp: TimePoint, held = false): number {
  if (held) return 0;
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

/** The north gate's hand pose (beta 15d, BaseMaze.northHand): 0 when the wheel was never turned. */
const handOf = (layout: Pick<Layout, 'base'>): number => layout.base.northHand ?? 0;

/**
 * Gate `d`'s pose at `tp`: gatePoseAt's, except the north gate, which the wheel beside it may shut by day (beta 15d,
 * TODO 2a): the further shut of the hand's and the clock's.
 */
export function gatePoseOf(layout: Pick<Layout, 'base'>, d: Dir, tp: TimePoint, held = false): number {
  const clock = gatePoseAt(tp, held);
  return d === 'N' ? Math.max(clock, handOf(layout)) : clock;
}

const isVaultNight = (vault: Vault, tp: TimePoint): boolean => tp.phase === 'night' && vaultOpensOn(vault, tp.day);

/**
 * 1 = closed. On a vault night the door opens over VAULT_DOOR_TIME from wave 2 and closes likewise from wave 3. A
 * patched window (Vault.window, P9: beta 15d) opens it later, the close unchanged.
 */
export function vaultDoorPoseAt(vault: Vault, tp: TimePoint): number {
  if (!isVaultNight(vault, tp)) return 1;
  const openAt = vaultStart(vault);
  if (tp.t < VAULT_CLOSE_AT) return 1 - clamp01((tp.t - openAt) / CONFIG.VAULT_DOOR_TIME);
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

/** Night `night`'s lock edges, ascending, planned through that night if need be; [] before night 1. */
export function locksOfNight(layout: Layout, night: number): readonly number[] {
  if (night < 1) return [];
  planThrough(layout, night);
  return layout.locks[night];
}

/** How a night's locks change at its nightfall; see lockChanges. */
interface LockChanges {
  readonly rising: readonly number[];
  readonly sinking: readonly number[];
  readonly held: readonly number[];
}

/** What depends only on (layout, night): the changes, and every edge that can show that night, ascending. */
interface NightLocks {
  changes: LockChanges;
  edges: readonly number[];
}

/** Per layout, the last few nights' NightLocks, oldest first: locksAt and lockPoseAt run every frame, in one night. */
const NIGHT_LOCKS = new WeakMap<Layout, Map<number, NightLocks>>();
const NIGHT_LOCKS_KEPT = 4;

function nightLocks(layout: Layout, night: number): NightLocks {
  let nights = NIGHT_LOCKS.get(layout);
  if (!nights) NIGHT_LOCKS.set(layout, (nights = new Map()));
  const known = nights.get(night);
  if (known) return known;
  const tonight = locksOfNight(layout, night), before = locksOfNight(layout, night - 1);
  const made: NightLocks = {
    changes: Object.freeze({
      rising: Object.freeze(tonight.filter((e) => !before.includes(e))),
      sinking: Object.freeze(before.filter((e) => !tonight.includes(e))),
      held: Object.freeze(tonight.filter((e) => before.includes(e))),
    }),
    edges: Object.freeze([...new Set([...before, ...tonight])].sort((a, b) => a - b)),
  };
  if (nights.size >= NIGHT_LOCKS_KEPT) nights.delete(nights.keys().next().value!);
  nights.set(night, made);
  return made;
}

/**
 * How night `night`'s locks change at its nightfall, each list ascending: `rising` locks it alone, `sinking` the night
 * before's that it lets go, and `held` both nights', which stay up. Memoised per layout and night, and frozen: the same
 * object comes back for the same night.
 */
export function lockChanges(layout: Layout, night: number): LockChanges {
  return nightLocks(layout, night).changes;
}

/**
 * 0 = down in the floor, 1 = up across its passage. A lock rises with wave 1 of its night, over SHIFT_DURATION with the
 * shift walls' easing, and holds until the next nightfall, when it sinks the same way unless that night locks it again.
 * By day and at dusk of day d the locks of night d − 1 stand; at dawn, those of night d.
 *
 * At a nightfall a sinking lock and a rising one can both stand above DOOR_BLOCKS_ABOVE at once, for about 7.8 s in
 * about 4% of nightfalls (ruling P3-PF18): the overlap is left as it is.
 */
export function lockPoseAt(layout: Layout, edge: number, tp: TimePoint): number {
  switch (tp.phase) {
    case 'day':
    case 'dusk':
      return locksOfNight(layout, tp.day - 1).includes(edge) ? 1 : 0;
    case 'dawn':
      return locksOfNight(layout, tp.day).includes(edge) ? 1 : 0;
    case 'night': {
      const { rising, sinking, held } = lockChanges(layout, tp.day);
      const u = smoothstep(clamp01((tp.t - CONFIG.WAVE_TIMES[0]) / CONFIG.SHIFT_DURATION));
      if (held.includes(edge)) return 1;
      if (rising.includes(edge)) return u;
      if (sinking.includes(edge)) return 1 - u;
      return 0;
    }
  }
}

/** Every lock edge with a pose above 0 at `tp`, in edge order: last night's and tonight's are the only ones that can be. */
export function locksAt(layout: Layout, tp: TimePoint): { edge: number; pose: number }[] {
  const out: { edge: number; pose: number }[] = [];
  for (const edge of nightLocks(layout, tp.day).edges) {
    const pose = lockPoseAt(layout, edge, tp);
    if (pose > 0) out.push({ edge, pose });
  }
  return out;
}

/** The edges of the locks standing above DOOR_BLOCKS_ABOVE at `tp`, ascending: the ones that block the way. */
function blockingLocksAt(layout: Layout, tp: TimePoint): number[] {
  return locksAt(layout, tp).flatMap(({ edge, pose }) => (pose > DOOR_BLOCKS_ABOVE ? [edge] : []));
}

/** True from VAULT_WARN s before the door starts closing until it has shut. */
export function vaultWarningAt(vault: Vault, tp: TimePoint): boolean {
  return isVaultNight(vault, tp) && tp.t >= VAULT_CLOSE_AT - CONFIG.VAULT_WARN && tp.t < VAULT_CLOSE_AT + CONFIG.VAULT_DOOR_TIME;
}

/** Bit i is set while vault i's door is down to DOOR_BLOCKS_ABOVE: open to the player and to the Husks' paths. */
export function openVaultsAt(layout: Layout, tp: TimePoint): number {
  let bits = 0;
  for (let i = 0; i < layout.vaults.length; i++) if (vaultDoorPoseAt(layout.vaults[i], tp) <= DOOR_BLOCKS_ABOVE) bits |= 1 << i;
  return bits;
}

/** From this far into the night no lock is moving: tonight's have risen and last night's have sunk (lockPoseAt). */
const LOCKS_SETTLED_AT = CONFIG.WAVE_TIMES[0] + CONFIG.SHIFT_DURATION;

/**
 * blockingKey's last answer and what it came from. The blocking locks change only with the layout, the day and the
 * phase, except over the first SHIFT_DURATION s of a night, when they rise and sink; `locksFor` is null when the
 * `locks` held were worked out over those seconds, which are never reused.
 */
const keyMemo = {
  locksFor: null as { layout: Layout; day: number; phase: TimePoint['phase'] } | null,
  locks: '',
  vaults: -1,
  held: false,
  /** The north gate shut by hand (beta 15d): its edge blocks from pose 0.5 as the clock's gates do. */
  hand: false,
  key: '',
};

/**
 * A key that changes on the frame a vault door or a lock crosses DOOR_BLOCKS_ABOVE, and only then: openVaultsAt's bits
 * and the edges of the locks that block. The wall tick keys on it, so the map and the Husks' paths never lag a door
 * or a lock the player already bumps into (P3-PF17). It is asked for every frame, so while nothing can change it,
 * the last answer is given again (keyMemo) without working the locks out or making a new string. `held` is the run's
 * RunWalls.gatesHeld: the key changes on the frame the story holds the gates or lets them go (Task 16).
 */
export function blockingKey(layout: Layout, tp: TimePoint, held = false): string {
  const m = keyMemo;
  const settled = tp.phase !== 'night' || tp.t >= LOCKS_SETTLED_AT;
  const known = settled && m.locksFor?.layout === layout && m.locksFor.day === tp.day && m.locksFor.phase === tp.phase;
  if (!known) {
    const locks = blockingLocksAt(layout, tp).join(',');
    if (locks !== m.locks) m.vaults = -1; // the key below is made afresh
    m.locks = locks;
    m.locksFor = settled ? { layout, day: tp.day, phase: tp.phase } : null;
  }
  const vaults = openVaultsAt(layout, tp);
  const hand = handOf(layout) >= 0.5;
  if (vaults !== m.vaults || held !== m.held || hand !== m.hand) {
    m.vaults = vaults;
    m.held = held;
    m.hand = hand;
    m.key = `${vaults}:${m.locks}${held ? ':held' : ''}${hand ? ':hand' : ''}`;
  }
  return m.key;
}

/**
 * Logical walls at `tp`: gates count as closed from pose 0.5, and a vault as open only while its door is down to
 * DOOR_BLOCKS_ABOVE, as the player finds it (M11); a lock blocks while it stands above DOOR_BLOCKS_ABOVE, as the doors
 * do. A shift wall that is mid-slide blocks both of its edges, so nothing passes where it still stands. `run` is the
 * run's own (RunState): the core door is open once it has opened it, and the gates stay open while it holds them
 * (gatesHeld), which leaves the locks, vault doors and shift walls as they were.
 */
export function wallsAt(layout: Layout, tp: TimePoint, run: Readonly<RunWalls>): Walls {
  planThrough(layout, tp.day);
  const open = openVaultsAt(layout, tp);
  const openVaults = layout.vaults.flatMap((_, i) => (((open >> i) & 1) === 1 ? [i] : []));
  const locks = blockingLocksAt(layout, tp);
  const opts = { gatesClosed: gatePoseAt(tp, run.gatesHeld) >= 0.5, openVaults, coreDoorOpen: run.coreDoorOpen, locks, edits: run.edits };
  const walls = wallsForState(layout, layout.states[stateIndexAt(tp)], opts);
  // Pose rounds to a whole number at either end. Use time, never a Float32 equality, for passability.
  const active = activeShift(tp);
  if (active > 0) for (const id of shiftingIds(layout, active)) {
    for (const e of layout.shiftWalls[id].edges) walls[e] = 1;
  }
  if (handOf(layout) >= 0.5) walls[layout.base.gateEdges.N] = 1; // beta 15d: the north gate shut by hand
  return applyEdits(walls, run.edits);
}

const kept = new WeakMap<Layout, { key: string; epoch: number; core: boolean; edits: RunWalls['edits']; walls: Walls }>();

/**
 * wallsAt, kept until something that makes it changes (perf, 2026-12-27): a door, a lock or a gate past half way
 * (blockingKey), a wave's start and end (wallEpoch), the core door, or the run's edits, which are replaced and never
 * written into (game/worldSystem). For whoever asks at every step, as the climb does of the wall in front of you: each
 * wallsAt is a new copy of the whole edge array, about 48 kB. The same array every time, so it is only ever read.
 */
export function wallsNow(layout: Layout, tp: TimePoint, run: Readonly<RunWalls>): Walls {
  const held = run.gatesHeld === true, key = blockingKey(layout, tp, held), epoch = wallEpoch(tp, held);
  const k = kept.get(layout);
  if (k && k.key === key && k.epoch === epoch && k.core === run.coreDoorOpen && k.edits === run.edits) return k.walls;
  const walls = wallsAt(layout, tp, run);
  kept.set(layout, { key, epoch, core: run.coreDoorOpen, edits: run.edits, walls });
  return walls;
}
