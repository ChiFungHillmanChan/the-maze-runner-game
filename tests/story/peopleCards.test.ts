import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { cameFlag, keepOut, killNpc } from '../../src/people/lives';
import { scriptFor } from '../../src/people/lines/index';
import { applyTrust, livePeople, newPeople, setFlag, takeBowl, type PeopleState } from '../../src/people/state';
import { applyEffects, chooseReply, flagsNamed, offers, openTalk, type TalkCtx } from '../../src/people/talk';
import { doneFlag } from '../../src/people/tasks';
import { isMissionId, isPinId, MISSION_IDS, mission, personCard, type MissionId } from '../../src/story/ids';
import type { MissionCard } from '../../src/story/missionBoard';
import { rescueOutcome } from '../../src/story/missions';
import { wreckArrive } from '../../src/people/wrecks';
import { peopleCards, peopleCardsMemo } from '../../src/story/peopleCards';
import { HAUL_CARD, HAUL_CRATES, HAUL_IN, HAUL_STORE, haul } from '../../src/story/truck';

// The view-only request cards (spec 9.6; SP-6): the next step of each person's story, and the small daily asks. Each is
// read from what the talk system and the base already hold, and changes none of it.

const fresh = (): PeopleState => livePeople(newPeople());
const meet = (st: PeopleState, ...ids: NpcId[]): void => ids.forEach((id) => setFlag(st, `met.${id}`, 1));
const cardOf = (st: PeopleState, day: number, id: string): MissionCard | undefined => peopleCards(st, day).find((c) => c.id === id);
const idsOf = (st: PeopleState, day: number): string[] => peopleCards(st, day).map((c) => c.id);
const heard = (st: PeopleState, npc: NpcId, upTo: number, day = 1): void => {
  for (let n = 1; n <= upTo; n++) setFlag(st, `story.${npc}.${n}`, day);
};
const done = (st: PeopleState, day: number, ...ids: MissionId[]): void => ids.forEach((id) => setFlag(st, mission(id), day));

/** A talk's context by day as the game builds it (game/people), on every flag there is. */
const talkCtx = (st: PeopleState, npc: NpcId, day: number, at?: TalkCtx['at']): TalkCtx => ({
  npc, trust: st.trust[npc], day, act: st.story.act, phase: 'day', flags: st.story.flags, carrying: st.hands, meeting: false, dutyToday: false,
  name: null, rescue: rescueOutcome(st.story.flags), stores: st.stores, ...(at === undefined ? {} : { at }),
});

