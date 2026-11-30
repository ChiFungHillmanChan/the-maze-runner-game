import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter } from '../../src/core/grid';
import { GATE_MOUTHS } from '../../src/core/truck';
import { chapterSave } from '../../src/game/chapterStart';
import { runFlow, type FlowAction } from '../../src/game/runFlow';
import type { NpcId } from '../../src/people/cast';
import { ALL_HUSKS, OWN_HUSK, huskHomes } from '../../src/people/husks';
import { setFlag } from '../../src/people/state';
import type { StoryCue, StoryInput, StoryUseKind } from '../../src/story/beat';
import type { BeatsOut } from '../../src/story/beats';
import { COUNT_AT, COUNT_REACH } from '../../src/story/beats/count';
import { AGREED, MISSED_TOAST, REFUSED, RESOLVE_SECONDS } from '../../src/story/beats/exit';
import { BELOW_FLIGHT, BLOCK_OBJECTIVE, FOLLOW_OBJECTIVE, MARA_LINES, MARA_OBJECTIVE, ROAD_SHUT_AFTER } from '../../src/story/beats/gunLine';
import { endingOpen, recordEnding, type EndingsBook } from '../../src/story/book';
import { boxPassword, boxSite, knownPassword } from '../../src/story/box';
import { heartSpot, isBelow, mouthAt, sleeperSpots } from '../../src/story/burrow';
import { GRIP, KIT_LEDGE, KIT_START } from '../../src/story/beats/climb';
import { TOP, perchOf } from '../../src/story/climbRoute';
import { GARDEN_SPOT } from '../../src/story/deep';
import { climbSite, sapSite } from '../../src/story/deepSites';
import { ENDINGS, ENDING_NOS, endingDef, opensFrom, type EndingAfter, type EndingKind, type EndingNo } from '../../src/story/endings';
import { exitEnding, fireAt, newTally, standLayout, type ExitTally } from '../../src/story/exitStand';
import { CALL_PAUSE, JACKET_AT, foundToast } from '../../src/story/falseName';
import type { ShotTarget } from '../../src/story/gun';
import { TRAPPED_SECONDS, blockSpots, gateSpots } from '../../src/story/gunLine';
import { catchEnding, twentyFirstSpot } from '../../src/story/husks';
import { memoryId, mission, type ChapterNo, type MemoryNpc } from '../../src/story/ids';
import { fragmentCell } from '../../src/story/memories';
import { suggestName } from '../../src/story/names';
import { missionStatus } from '../../src/story/missions';
import { MOVIE_CAP, MOVIE_IDS, movieOf } from '../../src/story/movies';
import { rootWalls } from '../../src/story/rootWalls';
import { sceneFor } from '../../src/story/scenes';
import { StoryRig } from './harness';

// The endings audit (stage 10, Task 10; spec 10.3, 10.4 and 17; Review Focus 2 and 5). Each of the twenty endings is
// reached from its own trigger, alone, with only what the spec's table says it needs first in the endings book. The
// story's endings are played through the real beats, every one of them stepping together in the story rig, so a row
// passes only when nothing else fires beside it. A catch (10, 11) is the night's, so its rows are the pure rule and what
// the run does with it. Then the chains: the book filled in chain order opens each ending as it comes, through to the
// true one. The spec's table is written out here (SPEC), and the game is read against it: where the two part, the test
// says the spec's rule and is marked, never bent to the code.

const SEED = 1;
/** The worlds each trigger is walked in on its own: the places differ (a Husk's home, the root walls, where a newcomer lies). */
const SEEDS = [SEED, 7] as const;
const WAYFINDERS: readonly NpcId[] = ['mara', 'ivo', 'cass', 'oren'];

/** A book holding those endings. */
const book = (...ns: number[]): EndingsBook => Object.fromEntries(ns.map((n) => [n, { firstDay: 1, times: 1 }])) as EndingsBook;
const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const NINETEEN = range(1, 19);
const use = (kind: StoryUseKind): StoryInput => ({ kind: 'use', use: kind });

// ---- the spec's table (10.3), and how play goes on after each kind (10.1) ----

interface SpecRow {
  n: EndingNo;
  name: string;
  kind: EndingKind;
  /** The spec's trigger, in its own words (shortened). */
  trigger: string;
  /** "Needs first": the endings that must be in the book. */
  needs: readonly EndingNo[];
  after: EndingAfter;
}

const SPEC: readonly SpecRow[] = [
  { n: 1, name: 'All Together', kind: 'hard', trigger: 'at the exit, all 20 bullets hit Husks; nobody is left', needs: [], after: 'exit' },
  { n: 2, name: 'Someone Missing', kind: 'standard', trigger: 'at the exit, a miss or a shot person leaves someone stranded', needs: [], after: 'exit' },
  { n: 3, name: 'Not One Shot', kind: 'hidden', trigger: 'all 4 wayfinders trust you, and at the exit you ask everyone not to fire', needs: [], after: 'exit' },
  { n: 4, name: 'Staying Behind', kind: 'standard', trigger: 'you give your own bullet to someone else and stay', needs: [], after: 'exit' },
  { n: 5, name: 'Alone', kind: 'bad', trigger: 'with the stolen gun, you shoot whoever blocks you and leave alone', needs: [9], after: 'final' },
  { n: 6, name: 'The Last Bullet', kind: 'bad', trigger: 'with the stolen gun, you shoot people and then yourself; never shown', needs: [9], after: 'final' },
  { n: 7, name: 'The Heart', kind: 'hidden', trigger: 'with the stolen gun, you follow a Husk home to the first root and shoot it', needs: [9, 13], after: 'final' },
  { n: 8, name: 'The Maker', kind: 'hard', trigger: 'at the exit you keep a bullet (someone stays) and carry the gun out', needs: [7, 12], after: 'exit' },
  { n: 9, name: 'Nobody Remembers You', kind: 'bad', trigger: 'you open the box with the known password; it is wrong, and you are caught', needs: [], after: 'ordinary' },
  { n: 10, name: 'Died in the Maze', kind: 'bad', trigger: 'a Husk catches you, or night falls while you are shut out of the base', needs: [], after: 'ordinary' },
  { n: 11, name: 'Your Own Husk', kind: 'hidden', trigger: 'at night you find your own Husk and let it touch you', needs: [], after: 'ordinary' },
  { n: 12, name: 'Where the Gun Came From', kind: 'standard', trigger: 'you help Hollis remember who he is', needs: [], after: 'ordinary' },
  { n: 13, name: 'Following a Husk Home', kind: 'hard', trigger: 'before dawn you follow a Husk back to its burrow, unseen', needs: [], after: 'ordinary' },
  { n: 14, name: 'The Top of the Wall', kind: 'hard', trigger: 'you climb the 30 m wall', needs: [], after: 'ordinary' },
  { n: 15, name: 'The Wrong Wall', kind: 'bad', trigger: 'you burn the wrong root wall outside the sealed zone', needs: [], after: 'ordinary' },
  { n: 16, name: 'Forgetting', kind: 'standard', trigger: 'you drink the root sap and choose to forget everything', needs: [], after: 'ordinary' },
  { n: 17, name: 'The Newcomer', kind: 'standard', trigger: 'you are the first to reach a newly swallowed stranger', needs: [], after: 'ordinary' },
  { n: 18, name: "The Maze's Own", kind: 'hard', trigger: 'you survive three nights in a row out in the maze', needs: [], after: 'ordinary' },
  { n: 19, name: 'The Twenty-First', kind: 'hidden', trigger: 'at the dusk count there is one too many, and you find out who', needs: [11], after: 'ordinary' },
  { n: 20, name: 'Giving It Back', kind: 'true', trigger: 'you and Hollis reach the heart and do not shoot; he touches the light', needs: NINETEEN as EndingNo[], after: 'final' },
];

