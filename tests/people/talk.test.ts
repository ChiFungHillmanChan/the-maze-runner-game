import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  applyEffects, caughtLine, checkScript, chooseReply, COND_READS, offers, openTalk, TalkSession, TALK_LIMITS, type Cond, type CondReads, type Script,
  type TalkCtx, type TalkView,
} from '../../src/people/talk';
import { livePeople, newPeople, type PeopleState } from '../../src/people/state';

// The talk engine (spec §6.4): written lines gated on trust, act, day and flags, replies that lead on and carry
// effects, and a checker that walks every path. Pure; fixture scripts only (the real ones are scripts.test.ts).

const ctx = (o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc: 'bram', trust: 30, day: 1, act: 1, phase: 'day', flags: { 'met.bram': 1 }, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
const fresh = (): PeopleState => livePeople(newPeople());
const copy = (s: Script): Script => structuredClone(s);
const texts = (v: TalkView | null | undefined): string[] => (v ? v.replies.map((r) => r.text) : []);
const talkView = (s: Script, c: TalkCtx): TalkView => {
  const o = openTalk(s, c);
  if (o?.kind !== 'talk') throw new Error(`no talk: ${JSON.stringify(o)}`);
  return o.view;
};

/** A sound little script: an intro, two trust openers that lead in with the day's line, and a meal reply. */
const FIX: Script = {
  npc: 'bram',
  openers: [
    { when: { notFlag: 'met.bram' }, node: 'intro' },
    { when: { trust: [0, 0] }, node: 'wary', everyday: true },
    { when: { trust: [1, 3] }, node: 'known', everyday: true },
  ],
  nodes: {
    intro: {
      lines: ['Hello.', 'You must be new.'],
      replies: [
        { text: 'Hi.', next: 'end', effects: [{ flag: 'met.bram' }, { trust: 'intro' }] },
        { text: 'Who are you?', next: 'who', effects: [{ flag: 'met.bram' }] },
      ],
    },
    who: { lines: ['Bram.'], replies: [{ text: 'Thanks.', next: 'end' }, { text: 'Bye.', next: 'end' }] },
    wary: {
      lines: ['What?'],
      replies: [
        { text: 'Nothing.', next: 'end' },
        { text: 'Sorry.', next: 'end' },
        { text: 'Here, eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] },
      ],
    },
    known: {
      lines: ['Morning.'],
      replies: [
        { text: 'Morning.', next: 'end' },
        { text: 'See you.', next: 'end' },
        { text: 'Here, eat.', when: { carrying: 'meal' }, next: 'fed', effects: [{ giveMeal: true }] },
      ],
    },
    fed: { lines: ['Thank you.'], replies: [{ text: 'Eat up.', next: 'end' }, { text: 'Any time.', next: 'end' }] },
  },
  everyday: [
    { text: 'Duty one.', when: { dutyToday: true } },
    { text: 'Duty two.', when: { dutyToday: true } },
    { text: 'Early one.', when: { days: [1, 3] } },
    { text: 'Early two.', when: { days: [1, 3] } },
    { text: 'Late one.', when: { days: [4, Infinity] } },
    { text: 'Late two.', when: { days: [4, Infinity] } },
  ],
  storyTopics: [{ step: 2, topic: 'one' }, { step: 3, topic: 'two' }, { step: 4, topic: 'three' }],
};

describe('openTalk', () => {
  test('the first opener that holds wins; everyday lines lead in, taken by day', () => {
    const v = talkView(FIX, ctx());
    expect(v).toMatchObject({ npc: 'bram', node: 'known', lines: ['Early one.', 'Morning.'] });
    expect(v.replies).toEqual([{ text: 'Morning.', index: 0 }, { text: 'See you.', index: 1 }]);
    // The group's lines in turn, day by day; then the next band.
    expect([1, 2, 3, 4, 5, 6].map((day) => talkView(FIX, ctx({ day })).lines[0])).toEqual([
      'Early one.', 'Early two.', 'Early one.', 'Late two.', 'Late one.', 'Late two.',
    ]);
    expect(talkView(FIX, ctx({ trust: 10 })).node).toBe('wary');
    expect(talkView(FIX, ctx({ trust: 10 })).lines[0]).toBe('Early one.');
    // The intro wins over both while it holds, and leads in with no everyday line.
    expect(talkView(FIX, ctx({ flags: {} }))).toMatchObject({ node: 'intro', lines: ['Hello.', 'You must be new.'] });
    // A conditional group ahead of the bands wins while it holds.
    expect([1, 2, 3].map((day) => talkView(FIX, ctx({ day, dutyToday: true })).lines[0])).toEqual(['Duty one.', 'Duty two.', 'Duty one.']);
    expect(talkView(FIX, ctx({ day: 2, dutyToday: false })).lines[0]).toBe('Early two.');
  });

  test('a group is every line whose condition is the same, wherever it stands and however its keys are ordered', () => {
    const s = copy(FIX);
    s.everyday = [
      { text: 'A', when: { days: [1, 9], dutyToday: true } },
      { text: 'B', when: { days: [1, 9] } },
      { text: 'C', when: { dutyToday: true, days: [1, 9] } },
    ];
    expect([1, 2, 3].map((day) => talkView(s, ctx({ day, dutyToday: true })).lines[0])).toEqual(['A', 'C', 'A']);
    expect([1, 2].map((day) => talkView(s, ctx({ day })).lines[0])).toEqual(['B', 'B']);
    // No everyday line holds: the node's own lines only.
    expect(talkView(s, ctx({ day: 10 })).lines).toEqual(['Morning.']);
  });

  test('conditions gate on trust, act, day, flag, since, within, phase, carrying, meeting and dutyToday', () => {
    const all = (when: Script['nodes'][string]['replies'][number]['when'], text: string) => ({ text, when, next: 'end' as const });
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: {}, node: 'all' }],
      nodes: {
        all: {
          lines: ['Well?'],
          replies: [
            all({ trust: [2, 3] }, 'trust'), all({ act: [2, 3] }, 'act'), all({ days: [4, 8] }, 'days'), all({ flag: 'x' }, 'flag'),
            all({ notFlag: 'x' }, 'notFlag'), all({ since: { flag: 'x', days: 2 } }, 'since'), all({ within: { flag: 'x', days: 2 } }, 'within'),
            all({ phase: ['dusk', 'dawn'] }, 'phase'), all({ carrying: 'meal' }, 'meal'), all({ carrying: null }, 'empty'),
            all({ meeting: true }, 'meeting'), all({ dutyToday: true }, 'duty'), all(undefined, 'always'),
          ],
        },
      },
    };
    const base = ctx({ trust: 0, flags: {} });
    const seen = (o: Partial<TalkCtx>) => texts(talkView(s, { ...base, ...o }));
    expect(seen({})).toEqual(['notFlag', 'empty', 'always']);
    // trust: a range of levels, both ends in.
    expect(seen({ trust: 49 })).toEqual(['notFlag', 'empty', 'always']);
    for (const trust of [50, 75, 100]) expect(seen({ trust })).toEqual(['trust', 'notFlag', 'empty', 'always']);
    // act: one of a list.
    for (const act of [2, 3]) expect(seen({ act })).toContain('act');
    expect(seen({ act: 4 })).not.toContain('act');
    // days: a range, both ends in.
    expect([3, 4, 8, 9].map((day) => seen({ day }).includes('days'))).toEqual([false, true, true, false]);
    // flag, notFlag, since (set at least 2 days ago) and within (set at most 2 days ago), the flag set on day 3.
    const x = { flags: { x: 3 } };
    expect(seen({ ...x, day: 3 })).toEqual(['flag', 'within', 'empty', 'always']);
    expect(seen({ ...x, day: 4 })).toEqual(['days', 'flag', 'within', 'empty', 'always']);
    expect(seen({ ...x, day: 5 })).toEqual(['days', 'flag', 'since', 'within', 'empty', 'always']);
    expect(seen({ ...x, day: 6 })).toEqual(['days', 'flag', 'since', 'empty', 'always']);
    // phase: one of a list.
    expect(['day', 'dusk', 'night', 'dawn'].map((phase) => seen({ phase: phase as TalkCtx['phase'] }).includes('phase'))).toEqual([false, true, false, true]);
    // carrying: a meal, or nothing (null is a condition too).
    expect(seen({ carrying: 'meal' })).toEqual(['notFlag', 'meal', 'always']);
    // meeting and dutyToday.
    expect(seen({ meeting: true })).toEqual(['notFlag', 'empty', 'meeting', 'always']);
    expect(seen({ dutyToday: true })).toEqual(['notFlag', 'empty', 'duty', 'always']);
    expect(seen({ meeting: false, dutyToday: false })).toEqual(['notFlag', 'empty', 'always']);
  });

  test('no opener holds: nothing to say; a silent script gives its line, in turn by day, before any opener', () => {
    const s = copy(FIX);
    s.openers = [{ when: { flag: 'rescue' }, node: 'who' }];
    expect(openTalk(s, ctx())).toBeNull();
    s.silent = { when: { notFlag: 'rescue' }, lines: ['One.', 'Two.', 'Three.'] };
    expect([1, 2, 3, 4].map((day) => openTalk(s, ctx({ day })))).toEqual([
      { kind: 'silent', line: 'One.' }, { kind: 'silent', line: 'Two.' }, { kind: 'silent', line: 'Three.' }, { kind: 'silent', line: 'One.' },
    ]);
    expect(openTalk(s, ctx({ flags: { rescue: 1 } }))).toMatchObject({ kind: 'talk', view: { node: 'who', lines: ['Bram.'] } });
  });
});