describe("the next step of a person's story", () => {
  test('with nobody met there is no card', () => {
    expect(peopleCards(fresh(), 2)).toEqual([]);
  });

  test('Juno, met and knowing you: her card names her, where she is, by when and the reward', () => {
    const st = fresh();
    meet(st, 'juno');
    st.trust.juno = 25;
    expect(cardOf(st, 2, 'story.juno')).toEqual({
      id: 'story.juno', kind: 'story', stars: 1, title: "Juno's story", what: 'Get to know Juno: there is something new to ask.',
      where: 'Juno, in the base', when: 'By day', who: 'Juno', reward: 'Trust', at: null,
    });
  });

  test('wary of you, she has nothing to tell yet: no card', () => {
    const st = fresh();
    meet(st, 'juno');
    expect(st.trust.juno).toBeLessThan(CONFIG.TRUST.levels[0]);
    expect(cardOf(st, 2, 'story.juno')).toBeUndefined();
  });

  test('the steps come in turn, each only when a talk would offer it, and none once the story is told', () => {
    const st = fresh();
    meet(st, 'juno');
    st.trust.juno = 25;
    heard(st, 'juno', 1);
    // Her second step takes the trust her first did: she brings it up herself.
    expect(cardOf(st, 2, 'story.juno')).toMatchObject({ title: "Juno's story", what: 'Juno has more to tell you. Go and talk.', reward: 'Trust' });
    // Her third takes more trust than she has in you yet.
    heard(st, 'juno', 2);
    expect(cardOf(st, 2, 'story.juno')).toBeUndefined();
    st.trust.juno = 50;
    expect(cardOf(st, 2, 'story.juno')).toBeDefined();
    heard(st, 'juno', 4);
    st.trust.juno = 100;
    expect(cardOf(st, 2, 'story.juno')).toBeUndefined();
  });

  test('a step that waits a day shows the morning after', () => {
    const st = fresh();
    meet(st, 'fen');
    st.trust.fen = 50;
    setFlag(st, 'fen.greeted', 1);
    heard(st, 'fen', 1, 4);
    expect(cardOf(st, 4, 'story.fen')).toBeUndefined();
    expect(cardOf(st, 5, 'story.fen')).toBeDefined();
  });

  test("Ewan's last step is heard at his bench, so the card says the workshop and carries its place", () => {
    const st = fresh();
    meet(st, 'ewan');
    st.trust.ewan = 80;
    setFlag(st, 'ewan.tools', 1);
    heard(st, 'ewan', 3);
    expect(cardOf(st, 3, 'story.ewan')).toMatchObject({ where: 'Ewan, at the workshop', at: 'workshop', when: 'By day' });
    expect(BASE_PROPS.some((p) => p.id === 'workshop')).toBe(true);
  });

  test('Sol says nothing until the rescue, and his story starts at its second step', () => {
    const st = fresh();
    meet(st, 'sol');
    expect(cardOf(st, 3, 'story.sol')).toBeUndefined();
    setFlag(st, 'rescue', 3);
    expect(cardOf(st, 3, 'story.sol')).toMatchObject({ who: 'Sol', what: 'Sol has more to tell you. Go and talk.' });
  });

  test('the dead have no card, nor a newcomer who has not come, nor someone kept out of the base today', () => {
    const st = fresh();
    meet(st, 'juno', 'ivo', 'tove');
    for (const id of ['juno', 'ivo', 'tove'] as const) st.trust[id] = 30;
    const whose = (day: number): string[] => [...new Set(idsOf(st, day).map((id) => id.slice(id.indexOf('.') + 1)))].sort();
    expect(whose(3)).toEqual(['ivo', 'juno']); // Tove has not come up yet
    setFlag(st, cameFlag('tove'), 3);
    expect(whose(3)).toEqual(['ivo', 'juno', 'tove']);
    keepOut(st, 'ivo', 3); // lost in the maze today (the rescue)
    expect(whose(3)).toEqual(['juno', 'tove']);
    expect(whose(4)).toEqual(['ivo', 'juno', 'tove']);
    killNpc(st, 'juno', 4);
    expect(whose(5)).toEqual(['ivo', 'tove']);
  });

  test('story cards come in cast order, before the daily asks', () => {
    const st = fresh();
    meet(st, 'bram', 'rook', 'juno');
    for (const id of ['bram', 'rook', 'juno'] as const) st.trust[id] = 30;
    // Rook's next talk is the dusk count until it is told: his story is not ready to be heard before it.
    expect(idsOf(st, 2)).toEqual(['story.juno', 'story.bram', 'bowl.rook', 'herbs.juno']);
    setFlag(st, 'rook.rules', 1);
    expect(idsOf(st, 2)).toEqual(['story.rook', 'story.juno', 'story.bram', 'bowl.rook', 'herbs.juno']);
  });

  test('a card is there exactly when a talk by day reaches the step, and that talk, played, sets it', () => {
    let cards = 0;
    for (const d of CAST) {
      const npc = d.id, script = scriptFor(npc);
      const places = [undefined, 'workshop', 'pen'] as const;
      for (const trust of [0, 30, 55, 80]) for (const act of [1, 3] as const) for (const said of [false, true]) for (let told = 0; told <= 4; told++) for (const day of [2, 9]) {
        const st = fresh();
        meet(st, npc);
        if (d.arrivesOn !== undefined) setFlag(st, cameFlag(npc), 1); // a newcomer, come to the base
        st.trust[npc] = trust;
        st.story.act = act;
        // Everything this person says only once is said (`said`), or none of it.
        if (said) for (const f of flagsNamed(script)) if (!f.startsWith('story.') && !f.startsWith('dead.')) setFlag(st, f, 1);
        for (const f of flagsNamed(script)) {
          const step = /^story\.[a-z]+\.(\d)$/.exec(f);
          if (step && Number(step[1]) <= told) setFlag(st, f, 1);
        }
        const card = cardOf(st, day, `story.${npc}`);
        const next = [1, 2, 3, 4].map((n) => `story.${npc}.${n}`).find((f) => flagsNamed(script).includes(f) && !Object.hasOwn(st.story.flags, f));
        const at = next === undefined ? undefined : places.find((p) => offers(script, talkCtx(st, npc, day, p), { flag: next }) !== null);
        const reached = next !== undefined && places.some((p) => offers(script, talkCtx(st, npc, day, p), { flag: next }) !== null);
        const label = `${npc} trust ${trust} act ${act} said ${said} told ${told} day ${day}`;
        expect(card !== undefined, label).toBe(reached);
        if (!card || next === undefined) continue;
        cards++;
        // Played through the talk engine, on the replies it names, the step is set: the card never lies.
        const ctx = talkCtx(st, npc, day, at);
        const opened = openTalk(script, ctx);
        if (opened?.kind !== 'talk') throw new Error(`${label}: no talk opens`);
        let view: typeof opened.view | null = opened.view;
        for (const index of offers(script, ctx, { flag: next })!) {
          const r = chooseReply(script, view!, index, talkCtx(st, npc, day, at));
          applyEffects(st, npc, r.effects, day);
          view = r.view;
        }
        expect(Object.hasOwn(st.story.flags, next), label).toBe(true);
      }
    }
    expect(cards).toBeGreaterThan(200);
  });
});

