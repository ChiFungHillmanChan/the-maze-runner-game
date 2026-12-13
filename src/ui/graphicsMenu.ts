import { punct, tr } from '../core/i18n';
import { FRAME_FIT_MS, GPU_FIT_MS } from '../render/gfx/auto';
import type { GraphicsController, ReadonlyAutoRecord } from '../render/gfx/controller';
import { PRESET_LABEL, SETTING_LABEL } from '../render/gfx/copy';
import { AVAILABLE, type Choice, type GraphicsValues, type Preset, type SettingKey } from '../render/gfx/settings';
import { scaleFloor } from '../render/gfx/smooth';
import { button, el } from './menus';

// Settings → Graphics (design §6.2): this computer and what the test measured, the presets, how hard the choice works
// the graphics card, and a row of buttons for each setting. Changes apply at once through the GraphicsController. The
// words and the choices are pure and tested in Node; buildGraphicsTab needs a Document.

/** The "This computer" box: the chip's name and the screen's size, then what the test measured. */
export interface ChipInfo {
  name: string;
  /** e.g. "Tested at first start: 41 fps on High, 63 fps on Medium. Auto chose Medium." (testedLine) */
  line: string;
}

export type Cost = 'light' | 'medium' | 'heavy' | 'memory' | 'saves power';

/** One setting's row: its name, cost tag and one-line hint, and its buttons as [value, label] ('scale': Render resolution's own). */
export interface RowSpec {
  key: SettingKey;
  label: string;
  cost: Cost | null;
  hint: string;
  options: readonly [GraphicsValues[SettingKey], string][] | 'scale';
}

const OFF_ON: readonly [boolean, string][] = [[false, 'Off'], [true, 'On']];

/** Every setting of design §6.2, in its order, with the mockup's hints. */
export const ROWS: readonly RowSpec[] = [
  { key: 'resScale', label: 'Render resolution', cost: 'heavy', hint: 'The sharpest it draws. Dynamic lowers it a little when the game slows, and raises it back when it can.', options: 'scale' },
  { key: 'fpsLimit', label: 'Frame rate limit', cost: 'saves power', hint: '30 is smoother on weak laptops and saves battery.', options: [[30, '30'], [60, '60'], [0, 'No limit']] },
  {
    key: 'shadows', label: 'Shadows', cost: 'heavy', hint: 'Sun and moon shadows from walls, houses, trees and people.',
    options: [['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']],
  },
  { key: 'ao', label: 'Soft corner shadows', cost: 'heavy', hint: 'The darkening where walls meet the ground and under eaves (ambient occlusion).', options: OFF_ON },
  { key: 'grass', label: 'Grass', cost: 'heavy', hint: 'How many blades, and how far out they reach.', options: [['short', 'Short'], ['normal', 'Normal'], ['dense', 'Dense']] },
  { key: 'detail', label: 'Detail distance', cost: 'medium', hint: 'How far ivy, stones, flowers and fine wall detail are drawn.', options: [['near', 'Near'], ['medium', 'Medium'], ['far', 'Far']] },
  { key: 'glow', label: 'Glow & colour', cost: 'light', hint: 'The glow round lamps, fire and windows, and the film-like colour.', options: OFF_ON },
  { key: 'textures', label: 'Texture quality', cost: 'memory', hint: 'Sharpness of stone, wood, cloth and skin up close.', options: [['low', 'Low'], ['high', 'High']] },
  { key: 'smoothing', label: 'Smoothing', cost: 'medium', hint: 'Removes jagged edges (anti-aliasing).', options: OFF_ON },
  { key: 'fx', label: 'Fog, smoke & fireflies', cost: 'light', hint: 'Mist in the maze, clouds in the day sky, chimney smoke, pollen, sparks and fireflies.', options: [['low', 'Low'], ['high', 'High']] },
  { key: 'autoSmooth', label: 'Keep it smooth automatically', cost: null, hint: 'If the game slows for a while, turns the heaviest setting down one step and tells you.', options: OFF_ON },
  { key: 'showFps', label: 'Show frame rate', cost: null, hint: 'A small counter in the corner.', options: OFF_ON },
];

/** What a row says while its setting cannot be drawn on this device. */
export const CANT_DRAW = "This device can't draw it.";

/**
 * The settings that need half-float render targets: without them the game draws straight to the screen (gfx/finishPlan,
 * R4-A15), so they have no effect. Their rows grey out, and their stored values are left as they are.
 */
