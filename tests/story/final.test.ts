import { beforeEach, describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { anchorOf, cellCenter, SIDE_UNIT, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { arrived, isAlive } from '../../src/people/lives';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import type { Beat, HuskView, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { FREE_RULES } from '../../src/story/beat';
import { makeBeats, runBeats } from '../../src/story/beats';
import { exitSites, makeFinalBeats } from '../../src/story/beats/final';
import { presentIds } from '../../src/story/ending';
import { F, mission } from '../../src/story/ids';
import { gateLines, insideGate, nearestGate } from '../../src/story/sites';
import { missionStatus } from '../../src/story/missions';
import { newStory, type StorySave } from '../../src/story/state';

// The council, the start of the final run, the run itself (rules, column, catches) and the win.

const { trustLevel: NEEDED, holdAt, catch: CATCH, gateIn, brands } = CONFIG.FINAL;
const SWINGS = brands * CONFIG.FIRE.brandSwings;
/** The day these tests play on: Act 4's, once the council's mission is open. */
const DAY = 40;
const world = createWorld(1);
const TRUSTED = CONFIG.TRUST.levels[NEEDED - 1];

/** Where the cast stands: out in the maze, past the north gate, a row of them 2 m apart (the column walks the maze). */
const OUT = insideGate(gateLines()[0], -12);
const pose = (id: NpcId, i: number): NpcPose =>
  ({ id, x: OUT.x + 2 * i, z: OUT.z, yaw: OUT.yaw, gait: 'still', activity: 'idle', place: 'campfire', onStage: true });

interface Rig {
  ctx: StoryCtx;
  beats: Beat[];
  /** One frame with these inputs; the cues made. */
  step(...inputs: StoryInput[]): StoryCue[];
  story: StorySave;
}

/** The player in the base on day DAY at noon, council open (code and exit done), the cast at the fire, the four named trusted. */
function rig(trusted: NpcId[] = ['rook', 'mara', 'kit', 'ewan']): Rig {
  const people = newPeople();
  for (const id of ['code', 'exit'] as const) setFlag(people, mission(id), 1);
  for (const id of trusted) people.trust[id] = TRUSTED;
  const story = newStory();
  const ctx = {
    seed: 1, world, tp: { day: DAY, phase: 'day', t: 100 }, dt: 0.1, people, story, run: newRun(), talking: null, husks: [] as HuskView[],
    poses: CAST.map((d, i) => pose(d.id, i)),
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
  } as unknown as StoryCtx;
  const beats = makeFinalBeats();
  return {
    ctx, beats, story,
    step(...inputs) {
      const cues: StoryCue[] = [];
      for (const b of beats) b.step(ctx, inputs, cues);
      return cues;
    },
  };
}

const kinds = (cues: StoryCue[], kind: StoryCue['kind']) => cues.filter((c) => c.kind === kind);
const scenes = (cues: StoryCue[]) => kinds(cues, 'scene').map((c) => (c as { id: string }).id);
const dusk = (day: number): StoryInput => ({ kind: 'clock', e: { type: 'phase', phase: 'dusk', day } });
const rules = (r: Rig) => runBeats(r.beats, r.ctx, []).rules;
const stage = (r: Rig) => runBeats(r.beats, r.ctx, []).stage;
const SEALED_DOOR = world.base.sealed.outside;

/** Opens the council, plays it, and chooses: the way Rook's talk leaves the flags. */
function choose(r: Rig, flag: 'tonight' | 'tomorrow' | null): StoryCue[] {
  setFlag(r.ctx.people, F.council, r.ctx.tp.day);
  const cues = r.step();
  cues.push(...r.step({ kind: 'sceneDone', id: 'council', skipped: false }));
  if (flag) setFlag(r.ctx.people, F[flag], r.ctx.tp.day);
  cues.push(...r.step());
  return cues;
}

/** A live final run on its dusk: the column formed, the player at the gate. */
function live(trusted?: NpcId[]): Rig {
  const r = rig(trusted);
  choose(r, 'tonight');
  r.ctx.tp = { day: DAY, phase: 'dusk', t: 0 };
  r.step(dusk(DAY));
  return r;
}

const husk = (id: number, x: number, z: number, mode: HuskView['mode'] = 'chase'): HuskView => ({ id, x, z, mode });
const poseOf = (r: Rig, id: NpcId): NpcPose => r.ctx.poses.find((p) => p.id === id)!;

let r: Rig;
beforeEach(() => { r = rig(); });

/** Every one of the cast stands outside the Yard, so a catch test is a catch in the maze. */
const castInMaze = (): boolean => rig().ctx.poses.every((p) => !isYard(worldToCell(p.x, p.z)));

describe('the council', () => {
  test('Rook asking for the council plays it once with everyone present, then opens a talk with Rook', () => {
    setFlag(r.ctx.people, F.council, DAY);
    const cues = r.step();
    const [cue] = kinds(cues, 'scene') as Extract<StoryCue, { kind: 'scene' }>[];
    expect(scenes(cues)).toEqual(['council']);
    expect(cue.site?.crowd).toEqual(CAST.map((d) => d.id));
    expect(cue.site?.campfire).toEqual(placeSpot('campfire', 0));
    // It is cued once, not every frame, and not while the talk that set the flag is still open.
    expect(scenes(r.step())).toEqual([]);
    expect(kinds(r.step(), 'talk')).toEqual([]);
    expect(kinds(r.step({ kind: 'sceneDone', id: 'council', skipped: true }), 'talk')).toEqual([{ kind: 'talk', npc: 'rook' }]);
    expect(scenes(r.step())).toEqual([]);
  });

  test('the council crowd is the people in the base, asleep or not, the same as the column draws from', () => {
    r.ctx.poses = r.ctx.poses.map((p) => (p.id === 'mara' ? { ...p, activity: 'away' as const } : p.id === 'kit' ? { ...p, activity: 'sleep' as const } : p));
    setFlag(r.ctx.people, F.council, DAY);
    const [cue] = kinds(r.step(), 'scene') as Extract<StoryCue, { kind: 'scene' }>[];
    expect(cue.site?.crowd).toEqual(CAST.map((d) => d.id).filter((id) => id !== 'mara'));
    expect(cue.site?.crowd).toEqual(presentIds(r.ctx));
  });

  test('the council waits for the talk that asked for it to close', () => {
    r.ctx.talking = 'rook';
    setFlag(r.ctx.people, F.council, DAY);
    expect(scenes(r.step())).toEqual([]);
    r.ctx.talking = null;
    expect(scenes(r.step())).toEqual(['council']);
  });

  test('no council scene, and no final, before Rook asks', () => {
    expect(scenes(r.step())).toEqual([]);
    expect(r.story.final).toBeNull();
  });

  test('Tonight is offered by day only; Not yet asks again', () => {
    // Not yet: the flags stay as they were, nothing is chosen, the council is not replayed and the mission stays open.
    const first = choose(r, null);
    expect(scenes(first)).toEqual(['council']);
    expect(r.story.final).toBeNull();
    expect(r.story.items.swings).toBe(0);
    expect(missionStatus('council', r.ctx.people.story.flags, DAY)).toBe('open');
    expect(scenes(r.step())).toEqual([]);
    // Asked again at the next talk, by day: Tonight is today.
    setFlag(r.ctx.people, F.tonight, DAY);
    r.step();
    expect(r.story.final).toEqual({ day: DAY, live: false, column: [], taken: [] });
    expect(r.story.items.swings).toBe(SWINGS);
    expect(hasFlag(r.ctx.people, mission('council'))).toBe(true);
    // Once chosen, a second step changes nothing: the swings are given once.
    r.step();
    expect(r.story.items.swings).toBe(SWINGS);
  });

  test.each(['dusk', 'night', 'dawn'] as const)('Tonight chosen at %s is tomorrow night, since tonight has begun', (phase) => {
    r.ctx.tp = { day: DAY, phase, t: 5 };
    choose(r, 'tonight');
    expect(r.story.final?.day).toBe(DAY + 1);
  });

  test('a stale tonight or tomorrow flag never puts the final in the past', () => {
    for (const flag of ['tonight', 'tomorrow'] as const) {
      for (const phase of ['day', 'dusk', 'night'] as const) {
        const x = rig();
        x.ctx.tp = { day: DAY + 5, phase, t: 5 };
        setFlag(x.ctx.people, F.council, DAY);
        setFlag(x.ctx.people, F[flag], DAY);
        x.step();
        const day = x.story.final!.day;
        expect(day, `${flag} at ${phase}`).toBe(flag === 'tonight' && phase === 'day' ? DAY + 5 : DAY + 6);
        // And it is not due this frame: nothing starts on the strength of a flag.
        expect(x.story.final!.live).toBe(false);
      }
    }
  });

  test('Tomorrow night is the next day, with the three firebrands and the council done', () => {
    choose(r, 'tomorrow');
    expect(r.story.final).toEqual({ day: DAY + 1, live: false, column: [], taken: [] });
    expect(r.story.items.swings).toBe(SWINGS);
    expect(hasFlag(r.ctx.people, mission('council'))).toBe(true);
    expect(missionStatus('final', r.ctx.people.story.flags, DAY)).toBe('open');
  });

  test('the brands add to the swings already carried', () => {
    r.story.items.swings = 4;
    choose(r, 'tomorrow');
    expect(r.story.items.swings).toBe(4 + SWINGS);
  });
});

describe('the start', () => {
  test('at dusk t 0 of the final day, with you in the base, the final save, the jamming and the column', () => {
    choose(r, 'tonight');
    r.ctx.tp = { day: DAY, phase: 'dusk', t: 0 };
    const cues = r.step(dusk(DAY));
    const spot = insideGate(nearestGate(SEALED_DOOR), gateIn);
    expect(kinds(cues, 'finalSave')).toEqual([{ kind: 'finalSave', spot }]);
    expect(scenes(cues)).toEqual(['finalStart']);
    expect(cues.findIndex((c) => c.kind === 'finalSave')).toBeLessThan(cues.findIndex((c) => c.kind === 'scene'));
    expect(r.story.final).toEqual({ day: DAY, live: true, column: ['rook', 'mara', 'ewan', 'kit'], taken: [] });
    const site = (kinds(cues, 'scene')[0] as Extract<StoryCue, { kind: 'scene' }>).site;
    expect(site?.gate).toEqual(spot);
    // The save is written with the run already live, so a reload comes back to it.
    expect(r.story.final?.live).toBe(true);
  });

  test('another day, or an earlier phase of the day, starts nothing', () => {
    choose(r, 'tomorrow');
    expect(kinds(r.step(dusk(DAY)), 'finalSave')).toEqual([]);
    r.ctx.tp = { day: DAY, phase: 'night', t: 5 };
    expect(kinds(r.step(), 'finalSave')).toEqual([]);
    r.ctx.tp = { day: DAY + 1, phase: 'day', t: 5 };
    expect(kinds(r.step(), 'finalSave')).toEqual([]);
    expect(r.story.final).toEqual({ day: DAY + 1, live: false, column: [], taken: [] });
  });

  test('a start in the night finds the people in bed and takes them into the column', () => {
    choose(r, 'tonight');
    r.ctx.poses = r.ctx.poses.map((p) => ({ ...p, activity: 'sleep' as const, onStage: false }));
    r.ctx.tp = { day: DAY, phase: 'night', t: CONFIG.NIGHT - 30 };
    const cues = r.step();
    expect(scenes(cues)).toEqual(['finalStart']);
    expect(r.story.final?.column).toEqual(['rook', 'mara', 'ewan', 'kit']);
    // And a runner still out past the gate is not.
    const x = rig();
    choose(x, 'tonight');
    x.ctx.poses = x.ctx.poses.map((p) => (p.id === 'mara' ? { ...p, activity: 'away' as const } : { ...p, activity: 'sleep' as const }));
    x.ctx.tp = { day: DAY, phase: 'night', t: 100 };
    x.step();
    expect(x.story.final?.column).toEqual(['rook', 'ewan', 'kit']);
  });

  test('the missed-night toast is true whichever phase the player is out in', () => {
    for (const phase of ['dusk', 'night'] as const) {
      const x = rig();
      choose(x, 'tonight');
      x.ctx.player.inBase = false;
      x.ctx.tp = { day: DAY, phase, t: 10 };
      const [toast] = kinds(x.step(), 'toast') as Extract<StoryCue, { kind: 'toast' }>[];
      expect(toast.text, phase).not.toMatch(/tomorrow/i);
      expect(toast.text).toMatch(/next dusk/);
      expect(x.story.final?.day).toBe(DAY + 1);
    }
  });

  test('a dusk the clock jumped over still starts it: the first frame in the night of the final day', () => {
    choose(r, 'tonight');
    // No phase event came (a wake, a jump): the day went straight into night.
    r.ctx.tp = { day: DAY, phase: 'night', t: 3 };
    const cues = r.step();
    expect(kinds(cues, 'finalSave').length).toBe(1);
    expect(scenes(cues)).toEqual(['finalStart']);
    expect(r.story.final?.live).toBe(true);
    // Once only.
    expect(kinds(r.step(), 'finalSave')).toEqual([]);
  });

  test('a wake that skips the whole night lands at dawn and waits for the next dusk, with no toast', () => {
    choose(r, 'tonight');
    for (const day of [DAY, DAY + 2]) {
      r.ctx.tp = { day, phase: 'dawn', t: 5 };
      expect(r.step(), `dawn of ${day}`).toEqual([]);
    }
    expect(r.story.final).toEqual({ day: DAY, live: false, column: [], taken: [] });
    // The next dusk, in the base, starts it.
    r.ctx.tp = { day: DAY + 3, phase: 'dusk', t: 0 };
    expect(scenes(r.step())).toEqual(['finalStart']);
    expect(r.story.final?.live).toBe(true);
  });

  test('out at that next dusk it rolls forward, and the dawn before it made no toast', () => {
    choose(r, 'tonight');
    r.ctx.player.inBase = false;
    r.ctx.tp = { day: DAY, phase: 'dawn', t: 5 };
    expect(r.step()).toEqual([]);
    r.ctx.tp = { day: DAY + 1, phase: 'dusk', t: 0 };
    expect(kinds(r.step(), 'toast').length).toBe(1);
    expect(r.story.final?.day).toBe(DAY + 2);
  });

  test('a save restored on a day after the final day waits for that day\'s dusk, and starts then', () => {
    const x = rig();
    x.story.final = { day: DAY, live: false, column: [], taken: [] };
    x.ctx.tp = { day: DAY + 3, phase: 'day', t: 1 };
    // In the base, in daylight: nothing, and the final is left as it was.
    expect(x.step()).toEqual([]);
    expect(x.story.final).toEqual({ day: DAY, live: false, column: [], taken: [] });
    x.ctx.tp = { day: DAY + 3, phase: 'day', t: CONFIG.DAY };
    expect(x.step()).toEqual([]);
    for (const phase of ['dusk', 'night'] as const) {
      const y = rig();
      y.story.final = { day: DAY, live: false, column: [], taken: [] };
      y.ctx.tp = { day: DAY + 3, phase, t: 1 };
      expect(scenes(y.step()), phase).toEqual(['finalStart']);
      expect(y.story.final?.live).toBe(true);
    }
    x.ctx.tp = { day: DAY + 3, phase: 'dusk', t: 0 };
    expect(scenes(x.step())).toEqual(['finalStart']);
  });

  test('out in the maze at the dusk of a day after the final day, it rolls to the next dusk', () => {
    r.story.final = { day: DAY, live: false, column: [], taken: [] };
    r.ctx.player.inBase = false;
    r.ctx.tp = { day: DAY + 3, phase: 'day', t: 1 };
    expect(r.step()).toEqual([]);
    expect(r.story.final?.day).toBe(DAY);
    r.ctx.tp = { day: DAY + 3, phase: 'dusk', t: 0 };
    const cues = r.step();
    expect(kinds(cues, 'toast').length).toBe(1);
    expect(kinds(cues, 'finalSave')).toEqual([]);
    expect(r.story.final).toEqual({ day: DAY + 4, live: false, column: [], taken: [] });
    // Home by the next dusk, it begins; in daylight before it, nothing.
    r.ctx.player.inBase = true;
    r.ctx.tp = { day: DAY + 4, phase: 'day', t: 5 };
    expect(r.step()).toEqual([]);
    r.ctx.tp = { day: DAY + 4, phase: 'dusk', t: 0 };
    expect(scenes(r.step())).toEqual(['finalStart']);
  });

  test('the start waits a day when you are out', () => {
    choose(r, 'tonight');
    r.ctx.player.inBase = false;
    r.ctx.tp = { day: DAY, phase: 'dusk', t: 0 };
    const cues = r.step(dusk(DAY));
    expect(kinds(cues, 'finalSave')).toEqual([]);
    expect(scenes(cues)).toEqual([]);
    expect(kinds(cues, 'toast').length).toBe(1);
    expect(r.story.final).toEqual({ day: DAY + 1, live: false, column: [], taken: [] });
    expect(rules(r)).toEqual(FREE_RULES);
    // The next dusk, in the base, it begins.
    r.ctx.player.inBase = true;
    r.ctx.tp = { day: DAY + 1, phase: 'dusk', t: 0 };
    expect(scenes(r.step(dusk(DAY + 1)))).toEqual(['finalStart']);
    expect(r.story.final?.live).toBe(true);
  });

  test('a run that is live does not start again at the next dusk', () => {
    const l = live();
    expect(kinds(l.step(dusk(DAY + 1)), 'finalSave')).toEqual([]);
    expect(l.story.final?.day).toBe(DAY);
  });
});

describe('the run', () => {
  test("the guide's place all the run is the exit door, in the beat's own target: the same one every step (guide review M6)", () => {
    const l = live();
    const at = anchorOf(world.exit.cell, world.exit.side);
    const first = runBeats(l.beats, l.ctx, []).hud.target!;
    expect(first).toEqual({ x: at.x, z: at.z, label: 'exit door', mission: 'final' });
    l.step();
    expect(runBeats(l.beats, l.ctx, []).hud.target).toBe(first);
    expect(first).toEqual({ x: at.x, z: at.z, label: 'exit door', mission: 'final' });
  });

  test('the night holds at 148, the gates are held, the column is noise, there is no sleep and the panel is live', () => {
    expect(holdAt).toBe(148);
    const l = live();
    expect(rules(l)).toEqual({ ...FREE_RULES, holdNight: true, gatesHeld: true, noisy: true, sleep: false, exitLive: true });
  });

  test('before the run and after the win the world is free', () => {
    expect(rules(r)).toEqual(FREE_RULES);
    choose(r, 'tonight');
    expect(rules(r)).toEqual(FREE_RULES);
  });

  test('the column is staged behind the player, highest trust first', () => {
    const l = live();
    l.ctx.people.trust.mara = TRUSTED + 10;
    const calls = stage(l);
    expect(calls.map((c) => c.id)).toEqual(l.story.final!.column);
    expect(calls.map((c) => c.role)).toEqual(l.story.final!.column.map((_, index) => ({ kind: 'column', index })));
  });

  test('a Husk at the back takes one follower, who is dead and stays off stage, and leaves', () => {
    const l = live();
    const column = [...l.story.final!.column];
    const last = column[column.length - 1];
    const at = poseOf(l, last);
    l.ctx.husks = [husk(7, at.x + CATCH * 0.5, at.z)];
    const cues = l.step();
    expect(kinds(cues, 'removeHusk')).toEqual([{ kind: 'removeHusk', id: 7 }]);
    expect(kinds(cues, 'sound').map((c) => (c as { id: string }).id)).toEqual(['scream']);
    expect(isAlive(l.ctx.people, last)).toBe(false);
    expect(l.story.final!.taken).toEqual([last]);
    expect(l.story.final!.column).toEqual(column);
    // The taken are hidden, and the rest close up.
    const calls = stage(l);
    expect(calls.find((c) => c.id === last)?.role).toEqual({ kind: 'hidden' });
    expect(calls.filter((c) => c.role.kind === 'column').map((c) => c.id)).toEqual(column.slice(0, -1));
    expect(calls.filter((c) => c.role.kind === 'column').map((c) => (c.role as { index: number }).index)).toEqual(column.slice(0, -1).map((_, i) => i));
    // Nobody is taken twice by a Husk that is gone; the next catch is the new last follower.
    l.ctx.husks = [];
    expect(kinds(l.step(), 'removeHusk')).toEqual([]);
    expect(l.story.final!.taken).toEqual([last]);
  });

  test('a Husk takes only the one at the back, and only within the catch distance', () => {
    const l = live();
    const column = l.story.final!.column;
    const last = poseOf(l, column[column.length - 1]);
    // Moved to be clear of one another, so the test does not lean on where the fire slots are.
    l.ctx.poses = l.ctx.poses.map((p) => (p.id === column[0] ? { ...p, x: 100, z: 100 } : p.id === last.id ? { ...p, x: -100, z: -100 } : p));
    l.ctx.husks = [husk(1, 100, 100 + CATCH * 0.5), husk(2, -100 + CATCH * 2, -100), husk(3, -100, -100, 'flee')];
    expect(kinds(l.step(), 'removeHusk')).toEqual([]);
    expect(l.story.final!.taken).toEqual([]);
  });

  test('a Husk taken in the dark is gone from the roll call, and two catches take two', () => {
    const l = live();
    const column = l.story.final!.column;
    const at = (id: NpcId) => poseOf(l, id);
    l.ctx.husks = [husk(1, at(column[column.length - 1]).x, at(column[column.length - 1]).z)];
    l.step();
    const next = column[column.length - 2];
    l.ctx.husks = [husk(2, at(next).x, at(next).z)];
    const cues = l.step();
    expect(kinds(cues, 'removeHusk')).toEqual([{ kind: 'removeHusk', id: 2 }]);
    expect(l.story.final!.taken).toEqual([column[column.length - 1], next]);
  });

  test("a Husk on the maze side of a held gate cannot take the last follower back over its line in the Yard; on the maze side it can (Task 35)", () => {
    expect(castInMaze()).toBe(true); // the cast stands out in the maze
    const l = live();
    const last = l.story.final!.column.at(-1)!;
    const g = gateLines()[0];
    const put = (back: number) => {
      const s = insideGate(g, back);
      l.ctx.poses = l.ctx.poses.map((p) => (p.id === last ? { ...p, x: s.x, z: s.z } : p));
      return s;
    };
    const inYard = (s: { x: number; z: number }) => isYard(worldToCell(s.x, s.z));
    // Just inside the line, with a Husk waiting just outside it, within the catch.
    const yard = put(CATCH * 0.4), waiting = insideGate(g, -CATCH * 0.4);
    expect([inYard(yard), inYard(waiting)]).toEqual([true, false]);
    l.ctx.husks = [husk(4, waiting.x, waiting.z)];
    expect(kinds(l.step(), 'removeHusk')).toEqual([]);
    expect(l.story.final!.taken).toEqual([]);
    // Over the line into the maze, the same Husk takes them.
    const maze = put(-CATCH * 0.4 - 0.5);
    expect(inYard(maze)).toBe(false);
    expect(kinds(l.step(), 'removeHusk')).toEqual([{ kind: 'removeHusk', id: 4 }]);
    expect(l.story.final!.taken).toEqual([last]);
  });

  test('a catch sounds the scream where it happened', () => {
    const l = live();
    const last = poseOf(l, l.story.final!.column.at(-1)!);
    l.ctx.husks = [husk(5, last.x, last.z)];
    const [scream] = kinds(l.step(), 'sound') as Extract<StoryCue, { kind: 'sound' }>[];
    expect(scream).toEqual({ kind: 'sound', id: 'scream', at: { x: last.x, z: last.z } });
  });
});

describe('the win', () => {
  test('the exit panel plays the ending, then completes final and end, then ends', () => {
    const l = live();
    const column = l.story.final!.column;
    const cues = l.step({ kind: 'panel', result: 'win' });
    const [ending] = kinds(cues, 'scene') as Extract<StoryCue, { kind: 'scene' }>[];
    expect(ending.id).toBe('ending');
    expect(ending.site?.crowd).toEqual(column);
    expect(kinds(cues, 'end')).toEqual([]);
    expect(hasFlag(l.ctx.people, mission('final'))).toBe(false);

    const done = l.step({ kind: 'sceneDone', id: 'ending', skipped: false });
    expect(hasFlag(l.ctx.people, mission('final'))).toBe(true);
    expect(hasFlag(l.ctx.people, mission('end'))).toBe(true);
    // Stayed is everyone else who has come by the final's day: a newcomer not yet come (no came.* flag) is in no list.
    const stayed = CAST.map((d) => d.id).filter((id) => !column.includes(id) && arrived(l.ctx.people, id, DAY));
    expect(stayed).toContain('hollis');
    expect(stayed).not.toContain('tove');
    expect(kinds(done, 'end')).toEqual([{ kind: 'end', ending: { out: column, stayed, lost: [] } }]);
    expect(rules(l)).toEqual(FREE_RULES);
    // Nothing is ended twice, and the finished run's past dusk does not start it again.
    expect(scenes(l.step())).toEqual([]);
    expect(kinds(l.step({ kind: 'sceneDone', id: 'ending', skipped: false }), 'end')).toEqual([]);
  });

  test('those a Husk took are lost, not out and not stayed', () => {
    const l = live();
    const column = l.story.final!.column;
    const last = poseOf(l, column.at(-1)!);
    l.ctx.husks = [husk(1, last.x, last.z)];
    l.step();
    l.ctx.husks = [];
    const win = l.step({ kind: 'panel', result: 'win' });
    expect((kinds(win, 'scene')[0] as Extract<StoryCue, { kind: 'scene' }>).site?.crowd).toEqual(column.slice(0, -1));
    const [end] = kinds(l.step({ kind: 'sceneDone', id: 'ending', skipped: true }), 'end') as Extract<StoryCue, { kind: 'end' }>[];
    expect(end.ending.lost).toEqual([column.at(-1)]);
    expect(end.ending.out).toEqual(column.slice(0, -1));
    expect(end.ending.stayed).not.toContain(column.at(-1));
  });

  test('the ending scene is filmed at the exit and on the grass 8 m beyond it, outward', () => {
    const l = live();
    const [ending] = kinds(l.step({ kind: 'panel', result: 'win' }), 'scene') as Extract<StoryCue, { kind: 'scene' }>[];
    const { exit, beyond } = ending.site!;
    const { cell, side } = world.exit;
    const [ux, uz] = SIDE_UNIT[side];
    const centre = cellCenter(cell);
    expect(exit!.x).toBeCloseTo(centre.x + (ux * CONFIG.CELL) / 2);
    expect(exit!.z).toBeCloseTo(centre.z + (uz * CONFIG.CELL) / 2);
    expect(beyond!.x - exit!.x).toBeCloseTo(ux * 8);
    expect(beyond!.z - exit!.z).toBeCloseTo(uz * 8);
    // Both face outward: forward is (sin yaw, -cos yaw).
    for (const spot of [exit!, beyond!]) {
      expect(Math.sin(spot.yaw)).toBeCloseTo(ux);
      expect(-Math.cos(spot.yaw)).toBeCloseTo(uz);
    }
  });

  test("the ending's site is exitSites of the world's exit: the one place it is worked out, which the shots page reads too", () => {
    const l = live();
    const [ending] = kinds(l.step({ kind: 'panel', result: 'win' }), 'scene') as Extract<StoryCue, { kind: 'scene' }>[];
    const { exit, beyond } = ending.site!;
    expect({ exit, beyond }).toEqual(exitSites(world.exit));
  });

  test('once the exit has opened no Husk takes anyone, in the same frame or after', () => {
    const l = live();
    const last = poseOf(l, l.story.final!.column.at(-1)!);
    l.ctx.husks = [husk(1, last.x, last.z)];
    const cues = l.step({ kind: 'panel', result: 'win' });
    expect(kinds(cues, 'removeHusk')).toEqual([]);
    expect(kinds(l.step(), 'removeHusk')).toEqual([]);
    expect(l.story.final!.taken).toEqual([]);
    expect(isAlive(l.ctx.people, last.id)).toBe(true);
    // The roll call still has everyone in the column out.
    const [end] = kinds(l.step({ kind: 'sceneDone', id: 'ending', skipped: false }), 'end') as Extract<StoryCue, { kind: 'end' }>[];
    expect(end.ending.out).toEqual(l.story.final!.column);
    expect(end.ending.lost).toEqual([]);
  });

  test('a wrong code or an unfinished panel ends nothing, and a win with no run live is ignored', () => {
    const l = live();
    expect(scenes(l.step({ kind: 'panel', result: 'wrong' }, { kind: 'panel', result: 'incomplete' }))).toEqual([]);
    expect(scenes(rig().step({ kind: 'panel', result: 'win' }))).toEqual([]);
  });
});

describe('the beams (P4-X35)', () => {
  const beams = (l: Rig, beats = l.beats) => runBeats(beats, l.ctx, []).props.filter((p) => p.id === 'timber');

  test('during the final run each held gate shows its beam; after the exit opens, none', () => {
    expect(beams(r)).toEqual([]); // no run, no beams
    const l = live();
    // The jamming scene shows the beams going in, one gate at a time; the run's own come once it is over, watched or skipped.
    expect(beams(l)).toEqual([]);
    l.step({ kind: 'sceneDone', id: 'finalStart', skipped: true });
    const shown = beams(l);
    const gates = gateLines();
    expect(gates).toHaveLength(4);
    expect(shown).toHaveLength(gates.length);
    expect(new Set(shown.map((b) => b.key)).size).toBe(gates.length); // each its own, so all four show at once
    for (const g of gates) {
      const opening = insideGate(g, 0);
      const b = shown.find((p) => Math.hypot(p.x - opening.x, p.z - opening.z) < 1e-9);
      expect(b, g.gate).toBeDefined();
      expect(b!.state).toBe('jammed');
      // Across the way: the beam's length (its +x, turned by three's rotation.y) lies square to the way out.
      expect(Math.abs(Math.cos(b!.yaw) * g.out.x - Math.sin(b!.yaw) * g.out.z), g.gate).toBeLessThan(1e-9);
      // The frame the jamming leaves the player's own gate in (P4-X27: a scene's prop yaw is minus the spot's).
      expect(b!.yaw).toBeCloseTo(-opening.yaw, 12);
    }
    // A reload into the live run (its dusk save) has them from the first frame: the jamming is in the past.
    expect(beams(l, makeFinalBeats())).toHaveLength(gates.length);
    // The exit opens: none, through the ending and after it.
    l.step({ kind: 'panel', result: 'win' });
    expect(beams(l)).toEqual([]);
    l.step({ kind: 'sceneDone', id: 'ending', skipped: false });
    expect(beams(l)).toEqual([]);
    expect(beams(l, makeFinalBeats())).toEqual([]);
  });
});

test('the final beats are among the story\'s beats', () => {
  expect(makeBeats().map((b) => b.id)).toEqual(expect.arrayContaining(makeFinalBeats().map((b) => b.id)));
});
