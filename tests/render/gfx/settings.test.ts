import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { KV } from '../../../src/core/save';
import {
  AVAILABLE,
  GRAPHICS_KEY,
  capValues,
  choose,
  isPhone,
  legacyTier,
  levelsOf,
  lighter,
  loadGraphics,
  lowerOne,
  presetBelow,
  presetOf,
  presetValues,
  saveGraphics,
  setValue,
  type Device,
  type GraphicsSettings,
  type GraphicsValues,
  type Preset,
  type SettingKey,
} from '../../../src/render/gfx/settings';

const desk: Device = { touch: false, shortSide: 1080 };
const phone: Device = { touch: true, shortSide: 390 };
const tablet: Device = { touch: true, shortSide: 820 };

const mem = (init: Record<string, string> = {}): KV & { data: Record<string, string> } => {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
};

test('presets match the design table', () => {
  expect(presetValues('low', desk)).toMatchObject({ pixelBudget: 1.0, dynamicRes: true, fpsLimit: 60, shadows: 'low', ao: false, grass: 'short', detail: 'near', glow: false, textures: 'low', smoothing: false, fx: 'low', faces: 8, autoSmooth: true });
  expect(presetValues('medium', desk)).toMatchObject({ pixelBudget: 2.2, shadows: 'medium', ao: false, grass: 'normal', detail: 'medium', glow: true, textures: 'high', smoothing: false, fx: 'high', faces: 15 });
  expect(presetValues('high', desk)).toMatchObject({ pixelBudget: 4.0, shadows: 'high', ao: true, detail: 'far', smoothing: true, fx: 'high', faces: 25 });
  expect(presetValues('ultra', desk)).toMatchObject({ pixelBudget: 8.0, dynamicRes: false, fpsLimit: 0, shadows: 'ultra', grass: 'dense', autoSmooth: false, fx: 'high', faces: 40 });
});

test('Low on a phone: no shadows and a 30 fps limit', () => {
  expect(presetValues('low', phone)).toMatchObject({ shadows: 'off', fpsLimit: 30 });
  // Only Low on a phone is trimmed.
  expect(presetValues('low', tablet)).toMatchObject({ shadows: 'low', fpsLimit: 60 });
  expect(presetValues('medium', phone)).toMatchObject({ shadows: 'medium', fpsLimit: 60 });
});

test('isPhone: a touch screen with a short side under the tablet cut-off', () => {
  expect(isPhone(phone)).toBe(true);
  expect(isPhone(tablet)).toBe(false);
  expect(isPhone({ touch: false, shortSide: 390 })).toBe(false);
});

test('presetValues returns a fresh object each call', () => {
  const a = presetValues('high', desk);
  const b = presetValues('high', desk);
  expect(a).toEqual(b);
  expect(a).not.toBe(b);
  expect(a.resScale).toBe(1);
  expect(a.showFps).toBe(false);
});

test('first start reads the old Graphics row once: high → High, low → Low, auto → Auto', () => {
  expect(loadGraphics(mem(), desk, 'high', 'medium').choice).toBe('high');
  expect(loadGraphics(mem(), desk, 'low', 'medium').choice).toBe('low');
  const a = loadGraphics(mem(), desk, 'auto', 'medium');
  expect(a.choice).toBe('auto');
  expect(a.values).toEqual(presetValues('medium', desk));
  expect(a.firstRunDone).toBe(false);
  expect(a.auto).toBeNull();
  expect(a.smoothStreak).toBe(0);
  expect(a.steppedLastSession).toBe(false);
});

test('once stored, the old Graphics row is no longer read', () => {
  const kv = mem();
  const first = choose(loadGraphics(kv, desk, 'low', 'medium'), 'ultra', desk, 'medium');
  expect(saveGraphics(kv, first)).toBe(true);
  expect(loadGraphics(kv, desk, 'high', 'medium').choice).toBe('ultra');
});