describe('caught mid-meeting', () => {
  test("a whisperer's caught lines go in turn by day; with none written, Not now.", () => {
    const s: Script = { ...copy(FIX), caught: ['Move along.', 'Not your business.'] };
    expect([1, 2, 3, 4].map((d) => caughtLine(s, d))).toEqual(['Move along.', 'Not your business.', 'Move along.', 'Not your business.']);
    expect(caughtLine(copy(FIX), 5)).toBe('Not now.');
    expect(caughtLine({ ...copy(FIX), caught: [] }, 5)).toBe('Not now.');
  });
});

describe('choosing', () => {
  test('a reply\'s effects come back and its next node opens; \'end\' closes', () => {
    const c = ctx({ flags: {} });
    const intro = talkView(FIX, c);
    const on = chooseReply(FIX, intro, 1, c);
    expect(on.effects).toEqual([{ flag: 'met.bram' }]);
    expect(on.view).toEqual({ npc: 'bram', node: 'who', lines: ['Bram.'], replies: [{ text: 'Thanks.', index: 0 }, { text: 'Bye.', index: 1 }] });
    expect(chooseReply(FIX, on.view!, 0, c)).toEqual({ view: null, effects: [] });
    expect(chooseReply(FIX, intro, 0, c)).toEqual({ view: null, effects: [{ flag: 'met.bram' }, { trust: 'intro' }] });
    // A reply that is not on show chooses nothing.
    const known = talkView(FIX, ctx());
    expect(chooseReply(FIX, known, 2, ctx())).toEqual({ view: known, effects: [] }); // the meal reply, with empty hands
    expect(chooseReply(FIX, known, 7, ctx())).toEqual({ view: known, effects: [] });
  });

  test('a chosen flag shows in the next node', () => {
    const s = copy(FIX);
    s.openers = [{ when: {}, node: 'ask' }];
    s.nodes.ask = { lines: ['Well?'], replies: [{ text: 'Tell me.', next: 'told', effects: [{ flag: 'x' }] }, { text: 'No.', next: 'end' }] };
    s.nodes.told = {
      lines: ['So.'],
      replies: [{ text: 'Seen it.', when: { flag: 'x' }, next: 'again' }, { text: 'Not seen.', when: { notFlag: 'x' }, next: 'end' }, { text: 'Bye.', next: 'end' }],
    };
    s.nodes.again = { lines: ['Again.'], replies: [{ text: 'Still seen.', when: { flag: 'x' }, next: 'end' }, { text: 'Bye.', next: 'end' }] };
    const c = ctx();
    const told = chooseReply(s, talkView(s, c), 0, c);
    expect(texts(told.view)).toEqual(['Seen it.', 'Bye.']);
    // In a session the flag stays for the rest of the talk; the caller's own context is never touched.
    const talk = new TalkSession(s, c, 10);
    expect(talk.press(0, 11)).toEqual([{ flag: 'x' }]);
    expect(texts(talk.view)).toEqual(['Seen it.', 'Bye.']);
    expect(talk.press(0, 12)).toEqual([]);
    expect(talk.view?.node).toBe('again');
    expect(texts(talk.view)).toEqual(['Still seen.', 'Bye.']);
    expect(c.flags).toEqual({ 'met.bram': 1 });
  });

  test('press picks by screen position', () => {
    const s = copy(FIX);
    s.openers = [{ when: {}, node: 'pick' }];
    s.nodes.pick = {
      lines: ['Pick.'],
      replies: [
        { text: 'Hidden.', when: { flag: 'never' }, next: 'end', effects: [{ flag: 'zero' }] },
        { text: 'First shown.', next: 'end', effects: [{ flag: 'one' }] },
        { text: 'Second shown.', next: 'end', effects: [{ flag: 'two' }] },
      ],
    };
    const talk = new TalkSession(s, ctx(), 0);
    expect(talk.view?.replies).toEqual([{ text: 'First shown.', index: 1 }, { text: 'Second shown.', index: 2 }]);
    expect(talk.press(2, 1)).toBeNull(); // nothing on screen there
    expect(talk.view?.node).toBe('pick');
    expect(talk.press(0, 1)).toEqual([{ flag: 'one' }]);
    expect(talk.view).toBeNull();
    expect(talk.press(0, 2)).toBeNull(); // over
  });

  test('a choice within openGrace of opening is ignored', () => {
    // Review Focus 3: the E or Use press that opened the talk never also picks a reply.
    expect(CONFIG.TALK.openGrace).toBe(0.25);
    const opened = 100;
    const talk = new TalkSession(FIX, ctx({ flags: {} }), opened);
    expect(talk.press(0, opened)).toBeNull();
    expect(talk.press(0, opened + 0.1)).toBeNull();
    expect(talk.view?.node).toBe('intro');
    expect(talk.press(0, opened + 0.3)).toEqual([{ flag: 'met.bram' }, { trust: 'intro' }]);
    expect(talk.view).toBeNull();
  });

  test('closing a conversation without a choice applies no effects', () => {
    // Review Focus 4: walking away, the journal, a pause, dusk or a blackout close the talk; nothing is applied.
    const st = fresh();
    const before = structuredClone(st);
    const c = ctx({ flags: {}, carrying: 'meal' });
    const talk = new TalkSession(FIX, c, 5);
    expect(talk.view?.node).toBe('intro');
    talk.close();
    expect(talk.view).toBeNull();
    expect(talk.press(0, 9)).toBeNull();
    // What a system applies is only what a press handed back: here, nothing.
    expect(applyEffects(st, 'bram', [], 1)).toEqual({ changes: [], breakMeeting: false, scenes: [], signals: [] });
    expect(st).toEqual(before);
    expect(c).toEqual(ctx({ flags: {}, carrying: 'meal' }));
  });
});

