import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Input, withTouch, type InputFrame } from '../../src/game/input';
import { touchFrame, type TouchFrame } from '../../src/game/touch';

// Space as the jump (game/input, game/touch): one jump a press, never in a scene, never while a text field has the
// keys; held, Space is still a scene's skip. The touch Jump button's tap is the same press.

const still: TouchFrame = {
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false,
  skipHeld: false, fire: false,
};

type FakeDoc = EventTarget & { pointerLockElement: unknown; activeElement: unknown };
let doc: FakeDoc;
let el: { requestPointerLock: ReturnType<typeof vi.fn> };
let input: Input;

const key = (type: 'keydown' | 'keyup', code: string, repeat = false): Event => {
  const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
  doc.dispatchEvent(e);
  return e;
};
const setLock = (locked: boolean): void => {
  doc.pointerLockElement = locked ? el : null;
  doc.dispatchEvent(new Event('pointerlockchange'));
};

beforeEach(() => {
  doc = Object.assign(new EventTarget(), { pointerLockElement: null, activeElement: null });
  el = { requestPointerLock: vi.fn(() => Promise.resolve()) };
  input = new Input(el as unknown as HTMLElement, doc as unknown as Document);
});

describe('Space jumps', () => {
  test('space jumps once per press: held, the auto-repeat is no second jump; let go and pressed again, it is', () => {
    expect(input.poll().jump).toBeUndefined();
    key('keydown', 'Space');
    expect(input.poll()).toMatchObject({ jump: true, skipHeld: true });
    key('keydown', 'Space', true);
    key('keydown', 'Space', true);
    expect(input.poll().jump).toBeUndefined();
    expect(input.poll()).toMatchObject({ skipHeld: true });
    key('keyup', 'Space');
    expect(input.poll()).toMatchObject({ skipHeld: false });
    key('keydown', 'Space');
    key('keyup', 'Space'); // a tap between two frames still jumps
    expect(input.poll().jump).toBe(true);
    key('keydown', 'Space');
    input.flush(); // a pause forgets the press
    expect(input.poll().jump).toBeUndefined();
  });

  test('space in a cutscene skips, no jump: held it is the skip, and the press never carries out of the scene', () => {
    input.filming = true;
    const down = key('keydown', 'Space');
    expect(down.defaultPrevented).toBe(true); // no button takes it
    expect(input.poll()).toMatchObject({ skipHeld: true });
    expect(input.poll().jump).toBeUndefined();
    input.filming = false; // the scene ends with Space still held
    expect(input.poll().jump).toBeUndefined();
    key('keyup', 'Space');
    // A press that came as the scene began (polled after Game set filming) is no jump either.
    key('keydown', 'Space');
    input.filming = true;
    expect(input.poll()).toMatchObject({ skipHeld: true });
    expect(input.poll().jump).toBeUndefined();
  });

  test('space in a text field types a space: no jump, and its default is left alone', () => {
    setLock(false);
    doc.activeElement = { tagName: 'INPUT' };
    const down = key('keydown', 'Space');
    expect(down.defaultPrevented).toBe(false);
    expect(input.poll().jump).toBeUndefined();
    key('keyup', 'Space');
    doc.activeElement = { tagName: 'DIV', isContentEditable: true };
    key('keydown', 'Space');
    expect(input.poll().jump).toBeUndefined();
  });

  test('the touch Jump button is the same press: a tap jumps once, ORed with the keys', () => {
    const tapped = touchFrame({ forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0 }, { interact: false, crouch: false, lantern: false, journal: false, pause: false, fire: false, jump: true }, false);
    expect(tapped.jump).toBe(true);
    const keys: InputFrame = { ...still, pen: false };
    expect(withTouch(keys, tapped).jump).toBe(true);
    expect(withTouch(keys, still).jump).toBeUndefined();
    expect(withTouch({ ...keys, jump: true }, still).jump).toBe(true);
    const t = { engaged: true, frames: [] as TouchFrame[], poll: () => t.frames.shift() ?? still };
    const touched = new Input(el as unknown as HTMLElement, doc as unknown as Document, t);
    t.frames.push({ ...still, jump: true });
    expect(touched.poll().jump).toBe(true);
    expect(touched.poll().jump).toBeUndefined();
  });
});