test('save and load round-trip; Auto follows the current auto preset on load', () => {
  const kv = mem();
  const s = loadGraphics(kv, desk, 'auto', 'medium');
  const withRecord: GraphicsSettings = {
    ...s,
    firstRunDone: true,
    smoothStreak: 3,
    steppedLastSession: true,
    auto: { renderer: 'ANGLE (Apple M2)', preset: 'medium', measured: [{ preset: 'high', ms: 21.5 }, { preset: 'medium', ms: 9 }] },
  };
  expect(saveGraphics(kv, withRecord)).toBe(true);
  expect(Object.keys(kv.data)).toEqual([GRAPHICS_KEY]);

  const same = loadGraphics(kv, desk, 'auto', 'medium');
  expect(same).toEqual(withRecord);

  const higher = loadGraphics(kv, desk, 'auto', 'high');
  expect(higher.choice).toBe('auto');
  expect(higher.values).toEqual(presetValues('high', desk));
  expect(higher.auto).toEqual(withRecord.auto);

  // A custom set comes back as saved.
  const custom = setValue(choose(s, 'high', desk, 'medium'), 'resScale', 0.75);
  expect(custom.choice).toBe('custom');
  saveGraphics(kv, custom);
  expect(loadGraphics(kv, desk, 'auto', 'low')).toEqual(custom);
});

test("R22d, R22e: the record's confirm and each measurement's graphics-chip flag round-trip; old records load unchanged", () => {
  const kv = mem();
  const s = loadGraphics(kv, desk, 'auto', 'medium');
  const rec = { renderer: 'R', preset: 'low' as const, measured: [{ preset: 'high' as const, ms: 13, gpu: true }, { preset: 'medium' as const, ms: 30 }], confirm: true as const };
  expect(saveGraphics(kv, { ...s, auto: rec })).toBe(true);
  expect(loadGraphics(kv, desk, 'auto', 'medium').auto).toEqual(rec);
  // A record from before the flags: as it was, its times read as frame times.
  const old = JSON.stringify({ choice: 'auto', auto: { renderer: 'R', preset: 'medium', measured: [{ preset: 'high', ms: 21 }] } });
  const back = loadGraphics(mem({ [GRAPHICS_KEY]: old }), desk, 'auto', 'medium').auto;
  expect(back).toEqual({ renderer: 'R', preset: 'medium', measured: [{ preset: 'high', ms: 21 }] });
  expect(back).not.toHaveProperty('confirm');
  expect(back?.measured[0]).not.toHaveProperty('gpu');
  // Flags of the wrong shape read as absent; the record is kept.
  const odd = JSON.stringify({ choice: 'auto', auto: { renderer: 'R', preset: 'medium', measured: [{ preset: 'high', ms: 21, gpu: 'yes' }], confirm: 1 } });
  expect(loadGraphics(mem({ [GRAPHICS_KEY]: odd }), desk, 'auto', 'medium').auto).toEqual({ renderer: 'R', preset: 'medium', measured: [{ preset: 'high', ms: 21 }] });
});

test("R22s: a measurement's cut mark and a stop's mark round-trip, so the next load knows an answer came from a test stopped part-way", () => {
  const kv = mem();
  const s = loadGraphics(kv, desk, 'auto', 'medium');
  const rec = {
    renderer: 'R', preset: 'medium' as const, measured: [{ preset: 'high' as const, ms: 30 }, { preset: 'medium' as const, ms: 11, gpu: true, cut: true as const }], confirm: true as const, stopped: true as const, look: 4,
  };
  expect(saveGraphics(kv, { ...s, auto: rec })).toBe(true);
  expect(loadGraphics(kv, desk, 'auto', 'medium').auto).toEqual(rec);
  // Marks of the wrong shape read as absent; the record is kept.
  const odd = JSON.stringify({ choice: 'auto', auto: { renderer: 'R', preset: 'medium', measured: [{ preset: 'medium', ms: 11, cut: 'yes' }], confirm: true, stopped: 1 } });
  expect(loadGraphics(mem({ [GRAPHICS_KEY]: odd }), desk, 'auto', 'medium').auto).toEqual({ renderer: 'R', preset: 'medium', measured: [{ preset: 'medium', ms: 11 }], confirm: true });
});

