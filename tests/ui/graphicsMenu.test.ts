import { expect, test } from 'vitest';
import { FRAME_FIT_MS, GPU_FIT_MS } from '../../src/render/gfx/auto';
import { AVAILABLE, type SettingKey } from '../../src/render/gfx/settings';
import {
  ROWS, TESTING_BUTTON, TEST_AGAIN, estimate, expectedLine, focusAfterUndo, optionAction, presetAction, presetButtonLabel, presetLine, sliderDrag, testedLine, visibleRows,
} from '../../src/ui/graphicsMenu';

test('rows follow the design, and only what exists is shown: Soft corner shadows and Glow & colour since stage 1b', () => {
  expect(ROWS.map((r) => r.label)).toEqual(['Render resolution', 'Frame rate limit', 'Shadows', 'Soft corner shadows', 'Grass', 'Detail distance', 'Glow & colour', 'Texture quality', 'Smoothing', 'Fog, smoke & fireflies', 'Keep it smooth automatically', 'Show frame rate']);
  expect(visibleRows(AVAILABLE).map((r) => r.key)).toEqual(['resScale', 'fpsLimit', 'shadows', 'ao', 'glow', 'smoothing', 'autoSmooth', 'showFps']);
});

test('each row: its cost tag and a one-line hint; Smoothing applies at once, so its hint says no more than what it does', () => {
  expect(ROWS.map((r) => r.cost)).toEqual(['heavy', 'saves power', 'heavy', 'heavy', 'heavy', 'medium', 'light', 'memory', 'medium', 'light', null, null]);
  for (const r of ROWS) expect(r.hint).toMatch(/^[A-Z0-9].{10,}\.$/);
  expect(ROWS.find((r) => r.key === 'smoothing')?.hint).toBe('Removes jagged edges (anti-aliasing).');
  expect(ROWS[0].hint).toBe('The sharpest it draws. Dynamic lowers it a little when the game slows, and raises it back when it can.'); // R17a
});

test('the buttons of each row: Shadows has all five levels, so the Ultra preset lights one', () => {
  const opts = (k: SettingKey) => {
    const o = ROWS.find((r) => r.key === k)?.options;
    return o === 'scale' ? o : o?.map(([v, t]) => `${String(v)}:${t}`);
  };
  expect(opts('resScale')).toBe('scale');
  expect(opts('fpsLimit')).toEqual(['30:30', '60:60', '0:No limit']);
  expect(opts('shadows')).toEqual(['off:Off', 'low:Low', 'medium:Medium', 'high:High', 'ultra:Ultra']);
  expect(opts('smoothing')).toEqual(['false:Off', 'true:On']);
  expect(opts('grass')).toEqual(['short:Short', 'normal:Normal', 'dense:Dense']);
});

test('preset button labels', () => {
  expect(presetButtonLabel('auto', 'medium', false)).toBe('Auto (Medium)');
  expect(presetButtonLabel('high', 'medium', true)).toBe('High (lowered this session)');
  expect(presetButtonLabel('auto', 'low', true)).toBe('Auto (Low, lowered this session)');
  expect(presetButtonLabel('custom', 'high', false)).toBe('Custom');
  expect(presetButtonLabel('ultra', 'high', false)).toBe('Ultra');
});

test('the line under the presets says what the chosen one is', () => {
  expect(presetLine('auto', 'medium', true)).toBe('Auto: tested on this computer and picked Medium. It tests again if the graphics chip changes.');
  expect(presetLine('auto', 'high', false)).toBe('Auto: picked High for this kind of device. It picks again once it has tested this computer.');
  expect(presetLine('custom', 'high', true)).toBe('Custom: your own mix.');
  for (const p of ['low', 'medium', 'high', 'ultra'] as const) expect(presetLine(p, 'medium', true)).toMatch(new RegExp(`^${p[0].toUpperCase()}${p.slice(1)}: `));
});

test('the estimate comes from the test, or is absent', () => {
  const r = { renderer: 'x', preset: 'medium' as const, measured: [{ preset: 'medium' as const, ms: 1000 / 63 }] };
  expect(estimate(r, 'medium')).toEqual({ fps: 63, load: expect.closeTo((1000 / 63) / FRAME_FIT_MS, 5) });
  expect(estimate(r, 'ultra')).toBeNull();
  expect(estimate(null, 'medium')).toBeNull();
  // Slower than the line: the bar is full, never past it.
  expect(estimate({ ...r, measured: [{ preset: 'high', ms: 1000 / 20 }] }, 'high')).toEqual({ fps: 20, load: 1 });
});

test("R22e: the graphics chip's own time is never shown as a frame rate, and loads the bar against its own limit", () => {
  const r = { renderer: 'x', preset: 'medium' as const, measured: [{ preset: 'high' as const, ms: 13, gpu: true }, { preset: 'medium' as const, ms: 6, gpu: true }] };
  expect(estimate(r, 'medium')).toEqual({ fps: null, load: expect.closeTo(6 / GPU_FIT_MS, 5) });
  expect(estimate(r, 'high')).toEqual({ fps: null, load: 1 }); // 13 ms is over the 12 ms limit: the bar is full
  expect(estimate({ ...r, measured: [{ preset: 'medium', ms: 11.9, gpu: true }] }, 'medium')?.load).toBeLessThan(1);
});

