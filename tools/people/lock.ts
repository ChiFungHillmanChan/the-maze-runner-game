import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The asset lock: every file the people's bodies and motions are built from, with its licence and (for downloaded
// files: MakeHuman's, and Quaternius' Universal Animation Library) its sha256. The repo is public, so only CC0 may be in
// it. readLock refuses anything else, so a bad entry fails the tests.

export interface LockedAsset {
  id: string;
  pack: string;
  file: string;
  sha256: string | null;
  licence: 'CC0';
  source: 'makehuman' | 'quaternius' | 'ours';
}

/** The sources a lock entry may name: the two download sites, whose files each carry a sha256, and our own files. */
const SOURCES: readonly LockedAsset['source'][] = ['makehuman', 'quaternius', 'ours'];

export const LOCK_PATH = join(dirname(fileURLToPath(import.meta.url)), 'assets.lock.json');

export function readLock(path: string = LOCK_PATH): LockedAsset[] {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${path}: the lock must be a list`);
  const seen = new Set<string>();
  return raw.map((entry: Partial<LockedAsset>, i) => {
    const id = entry.id;
    if (typeof id !== 'string' || id === '') throw new Error(`lock entry ${i} has no id`);
    if (entry.licence !== 'CC0') throw new Error(`lock entry ${id} is ${String(entry.licence)}, only CC0 may be locked`);
    if (seen.has(id)) throw new Error(`lock entry ${id} is listed twice`);
    seen.add(id);
    if (entry.source === undefined || !SOURCES.includes(entry.source)) throw new Error(`lock entry ${id} has no known source`);
    if (typeof entry.pack !== 'string' || typeof entry.file !== 'string') throw new Error(`lock entry ${id} needs a pack and a file`);
    if (entry.source !== 'ours' && !/^[0-9a-f]{64}$/.test(entry.sha256 ?? '')) throw new Error(`lock entry ${id} (${entry.source}) needs a sha256`);
    return { id, pack: entry.pack, file: entry.file, sha256: entry.sha256 ?? null, licence: 'CC0', source: entry.source };
  });
}
