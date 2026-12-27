import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { promptText, useLabel, useText } from '../../src/game/gameUi';
import { withTouch, type InputFrame } from '../../src/game/input';
import { newPlayer, stepPlayer } from '../../src/game/player';
import {
  FingerTracker, controlsShown, crouchLabel, engagedAfter, pressEndsTouch, shouldGate, stickSprints, stickVector, touchFrame, touchModeAtLoad, touchModeWanted,
  zoneAt, type TouchFrame,
} from '../../src/game/touch';
import { CONTROLS_LINE } from '../../src/ui/controls';
import { TouchSource } from '../../src/ui/touchControls';
import { goFullscreenLandscape } from '../../src/ui/fullscreen';
import {
  HINT_MAX, HINT_MIN, HINT_STEP, PEOPLE_FIT_MAX, PEOPLE_FIT_MIN, PEOPLE_FIT_STEP, fitDown, hintFloor, journalFoot, peopleFitFloor,
} from '../../src/ui/journal';
import { menuHint, resumeHeading } from '../../src/ui/menus';
import { pageCloseHint } from '../../src/ui/overlays';
import { ROTATE_NOTE, ROTATE_TEXT } from '../../src/ui/rotateGate';

const R = CONFIG.TOUCH.stickRadius;

test('CONFIG.TOUCH holds the plan values', () => {
  expect(CONFIG.TOUCH).toEqual({ stickRadius: 56, sprintPast: 1.4, sprintHold: 1.5, deadZone: 0.12, lookScale: 1.6, stickZone: 0.45 });
});

test('the stick reads analog, and only a thumb out past the ring leaning forward is where a sprint can start', () => {
  expect(stickVector(0, -56)).toEqual({ forward: 1, strafe: 0, past: false }); // full tilt at the ring: a walk
  const half = stickVector(0, -28);
  expect(half.forward).toBeCloseTo(0.5);
  expect(half.past).toBe(false);
  expect(stickVector(0, -0.99 * 1.4 * 56).past).toBe(false); // just short of sprintPast
  expect(stickVector(0, -1.4 * 56)).toEqual({ forward: 1, strafe: 0, past: true });
  expect(stickVector(1.4 * 56, 0)).toEqual({ forward: 0, strafe: 1, past: false }); // out past it sideways: no sprint
  expect(stickVector(3, 3)).toEqual({ forward: 0, strafe: 0, past: false }); // dead zone
  const far = stickVector(0, -500);
  expect(Math.hypot(far.forward, far.strafe)).toBeCloseTo(1);
  expect(far.past).toBe(true);
  expect(stickVector(0, 500).past).toBe(false); // backwards never sprints
  const diagonal = stickVector(60, -60); // past the ring, forward ~0.71
  expect(Math.hypot(diagonal.forward, diagonal.strafe)).toBeCloseTo(1);
  expect(diagonal.past).toBe(true);
});

test('the stick sprints only once its thumb has stayed out past the ring for 1.5 s (the owner, 2026-12-01)', () => {
  let t = 1000;
  const f = new FingerTracker(() => t);
  f.down(1, 100, 300, 'stick');
  f.move(1, 100, 300 - R); // pushed to the top of the ring: a walk at full speed, never a sprint
  for (; t < 6000; t += 100) expect(f.take()).toMatchObject({ forward: 1, sprint: false });
  f.move(1, 100, 300 - 1.6 * R); // out past the ring
  const out = t;
  for (; t < out + 1500; t += 100) expect(f.take().sprint).toBe(false);
  expect(f.take().sprint).toBe(true); // 1.5 s out there
  expect(f.sprinting).toBe(true);
  f.move(1, 100, 300 - R); // eased back to the ring: the sprint stops, and the time starts again
  expect(f.take()).toMatchObject({ forward: 1, sprint: false });
  f.move(1, 100, 300 - 1.6 * R);
  t += 1400;
  expect(f.take().sprint).toBe(false);
  t += 1400;
  expect(f.take().sprint).toBe(false); // 1.4 s since it went out again
  t += 200;
  expect(f.take().sprint).toBe(true);
  f.up(1); // lifted: it lets go of the sprint
  expect(f.take()).toMatchObject({ forward: 0, sprint: false });
  f.down(2, 100, 300, 'stick');
  f.move(2, 100, 300 - 1.6 * R);
  expect(f.take().sprint).toBe(false); // a new thumb waits its own 1.5 s
  t += 1500;
  expect(f.take().sprint).toBe(true);
  f.release();
  expect(f.sprinting).toBe(false);
  expect(stickSprints(null, 1e9)).toBe(false);
  expect(stickSprints(0, 1499)).toBe(false);
  expect(stickSprints(0, 1500)).toBe(true);
});

test('the Crouch button toggles, and its label follows', () => {
  expect(crouchLabel(false)).toBe('Crouch');
  expect(crouchLabel(true)).toBe('Stand');
  const keys: InputFrame = {
    forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
    pen: false,
  };
  const none: TouchFrame = {
    forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
    skipHeld: false, fire: false,
  };
  const tap: TouchFrame = { ...none, crouch: true };
  const p = newPlayer(0);
  const frame = (t: TouchFrame) => stepPlayer(p, withTouch(keys, t), () => [], 1 / 60);
  frame(tap);
  expect(crouchLabel(p.crouched)).toBe('Stand');
  frame(none); // a tap is one press: the next frame leaves it be
  expect(crouchLabel(p.crouched)).toBe('Stand');
  frame(tap);
  expect(crouchLabel(p.crouched)).toBe('Crouch');
});

