import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Input } from '../../src/game/input';
import { newPlayer, stepPlayer } from '../../src/game/player';
import type { TouchFrame } from '../../src/game/touch';

const still: TouchFrame = {
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
  skipHeld: false, fire: false,
};

// Node has EventTarget but no DOM: a fake document and element are enough to drive Input.
type FakeDoc = EventTarget & { pointerLockElement: unknown };
let doc: FakeDoc;
let el: { requestPointerLock: ReturnType<typeof vi.fn> };
let input: Input;

const key = (type: 'keydown' | 'keyup', code: string, repeat = false) => {
  const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
  doc.dispatchEvent(e);
  return e;
};
const click = (button: number) => doc.dispatchEvent(Object.assign(new Event('mousedown'), { button }));
const move = (movementX: number, movementY: number) =>
  doc.dispatchEvent(Object.assign(new Event('mousemove'), { movementX, movementY }));
const setLock = (locked: boolean) => {
  doc.pointerLockElement = locked ? el : null;
  doc.dispatchEvent(new Event('pointerlockchange'));
};

beforeEach(() => {
  doc = Object.assign(new EventTarget(), { pointerLockElement: null });
  el = { requestPointerLock: vi.fn(() => Promise.resolve()) };
  input = new Input(el as unknown as HTMLElement, doc as unknown as Document);
});

