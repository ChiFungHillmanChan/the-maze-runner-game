import { expect, test } from 'vitest';
import { LOST_LINE, SOFTWARE_NOTICE, TESTING_LINE, cardLine, cardText } from '../../src/ui/graphicsCard';

test('the card', () => expect(cardText('Intel(R) UHD Graphics 620', 'medium')).toBe('We tested this computer: Intel(R) UHD Graphics 620. We picked Medium.'));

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

test('the card says it is testing while the test runs, then what it picked (R18h)', () => {
  expect(cardLine(true, 'Apple M5', 'high')).toBe(TESTING_LINE);
  expect(cardLine(false, 'Apple M5', 'high')).toBe('We tested this computer: Apple M5. We picked High.');
});
