import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readLock } from '../../tools/people/lock';

// The people's bodies are built from MakeHuman's CC0 assets, and their motions from Quaternius' Universal Animation
// Library (CC0). Anything we use is pinned in tools/people/assets.lock.json, and the lock refuses anything that is not
// CC0, so a stray licence cannot get into a public repo unnoticed.

function tempLock(entries: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), 'asset-lock-')), 'assets.lock.json');
  writeFileSync(path, JSON.stringify(entries));
  return path;
}

describe('the people asset lock', () => {
  test('every locked asset is CC0, unique, and a downloaded file carries its sha256', () => {
    const lock = readLock();
    expect(lock.length).toBeGreaterThan(0);
    expect(new Set(lock.map((a) => a.id)).size).toBe(lock.length);
    for (const a of lock) {
      expect(a.licence).toBe('CC0');
      if (a.source !== 'ours') expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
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

  test('both Universal Animation Library downloads are locked, by the sha256 of the zip, and so is each GLB taken from them', () => {
    const byId = new Map(readLock().map((a) => [a.id, a]));
    for (const pack of ['UAL1_Standard', 'UAL2_Standard']) {
      const zip = byId.get(pack);
      expect(zip?.pack, pack).toBe(pack);
      expect(zip?.source, pack).toBe('quaternius');
      expect(zip?.file, pack).toBe(`${pack}.zip`);
      // The packed motions (scripts/pack-motions.mjs) come from the pack's GLB without root motion.
      const glb = byId.get(`${pack}:glb`);
      expect(glb?.pack, pack).toBe(pack);
      expect(glb?.source, pack).toBe('quaternius');
      expect(glb?.file, pack).toMatch(new RegExp(`/Unreal-Godot/${pack}\\.glb$`));
    }
  });

  test('readLock refuses a Quaternius entry with no sha256', () => {
    const path = tempLock([{ id: 'x', pack: 'p', file: 'x.zip', sha256: null, licence: 'CC0', source: 'quaternius' }]);
    expect(() => readLock(path)).toThrow(/sha256/);
  });

  test('readLock refuses an unknown source', () => {
    const path = tempLock([{ id: 'x', pack: 'p', file: 'x.zip', sha256: 'a'.repeat(64), licence: 'CC0', source: 'elsewhere' }]);
    expect(() => readLock(path)).toThrow(/source/);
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
