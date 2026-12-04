import { describe, expect, test } from 'vitest';
import { loadRoom, noteEnding } from '../../src/core/keep';
import type { KV } from '../../src/core/save';
import { day1Save, reinstallSave, rollbackSave } from '../../src/game/carry';
import { startSave } from '../../src/game/runFlow';
import { wakeLine } from '../../src/story/beats/open';
import { endingDef } from '../../src/story/endings';
import type { EndingId } from '../../src/story/ids';
import { KEEPSAKES } from '../../src/story/script/s12';
import { NEXT_LINE, REPEAT_LINES } from '../../src/story/script/s6';

// Beta stage 11: after each of the Up, Down and Out endings, the run goes on as the ending says (Rollback, Day 1 or
// Reinstall), and the dev remembers it: the next waking opens on S6.1's line, and a second and a third time on S6.2's.
// The first time, its keepsake (S12) goes on the room's shelf, once.

const ELEVEN = ['nowall', 'sunset', 'crash', 'write', 'swap', 'double', 'bin', 'out', 'stay', 'first', 'white'] as const satisfies readonly EndingId[];
const mem = (): KV => {
  const all = new Map<string, string>();
  return { getItem: (k) => all.get(k) ?? null, setItem: (k, v) => void all.set(k, v), removeItem: (k) => void all.delete(k) };
};

/** The save the run goes on from after ending `id`, as runFlow makes it. */
function after(id: EndingId) {
  const live = startSave(11);
  switch (endingDef(id).after) {
    case 'rollback': return rollbackSave(startSave(11), live, id);
    case 'day1': return day1Save(live, id);
    case 'reinstall': return reinstallSave(12, undefined, 2, id);
    default: throw new Error(`${id}: no after`);
  }
}

describe('the Up, Down and Out endings, after', () => {
  test("each goes on as the spec's table says", () => {
    expect(Object.fromEntries(ELEVEN.map((id) => [id, endingDef(id).after]))).toEqual({
      nowall: 'rollback', sunset: 'reinstall', crash: 'day1', write: 'reinstall', swap: 'reinstall', double: 'reinstall', bin: 'rollback',
      out: 'rollback', stay: 'reinstall', first: 'reinstall', white: 'rollback',
    });
  });

  for (const id of ELEVEN) {
    test(`${id}: the next waking says S6.1's line, then S6.2's the second and third times; its keepsake shelved once`, () => {
      const story = after(id).story!;
      expect(story.opener).toBe(id);
      expect(wakeLine(story, false, 1)).toMatchObject({ id: `next.${id}`, text: NEXT_LINE[id] });
      expect(NEXT_LINE[id]!.length).toBeGreaterThan(0);
      expect(wakeLine(story, false, 2)).toMatchObject({ id: `again.${id}.2`, text: REPEAT_LINES[id][0] });
      expect(wakeLine(story, false, 5)).toMatchObject({ id: `again.${id}.3`, text: REPEAT_LINES[id][1] });
      const kv = mem();
      expect(KEEPSAKES[id].name.length).toBeGreaterThan(0);
      noteEnding(kv, id, true);
      noteEnding(kv, id, false);
      noteEnding(kv, id, true);
      expect(loadRoom(kv).shelf).toEqual([id]);
    });
  }
});
