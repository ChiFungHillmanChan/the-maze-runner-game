import { describe, expect, test } from 'vitest';
import { cellIdx, edgeBetween } from '../../src/core/grid';
import { buildLayout } from '../../src/core/layout';
import { allReachable, wallsForState } from '../../src/core/shiftWalls';
import { wallsAt } from '../../src/core/timeline';
import { NO_EDITS, applyEdits, editSets, noEdits, sameEdits, sideKey, sideOf } from '../../src/core/wallEdits';

const layout = buildLayout(7);
const opts = { gatesClosed: false, openVaults: [], coreDoorOpen: true, locks: [] };

/** A fixed wall far from the Yard, and an open edge. */
function pick(): { wall: number; open: number } {
  let wall = -1, open = -1;
  for (let e = 0; e < layout.fixed.length && (wall < 0 || open < 0); e++) {
    if (layout.fixed[e] === 1 && wall < 0) wall = e;
    if (layout.fixed[e] === 0 && open < 0 && !layout.shiftWalls.some((s) => s.edges.includes(e))) open = e;
  }
  return { wall, open };
}

describe('the world edits (core/wallEdits)', () => {
  test('a side key round-trips', () => {
    expect(sideOf(sideKey(123, 'W'))).toEqual({ cell: 123, dir: 'W' });
    expect(sideOf(sideKey(0, 'N'))).toEqual({ cell: 0, dir: 'N' });
  });

  test('applyEdits shuts the closed edges, then opens the open ones over them', () => {
    const w = new Uint8Array(8);
    w[1] = 1;
    applyEdits(w, { open: [1, 3], closed: [2, 3], sides: [] });
    expect([...w.slice(0, 4)]).toEqual([0, 0, 1, 0]);
    expect(applyEdits(w, undefined)).toBe(w);
  });

  test('wallsForState and wallsAt take the run edits last', () => {
    const { wall, open } = pick();
    const base = wallsForState(layout, layout.states[0], opts);
    expect(base[wall]).toBe(1);
    const edited = wallsForState(layout, layout.states[0], { ...opts, edits: { open: [wall], closed: [open], sides: [] } });
    expect(edited[wall]).toBe(0);
    expect(edited[open]).toBe(1);
    const tp = { day: 1, phase: 'day' as const, t: 10 };
    const at = wallsAt(layout, tp, { coreDoorOpen: true, edits: { open: [wall], closed: [], sides: [] } });
    expect(at[wall]).toBe(0);
    expect(wallsAt(layout, tp, { coreDoorOpen: true })[wall]).toBe(1);
  });

  test('a run with no edits keeps every wall as it was', () => {
    const a = wallsForState(layout, layout.states[0], opts), b = wallsForState(layout, layout.states[0], { ...opts, edits: NO_EDITS });
    expect(b).toEqual(a);
    expect(allReachable(layout, b)).toBe(true);
  });

  test('sets, emptiness and sameness', () => {
    const e = { open: [1], closed: [2], sides: [sideKey(5, 'N')] };
    expect(editSets(e)).toBe(editSets(e));
    expect(editSets(e).sides.has(20)).toBe(true);
    expect(noEdits(undefined)).toBe(true);
    expect(noEdits(NO_EDITS)).toBe(true);
    expect(noEdits(e)).toBe(false);
    expect(sameEdits(e, { open: [1], closed: [2], sides: [20] })).toBe(true);
    expect(sameEdits(e, NO_EDITS)).toBe(false);
    expect(sameEdits(undefined, NO_EDITS)).toBe(true);
  });

  test('edge helpers agree with the grid', () => {
    expect(edgeBetween(cellIdx(3, 3), cellIdx(4, 3))).toBeGreaterThanOrEqual(0);
  });
});
