import { BASE_BREAKABLES, BREAK_RULES, brokeFlag, canBreak, clearBroken, type Breakable, type Breaker, type Flags } from './breakables';
import { castIndex, npcDef, type NpcId } from './cast';
import { seenBy, type Cover } from './cover';
import { aliveOn, arrived, isAlive } from './lives';
import type { Activity, NpcPose } from './routine';
import { applyTrust, setFlag, type PeopleSave, type PeopleState } from './state';
import { segmentClear } from './walkGraph';

// The rules of breaking (spec 11.1, the plan's Decisions 7-15): how strikes count, who sees a break, what it costs in
// trust and what the toast says, who can be asked to swing an axe, what a ram hits, and Ewan's mend at dawn. Pure: the
// run system (game/breaks) calls these with its own poses, cover and clock.

// ---- strikes ----

/** Seconds after the last counted strike before another counts. */
export const STRIKE_GAP = 0.3;
/** Seconds without a strike before the count starts again. */
export const STRIKE_FORGET = 8;

/** The strikes counted at one piece: its id (null before the first), how many, and when the last counted one landed. */
export interface StrikeCount {
  id: string | null;
  hits: number;
  at: number;
}

export const newStrikes = (): StrikeCount => ({ id: null, hits: 0, at: -Infinity });

/**
 * A strike at `id` at `now` s. It counts STRIKE_GAP or more after the last counted one; another id, or STRIKE_FORGET s
 * without one, starts the count at 1. True on the `need`th, which leaves the count at nothing for the next piece.
 */
export function strike(c: StrikeCount, id: string, now: number, need: number): boolean {
  if (c.id !== id || now - c.at > STRIKE_FORGET) {
    c.id = id;
    c.hits = 1;
    c.at = now;
  } else if (now - c.at >= STRIKE_GAP) {
    c.hits += 1;
    c.at = now;
  } else {
    return false;
  }
  if (c.hits < need) return false;
  Object.assign(c, newStrikes());
  return true;
}

// ---- who sees ----

/** What someone is doing when they see nothing of the base. */
export const UNSEEING: ReadonlySet<Activity> = new Set<Activity>(['sleep', 'away', 'hurt']);

const byCast = (a: NpcId, b: NpcId): number => castIndex(a) - castIndex(b);

/** Who sees the player: on stage, not UNSEEING, and seenBy (people/cover). In cast order. */
export function witnesses(
  poses: readonly NpcPose[], player: { x: number; z: number; crouched: boolean }, cover: readonly Cover[],
): NpcId[] {
  return poses
    .filter((p) => p.onStage && !UNSEEING.has(p.activity) && seenBy(p, player, cover))
    .map((p) => p.id)
    .sort(byCast);
}

// ---- the cost ----

/** A piece's owners who are alive on `day` and have arrived by it. */
export function ownersOn(s: PeopleSave, piece: Breakable, day: number): NpcId[] {
  return piece.owners.filter((id) => aliveOn(s, id, day) && arrived(s, id, day));
}

/** Who a break touched: the owners who lost `smash`, and everyone else who saw it. */
export interface BreakNews {
  owners: NpcId[];
  seen: NpcId[];
}

/**
 * The trust a break costs: `smash` for each owner on the day, `rule` (once a day) for each other in `seen` but
 * `exempt`, the axe-holder, who pays for nothing of their own swing. `seen` in the news is that other set. A piece of
 * the maze (the wreck) costs nobody anything.
 */
export function chargeBreak(st: PeopleState, piece: Breakable, day: number, seen: readonly NpcId[], exempt: NpcId | null): BreakNews {
  if (piece.kind === 'wreck') return { owners: [], seen: [] };
  const owners = ownersOn(st, piece, day).filter((id) => id !== exempt);
  const others = seen.filter((id) => id !== exempt && !owners.includes(id));
  for (const id of owners) applyTrust(st, id, 'smash', day);
  for (const id of others) applyTrust(st, id, 'rule', day);
  return { owners, seen: others };
}

