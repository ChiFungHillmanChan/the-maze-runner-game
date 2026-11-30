import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { YARD_CENTRE } from '../../src/core/grid';
import type { SaveData } from '../../src/core/save';
import { CAST, type NpcId } from '../../src/people/cast';
import { OWN_HUSK } from '../../src/people/husks';
import { isAlive } from '../../src/people/lives';
import { trustLevel } from '../../src/people/state';
import { F, mission, outcomeFlag, type MissionId } from '../../src/story/ids';
import { openMissions } from '../../src/story/missions';
import { rightBurnt } from '../../src/story/rootWalls';
import {
  PlayRig, bringTube, dayOf, dayOne, ended, hitAll, mainsOpen, neverStranded, newGame, once, openDoor, outCell, playDay, playOn, resolve,
  standOf, storedText, type Branch, type Plan,
} from './play';

// Old saves, played on (spec 15 and 17; the roadmap's end-to-end test: "a save from before the redesign loads and lands
// on the right mission"). tests/story/oldSaves.test.ts reads hand-built flags; here each old save is a whole run's, at a
// point along the old game: day 1, the middle of act 1, the rescue each way it could end, the trap, the core and the
// socket, the council, and the final run's own dusk save. Each is loaded through the real save code, lands on a mission
// of the new graph, and is played on to the exit with a main mission open every morning.
//
// The saves are made by playing this game on the old game's calendar and writing each dawn's save back in the old
// game's form (toOld): the old story block, the old cast, and only the flags and missions the old game had. What the old
// game alone kept (Ivo's death, the forecast mission, the trap and the core, the trust-picked column) is put in by hand,
// as the old beats wrote it.

const SEED = 1;

/** The old game's calendar (its CONFIG.STORY.windows): the rescue from day 15, act 3 from day 20, the council from day 40. */
const OLD_DAYS: Plan['from'] = { rescue: 15, whisper: 20, ready: 20, kill: 20, code: 20, exit: 20, council: 40 };
/** The old game's sixteen missions. */
const OLD_MISSIONS: ReadonlySet<string> = new Set([
  'trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'forecast', 'whisper', 'ready', 'kill', 'code', 'exit', 'council',
  'final', 'end',
]);
/** Flags only the redesign writes: the newcomers' coming, the memory missions, what is burnt or broken, the clues, the box, Ivo hurt, Hollis. */
const NEW_FLAG = /^(came|ask|held|burnt|broke|clue|box)\.|^ivo\.hurt$|hollis/;

/** An old save's text, parsed: the parts these tests write. */
interface OldSave {
  cycle: number;
  resume?: 'dusk';
  coreDoorOpen: boolean;
  people: { trust: Record<string, number>; story: { flags: Record<string, number> } };
  runner: { passedOn: number | null; forecast: number };
  story?: {
    name: string | null;
    gateBlocks: number;
    rescue: unknown;
    trap: { cell: number; lit: boolean } | null;
    core: { cell: number } | 'carried' | null;
    items: { traps: number; swings: number };
    final: { day: number; live: boolean; column: NpcId[]; taken: NpcId[] } | null;
  };
}

/**
 * `save` as the old game would have written it, then `edit`ed: the old story block (no pin, no nights out, no tube),
 * no Hollis, the old missions and flags only, the forecast's mission done where Ivo gave it on the way home, and Ivo
 * dead where the rescue lost or left him.
 */
function toOld(save: SaveData, edit: (old: OldSave) => void = () => {}): string {
  const raw = JSON.parse(storedText(save)) as OldSave;
  const now = raw.people.story.flags, flags: Record<string, number> = {};
  for (const [name, day] of Object.entries(now)) {
    if (name.startsWith('m.') ? OLD_MISSIONS.has(name.slice(2)) : !NEW_FLAG.test(name)) flags[name] = day;
  }
  if (now['m.rescue.home'] !== undefined && raw.runner.forecast > 0) flags['m.forecast'] = now['m.rescue'];
  if (now['ivo.hurt'] !== undefined) flags['dead.ivo'] = now['ivo.hurt'];
  raw.people.story.flags = flags;
  delete raw.people.trust.hollis;
  const s = raw.story!;
  raw.story = { name: s.name, gateBlocks: s.gateBlocks, rescue: s.rescue, trap: s.trap, core: s.core, items: s.items, final: s.final };
  edit(raw);
  return JSON.stringify(raw);
}