test('the load bar says what to expect', () => {
  expect(expectedLine({ fps: 63, load: 0.9 }, 60, false)).toBe('~60 fps'); // held to the limit
  expect(expectedLine({ fps: 63, load: 0.9 }, 0, false)).toBe('~63 fps');
  expect(expectedLine({ fps: 41, load: 1 }, 60, true)).toBe('~41 fps (resolution drops to keep up)');
  expect(expectedLine({ fps: null, load: 0.5 }, 60, false)).toBe('smooth');
  expect(expectedLine({ fps: null, load: 1 }, 60, false)).toBe('may stutter');
  expect(expectedLine({ fps: null, load: 1 }, 60, true)).toBe('smooth (resolution drops to keep up)');
});

test('the tested line', () => expect(testedLine({ renderer: 'x', preset: 'medium', measured: [{ preset: 'high', ms: 1000 / 41 }, { preset: 'medium', ms: 1000 / 63 }] }))
  .toBe('Tested at first start: 41 fps on High, 63 fps on Medium. Auto chose Medium.'));

test("R22e: a time the graphics chip measured names its preset and whether it ran smoothly, with no frame rate", () => {
  expect(testedLine({ renderer: 'x', preset: 'medium', measured: [{ preset: 'high', ms: 13, gpu: true }, { preset: 'medium', ms: 6, gpu: true }] }))
    .toBe('Tested at first start: too slow on High, smooth on Medium. Auto chose Medium.');
  // A test can mix the two kinds (a preset cut short before the chip's times came in).
  expect(testedLine({ renderer: 'x', preset: 'low', measured: [{ preset: 'high', ms: 24, gpu: true }, { preset: 'medium', ms: 1000 / 27 }] }))
    .toBe('Tested at first start: too slow on High, 27 fps on Medium. Auto chose Low.');
  // Exactly at the limit is smooth, as the pick reads it.
  expect(testedLine({ renderer: 'x', preset: 'high', measured: [{ preset: 'high', ms: GPU_FIT_MS, gpu: true }] }))
    .toBe('Tested at first start: smooth on High. Auto chose High.');
});

test('the tested line before a test, and after one that measured nothing', () => {
  expect(testedLine(null)).toBe('Not tested on this computer yet.');
  expect(testedLine({ renderer: 'x', preset: 'low', measured: [] })).toBe('Auto chose Low without measuring.');
});

test("a setting's button: nothing on the level in use, Undo on the saved level of one lowered this session, else a save", () => {
  expect(optionAction('high', 'high', 'high')).toBe('none');
  expect(optionAction('high', 'medium', 'high')).toBe('undo'); // lowered this session to Medium: High puts it back
  expect(optionAction('high', 'medium', 'medium')).toBe('none');
  expect(optionAction('high', 'medium', 'low')).toBe('set');
  expect(optionAction(60, 60, 30)).toBe('set');
});

test('R17c: a tap on the preset already chosen does nothing, unless this session lowered something: then it restores it', () => {
  expect(presetAction('high', 'high', false)).toBe('none'); // keeps this session's Undo blocks
  expect(presetAction('auto', 'auto', false)).toBe('none');
  expect(presetAction('high', 'high', true)).toBe('choose');
  expect(presetAction('medium', 'high', false)).toBe('choose');
  expect(presetAction('custom', 'auto', false)).toBe('choose');
});

test('Test again reads Testing… while its test runs (R18d)', () => {
  expect(TEST_AGAIN).toBe('Test again');
  expect(TESTING_BUTTON).toBe('Testing…');
});

test('M9: a drag of the resolution slider ends on change, pointerup, pointercancel or blur, and its value is kept', () => {
  for (const ending of ['change', 'pointerup', 'pointercancel', 'blur']) {
    const slider = new EventTarget();
    let commits = 0;
    const drag = sliderDrag(slider, () => commits++);
    expect(drag.dragging).toBe(false);
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('input'));
    expect(drag.dragging).toBe(true); // a redraw now leaves the slider where the finger is
    slider.dispatchEvent(new Event(ending));
    expect(drag.dragging, ending).toBe(false); // and a redraw after puts it where the settings are
    expect(commits, ending).toBe(1); // what the drag reached is set first, so the redraw shows it
  }
  // A pointer let go or a blur with no drag under way sets nothing; a change always sets what it says (the arrow keys).
  const slider = new EventTarget();
  let commits = 0;
  sliderDrag(slider, () => commits++);
  for (const e of ['pointerup', 'pointercancel', 'blur']) slider.dispatchEvent(new Event(e));
  expect(commits).toBe(0);
  slider.dispatchEvent(new Event('change'));
  expect(commits).toBe(1);
});

test('after a keyboard Undo, focus goes to the next Undo, else the last, else none', () => {
  expect(focusAfterUndo(0, 2)).toBe(0);
  expect(focusAfterUndo(2, 2)).toBe(1);
  expect(focusAfterUndo(0, 0)).toBeNull();
});