test('Review Focus 1: corrupt, partial or foreign JSON never throws', () => {
  for (const raw of ['{', 'null', '[]', '"x"', '{"choice":"turbo"}', '{"choice":"custom","values":{"shadows":"giant","resScale":7}}'])
    expect(() => loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'auto', 'medium')).not.toThrow();
  const s = loadGraphics(mem({ [GRAPHICS_KEY]: '{"choice":"custom","values":{"shadows":"giant","resScale":7}}' }), desk, 'auto', 'medium');
  expect(s.values.shadows).toBe('medium'); // bad field → the medium preset's
  expect(s.values.resScale).toBe(1); // out of 0.5..1 → the preset's
  expect(loadGraphics(null, desk, 'auto', 'low').values).toEqual(presetValues('low', desk));
  expect(saveGraphics(null, s)).toBe(false);
  // Anything that is not a stored object with a known choice is a first start: the old row's choice, nothing done yet.
  for (const raw of ['null', '[]', '"x"', '{"choice":"turbo"}']) {
    const f = loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'low', 'medium');
    expect(f.choice).toBe('low');
    expect(f.firstRunDone).toBe(false);
  }
});

test('Custom: bad fields fall back one by one, to the Medium preset\'s', () => {
  const raw = JSON.stringify({
    choice: 'custom',
    values: { shadows: 'ultra', resScale: 0.72, fpsLimit: 45, dynamicRes: 'yes', smoothing: true, faces: 2.5, grass: 'dense', pixelBudget: 'lots' },
    auto: { renderer: 7, preset: 'high', measured: [] },
    smoothStreak: -2,
    firstRunDone: 'sure',
  });
  const s = loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'auto', 'low');
  const medium = presetValues('medium', desk);
  expect(s.choice).toBe('custom');
  expect(s.values.shadows).toBe('ultra'); // valid, kept
  expect(s.values.smoothing).toBe(true); // valid, kept
  expect(s.values.grass).toBe('dense'); // valid, kept
  expect(s.values.resScale).toBe(medium.resScale); // not a 0.05 step
  expect(s.values.fpsLimit).toBe(medium.fpsLimit);
  expect(s.values.dynamicRes).toBe(medium.dynamicRes);
  expect(s.values.faces).toBe(medium.faces);
  expect(s.values.pixelBudget).toBe(medium.pixelBudget);
  expect(s.auto).toBeNull();
  expect(s.smoothStreak).toBe(0);
  expect(s.firstRunDone).toBe(false);
});

test('a stored named preset follows the table, not its stored values, and keeps showFps', () => {
  const raw = JSON.stringify({ choice: 'high', values: { shadows: 'ultra', resScale: 0.75, faces: 3, showFps: true }, firstRunDone: true });
  const s = loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'auto', 'low');
  expect(s.choice).toBe('high');
  expect(s.values).toEqual({ ...presetValues('high', desk), showFps: true });
  expect(s.firstRunDone).toBe(true);
  for (const c of ['low', 'medium', 'ultra'] as const) {
    const r = JSON.stringify({ choice: c, values: { shadows: 'off', fx: 'low' } });
    expect(loadGraphics(mem({ [GRAPHICS_KEY]: r }), phone, 'auto', 'high').values).toEqual(presetValues(c, phone));
  }
});

test('resScale accepts 0.5 to 1 in 0.05 steps only', () => {
  const load = (r: unknown) => loadGraphics(mem({ [GRAPHICS_KEY]: JSON.stringify({ choice: 'custom', values: { resScale: r } }) }), desk, 'auto', 'medium').values.resScale;
  expect(load(0.5)).toBe(0.5);
  expect(load(0.85)).toBe(0.85);
  expect(load(1)).toBe(1);
  expect(load(0.45)).toBe(1);
  expect(load(0.87)).toBe(1);
  expect(load('0.8')).toBe(1);
});

test('storage that throws on write is refused, not raised', () => {
  const kv: KV = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  expect(saveGraphics(kv, loadGraphics(kv, desk, 'auto', 'medium'))).toBe(false);
  const blocked: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => {}, removeItem: () => {} };
  expect(loadGraphics(blocked, desk, 'low', 'medium').choice).toBe('low');
});