describe('Input', () => {
  test('H opens hints once per press, even with touch controls available', () => {
    key('keydown', 'KeyH');
    expect(input.poll().hints).toBe(true);
    expect(input.poll().hints).toBeFalsy();
  });
  test('WASD and Shift work without pointer lock', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    key('keydown', 'ShiftLeft');
    expect(input.poll()).toMatchObject({ forward: 1, strafe: 1, sprint: true });
    key('keyup', 'KeyW');
    key('keydown', 'KeyS');
    key('keydown', 'KeyA');
    expect(input.poll()).toMatchObject({ forward: -1, strafe: 0, sprint: true });
    key('keyup', 'KeyD');
    key('keyup', 'ShiftLeft');
    expect(input.poll()).toMatchObject({ forward: -1, strafe: -1, sprint: false });
  });

  test('the arrows walk as the letters do, but for the open journal, and for a panel that took the press', () => {
    key('keydown', 'ArrowUp');
    key('keydown', 'ArrowRight');
    expect(input.poll()).toMatchObject({ forward: 1, strafe: 1 });
    key('keydown', 'KeyW');
    expect(input.poll()).toMatchObject({ forward: 1, strafe: 1 }); // both held is one step, not two
    key('keyup', 'KeyW');
    input.reading = true;
    expect(input.poll()).toMatchObject({ forward: 0, strafe: 0 });
    input.reading = false;
    key('keyup', 'ArrowUp');
    key('keyup', 'ArrowRight');
    key('keydown', 'ArrowDown');
    key('keydown', 'ArrowLeft');
    expect(input.poll()).toMatchObject({ forward: -1, strafe: -1 });
    key('keyup', 'ArrowDown');
    key('keyup', 'ArrowLeft');
    const took = Object.assign(new Event('keydown', { cancelable: true }), { code: 'ArrowLeft' });
    took.preventDefault();
    doc.dispatchEvent(took);
    expect(input.poll()).toMatchObject({ forward: 0, strafe: 0 });
  });

  test('Space is no breath key: its press is a jump (game/jump), and held, it is only the skip', () => {
    key('keydown', 'Space');
    const frame = input.poll();
    expect(frame).not.toHaveProperty('holdBreath');
    expect(frame).toEqual({
      forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
      pen: false, skipHeld: true, fire: false, jump: true,
    });
    expect(input.poll()).toEqual({ ...frame, jump: undefined });
    expect(input.poll()).not.toHaveProperty('jump');
  });

  test('Space held gives skipHeld; Esc held does; a touch Skip finger does', () => {
    expect(input.poll().skipHeld).toBe(false);
    key('keydown', 'Space');
    expect(input.poll().skipHeld).toBe(true);
    key('keydown', 'Space', true); // auto-repeat while held
    expect(input.poll().skipHeld).toBe(true);
    input.flush(); // a pause forgets presses, not a key still held
    expect(input.poll().skipHeld).toBe(true);
    key('keyup', 'Space');
    expect(input.poll().skipHeld).toBe(false);
    key('keydown', 'Escape');
    expect(input.poll()).toMatchObject({ skipHeld: true, pause: true }); // its press is still Esc's own, once
    expect(input.poll()).toMatchObject({ skipHeld: true, pause: false });
    key('keyup', 'Escape');
    expect(input.poll().skipHeld).toBe(false);
    // The touch layer's Skip finger is ORed with the keys.
    const t = { engaged: true, frames: [] as TouchFrame[], poll: () => t.frames.shift() ?? still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    t.frames.push({ ...still, skipHeld: true });
    expect(touched.poll().skipHeld).toBe(true);
    expect(touched.poll().skipHeld).toBe(false);
    key('keydown', 'Space');
    expect(touched.poll().skipHeld).toBe(true);
    touched.dispose();
  });

  test('while a scene is filmed the mouse looks nowhere, and Space never reaches a focused button', () => {
    setLock(true); // a scene keeps the lock
    input.filming = true;
    move(10, 5);
    expect(input.poll()).toMatchObject({ lookDX: 0, lookDY: 0 });
    expect(key('keydown', 'Space').defaultPrevented).toBe(true);
    expect(key('keyup', 'Space').defaultPrevented).toBe(true);
    input.filming = false;
    move(10, 5);
    expect(input.poll()).toMatchObject({ lookDX: 10, lookDY: 5 });
    expect(key('keydown', 'Space').defaultPrevented).toBe(false); // out of a scene Space is the page's, as before
  });

  test('E, F, Tab and Esc fire once per press', () => {
    key('keydown', 'KeyE');
    key('keydown', 'KeyE', true); // auto-repeat while held
    expect(input.poll()).toMatchObject({ interact: true, lantern: false, journal: false, pause: false });
    key('keydown', 'KeyE', true);
    expect(input.poll().interact).toBe(false);
    key('keyup', 'KeyE');
    key('keydown', 'KeyE');
    expect(input.poll().interact).toBe(true);

    key('keydown', 'KeyF');
    key('keydown', 'Tab');
    key('keydown', 'Escape');
    expect(input.poll()).toMatchObject({ lantern: true, journal: true, pause: true });
    expect(input.poll()).toMatchObject({ lantern: false, journal: false, pause: false });
  });

  test('J opens the journal like Tab', () => {
    key('keydown', 'KeyJ');
    key('keydown', 'KeyJ', true); // auto-repeat while held
    expect(input.poll()).toMatchObject({ journal: true, interact: false, pen: false });
    expect(input.poll().journal).toBe(false);
    key('keyup', 'KeyJ');
    key('keydown', 'Tab');
    expect(input.poll().journal).toBe(true);
    key('keydown', 'KeyJ');
    expect(input.poll().journal).toBe(true);
  });

  test('M is a once-per-press pen key', () => {
    key('keydown', 'KeyM');
    key('keydown', 'KeyM', true); // auto-repeat while held
    expect(input.poll()).toMatchObject({ pen: true, journal: false, interact: false });
    key('keydown', 'KeyM', true);
    expect(input.poll().pen).toBe(false);
    key('keyup', 'KeyM');
    key('keydown', 'KeyM');
    expect(input.poll().pen).toBe(true);
    expect(input.poll().pen).toBe(false);
  });

  test('useHeld follows E held', () => {
    expect(input.poll().useHeld).toBe(false);
    key('keydown', 'KeyE');
    expect(input.poll()).toMatchObject({ interact: true, useHeld: true }); // the press, and the hold it begins
    key('keydown', 'KeyE', true); // auto-repeat while held
    expect(input.poll()).toMatchObject({ interact: false, useHeld: true });
    expect(input.poll()).toMatchObject({ interact: false, useHeld: true });
    input.flush(); // a pause or a start forgets presses, not a key still held
    expect(input.poll().useHeld).toBe(true);
    key('keyup', 'KeyE');
    expect(input.poll()).toMatchObject({ interact: false, useHeld: false });
    // A touch source's held Use is a held E too: ORed with the key.
    const t = { engaged: true, frames: [] as TouchFrame[], poll: () => t.frames.shift() ?? still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    t.frames.push({ ...still, useHeld: true });
    expect(touched.poll().useHeld).toBe(true);
    expect(touched.poll().useHeld).toBe(false);
    key('keydown', 'KeyE');
    t.frames.push({ ...still, useHeld: false });
    expect(touched.poll().useHeld).toBe(true);
    touched.dispose();
  });

  test('C toggles crouch once per press', () => {
    const p = newPlayer(0);
    const step = () => {
      const f = input.poll();
      stepPlayer(p, f, () => [], 1 / 60);
      return f.crouch;
    };
    key('keydown', 'KeyC');
    key('keydown', 'KeyC', true); // auto-repeat while held
    expect(step()).toBe(true);
    expect(p.crouched).toBe(true);
    key('keydown', 'KeyC', true);
    expect(step()).toBe(false);
    expect(p.crouched).toBe(true); // still held: no second toggle
    key('keyup', 'KeyC');
    expect(step()).toBe(false);
    key('keydown', 'KeyC');
    expect(step()).toBe(true);
    expect(p.crouched).toBe(false);
    key('keyup', 'KeyC');
    key('keydown', 'KeyC');
    input.flush(); // a pause or a start forgets it, as every press
    expect(step()).toBe(false);
    expect(p.crouched).toBe(false);
  });

  test('Tab never moves browser focus while the pointer is locked; unlocked, it moves focus through a menu as usual', () => {
    setLock(true);
    expect(key('keydown', 'Tab').defaultPrevented).toBe(true);
    expect(key('keydown', 'KeyW').defaultPrevented).toBe(false);
    key('keyup', 'Tab');
    setLock(false); // the pause menu, settings or the exit panel is up
    expect(key('keydown', 'Tab').defaultPrevented).toBe(false);
  });

  test('mouse look needs pointer lock and is consumed by poll', () => {
    move(10, 5);
    expect(input.poll()).toMatchObject({ lookDX: 0, lookDY: 0 });
    setLock(true);
    expect(input.locked).toBe(true);
    move(10, 5);
    move(-4, 1);
    expect(input.poll()).toMatchObject({ lookDX: 6, lookDY: 6 });
    expect(input.poll()).toMatchObject({ lookDX: 0, lookDY: 0 });
    setLock(false);
    expect(input.locked).toBe(false);
    move(3, 3);
    expect(input.poll()).toMatchObject({ lookDX: 0, lookDY: 0 });
  });

  test('requestLock asks the element for pointer lock', () => {
    input.requestLock();
    expect(el.requestPointerLock).toHaveBeenCalledOnce();
  });

  test('flush drops presses and mouse travel not yet polled, and keeps keys still held', () => {
    setLock(true);
    key('keydown', 'KeyE');
    key('keydown', 'Tab');
    key('keydown', 'KeyW');
    move(30, -12);
    input.flush();
    expect(input.poll()).toMatchObject({ interact: false, journal: false, lookDX: 0, lookDY: 0, forward: 1 });
  });

  test('a lock request that throws or rejects is swallowed: the next click tries again', async () => {
    el.requestPointerLock.mockImplementationOnce(() => { throw new Error('not allowed'); });
    expect(() => input.requestLock()).not.toThrow();
    const rejected = Promise.reject(new Error('too soon after exit'));
    el.requestPointerLock.mockImplementationOnce(() => rejected);
    expect(() => input.requestLock()).not.toThrow();
    await expect(rejected).rejects.toThrow(); // handled, so nothing reaches the console as unhandled
    el.requestPointerLock.mockImplementationOnce(() => undefined); // older browsers return nothing
    expect(() => input.requestLock()).not.toThrow();
  });

  test('a touch source adds to the keys: walking summed and held to ±1, look travel summed, presses ORed', () => {
    const t = { engaged: false, frames: [] as TouchFrame[], poll: () => t.frames.shift() ?? still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    t.frames.push({ ...still, forward: 0.5, strafe: -0.25, lookDX: 16, lookDY: -8, lantern: true, pause: true });
    expect(touched.poll()).toEqual({
      forward: 1, strafe: 0.75, sprint: false, lookDX: 16, lookDY: -8, crouch: false, interact: false, useHeld: false, lantern: true, journal: false,
      pause: true, pen: false, skipHeld: false, fire: false,
    });
    key('keyup', 'KeyW');
    key('keyup', 'KeyD');
    t.frames.push({ ...still, forward: 0.4, sprint: true, interact: true, journal: true, crouch: true });
    expect(touched.poll()).toMatchObject({ forward: 0.4, strafe: 0, sprint: true, interact: true, journal: true, lantern: false, crouch: true });
    t.frames.push({ ...still, lookDX: 30, interact: true });
    touched.flush(); // a pause or a start forgets touch presses and look travel too
    expect(t.frames).toHaveLength(0);
    touched.dispose();
  });

  test('engaged in touch mode, Tab is the journal and never moves browser focus', () => {
    const t = { engaged: true, poll: () => still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    input.dispose();
    expect(key('keydown', 'Tab').defaultPrevented).toBe(true);
    key('keyup', 'Tab');
    t.engaged = false; // the pause menu is up
    expect(key('keydown', 'Tab').defaultPrevented).toBe(false);
    touched.dispose();
  });

  test('releaseAll lets go of every key held and every press not yet polled, as a panel that takes the keyboard needs', () => {
    key('keydown', 'KeyW');
    key('keydown', 'ShiftLeft');
    key('keydown', 'KeyE');
    expect(input.poll()).toMatchObject({ forward: 1, sprint: true, interact: true, useHeld: true });
    key('keydown', 'KeyC');
    // The name entry opens: its keyups never reach Input, so W would stay held after it without this.
    input.releaseAll();
    expect(input.poll()).toMatchObject({ forward: 0, sprint: false, crouch: false, interact: false, useHeld: false });
    // A key pressed afresh counts again.
    key('keydown', 'KeyW');
    expect(input.poll()).toMatchObject({ forward: 1 });
  });

  test('the left button under the lock is one shot a press; unlocked, the right button, or a scene, none', () => {
    click(0); // unlocked: the click that asks for the lock is no shot
    expect(input.poll().fire).toBe(false);
    setLock(true);
    click(0);
    expect(input.poll().fire).toBe(true);
    expect(input.poll().fire).toBe(false); // once a press
    click(2);
    expect(input.poll().fire).toBe(false);
    input.filming = true;
    click(0);
    expect(input.poll().fire).toBe(false);
    input.filming = false;
    click(0);
    input.flush(); // a pause forgets it
    expect(input.poll().fire).toBe(false);
    click(0);
    setLock(false); // the lock lost before the frame: no shot carries out
    expect(input.poll().fire).toBe(false);
    // The touch Fire button's tap is ORed in.
    const t = { engaged: true, frames: [{ ...still, fire: true }] as TouchFrame[], poll: () => t.frames.shift() ?? still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    expect(touched.poll().fire).toBe(true);
    expect(touched.poll().fire).toBe(false);
    touched.dispose();
  });

  test('dispose stops listening', () => {
    input.dispose();
    key('keydown', 'KeyW');
    expect(input.poll().forward).toBe(0);
    setLock(true);
    click(0);
    expect(input.poll().fire).toBe(false);
  });
});

describe('the right button (the third-person orbit)', () => {
  const button = (type: 'mousedown' | 'mouseup', which: number, on: EventTarget = doc) => {
    const e = Object.assign(new Event(type, { cancelable: true }), { button: which });
    on.dispatchEvent(e);
    return e;
  };
  const menu = (on: EventTarget = doc) => {
    const e = new Event('contextmenu', { cancelable: true });
    on.dispatchEvent(e);
    return e;
  };
  const orbit = (i: Input = input): boolean => i.poll().orbitHeld ?? false;

  test('right held while locked sets orbitHeld until it is released, the window blurs or the lock goes', () => {
    setLock(true);
    expect(orbit()).toBe(false);
    button('mousedown', 2);
    expect(orbit()).toBe(true);
    expect(orbit()).toBe(true); // held, not a press: every poll while it is down
    input.flush(); // a pause forgets presses, not a button still held
    expect(orbit()).toBe(true);
    button('mouseup', 2);
    expect(orbit()).toBe(false);
    // The lock goes (Esc): no mouseup ever comes, so it lets go itself, and stays let go when the lock is back.
    button('mousedown', 2);
    setLock(false);
    expect(orbit()).toBe(false);
    setLock(true);
    expect(orbit()).toBe(false);
    // The window blurs (Cmd+Tab with it down): the same.
    const win = new EventTarget();
    const d = Object.assign(new EventTarget(), { pointerLockElement: el, defaultView: win });
    const i = new Input(el as unknown as HTMLElement, d as unknown as Document);
    d.dispatchEvent(new Event('pointerlockchange'));
    button('mousedown', 2, d);
    expect(orbit(i)).toBe(true);
    win.dispatchEvent(new Event('blur'));
    expect(orbit(i)).toBe(false);
    i.dispose();
    // A touch source's frame carries it through.
    const t = { engaged: true, poll: () => still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    setLock(true); // touch mode off on a desktop with a touch screen: the lock is the mouse's
    button('mousedown', 2);
    expect(orbit(touched)).toBe(true);
    touched.dispose();
  });

  test('right pressed while not locked never orbits (touch mode, menus), and the left button never does', () => {
    button('mousedown', 2); // a menu is up, or touch mode: no lock
    expect(orbit()).toBe(false);
    setLock(true);
    expect(orbit()).toBe(false); // the press before the lock does not count once it comes
    button('mouseup', 2);
    button('mousedown', 0); // the left button
    button('mousedown', 1); // the wheel
    expect(orbit()).toBe(false);
    const t = { engaged: true, poll: () => still }; // touch mode: the glass has no right button, and no lock
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    setLock(false);
    button('mousedown', 2);
    expect(orbit(touched)).toBe(false);
    touched.dispose();
  });

  test('the context menu is suppressed while locked and left alone otherwise', () => {
    setLock(true);
    expect(menu().defaultPrevented).toBe(true);
    setLock(false); // the pause menu, settings: the page's own right click
    expect(menu().defaultPrevented).toBe(false);
  });

  test('dispose removes the button and context-menu listeners', () => {
    const d = Object.assign(new EventTarget(), { pointerLockElement: null });
    const add = vi.spyOn(d, 'addEventListener'), remove = vi.spyOn(d, 'removeEventListener');
    new Input(el as unknown as HTMLElement, d as unknown as Document).dispose();
    for (const type of ['mousedown', 'mouseup', 'contextmenu']) {
      const added = add.mock.calls.find((c) => c[0] === type);
      expect(added, type).toBeDefined();
      expect(remove.mock.calls, type).toContainEqual(added);
    }
    setLock(true);
    input.dispose();
    expect(menu().defaultPrevented).toBe(false);
    button('mousedown', 2);
    expect(orbit()).toBe(false);
  });
});

describe('Q held: the call ring (beta stage 06)', () => {
  test('callHeld is set while Q is down and only then; a frame with it up leaves it out', () => {
    expect(input.poll().callHeld).toBeUndefined();
    key('keydown', 'KeyQ');
    expect(input.poll().callHeld).toBe(true);
    expect(input.poll().callHeld).toBe(true); // held, not a press
    key('keyup', 'KeyQ');
    expect(input.poll().callHeld).toBeUndefined();
  });
});

describe('X: the delete tool raised or lowered (beta stage 10)', () => {
  test('tool is set once per press, never while held or repeated; a frame with none leaves it out', () => {
    expect(input.poll().tool).toBeUndefined();
    key('keydown', 'KeyX');
    expect(input.poll().tool).toBe(true);
    expect(input.poll().tool).toBeUndefined(); // held: one press, one toggle
    key('keyup', 'KeyX');
    key('keydown', 'KeyX');
    key('keyup', 'KeyX');
    expect(input.poll().tool).toBe(true);
  });
});