// ---- the rig ----

/** The story rig, keeping every cue the beats gave over its life. */
class Audit extends StoryRig {
  readonly cues: StoryCue[] = [];

  override step(inputs: readonly StoryInput[] = [], dt = 1): BeatsOut {
    const out = super.step(inputs, dt);
    this.cues.push(...out.cues);
    return out;
  }

  override jump(tp: TimePoint): BeatsOut {
    const out = super.jump(tp);
    this.cues.push(...out.cues);
    return out;
  }

  /**
   * Every ending the story reached, in order: an `ending` cue, the exit's `end`, and the gun line's `lastBullet`, which
   * is ending 6 (Game.lastBullet: the black, the one shot, and then runFlow's story 6).
   */
  get endings(): EndingNo[] {
    return this.cues.flatMap((c): EndingNo[] => (c.kind === 'ending' || c.kind === 'end' ? [c.n] : c.kind === 'lastBullet' ? [6] : []));
  }

  get toasts(): string[] {
    return this.cues.flatMap((c) => (c.kind === 'toast' ? [c.text] : []));
  }

  get said(): string[] {
    return this.cues.flatMap((c) => (c.kind === 'say' ? [c.text] : []));
  }

  /** These people have their memories back, since yesterday. */
  remember(...npcs: MemoryNpc[]): this {
    for (const npc of npcs) setFlag(this.people, mission(memoryId(npc)), this.day - 1);
    return this;
  }

  /** Waits (frames of 10 s, a day at most) until `npc` can be walked up to, and stands 1 m from them. */
  beside(npc: NpcId): this {
    for (let i = 0; i < 90 && !this.canTalk(npc); i++) this.step([], 10);
    const pose = this.staged.find((p) => p.id === npc);
    if (!pose || !this.canTalk(npc)) throw new Error(`${npc} was not there for a whole day (day ${this.day})`);
    return this.at(pose.x + 1, pose.z);
  }

  /** The uses offered within reach of where the player stands. */
  offered(): StoryUseKind[] {
    const p = this.player;
    return this.step([], 0).uses.filter((u) => Math.hypot(p.x - u.x, p.z - u.z) <= u.reach).map((u) => u.use);
  }

  /** A use pressed whether or not it is offered: what a stray key would send. */
  press(kind: StoryUseKind): BeatsOut {
    return this.step([use(kind)], 0);
  }

  override held(dt = 1, inputs: readonly StoryInput[] = []): BeatsOut {
    const out = super.held(dt, inputs);
    this.cues.push(...out.cues);
    return out;
  }
}

/**
 * A run at the start of chapter `ch`, with `b` as the browser's endings book: chapter 1 is a New Game, and a later one
 * starts as the chapter pick starts it (game/chapterStart), 30 s into its first morning.
 */
function at(ch: ChapterNo, b: EndingsBook = {}, seed = SEED): Audit {
  const r = ch === 1 ? new Audit(seed) : new Audit(seed, chapterSave(ch, seed));
  r.book = b;
  if (ch > 1) r.jump({ day: r.day + 1, phase: 'day', t: 30 });
  return r;
}

// ---- the stolen gun ----

/** The right password keyed into the box, and `gunTaken` played out: the gun line stands at its block. */
function takeGun(r: Audit): void {
  const { spot } = boxSite();
  r.at(spot.x, spot.z).use('keyBox');
  r.step([{ kind: 'keyed', code: boxPassword(r.story.name) }], 0);
  r.settle();
}

/** A shot at Ivo, held in your way. */
function shootIvo(r: Audit): void {
  const { blocker } = blockSpots();
  r.fire(blocker.x, blocker.z);
}

/** On the flight, the walk to the east gate, 6 m inside its mouth: the gate the audit leaves the base by. */
function toGate(r: Audit): BeatsOut {
  const m = GATE_MOUTHS.E;
  return r.at(m.x - m.ox * 6, m.z - m.oz * 6).step([], 0);
}

/**
 * A shot at Mara, the second in your way (A2), where the line has her: at once where Ivo stood when there is no way on,
 * and else in the gate you leave the base by, which the flight is walked to first.
 */
function shootMara(r: Audit): void {
  if (r.step([], 0).rules.pace !== 0) toGate(r);
  const now = r.step([], 0);
  expect(now.hud.objective).toBe(MARA_OBJECTIVE);
  const mara = now.hud.gun!.targets[0];
  expect(mara).toMatchObject({ kind: 'person', id: 'mara' });
  r.fire(mara.x, mara.z);
}

/** Both who block you shot: Ivo at the box, then Mara. */
function shootThrough(r: Audit): void {
  shootIvo(r);
  shootMara(r);
}

// ---- below ----

/** Down at the mouth by the sealed zone. */
function goDown(r: Audit): Audit {
  const m = mouthAt(r.world);
  r.at(m.x, m.z).use('goDown');
  if (!isBelow(r.player.x, r.player.z)) throw new Error('the way down led nowhere');
  return r;
}

function atHeart(r: Audit): Audit {
  const h = heartSpot();
  return r.at(h.x, h.z);
}

/** The Husk followed home, and the last second of the night it sinks in. */
const FOLLOWED = 3, SUNK_BY = 113;

/**
 * Husk FOLLOWED a step from its home late in the night, and you `behind` m behind it, out in the maze: it sinks. With
 * `hadYou`, it was searching for you a moment before. Where its home is.
 */
function followHome(r: Audit, behind = 8, hadYou = false): { x: number; z: number } {
  const home = cellCenter(huskHomes(r.world)[FOLLOWED]);
  r.at(home.x + behind, home.z).jump({ day: r.day, phase: 'night', t: 110 });
  if (hadYou) {
    r.husks.push({ id: FOLLOWED, x: home.x + 4, z: home.z, mode: 'search' });
    r.step([], 0.1);
    r.husks.length = 0;
  }
  r.husks.push({ id: FOLLOWED, x: home.x + 1, z: home.z, mode: 'patrol' });
  r.step([], 0.1);
  r.awake({ day: r.day, phase: 'night', t: SUNK_BY }, 0.1);
  return home;
}

// ---- the exit ----

const SKY: StoryInput = { kind: 'fire', yaw: 0, pitch: 1.2 };

/** The council sat yesterday and chose tonight (beats/council). */
function chooseTonight(r: Audit): void {
  setFlag(r.people, mission('council'), r.day - 1);
  r.story.final = { day: r.day, live: false, column: [], taken: [] };
}

/** Tonight's dusk, at the fire, and every scene it starts played out. */
function toDusk(r: Audit): void {
  r.atCell(YARD_CENTRE).jump({ day: r.day, phase: 'dusk', t: 1 });
  r.settle();
}

/**
 * The exit night, tonight, from the council's choice to the stand: the column forms at dusk, the door opens, the
 * ending's scene plays, and you stand armed with twenty bullets. What there is to hit.
 */
