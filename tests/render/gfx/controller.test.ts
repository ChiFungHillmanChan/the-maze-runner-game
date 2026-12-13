import { describe, expect, test } from 'vitest';
import type { KV } from '../../../src/core/save';
import { GraphicsController } from '../../../src/render/gfx/controller';
import { tookPlayFrame } from '../../../src/render/gfx/inPlay';
import type { GraphicsView } from '../../../src/render/gfx/controller';
import { PRESET_LABEL, SETTING_LABEL, buildFailedNotice, crashNotice, restoredNotice, stepNotice, streakNotice } from '../../../src/render/gfx/copy';
import { AVAILABLE, GRAPHICS_KEY, levelsOf, loadGraphics, presetValues } from '../../../src/render/gfx/settings';
import type { AutoRecord, Device, GraphicsSettings, GraphicsValues, Preset, SettingKey } from '../../../src/render/gfx/settings';

const desk: Device = { touch: false, shortSide: 1080 };
const phone: Device = { touch: true, shortSide: 390 };
/** The graphics chip's name, as main.ts hands it to lowerOne and contextRestored. */
const CHIP = 'Test GPU';

class FakeKV implements KV {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
  saved(): Record<string, unknown> {
    return JSON.parse(this.data.get(GRAPHICS_KEY) as string) as Record<string, unknown>;
  }
}

class FakeView implements GraphicsView {
  /** Each applyGraphics: the values drawn, the scale, and the values chosen (before this session's steps). */
  calls: [GraphicsValues, number, GraphicsValues][] = [];
  /** What applyGraphics answers: true when shadows turned on or off. */
  answer = false;
  applyGraphics(v: GraphicsValues, scale: number, chosen: GraphicsValues): boolean {
    this.calls.push([v, scale, chosen]);
    return this.answer;
  }
}

/**
 * The settings stage 0 showed (R3-1): the default the tests below run on, so they keep testing what they tested when
 * AVAILABLE grows. A test that wants the settings shown today passes AVAILABLE itself.
 */
const STAGE0: ReadonlySet<SettingKey> = new Set<SettingKey>(['dynamicRes', 'resScale', 'fpsLimit', 'shadows', 'smoothing', 'autoSmooth', 'showFps']);

interface Rig {
  kv: FakeKV;
  c: GraphicsController;
  view: FakeView;
  notices: string[];
}

function rig(
  opts: { kv?: FakeKV; legacy?: 'auto' | 'high' | 'low'; fallback?: Preset; available?: ReadonlySet<SettingKey>; settings?: GraphicsSettings; attach?: boolean; device?: Device } = {},
): Rig {
  const kv = opts.kv ?? new FakeKV();
  const fallback = opts.fallback ?? 'high';
  const d = opts.device ?? desk;
  const settings = opts.settings ?? loadGraphics(kv, d, opts.legacy ?? 'high', fallback);
  const notices: string[] = [];
  const view = new FakeView();
  const c = new GraphicsController(kv, settings, d, () => fallback, (t) => notices.push(t), opts.available ?? STAGE0);
  if (opts.attach !== false) c.attach(view);
  return { kv, c, view, notices };
}

const SHADOW_RANK = ['off', 'low', 'medium', 'high', 'ultra'];

/**
 * A device whose frame rate is `full` fps at full scale, falls with the scale squared, and rises 12% for each level
 * the shadows have been stepped down. Like the smooth tests, so a flat cap is never mistaken for a slow device.
 */
function fpsOf(c: GraphicsController, full: number): number {
  const stepped = SHADOW_RANK.indexOf(c.settings.values.shadows) - SHADOW_RANK.indexOf(c.effective().shadows);
  return (full / (c.scale * c.scale)) * 1.12 ** stepped;
}

/** Plays frames of the modelled device (`fps`, fpsOf unless given) until `until` is true or `limit` seconds pass. Returns the seconds played. */
function play(c: GraphicsController, full: number, until: () => boolean, limit = 300, fps: (c: GraphicsController, full: number) => number = fpsOf): number {
  let t = 0;
  while (t < limit && !until()) {
    const dt = 1 / fps(c, full);
    t += dt;
    c.frame(dt);
  }
  return t;
}

/** Soft corner shadows and grass shown too, which STAGE0 does not show, so a test can step past shadows (F-A2). */
const STEPPED: ReadonlySet<SettingKey> = new Set<SettingKey>(['ao', 'shadows', 'grass', 'detail', 'dynamicRes']);

/**
 * A device like fpsOf's, but it gains 12% for each level any of STEPPED's settings stands below the saved one, not
 * shadows' only (F-A2): the tests on it pin the controller's rules for keeping and blocking steps, not KeepSmooth's.
 */
function fpsAnyStep(c: GraphicsController, full: number): number {
  let levels = 0;
  for (const k of ['ao', 'shadows', 'grass', 'detail'] as const) {
    const order = levelsOf(k) as readonly unknown[];
    levels += order.indexOf(c.settings.values[k]) - order.indexOf(c.effective()[k]);
  }
  return (full / (c.scale * c.scale)) * 1.12 ** levels;
}

/** Plays fpsAnyStep's device, slow enough that it is slow still after every step it can take. */
function playSlow(c: GraphicsController, until: () => boolean, limit = 300): number {
  return play(c, 8, until, limit, fpsAnyStep);
}

/** Plays a flat frame rate (a cap) for `seconds`. */
function playFlat(c: GraphicsController, fps: number, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * fps); i++) c.frame(1 / fps);
}

describe('sustained frame cost', () => {
  function frames(c: GraphicsController, fps: number, workMs: number, seconds: number): void {
    for (let i = 0; i < fps * seconds; i++) c.frame(1 / fps, workMs);
  }

  test('a resolution change gets time to settle before its gain is judged', () => {
    const { c } = rig();
    frames(c, 42, 4, 2);
    expect(c.scale).toBe(0.9);
    c.frame(0.25, 230); // one resize hitch, then a gain of over ten percent
    frames(c, 48, 4, 6);
    expect(c.scale).toBe(0.9);
    expect(c.lowered()).toEqual([]);
  });

  test('a low-cost browser cap holds, but a later sustained slowdown can adapt again', () => {
    const { c } = rig({ available: AVAILABLE });
    frames(c, 30, 4, 60);
    expect(c.scale).toBe(1);
    expect(c.lowered()).toEqual([]);
    frames(c, 20, 5, 6);
    expect(c.scale).toBeLessThan(1);
    frames(c, 29, 5, 2);
    expect(c.scale).toBeLessThan(1);
  });

  test('when resolution cannot help a busy main thread, try reducing scene detail and respect Undo', () => {
    const { c, kv } = rig({ available: AVAILABLE });
    frames(c, 30, 26, 10);
    expect(c.scale).toBe(1);
    expect(c.lowered()).toEqual(['detail']);
    expect(c.effective().detail).toBe('medium');
    frames(c, 55, 11, 6);
    expect(c.effective().detail).toBe('medium');
    expect(kv.saved()).toMatchObject({ values: { detail: 'far' } });
    c.undo('detail');
    frames(c, 30, 26, 10);
    expect(c.effective().detail).toBe('far');
  });

  test('a failed busy step is rolled back and a different eligible setting gets a turn', () => {
    const { c } = rig({ available: AVAILABLE });
    c.set('dynamicRes', false);
    frames(c, 30, 27, 8);
    expect(c.lowered()).toEqual([]);
    frames(c, 30, 27, 4);
    expect(c.lowered()).toEqual(['shadows']);
    frames(c, 30, 27, 60);
    expect(c.lowered()).toEqual([]);
  });

  test('work measured during a pause does not cause lowering and automatic steps still obey the switch', () => {
    const { c } = rig({ available: AVAILABLE });
    for (let i = 0; i < 500; i++) c.frame(0, 80);
    frames(c, 30, 4, 30);
    expect(c.lowered()).toEqual([]);
    c.set('autoSmooth', false);
    frames(c, 30, 27, 30);
    expect(c.lowered()).toEqual([]);
  });
});

