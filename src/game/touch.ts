import { CONFIG } from '../config';
import type { PauseReason } from './pause';
import type { MoveInput } from './player';

// Touch mode's rules, apart from the DOM (ui/touchControls.ts): when it is on, the stick, look and finger tracking,
// engagement (touch mode's pointer lock) and when the controls are up.

/**
 * A frame of the touch controls, with InputFrame's meanings: `crouch` is a tap of the Crouch button. The map pen has no
 * button: it is Draw on the Map tab.
 */
export interface TouchFrame extends MoveInput {
  /** Use, once per tap. */
  interact: boolean;
  /** The Use button's finger is down (FingerTracker.useHeld): a hold step counts while it is. */
  useHeld: boolean;
  /** Lantern, once per tap. */
  lantern: boolean;
  /** Journal, once per tap. */
  journal: boolean;
  /** Pause, once per tap. */
  pause: boolean;
  /** The Skip button's finger is down (FingerTracker.skipHeld): in a scene, a hold skips it. */
  skipHeld: boolean;
  /** Fire, once per tap: up only while the gun is (the 'aim' set). */
  fire: boolean;
}

/** The touch controls as Input reads them. */
export interface TouchInput {
  /** The run has the player (Start or Resume) and has not let go since (Pause, a hidden tab). */
  readonly engaged: boolean;
  /** This frame's controls. Look travel and taps are consumed. */
  poll(): TouchFrame;
}

/**
 * Where a finger landed: the stick walks, look turns the view. Buttons take their own fingers; the Use button's is
 * tracked too (`use`), since a hold step counts while it stays down, and so is the Skip button's (`skip`), held to skip a scene.
 */
export type Zone = 'stick' | 'look' | 'use' | 'skip';

/** What changes whether the run has the player in touch mode. Portrait and landscape: the device turned. */
export type EngageEvent = 'resume' | 'pause' | 'hidden' | 'portrait' | 'landscape';

/** Touch controls when the main pointer is a finger, or with ?touch=1 for testing on a desktop. */
export function touchModeWanted(env: { coarse: boolean; search: string }): boolean {
  return env.coarse || /[?&]touch=1\b/.test(env.search);
}

/**
 * How touch mode stands in the session: 'off' (desktop play), 'load' (on from the page's load, a finger-first device
 * or ?touch=1, for the whole session) or 'late' (on since a first touch, on a device with a fine pointer at load).
 */
export type TouchMode = 'off' | 'load' | 'late';

/** Touch mode as the page loads, from touchModeWanted. */
export const touchModeAtLoad = (wanted: boolean): TouchMode => (wanted ? 'load' : 'off');

/**
 * Whether a press of a pointer of `pointerType` (PointerEvent.pointerType) turns touch mode off again. Only a mouse,
 * and only a touch mode that came on late: a touchscreen laptop tapped once goes back to the mouse and its pointer
 * lock, and a touch after that turns touch mode on again, so the last pointer wins. A pen or a finger never switches
 * back. Touch mode from load stays on, so ?touch=1 with a mouse keeps working, and an iPad stays touch-first.
 */
export function pressEndsTouch(mode: TouchMode, pointerType: string): boolean {
  return mode === 'late' && pointerType === 'mouse';
}

/** The zone a finger landing at screen x takes, on a screen `width` px wide. */
export function zoneAt(x: number, width: number): 'stick' | 'look' {
  return x < CONFIG.TOUCH.stickZone * width ? 'stick' : 'look';
}

/**
 * The walk a stick pushed (dx, dy) screen px from where the thumb landed gives: up the screen is forward. Analog up to
 * the ring, then held at full tilt; still inside the dead zone. `past`: the thumb is out past the ring (sprintPast of
 * its radius or more) leaning forward, where it sprints once it has stayed sprintHold seconds (FingerTracker.take).
 * Full tilt at the ring itself only walks.
 */
