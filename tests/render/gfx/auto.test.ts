import { expect, test } from 'vitest';
import {
  FRAME_FIT_MS,
  GPU_FIT_MS,
  autoCap,
  cappedRecord,
  chipName,
  classifyRenderer,
  fallbackPreset,
  frameMs,
  needsTest,
  pickPreset,
  type Measured,
} from '../../../src/render/gfx/auto';
import type { AutoRecord, Device, Preset } from '../../../src/render/gfx/settings';

const desk: Device = { touch: false, shortSide: 1080 };
const phone: Device = { touch: true, shortSide: 390 };
const tablet: Device = { touch: true, shortSide: 820 };

test.each([
  ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'Intel(R) UHD Graphics 620'],
  ['ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Intel(R) Arc(TM) A770 Graphics'],
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'NVIDIA GeForce RTX 3060'],
  ['ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) Graphics'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)', 'apple', 'Apple M5'],
  ['Apple GPU', 'apple', 'Apple GPU'],
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'software', 'SwiftShader'],
  ['Mali-G78', 'integrated', 'Mali-G78'],
  ['', 'unknown', 'Unknown graphics'],
  // R22h: an Intel or AMD Mac names its chip after "Metal Renderer:", and Intel's Arc without a model number is built in.
  ['ANGLE (Apple, ANGLE Metal Renderer: Intel(R) UHD Graphics 630, Unspecified Version)', 'integrated', 'Intel(R) UHD Graphics 630'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics 655, Unspecified Version)', 'integrated', 'Intel(R) Iris(TM) Plus Graphics 655'],
  ['ANGLE (Apple, ANGLE Metal Renderer: AMD Radeon Pro 5500M, Unspecified Version)', 'discrete', 'AMD Radeon Pro 5500M'],
  ['ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'Intel(R) Arc(TM) Graphics'],
  ['ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'Intel(R) Arc(TM) 140V GPU (16GB)'],
  ['ANGLE (Intel, Intel(R) Arc(TM) A380 Graphics (0x000056A5) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Intel(R) Arc(TM) A380 Graphics'],
  ['ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics (0x0000E20B) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Intel(R) Arc(TM) B580 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) RX Vega 10 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) RX Vega 10 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) RX Vega 11 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) RX Vega 11 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) Vega 8 Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) Graphics'],
  ['ANGLE (AMD, AMD Radeon 780M Graphics (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon 780M Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) 890M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) 890M Graphics'],
  ['ANGLE (AMD, AMD Radeon(TM) 610M Direct3D11 vs_5_0 ps_5_0, D3D11)', 'integrated', 'AMD Radeon(TM) 610M'],
  ['ANGLE (AMD, AMD Custom GPU 0405 (radeonsi, vangogh, LLVM 15.0.7, DRM 3.54, 6.1.52-valve16-1-neptune-61), OpenGL 4.6)', 'integrated', 'AMD Custom GPU 0405'],
  ['ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 15.0.7, DRM 3.49, 6.1.0), OpenGL 4.6)', 'integrated', 'AMD Radeon Graphics'],
  // discrete controls
  ['ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'AMD Radeon RX 6600'],
  ['ANGLE (AMD, AMD Radeon RX 6600 (radeonsi, navi23, LLVM 15.0.7, DRM 3.49, 6.1.0), OpenGL 4.6)', 'discrete', 'AMD Radeon RX 6600'],
  ['ANGLE (AMD, Radeon RX Vega Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Radeon RX Vega'],
  ['ANGLE (AMD, Radeon (TM) RX 480 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'discrete', 'Radeon (TM) RX 480 Graphics'],
  ['ANGLE (Apple, ANGLE Metal Renderer: AMD Radeon Pro Vega 20, Unspecified Version)', 'discrete', 'AMD Radeon Pro Vega 20'],
])('%s', (s, cls, name) => {
  expect(classifyRenderer(s)).toBe(cls);
  expect(chipName(s)).toBe(name);
});

test('other chips fall in the class their family says', () => {
  expect(classifyRenderer('ANGLE (AMD, AMD Radeon RX 6800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('discrete');
  expect(classifyRenderer('AMD Radeon Pro 5500M OpenGL Engine')).toBe('discrete');
  expect(classifyRenderer('NVIDIA Quadro T1000/PCIe/SSE2')).toBe('discrete');
  expect(classifyRenderer('Intel Iris OpenGL Engine')).toBe('integrated');
  expect(classifyRenderer('Adreno (TM) 650')).toBe('integrated');
  expect(classifyRenderer('PowerVR Rogue GE8320')).toBe('integrated');
  expect(classifyRenderer('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('software');
  expect(classifyRenderer('Microsoft Basic Render Driver')).toBe('software');
  expect(classifyRenderer('Some Brand New Chip')).toBe('unknown');
});

test('what each chip class means for the choice', () => {
  expect(autoCap('software', desk)).toBe('low');
  expect(autoCap('integrated', desk)).toBe('medium');
  expect(autoCap('apple', desk)).toBe('high');
  expect(autoCap('discrete', desk)).toBe('high');
  expect(autoCap('unknown', desk)).toBe('high');
});

test('R22s: with nothing measured, Auto stands one preset under the cap, never below Low', () => {
  // Apple, discrete or unknown on a desktop: Medium, under High.
  expect(fallbackPreset('apple', desk)).toBe('medium');
  expect(fallbackPreset('discrete', desk)).toBe('medium');
  expect(fallbackPreset('unknown', desk)).toBe('medium');
  // Integrated, or any chip on a tablet: Low, under Medium.
  expect(fallbackPreset('integrated', desk)).toBe('low');
  for (const chip of ['integrated', 'apple', 'discrete', 'unknown'] as const) expect(fallbackPreset(chip, tablet)).toBe('low');
  // A phone or a software chip: Low, already the floor.
  for (const chip of ['software', 'integrated', 'apple', 'discrete', 'unknown'] as const) expect(fallbackPreset(chip, phone)).toBe('low');
  expect(fallbackPreset('software', desk)).toBe('low');
  expect(fallbackPreset('software', tablet)).toBe('low');
});

test('R22a: a phone caps Auto at Low and a tablet at Medium, whatever the chip; a desktop keeps the chip rule', () => {
  for (const chip of ['software', 'integrated', 'apple', 'discrete', 'unknown'] as const) {
    expect(autoCap(chip, phone)).toBe('low');
    expect(fallbackPreset(chip, phone)).toBe('low');
  }
  expect(autoCap('apple', tablet)).toBe('medium');
  expect(autoCap('discrete', tablet)).toBe('medium');
  expect(autoCap('integrated', tablet)).toBe('medium');
  expect(autoCap('software', tablet)).toBe('low');
  // With nothing measured, one under those caps (R22s), never below Low.
  const under = { high: 'medium', medium: 'low', low: 'low' } as const;
  for (const chip of ['software', 'integrated', 'apple', 'discrete', 'unknown'] as const)
    for (const d of [desk, phone, tablet]) expect(fallbackPreset(chip, d)).toBe(under[autoCap(chip, d) as 'high' | 'medium' | 'low']);
});

test('R22a: an iPhone never gets above Low, and an iPad never above Medium, whatever the test measures', () => {
  const iPhone: Device = { touch: true, shortSide: 390 };
  const iPad: Device = { touch: true, shortSide: 820 };
  const chip = classifyRenderer('Apple GPU');
  const fast = (['high', 'medium', 'low'] as const).map((preset): Measured => ({ preset, ms: 4, gpu: false }));
  const fastGpu = fast.map((m): Measured => ({ ...m, gpu: true }));
  for (const measured of [fast, fastGpu, fast.slice(0, 2)]) {
    expect(pickPreset(chip, iPhone, measured)).toBe('low');
    expect(pickPreset(chip, iPad, measured)).toBe('medium');
  }
  // With nothing measured, one under the cap (R22s).
  expect(pickPreset(chip, iPhone, [])).toBe('low');
  expect(pickPreset(chip, iPad, [])).toBe('low');
});

test('the fit limits: 55 fps for the frame, 12 ms for the graphics chip', () => {
  expect(FRAME_FIT_MS).toBeCloseTo(1000 / 55, 10);
  expect(GPU_FIT_MS).toBe(12);
});

test('Auto picks the best preset that fits, never above the chip cap', () => {
  const m = (preset: Preset, ms: number): Measured => ({ preset, ms, gpu: false });
  expect(pickPreset('discrete', desk, [m('high', 15), m('medium', 9)])).toBe('high');
  expect(pickPreset('discrete', desk, [m('high', 24), m('medium', 16)])).toBe('medium');
  expect(pickPreset('integrated', desk, [m('high', 10), m('medium', 10)])).toBe('medium');
  expect(pickPreset('discrete', desk, [m('high', 40), m('medium', 30), m('low', 25)])).toBe('low');
});

test('a measurement from the graphics chip is held to the tighter limit', () => {
  const g = (preset: Preset, ms: number): Measured => ({ preset, ms, gpu: true });
  expect(pickPreset('discrete', desk, [g('high', 11), g('medium', 5)])).toBe('high');
  expect(pickPreset('discrete', desk, [g('high', 15), g('medium', 5)])).toBe('medium');
});

test('Review Focus 3: a stopped test (nothing measured) uses the device fallback, one under the cap (R22s)', () => {
  expect(pickPreset('unknown', desk, [])).toBe('medium');
  expect(pickPreset('integrated', desk, [])).toBe('low');
  expect(pickPreset('unknown', phone, [])).toBe('low');
});

test('frameMs ignores the slowest and fastest tenth', () => {
  expect(frameMs([16, 16, 16, 16, 16, 16, 16, 16, 16, 500])).toBeCloseTo(16, 5);
  expect(frameMs([10, 20])).toBe(15);
  expect(frameMs([])).toBe(Infinity);
});

test('an empty measurement never fits', () => {
  expect(frameMs([])).toBeGreaterThan(FRAME_FIT_MS);
});

test('retest when the renderer string changes or there is no record', () => {
  const rec: AutoRecord = { renderer: 'A', preset: 'high', measured: [] };
  expect(needsTest(null, 'A', 'auto', 1)).toBe(true);
  expect(needsTest(rec, 'B', 'auto', 1)).toBe(true);
  expect(needsTest(rec, 'A', 'auto', 1)).toBe(false);
});

test('cappedRecord brings a record saved before R22a down to its chip\'s cap, and keeps what it measured', () => {
  const UHD620 = 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)';
  const m = { preset: 'ultra' as const, ms: 9, gpu: true };
  const r = { renderer: UHD620, preset: 'ultra' as const, measured: [m], confirm: true as const };
  expect(cappedRecord(r, desk)).toEqual({ ...r, preset: 'medium' });
  const ok = { ...r, preset: 'medium' as const };
  expect(cappedRecord(ok, desk)).toBe(ok);
  expect(cappedRecord({ ...r, preset: 'low' }, desk).preset).toBe('low');
  expect(cappedRecord(r, phone).preset).toBe('low');
});

test('autostamp: Auto re-measures a measured record whose look is not the test\'s now; a manual choice never does', () => {
  const rec: AutoRecord = { renderer: 'A', preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: 2 };
  expect(needsTest(rec, 'A', 'auto', 2)).toBe(false);
  expect(needsTest(rec, 'A', 'auto', 3)).toBe(true); // the test draws another look now
  expect(needsTest({ ...rec, look: undefined }, 'A', 'auto', 2)).toBe(true); // an old record has no stamp
  for (const choice of ['low', 'medium', 'high', 'ultra', 'custom'] as const) {
    expect(needsTest(rec, 'A', choice, 3)).toBe(false); // the player's own choice is never touched
    expect(needsTest({ ...rec, look: undefined }, 'A', choice, 2)).toBe(false);
  }
  // The old reasons stand under any choice or look.
  expect(needsTest(null, 'A', 'high', 2)).toBe(true);
  expect(needsTest(rec, 'B', 'high', 2)).toBe(true);
  expect(needsTest({ ...rec, confirm: true }, 'A', 'high', 2)).toBe(true);
  // A record that measured nothing (a software chip, or a test that crashed or lost its context) has no look to be stale about.
  const unmeasured: AutoRecord = { renderer: 'A', preset: 'low', measured: [] };
  expect(needsTest(unmeasured, 'A', 'auto', 3)).toBe(false);
});
