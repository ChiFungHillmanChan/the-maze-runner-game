import { describe, expect, test } from 'vitest';
import { chapterSave } from '../../src/game/chapterStart';
import { CAST } from '../../src/people/cast';
import { isAlive } from '../../src/people/lives';
import { recordEnding } from '../../src/story/book';
import { chapterDef, chapterPickOpen } from '../../src/story/chapters';
import type { ChapterNo, MissionId } from '../../src/story/ids';
import { MISSIONS, openMissions } from '../../src/story/missions';
import { PlayRig, board, dayOf, ended, mainsOpen, neverStranded, playDay, playOn } from './play';

// A New Game by chapter, played on (spec 10.1 and 15; the roadmap's end-to-end test). After a first final ending New
// Game lets you pick the chapter to start in: src/game/chapterStart.ts makes that run's first save, as if the chapters
// before had been played with Ivo brought home. tests/game/chapterStart.test.ts reads the save; here each start is
// loaded as a Continue loads it and played from its first morning through the council to the exit night.

const SEED = 1;
/** The book that opens the pick: one final ending reached, All Together. */
const BOOK = recordEnding({}, 1, 13).book;

/** The run a chapter pick starts: its save, read back through the save code, stood in its first morning. */
function start(ch: ChapterNo): PlayRig {
  const r = PlayRig.resume(SEED, chapterSave(ch, SEED), BOOK);
  dayOf(r, chapterDef(ch).startDay);
  r.mornings.push({ day: r.day, open: openMissions(r.people.story.flags, r.day, r.book) });
  return r;
}

/** The main missions of the chapters before `ch`, less the map tube (Ivo was brought home). */
const before = (ch: ChapterNo): MissionId[] => MISSIONS.filter((m) => m.kind === 'main' && m.chapter < ch && m.id !== 'maptube').map((m) => m.id);

describe('a New Game started at a later chapter', () => {
  test('the pick is offered once a final ending is in the book', () => {
    expect(chapterPickOpen({})).toBe(false);
    expect(chapterPickOpen(BOOK)).toBe(true);
  });

  test.each([
    [2, 'The first run', ['firstrun']],
    [3, 'The whisperers', ['whisper']],
    [4, 'The council', ['council']],
  ] as const)('chapter %i: its first morning lands on %s, with every earlier main mission done', (ch, title, lands) => {
    const r = start(ch);
    expect(r.tp).toMatchObject({ day: chapterDef(ch).startDay, phase: 'day' });
    for (const id of before(ch)) expect(r.done(id), id).toBe(true);
    expect(r.done('maptube')).toBe(false);
    expect(mainsOpen(r)).toEqual(lands);
    expect(board(r).main).toMatchObject({ id: lands[0], title });
    expect(board(r).warnings).toEqual([]);
  });

  test.each([2, 3, 4] as const)('chapter %i: played on, it reaches the exit with a main mission open every morning, and all twenty stand at the door', { timeout: 20_000 }, (ch) => {
    const r = start(ch);
    playDay(r);
    playOn(r, ended, {}, 40);
    neverStranded(r, `chapter ${ch}`);
    // Both newcomers have come by the exit night, whichever chapter the run began in (spec 9.3).
    expect(r.story.final!.column).toEqual(CAST.filter((d) => isAlive(r.people, d.id)).map((d) => d.id));
    expect(r.story.final!.column).toHaveLength(19);
    expect(r.endNo).toBe(1);
    expect(r.ending).toEqual({ out: CAST.map((d) => d.id), stayed: [], lost: [] });
    expect(r.reached).toEqual([]);
    expect(r.done('maptube')).toBe(false);
  });
});
