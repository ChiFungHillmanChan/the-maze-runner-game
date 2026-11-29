import { expect, test } from 'vitest';
import { probeCardRequested } from '../../src/dev/probeCard';

test('ledger 249, the card split: only ?probecard=painted asks the probe for the painted needle card; else its own', () => {
  expect(probeCardRequested('?probecard=painted')).toBe('painted');
  expect(probeCardRequested('?bench=1&probecard=painted')).toBe('painted');
  expect(probeCardRequested('')).toBe('own');
  expect(probeCardRequested('?probecard=own')).toBe('own');
  expect(probeCardRequested('?probecard=')).toBe('own');
  expect(probeCardRequested('?probecard=Painted')).toBe('own');
  expect(probeCardRequested('?probecards=painted')).toBe('own');
});
