import { CONFIG } from '../config';
import type { NpcId } from '../people/cast';
import type { Pt, StageCall, StoryCtx, StoryPlayer } from './beat';
import { Trail, followAt, newGuide, stepGuide, type Guide } from './escort';
import type { SceneMotion } from './ids';
import type { SceneFrame } from './scene';

// The director (Phase 4, C28): where the story stands people, step by step. A playing scene's actors win; then the
// beats' roles (hold, follow, guide, column, hidden); then the routine, which is the people's own and not the
// director's. Someone the story stood on stage and lets go of (a scene's actor after it ends, or a role the beats stop
// calling) holds where they were until the player has not seen them for SCENES.releaseUnseen s, or SCENES.releaseMax s
// pass, so nobody jumps back to their routine before the player's eyes. Pure: the game hands it the frame and stages
// what it returns (game/people PeopleSystem.stage, on the story's layer).

const { ESCORT, PLAYER, SCENES } = CONFIG;

/** Someone stood where the story says, whatever the sim has them doing: a scene's actor, or a beat's role. */
export interface StagePose {
  id: NpcId;
  x: number;
  z: number;
  yaw: number;
  motion: SceneMotion;
  /** Off stage (the `hidden` role): neither drawn nor met, wherever the sim would have them. */
  hidden?: boolean;
}

/** A step of the player longer than this (m) is a jump (a scene's hand-back, a gate block's placing), never a walk. */
const JUMP = 2;
/** How fast (m/s) a follower closes on their place on the trail: faster than a sprint, so nobody is left behind. */
const CATCH_UP = PLAYER.sprint * 1.25;
/** Faster than this (m/s) a follower jogs; slower, they walk. */
const JOG_ABOVE = PLAYER.walk * 1.2;
/** Moving less than this (m) in a step is standing still. */
const STILL = 1e-3;

/** The way someone moving along (dx, dz) faces, in the people's convention (0 faces -z). */
const yawAlong = (dx: number, dz: number): number => Math.atan2(dx, -dz);
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * A walk's or a talk's motion ends where they stand: a released walker, or someone let go of mid-word, stands (nobody
 * gestures at no one); one sitting, lying or hurt stays so.
 */
const settled = (m: SceneMotion): SceneMotion => (m === 'walk' || m === 'jog' || m === 'crouchWalk' || m === 'talk' ? 'idle' : m);

/** Behind the player, `back` m from where they face (just behind them: ESCORT.spacing), facing as they do. */
const behind = (p: StoryPlayer, id: NpcId, back: number = ESCORT.spacing): StagePose =>
  ({ id, x: p.x - Math.sin(p.yaw) * back, z: p.z + Math.cos(p.yaw) * back, yaw: p.yaw, motion: 'idle' });

const sameRoute = (a: readonly Pt[], b: readonly Pt[]): boolean =>
  a === b || (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.z === b[i].z));

/** Someone let go of: where they hold, how long they have gone unseen, and how long they have held. */
interface Release {
  pose: StagePose;
  unseen: number;
  age: number;
}

export class Director {
  /** The player's path, for followers and the final column (escort Trail). */
  private readonly trail = new Trail();
  private lastPlayer: Pt | null = null;
  /** Each guide on their route, by who walks it. */
  private readonly guides = new Map<NpcId, Guide>();
  /** Who stands where after the last step. */
  private shown = new Map<NpcId, StagePose>();
  private readonly released = new Map<NpcId, Release>();
  /** The player jumped since the last step: this step, followers and the column start again behind them. */
  private jumped = false;

  /**
   * Who the story stands where this step: `actors` (the playing scene's, null with none) where the scene has them, then
   * each beat's role from `calls` for whoever is not acting, then those let go of, held per C28. `seen` says whether
   * the player can see someone now; `dt` is the step's seconds (0 for a step that only restages: nothing moves).
   */
  step(c: StoryCtx, calls: readonly StageCall[], actors: SceneFrame['actors'] | null, seen: (id: NpcId) => boolean, dt: number): readonly StagePose[] {
    this.follow(c.player);
    const now = new Map<NpcId, StagePose>();
    for (const a of actors ?? []) now.set(a.who, { id: a.who, x: a.x, z: a.z, yaw: a.yaw, motion: a.motion });
    const guided = new Set<NpcId>();
    for (const call of calls) {
      if (now.has(call.id)) continue; // a scene's actor: its role starts afresh once the scene lets go
      if (call.role.kind === 'guide') guided.add(call.id);
      now.set(call.id, this.place(c, call, dt));
    }
    this.jumped = false;
    for (const id of this.guides.keys()) if (!guided.has(id)) this.guides.delete(id);
    // Those already let go of hold on until unseen long enough, or for long enough.
    const over = new Set<NpcId>();
    for (const [id, r] of this.released) {
      if (now.has(id)) {
        this.released.delete(id);
        continue;
      }
      r.age += dt;
      r.unseen = seen(id) ? 0 : r.unseen + dt;
      if (r.unseen >= SCENES.releaseUnseen || r.age >= SCENES.releaseMax) {
        this.released.delete(id);
        over.add(id);
      } else now.set(id, r.pose);
    }
    // Whoever stood on stage last step and is let go of now.
    for (const [id, pose] of this.shown) {
      if (now.has(id) || over.has(id) || pose.hidden) continue;
      const r: Release = { pose: { ...pose, motion: settled(pose.motion) }, unseen: 0, age: 0 };
      this.released.set(id, r);
      now.set(id, r.pose);
    }
    this.shown = now;
    return [...now.values()];
  }