test('on touch a crouched player at full tilt creeps on; only Stand stands them up', () => {
  const P = CONFIG.PLAYER, dt = 1 / 60;
  const keys: InputFrame = {
    forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
    pen: false,
  };
  const taps = { interact: false, crouch: false, lantern: false, journal: false, pause: false, fire: false };
  let now = 0;
  const fingers = new FingerTracker(() => now);
  fingers.down(1, 100, 300, 'stick');
  fingers.move(1, 100, 300 - 1.6 * R); // out past the ring straight ahead, held there: a sprint, standing
  fingers.take();
  now = CONFIG.TOUCH.sprintHold * 1000;
  const p = newPlayer(0);
  /** The Crouch button's player, as GameUi tells it after each frame (setCrouched). */
  let shown = false;
  /** One frame as the run has it: TouchSource.poll's frame, the step, then the button's label. Metres a second walked. */
  const frame = (tap: boolean, k: InputFrame = keys): number => {
    const z = p.z;
    stepPlayer(p, withTouch(k, touchFrame(fingers.take(), { ...taps, crouch: tap }, shown)), () => [], dt);
    shown = p.crouched;
    return (z - p.z) / dt; // yaw 0 faces north, -z
  };
  expect(frame(false)).toBeCloseTo(P.sprint);
  expect(frame(true)).toBeCloseTo(CONFIG.CROUCH.walk); // a tap on Crouch at full tilt creeps at once
  for (let i = 0; i < 60; i++) expect(frame(false)).toBeCloseTo(CONFIG.CROUCH.walk); // a second on, still creeping
  expect(p.crouched).toBe(true);
  expect(p.noisy).toBe(false);
  expect(crouchLabel(shown)).toBe('Stand');
  expect(frame(true)).toBeCloseTo(P.sprint); // a tap on Stand at full tilt gets up and sprints in the same frame
  expect(crouchLabel(shown)).toBe('Crouch');
  // A keyboard's Shift still stands a crouched player up and sprints (desktop, or ?touch=1 with keys).
  frame(true);
  expect(p.crouched).toBe(true);
  expect(frame(false, { ...keys, sprint: true })).toBeCloseTo(P.sprint);
  expect(p.crouched).toBe(false);
});

test('useHeld follows the touch Use finger', () => {
  const f = new FingerTracker();
  expect(f.useHeld).toBe(false);
  expect(f.down(7, 760, 330, 'use')).toBe(true); // the Use button's finger, down
  expect(f.useHeld).toBe(true);
  // A thumb on the stick and a look drag come and go beside it; the Use finger holds on, and turns nothing.
  f.down(8, 100, 300, 'stick');
  f.down(9, 500, 200, 'look');
  f.move(8, 100, 300 - R);
  f.move(7, 790, 300); // sliding on the button
  expect(f.take()).toMatchObject({ forward: 1, lookDX: 0, lookDY: 0 });
  f.up(8);
  f.up(9);
  expect(f.useHeld).toBe(true);
  expect(f.down(10, 770, 320, 'use')).toBe(false); // one Use finger at a time
  f.up(7); // lifted
  expect(f.useHeld).toBe(false);
  f.down(7, 760, 330, 'use');
  f.cancel(7); // the browser took it
  expect(f.useHeld).toBe(false);
  f.down(7, 760, 330, 'use');
  f.release(); // hidden, or portrait
  expect(f.useHeld).toBe(false);
  // The frame TouchSource sends carries it, and Input ORs it with a held E.
  const taps = { interact: false, crouch: false, lantern: false, journal: false, pause: false, fire: false };
  const move = { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 };
  expect(touchFrame(move, taps, false, true).useHeld).toBe(true);
  expect(touchFrame(move, taps, false, false).useHeld).toBe(false);
  const keys: InputFrame = {
    forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
    pen: false,
  };
  expect(withTouch(keys, touchFrame(move, taps, false, true)).useHeld).toBe(true);
  expect(withTouch({ ...keys, useHeld: true }, touchFrame(move, taps, false, false)).useHeld).toBe(true);
});

test('cancel releases the stick (Review Focus 1)', () => {
  const f = new FingerTracker();
  f.down(1, 100, 300, 'stick');
  f.move(1, 100, 300 - R);
  expect(f.take()).toMatchObject({ forward: 1, strafe: 0, sprint: false });
  expect(f.take().forward).toBe(1); // the stick holds while the finger does
  f.cancel(1); // a notification or system gesture took the finger
  expect(f.take()).toMatchObject({ forward: 0, strafe: 0, sprint: false });
  f.move(1, 100, 200); // the cancelled finger's late moves are nobody's
  expect(f.take().forward).toBe(0);
  expect(f.stick()).toBeNull();
});

test('a look finger and a stick finger move independently by pointerId', () => {
  const f = new FingerTracker();
  f.down(7, 100, 300, 'stick');
  f.down(9, 600, 200, 'look');
  f.move(9, 610, 195);
  f.move(7, 100 + R, 300);
  f.move(9, 615, 195);
  expect(f.take()).toEqual({ forward: 0, strafe: 1, sprint: false, lookDX: 15 * CONFIG.TOUCH.lookScale, lookDY: -5 * CONFIG.TOUCH.lookScale });
  f.up(9); // lifting the look finger leaves the stick held
  expect(f.take()).toMatchObject({ strafe: 1, lookDX: 0, lookDY: 0 });
  f.up(7);
  expect(f.take()).toMatchObject({ forward: 0, strafe: 0 });
});

test('look scales with the drag, and each frame takes only the travel since the last', () => {
  const f = new FingerTracker();
  f.down(3, 500, 200, 'look');
  f.move(3, 510, 200);
  expect(f.take().lookDX).toBe(10 * CONFIG.TOUCH.lookScale);
  expect(f.take().lookDX).toBe(0);
});