describe('applyEffects', () => {
  test('applyEffects sets flags, moves trust and hands over the meal once', () => {
    const st = fresh();
    const bram = st.trust.bram, juno = st.trust.juno;
    const met = applyEffects(st, 'bram', [{ flag: 'met.bram' }, { trust: 'intro' }], 2);
    expect(met).toEqual({ changes: [{ npc: 'bram', from: bram, to: bram + CONFIG.TRUST.intro, levelUp: null, special: null }], breakMeeting: false, scenes: [], signals: [] });
    expect(st.story.flags['met.bram']).toBe(2);
    // A flag a reply sets keeps the day it was first set.
    applyEffects(st, 'bram', [{ flag: 'met.bram' }], 5);
    expect(st.story.flags['met.bram']).toBe(2);
    // The meal: only from full hands, which it empties, and it is a meal trust event.
    st.hands = 'meal';
    expect(applyEffects(st, 'juno', [{ giveMeal: true }], 2).changes).toEqual([
      { npc: 'juno', from: juno, to: juno + CONFIG.TRUST.meal, levelUp: null, special: null },
    ]);
    expect(st.hands).toBeNull();
    const after = structuredClone(st);
    expect(applyEffects(st, 'juno', [{ giveMeal: true }], 3)).toEqual({ changes: [], breakMeeting: false, scenes: [], signals: [] });
    expect(st).toEqual(after); // empty hands: nothing
    // A meeting broken.
    expect(applyEffects(st, 'dace', [{ breakMeeting: true }], 3)).toEqual({ changes: [], breakMeeting: true, scenes: [], signals: [] });
    expect(st).toEqual(after);
  });
});

