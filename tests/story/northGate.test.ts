import { describe, expect, test } from 'vitest';
import { edgeCenter } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { worldToCell } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { GATE_TURN, newNorthGate, stepGate, turnWheel, wheelSpot } from '../../src/story/northGate';

// Beta 15d: TODO 2a, the north gate by hand (story/northGate).

const W = createWorld(4);

describe('the north gate by hand', () => {
  test('the wheel stands in the Yard by the north gate, within its cell', () => {
    const s = wheelSpot(W), c = edgeCenter(W.base.gateEdges.N);
    expect(isYard(worldToCell(s.x, s.z))).toBe(true);
    expect(s.z).toBeGreaterThan(c.z);
    expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeLessThan(2.5);
  });

  test('a turn swings it shut over GATE_TURN s; another swings it back; shut then open is one pair', () => {
    const g = newNorthGate();
    turnWheel(g);
    let pairs = 0;
    for (let t = 0; t < GATE_TURN; t += 0.5) pairs += Number(stepGate(g, 0.5, 2, true));
    expect([g.hand, g.shut, pairs]).toEqual([1, true, 0]);
    turnWheel(g);
    stepGate(g, GATE_TURN / 2, 2, true);
    expect(g.hand).toBeCloseTo(0.5);
    expect(stepGate(g, GATE_TURN / 2, 2, true)).toBe(true);
    expect([g.hand, g.pairs]).toEqual([0, 1]);
  });

  test('turned back half-way is no pair; a new day counts afresh; by night it lets go, counting nothing', () => {
    const g = newNorthGate();
    turnWheel(g);
    stepGate(g, GATE_TURN / 2, 2, true);
    turnWheel(g);
    expect(stepGate(g, GATE_TURN, 2, true)).toBe(false);
    turnWheel(g);
    stepGate(g, GATE_TURN, 2, true);
    turnWheel(g);
    stepGate(g, GATE_TURN, 2, true);
    expect(g.pairs).toBe(1);
    stepGate(g, 0, 3, true);
    expect(g.pairs).toBe(0);
    turnWheel(g);
    stepGate(g, GATE_TURN, 3, true);
    expect(stepGate(g, GATE_TURN, 3, false)).toBe(false);
    expect([g.hand, g.target, g.pairs]).toEqual([0, 0, 0]);
  });
});
