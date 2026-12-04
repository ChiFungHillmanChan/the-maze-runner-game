import { CONFIG } from '../config';
import { CAST, npcDef, type NpcId } from './cast';
import { growAtDawn } from './crops';
import { FELL_ORDER } from './duties';
import { MEAL_TIMES } from './mealTimes';
import { copyRoster, newRoster, readRoster, type RosterSave } from './roster';

// What the newcomer has done to the base and its people (spec §6.5, §10): trust with each person, the story's act and
// flags, the stores, the four fields, the trees felled, the meal bonus and what the player carries. All of it goes
// into every dawn save (save v3) but the once-a-day log, `today`. Its day is always the clock's `tp.day`, so at dawn it
// is still the cycle that is ending. A saved block is read leniently: a damaged one clamps and loads (Review Focus 1).

/** What the base has put by: whole numbers, 0..MAX_STORE. */
export interface Stores {
  seeds: number;
  crops: number;
  meals: number;
  logs: number;
  resin: number;
  herbs: number;
  cloth: number;
}

export type BedStage = 'bare' | 'tilled' | 'sown' | 'ripe';

/**
 * One field's bed (field1..field4, in order): its stage, the dawns a sown crop has grown, and the day it was watered,
 * until the dawn that ends that day grows it and takes the water up (people/crops growAtDawn); 0 for none since.
 */
export interface Bed {
  stage: BedStage;
  growth: number;
  wateredOn: number;
  /**
   * A bare bed that was harvested, standing in its stubble until it is tilled again (base detail part 5): harvest sets it,
   * till clears it. Only ever true when present; a save from before it reads as uncut.
   */
  cut?: boolean;
}

/** What the player can carry about the base. */
export type Carry = 'meal';

/**
 * The story: its act, and its flags, each the day it was last set (setFlag). Names match FLAG_NAME, such as
 * `met.bram`, `story.bram.1`, `spied.dace`, `duty.bram` and `special.ewan`; applyTrust keeps `intro.<id>` and
 * `special.<id>` itself, and the cage its one CAGE_FLAG.
 */
export interface StoryState {
  act: 1 | 2 | 3 | 4;
  flags: Record<string, number>;
}

/** The people block of a save. */
export interface PeopleSave {
  /** Every person's trust in the newcomer, 0..TRUST.max, keyed in CAST order. */
  trust: Record<NpcId, number>;
  story: StoryState;
  stores: Stores;
  /** field1..field4. */
  beds: Bed[];
  /** Trees felled so far. */
  felled: number;
  /** The day a meal's sprint bonus is for (the day after the meal), 0 for none. */
  fedFor: number;
  /**
   * A bonus day the newcomer ate on again (eat): the bonus the meal before earned still holds that day, while fedFor
   * moves on to the next. 0 for none.
   */
  sprintOn: number;
  hands: Carry | null;
  /** The board's roster (beta §7.5, people/roster): who of the pool is in the base. A block from before it reads as the start. */
  roster?: RosterSave;
}

/** The people block as a run holds it: the save's, plus the once-a-day log and the contacts queue, which are never saved. */
export interface PeopleState extends PeopleSave {
  /** The once-a-day trust events counted on `day`, as `<event>.<id>`; applyTrust starts it afresh on a new day. */
  today: { day: number; got: string[] };
  /**
   * Every interaction applyTrust saw (a talk opened, a duty done), counted before the once-a-day rule, oldest first:
   * the dev log (game/betaLog) takes them each frame with takeContacts. At most MAX_CONTACTS wait; the oldest go first.
   */
  contacts: Contact[];
}

/** One interaction with a person, for the dev log's counts (beta spec §4.2 P4, P5, §6). */
export interface Contact {
  npc: NpcId;
  day: number;
  e: 'talk' | 'duty';
}
/** The most contacts waiting to be taken: far more than a frame brings. */
export const MAX_CONTACTS = 64;

/** The last day a save can know of: the one opened by the latest dawn a save may name (save.ts MAX_CYCLE, 1000). */
export const LAST_DAY = 1001;
/** The most of anything the stores hold. */
export const MAX_STORE = 9999;
/**
 * The most story flags a saved block is read with: far more than a run sets, so only a damaged save meets it. The cap
 * never drops a death (`dead.<id>`), a newcomer's coming (`came.<id>`), a cut (`dropped.<id>`) or the cage's flag (CAGE_FLAG) for another flag,
 * nor a keep-out (`out.<id>.<day>`, which the runners' chart reads back RUNNERS.lookBack days) for any but those.
 */
