import { expect, test } from 'vitest';
import { rngFor } from '../../src/core/rng';
import { SCRIPTS } from '../../src/people/lines';
import { ROSTER_START } from '../../src/people/roster';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { NOTHING_NEW, TalkSession, applyEffects, holds, openTalk, type TalkCtx } from '../../src/people/talk';
import { NOTHING_HEARD, Heard } from '../../src/story/heard';

// The people keep the dev's rule (owner, 2026-12-26): in one game nobody opens a talk with a line already heard while
// they have another that fits, and a part heard in full is not said through again. Kit's last dusk line came word for
// word in a second talk (blind play, round 5): with nothing new, a person looks at you and waits.

const ctxOf = (st: PeopleState, npc: (typeof ROSTER_START)[number], day: number, phase: TalkCtx['phase'], heard: Heard): TalkCtx => ({
  npc, trust: st.trust[npc], day, act: 1, phase, flags: st.story.flags, carrying: null, meeting: false, dutyToday: false,
  name: 'Ash', rescue: 'none', stores: st.stores, heard,
});

/** Two talks a day with everyone for a week, replies picked at random; `heard` keeps what was shown. */
function week(seed: number, heard: Heard, check: (id: string, ctx: TalkCtx, lines: readonly string[], node: string) => void): void {
  const rng = rngFor(seed, 'week'), st = livePeople(newPeople());
  setFlag(st, 'came.tove', 2);
  for (let day = 1; day <= 7; day++) {
    for (const phase of ['day', 'dusk'] as const) {
      for (const id of ROSTER_START) {
        const ctx = ctxOf(st, id, day, phase, heard), s = SCRIPTS[id]!;
        const o = openTalk(s, ctx);
        if (!o) continue;
        if (o.kind === 'silent') {
          heard.add(o.line);
          setFlag(st, `met.${id}`, day);
          continue;
        }
        check(id, ctx, o.view.lines, o.view.node);
        const talk = new TalkSession(s, ctx, 0);
        for (let i = 0; i < 12 && talk.view; i++) {
          heard.add(...talk.view.lines);
          const effects = talk.press(rng.int(talk.view.replies.length), 99);
          applyEffects(st, id, effects ?? [], day);
        }
      }
    }
  }
}

test('a week of two talks a day with everyone: no talk leads with a line heard before, nor says a heard part through', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const heard = new Heard();
    let talks = 0, led = 0;
    week(seed, heard, (id, ctx, lines, node) => {
      const s = SCRIPTS[id as keyof typeof SCRIPTS]!, own = s.nodes[node]!.lines.map((l) => l.replaceAll('{name}', 'Ash'));
      talks++;
      const lead = lines.length > 0 && lines[0] !== NOTHING_NEW && !own.includes(lines[0]!) ? lines[0]! : null;
      if (lines.includes(NOTHING_NEW)) expect(own.every((l) => heard.has(l)), `seed ${seed} day ${ctx.day} ${id} ${node} had something to say`).toBe(true);
      if (lead !== null) {
        led++;
        expect(heard.has(lead), `seed ${seed} day ${ctx.day} ${id}: "${lead}"`).toBe(false);
      } else if (own.every((l) => heard.has(l))) {
        expect(lines, `seed ${seed} day ${ctx.day} ${id} ${node}`).toEqual([NOTHING_NEW]);
        if (s.openers.find((o) => o.node === node && holds(o.when, ctx))?.everyday) {
          for (const l of s.everyday) if (holds(l.when, ctx)) expect(heard.has(l.text.replaceAll('{name}', 'Ash')), `${id} had "${l.text}" left`).toBe(true);
        }
      }
    });
    expect(talks).toBeGreaterThan(100);
    expect(led).toBeGreaterThan(20);
  }
});

test('after a Reinstall each of them meets you again in other words, once; a New Game has the first words', () => {
  for (const id of ROSTER_START) {
    const s = SCRIPTS[id]!, heard = new Heard(), st = livePeople(newPeople());
    if (s.silent) continue; // Sol does not speak
    const first = openTalk(s, ctxOf(st, id, 3, 'day', heard));
    if (first?.kind !== 'talk') throw new Error(`${id} opens nothing`);
    heard.add(...first.view.lines);
    const second = openTalk(s, ctxOf(st, id, 3, 'day', heard));
    if (second?.kind !== 'talk') throw new Error(`${id} opens nothing`);
    expect(second.view.lines, id).toEqual([s.again]);
    expect(second.view.replies, id).toEqual(first.view.replies);
    heard.add(...second.view.lines);
    const third = openTalk(s, ctxOf(st, id, 3, 'day', heard));
    expect(third?.kind === 'talk' && third.view.lines, id).toEqual([NOTHING_NEW]);
    expect(third?.kind === 'talk' && third.view.replies, id).toEqual(first.view.replies); // a question can still be asked
    expect(openTalk(s, { ...ctxOf(st, id, 3, 'day', heard), heard: NOTHING_HEARD })).toEqual(first);
  }
});

test("a question answered in full is not offered again: Rook is not tired in the same words three days running (blind play, round 7)", () => {
  const s = SCRIPTS.rook!, heard = new Heard(), st = livePeople(newPeople()), asked = 'How are you holding up?';
  setFlag(st, 'met.rook', 1);
  setFlag(st, 'rook.rules', 1);
  st.trust.rook = 30;
  const texts = (day: number): string[] => {
    const o = openTalk(s, ctxOf(st, 'rook', day, 'day', heard));
    return o?.kind === 'talk' ? o.view.replies.map((r) => r.text) : [];
  };
  expect(texts(3)).toContain(asked);
  const talk = new TalkSession(s, ctxOf(st, 'rook', 3, 'day', heard), 0);
  talk.press(talk.view!.replies.findIndex((r) => r.text === asked), 99);
  heard.add(...talk.view!.lines);
  expect(texts(4)).not.toContain(asked);
  expect(texts(4).length).toBeGreaterThan(0); // there is always a way out of a talk
});
