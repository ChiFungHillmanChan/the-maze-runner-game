import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { sideKey } from '../../src/core/wallEdits';
import { newDev, readDev } from '../../src/story/devlog';
import { failingNow, threeAmHoles } from '../../src/story/threeAm';

const night = (t: number, day = 2) => ({ day, phase: 'night' as const, t });
const dev = (ids: string[], day = 2) => ({ ...newDev(10), tonight: { day, ids } });

describe('the 03:00 rule (story/threeAm)', () => {
  test('a thing patched tonight fails from 03:00 to the dawn, and only then', () => {
    const d = dev(['chain', 'wall:e12']);
    const three = CONFIG.WAVE_TIMES[2];
    expect(failingNow(d, night(three - 1), 'chain')).toBe(false);
    expect(failingNow(d, night(three), 'chain')).toBe(true);
    expect(failingNow(d, night(three + 30), 'wall:e12')).toBe(true);
    expect(failingNow(d, night(three + 30), 'lid')).toBe(false);
    expect(failingNow(d, night(three + 30, 3), 'chain')).toBe(false); // another night's set
    expect(failingNow(d, { day: 2, phase: 'dawn', t: 1 }, 'chain')).toBe(false);
  });

  test('climbed walls and removed doors open, failing seals open, the rest opens nothing', () => {
    const d = dev(['ladder.1', 'wall:e12', 'wall:b400N', 'wall:s3', 'wall:k77', 'texture:e12', 'door:e40', 'door:b8W', 'shortcut:e90', 'pink']);
    const h = threeAmHoles(d, night(CONFIG.WAVE_TIMES[2] + 1));
    expect(h.edges.sort((a, b) => a - b)).toEqual([12, 40]);
    expect(h.sides.sort((a, b) => a - b)).toEqual([sideKey(8, 'W'), sideKey(400, 'N')].sort((a, b) => a - b));
    expect(h.seals).toEqual([90]);
    expect(threeAmHoles(d, night(CONFIG.WAVE_TIMES[2] - 1))).toEqual({ edges: [], sides: [], seals: [] });
  });

  test("an outer wall's top id survives a save (capitals in the tonight set)", () => {
    const d = dev(['wall:b400N']);
    expect(readDev(JSON.parse(JSON.stringify(d))).tonight).toEqual({ day: 2, ids: ['wall:b400N'] });
  });
});