describe('copy', () => {
  test('the strings are the design\'s', () => {
    expect(SETTING_LABEL.ao).toBe('Soft corner shadows');
    expect(SETTING_LABEL.shadows).toBe('Shadows');
    expect(SETTING_LABEL.grass).toBe('Grass');
    expect(SETTING_LABEL.detail).toBe('Detail distance');
    expect(SETTING_LABEL.glow).toBe('Glow & colour');
    expect(SETTING_LABEL.fx).toBe('Fog, smoke & fireflies');
    expect(PRESET_LABEL).toEqual({ low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' });
    expect(stepNotice('shadows')).toBe('Graphics: Shadows turned down to keep the game smooth. Undo it in Settings → Graphics.');
    expect(streakNotice('medium')).toBe('The game has often needed lowering. The Medium preset may run better.');
    expect(crashNotice('low')).toBe("The game didn't start properly last time, so graphics are now Low.");
    expect(restoredNotice('high')).toBe('Graphics restarted at High.');
    // A Custom mix has no preset to name (R22i): it came down, or could go no lower.
    expect(crashNotice('custom')).toBe("The game didn't start properly last time, so your Custom graphics are now turned down.");
    expect(crashNotice('lowest')).toBe("The game didn't start properly last time. Graphics are already at their lowest.");
    // A run whose build threw says so, not "last time" (the player was there for it).
    expect(buildFailedNotice('medium')).toBe("The run couldn't be set up, so graphics are now Medium. Try again.");
    expect(buildFailedNotice('custom')).toBe("The run couldn't be set up, so your Custom graphics are now turned down. Try again.");
    expect(buildFailedNotice('lowest')).toBe("The run couldn't be set up. Graphics are already at their lowest.");
    expect(restoredNotice('custom')).toBe('Graphics restarted, with your Custom graphics turned down.');
    expect(restoredNotice('lowest')).toBe('Graphics restarted. They are already at their lowest.');
    expect(restoredNotice(null)).toBe('Graphics restarted.');
  });

  test('every setting has a label', () => {
    for (const k of Object.keys(presetValues('high', desk))) if (k !== 'pixelBudget' && k !== 'huskLights') expect(SETTING_LABEL[k as SettingKey].length).toBeGreaterThan(0);
  });
});

describe('attach, choose, set', () => {
  test('attach applies the effective values at once', () => {
    const { c, view } = rig({ attach: false });
    const v = new FakeView();
    c.attach(v);
    expect(v.calls).toHaveLength(1);
    expect(v.calls[0][0]).toEqual(presetValues('high', desk));
    expect(v.calls[0][1]).toBe(1);
    expect(view.calls).toHaveLength(0);
    c.attach(null); // no view: nothing to apply, nothing thrown
    c.choose('low');
  });

  test('choosing a preset saves it and applies it', () => {
    const { c, kv, view } = rig();
    c.choose('medium');
    expect(c.settings.choice).toBe('medium');
    expect(kv.saved().choice).toBe('medium');
    expect(kv.saved().values).toEqual(presetValues('medium', desk));
    expect(view.calls.at(-1)?.[0]).toEqual(presetValues('medium', desk));
    expect(c.effective()).toEqual(presetValues('medium', desk));
  });

  test('choose keeps Show frame rate, and set of showFps keeps the choice', () => {
    const { c } = rig();
    c.set('showFps', true);
    expect(c.settings.choice).toBe('high');
    c.choose('low');
    expect(c.settings.values.showFps).toBe(true);
  });

  test('set saves the value and the choice becomes Custom', () => {
    const { c, kv, view } = rig();
    c.set('shadows', 'low');
    expect(c.settings.choice).toBe('custom');
    expect(kv.saved().choice).toBe('custom');
    expect((kv.saved().values as GraphicsValues).shadows).toBe('low');
    expect(view.calls.at(-1)?.[0].shadows).toBe('low');
    expect(c.effective().shadows).toBe('low');
  });

  test('subscribers hear saved changes and can unsubscribe', () => {
    const { c } = rig();
    let n = 0;
    const off = c.subscribe(() => n++);
    c.choose('low');
    c.set('showFps', true);
    c.markFirstRunDone();
    expect(n).toBe(3);
    expect(c.settings.firstRunDone).toBe(true);
    off();
    c.choose('high');
    expect(n).toBe(3);
  });

  test('a storage that refuses writes never throws', () => {
    const bad: KV = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    const c = new GraphicsController(bad, loadGraphics(bad, desk, 'high', 'high'), desk, () => 'high', () => undefined);
    c.choose('low');
    c.set('shadows', 'off');
    expect(c.effective().shadows).toBe('off');
    const none = new GraphicsController(null, loadGraphics(null, desk, 'high', 'high'), desk, () => 'high', () => undefined);
    none.choose('low');
    expect(none.settings.choice).toBe('low');
  });
});

describe('read-only views', () => {
  test('settings, effective() and applyGraphics values cannot be written (a type-level check)', () => {
    // Never called: it only has to compile. Each line below must fail to compile, or typecheck fails on the unused directive.
    const writes = (c: GraphicsController): void => {
      const s = c.settings;
      const e = c.effective();
      // @ts-expect-error the choice is read-only
      s.choice = 'low';
      // @ts-expect-error the values are read-only all the way down
      s.values.shadows = 'low';
      // @ts-expect-error through the getter as well
      c.settings.values.ao = false;
      // @ts-expect-error the effective values are read-only
      e.ao = false;
      if (s.auto) {
        // @ts-expect-error the auto record is read-only
        s.auto.preset = 'low';
        // @ts-expect-error its measurements too
        s.auto.measured.push({ preset: 'low', ms: 1 });
      }
      const v: GraphicsView = {
        applyGraphics: (x) => {
          // @ts-expect-error the values handed to the view are read-only
          x.ao = false;
          return false;
        },
      };
      v.applyGraphics(e, 1, e);
    };
    expect(writes).toBeTypeOf('function');
    const { c } = rig();
    expect(c.settings.values.ao).toBe(true); // reading is fine
  });
});

describe('lowerOne', () => {
  test('autostamp: a hand-picked choice keeps its Auto record, stale stamp and all, through a load and a save', () => {
    const { c, kv } = rig();
    c.choose('auto');
    c.setAuto({ renderer: CHIP, preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: 1 });
    c.choose('medium');
    c.chipRead(CHIP);
    expect(c.settings.auto).toEqual({ renderer: CHIP, preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: 1 });
    expect(kv.saved().auto).toEqual(c.settings.auto);
  });

  test('autostamp: lowering Auto keeps the look its record was measured under, so it neither asks for a test nor hides a stale one', () => {
    const { c } = rig();
    c.choose('auto');
    c.setAuto({ renderer: CHIP, preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: 2 });
    c.chipRead(CHIP);
    c.lowerOne(CHIP);
    expect(c.settings.auto).toMatchObject({ renderer: CHIP, preset: 'medium', look: 2 });
    c.setAuto({ renderer: CHIP, preset: 'high', measured: [{ preset: 'high', ms: 9 }] });
    c.lowerOne(CHIP);
    expect(c.settings.auto).not.toHaveProperty('look');
  });

  test('lowerOne saves the next preset down and returns it', () => {
    const { c, kv, view } = rig();
    expect(c.lowerOne(CHIP)).toBe('medium');
    expect(c.settings.choice).toBe('medium');
    expect(kv.saved().choice).toBe('medium');
    expect(view.calls.at(-1)?.[0]).toEqual(presetValues('medium', desk));
    expect(c.lowerOne(CHIP)).toBe('low');
    expect(c.lowerOne(CHIP)).toBe('low');
  });

  test('R22j: from Auto it lowers the Auto record and stays Auto, never a named preset', () => {
    const { c, kv } = rig({ legacy: 'auto', fallback: 'ultra' });
    expect(c.autoPreset()).toBe('ultra');
    expect(c.lowerOne(CHIP)).toBe('high');
    expect(c.settings.choice).toBe('auto');
    expect(c.autoPreset()).toBe('high');
    expect(c.settings.auto).toEqual({ renderer: CHIP, preset: 'high', measured: [] });
    expect(kv.saved().choice).toBe('auto');
    expect(c.effective()).toEqual(presetValues('high', desk));
  });

  test('R22i: on Custom it never raises a setting, stays Custom, and says when nothing can go lower', () => {
    const { c, kv } = rig(); // High
    c.set('shadows', 'off');
    c.set('resScale', 0.5);
    c.set('fpsLimit', 30);
    expect(c.lowerOne(CHIP)).toBe('custom');
    expect(c.settings.choice).toBe('custom');
    const low = presetValues('low', desk);
    expect(c.effective()).toEqual({ ...low, shadows: 'off', resScale: 0.5, fpsLimit: 30 });
    expect(kv.saved().values).toEqual(c.effective());
    expect(c.lowerOne(CHIP)).toBe('lowest');
    expect(c.effective()).toEqual({ ...low, shadows: 'off', resScale: 0.5, fpsLimit: 30 });
  });
});

describe('the Husk lights, a preset value (lightkey)', () => {
  test("keep-smooth never steps them: every setting shown stepped down on High, its lights High's still; nor any setting's step names them", () => {
    const { c } = rig({ available: AVAILABLE });
    playSlow(c, () => c.lowered().includes('glow'));
    expect(c.lowered()).toEqual(['ao', 'shadows', 'grass', 'detail', 'glow']);
    expect(c.effective().huskLights).toBe(6);
    expect(c.chosen().huskLights).toBe(6);
  });

  test("the session's own lowering takes the preset's, as it takes its pixel budget: a lost context drops Medium to Low's 3, a software chip's Low is 3; a Custom mix keeps its preset's", () => {
    const medium = rig({ legacy: 'auto', fallback: 'medium' });
    expect(medium.c.effective().huskLights).toBe(6);
    medium.c.contextRestored(CHIP, false);
    expect([medium.c.presetInForce(), medium.c.effective().huskLights, medium.c.effective().pixelBudget]).toEqual(['low', 3, presetValues('low', desk).pixelBudget]);
    expect(medium.c.settings.values.huskLights).toBe(6); // nothing saved
    const soft = rig();
    soft.c.capSession('low');
    expect(soft.c.effective().huskLights).toBe(3);
    const mix = rig({ legacy: 'low' });
    mix.c.set('grass', 'normal');
    expect([mix.c.settings.choice, mix.c.effective().huskLights]).toEqual(['custom', 3]);
  });
});

describe('a graphics context lost and restored (R22j)', () => {
  test('the first restore in a session draws one preset lower for the session only', () => {
    const { c, kv, notices, view } = rig(); // High
    let heard = 0;
    c.subscribe(() => heard++);
    c.contextRestored(CHIP, false);
    expect(c.effective()).toEqual(presetValues('medium', desk));
    expect(view.calls.at(-1)?.[0]).toEqual(presetValues('medium', desk));
    expect(c.loweredThisSession()).toBe(true);
    expect(c.presetInForce()).toBe('medium');
    expect(heard).toBeGreaterThan(0);
    expect(notices).toEqual([restoredNotice('medium')]);
    // Nothing is saved: the next session starts at High again.
    expect(c.settings.choice).toBe('high');
    expect(kv.saved().choice).toBe('high');
    expect(kv.saved().values).toEqual(presetValues('high', desk));
    expect(rig({ kv }).c.effective()).toEqual(presetValues('high', desk));
  });

  test('a second loss in the same session saves the lower choice, and again draws one lower', () => {
    const { c, kv, notices } = rig(); // High
    c.contextRestored(CHIP, false);
    c.contextRestored(CHIP, false);
    expect(kv.saved().choice).toBe('medium');
    expect(c.settings.choice).toBe('medium');
    expect(c.effective()).toEqual(presetValues('low', desk));
    expect(notices).toEqual([restoredNotice('medium'), restoredNotice('low')]);
    expect(rig({ kv }).c.effective()).toEqual(presetValues('medium', desk)); // the next session: the saved one
  });

  test('Auto: the second loss lowers the Auto record and keeps the choice Auto', () => {
    const { c, kv } = rig({ legacy: 'auto', fallback: 'high' });
    c.setAuto({ renderer: CHIP, preset: 'high', measured: [{ preset: 'high', ms: 12 }] });
    c.contextRestored(CHIP, false);
    expect(c.settings.auto?.preset).toBe('high'); // the first: the session only
    c.contextRestored(CHIP, false);
    expect(c.settings.choice).toBe('auto');
    expect(kv.saved().choice).toBe('auto');
    expect(c.settings.auto).toEqual({ renderer: CHIP, preset: 'medium', measured: [{ preset: 'high', ms: 12 }] });
    expect(c.effective()).toEqual(presetValues('low', desk));
  });

  test('a loss already charged to the test (R18j) lowers nothing more, and the notice names what is drawn', () => {
    const { c, kv, notices } = rig({ legacy: 'auto', fallback: 'high' });
    c.setAuto({ renderer: CHIP, preset: 'low', measured: [] }); // lostDuringTest's record, saved when the context went
    c.contextRestored(CHIP, true);
    expect(c.effective()).toEqual(presetValues('low', desk));
    expect(c.loweredThisSession()).toBe(false);
    expect(notices).toEqual([restoredNotice('low')]);
    // It does not count as this session's first loss either: the next one is only for the session.
    c.choose('high');
    c.contextRestored(CHIP, false);
    expect(kv.saved().choice).toBe('high');
    expect(c.effective()).toEqual(presetValues('medium', desk));
  });

  test('the player choosing a preset or a setting ends the session lowering; Show frame rate does not', () => {
    const a = rig();
    a.c.contextRestored(CHIP, false);
    a.c.set('showFps', true);
    expect(a.c.effective().shadows).toBe('medium');
    a.c.choose('high'); // a tap on the chosen preset while lowered puts it back (R17c)
    expect(a.c.effective()).toEqual({ ...presetValues('high', desk), showFps: true });
    expect(a.c.loweredThisSession()).toBe(false);
    const b = rig();
    b.c.contextRestored(CHIP, false);
    b.c.set('shadows', 'ultra');
    expect(b.c.effective()).toEqual({ ...presetValues('medium', desk), shadows: 'ultra' }); // from what is drawn
    expect(b.kv.saved().values).toEqual({ ...presetValues('medium', desk), shadows: 'ultra' });
  });

  test("a tap during a session drop never saves the software chip's cap", () => {
    const { c, kv } = rig(); // High
    c.capSession('low');
    c.contextRestored(CHIP, false); // one below High is Medium, drawn at the chip's Low
    c.set('grass', 'dense');
    expect((kv.saved().values as GraphicsValues).shadows).toBe('medium');
    expect(c.effective().shadows).toBe('low'); // the cap still draws Low
  });

  test('a restored context keeps the steps still below the new base, and what Undo blocked', () => {
    const { c } = rig({ available: STEPPED }); // High
    playSlow(c, () => c.lowered().includes('grass'));
    expect(c.effective()).toMatchObject({ ao: false, shadows: 'low', grass: 'short' }); // keep-smooth never steps shadows below low
    c.undo('grass');
    c.contextRestored(CHIP, false); // draws Medium
    expect(c.lowered()).toEqual(['shadows']); // ao's step is not below Medium's ao, so it goes
    expect(c.effective().shadows).toBe('low');
    playSlow(c, () => c.lowered().includes('detail'));
    expect(c.lowered()).toEqual(['shadows', 'detail']);
    expect(c.effective().grass).toBe('normal'); // still blocked
  });

  test('the second loss, which saves one lower, keeps them too', () => {
    const { c } = rig({ available: STEPPED });
    c.choose('ultra');
    c.contextRestored(CHIP, false); // the first: it draws High's values, so keep-smooth is on
    expect(c.effective()).toEqual(presetValues('high', desk));
    playSlow(c, () => c.lowered().includes('grass'));
    c.undo('grass');
    c.contextRestored(CHIP, false); // the second: saves High, draws Medium
    expect(c.settings.choice).toBe('high');
    expect(c.lowered()).toEqual(['shadows']);
    playSlow(c, () => c.lowered().includes('detail'));
    expect(c.lowered()).toEqual(['shadows', 'detail']);
    expect(c.effective().grass).toBe('normal');
  });

  test("a setting row's saved level, tapped while the session is lowered, puts the saved values back", () => {
    const { c } = rig(); // High
    c.contextRestored(CHIP, false);
    expect(c.effective().shadows).toBe('medium');
    c.undo('shadows'); // the Shadows row's High: optionAction says undo, as High is the saved level
    expect(c.effective()).toEqual(presetValues('high', desk));
    expect(c.loweredThisSession()).toBe(false);
    expect(c.settings.choice).toBe('high');
  });

  test('Custom: the session lowering never raises a setting', () => {
    const { c, notices } = rig();
    c.set('shadows', 'off');
    c.set('fpsLimit', 30);
    c.contextRestored(CHIP, false);
    expect(c.effective()).toEqual({ ...presetValues('low', desk), shadows: 'off', fpsLimit: 30 });
    expect(c.settings.values).toEqual({ ...presetValues('high', desk), shadows: 'off', fpsLimit: 30 });
    expect(notices).toEqual([restoredNotice('custom')]);
  });
});

test('R22o, R22q: framesDrawn counts every frame the run drew; framesPlayed only the frames of play', () => {
  const { c } = rig();
  expect(c.framesDrawn).toBe(0);
  expect(c.framesPlayed).toBe(0);
  for (let i = 0; i < 20; i++) c.frame(1 / 60);
  for (let i = 0; i < 12; i++) c.frame(0); // paused: the held redraws count as drawn, not as play
  expect(c.framesDrawn).toBe(32);
  expect(c.framesPlayed).toBe(20);
});

test('a frame drawDue let through counts as played, though no time was played (a conversation)', () => {
  const { c } = rig();
  for (let i = 0; i < 5; i++) c.frame(1 / 60);
  const before = c.framesPlayed;
  expect(c.drawDue(1000)).toBe(true);
  c.frame(0);
  expect(c.framesPlayed).toBe(before + 1);
  c.frame(0); // a held view: the gate was not asked
  expect(c.framesPlayed).toBe(before + 1);
});

test("heldbatch: frame() gives the Finish the word that the frame about to be drawn is one of play (markPlayFrame), by R22q's rule: time played, or drawDue let it through; a held redraw, none. The Finish's frame start takes it (tookPlayFrame), once", () => {
  const { c } = rig();
  tookPlayFrame(); // none from before
  c.frame(1 / 60);
  expect([tookPlayFrame(), tookPlayFrame()]).toEqual([true, false]); // taken once
  c.frame(0); // a held redraw: no time, the gate not asked
  expect(tookPlayFrame()).toBe(false);
  expect(c.drawDue(1000)).toBe(true);
  c.frame(0); // a conversation: no time, but the gate let it through
  expect(tookPlayFrame()).toBe(true);
});

describe('a software chip draws Low for the session (R22k)', () => {
  test('whatever the choice, and nothing is saved', () => {
    const { c, kv } = rig(); // High
    c.capSession('low');
    expect(c.effective()).toEqual(presetValues('low', desk));
    expect(c.presetInForce()).toBe('low');
    expect(c.loweredThisSession()).toBe(true);
    expect(kv.saved().choice).toBe('high');
    c.choose('ultra'); // the player's choice is saved, and is still drawn at Low here
    expect(kv.saved().choice).toBe('ultra');
    expect(c.effective()).toEqual(presetValues('low', desk));
    c.set('shadows', 'ultra');
    expect(c.effective().shadows).toBe('low');
    // On a real graphics card (no cap) the choice comes back.
    expect(rig({ kv }).c.effective()).toEqual({ ...presetValues('ultra', desk), shadows: 'ultra' });
  });
});

describe('a phone never gets 4096 shadows (R22l)', () => {
  test("the Shadows row's Ultra gives High on a phone", () => {
    const { c, kv } = rig({ device: phone });
    c.set('shadows', 'ultra');
    expect(c.effective().shadows).toBe('high');
    expect((kv.saved().values as GraphicsValues).shadows).toBe('high');
    c.choose('ultra');
    expect(c.effective().shadows).toBe('high');
    const desktop = rig();
    desktop.c.set('shadows', 'ultra');
    expect(desktop.c.effective().shadows).toBe('ultra');
  });
});

describe('Auto', () => {
  test('a saved Auto with a record at Medium gives the Medium values, though the fallback is High', () => {
    const kv = new FakeKV();
    const record: AutoRecord = { renderer: 'Test GPU', preset: 'medium', measured: [] };
    const first = loadGraphics(kv, desk, 'auto', 'high'); // choice auto, values High
    first.auto = record;
    expect(first.values).toEqual(presetValues('high', desk));
    const { c } = rig({ kv, settings: first, fallback: 'high' });
    expect(c.autoPreset()).toBe('medium');
    expect(c.settings.choice).toBe('auto');
    expect(c.effective()).toEqual(presetValues('medium', desk));
    expect(kv.saved().values).toEqual(presetValues('medium', desk));
  });

  test('a saved Auto record above its cap loads capped, and is saved capped', () => {
    const kv = new FakeKV();
    const UHD620 = 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)';
    const m = { preset: 'ultra' as const, ms: 9 };
    const first = loadGraphics(kv, desk, 'auto', 'high');
    first.auto = { renderer: UHD620, preset: 'ultra', measured: [m] };
    const { c } = rig({ kv, settings: first, fallback: 'high' });
    expect(c.autoPreset()).toBe('medium');
    expect(c.effective()).toEqual(presetValues('medium', desk));
    expect(kv.saved().auto).toEqual({ renderer: UHD620, preset: 'medium', measured: [m] });
  });

  test('with no record the fallback is the auto preset', () => {
    const { c } = rig({ legacy: 'auto', fallback: 'low' });
    expect(c.autoPreset()).toBe('low');
    expect(c.effective()).toEqual(presetValues('low', desk));
  });

  test('setAuto saves the record and Auto\'s values follow it; another choice keeps its values', () => {
    const { c, kv, view } = rig({ legacy: 'auto', fallback: 'high' });
    c.setAuto({ renderer: 'GPU', preset: 'low', measured: [{ preset: 'low', ms: 12 }] });
    expect(c.autoPreset()).toBe('low');
    expect(kv.saved().auto).toEqual({ renderer: 'GPU', preset: 'low', measured: [{ preset: 'low', ms: 12 }] });
    expect(c.effective()).toEqual(presetValues('low', desk));
    expect(view.calls.at(-1)?.[0]).toEqual(presetValues('low', desk));

    c.choose('ultra');
    const before = view.calls.length;
    c.setAuto({ renderer: 'GPU', preset: 'medium', measured: [] });
    expect(c.settings.choice).toBe('ultra');
    expect(c.effective()).toEqual(presetValues('ultra', desk));
    expect(c.autoPreset()).toBe('medium');
    expect(view.calls.length).toBe(before); // nothing the player sees changed
  });
});

describe('keeping it smooth', () => {
  test('an automatic step is applied and announced, but never saved', () => {
    const { c, kv, view, notices } = rig(); // High: shadows 'high'; in stage 0 only shadows steps
    view.answer = true;
    play(c, 16, () => c.lowered().length > 0);
    expect(c.lowered()).toEqual(['shadows']);
    expect(c.effective().shadows).toBe('medium');
    expect(view.calls.at(-1)?.[0].shadows).toBe('medium');
    expect(c.settings.values.shadows).toBe('high');
    expect((kv.saved().values as GraphicsValues).shadows).toBe('high');
    expect(kv.saved().choice).toBe('high');
    expect(notices[0]).toBe(stepNotice('shadows'));
    expect(notices).toHaveLength(1);
    expect(c.scale).toBe(0.7); // resolution went first
  });

  test('every step is announced, so shadows going down two levels says so twice', () => {
    const { c, notices } = rig();
    play(c, 5, () => false, 400); // always slow; each shadow level gains 12%
    expect(c.lowered()).toEqual(['shadows']);
    expect(c.effective().shadows).toBe('low');
    expect(notices).toEqual([stepNotice('shadows'), stepNotice('shadows')]);
  });

  test('a wider available set lets other settings step first', () => {
    const { c, notices } = rig({ available: new Set<SettingKey>(['ao', 'shadows', 'dynamicRes']) });
    play(c, 16, () => c.lowered().length > 0);
    expect(c.lowered()).toEqual(['ao']);
    expect(c.effective().ao).toBe(false);
    expect(c.settings.values.ao).toBe(true);
    expect(notices[0]).toBe(stepNotice('ao'));
  });

  test('with the settings shown now, Soft corner shadows step first, then shadows, grass and detail, and Glow & colour after them; the chosen values keep both, so the route never changes', () => {
    const { c, notices, view } = rig({ available: AVAILABLE }); // High: Smoothing keeps the passes route whatever steps
    const routes = new Set<string>();
    playSlow(c, () => {
      const [, , chosen] = view.calls.at(-1)!;
      routes.add(`${chosen.ao}/${chosen.glow}/${chosen.smoothing}`);
      return c.lowered().includes('glow');
    });
    expect(c.lowered()).toEqual(['ao', 'shadows', 'grass', 'detail', 'glow']);
    expect(notices.slice(0, 2)).toEqual([stepNotice('ao'), stepNotice('shadows')]);
    expect(notices).toContain(stepNotice('grass'));
    expect(notices).toContain(stepNotice('detail'));
    expect(notices.at(-1)).toBe(stepNotice('glow'));
    expect(c.effective()).toMatchObject({ ao: false, glow: false, shadows: 'low', grass: 'short', detail: 'near' });
    expect([...routes]).toEqual(['true/true/true']); // every apply handed the saved values as chosen
    expect(c.chosen()).toBe(view.calls.at(-1)![2]); // R3-7: what a run's scene starts on (scene.setChosenSource)
    expect(c.chosen()).toMatchObject({ ao: true, glow: true, shadows: 'high' });
  });

  test('the view is handed the chosen values beside the drawn ones', () => {
    const { c, view } = rig({ available: new Set<SettingKey>(['ao', 'shadows', 'dynamicRes']) });
    expect(view.calls.at(-1)?.[2]).toBe(view.calls.at(-1)?.[0]); // no step yet: the same values
    play(c, 16, () => c.lowered().length > 0); // a keep-smooth step on ao
    expect(c.lowered()).toEqual(['ao']);
    const [drawn, , chosen] = view.calls.at(-1)!;
    expect(drawn.ao).toBe(false);
    expect(chosen.ao).toBe(true);
    expect(chosen).toEqual(presetValues('high', desk));
  });

  test('Undo restores the setting and stops stepping it this session', () => {
    const { c, notices, view } = rig();
    let heard = 0;
    c.subscribe(() => heard++);
    play(c, 16, () => c.lowered().length > 0);
    const before = heard;
    c.undo('shadows');
    expect(c.lowered()).toEqual([]);
    expect(c.effective().shadows).toBe('high');
    expect(view.calls.at(-1)?.[0].shadows).toBe('high');
    expect(heard).toBeGreaterThan(before);
    // Still too slow for ten minutes: shadows is blocked, nothing else is shown, so nothing steps.
    play(c, 16, () => false, 600);
    expect(c.lowered()).toEqual([]);
    expect(c.effective().shadows).toBe('high');
    expect(notices).toEqual([stepNotice('shadows')]);
  });

  test('a step the game itself finds useless is dropped silently', () => {
    const { c, notices, view } = rig();
    c.set('dynamicRes', false); // nothing to probe: a 30 fps cap meets a step, then its undo
    let heard = 0;
    c.subscribe(() => heard++);
    let sawStep = false;
    for (let i = 0; i < 30 * 40; i++) {
      c.frame(1 / 30);
      if (c.lowered().length > 0) {
        sawStep = true;
        expect(heard).toBe(1);
      }
    }
    expect(sawStep).toBe(true);
    expect(c.lowered()).toEqual([]);
    expect(c.effective().shadows).toBe('high');
    expect(view.calls.at(-1)?.[0].shadows).toBe('high');
    expect(notices).toEqual([stepNotice('shadows')]); // the step was announced; its undo says nothing
    expect(heard).toBe(2); // the step and the undo
  });

  test('an Undo while the step settles stops that setting only: the next one still steps', () => {
    const { c, notices } = rig({ available: new Set<SettingKey>(['shadows', 'grass', 'dynamicRes']) });
    play(c, 16, () => c.lowered().length > 0);
    expect(c.lowered()).toEqual(['shadows']);
    c.undo('shadows'); // right after the step, in its settle window
    play(c, 16, () => c.lowered().includes('grass'), 120);
    expect(c.lowered()).toEqual(['grass']);
    expect(c.effective().grass).toBe('short');
    expect(c.effective().shadows).toBe('high');
    expect(notices).toEqual([stepNotice('shadows'), stepNotice('grass')]);
  });

  test('a set() of the stepped setting while it settles does not stop the others either', () => {
    const { c } = rig({ available: new Set<SettingKey>(['shadows', 'grass', 'dynamicRes']) });
    play(c, 16, () => c.lowered().length > 0);
    c.set('shadows', 'high');
    play(c, 16, () => c.lowered().includes('shadows') || c.lowered().includes('grass'), 120);
    expect(c.lowered().length).toBe(1); // it went on stepping
  });

  test('a KeepSmooth undo of a second step leaves the first step\'s level', () => {
    const { c, notices } = rig();
    // 12% faster for the first level of shadows given up, nothing for the second.
    const fps = (): number => (16 / (c.scale * c.scale)) * (c.effective().shadows === 'high' ? 1 : 1.12);
    let t = 0;
    let lowest = 'high';
    while (t < 300) {
      const dt = 1 / fps();
      t += dt;
      c.frame(dt);
      if (c.effective().shadows === 'low') lowest = 'low';
    }
    expect(lowest).toBe('low'); // it did take the second step
    expect(c.effective().shadows).toBe('medium'); // and its undo went back to the first step's level, not the saved one
    expect(c.lowered()).toEqual(['shadows']);
    expect(c.settings.values.shadows).toBe('high');
    expect(notices).toEqual([stepNotice('shadows'), stepNotice('shadows')]); // both announced; the undo is silent
  });

  test('steps never outrank the saved values: setAuto to a lower preset drops a step that is no longer below', () => {
    const { c, view, kv } = rig({ legacy: 'auto', fallback: 'high' });
    play(c, 16, () => c.lowered().length > 0);
    expect(c.effective().shadows).toBe('medium');
    c.setAuto({ renderer: 'GPU', preset: 'low', measured: [] });
    expect(c.settings.values.shadows).toBe('low');
    expect(c.effective()).toEqual(c.settings.values);
    expect(c.effective()).toEqual(presetValues('low', desk));
    expect(c.lowered()).toEqual([]);
    expect(view.calls.at(-1)?.[0]).toEqual(presetValues('low', desk));
    expect((kv.saved().values as GraphicsValues).shadows).toBe('low');
  });

  test('a step that is still below the new saved value stays', () => {
    const { c } = rig({ legacy: 'auto', fallback: 'high' });
    play(c, 16, () => c.lowered().length > 0);
    c.setAuto({ renderer: 'GPU', preset: 'ultra', measured: [] });
    expect(c.settings.values.shadows).toBe('ultra');
    expect(c.lowered()).toEqual(['shadows']);
    expect(c.effective().shadows).toBe('medium');
  });

  test('a frame cap never steps when dynamic resolution is on', () => {
    const { c, notices } = rig();
    playFlat(c, 30, 120);
    expect(c.lowered()).toEqual([]);
    expect(notices).toEqual([]);
  });

  test('scale moves apply but are not heard by subscribers', () => {
    const { c, view } = rig();
    let heard = 0;
    c.subscribe(() => heard++);
    const before = view.calls.length;
    play(c, 16, () => c.scale < 1);
    expect(c.scale).toBeCloseTo(0.9);
    expect(heard).toBe(0);
    expect(view.calls.length).toBe(before + 1);
    expect(view.calls.at(-1)?.[1]).toBeCloseTo(0.9);
  });

  test('choosing mid-session clears steps, blocks and the scale', () => {
    const { c } = rig();
    play(c, 16, () => c.lowered().length > 0);
    expect(c.lowered()).toEqual(['shadows']);
    c.choose('high');
    expect(c.lowered()).toEqual([]);
    expect(c.effective().shadows).toBe('high');
    expect(c.scale).toBe(1);
    // Blocks are cleared too: an Undo, then a choose, lets shadows step again.
    play(c, 16, () => c.lowered().length > 0);
    c.undo('shadows');
    c.choose('high');
    play(c, 16, () => c.lowered().length > 0);
    expect(c.lowered()).toEqual(['shadows']);
  });

  test('lowerOne drops a step that is no longer below the preset it saves', () => {
    const { c } = rig();
    play(c, 16, () => c.lowered().length > 0); // shadows to medium
    c.lowerOne(CHIP); // saves Medium, whose shadows are medium already
    expect(c.lowered()).toEqual([]);
    expect(c.effective()).toEqual(presetValues('medium', desk));
  });

  test("lowerOne mid-session (a run's build threw) keeps the steps still below the new base, and what Undo blocked", () => {
    const { c } = rig({ available: STEPPED }); // High
    playSlow(c, () => c.lowered().includes('grass'));
    expect(c.effective()).toMatchObject({ ao: false, shadows: 'low', grass: 'short' });
    c.undo('grass');
    expect(c.lowerOne(CHIP)).toBe('medium');
    expect(c.settings.choice).toBe('medium');
    expect(c.lowered()).toEqual(['shadows']); // ao's step is not below Medium's ao, so it goes
    expect(c.effective().shadows).toBe('low'); // never raised back to Medium's
    playSlow(c, () => c.lowered().includes('detail'));
    expect(c.lowered()).toEqual(['shadows', 'detail']);
    expect(c.effective().grass).toBe('normal'); // still blocked
    c.undo('shadows'); // the player's Undo still takes a kept step back
    expect(c.effective().shadows).toBe('medium');
  });

  test('set of a stepped setting drops its step; set of another setting keeps KeepSmooth', () => {
    const { c } = rig();
    play(c, 16, () => c.lowered().length > 0);
    c.set('showFps', true);
    expect(c.lowered()).toEqual(['shadows']);
    expect(c.scale).toBe(0.7);
    c.set('shadows', 'ultra');
    expect(c.lowered()).toEqual([]);
    expect(c.effective().shadows).toBe('ultra');
  });

  test('set of dynamicRes, resScale or fpsLimit starts KeepSmooth afresh, and the view draws at the new scale at once', () => {
    for (const [change, top] of [
      [(c: GraphicsController) => c.set('resScale', 0.9), 0.9],
      [(c: GraphicsController) => c.set('fpsLimit', 30), 1],
      [(c: GraphicsController) => c.set('dynamicRes', true), 1],
      [(c: GraphicsController) => c.set('dynamicRes', false), 1],
    ] as const) {
      const { c, view } = rig();
      play(c, 16, () => c.scale < 0.8);
      expect(c.scale).toBeLessThan(0.8);
      change(c);
      expect(c.scale).toBe(top); // dynamic resolution starts again from the top: the slider's scale (R17a)
      expect(view.calls.at(-1)?.[1]).toBe(top);
    }
  });

  test('the effective values are one cached object until something changes', () => {
    const { c } = rig();
    const e = c.effective();
    expect(c.effective()).toBe(e);
    playFlat(c, 60, 1);
    expect(c.effective()).toBe(e);
    c.set('showFps', true);
    expect(c.effective()).not.toBe(e);
    expect(e.showFps).toBe(false); // the old object was not changed under anyone
  });
});

describe('R22r: a new run starts keeping-it-smooth afresh', () => {
  test('a hold found in one run clears when the next run attaches; the steps stay for the session', () => {
    const { c } = rig();
    playFlat(c, 30, 120); // a cap: the scale steps down, gains nothing, steps back up and holds there
    expect(c.scale).toBe(1);
    play(c, 16, () => c.lowered().length > 0 || c.scale < 1, 60); // slow now, but held: nothing moves
    expect(c.lowered()).toEqual([]);
    expect(c.scale).toBe(1);
    const next = new FakeView();
    c.attach(next); // the next run
    expect(c.scale).toBe(1);
    expect(next.calls.at(-1)?.[1]).toBe(1);
    play(c, 16, () => c.lowered().length > 0, 60);
    expect(c.lowered()).toEqual(['shadows']);
    c.attach(new FakeView()); // and the run after keeps this session's step
    expect(c.lowered()).toEqual(['shadows']);
    expect(c.effective().shadows).toBe('medium');
  });
});

describe('the recompile flag', () => {
  test('a true from applyGraphics shows on the next frame() only, once', () => {
    const { c, view } = rig({ attach: false });
    view.answer = true;
    c.attach(view);
    expect(c.frame(1 / 60)).toBe(true);
    expect(c.frame(1 / 60)).toBe(false);
    c.choose('low');
    expect(c.frame(1 / 60)).toBe(true);
    expect(c.frame(1 / 60)).toBe(false);
    c.set('shadows', 'off');
    expect(c.frame(1 / 60)).toBe(true);
    c.undo('shadows');
    expect(c.frame(1 / 60)).toBe(true);
    c.lowerOne(CHIP);
    expect(c.frame(1 / 60)).toBe(true);
    c.setAuto({ renderer: 'x', preset: 'low', measured: [] });
    c.choose('auto');
    expect(c.frame(1 / 60)).toBe(true);
    expect(c.frame(1 / 60)).toBe(false);
  });

  test('a false from applyGraphics never raises it', () => {
    const { c } = rig();
    c.choose('low');
    c.set('shadows', 'high');
    expect(c.frame(1 / 60)).toBe(false);
  });

  test('a step inside frame() returns true on that very frame; so does a scale change', () => {
    const { c, view } = rig();
    view.answer = true;
    c.frame(1 / 60); // takes the attach's flag
    const seen: boolean[] = [];
    let t = 0;
    let stepped = false;
    while (t < 100 && !stepped) {
      const dt = 1 / fpsOf(c, 16);
      t += dt;
      const had = c.lowered().length;
      const r = c.frame(dt);
      if (r) seen.push(c.lowered().length > had);
      stepped = c.lowered().length > 0;
    }
    // Three scale changes (0.9, 0.8, 0.7) each flagged, then the step.
    expect(seen).toEqual([false, false, false, true]);
  });

  test('without a view there is nothing to recompile', () => {
    const { c } = rig({ attach: false });
    c.choose('low');
    expect(c.frame(1 / 60)).toBe(false);
  });
});

describe('the session streak', () => {
  /** One session: a controller on the shared kv; plays to a first step if `step`. */
  function session(kv: FakeKV, step: boolean): Rig {
    const r = rig({ kv });
    if (step) play(r.c, 16, () => r.c.settings.steppedLastSession); // until its step has been kept
    return r;
  }

  test('three sessions running that needed a step suggest the lower preset once', () => {
    const kv = new FakeKV();
    const s1 = session(kv, true);
    expect(s1.notices).toEqual([stepNotice('shadows')]);
    expect(kv.saved().smoothStreak).toBe(1);
    expect(kv.saved().steppedLastSession).toBe(true);

    const s2 = session(kv, true);
    expect(s2.notices).toEqual([stepNotice('shadows')]);
    expect(kv.saved().smoothStreak).toBe(2);

    const s3 = rig({ kv });
    play(s3.c, 16, () => s3.c.lowered().length > 0);
    expect(s3.notices).toEqual([stepNotice('shadows')]); // not yet: the step has to help first
    expect(s3.c.settings.steppedLastSession).toBe(false);
    expect(kv.saved().smoothStreak).toBe(2);
    play(s3.c, 16, () => s3.c.settings.steppedLastSession);
    expect(s3.notices).toEqual([stepNotice('shadows'), streakNotice('medium')]); // High's one below, once the check passed
    expect(kv.saved().smoothStreak).toBe(0);
    expect(kv.saved().steppedLastSession).toBe(true);
    // More steps in the same session do not count again or repeat it.
    play(s3.c, 16, () => false, 400); // the same device, so the second step gains too and is kept
    expect(s3.notices.filter((n) => n === streakNotice('medium'))).toHaveLength(1); // the streak notice is not repeated
    expect(kv.saved().smoothStreak).toBe(0);

    // The next session starts the count again.
    const s4 = session(kv, true);
    expect(s4.notices).toEqual([stepNotice('shadows')]);
    expect(kv.saved().smoothStreak).toBe(1);
  });

  test('a step that gained nothing (a cap) does not count toward the streak', () => {
    const kv = new FakeKV();
    // Three sessions pinned at 30 fps with nothing to probe: each takes one step and has it undone as useless.
    for (let i = 0; i < 3; i++) {
      const { c, notices } = rig({ kv });
      if (i === 0) c.set('dynamicRes', false);
      playFlat(c, 30, 40);
      expect(c.lowered()).toEqual([]);
      expect(notices).toEqual([stepNotice('shadows')]); // no streak notice
      expect(kv.saved().smoothStreak).toBe(0);
      expect(kv.saved().steppedLastSession).toBe(false);
    }
  });

  test('a cap after a real step leaves the streak as it was', () => {
    const kv = new FakeKV();
    session(kv, true); // streak 1
    expect(kv.saved().smoothStreak).toBe(1);
    const { c, notices } = rig({ kv });
    c.set('dynamicRes', false);
    playFlat(c, 30, 40);
    expect(c.lowered()).toEqual([]);
    expect(kv.saved().smoothStreak).toBe(1);
    expect(kv.saved().steppedLastSession).toBe(false);
    expect(notices).toEqual([stepNotice('shadows')]);
  });

  test('a streak of two plus a capped step sends no streak notice at all', () => {
    const kv = new FakeKV();
    session(kv, true);
    session(kv, true);
    expect(kv.saved().smoothStreak).toBe(2);
    const { c, notices } = rig({ kv });
    c.set('dynamicRes', false);
    playFlat(c, 30, 40);
    expect(notices).toEqual([stepNotice('shadows')]); // the step, and no word of a streak
    expect(kv.saved().smoothStreak).toBe(2);
    expect(kv.saved().steppedLastSession).toBe(false);
  });

  test('a step the player undid before it was judged does not count; nor does a capped one after it', () => {
    const kv = new FakeKV();
    const { c } = rig({ kv, available: new Set<SettingKey>(['shadows', 'grass', 'dynamicRes']) });
    c.set('dynamicRes', false);
    playFlat(c, 30, 5); // the step comes at 4 s; its judgement not before 8 s
    expect(c.lowered()).toEqual(['shadows']);
    c.undo('shadows');
    playFlat(c, 30, 40); // grass steps, then is undone as useless
    expect(c.lowered()).toEqual([]);
    expect(kv.saved().smoothStreak).toBe(0);
    expect(kv.saved().steppedLastSession).toBe(false);
  });

  test('subscribers are told when a step is kept and the streak is saved', () => {
    const { c, kv } = rig();
    let heard = 0;
    c.subscribe(() => heard++);
    play(c, 16, () => c.lowered().length > 0);
    const atStep = heard;
    expect(c.settings.steppedLastSession).toBe(false);
    play(c, 16, () => c.settings.steppedLastSession);
    expect(heard).toBeGreaterThan(atStep);
    expect(kv.saved().steppedLastSession).toBe(true);
  });

  test('a session with no step restarts the count', () => {
    const kv = new FakeKV();
    session(kv, true);
    expect(kv.saved().smoothStreak).toBe(1);
    const quiet = session(kv, false);
    expect(kv.saved().steppedLastSession).toBe(false); // read at load, then saved as false
    expect(quiet.notices).toEqual([]);
    session(kv, true);
    expect(kv.saved().smoothStreak).toBe(1);
    expect(kv.saved().steppedLastSession).toBe(true);
  });

  test('M17: a visit that never plays keeps the streak: it is saved as false only once a run attaches', () => {
    const kv = new FakeKV();
    session(kv, true);
    expect(kv.saved().smoothStreak).toBe(1);
    const title = rig({ kv, attach: false }); // the title only
    expect(kv.saved().steppedLastSession).toBe(true);
    title.c.choose('high'); // even with settings changed
    expect(kv.saved().steppedLastSession).toBe(true);
    session(kv, true);
    expect(kv.saved().smoothStreak).toBe(2); // the streak goes on
    const quiet = rig({ kv, attach: false });
    quiet.c.attach(new FakeView()); // played, with no step
    expect(kv.saved().steppedLastSession).toBe(false);
    quiet.c.attach(null);
    quiet.c.attach(new FakeView());
    expect(kv.saved().steppedLastSession).toBe(false);
  });

  test('at load steppedLastSession is read, then saved as false', () => {
    const kv = new FakeKV();
    session(kv, true);
    expect(kv.saved().steppedLastSession).toBe(true);
    const { c } = rig({ kv }); // attaches a run
    expect(kv.saved().steppedLastSession).toBe(false);
    expect(kv.saved().smoothStreak).toBe(1);
    expect(c.settings.steppedLastSession).toBe(false);
  });

  test('the streak notice names the preset below the one Auto stands on', () => {
    const kv = new FakeKV();
    const run = (): Rig => {
      const r = rig({ kv, legacy: 'auto', fallback: 'high' });
      r.c.setAuto({ renderer: 'GPU', preset: 'medium', measured: [] }); // Auto stands on Medium, not the fallback
      play(r.c, 16, () => r.c.settings.steppedLastSession);
      return r;
    };
    run();
    run();
    const s3 = run();
    expect(s3.c.settings.choice).toBe('auto');
    expect(s3.notices).toEqual([stepNotice('shadows'), streakNotice('low')]);
  });
});

describe('drawDue, the frame-rate limit', () => {
  const HZ60 = 1000 / 60;

  test('30 draws every other 60 Hz frame; 60 draws every frame; no limit draws every frame', () => {
    const { c } = rig();
    c.set('fpsLimit', 30);
    let drawn = 0;
    const pattern: boolean[] = [];
    for (let i = 0; i < 120; i++) {
      const d = c.drawDue(i * HZ60);
      pattern.push(d);
      if (d) drawn++;
    }
    expect(drawn).toBe(60);
    expect(pattern.slice(0, 6)).toEqual([true, false, true, false, true, false]);

    c.set('fpsLimit', 60);
    expect(Array.from({ length: 60 }, (_, i) => c.drawDue(10_000 + i * HZ60)).every(Boolean)).toBe(true);

    c.set('fpsLimit', 0);
    expect(Array.from({ length: 60 }, (_, i) => c.drawDue(20_000 + i * 3)).every(Boolean)).toBe(true);
  });

  test('R22p: a limit paces evenly: the lowest even rate at or above it (pace.test.ts has each display)', () => {
    /** The gaps between draws over `seconds` at `hz`, after the first second (the display's period is learnt). */
    const gapsAt = (limit: 30 | 60 | 0, hz: number, seconds = 5, from = 7_000): number[] => {
      const { c } = rig();
      c.set('fpsLimit', limit);
      const drawn: number[] = [];
      for (let i = 0; i < hz * seconds; i++) {
        const now = from + (i * 1000) / hz;
        if (c.drawDue(now)) drawn.push(now);
      }
      return drawn.slice(1).map((t, i) => t - drawn[i]).filter((_, i) => drawn[i] >= from + 1000);
    };
    const even = (g: number[], ms: number): boolean => g.length > 0 && g.every((x) => Math.abs(x - ms) < 1e-6);
    expect(even(gapsAt(60, 144), 2000 / 144)).toBe(true); // 72, not 60 from a 1-2-1-2 pattern
    expect(even(gapsAt(60, 120), 2000 / 120)).toBe(true);
    expect(even(gapsAt(60, 75), 1000 / 75)).toBe(true); // every frame: 60 would judder on 75
    expect(even(gapsAt(30, 60), 2000 / 60)).toBe(true);
    expect(even(gapsAt(0, 144), 1000 / 144)).toBe(true);
  });

  test('a display a hair either side of 60 Hz draws every frame under 60', () => {
    const { c } = rig();
    c.set('fpsLimit', 60);
    expect(Array.from({ length: 1200 }, (_, i) => c.drawDue(3000 + (i * 1000) / 60.06)).every(Boolean)).toBe(true);
    c.set('fpsLimit', 60);
    expect(Array.from({ length: 1200 }, (_, i) => c.drawDue(60_000 + (i * 1000) / 59.94)).every(Boolean)).toBe(true);
  });

  test('the first call always draws, and a skipped frame is not made up', () => {
    const { c } = rig();
    c.set('fpsLimit', 30);
    expect(c.drawDue(5000)).toBe(true);
    expect(c.drawDue(5000 + 33)).toBe(true); // >= 1000/30 - 2 = 31.33
    expect(c.drawDue(5000 + 33 + 20)).toBe(false);
    expect(c.drawDue(5000 + 33 + 40)).toBe(true);
    // A long pause draws once, and the next frame waits its turn: no catch-up.
    expect(c.drawDue(9000)).toBe(true);
    expect(c.drawDue(9000 + HZ60)).toBe(false);
  });

  test('changing fpsLimit through set or choose makes the next call draw', () => {
    // A phone, whose Low holds 30: under 60, every frame of a 60 Hz display is due, so only a limit that skips frames
    // shows the next call drawing.
    const { c } = rig({ device: phone });
    c.set('fpsLimit', 30);
    expect(c.drawDue(1000)).toBe(true);
    expect(c.drawDue(1001)).toBe(false);
    c.set('fpsLimit', 30);
    expect(c.drawDue(1002)).toBe(true);
    expect(c.drawDue(1003)).toBe(false);
    c.choose('low'); // Low on a phone is 30
    expect(c.drawDue(1004)).toBe(true);
    expect(c.drawDue(1005)).toBe(false);
    c.set('showFps', true); // not the limit: no reset
    expect(c.drawDue(1006)).toBe(false);
  });

  test('a 60 limit holds 60 fps when frames come faster', () => {
    const { c } = rig();
    expect(c.effective().fpsLimit).toBe(60);
    let drawn = 0;
    // 240 Hz for five seconds, counted after the first: until the display's period is learnt (30 intervals), the 60 Hz
    // default makes every frame due under 60.
    for (let i = 0; i < 240 * 5; i++) if (c.drawDue(i * (1000 / 240)) && i >= 240) drawn++;
    expect(Math.abs(drawn / 4 - 60)).toBeLessThanOrEqual(2);
  });
});

describe('chipRead: the guess follows the real chip once it is read (R18i)', () => {
  /** A controller made while the chip was unread (the '' guess, Medium on a desktop since R22s), and the guess it reads now. */
  function guessRig(): { kv: FakeKV; c: GraphicsController; view: FakeView; emits: number[]; setGuess(p: Preset): void } {
    const kv = new FakeKV();
    let guess: Preset = 'medium';
    const view = new FakeView();
    const c = new GraphicsController(kv, loadGraphics(kv, desk, 'auto', guess), desk, () => guess, () => {});
    c.attach(view);
    const emits = [0];
    c.subscribe(() => emits[0]++);
    return { kv, c, view, emits, setGuess: (p) => (guess = p) };
  }

  test('integrated chip, Auto, nothing measured: Medium from the first guess, then Low (R22s: one under each cap); no record is saved', () => {
    const r = guessRig();
    expect(r.c.autoPreset()).toBe('medium');
    expect(r.c.effective()).toEqual(presetValues('medium', desk));
    r.setGuess('low'); // fallbackPreset('integrated', desk)
    const before = r.view.calls.length;
    r.c.chipRead('Test GPU');
    expect(r.c.autoPreset()).toBe('low');
    expect(r.c.effective()).toEqual(presetValues('low', desk));
    expect(r.c.settings.auto).toBeNull(); // the test still runs
    expect(r.kv.saved().auto).toBeNull();
    expect((r.kv.saved().values as GraphicsValues).shadows).toBe(presetValues('low', desk).shadows);
    expect(r.view.calls.length).toBe(before + 1);
    expect(r.emits[0]).toBe(1);
  });

  test('nothing to do when the guess is the same, Auto has measured, or Auto is not the choice', () => {
    const same = guessRig();
    same.c.chipRead('Test GPU');
    expect(same.emits[0]).toBe(0);

    const measured = guessRig();
    const record: AutoRecord = { renderer: 'x', preset: 'high', measured: [{ preset: 'high', ms: 9 }] };
    measured.c.setAuto(record);
    const emits = measured.emits[0];
    measured.setGuess('low');
    measured.c.chipRead('x');
    expect(measured.c.autoPreset()).toBe('high');
    expect(measured.emits[0]).toBe(emits);

    const chosen = guessRig();
    chosen.c.choose('ultra');
    const emitsChosen = chosen.emits[0];
    chosen.setGuess('low');
    chosen.c.chipRead('Test GPU');
    expect(chosen.c.effective()).toEqual(presetValues('ultra', desk));
    expect(chosen.emits[0]).toBe(emitsChosen);
  });

  test('Show frame rate stays as the player set it', () => {
    const r = guessRig();
    r.c.set('showFps', true);
    r.setGuess('low');
    r.c.chipRead('Test GPU');
    expect(r.c.effective().showFps).toBe(true);
    expect(r.c.settings.choice).toBe('auto');
  });
});

describe('chipRead: a record measured on another graphics chip draws no higher than today\'s guess', () => {
  const RTX = 'NVIDIA GeForce RTX 3060';
  const UHD = 'Intel(R) UHD Graphics 620';
  const record = (preset: Preset, renderer = RTX): AutoRecord => ({ renderer, preset, measured: [{ preset, ms: 9 }] });
  /** A controller loaded with a saved Auto record and `fallback` as today's guess, the chip still unread. */
  function recordRig(rec: AutoRecord, fallback: Preset, choice: 'auto' | 'high' = 'auto'): Rig {
    const kv = new FakeKV();
    const loaded = loadGraphics(kv, desk, choice, fallback);
    return rig({ kv, fallback, settings: { ...loaded, auto: rec } });
  }

  test('a High record from a discrete card, today an integrated chip (guess Low, R22s): Low is drawn, the record stays', () => {
    const r = recordRig(record('high'), 'low');
    expect(r.c.autoPreset()).toBe('high'); // the chip is not read yet: the record stands as it is
    r.c.chipRead(UHD);
    expect(r.c.autoPreset()).toBe('low');
    expect(r.c.effective()).toEqual(presetValues('low', desk));
    expect(r.c.presetInForce()).toBe('low');
    expect(r.view.calls.at(-1)![0]).toEqual(presetValues('low', desk));
    expect(r.c.settings.auto).toEqual(record('high')); // untouched: the test still runs
    expect((r.kv.saved().auto as AutoRecord).renderer).toBe(RTX);
    expect((r.kv.saved().values as GraphicsValues).shadows).toBe(presetValues('low', desk).shadows);
  });

  test('the same chip as the record: the record\'s High stands', () => {
    const r = recordRig(record('high'), 'medium'); // the guess is lower than the record, which names this very chip
    r.c.chipRead(RTX);
    expect(r.c.autoPreset()).toBe('high');
    expect(r.c.effective()).toEqual(presetValues('high', desk));
  });

  test('a Low record from another chip stays Low, the lower of the two, on a discrete card (guess Medium, R22s)', () => {
    const r = recordRig(record('low', UHD), 'medium');
    r.c.chipRead(RTX);
    expect(r.c.autoPreset()).toBe('low');
    expect(r.c.effective()).toEqual(presetValues('low', desk));
  });

  test('once the test saves a record for today\'s chip, Auto follows it', () => {
    const r = recordRig(record('high'), 'low');
    r.c.chipRead(UHD);
    expect(r.c.autoPreset()).toBe('low');
    r.c.setAuto(record('high', UHD)); // the load test's own path: its record names today's chip
    expect(r.c.autoPreset()).toBe('high');
    expect(r.c.effective()).toEqual(presetValues('high', desk));
  });

  test('Auto not the choice: chipRead changes nothing drawn', () => {
    const r = recordRig(record('high'), 'medium', 'high');
    expect(r.c.settings.choice).toBe('high');
    const before = r.c.effective();
    const calls = r.view.calls.length;
    r.c.chipRead(UHD);
    expect(r.c.effective()).toBe(before);
    expect(r.view.calls.length).toBe(calls);
  });
});

describe("the device's half-float targets (R4-A15)", () => {
  test('the controller says so, starts as capable, and tells its subscribers once when it changes', () => {
    const { c } = rig();
    let told = 0;
    c.subscribe(() => told++);
    expect(c.floatTargets).toBe(true);
    c.setFloatTargets(false);
    expect(c.floatTargets).toBe(false);
    expect(told).toBe(1);
    c.setFloatTargets(false);
    expect(told).toBe(1);
  });

  test('it changes no saved value', () => {
    const { c, kv } = rig();
    const before = JSON.stringify(c.settings.values);
    const saved = kv.data.get(GRAPHICS_KEY);
    c.setFloatTargets(false);
    expect(JSON.stringify(c.settings.values)).toBe(before);
    expect(kv.data.get(GRAPHICS_KEY)).toBe(saved);
  });

  test('keep-smooth steps only what is drawn: without half-float targets the first step is shadows, never ao or glow', () => {
    const slowest = (float: boolean): SettingKey[] => {
      const { c } = rig({ available: new Set<SettingKey>([...STEPPED, 'glow', 'fx']) }); // High
      c.setFloatTargets(float);
      playSlow(c, () => c.lowered().includes('fx'), 600);
      return c.lowered();
    };
    expect(slowest(true)[0]).toBe('ao'); // as today
    const off = slowest(false);
    expect(off[0]).toBe('shadows');
    expect(off).not.toContain('ao');
    expect(off).not.toContain('glow');
    expect(off).toContain('fx');
  });
});

describe("jtidy item 10b: a values object the controller hands out is never written into (the scene's scale-alone skip compares references)", () => {
  /** A view that keeps every values object handed to it, with a deep copy of each as it was then. */
  class KeepingView implements GraphicsView {
    readonly handed: { v: GraphicsValues; scale: number; chosen: GraphicsValues; copies: [GraphicsValues, GraphicsValues] }[] = [];
    applyGraphics(v: GraphicsValues, scale: number, chosen: GraphicsValues): boolean {
      this.handed.push({ v, scale, chosen, copies: [structuredClone(v), structuredClone(chosen)] });
      return false;
    }
  }
  const same = (a: Readonly<GraphicsValues>, b: Readonly<GraphicsValues>): boolean =>
    (Object.keys(a) as (keyof GraphicsValues)[]).every((k) => a[k] === b[k]) && Object.keys(a).length === Object.keys(b).length;

  /**
   * Runs `action` on `c` and checks what it did to the values in force before it, effective() and chosen(): (1) both still
   * deep-equal a copy taken before it, so nothing was written in place; (2) each that now holds other values is a new
   * object. Returns whether any value changed, so each path can say it was exercised.
   */
  function checked(c: GraphicsController, label: string, action: () => void): boolean {
    const eff = c.effective(), chosen = c.chosen();
    const copies = [structuredClone(eff), structuredClone(chosen)] as const;
    action();
    expect(eff, `${label}: effective() written in place`).toEqual(copies[0]);
    expect(chosen, `${label}: chosen() written in place`).toEqual(copies[1]);
    const effChanged = !same(c.effective(), copies[0]), chosenChanged = !same(c.chosen(), copies[1]);
    if (effChanged) expect(c.effective(), `${label}: effective() changed in the same object`).not.toBe(eff);
    if (chosenChanged) expect(c.chosen(), `${label}: chosen() changed in the same object`).not.toBe(chosen);
    return effChanged || chosenChanged;
  }

  /** Flat frames at `fps` (a cap: no step gains anything) until `until`, at most `seconds`. */
  const flatUntil = (c: GraphicsController, fps: number, until: () => boolean, seconds = 120): void => {
    for (let i = 0; i < seconds * fps && !until(); i++) c.frame(1 / fps);
  };

  test('every path that changes the values hands out new objects and writes into none; a change of scale alone hands back the same', () => {
    const kv = new FakeKV();
    const c = new GraphicsController(kv, loadGraphics(kv, desk, 'high', 'high'), desk, () => 'high', () => {}, AVAILABLE);
    const view = new KeepingView();
    c.attach(view);
    const changed: Record<string, boolean> = {};
    changed['menu preset'] = checked(c, 'menu preset', () => c.choose('medium'));
    changed['one setting'] = checked(c, 'one setting', () => c.set('shadows', 'low'));
    c.choose('auto');
    changed["Auto's pick"] = checked(c, "Auto's pick", () => c.setAuto({ renderer: CHIP, preset: 'low', measured: [{ preset: 'low', ms: 9 }] }));
    checked(c, 'the chip read', () => c.chipRead('Another GPU')); // Auto may follow the chip, or keep its values
    c.choose('ultra');
    changed.lowerOne = checked(c, 'lowerOne', () => c.lowerOne(CHIP));
    // Keep-smooth at a cap: with dynamic resolution off the scale is at its floor, a step comes, gains nothing, and is undone.
    c.choose('high');
    c.set('dynamicRes', false);
    changed["keep-smooth's step down"] = checked(c, "keep-smooth's step down", () => flatUntil(c, 30, () => c.lowered().length > 0));
    changed["keep-smooth's undo"] = checked(c, "keep-smooth's undo", () => flatUntil(c, 30, () => c.lowered().length === 0));
    c.choose('high'); // afresh, so keep-smooth steps again; this time the player undoes it
    c.set('dynamicRes', false);
    flatUntil(c, 30, () => c.lowered().length > 0);
    const [key] = c.lowered();
    changed["the player's undo of a step"] = checked(c, "the player's undo of a step", () => c.undo(key));
    c.choose('high');
    changed['a context restored'] = checked(c, 'a context restored', () => c.contextRestored(CHIP, false)); // the session's preset lower
    changed['a second context restored'] = checked(c, 'a second context restored', () => c.contextRestored(CHIP, false)); // lowerOne, saved
    checked(c, 'a charged context restored', () => c.contextRestored(CHIP, true)); // lowers nothing
    c.choose('high');
    changed["a software chip's cap"] = checked(c, "a software chip's cap", () => c.capSession('low'));
    expect(changed).toEqual(Object.fromEntries(Object.keys(changed).map((k) => [k, true]))); // each path changed values
    expect(Object.keys(changed)).toHaveLength(10);

    // The phone's cap on a setting (forDevice): Ultra shadows are High there.
    const pkv = new FakeKV();
    const p = new GraphicsController(pkv, loadGraphics(pkv, phone, 'high', 'high'), phone, () => 'high', () => {}, AVAILABLE);
    const phoneView = new KeepingView();
    p.attach(phoneView);
    p.set('shadows', 'medium');
    expect(checked(p, "a phone's capped setting", () => p.set('shadows', 'ultra'))).toBe(true);
    expect(p.effective().shadows).toBe('high');

    // The one reuse allowed: keep-smooth's change of scale alone hands the view the very objects applied last.
    c.choose('high'); // dynamic resolution on: the scale comes down first
    const from = view.handed.length;
    const eff = c.effective(), chosen = c.chosen();
    let frames = 0;
    while (c.scale === 1 && frames++ < 3000) c.frame(1 / (20 / c.scale ** 2)); // slow, and faster as the scale comes down
    expect(c.scale).toBeLessThan(1);
    const scaled = view.handed.slice(from);
    expect(scaled).toHaveLength(1);
    expect(scaled[0].scale).toBe(c.scale);
    expect([scaled[0].v === eff, scaled[0].chosen === chosen, c.effective() === eff, c.chosen() === chosen]).toEqual([true, true, true, true]);

    // And nothing ever handed to a view was written into afterwards.
    for (const h of [...view.handed, ...phoneView.handed]) {
      expect(h.v).toEqual(h.copies[0]);
      expect(h.chosen).toEqual(h.copies[1]);
    }
    expect(view.handed.length).toBeGreaterThan(15);
  });
});
