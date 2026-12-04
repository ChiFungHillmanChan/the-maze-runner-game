import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { createWorld } from '../../src/core/world';
import { NO_EDITS } from '../../src/core/wallEdits';
import { newClimbKept, readClimbKept, copyClimbKept } from '../../src/story/climbSave';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { PatchRegistry, recordBuild, runBuild } from '../../src/story/patches';
import { fixedEdges, flatDay, flatEdits, flatMorningDue, noWallsReached } from '../../src/story/noWalls';

// Beta stage 11: No Walls' flat day (§12.1): the day after the fifth fix, flat all day; its dusk the ending.

/** A dev whose memory has had the climb ladder's five fixes, the fifth on day 5 (a climb each day, as tests/story/climbBeat's). */
function fixed(): DevSave {
  const dev = newDev();
  for (let d = 1; d <= 5; d++) {
    // Steps 1 to 4 on a finished top; the fifth on a white-model wall (§9.3).
    if (d >= 5) appendEntry(dev, entryAt(dev, { day: d, phase: 'day', t: 100 }, 'wall', 'white', undefined, 1));
    else appendEntry(dev, entryAt(dev, { day: d, phase: 'day', t: 100 }, 'climb', 'e1', undefined, 1));
    const { note, changed } = runBuild(dev, { seed: 7, day: d, build: 1, registry: new PatchRegistry() });
    recordBuild(dev, note, changed);
  }
  return dev;
}
const tp = (day: number, phase: TimePoint['phase']): TimePoint => ({ day, phase, t: 100 });

describe('the flat day', () => {
  test('the day after the fifth fix, by day; not its dawn, not the fifth day, not with fewer fixes', () => {
    const dev = fixed(), kept = newClimbKept();
    expect(flatDay(dev, tp(6, 'day'), kept)).toBe(true);
    expect(flatDay(dev, tp(5, 'day'), kept)).toBe(false);
    expect(flatDay(dev, tp(6, 'dusk'), kept)).toBe(false);
    expect(flatDay(dev, tp(5, 'dawn'), kept)).toBe(false);
    expect(flatDay(newDev(), tp(6, 'day'), kept)).toBe(false);
    expect(flatDay(undefined, tp(6, 'day'), kept)).toBe(false);
  });

  test('its morning scene once a pass; its dusk the ending once a pass, and no more flat after it', () => {
    const dev = fixed(), kept = newClimbKept();
    expect(flatMorningDue(dev, tp(6, 'day'), kept)).toBe(true);
    kept.flatPass = dev.pass;
    expect(flatMorningDue(dev, tp(6, 'day'), kept)).toBe(false);
    expect(noWallsReached(dev, tp(6, 'day'), kept)).toBe(false);
    expect(noWallsReached(dev, tp(6, 'dusk'), kept)).toBe(true);
    expect(noWallsReached(dev, tp(6, 'night'), kept)).toBe(true);
    kept.nowallPass = dev.pass;
    expect(noWallsReached(dev, tp(6, 'dusk'), kept)).toBe(false);
    expect(flatDay(dev, tp(6, 'day'), kept)).toBe(false); // the rollback's day 6: the walls stand
    dev.pass = 1; // a new pass answers again
    expect(flatMorningDue(dev, tp(6, 'day'), kept)).toBe(true);
  });

  test('the flat morning is kept in the save, leniently', () => {
    expect(readClimbKept({ flatPass: 2 }).flatPass).toBe(2);
    expect(readClimbKept({ flatPass: -3 }).flatPass).toBeUndefined();
    expect(readClimbKept({}).flatPass).toBeUndefined();
    expect(copyClimbKept({ ...newClimbKept(), flatPass: 4 }).flatPass).toBe(4);
    expect('flatPass' in copyClimbKept(newClimbKept())).toBe(false);
  });
});

describe("the flat day's walls", () => {
  test('every inner wall open over the edits, the outer wall as it was', () => {
    const world = createWorld(1);
    const edges = fixedEdges(world.fixed);
    expect(edges.length).toBe(world.fixed.reduce((n, w) => n + (w === 1 ? 1 : 0), 0));
    expect(fixedEdges(world.fixed)).toBe(edges); // made once a world
    const base = { open: [3], closed: [5], sides: [7] };
    const flat = flatEdits(world.fixed, base);
    expect(flat.open).toEqual([3, ...edges]);
    expect([flat.closed, flat.sides]).toEqual([[5], [7]]);
    expect(flatEdits(world.fixed, NO_EDITS).open).toEqual(edges);
  });
});