test('a pointerId that lands again replaces its stale finger: one whose lift never came walks on no more', () => {
  const f = new FingerTracker();
  f.down(1, 100, 300, 'stick');
  f.move(1, 100, 300 - R);
  expect(f.take().forward).toBe(1);
  expect(f.down(1, 120, 280, 'stick')).toBe(true); // the same id again: the stale stick goes, the new one centres here
  expect(f.stick()).toEqual({ x: 120, y: 280, dx: 0, dy: 0 });
  expect(f.take()).toMatchObject({ forward: 0, strafe: 0, sprint: false });
  f.move(1, 120, 280 - R);
  expect(f.take().forward).toBe(1);
  expect(f.down(1, 600, 200, 'look')).toBe(true); // landing again in the look zone lets go of the stick
  expect(f.stick()).toBeNull();
  expect(f.take()).toMatchObject({ forward: 0, strafe: 0 });
  f.move(1, 610, 200);
  expect(f.take().lookDX).toBe(10 * CONFIG.TOUCH.lookScale);
  expect(f.down(2, 100, 300, 'stick')).toBe(true); // the stick is free for another finger
});

test('one finger per zone: a second thumb on a held stick is ignored; release drops every finger', () => {
  const f = new FingerTracker();
  expect(f.down(1, 100, 300, 'stick')).toBe(true);
  expect(f.down(2, 140, 260, 'stick')).toBe(false);
  f.move(2, 140, 0);
  expect(f.take().forward).toBe(0);
  f.down(3, 600, 200, 'look');
  f.move(1, 100, 300 - R);
  f.move(3, 650, 200);
  f.release();
  expect(f.take()).toEqual({ forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 });
  expect(f.down(2, 120, 280, 'stick')).toBe(true); // free again
});

test('the stick knob follows the thumb, held to the ring', () => {
  const f = new FingerTracker();
  f.down(1, 100, 300, 'stick');
  expect(f.stick()).toEqual({ x: 100, y: 300, dx: 0, dy: 0 });
  f.move(1, 120, 300);
  expect(f.stick()).toEqual({ x: 100, y: 300, dx: 20, dy: 0 });
  f.move(1, 100, 0);
  expect(f.stick()).toEqual({ x: 100, y: 300, dx: 0, dy: -R });
  f.down(2, 600, 200, 'look');
  expect(f.stick()).toMatchObject({ x: 100, y: 300 });
});

test('the left 45% of the screen walks and the rest looks', () => {
  expect(zoneAt(0, 844)).toBe('stick');
  expect(zoneAt(379, 844)).toBe('stick');
  expect(zoneAt(380, 844)).toBe('look');
  expect(zoneAt(843, 844)).toBe('look');
});

test('touch mode is wanted on coarse pointers or ?touch=1', () => {
  expect(touchModeWanted({ coarse: true, search: '' })).toBe(true);
  expect(touchModeWanted({ coarse: false, search: '?touch=1' })).toBe(true);
  expect(touchModeWanted({ coarse: false, search: '?debug=1&touch=1' })).toBe(true);
  expect(touchModeWanted({ coarse: false, search: '' })).toBe(false);
  expect(touchModeWanted({ coarse: false, search: '?touch=0' })).toBe(false);
  expect(touchModeWanted({ coarse: false, search: '?touch=10' })).toBe(false);
  expect(touchModeWanted({ coarse: false, search: '?retouch=1' })).toBe(false);
});

test('a mouse press turns a late touch mode off again: the last pointer wins, but only after a first touch', () => {
  // How touch mode came on: with the page (a finger-first device, or ?touch=1), or off at load.
  expect(touchModeAtLoad(true)).toBe('load');
  expect(touchModeAtLoad(false)).toBe('off');
  // On from a first touch (a fine pointer at load, no ?touch=1): a mouse press goes back to desktop play.
  expect(pressEndsTouch('late', 'mouse')).toBe(true);
  // A pen or a finger never switches back, nor a pointer the browser does not name.
  expect(pressEndsTouch('late', 'pen')).toBe(false);
  expect(pressEndsTouch('late', 'touch')).toBe(false);
  expect(pressEndsTouch('late', '')).toBe(false);
  // On from load, touch mode stays on: ?touch=1 with a mouse keeps working for desktop testing; an iPad stays touch.
  for (const type of ['mouse', 'pen', 'touch']) expect(pressEndsTouch('load', type)).toBe(false);
  // Off, there is nothing to switch back from.
  for (const type of ['mouse', 'pen', 'touch']) expect(pressEndsTouch('off', type)).toBe(false);
});

test('Start and Resume engage; Pause and a hidden tab let go', () => {
  for (const was of [false, true]) {
    expect(engagedAfter(was, 'resume')).toBe(true);
    expect(engagedAfter(was, 'pause')).toBe(false);
    expect(engagedAfter(was, 'hidden')).toBe(false);
  }
});

test('the rotate card asks for the turn, then says what to do when rotation lock keeps the device upright', () => {
  expect(ROTATE_TEXT).toBe('Turn your device sideways to play');
  expect(ROTATE_NOTE).toBe('If it does not turn, switch off rotation lock.');
});

test('the rotate card shows only in touch mode held upright', () => {
  expect(shouldGate({ touch: true, portrait: true })).toBe(true);
  expect(shouldGate({ touch: true, portrait: false })).toBe(false);
  expect(shouldGate({ touch: false, portrait: true })).toBe(false); // a tall desktop window plays on
  expect(shouldGate({ touch: false, portrait: false })).toBe(false);
});