describe('the small daily asks', () => {
  test('herbs for Juno: the person, the thing, the place and the reward, each day until the herbs are brought', () => {
    const st = fresh();
    expect(cardOf(st, 2, 'herbs.juno')).toBeUndefined(); // not met yet
    meet(st, 'juno');
    expect(cardOf(st, 2, 'herbs.juno')).toEqual({
      id: 'herbs.juno', kind: 'daily', stars: 1, title: 'Herbs for Juno',
      what: "Pick the herbs in the bed behind Juno's house, and carry them to the healer's door.",
      where: "The herb bed, behind the healer's", when: 'Today', who: 'Juno', reward: 'Trust', at: 'herbBed',
    });
    setFlag(st, doneFlag('heal.herbs'), 2);
    expect(cardOf(st, 2, 'herbs.juno')).toBeUndefined();
    expect(cardOf(st, 3, 'herbs.juno')).toBeDefined();
  });

  test('resin for Ewan: from the whisperers on, while the stores lack a brand\'s resin, until the day\'s tree is tapped', () => {
    const st = fresh();
    meet(st, 'ewan');
    expect(cardOf(st, 9, 'resin.ewan')).toBeUndefined();
    done(st, 8, 'whisper');
    const { resin, logs } = CONFIG.FIRE;
    expect(cardOf(st, 9, 'resin.ewan')).toEqual({
      id: 'resin.ewan', kind: 'daily', stars: 1, title: 'Resin for Ewan',
      what: "Tap the day's resin tree at the forest edge, and carry the resin to the workbench.",
      where: 'The forest edge, then the workbench', when: 'Today', who: 'Ewan',
      reward: `A firebrand from Ewan, for ${resin} resin and ${logs} logs`, at: null,
    });
    setFlag(st, doneFlag('wood.resin'), 9);
    expect(cardOf(st, 9, 'resin.ewan')).toBeUndefined();
    expect(cardOf(st, 10, 'resin.ewan')).toBeDefined();
    st.stores.resin = resin;
    expect(cardOf(st, 10, 'resin.ewan')).toBeUndefined();
    st.stores.resin = resin - 1;
    expect(cardOf(st, 10, 'resin.ewan')).toBeDefined();
  });

  test('a bowl for someone: whoever you have met trusts you least, while there is a meal to bring, once a day', () => {
    const st = fresh();
    expect(idsOf(st, 2).filter((id) => id.startsWith('bowl.'))).toEqual([]); // nobody met
    meet(st, 'rook', 'fen', 'sol');
    // Sol takes no bowl; of Rook and Fen, Fen trusts you least.
    expect(st.trust.sol).toBe(st.trust.fen);
    expect(cardOf(st, 2, 'bowl.fen')).toEqual({
      id: 'bowl.fen', kind: 'daily', stars: 1, title: 'A bowl for Fen', what: 'Take a bowl from the serving table and bring it to Fen.',
      where: 'The serving table, at the cookhouse', when: 'Today', who: 'Fen', reward: 'Trust', at: 'cookhouse',
    });
    expect(idsOf(st, 2).filter((id) => id.startsWith('bowl.'))).toEqual(['bowl.fen']);
    // In your hands: the card says who it is for.
    takeBowl(st);
    expect(st.hands).toBe('meal');
    expect(cardOf(st, 2, 'bowl.fen')?.what).toBe('You have a bowl in your hands. Bring it to Fen.');
    // The last meal is in your hands: the card stays.
    st.stores.meals = 0;
    expect(cardOf(st, 2, 'bowl.fen')).toBeDefined();
    // Given: one bowl's ask a day, whoever had it.
    st.hands = null;
    applyTrust(st, 'rook', 'meal', 2);
    st.stores.meals = 3;
    expect(idsOf(st, 2).filter((id) => id.startsWith('bowl.'))).toEqual([]);
    expect(idsOf(st, 3).filter((id) => id.startsWith('bowl.'))).toEqual(['bowl.fen']);
    // Nothing in the stores and nothing in hand: nothing to bring.
    st.stores.meals = 0;
    expect(idsOf(st, 3).filter((id) => id.startsWith('bowl.'))).toEqual([]);
  });

  test('every ask is for what the base already makes: a place that is a prop of the base, or none where there are two', () => {
    const st = fresh();
    meet(st, 'juno', 'ewan', 'fen');
    done(st, 8, 'whisper');
    const asks = peopleCards(st, 9).filter((c) => c.kind === 'daily');
    expect(asks.map((c) => [c.id, c.at])).toEqual([['bowl.fen', 'cookhouse'], ['herbs.juno', 'herbBed'], ['resin.ewan', null]]);
    for (const c of asks) if (c.at !== null) expect(BASE_PROPS.some((p) => p.id === c.at), c.id).toBe(true);
  });

  // SP-7: the truck's job. Spec 11.2: "What it is for: hauling wrecks back to build with, carrying stores".
  describe("the wreck's stores, Lio's", () => {
    const WRECK = 7;
    const TP = { day: WRECK, phase: 'day', t: 100 } as const;
    /** A wreck day with Lio met, the truck mended two days back, and the wreck's stores come in. */
    function wreckDay(): PeopleState {
      const st = fresh();
      meet(st, 'lio');
      done(st, WRECK - 2, 'truck');
      expect(wreckArrive(st, WRECK)).toBe(true);
      return st;
    }

    test('on a wreck day once she runs: whose it is, the thing, the yard, by when and the reward; last of the asks', () => {
      const st = wreckDay();
      expect(cardOf(st, WRECK, HAUL_CARD)).toEqual({
        id: 'haul.lio', kind: 'daily', stars: 1, title: "The wreck's stores",
        what: "Ask Lio to drive you to the wreck's crates in the yard and load them, then take them to the store by the cookhouse.",
        where: 'The crates in the yard, then the store by the cookhouse', when: 'Today, before dusk', who: 'Lio',
        reward: 'One more of each thing the wreck brought, and trust with Lio and Rook', at: 'cage',
      });
      expect(idsOf(st, WRECK).at(-1)).toBe(HAUL_CARD);
      expect(isPinId(HAUL_CARD)).toBe(true);
      expect(isMissionId(HAUL_CARD)).toBe(false);
      // Taught to drive, the card says so.
      done(st, WRECK - 1, 'drivelesson');
      expect(cardOf(st, WRECK, HAUL_CARD)!.what).toBe("Drive the truck to the wreck's crates in the yard and load them, then take them to the store by the cookhouse.");
    });

    test('it follows the job: loaded, it sends you to the store; unloaded, it is gone', () => {
      const st = wreckDay();
      expect(haul(st, TP, HAUL_CRATES)).toBe('load');
      expect(cardOf(st, WRECK, HAUL_CARD)).toMatchObject({
        what: 'The crates are on the truck. Take them to the store by the cookhouse and unload them there.',
        where: 'The store, by the cookhouse', at: 'cookhouse',
      });
      expect(haul(st, TP, HAUL_STORE)).toBe('unload');
      expect(cardOf(st, WRECK, HAUL_CARD)).toBeUndefined();
    });

    test('it clears at dusk, when the crates are carried in by hand', () => {
      const st = wreckDay();
      expect(cardOf(st, WRECK, HAUL_CARD)).toBeDefined();
      setFlag(st, HAUL_IN, WRECK); // the truck beat's mark at dusk (tests/story/truckHaul.test.ts)
      expect(cardOf(st, WRECK, HAUL_CARD)).toBeUndefined();
    });

    test('no card with nothing to haul, nothing to haul with, or nobody to drive her', () => {
      // Before the day's wreck has come in, on a day none comes, and the day after one.
      const early = fresh();
      meet(early, 'lio');
      done(early, WRECK - 2, 'truck');
      expect(cardOf(early, WRECK, HAUL_CARD)).toBeUndefined();
      expect(cardOf(early, WRECK + 1, HAUL_CARD)).toBeUndefined();
      expect(cardOf(wreckDay(), WRECK + 1, HAUL_CARD)).toBeUndefined();
      // The truck not mended, or mended only today.
      const broken = fresh();
      meet(broken, 'lio');
      wreckArrive(broken, WRECK);
      expect(cardOf(broken, WRECK, HAUL_CARD)).toBeUndefined();
      done(broken, WRECK, 'truck');
      expect(cardOf(broken, WRECK, HAUL_CARD)).toBeUndefined();
      // The ask is Lio's: kept out of the base today, or dead, he asks for nothing (even of someone who can drive her).
      const alone = wreckDay();
      meet(alone, 'rook');
      keepOut(alone, 'lio', WRECK);
      expect(cardOf(alone, WRECK, HAUL_CARD)).toBeUndefined();
      const gone = wreckDay();
      meet(gone, 'rook');
      done(gone, WRECK - 1, 'drivelesson');
      killNpc(gone, 'lio', WRECK);
      expect(cardOf(gone, WRECK, HAUL_CARD)).toBeUndefined();
    });

    test('the memo sees the job move', () => {
      const st = wreckDay();
      const cards = peopleCardsMemo();
      expect(cards(st, WRECK).some((c) => c.id === HAUL_CARD)).toBe(true);
      haul(st, TP, HAUL_CRATES);
      expect(cards(st, WRECK).find((c) => c.id === HAUL_CARD)!.at).toBe('cookhouse');
      haul(st, TP, HAUL_STORE);
      expect(cards(st, WRECK).some((c) => c.id === HAUL_CARD)).toBe(false);
    });
  });
});

