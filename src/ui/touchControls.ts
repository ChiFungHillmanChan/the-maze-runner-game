import { CONFIG } from '../config';
import { FingerTracker, crouchLabel, touchFrame, zoneAt, type ControlsShown, type TouchFrame, type TouchInput, type TouchTaps } from '../game/touch';

// Touch mode's controls over the view: a floating stick in the left part of the screen, look anywhere else, and the
// Use, Crouch, Jump, Lantern, Journal and Pause buttons; Use also counts while held (a duty's hold step). While a scene
// plays only the Skip button is up, held to skip, under the scene's own skip hint and ring. While the gun is up (the
// 'aim' set) Fire stands where Crouch was, the stick, Crouch, Jump and Lantern go, and a drag anywhere off a button looks. While the
// mission board is read (the 'board' set) only Pause is up, over the board. The rules live in game/touch.ts; this is
// their DOM.

type Tap = keyof TouchTaps;

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/**
 * The touch controls, one layer of a run's UI. Every finger is tracked by its pointerId, so the stick, a look drag and
 * a button can all be held at once. Buttons take their own fingers and never start a look. Hidden (show('none')) when
 * not in touch mode and while a menu, the exit panel or the end screen is up; in a scene (show('skip')) the layer's
 * `touch-filming` class leaves only Skip, and a finger anywhere else does nothing. Each change lets go of every finger.
 */
