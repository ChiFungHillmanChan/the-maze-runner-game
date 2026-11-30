import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readLock } from '../../tools/people/lock';

// The people's bodies are built from MakeHuman's CC0 assets. Anything we use is pinned in tools/people/assets.lock.json,
// and the lock refuses anything that is not CC0, so a stray licence cannot get into a public repo unnoticed.

function tempLock(entries: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), 'asset-lock-')), 'assets.lock.json');
  writeFileSync(path, JSON.stringify(entries));
  return path;
}

describe('the people asset lock', () => {
  test('every locked asset is CC0, unique, and a MakeHuman file carries its sha256', () => {
    const lock = readLock();
    expect(lock.length).toBeGreaterThan(0);
    expect(new Set(lock.map((a) => a.id)).size).toBe(lock.length);
    for (const a of lock) {
      expect(a.licence).toBe('CC0');
      if (a.source === 'makehuman') expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  test('both downloaded packs are locked, by the sha256 of the zip', () => {
    const byId = new Map(readLock().map((a) => [a.id, a]));
    for (const pack of ['makehuman_system_assets', 'faceunits01']) {
      const a = byId.get(pack);
      expect(a?.pack).toBe(pack);
      expect(a?.source).toBe('makehuman');
      expect(a?.file).toMatch(/\.zip$/);
    }
  });

  test('readLock refuses a non-CC0 entry', () => {
    const path = tempLock([{ id: 'x', pack: 'p', file: 'x.zip', sha256: 'a'.repeat(64), licence: 'CC-BY', source: 'makehuman' }]);
    expect(() => readLock(path)).toThrow(/CC0/);
  });

  test('readLock refuses a MakeHuman entry with no sha256', () => {
    const path = tempLock([{ id: 'x', pack: 'p', file: 'x.zip', sha256: null, licence: 'CC0', source: 'makehuman' }]);
    expect(() => readLock(path)).toThrow(/sha256/);
  });

  test('readLock refuses a repeated id', () => {
    const e = { id: 'x', pack: 'p', file: 'x.zip', sha256: 'a'.repeat(64), licence: 'CC0', source: 'makehuman' };
    expect(() => readLock(tempLock([e, e]))).toThrow(/twice|unique|duplicate/i);
  });
});
