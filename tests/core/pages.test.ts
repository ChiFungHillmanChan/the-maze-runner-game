import { expect, test } from 'vitest';
import { compassWord, placePages } from '../../src/core/pages';
import { nearestLandmark, ringDist, sectorOfCell, SECTORS } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';

const W7 = createWorld(7);
const hints = W7.pages.map((p) => p.hint);
const WORLDS = Array.from({ length: 30 }, (_, i) => createWorld(i + 1));

/** The words page hints use for a spot: zone, where it lies, and where it is from that zone's nearest landmark. */
const spotOf = (w: typeof W7, c: number) => {
  const s = SECTORS[sectorOfCell(c)];
  const near = nearestLandmark(w, c);
  const way = compassWord(near.cell, c);
  return `zone ${s.letter} (${s.name}), ${s.place}, ${way === 'right by' ? way : `${way} of`} the ${near.name}`;
};

test('page 4 says the first vault opens every second night, word for word', () => {
  expect(hints[3]).toBe(`There is a sealed dead end in ${spotOf(W7, W7.vaults[0].cell)}. Its door opens every second night, between the second and third waves of the dark, and closes again before dawn. A page is waiting inside. I never dared.`);
});

test('page 5 says the second vault opens every third night, word for word', () => {
  expect(hints[4]).toBe(`A second sealed dead end lies in ${spotOf(W7, W7.vaults[1].cell)}. Its door opens every third night. The last page is in there. Run when the wall starts to grind.`);
});

test('no hint speaks of a last night, a seventh night or gates that fail (seeds 1..30)', () => {
  for (const w of WORLDS) for (const p of w.pages) expect(p.hint).not.toMatch(/seventh|fail|nights? \d/);
});

test('the vault hints follow the vaults\' periods', () => {
  const vaults = W7.vaults.map((v, i) => ({ ...v, period: [1, 4][i] }));
  const pages = placePages({ ...W7, vaults }, W7.exit, W7.hideSpots);
  expect(pages[3].hint).toContain('Its door opens every night, between');
  expect(pages[4].hint).toContain('Its door opens every fourth night.');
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