test('portrait disengages (Review Focus 3): every finger lets go, and back in landscape it waits for Resume', () => {
  const f = new FingerTracker();
  f.down(1, 100, 300, 'stick');
  f.down(2, 600, 200, 'look');
  f.move(1, 100, 300 - R);
  let engaged = true;
  // Turned upright: the card goes up, and Game lets go as for a hidden tab.
  expect(shouldGate({ touch: true, portrait: true })).toBe(true);
  engaged = engagedAfter(engaged, 'portrait');
  f.release();
  expect(engaged).toBe(false);
  expect(f.stick()).toBeNull();
  expect(f.take()).toEqual({ forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 });
  f.move(1, 100, 0); // a finger still on the glass from before counts for nothing
  expect(f.take().forward).toBe(0);
  // Sideways again: the card goes, and the run stays let go until the Resume tap.
  expect(shouldGate({ touch: true, portrait: false })).toBe(false);
  engaged = engagedAfter(engaged, 'landscape');
  expect(engaged).toBe(false);
  expect(engagedAfter(engaged, 'resume')).toBe(true);
  expect(engagedAfter(true, 'landscape')).toBe(true); // turning sideways never lets go by itself
});

test('fullscreen helper is safe: no requestFullscreen and a throwing orientation lock resolve quietly', async () => {
  let locks = 0;
  const doc = {
    documentElement: {},
    fullscreenElement: null,
    defaultView: { screen: { orientation: { lock: () => { locks++; throw new Error('NotSupportedError'); } } } },
  } as unknown as Document;
  await expect(goFullscreenLandscape(doc)).resolves.toBeUndefined();
  expect(locks).toBe(1);
});

test('fullscreen helper: asks for full screen then a landscape lock; refusals and missing APIs are skipped quietly', async () => {
  const calls: string[] = [];
  const fake = (o: { request?: () => unknown; lock?: (k: string) => unknown; already?: boolean; orientation?: boolean }) =>
    ({
      documentElement: o.request ? { requestFullscreen: o.request } : {},
      fullscreenElement: o.already ? {} : null,
      defaultView: { screen: o.orientation === false ? {} : { orientation: o.lock ? { lock: o.lock } : {} } },
    }) as unknown as Document;
  const request = () => (calls.push('full'), Promise.resolve());
  const lock = (k: string) => (calls.push(`lock ${k}`), Promise.resolve());
  await goFullscreenLandscape(fake({ request, lock }));
  expect(calls).toEqual(['full', 'lock landscape']);

  calls.length = 0; // already full screen: only the lock
  await goFullscreenLandscape(fake({ request, lock, already: true }));
  expect(calls).toEqual(['lock landscape']);

  calls.length = 0; // both refused (rejected promises): still resolves, and the lock is still tried
  const refuse = (what: string) => () => (calls.push(what), Promise.reject(new Error('NotAllowedError')));
  await expect(goFullscreenLandscape(fake({ request: refuse('full'), lock: refuse('lock') }))).resolves.toBeUndefined();
  expect(calls).toEqual(['full', 'lock']);

  calls.length = 0; // a request that throws at once
  const thrower = () => {
    calls.push('full');
    throw new TypeError('not a gesture');
  };
  await expect(goFullscreenLandscape(fake({ request: thrower, lock }))).resolves.toBeUndefined();
  expect(calls).toEqual(['full', 'lock landscape']);

  // iPhone Safari: no element full screen and no lock; an old browser has no screen.orientation; no window at all
  await expect(goFullscreenLandscape(fake({}))).resolves.toBeUndefined();
  await expect(goFullscreenLandscape(fake({ orientation: false }))).resolves.toBeUndefined();
  await expect(goFullscreenLandscape({ documentElement: {}, defaultView: null } as unknown as Document)).resolves.toBeUndefined();
});

test('the controls are up while the run plays, and under the journal while drawing; never under a menu', () => {
  expect(controlsShown(true, null, false)).toBe('all');
  expect(controlsShown(true, 'menu', true)).toBe('all'); // the pen: up, but under the journal
  expect(controlsShown(true, 'menu', false)).toBe('none'); // settings, the title or the exit panel
  expect(controlsShown(true, 'focus', false)).toBe('none'); // the pause menu
  expect(controlsShown(true, 'ended', false)).toBe('none'); // the end screen
  expect(controlsShown(true, 'locking', false)).toBe('none');
  expect(controlsShown(true, 'talk', false)).toBe('none');
  expect(controlsShown(false, null, false)).toBe('none'); // desktop
});

test('during a scene only Skip shows, and the Skip finger is held until it lifts', () => {
  expect(controlsShown(true, 'scene', false)).toBe('skip');
  expect(controlsShown(true, 'scene', true)).toBe('skip');
  expect(controlsShown(false, 'scene', false)).toBe('none'); // desktop: Space or Esc
  const f = new FingerTracker();
  expect(f.skipHeld).toBe(false);
  expect(f.down(3, 760, 180, 'skip')).toBe(true);
  expect(f.skipHeld).toBe(true);
  expect(f.down(4, 770, 190, 'skip')).toBe(false); // one Skip finger at a time
  expect(f.useHeld).toBe(false); // it is not the Use finger
  f.up(3);
  expect(f.skipHeld).toBe(false);
  f.down(3, 760, 180, 'skip');
  f.release(); // the controls changed (the scene ended): a finger still down must land again
  expect(f.skipHeld).toBe(false);
  // The frame TouchSource sends carries it, and Input ORs it with Space or Esc held.
  const taps = { interact: false, crouch: false, lantern: false, journal: false, pause: false, fire: false };
  const move = { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 };
  expect(touchFrame(move, taps, false, false, true).skipHeld).toBe(true);
  expect(touchFrame(move, taps, false).skipHeld).toBe(false);
  const keys: InputFrame = {
    forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
    pen: false, skipHeld: false,
  };
  expect(withTouch(keys, touchFrame(move, taps, false, false, true)).skipHeld).toBe(true);
  expect(withTouch({ ...keys, skipHeld: true }, touchFrame(move, taps, false)).skipHeld).toBe(true);
  expect(withTouch(keys, touchFrame(move, taps, false)).skipHeld).toBe(false);
});

