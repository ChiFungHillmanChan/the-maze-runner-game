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

  test('it allocates nothing, by source: every function it reaches (surfaceAt and its helpers, isYard, worldToCell, the grassShare path) makes no object, array, closure, template or spread; and it keeps to the pure folder', () => {
    const read = (p: string): string => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const surface = read('src/render/base/pure/surface.ts'), grid = read('src/core/grid.ts');
    const sectors = read('src/core/sectors.ts'), mask = read('src/render/gfx/paint/baseMask.ts'), noise = read('src/render/gfx/paint/noise.ts');
    /** What one call runs of a top-level `function name` (its text from the `{`), or `const name = ...` (its text from the `=>`). */
    const bodyOf = (src: string, name: string): string => {
      const f = new RegExp(`\\bfunction ${name}\\(`).exec(src), c = new RegExp(`\\bconst ${name}\\b`).exec(src);
      expect(f ?? c, name).not.toBeNull();
      if (f) return src.slice(src.indexOf('{', f.index), src.indexOf('\n}\n', f.index));
      const from = c!.index, to = /;\n(?=\S|\n|$)/.exec(src.slice(from));
      expect(to, name).not.toBeNull();
      const text = src.slice(from, from + to!.index);
      const after = text.slice(text.indexOf('=>') + 2).trim();
      return after.startsWith('{') ? after : `return ${after}`; // an expression body returns what it makes
    };
    const callees: [string, string, string][] = [
      ['surface.ts', 'inBox', surface], ['surface.ts', 'onRibbon', surface], ['surface.ts', 'onPlot', surface], ['surface.ts', 'surfaceAt', surface],
      ['sectors.ts', 'isYard', sectors],
      ['grid.ts', 'cellIdx', grid], ['grid.ts', 'inBounds', grid], ['grid.ts', 'gridIndex', grid], ['grid.ts', 'worldToCell', grid],
      ['baseMask.ts', 'within', mask], ['baseMask.ts', 'texelFrom', mask], ['baseMask.ts', 'texelReaches', mask], ['baseMask.ts', 'texelReachesBox', mask],
      ['baseMask.ts', 'raggedAt', mask], ['baseMask.ts', 'standing', mask], ['baseMask.ts', 'grassShare', mask],
      ['noise.ts', 'clamp01', noise], ['noise.ts', 'smooth', noise], ['noise.ts', 'mix', noise], ['noise.ts', 'hash2', noise], ['noise.ts', 'corner', noise], ['noise.ts', 'noise3', noise],
    ];
    const makes = /\bnew\b|=>|\bfunction\b|\.\.\.|`|Array\.from|\bfor\s*\(\s*(const|let|var)\s+[^;)]*\sof\b|\bhypot\b|\bcellXY\(|\bcellCenter\(|\.(map|filter|slice|concat|push|some|find|forEach|reduce)\(|[=(,:?]\s*\[|\breturn\s*[[{]|[=(,:?]\s*\{/;
    for (const [file, name, src] of callees) {
      const body = bodyOf(src, name);
      expect(body.length, `${file} ${name}`).toBeGreaterThan(5);
      expect(makes.test(body), `${file} ${name} makes something per call`).toBe(false);
    }
    // The scan has teeth: it flags the tuple cellXY returns (which isYard used to build), and each kind of make it names.
    expect(makes.test(bodyOf(grid, 'cellXY'))).toBe(true);
    for (const bad of ['{ return { x: 1 }; }', '{ return [1, 2]; }', '{ g([1]); }', '{ return `a${1}`; }', '{ return Math.max(...a); }',
      '{ return new A(); }', '{ const h = () => 1; }', '{ return Array.from(a); }', '{ const [x, y] = cellXY(c); }', '{ for (const r of RS) g(r); }']) expect(makes.test(bad), bad).toBe(true);
    expect(surface).not.toMatch(/from 'three'/);
    expect(surface).not.toMatch(/\b(document|window|performance)\b/);
  });
});
