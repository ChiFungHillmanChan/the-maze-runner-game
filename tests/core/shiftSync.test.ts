import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { buildLayout } from '../../src/core/layout';
import { activeShift, shiftPoseAt, shiftingIds, wallEpoch, wallsAt } from '../../src/core/timeline';
import { WallTick } from '../../src/game/wallTick';

test('the first moving frame and the last lock share the same wall data at every wave', () => {
  let waves = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const layout = buildLayout(seed);
    for (let day = 1; day <= 7; day++) for (const [i, t] of CONFIG.WAVE_TIMES.entries()) {
      const k = (day - 1) * CONFIG.WAVE_TIMES.length + i + 1;
      const ids = shiftingIds(layout, k);
      const tp = { phase: 'night' as const, day, t: Number(t) };
      const from = layout.states[k - 1], to = layout.states[k];
      expect(ids).toEqual(layout.shiftWalls.filter(w => from[w.id] !== to[w.id]).map(w => w.id));
      const tick = new WallTick(1e9);
      const before = t ? { ...tp, t: t - 0.001 } : { day, phase: 'dusk' as const, t: CONFIG.DUSK - 0.001 };
      expect(tick.due(0, '', wallEpoch(before))).toBe(true);
      expect(activeShift(before)).toBe(-1);
      const start = shiftPoseAt(layout, tp);
      expect(shiftPoseAt(layout, { ...tp })).toBe(start);
      for (const offset of [0, CONFIG.SHIFT_DURATION / 2, CONFIG.SHIFT_DURATION - 0.0001, CONFIG.SHIFT_DURATION]) {
        tp.t = t + offset;
        const done = offset === CONFIG.SHIFT_DURATION;
        expect(activeShift(tp)).toBe(done ? -1 : k);
        expect(tick.due(0, '', wallEpoch(tp))).toBe(done || offset === 0);
        const pose = shiftPoseAt(layout, tp);
        const walls = wallsAt(layout, tp, { coreDoorOpen: false });
        for (const id of ids) {
          const edges = layout.shiftWalls[id].edges;
          if (start[id] !== from[id] || (offset === CONFIG.SHIFT_DURATION / 2 && pose[id] !== 0.5)
            || (done && pose[id] !== to[id]) || walls[edges[from[id]]] !== +!done || walls[edges[to[id]]] !== 1)
            throw Error(JSON.stringify({ seed, k, offset, id }));
        }
      }
      waves++;
    }
  }
  expect(waves).toBe(420);
}, 60000);

test('gate threshold is an immediate topology change even without a door or lock update', () => {
  const tp = { phase: 'dusk' as const, day: 1, t: CONFIG.DUSK - CONFIG.GATE_CLOSE / 2 };
  expect(wallEpoch(tp)).not.toBe(wallEpoch({ ...tp, t: tp.t - 0.001 }));
  expect(wallEpoch(tp, true)).toBe(wallEpoch({ ...tp, t: tp.t - 0.001 }, true));
});