export const NEEDS_FLOAT: ReadonlySet<SettingKey> = new Set<SettingKey>(['smoothing', 'ao', 'glow']);

/** The rows of the settings that do something yet; the rest wait for their stages. */
export function visibleRows(available: ReadonlySet<SettingKey>): RowSpec[] {
  return ROWS.filter((r) => available.has(r.key));
}

const CHOICES: readonly Choice[] = ['auto', 'low', 'medium', 'high', 'ultra', 'custom'];

/** A preset button's label: Auto names the preset it stands on; the one in use says when this session lowered it. */
export function presetButtonLabel(choice: Choice, autoPreset: Preset, lowered: boolean): string {
  if (choice === 'auto') return lowered ? `Auto (${PRESET_LABEL[autoPreset]}, lowered this session)` : `Auto (${PRESET_LABEL[autoPreset]})`;
  const name = choice === 'custom' ? 'Custom' : PRESET_LABEL[choice];
  return lowered ? `${name} (lowered this session)` : name;
}

/**
 * Whether a drag of `slider` is under way, from its first input until it ends, so a redraw meanwhile leaves it where the
 * finger is. A drag ends on change, and also on a pointer let go or lost, or the slider losing focus (M9), so a drag cut
 * short never leaves the slider deaf to redraws; what it reached is set then (`commit`), before any redraw. A change
 * always sets what it says (the arrow keys).
 */
export function sliderDrag(slider: EventTarget, commit: () => void): { readonly dragging: boolean } {
  const state = { dragging: false };
  slider.addEventListener('input', () => {
    state.dragging = true;
  });
  slider.addEventListener('change', () => {
    state.dragging = false;
    commit();
  });
  const cut = (): void => {
    if (!state.dragging) return;
    state.dragging = false;
    commit();
  };
  for (const type of ['pointerup', 'pointercancel', 'blur']) slider.addEventListener(type, cut);
  return state;
}

/** The line under the presets: what the one in use is. `tested`: Auto has measured this computer. */
export function presetLine(choice: Choice, autoPreset: Preset, tested: boolean): string {
  const auto = PRESET_LABEL[autoPreset];
  switch (choice) {
    case 'auto':
      return tested
        ? `Auto: tested on this computer and picked ${auto}. It tests again if the graphics chip changes.`
        : `Auto: picked ${auto} for this kind of device. It picks again once it has tested this computer.`;
    case 'low':
      return 'Low: the expensive extras off. Built to stay playable on weak laptops and phones.';
    case 'medium':
      return 'Medium: a good middle for most laptops.';
    case 'high':
      return 'High: the full look, for strong laptops and desktops.';
    case 'ultra':
      return 'Ultra: High with the sharpest shadows, full resolution all the time and no frame limit. For gaming PCs.';
    case 'custom':
      return 'Custom: your own mix.';
  }
}

const fps = (ms: number): number => Math.round(1000 / ms);

/** The limit a measured time is held to: the graphics chip's own (R22e), or the whole frame's. Old records are frame times. */
const fitMs = (m: { gpu?: boolean }): number => (m.gpu ? GPU_FIT_MS : FRAME_FIT_MS);

/**
 * What the test measured, for the "This computer" box. A frame time reads as a frame rate; the graphics chip's own time
 * is not a frame rate (R22e), so it says only whether that preset ran smoothly.
 */
export function testedLine(r: ReadonlyAutoRecord | null): string {
  if (r === null) return 'Not tested on this computer yet.';
  const chose = PRESET_LABEL[r.preset];
  if (r.measured.length === 0) return `Auto chose ${chose} without measuring.`;
  const runs = r.measured
    .map((m) => {
      const on = PRESET_LABEL[m.preset];
      if (!m.gpu) return `${fps(m.ms)} fps on ${on}`;
      return m.ms <= GPU_FIT_MS ? `smooth on ${on}` : `too slow on ${on}`;
    })
    .map(tr)
    .join(punct().sep);
  return `Tested at first start: ${runs}. Auto chose ${chose}.`;
}

/** The load bar's numbers: the frame rate (null for the graphics chip's own time, which is not one), and the load. */
export interface Estimate {
  fps: number | null;
  /** The share of the time that still runs smoothly: 1 at the line where it starts to stutter, and never past it. */
  load: number;
}

