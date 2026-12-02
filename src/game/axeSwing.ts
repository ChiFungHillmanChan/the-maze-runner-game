import type { TimePoint } from '../core/clock';
import { AXE_SWING, BRAM_HUSK, axeTarget } from '../story/axeSwing';
import type { HuskView } from '../story/beat';
import { GAPS_UI } from '../story/script/s18gaps';
import { S9 } from '../story/script/s9';
import type { Interaction, UseAnchor } from './interact';
import type { NightFlow } from './nightFlow';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The axe swung at a Husk (beta 15e, spec §8.2), a run system Game asks before the story. With an axe in hand and a Husk
// in reach ahead (story/axeSwing axeTarget), Use offers "Swing the axe". The swing: its whoosh, and the Husk struck
// (NightFlow.strike: knocked back, staggering; the night's onHurt logs `hithusk`, P6 at the build) with the axe's thunk;
// or NPC_05 (Bram's Husk) stopped, reaching out, its plate saying "Wood…" (S9 bram.wood), never hurt. The swing is
// shown: in third person your body swings (`swinging`, Game's work shown), in first person the view jolts (`kick`).

/** Seconds the swing is shown on your body in third person. */
export const SWING_SHOWN = 0.5;
/** The first person's jolt: metres of shake at the swing, fading to none over KICK_TIME s. */
export const KICK = 0.05;
export const KICK_TIME = 0.25;

export interface AxeHost {
  /** An axe in hand (LiftSystem.axe). */
  held(): boolean;
  player: Pick<PlayerState, 'x' | 'z' | 'yaw'>;
  night: Pick<NightFlow, 'strike' | 'reach' | 'walls'> & { views(): readonly HuskView[] };
  /** A Husk's plate says a line (HuskSystem.speak). */
  speak(id: number, text: string): void;
  /** The swing's whoosh, where you stand. */
  swing(at: { x: number; z: number }): void;
  /** The axe striking a Husk, where it stands. */
  hit(at: { x: number; z: number }): void;
  /** Something holds the Use (a scene, a panel, the journal): nothing offered. */
  blocked(): boolean;
}

const NONE: readonly UseAnchor[] = Object.freeze([]);

export class AxeSwingSystem implements RunSystem {
  private now = 0;
  private cool = 0;
  private swungAt = -Infinity;
  private readonly anchor: UseAnchor = {
    x: 0, z: 0, reach: AXE_SWING.reach + 0.05, priority: AXE_SWING.priority, target: { kind: 'story', use: 'axeSwing', ...GAPS_UI.swing },
  };
  private readonly list: UseAnchor[] = [this.anchor];

  constructor(private readonly host: AxeHost) {}

  private target(): HuskView | null {
    const h = this.host;
    if (this.cool > 0 || !h.held() || h.blocked()) return null;
    return axeTarget(h.player, h.night.views(), h.night.walls);
  }

  anchors(_tp: TimePoint): readonly UseAnchor[] {
    const t = this.target();
    if (!t) return NONE;
    this.anchor.x = t.x;
    this.anchor.z = t.z;
    return this.list;
  }

  use(t: Interaction, _f: StepFrame): boolean {
    if (t.kind !== 'story' || t.use !== 'axeSwing') return false;
    const target = this.target(), h = this.host, p = h.player;
    if (!target) return true;
    this.cool = AXE_SWING.cooldown;
    this.swungAt = this.now;
    h.swing({ x: p.x, z: p.z });
    if (target.id === BRAM_HUSK) {
      if (h.night.reach(target.id, p.x, p.z)) h.speak(target.id, S9['bram.wood']);
    } else if (h.night.strike(target.id, p.x, p.z)) h.hit({ x: target.x, z: target.z });
    return true;
  }

  step(f: StepFrame): void {
    this.now += f.dt;
    this.cool = Math.max(0, this.cool - f.dt);
  }

  /** Your body swings now (third person: Game shows the swing as a work). */
  get swinging(): boolean {
    return this.now - this.swungAt < SWING_SHOWN;
  }

  /** Seconds since the swing: the time into the swing's work as your body shows it. */
  get swingTime(): number {
    return this.now - this.swungAt;
  }

  /** The first person's jolt now, in metres of shake. */
  kick(): number {
    const since = this.now - this.swungAt;
    return since < KICK_TIME ? KICK * (1 - since / KICK_TIME) : 0;
  }

  dispose(): void {}
}
