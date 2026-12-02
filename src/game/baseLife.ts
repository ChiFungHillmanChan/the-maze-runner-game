import type * as THREE from 'three';
import type { AudioEngine, SoundPos, Tool } from '../audio/audio';
import { cookhouseLevel } from '../audio/soundscape';
import { CONFIG } from '../config';
import { PHASE_LENGTH, type ClockEvent, type TimePoint } from '../core/clock';
import { BASE_PROPS, footprint } from '../core/baseLayout';
import { arriveAt, cageArrive, cageEvent, cageRises } from '../people/cage';
import type { NpcId } from '../people/cast';
import { stationSpot } from '../people/duties';
import type { PlaceId } from '../people/places';
import { cycleSeconds, type NpcPose } from '../people/routine';
import { canEat, canTakeBowl, eat, sprintScaleOn, takeBowl, type PeopleState } from '../people/state';
import { BELL_TOLLS, beatIn, workMotion, type Task } from '../people/work';
import { Goats } from '../render/animals';
import { CageView } from '../render/base';
import type { Interaction, UseAnchor } from './interact';
import type { RunSystem, StepFrame } from './system';

// Base life as a run system (spec §6.6, §13; rulings C9, C10): meals at the cookhouse's serving table, the cage coming
// up every seventh day with supplies or someone new, the dusk bell, the goats in the pen and the stumps in the forest,
// and the sounds of the base at work: the tools of the people working near the player and the cookhouse at mealtimes.
// (The player's own tool strokes sound where they are counted, in the duties: game/duties STEP_TOOLS.)

const HATCH = BASE_PROPS.find((p) => p.kind === 'cage')!;
const TOWER = BASE_PROPS.find((p) => p.kind === 'bellTower')!;
const PEN = footprint(BASE_PROPS.find((p) => p.kind === 'pen')!);

/** What the cage's coming up says. */
const SUPPLIES_TOAST = 'The cage came up: seeds, cloth and herbs.';
const ARRIVAL_TOAST = 'Someone new came up in the cage.';
/** What eating and taking a bowl say. */
const EAT_TOAST = "You eat with the others. Tomorrow you'll run further before you tire.";
const BOWL_TOAST = 'You take a bowl. Someone might be glad of it.';

/** The dusk bell: its tolls (people/work BELL_TOLLS, one to each pull of the lookout's on the rope), as it swings for BELL_SWING s, BELL_ANGLE rad at most. */
const BELL_SWING = 6;
const BELL_ANGLE = 0.45;

/** People at work are heard within TOOL_NEAR m, the TOOL_VOICES nearest only, at each beat of what they are at (people/work TASK_BEATS). */
const TOOL_NEAR = 20;
const TOOL_VOICES = 2;
/**
 * What is heard of each task (people/work), by the place it is done at: soil worked in the fields, a peg or a post
 * knocked home at the workshop and the pen, a pot seen to at a sill of the cookhouse or the healer's. Everything else
 * is quiet work: what is heard is what the hands are seen to do, so nobody gathering wood sounds an axe.
 */
const TASK_TOOLS: Partial<Readonly<Record<Task, Partial<Readonly<Record<PlaceId, Tool>>>>>> = {
  tend: { fields: 'till' },
  pound: { workshop: 'hammer', pen: 'hammer' },
  bench: { cookhouse: 'stir', healer: 'stir' },
};

/** The sound of what `pose` is at, or null for quiet work, a rest, or nothing in hand at all. */
export function toolOf(pose: Pick<NpcPose, 'task' | 'place'>): Tool | null {
  return (pose.task !== undefined ? TASK_TOOLS[pose.task]?.[pose.place] : undefined) ?? null;
}

/**
 * Who is heard at work by a player at `player`: of everyone on stage, standing at a step of their work that sounds
 * (toolOf), the TOOL_VOICES nearest within TOOL_NEAR m, nearest first.
 */
export function workingNear(poses: readonly NpcPose[], player: SoundPos): NpcPose[] {
  const dist = (p: NpcPose): number => Math.hypot(p.x - player.x, p.z - player.z);
  return poses
    .filter((p) => p.onStage && p.activity === 'work' && p.gait === 'still' && toolOf(p) !== null && dist(p) <= TOOL_NEAR)
    .sort((a, b) => dist(a) - dist(b))
    .slice(0, TOOL_VOICES);
}

/**
 * The bell's swing, in radians, `s` s into dusk: it builds and dies away over BELL_SWING s, at its furthest either way
 * at each of BELL_TOLLS, and hangs still before and after.
 */
