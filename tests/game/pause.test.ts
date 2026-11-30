import { expect, test, vi } from 'vitest';
import {
  HELD_REDRAW_MS, HeldRedraw, LOCK_WAIT_MS, LockWait, PauseWatch, canvasClickLocks, pauseKeyLetsGo, pauseReason, runLocked, soundHeld, viewHeld,
} from '../../src/game/pause';
import { RunControl, type ControlHost } from '../../src/game/runControl';
import { controlsShown } from '../../src/game/touch';

test('pauseReason (Review Focus 5)', () => {
  const base = { locked: true, tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' as const };
  expect(pauseReason(base)).toBeNull(); expect(pauseReason({ ...base, locked: false })).toBe('focus');
  expect(pauseReason({ ...base, tabHidden: true })).toBe('focus'); expect(pauseReason({ ...base, menuOpen: true })).toBe('menu');
  expect(pauseReason({ ...base, status: 'won' })).toBe('ended');
});

test('an open menu is never "focus", even unlocked; a finished run is "ended" whatever else holds', () => {
  const base = { locked: true, tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' as const };
  expect(pauseReason({ ...base, locked: false, menuOpen: true })).toBe('menu');
  expect(pauseReason({ ...base, status: 'lost' })).toBe('ended');
  expect(pauseReason({ locked: false, tabHidden: true, menuOpen: true, talking: false, filming: false, status: 'lost' })).toBe('ended');
});

test('sound holds while paused, except at the exit panel in a visible tab; a finished run is silenced instead', () => {
  expect(soundHeld(null, { exitPanelOpen: false, tabHidden: false })).toBe(false);
  expect(soundHeld('focus', { exitPanelOpen: false, tabHidden: false })).toBe(true);
  expect(soundHeld('focus', { exitPanelOpen: false, tabHidden: true })).toBe(true);
  expect(soundHeld('menu', { exitPanelOpen: false, tabHidden: false })).toBe(true); // settings
  expect(soundHeld('menu', { exitPanelOpen: true, tabHidden: false })).toBe(false); // its buzz and the door are heard
  expect(soundHeld('menu', { exitPanelOpen: true, tabHidden: true })).toBe(true);
  expect(soundHeld('ended', { exitPanelOpen: false, tabHidden: false })).toBe(false);
});

test('drawing is a menu pause: time frozen, sound held, no pause menu (Review Focus 2)', () => {
  // Game passes menuOpen: exitPanelOpen || hooks.menuOpen() || ui.journal.drawing, and the pen frees the pointer.
  expect(pauseReason({ locked: false, tabHidden: false, menuOpen: true, talking: false, filming: false, status: 'playing' })).toBe('menu');
  expect(soundHeld('menu', { exitPanelOpen: false, tabHidden: false })).toBe(true);
});

test('PauseWatch reports each change once: Esc mid-night, Settings from the pause menu, back, then a click', () => {
  const w = new PauseWatch();
  const playing = { locked: true, tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' as const, exitPanelOpen: false, lockPending: false };
  expect(w.update(playing)).toEqual({ reason: false, sound: false });
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: true, sound: true }); // Esc: "Click to resume"
  expect([w.reason, w.soundOff]).toEqual(['focus', true]);
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: false, sound: false }); // no repeat every frame
  expect(w.update({ ...playing, locked: false, menuOpen: true })).toEqual({ reason: true, sound: false }); // Settings
  expect(w.reason).toBe('menu');
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: true, sound: false }); // Back to the pause menu
  expect(w.update(playing)).toEqual({ reason: true, sound: true }); // the click took the lock
  expect([w.reason, w.soundOff]).toEqual([null, false]);
  // The exit panel freezes the run but keeps its sound; a win ends the run without suspending anything.
  expect(w.update({ ...playing, locked: false, menuOpen: true, exitPanelOpen: true })).toEqual({ reason: true, sound: false });
  expect(w.update({ ...playing, status: 'won' })).toEqual({ reason: true, sound: false });
  expect(w.reason).toBe('ended');
});