export const MAX_FLAGS = 2000;
/** The cage's one flag: the last day it came up (people/cage cageArrive). */
export const CAGE_FLAG = 'cage';
/** A cage flag as saves before CAGE_FLAG kept them, one a day (`cage.<day>`): readPeople folds them into it. */
const OLD_CAGE_FLAG = /^cage\.\d+$/;
/** A person's `seen.<id>` flag: the last day the player talked to them or did their duty (applyTrust). Only a cast id's is kept first. */
export const SEEN_FLAG = 'seen.';
/** Whether the flag cap (MAX_FLAGS) keeps `name` before any other: a death, the cage's, a newcomer's coming, or a person seen. */
const keptFirst = (name: string): boolean =>
  name === CAGE_FLAG || name.startsWith('dead.') || name.startsWith('came.') || name.startsWith('dropped.') || (name.startsWith(SEEN_FLAG) && CAST.some((c) => SEEN_FLAG + c.id === name));
/** Whether the flag cap keeps `name` next, after those first: a keep-out. */
const keptNext = (name: string): boolean => name.startsWith('out.');

/** A flag's name: lower-case letters, digits and dots, 1 to 40 of them. */
const FLAG_NAME = /^[a-z0-9.]{1,40}$/;
const STAGES: readonly BedStage[] = ['bare', 'tilled', 'sown', 'ripe'];
const STORE_KEYS = ['seeds', 'crops', 'meals', 'logs', 'resin', 'herbs', 'cloth'] as const satisfies readonly (keyof Stores)[];
const START_STORES: Readonly<Stores> = Object.freeze({ seeds: 6, crops: 4, meals: 2, logs: 4, resin: 0, herbs: 1, cloth: 2 });
const bed = (stage: BedStage, growth = 0): Readonly<Bed> => Object.freeze({ stage, growth, wateredOn: 0 });
/** The fields the newcomer finds: one ripe, one sown a dawn ago, one tilled, one bare. */
const START_BEDS: readonly Readonly<Bed>[] = Object.freeze([bed('ripe'), bed('sown', 1), bed('tilled'), bed('bare')]);

/** Whether `x` is a whole number from `min` to `max`: how a saved block's counts and days are checked (save, runner). */
export const isWhole = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The people block a New Game starts with, and a v2 save migrates to (ruling C7). */
export function newPeople(): PeopleSave {
  return {
    trust: Object.fromEntries(CAST.map((d) => [d.id, d.trustStart])) as Record<NpcId, number>,
    story: { act: 1, flags: {} },
    stores: { ...START_STORES },
    beds: START_BEDS.map((b) => ({ ...b })),
    felled: 0,
    fedFor: 0,
    sprintOn: 0,
    hands: null,
    roster: newRoster(),
  };
}

/** A deep copy of the saved fields only. */
function copyPeople(s: PeopleSave): PeopleSave {
  return {
    trust: { ...s.trust },
    story: { act: s.story.act, flags: { ...s.story.flags } },
    stores: { ...s.stores },
    beds: s.beds.map((b) => ({ ...b })),
    felled: s.felled,
    fedFor: s.fedFor,
    sprintOn: s.sprintOn,
    hands: s.hands,
    ...(s.roster ? { roster: copyRoster(s.roster) } : {}),
  };
}

/** The state a run plays with, from a save's block (copied: the save never moves with it), with an empty day log. */
export function livePeople(s: PeopleSave): PeopleState {
  return { ...copyPeople(s), today: { day: 0, got: [] }, contacts: [] };
}

/** The block a dawn save holds: a copy of the run's state, without its day log. */
export function snapshotPeople(s: PeopleState): PeopleSave {
  return copyPeople(s);
}

/** Whether `name` can name a flag: lower-case letters, digits and dots, 1 to 40 of them (setFlag throws on any other). */
export function isFlagName(name: string): boolean {
  return FLAG_NAME.test(name);
}

/**
 * Sets `flag` to `day` (the latest day it was set), within 1..LAST_DAY. A name that is not FLAG_NAME's, or a day that
 * is not a whole number, is a bug: it throws.
 */
export function setFlag(s: PeopleSave, flag: string, day: number): void {
  if (!FLAG_NAME.test(flag)) throw new RangeError(`not a flag name: ${JSON.stringify(flag)}`);
  if (!Number.isInteger(day)) throw new RangeError(`not a whole day: ${day}`);
  s.story.flags[flag] = clamp(day, 1, LAST_DAY);
}

export function hasFlag(s: PeopleSave, flag: string): boolean {
  return Object.hasOwn(s.story.flags, flag);
}