export function bellSwing(s: number): number {
  if (!(s > 0) || s >= BELL_SWING) return 0;
  return BELL_ANGLE * Math.sin((Math.PI * s) / BELL_SWING) * Math.sin((Math.PI * s) / 2);
}

/**
 * The cage as the clock has it at `tp` (render/base CageView): `s` s into its rise (cagePose), whether the crates stand
 * by it, and whether its load is lashed in the car; null when it is down and shut. On a day it comes up (people/cage
 * cageEvent) it rises from CAGE.riseAt and stays up, the crates by it once it is up, until dusk; the load rides in the
 * car while it rises, by day only. At dusk it runs back down the way it came, the lift and then the hatch, empty. A pure
 * function of the time, so a reload or a jump shows it where it should be.
 */
export function cageAt(tp: TimePoint): { s: number; crates: boolean; load: boolean } | null {
  if (!cageEvent(tp.day)) return null;
  const { riseAt, hatch, liftSeconds } = CONFIG.CAGE, up = hatch + liftSeconds, cs = cycleSeconds(tp), dusk = PHASE_LENGTH.day;
  if (cs < riseAt) return null;
  if (cs < dusk) return { s: cs - riseAt, crates: cs - riseAt >= up, load: cs - riseAt < up };
  const s = up - (cs - dusk);
  return s > 0 ? { s, crates: false, load: false } : null;
}

/** What base life needs of a run (Game). */
export interface BaseLifeHost {
  readonly seed: number;
  /** The run's scene, which the goats and the cage join. */
  readonly scene: THREE.Object3D;
  /** The stores, the meals, what the player carries and the trees felled (Game.people). */
  readonly people: PeopleState;
  /** The people (PeopleSystem): who works and who eats, and where. */
  readonly crowd: { readonly sim: { readonly poses: readonly NpcPose[] } };
  /** The base (BaseProps): the bell to swing, and the forest, whose felled trees stand as stumps. */
  readonly base: { readonly bell: THREE.Object3D; setFelled(count: number): void };
  /** The clock's time now: a draw shows the cage and the bell as it says. */
  timePoint(): TimePoint;
  readonly audio: Pick<AudioEngine, 'bell' | 'cageLift' | 'tool' | 'cookhouse'>;
  /** A toast on the next HUD update. */
  notify(text: string): void;
  /** The journal is open: the serving table answers nobody until it closes. */
  journalOpen(): boolean;
}

/**
 * The base's own life. The serving table (stationSpot 'serve') is a use target while the newcomer can eat there now
 * or take a bowl (people/state canEat, canTakeBowl); a meal sets tomorrow's longer sprint, which each step gives the
 * player (sprintScaleOn). Each step, every day whose rise the clock passed since the last (people/cage cageRises:
 * steps, sleeps and jumps alike) brings the cage up once (cageArrive), with a toast and, if it is rising now, the
 * winch's sound. The dusk phase event rings the bell: three tolls on the clock's time, and a swing the clock drives.
 */
export class BaseLife implements RunSystem {
  readonly goats = new Goats(PEN);
  readonly cage = new CageView();
  /** Real seconds of play: the goats' clock and the tools' cadence. */
  private now = 0;
  /** The time at the last step: the cage's rises are those passed since. */
  private last: TimePoint;
  /** The day whose dusk event rang the bell (0 for none yet), and its tolls rung so far. */
  private ringDay = 0;
  private tolled = 0;
  /** The trees the forest was last drawn with felled, -1 before the first draw. */
  private shownFelled = -1;
  /** Each person heard at work: how long they had been at their step (NpcPose.since) at the last frame. */
  private readonly working = new Map<NpcId, number>();

  constructor(private readonly host: BaseLifeHost) {
    this.last = { ...host.timePoint() };
    host.scene.add(this.goats, this.cage);
  }

  /** The serving table, while there is a meal to eat there now or a bowl to take; Eat when eating, at the built-in priority. */
  anchors(tp: TimePoint): readonly UseAnchor[] {
    if (this.host.journalOpen()) return [];
    const st = this.host.people, eatNow = canEat(st, tp.day, cycleSeconds(tp));
    if (!eatNow && !canTakeBowl(st)) return [];
    return [{ ...this.serve(tp.day), reach: CONFIG.DUTIES.reach, priority: 0, target: { kind: 'cookhouse', eat: eatNow } }];
  }