/** A whole run on the old calendar, the rescue ending `way`; with Ivo not brought home, his tube is left (the old game had none). */
const RUNS: Record<Branch, () => PlayRig> = (() => {
  const run = (way: Branch) => once(() => {
    const plan: Plan = { from: OLD_DAYS, rescue: way, leave: way === 'home' ? [] : ['maptube'] };
    const r = newGame(SEED, plan);
    playOn(r, way === 'home' ? ended : (q) => q.day >= 23, plan, 60);
    return r;
  });
  return { home: run('home'), lost: run('lost'), left: run('left'), alone: run('alone') };
})();

/** The dawn save that ended day `cycle` of the run whose rescue ended `way`. */
const saveOf = (way: Branch, cycle: number): SaveData => {
  const save = RUNS[way]().saves.get(cycle);
  if (!save) throw new Error(`no dawn save ends day ${cycle}`);
  return save;
};
/** The day a mission was done in that run. */
const doneOn = (way: Branch, id: MissionId): number => RUNS[way]().people.story.flags[mission(id)];

/** An old save loaded (nothing refused) and stood in its first morning. */
function morning(text: string): PlayRig {
  const r = PlayRig.fromStored(text);
  dayOf(r, r.day + 1);
  r.mornings.push({ day: r.day, open: openMissions(r.people.story.flags, r.day, r.book) });
  return r;
}

const flagsOf = (r: PlayRig): Readonly<Record<string, number>> => r.people.story.flags;

/** Played on from the morning it loaded into, through the council to the exit night: never stranded, and everyone out. */
function toTheDoor(r: PlayRig, label: string): void {
  playDay(r);
  playOn(r, ended, {}, 40);
  neverStranded(r, label);
  expect(r.done('council'), label).toBe(true);
  expect(r.story.final!.column, label).toHaveLength(19);
  expect(r.endNo, label).toBe(1);
  expect(r.ending, label).toEqual({ out: CAST.map((d) => d.id), stayed: [], lost: [] });
}

describe('the old saves these tests load are the old game\'s', () => {
  test('a save past the whole old story holds the old story block, eighteen people, and no flag or mission of the redesign', () => {
    const old = JSON.parse(toOld(saveOf('home', 40))) as OldSave;
    expect(Object.keys(old.story!)).toEqual(['name', 'gateBlocks', 'rescue', 'trap', 'core', 'items', 'final']);
    expect(Object.keys(old.people.trust)).toHaveLength(18);
    const flags = Object.keys(old.people.story.flags);
    expect(flags.filter((f) => f.startsWith('m.')).map((f) => f.slice(2)).filter((id) => !OLD_MISSIONS.has(id))).toEqual([]);
    expect(flags).toEqual(expect.arrayContaining(['m.rescue', 'rescue.home', 'm.forecast', 'm.whisper', 'm.kill', 'm.exit', 'm.council', 'council.tomorrow']));
    for (const gone of ['m.rescue.home', 'm.whisper.confront', 'm.box', 'box.set', 'came.tove', 'came.arlo']) expect(flags, gone).not.toContain(gone);
    // The old calendar: the rescue on day 15 at the soonest, act 3 from day 20, the council on day 40.
    expect(doneOn('home', 'rescue')).toBeGreaterThanOrEqual(15);
    expect(doneOn('home', 'whisper')).toBeGreaterThanOrEqual(20);
    expect(doneOn('home', 'council')).toBe(40);
  });
});

