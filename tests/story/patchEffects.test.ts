import { describe, expect, test } from 'vitest';
import type { DevSave, NoteLine } from '../../src/story/devlog';
import { P4_LINES, doorStrength, newLines, p4Fixes, p4Line, truckTop, vaultWindow } from '../../src/story/patchEffects';
import { newDev } from '../../src/story/devlog';
import { patchLine } from '../../src/story/patches';

// Beta 15d: what P4, P9, P10 and P11 change, read from this pass's notes.

const notes = (...lines: NoteLine[][]): Pick<DevSave, 'notes'> => ({ notes: lines.map((l, i) => ({ day: i + 1, build: 1 as const, lines: l })) });
const p4 = (person: string): NoteLine => patchLine('patch.lines', { person, n: 12 }, { rule: 'P4' });
const fix = (rule: 'P9' | 'P10' | 'P11', id: 'patch.vault' | 'patch.doors' | 'patch.truck'): NoteLine => patchLine(id, {}, { rule });

describe('the four effects', () => {
  test('none before a fix', () => {
    const d = notes();
    expect([vaultWindow(d), doorStrength(d), truckTop(d), p4Fixes(d, 'Pell')]).toEqual([1, 1, 1, 0]);
  });

  test('P4: counted by person; no lines are written, so it gives none (silent)', () => {
    const d = notes([p4('Pell'), p4('Mara')], [p4('Pell')]);
    expect([p4Fixes(d, 'Pell'), p4Fixes(d, 'Mara'), p4Fixes(d, 'Kit')]).toEqual([2, 1, 0]);
    expect(P4_LINES).toEqual({});
    expect(newLines(d, 'pell', 'Pell')).toEqual([]);
    expect(p4Line({ ...newDev(), notes: d.notes }, 'pell', 'Pell', 2)).toBeNull(); // the talk opens as ever
  });

  test('P9: the vault window 20% shorter a fix', () => {
    expect(vaultWindow(notes([fix('P9', 'patch.vault')]))).toBeCloseTo(0.8);
    expect(vaultWindow(notes([fix('P9', 'patch.vault')], [fix('P9', 'patch.vault')]))).toBeCloseTo(0.64);
  });

  test('P10: doors half as strong again a fix, three at most; P11: the truck 20% slower a fix, three at most', () => {
    const doors = (n: number) => notes(...Array.from({ length: n }, () => [fix('P10', 'patch.doors')]));
    expect([1, 2, 3, 5].map((n) => doorStrength(doors(n)))).toEqual([1.5, 2, 2.5, 2.5]);
    const truck = (n: number) => notes(...Array.from({ length: n }, () => [fix('P11', 'patch.truck')]));
    expect(truckTop(truck(1))).toBeCloseTo(0.8);
    expect(truckTop(truck(5))).toBeCloseTo(0.512);
  });
});
