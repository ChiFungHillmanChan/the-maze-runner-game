import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { EXHIBIT_CLOCK, EXHIBIT_PULSE, SPLAY, idleLayer, idlePhase, type Idle } from '../../../src/render/husk/pure/rig';

const blank = (): Idle => ({ armL: 9, armR: 9, splay: 9, swayX: 9, swayZ: 9, headX: 9, headZ: 9 });
const S = Math.sin;

// The mockup's lines (HuskFig.update), written out with ph the phase.
test.each([[0, 0], [1.3, 4.2], [7.9, 9.9]])("idleLayer(%f, %f) is the mockup's idle layer", (t, ph) => {
  const o = idleLayer(t, ph, blank());
  expect(o.armL).toBeCloseTo(0.05 * S(0.7 * t + ph) + 0.02 * S(2.3 * t + ph), 12);
  expect(o.armR).toBeCloseTo(0.05 * S(0.7 * t + ph + 1.7) + 0.02 * S(1.9 * t + ph), 12);
  expect(o.splay).toBeCloseTo(0.02 * S(0.5 * t + ph), 12);
  expect(o.swayX).toBeCloseTo(0.035 * S(0.43 * t + ph), 12);
  expect(o.swayZ).toBeCloseTo(0.02 * S(0.31 * t + ph + 1), 12);
  expect(o.headX).toBeCloseTo(0.06 * S(0.29 * t + ph), 12);
  const tw = S(0.37 * t + ph), jerk = Math.sign(tw) * Math.min(1, Math.abs(tw) * 3);
  expect(o.headZ).toBeCloseTo(0.12 * jerk, 12);
});

test('the head holds still, then turns sharply: |headZ| ≤ 0.12, and 0.12 whenever |sin(0.37t + ph)| ≥ 1/3', () => {
  const o = blank();
  let sharp = 0, soft = 0;
  for (let t = 0; t < 200; t += 0.05) {
    idleLayer(t, 2.5, o);
    expect(Math.abs(o.headZ)).toBeLessThanOrEqual(0.12 + 1e-12);
    const tw = Math.abs(S(0.37 * t + 2.5));
    if (tw >= 1 / 3) { expect(Math.abs(o.headZ)).toBeCloseTo(0.12, 12); sharp++; } else soft++;
  }
  expect(sharp).toBeGreaterThan(0);
  expect(soft).toBeGreaterThan(0);
});

test('idleLayer writes into the object given and returns it', () => {
  const o = blank();
  expect(idleLayer(3.1, 1.2, o)).toBe(o);
  for (const k of Object.keys(o) as (keyof Idle)[]) expect(Math.abs(o[k])).toBeLessThan(0.2);
  expect(Object.keys(o)).toHaveLength(7);
});

test('the constants: SPLAY is today\'s outward arm, an exhibit holds the pulse\'s mean', () => {
  expect(SPLAY).toBe(0.08);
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