describe('an old save from day 1 and from act 1 (spec 15)', () => {
  test("day 1, the New Game's own save: the opening plays, and the run goes from Found to the exit", { timeout: 20_000 }, () => {
    const r = PlayRig.fromStored(toOld(new PlayRig(SEED).snapshot()));
    expect(r.tp).toMatchObject({ day: 1, phase: 'day' });
    expect(openMissions(flagsOf(r), 1)).toEqual(['trailer']);
    dayOne(r);
    playOn(r, ended);
    neverStranded(r, 'day 1');
    expect(r.endNo).toBe(1);
    expect(r.ending!.out).toHaveLength(19);
  });

  // The old game opened the rescue on day 15 whatever was done: a save between the first run and then had nothing open.
  test.each([
    ['the morning of day 2, a place earned', 1, ['test']],
    ['the morning after the trial', 2, ['firstrun']],
    ['day 10, the first run long done and the old calendar still waiting for day 15', 9, ['rescue']],
  ] as const)('%s: lands on %j and reaches the exit', { timeout: 20_000 }, (label, cycle, lands) => {
    const r = morning(toOld(saveOf('home', cycle)));
    expect(mainsOpen(r)).toEqual(lands);
    toTheDoor(r, label);
  });

  /** A save from before the story: no story block, and no mission marked. */
  const beforeStory = (): PlayRig => morning(toOld(saveOf('home', 9), (old) => {
    delete old.story;
    for (const f of Object.keys(old.people.story.flags)) if (f.startsWith('m.')) delete old.people.story.flags[f];
  }));

  test('a save from before the story (no story block): the opening and the trial are marked done, and it lands on The first run', { timeout: 20_000 }, () => {
    const r = beforeStory();
    for (const id of ['trailer', 'arrival', 'night1', 'place', 'test'] as const) expect(r.done(id), id).toBe(true);
    expect(mainsOpen(r)).toEqual(['firstrun']);
    toTheDoor(r, 'no story block');
  });

  // The game: readSave's migrateOutcomes runs before Game's migrateStory marks the trial passed, so that first session
  // has no `box.set` (the keypad is not offered, so no ending 9) until a dawn's save is read back.
  test.fails('a save from before the story: the box was set the day the trial was passed (migrateOutcomes, spec 15)', () => {
    const r = beforeStory();
    expect(flagsOf(r)[F.boxSet]).toBe(flagsOf(r)[mission('test')]);
  });
});