/** "A", "A and B", or "A, B and C", with the cast's names. */
function nameList(ids: readonly NpcId[]): string {
  const names = ids.map((id) => npcDef(id).name);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The toast a break raises: what broke it, then who won't thank you, then who saw. */
export function breakToast(piece: Breakable, by: Breaker, news: BreakNews, axe?: NpcId): string {
  const n = piece.name;
  const first =
    by === 'you' ? `You broke ${n}.`
      : by === 'fire' ? `You set ${n} alight.`
        : by === 'truck' ? `The truck went through ${n}.`
          : `${axe ? npcDef(axe).name : 'An axe'} broke ${n} for you.`;
  const owners = news.owners.length > 0 ? ` ${nameList(news.owners)} won't thank you for it.` : '';
  const seen = news.seen.length > 0 ? ` ${nameList(news.seen)} saw you.` : '';
  return first + owners + seen;
}

// ---- the axes ----

/** Who swings an axe for you, once they remember it (stage 5's remembers), in the order they are asked. */
export const AXE_HOLDERS: readonly NpcId[] = Object.freeze(['bram', 'cass'] as const);
/** Metres from a piece's spot an axe-holder may be and still be asked. */
export const ASK_REACH = 15;

/**
 * The first of AXE_HOLDERS who `knows` (stage 5's remembers, passed in), is alive, on stage, not UNSEEING, within
 * ASK_REACH of the spot, with segmentClear from where they stand to it; else null. Null for a kind no axe breaks.
 */
export function axeFor(
  poses: readonly NpcPose[], s: PeopleSave, piece: Breakable, day: number, knows: (id: NpcId) => boolean,
): NpcId | null {
  if (!canBreak(piece.kind, 'axe')) return null;
  const { x, z } = piece.spot;
  for (const id of AXE_HOLDERS) {
    if (!knows(id) || !isAlive(s, id) || !arrived(s, id, day)) continue;
    const p = poses.find((q) => q.id === id);
    if (!p || !p.onStage || UNSEEING.has(p.activity)) continue;
    if (Math.hypot(p.x - x, p.z - z) > ASK_REACH) continue;
    if (segmentClear(p.x, p.z, x, z)) return id;
  }
  return null;
}

// ---- the ram ----

/** Whether the circle (x, z, r) touches `b`'s box. */
function touches(b: Breakable, x: number, z: number, r: number): boolean {
  const { minX, maxX, minZ, maxZ } = b.box;
  const dx = Math.max(minX - x, 0, x - maxX), dz = Math.max(minZ - z, 0, z - maxZ);
  return dx * dx + dz * dz <= r * r;
}

const unbroken = (flags: Flags, id: string): boolean => !Object.hasOwn(flags, brokeFlag(id));

/** The unbroken base pieces a truck can break whose box the circle (x, z, r) touches, in BASE_BREAKABLES order. */
export function ramHits(x: number, z: number, r: number, flags: Flags): Breakable[] {
  return BASE_BREAKABLES.filter((b) => canBreak(b.kind, 'truck') && unbroken(flags, b.id) && touches(b, x, z, r));
}

// ---- Ewan's mend ----

/** Logs a mend takes from the stores. */
export const MEND_LOGS = 1;
/** Set to the cycle whose dawn Ewan mended something at. */
export const MEND_FLAG = 'ewan.mended';
export const MENDER: NpcId = 'ewan';

/**
 * The piece Ewan works on during `day`: the base piece Ewan mends, broken earliest on or before day - 1, ties in
 * BASE_BREAKABLES order.
 */
export function mendDue(s: PeopleSave, day: number): Breakable | null {
  let due: Breakable | null = null, on = Infinity;
  for (const b of BASE_BREAKABLES) {
    if (!BREAK_RULES[b.kind].mend) continue;
    const flag = brokeFlag(b.id);
    if (!Object.hasOwn(s.story.flags, flag)) continue;
    const f = s.story.flags[flag];
    if (f > day - 1 || f >= on) continue;
    due = b;
    on = f;
  }
  return due;
}

/** At the dawn ending `cycle`: with Ewan alive and MEND_LOGS logs, mends mendDue(s, cycle), takes the log, and sets MEND_FLAG to cycle. */
export function mendAtDawn(s: PeopleSave, cycle: number): Breakable | null {
  if (!isAlive(s, MENDER) || s.stores.logs < MEND_LOGS) return null;
  const p = mendDue(s, cycle);
  if (!p) return null;
  clearBroken(s, p.id);
  s.stores.logs -= MEND_LOGS;
  setFlag(s, MEND_FLAG, cycle);
  return p;
}

export const mendToast = (p: Breakable): string => `Ewan mended ${p.name} overnight.`;
