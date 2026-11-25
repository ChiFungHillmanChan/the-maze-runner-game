import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { GLYPHS, glyphCanvas } from '../../src/ui/glyphs';

test('12 distinct glyphs', () => expect(new Set(GLYPHS).size).toBe(12));

test('one glyph per code symbol', () => expect(GLYPHS).toHaveLength(CONFIG.GLYPHS));

test('every glyph is SVG path data inside the 0..100 viewBox', () => {
  for (const d of GLYPHS) {
    expect(d).toMatch(/^M[\d\s.,MLQAZ]+$/);
    const numbers = d.match(/\d+(\.\d+)?/g)!.map(Number);
    expect(numbers.length).toBeGreaterThan(3);
    for (const n of numbers) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(100);
    }
  }
});

test('glyphCanvas is null in Node', () => expect(glyphCanvas(0, 64)).toBeNull());