/** One node, two replies to end it: the shape every story fixture below is built from. */
const node = (lines: string[], replies: Script['nodes'][string]['replies']): Script['nodes'][string] => ({ lines, replies });
const end = (text: string, extra: Partial<Script['nodes'][string]['replies'][number]> = {}) => ({ text, next: 'end' as const, ...extra });

describe('the story in a talk', () => {
  test('{name} reads newcomer before a name and the name after', () => {
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: {}, node: 'hi' }],
      nodes: { hi: node(['Well met, {name}.'], [end('I am {name}, yes.'), end('Bye, {name}.')]) },
      everyday: [{ text: 'Morning, {name}.' }],
    };
    s.openers[0].everyday = true;
    const before = talkView(s, ctx());
    expect(before.lines).toEqual(['Morning, newcomer.', 'Well met, newcomer.']);
    expect(texts(before)).toEqual(['I am newcomer, yes.', 'Bye, newcomer.']);
    const after = talkView(s, ctx({ name: 'Ash' }));
    expect(after.lines).toEqual(['Morning, Ash.', 'Well met, Ash.']);
    expect(texts(after)).toEqual(['I am Ash, yes.', 'Bye, Ash.']);
    // The next node and a silent line say it too.
    s.nodes.hi.replies[0].next = 'more';
    s.nodes.more = node(['Right, {name}.'], [end('Yes.'), end('No.')]);
    expect(chooseReply(s, after, 0, ctx({ name: 'Ash' })).view?.lines).toEqual(['Right, Ash.']);
    s.silent = { when: {}, lines: ['...{name}.'] };
    expect(openTalk(s, ctx({ name: 'Ash' }))).toEqual({ kind: 'silent', line: '...Ash.' });
    expect(new TalkSession(s, ctx(), 0).view).toBeNull();
  });

  test('a caught line says the name too, and newcomer before one', () => {
    const s: Script = { ...copy(FIX), caught: ['Not now, {name}.', 'Go away.'] };
    expect(caughtLine(s, 1)).toBe('Not now, newcomer.');
    expect(caughtLine(s, 1, 'Ash')).toBe('Not now, Ash.');
    expect(caughtLine(s, 2, 'Ash')).toBe('Go away.');
    expect(caughtLine({ ...s, caught: [] }, 1, 'Ash')).toBe('Not now.');
  });

  test('a stores condition holds only with enough in store', () => {
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: {}, node: 'build' }],
      nodes: { build: node(['Well?'], [end('Not now.'), end('Later.'), end('Build it.', { when: { stores: { resin: 3, logs: 4 } } })]) },
    };
    const shown = (o: Partial<TalkCtx['stores']>) => texts(talkView(s, ctx({ stores: { ...newPeople().stores, ...o } })));
    expect(shown({ resin: 3, logs: 4 })).toEqual(['Not now.', 'Later.', 'Build it.']);
    expect(shown({ resin: 9, logs: 9 })).toContain('Build it.');
    expect(shown({ resin: 2, logs: 4 })).not.toContain('Build it.');
    expect(shown({ resin: 3, logs: 3 })).not.toContain('Build it.');
    expect(shown({ resin: 0, logs: 0 })).not.toContain('Build it.');
  });

  test('a rescue condition reads the outcome', () => {
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: {}, node: 'news' }],
      nodes: { news: node(['Well?'], [end('Hm.'), end('Right.'), end('He is home.', { when: { rescue: ['home'] } }), end('He is gone.', { when: { rescue: ['lost', 'left'] } })]) },
    };
    const shown = (rescue: TalkCtx['rescue']) => texts(talkView(s, ctx({ rescue })));
    expect(shown('none')).toEqual(['Hm.', 'Right.']);
    expect(shown('home')).toEqual(['Hm.', 'Right.', 'He is home.']);
    expect(shown('lost')).toEqual(['Hm.', 'Right.', 'He is gone.']);
    expect(shown('left')).toEqual(['Hm.', 'Right.', 'He is gone.']);
  });

  test('allFlags holds only when every flag is set, and at asks for the partner\'s place', () => {
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: {}, node: 'n' }],
      nodes: { n: node(['Well?'], [end('A.'), end('B.'), end('Both.', { when: { allFlags: ['x', 'y'] } }), end('Here.', { when: { at: ['fields', 'cookhouse'] } })]) },
    };
    const shown = (o: Partial<TalkCtx>) => texts(talkView(s, ctx(o)));
    expect(shown({ flags: { x: 1 } })).toEqual(['A.', 'B.']);
    expect(shown({ flags: { x: 1, y: 1 } })).toEqual(['A.', 'B.', 'Both.']);
    expect(shown({ at: 'cookhouse' })).toEqual(['A.', 'B.', 'Here.']);
    expect(shown({ at: 'pen' })).toEqual(['A.', 'B.']);
  });

  test('choosing a reply returns its scenes and signals', () => {
    const st = fresh();
    const effects = [{ scene: 'welcome' as const }, { signal: 'firstRun' as const }, { flag: 'x.y' }, { signal: 'board' as const }];
    expect(applyEffects(st, 'mara', effects, 4)).toEqual({ changes: [], breakMeeting: false, scenes: ['welcome'], signals: ['firstRun', 'board'] });
    expect(st.story.flags['x.y']).toBe(4);
    // Through a talk: the reply's effects carry them, and the session hands them back.
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: {}, node: 'n' }],
      nodes: { n: node(['Ready?'], [end('Go.', { effects: [{ signal: 'firstRun' }, { scene: 'firstRun' }] }), end('No.')]) },
    };
    const talk = new TalkSession(s, ctx(), 0);
    const got = talk.press(0, 5)!;
    expect(got).toEqual([{ signal: 'firstRun' }, { scene: 'firstRun' }]);
    expect(applyEffects(st, 'mara', got, 4)).toMatchObject({ scenes: ['firstRun'], signals: ['firstRun'] });
  });

  test('offers finds the path to a flag two nodes deep, and null for an unreachable one', () => {
    const s: Script = {
      ...copy(FIX),
      openers: [{ when: { notFlag: 'met.bram' }, node: 'intro' }, { when: {}, node: 'a' }],
      nodes: {
        intro: node(['Hi.'], [end('Hi.'), end('Hello.')]),
        a: node(['One.'], [end('Bye.'), { text: 'Go on.', next: 'b' }]),
        b: node(['Two.'], [end('No.'), { text: 'Tell me.', next: 'c' }, end('Stop.')]),
        c: node(['Three.'], [end('Right.', { effects: [{ flag: 'told' }, { signal: 'board' }] }), end('Bye.', { when: { flag: 'never' } })]),
        island: node(['Lost.'], [end('Yes.', { effects: [{ flag: 'island' }] }), end('No.')]),
      },
    };
    expect(offers(s, ctx(), { flag: 'told' })).toEqual([1, 1, 0]);
    expect(offers(s, ctx(), { signal: 'board' })).toEqual([1, 1, 0]);
    expect(offers(s, ctx(), { signal: 'firstRun' })).toBeNull();
    expect(offers(s, ctx(), { flag: 'island' })).toBeNull(); // no way in
    expect(offers(s, ctx({ flags: {} }), { flag: 'told' })).toBeNull(); // the intro opens, and it leads nowhere
    // A reply the context hides is not on offer.
    s.nodes.b.replies[1].when = { trust: [3, 3] };
    expect(offers(s, ctx(), { flag: 'told' })).toBeNull();
    expect(offers(s, ctx({ trust: 90 }), { flag: 'told' })).toEqual([1, 1, 0]);
    // A silent script offers nothing; a script with nothing to say, nothing.
    s.silent = { when: {}, lines: ['...'] };
    expect(offers(s, ctx({ trust: 90 }), { flag: 'told' })).toBeNull();
  });
});

