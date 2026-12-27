import type { AudioEngine } from '../audio/audio';
import type { RunState } from '../core/rules';
import { exitPanelPauses } from '../ui/exitPanel';
import { miniMapTapOpens } from '../ui/miniMap';
import { penExit } from '../ui/pen';
import type { GameUi } from './gameUi';
import { pad } from './gamepad';
import type { Input } from './input';
import { HeldRedraw, LockWait, PauseWatch, canvasClickLocks, runLocked, type PauseReason } from './pause';
import { controlsShown, engagedAfter } from './touch';

/** What RunControl reads of the run, and what it tells the session (GameHooks). */
export interface ControlHost {
  readonly input: Input;
  readonly ui: GameUi;
  readonly audio: AudioEngine;
  readonly hooks: {
    /** True while a menu of the session's is over the run (settings). */
    menuOpen(): boolean;
    /** The pause reason changed; null means running again. */
    onPause(reason: PauseReason | null): void;
  };
  status(): RunState['status'];
  /** The exit door is sinking (Doors.escaping): the escape needs no input. */
  escaping(): boolean;
  /** A run system holds time still (RunSystem.holding): a conversation is open. */
  holding(): boolean;
  /** Whether a frame at `now` (ms) may draw, as the frame-rate limit says; none lets every frame draw. */
  drawGate?: (now: number) => boolean;
  /** A run system films a cutscene (RunSystem.filming): time stands still, and a lost lock waits for its end. */
  filming(): boolean;
  /** The exit's panel is live (StoryRules.exitLive, the final run): open, it holds no time still (exitPanelPauses). */
  exitLive(): boolean;
  /** The gun is up at the exit (StoryRules.armed): touch mode shows the 'aim' set. None is never armed. */
  armed?: () => boolean;
}

/**
 * The run's hold on the player: the pointer lock on a desktop, or engagement in touch mode (and the rotate card), the
 * listeners that hear the lock and the tab come and go, and the pause all that makes (PauseWatch), with the wait for a
 * lock (LockWait) and the held view's redraw (HeldRedraw).
 */
export class RunControl {
  /** Why the run is paused (null while it runs), and whether the sound is suspended for it. */
  private readonly pause = new PauseWatch();
  /** A pointer lock asked for and not yet answered: the run waits for it without the pause menu (M3). */
  private readonly lockWait = new LockWait();
  /** The scene costs a full render; held still under a menu it is redrawn only now and then (M16). */
  private readonly redraw = new HeldRedraw();
  private readonly doc: Document;
  /** Touch mode: see the getter. */
  private touchMode = false;
  /** Touch mode held upright: the rotate card is up, and nothing engages the run until it is sideways again. */
  private upright = false;
  /** The live panel (the final run's) was open at the last checkPause: its close takes the mouse back. */
  private livePanelWasOpen = false;
  /** The lock was given up for the open journal (stepBook): the cursor is the reader's. */
  private bookMouse = false;

  constructor(private readonly h: ControlHost, private readonly canvas: HTMLCanvasElement, touch: boolean) {
    this.doc = canvas.ownerDocument;
    this.setTouch(touch);
    canvas.addEventListener('click', this.onCanvasClick);
    // A hidden tab stops requestAnimationFrame, so the pause (and the sound going off) cannot wait for a frame.
    this.doc.addEventListener('visibilitychange', this.onFocusChange);
    this.doc.addEventListener('pointerlockchange', this.onLockAnswer);
    this.doc.addEventListener('pointerlockerror', this.onLockAnswer);
    // The map pen: Done or M takes the mouse back (in touch mode, engages). Esc leaves it free (disengaged), so the run
    // lands on its pause menu.
    h.ui.journal.onPenDone = (how) => {
      if (penExit(how).relock) this.requestLock();
      else if (this.touch) this.disengage('pause');
    };
    // A tap on the mini map opens the journal map only when the Journal button would: Game refuses the journal while
    // a page, the exit panel or the escape holds the run, and from inside the vines. Weighed at the tap.
    h.ui.miniMapTaps = () => {
      const { ui } = this.h;
      return miniMapTapOpens({
        controlsUp: controlsShown(this.touch, this.pause.reason, ui.journal.drawing) === 'all', pageOpen: ui.pageOverlay.isOpen,
        exitPanelOpen: ui.exitPanel.isOpen, escaping: this.h.escaping(), hidden: ui.playerHidden,
      });
    };
  }