function toStand(r: Audit): ShotTarget[] {
  chooseTonight(r);
  toDusk(r);
  r.atCell(r.world.exit.cell).openExit();
  r.settle();
  const gun = r.step([], 0).hud.gun;
  if (!gun || gun.bullets !== 20) throw new Error('no stand at the exit');
  return [...gun.targets];
}

/** One bullet into each of these Husks. */
function hit(r: Audit, targets: readonly ShotTarget[], ids: readonly number[]): void {
  for (const id of ids) {
    const t = targets.find((q) => q.kind === 'husk' && q.id === id);
    if (!t) throw new Error(`Husk ${id} does not stand at the exit`);
    r.fire(t.x, t.z);
  }
}

/** The stand in chapter 4 with `b` in the book, played by `play`, and resolved: the endings it came to. */
function stand(b: EndingsBook, seed: number, play: (r: Audit, targets: readonly ShotTarget[]) => void, before?: (r: Audit) => void): EndingNo[] {
  const r = at(4, b, seed);
  before?.(r);
  play(r, toStand(r));
  r.step([], RESOLVE_SECONDS);
  return r.endings;
}

const trustAll = (r: Audit): void => {
  for (const id of WAYFINDERS) r.people.trust[id] = CONFIG.TRUST.max;
};

/** The numbers of the endings a run's actions record. */
const recorded = (actions: readonly FlowAction[]): EndingNo[] => actions.flatMap((a) => (a.kind === 'ending' ? [a.n] : []));
const FLOW = { status: 'playing', playerCell: 0, caughtTonight: true } as const;

// ---- each ending's own trigger: the endings it comes to with `b` as the book ----

const TRIGGERS: Record<EndingNo, (b: EndingsBook, seed?: number) => EndingNo[]> = {
  // Twenty bullets, twenty Husks.
  1: (b, seed = SEED) => stand(b, seed, (r, t) => hit(r, t, range(0, 19))),
  // A miss, then you and eighteen others: Hollis is stranded.
  2: (b, seed = SEED) => stand(b, seed, (r, t) => {
    r.step([SKY], 0);
    hit(r, t, range(0, 18));
  }),
  // The four wayfinders trust you, and the gun is lowered before any shot.
  3: (b, seed = SEED) => stand(b, seed, (r) => void r.use('lowerGun'), trustAll),
  // Every other Husk down, yours standing, and you choose to stay.
  4: (b, seed = SEED) => stand(b, seed, (r, t) => {
    hit(r, t, range(1, 19));
    r.use('stayBehind');
  }),
  // The gun stolen with the way out known: Ivo shot, Mara shot in the gate, the exit door won, your own Husk down, and out alone.
  5: (b, seed = SEED) => {
    const r = at(4, b, seed);
    takeGun(r);
    shootThrough(r);
    r.atCell(r.world.exit.cell).openExit();
    const own = standLayout(r.world.exit, r.seed, [OWN_HUSK], []).husks[0];
    r.fire(own.x, own.z);
    r.use('leaveAlone');
    return r.endings;
  },
  // The gun stolen with no way out and no way down: Ivo shot, Mara shot, and nothing left but the last bullet. With 13 in
  // the book a Husk's home is still a way on (SL-3), so there the flight's one night is waited out, with no Husk followed, first.
  6: (b, seed = SEED) => {
    const r = at(2, b, seed);
    takeGun(r);
    shootThrough(r);
    r.step([], TRAPPED_SECONDS);
    if (r.endings.length === 0 && b[13]) {
      r.jump({ day: r.day, phase: 'night', t: CONFIG.FINAL.holdAt });
      r.held(ROAD_SHUT_AFTER);
      r.held(TRAPPED_SECONDS);
    }
    return r.endings;
  },
  // The gun stolen with the way down known (Pell's map): Ivo shot, Mara shot in the gate, down at the mouth, and the first root shot.
  7: (b, seed = SEED) => {
    const r = at(2, b, seed).remember('pell');
    takeGun(r);
    shootThrough(r);
    atHeart(goDown(r)).use('shootHeart');
    return r.endings;
  },
  // You and seventeen freed, then out with two bullets kept: two stay.
  8: (b, seed = SEED) => stand(b, seed, (r, t) => {
    hit(r, t, range(0, 17));
    r.use('walkOut');
  }),
  // The password everyone knows, keyed into the set box: your own words, the bell, and you are caught.
  9: (b, seed = SEED) => {
    const r = at(2, b, seed);
    const { spot } = boxSite();
    r.at(spot.x, spot.z).use('keyBox');
    r.step([{ kind: 'keyed', code: knownPassword(r.story.name) }], 0);
    r.settle();
    return r.endings;
  },
  // A Husk that is not yours catches you: what the run does when the catch's fade is black.
  10: () => (catchEnding(1, false) === 10 ? recorded(runFlow({ kind: 'caught', night: 3 }, FLOW)) : []),
  // Your own Husk's touch, let come without a sprint: the story's ending 11, as Game.reachEnding hands it to the run.
  11: () => recorded(runFlow({ kind: 'story', n: catchEnding(OWN_HUSK, false) }, FLOW)),
  // Hollis remembers, the bundle from his old camp is fetched, and he knows the knot.
  12: (b, seed = SEED) => {
    const r = at(4, b, seed).remember('hollis');
    r.atCell(fragmentCell(r.world, 'oldcamp')).use('campTake');
    r.beside('hollis').use('campGive');
    return r.endings;
  },
  // A Husk that never had you tonight sinks at its home with you close behind, out of the base.
  13: (b, seed = SEED) => {
    const r = at(2, b, seed);
    followHome(r);
    return r.endings;
  },
  // Kit remembers, and by day her chalked route is climbed: twelve reaches, from her spot to the rim.
  14: (b, seed = SEED) => {
    const r = at(2, b, seed).remember('kit');
    const s = climbSite();
    r.at(s.x, s.z).climbRoute();
    return r.endings;
  },
  // The root wall mission open, a firebrand in hand, and a wall that is not the door's burnt through.
  15: (b, seed = SEED) => {
    const r = at(3, b, seed);
    for (const id of ['whisper', 'ready'] as const) setFlag(r.people, mission(id), r.day - 1);
    r.story.items.swings = 1;
    const wrong = rootWalls(r.world)[1];
    r.at(wrong.spot.x, wrong.spot.z).player.crouched = true;
    r.use('burnRoot');
    r.step([], 0);
    return r.endings;
  },
  // Sol remembers; the sap is tasted, and then drunk.
  16: (b, seed = SEED) => {
    const r = at(2, b, seed).remember('sol');
    const s = sapSite();
    r.at(s.x, s.z).use('tasteSap');
    r.use('drinkSap');
    return r.endings;
  },
  // The dusk before Arlo is found: you walk out to where he lies.
  17: (b, seed = SEED) => {
    const r = at(3, b, seed);
    r.jump({ day: 33, phase: 'dusk', t: 5 });
    r.step([], 0); // the frame after the jump stages him where he lies
    const arlo = r.staged.find((p) => p.id === 'arlo');
    if (!arlo) throw new Error('no newcomer lies out');
    r.at(arlo.x + 1, arlo.z).step([], 0.1);
    return r.endings;
  },
  // A New Game's first three dawns, each greeted in a far corner of the maze.
  18: (b, seed = SEED) => {
    const r = at(1, b, seed);
    const corner = cellCenter(0);
    for (let night = 1; night <= 3; night++) r.at(corner.x, corner.z).jump({ day: night, phase: 'dawn', t: 0 });
    return r.endings;
  },
  // Everyone home at the dusk count, and one too many: the figure past the light is looked at.
  19: (b, seed = SEED) => {
    const r = at(4, b, seed);
    r.jump({ day: r.day, phase: 'dusk', t: 31 });
    const s = twentyFirstSpot();
    r.at(s.x, s.z).use('twentyfirst');
    return r.endings;
  },
  // Hollis asked along, taken down, and let touch the light. Nothing is fired.
  20: (b, seed = SEED) => {
    const r = at(2, b, seed);
    r.beside('hollis').use('askHollis');
    atHeart(goDown(r)).use('touchHeart');
    return r.endings;
  },
};

