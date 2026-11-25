import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { promptText, useLabel } from '../../src/game/gameUi';
import { FingerTracker, controlsShown, engagedAfter, stickVector, touchModeWanted, zoneAt } from '../../src/game/touch';
import { HINT_MAX, HINT_MIN, hintFloor, journalFoot } from '../../src/ui/journal';
import { resumeHeading } from '../../src/ui/menus';
import { pageCloseHint } from '../../src/ui/overlays';

const R = CONFIG.TOUCH.stickRadius;

test('CONFIG.TOUCH holds the plan values', () => {
  expect(CONFIG.TOUCH).toEqual({ stickRadius: 56, sprintAt: 0.95, deadZone: 0.12, lookScale: 1.6, stickZone: 0.45 });
});

test('the stick reads analog and sprints at full tilt', () => {
  expect(stickVector(0, -56)).toEqual({ forward: 1, strafe: 0, sprint: true });
  const half = stickVector(0, -28);
  expect(half.forward).toBeCloseTo(0.5);
  expect(half.sprint).toBe(false);
  expect(stickVector(56, 0)).toEqual({ forward: 0, strafe: 1, sprint: false }); // full tilt sideways: no sprint
  expect(stickVector(3, 3)).toEqual({ forward: 0, strafe: 0, sprint: false }); // dead zone
  const far = stickVector(0, -500);
  expect(Math.hypot(far.forward, far.strafe)).toBeCloseTo(1);
  expect(far.sprint).toBe(true);
  const back = stickVector(0, 56);
  expect(back).toEqual({ forward: -1, strafe: 0, sprint: false }); // backwards never sprints
  const diagonal = stickVector(40, -40); // full tilt, forward ~0.71: a sprint
  expect(Math.hypot(diagonal.forward, diagonal.strafe)).toBeCloseTo(1);
  expect(diagonal.sprint).toBe(true);
});

test('cancel releases the stick (Review Focus 1)', () => {
  const f = new FingerTracker();
  f.down(1, 100, 300, 'stick');
  f.move(1, 100, 300 - R);
  expect(f.take()).toMatchObject({ forward: 1, strafe: 0, sprint: true });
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

test('Start and Resume engage; Pause and a hidden tab let go', () => {
  for (const was of [false, true]) {
    expect(engagedAfter(was, 'resume')).toBe(true);
    expect(engagedAfter(was, 'pause')).toBe(false);
    expect(engagedAfter(was, 'hidden')).toBe(false);
  }
});

test('the controls are up while the run plays, and under the journal while drawing; never under a menu', () => {
  expect(controlsShown(true, null, false)).toBe(true);
  expect(controlsShown(true, 'menu', true)).toBe(true); // the pen: up, but under the journal
  expect(controlsShown(true, 'menu', false)).toBe(false); // settings, the title or the exit panel
  expect(controlsShown(true, 'focus', false)).toBe(false); // the pause menu
  expect(controlsShown(true, 'ended', false)).toBe(false); // the end screen
  expect(controlsShown(true, 'locking', false)).toBe(false);
  expect(controlsShown(false, null, false)).toBe(false); // desktop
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

test("touch mode's words: the journal footer, the page's close hint and the pause heading", () => {
  expect(journalFoot(false, false)).toBe('Tab  close  ·  Q  next tab  ·  the walls keep moving while you read');
  expect(journalFoot(true, false)).toBe('Drawing: time stands still  ·  M or Done  back to the maze');
  expect(journalFoot(false, true)).toBe('Journal button  close  ·  tap a tab to turn');
  expect(journalFoot(true, true)).toBe('Drawing: time stands still  ·  Done  back to the maze');
  expect(pageCloseHint(false)).toBe('E or move to put it away');
  expect(pageCloseHint(true)).toBe('Tap or move to put it away');
  expect(resumeHeading(false)).toBe('Click to resume');
  expect(resumeHeading(true)).toBe('Tap to resume');
});

test('in touch mode the pages pane scrolls, so the hint text keeps its normal size', () => {
  expect(hintFloor(false)).toBe(HINT_MIN);
  expect(hintFloor(true)).toBe(HINT_MAX);
});