/** The flag cap (TALK_LIMITS.flags), and the fault one flag past it gives. */
const CAP = TALK_LIMITS.flags;
const OVER = new RegExp(`^${CAP + 1} flags, more than ${CAP}: `);
/** `n` free flags of their own. */
const own = (n: number) => Array.from({ length: n }, (_, i) => ({ flag: `f.${i}` }));

describe('checkScript and the story', () => {
  /** A sound script with a hook for the conditions under test. */
  const withReplies = (replies: Script['nodes'][string]['replies']): Script => ({
    ...copy(FIX),
    openers: [{ when: {}, node: 'n' }],
    nodes: { n: node(['Well?'], replies) },
    everyday: [],
  });

  test('a flag chain counts as one flag in checkScript', () => {
    const chain = Array.from({ length: 9 }, (_, i) => `story.bram.${i + 1}`);
    const s = withReplies([end('A.', { effects: chain.map((flag) => ({ flag })) }), end('B.')]);
    expect(checkScript(s)).toEqual([]);
    // The cap's worth of its own, and the chain makes one over.
    s.nodes.n.replies[1].effects = own(CAP);
    expect(checkScript(s)).toEqual([expect.stringMatching(OVER)]);
    // One fewer and the chain: at the cap, fine.
    s.nodes.n.replies[1].effects = own(CAP - 1);
    expect(checkScript(s)).toEqual([]);
    // Two people's chains are two flags.
    s.nodes.n.replies[0].effects = [{ flag: 'story.bram.1' }, { flag: 'story.juno.1' }];
    s.nodes.n.replies[1].effects = own(CAP - 2);
    expect(checkScript(s)).toEqual([]);
    s.nodes.n.replies[1].effects = own(CAP - 1);
    expect(checkScript(s)).toEqual([expect.stringMatching(OVER)]);
  }, 15_000);

  test('the mission flags count as one ordered chain, and a chain is walked in order', () => {
    const missions = ['m.place', 'm.test', 'm.rescue', 'm.council', 'm.final', 'm.end', 'm.kill', 'm.code', 'm.exit'];
    const s = withReplies([end('A.', { effects: missions.map((flag) => ({ flag })) }), end('B.')]);
    expect(checkScript(s)).toEqual([]); // nine missions, one flag
    s.nodes.n.replies[1].effects = own(CAP);
    expect(checkScript(s)).toEqual([expect.stringMatching(OVER)]);
    // The test comes after the place: five replies that show only with the test passed and the place not are never on show.
    const crowd = (when: Script['nodes'][string]['replies'][number]['when']) => Array.from({ length: 5 }, (_, i) => end(`C${i}.`, { when }));
    const ordered = withReplies([end('A.'), end('B.'), ...crowd({ flag: 'm.test', notFlag: 'm.place' })]);
    expect(checkScript(ordered)).toEqual([]);
    // The other way round it can happen: place and not test.
    const open = withReplies([end('A.'), end('B.'), ...crowd({ flag: 'm.place', notFlag: 'm.test' })]);
    expect(checkScript(open)).toEqual([expect.stringMatching(/^node "n" shows 7 replies at .*flags m\.place/)]);
  });

  test('stores are walked short and enough; rescue in each outcome; the partner\'s place both ways', () => {
    const more = (n: number, when: Script['nodes'][string]['replies'][number]['when']) => Array.from({ length: n }, (_, i) => end(`X${i}.`, { when }));
    // Two replies, and three more only with the stores in: short shows two, enough five.
    const stores = withReplies([end('A.'), end('B.'), ...more(3, { stores: { resin: 3 } })]);
    expect(checkScript(stores)).toEqual([expect.stringMatching(/^node "n" shows 5 replies at .*, stores 3 resin$/)]);
    // One reply only with the stores in: short, a reply short.
    const short = withReplies([end('A.', { when: { stores: { resin: 3 } } }), end('B.')]);
    expect(checkScript(short)).toEqual(['node "n" shows 1 reply at trust 0, day 1, day, flags none, empty hands']);
    // Rescue: a reply shown only when it ended well, one short everywhere else; named by the first outcome it fails.
    const rescue = withReplies([end('A.'), end('B.', { when: { rescue: ['none'] } })]);
    expect(checkScript(rescue)).toEqual(['node "n" shows 1 reply at trust 0, day 1, day, flags none, empty hands, rescue home']);
    rescue.nodes.n.replies.push(end('C.', { when: { rescue: ['home', 'lost', 'left'] } }));
    expect(checkScript(rescue)).toEqual([]);
    // The partner's place: five replies at the fields, two elsewhere.
    const at = withReplies([end('A.'), end('B.'), ...more(3, { at: ['fields'] })]);
    expect(checkScript(at)).toEqual([expect.stringMatching(/^node "n" shows 5 replies at .*, at fields$/)]);
  });

  test('two axes together are walked: rescue with the partner\'s place, rescue with stores, stores with place', () => {
    const more = (when: Script['nodes'][string]['replies'][number]['when']) => Array.from({ length: 3 }, (_, i) => end(`X${i}.`, { when }));
    const pair = (a: Cond, b: Cond) => withReplies([end('A.'), end('B.'), ...more({ ...a, ...b })]);
    expect(checkScript(pair({ rescue: ['home'] }, { at: ['fields'] }))).toEqual([expect.stringMatching(/^node "n" shows 5 replies at .*, rescue home, at fields$/)]);
    expect(checkScript(pair({ rescue: ['lost'] }, { stores: { resin: 3 } }))).toEqual([expect.stringMatching(/, rescue lost, stores 3 resin$/)]);
    expect(checkScript(pair({ stores: { resin: 3, logs: 4 } }, { at: ['cookhouse'] }))).toEqual([expect.stringMatching(/, stores 4 logs 3 resin, at cookhouse$/)]);
  });

  test('three axes together are walked: one reply each on rescue, place and stores makes five', () => {
    const s = withReplies([
      end('A.'), end('B.'), end('Home.', { when: { rescue: ['home'] } }), end('Fields.', { when: { at: ['fields'] } }), end('Stocked.', { when: { stores: { resin: 3 } } }),
    ]);
    expect(checkScript(s)).toEqual([expect.stringMatching(/^node "n" shows 5 replies at .*, rescue home, stores 3 resin, at fields$/)]);
    // Without one of the three, four is the most that shows at once: sound.
    s.nodes.n.replies.pop();
    expect(checkScript(s)).toEqual([]);
  });

  test('allFlags join the flags a script names, and at costs no flag', () => {
    const many = withReplies([end('A.', { when: { allFlags: own(CAP + 1).map((e) => e.flag) } }), end('B.')]);
    expect(checkScript(many)).toEqual([expect.stringMatching(OVER)]);
    const full = withReplies([end('A.', { when: { allFlags: own(CAP).map((e) => e.flag), at: ['fields', 'cookhouse'] } }), end('B.'), end('C.')]);
    expect(checkScript(full)).toEqual([]);
  });

  test('noFlags join the flags a script names, and the walk sets them', () => {
    // Named nowhere else, they count toward the cap.
    const many = withReplies([end('A.', { when: { noFlags: own(CAP + 1).map((e) => e.flag) } }), end('B.')]);
    expect(checkScript(many)).toEqual([expect.stringMatching(OVER)]);
    const full = withReplies([end('A.', { when: { noFlags: own(CAP).map((e) => e.flag) } }), end('B.'), end('C.')]);
    expect(checkScript(full)).toEqual([]);
    // And walked: an opener that holds only while `f.0` is not set leaves nothing to open once it is.
    const lone = withReplies([end('A.'), end('B.')]);
    lone.openers = [{ when: { noFlags: ['f.0'] }, node: 'n' }];
    expect(checkScript(lone)).toEqual([expect.stringMatching(/^no opener or silent line holds at .*flags f\.0\b/)]);
  });

  test('every field of Cond says what it reads (COND_READS), so a field it does not name does not compile', () => {
    const exact: Record<keyof Cond, CondReads> = COND_READS;
    // @ts-expect-error a table that leaves a field of Cond out
    const short: Record<keyof Cond, CondReads> = { trust: 'trust' };
    // @ts-expect-error a table with a field Cond has not got
    const long: Record<keyof Cond, CondReads> = { ...COND_READS, shoes: 'hands' };
    void [short, long];
    // The walk splits by it: the flags and the hands apart from the rest.
    expect(Object.entries(exact).filter(([, r]) => r === 'flags').map(([k]) => k).sort()).toEqual(['allFlags', 'flag', 'noFlags', 'notFlag', 'since', 'within']);
    expect(Object.entries(exact).filter(([, r]) => r === 'hands').map(([k]) => k)).toEqual(['carrying']);
  });

  test('a line is measured with a 16-letter name for {name}', () => {
    const s = withReplies([end('A.'), end('B.')]);
    s.nodes.n.lines = ['x'.repeat(TALK_LIMITS.line - 6) + '{name}']; // 200 with "{name}", 210 with a 16-letter name
    expect(checkScript(s)).toEqual([expect.stringMatching(/^a line over 200 characters in node "n"/)]);
    s.nodes.n.lines = ['x'.repeat(TALK_LIMITS.line - 16) + '{name}'];
    expect(checkScript(s)).toEqual([]);
    s.nodes.n.replies[0].text = 'y'.repeat(TALK_LIMITS.reply - 6) + '{name}';
    expect(checkScript(s)).toEqual([expect.stringMatching(/^a reply over 80 characters in node "n"/)]);
  });
});