export function stickVector(dx: number, dy: number): { forward: number; strafe: number; past: boolean } {
  const T = CONFIG.TOUCH;
  const tilt = Math.hypot(dx, dy) / T.stickRadius;
  if (tilt < T.deadZone) return { forward: 0, strafe: 0, past: false };
  const k = 1 / (T.stickRadius * Math.max(1, tilt));
  const forward = -dy * k + 0; // + 0: no -0 when dy is 0
  const strafe = dx * k + 0;
  return { forward, strafe, past: tilt >= T.sprintPast && forward > 0.5 };
}

/**
 * Whether the stick sprints this frame: its thumb has been out past the ring, leaning forward, since `pastSince` (ms,
 * null when it is not out there now) and it is `now` (ms). Out for sprintHold seconds, it sprints; back inside, or
 * turned aside, the time starts again from nothing.
 */
export function stickSprints(pastSince: number | null, now: number): boolean {
  return pastSince !== null && now - pastSince >= CONFIG.TOUCH.sprintHold * 1000;
}

/**
 * Whether the run has the player after `e`: Start and Resume engage; Pause, a hidden tab and turning upright let go.
 * Turning sideways again changes nothing: the run waits for the Resume tap.
 */
export function engagedAfter(engaged: boolean, e: EngageEvent): boolean {
  switch (e) {
    case 'resume':
      return true;
    case 'pause':
    case 'hidden':
    case 'portrait':
      return false;
    case 'landscape':
      return engaged;
  }
}

/** The Crouch button's label: what a tap on it will do. */
export function crouchLabel(crouched: boolean): 'Crouch' | 'Stand' {
  return crouched ? 'Stand' : 'Crouch';
}

/** A frame's taps on the touch buttons: TouchFrame's once-per-tap fields (Jump's may be left out, as no tap). */
export type TouchTaps = Pick<TouchFrame, 'interact' | 'crouch' | 'lantern' | 'journal' | 'pause' | 'fire' | 'jump'>;

/**
 * A frame of the touch controls from the fingers (FingerTracker.take) and the taps since the last, as TouchSource.poll
 * sends it. The stick never stands a crouched player up (ruling P2-R20): at full tilt they creep on at CROUCH.walk,
 * and only the Stand button gets them up (a keyboard's Shift still does). `crouched` is the player as the button shows
 * them (setCrouched). A tap on it this frame turns that over, so a tap on Stand at full tilt gets up and sprints at
 * once, and a tap on Crouch creeps at once. `useHeld` and `skipHeld` are the Use and Skip buttons' fingers, still down
 * (FingerTracker.useHeld, skipHeld).
 */
export function touchFrame(move: Omit<MoveInput, 'crouch'>, taps: TouchTaps, crouched: boolean, useHeld = false, skipHeld = false): TouchFrame {
  const creeping = crouched !== taps.crouch;
  const frame: TouchFrame = { ...move, ...taps, useHeld, skipHeld, sprint: move.sprint && !creeping };
  if (!taps.jump) delete frame.jump; // only a tap's frame says jump, as the keys' does
  return frame;
}

/** Whether the "turn your device sideways" card is up: touch mode is landscape only. A tall desktop window plays on. */
export function shouldGate(env: { touch: boolean; portrait: boolean }): boolean {
  return env.touch && env.portrait;
}

/**
 * Which of the touch controls are up: all of them, only the Skip button, the gun's set (`aim`: Fire, Use, Journal and
 * Pause, with the look anywhere off a button and no stick), only Pause over the mission board (`board`), or none.
 */
export type ControlsShown = 'all' | 'skip' | 'aim' | 'board' | 'none';

/**
 * Which touch controls are up: in touch mode, all of them while the run plays and under the journal while the pen
 * draws, the gun's set while the run plays with the gun up (`armed`, StoryRules.armed), and only Skip while a scene
 * plays. The mission board holds the run as a menu does (`board`: it is what is open), and under it Pause alone stays
 * up, to put it away as Esc does, so the board never rests on its Close button alone. Any other pause has a menu, the
 * exit panel or the end screen up, and they hide.
 */
export function controlsShown(touch: boolean, reason: PauseReason | null, drawing: boolean, armed = false, board = false): ControlsShown {
  if (!touch) return 'none';
  if (reason === null && armed) return 'aim';
  if (reason === null || (reason === 'menu' && drawing)) return 'all';
  if (reason === 'menu' && board) return 'board';
  return reason === 'scene' ? 'skip' : 'none';
}

