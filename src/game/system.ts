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
  input: InputFrame;
  player: PlayerState;
  /** What E or Use would use this step: null with none in reach, while hidden or with an overlay up. */
  target: Interaction | null;
}

/**
 * A part of the run that plugs into Game (Game.systems): people, duties, base life. Every hook but dispose is optional.
 * - anchors: the use targets it adds this step (findInteraction weighs them with the built-in ones).
 * - use: the player pressed E or Use on `t`; true when it handled it. Game asks every system before acting itself.
 * - step: each step of play, after the player moves and before the Husks.
 * - onClock: each event of the clock's own advance (a jump, a wake or sleep emits none).
 * - draw: each drawn frame, once the camera is placed and just before the render, with the game step's `dt` (0 while
 *   paused) and the frame's real seconds `realDt`.
 * - holding: true while it holds time still.
 * - dispose: the run is over; free what it made.
 */
export interface RunSystem {
  anchors?(tp: TimePoint): readonly UseAnchor[];
  use?(t: Interaction, f: StepFrame): boolean;
  step?(f: StepFrame): void;
  onClock?(e: ClockEvent, tp: TimePoint): void;
  draw?(dt: number, realDt: number): void;
  holding?(): boolean;
  dispose(): void;
}