// ---- the audit ----

describe("the spec's table (10.3): each ending's name, kind, what it needs first and how play goes on", () => {
  test.each(SPEC)('ending $n, $name: $kind, then $after', (row) => {
    const def = endingDef(row.n);
    expect({ name: def.name, kind: def.kind, needs: [...def.needs], after: def.after }).toEqual({
      name: row.name, kind: row.kind, needs: [...row.needs], after: row.after,
    });
    // The book's own gate is those needs, and nothing more.
    expect(endingOpen(book(...row.needs), row.n)).toBe(true);
    for (const need of row.needs) expect(endingOpen(book(...row.needs.filter((m) => m !== need)), row.n), `without ${need}`).toBe(false);
  });

  test('the kinds are standard 5, hard 5, bad 5, hidden 4 and true 1', () => {
    const count = (k: EndingKind): number => ENDINGS.filter((e) => e.kind === k).length;
    expect(SPEC.map((r) => r.n)).toEqual([...ENDING_NOS]);
    expect([count('standard'), count('hard'), count('bad'), count('hidden'), count('true')]).toEqual([5, 5, 5, 4, 1]);
  });

  test('ordinary endings (9 to 19) go on from the dawn before; exit endings (1, 2, 3, 4 and 8) offer a retry; the other final ones (5, 6, 7 and 20) end the run', () => {
    const kinds = (n: EndingNo): string[] => runFlow({ kind: 'story', n }, FLOW).map((a) => (a.kind === 'end' ? `end${a.retry ? ' retry' : ''}` : a.kind));
    for (const n of ENDING_NOS) {
      const after: EndingAfter = n >= 9 && n <= 19 ? 'ordinary' : [1, 2, 3, 4, 8].includes(n) ? 'exit' : 'final';
      expect(endingDef(n).after, `ending ${n}`).toBe(after);
      expect(kinds(n), `ending ${n}`).toEqual(after === 'ordinary' ? ['ending', 'reload'] : after === 'exit' ? ['ending', 'end retry'] : ['ending', 'clearSave', 'end']);
    }
  });
});

