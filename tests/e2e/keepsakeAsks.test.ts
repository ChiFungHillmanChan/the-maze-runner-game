import { describe, expect, test } from 'vitest';
import { chapterSave } from '../../src/game/chapterStart';
import { npcDef } from '../../src/people/cast';
import { hasFlag } from '../../src/people/state';
import { askToast } from '../../src/story/beats/memories';
import { recordEnding } from '../../src/story/book';
import { chapterDef } from '../../src/story/chapters';
import { F, askFlag, type MemoryNpc } from '../../src/story/ids';
import { memoryDef } from '../../src/story/memories';
import { EVENING, LATE, PlayRig, askCouncil, beginRescue, byDay, canGive, dayOf, endRescue, newGame, overhear, playOn, toIvo } from './play';

// BS-3, through the real beats: a person asks for their keepsake when a talk with them closes (beats/memories), but
// never at a talk that hands over to a scene, nor at one the story itself opened (a scene's own talk). Rook's line stood
// over the council's first words with its toast inside the scene, on every chapter 4 start. The ask waits for the next
// talk with them that closes in ordinary play.

const SEED = 1;
const BOOK = recordEnding({}, 1, 13).book;

/** What `npc` says and what the toast says when they ask. */
const asking = (npc: MemoryNpc): string[] => [memoryDef(npc).ask, askToast(npcDef(npc).name)];
const asked = (r: PlayRig, npc: MemoryNpc): number | undefined => r.people.story.flags[askFlag(npc)];
/** A word with `npc`, closed in ordinary play: what was said as it closed. */
function word(r: PlayRig, npc: MemoryNpc): string[] {
  const from = r.said.length;
  r.talk(npc);
  r.step([], 0);
  return r.said.slice(from);
}

describe('a keepsake is asked for in ordinary play only (BS-3)', () => {
  test("a chapter 4 start: Rook asks neither as the council is called nor at its answer, but at the next word with him", () => {
    const r = PlayRig.resume(SEED, chapterSave(4, SEED), BOOK);
    dayOf(r, chapterDef(4).startDay);
    expect(asked(r, 'rook')).toBeUndefined();
    askCouncil(r); // told at the evening fire, the council sits, he asks when and is answered
    expect(r.scenes).toContain('council');
    expect(r.story.final).not.toBeNull();
    for (const line of asking('rook')) expect(r.said).not.toContain(line);
    expect(asked(r, 'rook')).toBeUndefined();
    expect(word(r, 'rook')).toEqual(asking('rook'));
    expect(asked(r, 'rook')).toBe(r.day);
  });

  test('the rescue: Ivo, found under the stone, asks for nothing but help; home again, he asks', () => {
    const r = newGame(SEED);
    playOn(r, (x) => x.done('firstrun'), {}, 20);
    for (let d = 0; d < 12 && !(byDay(r, LATE) && beginRescue(r)); d++) dayOf(r, r.day + 1);
    toIvo(r); // his scene, and its talk opens
    endRescue(r, 'home'); // he is helped to his cache (that talk), the night is sat out beside him, and he walks in
    expect(r.done('rescue')).toBe(true);
    for (const line of asking('ivo')) expect(r.said).not.toContain(line);
    expect(asked(r, 'ivo')).toBeUndefined();
    // The first evening he is up and about again, home with the wayfinders.
    for (let d = 0; d < 10 && (r.tp.phase !== 'day' || !r.canTalk('ivo')); d++) dayOf(r, r.day + 1, EVENING);
    expect(word(r, 'ivo')).toEqual(asking('ivo'));
    expect(asked(r, 'ivo')).toBe(r.day);
  });

  test("a story's talk that cannot open swallows no ask (NG-6): the council runs into the night, Rook is abed when it ends, and at the next word with him he asks", () => {
    const r = PlayRig.resume(SEED, chapterSave(4, SEED), BOOK);
    dayOf(r, chapterDef(4).startDay);
    // Told at the evening fire, and the council sits. The clock runs on under a scene: this one ends after dark.
    r.jump({ day: r.day, phase: 'dusk', t: 30 });
    r.step([], 0);
    r.talk('rook', F.council);
    r.step([], 0);
    expect(r.scenes.at(-1)).toBe('council');
    r.jump({ day: r.day, phase: 'night', t: 100 });
    r.settle();
    // The story's own talk with him, his "when?", is refused: he is in his hut, asleep. No talk of the story's opened.
    expect(r.canTalk('rook')).toBe(false);
    expect([r.refused, r.asked]).toEqual([['rook'], null]);
    expect(r.story.final).toBeNull();
    for (const line of asking('rook')) expect(r.said).not.toContain(line);
    // The morning after, a word with him in ordinary play: nothing of the story's stands over it, so he asks now.
    r.jump({ day: r.day + 1, phase: 'day', t: 50 });
    r.step([], 0);
    expect(asked(r, 'rook')).toBeUndefined();
    expect(word(r, 'rook')).toEqual(asking('rook'));
    expect(asked(r, 'rook')).toBe(r.day);
  });

  test("a talk whose reply plays a scene: Sol tells what he saw, his scene plays, and he asks at the next word", () => {
    const r = newGame(SEED);
    const flags = r.people.story.flags;
    playOn(r, (x) => hasFlag(x.people, 'story.sol.3'), {}, 20);
    dayOf(r, r.day + 1); // a day after what he saw, he will tell where it went
    if (!canGive(r, 'sol', F.told)) overhear(r);
    expect(canGive(r, 'sol', F.told)).toBe(true);
    // Room on the board: the three whose cards stood open are put by, so Sol is free to ask.
    for (const f of Object.keys(flags)) if (f.startsWith('ask.')) delete flags[f];
    const from = r.said.length;
    r.talk('sol', F.told);
    r.step([], 0);
    r.settle();
    expect(r.scenes.at(-1)).toBe('storySol');
    for (const line of asking('sol')) expect(r.said.slice(from)).not.toContain(line);
    expect(asked(r, 'sol')).toBeUndefined();
    expect(word(r, 'sol')).toEqual(asking('sol'));
    expect(asked(r, 'sol')).toBe(r.day);
  });
});