/**
 * A saved people block, never null: anything that is not an object reads as newPeople(), and each field that is
 * damaged takes its default on its own. Trust is rounded and clamped to 0..max, ids not in the cast are dropped and
 * missing ones start at their trustStart; a store must be a whole number 0..MAX_STORE; the beds must be four sound
 * ones, or all four are the defaults; a flag needs a good name and a whole day 1..LAST_DAY, the flags must be an object
 * (not an array), an old save's cage flags (`cage.<day>`) read as the one CAGE_FLAG, the latest of them, and only
 * MAX_FLAGS good ones are kept: every death, coming and the cage's, then the keep-outs, then the first of the rest; an act
 * outside 1..4 is 1; `felled` must be a whole number, at most the trees there are to fell (FELL_ORDER), and `fedFor`
 * and `sprintOn` each a whole day 0..LAST_DAY, else 0 (a save from before `sprintOn` reads its bonus from fedFor alone,
 * as it did); hands hold a meal or nothing; the roster is people/roster readRoster's. Only named fields are read, so no stray key (`__proto__` either) reaches
 * the state.
 */
export function readPeople(raw: unknown): PeopleSave {
  const out = newPeople();
  if (!isObject(raw)) return out;
  const { trust, story, stores, beds, felled, fedFor, sprintOn, hands, roster } = raw;
  out.roster = readRoster(roster);
  if (isObject(trust)) {
    for (const { id } of CAST) {
      const v = Object.hasOwn(trust, id) ? trust[id] : undefined;
      if (typeof v === 'number' && Number.isFinite(v)) out.trust[id] = clamp(Math.round(v), 0, CONFIG.TRUST.max);
    }
  }
  if (isObject(story)) {
    const { act, flags } = story;
    if (act === 1 || act === 2 || act === 3 || act === 4) out.story.act = act;
    if (isObject(flags) && !Array.isArray(flags)) {
      const good: [string, number][] = [];
      let cage = 0;
      for (const [name, day] of Object.entries(flags)) {
        if (!FLAG_NAME.test(name) || !isWhole(day, 1, LAST_DAY)) continue;
        if (name === CAGE_FLAG || OLD_CAGE_FLAG.test(name)) cage = Math.max(cage, day);
        else good.push([name, day]);
      }
      if (cage > 0) good.push([CAGE_FLAG, cage]);
      const first = good.filter(([name]) => keptFirst(name)).slice(0, MAX_FLAGS);
      const next = good.filter(([name]) => keptNext(name)).slice(0, MAX_FLAGS - first.length);
      const rest = good.filter(([name]) => !keptFirst(name) && !keptNext(name)).slice(0, MAX_FLAGS - first.length - next.length);
      for (const [name, day] of [...first, ...next, ...rest]) out.story.flags[name] = day;
    }
  }
  if (isObject(stores)) {
    for (const k of STORE_KEYS) {
      const n = stores[k];
      if (isWhole(n, 0, MAX_STORE)) out.stores[k] = n;
    }
  }
  out.beds = readBeds(beds) ?? out.beds;
  if (isWhole(felled, 0, FELL_ORDER.length)) out.felled = felled;
  if (isWhole(fedFor, 0, LAST_DAY)) out.fedFor = fedFor;
  if (isWhole(sprintOn, 0, LAST_DAY)) out.sprintOn = sprintOn;
  if (hands === 'meal') out.hands = hands;
  return out;
}

/** Four sound beds, copied, or null. */
function readBeds(raw: unknown): Bed[] | null {
  if (!Array.isArray(raw) || raw.length !== START_BEDS.length) return null;
  const beds: Bed[] = [];
  for (const b of raw) {
    if (!isObject(b)) return null;
    const { stage, growth, wateredOn, cut } = b;
    if (!STAGES.includes(stage as BedStage) || !isWhole(growth, 0, LAST_DAY) || !isWhole(wateredOn, 0, LAST_DAY)) return null;
    // `cut` is kept only as true (an old save has none, and anything but true reads as uncut).
    beds.push({ stage: stage as BedStage, growth, wateredOn, ...(cut === true ? { cut: true } : {}) });
  }
  return beds;
}

/**
 * The cookhouse's meals, in cycle seconds (people/routine cycleSeconds): breakfast and supper, as people/routine has
 * everyone there for them (both read people/mealTimes). Both ends count.
 */
export { MEAL_TIMES };

/**
 * Whether the newcomer can eat at the cookhouse on `day` at cycle second `ct` (ruling C10): at breakfast or supper
 * (MEAL_TIMES), with a meal in the stores, and not yet today (a meal today has already set fedFor to tomorrow).
 */
