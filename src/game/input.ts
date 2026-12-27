import { pad } from './gamepad';
import type { MoveInput } from './player';
import type { TouchFrame, TouchInput } from './touch';

export interface InputFrame extends MoveInput {
  /** E, once per press. */
  interact: boolean;
  /** E held down now, or the touch Use button's finger: a duty task's hold step counts while it is (people/tasks). */
  useHeld: boolean;
  /** F, once per press. */
  lantern: boolean;
  /** Tab or J, once per press. */
  journal: boolean;
  /** H opens the endings guide without revealing a solution. */
  hints?: boolean;
  /** Esc, once per press. */
  pause: boolean;
  /** M, once per press: the map pen. */
  pen: boolean;
  /**
   * Space or Esc held down now, or the touch Skip button's finger: a scene skips once it is held SCENES.skipHold s
   * (story/scene SkipHold). Input.poll always sets it; a frame made by hand may leave it out, as nothing held.
   */
  skipHeld?: boolean;
  /**
   * The left mouse button, once per press, while the pointer is locked and no scene is filmed, or the touch Fire button:
   * a shot while the gun is up at the exit. Input.poll always sets it; a frame made by hand may leave it out, as no press.
   */
  fire?: boolean;
  /**
   * The right mouse button held, only while the pointer is locked: in third person, the camera orbits round you and you
   * stand still (Game). Input.poll sets it only while held, so a frame made by hand may leave it out, as not held.
   */
  orbitHeld?: boolean;
  /**
   * Q held (beta stage 06): the call ring is open while it is, and the release calls the name picked. Input.poll sets it
   * only while held, so a frame made by hand may leave it out, as not held. The touch mouth button is the ring's own.
   */
  callHeld?: boolean;
  /**
   * X, once per press (beta stage 10): the delete tool raised or lowered (game/deleteTool). Input.poll sets it only on a
   * press, so a frame made by hand may leave it out, as none. The touch Raise / Lower is the tool's own button.
   */
  tool?: boolean;
}

const EDGE_KEYS = ['KeyE', 'KeyF', 'Tab', 'KeyJ', 'KeyH', 'Escape', 'KeyM', 'KeyC', 'KeyX'] as const;
type EdgeKey = (typeof EDGE_KEYS)[number];
const isEdgeKey = (code: string): code is EdgeKey => (EDGE_KEYS as readonly string[]).includes(code);

const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));

/** Whether `el` takes typed text (a name's field, a text box, an editable block): Space there is a space, not a jump. */
const typesText = (el: unknown): boolean => {
  if (el === null || typeof el !== 'object') return false;
  const e = el as { tagName?: unknown; isContentEditable?: unknown };
  return e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable === true;
};

/** The keys' frame with the touch controls' added: walking summed and held to ±1, look travel summed, presses ORed. */
export function withTouch(keys: InputFrame, t: TouchFrame): InputFrame {
  const frame: InputFrame = {
    forward: clamp1(keys.forward + t.forward),
    strafe: clamp1(keys.strafe + t.strafe),
    sprint: keys.sprint || t.sprint,
    lookDX: keys.lookDX + t.lookDX,
    lookDY: keys.lookDY + t.lookDY,
    crouch: keys.crouch || t.crouch,
    interact: keys.interact || t.interact,
    useHeld: keys.useHeld || t.useHeld,
    lantern: keys.lantern || t.lantern,
    journal: keys.journal || t.journal,
    pause: keys.pause || t.pause,
    pen: keys.pen,
    skipHeld: (keys.skipHeld ?? false) || t.skipHeld,
    fire: (keys.fire ?? false) || t.fire,
  };
  if (keys.orbitHeld) frame.orbitHeld = true; // the glass has no right button: the mouse's alone
  if (keys.callHeld) frame.callHeld = true;
  if (keys.hints) frame.hints = true;
  if (keys.tool) frame.tool = true;
  if (keys.jump || t.jump) frame.jump = true;
  return frame;
}

