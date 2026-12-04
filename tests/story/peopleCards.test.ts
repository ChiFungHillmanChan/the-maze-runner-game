import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { arrived, cameFlag, keepOut, killNpc } from '../../src/people/lives';
import { scriptFor } from '../../src/people/lines/index';
import { applyTrust, livePeople, newPeople, setFlag, takeBowl, type PeopleState } from '../../src/people/state';
import { applyEffects, chooseReply, flagsNamed, offers, openTalk, type TalkCtx } from '../../src/people/talk';
import { doneFlag } from '../../src/people/tasks';
import { BOWL_CARD, isMissionId, isPinId, MISSION_IDS, mission, personCard, readPinId, type MissionId } from '../../src/story/ids';
import type { MissionCard } from '../../src/story/missionBoard';
import { rescueOutcome } from '../../src/story/missions';
import { wreckArrive } from '../../src/people/wrecks';
import { CARDS_EVERY_S, cardPerson, peopleCards, peopleCardsMemo } from '../../src/story/peopleCards';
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
/** Whether `npc` has come to the base by `day` (a newcomer comes on their day). */
const arrivedBy = (st: PeopleState, npc: NpcId, day: number): boolean => arrived(st, npc, day);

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
    const whose = (day: number): string[] => [...new Set(peopleCards(st, day).map((c) => cardPerson(c)!))].sort(); // the bowl's id names nobody (NF-7)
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
    // Rook's next talk is the dusk count until it is told: his story is not ready to be heard before it, and that talk
    // takes no bowl, so the bowl is for the next of them (NF-6).
    expect(idsOf(st, 2)).toEqual(['story.juno', 'story.bram', 'bowl.any', 'herbs.juno']);
    expect(cardOf(st, 2, 'bowl.any')?.who).toBe('Juno');
    setFlag(st, 'rook.rules', 1);
    expect(idsOf(st, 2)).toEqual(['story.rook', 'story.juno', 'story.bram', 'bowl.any', 'herbs.juno']);
    expect(cardOf(st, 2, 'bowl.any')?.who).toBe('Rook');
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
    expect(cardOf(st, 2, 'bowl.any')).toEqual({
      id: 'bowl.any', kind: 'daily', stars: 1, title: 'A bowl for Fen', what: 'Take a bowl from the serving table and bring it to Fen.',
      where: 'The serving table, at the cookhouse', when: 'Today', who: 'Fen', reward: 'Trust', at: 'cookhouse',
    });
    expect(idsOf(st, 2).filter((id) => id.startsWith('bowl.'))).toEqual(['bowl.any']);
    // In your hands: the card says who it is for.
    takeBowl(st);
    expect(st.hands).toBe('meal');
    expect(cardOf(st, 2, 'bowl.any')?.what).toBe('You have a bowl in your hands. Bring it to Fen.');
    // The last meal is in your hands: the card stays.
    st.stores.meals = 0;
    expect(cardOf(st, 2, 'bowl.any')).toBeDefined();
    // Given: one bowl's ask a day, whoever had it.
    st.hands = null;
    applyTrust(st, 'rook', 'meal', 2);
    st.stores.meals = 3;
    expect(idsOf(st, 2).filter((id) => id.startsWith('bowl.'))).toEqual([]);
    expect(idsOf(st, 3).filter((id) => id.startsWith('bowl.'))).toEqual(['bowl.any']);
    // Nothing in the stores and nothing in hand: nothing to bring.
    st.stores.meals = 0;
    expect(idsOf(st, 3).filter((id) => id.startsWith('bowl.'))).toEqual([]);
  });

  /** Whether `npc`'s talk by day, opened with a bowl in your hands, has the reply that hands it over (the talk engine's own walk). */
  const takes = (st: PeopleState, npc: NpcId, day: number): boolean =>
    offers(scriptFor(npc), { ...talkCtx(st, npc, day), carrying: 'meal' }, { giveMeal: true }) !== null;
  const bowlFor = (st: PeopleState, day: number): string | null => peopleCards(st, day).find((c) => c.id.startsWith('bowl.'))?.who ?? null;

  test('the bowl is for someone whose talk takes it now (NF-6): in the days after Ivo was left Oren says his piece and no more, so the card names the next person', () => {
    const st = fresh();
    meet(st, 'oren', 'rook');
    setFlag(st, 'rook.rules', 1); // Rook has told the rules, so his talk is his everyday one
    st.trust.oren = 0;
    st.trust.rook = 30;
    // An ordinary day: Oren trusts you least, and his talk takes a bowl.
    expect(takes(st, 'oren', 5)).toBe(true);
    expect(bowlFor(st, 5)).toBe('Oren');
    // You left Ivo: for two days Oren's talk opens on that, and none of its replies is the bowl's.
    setFlag(st, 'rescue.left', 5);
    for (const day of [5, 6]) {
      expect(takes(st, 'oren', day), `day ${day}`).toBe(false);
      expect(takes(st, 'rook', day), `day ${day}`).toBe(true);
      expect(bowlFor(st, day), `day ${day}`).toBe('Rook');
    }
    // Rook lost too: nobody about takes a bowl, so there is no card to send you with one.
    killNpc(st, 'rook', 5);
    expect(bowlFor(st, 6)).toBeNull();
    // Once he has said it, Oren's ordinary talk is back, and the bowl is his again.
    const back = [7, 8, 9].find((day) => takes(st, 'oren', day))!;
    expect(back).toBeDefined();
    expect(bowlFor(st, back)).toBe('Oren');
  });

  test('whoever the bowl card names, their talk hands the bowl over, through every day of a long game (NF-6)', () => {
    const st = fresh();
    for (const d of CAST) {
      meet(st, d.id);
      if (d.arrivesOn !== undefined) setFlag(st, cameFlag(d.id), d.arrivesOn);
    }
    let cards = 0;
    for (let day = 1; day <= 40; day++) {
      // The story moves on as the days do: a name, the test, Ivo left, trust drifting apart.
      if (day === 2) setFlag(st, 'name', 2);
      if (day === 3) setFlag(st, 'test.fast', 3);
      if (day === 6) setFlag(st, 'rescue.left', 6);
      st.story.act = day < 10 ? 1 : day < 20 ? 2 : day < 30 ? 3 : 4;
      for (const [i, d] of CAST.entries()) st.trust[d.id] = (day * 7 + i * 13) % 80;
      const who = bowlFor(st, day);
      if (who === null) continue;
      cards++;
      const npc = CAST.find((d) => d.name === who)!.id;
      expect(takes(st, npc, day), `day ${day}: ${who}`).toBe(true);
      // And nobody who trusts you less would take it.
      for (const d of CAST) if (st.trust[d.id] < st.trust[npc]) expect(takes(st, d.id, day) && arrivedBy(st, d.id, day), `day ${day}: ${d.name} before ${who}`).toBe(false);
    }
    expect(cards).toBeGreaterThan(30);
  });

  test("the bowl's card has one id whoever it is for, so a pin on it holds when trust shifts (NF-7); its text and its person follow the trust", () => {
    const st = fresh();
    meet(st, 'rook', 'fen');
    setFlag(st, 'rook.rules', 1);
    st.trust.rook = 30;
    st.trust.fen = 10;
    const bowl = (): MissionCard => cardOf(st, 2, BOWL_CARD)!;
    expect(BOWL_CARD).toBe('bowl.any');
    expect([bowl().id, bowl().title, bowl().who, cardPerson(bowl())]).toEqual(['bowl.any', 'A bowl for Fen', 'Fen', 'fen']);
    // Fen comes to trust you more than Rook does, by anything else you did: the same card, for Rook now.
    st.trust.fen = 45;
    expect([bowl().id, bowl().title, bowl().who, cardPerson(bowl())]).toEqual(['bowl.any', 'A bowl for Rook', 'Rook', 'rook']);
    expect(bowl().what).toBe('Take a bowl from the serving table and bring it to Rook.');
    expect(idsOf(st, 2).filter((id) => id.startsWith('bowl.'))).toEqual(['bowl.any']);
    // The id is a pin's, and says what the card is for, not whose it is.
    expect(isPinId(BOWL_CARD)).toBe(true);
    expect(personCard(BOWL_CARD)).toEqual({ kind: 'bowl', npc: null });
    // The id of before, one for each person, is no card's now; a save pinned on one reads as the bowl's card.
    expect([isPinId('bowl.fen'), personCard('bowl.fen')]).toEqual([false, null]);
    expect([readPinId('bowl.fen'), readPinId('bowl.rook'), readPinId('bowl.any')]).toEqual(['bowl.any', 'bowl.any', 'bowl.any']);
    expect([readPinId('bowl.nobody'), readPinId('bowl.'), readPinId('bowl'), readPinId(7), readPinId(null)]).toEqual([null, null, null, null, null]);
    expect([readPinId('rescue'), readPinId('story.juno'), readPinId('story.nobody')]).toEqual(['rescue', 'story.juno', null]);
    // A card names its person for the pin's arrow; a card that names nobody of the cast has none.
    expect(cardPerson(null)).toBeNull();
    expect(cardPerson({ ...bowl(), who: null })).toBeNull();
    expect(cardPerson({ ...bowl(), who: 'Nobody' })).toBeNull();
    expect(new Set(CAST.map((d) => d.name)).size).toBe(CAST.length); // a name is one person's
  });

  test('every ask is for what the base already makes: a place that is a prop of the base, or none where there are two', () => {
    const st = fresh();
    meet(st, 'juno', 'ewan', 'fen');
    done(st, 8, 'whisper');
    const asks = peopleCards(st, 9).filter((c) => c.kind === 'daily');
    expect(asks.map((c) => [c.id, c.at])).toEqual([['bowl.any', 'cookhouse'], ['herbs.juno', 'herbBed'], ['resin.ewan', null]]);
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
      // Whose it is: in the id, but for the bowl, which names its person in its text alone (NF-7).
      expect(of.npc === null, c.id).toBe(of.kind === 'bowl');
      expect(c.who, c.id).toBe(npcDef(of.npc ?? cardPerson(c)!).name);
      expect(c.kind, c.id).toBe(of.kind === 'story' ? 'story' : 'daily');
      // No vague card: what, where, by when, who and the reward.
      for (const text of [c.title, c.what, c.where, c.when, c.who, c.reward]) expect(text, c.id).toBeTruthy();
    }
    expect(MISSION_IDS.length).toBe(46);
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

  test('the check a step makes is numbers, compared as numbers: no string, array, object or closure is made for it, and the every-step part does not walk the flags (NF-8)', () => {
    const src = readFileSync('src/story/peopleCards.ts', 'utf8');
    const codeOf = (head: string): string => {
      const from = src.indexOf(head);
      expect(from, head).toBeGreaterThan(0);
      return src.slice(from, src.indexOf('\n}\n', from)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    };
    // What a step always reads: the day, the act, the hands, the day's bowl, trust and the stores. Never the flags.
    const hand = codeOf('function atHand(st: PeopleState, day: number): number {');
    for (const read of ['day', '.act', '.hands', '.today', '.trust', 'seeds', 'crops', 'meals', 'logs', 'resin', 'herbs', 'cloth', 'Math.imul(']) {
      expect(hand, read).toContain(read);
    }
    expect(hand).not.toMatch(/flags|\bin\s/);
    // The walk over the flags, a few times a second: every name and day, and their count.
    const walk = codeOf("function flagsFold(flags: PeopleState['story']['flags']): number {");
    for (const read of ['const f in flags', 'charCodeAt(', 'flags[f]', 'count', 'Math.imul(']) expect(walk, read).toContain(read);
    for (const code of [hand, walk]) {
      // No text built (a template, a joined or added string), nothing listed or wrapped, no function made, no iterator asked for.
      expect(code).not.toMatch(/`|\+=?\s*['"]|['"]\s*\+|\bString\(|\.(?:toString|join|concat|some|every|map|filter|find|forEach|reduce|slice|keys|values|entries)\(/);
      expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\.\.\.|\bObject\.|\bArray\s*[.(]|\bof\s/);
      expect(code).not.toMatch(/[=(,:?]\s*\[|[=(,:?]\s*\{|\breturn\s*[[{]/);
    }
    // And the memo keeps numbers to compare them with.
    const memo = src.slice(src.indexOf('export function peopleCardsMemo('));
    expect(memo).toMatch(/let hand = 0, walked = 0, since = 0\b/);
    expect(memo).not.toMatch(/= ''/);
  });

  /** `st` with 200 flags more, as a long game has, and a count of the walks over its flags (a for…in asks for the keys once). */
  const counted = (st: PeopleState): { walks: () => number; reset: () => void } => {
    for (let i = 0; i < 200; i++) setFlag(st, `seen.thing.${i}`, 1 + (i % 5));
    let walks = 0;
    st.story.flags = new Proxy(st.story.flags, { ownKeys: (t) => (walks++, Reflect.ownKeys(t)) });
    return { walks: () => walks, reset: () => void (walks = 0) };
  };
  const STEP = 1 / 60;

  test('asked every step, the memo walks the flags about four times a second, and on the steps between it hands back the cards it has (NF-8)', () => {
    const st = fresh();
    meet(st, 'juno', 'rook', 'fen');
    const flags = counted(st);
    const cards = peopleCardsMemo();
    const first = cards(st, 4, STEP);
    expect(first).toEqual(peopleCards(st, 4));
    expect(flags.walks()).toBe(1); // the first ask reads everything
    flags.reset();
    // Ten seconds of steps with nothing changed: the same list each time, and the flags walked 40 times, not 600.
    for (let i = 0; i < 600; i++) expect(cards(st, 4, STEP)).toBe(first);
    expect(CARDS_EVERY_S).toBe(0.25);
    expect(flags.walks()).toBeGreaterThanOrEqual(36);
    expect(flags.walks()).toBeLessThanOrEqual(40);
    // A slow machine's steps (10 a second) walk no more often than a fast one's; a step that brings no time, never.
    flags.reset();
    for (let i = 0; i < 100; i++) cards(st, 4, 0.1);
    expect(flags.walks()).toBeLessThanOrEqual(40);
    flags.reset();
    for (let i = 0; i < 100; i++) expect(cards(st, 4, 0)).toBe(first);
    expect(flags.walks()).toBe(0);
    // An ask that brings no step's time (the board read at the duty board) reads everything, each time.
    flags.reset();
    for (let i = 0; i < 3; i++) expect(cards(st, 4)).toBe(first);
    expect(flags.walks()).toBe(3);
  });

  test('a flag written shows within a quarter second, whenever in the quarter it is written; what is at hand shows at the next ask (NF-8)', () => {
    // Whatever the memo's clock says when the flag is written: at most 15 steps of a sixtieth later the cards have it.
    for (let offset = 0; offset < 16; offset++) {
      const st = fresh();
      meet(st, 'juno', 'rook', 'fen');
      st.trust.juno = 25;
      const flags = counted(st);
      const cards = peopleCardsMemo();
      const before = cards(st, 4, STEP);
      for (let i = 0; i < offset; i++) cards(st, 4, STEP);
      setFlag(st, 'story.juno.1', 4);
      let steps = 1;
      while (cards(st, 4, STEP) === before && steps < 100) steps++;
      expect(steps, `written ${offset} steps into the quarter`).toBeLessThanOrEqual(15);
      expect(steps * STEP).toBeLessThanOrEqual(CARDS_EVERY_S + 1e-9);
      expect(cards(st, 4, STEP)).toEqual(peopleCards(st, 4));
      // And an ask that brings no step's time has it at once.
      setFlag(st, 'story.juno.2', 4);
      expect(cards(st, 4)).toEqual(peopleCards(st, 4));
      expect(flags.walks()).toBeGreaterThan(1);
    }
    // What is at hand is read every step, so it shows at the very next one, and the flags are walked with it.
    const st = fresh();
    for (const d of CAST) meet(st, d.id);
    const flags = counted(st);
    const cards = peopleCardsMemo();
    let last = cards(st, 4, STEP), day = 4;
    const atOnce = (what: string, change: () => void): void => {
      cards(st, day, STEP); // a step into the quarter, nothing changed
      flags.reset();
      change();
      const next = cards(st, day, STEP);
      expect(next, what).not.toBe(last);
      expect(next, what).toEqual(peopleCards(st, day));
      expect(flags.walks(), what).toBe(1);
      expect(cards(st, day, STEP), what).toBe(next);
      last = next;
    };
    atOnce('the day', () => void (day = 5));
    atOnce('the act', () => void (st.story.act = 2));
    atOnce('the hands', () => void takeBowl(st));
    atOnce('a bowl given', () => ((st.hands = null), applyTrust(st, 'rook', 'meal', 5)));
    atOnce('trust', () => void (st.trust.juno += 1));
    atOnce('the stores', () => void (st.stores.resin += 1));
    // A flag written in the same step as one of them is read with it.
    atOnce('trust, and a flag with it', () => ((st.trust.rook += 10), setFlag(st, 'rook.rules', 5)));
  });

  test('any one thing the cards read makes the list afresh, each store and each person\'s trust by itself, and two values changing places too (NF-8)', () => {
    const st = fresh();
    for (const d of CAST) meet(st, d.id);
    const cards = peopleCardsMemo();
    let last = cards(st, 4);
    const afresh = (what: string, day = 4): void => {
      const next = cards(st, day);
      expect(next, what).not.toBe(last);
      expect(next, what).toEqual(peopleCards(st, day));
      expect(cards(st, day), what).toBe(next);
      last = next;
    };
    for (const k of Object.keys(st.stores) as (keyof PeopleState['stores'])[]) {
      st.stores[k] += 1;
      afresh(`one more of ${k}`);
    }
    for (const d of CAST) {
      st.trust[d.id] += 1;
      afresh(`${d.name}'s trust`);
    }
    // Two people's trust changing places, and two stores': the same numbers, in other hands.
    st.trust.rook = 40;
    st.trust.juno = 10;
    afresh('trust set');
    [st.trust.rook, st.trust.juno] = [st.trust.juno, st.trust.rook];
    afresh('trust changing places');
    st.stores.logs = 7;
    st.stores.resin = 2;
    afresh('stores set');
    [st.stores.logs, st.stores.resin] = [st.stores.resin, st.stores.logs];
    afresh('stores changing places');
    // A flag set, set again on a later day, and taken off; two flags' days changing places.
    setFlag(st, 'rook.rules', 2);
    afresh('a flag');
    setFlag(st, 'rook.rules', 3);
    afresh("a flag's day");
    delete st.story.flags['rook.rules'];
    afresh('a flag taken off');
    setFlag(st, 'name', 2);
    setFlag(st, 'test.fast', 3);
    afresh('two flags');
    setFlag(st, 'name', 3);
    setFlag(st, 'test.fast', 2);
    afresh("two flags' days changing places");
    // A bowl given yesterday is not today's: the day's log counts on its own day only.
    applyTrust(st, 'rook', 'meal', 4);
    afresh('a bowl given today');
    afresh('the next day, the bowl being yesterday\'s', 5);
    // The act and the day changing places (act 2 on day 3, act 3 on day 2).
    st.story.act = 2;
    afresh('act 2, day 3', 3);
    st.story.act = 3;
    afresh('act 3, day 2', 2);
    // And nothing changed: the same list, however often it is asked.
    for (let i = 0; i < 50; i++) expect(cards(st, 2)).toBe(last);
  });
});
