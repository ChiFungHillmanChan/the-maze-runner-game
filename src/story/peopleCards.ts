import { CONFIG } from '../config';
import { BASE_PROPS } from '../core/baseLayout';
import { CAST, npcDef, type NpcId } from '../people/cast';
import { scriptFor } from '../people/lines/index';
import { arrived, isAlive, keptOut } from '../people/lives';
import type { PlaceId } from '../people/places';
import { CAGE_FLAG, type PeopleState } from '../people/state';
import { flagsNamed, offers, type Script, type TalkCtx } from '../people/talk';
import { doneFlag } from '../people/tasks';
import { mission, personCardId } from './ids';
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
 * The next step of `npc`'s story, when it is ready to be heard: the first step their script sets that is not set yet,
 * and only while the talk system's own walk (talk offers) reaches the reply that sets it, from the talk that would open
 * on `day` by day with empty hands, anywhere or at a place the script asks for. The walk reads a copy of the flags the
 * script names, so it sees exactly what a talk would and leaves the story's flags alone.
 */
function storyCard(st: PeopleState, npc: NpcId, day: number, rescue: TalkCtx['rescue']): MissionCard | null {
  const t = told(npc);
  const next = t.steps.find((s) => !has(st, s.flag));
  if (next === undefined) return null;
  const flags: Record<string, number> = {};
  for (const f of t.flags) if (has(st, f)) flags[f] = st.story.flags[f];
  const ctx: TalkCtx = {
    npc, trust: st.trust[npc], day, act: st.story.act, phase: 'day', flags, carrying: null, meeting: false, dutyToday: false, name: null, rescue,
    stores: st.stores,
  };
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

const daily = (id: MissionCard['id'], title: string, what: string, where: string, who: NpcId, reward: string, at: string | null): MissionCard => ({
  id, kind: 'daily', stars: 1, title, what, where, when: 'Today', who: npcDef(who).name, reward, at,
});

/**
 * A bowl for someone: while there is a meal to bring (one in the stores, or the bowl already in your hands) and no bowl
 * has been given today (the day's trust log, `meal.<id>`), for whoever of `here` trusts you least and takes a bowl, the
 * first in cast order on a tie. One bowl's ask a day: given to anyone, it is done until tomorrow.
 */
function bowlCard(st: PeopleState, day: number, here: readonly NpcId[]): MissionCard | null {
  const inHands = st.hands === 'meal';
  if (!inHands && st.stores.meals < 1) return null;
  if (st.today.day === day && st.today.got.some((k) => k.startsWith('meal.'))) return null;
  let who: NpcId | null = null;
  for (const npc of here) if (told(npc).bowl && (who === null || st.trust[npc] < st.trust[who])) who = npc;
  if (who === null) return null;
  const name = npcDef(who).name;
  return daily(
    personCardId('bowl', who), `A bowl for ${name}`,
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
  add(bowlCard(st, day, here));
  if (here.includes('juno')) add(herbsCard(st, day));
  if (here.includes('ewan')) add(resinCard(st, day));
  if (here.includes('lio')) add(haulCard(st, day));
  return out;
}

/**
 * All that peopleCards reads, as one short text: the day, the act, the hands, everyone's trust, the stores, whether a
 * bowl was given today, and the story's flags as their count and a hash of every name and day (FNV-1a, 32 bits).
 */
function signature(st: PeopleState, day: number): string {
  const { flags, act } = st.story, s = st.stores;
  let hash = 0x811c9dc5, count = 0;
  for (const f in flags) {
    for (let i = 0; i < f.length; i++) hash = Math.imul(hash ^ f.charCodeAt(i), 0x01000193);
    hash = Math.imul(hash ^ flags[f], 0x01000193);
    count++;
  }
  let trust = '';
  for (const d of CAST) trust += `${st.trust[d.id]},`;
  const fed = st.today.day === day && st.today.got.some((k) => k.startsWith('meal.'));
  return `${day}|${act}|${st.hands}|${fed}|${trust}|${s.seeds},${s.crops},${s.meals},${s.logs},${s.resin},${s.herbs},${s.cloth}|${count}|${hash}`;
}

/**
 * peopleCards for a caller that asks every frame (game/story): the same list until something the cards read changes
 * (signature), so the talks are walked only then.
 */
export function peopleCardsMemo(): (st: PeopleState, day: number) => readonly MissionCard[] {
  let key = '', cards: readonly MissionCard[] = [];
  return (st, day) => {
    const now = signature(st, day);
    if (now !== key) {
      key = now;
      cards = peopleCards(st, day);
    }
    return cards;
  };
}
