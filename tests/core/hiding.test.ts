import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { hideMeter, newAir, stepAir } from '../../src/core/hiding';

test('the air cycle: 12 s held, then 1.5 s breathing out, then held again', () => {
  const s = newAir();
  expect(s).toEqual({ breathing: false, left: CONFIG.HIDE.air });
  for (let i = 0; i < 119; i++) expect(stepAir(s, 0.1)).toBe('none'); // 11.9 s
  expect(s.left).toBeCloseTo(0.1);
  expect(stepAir(s, 0.1)).toBe('out');
  expect(s).toEqual({ breathing: true, left: 1.5 });
  for (let i = 0; i < 14; i++) expect(stepAir(s, 0.1)).toBe('none');
  expect(s.breathing).toBe(true);
  expect(s.left).toBeCloseTo(0.1);
  expect(stepAir(s, 0.1)).toBe('in');
  expect(s).toEqual({ breathing: false, left: 12 });
});

test('one event per call, and the leftover dt is dropped', () => {
  const s = newAir();
  expect(stepAir(s, 100)).toBe('out');
  expect(s).toEqual({ breathing: true, left: CONFIG.HIDE.breathe });
  expect(stepAir(s, 100)).toBe('in');
  expect(s).toEqual({ breathing: false, left: CONFIG.HIDE.air });
});

test('newAir is a fresh state every call', () => {
  const a = newAir();
  stepAir(a, 5);
  expect(newAir()).toEqual({ breathing: false, left: 12 });
});

test('hideMeter: the fill is air left while holding and breath taken while breathing; seconds round up', () => {
  const s = newAir();
  expect(hideMeter(s)).toEqual({ breathing: false, fill: 1, seconds: 12 });
  stepAir(s, 6);
  expect(hideMeter(s)).toEqual({ breathing: false, fill: 0.5, seconds: 6 });
  stepAir(s, 0.5);
  expect(hideMeter(s)).toEqual({ breathing: false, fill: 5.5 / 12, seconds: 6 });
  expect(stepAir(s, 5.5)).toBe('out'); // out of air: steps out to breathe
  expect(s.breathing).toBe(true);
  expect(hideMeter(s)).toEqual({ breathing: true, fill: 0, seconds: 2 });
  stepAir(s, 0.75);
  expect(hideMeter(s)).toEqual({ breathing: true, fill: 0.5, seconds: 1 });
});
