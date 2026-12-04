import { ctOf, absOf } from '../devlog';
import type { NpcId } from '../../people/cast';
import { rosterOf, type RosterCut } from '../../people/roster';
import { wayBetween } from '../../people/walkGraph';
import type { Beat, Pt, StageCall, StoryCtx } from '../beat';
import { LEAVE_SECS, LEAVE_SPEED, LIFT_SPOT } from '../cast';

// Leaving (beta spec §7.4): someone cut walks from where they stand to the lift and is gone; going down in it, and the
// Husk they become, are stage 07's. The people keep them for LEAVE_SECS after the cut (game/cast), so the first step
// of it sees where they stand; this beat walks them by the base's paths at LEAVE_SPEED, and hides them once in the
// lift until the people let them go. Someone not out in the base at the cut (asleep in a hut) is simply gone.

/** One person's walk, as the beat keeps it: the path from where they stood, and the cut it is for. */
interface Walk {
  at: number;
  path: readonly Pt[] | null;
}

/** The point `d` metres along `path`, with the way it faces; past its end, the end and done. */
export function alongPath(path: readonly Pt[], d: number): { x: number; z: number; yaw: number; done: boolean } {
  let left = Math.max(0, d);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, -(b.z - a.z)); // forward is (sin yaw, −cos yaw)
    if (left <= len || i === path.length - 1) {
      const t = len === 0 ? 1 : Math.min(1, left / len);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw, done: left >= len };
    }
    left -= len;
  }
  const end = path[path.length - 1] ?? LIFT_SPOT;
  return { x: end.x, z: end.z, yaw: 0, done: true };
}

/** The cuts being walked out now: made at most LEAVE_SECS ago. */
function walkingNow(c: StoryCtx): RosterCut[] {
  const now = absOf(c.tp.day, ctOf(c.tp));
  return rosterOf(c.people).cuts.filter((cut) => cut.at !== undefined && now >= cut.at && now < cut.at + LEAVE_SECS);
}

export function leavingBeat(): Beat {
  const walks = new Map<NpcId, Walk>();

  return {
    id: 'leaving',
    step(c) {
      const live = new Set<NpcId>();
      for (const cut of walkingNow(c)) {
        live.add(cut.id);
        if (walks.get(cut.id)?.at === cut.at) continue;
        const pose = c.poses.find((p) => p.id === cut.id);
        const from = pose ? { x: pose.x, z: pose.z } : null;
        walks.set(cut.id, { at: cut.at!, path: from && (wayBetween(from, LIFT_SPOT) ?? [from, LIFT_SPOT]) });
      }
      for (const id of [...walks.keys()]) if (!live.has(id)) walks.delete(id);
    },
    stage(c) {
      const now = absOf(c.tp.day, ctOf(c.tp));
      const calls: StageCall[] = [];
      for (const [id, w] of walks) {
        const p = w.path && alongPath(w.path, (now - w.at) * LEAVE_SPEED);
        calls.push({ id, role: !p || p.done ? { kind: 'hidden' } : { kind: 'hold', spot: { x: p.x, z: p.z, yaw: p.yaw }, motion: 'walk' } });
      }
      return calls;
    },
  };
}