describe('each trigger on its own, with only what it needs first in the book (spec 17)', () => {
  test.each(SPEC)('ending $n, $name: $trigger', ({ n, needs }) => {
    for (const seed of SEEDS) expect(TRIGGERS[n](book(...needs), seed), `seed ${seed}`).toEqual([n]);
  });

  describe("the exit's arithmetic (spec 8.1), on the tally alone", () => {
    const H = ALL_HUSKS;
    const shoot = (...hits: (number | null)[]): ExitTally => {
      const t = newTally();
      for (const h of hits) fireAt(t, h === null ? null : { kind: 'husk', id: h, x: 0, z: 0, size: 1 });
      return t;
    };

    test('1: twenty hits on Husks 0 to 19', () => {
      expect(exitEnding(shoot(...range(0, 19)), H, {})).toBe(1);
    });

    test('2: a miss, then hits on 0 to 18', () => {
      expect(exitEnding(shoot(null, ...range(0, 18)), H, {})).toBe(2);
    });

    test('3: everyone agreed not to fire', () => {
      const t = newTally();
      t.asked = 'agreed';
      expect(exitEnding(t, H, {})).toBe(3);
    });

    test('4: hits on 1 to 19, then you stay; or a miss, then the last bullet on someone else', () => {
      const t = shoot(...range(1, 19));
      t.choice = 'stay';
      expect(exitEnding(t, H, {})).toBe(4);
      expect(exitEnding(shoot(null, ...range(1, 19)), H, {})).toBe(4);
    });

    test('8: you and seventeen freed, then out with two bullets, with 7 and 12 in the book', () => {
      const t = shoot(...range(0, 17));
      t.choice = 'walk';
      expect(t.bullets).toBe(2);
      expect(exitEnding(t, H, book(7, 12))).toBe(8);
    });
  });

  test('2, the other way: a person shot is lost, and with every Husk left standing brought down it is still Someone Missing', () => {
    const r = at(4);
    const targets = toStand(r);
    const people = targets.filter((t) => t.kind === 'person');
    expect(people).toHaveLength(19);
    const near = people.reduce((a, b) => (Math.hypot(a.x - r.player.x, a.z - r.player.z) <= Math.hypot(b.x - r.player.x, b.z - r.player.z) ? a : b));
    expect(r.fire(near.x, near.z).cues).toContainEqual({ kind: 'cut' });
    const left = r.step([], 0).hud.gun!.targets.flatMap((t) => (t.kind === 'husk' ? [t.id] : []));
    expect(left).toHaveLength(19);
    hit(r, targets, left);
    r.step([], RESOLVE_SECONDS);
    expect(r.endings).toEqual([2]);
    expect(r.ending?.lost).toHaveLength(1);
  });

  test('6 is one cue after a silence, and only once people are shot: no ending cue, no scene and no word from the story (its movie is the run\'s, after the black and the shot)', () => {
    const r = at(2, book(9));
    takeGun(r);
    const { you } = blockSpots();
    const shot: StoryCue[] = [{ kind: 'sound', id: 'shot', at: { x: you.x, z: you.z } }, { kind: 'cut' }];
    let from = r.cues.length;
    shootIvo(r);
    expect(r.cues.slice(from)).toEqual(shot);
    // "You shoot people" (10.3): with Ivo alone shot and no way on, nothing follows but Mara, in your way, and her words.
    from = r.cues.length;
    for (let i = 0; i < 40; i++) r.step([], 1);
    expect(r.cues.slice(from)).toEqual(MARA_LINES.map((text) => ({ kind: 'say', who: 'mara', text })));
    expect(r.endings).toEqual([]);
    from = r.cues.length;
    shootMara(r);
    expect(r.cues.slice(from)).toEqual(shot);
    // Short of TRAPPED_SECONDS, nothing at all.
    r.step([], TRAPPED_SECONDS - 0.5);
    expect(r.cues.slice(from + 2)).toEqual([]);
    r.step([], 0.5);
    expect(r.cues.slice(from + 2)).toEqual([{ kind: 'lastBullet' }]);
    expect(r.cues.some((c) => c.kind === 'ending')).toBe(false);
    // And only once.
    r.step([], TRAPPED_SECONDS);
    expect(r.endings).toEqual([6]);
  });

  test('7, as the spec words it (needs 9 and 13): in chapter 2, with the exit not found and Pell not remembering, the stolen gun, a Husk followed home, and the first root shot', () => {
    for (const seed of SEEDS) {
      const r = at(2, book(9, 13), seed);
      expect([r.done('exit'), r.done('code'), r.done(memoryId('pell'))]).toEqual([false, false, false]);
      takeGun(r);
      shootThrough(r);
      // No way out and no map of Pell's: the Husks' road alone is a way on, and the flight says so.
      r.step([], TRAPPED_SECONDS + ROAD_SHUT_AFTER);
      expect(r.endings).toEqual([]);
      expect(r.step([], 0).hud.objective).toBe(FOLLOW_OBJECTIVE);
      const m = mouthAt(r.world);
      expect(r.at(m.x, m.z).offered()).not.toContain('goDown'); // the mouth is Pell's map's: not this road
      const hole = followHome(r);
      expect(r.endings).toEqual([]); // 13 is in the book: the hole, and no ending
      r.at(hole.x + 1, hole.z).use('goDown');
      expect(isBelow(r.player.x, r.player.z)).toBe(true);
      r.step([], 0); // the burrow's beat sees you below, a frame before the flight reads it
      expect(r.step([], 0).hud.objective).toBe(BELOW_FLIGHT);
      atHeart(r).use('shootHeart');
      expect(r.endings, `seed ${seed}`).toEqual([7]);
    }
  });

  test("7, the same road at the held night's mark: the flight holds its one night, and a Husk can still be followed home in it", () => {
    const r = at(2, book(9, 13));
    takeGun(r);
    shootThrough(r);
    const home = cellCenter(huskHomes(r.world)[FOLLOWED]);
    r.at(home.x + 8, home.z).jump({ day: r.day, phase: 'night', t: CONFIG.FINAL.holdAt });
    expect(r.step([], 0).rules.holdNight).toBe(true);
    // The clock stands at the mark from here (the game's holdClock): frames of no clock time, each a step for the story.
    r.husks.push({ id: FOLLOWED, x: home.x + 1, z: home.z, mode: 'patrol' });
    r.held(0.1);
    expect(r.cues).toContainEqual({ kind: 'sinkHusk', id: FOLLOWED });
    r.husks.length = 0;
    for (let i = 0; i < 20; i++) r.held(0.1);
    expect(r.endings).toEqual([]);
    r.at(home.x + 1, home.z).use('goDown');
    expect(isBelow(r.player.x, r.player.z)).toBe(true);
    atHeart(r).use('shootHeart');
    expect(r.endings).toEqual([7]);
  });

  test('7, the road missed: held, with every Husk gone home and none followed, there is no way on, and the one cue follows', () => {
    const r = at(2, book(9, 13));
    takeGun(r);
    shootThrough(r);
    r.atCell(0).jump({ day: r.day, phase: 'night', t: CONFIG.FINAL.holdAt });
    r.husks.push({ id: FOLLOWED, x: r.player.x + 20, z: r.player.z, mode: 'patrol' });
    for (let i = 0; i < 30; i++) r.held(1);
    expect(r.endings).toEqual([]); // a Husk is still out: the road is open
    r.husks.length = 0;
    r.held(ROAD_SHUT_AFTER - 0.5);
    expect(r.endings).toEqual([]);
    r.held(0.5);
    r.held(TRAPPED_SECONDS);
    expect(r.endings).toEqual([6]);
  });

  test('7 by the way out too (chapter 4, the exit found): the same Husk followed home on the run for the door', () => {
    const r = at(4, book(9, 13));
    takeGun(r);
    shootThrough(r);
    const hole = followHome(r);
    expect(r.endings).toEqual([]);
    r.at(hole.x + 1, hole.z).use('goDown');
    expect(isBelow(r.player.x, r.player.z)).toBe(true);
    atHeart(r).use('shootHeart');
    expect(r.endings).toEqual([7]);
  });

  test('the stolen gun and the exit night never meet: with the gun out, the night the council chose does not start, and the door opens on your own Husk alone', () => {
    const r = at(4, book(9));
    chooseTonight(r);
    const chosen = structuredClone(r.story.final);
    takeGun(r);
    shootThrough(r);
    toDusk(r);
    expect(r.story.final).toEqual(chosen);
    r.atCell(r.world.exit.cell).openExit();
    r.settle();
    expect(r.scenes.filter((id) => id === 'finalStart' || id === 'ending')).toEqual([]);
    expect(r.done('final')).toBe(false);
    // One stand, the gun line's: eighteen bullets, your own Husk, and none of the exit's three choices.
    const door = r.step([], 0);
    expect(door.hud.gun?.bullets).toBe(18);
    expect(door.hud.gun?.targets).toEqual([expect.objectContaining({ kind: 'husk', id: OWN_HUSK })]);
    expect(r.offered()).toEqual([]);
    expect(r.cues.filter((c) => c.kind === 'husks')).toHaveLength(1);
    const own = standLayout(r.world.exit, r.seed, [OWN_HUSK], []).husks[0];
    r.fire(own.x, own.z);
    r.use('leaveAlone');
    r.step([], RESOLVE_SECONDS);
    expect(r.endings).toEqual([5]);

    // Out in the maze at that dusk, the night is not put off either: with the gun out, nothing of it moves.
    const out = at(4, book(9));
    chooseTonight(out);
    takeGun(out);
    shootThrough(out);
    out.atCell(out.world.exit.cell).jump({ day: out.day, phase: 'dusk', t: 1 });
    expect(out.story.final).toEqual(chosen);
    expect(out.toasts).not.toContain(MISSED_TOAST);
    // Without the gun, the same dusk out there is the night missed, as ever.
    const missed = at(4);
    chooseTonight(missed);
    missed.atCell(missed.world.exit.cell).jump({ day: missed.day, phase: 'dusk', t: 1 });
    expect(missed.toasts).toContain(MISSED_TOAST);
    expect(missed.story.final?.day).toBe(missed.day + 1);
  });

  test('9 also ends the stolen-gun line when the gun is put down (stage 7, Decision 14: caught, as the spec\'s 9 is)', () => {
    const r = at(2);
    takeGun(r);
    r.use('putDown');
    expect(r.endings).toEqual([9]);
    expect(r.cues.find((c) => c.kind === 'ending')).toEqual({ kind: 'ending', n: 9 });
  });

  test("9 before Mara too (A2): the gun put down in her block, at the box or in the gate, is caught, and its fire is filmed without Ivo", () => {
    for (const ch of [2, 4] as const) {
      const r = at(ch, book(9));
      takeGun(r);
      shootIvo(r);
      if (ch === 4) toGate(r);
      expect(r.step([], 0).hud.objective).toBe(MARA_OBJECTIVE);
      r.use('putDown');
      expect(r.endings, `chapter ${ch}`).toEqual([9]);
      expect(r.cues.find((c) => c.kind === 'ending')).toEqual({ kind: 'ending', n: 9, site: { gone: ['ivo'] } });
    }
  });

  test('10: a catch by any Husk but your own, or by your own at a sprint; one catch is counted, and the dawn before reloads', () => {
    expect([catchEnding(1, false), catchEnding(19, false), catchEnding(null, false), catchEnding(OWN_HUSK, true)]).toEqual([10, 10, 10, 10]);
    expect(runFlow({ kind: 'caught', night: 3 }, FLOW)).toEqual([{ kind: 'countCaught' }, { kind: 'ending', n: 10 }, { kind: 'reload' }]);
  });

  test('10 below (spec 5.7: dying there is ending 10): a sleeper woken, at that sleeper', () => {
    const r = goDown(at(2, book(13)).remember('pell'));
    const s = sleeperSpots()[0];
    r.at(s.x + Math.sin(s.yaw), s.z - Math.cos(s.yaw));
    for (let i = 0; i < 20; i++) r.step([], 0.1);
    expect(r.endings).toEqual([10]);
    expect(r.cues.find((c) => c.kind === 'ending')).toEqual({ kind: 'ending', n: 10, site: { site: s } });
  });

  test('11: your own Husk, and only while you are not sprinting; no catch is counted', () => {
    expect(catchEnding(OWN_HUSK, false)).toBe(11);
    expect(runFlow({ kind: 'story', n: 11 }, FLOW)).toEqual([{ kind: 'ending', n: 11 }, { kind: 'reload' }]);
  });
});

