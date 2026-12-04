import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import type { HuskMode } from '../core/husk';
import type { HuskView, Pt, StoryCtx, StoryCue } from './beat';

// The Husks walk home (stage 10, Decision 13): in the night's last stretch each one not on your trail is sent back to
// its own burrow, and sinks there. One that never had you tonight, with you near and out of the base as it sinks, was
// followed home: ending 13's trigger. Pure: the watch is the beat's own, never saved.

/** The night's last stretch when the Husks walk home (s), how often one is sent again, and how near counts as home. */
export const HOMEWARD = 45;
export const HOME_EVERY = 3;
export const HOME_REACH = 1.2;
/** How near its home you must be when it sinks, and how long after it the ending comes. */
export const FOLLOW_NEAR = 14;
export const FOLLOW_AFTER = 1.5;
/** How long 'Go down after it' stands at the hole. */
export const SUNK_FOR = 20;
/** How near a Husk going home must be for Fen's tip to point at it. */
export const TRACK_NEAR = 30;
/** The modes that mean a Husk has had the player: one that was in any of them tonight has seen you. */
export const SEEN_MODES: ReadonlySet<HuskMode> = new Set<HuskMode>(['chase', 'flush', 'search']);
/** The modes NightFlow.send leaves alone (its LURE_DEAF): a Husk on the player, or driven back, is not going home. */
const DEAF: ReadonlySet<HuskMode> = new Set<HuskMode>(['chase', 'flush', 'stunned', 'flee']);

/**
 * Whether the Husks are walking home: night, from CONFIG.NIGHT - HOMEWARD, until CONFIG.FINAL.holdAt (a held night stops
 * it). With `held` the hold mark does not stop it: the stolen-gun line's flight holds its one night, and with only a
 * Husk's home for a way on, one must still be there to follow for as long as any is out (DeepState.followHeld).
 */
export function homeward(tp: TimePoint, held = false): boolean {
  return tp.phase === 'night' && tp.t >= CONFIG.NIGHT - HOMEWARD && (held || tp.t < CONFIG.FINAL.holdAt);
}

/** One night's watch over the Husks going home. */
export interface HomeWatch {
  /** The cycle this watch is of: a new one clears it. */
  day: number;
  /** The Husks that had the player tonight (SEEN_MODES). */
  seen: Set<number>;
  /** Seconds since each Husk was last sent home. */
  sentAgo: Map<number, number>;
  /** The Husks that have sunk at home tonight. */
  sunk: Set<number>;
  /** A Husk followed home: where it sank, and the seconds left until that counts. */
  pending: { x: number; z: number; left: number } | null;
}

export function newHomeWatch(): HomeWatch {
  return { day: 0, seen: new Set(), sentAgo: new Map(), sunk: new Set(), pending: null };
}

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * One step: a new night clears the watch; every Husk in SEEN_MODES is marked seen, but for one sent home whose 'search'
 * is only its arrival there (it turns to it within CONFIG.HUSK.arrive of the point it was sent to, which a long step
 * can reach before this sees it inside HOME_REACH). While homeward, each Husk not sunk and not in LURE_DEAF's modes
 * (chase, flush, stunned, flee) is sent home (`home` cue) when it was never sent, or HOME_EVERY s ago; one within
 * HOME_REACH of home is sunk (`sinkHusk` cue) instead. A sunk Husk not seen, with the player out of the base within
 * FOLLOW_NEAR of its home, sets `pending` there. Returns the pending spot once its FOLLOW_AFTER is up, else null. A Husk
 * with no home (debug H's) is left alone. `held` is homeward's: the walk home goes on at a held night's mark.
 */
export function homeStep(
  w: HomeWatch, c: Pick<StoryCtx, 'tp' | 'dt' | 'husks' | 'player'>, homes: readonly Pt[], out: StoryCue[], held = false,
): Pt | null {
  if (w.day !== c.tp.day) {
    w.day = c.tp.day;
    w.seen.clear();
    w.sentAgo.clear();
    w.sunk.clear();
    w.pending = null;
  }
  // A follow already counting runs down first, so the step a Husk sinks on takes nothing off its own wait.
  let done: Pt | null = null;
  const was = w.pending;
  if (was && (was.left -= c.dt) <= 0) {
    done = { x: was.x, z: was.z };
    w.pending = null;
  }
  const going = homeward(c.tp, held);
  for (const h of c.husks) {
    const home = homes[h.id];
    const homing = going && home !== undefined && !w.sunk.has(h.id) && !DEAF.has(h.mode);
    const atHome = homing && dist(h, home) <= HOME_REACH;
    // The sink wins at any frame time. A Husk sent home turns to 'search' the step it gets there (core/husk's
    // investigate, within CONFIG.HUSK.arrive of the point), and one long step can carry it from outside HOME_REACH
    // all the way: at its home, that search is the walk's end and no search for you, so it sinks unseen. A search
    // anywhere else, or by a Husk never sent, counts as ever.
    const arrived = atHome && h.mode === 'search' && w.sentAgo.has(h.id);
    if (SEEN_MODES.has(h.mode) && !arrived) w.seen.add(h.id);
    if (!homing) continue;
    if (atHome) {
      w.sunk.add(h.id);
      w.sentAgo.delete(h.id);
      out.push({ kind: 'sinkHusk', id: h.id });
      if (!w.seen.has(h.id) && !c.player.inBase && dist(c.player, home) <= FOLLOW_NEAR) w.pending = { x: home.x, z: home.z, left: FOLLOW_AFTER };
      continue;
    }
    const ago = w.sentAgo.get(h.id);
    const now = ago === undefined ? HOME_EVERY : ago + c.dt;
    if (now >= HOME_EVERY) {
      out.push({ kind: 'home', id: h.id, at: home });
      w.sentAgo.set(h.id, 0);
    } else w.sentAgo.set(h.id, now);
  }
  return done;
}

/** The nearest Husk to the player that can still be followed home tonight (not seen, not sunk), within TRACK_NEAR; null for none. */
export function trackable(w: HomeWatch, c: Pick<StoryCtx, 'husks' | 'player'>): HuskView | null {
  let best: HuskView | null = null, bestD = TRACK_NEAR;
  for (const h of c.husks) {
    if (w.seen.has(h.id) || w.sunk.has(h.id)) continue;
    const d = dist(h, c.player);
    if (d <= bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}
