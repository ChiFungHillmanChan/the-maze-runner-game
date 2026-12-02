import { expect, test } from 'vitest';
import { buildLayout } from '../../src/core/layout';
import { movedLastNight, rotaFor } from '../../src/people/rota';
import type { PlayerRun } from '../../src/people/runnerTypes';

// Every save's chart is built from past rotas (rota.chartIndexes), so a change to rotaFor's draw order, or to the tie rule
// in matchToGates (strict "<"), would silently re-chart every old save's map. This pins rotaFor's whole output.
// Re-pinned once on purpose (beta jobs, §7.8): Mara left the wayfinders for the clinic, so three NPC runners chart.

const PLAYER_RUNS: readonly PlayerRun[] = ['none', 'first', 'runs'];

/** FNV-1a 32-bit over the text, as the wave-state hash in tests/core/locks.test.ts does it, a byte at a time. */
function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

test('rotaFor is pinned: seeds 1-3, days 1-30, each PlayerRun, every NPC runner alive', () => {
  const lines: string[] = [];
  for (const seed of [1, 2, 3]) {
    const world = buildLayout(seed);
    for (let day = 1; day <= 30; day++) {
      const moved = movedLastNight(world, day);
      for (const player of PLAYER_RUNS) {
        const r = rotaFor(seed, day, moved, player, () => true);
        lines.push(`${seed}.${day}.${player}:${r.entries.map((e) => `${e.who}=${e.zone}`).join(',')}|${r.unrun.join(',')}`);
      }
    }
  }
  expect(lines).toHaveLength(3 * 30 * PLAYER_RUNS.length);
  expect(fnv(lines.join('\n'))).toBe(1733504093);
});
