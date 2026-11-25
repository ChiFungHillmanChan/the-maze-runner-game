import type { MoveInput } from './player';

export interface InputFrame extends MoveInput {
  /** E, once per press. */
  interact: boolean;
  /** F, once per press. */
  lantern: boolean;
  /** Tab, once per press. */
  journal: boolean;
  /** Esc, once per press. */
  pause: boolean;
  /** M, once per press: the map pen. */
  pen: boolean;
}

const EDGE_KEYS = ['KeyE', 'KeyF', 'Tab', 'Escape', 'KeyM'] as const;
type EdgeKey = (typeof EDGE_KEYS)[number];
const isEdgeKey = (code: string): code is EdgeKey => (EDGE_KEYS as readonly string[]).includes(code);

/**
 * Keyboard, mouse and pointer lock, read once per frame with poll(). Movement keys work with or without
 * pointer lock; mouse look only counts while the element holds the lock.
 */
export class Input {
  locked = false;
  private readonly held = new Set<string>();
  private readonly pressed = new Set<EdgeKey>();
  private dx = 0;
  private dy = 0;

  constructor(private readonly element: HTMLElement, private readonly doc: Document = element.ownerDocument) {
    doc.addEventListener('keydown', this.onKeyDown);
    doc.addEventListener('keyup', this.onKeyUp);
    doc.addEventListener('mousemove', this.onMouseMove);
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
    this.pressed.clear();
    this.dx = this.dy = 0;
  }

  /** This frame's input. Mouse deltas and edge-triggered keys are consumed. */
  poll(): InputFrame {
    const k = this.held;
    const frame: InputFrame = {
      forward: (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0),
      strafe: (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0),
      sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
      lookDX: this.dx,
      lookDY: this.dy,
      interact: this.pressed.has('KeyE'),
      lantern: this.pressed.has('KeyF'),
      journal: this.pressed.has('Tab'),
      pause: this.pressed.has('Escape'),
      pen: this.pressed.has('KeyM'),
    };
    this.dx = this.dy = 0;
    this.pressed.clear();
    return frame;
  }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKeyDown);
    this.doc.removeEventListener('keyup', this.onKeyUp);
    this.doc.removeEventListener('mousemove', this.onMouseMove);
    this.doc.removeEventListener('pointerlockchange', this.onLockChange);
    this.doc.defaultView?.removeEventListener('blur', this.onBlur);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Tab' && this.locked) e.preventDefault(); // unlocked, a menu is up and Tab moves its focus
    if (isEdgeKey(e.code) && !e.repeat && !this.held.has(e.code)) this.pressed.add(e.code);
    this.held.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    this.dx += e.movementX;
    this.dy += e.movementY;
  };

  private readonly onLockChange = (): void => {
    this.locked = this.doc.pointerLockElement === this.element;
    if (!this.locked) this.dx = this.dy = 0;
  };

  /** Keys released while the window is unfocused never send keyup; drop them so nothing sticks. */
  private readonly onBlur = (): void => {
    this.held.clear();
  };
}