test('choose stores the preset\'s values; custom keeps the current ones', () => {
  const s0 = loadGraphics(mem(), desk, 'auto', 'medium');
  const ultra = choose(s0, 'ultra', desk, 'medium');
  expect(ultra.choice).toBe('ultra');
  expect(ultra.values).toEqual(presetValues('ultra', desk));
  const auto = choose(ultra, 'auto', desk, 'low');
  expect(auto.choice).toBe('auto');
  expect(auto.values).toEqual(presetValues('low', desk));
  const custom = choose(ultra, 'custom', desk, 'low');
  expect(custom.choice).toBe('custom');
  expect(custom.values).toEqual(ultra.values);
  // The rest of the record is carried over, and the input is not changed.
  const marked = { ...s0, firstRunDone: true, smoothStreak: 2 };
  expect(choose(marked, 'low', desk, 'medium')).toMatchObject({ firstRunDone: true, smoothStreak: 2 });
  expect(s0.choice).toBe('auto');
});

test('changing one setting makes the choice Custom and keeps the rest', () => {
  const s = setValue(choose(loadGraphics(mem(), desk, 'auto', 'high'), 'high', desk, 'high'), 'shadows', 'low');
  expect(s.choice).toBe('custom');
  expect(s.values).toEqual({ ...presetValues('high', desk), shadows: 'low' });
});

test('presetBelow: Ultra→High→Medium→Low→Low', () => {
  expect(presetBelow('ultra')).toBe('high');
  expect(presetBelow('high')).toBe('medium');
  expect(presetBelow('medium')).toBe('low');
  expect(presetBelow('low')).toBe('low');
});

test('lowerOne: a named preset goes to the one below: Ultra→High→Medium→Low→Low', () => {
  const base = loadGraphics(mem(), desk, 'auto', 'medium');
  let s = choose(base, 'ultra', desk, 'medium');
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    s = lowerOne(s, desk, 'medium', 'R');
    seen.push(s.choice);
  }
  expect(seen).toEqual(['high', 'medium', 'low', 'low']);
  expect(s.values).toEqual(presetValues('low', desk));
});

test('R22j: lowerOne on Auto lowers the Auto record and keeps the choice Auto', () => {
  const base = loadGraphics(mem(), desk, 'auto', 'high');
  // No record yet (nothing measured): one below the device's guess, unmeasured, for this chip.
  const fresh = lowerOne(base, desk, 'high', 'R');
  expect(fresh.choice).toBe('auto');
  expect(fresh.auto).toEqual({ renderer: 'R', preset: 'medium', measured: [] });
  expect(fresh.values).toEqual(presetValues('medium', desk));
  // A measured record keeps what it measured, at one preset lower, and asks no more to be confirmed.
  const measured = { ...base, auto: { renderer: 'R', preset: 'high' as const, measured: [{ preset: 'high' as const, ms: 9, gpu: true }], confirm: true as const } };
  const lower = lowerOne(measured, desk, 'high', 'R');
  expect(lower.choice).toBe('auto');
  expect(lower.auto).toEqual({ renderer: 'R', preset: 'medium', measured: [{ preset: 'high', ms: 9, gpu: true }] });
  // Another chip's record is not this one's: a record for this chip takes its place.
  expect(lowerOne({ ...measured, auto: { ...measured.auto, renderer: 'old' } }, desk, 'high', 'R').auto).toEqual({ renderer: 'R', preset: 'medium', measured: [] });
  expect(lowerOne(lower, desk, 'medium', 'R').auto?.preset).toBe('low');
  expect(lowerOne(lowerOne(lower, desk, 'medium', 'R'), desk, 'low', 'R').auto?.preset).toBe('low');
});

