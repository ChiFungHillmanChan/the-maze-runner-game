import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { N, cellCenter, cellIdx, toGrid, MID } from '../../src/core/grid';
import { inSealed, placeSealed } from '../../src/core/sealed';
import { SECTORS, ringDist, sectorOfCell } from '../../src/core/sectors';
import type { MapStage } from '../../src/people/runnerTypes';
import { lockedTabs, nextTab, type JournalTab } from '../../src/ui/journal';
import { ZONE_LABEL_RING, miniView, penRefusal, zoneLabelPoint } from '../../src/ui/mapSketch';
import { miniMapShown, miniMapTapOpens } from '../../src/ui/miniMap';
import { viewCells } from '../../src/ui/pen';

const STAGES: readonly MapStage[] = [0, 1, 2, 3];

test("each zone's letter stands inside its own zone", () => {
  for (const s of SECTORS) {
    const p = zoneLabelPoint(s.id);
    const cell = cellIdx(Math.floor(p.x), Math.floor(p.y));
    expect(sectorOfCell(cell), `zone ${s.letter}`).toBe(s.id);
    expect(ringDist(cell), `zone ${s.letter}`).toBe(ZONE_LABEL_RING);
    // Clear of the sealed block, wherever a seed puts it.
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) expect(inSealed(placeSealed(seed), cell)).toBe(false);
  }
});

test("the mini map is centred on the player and spans MAP.mini.span cells, clamped at the grid's edge", () => {
  const span = CONFIG.MAP.mini.span;
  // In the open: centred on the player, to the fraction of a cell.
  const near = cellCenter(cellIdx(MID, MID - span));
  const at = { x: near.x + CONFIG.CELL * 0.3, z: near.z - CONFIG.CELL * 0.2 };
  expect(miniView(at.x, at.z)).toEqual({ cx: toGrid(at.x), cy: toGrid(at.z), span });
  // A narrower span is honoured.
  expect(miniView(at.x, at.z, span / 2).span).toBe(span / 2);
  // At the west edge and in the far south-east corner the window stops at the grid's edge.
  const west = cellCenter(cellIdx(0, MID));
  expect(miniView(west.x, west.z)).toEqual({ cx: span / 2, cy: toGrid(west.z), span });
  const corner = cellCenter(cellIdx(N - 1, N - 1));
  expect(miniView(corner.x, corner.z)).toEqual({ cx: N - span / 2, cy: N - span / 2, span });
  // Every view keeps its cells on the grid.
  for (const p of [west, corner, at, cellCenter(cellIdx(0, 0))]) {
    const a = viewCells(miniView(p.x, p.z));
    expect(a.x0).toBeGreaterThanOrEqual(0);
    expect(a.y0).toBeGreaterThanOrEqual(0);
    expect(a.x1).toBeLessThanOrEqual(N - 1);
    expect(a.y1).toBeLessThanOrEqual(N - 1);
    expect(a.x1 - a.x0).toBeGreaterThanOrEqual(span);
  }
});

test('no map, no pen: penRefusal at stage 0 only', () => {
  expect(penRefusal(0)).toBe('You have no map yet.');
  for (const s of STAGES.slice(1)) expect(penRefusal(s)).toBeNull();
});

test('Q skips locked tabs, and a locked tab opens on Pages', () => {
  // Stage 0 locks the Map tab, and only it; from stage 1 nothing is locked.
  expect([...lockedTabs(0)]).toEqual(['map']);
  for (const s of STAGES.slice(1)) expect(lockedTabs(s).size).toBe(0);

  const none = lockedTabs(1);
  const ring: JournalTab[] = ['map'];
  for (let i = 0; i < 4; i++) ring.push(nextTab(ring[ring.length - 1], none));
  expect(ring).toEqual(['map', 'pages', 'code', 'people', 'map']);

  const locked = lockedTabs(0);
  expect(nextTab('people', locked)).toBe('pages'); // Q wraps round past the Map tab
  expect(nextTab('pages', locked)).toBe('code');
  expect(nextTab('code', locked)).toBe('people');
  // Opening on a locked tab turns on to the next tab that is not: Pages.
  expect(nextTab('map', locked)).toBe('pages');
});

test('the mini map shows from stage 1 while the journal is shut', () => {
  expect(miniMapShown(0, false)).toBe(false);
  for (const s of STAGES.slice(1)) {
    expect(miniMapShown(s, false)).toBe(true);
    expect(miniMapShown(s, true)).toBe(false); // the journal's own map is open
  }
});

test('a tap on the mini map opens the journal only while the touch controls are up, and never from the vines', () => {
  expect(miniMapTapOpens({ controlsUp: true, hidden: false })).toBe(true);
  // A desktop, a talk, a menu or a turned phone: the touch controls are away.
  expect(miniMapTapOpens({ controlsUp: false, hidden: false })).toBe(false);
  // Hidden in the vines, the journal never opens.
  expect(miniMapTapOpens({ controlsUp: true, hidden: true })).toBe(false);
});