/**
 * The load bar's numbers for preset `p`, from what the test measured at it, against the limit for that kind of time
 * (R22e). Null when `p` was not measured.
 */
export function estimate(r: ReadonlyAutoRecord | null, p: Preset): Estimate | null {
  const m = r?.measured.find((x) => x.preset === p);
  if (!m || !Number.isFinite(m.ms) || m.ms <= 0) return null;
  return { fps: m.gpu ? null : fps(m.ms), load: Math.min(1, m.ms / fitMs(m)) };
}

/**
 * The load bar's "Expected:" for `est`: a frame rate, held to the limit (`fpsLimit`, 0 for none); for the graphics
 * chip's own time, whether it runs smoothly. `drops`: dynamic resolution has room to drop, which it does when the
 * load is at the line.
 */
export function expectedLine(est: Estimate, fpsLimit: number, drops: boolean): string {
  const keepsUp = drops && est.load >= 1 ? ' (resolution drops to keep up)' : '';
  if (est.fps === null) return est.load < 1 ? 'smooth' : keepsUp ? `smooth${keepsUp}` : 'may stutter';
  return `~${fpsLimit === 0 ? est.fps : Math.min(est.fps, fpsLimit)} fps${keepsUp}`;
}

/**
 * What a tap on a setting's button for `picked` does, given the level `saved` and the level drawn now (`now`, lower
 * than saved when this session stepped it down): nothing on the level in use, so a tap never turns a preset into
 * Custom for nothing; Undo on the saved level of a lowered setting, which puts it back as the Undo button does; else a
 * save of the new level.
 */
export function optionAction<T>(saved: T, now: T, picked: T): 'none' | 'undo' | 'set' {
  if (picked === now) return 'none';
  return picked === saved ? 'undo' : 'set';
}

/**
 * What a tap on preset button `picked` does, `chosen` being the choice now (R17c): on the preset already chosen it does
 * nothing, so it keeps this session's Undo blocks (design §6.5.6), unless this session `lowered` something, which it
 * then restores; any other preset is chosen.
 */
export function presetAction(picked: Choice, chosen: Choice, lowered: boolean): 'none' | 'choose' {
  return picked === chosen && !lowered ? 'none' : 'choose';
}

export const TEST_AGAIN = 'Test again';
/** Test again while its test runs, the button disabled. */
export const TESTING_BUTTON = 'Testing…';

/** The Graphics tab, built once; `render` shows the settings and `info` as they are now. */
export interface GraphicsTab {
  readonly root: HTMLElement;
  render(): void;
}

const COST_CLASS: Record<Cost, string> = { light: 'light', medium: 'medium', heavy: 'heavy', memory: 'memory', 'saves power': 'power' };

/**
 * The Graphics tab for `g`. It subscribes to the controller once and redraws on every change; the caller also calls
 * `render` when it shows the tab, so `info` (the screen may have changed) is read afresh. `onTest` runs the test and
 * settles when it has: until then Test again reads TESTING_BUTTON, disabled (R18d). Null hides it.
 */