test('R22i: lowerOne on Custom never raises a setting, and stays Custom', () => {
  const base = loadGraphics(mem(), desk, 'auto', 'medium');
  // A weak computer's own mix (the review's I3): shadows off, 50 %, a 30 limit. It stands on Low, the floor.
  let weak = choose(base, 'medium', desk, 'medium');
  for (const [k, v] of [['shadows', 'off'], ['resScale', 0.5], ['fpsLimit', 30]] as const) weak = setValue(weak, k, v);
  const lowered = lowerOne(weak, desk, 'medium', 'R');
  expect(lowered.choice).toBe('custom');
  // Each setting at most Low's, and its own where that is lower already.
  expect(lowered.values).toEqual({ ...presetValues('low', desk), shadows: 'off', resScale: 0.5, fpsLimit: 30 });
  // Nothing can go lower now: lowering again changes nothing.
  expect(lowerOne(lowered, desk, 'medium', 'R').values).toEqual(lowered.values);
  // A heavy mix with one light setting: Ultra's shadows stand on the High tier, so it comes down to Medium's values,
  // and keeps the setting already lighter than those.
  const heavy = setValue(choose(base, 'ultra', desk, 'medium'), 'fpsLimit', 30);
  const down = lowerOne(heavy, desk, 'medium', 'R');
  expect(down.choice).toBe('custom');
  expect(down.values).toEqual({ ...presetValues('medium', desk), fpsLimit: 30 });
  // Dynamic resolution and Keep it smooth on are the lighter, so they turn on; no limit comes down to the preset's 60.
  const ultraMix = setValue(choose(base, 'ultra', desk, 'medium'), 'smoothing', false);
  expect(ultraMix.values).toMatchObject({ dynamicRes: false, autoSmooth: false, fpsLimit: 0 });
  expect(lowerOne(ultraMix, desk, 'medium', 'R').values).toMatchObject({ dynamicRes: true, autoSmooth: true, fpsLimit: 60 });
  // Show frame rate is a display preference: never touched.
  expect(lowerOne(setValue(weak, 'showFps', true), desk, 'medium', 'R').values.showFps).toBe(true);
});

test("R22i: each setting's order, lightest first, in one place", () => {
  const order: [keyof GraphicsValues, readonly unknown[]][] = [
    ['shadows', ['off', 'low', 'medium', 'high', 'ultra']],
    ['fpsLimit', [30, 60, 0]],
    ['resScale', [0.5, 0.75, 1]],
    ['dynamicRes', [true, false]],
    ['smoothing', [false, true]],
    ['grass', ['short', 'normal', 'dense']],
    ['pixelBudget', [1, 2.2, 8]],
    ['ao', [false, true]],
    ['detail', ['near', 'medium', 'far']],
    ['glow', [false, true]],
    ['textures', ['low', 'high']],
    ['fx', ['low', 'high']],
    ['faces', [8, 15, 40]],
    ['autoSmooth', [true, false]],
  ];
  for (const [k, levels] of order) {
    for (let i = 0; i < levels.length; i++)
      for (let j = 0; j < levels.length; j++) expect(lighter(k, levels[i] as never, levels[j] as never), `${k}: ${String(levels[i])} < ${String(levels[j])}`).toBe(i < j);
  }
  expect(lighter('showFps', false, true)).toBe(false);
  expect(lighter('showFps', true, false)).toBe(false);
  // capValues takes, setting by setting, the lighter of the two.
  const capped = capValues({ ...presetValues('ultra', desk), shadows: 'off', showFps: true }, presetValues('medium', desk));
  expect(capped).toEqual({ ...presetValues('medium', desk), shadows: 'off', showFps: true });
});

test('R22l: a phone never gets 4096 shadows: Ultra shadows are High there, in the presets and in a saved mix', () => {
  expect(presetValues('ultra', phone).shadows).toBe('high');
  expect(presetValues('ultra', tablet).shadows).toBe('ultra');
  expect(presetValues('ultra', desk).shadows).toBe('ultra');
  const raw = JSON.stringify({ choice: 'custom', values: { shadows: 'ultra' } });
  expect(loadGraphics(mem({ [GRAPHICS_KEY]: raw }), phone, 'auto', 'high').values.shadows).toBe('high');
  expect(loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'auto', 'high').values.shadows).toBe('ultra');
});

test('legacyTier maps shadows to the old tiers', () => {
  const v = (shadows: GraphicsValues['shadows']): GraphicsValues => ({ ...presetValues('medium', desk), shadows });
  expect(legacyTier(v('off'))).toBe('low');
  expect(legacyTier(v('low'))).toBe('low');
  expect(legacyTier(v('medium'))).toBe('medium');
  expect(legacyTier(v('high'))).toBe('high');
  expect(legacyTier(v('ultra'))).toBe('high');
});

