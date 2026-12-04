import { CONFIG } from '../config';
import { BASE_PROPS } from '../core/baseLayout';
import { CAST, npcDef, type NpcId } from '../people/cast';
import { scriptFor } from '../people/lines/index';
import { arrived, isAlive, keptOut } from '../people/lives';
import type { PlaceId } from '../people/places';
import { CAGE_FLAG, type PeopleState } from '../people/state';
import { flagsNamed, offers, type Script, type TalkCtx } from '../people/talk';
import { doneFlag } from '../people/tasks';
import { BOWL_CARD, mission, personCardId } from './ids';
import type { MissionCard } from './missionBoard';
import { rescueOutcome } from './missions';
import { HAUL_CARD, HAUL_IN, HAUL_LOADED, canDrive, truckRuns } from './truck';

// The view-only request cards (spec 9.6; SP-6): the next step of each person's story, and the small daily asks (a bowl
// for someone, herbs for Juno, resin for Ewan, and on a wreck day the crates Lio would haul by truck, SP-7). Pure, and a
// reader only: every card is made from what the talk system and the base already hold (the people's state). None is a
// mission: the graph opens and completes nothing for one, nothing is picked up, and nothing here is written back, so the
// talks and the duties go on exactly as they did.

/** What a person's script says of their story and of a bowl: read once, at the first ask. */
interface Told {
  script: Script;
  /** Every flag the script reads or sets (talk flagsNamed): all of the story's flags a talk with them can turn on. */
  flags: readonly string[];
  /** The story steps its replies set (`story.<id>.<n>`, n from 1), in turn. */
  steps: readonly { flag: string; n: number }[];
  /** The places a condition of the script asks for: a step heard only there (Ewan's bench, Fen's pen). */
  places: readonly PlaceId[];
  /** Whether a reply of theirs takes a bowl (`giveMeal`). */
  bowl: boolean;
}

const TOLD = new Map<NpcId, Told>();

function told(npc: NpcId): Told {
  const known = TOLD.get(npc);
  if (known) return known;
  const script = scriptFor(npc), prefix = `story.${npc}.`;
  const steps = new Map<number, string>(), places = new Set<PlaceId>();
  let bowl = false;
  for (const o of script.openers) for (const p of o.when.at ?? []) places.add(p);
  for (const node of Object.values(script.nodes)) {
    for (const r of node.replies) {
      for (const p of r.when?.at ?? []) places.add(p);
      for (const e of r.effects ?? []) {
        if ('giveMeal' in e) bowl = true;
        if (!('flag' in e) || !e.flag.startsWith(prefix)) continue;
        const n = Number(e.flag.slice(prefix.length));
        if (Number.isInteger(n) && n >= 1) steps.set(n, e.flag);
      }
    }
  }
  const out: Told = {
    script, flags: flagsNamed(script), steps: [...steps].sort((a, b) => a[0] - b[0]).map(([n, flag]) => ({ flag, n })), places: [...places], bowl,
  };
  TOLD.set(npc, out);
  return out;
}

/** How a card says a step is heard at one place only. */
const AT_PLACE: Partial<Record<PlaceId, string>> = { workshop: 'at the workshop', pen: 'at the pen' };

const has = (st: PeopleState, flag: string): boolean => Object.hasOwn(st.story.flags, flag);

/** Whether `npc` is someone to go to on `day`: met, alive, come to the base, and not kept out of it today. */
const about = (st: PeopleState, npc: NpcId, day: number): boolean =>
  has(st, `met.${npc}`) && isAlive(st, npc) && arrived(st, npc, day) && !keptOut(st, npc, day);

/**
 * The talk with `npc` that would open on `day` by day, with `carrying` in your hands, as the talk system's own walk
 * (talk offers) reads it. Its flags are a copy of the ones the script names, so the walk sees exactly what a talk would
 * and leaves the story's flags alone.
 */
function byDay(st: PeopleState, npc: NpcId, day: number, rescue: TalkCtx['rescue'], carrying: TalkCtx['carrying']): TalkCtx {
  const flags: Record<string, number> = {};
  for (const f of told(npc).flags) if (has(st, f)) flags[f] = st.story.flags[f];
  return {
    npc, trust: st.trust[npc], day, act: st.story.act, phase: 'day', flags, carrying, meeting: false, dutyToday: false, name: null, rescue,
    stores: st.stores,
  };
}

