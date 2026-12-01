import { describe, expect, test } from 'vitest';
import { setFlag, newPeople } from '../../src/people/state';
import { ROSTER_START, newRoster } from '../../src/people/roster';
import { strikeFlag } from '../../src/story/castLines';
import { absOf, appendEntry, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { ED_H, ED_W, TODO_COLS, canFinish, edIndex, hasExit, newEditor, place, undo } from '../../src/story/editorNight';
import {
  AXED_BASE_SHARE, NIGHT_SEVEN, STRIKE_NEED, TALK_AT, afterPick, axedDue, buildPlan, lastCall, lastMode, strikeReady, strikers, talkOpen,
  type LastFacts,
} from '../../src/story/lastNights';
import { NIGHT_SIX, n6Flag } from '../../src/story/nightSix';
import { COOP_CAP } from '../../src/story/script/s5';
import { S7 } from '../../src/story/script/s7';
import { AFTER_CHOICE, AFTER_COOP_FIRST, LAST_NIGHT, LAST_NIGHT_KNOWS, NIGHT_TALK } from '../../src/story/script/s7night';

// Beta stage 12's rules of the last two nights: the builds held, NEXT moved, the dev's lines, night 7's mode, the Strike,
// Shelved, Everyone's talk times; and the editor night's model.

const log = (d: DevSave, day: number, kind: LogKind, subject?: string, n = 1): void => {
  appendEntry(d, { day, tp: 100, kind, subject, n, p: d.pass });
};
/** A dev who knows (Humanity 15 from the start). */
const knowing = (): DevSave => newDev(15);
const facts = (o: Partial<LastFacts> = {}): LastFacts => ({ dev: newDev(), flags: {}, roster: newRoster(), remyBack: false, stopped: false, ...o });

describe('the builds of the last nights', () => {
  test('an ordinary night: no plan; the Strike or Shelved stop only 21:00', () => {
    expect(buildPlan(3, 1, facts())).toBeNull();
    expect(buildPlan(3, 1, facts({ stopped: true }))).toEqual({ hold: true });
    expect(buildPlan(3, 2, facts({ stopped: true }))).toBeNull();
  });

  test('night 6, asked: no build at 21:00, NEXT on 00:00, 03:00 as usual; not asked: as usual', () => {
    const f = facts({ dev: knowing() });
    expect([1, 2, 3].map((b) => buildPlan(NIGHT_SIX, b as 1 | 2 | 3, f))).toEqual([{ hold: true }, { next: true }, null]);
    expect(buildPlan(NIGHT_SIX, 1, facts())).toBeNull();
  });

  test("night 7: Release's 21:00 opens with _cut/ emptied, the count what is in it; Everyone and Co-Developer: no build at all", () => {
    const first = buildPlan(NIGHT_SEVEN, 1, facts())!.first!;
    expect(first.text).toBe('EMPTIED  _cut/ (10 items)'); // the nine and NPC_10, nobody rescued
    expect(buildPlan(NIGHT_SEVEN, 1, facts({ remyBack: true }))!.first!.text).toBe('EMPTIED  _cut/ (9 items)');
    expect(buildPlan(NIGHT_SEVEN, 2, facts())).toBeNull();
    for (const c of ['all', 'coop'] as const) {
      const f = facts({ flags: { [n6Flag(c)]: 6 } });
      expect(lastMode(f.flags)).toBe(c);
      expect([1, 2, 3].map((b) => buildPlan(NIGHT_SEVEN, b as 1 | 2 | 3, f))).toEqual([{ hold: true }, { hold: true }, { hold: true }]);
    }
    expect(lastMode({ [n6Flag('white')]: 6 })).toBe('release');
  });
});

describe("the dev's lines", () => {
  test('20:59: the intro on night 6 once asked; on night 7, S7.5 by stage (k after "You decide."), the teach, or nothing', () => {
    expect(lastCall(NIGHT_SIX, facts({ dev: knowing() }))).toEqual([{ id: 'n6.intro', text: S7['n6.intro'] }]);
    expect(lastCall(NIGHT_SIX, facts())).toBeNull();
    expect(lastCall(5, facts({ dev: knowing() }))).toBeNull();
    expect(lastCall(NIGHT_SEVEN, facts())).toEqual([{ id: 'n7.b', text: LAST_NIGHT.b }]);
    expect(lastCall(NIGHT_SEVEN, facts({ dev: newDev(11) }))).toEqual([{ id: 'n7.s', text: LAST_NIGHT.s }]);
    expect(lastCall(NIGHT_SEVEN, facts({ dev: knowing(), flags: { [n6Flag('ship')]: 6 } }))).toEqual([{ id: 'n7.k', text: LAST_NIGHT_KNOWS }]);
    expect(lastCall(NIGHT_SEVEN, facts({ dev: knowing(), flags: { [n6Flag('white')]: 6 } }))).toEqual([{ id: 'n7.s', text: LAST_NIGHT.s }]);
    expect(lastCall(NIGHT_SEVEN, facts({ flags: { [n6Flag('coop')]: 6 } }))).toEqual([{ id: 'coop.cap', text: COOP_CAP }]);
    expect(lastCall(NIGHT_SEVEN, facts({ flags: { [n6Flag('all')]: 6 } }))).toEqual([]);
  });

  test("S7.3 after the pick; Co-Developer's second line only after The First Game", () => {
    expect(afterPick('ship', false)).toEqual([{ id: 'n6.after.ship', text: AFTER_CHOICE.ship }]);
    expect(afterPick('coop', false)).toHaveLength(1);
    expect(afterPick('coop', true)[1]).toEqual({ id: 'n6.after.first', text: AFTER_COOP_FIRST });
  });

  test("Everyone's six exchanges open from 21:00 to 03:40, one every 80 minutes", () => {
    expect(TALK_AT).toHaveLength(NIGHT_TALK.length);
    expect(talkOpen(absOf(NIGHT_SEVEN, 659))).toBe(-1);
    expect(talkOpen(absOf(NIGHT_SEVEN, 660))).toBe(0);
    expect(talkOpen(absOf(NIGHT_SEVEN, 700))).toBe(1);
    expect(talkOpen(absOf(NIGHT_SEVEN, 805))).toBe(5);
  });
});

describe('the Strike and Shelved', () => {
  test('the Strike stands with at least eight of the ten on the roster told today', () => {
    const p = newPeople(), r = newRoster();
    ROSTER_START.slice(0, STRIKE_NEED - 1).forEach((id) => setFlag(p, strikeFlag(id), 3));
    expect(strikeReady(p.story.flags, r, 3)).toBe(false);
    setFlag(p, strikeFlag(ROSTER_START[STRIKE_NEED - 1]!), 2); // yesterday's does not count
    expect(strikeReady(p.story.flags, r, 3)).toBe(false);
    setFlag(p, strikeFlag(ROSTER_START[STRIKE_NEED - 1]!), 3);
    expect(strikers(p.story.flags, r, 3)).toHaveLength(STRIKE_NEED);
    expect(strikeReady(p.story.flags, r, 3)).toBe(true);
  });

  test('Shelved: three days in a row, no TODO and mostly in the base, the earliest on night 3', () => {
    const d = newDev();
    for (const day of [1, 2, 3]) log(d, day, 'inbase', undefined, 80);
    expect(axedDue(d, 2)).toBe(false);
    expect(axedDue(d, 3)).toBe(true);
    const busy = newDev();
    for (const day of [1, 2, 3]) log(busy, day, 'inbase', undefined, 80);
    log(busy, 2, 'todo', 'todo.2.a');
    expect(axedDue(busy, 3)).toBe(false);
    const out = newDev();
    for (const day of [1, 2, 3]) log(out, day, 'inbase', undefined, day === 2 ? AXED_BASE_SHARE - 1 : 90);
    expect(axedDue(out, 3)).toBe(false);
    for (const day of [4]) log(out, day, 'inbase', undefined, 90);
    expect(axedDue(out, 4)).toBe(false); // day 2 still breaks it
    log(out, 5, 'inbase', undefined, 90);
    expect(axedDue(out, 5)).toBe(true);
  });
});

describe('the editor night', () => {
  test('walls on floor, doors in walls, undo, and Done only seated with a door in the // TODO stretch', () => {
    const s = newEditor();
    expect(s.tiles).toHaveLength(ED_W * ED_H);
    expect(hasExit(s)).toBe(false);
    expect(place(s, edIndex(4, 2))).toBe(true);
    expect(s.tiles[edIndex(4, 2)]).toBe('wall');
    s.tool = 'door';
    expect(place(s, edIndex(5, 3))).toBe(false); // no door on floor
    expect(place(s, edIndex(1, ED_H - 1))).toBe(true); // a door in the outer wall, but not the // TODO stretch
    expect(hasExit(s)).toBe(false);
    expect(place(s, edIndex(TODO_COLS[0]!, ED_H - 1))).toBe(true);
    expect([hasExit(s), canFinish(s, true), canFinish(s, false)]).toEqual([true, true, false]);
    expect(undo(s)).toBe(true);
    expect(hasExit(s)).toBe(false);
    s.tool = 'wall';
    expect(place(s, edIndex(4, 2))).toBe(true); // a placed wall placed again is taken away
    expect(s.tiles[edIndex(4, 2)]).toBe('floor');
    expect(place(s, edIndex(0, 2))).toBe(false); // the zone's own wall stays
    while (undo(s));
    expect(s.tiles).toEqual(newEditor().tiles);
  });
});