test('Soft corner shadows and Glow & colour are shown, and since stage 2 Grass, Detail distance, Texture quality and Fog, smoke & fireflies', () =>
  expect([...AVAILABLE].sort()).toEqual([
    'ao', 'autoSmooth', 'detail', 'dynamicRes', 'fpsLimit', 'fx', 'glow', 'grass', 'resScale', 'shadows', 'showFps', 'smoothing', 'textures',
  ]));

test('Show frame rate is a display preference: it never makes the choice Custom', () => {
  const high = choose(loadGraphics(mem(), desk, 'auto', 'medium'), 'high', desk, 'medium');
  const on = setValue(high, 'showFps', true);
  expect(on.choice).toBe('high');
  expect(on.values).toEqual({ ...high.values, showFps: true });
  // Other settings still do.
  expect(setValue(high, 'shadows', 'low').choice).toBe('custom');
});

test('choose and Auto on load keep the saved showFps', () => {
  const s0 = loadGraphics(mem(), desk, 'auto', 'medium');
  const on = setValue(s0, 'showFps', true);
  expect(on.choice).toBe('auto');
  for (const c of ['low', 'medium', 'high', 'ultra', 'auto', 'custom'] as const)
    expect(choose(on, c, desk, 'high').values.showFps).toBe(true);
  expect(choose(on, 'low', desk, 'medium').values).toEqual({ ...presetValues('low', desk), showFps: true });

  const kv = mem();
  expect(saveGraphics(kv, on)).toBe(true);
  const back = loadGraphics(kv, desk, 'auto', 'high');
  expect(back.choice).toBe('auto');
  expect(back.values).toEqual({ ...presetValues('high', desk), showFps: true });
});

test('autostamp: the Auto record\'s look stamp round-trips; one missing or not a positive integer reads as a stale stamp, never a lost record', () => {
  const kv = mem();
  const s = loadGraphics(kv, desk, 'auto', 'medium');
  const rec = { renderer: 'R', preset: 'medium' as const, measured: [{ preset: 'high' as const, ms: 13 }], look: 3 };
  expect(saveGraphics(kv, { ...s, auto: rec })).toBe(true);
  expect(loadGraphics(kv, desk, 'auto', 'medium').auto).toEqual(rec);
  const bare = { renderer: 'R', preset: 'medium', measured: [{ preset: 'high', ms: 13 }] };
  for (const look of [undefined, 1.5, 0, -2, '1', null, NaN, true]) {
    const raw = JSON.stringify({ choice: 'auto', auto: { ...bare, look } });
    const back = loadGraphics(mem({ [GRAPHICS_KEY]: raw }), desk, 'auto', 'medium').auto;
    expect(back).toEqual(bare); // the rest of the record reads as before
    expect(back).not.toHaveProperty('look');
  }
});

const PRESETS: readonly Preset[] = ['low', 'medium', 'high', 'ultra'];

test('huskLights (lightkey): the Husk pool lights a run builds, a preset value: Low 3, Medium, High and Ultra 6; a phone\'s Low 3 too; never more than the pool has', () => {
  expect(PRESETS.map((p) => presetValues(p, desk).huskLights)).toEqual([3, 6, 6, 6]);
  expect(PRESETS.map((p) => presetValues(p, phone).huskLights)).toEqual([3, 6, 6, 6]);
  expect(presetValues('low', tablet).huskLights).toBe(3);
  for (const p of PRESETS) expect(presetValues(p, desk).huskLights).toBeLessThanOrEqual(CONFIG.HUSKS.lights);
});

test('huskLights is no player setting, as the pixel budget is none: not a SettingKey, not shown; it has no levels of its own and goes by value', () => {
  // @ts-expect-error: only a preset sets it
  const k: SettingKey = 'huskLights';
  expect(AVAILABLE.has(k)).toBe(false);
  expect(levelsOf('huskLights')).toBeUndefined();
  expect([lighter('huskLights', 3, 6), lighter('huskLights', 6, 3), lighter('huskLights', 6, 6)]).toEqual([true, false, false]);
});