/**
 * The next step of `npc`'s story, when it is ready to be heard: the first step their script sets that is not set yet,
 * and only while the talk system's own walk reaches the reply that sets it, from the talk that would open on `day` by
 * day with empty hands (byDay), anywhere or at a place the script asks for.
 */
function storyCard(st: PeopleState, npc: NpcId, day: number, rescue: TalkCtx['rescue']): MissionCard | null {
  const t = told(npc);
  const next = t.steps.find((s) => !has(st, s.flag));
  if (next === undefined) return null;
  const ctx = byDay(st, npc, day, rescue, null);
  const want = { flag: next.flag };
  let place: PlaceId | null = null;
  if (offers(t.script, ctx, want) === null) {
    place = t.places.find((p) => offers(t.script, { ...ctx, at: p }, want) !== null) ?? null;
    if (place === null) return null;
  }
  const name = npcDef(npc).name;
  return {
    id: personCardId('story', npc), kind: 'story', stars: 1, title: `${name}'s story`,
    what: next.n === 1 ? `Get to know ${name}: there is something new to ask.` : `${name} has more to tell you. Go and talk.`,
    where: `${name}, ${(place && AT_PLACE[place]) ?? 'in the base'}`, when: 'By day', who: name, reward: 'Trust',
    at: place !== null && BASE_PROPS.some((p) => p.id === place) ? place : null,
  };
}

/** The cast by name: a person's card names its person (`who`), and a name is one person's. */
const BY_NAME: ReadonlyMap<string, NpcId> = new Map(CAST.map((d) => [d.name, d.id]));

/**
 * Whom a person's card sends you to, for the pin's arrow: the person it names. The bowl's card has one id whoever it
 * is for (NF-7), so its person is read here and not from its id. Null for no card, or one that names nobody of the cast.
 */
export function cardPerson(card: MissionCard | null): NpcId | null {
  return (card?.who != null ? BY_NAME.get(card.who) : undefined) ?? null;
}

const daily = (id: MissionCard['id'], title: string, what: string, where: string, who: NpcId, reward: string, at: string | null): MissionCard => ({
  id, kind: 'daily', stars: 1, title, what, where, when: 'Today', who: npcDef(who).name, reward, at,
});

const BOWL = { giveMeal: true } as const;

/**
 * Whether `npc` would take a bowl today (NF-6): the talk that opens with one in your hands has the reply that hands it
 * over, as the talk system's own walk finds it, anywhere or at a place their script asks for. Not while their talk
 * opens on something else with no such reply (Oren, in the days after Ivo was left).
 */
function takesBowl(st: PeopleState, npc: NpcId, day: number, rescue: TalkCtx['rescue']): boolean {
  const t = told(npc);
  if (!t.bowl) return false;
  const ctx = byDay(st, npc, day, rescue, 'meal');
  return offers(t.script, ctx, BOWL) !== null || t.places.some((p) => offers(t.script, { ...ctx, at: p }, BOWL) !== null);
}

/**
 * A bowl for someone: while there is a meal to bring (one in the stores, or the bowl already in your hands) and no bowl
 * has been given today (the day's trust log, `meal.<id>`), for whoever of `here` trusts you least among those who would
 * take one now (takesBowl), the first in cast order on a tie; no card when nobody would. One bowl's ask a day: given to
 * anyone, it is done until tomorrow. One card, with one id (BOWL_CARD) whoever it is for: its title and text name them.
 */
function bowlCard(st: PeopleState, day: number, here: readonly NpcId[], rescue: TalkCtx['rescue']): MissionCard | null {
  const inHands = st.hands === 'meal';
  if (!inHands && st.stores.meals < 1) return null;
  if (st.today.day === day && st.today.got.some((k) => k.startsWith('meal.'))) return null;
  // Least trust first (a sort keeps cast order on a tie), and the walk only as far as the first who takes it.
  const who = [...here].sort((a, b) => st.trust[a] - st.trust[b]).find((npc) => takesBowl(st, npc, day, rescue)) ?? null;
  if (who === null) return null;
  const name = npcDef(who).name;
  return daily(
    BOWL_CARD, `A bowl for ${name}`,
    inHands ? `You have a bowl in your hands. Bring it to ${name}.` : `Take a bowl from the serving table and bring it to ${name}.`,
    'The serving table, at the cookhouse', who, 'Trust', 'cookhouse',
  );
}

