import { expect, test } from 'vitest';
import { DIRS, edgeCells } from '../../src/core/grid';
import { buildLayout } from '../../src/core/layout';
import { isYard, sectorOfCell, SECTORS } from '../../src/core/sectors';
import { CAST } from '../../src/people/cast';
import { GATE_ZONE, NPC_RUNNERS, zoneLetter } from '../../src/people/runnerTypes';

test("the NPC runners are the cast's runners, in cast order", () => {
  expect(NPC_RUNNERS).toEqual(CAST.filter((d) => d.gate !== undefined).map((d) => d.id));
  // Pinned: Ivo, Cass and Oren. Mara, once the lead wayfinder, is the beta's healer (§7.8) and runs no more; the
  // RunnerId union still names her, for a rota or a save that does.
  expect(NPC_RUNNERS).toEqual(['ivo', 'cass', 'oren']);
});

test("each runner's gate opens into its GATE_ZONE", () => {
  const { gateEdges } = buildLayout(1).base;
  for (const d of DIRS) {
    const outside = edgeCells(gateEdges[d]).find((c) => !isYard(c));
    expect(outside).toBeDefined();
    expect(sectorOfCell(outside as number)).toBe(GATE_ZONE[d]);
  }
  // The zones between the gates (B and E) are no runner's.
  const zones = Object.values(GATE_ZONE);
  expect(zones).not.toContain(1);
  expect(zones).not.toContain(4);
  expect(new Set(zones).size).toBe(4);
});

test('a zone letter is its sector letter', () => {
  expect(SECTORS.map((_, z) => zoneLetter(z))).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
});