// The touch layer itself, on just enough of a DOM to build it (Node has none): elements that are event targets, with a
// class list, a hidden flag, children and a style.
class FakeEl extends EventTarget {
  className = '';
  textContent = '';
  type = '';
  hidden = false;
  clientWidth = 800;
  readonly kids: FakeEl[] = [];
  readonly style = { transform: '', display: '', setProperty: (): void => {} };
  private readonly extra = new Set<string>();
  readonly classList = {
    add: (c: string) => void this.extra.add(c),
    remove: (c: string) => this.drop(c),
    toggle: (c: string, on?: boolean) => void ((on ?? !this.has(c)) ? this.extra.add(c) : this.drop(c)),
    contains: (c: string) => this.has(c),
  };
  /** As a real class list does: a class set by className goes too. */
  private drop(c: string): void {
    this.extra.delete(c);
    this.className = this.className.split(' ').filter((k) => k !== c).join(' ');
  }
  constructor(readonly ownerDocument: unknown) {
    super();
  }
  has(c: string): boolean {
    return this.className.split(' ').includes(c) || this.extra.has(c);
  }
  appendChild(c: FakeEl): FakeEl {
    this.kids.push(c);
    return c;
  }
  append(...cs: FakeEl[]): void {
    for (const c of cs) this.appendChild(c);
  }
  setAttribute(): void {}
  setPointerCapture(): void {}
  /** Every element below this one with all of a `.a.b` selector's classes. */
  querySelectorAll(selector: string): FakeEl[] {
    const want = selector.split('.').filter(Boolean);
    return this.kids.flatMap((k) => [...(want.every((c) => k.has(c)) ? [k] : []), ...k.querySelectorAll(selector)]);
  }
  find(c: string): FakeEl {
    const hit = this.querySelectorAll(`.${c}`)[0];
    if (!hit) throw new Error(`no .${c}`);
    return hit;
  }
}

const pointer = (type: string, pointerId: number, clientX = 700, clientY = 180) =>
  Object.assign(new Event(type, { cancelable: true }), { pointerId, clientX, clientY, button: 0 });

test('in a scene the touch layer is up with only its Skip button: the class hides the rest, and the stick and look do nothing', () => {
  const doc = { createElement: () => new FakeEl(doc) };
  const ui = new FakeEl(doc);
  const touch = new TouchSource(ui as unknown as HTMLElement);
  const root = ui.kids[0], skip = root.find('touch-skip');
  expect(root.hidden).toBe(true);
  touch.show('all');
  expect([root.hidden, root.has('touch-filming')]).toEqual([false, false]);
  touch.show('skip');
  expect([root.hidden, root.has('touch-filming')]).toEqual([false, true]); // CSS hides all but Skip under it
  skip.dispatchEvent(pointer('pointerdown', 7));
  expect(skip.has('down')).toBe(true);
  expect(touch.poll().skipHeld).toBe(true);
  expect(touch.poll().skipHeld).toBe(true); // held, not tapped
  // A thumb elsewhere on the glass neither walks nor looks while the scene plays.
  root.dispatchEvent(pointer('pointerdown', 8, 50, 300));
  root.dispatchEvent(pointer('pointermove', 8, 50, 200));
  root.dispatchEvent(pointer('pointerdown', 9, 600, 300));
  root.dispatchEvent(pointer('pointermove', 9, 650, 300));
  expect(touch.poll()).toMatchObject({ forward: 0, lookDX: 0, skipHeld: true });
  root.dispatchEvent(pointer('pointerup', 7)); // the lift bubbles to the layer, which lets go of it
  expect(touch.poll().skipHeld).toBe(false);
  // The scene ends with Skip still down: the finger lets go, so the hold never carries on into play or the next scene.
  skip.dispatchEvent(pointer('pointerdown', 10));
  touch.show('all');
  expect(touch.poll().skipHeld).toBe(false);
  expect([root.hidden, root.has('touch-filming'), skip.has('down')]).toEqual([false, false, false]);
  touch.show('none');
  expect(root.hidden).toBe(true);
});

test('seated in the truck, Crouch steps aside by an inline display; the stick, look and Use still drive', () => {
  const doc = { createElement: () => new FakeEl(doc) };
  const ui = new FakeEl(doc);
  const touch = new TouchSource(ui as unknown as HTMLElement);
  const root = ui.kids[0], crouch = root.find('touch-crouch'), lantern = root.find('touch-lantern'), use = root.find('touch-use');
  touch.show('all');
  touch.setDriving(true);
  expect([crouch.style.display, lantern.style.display]).toEqual(['none', '']);
  expect([root.find('touch-journal').style.display, root.find('touch-pause').style.display]).toEqual(['', '']);
  touch.setDriving(true); // twice is still hidden
  expect(crouch.style.display).toBe('none');
  // A scene and back keeps it hidden while she is driven: show never touches the inline display.
  touch.show('skip');
  touch.show('all');
  expect(crouch.style.display).toBe('none');
  // Use says Get out, undimmed.
  touch.setUse('Get out');
  expect([use.textContent, use.has('dim')]).toEqual(['Get out', false]);
  // The stick still pushes forward (her throttle), and a look drag still turns the view.
  root.dispatchEvent(pointer('pointerdown', 8, 50, 300));
  root.dispatchEvent(pointer('pointermove', 8, 50, 220));
  root.dispatchEvent(pointer('pointerdown', 9, 600, 300));
  root.dispatchEvent(pointer('pointermove', 9, 650, 300));
  const f = touch.poll();
  expect(f.forward).toBeGreaterThan(0);
  expect(f.lookDX).not.toBe(0);
  touch.setDriving(false);
  expect(crouch.style.display).toBe('');
});

