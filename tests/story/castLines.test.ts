import { describe, expect, test } from 'vitest';
import type { Phase } from '../../src/core/clock';
import type { NpcId } from '../../src/people/cast';
import { dropFromRoster, fillUnnamed, newRoster, rosterOf } from '../../src/people/roster';
import { newPeople } from '../../src/people/state';
import type { TalkView } from '../../src/people/talk';
import {
  END_INDEX, decorateOpening, isEndPick, isNamePick, isStrikePick, leadLine, nameOption, nameView, spokenTodo, strikeAnswer, strikeOffered, strikeView, toveCopy,
  unnamedTalk, zonesTonight, type LeadCtx,
} from '../../src/story/castLines';
import { LUNCH_START, appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { S9 } from '../../src/story/script/s9';
import { learnedFlag } from '../../src/story/huskNames';

// Beta stage 04 (cast), task 6: people's beta lines (S9), Tove's copy rule, "Don't move tonight." and the unnamed.

function ctx(id: NpcId, o: Partial<LeadCtx> = {}): LeadCtx {
  return { id, day: 2, ct: 30, phase: 'day', trust: 50, dev: newDev(), roster: newRoster(), flags: { 'met.tove': 2 }, idles: 0, zone: null, ...o };
}
const log = (d: DevSave, day: number, kind: LogKind, subject?: string, t = 50): void =>
  void appendEntry(d, entryAt(d, { day, phase: 'day', t }, kind, subject));

describe('the lead lines', () => {
  test("Rook: today's TODO in the morning's first talk; low trust first; the note once the dev knows; an unnamed's morning", () => {
    expect(spokenTodo('Say hello to Rook, Kit and Dace. (dialogue test)')).toBe('say hello to Rook, Kit and Dace');
    expect(leadLine(ctx('rook'))).toBe("Board's up. Today it wants: open and close the north gate 5 times.");
    expect(leadLine(ctx('rook', { day: 1 }))).toBeNull(); // day 1's list has his own name on it
    expect(leadLine(ctx('rook', { trust: 20 }))).toBe("You've been doing things that get people hurt. Stop.");
    expect(leadLine(ctx('rook', { ct: LUNCH_START + 1 }))).toBeNull(); // the afternoon
    // Day 1 starts at 12:00: his first talk that day is the morning's, all day; not at dusk (beta 15a).
    const greeted = newDev();
    log(greeted, 1, 'todo', 'todo.1.a');
    expect(leadLine(ctx('rook', { day: 1, ct: LUNCH_START + 200, dev: greeted }))).toBe("Board's up. Today it wants: be back in your room by 18:00.");
    expect(leadLine(ctx('rook', { day: 1, ct: LUNCH_START + 200, phase: 'dusk' }))).toBeNull();
    expect(leadLine(ctx('pell', { day: 1, ct: LUNCH_START + 200 }))).toBeNull(); // Pell's map line stays the morning's
    const talked = newDev();
    log(talked, 2, 'talk', 'rook', 5);
    expect(leadLine(ctx('rook', { dev: talked }))).toBeNull(); // not the first talk
    const knows = newDev();
    for (let i = 0; i < 8; i++) log(knows, 2, 'callright', `h${i}`, 1);
    expect(leadLine(ctx('rook', { dev: knows }))).toBe("Board's got a note on it, not a list. Never seen that.");
    const p = newPeople();
    dropFromRoster(p, 'kit', 3, 'rule', 1);
    fillUnnamed(rosterOf(p), 4);
    expect(leadLine(ctx('rook', { day: 4, roster: rosterOf(p) }))).toBe("New one in the lift. No face. Don't stare.");
  });

  test("Pell's map in the morning; Tamsin's tea always; Mara after a catch; Kit's chalk is the climb's, not a talk's", () => {
    expect(leadLine(ctx('kit', { day: 1 }))).toBeNull();
    expect(leadLine(ctx('pell'))).toBe("Map's updated. Still no exit. I've walked every corridor.");
    expect(leadLine(ctx('tamsin', { phase: 'dusk' }))).toBe('Iced lemon tea, less sweet.');
    expect(leadLine(ctx('mara'))).toBeNull();
    const caught = newDev();
    log(caught, 1, 'caught', 'arlo');
    expect(leadLine(ctx('mara', { dev: caught }))).toBe("Sit. You're bleeding. Again.");
  });

  test("Dace names tonight's zones at dusk", () => {
    expect(zonesTonight({ night: 2, zones: [2] }, 2)).toBe('zone C');
    expect(zonesTonight({ night: 2, zones: [1, 3, 5] }, 2)).toBe('zones B, D and F');
    expect(zonesTonight({ night: 3, zones: [2] }, 2)).toBeNull();
    expect(leadLine(ctx('dace', { phase: 'dusk', zone: 'zone C' }))).toBe("Tonight it's zone C. I can hear it already.");
    expect(leadLine(ctx('dace', { zone: 'zone C' }))).toBeNull();
  });

  test("Tove: her arrival line until met; then yesterday's most frequent act, a tie to the first of climb, doors, sunset, talk", () => {
    expect(leadLine(ctx('tove', { flags: {} }))).toBe("Hi. I'm Tove. I think. Is that right?");
    const d = newDev();
    expect(toveCopy(d, 3)).toBeNull();
    log(d, 2, 'talk', 'rook');
    log(d, 2, 'wall', 's1');
    expect(toveCopy(d, 3)).toBe('climb');
    log(d, 2, 'sunset', 'top');
    log(d, 2, 'sunset', 'top');
    expect(toveCopy(d, 3)).toBe('sunset');
    expect(leadLine(ctx('tove', { day: 3, dev: d }))).toBe('I sat and watched it go down. Like you.');
    log(d, 2, 'breakdoor', 'hollis');
    log(d, 2, 'breakdoor', 'hollis');
    expect(toveCopy(d, 3)).toBe('doors'); // a tie with the sunsets: doors first
  });
});

describe('"Don\'t move tonight." and the unnamed', () => {
  const VIEW: TalkView = { npc: 'rook', node: 'n', lines: ['Hm.'], replies: [{ text: 'a', index: 0 }, { text: 'b', index: 1 }] };

  test('offered to the ten from trust 70, by day, once a day; after the replies while a node holds fewer than four', () => {
    const at = (id: NpcId, trust: number, phase: Phase, flags = {}) => strikeOffered(id, trust, phase, flags, 3);
    expect([at('rook', 70, 'day'), at('rook', 69, 'day'), at('rook', 90, 'dusk'), at('arlo', 90, 'day')]).toEqual([true, false, false, false]);
    expect(at('rook', 90, 'day', { 'strike.rook': 3 })).toBe(false);
    const v = decorateOpening(VIEW, "Board's up.", true);
    expect(v.lines).toEqual(["Board's up.", 'Hm.']);
    expect(v.replies.map((r) => r.text)).toEqual(['a', 'b', "Don't move tonight."]);
    expect([isStrikePick(v, 2), isStrikePick(v, 1)]).toEqual([true, false]);
    const full = { ...VIEW, replies: [0, 1, 2, 3].map((index) => ({ text: String(index), index })) };
    expect(decorateOpening(full, null, true)).toBe(full); // four already: no room
    expect(decorateOpening(VIEW, null, false)).toBe(VIEW);
  });

  test("the names in a talk (§8.5): Fen's line to Tamsin once you have been down in _cut/, Dace's tape; each while unlearned (beta 15a)", () => {
    const flags: Record<string, number> = {};
    const d = newDev();
    expect(nameOption('tamsin', flags, d)).toBeNull(); // never below: you have not heard her
    expect(nameOption('dace', flags, d)).toEqual({ text: "What's on that tape?", source: 'wren.tape', answer: S9['dace.tape'] });
    appendEntry(d, entryAt(d, { day: 2, phase: 'day', t: 50 }, 'cutdown'));
    expect(nameOption('tamsin', flags, d)).toEqual({ text: 'No ice. Less sweet.', source: 'fen.tamsin', answer: S9['tamsin.fen'] });
    flags[learnedFlag('fen')] = 2;
    flags[learnedFlag('wren')] = 2;
    expect([nameOption('tamsin', flags, d), nameOption('dace', flags, d), nameOption('rook', {}, d)]).toEqual([null, null, null]);
    // On the opening after the strike option, while there is room; its pick shows the answer and one reply to end it.
    const v = decorateOpening(VIEW, null, true, "What's on that tape?");
    expect(v.replies.map((r) => r.text)).toEqual(['a', 'b', "Don't move tonight.", "What's on that tape?"]);
    expect([isNamePick(v, 3), isNamePick(v, 2), isStrikePick(v, 3)]).toEqual([true, false, false]);
    const full = { ...VIEW, replies: [0, 1, 2].map((index) => ({ text: String(index), index })) };
    expect(decorateOpening(full, null, true, "What's on that tape?").replies.map((r) => r.text)).toEqual(['0', '1', '2', "Don't move tonight."]);
    const a = nameView('dace', S9['dace.tape']);
    expect(a.lines).toEqual([S9['dace.tape']]);
    expect(isEndPick(a, 0)).toBe(true);
  });

  test("the answers: Rook's own, everyone else's; one reply ends the talk", () => {
    expect(strikeAnswer('rook')).toBe('Nobody moves. Got it.');
    expect(strikeAnswer('sol')).toBe("By the fire at nine. I won't move.");
    const v = strikeView('mara');
    expect(v.replies).toEqual([{ text: 'All right.', index: END_INDEX }]);
    expect(isEndPick(v, 0)).toBe(true);
  });

  test('the unnamed: "(unwritten)" and one reply that ends it', () => {
    expect(unnamedTalk('arlo')).toEqual({ npc: 'arlo', node: 'cast.unnamed', lines: ['(unwritten)'], replies: [{ text: '…', index: END_INDEX }] });
  });
});