export function canEat(s: PeopleSave, day: number, ct: number): boolean {
  return s.stores.meals >= 1 && s.fedFor !== day + 1 && MEAL_TIMES.some(([from, to]) => ct >= from && ct <= to);
}

/**
 * Eats a meal from the stores on `day`: tomorrow's sprint is the longer one (sprintScaleOn). Once a day; none without a
 * meal. On a bonus day (yesterday's meal) that bonus is kept aside (sprintOn), so it still holds today.
 */
export function eat(s: PeopleSave, day: number): void {
  if (s.stores.meals < 1 || s.fedFor === day + 1) return;
  s.stores.meals -= 1;
  if (s.fedFor === day) s.sprintOn = day;
  s.fedFor = day + 1;
}

/** Whether a bowl can be taken from the cookhouse: a meal in the stores and empty hands. */
export function canTakeBowl(s: PeopleSave): boolean {
  return s.stores.meals >= 1 && s.hands === null;
}

/** Takes a meal from the stores into the player's hands, to give someone (people/talk's `giveMeal`); nothing if it can't. */
export function takeBowl(s: PeopleSave): void {
  if (!canTakeBowl(s)) return;
  s.stores.meals -= 1;
  s.hands = 'meal';
}

/**
 * The sprint's length on `day`, as a multiple of PLAYER.sprintSeconds: MEALS.sprintBonus the day after a meal (fedFor,
 * or sprintOn once a meal that day has moved fedFor on), else 1.
 */
export function sprintScaleOn(s: PeopleSave, day: number): number {
  return s.fedFor === day || s.sprintOn === day ? CONFIG.MEALS.sprintBonus : 1;
}

/**
 * A dawn after `cycle`, the day that is ending: the fields grow (people/crops). PeopleSystem.onDawn calls it, in Game's
 * dawn flow, before the dawn's save.
 */
export function peopleAtDawn(s: PeopleState, cycle: number): void {
  growAtDawn(s.beds, cycle);
}

/** Trust read as a level: 0 below the first of TRUST.levels, up to 3 from the last. */
export type TrustLevel = 0 | 1 | 2 | 3;

/** What each level reads as in the journal. */
export const TRUST_WORDS: readonly [string, string, string, string] = ['Wary', 'Knows you', 'Trusts you', 'Close'];

export function trustLevel(v: number): TrustLevel {
  return CONFIG.TRUST.levels.filter((l) => v >= l).length as TrustLevel;
}

export type SpecialId =
  | 'sharpTools' | 'gossip' | 'remedy' | 'lateList' | 'schedule' | 'route' | 'resin' | 'wool' | 'ear' | 'cache' | 'rhythm' | 'rival';

/**
 * What a person's trust unlocks at `level` (spec §6.5). Only the `live` ones act (ruling C11: Phase 2's two, and Phase 4's
 * four, the cache, the route, the resin and the schedule); the rest are hooks. One with `on` unlocks only on that kind of trust event (ruling P2-R43): a duty beside them, say, not a chat.
 */
export interface Special {
  level: TrustLevel;
  id: SpecialId;
  label: string;
  live: boolean;
  on?: TrustEvent;
}

const special = (level: TrustLevel, id: SpecialId, label: string, live = false, on?: TrustEvent): Special =>
  Object.freeze({ level, id, label, live, ...(on === undefined ? {} : { on }) });

/**
 * Each person's special, or null for none. A hook's label is what the person has said they will do (ruling P2-R44):
 * true in Act 1, and giving away nothing Phase 4 keeps for later. A live one's names the deed done.
 */
export const SPECIALS: Readonly<Record<NpcId, Special | null>> = Object.freeze({
  rook: special(2, 'ear', "Rook says he'll hear you out, and take what you say to heart."),
  mara: special(2, 'route', 'Mara shows you how she runs her zone.', true),
  ivo: special(2, 'cache', "Ivo shows you a trick or two for out in the maze.", true),
  cass: special(2, 'rhythm', "Cass says she'll teach you to read how the walls move once you run."),
  oren: special(3, 'rival', 'Oren wants to race you, fair and square.'),
  pell: special(2, 'schedule', "Pell says she'll share her forecast of the walls when she can.", true),
  juno: special(1, 'remedy', "Juno says she'll keep a remedy by for you, in case.", false, 'duty'),
  bram: special(2, 'resin', "Bram says he'll show you which trees give the good resin.", true),
  tamsin: special(1, 'gossip', 'Tamsin tells you the kitchen talk.', true, 'duty'),
  ewan: special(2, 'sharpTools', 'Ewan sharpens your tools: fewer strokes for every job.', true),
  fen: special(2, 'wool', "Fen says she'll keep some wool by for you, for the cold nights."),
  kit: special(1, 'lateList', "Kit says she'll tell you who comes back late."),
  sol: null,
  dace: null,
  lio: null,
  wren: null,
  tove: null,
  arlo: null,
  hollis: null,
});