test("with the gun up the run plays on the 'aim' set; a pause still hides it, and a scene still shows only Skip", () => {
  expect(controlsShown(true, null, false, true)).toBe('aim');
  expect(controlsShown(true, null, false, false)).toBe('all');
  expect(controlsShown(true, null, false)).toBe('all'); // armed defaults to false
  expect(controlsShown(true, 'menu', false, true)).toBe('none');
  expect(controlsShown(true, 'focus', false, true)).toBe('none');
  expect(controlsShown(true, 'scene', false, true)).toBe('skip');
  expect(controlsShown(false, null, false, true)).toBe('none'); // desktop: the mouse fires
});

test("under the mission board only Pause is up (the 'board' set), so the board never rests on its Close button alone (UI-1)", () => {
  // The board holds the run as a menu does (Game controlHooks): RunControl says it is the board that is open.
  expect(controlsShown(true, 'menu', false, false, true)).toBe('board');
  expect(controlsShown(true, 'menu', false, false, false)).toBe('none'); // settings, the exit panel, an ending's card
  expect(controlsShown(true, 'menu', false)).toBe('none'); // board defaults to false
  expect(controlsShown(false, 'menu', false, false, true)).toBe('none'); // desktop: Esc
  // On the frame it opened the run still plays, and under any other pause the board's own rule does not speak.
  expect(controlsShown(true, null, false, false, true)).toBe('all');
  expect(controlsShown(true, 'focus', false, false, true)).toBe('none');
  expect(controlsShown(true, 'scene', false, false, true)).toBe('skip');
  // The layer: up, marked `touch-board` (CSS leaves only Pause, over the board), and a tap on Pause comes through once.
  const doc = { createElement: () => new FakeEl(doc) };
  const ui = new FakeEl(doc);
  const touch = new TouchSource(ui as unknown as HTMLElement);
  const root = ui.kids[0], pause = root.find('touch-pause');
  touch.show('all');
  expect([root.hidden, root.has('touch-board')]).toEqual([false, false]);
  touch.show('board');
  expect([root.hidden, root.has('touch-board'), root.has('touch-filming'), root.has('touch-aim')]).toEqual([false, true, false, false]);
  pause.dispatchEvent(pointer('pointerdown', 5));
  expect(touch.poll().pause).toBe(true);
  expect(touch.poll().pause).toBe(false);
  // A thumb elsewhere neither walks nor looks: the run is held, and the layer takes no finger of its own there.
  root.dispatchEvent(pointer('pointerdown', 8, 50, 300));
  root.dispatchEvent(pointer('pointermove', 8, 50, 200));
  root.dispatchEvent(pointer('pointerdown', 9, 600, 300));
  root.dispatchEvent(pointer('pointermove', 9, 650, 300));
  expect(touch.poll()).toMatchObject({ forward: 0, lookDX: 0, pause: false });
  expect(root.find('touch-stick').hidden).toBe(true);
  touch.show('all'); // the board shut
  expect([root.hidden, root.has('touch-board')]).toEqual([false, false]);
  touch.show('none');
  expect(root.hidden).toBe(true);
});

test("the 'aim' set: Fire is up and a tap on it fires once; no stick, Crouch or Lantern, and a drag anywhere looks", () => {
  const doc = { createElement: () => new FakeEl(doc) };
  const ui = new FakeEl(doc);
  const touch = new TouchSource(ui as unknown as HTMLElement);
  const root = ui.kids[0], fire = root.find('touch-fire');
  const shown = () => ['touch-fire', 'touch-use', 'touch-crouch', 'touch-lantern', 'touch-journal', 'touch-pause'].map((c) => !root.find(c).hidden);
  expect(fire.textContent).toBe('Fire');
  touch.show('all');
  expect(shown()).toEqual([false, true, true, true, true, true]); // in 'all', Fire is hidden
  touch.show('aim');
  expect([root.hidden, root.has('touch-filming')]).toEqual([false, false]);
  expect(shown()).toEqual([true, true, false, false, true, true]);
  fire.dispatchEvent(pointer('pointerdown', 5));
  expect(fire.has('down')).toBe(true);
  expect(touch.poll().fire).toBe(true);
  expect(touch.poll().fire).toBe(false); // a tap, not a hold
  root.dispatchEvent(pointer('pointerup', 5));
  // A thumb where the stick would be looks instead, and walks nowhere; the ring never shows.
  root.dispatchEvent(pointer('pointerdown', 8, 50, 300));
  root.dispatchEvent(pointer('pointermove', 8, 80, 200));
  const f = touch.poll();
  expect(f).toMatchObject({ forward: 0, strafe: 0, fire: false });
  expect(f.lookDX).toBeGreaterThan(0);
  expect(root.find('touch-stick').hidden).toBe(true);
  root.dispatchEvent(pointer('pointerup', 8));
  touch.show('all'); // the gun lowered: the stick walks again and Fire goes
  expect(shown()).toEqual([false, true, true, true, true, true]);
  root.dispatchEvent(pointer('pointerdown', 9, 50, 300));
  root.dispatchEvent(pointer('pointermove', 9, 50, 300 - R));
  expect(touch.poll()).toMatchObject({ forward: 1, lookDX: 0 });
});

