import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../../src/core/baseLayout';
import { surfaceAt, type Surface } from '../../../src/render/base/pure/surface';
import { grassShare } from '../../../src/render/gfx/paint/baseMask';

// The ground under a foot (surfaceAt): the step's sound (Task 8) and the dust's colour (Task 9) both ask it, so its
// answers at known points of the yard, and that asking costs nothing.

/** An open lawn point: the first on a coarse sweep of the yard where the grass stands at full strength. */
function lawn(): { x: number; z: number } {
  for (let z = -60; z <= 60; z += 1) for (let x = -60; x <= 60; x += 1) if (grassShare(x, z) >= 0.8) return { x, z };
  throw new Error('no open lawn in the yard');
}

describe('surface at known points', () => {
  test.each<[string, number, number, Surface]>([
    ['field1\'s centre', 26, -34, 'soil'],
    ['the herb bed', -42, 28, 'soil'],
    ['the campfire ring\'s edge', 12 + 3, 12, 'dirt'],
    ['a cross path\'s centre', 0, 30, 'dirt'],
    ['the cage', 0, 0, 'plank'],
    ['a maze corridor (a cell outside the yard)', 100, 0, 'stone'],
    ['off the grid', 10000, 0, 'grass'],
  ])('%s', (_name, x, z, want) => {
    expect(surfaceAt(x, z)).toBe(want);
  });

  test('an open lawn point, where the grass stands whole, is grass', () => {
    const { x, z } = lawn();
    expect(grassShare(x, z)).toBeGreaterThanOrEqual(0.8);
    expect(surfaceAt(x, z)).toBe('grass');
  });

  test('the pen reads dirt (a plot), the shelter and the houses dirt too (no grass grows there), the cage plank', () => {
    const at = (kind: string): { x: number; z: number } => BASE_PROPS.find((p) => p.kind === kind)!;
    expect(surfaceAt(at('pen').x, at('pen').z)).toBe('dirt');
    expect(surfaceAt(at('shelter').x, at('shelter').z)).toBe('dirt');
    expect(surfaceAt(at('cookhouse').x, at('cookhouse').z)).toBe('dirt');
    const cage = footprint(BASE_PROPS.find((p) => p.kind === 'cage')!);
    expect(surfaceAt(cage.maxX - 0.1, cage.maxZ - 0.1)).toBe('plank');
  });

  test('every field and the herb bed is soil across its footprint, and dirt just past its edge', () => {
    for (const p of BASE_PROPS.filter((q) => q.kind === 'field' || q.kind === 'herbBed')) {
      const f = footprint(p);
      expect(surfaceAt(f.minX + 0.2, f.minZ + 0.2)).toBe('soil');
      expect(surfaceAt(f.maxX - 0.2, f.maxZ - 0.2)).toBe('soil');
      expect(surfaceAt(f.maxX + 0.2, (f.minZ + f.maxZ) / 2)).toBe('dirt');
    }
  });

  test('it allocates nothing: no object, array or closure is made in its body, and it keeps to the pure folder', () => {
    const src = readFileSync('src/render/base/pure/surface.ts', 'utf8');
    expect(src).not.toMatch(/from 'three'/);
    expect(src).not.toMatch(/\b(document|window|performance)\b/);
    const body = src.slice(src.indexOf('/** Whether (x, z) is on a ribbon'));
    expect(body.length).toBeGreaterThan(200);
    expect(body).not.toMatch(/\bnew\b|=>|\.(map|filter|slice|concat|push|some|find|forEach)\(|\.\.\.|=\s*\[|\(\[|=\s*\{|hypot/);
  });
});
