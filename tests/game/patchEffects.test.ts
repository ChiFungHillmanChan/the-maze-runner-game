import { describe, expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';
import { PatchEffects } from '../../src/game/patchEffects';
import { newDev } from '../../src/story/devlog';
import { patchLine } from '../../src/story/patches';

// Beta 15d: P9's vault window put on the run's vaults as the notes come.

describe('PatchEffects', () => {
  test('no fix: the whole window; each P9 line: 20% less on every vault; a new pass with no notes: whole again', () => {
    const world = createWorld(5), dev = newDev();
    const sys = new PatchEffects({ world, dev: () => dev });
    sys.step();
    expect(world.vaults.every((v) => v.window === undefined)).toBe(true);
    dev.notes.push({ day: 2, build: 2, lines: [patchLine('patch.vault', {}, { rule: 'P9' })] });
    sys.step();
    expect(world.vaults.map((v) => v.window)).toEqual(world.vaults.map(() => 0.8));
    dev.notes.length = 0;
    sys.step();
    expect(world.vaults.every((v) => v.window === undefined)).toBe(true);
  });
});
