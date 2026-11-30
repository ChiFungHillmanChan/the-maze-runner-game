import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as rig from '../../../src/render/husk/pure/rig';
import { EXHIBIT_CLOCK, EXHIBIT_PULSE, idlePhase } from '../../../src/render/husk/pure/rig';

test('the idle layer is retired (lane huskrig): the motion\'s pose carries the arms, the sway and the head, so rig.ts keeps only an exhibit\'s numbers and the phase', () => {
  const src = readFileSync('src/render/husk/pure/rig.ts', 'utf8');
  expect(src).not.toMatch(/\bidleLayer\b|\bSPLAY\b|interface Idle\b/);
  expect(Object.keys(rig).sort()).toEqual(['EXHIBIT_CLOCK', 'EXHIBIT_PULSE', 'idlePhase']);
});

test('the constants: an exhibit holds the pulse\'s mean, at a clock', () => {
  expect(EXHIBIT_PULSE).toBe(0.82);
  expect(EXHIBIT_CLOCK).toBe(1.7);
});

test('idlePhase is fixed and spreads the pool: in [0, 10), and no two of the 92 within 0.01', () => {
  const ph = Array.from({ length: 92 }, (_, i) => idlePhase(i));
  expect(idlePhase(0)).toBe(0);
  expect(idlePhase(1)).toBeCloseTo(6.18034, 9);
  expect(idlePhase(3)).toBeCloseTo(((3 * 0.618034) % 1) * 10, 9);
  for (const p of ph) { expect(p).toBeGreaterThanOrEqual(0); expect(p).toBeLessThan(10); }
  const sorted = [...ph].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1]).toBeGreaterThan(0.01);
});

test('rig.ts and glow.ts stay pure: no three, no DOM, no Math.random, no performance.now', () => {
  for (const f of ['rig', 'glow']) {
    const src = readFileSync(`src/render/husk/pure/${f}.ts`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(src, f).not.toMatch(/from\s+['"]three|\bdocument\b|\bwindow\b|\bnavigator\b|Math\.random|performance\.now|Date\.now/);
    for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) expect(m[1], f).toMatch(/^\.\.?\//);
  }
});
