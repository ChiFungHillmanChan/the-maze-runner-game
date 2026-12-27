import type { TimePoint } from '../core/clock';
import { BEDROLL_ANCHOR, SHELTER, footprint } from '../core/baseLayout';
import type { StoryRules } from '../story/beat';
import { absOf, ctOf, type LogKind } from '../story/devlog';
import { LOOP_UI } from '../story/script/s18loop';
import type { InputFrame } from './input';
import { BED_REACH, type Interaction, type UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The bedroll by day (beta 15d, spec §4.2 P7, §6): by day and at dusk you can lie down on it. Asleep, the clock runs
// DAY_SLEEP_SCALE times as fast (Game.timeScale, which the people and the runner keep pace with too), a veil is over the
// world, and any key or tap gets you up (moving the look does not). So does the end of the part of the day you lay down
// in: 18:00, or the whole evening went by unseen (the fire, and Dace's "Ask me at dusk": blind round 5), and from dusk
// 21:00, so a day's sleep never touches the night's "Stay awake all night" (the night's bedroll is Game's own, from night second 14). Each whole game
// second asleep is logged as `sleep` in the base, merged by part of the day, which P7 ("60%+ of the day asleep in the
// base"), the lunch's `lunch.sleep` and the dusk's `dusk.sleep` read.

/** How many times as fast the clock runs while you sleep by day. */
export const DAY_SLEEP_SCALE = 10;

const ROOM = footprint(SHELTER);
const LIE: Interaction = Object.freeze({ kind: 'story', use: 'daySleep', ...LOOP_UI.lieDown });
const UP: Interaction = Object.freeze({ kind: 'story', use: 'getUp', ...LOOP_UI.getUp });
/** "Get up" is offered from anywhere while asleep, over everything else. */
const UP_PRIORITY = 50;
const NONE: readonly UseAnchor[] = Object.freeze([]);

/** Whether a frame's input gets you up: any key, button or tap but the look and the pause. */
export function wakes(i: InputFrame): boolean {
  return i.forward !== 0 || i.strafe !== 0 || i.sprint || i.crouch || i.interact || i.lantern || i.journal || i.pen
    || i.fire === true || i.orbitHeld === true || i.skipHeld === true || i.callHeld === true || i.tool === true;
}

export interface DaySleepHost {
  player: Pick<PlayerState, 'x' | 'z'>;
  /** The story's rules from its last step: no sleep where a beat forbids it (below, in a scene's hold). */
  rules(): Pick<StoryRules, 'sleep'>;
  /** Game.timeScale, read and set. */
  scale: { get(): number; set(n: number): void };
  /** The dev log (BetaLog.logEvent). */
  log(kind: LogKind, subject?: string, place?: string, n?: number): void;
  /** The veil (ui/daySleepVeil); none in a test with no DOM. */
  veil: { show(on: boolean): void; onTap: (() => void) | null } | null;
}

export class DaySleep implements RunSystem {
  private asleep = false;
  /** The time scale from before lying down, put back on waking. */
  private before = 1;
  /** The part of the day you lay down in. */
  private part: TimePoint['phase'] = 'day';
  /** The step you lay down in: its own press is not a waking one. */
  private justLay = false;
  /** absOf seconds at the last step asleep, and the part of a game second not yet logged. */
  private last = NaN;
  private carry = 0;

  constructor(private readonly host: DaySleepHost) {
    if (host.veil) host.veil.onTap = () => this.wake();
  }

  /** You are asleep by day now. */
  get sleeping(): boolean {
    return this.asleep;
  }

  anchors(tp: TimePoint): readonly UseAnchor[] {
    const p = this.host.player;
    if (this.asleep) return [{ x: p.x, z: p.z, reach: 1, priority: UP_PRIORITY, target: UP }];
    if ((tp.phase !== 'day' && tp.phase !== 'dusk') || !this.host.rules().sleep || !inRoom(p.x, p.z)) return NONE;
    return [{ x: BEDROLL_ANCHOR.x, z: BEDROLL_ANCHOR.z, reach: BED_REACH, priority: 0, target: LIE, around: true }];
  }

  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind !== 'story') return false;
    if (t.use === 'daySleep') {
      if (!this.asleep && (f.tp.phase === 'day' || f.tp.phase === 'dusk')) this.lie(f.tp);
      return true;
    }
    if (t.use === 'getUp') {
      this.wake();
      return true;
    }
    return false;
  }

  step(f: StepFrame): void {
    if (!this.asleep) return;
    if (f.jumped || f.tp.phase !== this.part) return this.wake(); // 18:00 or 21:00, or a jump (a flow, a reload)
    const now = absOf(f.tp.day, ctOf(f.tp));
    if (!Number.isNaN(this.last) && now > this.last) {
      this.carry += now - this.last;
      const whole = Math.floor(this.carry);
      if (whole >= 1) {
        this.host.log('sleep', undefined, 'base', whole);
        this.carry -= whole;
      }
    }
    this.last = now;
    if (this.justLay) this.justLay = false;
    else if (wakes(f.input)) this.wake();
  }

  dispose(): void {
    if (this.asleep) this.wake();
  }

  private lie(tp: TimePoint): void {
    this.asleep = true;
    this.justLay = true;
    this.part = tp.phase;
    this.last = absOf(tp.day, ctOf(tp));
    this.carry = 0;
    this.before = this.host.scale.get();
    this.host.scale.set(DAY_SLEEP_SCALE);
    this.host.veil?.show(true);
  }

  private wake(): void {
    if (!this.asleep) return;
    this.asleep = false;
    this.host.scale.set(this.before);
    this.host.veil?.show(false);
  }
}

/** Whether (x, z) is inside your room (the shelter), where the bedroll is. */
const inRoom = (x: number, z: number): boolean => x > ROOM.minX && x < ROOM.maxX && z > ROOM.minZ && z < ROOM.maxZ;