export function buildGraphicsTab(doc: Document, g: GraphicsController, info: () => ChipInfo, onTest: (() => Promise<void>) | null): GraphicsTab {
  const root = el(doc, 'div', 'gfx');
  /** Each part's redraw, run in order by render. */
  const draws: (() => void)[] = [];

  // This computer.
  const chip = el(doc, 'b', '');
  const name = el(doc, 'p', 'gfx-device-name', 'This computer: ');
  name.append(chip);
  const tested = el(doc, 'p', 'gfx-device-line');
  const text = el(doc, 'div', 'gfx-device-text');
  text.append(name, tested);
  const device = el(doc, 'div', 'gfx-device');
  device.append(text);
  if (onTest) {
    const test = button(doc, TEST_AGAIN, () => {
      if (test.disabled) return;
      test.disabled = true;
      test.textContent = TESTING_BUTTON;
      const done = (): void => {
        test.disabled = false;
        test.textContent = TEST_AGAIN;
      };
      onTest().then(done, done);
    }, 'menu-button');
    device.append(test);
  }
  draws.push(() => {
    const i = info();
    chip.textContent = i.name;
    tested.textContent = i.line;
  });

  // The presets, and the line saying what the one in use is.
  const presets = el(doc, 'div', 'gfx-presets');
  presets.setAttribute('role', 'group');
  presets.setAttribute('aria-label', 'Preset');
  const presetButtons = CHOICES.map((c) => {
    const b = button(doc, '', () => {
      if (presetAction(c, g.settings.choice, g.loweredThisSession()) === 'choose') g.choose(c);
    });
    presets.append(b);
    return { c, b };
  });
  const line = el(doc, 'p', 'gfx-preset-line');
  draws.push(() => {
    const s = g.settings;
    const auto = g.autoPreset();
    const lowered = g.loweredThisSession(); // a step, a lost context or a software chip (R22j, R22k)
    for (const { c, b } of presetButtons) {
      b.textContent = presetButtonLabel(c, auto, lowered && c === s.choice);
      b.setAttribute('aria-pressed', String(c === s.choice));
    }
    line.textContent = presetLine(s.choice, auto, (s.auto?.measured.length ?? 0) > 0);
  });

  root.append(device, presets, line, loweredLine(doc, g, draws, presets), loadBar(doc, g, draws));
  const rows = el(doc, 'div', 'gfx-rows');
  for (const spec of visibleRows(AVAILABLE)) rows.append(settingRow(doc, g, spec, draws));
  if (doc.defaultView?.navigator?.gpu) {
    const row = el(doc, 'div', 'gfx-row');
    const tick = el(doc, 'input', '');
    tick.type = 'checkbox';
    tick.checked = g.computeSky;
    tick.addEventListener('change', () => { g.computeSky = tick.checked; });
    const label = el(doc, 'label', 'gfx-name');
    label.append(tick, ' Detailed skylight (WebGPU)');
    row.append(label, el(doc, 'p', 'gfx-hint', 'Experimental. Refines light between maze walls for this session. Falls back automatically if unavailable.'));
    rows.append(row);
  }
  root.append(rows);

  const render = (): void => {
    for (const draw of draws) draw();
  };
  g.subscribe(render);
  render();
  return { root, render };
}

/** Which Undo takes the focus after the pressed one (index `at`) is gone and `left` are left: the next, else the last, else none. */
export function focusAfterUndo(at: number, left: number): number | null {
  if (left === 0) return null;
  return Math.min(at, left - 1);
}

/**
 * "Lowered this session to keep the game smooth:" and each setting stepped down, with an Undo; hidden when none is.
 * The render replaces the buttons, so an Undo that had the focus hands it on (focusAfterUndo), to the lit preset when
 * none is left: a keyboard player is not dropped onto the page.
 */
function loweredLine(doc: Document, g: GraphicsController, draws: (() => void)[], presets: HTMLElement): HTMLElement {
  const box = el(doc, 'div', 'gfx-lowered');
  draws.push(() => {
    const keys = g.lowered();
    const at = [...box.querySelectorAll('.gfx-undo')].indexOf(doc.activeElement as Element); // -1: no Undo had it
    box.hidden = keys.length === 0;
    if (box.hidden) {
      box.replaceChildren();
    } else {
      box.replaceChildren(
        el(doc, 'span', '', 'Lowered this session to keep the game smooth:'),
        ...keys.map((k) => {
          const item = el(doc, 'span', 'gfx-lowered-item', SETTING_LABEL[k]);
          const undo = button(doc, 'Undo', () => g.undo(k), 'gfx-undo');
          undo.setAttribute('aria-label', `Undo ${SETTING_LABEL[k]}`);
          item.append(undo);
          return item;
        }),
      );
    }
    if (at < 0) return;
    const next = focusAfterUndo(at, keys.length);
    const target = next === null ? presets.querySelector('[aria-pressed="true"]') : box.querySelectorAll('.gfx-undo')[next];
    (target as HTMLElement | null)?.focus();
  });
  return box;
}

/** How hard the preset in use works this computer, from the test, marked as an estimate; hidden with nothing measured. */
function loadBar(doc: Document, g: GraphicsController, draws: (() => void)[]): HTMLElement {
  const box = el(doc, 'div', 'gfx-load');
  const title = el(doc, 'span', '', "How hard this setting pushes this computer's graphics card ");
  title.append(el(doc, 'span', 'gfx-estimate', 'estimate'));
  const expected = el(doc, 'b', '');
  const right = el(doc, 'span', '', 'Expected: ');
  right.append(expected);
  const top = el(doc, 'div', 'gfx-load-row');
  top.append(title, right);
  const fill = el(doc, 'div', 'gfx-load-fill');
  const bar = el(doc, 'div', 'gfx-load-bar');
  bar.append(fill);
  const ends = el(doc, 'div', 'gfx-load-row');
  ends.append(el(doc, 'span', '', 'Light'), el(doc, 'span', '', 'The line is where it starts to stutter'));
  box.append(top, bar, ends);
  draws.push(() => {
    const s = g.settings;
    const est = estimate(s.auto, g.presetInForce());
    box.hidden = est === null;
    if (est === null) return;
    const v = g.effective();
    expected.textContent = expectedLine(est, v.fpsLimit, scaleFloor(v) < v.resScale); // dynamic resolution on, with room under the slider
    fill.style.width = `${est.load * 100}%`;
    fill.dataset.level = est.load >= 1 ? 'over' : est.load >= 0.95 ? 'tight' : 'ok';
  });
  return box;
}

