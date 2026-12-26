import type { MapMemory } from '../core/mapMemory';
import type { World } from '../core/world';
import { hasFlag, type PeopleSave } from '../people/state';
import type { DevSave } from './devlog';
import { PIECE_IDS, isPieceId, type PieceId } from './pieceIds';
import { BUTTON_PRESSES } from './patches';

// Clues point to the name-learning interactions. Merely seeing a name in a clue does not add it to the names book.
export const SECRET: Readonly<Record<PieceId, string>> = {
  doors: 'The script says left. Cass marked the statue.',
  button: 'A passage behind the button. Oren marked the fountain.',
  corridor: 'Map upgraded. Find Ivo’s tube by the sun.',
  floatWall: 'Shortcut open. Look for Fen by the stones.',
  promptMark: 'You chose to jump. I never did.',
  desk: 'Old files · Beyond the pink wall, cross 30 m before it closes.',
};

export interface ZoneProgress {
  landmarks: number;
  memory: boolean;
  investigated: boolean;
  secret: boolean;
  total: number;
  /** What `total` counts up to: 4, or 2 in a zone the maze has no room for a set piece in (its anomaly and secret). */
  of: number;
}

/** Read the same evidence that survives a dawn. A map reveal and a team chart never earn personal discoveries. */
export function zoneProgress(world: World, own: MapMemory, people: PeopleSave, dev: DevSave): ZoneProgress[] {
  const visits = new Set<PieceId>(), solved = new Set<PieceId>();
  const presses = new Map<number, number>();
  for (const e of dev.log) {
    if (e.p !== dev.pass || !e.subject) continue;
    if (e.kind === 'said' && e.subject.startsWith('piece.')) {
      const id = e.subject.split('.')[1]!;
      if (isPieceId(id)) visits.add(id);
    }
    if (e.kind !== 'setpiece') continue;
    if (e.subject === 'defy') solved.add('promptMark');
    if (!isPieceId(e.subject)) continue;
    visits.add(e.subject);
    if (e.subject === 'button' && e.place === 'press') {
      const n = (presses.get(e.day) ?? 0) + e.n;
      presses.set(e.day, n);
      if (n >= BUTTON_PRESSES) solved.add('button');
    }
    if ((e.subject === 'doors' && e.place === 'right') || (e.subject === 'corridor' && e.place === 'lap3')
        || (e.subject === 'floatWall' && e.place === 'landed') || (e.subject === 'desk' && e.place === 'desk')
        || (e.subject === 'promptMark' && e.place === 'obeyed')) solved.add(e.subject);
  }
  return PIECE_IDS.map((id, z) => {
    const landmarks = world.landmarks.filter((l) => l.zone === z && own.seen[l.cell] >= 0).length;
    const memory = hasFlag(people, `survey.memory.${z}`);
    const secret = solved.has(id), investigated = visits.has(id) || secret;
    return { landmarks, memory, investigated, secret, total: [landmarks > 0, memory, investigated, secret].filter(Boolean).length, of: 4 };
  });
}
