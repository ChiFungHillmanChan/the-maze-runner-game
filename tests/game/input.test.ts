import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Input } from '../../src/game/input';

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

  test('held Space is holdBreath', () => {
    key('keydown', 'Space');
    expect(input.poll().holdBreath).toBe(true);
    expect(input.poll().holdBreath).toBe(true);
    key('keyup', 'Space');
    expect(input.poll().holdBreath).toBe(false);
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

  test('Tab never moves browser focus', () => {
    expect(key('keydown', 'Tab').defaultPrevented).toBe(true);
    expect(key('keydown', 'KeyW').defaultPrevented).toBe(false);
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

  test('dispose stops listening', () => {
    input.dispose();
    key('keydown', 'KeyW');
    expect(input.poll().forward).toBe(0);
  });
});