/** Herbs for Juno: each day until the herbs are picked and brought (the herb task's own flag, set to its day). */
function herbsCard(st: PeopleState, day: number): MissionCard | null {
  if (st.story.flags[doneFlag('heal.herbs')] === day) return null;
  return daily(
    personCardId('herbs', 'juno'), 'Herbs for Juno', "Pick the herbs in the bed behind Juno's house, and carry them to the healer's door.",
    "The herb bed, behind the healer's", 'juno', 'Trust', 'herbBed',
  );
}

/**
 * Resin for Ewan: once the whispers are heard (his fire, and Bram's word that he is asking after resin), while the
 * stores hold less resin than a firebrand takes, each day until the day's tree is tapped (the resin task's own flag).
 */
function resinCard(st: PeopleState, day: number): MissionCard | null {
  const { resin, logs } = CONFIG.FIRE;
  if (!has(st, mission('whisper')) || st.stores.resin >= resin || st.story.flags[doneFlag('wood.resin')] === day) return null;
  return daily(
    personCardId('resin', 'ewan'), 'Resin for Ewan', "Tap the day's resin tree at the forest edge, and carry the resin to the workbench.",
    'The forest edge, then the workbench', 'ewan', `A firebrand from Ewan, for ${resin} resin and ${logs} logs`, null,
  );
}

/**
 * The wreck's stores, Lio's (SP-7; spec 11.2, "hauling wrecks back to build with, carrying stores"): on a day whose
 * wreck has come in (its crates stand in the yard), while the truck runs and the crates are not in yet (story/truck
 * HAUL_IN: set down at the store, or carried in by hand at dusk). It says who drives, and once the crates are loaded it
 * sends you on to the store. The job is story/truck's and its Uses the truck's (game/truck): this only reads it.
 */
function haulCard(st: PeopleState, day: number): MissionCard | null {
  const flags = st.story.flags;
  if (flags[CAGE_FLAG] !== day || flags[HAUL_IN] === day || !truckRuns(flags, day)) return null;
  const loaded = flags[HAUL_LOADED] === day;
  const rest = "the wreck's crates in the yard and load them, then take them to the store by the cookhouse.";
  return {
    id: HAUL_CARD, kind: 'daily', stars: 1, title: "The wreck's stores",
    what: loaded ? 'The crates are on the truck. Take them to the store by the cookhouse and unload them there.'
      : canDrive(flags) ? `Drive the truck to ${rest}` : `Ask Lio to drive you to ${rest}`,
    where: loaded ? 'The store, by the cookhouse' : 'The crates in the yard, then the store by the cookhouse',
    when: 'Today, before dusk', who: npcDef('lio').name, reward: 'One more of each thing the wreck brought, and trust with Lio and Rook',
    at: loaded ? 'cookhouse' : 'cage',
  };
}

/**
 * The people's cards on `day`, in the order the board takes them after the graph's own requests (missionBoard): each
 * person's next story step in cast order, then the daily asks as spec 9.6 names them, the bowl, the herbs and the resin,
 * and last the wreck's stores. Only for people who are about: met, alive, in the base.
 */
export function peopleCards(st: PeopleState, day: number): MissionCard[] {
  const here = CAST.map((d) => d.id).filter((npc) => about(st, npc, day));
  if (here.length === 0) return [];
  const rescue = rescueOutcome(st.story.flags);
  const out: MissionCard[] = [];
  const add = (c: MissionCard | null): void => {
    if (c) out.push(c);
  };
  for (const npc of here) add(storyCard(st, npc, day, rescue));
  add(bowlCard(st, day, here, rescue));
  if (here.includes('juno')) add(herbsCard(st, day));
  if (here.includes('ewan')) add(resinCard(st, day));
  if (here.includes('lio')) add(haulCard(st, day));
  return out;
}

/** FNV-1a, 32 bits: where the fold starts, and what each value is multiplied in by. */
const FNV_START = 0x811c9dc5, FNV_PRIME = 0x01000193;

/** Fifteen sixtieths of a second add up to a hair under a quarter: the memo's clock is read with this much slack. */
const CLOCK_SLACK_S = 1e-6;