describe('an old save after the rescue, each way it ended (spec 15, 7.1)', () => {
  test('the dawn of the night at his side, Ivo freed at his cache: the rescue is still his to finish, home', { timeout: 20_000 }, () => {
    const night = doneOn('home', 'rescue');
    const save = saveOf('home', night);
    expect(save.story!.rescue).toMatchObject({ phase: 'free' });
    const r = PlayRig.fromStored(toOld(save));
    expect(r.tp).toMatchObject({ day: night, phase: 'dawn' });
    expect(r.story.rescue).toMatchObject({ phase: 'free' });
    expect(mainsOpen(r)).toEqual(['rescue']);
    // Walked in through the gate together.
    r.step();
    r.atCell(YARD_CENTRE).step();
    r.settle();
    expect(r.story.rescue).toBeNull();
    expect(flagsOf(r)[outcomeFlag('rescue', 'home')]).toBe(night);
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.rescue);
    dayOf(r, r.day + 1);
    expect(mainsOpen(r)).toEqual(['whisper']);
    toTheDoor(r, 'mid-rescue');
  });

  test('home: the outcome is `home`, the forecast mission goes and its forecast stays, and it lands on The whisperers', { timeout: 20_000 }, () => {
    const day = doneOn('home', 'rescue');
    const text = toOld(saveOf('home', day + 1));
    expect((JSON.parse(text) as OldSave).people.story.flags).toMatchObject({ 'rescue.home': day, 'm.rescue': day, 'm.forecast': day });
    const r = morning(text);
    expect(flagsOf(r)[outcomeFlag('rescue', 'home')]).toBe(day);
    expect(flagsOf(r)['m.forecast']).toBeUndefined();
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.rescue);
    // The old game kept act 3 for day 20: the graph opens it the morning after the rescue.
    expect(r.day).toBeLessThan(20);
    expect(mainsOpen(r)).toEqual(['whisper']);
    toTheDoor(r, 'home');
    expect(r.done('maptube')).toBe(false);
  });

  test.each(['lost', 'left'] as const)('%s, Ivo dead in the old game: he is alive and hurt, his map tube lies out for the fetching, and it lands on it beside The whisperers', { timeout: 20_000 }, (way) => {
    const day = doneOn(way, 'rescue');
    const text = toOld(saveOf(way, day));
    expect((JSON.parse(text) as OldSave).people.story.flags).toMatchObject({ [`rescue.${way}`]: day, 'm.rescue': day, 'dead.ivo': day });
    const r = morning(text);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(flagsOf(r)['dead.ivo']).toBeUndefined();
    expect(flagsOf(r)[F.hurt]).toBe(day);
    expect(flagsOf(r)[outcomeFlag('rescue', 'hurt')]).toBe(day);
    expect(mainsOpen(r)).toEqual(['maptube', 'whisper']);
    // The old game had no tube: it lies out past the east gate, and Pell reads it as any other.
    expect(r.story.tube).toMatchObject({ carried: false });
    toTheDoor(r, way);
    expect(r.pellGrants).toEqual([flagsOf(r)[mission('maptube')] + 1]);
    expect(r.ending!.out).toContain('ivo');
  });

  test("lost, and Pell's forecast read on the old game's day 22: his map tube is done that day, and it lands on The whisperers", { timeout: 20_000 }, () => {
    const day = doneOn('lost', 'rescue');
    const r = morning(toOld(saveOf('lost', 22), (old) => {
      old.people.story.flags['m.forecast'] = 22;
      old.runner.forecast = CONFIG.MAP.forecast.pell;
    }));
    expect(flagsOf(r)[outcomeFlag('rescue', 'hurt')]).toBe(day);
    expect(flagsOf(r)[mission('maptube')]).toBe(22);
    expect(flagsOf(r)['m.forecast']).toBeUndefined();
    expect(mainsOpen(r)).not.toContain('maptube');
    expect(r.story.tube).toBeNull();
    toTheDoor(r, 'lost, forecast read');
    expect(r.pellGrants).toEqual([]);
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.pell);
  });

  /** The old save where nobody fetched Ivo and he walked in alone: `rescue.home` and `rescue.alone`, and no forecast yet. */
  const alone = (): PlayRig => {
    const day = doneOn('alone', 'rescue');
    const text = toOld(saveOf('alone', day));
    expect((JSON.parse(text) as OldSave).people.story.flags).toMatchObject({ 'rescue.home': day, 'rescue.alone': day, 'm.rescue': day });
    expect((JSON.parse(text) as OldSave).runner.forecast).toBe(0);
    return morning(text);
  };

  test('alone: it loads, The whisperers stands open, and the run reaches the exit', { timeout: 20_000 }, () => {
    const r = alone();
    expect(mainsOpen(r)).toContain('whisper');
    toTheDoor(r, 'alone');
  });

  // The game: migrateOutcomes reads `rescue.home` as `home`, though he came home alone (its own note says alone is
  // `hurt`, as a new run's is). So his map tube never opens, and the forecast the old game's Pell would have given from
  // day 22 never comes: map stage 2 is out of reach for good.
  test.fails('alone: the forecast the old game still owed can still be had, by his map tube (spec 9.5)', { timeout: 20_000 }, () => {
    const r = alone();
    expect(flagsOf(r)[outcomeFlag('rescue', 'hurt')]).toBeDefined();
    expect(mainsOpen(r)).toContain('maptube');
    expect(bringTube(r)).toBe(true);
    dayOf(r, r.day + 1);
    expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.pell);
  });
});

