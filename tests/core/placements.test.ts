import { expect, test } from 'vitest';
import { inSealed } from '../../src/core/sealed';
import { createWorld } from '../../src/core/world';

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

test('no burrow lies in the sealed zone: the exit is not where Husks come from', () => {
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    expect(inSealed(w.base.sealed, w.exit.cell), `seed ${seed}`).toBe(true);
    expect(w.burrows.some((b) => inSealed(w.base.sealed, b)), `seed ${seed}`).toBe(false);
    expect(w.burrows).not.toContain(w.exit.cell);
    // Pages 5 and 6 lie in the same zone, so no Husk comes out of a burrow beside them either.
    for (const p of w.pages.slice(4)) expect(w.burrows).not.toContain(p.cell);
  }
});