export type TrustEvent =
  | 'intro' | 'talk' | 'duty' | 'meal' | 'storyStep' | 'spied' | 'rescue' | 'abandon' | 'rule' | 'confront' | 'smash';

/**
 * The events that count once per person per day (`rule`, a rule broken in sight, among them); `intro` counts once ever,
 * and a story step, a rescue, an abandoning, a confrontation and a smash (something of their place broken) every time.
 */
const ONCE_A_DAY: ReadonlySet<TrustEvent> = new Set(['talk', 'duty', 'meal', 'spied', 'rule']);

/** What one trust event did: the trust before and after, a level newly reached, a special newly unlocked. */
export interface TrustChange {
  npc: NpcId;
  from: number;
  to: number;
  levelUp: TrustLevel | null;
  special: SpecialId | null;
}

/**
 * Moves `npc`'s trust by event `e` (CONFIG.TRUST) on `day`, the clock's tp.day, within 0..max. `talk`, `duty`, `meal`,
 * `spied` and `rule` count once per person per day, and `intro` once ever (the flag `intro.<id>`); a new `day` starts
 * the day log afresh. A special unlocks, and sets `special.<id>`, the first time trust stands at its level after an event (of
 * its `on` kind, for one that names it), and stays unlocked whatever trust does later. Null when nothing changed: an
 * event already counted, or trust already at the end it was pushed toward, with no special to unlock. Every `talk` and
 * `duty`, counted or not, is an interaction: it sets `seen.<id>` to `day` and queues a contact for the dev log.
 */
export function applyTrust(s: PeopleState, npc: NpcId, e: TrustEvent, day: number): TrustChange | null {
  npcDef(npc);
  if (e === 'talk' || e === 'duty') noteContact(s, npc, e, day);
  if (s.today.day !== day) s.today = { day, got: [] };
  if (e === 'intro') {
    if (hasFlag(s, `intro.${npc}`)) return null;
    setFlag(s, `intro.${npc}`, day);
  } else if (ONCE_A_DAY.has(e)) {
    const key = `${e}.${npc}`;
    if (s.today.got.includes(key)) return null;
    s.today.got.push(key);
  }
  const from = s.trust[npc];
  const to = clamp(from + CONFIG.TRUST[e], 0, CONFIG.TRUST.max);
  s.trust[npc] = to;
  const unlocked = unlockSpecial(s, npc, e, to, day);
  if (to === from && !unlocked) return null;
  const level = trustLevel(to);
  return { npc, from, to, levelUp: level > trustLevel(from) ? level : null, special: unlocked };
}

/** An interaction with `npc` on `day`: their `seen.<id>` flag, and a contact queued for the dev log. */
function noteContact(s: PeopleState, npc: NpcId, e: 'talk' | 'duty', day: number): void {
  setFlag(s, `${SEEN_FLAG}${npc}`, day);
  const q = (s.contacts ??= []);
  q.push({ npc, day, e });
  if (q.length > MAX_CONTACTS) q.splice(0, q.length - MAX_CONTACTS);
}

/** The contacts waiting since the last take, oldest first; the queue is left empty. */
export function takeContacts(s: PeopleState): Contact[] {
  const q = s.contacts ?? [];
  s.contacts = [];
  return q;
}

/**
 * What the newcomer is told of the specials `changes` unlocked: the label of each live one (ruling C11), in order. A
 * hook's unlock says nothing, since it does nothing yet; a null change (nothing happened) says nothing either.
 */
export function specialNews(changes: readonly (TrustChange | null)[]): string[] {
  return changes.flatMap((c) => {
    const sp = c?.special ? SPECIALS[c.npc] : null;
    return sp?.live ? [sp.label] : [];
  });
}

/**
 * Unlocks `npc`'s special if trust `to` stands at its level after event `e`, `e` is the kind it unlocks `on` (if it
 * names one), and it is not unlocked yet.
 */
function unlockSpecial(s: PeopleState, npc: NpcId, e: TrustEvent, to: number, day: number): SpecialId | null {
  const sp = SPECIALS[npc];
  const flag = `special.${npc}`;
  if (!sp || trustLevel(to) < sp.level || (sp.on !== undefined && sp.on !== e) || hasFlag(s, flag)) return null;
  setFlag(s, flag, day);
  return sp.id;
}