describe('a need missing gives nothing', () => {
  test('3: with one wayfinder who does not trust you, they refuse, and the gun must speak', () => {
    const r = at(4);
    trustAll(r);
    r.people.trust.oren = 0;
    toStand(r);
    r.use('lowerGun');
    r.step([], RESOLVE_SECONDS);
    expect(r.said).toContain(REFUSED);
    expect(r.said).not.toContain(AGREED);
    expect(r.endings).toEqual([]);
    expect(r.offered()).not.toContain('lowerGun');
  });

  test('5: you still need your own Husk: at the door, while it stands, there is no walking out', () => {
    const r = at(4, book(9));
    takeGun(r);
    shootThrough(r);
    r.atCell(r.world.exit.cell).openExit();
    expect(r.offered()).not.toContain('leaveAlone');
    r.press('leaveAlone');
    expect(r.endings).toEqual([]);
  });

  test('9: before the box is set (the trial\'s day), there is nothing to key', () => {
    const r = at(1);
    const { spot } = boxSite();
    expect(r.at(spot.x, spot.z).offered()).not.toContain('keyBox');
    r.press('keyBox');
    expect(r.cues.some((c) => c.kind === 'keypad')).toBe(false);
  });

  test('7: no shot at the heart without the stolen gun in flight', () => {
    // Below with no gun at all.
    const none = atHeart(goDown(at(2, book(9, 13)).remember('pell')));
    expect(none.offered()).toEqual([]);
    none.press('shootHeart');
    expect(none.endings).toEqual([]);
    // The gun taken, Ivo still standing: you are held at the block, and no way down is a way round him.
    const held = at(2, book(9, 13)).remember('pell');
    takeGun(held);
    expect(held.step([], 0).rules.pace).toBe(0);
    expect(held.offered()).toEqual(['putDown']);
  });

  test('7: with no 13 in the book there is no way down: none at the mouth, and a Husk followed home is ending 13 itself', () => {
    const r = at(4, book(9)).remember('pell');
    takeGun(r);
    shootThrough(r);
    const m = mouthAt(r.world);
    expect(r.at(m.x, m.z).offered()).not.toContain('goDown');
    r.press('goDown');
    expect(isBelow(r.player.x, r.player.z)).toBe(false);
    const hole = followHome(r);
    expect(r.endings).toEqual([13]);
    expect(r.at(hole.x + 1, hole.z).offered()).not.toContain('goDown');
  });

  test('13: a Husk that had you tonight, or one you were not close behind, sinks with no ending', () => {
    const seen = at(2);
    followHome(seen, 8, true);
    expect(seen.cues).toContainEqual({ kind: 'sinkHusk', id: FOLLOWED });
    expect(seen.endings).toEqual([]);
    const far = at(2);
    followHome(far, 15);
    expect(far.cues).toContainEqual({ kind: 'sinkHusk', id: FOLLOWED });
    expect(far.endings).toEqual([]);
  });

  test('8: with 7 or 12 missing, the same stand is ending 2', () => {
    for (const b of [book(7), book(12), book()]) expect(TRIGGERS[8](b)).toEqual([2]);
    const t = newTally();
    for (const id of range(0, 17)) fireAt(t, { kind: 'husk', id, x: 0, z: 0, size: 1 });
    t.choice = 'walk';
    expect([exitEnding(t, ALL_HUSKS, book(7)), exitEnding(t, ALL_HUSKS, book(12))]).toEqual([2, 2]);
  });

  test('19: with no 11 in the book, no twenty-first comes to the count', () => {
    const r = at(4);
    const out = r.jump({ day: r.day, phase: 'dusk', t: 31 });
    const s = twentyFirstSpot();
    expect(r.at(s.x, s.z).offered()).not.toContain('twentyfirst');
    r.press('twentyfirst');
    expect(out.props.some((p) => p.id === 'husk21')).toBe(false);
    expect(r.said).toEqual(['Twenty. Everyone is home.']);
    expect(r.endings).toEqual([]);
  });

  describe('20: with any one of the other nineteen left out', () => {
    const without = (n: number): EndingsBook => book(...NINETEEN.filter((m) => m !== n));

    test('the book keeps it shut, and the Giving it back card stays off the board', () => {
      const r = at(2);
      for (const n of NINETEEN) {
        expect(endingOpen(without(n), 20), `without ${n}`).toBe(false);
        expect(missionStatus('giveback', r.people.story.flags, r.day, without(n)), `without ${n}`).toBe('locked');
      }
    });

    test('Hollis cannot be asked along', () => {
      const r = at(2, book(...NINETEEN)).beside('hollis');
      expect(r.offered()).toContain('askHollis');
      for (const n of NINETEEN) {
        r.book = without(n);
        expect(r.offered(), `without ${n}`).not.toContain('askHollis');
        r.press('askHollis');
        expect(r.said, `without ${n}`).toEqual([]);
      }
    });

    test('and at the heart, with Hollis beside you, his hand is not offered', () => {
      const r = at(2, book(...NINETEEN));
      r.beside('hollis').use('askHollis');
      atHeart(goDown(r));
      for (const n of NINETEEN) {
        r.book = without(n);
        expect(r.offered(), `without ${n}`).not.toContain('touchHeart');
        r.press('touchHeart');
      }
      expect(r.endings).toEqual([]);
      r.book = book(...NINETEEN);
      r.use('touchHeart');
      expect(r.endings).toEqual([20]);
    });
  });
});

describe('ending 20 fires nothing, and ending 7 needs the gun (Review Focus 5)', () => {
  test('20: no shot is heard on the way to it, and without Hollis the heart offers nothing', () => {
    const r = at(2, book(...NINETEEN));
    r.beside('hollis').use('askHollis');
    atHeart(goDown(r)).use('touchHeart');
    expect(r.endings).toEqual([20]);
    expect(r.cues.some((c) => c.kind === 'sound' && c.id === 'shot')).toBe(false);
    const alone = atHeart(goDown(at(2, book(...NINETEEN))));
    expect(alone.offered()).toEqual([]);
  });

  test('with the stolen gun in flight the heart offers the shot and never Hollis\'s hand, whatever the book holds', () => {
    const r = at(2, book(...NINETEEN)).remember('pell');
    r.beside('hollis').use('askHollis');
    takeGun(r);
    shootThrough(r);
    atHeart(goDown(r));
    expect(r.offered()).toEqual(['shootHeart']);
    r.press('touchHeart');
    expect(r.endings).toEqual([]);
    r.use('shootHeart');
    expect(r.endings).toEqual([7]);
    expect(r.cues.filter((c) => c.kind === 'sound' && c.id === 'shot')).toHaveLength(3); // Ivo, Mara, then the root
  });
});

