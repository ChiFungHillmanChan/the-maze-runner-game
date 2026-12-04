import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { cellCenter } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { wallNotesBeat } from '../../src/story/beats/wallNotes';
import { learnedFlag } from '../../src/story/huskNames';
import { S11 } from '../../src/story/script/s11';
import { S18W } from '../../src/story/script/s18w';
import { newStory } from '../../src/story/state';
import { topAt } from '../../src/story/tops';
import { NOTE_REACH, noteY, wallNotes } from '../../src/story/wallNotes';

// Beta 15e: the three wall-top name notes (§8.5's second source for Ivo, Cass and Oren).

const W = createWorld(4);
const notes = wallNotes(W);

describe('where they lie', () => {
  test("one each for Ivo, Cass and Oren, on a wall's top near its place, with its S11 words", () => {
    expect(notes.map((n) => n.source)).toEqual(['ivo.note', 'cass.note', 'oren.note']);
    expect(notes.map((n) => n.text)).toEqual([S11['note.ivo'], S11['note.cass'], S11['note.oren']]);
    const chart = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
    const statue = cellCenter(W.landmarks.find((m) => m.zone === 0 && m.kind === 'statue')!.cell);
    const fountain = cellCenter(W.landmarks.find((m) => m.zone === 1 && m.kind === 'fountain')!.cell);
    // By the statue and the fountain; the Chart House's on the yard's wall where it is nearest (no maze wall in the yard).
    expect(Math.hypot(notes[1].x - statue.x, notes[1].z - statue.z)).toBeLessThan(CONFIG.CELL * 2);
    expect(Math.hypot(notes[2].x - fountain.x, notes[2].z - fountain.z)).toBeLessThan(CONFIG.CELL * 2);
    expect(Math.hypot(notes[0].x - chart.x, notes[0].z - chart.z)).toBeLessThan(CONFIG.CELL * 15);
    for (const n of notes) {
      for (const raised of [false, true]) {
        const t = topAt({ layout: W, pose: [], raised, pads: [] }, n.x, n.z, noteY(n, raised));
        expect(t, `${n.source} raised ${raised}`).not.toBeNull();
      }
    }
    expect(wallNotes(W)).toBe(notes); // the same three, worked out once
  });
});

/** The beat alone, you on the top of note `i` (or on the ground), with `flags`. */
function rig(i: number, up: boolean, flags: Record<string, number> = {}) {
  const people = newPeople(), story = newStory(), n = notes[i];
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  if (up) story.climb.up = { x: n.x, z: n.z, y: noteY(n, false), sit: false };
  const c = {
    seed: 4, world: W, tp: { day: 2, phase: 'day', t: 40 }, dt: 0.1, people, story,
    player: { x: n.x, z: n.z + 0.5, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: false },
  } as unknown as StoryCtx;
  const beat = wallNotesBeat();
  const step = (inputs: StoryInput[]): StoryCue[] => {
    const out: StoryCue[] = [];
    beat.step(c, inputs, out);
    return out;
  };
  return { c, beat, step, n };
}

const read: StoryInput = { kind: 'use', use: 'wallNote' } as StoryInput;

describe('reading one', () => {
  test('on its top: "Read the note"; read, its words as a toast and the name learned; from the ground, nothing', () => {
    const r = rig(1, true);
    expect(r.beat.uses!(r.c)).toEqual([{ use: 'wallNote', x: r.n.x, z: r.n.z, reach: NOTE_REACH, priority: 2, prompt: S18W['world.read'], verb: S18W['world.read.verb'] }]);
    expect(r.step([read])).toEqual([{ kind: 'toast', text: S11['note.cass'] }, { kind: 'learn', source: 'cass.note' }]);
    const learned = rig(1, true, { [learnedFlag('cass')]: 1 });
    expect(learned.step([read])).toEqual([{ kind: 'toast', text: S11['note.cass'] }]);
    const ground = rig(1, false);
    expect(ground.beat.uses!(ground.c)).toEqual([]);
    expect(ground.step([read])).toEqual([]);
  });

  test('each note is a prop on its top, at the top\'s height', () => {
    const r = rig(0, false);
    expect(r.beat.props!(r.c)).toEqual(notes.map((n) => ({ id: 'wallNote', key: `wallNote.${n.source}`, state: 'lying', x: n.x, z: n.z, y: noteY(n, false), yaw: n.yaw })));
  });
});