/**
 * Keyboard, mouse and pointer lock, read once per frame with poll(), plus the touch controls when given them. Movement
 * keys work with or without pointer lock; mouse look only counts while the element holds the lock, and never while a
 * scene is filmed. The right button is the third-person orbit while the lock is held, and the browser's context menu
 * is kept off the game then; unlocked (a menu, touch mode), a right click is the page's as ever.
 */
export class Input {
  locked = false;
  /** The mouse is free for the open journal while the run plays on (RunControl): Tab is still the game's. */
  reading = false;
  /**
   * A cutscene is playing (Game sets it each frame): the mouse looks nowhere, and Space, held to skip, is kept from
   * pressing whatever button has the focus, and is no jump.
   */
  filming = false;
  private readonly held = new Set<string>();
  private readonly pressed = new Set<EdgeKey>();
  private dx = 0;
  private dy = 0;
  /** The left button pressed under the lock since the last poll. */
  private fired = false;
  /** Space pressed (not a repeat, not in a scene, not into a text field) since the last poll: a jump. */
  private jumped = false;
  /** The right button went down while locked and has not come up, nor the lock gone, nor the window blurred. */
  private orbit = false;

  constructor(
    private readonly element: HTMLElement,
    private readonly doc: Document = element.ownerDocument,
    private readonly touch: TouchInput | null = null,
  ) {
    doc.addEventListener('keydown', this.onKeyDown);
    doc.addEventListener('keyup', this.onKeyUp);
    doc.addEventListener('mousemove', this.onMouseMove);
    doc.addEventListener('mousedown', this.onMouseDown);
    doc.addEventListener('mouseup', this.onMouseUp);
    doc.addEventListener('contextmenu', this.onContextMenu);
    doc.addEventListener('pointerlockchange', this.onLockChange);
    doc.defaultView?.addEventListener('blur', this.onBlur);
  }

  /** Chrome rejects a request made too soon after Esc released the lock; the next click simply tries again. */
  requestLock(): void {
    try {
      const req = this.element.requestPointerLock() as Promise<void> | undefined;
      req?.catch(() => {});
    } catch {
      // Some browsers throw instead of rejecting.
    }
  }

  /** Forgets presses and mouse travel not yet polled, so nothing from before a pause or a start fires after it. */
  flush(): void {
    pad.flush();
    this.pressed.clear();
    this.dx = this.dy = 0;
    this.fired = false;
    this.jumped = false;
    this.touch?.poll(); // its taps and look travel go the same way; a held stick holds on
  }

  /**
   * Lets go of every key held and every press not yet polled, as if all were released: for a panel that takes the
   * keyboard (the name entry), whose keyups never reach here, so a key held as it opened would stay held after it.
   */
  releaseAll(): void {
    this.held.clear();
    this.flush();
  }

  /**
   * 1 while a walking key is held, the letter or its arrow. The arrows did nothing, and a first-time player who tried
   * them stood there and was told nothing (blind play, round 6). Over the open journal they are the map's.
   */
  private down(letter: string, arrow: string): 0 | 1 {
    return this.held.has(letter) || (!this.reading && this.held.has(arrow)) ? 1 : 0;
  }