/** One setting: its name and cost tag, its buttons (or Render resolution's switch and slider), and its hint. */
function settingRow(doc: Document, g: GraphicsController, spec: RowSpec, draws: (() => void)[]): HTMLElement {
  const row = el(doc, 'div', 'gfx-row');
  const name = el(doc, 'span', 'gfx-name', spec.label);
  if (spec.cost) name.append(el(doc, 'span', `gfx-cost gfx-cost-${COST_CLASS[spec.cost]}`, spec.cost));
  const control = spec.options === 'scale' ? resolution(doc, g, draws) : segmented(doc, g, spec.key, spec.label, spec.options, draws);
  row.append(name, control, el(doc, 'p', 'gfx-hint', spec.hint));
  if (NEEDS_FLOAT.has(spec.key)) {
    const note = el(doc, 'p', 'gfx-note', CANT_DRAW);
    row.append(note);
    draws.push(() => {
      const off = !g.floatTargets;
      row.setAttribute('data-off', String(off));
      note.hidden = !off;
    });
  }
  return row;
}

/** A row of buttons, the level drawn now lit. */
function segmented(
  doc: Document, g: GraphicsController, k: SettingKey, label: string, options: readonly [GraphicsValues[SettingKey], string][], draws: (() => void)[],
): HTMLElement {
  const group = el(doc, 'div', 'gfx-seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = options.map(([v, text]) => {
    const b = button(doc, text, () => {
      if (NEEDS_FLOAT.has(k) && !g.floatTargets) return; // greyed out: nothing to change
      const act = optionAction(g.settings.values[k], g.effective()[k], v);
      if (act === 'set') g.set(k, v);
      else if (act === 'undo') g.undo(k);
    }, '');
    group.append(b);
    return { v, b };
  });
  draws.push(() => {
    const now = g.effective()[k];
    const off = NEEDS_FLOAT.has(k) && !g.floatTargets;
    for (const { v, b } of buttons) {
      b.setAttribute('aria-pressed', String(v === now));
      b.disabled = off;
    }
  });
  return group;
}

/**
 * Render resolution: Dynamic on or off, and the scale from 50 to 100 % in 5 % steps. The slider's label follows the
 * drag, and the scale is saved when it is let go, so the drawing buffer is not resized (nor storage written) on every
 * step of a drag.
 */
function resolution(doc: Document, g: GraphicsController, draws: (() => void)[]): HTMLElement {
  const box = el(doc, 'div', 'gfx-res');
  const dynamic = Object.assign(el(doc, 'input', ''), { type: 'checkbox' });
  dynamic.addEventListener('change', () => {
    if (dynamic.checked !== g.settings.values.dynamicRes) g.set('dynamicRes', dynamic.checked);
  });
  const dynamicLabel = el(doc, 'label', '');
  dynamicLabel.append(dynamic, 'Dynamic');
  const slider = Object.assign(el(doc, 'input', ''), { type: 'range', min: '50', max: '100', step: '5' });
  slider.setAttribute('aria-label', 'Render resolution');
  const pct = el(doc, 'span', 'gfx-pct');
  slider.addEventListener('input', () => {
    pct.textContent = `${slider.value}%`;
  });
  const drag = sliderDrag(slider, () => {
    const scale = Number(slider.value) / 100;
    if (scale !== g.settings.values.resScale) g.set('resScale', scale);
  });
  box.append(dynamicLabel, slider, pct);
  draws.push(() => {
    const v = g.settings.values;
    dynamic.checked = v.dynamicRes;
    if (drag.dragging) return;
    slider.value = String(Math.round(v.resScale * 100));
    pct.textContent = `${slider.value}%`;
  });
  return box;
}
