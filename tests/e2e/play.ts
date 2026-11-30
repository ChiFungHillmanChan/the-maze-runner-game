import { expect } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, YARD_CENTRE } from '../../src/core/grid';
import { loadSlot, saveSlot, slotKey, type KV, type SaveData } from '../../src/core/save';
import { isYard, sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import type { NpcId } from '../../src/people/cast';
import { isAlive } from '../../src/people/lives';
import { scriptFor } from '../../src/people/lines';
import { WHISPERERS } from '../../src/people/routine';
import { runnerStatusOn } from '../../src/people/runner';
import { applyTrust, canTakeBowl, hasFlag, takeBowl } from '../../src/people/state';
import { TalkSession, applyEffects, offers } from '../../src/people/talk';
import type { ExitEndingNo, StoryInput } from '../../src/story/beat';
import type { BeatsOut } from '../../src/story/beats';
import { RESOLVE_SECONDS } from '../../src/story/beats/exit';
import { cacheSpot, slabPose } from '../../src/story/beats/rescue';
import { recordEnding, type EndingsBook } from '../../src/story/book';
import { boxSite } from '../../src/story/box';
import type { EndingNo } from '../../src/story/endings';
import type { ShotTarget } from '../../src/story/gun';
import { F, heard, type MissionId } from '../../src/story/ids';
import { missionBoard, type MissionBoardView } from '../../src/story/missionBoard';
import { GRAPH, missionStatus, openMissions } from '../../src/story/missions';
import { rootWalls } from '../../src/story/rootWalls';
import { firstRunRoute, gatesShutIn, homeMetres, rescueSite, rescueWindow } from '../../src/story/sites';
import { migrateStory } from '../../src/story/state';
import { warningCards } from '../../src/story/warnings';
import { StoryRig, type DawnLog, type Want } from '../story/harness';

// The end-to-end suite's rig and policy (the roadmap's "end-to-end test"): tests/story/harness's StoryRig, with the
// endings the story reaches noted as they come, and a player who plays whatever main mission stands open, day by day,
// through the real beats and talks. Missions open by progress, so the policy waits for no day: a New Game reaches the
// door in a couple of weeks. Each suite bends it with a Plan: who is kept company with, how the rescue goes, what is
// done with the gun at the door. The moves are tests/story/playthrough.test.ts's own, kept apart so that suite is left
// as it stands.

/** Breakfast: everyone is in the base and up, the wayfinders not yet out (RUNNERS.leave is 60). */
export const MORNING = 50;
/** The wayfinders are home through their gates and supper has not begun. */
export const EVENING = 460;
/** Late on a wayfinder's day, past RESCUE.minT: the rescue can begin. */
export const LATE = CONFIG.RESCUE.minT + 10;
/** When the whisperers' meeting is looked for (they meet by day, from t 300 to 420). */
const MEETING_FROM = 300;
/** Real seconds after a talk opens at which a reply is pressed: past TALK.openGrace. */
const PRESS_AT = 1;
/** The slot a Continue goes through: storage here is a map of the rig's own. */
const SLOT = 3;

/** The people the player keeps company with every morning. */
export const FRIENDS: readonly NpcId[] = ['rook', 'pell', 'kit', 'bram', 'ewan', 'juno', 'tamsin', 'fen'];
/** The duties worked each day: their duty trust (people/tasks). */
export const DUTIES: readonly NpcId[] = ['bram', 'ewan', 'juno', 'tamsin', 'fen'];
/** The four wayfinders whose trust ending 3 asks for (spec 10.3). */
export const WAYFINDERS: readonly NpcId[] = ['mara', 'ivo', 'cass', 'oren'];

export const at = (day: number, t: number): TimePoint => ({ day, phase: 'day', t });

/** How the rescue goes once Ivo is found: brought home; settled in his cache and lost to a Husk; left under the stone; or settled and never fetched. */
export type Branch = 'home' | 'lost' | 'left' | 'alone';

/** How a playthrough is bent from the default: a friendly player who brings Ivo home and frees all twenty. */
export interface Plan {
  /** Kept company with every morning besides FRIENDS, and met on the first day. */
  also?: readonly NpcId[];
  /** Duties worked beside every day, besides DUTIES. */
  duties?: readonly NpcId[];
  /**
   * A word with each of these every evening, and a bowl from the cookhouse carried to them (their talk and meal trust):
   * the wayfinders, who are out in the maze all day and home through their gates by then.
   */
  evening?: readonly NpcId[];
  /** Nobody's company and no duty: the main line, and nothing that mends trust. */
  loner?: boolean;
  /** How the rescue goes. */
  rescue?: Branch;
  /** False leaves the two held pages with the whisperers, for the test to take its own way. */
  pages?: false;
  /** Missions left alone though they stand open. */
  leave?: readonly MissionId[];
  /** The root wall set alight (rootWalls' index): 0, the right one, unless said; 1 to 3 are the wrong ones. */
  wall?: number;
  /** The first day a mission is gone at, for a run on the old calendar (rescue 15, whisperers 20, council 40). */
  from?: Partial<Record<MissionId, number>>;
  /** What is done with the gun at the door. */
  stand?: (r: PlayRig) => void;
  /** Done first thing every morning, before the day's own work. */
  morning?: (r: PlayRig) => void;
}

function memoryKv(): KV {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** `save` as its slot holds it: the text the game writes to storage. */
export function storedText(save: SaveData): string {
  const kv = memoryKv();
  if (!saveSlot(kv, SLOT, save, [])) throw new Error('the save would not store');
  return kv.getItem(slotKey(SLOT))!;
}

/**
 * The story rig, noting what the game would do with the cues the rig itself lets by: an ending the story reaches (its
 * `ending` cue, Game.reachEnding), the exit ending the stand's arithmetic gave (the `end` cue's number), and every toast
 * and spoken line.
 */
export class PlayRig extends StoryRig {
  /** The endings the story reached by its own cue, in order. */
  readonly reached: EndingNo[] = [];
  /** The exit ending the stand gave, once it has. */
  endNo: ExitEndingNo | null = null;
  /** Every toast and line said, in order. */
  readonly said: string[] = [];
  /** Each morning playOn stood at, a frame into its day: the day, and the missions open then. */
  readonly mornings: DawnLog[] = [];

  /** A Continue from `save`, as the title menu's: stored in a slot and read back through the real save code. */
  static resume(seed: number, save: SaveData, book: EndingsBook = {}): PlayRig {
    if (save.seed !== seed) throw new Error('the save is another seed\'s');
    return PlayRig.fromStored(storedText(save), book);
  }

  /**
   * A Continue from a slot's own text, as storage held it: read through the real save code, and a save with no story
   * block (from before Phase 4) given the marks Game gives it (migrateStory).
   */
  static fromStored(text: string, book: EndingsBook = {}): PlayRig {
    const kv = memoryKv();
    kv.setItem(slotKey(SLOT), text);
    const back = loadSlot(kv, SLOT);
    if (!back) throw new Error('the save did not load');
    if (!back.story) back.story = migrateStory(back.people, back.cycle, back.coreDoorOpen, back.runner);
    const r = new PlayRig(back.seed, back);
    r.book = book;
    return r;
  }

  override step(inputs: readonly StoryInput[] = [], dt = 1): BeatsOut {
    return this.note(super.step(inputs, dt));
  }

  override jump(tp: TimePoint): BeatsOut {
    return this.note(super.jump(tp));
  }

  private note(out: BeatsOut): BeatsOut {
    for (const cue of out.cues) {
      if (cue.kind === 'ending') this.reached.push(cue.n);
      else if (cue.kind === 'end') this.endNo = cue.n;
      else if (cue.kind === 'toast' || cue.kind === 'say') this.said.push(cue.text);
    }
    return out;
  }
}

/**
 * Play goes on after an ordinary ending (spec 10.1): `n` is written in the book, and the run starts again from its last
 * dawn's save with no catch counted (runFlow endingActions and countsCatch). An exit ending's retry is the same reload.
 */
export function afterEnding(r: PlayRig, n: EndingNo): PlayRig {
  return PlayRig.resume(r.seed, r.snapshot(), recordEnding(r.book, n, r.day).book);
}

// ---- what the board shows ----

/** The mission board as the game builds it now: the graph, the warnings and the book. */
export function board(r: StoryRig): MissionBoardView {
  return missionBoard({
    flags: r.people.story.flags, day: r.day, book: r.book, warnings: warningCards({ outRow: r.story.outRow, people: r.people }),
    pin: r.story.pin, today: null, tonight: null,
  });
}

/** A main mission that is a card: not the two scenes. */
const isMainCard = (id: MissionId): boolean => GRAPH.def(id).kind === 'main' && !GRAPH.def(id).scene;

/** The main missions among `open`, in graph order: the first is the board's main card (spec 9.8). */
export const mainCards = (open: readonly MissionId[]): MissionId[] => open.filter(isMainCard);

/** The main missions open now, in graph order. */
export const mainsOpen = (r: StoryRig): MissionId[] => mainCards(openMissions(r.people.story.flags, r.day, r.book));

/**
 * Never stranded (spec 9.3: "there is always one main card on the board"): a main mission stood open at every dawn the
 * rig saw (what that dawn's save would show a Continue) and on every morning playOn stood at, from day `from` on. The
 * story's last night has no dawn after it.
 */
export function neverStranded(r: PlayRig, label: string, from = 2): void {
  const seen = [...r.dawns, ...r.mornings].filter((d) => d.day >= from);
  expect(seen.length, `${label}: mornings seen`).toBeGreaterThan(0);
  for (const d of seen) expect(mainCards(d.open), `${label}: no main mission stands open on the morning of day ${d.day}`).not.toEqual([]);
}

// ---- moving through the days ----

/**
 * Sleeps on to day `d` (each night skipped to its dawn, as a bed does), then stands at `t` of its day, a frame in. A
 * night the story keeps the bed from the player cannot be skipped: the rig refuses the jump.
 */
export function dayOf(r: StoryRig, d: number, t = MORNING): void {
  while (r.day < d || r.tp.phase !== 'day') {
    if (r.tp.phase === 'dawn') r.jump(at(r.day + 1, 0));
    else r.jump({ day: r.day, phase: 'dawn', t: 0 });
  }
  if (r.tp.t < t) r.jump(at(d, t));
  r.step([], 0);
}

/** On to `t` of today's daylight, unless it has gone by: whether the clock stands there now. */
export function byDay(r: StoryRig, t: number): boolean {
  if (r.tp.phase !== 'day' || r.tp.t > t) return false;
  if (r.tp.t < t) {
    r.jump(at(r.day, t));
    r.step([], 0);
  }
  return true;
}

/** Whether a talk with `npc` could give `want` now (the talk's offers, in the context the rig gives it). */
export const canGive = (r: StoryRig, npc: NpcId, want: Want): boolean =>
  r.canTalk(npc) && offers(scriptFor(npc), r.talkCtx(npc), typeof want === 'string' ? { flag: want } : want) !== null;

/**
 * A bowl taken at the cookhouse and handed to `npc` in a talk (their script's `giveMeal` reply): their meal trust, once
 * a day. False, and the bowl goes back, when the stores hold none or their talk does not take it now.
 */
export function bowl(r: StoryRig, npc: NpcId): boolean {
  if (!r.canTalk(npc) || !canTakeBowl(r.people)) return false;
  takeBowl(r.people);
  const script = scriptFor(npc);
  const session = new TalkSession(script, r.talkCtx(npc), 0);
  const view = session.view;
  const node = view ? script.nodes[view.node] : undefined;
  const shown = view && node ? view.replies.findIndex((v) => node.replies[v.index]?.effects?.some((e) => 'giveMeal' in e)) : -1;
  const effects = shown >= 0 ? session.press(shown, PRESS_AT) : null;
  session.close();
  if (!effects) {
    r.people.hands = null;
    r.people.stores.meals += 1;
    return false;
  }
  applyEffects(r.people, npc, effects, r.day);
  return true;
}

/** Everyone the plan keeps company with. */
const company = (plan: Plan): NpcId[] => (plan.loner ? [] : [...FRIENDS, ...(plan.also ?? [])]);

/** A word with `id`: meeting them if they are not met, else the first step of their story once they will tell it. */
function word(r: StoryRig, id: NpcId): void {
  if (!isAlive(r.people, id) || !r.canTalk(id)) return;
  const want = [`met.${id}`, `story.${id}.1`].find((f) => !hasFlag(r.people, f) && canGive(r, id, f));
  r.talk(id, want);
}

/**
 * A plain morning: a word with each friend about, the day's duties, and on a wayfinder's day Pell's mark for the run.
 * The box is opened the morning its mission stands open.
 */
export function routine(r: StoryRig, plan: Plan = {}): void {
  for (const id of company(plan)) word(r, id);
  if (!plan.loner) {
    for (const id of [...DUTIES, ...(plan.duties ?? [])]) if (isAlive(r.people, id)) r.duty(id);
    if (runnerStatusOn(r.runner, r.day) !== 'none') r.runMark();
  }
  if (missionStatus('box', r.people.story.flags, r.day, r.book) === 'open') openBox(r);
}

/**
 * The evening round: a word and a bowl for each of the plan's evening company. The bowls are the day's work beside the
 * cook, which brings meals to the stores (people/tasks).
 */
function eveningRound(r: StoryRig, plan: Plan): void {
  const ids = plan.evening ?? [];
  r.duty('tamsin', { meals: ids.length });
  for (const id of ids) {
    bowl(r, id);
    word(r, id);
  }
}

/**
 * A cell out in the maze for a night: outside the base, in no zone of the player's own (so nobody is heard calling
 * from it), and a walk from any gate.
 */
export function outCell(r: StoryRig): number {
  const walls = wallsAt(r.world, r.tp, r.run);
  for (let cell = 0; cell < CELL_COUNT; cell += 7) {
    if (isYard(cell) || sectorOfCell(cell) === r.zone || cell === r.world.exit.cell) continue;
    const home = homeMetres(walls, cell);
    if (home > 30 && home < 80) return cell;
  }
  throw new Error('no cell out in the maze');
}

/** The rest of today and its night spent out in the maze, awake, to the dawn. */
export function nightOut(r: StoryRig): void {
  const day = r.day;
  r.atCell(outCell(r)).awake({ day, phase: 'dawn', t: 0 });
  r.settle();
}

/** The box opened with the other wayfinders: at its spot, the use, its scene played out, and `box` done. */
export function openBox(r: StoryRig): void {
  const { x, z } = r.player;
  const spot = boxSite().spot;
  r.at(spot.x, spot.z).use('openBox');
  r.settle();
  expect(r.scenes.at(-1)).toBe('boxOpen');
  expect(r.done('box')).toBe(true);
  r.at(x, z);
}

// ---- chapter 1 ----

/** Day 1 of a New Game: Found, Rook and the dusk count, a place among the duties, and the first night. */
export function dayOne(r: StoryRig, plan: Plan = {}): void {
  r.step();
  r.settle();
  expect(r.scenes).toEqual(['found']);
  expect(r.asked).toBe('rook');
  r.talk('rook', F.rules);
  r.step();
  expect(r.done('arrival')).toBe(true);
  for (const id of [...FRIENDS, ...(plan.also ?? [])]) if (id !== 'rook' && canGive(r, id, `met.${id}`)) r.talk(id, `met.${id}`);
  for (const id of ['bram', 'tamsin', 'juno'] as const) r.duty(id);
  r.step();
  expect(r.done('place')).toBe(true);
  dayOf(r, 1, EVENING);
  for (const id of ['mara', 'ivo', ...(plan.also ?? []), ...(plan.evening ?? [])] as const) if (canGive(r, id, `met.${id}`)) r.talk(id, `met.${id}`);
  if (canGive(r, 'mara', 'mara.asked')) r.talk('mara', 'mara.asked');
  r.jump({ day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 });
  r.settle();
  expect(r.done('night1')).toBe(true);
}

/** Mara's trial, the evening she sets it: run fast enough for her word of it. Then the name, the welcome and the box set. */
export function takeTest(r: StoryRig): void {
  r.talk('mara', F.test);
  r.step();
  r.settle();
  r.passTest(CONFIG.STORY.fastTest - 1);
  r.settle();
  expect(r.done('test')).toBe(true);
}

/** Mara's first run, by day: out with her to the first landmark, and only done once home again. */
export function firstRun(r: StoryRig): void {
  r.talk('mara', { signal: 'firstRun' });
  r.step();
  r.settle();
  const route = firstRunRoute(r.world, wallsAt(r.world, r.tp, r.run))!;
  r.atCell(route.cells.at(-1)!).step();
  r.atCell(YARD_CENTRE).step();
}

// ---- the rescue ----

/** A cell of the player's zone where the rescue can begin now: the way home inside its window, and a site for Ivo. */
function rescueStart(r: StoryRig): number | null {
  const walls = wallsAt(r.world, r.tp, r.run), zone = r.zone;
  if (zone === null) return null;
  for (let cell = 0; cell < CELL_COUNT; cell += 7) {
    if (sectorOfCell(cell) !== zone || !rescueWindow(homeMetres(walls, cell), gatesShutIn(r.tp))) continue;
    if (rescueSite(r.world, walls, cell, zone, r.seed, r.day)) return cell;
  }
  return null;
}

/** Out through a gate into the maze and home again, with nobody's leave. */
export function ownRun(r: StoryRig): void {
  r.atCell(YARD_CENTRE).step();
  r.atCell(outCell(r)).step();
  r.atCell(YARD_CENTRE).step();
}

/** Out where the rescue can begin, late today: whether someone calls. */
export function beginRescue(r: StoryRig): boolean {
  const start = rescueStart(r);
  if (start !== null) r.atCell(start).step();
  return r.story.rescue !== null;
}

/** To Ivo, found under the stone: his scene, and he asks. */
export function toIvo(r: StoryRig): void {
  r.atCell(r.story.rescue!.ivo).step();
  expect(r.story.rescue!.phase).toBe('pinned');
  r.settle();
  expect(r.scenes.at(-1)).toBe('rescueFound');
  expect(r.asked).toBe('ivo');
}

/** Helps him to the cache and settles him in: the night is to be got through. */
export function settleIvo(r: StoryRig): void {
  r.talk('ivo', F.help);
  r.step([], 0);
  expect(r.story.rescue!.phase).toBe('carried');
  const slab = slabPose(wallsAt(r.world, r.tp, r.run), r.story.rescue!.slab);
  r.at(slab.x, slab.z).use('cache');
  r.settle();
  expect(r.story.rescue!.phase).toBe('cached');
}

export const cacheOf = (r: StoryRig): { x: number; z: number } => cacheSpot(wallsAt(r.world, r.tp, r.run), r.story.rescue!.cache);

/**
 * The rescue from Ivo found to the night's end, one way. Home: the night at his side, awake, and he is brought in at
 * dawn. Lost: home without him, awake (no bed is offered while he is out there), a Husk at his cache with nobody to
 * keep it off, then the bed. Left: he is told no, and the player walks in. Alone: settled in his cache, the night sat
 * out at home, and never fetched: he waits out the next day and walks in on his own at the second dawn.
 */
export function endRescue(r: StoryRig, branch: Branch): void {
  const day = r.day;
  if (branch === 'left') {
    r.talk('ivo', F.leave);
    r.atCell(YARD_CENTRE).step();
  } else if (branch === 'home') {
    settleIvo(r);
    const c = cacheOf(r);
    r.at(c.x, c.z).awake({ day, phase: 'dawn', t: 0 });
    r.settle();
    expect(r.story.rescue!.phase).toBe('free');
    r.step();
    r.atCell(YARD_CENTRE).step();
  } else if (branch === 'lost') {
    settleIvo(r);
    const c = cacheOf(r);
    r.atCell(YARD_CENTRE).awake({ day, phase: 'night', t: CONFIG.RESCUE.drawEvery + 1 });
    expect(r.story.rescue!.phase).toBe('cached');
    r.huskAt(c.x, c.z);
    r.step();
    expect(r.story.rescue!.phase).toBe('lost');
    r.sleep();
  } else {
    settleIvo(r);
    r.atCell(YARD_CENTRE).awake({ day, phase: 'dawn', t: 0 });
    expect(r.story.rescue!.phase).toBe('free');
  }
  r.settle();
}

/** Ivo's map tube, while its mission is open: out to where it lies, picked up, and home to Pell (beats/maptube). */
export function bringTube(r: StoryRig): boolean {
  const pell = r.staged.find((p) => p.id === 'pell' && p.onStage);
  if (!r.story.tube || !pell) return false;
  r.atCell(r.story.tube.cell).use('tubeTake');
  r.at(pell.x, pell.z).use('tubeGive');
  r.atCell(YARD_CENTRE).step([], 0);
  return r.done('maptube');
}

// ---- chapter 3 ----

/** The middle of the whisperers at their meeting now, or null while they are not all standing at it. */
export function meeting(r: StoryRig): { x: number; z: number } | null {
  const there = r.staged.filter((p) => WHISPERERS.includes(p.id) && p.activity === 'meet' && p.gait === 'still');
  if (there.length < WHISPERERS.length) return null;
  return { x: there.reduce((s, p) => s + p.x, 0) / there.length, z: there.reduce((s, p) => s + p.z, 0) / there.length };
}

export const heardCount = (r: StoryRig): number =>
  Array.from({ length: CONFIG.OVERHEAR.fragments }, (_, i) => heard(i + 1)).filter((f) => hasFlag(r.people, f)).length;

/** Whether today's fragment has been heard. */
const heardToday = (r: StoryRig): boolean =>
  Array.from({ length: CONFIG.OVERHEAR.fragments }, (_, i) => r.people.story.flags[heard(i + 1)]).includes(r.day);

/** Crouched by today's meeting, unseen, long enough to catch the day's fragment: whether one was caught. */
export function overhear(r: StoryRig): boolean {
  for (let t = MEETING_FROM; t <= 420 && !meeting(r); t += 10) if (r.tp.t < t) r.jump(at(r.day, t));
  const spot = meeting(r);
  if (!spot) return false;
  const before = heardCount(r);
  r.at(spot.x + 2, spot.z);
  r.player.crouched = true;
  for (let s = 0; s <= CONFIG.OVERHEAR.seconds; s++) r.step();
  r.player.crouched = false;
  return heardCount(r) > before;
}

/** Sol's story, the next step of it whenever he will tell it: what he saw, then what he told. */
function solSteps(r: StoryRig): void {
  const next = ['story.sol.2', 'story.sol.3', F.told].find((f) => !hasFlag(r.people, f));
  if (next === undefined || !isAlive(r.people, 'sol') || !canGive(r, 'sol', next)) return;
  r.talk('sol', next);
  r.step([], 0);
  r.settle();
}

/** Pages 3 to 6, as Phase 1's own pickups take them, brought home: the code. */
export function lastPages(r: StoryRig): void {
  for (let p = 3; p <= CONFIG.PAGES; p++) r.run.pages[p - 1] = true;
  r.atCell(YARD_CENTRE).step([], 0);
}

/**
 * Pages 1 and 2, each the way its whisperer's talk will give it now (handed over, or taken by confronting them), or the
 * next step of their story that stands in its way. With `take` false the two are met and no more.
 */
function heldPages(r: StoryRig, take = true): void {
  for (const [id, page] of [['dace', F.pageDace], ['wren', F.pageWren]] as const) {
    if (hasFlag(r.people, page) || !r.canTalk(id)) continue;
    if (!hasFlag(r.people, `met.${id}`) && canGive(r, id, `met.${id}`)) r.talk(id, `met.${id}`);
    for (let tries = 0; take && tries < 2 && !hasFlag(r.people, page); tries++) {
      const want = [page, `story.${id}.2`].find((w) => canGive(r, id, w));
      if (want === undefined) break;
      r.talk(id, want);
    }
  }
  r.step([], 0);
}

/** What Ewan says once, each ahead of his offer of a brand (people/lines/ewan's openers), by the flag it sets. */
const EWAN_ONCE = ['ewan.tools', 'ewan.greeted', 'story.ewan.2', 'story.ewan.3', 'story.ewan.4'] as const;

/** Ewan makes the brand from the stores, once the woodcutter's resin is in them. */
export function build(r: StoryRig): boolean {
  if (r.people.stores.resin < CONFIG.FIRE.resin) r.duty('bram', { resin: CONFIG.FIRE.resin });
  if (r.people.stores.logs < CONFIG.FIRE.logs) r.duty('bram', { logs: CONFIG.FIRE.logs });
  // What he says only once comes before the brand, when the fire was told long ago (an old save): each is heard out.
  for (const once of EWAN_ONCE) {
    if (!r.canTalk('ewan') || canGive(r, 'ewan', { signal: 'makeBrand' })) break;
    if (hasFlag(r.people, once) || !canGive(r, 'ewan', once)) continue;
    r.talk('ewan', once);
    r.step([], 0);
    r.settle();
  }
  if (!canGive(r, 'ewan', { signal: 'makeBrand' })) return false;
  r.talk('ewan', { signal: 'makeBrand' });
  r.step([], 0);
  return true;
}

/**
 * Crouched at root wall `n` with the brand (0 is the right one, over the sealed door; 1 to 3 the decoys): it burns (the
 * harness burns it at once). The right one's scene opens the door; a wrong one is ending 15.
 */
export function burn(r: StoryRig, n = 0): void {
  const wall = rootWalls(r.world)[n];
  r.player.crouched = true;
  r.at(wall.at.x, wall.at.z).use('burnRoot');
  r.player.crouched = false;
  r.step([], 0);
  r.settle();
}

/** Through the open core door to the exit. */
export const toExit = (r: StoryRig): void => void r.atCell(r.world.exit.cell).step();

// ---- chapter 4 ----

/** The evening fire's hour: supper is over and everyone is at the fire or on the way to it (routine AT.fire is dusk's 10 s). */
const FIRE_T = 12;

/** On to the evening fire, in the base, unless the day has already got there. */
function toTheFire(r: StoryRig): void {
  if (r.tp.phase !== 'day') return;
  r.atCell(YARD_CENTRE).jump({ day: r.day, phase: 'dusk', t: FIRE_T });
  r.step([], 0);
}

/** At the evening fire, where he calls it with the wayfinders home, Rook hears the way out is found, the council sits, and he asks when: tomorrow night. */
export function askCouncil(r: StoryRig): void {
  toTheFire(r);
  r.talk('rook', F.council);
  r.step([], 0);
  r.settle();
  expect(r.scenes.at(-1)).toBe('council');
  expect(r.asked).toBe('rook');
  r.talk('rook', F.tomorrow);
  r.step([], 0);
}

/** The exit night's dusk: the column forms in the base. No dusk save: the latest is still the dawn save of its day. */
export function finalDusk(r: StoryRig): void {
  const day = r.story.final!.day;
  if (r.day < day) dayOf(r, day);
  r.atCell(YARD_CENTRE).jump({ day: r.day, phase: 'dusk', t: 1 });
  r.settle();
  expect(r.story.final?.live).toBe(true);
}

/** What stands to be hit at the door now: the bullets left, the Husks and the people. */
export function standOf(r: StoryRig): { bullets: number; husks: Extract<ShotTarget, { kind: 'husk' }>[]; people: Extract<ShotTarget, { kind: 'person' }>[] } {
  const gun = r.step([], 0).hud.gun;
  if (!gun) throw new Error('the gun is not up');
  return {
    bullets: gun.bullets,
    husks: gun.targets.filter((t): t is Extract<ShotTarget, { kind: 'husk' }> => t.kind === 'husk'),
    people: gun.targets.filter((t): t is Extract<ShotTarget, { kind: 'person' }> => t.kind === 'person'),
  };
}

/** From the walk to the stand: the exit's panel takes the code, the ending plays, and you stand in the doorway armed. */
export function openDoor(r: StoryRig): void {
  r.atCell(r.world.exit.cell).openExit();
  r.settle();
  expect(r.done('final')).toBe(true);
}

/** A shot at the sky: a bullet lost. */
export const miss = (r: StoryRig): BeatsOut => r.step([{ kind: 'fire', yaw: r.player.yaw, pitch: 1.2 }], 0);

/** Every Husk standing is hit, one bullet each (ending 1 when none was spent before). */
export function hitAll(r: StoryRig): void {
  for (const h of standOf(r).husks) r.fire(h.x, h.z);
}

/** The stand is over: RESOLVE_SECONDS later the story ends on its exit ending. */
export function resolve(r: StoryRig): void {
  r.step([], RESOLVE_SECONDS);
}

/** The exit night whole: the dusk, the walk, the door, the plan's stand and the end. */
export function exitNight(r: PlayRig, plan: Plan = {}): void {
  finalDusk(r);
  openDoor(r);
  (plan.stand ?? hitAll)(r);
  resolve(r);
}

// ---- the policy ----

/**
 * The day whose morning the rig stands at, played: the routine, then a go at each open main mission at its time of
 * day. A go the day cannot give waits for a later day. The player is home by dusk unless the rescue kept them out.
 */
export function playDay(r: PlayRig, plan: Plan = {}): void {
  const open = (id: MissionId): boolean =>
    missionStatus(id, r.people.story.flags, r.day, r.book) === 'open' && r.day >= (plan.from?.[id] ?? 0) &&
    !plan.leave?.includes(id);
  const day = r.day;
  r.atCell(YARD_CENTRE).step([], 0); // the day begins in the base: a player still out walks in, with Ivo if he follows
  routine(r, plan);
  solSteps(r);
  if (open('firstrun')) {
    if (canGive(r, 'mara', { signal: 'firstRun' })) firstRun(r);
    else if (runnerStatusOn(r.runner, r.day) === 'runs') ownRun(r); // a day late, your own return from the maze counts
  }
  if (open('maptube')) bringTube(r);
  if (open('whisper') && canGive(r, 'kit', F.tip)) r.talk('kit', F.tip);
  if (open('ready')) build(r);
  if (open('kill') && r.story.items.swings < 1) build(r);
  // The meeting: today's fragment, while a page is still held from you; then the held pages, if the day's talk gives them.
  // (An old save can have the whisperers done and the two pages still held: then the six glyphs want them.)
  const pagesWant = (open('whisper') || open('code')) && !(r.run.pages[0] && r.run.pages[1]);
  if (pagesWant && heardCount(r) < CONFIG.OVERHEAR.fragments && hasFlag(r.people, F.tip) && !heardToday(r) && byDay(r, MEETING_FROM)) overhear(r);
  if (pagesWant) heldPages(r, plan.pages !== false);
  if (open('code') && r.run.pages[0] && r.run.pages[1]) lastPages(r);
  if (open('kill') && r.story.items.swings > 0) burn(r, plan.wall);
  if (open('exit')) toExit(r);
  if (open('rescue') && !r.story.rescue && byDay(r, LATE) && beginRescue(r)) {
    toIvo(r);
    endRescue(r, plan.rescue ?? 'home');
  }
  if (r.tp.phase !== 'day') return; // the rescue's night is had
  if (plan.evening?.length && byDay(r, EVENING)) eveningRound(r, plan);
  if (open('test') && byDay(r, EVENING) && canGive(r, 'mara', F.test)) takeTest(r);
  if (r.story.final && r.story.final.day <= day && (open('final') || open('end'))) return exitNight(r, plan);
  // The council is the evening fire's, so it is the day's last go: Rook calls it at dusk, never by day.
  if (open('council')) {
    toTheFire(r);
    if (canGive(r, 'rook', F.council)) askCouncil(r);
    return;
  }
  r.atCell(YARD_CENTRE).step([], 0);
}

/**
 * Plays on, a day at a time from the next morning, until `until` holds: the days it took. It throws once `maxDays` go
 * by, naming the day and what stood open: a run that cannot go on is stranded.
 */
export function playOn(r: PlayRig, until: (r: PlayRig) => boolean, plan: Plan = {}, maxDays = 30): number {
  let days = 0;
  while (!until(r)) {
    if (days++ >= maxDays) {
      throw new Error(`stranded: ${maxDays} days played to day ${r.day}, open: ${openMissions(r.people.story.flags, r.day, r.book).join(', ') || 'nothing'}`);
    }
    dayOf(r, r.day + 1);
    r.mornings.push({ day: r.day, open: openMissions(r.people.story.flags, r.day, r.book) });
    plan.morning?.(r);
    playDay(r, plan);
  }
  return days;
}

/** A New Game on `seed`, its first day played. */
export function newGame(seed: number, plan: Plan = {}): PlayRig {
  const r = new PlayRig(seed);
  dayOne(r, plan);
  return r;
}

/** The story is over: the stand at the door has ended. */
export const ended = (r: PlayRig): boolean => r.done('end');

/** A value worked out once, the first time it is asked for. */
export const once = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

/** Lowers everyone's trust to nothing, as breaking what is theirs does, a piece at a time (the `smash` trust event). */
export function smashTrust(r: StoryRig, ids: readonly NpcId[]): void {
  for (const id of ids) while (r.people.trust[id] > 0) applyTrust(r.people, id, 'smash', r.day);
}