describe('an old save past the whisperers (spec 15)', () => {
  const day = (): number => doneOn('home', 'whisper');

  test('pages got by confronting: the outcome is `confront`, and it lands on Get ready', { timeout: 20_000 }, () => {
    const text = toOld(saveOf('home', day()));
    expect((JSON.parse(text) as OldSave).people.story.flags).toMatchObject({ 'confront.dace': day(), 'confront.wren': day(), 'm.whisper': day() });
    const r = morning(text);
    expect(flagsOf(r)[outcomeFlag('whisper', 'confront')]).toBe(day());
    expect(flagsOf(r)[outcomeFlag('whisper', 'trust')]).toBeUndefined();
    expect(mainsOpen(r)).toEqual(['ready']);
    toTheDoor(r, 'whisper, confront');
  });

  test('pages handed over: the outcome is `trust`', () => {
    const r = morning(toOld(saveOf('home', day()), (old) => {
      for (const f of ['confront.dace', 'confront.wren']) delete old.people.story.flags[f];
    }));
    expect(flagsOf(r)[outcomeFlag('whisper', 'trust')]).toBe(day());
    expect(flagsOf(r)[outcomeFlag('whisper', 'confront')]).toBeUndefined();
    expect(mainsOpen(r)).toEqual(['ready']);
  });
});

describe('an old save with the trap, the core or the socket (spec 15: an open core door counts as the root wall burned)', () => {
  /** The old save of the day the whisperers and the six glyphs were done, with what the old fire beat had written by then. */
  const withFire = (edit: (old: OldSave, day: number, cell: number) => void): PlayRig => {
    const day = doneOn('home', 'whisper');
    expect(doneOn('home', 'code')).toBe(day);
    const cell = outCell(RUNS.home());
    return morning(toOld(saveOf('home', day), (old) => {
      // Ewan built the trap and the firebrand: Get ready was done.
      Object.assign(old.people.story.flags, { 'ewan.fire': day, 'ewan.built': day, 'm.ready': day });
      old.story!.items = { traps: 1, swings: CONFIG.FIRE.brandSwings };
      edit(old, day, cell);
    }));
  };

  test.each([
    ['the trap built and in hand', (old: OldSave) => void old],
    ['the trap set out in the maze', (old: OldSave, _d: number, cell: number) => {
      old.story!.trap = { cell, lit: false };
      old.story!.items.traps = 0;
    }],
    ["a Husk burnt, its core lying where the trap stood, and the firebrand's swings spent", (old: OldSave, _d: number, cell: number) => {
      old.story!.core = { cell };
      old.story!.items = { traps: 0, swings: 0 };
    }],
    ['the core carried', (old: OldSave) => {
      old.story!.core = 'carried';
      old.story!.items.traps = 0;
    }],
  ] as const)('%s: it lands on The root wall, which is burnt as in a new run, and the run reaches the exit', { timeout: 20_000 }, (label, edit) => {
    const r = withFire(edit);
    expect(r.done('ready')).toBe(true);
    expect(rightBurnt(flagsOf(r), r.run.coreDoorOpen)).toBe(false);
    expect(mainsOpen(r)).toEqual(['kill']);
    toTheDoor(r, label);
    expect(flagsOf(r)['burnt.root.0']).toBe(flagsOf(r)[mission('kill')]);
    expect(r.run.coreDoorOpen).toBe(true);
  });

  test('the core in the socket and the door open: the root wall counts as burnt, and it lands on The exit door', { timeout: 20_000 }, () => {
    const r = withFire((old, day) => {
      old.coreDoorOpen = true;
      old.people.story.flags['m.kill'] = day;
      old.story!.items.traps = 0;
    });
    expect(rightBurnt(flagsOf(r), r.run.coreDoorOpen)).toBe(true);
    expect(mainsOpen(r)).toEqual(['exit']);
    toTheDoor(r, 'the socket filled');
    // No wall was burnt for it: the open door is the burning.
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('burnt.root.'))).toEqual([]);
  });

  test('the door open in a save that never marked it (before the story): Get ready and The root wall are done with it', { timeout: 20_000 }, () => {
    const r = morning(toOld(saveOf('home', 9), (old) => {
      delete old.story;
      for (const f of Object.keys(old.people.story.flags)) if (f.startsWith('m.')) delete old.people.story.flags[f];
      old.coreDoorOpen = true;
    }));
    expect(r.done('ready')).toBe(true);
    expect(r.done('kill')).toBe(true);
    expect(mainsOpen(r)).not.toEqual([]);
    toTheDoor(r, 'the door open, no story block');
  });

  test('the exit door reached and the code held, the old council still waiting for day 40: it lands on The box', { timeout: 20_000 }, () => {
    const r = withFire((old, day) => {
      old.coreDoorOpen = true;
      Object.assign(old.people.story.flags, { 'm.kill': day, 'm.exit': day });
      old.story!.items.traps = 0;
    });
    expect(r.day).toBeLessThan(40);
    expect(mainsOpen(r)).toEqual(['box']);
    toTheDoor(r, 'the exit reached');
  });
});

