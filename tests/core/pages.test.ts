import { expect, test } from 'vitest';
import { compassWord } from '../../src/core/pages';
import { nearestLandmark, ringDist, sectorOfCell, SECTORS } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';

const hints = createWorld(7).pages.map((p) => p.hint);
const WORLDS = Array.from({ length: 30 }, (_, i) => createWorld(i + 1));

test('page 4 says the first vault opens every night once the gates fail', () => {
  expect(hints[3]).toContain('After the seventh night, when the gates fail, it opens every night.');
  expect(hints[3]).toContain('nights 2, 4 and 6');
});

test('page 5 says the second vault opens every night once the gates fail, not "not a night more"', () => {
  expect(hints[4]).toContain(', then every night once the gates have failed.');
  expect(hints[4]).not.toContain('not a night more');
  expect(hints[4]).toContain('nights 3, 5 and 6');
});

test('page 1 lies at ring 20..28; pages 2-4 at ring 45 or more, in three distinct zones (seeds 1..30)', () => {
  for (const w of WORLDS) {
    const r = ringDist(w.pages[0].cell);
    expect(r).toBeGreaterThanOrEqual(20);
    expect(r).toBeLessThanOrEqual(28);
    const far = w.pages.slice(1, 4);
    far.forEach((p) => expect(ringDist(p.cell)).toBeGreaterThanOrEqual(45));
    expect(new Set(far.map((p) => sectorOfCell(p.cell))).size).toBe(3);
  }
});

test("a hint names the zone by letter and name, where it lies, and where the spot is from that zone's nearest landmark (seeds 1..30)", () => {
  for (const w of WORLDS) {
    const named = [w.pages[1].cell, w.pages[2].cell, w.pages[3].cell, w.vaults[0].cell, w.vaults[1].cell, w.base.sealed.outside];
    w.pages.forEach((p, i) => {
      const c = named[i];
      const s = SECTORS[sectorOfCell(c)];
      const near = nearestLandmark(w, c);
      const way = compassWord(near.cell, c);
      expect(p.hint).toContain(`zone ${s.letter} (${s.name}), ${s.place}, ${way === 'right by' ? way : `${way} of`} the ${near.name}`);
    });
  }
});

test('page 6 sends the player to the sealed door, named from the maze cell outside it (seeds 1..30)', () => {
  for (const w of WORLDS) {
    const c = w.base.sealed.outside;
    const s = SECTORS[sectorOfCell(c)];
    const near = nearestLandmark(w, c);
    const way = compassWord(near.cell, c);
    const spot = `zone ${s.letter} (${s.name}), ${s.place}, ${way === 'right by' ? way : `${way} of`} the ${near.name}`;
    expect(w.pages[5].hint).toBe(
      `The runners never got past a sealed door in ${spot}. Behind it the walls stop moving, and somewhere in there is the way out: ` +
      'a great carved door with a dial of six glyphs. With every page in hand, the sealed door will answer you. All six glyphs, in order. Please get out.',
    );
  }
});