interface Finger {
  zone: Zone;
  /** Where it landed: the stick's centre. */
  x0: number;
  y0: number;
  x: number;
  y: number;
}

/**
 * Every finger on the controls, each by its pointerId: one on the stick, one looking, one on the Use button and one on
 * the Skip button at most, so two thumbs walk and look at once, or one holds Use. A finger lifted or cancelled lets go
 * of whatever it held, so the player never walks on alone and no hold step (or skip) counts on.
 */
export class FingerTracker {
  private readonly fingers = new Map<number, Finger>();
  /** Look travel in px since the last take(). */
  private lookX = 0;
  private lookY = 0;
  /** When (ms, `now`) the stick's thumb went out past the ring leaning forward, as take() saw it; null while it is not. */
  private pastSince: number | null = null;
  /** Whether the last take() sprinted: the ring shows it. */
  sprinting = false;

  /** `now`: the clock, in ms (performance.now in the game; a test's own). */
  constructor(private readonly now: () => number = () => performance.now()) {}

  /**
   * A finger lands at (x, y) in `zone`. False, and it is ignored, when another finger holds that zone. A pointerId
   * already down is a finger whose lift never came: it lets go first, so it can never walk on by itself.
   */
  down(id: number, x: number, y: number, zone: Zone): boolean {
    this.fingers.delete(id);
    if (this.held(zone)) return false;
    this.fingers.set(id, { zone, x0: x, y0: y, x, y });
    return true;
  }

  move(id: number, x: number, y: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    if (f.zone === 'look') {
      this.lookX += x - f.x;
      this.lookY += y - f.y;
    }
    f.x = x;
    f.y = y;
  }

  /** The finger lifted. */
  up(id: number): void {
    this.fingers.delete(id);
  }

  /** The browser took the finger (a notification, a system gesture): it lets go, as if lifted. */
  cancel(id: number): void {
    this.fingers.delete(id);
  }

  /** Drops every finger and any look travel not yet taken. A finger still down must land again to count. */
  release(): void {
    this.fingers.clear();
    this.lookX = this.lookY = 0;
    this.pastSince = null;
    this.sprinting = false;
  }

  /** The stick while a finger holds it: its centre, and the knob's offset from it, held to the ring. */
  stick(): { x: number; y: number; dx: number; dy: number } | null {
    const f = this.held('stick');
    if (!f) return null;
    const r = CONFIG.TOUCH.stickRadius;
    const dx = f.x - f.x0, dy = f.y - f.y0;
    const k = Math.min(1, r / (Math.hypot(dx, dy) || 1));
    return { x: f.x0, y: f.y0, dx: dx * k + 0, dy: dy * k + 0 };
  }

  /** Whether the Use button's finger is down: held from its pointerdown until it lifts, is cancelled or is released. */
  get useHeld(): boolean {
    return this.held('use') !== null;
  }

  /** Whether the Skip button's finger is down: held from its pointerdown until it lifts, is cancelled or is released. */
  get skipHeld(): boolean {
    return this.held('skip') !== null;
  }

  /**
   * This frame's walk and look. The look travel is consumed; the stick holds as long as its finger does. It sprints
   * once its thumb has stayed out past the ring, leaning forward, for sprintHold seconds (stickSprints); a lifted or
   * cancelled stick starts that time again.
   */
  take(): Omit<MoveInput, 'crouch'> {
    const s = this.held('stick');
    const { forward, strafe, past } = s ? stickVector(s.x - s.x0, s.y - s.y0) : { forward: 0, strafe: 0, past: false };
    const now = this.now();
    if (!past) this.pastSince = null;
    else this.pastSince ??= now;
    this.sprinting = stickSprints(this.pastSince, now);
    const k = CONFIG.TOUCH.lookScale;
    const frame = { forward, strafe, sprint: this.sprinting, lookDX: this.lookX * k, lookDY: this.lookY * k };
    this.lookX = this.lookY = 0;
    return frame;
  }

  private held(zone: Zone): Finger | null {
    for (const f of this.fingers.values()) if (f.zone === zone) return f;
    return null;
  }
}