describe('checkScript', () => {
  const broken = (fix: (s: Script) => void): Script => {
    const s = copy(FIX);
    fix(s);
    return s;
  };
  const AT = 'trust 0, day 1, day, flags none, empty hands';

  test('a sound script has no faults', () => {
    expect(checkScript(FIX)).toEqual([]);
  });

  test('checkScript names each fault', () => {
    expect(checkScript(broken((s) => { s.openers = [{ when: { trust: [1, 3] }, node: 'known' }]; }))).toEqual([
      `no opener or silent line holds at ${AT}`,
    ]);
    expect(checkScript(broken((s) => { s.nodes.who.replies.pop(); }))).toEqual([
      'node "who" shows 1 reply at trust 0, day 1, day, flags met.bram, empty hands',
    ]);
    expect(checkScript(broken((s) => {
      s.nodes.known.replies = ['a', 'b', 'c', 'd', 'e'].map((text) => ({ text, next: 'end' }));
    }))).toEqual(['node "known" shows 5 replies at trust 25, day 1, day, flags met.bram, empty hands']);
    expect(checkScript(broken((s) => { s.nodes.wary.replies[0].next = 'nowhere'; }))).toEqual([
      'node "wary" reply 0 leads to "nowhere", which is no node',
    ]);
    expect(checkScript(broken((s) => { s.openers[1].node = 'nowhere'; }))).toEqual(['opener 1 opens "nowhere", which is no node']);
    expect(checkScript(broken((s) => {
      s.nodes.loop = { lines: ['Round.'], replies: [{ text: 'Again.', next: 'loop' }, { text: 'And again.', next: 'loop' }] };
      s.nodes.wary.replies[0].next = 'loop';
    }))).toEqual(['node "loop" cannot reach the end at trust 0, day 1, day, flags met.bram, empty hands']);
    expect(checkScript(broken((s) => { s.nodes.who.lines = ['  ']; }))).toEqual(['an empty line in node "who"']);
    expect(checkScript(broken((s) => { s.everyday[3].text = ''; }))).toEqual(['an empty line in the everyday lines']);
    expect(checkScript(broken((s) => { s.nodes.who.replies[1].text = ''; }))).toEqual(['an empty reply in node "who"']);
    expect(checkScript(broken((s) => { s.nodes.who.lines = ['x'.repeat(200)]; }))).toEqual([]);
    expect(checkScript(broken((s) => { s.nodes.who.lines = ['x'.repeat(201)]; }))).toEqual([
      `a line over 200 characters in node "who": "${'x'.repeat(40)}…"`,
    ]);
    expect(checkScript(broken((s) => { s.nodes.who.replies[0].text = 'y'.repeat(80); }))).toEqual([]);
    expect(checkScript(broken((s) => { s.nodes.who.replies[0].text = 'y'.repeat(81); }))).toEqual([
      `a reply over 80 characters in node "who": "${'y'.repeat(40)}…"`,
    ]);
    expect(checkScript(broken((s) => { s.storyTopics.splice(1, 1); }))).toEqual(['storyTopics: step 3 is missing']);
    expect(checkScript(broken((s) => { s.storyTopics.push({ step: 2, topic: 'again' }); }))).toEqual(['storyTopics: step 2 is repeated']);
  });

  test('more than TALK_LIMITS.flags (9) flags is a fault of its own; so is a flag name setFlag would refuse', () => {
    expect(TALK_LIMITS.flags).toBe(9); // ruling P4-X47 (8 until then)
    const ten = broken((s) => {
      s.nodes.who.replies[0].effects = ['a.1', 'a.2', 'a.3', 'a.4', 'a.5', 'a.6', 'a.7', 'a.8', 'a.9'].map((flag) => ({ flag }));
    });
    expect(checkScript(ten)).toEqual(['10 flags, more than 9: a.1 a.2 a.3 a.4 a.5 a.6 a.7 a.8 a.9 met.bram']);
    expect(checkScript(broken((s) => { s.nodes.who.replies[0].effects = [{ flag: 'Met Bram' }]; }))).toEqual(['not a flag name: "Met Bram"']);
    expect(checkScript(broken((s) => {
      s.nodes.who.replies.push({ text: 'Odd.', when: { since: { flag: '', days: 1 } }, next: 'end' });
    }))).toEqual(['not a flag name: ""']);
  });

  test('a within-gated opener does not hide the nodes after it: an old flag is walked too', () => {
    // Task 13b's whisperer shape: a cold opener while spied.<id> is at most 2 days old, then the trust openers, whose
    // node shows a fifth reply once spied is set. In play that node opens with spied 6 days old (set day 3, on day 9).
    const s = broken((s) => {
      s.openers.splice(1, 0, { when: { within: { flag: 'spied.bram', days: 2 } }, node: 'cold' });
      s.nodes.cold = { lines: ['Go away.'], replies: [{ text: 'Sorry.', next: 'end' }, { text: 'Fine.', next: 'end' }] };
      s.nodes.known.replies = ['a', 'b', 'c', 'd'].map((text) => ({ text, next: 'end' }));
      s.nodes.known.replies.push({ text: 'About the other day.', when: { flag: 'spied.bram' }, next: 'end' });
    });
    expect(checkScript(s)).toEqual(['node "known" shows 5 replies at trust 25, day 1, day, flags met.bram spied.bram (3 days ago), empty hands']);
    // The shape as it should be: the gated reply takes the place of one of its own. Sound.
    s.nodes.known.replies.splice(3, 1);
    expect(checkScript(s)).toEqual([]);
  });

  test('an opener gated on since opens in the walk once its flag is old enough', () => {
    const s = broken((s) => {
      s.openers.splice(1, 0, { when: { since: { flag: 'met.bram', days: 2 } }, node: 'later' });
      s.nodes.later = { lines: ['You again.'], replies: [{ text: 'Me again.', next: 'end' }] };
    });
    expect(checkScript(s)).toEqual(['node "later" shows 1 reply at trust 0, day 1, day, flags met.bram (2 days ago), empty hands']);
  });

  test('every act, 1 to 4, is walked: a script that names only some of them is checked in the others too', () => {
    // An opener held to acts 1 and 2 leaves acts 3 and 4 with nothing to say; one for act 4 alone, the first three.
    expect(checkScript(broken((s) => { s.openers = s.openers.map((o) => ({ ...o, when: { ...o.when, act: [1, 2] } })); }))).toEqual([
      `no opener or silent line holds at ${AT}, act 3`,
    ]);
    expect(checkScript(broken((s) => { s.openers = s.openers.map((o) => ({ ...o, when: { ...o.when, act: [4] } })); }))).toEqual([
      `no opener or silent line holds at ${AT}`,
    ]);
    // A reply shown only in act 3 leaves its node one reply short in the acts the script never names.
    expect(checkScript(broken((s) => { s.nodes.who.replies[1].when = { act: [3] }; }))).toEqual([
      'node "who" shows 1 reply at trust 0, day 1, day, flags met.bram, empty hands',
    ]);
    expect(checkScript(broken((s) => { s.nodes.who.replies[1].when = { act: [1] }; }))).toEqual([
      'node "who" shows 1 reply at trust 0, day 1, day, flags met.bram, empty hands, act 2',
    ]);
  });

  test('a script\'s own day bounds are walked, besides the sampled days', () => {
    for (const [days, first] of [[[3, 3], 3], [[7, 8], 7], [[10, 17], 10]] as [[number, number], number][]) {
      const s = broken((s) => {
        s.openers.splice(1, 0, { when: { days }, node: 'odd' });
        s.nodes.odd = { lines: ['Odd day.'], replies: [{ text: 'It is.', next: 'end' }] };
      });
      expect(checkScript(s), `days ${days}`).toEqual([`node "odd" shows 1 reply at trust 0, day ${first}, day, flags met.bram, empty hands`]);
    }
  });

  test('the walk applies a path\'s flags, and gives each fault once', () => {
    // A node that loses its way out only once a flag set on the way is up: found, and named once.
    const s = broken((s) => {
      s.nodes.who.replies = [
        { text: 'Thanks.', next: 'end', when: { notFlag: 'met.bram' } },
        { text: 'Bye.', next: 'end', when: { notFlag: 'met.bram' } },
      ];
    });
    expect(checkScript(s)).toEqual([
      'node "who" shows 0 replies at trust 0, day 1, day, flags met.bram, empty hands',
      'node "who" cannot reach the end at trust 0, day 1, day, flags met.bram, empty hands',
    ]);
    // meeting and dutyToday are walked both ways where a script names them.
    const m = broken((s) => { s.openers.unshift({ when: { meeting: true }, node: 'curt' }); });
    expect(checkScript(m)).toEqual(['opener 0 opens "curt", which is no node']);
    m.nodes.curt = { lines: ['Not now.'], replies: [{ text: 'Sorry.', next: 'end', effects: [{ breakMeeting: true }] }] };
    expect(checkScript(m)).toEqual(['node "curt" shows 1 reply at trust 0, day 1, day, flags none, empty hands, in a meeting']);
  });
});