  /**
   * The player jumped (a wake, a Continue, a debug jump, a teleport): the trail starts again from where they are, and
   * whoever follows them starts the next step just behind them (stage 10: Hollis comes down into the roots and up again).
   */
  jump(): void {
    this.trail.clear();
    this.lastPlayer = null;
    this.jumped = true;
  }

  /** The player's position goes on the trail; a step too long to walk is a jump, which no follower walks through walls. */
  private follow(p: Pt): void {
    if (this.lastPlayer && dist(this.lastPlayer, p) > JUMP) {
      this.trail.clear();
      this.jumped = true;
    }
    this.trail.push(p.x, p.z);
    this.lastPlayer = { x: p.x, z: p.z };
  }

  /** Where `call` stands this step. */
  private place(c: StoryCtx, call: StageCall, dt: number): StagePose {
    const { id, role } = call;
    switch (role.kind) {
      case 'hold':
        return { id, x: role.spot.x, z: role.spot.z, yaw: role.spot.yaw, motion: role.motion ?? 'idle' };
      case 'hidden':
        return { ...this.from(c, id), motion: 'idle', hidden: true };
      case 'follow':
        return this.chase(this.fromFollowing(c, id, ESCORT.spacing), followAt(this.trail, 0, role.spacing), c.player, dt);
      case 'column':
        // Their place in the line, as far back as the trail will have them: nineteen never start on one point.
        return this.chase(this.fromFollowing(c, id, (role.index + 1) * ESCORT.columnSpacing), followAt(this.trail, role.index, ESCORT.columnSpacing), c.player, dt);
      case 'guide':
        return this.guide(this.from(c, id), role.route, c.player, dt);
    }
  }

  /** Where `id` stands now: as the story stood them last, else as the people have them, else just behind the player. */
  private from(c: StoryCtx, id: NpcId): StagePose {
    const last = this.shown.get(id);
    if (last) return { id, x: last.x, z: last.z, yaw: last.yaw, motion: last.motion };
    const pose = c.poses.find((p) => p.id === id);
    if (pose) return { id, x: pose.x, z: pose.z, yaw: pose.yaw, motion: 'idle' };
    return behind(c.player, id);
  }

  /**
   * Where a follower, or one of the column, starts: as the story stood them last, else `back` m behind the player (a
   * follower just behind them, one of the column at their own place in the line). Never as the people have them: a
   * follower nobody has stood yet is one after a reload or a Continue (the final run's dusk), where the sim has them at
   * their routine's spot, and the chase to the trail would cut through the buildings between. After a jump of the
   * player they start behind them too: nobody is left where the player jumped from.
   */
  private fromFollowing(c: StoryCtx, id: NpcId, back: number): StagePose {
    const last = this.jumped ? undefined : this.shown.get(id);
    return last ? { id, x: last.x, z: last.z, yaw: last.yaw, motion: last.motion } : behind(c.player, id, back);
  }

  /** A follower closes on `to`, their place on the trail (none yet: they wait where they are), facing the player when still. */
  private chase(from: StagePose, to: Pt | null, player: Pt, dt: number): StagePose {
    if (dt <= 0) return from;
    if (!to) return { ...from, yaw: yawAlong(player.x - from.x, player.z - from.z), motion: 'idle' };
    const d = dist(from, to), step = CATCH_UP * dt;
    const f = d <= step ? 1 : step / d;
    return this.moved(from, from.x + (to.x - from.x) * f, from.z + (to.z - from.z) * f, player, dt);
  }

  /** A guide walks their route (escort stepGuide), waiting while the player is too far behind; a new route starts where they stand. */
  private guide(from: StagePose, route: readonly Pt[], player: Pt, dt: number): StagePose {
    let g = this.guides.get(from.id);
    if (!g || !sameRoute(g.route, route)) {
      g = newGuide(route, from);
      this.guides.set(from.id, g);
    }
    if (dt <= 0) return from;
    stepGuide(g, player, dt);
    return this.moved(from, g.x, g.z, player, dt);
  }

  /** `from` moved to (x, z) in `dt`: facing the way they went and walking or jogging, or, standing, turned to the player. */
  private moved(from: StagePose, x: number, z: number, player: Pt, dt: number): StagePose {
    const dx = x - from.x, dz = z - from.z, d = Math.hypot(dx, dz);
    if (d < STILL) return { id: from.id, x: from.x, z: from.z, yaw: yawAlong(player.x - from.x, player.z - from.z), motion: 'idle' };
    return { id: from.id, x, z, yaw: yawAlong(dx, dz), motion: d / dt > JOG_ABOVE ? 'jog' : 'walk' };
  }
}