describe("an old save at the council and at the old final run (spec 15, 8.1)", () => {
  /** The old game's column (its columnFor): everyone alive who trusts you at the final's trust level, the most trusting first. */
  const oldColumn = (old: OldSave): NpcId[] =>
    CAST.map((d) => d.id)
      .filter((id) => old.people.trust[id] !== undefined && trustLevel(old.people.trust[id]) >= CONFIG.FINAL.trustLevel)
      .sort((a, b) => old.people.trust[b] - old.people.trust[a]);

  test('the morning after the council, the run set for that dusk: the box counts as set and opened, it lands on The exit, and everyone goes', { timeout: 20_000 }, () => {
    const text = toOld(saveOf('home', 40));
    const old = JSON.parse(text) as OldSave;
    expect(old.story!.final).toEqual({ day: 41, live: false, column: [], taken: [] });
    const r = morning(text);
    expect(flagsOf(r)[F.boxSet]).toBe(flagsOf(r)[mission('test')]);
    expect(flagsOf(r)[mission('box')]).toBe(40);
    expect(mainsOpen(r)).toEqual(['final']);
    toTheDoor(r, 'the council held');
    expect(flagsOf(r)[mission('end')]).toBe(41);
  });

  /** The old final run's own save: written at its dusk, the run live, the column picked by trust. */
  const duskSave = once((): { text: string; column: NpcId[] } => {
    let column: NpcId[] = [];
    const text = toOld(saveOf('home', 40), (old) => {
      column = oldColumn(old);
      old.cycle = 41;
      old.resume = 'dusk';
      old.story!.final = { day: 41, live: true, column, taken: [] };
    });
    return { text, column };
  });

  test("the final run's dusk save: it resumes at that dusk with the run live, the door opens, and the night ends in an ending", () => {
    const { text, column } = duskSave();
    // The old game left behind whoever did not trust you: its column was never everyone.
    expect(column.length).toBeGreaterThan(0);
    expect(column.length).toBeLessThan(18);
    const r = PlayRig.fromStored(text);
    expect(r.tp).toMatchObject({ day: 41, phase: 'dusk' });
    r.step([], 0);
    r.settle();
    expect(r.story.final).toMatchObject({ day: 41, live: true });
    openDoor(r);
    hitAll(r);
    resolve(r);
    expect(r.done('end')).toBe(true);
    expect(r.endNo).not.toBeNull();
  });

  // The game: the exit beat starts no night that is already live, so the old save's trust-picked column stands. Those it
  // left out have no Husk at the door and are in none of the roll call's lists, and ending 1 plays without them.
  test.fails('the final run\'s dusk save: everyone alive and come follows, and twenty Husks stand at the door (spec 5.1, 8.1)', () => {
    const r = PlayRig.fromStored(duskSave().text);
    r.step([], 0);
    r.settle();
    openDoor(r);
    const stand = standOf(r);
    expect(r.story.final!.column).toHaveLength(19);
    expect(stand.husks).toHaveLength(20);
    expect(stand.husks.map((h) => h.id)).toContain(OWN_HUSK);
    hitAll(r);
    resolve(r);
    expect([...r.ending!.out, ...r.ending!.stayed, ...r.ending!.lost].sort()).toEqual(CAST.map((d) => d.id).sort());
  });
});