export class TouchSource implements TouchInput {
  /** The run has the player: Start and Resume engage; Pause and a hidden tab let go. Touch mode's pointer lock. */
  engaged = false;
  private readonly root: HTMLElement;
  private readonly ring: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly use: HTMLButtonElement;
  private readonly crouch: HTMLButtonElement;
  private readonly lantern: HTMLButtonElement;
  /** Jump (game/jump), by the stick's sprint side: between Crouch and Lantern. */
  private readonly jump: HTMLButtonElement;
  /** Fire: up only in the 'aim' set. */
  private readonly fire: HTMLButtonElement;
  private readonly fingers = new FingerTracker();
  /** Which controls are up (show). */
  private shown: ControlsShown = 'none';
  private readonly taps: Record<Tap, boolean> = { interact: false, crouch: false, lantern: false, journal: false, pause: false, fire: false, jump: false };
  /** The Use button's verb; null dims it, and a tap on it does nothing. */
  private useLabel: string | null = null;
  /** Whether the Crouch button says Stand (setCrouched). */
  private crouched = false;

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.root = div(doc, 'touch');
    this.root.hidden = true;
    this.root.style.setProperty('--stick-r', `${CONFIG.TOUCH.stickRadius}px`); // the ring is full tilt: CSS draws it from this
    this.ring = this.root.appendChild(div(doc, 'touch-stick'));
    this.knob = this.ring.appendChild(div(doc, 'touch-knob'));
    this.ring.hidden = true;
    const button = (className: string, text: string, tap: Tap): HTMLButtonElement => {
      const b = Object.assign(doc.createElement('button'), { className: `touch-button ${className}`, textContent: text, type: 'button' });
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); // no focus, no emulated mouse events
        e.stopPropagation(); // a button never starts a look
        // Use is held as well as tapped, as E is: its finger is tracked until it lifts, wherever it goes (its up and
        // cancel bubble to the layer's own listeners, which let go of it). Held while dimmed too, as a held E is.
        if (tap === 'interact' && this.fingers.down(e.pointerId, e.clientX, e.clientY, 'use')) {
          try {
            b.setPointerCapture(e.pointerId);
          } catch {
            this.fingers.cancel(e.pointerId); // already gone: its lift may never come, so it holds nothing
          }
        }
        if (tap === 'interact' && this.useLabel === null) return; // dimmed: nothing in reach
        this.taps[tap] = true;
        b.classList.add('down');
      });
      const up = (): void => b.classList.remove('down');
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(type, up);
      this.root.append(b);
      return b;
    };
    this.use = button('touch-use dim', 'Use', 'interact');
    this.crouch = button('touch-crouch', crouchLabel(false), 'crouch');
    this.lantern = button('touch-lantern', 'Lantern', 'lantern');
    this.jump = button('touch-jump', 'Jump', 'jump');
    button('touch-journal', 'Journal', 'journal');
    button('touch-pause', 'Pause', 'pause');
    this.fire = button('touch-fire', 'Fire', 'fire');
    this.fire.hidden = true;
    this.skipButton(doc);
    // A tap's click comes after the finger lifts, at the same spot, and by then the pause menu, the journal or the exit
    // panel can be up there: Pause would resume at once. The controls act on the press, so their fingers make no click.
    const noClick = (e: TouchEvent): void => {
      if (e.cancelable) e.preventDefault();
    };
    this.root.addEventListener('touchstart', noClick, { passive: false });
    this.root.addEventListener('touchend', noClick, { passive: false });
    this.root.addEventListener('pointerdown', this.onDown);
    this.root.addEventListener('pointermove', this.onMove);
    this.root.addEventListener('pointerup', this.onLift);
    this.root.addEventListener('pointercancel', this.onLift);
    this.root.addEventListener('lostpointercapture', this.onLift);
    uiRoot.append(this.root);
  }

  poll(): TouchFrame {
    // Crouched, the stick creeps (P2-R20); the Use finger still down holds Use, and the Skip finger holds the skip.
    const frame = touchFrame(this.fingers.take(), this.taps, this.crouched, this.fingers.useHeld, this.fingers.skipHeld);
    this.ring.classList.toggle('sprint', frame.sprint); // the ring lights while the stick sprints
    this.taps.interact = this.taps.crouch = this.taps.lantern = this.taps.journal = this.taps.pause = this.taps.fire = this.taps.jump = false;
    return frame;
  }

  /** Drops every finger: the stick lets go and a look drag stops. A finger still down must land again. */
  release(): void {
    this.fingers.release();
    for (const b of this.root.querySelectorAll('.touch-button.down')) b.classList.remove('down');
    this.drawStick();
  }

  /** The Use button's verb (Take, Hide, Step out, Sleep, Panel), or null to dim it while nothing is in reach. */
  setUse(label: string | null): void {
    if (label === this.useLabel) return;
    this.useLabel = label;
    if (label !== null) this.use.textContent = label; // dimmed, it keeps its last verb rather than flicker
    this.use.classList.toggle('dim', label === null);
  }

  /** The Crouch button's label follows the player: Stand while crouched, Crouch while not (crouchLabel). */
  setCrouched(on: boolean): void {
    if (on === this.crouched) return;
    this.crouched = on;
    this.crouch.textContent = crouchLabel(on);
  }

  /**
   * While seated in the truck: Crouch and Jump are put away and the rest stay. The stick drives, the look drag turns
   * the view and Use says Get out. They go by an inline display of their own, not by `hidden`: `hidden` hides a touch
   * button too (00-hidden.css), but show() sets it for the gun's set, and each switch must leave the other's alone.
   */
  setDriving(on: boolean): void {
    this.crouch.style.display = this.jump.style.display = on ? 'none' : '';
  }

  /**
   * Puts up all the controls, only Skip (a scene), the gun's set (Fire, Use, Journal and Pause), only Pause (the
   * mission board: the layer's `touch-board` class lifts it over the board and lets every other finger through to it,
   * 09-touch.css) or none. Every change lets go of every finger, so nothing walks on into a scene and a Skip finger
   * still down never carries out of one.
   */
  show(which: ControlsShown): void {
    if (which === this.shown) return;
    this.shown = which;
    this.root.hidden = which === 'none';
    this.root.classList.toggle('touch-filming', which === 'skip');
    this.root.classList.toggle('touch-board', which === 'board');
    const aim = which === 'aim';
    this.root.classList.toggle('touch-aim', aim);
    this.fire.hidden = !aim;
    this.crouch.hidden = this.lantern.hidden = this.jump.hidden = aim;
    this.release();
  }

  /**
   * The Skip button, up only in a scene: held, not tapped. Its finger is tracked until it lifts, wherever it goes (its
   * up and cancel bubble to the layer's own listeners, which let go of it). It has no words of its own: the scene's
   * hint and ring are drawn over it (ui/cutscene, which takes no touches).
   */
  private skipButton(doc: Document): void {
    const b = Object.assign(doc.createElement('button'), { className: 'touch-button touch-skip', textContent: '', type: 'button' });
    b.setAttribute('aria-label', 'Hold to skip');
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.fingers.down(e.pointerId, e.clientX, e.clientY, 'skip')) return;
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        this.fingers.cancel(e.pointerId);
        return;
      }
      b.classList.add('down');
    });
    const up = (): void => b.classList.remove('down');
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(type, up);
    this.root.append(b);
  }

  private readonly onDown = (e: PointerEvent): void => {
    e.preventDefault();
    if (e.button !== 0 || this.shown === 'skip' || this.shown === 'board') return; // in a scene, or under the mission board, the stick and look are not there
    // Drawn either way: landing again under a stale pointerId lets go of what that finger held, even when refused.
    // With the gun up there is no stick: a drag anywhere off a button looks.
    const zone = this.shown === 'aim' ? 'look' : zoneAt(e.clientX, this.root.clientWidth);
    if (this.fingers.down(e.pointerId, e.clientX, e.clientY, zone)) {
      try {
        this.root.setPointerCapture(e.pointerId); // its moves and lift come here wherever the finger goes
      } catch {
        // The pointer is already gone, so its lift may never reach us: it lets go now rather than walk on alone.
        this.fingers.cancel(e.pointerId);
      }
    }
    this.drawStick();
  };

  private readonly onMove = (e: PointerEvent): void => {
    this.fingers.move(e.pointerId, e.clientX, e.clientY);
    this.drawStick();
  };

  /** Lifted, cancelled by the browser, or its capture lost: the finger lets go of whatever it held. */
  private readonly onLift = (e: PointerEvent): void => {
    if (e.type === 'pointerup') this.fingers.up(e.pointerId);
    else this.fingers.cancel(e.pointerId);
    this.drawStick();
  };

  /** The ring where the stick's thumb landed and the knob at its push, shown only while the stick is held. */
  private drawStick(): void {
    const s = this.fingers.stick();
    this.ring.hidden = s === null;
    if (!s) return;
    this.ring.style.transform = `translate(${s.x}px, ${s.y}px)`;
    this.knob.style.transform = `translate(${s.dx}px, ${s.dy}px)`;
  }
}
