import { expect, test } from 'vitest';
import {
  FRAME_FIT_MS,
  GPU_FIT_MS,
  autoCap,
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
  expect(autoCap('software')).toBe('low');
  expect(autoCap('integrated')).toBe('medium');
  expect(autoCap('apple')).toBe('high');
  expect(autoCap('discrete')).toBe('high');
  expect(autoCap('unknown')).toBe('high');
  expect(fallbackPreset('software', desk)).toBe('low');
  expect(fallbackPreset('discrete', phone)).toBe('low');
  expect(fallbackPreset('integrated', desk)).toBe('medium');
  expect(fallbackPreset('discrete', tablet)).toBe('medium');
  expect(fallbackPreset('apple', desk)).toBe('high');
  expect(fallbackPreset('unknown', desk)).toBe('high');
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

test('Review Focus 3: a stopped test (nothing measured) uses the device fallback', () => {
  expect(pickPreset('unknown', desk, [])).toBe('high');
  expect(pickPreset('integrated', desk, [])).toBe('medium');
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
  expect(needsTest(null, 'A')).toBe(true);
  expect(needsTest(rec, 'B')).toBe(true);
  expect(needsTest(rec, 'A')).toBe(false);
});