describe('view-only', () => {
  /** A base well into the story: everyone met, trust high, some steps heard, the whisperers done. */
  function late(): PeopleState {
    const st = fresh();
    for (const d of CAST) {
      meet(st, d.id);
      st.trust[d.id] = 60;
      heard(st, d.id, 1);
    }
    st.story.act = 3;
    done(st, 8, ...MISSION_IDS.slice(0, MISSION_IDS.indexOf('whisper') + 1));
    setFlag(st, 'rescue', 8);
    return st;
  }

  test('reading the cards changes nothing the talk system or the base holds', () => {
    const st = late();
    const before = JSON.stringify(st);
    const cards = peopleCards(st, 12);
    expect(cards.length).toBeGreaterThan(5);
    peopleCards(st, 12);
    expect(JSON.stringify(st)).toBe(before);
  });

  test('no card is a mission: its id names what it is for and whose it is, and it can be pinned', () => {
    for (const c of peopleCards(late(), 12)) {
      expect(isMissionId(c.id), c.id).toBe(false);
      expect(isPinId(c.id), c.id).toBe(true);
      const of = personCard(c.id)!;
      expect(c.who, c.id).toBe(npcDef(of.npc).name);
      expect(c.kind, c.id).toBe(of.kind === 'story' ? 'story' : 'daily');
      // No vague card: what, where, by when, who and the reward.
      for (const text of [c.title, c.what, c.where, c.when, c.who, c.reward]) expect(text, c.id).toBeTruthy();
    }
    expect(MISSION_IDS.length).toBe(48);
    expect(personCard('rescue')).toBeNull();
    expect(personCard('story.nobody')).toBeNull();
    expect(personCard('truck.lio')).toBeNull();
    expect(isPinId('rescue')).toBe(true);
    expect(isPinId('rest')).toBe(false);
  });
});

