import { expect, test } from 'vitest';
import { LOST_LINE, PRESET_LINE, SOFTWARE_NOTICE, TESTING_LINE, cardLine, type CardFacts } from '../../src/ui/graphicsCard';

const facts = (more: Partial<CardFacts> = {}): CardFacts => ({ testing: false, measured: true, stopped: false, chip: 'Intel(R) UHD Graphics 620', preset: 'medium', inForce: null, source: 'auto', ...more });

test('the card', () => expect(cardLine(facts())).toBe('We tested this computer: Intel(R) UHD Graphics 620. We picked Medium.'));

test('a phone that skipped the test reports a deliberate choice and keeps manual choices', () => {
  const phone = facts({ phone: true, measured: false, preset: 'low' });
  expect(cardLine(phone)).toBe('Auto chose Low without measuring.');
  expect(cardLine({ ...phone, preset: 'high', source: 'yours' })).toBe('You chose High.');
  expect(cardLine({ ...phone, measured: true })).toContain('We tested');
});

test('the fixed lines', () => {
  expect(TESTING_LINE).toBe('Testing your graphics…');
  expect(LOST_LINE).toBe('Graphics restarting…');
  expect(SOFTWARE_NOTICE).toContain('Use graphics acceleration when available');
});

test('the software notice says how to turn the graphics card on in Chrome', () => {
  expect(SOFTWARE_NOTICE).toBe(
    'Your browser is drawing the game without the graphics card, so it will run slowly. In Chrome: Settings → System → turn on "Use graphics acceleration when available", then restart Chrome.',
  );
});

test('the card says it is testing until the answer comes, then what it picked (R22c)', () => {
  expect(cardLine(facts({ testing: true }))).toBe(TESTING_LINE);
  expect(cardLine(facts({ testing: true, source: 'kept', measured: false }))).toBe(TESTING_LINE);
  expect(cardLine(facts({ chip: 'Apple M5', preset: 'high' }))).toBe('We tested this computer: Apple M5. We picked High.');
});

test("R22f: an answer that isn't a measurement says so (a software chip, a crash's fallback, a stopped or hidden test)", () => {
  expect(cardLine(facts({ measured: false }))).toBe("We couldn't test this computer yet, so we picked Medium for now.");
  expect(cardLine(facts({ measured: false, preset: 'low' }))).toBe("We couldn't test this computer yet, so we picked Low for now.");
});

test('R22s: an answer from a test stopped part-way (Play, or the page hidden) says it tested so far, and picked for now', () => {
  expect(cardLine(facts({ stopped: true }))).toBe('We tested this computer so far: Intel(R) UHD Graphics 620. We picked Medium for now.');
  expect(cardLine(facts({ stopped: true, chip: 'Apple M5', preset: 'low' }))).toBe('We tested this computer so far: Apple M5. We picked Low for now.');
  expect(cardLine(facts({ stopped: true, source: 'kept', preset: 'high' })))
    .toBe('We tested this computer so far: Intel(R) UHD Graphics 620. We kept your earlier choice: High.');
  expect(cardLine(facts({ stopped: true, source: 'yours', preset: 'ultra' }))).toBe('We tested this computer so far: Intel(R) UHD Graphics 620. You chose Ultra.');
  expect(cardLine(facts({ stopped: true, preset: 'high', inForce: 'medium' })))
    .toBe('We tested this computer so far: Intel(R) UHD Graphics 620. We picked High for now. Right now it runs at Medium.');
  expect(cardLine(facts({ stopped: true, testing: true }))).toBe(TESTING_LINE); // a confirming test under way
});

test("R22g: a choice carried over from the old Graphics row is kept, not picked; one made on the card is the player's", () => {
  expect(cardLine(facts({ source: 'kept', preset: 'high' }))).toBe('We tested this computer: Intel(R) UHD Graphics 620. We kept your earlier choice: High.');
  expect(cardLine(facts({ source: 'kept', preset: 'low', measured: false }))).toBe("We couldn't test this computer yet. We kept your earlier choice: Low.");
  expect(cardLine(facts({ source: 'yours', preset: 'ultra' }))).toBe('We tested this computer: Intel(R) UHD Graphics 620. You chose Ultra.');
  expect(cardLine(facts({ source: 'yours', preset: 'custom', measured: false }))).toBe("We couldn't test this computer yet. You chose Custom.");
});

test('R22g: one short line per preset (spec §6.3.2)', () => {
  expect(PRESET_LINE).toEqual({
    low: 'Fastest. Simpler shadows and grass.',
    medium: 'Balanced. Softer light, normal grass.',
    high: 'Best look at 60 fps on a good computer.',
    ultra: 'Highest detail, for strong graphics cards.',
  });
});

test('the card says what is drawn when it is not the choice (hand-off: the software chip)', () => {
  expect(cardLine(facts({ source: 'kept', preset: 'high', inForce: 'low', measured: false })))
    .toBe("We couldn't test this computer yet. We kept your earlier choice: High. Right now it runs at Low.");
  expect(cardLine(facts({ preset: 'high', inForce: 'medium' })))
    .toBe('We tested this computer: Intel(R) UHD Graphics 620. We picked High. Right now it runs at Medium.');
  expect(cardLine(facts({ testing: true, inForce: 'low' }))).toBe(TESTING_LINE);
});