describe('the "needs first" column is the intended path, not a lock on the gun (spec 8)', () => {
  test('the right password works on a first play: 5 and 6 with an empty book, and 7 with only the way down (13)', () => {
    expect(TRIGGERS[5](book())).toEqual([5]);
    expect(TRIGGERS[6](book())).toEqual([6]);
    expect(TRIGGERS[7](book(13))).toEqual([7]);
  });

  test('SL-10: a save with no name is asked for it at the box before anything is keyed, and the password it then opens to is that name\'s own letter', () => {
    const r = at(2);
    r.story.name = null; // an old save that passed the trial unnamed, at the box before the day's first frame in the base
    const { spot } = boxSite();
    const asked = r.at(spot.x, spot.z).use('keyBox');
    expect(asked.cues).toEqual([{ kind: 'nameEntry', suggestion: suggestName(r.seed) }]);
    expect(r.cues.some((c) => c.kind === 'keypad')).toBe(false);
    r.step([], 0); // the entry answers
    expect(r.story.name).toBe(suggestName(r.seed));
    expect(r.cues.filter((c) => c.kind === 'keypad')).toHaveLength(1);
    r.step([{ kind: 'keyed', code: boxPassword(r.story.name) }], 0);
    r.settle();
    expect(r.scenes).toContain('gunTaken');
    expect(r.step([], 0).hud.gun?.bullets).toBe(20);
  });

  test('the path itself (10.4): no clue on a first play; with 9 in the book, two clues name Mara and tell the password, and it opens the box', () => {
    const first = at(2);
    expect(missionStatus('falsename', first.people.story.flags, first.day, first.book)).toBe('locked');
    expect(first.at(JACKET_AT.x, JACKET_AT.z).offered()).not.toContain('readJacket');

    const r = at(2, book(9));
    expect(missionStatus('falsename', r.people.story.flags, r.day, r.book)).toBe('open');
    r.at(JACKET_AT.x, JACKET_AT.z).use('readJacket');
    r.beside('mara').use('callLena');
    r.step([], CALL_PAUSE);
    expect(r.done('falsename')).toBe(true);
    const told = foundToast(r.story.name);
    expect(told).toContain(boxPassword(r.story.name));
    expect(r.toasts).toContain(told);
    takeGun(r);
    expect(r.step([], 0).hud.gun?.bullets).toBe(20);
    expect(r.endings).toEqual([]);
  });
});

describe('the movies', () => {
  test.each(ENDING_NOS.map((n) => ({ n })))('ending $n has its movie, within its cap, ending on black', ({ n }) => {
    const id = movieOf(n);
    const scene = sceneFor(id);
    expect(scene.id).toBe(`end${n}`);
    expect(scene.length).toBeLessThanOrEqual(MOVIE_CAP[id]);
    const fades = scene.cues.filter((c) => c.kind === 'fade').sort((a, b) => a.t - b.t);
    const last = fades.at(-1)!;
    expect(last.to).toBe(1);
    expect(last.t + last.over).toBeLessThanOrEqual(scene.length);
    expect(scene.cues.some((c) => c.kind === 'card')).toBe(false); // no narrator
  });

  test("ending 6's movie starts black, and has no shot and no line of yours; only 7's and 8's have a shot", () => {
    const end6 = sceneFor(movieOf(6));
    expect(movieOf(6)).toBe('end6');
    expect(end6.cues.filter((c) => c.t === 0 && c.kind === 'fade')).toEqual([{ t: 0, kind: 'fade', to: 1, over: 0 }]);
    expect(end6.lines.some((l) => l.who === 'you')).toBe(false);
    const withShot = MOVIE_IDS.filter((id) => sceneFor(id).cues.some((c) => c.kind === 'sound' && c.id === 'shot'));
    expect(withShot).toEqual(['end7', 'end8']);
  });
});

describe('the chains (spec 10.4 and 17)', () => {
  /** The order the book fills in: the endings a first play can reach, the stolen gun's, then the heart and the maker. */
  const ORDER: readonly EndingNo[] = [10, 11, 12, 13, 14, 15, 16, 17, 18, 9, 19, 1, 2, 3, 4, 5, 6, 7, 8];

  test('filled in chain order, the book opens each ending as it comes, its trigger fires with the book as it then stands, and the nineteenth opens the true one', () => {
    let b: EndingsBook = {};
    for (const n of ORDER) {
      expect(endingOpen(b, 20), `20 before ${n}`).toBe(false);
      expect(endingOpen(b, n), `ending ${n}`).toBe(true);
      expect(TRIGGERS[n](b), `ending ${n}`).toEqual([n]);
      b = recordEnding(b, n, 5).book;
    }
    expect([...ORDER].sort((x, y) => x - y)).toEqual(NINETEEN);
    expect(endingOpen(b, 20)).toBe(true);
    // The card opens, Hollis comes, and at the heart his touch is the true ending.
    const r = at(2, b);
    expect(missionStatus('giveback', r.people.story.flags, r.day, b)).toBe('open');
    expect(r.beside('hollis').offered()).toContain('askHollis');
    expect(TRIGGERS[20](b)).toEqual([20]);
  });

  test('the orders that must fail: 7 before 13 or 9, 8 before 7 or 12, 19 before 11, and 20 before any of the rest', () => {
    expect(endingOpen(book(9), 7)).toBe(false);
    expect(endingOpen(book(13), 7)).toBe(false);
    expect(endingOpen(book(9, 13), 7)).toBe(true);
    expect(endingOpen(book(12), 8)).toBe(false);
    expect(endingOpen(book(7), 8)).toBe(false);
    expect(endingOpen(book(7, 12), 8)).toBe(true);
    expect(endingOpen(book(), 19)).toBe(false);
    expect(endingOpen(book(11), 19)).toBe(true);
    for (const n of [5, 6] as const) expect([endingOpen(book(), n), endingOpen(book(9), n)]).toEqual([false, true]);
    expect(endingOpen(book(...range(1, 18)), 20)).toBe(false);
  });

  test('what each ending opens: 9 the stolen gun\'s three, 13 and 9 the heart, 7 and 12 the maker, 11 the twenty-first, and every one of them the truth', () => {
    expect(opensFrom(9)).toEqual([5, 6, 7, 20]);
    expect(opensFrom(13)).toEqual([7, 20]);
    expect(opensFrom(7)).toEqual([8, 20]);
    expect(opensFrom(12)).toEqual([8, 20]);
    expect(opensFrom(11)).toEqual([19, 20]);
    for (const n of NINETEEN) expect(opensFrom(n as EndingNo), `ending ${n}`).toContain(20);
    expect(opensFrom(20)).toEqual([]);
  });
});

// ---- where the game and the spec parted, and no longer do ----