describe('peopleCardsMemo', () => {
  test('the same list until something the cards read changes', () => {
    const st = fresh();
    meet(st, 'juno', 'rook');
    st.trust.juno = 25;
    const cards = peopleCardsMemo();
    const first = cards(st, 2);
    expect(first).toEqual(peopleCards(st, 2));
    expect(cards(st, 2)).toBe(first);
    // A flag, trust, the stores, the hands, the day's trust log and the day each make it afresh.
    const changes: [string, () => number][] = [
      ['a flag', () => (setFlag(st, 'story.juno.1', 2), 2)],
      ['trust', () => ((st.trust.rook = 55), 2)],
      ['the stores', () => ((st.stores.meals = 0), 2)],
      ['the stores back', () => ((st.stores.meals = 2), 2)],
      ['the hands', () => (takeBowl(st), 2)],
      ['a bowl given', () => ((st.hands = null), applyTrust(st, 'rook', 'meal', 2), 2)],
      ['the act', () => ((st.story.act = 2), 2)],
      ['the day', () => 3],
    ];
    let last = first;
    for (const [what, change] of changes) {
      const day = change();
      const next = cards(st, day);
      expect(next, what).not.toBe(last);
      expect(next, what).toEqual(peopleCards(st, day));
      expect(cards(st, day), what).toBe(next);
      last = next;
    }
  });
});