  /** Touch mode: the touch controls are up, prompts drop their key hints, and engagement stands in for the pointer lock. */
  get touch(): boolean {
    return this.touchMode;
  }

  /**
   * Turns touch mode on or off, mid-run too; the pointer lock and engagement never hold together after either.
   * - On (the session's first touch): a run playing under the pointer lock plays on engaged, with the mouse freed, so
   *   the Pause button (not the lock) is what pauses it.
   * - Off (a mouse press after a late first touch): engagement lets go, as it no longer stands in for the lock. A run
   *   that was playing asks for the lock in that press (a user gesture); a refusal lands on "Click to resume". Not
   *   under the final run's exit panel, which plays on with the mouse free (checkPause): a lock taken there would hold
   *   the cursor under the panel, and its glyphs could not be clicked until Esc. Its close asks for the lock.
   */
  setTouch(on: boolean): void {
    if (on === this.touchMode) return;
    const playing = this.pause.reason === null;
    this.touchMode = on;
    this.h.ui.setTouch(on);
    if (on) {
      if (this.h.input.locked || this.bookMouse) this.handBackLock();
      this.bookMouse = false;
      return;
    }
    this.disengage('pause');
    if (playing && !this.h.ui.exitPanel.isOpen) this.requestLock();
  }

  /** Touch mode with the pointer lock held: the run plays on engaged instead, and the lock goes. */
  private handBackLock(): void {
    this.requestLock();
    this.doc.exitPointerLock();
  }

  /**
   * The rotate card went up (true) or down. Up, the run lets go of the player and every finger is released, so it
   * pauses. Down, nothing changes (engagedAfter's 'landscape'): the run waits on its pause menu for the Resume tap.
   */
  setUpright(on: boolean): void {
    this.upright = on;
    if (on) this.disengage('portrait');
  }

  /**
   * Takes the run's input back; call from a click or tap. In touch mode it engages at once, unless the rotate card is
   * up (a keyboard can still press Enter or M under it). Otherwise it asks for the pointer lock, and a refusal leaves
   * the run paused on "Click to resume".
   */
  requestLock(): void {
    const touch = this.h.ui.touchSource;
    if (this.touch) {
      if (!this.upright) touch.engaged = engagedAfter(touch.engaged, 'resume');
      return;
    }
    if (pad.claim()) return;
    this.lockWait.asked(performance.now());
    this.h.input.requestLock();
  }

  /**
   * Touch mode's lost lock: the Pause button, Esc, a hidden tab or turning upright. Every finger is let go, so nothing
   * walks on.
   */
  disengage(e: 'pause' | 'hidden' | 'portrait'): void {
    const touch = this.h.ui.touchSource;
    touch.engaged = engagedAfter(touch.engaged, e);
    touch.release();
  }

  /** Frees the mouse: the pointer lock goes, if the page holds it (the map pen, the end screen). */
  freeLock(): void {
    pad.release();
    if (this.doc.pointerLockElement) this.doc.exitPointerLock();
  }

  /**
   * M: the pen on the journal map. The mouse is freed to be the pen; drawing pauses the run as a menu does. With no
   * map yet the pen is refused (GameUi.openPen toasts why), and the mouse stays where it is.
   */
  openPen(): void {
    if (this.h.ui.openPen()) this.freeLock();
  }

  /**
   * Whether this frame draws: a frame of play when the draw gate (the frame-rate limit) lets it, and a held view only
   * now and then (HeldRedraw), never refused by the gate (M7): its redraw is rare already, and a limit that refused it
   * would leave the paused view a redraw behind. A held frame never asks the gate.
   */
  drawDue(now: number, held: boolean): boolean {
    return this.redraw.due(now, held) && (held || (this.h.drawGate?.(now) ?? true));
  }

  /** The open journal has the mouse now (stepBook): Esc is a key like any other, and shuts the book. */
  get reading(): boolean {
    return this.bookMouse;
  }