describe('where the game was not the spec, and now is', () => {
  test("14 (spec 10.3: 'The climb itself is a short playable route that Kit shows you, at one fixed place on a wall.'): the Use at Kit's chalk mark is the first reach and no ending; the wall is climbed mark by mark, and only the rim is the ending", () => {
    const s = climbSite();
    const r = at(2).remember('kit').at(s.x, s.z);
    const first = r.use('climbWall');
    expect(first.cues).toEqual([{ kind: 'say', who: 'kit', text: KIT_START }]); // Kit shows it
    expect(first.rules.perch).toEqual({ x: s.x, z: s.z, y: 0 });
    expect(r.endings).toEqual([]);
    // Most of the way up is still no ending: eleven reaches, both ledges behind you, the eye 25 m off the ground.
    const high = at(2).remember('kit').at(s.x, s.z);
    const out = high.climbRoute(TOP - 1);
    expect(out.rules.perch).toEqual(perchOf(TOP - 1));
    expect(out.rules.perch!.y).toBeGreaterThan(25);
    expect(out.hud.meter).toMatchObject({ label: GRIP });
    expect(high.endings).toEqual([]);
    expect(high.said).toEqual([KIT_START, KIT_LEDGE, KIT_LEDGE]);
    // The last reach, to the rim, is the ending, once, with the site its movie is filmed at.
    const top = at(2).remember('kit').at(s.x, s.z);
    top.climbRoute();
    expect(top.cues.filter((c) => c.kind === 'ending')).toEqual([{ kind: 'ending', n: 14, site: { site: s, garden: GARDEN_SPOT } }]);
  });

  test('14 is by day and never on the exit night: at dusk and at night the route is not offered, and with the final run on (the night held, the gates held) it is not either', () => {
    const s = climbSite();
    const r = at(2).remember('kit').at(s.x, s.z);
    expect(r.offered()).toContain('climbWall');
    r.jump({ day: r.day, phase: 'dusk', t: 5 });
    expect(r.offered()).not.toContain('climbWall');
    r.jump({ day: r.day, phase: 'night', t: 5 });
    expect(r.offered()).not.toContain('climbWall');
    expect(r.press('climbWall').rules.perch).toBeUndefined(); // and a stray key starts nothing
    // The exit night itself: the council chose tonight, the column has formed at dusk, and the night is held for the walk.
    const run = at(4).remember('kit');
    chooseTonight(run);
    toDusk(run);
    run.at(s.x, s.z);
    const walk = run.step([], 1).rules;
    expect([walk.exitLive, walk.holdNight, walk.gatesHeld]).toEqual([true, true, true]);
    expect(run.offered()).not.toContain('climbWall');
    expect(run.press('climbWall').rules.perch).toBeUndefined();
    run.awake({ day: run.day, phase: 'night', t: 20 });
    expect(run.offered()).not.toContain('climbWall');
    expect(run.endings).toEqual([]);
  });
});

// A2 (spec 10.3: 'you shoot whoever blocks you', 'you shoot people'; 6.3: Ivo is the 'first to block you'; 6.4: Mara
// 'guards the gun so fiercely: she never wants anyone to leave others behind again'). Two block you, in that order, and
// no ending of the stolen gun's but 9 is reached with either of them standing.
describe('the stolen gun has two in your way: Ivo first, then Mara (A2)', () => {
  /** The person the gun's stand has in your way now. */
  const blocker = (r: Audit): unknown[] => (r.step([], 0).hud.gun?.targets ?? []).map((t) => (t.kind === 'person' ? t.id : t.kind));

  test('5: past Ivo the way to the door is through a gate, and Mara is in it; nobody walks round her, and only her shot is a way on', () => {
    for (const seed of SEEDS) {
      const r = at(4, book(9), seed);
      takeGun(r);
      expect([r.step([], 0).hud.objective, blocker(r)]).toEqual([BLOCK_OBJECTIVE, ['ivo']]);
      shootIvo(r);
      expect(r.step([], 0).rules.pace).not.toBe(0); // the flight: the base is yours to cross
      const met = toGate(r);
      expect(met.cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: gateSpots('E').you }]);
      expect([r.player.x, r.player.z]).toEqual([gateSpots('E').you.x, gateSpots('E').you.z]);
      const stand = r.step([], 0);
      expect([stand.hud.objective, blocker(r)]).toEqual([MARA_OBJECTIVE, ['mara']]);
      expect(stand.rules).toMatchObject({ pace: 0, armed: true, gatesHeld: true, holdNight: true, sleep: false });
      expect(r.offered()).toEqual(['putDown']);
      // She is held in the gate, where the shot will find her; Ivo is nowhere.
      const mara = gateSpots('E').blocker;
      expect(r.staged.find((p) => p.id === 'mara')).toMatchObject({ x: mara.x, z: mara.z, onStage: true });
      expect(r.staged.find((p) => p.id === 'ivo')?.onStage).toBe(false);
      shootMara(r);
      expect(r.step([], 0).rules.pace).not.toBe(0);
      expect(r.endings).toEqual([]);
      r.atCell(r.world.exit.cell).openExit();
      const own = standLayout(r.world.exit, r.seed, [OWN_HUSK], []).husks[0];
      r.fire(own.x, own.z);
      r.use('leaveAlone');
      expect(r.endings, `seed ${seed}`).toEqual([5]);
      expect(r.cues.find((c) => c.kind === 'ending')).toEqual({ kind: 'ending', n: 5, site: { gone: ['ivo', 'mara'] } });
    }
  });

  test('6: with no way on, Ivo shot is not the end: Mara stands where he stood, and ending 6 follows only her shot too, never while one of them stands', () => {
    const r = at(2, book(9));
    takeGun(r);
    shootIvo(r);
    expect([r.step([], 0).hud.objective, blocker(r)]).toEqual([MARA_OBJECTIVE, ['mara']]);
    const { blocker: stood } = blockSpots();
    expect(r.staged.find((p) => p.id === 'mara')).toMatchObject({ x: stood.x, z: stood.z, onStage: true });
    r.step([], 60);
    expect(r.endings).toEqual([]);
    expect(r.offered()).toEqual(['putDown']); // the one thing offered, and it is the caught road
    shootMara(r);
    r.step([], TRAPPED_SECONDS);
    expect(r.endings).toEqual([6]);
  });

  test('after the shots neither is seen, said or staged again in the run: the flight through the base, the night, and below to the heart', () => {
    const r = at(2, book(9, 13)).remember('pell');
    takeGun(r);
    shootThrough(r);
    const from = r.cues.length;
    const seen: boolean[] = [];
    const look = (): void => void seen.push(...(['ivo', 'mara'] as const).map((id) => r.staged.find((p) => p.id === id)?.onStage === false));
    // Back through the base, past the fire and every gate, into the dusk and the held night.
    for (const d of ['N', 'E', 'S', 'W'] as const) {
      const m = GATE_MOUTHS[d];
      r.at(m.x - m.ox * 6, m.z - m.oz * 6).step([], 1);
      look();
    }
    // At the fire through the dusk: with the gun out there is no count, so Rook never calls two who were shot home.
    toDusk(r);
    const fire = BASE_PROPS.find((q) => q.id === 'campfire')!;
    r.at(fire.x + 3, fire.z);
    expect(Math.hypot(r.player.x - fire.x, r.player.z - fire.z)).toBeLessThan(COUNT_REACH);
    for (let i = 0; i < COUNT_AT + 15; i++) r.step([], 1);
    look();
    r.jump({ day: r.day, phase: 'night', t: 30 });
    look();
    atHeart(goDown(r));
    look();
    r.use('shootHeart');
    look();
    expect(seen.every(Boolean)).toBe(true);
    const later = r.cues.slice(from);
    expect(later.filter((c) => c.kind === 'say' || c.kind === 'talk')).toEqual([]);
    expect(later.filter((c) => c.kind === 'toast').map((c) => (c.kind === 'toast' ? c.text : '')).filter((t) => /\b(Ivo|Mara|Lena)\b/.test(t))).toEqual([]);
    expect(later.filter((c) => c.kind === 'scene')).toEqual([]);
    expect(r.endings).toEqual([7]);
    // Ending 7's movie has neither at its fire.
    expect(sceneFor(movieOf(7)).cast.map((c) => c.who)).toEqual(['rook', 'pell']);
  });
});
