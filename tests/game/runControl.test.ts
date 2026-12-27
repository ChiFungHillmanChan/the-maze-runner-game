import { describe, expect, test, vi } from 'vitest';
import type { PauseReason } from '../../src/game/pause';
import { RunControl, type ControlHost } from '../../src/game/runControl';

// The open journal has the mouse on a desktop (RunControl.stepBook), with a page that locks and unlocks as Chrome does.

function rig(touch = false) {
  const heard = new Map<string, (() => void)[]>();
  const canvas = {} as HTMLCanvasElement & { ownerDocument: Document };
  const doc = {
    hidden: false, focused: true, pointerLockElement: null as unknown,
    hasFocus: () => doc.focused,
    addEventListener: (t: string, fn: () => void) => void heard.set(t, [...(heard.get(t) ?? []), fn]),
    removeEventListener: () => {},
    exitPointerLock: vi.fn(() => lock(null)),
  };
  const input = { locked: false, reading: false, flush: vi.fn(), requestLock: vi.fn(() => lock(canvas)) };
  const lock = (to: unknown): void => {
    doc.pointerLockElement = to;
    input.locked = to === canvas;
    for (const fn of heard.get('pointerlockchange') ?? []) fn();
  };
  Object.assign(canvas, { ownerDocument: doc, addEventListener: (t: string, fn: () => void) => void heard.set(`canvas.${t}`, [fn]), removeEventListener: () => {} });
  const journal = { isOpen: false, drawing: false, onPenDone: (_how: string) => {} };
  const ui = {
    journal, exitPanel: { isOpen: false, winning: false }, missionBoard: { isOpen: false }, pageOverlay: { isOpen: false }, setTouch: vi.fn(),
    touchSource: { engaged: false, show: vi.fn(), release: vi.fn() }, miniMapTaps: () => false, openPen: () => (journal.isOpen = journal.drawing = true),
  };
  const state = { holding: false }, reasons: (PauseReason | null)[] = [];
  const control = new RunControl({
    input, ui, audio: { suspend: vi.fn(), resume: vi.fn() }, hooks: { menuOpen: () => false, onPause: (r: PauseReason | null) => void reasons.push(r) },
    status: () => 'playing', escaping: () => false, holding: () => state.holding, filming: () => false, exitLive: () => false,
  } as unknown as ControlHost, canvas, touch);
  if (!touch) lock(canvas);
  control.checkPause();
  return { control, doc, input, journal, state, reasons, click: () => heard.get('canvas.click')![0]() };
}

describe('the open journal has the mouse', () => {
  test('opened, the lock goes and the run plays on; shut, the lock is back', () => {
    const r = rig();
    expect(r.control.checkPause()).toBeNull();
    r.journal.isOpen = true;
    expect(r.control.checkPause()).toBeNull();
    expect([r.input.locked, r.input.reading, r.control.reading]).toEqual([false, true, true]);
    expect(r.control.checkPause()).toBeNull();
    r.click(); // beside the book: the cursor stays the reader's
    expect(r.input.locked).toBe(false);
    r.journal.isOpen = false;
    expect(r.control.checkPause()).toBeNull();
    expect([r.input.locked, r.input.reading, r.control.reading]).toEqual([true, false, false]);
    expect(r.reasons.filter((x) => x !== null)).toEqual([]); // never a pause menu, open or shut
  });

  test('a window that loses the focus pauses under the book, and reading goes on when it is back', () => {
    const r = rig();
    r.journal.isOpen = true;
    r.control.checkPause();
    r.doc.focused = false;
    expect(r.control.checkPause()).toBe('focus');
    r.doc.focused = true;
    expect(r.control.checkPause()).toBeNull();
    expect(r.input.locked).toBe(false);
  });

  test('the pen, taken up from the book, stops time and keeps the mouse; Done takes the lock back once', () => {
    const r = rig();
    r.journal.isOpen = true;
    r.control.checkPause();
    r.journal.drawing = true;
    expect(r.control.checkPause()).toBe('menu');
    r.journal.isOpen = r.journal.drawing = false;
    r.journal.onPenDone('button');
    expect(r.control.checkPause()).toBeNull();
    expect([r.input.locked, r.input.requestLock.mock.calls.length]).toEqual([true, 1]);
  });

  test('a talk that shuts the book keeps the mouse for its replies', () => {
    const r = rig();
    r.journal.isOpen = true;
    r.control.checkPause();
    r.journal.isOpen = false;
    r.state.holding = true;
    expect(r.control.checkPause()).toBe('talk');
    expect([r.input.locked, r.input.requestLock.mock.calls.length]).toEqual([false, 0]);
  });

  test('touch mode has no lock to give up; the first touch over an open book plays on', () => {
    const t = rig(true);
    t.journal.isOpen = true;
    t.control.checkPause();
    expect(t.control.reading).toBe(false);
    const r = rig();
    r.journal.isOpen = true;
    r.control.checkPause();
    r.control.setTouch(true);
    expect(r.control.checkPause()).toBeNull();
    expect(r.control.reading).toBe(false);
  });
});
