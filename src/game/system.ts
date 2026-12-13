import type { ClockEvent, TimePoint } from '../core/clock';
import type { InputFrame } from './input';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';

/** One step of play as the run systems see it: the player has moved and the use target is found. */
export interface StepFrame {
  /**
   * Real seconds of logic this step (clampDt's), not scaled by Game.timeScale: the clock advanced dt × timeScale. The
   * first frame of a run can bring 0.
   */
  dt: number;
  /** The game time after this step's clock advance. */
  tp: TimePoint;
  /**
   * The clock jumped to `tp` since the last step (core/clock clockJumped, worked out once a step by Game): true on a
   * run's first step, after a sleep or a wake under the black, and after a debug jump; false on a step of play, the
   * dawn that runs on into the morning too.
   */
  jumped: boolean;
  input: InputFrame;
  player: PlayerState;
  /** A single high-speed normal contact, when supplied by the physics controller. */
  sprintImpact?: boolean;
  /** What E or Use would use on a draw, a press, a hold or an active duty step. Null otherwise or with nothing in reach. */
  target: Interaction | null;
}

/**
 * A part of the run that plugs into Game (Game.systems): people, duties, base life. Every hook but dispose is optional.
 * - anchors: the use targets it adds this step (findInteraction weighs them with the built-in ones).
 * - use: the player pressed E or Use on `t`; true when it handled it. Game asks every system before acting itself.
 * - step: each step of play, after the player moves and before the Husks.
 * - onClock: each event of the clock's own advance (a jump, a wake or sleep emits none).
 * - onDawn: each dawn of the run (the clock's own, a wake's, a debug jump's: Game's dawn flow), with `cycle`, the cycle
 *   it ends. Game calls it on every system, in order, before the dawn's save, so the save holds what it did.
 * - draw: each drawn frame, once the camera is placed and just before the render, with the draw `dt`: the clamped step
 *   dts summed since the last frame drawn (R20g: a frame the frame-rate limit skips keeps its time), at most one
 *   clampDt, 0 while paused; and the frame's real seconds `realDt`, summed the same way, which run on in a talk and a scene but are
 *   0 while the view is held (the pause menu: pause viewHeld).
 * - holding: true while it holds time still.
 * - filming: true while it films a cutscene, which holds time still too and outranks a talk (pause 'scene').
 * - dispose: the run is over; free what it made.
 */
export interface RunSystem {
  anchors?(tp: TimePoint): readonly UseAnchor[];
  use?(t: Interaction, f: StepFrame): boolean;
  step?(f: StepFrame): void;
  onClock?(e: ClockEvent, tp: TimePoint): void;
  onDawn?(cycle: number): void;
  draw?(dt: number, realDt: number): void;
  holding?(): boolean;
  filming?(): boolean;
  dispose(): void;
}