test('a run starting with its lock request unanswered waits, with no pause menu and no sound cut (M3)', () => {
  const w = new PauseWatch();
  const starting = { locked: false, tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' as const, exitPanelOpen: false, lockPending: true };
  expect(w.update(starting)).toEqual({ reason: true, sound: false });
  expect([w.reason, w.soundOff]).toEqual(['locking', false]); // logic frozen, but main.ts shows no menu for it
  expect(w.update(starting)).toEqual({ reason: false, sound: false });
  expect(w.update({ ...starting, locked: true })).toEqual({ reason: true, sound: false }); // the lock came
  expect(w.reason).toBeNull();

  const refused = new PauseWatch();
  refused.update(starting);
  expect(refused.update({ ...starting, lockPending: false })).toEqual({ reason: true, sound: true }); // timed out, or pointerlockerror
  expect([refused.reason, refused.soundOff]).toEqual(['focus', true]);

  const hidden = new PauseWatch();
  hidden.update({ ...starting, tabHidden: true });
  expect(hidden.reason).toBe('focus');
});

test('a resume click from the pause menu keeps the menu up while its lock request is pending (M3)', () => {
  const w = new PauseWatch();
  const unlocked = { locked: false, tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' as const, exitPanelOpen: false, lockPending: false };
  w.update(unlocked);
  expect(w.reason).toBe('focus');
  expect(w.update({ ...unlocked, lockPending: true })).toEqual({ reason: false, sound: false }); // no hide-show flicker on a refusal
  expect(w.reason).toBe('focus');
});

test('LockWait: pending from the request for LOCK_WAIT_MS, or until it is answered (M3)', () => {
  expect(LOCK_WAIT_MS).toBe(300);
  const l = new LockWait();
  expect(l.pending(0)).toBe(false);
  l.asked(1000);
  expect(l.pending(1000)).toBe(true);
  expect(l.pending(1299)).toBe(true);
  expect(l.pending(1300)).toBe(false);
  l.asked(2000);
  l.answered();
  expect(l.pending(2001)).toBe(false);
});

test('M16: a held run (paused or ended) draws its first frame, then only every HELD_REDRAW_MS; a running one every frame', () => {
  expect(HELD_REDRAW_MS).toBe(250);
  const r = new HeldRedraw();
  const frames = (from: number, to: number, held: boolean) => {
    const drawn: number[] = [];
    for (let t = from; t < to; t += 16) if (r.due(t, held)) drawn.push(t);
    return drawn;
  };
  expect(frames(0, 160, false)).toHaveLength(10);
  const held = frames(160, 1160, true);
  expect(held[0]).toBe(160); // the frame the pause came on
  expect(held.length).toBeGreaterThanOrEqual(4);
  expect(held.length).toBeLessThanOrEqual(5);
  held.slice(1).forEach((t, i) => expect(t - held[i]).toBeGreaterThanOrEqual(HELD_REDRAW_MS));
  expect(frames(1160, 1200, false)).toEqual([1160, 1176, 1192]); // running again: every frame at once
  expect(frames(1200, 1210, true)).toEqual([1200]); // a new hold draws its first frame again
});

test('touch engagement counts as the lock', () => {
  // Game passes locked: runLocked(input.locked, touch, touchSource.engaged, doorOpen >= 0).
  expect(runLocked(true, false, false, false)).toBe(true); // desktop, pointer locked
  expect(runLocked(false, false, false, false)).toBe(false); // desktop, Esc freed it
  expect(runLocked(false, false, true, false)).toBe(false); // engagement means nothing off touch mode
  expect(runLocked(false, true, true, false)).toBe(true); // touch: engaged is the lock
  expect(runLocked(false, true, false, false)).toBe(false); // touch: Pause, a hidden tab
  expect(runLocked(false, true, false, true)).toBe(true); // the sinking door plays on to the end screen
  expect(runLocked(false, false, false, true)).toBe(true);
  expect(pauseReason({ locked: runLocked(false, true, true, false), tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' })).toBeNull();
  expect(pauseReason({ locked: runLocked(false, true, false, false), tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' })).toBe('focus');
});

test('a conversation holds time but not the sound or the view', () => {
  // Game passes talking: some run system's holding(). Opening a talk frees the pointer lock, so it outranks focus.
  const base = { locked: true, tabHidden: false, menuOpen: false, talking: true, filming: false, status: 'playing' as const };
  expect(pauseReason(base)).toBe('talk');
  expect(pauseReason({ ...base, locked: false })).toBe('talk');
  expect(pauseReason({ ...base, menuOpen: true })).toBe('talk'); // ranked before 'menu'
  expect(pauseReason({ ...base, status: 'lost' })).toBe('ended');
  expect(soundHeld('talk', { exitPanelOpen: false, tabHidden: false })).toBe(false);
  expect(controlsShown(true, 'talk', false)).toBe('none');
  // The view is drawn every frame, so the partner talks; every other pause holds it.
  expect(viewHeld('talk')).toBe(false);
  expect(viewHeld(null)).toBe(false);
  for (const r of ['menu', 'focus', 'locking', 'ended'] as const) expect(viewHeld(r)).toBe(true);
  // From play into a talk and out to "Click to resume" (Esc): the sound goes off only for the pause menu.
  const w = new PauseWatch();
  const playing = { ...base, talking: false, exitPanelOpen: false, lockPending: false };
  w.update(playing);
  expect(w.update({ ...playing, talking: true, locked: false })).toEqual({ reason: true, sound: false });
  expect(w.reason).toBe('talk');
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: true, sound: true });
  expect(w.reason).toBe('focus');
  // The last reply asks for the lock inside its click: the run waits on it with no pause menu.
  w.update({ ...playing, talking: true, locked: false });
  expect(w.update({ ...playing, locked: false, lockPending: true })).toEqual({ reason: true, sound: false });
  expect(w.reason).toBe('locking');
});

test('a hidden tab mutes a talk', () => {
  expect(soundHeld('talk', { exitPanelOpen: false, tabHidden: true })).toBe(true);
  expect(pauseReason({ locked: false, tabHidden: true, menuOpen: false, talking: true, filming: false, status: 'playing' })).toBe('talk');
});

test('a canvas click during a talk takes no lock', () => {
  expect(canvasClickLocks(false, true)).toBe(false);
  expect(canvasClickLocks(false, false)).toBe(true);
  expect(canvasClickLocks(true, false)).toBe(false); // the pen's cursor needs Done
  expect(canvasClickLocks(true, true)).toBe(false);
});

/** A RunControl on a stand-in canvas and run: enough to ask it whether a frame draws. */
function control(drawGate?: (now: number) => boolean): RunControl {
  const target = { addEventListener() {}, removeEventListener() {} };
  const canvas = { ...target, ownerDocument: target } as unknown as HTMLCanvasElement;
  const host = { ui: { journal: {} }, drawGate } as unknown as ControlHost;
  return new RunControl(host, canvas, false);
}

/**
 * A RunControl on a stand-in page and run, enough for checkPause: the exit panel (open, and in its win's glow), the
 * pointer lock and whether the panel is live (the final run's). `asked` counts the lock requests.
 */
function panelControl() {
  const s = { live: false, asked: 0, focused: true };
  const target = {
    addEventListener() {}, removeEventListener() {}, hidden: false, exitPointerLock() {}, pointerLockElement: null, hasFocus: () => s.focused,
  };
  const canvas = { ...target, ownerDocument: target } as unknown as HTMLCanvasElement;
  const exitPanel = { isOpen: false, winning: false };
  const input = { locked: true, flush() {}, requestLock: () => void s.asked++ };
  const ui = {
    journal: { drawing: false }, exitPanel, setTouch() {}, touchSource: { engaged: false, show() {}, release() {} }, pageOverlay: { isOpen: false },
    missionBoard: { isOpen: false },
  };
  const host = {
    input, ui, audio: { suspend() {}, resume() {} }, hooks: { menuOpen: () => false, onPause() {} }, status: () => 'playing', escaping: () => false,
    holding: () => false, filming: () => false, exitLive: () => s.live,
  } as unknown as ControlHost;
  return { c: new RunControl(host, canvas, false), s, exitPanel, input };
}

test('the final run\'s exit panel holds no time still: the mouse it frees is no pause, its win glows over a held run, and shut it asks for the mouse back', () => {
  const { c, s, exitPanel, input } = panelControl();
  expect(c.checkPause()).toBeNull();
  // Before the run the panel is a menu: time stands still under it.
  exitPanel.isOpen = true;
  input.locked = false; // opening it frees the mouse
  expect(c.checkPause()).toBe('menu');
  exitPanel.isOpen = false;
  input.locked = true;
  c.checkPause();
  expect(s.asked).toBe(0); // a menu's close leaves the lock to the click that resumes
  // Live, it pauses nothing, with the mouse free.
  s.live = true;
  exitPanel.isOpen = true;
  input.locked = false;
  expect(c.checkPause()).toBeNull();
  expect(c.checkPause()).toBeNull();
  // Shut in play: the mouse is asked for at once, and the run waits for the answer without the pause menu.
  exitPanel.isOpen = false;
  expect(c.checkPause()).toBe('locking');
  expect(s.asked).toBe(1);
  input.locked = true;
  expect(c.checkPause()).toBeNull();
  // The right code: the glow holds the run still, as a menu; once it shuts the panel, the mouse is asked for again.
  exitPanel.isOpen = true;
  input.locked = false;
  expect(c.checkPause()).toBeNull();
  exitPanel.winning = true;
  expect(c.checkPause()).toBe('menu');
  exitPanel.winning = false;
  exitPanel.isOpen = false;
  c.checkPause();
  expect(s.asked).toBe(2);
});

test("with the final run's panel open, a window that loses the focus pauses the run, as a lost lock does; the focus back, it plays on", () => {
  const { c, s, exitPanel, input } = panelControl();
  s.live = true;
  exitPanel.isOpen = true;
  input.locked = false; // the panel frees the mouse
  expect(c.checkPause()).toBeNull();
  s.focused = false; // a click in another window, on another screen
  expect(c.checkPause()).toBe('focus');
  s.focused = true;
  expect(c.checkPause()).toBeNull();
  // Shut while the window is away, the panel takes nothing back: the pause stands until the player returns.
  s.focused = false;
  c.checkPause();
  exitPanel.isOpen = false;
  expect(c.checkPause()).toBe('focus');
});

test("BS-12: a mouse press after a touch, with the final run's panel up, asks for no lock: the cursor stays for the glyphs, and the panel's close takes the mouse", () => {
  const { c, s, exitPanel, input } = panelControl();
  /** A first touch on a machine with both: the run plays on engaged, and the lock is handed back. */
  const touch = (): void => {
    c.setTouch(true);
    input.locked = false;
  };
  // In plain play the press that ends touch mode asks for the lock, in that press.
  touch();
  expect(c.checkPause()).toBeNull();
  c.setTouch(false);
  expect(s.asked).toBe(1);
  input.locked = true;
  expect(c.checkPause()).toBeNull();
  // At the live panel (opened by the Use button, a finger on a glyph), then the mouse: the run counts as playing under
  // it, but a lock taken now would hold the cursor under the panel, and its glyphs could not be clicked until Esc.
  touch();
  s.live = true;
  exitPanel.isOpen = true;
  expect(c.checkPause()).toBeNull();
  c.setTouch(false);
  expect(s.asked).toBe(1); // nothing asked
  expect(c.checkPause()).toBeNull(); // and the night goes on round the dial, the mouse free, as on a desktop
  // The panel shut in play: the mouse is asked for then, as ever.
  exitPanel.isOpen = false;
  expect(c.checkPause()).toBe('locking');
  expect(s.asked).toBe(2);
});

test("BS-12: the box's keypad has no such hole: it holds the run as a talk does, so the press that ends touch mode asks for no lock under it", () => {
  const { c, s, input } = heldControl();
  c.setTouch(true);
  input.locked = false;
  expect(c.checkPause()).toBeNull();
  s.holding = true; // the pad opens (the name entry likewise)
  expect(c.checkPause()).toBe('talk');
  c.setTouch(false); // a mouse press on one of its keys
  expect(s.asked).toBe(0);
  expect(c.checkPause()).toBe('talk');
});

test('drawDue: a frame of play draws when the draw gate (the frame-rate limit) lets it, and every frame with no gate', () => {
  const at = (c: RunControl, held: boolean) => Array.from({ length: 6 }, (_, i) => c.drawDue(1000 + i * 16, held));
  expect(at(control(), false)).toEqual([true, true, true, true, true, true]);
  let n = 0;
  const asked: number[] = [];
  const alternate = control((now) => {
    asked.push(now);
    return n++ % 2 === 0;
  });
  expect(at(alternate, false)).toEqual([true, false, true, false, true, false]);
  expect(asked).toEqual([1000, 1016, 1032, 1048, 1064, 1080]); // asked with the frame's own time
  // A held view never asks the gate (M7): its redraw comes only now and then, and a skipped frame does not count
  // against the limit.
  asked.length = 0;
  expect(at(alternate, true)).toEqual([true, false, false, false, false, false]);
  expect(asked).toEqual([]);
});

test('M7: a held redraw that is due draws even when the gate says no; frames of play still obey the gate', () => {
  const asked: number[] = [];
  const never = control((now) => {
    asked.push(now);
    return false;
  });
  // The pause menu's view: the first held frame and each one HELD_REDRAW_MS after draw, whatever the limit says.
  expect(never.drawDue(1000, true)).toBe(true);
  expect(never.drawDue(1016, true)).toBe(false); // not due yet: the held redraw's own spacing
  expect(never.drawDue(1000 + 250, true)).toBe(true);
  expect(asked).toEqual([]);
  // Back to play: the gate decides again.
  expect(never.drawDue(1300, false)).toBe(false);
  expect(never.drawDue(1316, false)).toBe(false);
  expect(asked).toEqual([1300, 1316]);
  const always = control(() => true);
  expect(always.drawDue(2000, false)).toBe(true);
});

test('a scene outranks talk, menu and focus; ended outranks a scene', () => {
  // Game passes filming: some run system's filming() (the cutscene player).
  const base = { locked: true, tabHidden: false, menuOpen: false, talking: false, filming: true, status: 'playing' as const };
  expect(pauseReason(base)).toBe('scene');
  expect(pauseReason({ ...base, talking: true })).toBe('scene');
  expect(pauseReason({ ...base, menuOpen: true })).toBe('scene');
  expect(pauseReason({ ...base, locked: false })).toBe('scene'); // a lost lock never pauses a scene
  expect(pauseReason({ ...base, tabHidden: true })).toBe('scene');
  expect(pauseReason({ ...base, status: 'lost' })).toBe('ended');
  expect(pauseReason({ ...base, filming: false })).toBeNull();
  // 'locking' (a lock asked for, no answer yet) is a kind of 'focus': a scene outranks it too, and it comes back after.
  const w = new PauseWatch();
  const asking = { ...base, locked: false, exitPanelOpen: false, lockPending: true };
  expect(w.update(asking)).toEqual({ reason: true, sound: false });
  expect(w.reason).toBe('scene');
  w.update({ ...asking, filming: false });
  expect(w.reason).toBe('locking');
  // The view is drawn every frame (the scene moves) and the touch layer shows only Skip.
  expect(viewHeld('scene')).toBe(false);
  expect(controlsShown(true, 'scene', false)).toBe('skip');
});

test('sound plays through a scene unless the tab is hidden', () => {
  expect(soundHeld('scene', { exitPanelOpen: false, tabHidden: false })).toBe(false);
  expect(soundHeld('scene', { exitPanelOpen: false, tabHidden: true })).toBe(true);
  // From play into a scene and out: the sound never goes off for the scene itself.
  const w = new PauseWatch();
  const playing = { locked: true, tabHidden: false, menuOpen: false, talking: false, filming: false, status: 'playing' as const, exitPanelOpen: false, lockPending: false };
  w.update(playing);
  expect(w.update({ ...playing, filming: true })).toEqual({ reason: true, sound: false });
  expect(w.update({ ...playing, filming: true, tabHidden: true })).toEqual({ reason: false, sound: true }); // hidden: muted
  expect(w.update({ ...playing, filming: true })).toEqual({ reason: false, sound: true }); // back: heard again
  expect(w.update(playing)).toEqual({ reason: true, sound: false });
});

test('holding Esc in a scene opens no menu: the run waits for a click once the scene is over', () => {
  // main.ts puts the pause menu up for 'focus' only. On a desktop Esc frees the pointer lock, but the scene holds.
  const w = new PauseWatch();
  const filming = { locked: true, tabHidden: false, menuOpen: false, talking: false, filming: true, status: 'playing' as const, exitPanelOpen: false, lockPending: false };
  w.update(filming);
  expect(w.update({ ...filming, locked: false })).toEqual({ reason: false, sound: false }); // Esc: the lock goes, the scene plays on
  expect(w.reason).toBe('scene');
  expect(w.update({ ...filming, locked: false, filming: false })).toEqual({ reason: true, sound: true }); // the scene skipped or over
  expect(w.reason).toBe('focus'); // "Click to resume", only now
  // In touch mode Esc (or Pause) lets go of the run, as Esc frees the lock on a desktop; in a scene it is the skip key.
  expect(pauseKeyLetsGo(true, null)).toBe(true);
  expect(pauseKeyLetsGo(true, 'scene')).toBe(false);
  expect(pauseKeyLetsGo(false, null)).toBe(false); // the desktop's lock does that itself
  expect(controlsShown(true, 'scene', false)).toBe('skip'); // and the Pause button is not up to be tapped
});

/**
 * A RunControl on a stand-in page that keeps its listeners, with a panel that takes the keyboard and holds time while it
 * is up (the box's keypad, as the name entry): `fire` sends the page an event, `asked` counts the lock requests, and
 * `paused` is every reason the session was told, in order.
 */
function heldControl() {
  const s = { holding: false, asked: 0 };
  const listeners = new Map<string, () => void>();
  const target = {
    addEventListener: (type: string, fn: () => void) => void listeners.set(type, fn), removeEventListener() {},
    hidden: false, exitPointerLock() {}, pointerLockElement: null, hasFocus: () => true,
  };
  const canvas = { ...target, ownerDocument: target } as unknown as HTMLCanvasElement;
  const input = { locked: true, flush() {}, requestLock: () => void s.asked++ };
  const ui = {
    journal: { drawing: false }, exitPanel: { isOpen: false, winning: false }, setTouch() {}, touchSource: { engaged: false, show() {}, release() {} },
    pageOverlay: { isOpen: false }, missionBoard: { isOpen: false },
  };
  const paused: (string | null)[] = [];
  const host = {
    input, ui, audio: { suspend() {}, resume() {} }, hooks: { menuOpen: () => false, onPause: (reason: string | null) => void paused.push(reason) },
    status: () => 'playing', escaping: () => false, holding: () => s.holding, filming: () => false, exitLive: () => false,
  } as unknown as ControlHost;
  const c = new RunControl(host, canvas, false);
  return { c, s, input, paused, fire: (type: string) => listeners.get(type)!() };
}

test("the box's keypad left with Escape (stage 7): a lock the browser refuses that press lands on \"Click to resume\", and the click takes it", () => {
  for (const answer of ['an error', 'no answer'] as const) {
    const { c, s, input, paused, fire } = heldControl();
    const now = vi.spyOn(performance, 'now').mockReturnValue(5000);
    try {
      expect(c.checkPause()).toBeNull();
      // The pad opens: it holds time as a talk does, and frees the mouse.
      s.holding = true;
      input.locked = false;
      expect(c.checkPause()).toBe('talk');
      fire('click'); // a click beside the pad locks nothing while it is up
      expect(s.asked).toBe(0);
      // Escape shuts it: the pad holds no more, and its close asks for the lock in that press (Game's relock).
      s.holding = false;
      c.requestLock();
      expect(s.asked).toBe(1);
      expect(c.checkPause()).toBe('locking'); // the answer is waited for, with no pause menu
      // Refused, since Escape is no gesture to lock on: by the page's own error, or by nothing at all for LOCK_WAIT_MS.
      if (answer === 'an error') fire('pointerlockerror');
      else now.mockReturnValue(5000 + LOCK_WAIT_MS);
      expect(c.checkPause()).toBe('focus'); // the lost lock's pause: main.ts puts up the pause menu, "Click to resume"
      expect(paused.at(-1)).toBe('focus');
      // The click: the menu's Resume asks through the same door (Game.requestLock), as a click on the canvas does.
      if (answer === 'an error') c.requestLock();
      else fire('click');
      expect(s.asked).toBe(2);
      expect(c.checkPause()).toBe('focus'); // the menu stays up while the lock is pending
      input.locked = true; // granted: a click is a gesture
      fire('pointerlockchange');
      expect(c.checkPause()).toBeNull();
      expect(paused).toEqual(['talk', 'locking', 'focus', null]);
    } finally {
      now.mockRestore();
    }
  }
});