/** Everyone, in cast order: the fold reads their trust by index. */
const EVERYONE: readonly NpcId[] = CAST.map((d) => d.id);

/**
 * What peopleCards reads beside the flags, as one number (NF-8): the day, the act, the hands, whether a bowl was given
 * today, everyone's trust and the stores, each folded in turn into one FNV-1a hash. Asked every step, so it builds
 * nothing: no text, no list, no function. Each number is whole and under 2^30, so one of them changing by itself
 * always changes the result, which is kept to 30 bits: a small integer in every engine, never a boxed one.
 */
function atHand(st: PeopleState, day: number): number {
  const s = st.stores, trust = st.trust, hands = st.hands, got = st.today.got;
  let hash = Math.imul(FNV_START ^ day, FNV_PRIME);
  hash = Math.imul(hash ^ st.story.act, FNV_PRIME);
  if (hands === null) hash = Math.imul(hash, FNV_PRIME);
  else for (let i = 0; i < hands.length; i++) hash = Math.imul(hash ^ hands.charCodeAt(i), FNV_PRIME);
  let fed = 0;
  if (st.today.day === day) for (let i = 0; i < got.length; i++) if (got[i].startsWith('meal.')) fed = 1;
  hash = Math.imul(hash ^ fed, FNV_PRIME);
  for (let i = 0; i < EVERYONE.length; i++) hash = Math.imul(hash ^ trust[EVERYONE[i]], FNV_PRIME);
  hash = Math.imul(hash ^ s.seeds, FNV_PRIME);
  hash = Math.imul(hash ^ s.crops, FNV_PRIME);
  hash = Math.imul(hash ^ s.meals, FNV_PRIME);
  hash = Math.imul(hash ^ s.logs, FNV_PRIME);
  hash = Math.imul(hash ^ s.resin, FNV_PRIME);
  hash = Math.imul(hash ^ s.herbs, FNV_PRIME);
  hash = Math.imul(hash ^ s.cloth, FNV_PRIME);
  return hash & 0x3fffffff;
}

/**
 * The story's flags as one number: every name and day, and their count, folded as atHand folds. The fold builds
 * nothing, but the walk is not free: past a dozen flags the engine lists their names for it, some 16 bytes a flag
 * (3 KB for a long game's 200). So the memo walks them a few times a second, not every step (CARDS_EVERY_S).
 */
function flagsFold(flags: PeopleState['story']['flags']): number {
  let hash = FNV_START, count = 0;
  for (const f in flags) {
    for (let i = 0; i < f.length; i++) hash = Math.imul(hash ^ f.charCodeAt(i), FNV_PRIME);
    hash = Math.imul(hash ^ flags[f], FNV_PRIME);
    count++;
  }
  return Math.imul(hash ^ count, FNV_PRIME) & 0x3fffffff;
}

/** Seconds between two walks over the flags by a memo asked every step: a flag written is on a card within this. */
export const CARDS_EVERY_S = 0.25;

/**
 * peopleCards for a caller that asks every step (game/story): the same list until something the cards read changes,
 * so the talks are walked only then. What is at hand is read at every ask (atHand), and a change there shows at once.
 * The flags are walked (flagsFold) at the first ask, with any change at hand, and otherwise once `dt`, the seconds each
 * step's ask brings, have added up to CARDS_EVERY_S: on the steps between, the list it has is handed back with the
 * flags untouched. So a card is never more than CARDS_EVERY_S behind a flag written by itself. An ask with no `dt`
 * (a board read by hand, or a caller whose own state changed) walks them now.
 */
export function peopleCardsMemo(): (st: PeopleState, day: number, dt?: number) => readonly MissionCard[] {
  let hand = 0, walked = 0, since = 0, cards: readonly MissionCard[] | null = null;
  return (st, day, dt) => {
    const now = atHand(st, day);
    if (cards !== null && now === hand && dt !== undefined) {
      since += dt;
      if (since < CARDS_EVERY_S - CLOCK_SLACK_S) return cards;
    }
    since = 0;
    const flags = flagsFold(st.story.flags);
    if (cards === null || now !== hand || flags !== walked) {
      hand = now;
      walked = flags;
      cards = peopleCards(st, day);
    }
    return cards;
  };
}