test('on the touch layer a thumb pushed to the ring walks, and one held out past it for 1.5 s sprints and lights the ring', () => {
  let now = 5000;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  try {
    const doc = { createElement: () => new FakeEl(doc) };
    const ui = new FakeEl(doc);
    const touch = new TouchSource(ui as unknown as HTMLElement);
    const root = ui.kids[0], ring = root.find('touch-stick');
    touch.show('all');
    root.dispatchEvent(pointer('pointerdown', 4, 80, 300)); // the left of an 800 px screen: the stick
    root.dispatchEvent(pointer('pointermove', 4, 80, 300 - R)); // straight up to the top of the ring
    for (let i = 0; i < 40; i++, now += 100) expect(touch.poll()).toMatchObject({ forward: 1, sprint: false });
    expect(ring.has('sprint')).toBe(false);
    root.dispatchEvent(pointer('pointermove', 4, 80, 300 - 1.6 * R)); // out past it
    expect(touch.poll().sprint).toBe(false);
    now += 1499;
    expect(touch.poll().sprint).toBe(false);
    expect(ring.has('sprint')).toBe(false);
    now += 1;
    expect(touch.poll().sprint).toBe(true);
    expect(ring.has('sprint')).toBe(true);
    root.dispatchEvent(pointer('pointerup', 4));
    expect(touch.poll()).toMatchObject({ forward: 0, sprint: false });
    expect(ring.has('sprint')).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

test('prompt text: touch mode drops the E key hint, and the Use button carries the verb', () => {
  const none = [false, false, false, false, false, false];
  const all = none.map(() => true);
  expect(promptText({ kind: 'page', page: 2 }, none, false)).toBe('E  Take the page');
  expect(promptText({ kind: 'page', page: 2 }, none, true)).toBe('Take the page');
  expect(promptText({ kind: 'hide', spot: 0 }, none, true)).toBe('Hide');
  expect(promptText({ kind: 'stepOut' }, none, false)).toBe('E  Step out');
  expect(promptText({ kind: 'stepOut' }, none, true)).toBe('Step out');
  expect(promptText({ kind: 'bedroll' }, none, true)).toBe('Sleep until dawn');
  expect(promptText({ kind: 'exit' }, all, false)).toBe('E  Use the panel');
  expect(promptText({ kind: 'exit' }, all, true)).toBe('Use the panel');
  const dark = 'The panel is dark (1/6 pages)';
  expect(promptText({ kind: 'exit' }, [true, false, false, false, false, false], false)).toBe(dark);
  expect(promptText({ kind: 'exit' }, [true, false, false, false, false, false], true)).toBe(dark);
  for (const t of [{ kind: 'page', page: 1 }, { kind: 'hide', spot: 3 }, { kind: 'stepOut' }, { kind: 'bedroll' }] as const) {
    expect(promptText(t, none, true)).not.toMatch(/^E {2}/);
  }

  expect(useLabel({ kind: 'page', page: 2 }, none)).toBe('Take');
  expect(useLabel({ kind: 'hide', spot: 0 }, none)).toBe('Hide');
  expect(useLabel({ kind: 'stepOut' }, none)).toBe('Step out');
  expect(useLabel({ kind: 'bedroll' }, none)).toBe('Sleep');
  expect(useLabel({ kind: 'exit' }, all)).toBe('Panel');
  expect(useLabel({ kind: 'exit' }, none)).toBeNull(); // the dark panel: dimmed, nothing to do
  expect(useLabel(null, none)).toBeNull();
});

test('prompt text: Talk to Bram; touch drops the key, the Use button says Talk', () => {
  const none = [false, false, false, false, false, false];
  const bram = { kind: 'talk', npc: 'bram' } as const;
  expect(useText(bram)).toEqual({ prompt: 'Talk to Bram', verb: 'Talk' });
  expect(promptText(bram, none, false)).toBe('E  Talk to Bram');
  expect(promptText(bram, none, true)).toBe('Talk to Bram');
  expect(useLabel(bram, none)).toBe('Talk');
  expect(promptText({ kind: 'talk', npc: 'tamsin' }, none, false)).toBe('E  Talk to Tamsin');
  // The table keeps every other kind's words.
  expect(useText({ kind: 'page', page: 1 })).toEqual({ prompt: 'Take the page', verb: 'Take' });
  expect(useText({ kind: 'stepOut' })).toEqual({ prompt: 'Step out', verb: 'Step out' });
});

test('prompt text: the serving table says Eat at a meal, else Take a bowl', () => {
  const none = [false, false, false, false, false, false];
  expect(useText({ kind: 'cookhouse', eat: true })).toEqual({ prompt: 'Eat a meal', verb: 'Eat' });
  expect(useText({ kind: 'cookhouse', eat: false })).toEqual({ prompt: 'Take a bowl to give someone', verb: 'Take a bowl' });
  expect(promptText({ kind: 'cookhouse', eat: true }, none, false)).toBe('E  Eat a meal');
  expect(useLabel({ kind: 'cookhouse', eat: false }, none)).toBe('Take a bowl');
});

test('the runner test and the Chart House board have their words', () => {
  expect(useText({ kind: 'runnerTest', again: false })).toEqual({ prompt: 'Take the wayfinder trial', verb: 'Run' });
  expect(useText({ kind: 'runnerTest', again: true })).toEqual({ prompt: 'Run the course again', verb: 'Run' });
  expect(useText({ kind: 'chartBoard' })).toEqual({ prompt: 'Read the Chart House board', verb: 'Read' });
});

test("touch mode's words: the journal footer, the page's close hint and the pause heading", () => {
  expect(journalFoot(false, false)).toBe('Tab  close  ·  Q  next tab  ·  the walls keep moving while you read');
  expect(journalFoot(false, false, true), 'day 1: the clock waits for a reader').toBe('Tab  close  ·  Q  next tab');
  expect(journalFoot(true, false)).toBe('Drawing: time stands still  ·  M or Done  back to the maze');
  expect(journalFoot(false, true)).toBe('Journal button  close  ·  tap a tab to turn');
  expect(journalFoot(true, true)).toBe('Drawing: time stands still  ·  Done  back to the maze');
  expect(pageCloseHint(false)).toBe('E or move to put it away');
  expect(pageCloseHint(true)).toBe('Tap or move to put it away');
  expect(resumeHeading(false)).toBe('Click to resume');
  expect(resumeHeading(true)).toBe('Tap to resume');
});

test("the title and pause menus' reminder line: keys on a desktop, the touch controls in touch mode", () => {
  const words = (line: string): string => line.replace(/\u00A0/g, ' ');
  expect(words(menuHint(false))).toBe(CONTROLS_LINE);
  expect(words(menuHint(true))).toBe('Left thumb move · right thumb look · Use · Lantern · Journal · Pause');
  expect(menuHint(true)).not.toMatch(/WASD|Shift|Esc|Tab/);
});

test('BS-10: the reminder line wraps only after a dot, so no line starts with the separator or with half a control', () => {
  for (const line of [menuHint(false), menuHint(true)]) {
    // A plain space is the only place a browser may wrap the line (the others are no-break spaces).
    const lines = line.split(' ');
    expect(lines.length, line).toBeGreaterThanOrEqual(6);
    for (const part of lines) {
      expect(part.startsWith('·'), part).toBe(false);
      expect(part).toMatch(/^[^·]+$|^[^·]+\u00A0·$/); // one control whole, with its dot after it or none (the last)
    }
    for (const part of lines.slice(0, -1)) expect(part.endsWith('\u00A0·'), part).toBe(true);
    expect(lines.at(-1)!.includes('·')).toBe(false);
  }
  // A control of several words stays in one piece: `M map pen`, `Left thumb move`.
  expect(menuHint(false).split(' ')).toContain('M\u00A0map\u00A0pen\u00A0·');
  expect(menuHint(true).split(' ')[0]).toBe('Left\u00A0thumb\u00A0move\u00A0·');
});

test('in touch mode the pages pane scrolls, so the hint text keeps its normal size', () => {
  expect(hintFloor(false)).toBe(HINT_MIN);
  expect(hintFloor(true)).toBe(HINT_MAX);
});

// Under pointer lock nothing in the journal can scroll, so the Pages tab and the People tab both fit their pane: a size
// shrinks in steps until the pane holds everything (fitDown), down to a floor that touch mode, which scrolls by finger,
// keeps at the full size.

/** A pane that holds everything at `limit` and below, keeping a log of the sizes it was set to, as the journal sets them. */
const paneFitting = (limit: number) => {
  const set: number[] = [];
  return { set, fits: (v: number) => (set.push(v), v <= limit + 1e-9) };
};

test('a pane fits by shrinking step by step to the first size that fits, never below its floor', () => {
  // Fits at once: set once, at the full size.
  const roomy = paneFitting(2);
  expect(fitDown(roomy.fits, 1, 0.6, 0.05)).toBe(1);
  expect(roomy.set).toEqual([1]);
  // Fits at 0.8: the steps on the way, then 0.8, which is the last set and so stays in place.
  const snug = paneFitting(0.8);
  expect(fitDown(snug.fits, 1, 0.6, 0.05)).toBe(0.8);
  expect(snug.set).toEqual([1, 0.95, 0.9, 0.85, 0.8]);
  // Never fits: it stops at the floor and leaves the floor set.
  const full = paneFitting(0.1);
  expect(fitDown(full.fits, 1, 0.6, 0.05)).toBe(0.6);
  expect(full.set.at(-1)).toBe(0.6);
  expect(Math.min(...full.set)).toBe(0.6);
  // A step that does not divide the range still ends on the floor.
  const odd = paneFitting(0);
  expect(fitDown(odd.fits, 13.5, 8, 2)).toBe(8);
  expect(odd.set).toEqual([13.5, 11.5, 9.5, 8]);
  // The Pages tab's hint text, as it always fitted: 13.5 down by 0.5 to 8.
  const pages = paneFitting(10);
  expect(fitDown(pages.fits, HINT_MAX, hintFloor(false), HINT_STEP)).toBe(10);
  expect(pages.set).toEqual([13.5, 13, 12.5, 12, 11.5, 11, 10.5, 10]);
});

test("in touch mode the people pane scrolls, so the cards keep their size; on a desktop they shrink until all fit", () => {
  expect(peopleFitFloor(false)).toBe(PEOPLE_FIT_MIN);
  expect(peopleFitFloor(true)).toBe(PEOPLE_FIT_MAX);
  expect(PEOPLE_FIT_MAX).toBe(1);
  expect(PEOPLE_FIT_MIN).toBeGreaterThan(0.5);
  expect(PEOPLE_FIT_MIN).toBeLessThan(PEOPLE_FIT_MAX);
  // Too many cards for the pane: a desktop shrinks them to the floor, touch keeps them whole and scrolls.
  expect(fitDown(paneFitting(0).fits, PEOPLE_FIT_MAX, peopleFitFloor(false), PEOPLE_FIT_STEP)).toBe(PEOPLE_FIT_MIN);
  const touch = paneFitting(0);
  expect(fitDown(touch.fits, PEOPLE_FIT_MAX, peopleFitFloor(true), PEOPLE_FIT_STEP)).toBe(PEOPLE_FIT_MAX);
  expect(touch.set).toEqual([PEOPLE_FIT_MAX]);
  // A pane they nearly fit: a desktop takes the largest step that fits.
  expect(fitDown(paneFitting(0.9).fits, PEOPLE_FIT_MAX, peopleFitFloor(false), PEOPLE_FIT_STEP)).toBe(0.9);
});