test('huskLights in a Custom mix keeps the value of the preset it started from: a setting changed by hand, Custom chosen, saved and read back; the game\'s lowering by a preset brings it no higher than that preset\'s, as the pixel budget', () => {
  const base = loadGraphics(mem(), desk, 'auto', 'medium');
  const fromLow = setValue(choose(base, 'low', desk, 'medium'), 'grass', 'normal');
  expect([fromLow.choice, fromLow.values.huskLights]).toEqual(['custom', 3]);
  const fromHigh = setValue(choose(base, 'high', desk, 'medium'), 'shadows', 'low'); // stands on Low now (presetOf), its lights High's
  expect([fromHigh.choice, fromHigh.values.huskLights]).toEqual(['custom', 6]);
  expect(choose(fromLow, 'custom', desk, 'medium').values.huskLights).toBe(3);
  for (const mix of [fromLow, fromHigh]) {
    const kv = mem();
    expect(saveGraphics(kv, mix)).toBe(true);
    expect(loadGraphics(kv, desk, 'auto', 'medium').values.huskLights).toBe(mix.values.huskLights);
  }
  // A preset chosen again brings its own.
  expect(choose(fromLow, 'medium', desk, 'medium').values.huskLights).toBe(6);
  expect(choose(fromHigh, 'low', desk, 'medium').values.huskLights).toBe(3);
  // lowerOne (the crash guard, a build that threw, a second lost context): never heavier than the preset below.
  expect(lowerOne(fromHigh, desk, 'medium', 'R').values.huskLights).toBe(3);
  expect(lowerOne(setValue(choose(base, 'ultra', desk, 'medium'), 'fpsLimit', 30), desk, 'medium', 'R').values.huskLights).toBe(6); // to Medium's
});

test('a stored record saved before huskLights loads with its preset\'s value, never undefined: a named preset and Auto from the table, a Custom mix from the preset it stands on (presetOf); a value not allowed likewise', () => {
  const without = (v: GraphicsValues): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...v };
    delete out.huskLights;
    return out;
  };
  const load = (raw: unknown, d: Device = desk, autoPreset: Preset = 'medium'): GraphicsValues => loadGraphics(mem({ [GRAPHICS_KEY]: JSON.stringify(raw) }), d, 'auto', autoPreset).values;
  for (const p of PRESETS) expect(load({ choice: p, values: without(presetValues(p, desk)) }).huskLights, p).toBe(presetValues(p, desk).huskLights);
  expect(load({ choice: 'auto', values: {} }, desk, 'low').huskLights).toBe(3);
  expect(load({ choice: 'auto', values: {} }, desk, 'high').huskLights).toBe(6);
  // Custom: by the preset the mix stands on, its old tier by its shadows (presetOf), so a weak machine's Low mix keeps Low's 3.
  expect(load({ choice: 'custom', values: without({ ...presetValues('low', desk), grass: 'normal' }) }).huskLights).toBe(3);
  expect(load({ choice: 'custom', values: without({ ...presetValues('low', phone), grass: 'normal' }) }, phone).huskLights).toBe(3); // shadows off
  expect(load({ choice: 'custom', values: without({ ...presetValues('high', desk), grass: 'short' }) }).huskLights).toBe(6);
  expect(load({ choice: 'custom', values: {} }).huskLights).toBe(6); // nothing kept: Medium's mix, Medium's lights
  expect(load({ choice: 'custom' }).huskLights).toBe(6);
  expect(load({ choice: 'custom', values: 'x' }).huskLights).toBe(6);
  for (const bad of [0, 7, 2.5, '3', null, -1]) {
    expect(load({ choice: 'custom', values: { ...presetValues('low', desk), grass: 'normal', huskLights: bad } }).huskLights, String(bad)).toBe(3);
  }
  expect(load({ choice: 'custom', values: { ...presetValues('low', desk), grass: 'normal', huskLights: 6 } }).huskLights).toBe(6); // allowed: kept, field by field
  for (const d of [desk, phone]) for (const p of PRESETS) expect(load({ choice: p }, d).huskLights).toBeTypeOf('number');
});