  /** This frame's input. Mouse deltas and edge-triggered keys are consumed. */
  poll(): InputFrame {
    const k = this.held;
    const frame: InputFrame = {
      forward: this.down('KeyW', 'ArrowUp') - this.down('KeyS', 'ArrowDown'),
      strafe: this.down('KeyD', 'ArrowRight') - this.down('KeyA', 'ArrowLeft'),
      sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
      lookDX: this.dx,
      lookDY: this.dy,
      crouch: this.pressed.has('KeyC'),
      interact: this.pressed.has('KeyE'),
      useHeld: k.has('KeyE'),
      lantern: this.pressed.has('KeyF'),
      journal: this.pressed.has('Tab') || this.pressed.has('KeyJ'),
      pause: this.pressed.has('Escape'),
      pen: this.pressed.has('KeyM'),
      skipHeld: k.has('Space') || k.has('Escape'),
      fire: this.fired,
    };
    if (this.orbit) frame.orbitHeld = true;
    if (k.has('KeyQ')) frame.callHeld = true;
    if (this.pressed.has('KeyH')) frame.hints = true;
    if (this.pressed.has('KeyX')) frame.tool = true;
    if (this.jumped && !this.filming) frame.jump = true; // a press as a scene began is its skip's, not a jump
    this.dx = this.dy = 0;
    this.fired = false;
    this.jumped = false;
    this.pressed.clear();
    return pad.mix(this.touch ? withTouch(frame, this.touch.poll()) : frame, this.filming);
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKeyDown);
    this.doc.removeEventListener('keyup', this.onKeyUp);
    this.doc.removeEventListener('mousemove', this.onMouseMove);
    this.doc.removeEventListener('mousedown', this.onMouseDown);
    this.doc.removeEventListener('mouseup', this.onMouseUp);
    this.doc.removeEventListener('contextmenu', this.onContextMenu);
    this.doc.removeEventListener('pointerlockchange', this.onLockChange);
    this.doc.defaultView?.removeEventListener('blur', this.onBlur);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // Unlocked (or disengaged in touch mode), a menu is up and Tab moves its focus.
    if (e.code === 'Tab' && (this.locked || this.reading || this.touch?.engaged)) e.preventDefault();
    if (e.code === 'Space') this.onSpace(e);
    if (isEdgeKey(e.code) && (e.code !== 'KeyH' || !(typesText(e.target) || e.altKey || e.metaKey || e.ctrlKey)) && !e.repeat && !this.held.has(e.code)) this.pressed.add(e.code);
    if (!(e.defaultPrevented && e.code.startsWith('Arrow'))) this.held.add(e.code); // an arrow a panel took (the board's tabs) walks nobody
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && this.filming && !this.typing(e)) e.preventDefault(); // a button takes Space's click as it comes up
    this.held.delete(e.code);
  };

  /**
   * Space down: in a scene, held, it is the skip (skipHeld) and nothing else; in play a press is a jump, once (not its
   * auto-repeat). Into a text field (the name's) it is a space, left alone. In a scene it is kept from pressing a button
   * that has the focus; out of one the page has it as ever.
   */
  private onSpace(e: KeyboardEvent): void {
    if (this.typing(e)) return;
    if (this.filming) e.preventDefault();
    if (!this.filming && !e.repeat && !this.held.has('Space')) this.jumped = true;
  }

  /** Whether the key goes into a text field: the event's target's, or the page's focus. */
  private typing(e: KeyboardEvent): boolean {
    return typesText(e.target) || typesText(this.doc.activeElement);
  }

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.locked || this.filming) return;
    this.dx += e.movementX;
    this.dy += e.movementY;
  };

  /**
   * Under the lock, the left button is a shot (the gun at the exit), and the right is the orbit until it comes up
   * (third person). The click that takes the lock is not a shot, as it is not yet held. Any other button is neither.
   */
  private readonly onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0 && this.locked && !this.filming) this.fired = true;
    if (e.button === 2 && this.locked) this.orbit = true;
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) this.orbit = false;
  };

  /** In play the right button is the orbit, never the browser's menu; unlocked, a right click is the page's. */
  private readonly onContextMenu = (e: Event): void => {
    if (this.locked) e.preventDefault();
  };

  /** The lock gone (Esc), no button-up may ever come: the orbit lets go with it, and a shot not yet polled is dropped. */
  private readonly onLockChange = (): void => {
    this.locked = this.doc.pointerLockElement === this.element;
    if (!this.locked) {
      this.dx = this.dy = 0;
      this.fired = false;
      this.orbit = false;
    }
  };

  /** Keys and the right button released while the window is unfocused never send keyup or mouseup; drop them so nothing sticks. */
  private readonly onBlur = (): void => {
    this.held.clear();
    this.orbit = false;
  };
}
