import { expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { letterboxPx, skipLabel, speakerName } from '../../src/ui/cutscene';

// The cutscene overlay's words and sums. The overlay itself only applies a frame to the page, so what it says and how
// tall its bars are is what can be pinned without a browser.

test("speakerName uses the cast's names and yours", () => {
  for (const npc of CAST) expect(speakerName(npc.id, 'Ash')).toBe(npc.name);
  expect(speakerName('you', 'Ash')).toBe('Ash');
  expect(speakerName('you', null)).toBeNull(); // before a name is set, you have none to show
  expect(speakerName(null, 'Ash')).toBeNull(); // a voice with no name (the crowd, the narration) shows none
});

test('skipLabel by mode', () => {
  expect(skipLabel(false)).toBe('Hold Space to skip');
  expect(skipLabel(true)).toBe('Hold Skip');
});

test('letterboxPx is share × height, rounded', () => {
  expect(letterboxPx(1000, 0.12)).toBe(120);
  expect(letterboxPx(375, 0.12)).toBe(45);
  expect(letterboxPx(667, 0.12)).toBe(80); // 80.04
  expect(letterboxPx(1001, 0.12)).toBe(120); // 120.12
  expect(letterboxPx(1005, 0.12)).toBe(121); // 120.6
  expect(letterboxPx(800, 0)).toBe(0);
  expect(letterboxPx(800, -0.2)).toBe(0); // never a negative bar
});