  /** E or Use at the serving table: eat, or take a bowl, as the target said; a ladle's pour either way. */
  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'cookhouse') return false;
    const st = this.host.people, day = f.tp.day;
    if (t.eat && canEat(st, day, cycleSeconds(f.tp))) {
      eat(st, day);
      this.host.notify(EAT_TOAST);
    } else if (!t.eat && canTakeBowl(st)) {
      takeBowl(st);
      this.host.notify(BOWL_TOAST);
    } else return true;
    this.host.audio.tool('pour', this.serve(day));
    return true;
  }

  /** The dusk phase event (the clock's own advance, never a jump) rings the bell, from the next step. */
  onClock(e: ClockEvent): void {
    if (e.type !== 'phase' || e.phase !== 'dusk') return;
    this.ringDay = e.day;
    this.tolled = 0;
  }

  /** The cage's rises since the last step, today's sprint, the bell's tolls, and the base's sounds. */
  step(f: StepFrame): void {
    this.now += f.dt;
    const st = this.host.people;
    for (const day of cageRises(this.last, f.tp)) {
      const e = cageArrive(st, day);
      if (!e) continue;
      this.host.notify(e.kind === 'supplies' ? SUPPLIES_TOAST : ARRIVAL_TOAST);
      // Heard only while it is still coming up: a sleep or a jump past it misses the lift.
      const left = arriveAt - cycleSeconds(f.tp);
      if (day === f.tp.day && left > 0.5) this.host.audio.cageLift(HATCH, left);
    }
    this.last = { ...f.tp };
    f.player.sprintScale = sprintScaleOn(st, f.tp.day);
    this.toll(f.tp);
    this.tools(f);
    this.host.audio.cookhouse(this.cookhouse(f.player));
  }

  /** The stumps as the people state has them, the goats, the cage and the bell as the clock has them, every drawn frame. */
  draw(): void {
    const felled = this.host.people.felled;
    if (felled !== this.shownFelled) {
      this.host.base.setFelled(felled);
      this.shownFelled = felled;
    }
    this.goats.update(this.now);
    const tp = this.host.timePoint(), c = cageAt(tp);
    this.cage.pose(c ? c.s : null, c?.crates ?? false, c?.load ?? false);
    this.host.base.bell.rotation.x = tp.day === this.ringDay && tp.phase === 'dusk' ? bellSwing(tp.t) : 0;
  }

  dispose(): void {
    this.host.audio.cookhouse(0);
    // Out of the scene first, so the scene's own disposal never meets their freed buffers.
    for (const o of [this.goats, this.cage]) {
      o.removeFromParent();
      o.dispose();
    }
  }

  private serve(day: number): { x: number; z: number } {
    return stationSpot('serve', day, this.host.seed, this.host.people.felled);
  }

  /** The bell's next toll, once the dusk that rang it has reached it: one a step, so a fast clock never rings them at once. */
  private toll(tp: TimePoint): void {
    if (tp.day !== this.ringDay || tp.phase !== 'dusk' || this.tolled >= BELL_TOLLS.length || tp.t < BELL_TOLLS[this.tolled]) return;
    this.host.audio.bell(TOWER);
    this.tolled++;
  }

  /**
   * The nearest people at work (workingNear) are each heard as their hands land: once for every frame in which a beat
   * of the motion their task is done with there (people/work workMotion, TASK_BEATS) was passed since the frame before.
   * Their figure is at that moment of its motion then (render/people plays a step's motion by the same count), so the
   * blow is heard as the fist comes down.
   * Whoever is newly heard, or has just taken a step up, sounds nothing until their next beat.
   */
  private tools(f: StepFrame): void {
    const near = workingNear(this.host.crowd.sim.poses, f.player);
    for (const id of this.working.keys()) if (!near.some((p) => p.id === id)) this.working.delete(id);
    for (const p of near) {
      const since = p.since ?? 0, was = this.working.get(p.id);
      this.working.set(p.id, since);
      if (was !== undefined && since > was && beatIn(workMotion(p.task!, p.place), was, since)) this.host.audio.tool(toolOf(p)!, p);
    }
  }

  /** The cookhouse murmur's level for a player at `player`: those eating there, and how far off they are. */
  private cookhouse(player: SoundPos): number {
    let n = 0, x = 0, z = 0;
    for (const p of this.host.crowd.sim.poses) {
      if (!p.onStage || p.activity !== 'eat' || p.gait !== 'still' || p.place !== 'cookhouse') continue;
      n++;
      x += p.x;
      z += p.z;
    }
    return n === 0 ? 0 : cookhouseLevel(Math.hypot(x / n - player.x, z / n - player.z), n);
  }
}
