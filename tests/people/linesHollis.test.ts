import { describe, expect, test } from 'vitest';
import { SCRIPTS, scriptFor } from '../../src/people/lines';
import { HOLLIS } from '../../src/people/lines/hollis';
import { newPeople } from '../../src/people/state';
import { LATE_MEETING_DAY, checkScript, openTalk, type Script, type TalkCtx } from '../../src/people/talk';

// Hollis, the mender (spec §6.3): his script, his intro word for word, and what he never says. The common set, the
// first talk and the late intro are tests/people/scripts.test.ts's, over every script.

const ctx = (o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc: 'hollis', trust: 10, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
/** Every text a script says: its nodes' lines and replies, its everyday lines. */
const said = (s: Script): string[] => [
  ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]),
  ...s.everyday.map((l) => l.text),
];

describe('Hollis, the mender', () => {
  test('his script is his, and sound', () => {
    expect(SCRIPTS.hollis).toBe(HOLLIS);
    expect(scriptFor('hollis')).toBe(HOLLIS);
    expect(HOLLIS.npc).toBe('hollis');
    expect(checkScript(HOLLIS)).toEqual([]);
  });

  test('his intro, word for word', () => {
    const intro = HOLLIS.nodes.intro;
    expect(intro.lines).toEqual([
      'If you find my bench, mind it. Everything on it is broken, and all of it is mine to mend.',
      "Hollis. I've been here longer than anyone. Longer than I can count, if I'm honest.",
      "If it creaks, leaks or won't shut, bring it to me.",
    ]);
    expect(intro.replies.map((r) => [r.text, r.next])).toEqual([
      ['How long have you been here?', 'long'],
      ['What are you mending?', 'mending'],
      ["I'll leave you to it.", 'end'],
    ]);
    // The first talk opens it; a first meeting from the fourth day opens the late one, with the same replies.
    expect(openTalk(HOLLIS, ctx())).toMatchObject({ kind: 'talk', view: { node: 'intro' } });
    expect(openTalk(HOLLIS, ctx({ day: LATE_MEETING_DAY }))).toMatchObject({ kind: 'talk', view: { node: 'lateIntro' } });
    expect(HOLLIS.nodes.lateIntro.replies).toEqual(intro.replies);
  });

  test('what he never says: his secrets stay secret', () => {
    const SECRET = /\b(guns?|rifle|bullets?|child|daughter|son|baby|wife|husband|partner|maker)\b/i;
    const lines = said(HOLLIS);
    expect(lines.length).toBeGreaterThan(20);
    for (const text of lines) expect(text).not.toMatch(SECRET);
    // Nor a retired word.
    for (const text of lines) expect(text).not.toMatch(/\brunners?\b|\bcage\b|three rules|shiftwall/i);
  });
});