  /**
   * The open journal has the mouse on a desktop. Under the lock there is no cursor: its tabs and buttons took no click,
   * and the view turned behind the page (every blind player of 2026-12-27 tried them). The run plays on, walking too,
   * so the lock given up is no lost one; a window that loses the focus still pauses. Shut in play, the lock is asked for
   * back. Drawing keeps the mouse, as ever (openPen), and the pen's own end takes it back. Returns whether it is held so.
   */
  private stepBook(): boolean {
    const { ui, input } = this.h, up = !this.touch && ui.journal.isOpen;
    if (up && !ui.journal.drawing && input.locked) {
      this.bookMouse = true;
      this.doc.exitPointerLock();
    } else if (this.bookMouse && !up) {
      this.bookMouse = false;
      if (this.pause.reason === null && !this.h.holding() && !this.h.filming()) this.requestLock();
    }
    input.reading = this.bookMouse;
    return this.bookMouse && !ui.journal.drawing && this.doc.hasFocus?.() !== false;
  }

  /**
   * Works out the pause reason, tells the session when it changes, suspends or resumes the sound to match, and puts the
   * touch controls up or away (in a scene, only Skip).
   */
  checkPause(): PauseReason | null {
    const { ui, input, audio } = this.h;
    const exitPanelOpen = ui.exitPanel.isOpen;
    // The final run's panel holds no time still and the mouse it frees is no lost lock, except in the win's glow,
    // which holds the run still under it as the escape did (Task 35). Shut again in play or after the glow, it asks
    // for the mouse back at once, while the click or key that shut it still counts as the player's.
    const livePanel = exitPanelOpen && !exitPanelPauses(this.h.exitLive());
    // With the mouse free at the panel, a window that loses the focus (a click in another one) pauses as a lost lock does.
    const panelHeld = livePanel && this.doc.hasFocus?.() !== false;
    if (this.livePanelWasOpen && !exitPanelOpen && (this.pause.reason === null || this.pause.reason === 'menu')) this.requestLock();
    this.livePanelWasOpen = livePanel;
    const bookHeld = this.stepBook();
    const changed = this.pause.update({
      // The escape needs no input, so the door sinks on to the end screen with the pointer free.
      locked: runLocked(input.locked || pad.engaged || panelHeld || bookHeld, this.touch, ui.touchSource.engaged, this.h.escaping()),
      tabHidden: this.doc.hidden,
      menuOpen: (exitPanelOpen && (!livePanel || ui.exitPanel.winning)) || this.h.hooks.menuOpen() || ui.journal.drawing, // drawing stops time
      talking: this.h.holding(),
      filming: this.h.filming(),
      status: this.h.status(),
      exitPanelOpen,
      lockPending: this.lockWait.pending(performance.now()),
    });
    const { reason, soundOff } = this.pause;
    if (changed.reason) {
      if (reason === null) input.flush(); // keys pressed in a menu never reach the run (T7)
      this.h.hooks.onPause(reason);
    }
    if (changed.sound) {
      if (soundOff) audio.suspend();
      else audio.resume();
    }
    ui.touchSource.show(controlsShown(this.touch, reason, ui.journal.drawing, this.h.armed?.() ?? false, ui.missionBoard.isOpen));
    return reason;
  }

  /** Lets go of the page: its listeners, and the pointer lock if the canvas holds it. */
  dispose(): void {
    pad.release();
    this.canvas.removeEventListener('click', this.onCanvasClick);
    this.doc.removeEventListener('visibilitychange', this.onFocusChange);
    this.doc.removeEventListener('pointerlockchange', this.onLockAnswer);
    this.doc.removeEventListener('pointerlockerror', this.onLockAnswer);
    if (this.doc.pointerLockElement === this.canvas) this.doc.exitPointerLock();
  }

  /** The cursor is the pen while drawing, the open book's while reading, and a talk's panel takes the clicks that count: a click beside any locks nothing. */
  private readonly onCanvasClick = (): void => {
    if (canvasClickLocks(this.h.ui.journal.drawing || this.bookMouse, this.h.holding())) this.requestLock();
  };
  private readonly onFocusChange = (): void => {
    if (this.doc.hidden) this.disengage('hidden'); // fingers on the glass when the tab went are not on it now
    this.checkPause();
  };
  private readonly onLockAnswer = (): void => {
    this.lockWait.answered();
    // A lock asked for before touch mode came on and granted after it: engagement takes over, as in setTouch.
    if (this.touch && this.h.input.locked) this.handBackLock();
    this.checkPause();
  };
}
