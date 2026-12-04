import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { MID, YARD_CENTRE, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard, sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { isAlive } from '../../src/people/lives';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { pellForecastDue, type RunnerSave } from '../../src/people/runner';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryPlayer } from '../../src/story/beat';
import { runBeats, type BeatsOut } from '../../src/story/beats';
import {
  GIVE_REACH, IVO_FOUND, PELL_TUBE, TUBE_REACH, TUBE_STEPS, TUBE_TAKEN, maptubeBeat,
} from '../../src/story/beats/maptube';
import { OWN_WAY, makeRescueBeats } from '../../src/story/beats/rescue';
import { F, mission } from '../../src/story/ids';
import { completeMission, missionStatus } from '../../src/story/missions';
import { cellsOut } from '../../src/story/sites';
import { newStory, type RescueState, type StorySave } from '../../src/story/state';

// Ivo hurt, and his map tube (spec 7.1, 9.5): lost or left, Ivo is found hurt at his gate at dawn and lies at the
// healer's the day after; his map tube lies where he spent the night until the player brings it to Pell, whose forecast
// comes the morning after.

const SEED = 3;
const world = createWorld(SEED);
const DAY = 16;
const SHUT: Pick<RunState, 'coreDoorOpen'> = { coreDoorOpen: false };
const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const dawnOf = (d: number): TimePoint => ({ day: d, phase: 'dawn', t: 1 });
const wallsFor = (tp: TimePoint) => wallsAt(world, tp, SHUT);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const yard = cellCenter(YARD_CENTRE);
/** Where Ivo lay, and his cache: two maze cells off the Yard. */
const IVO_CELL = cellIdx(MID, MID - 12);
const CACHE_CELL = cellIdx(MID + 1, MID - 12);

const pose = (id: NpcId, at: { x: number; z: number }): NpcPose =>
  ({ id, x: at.x, z: at.z, yaw: 0, gait: 'still', activity: 'idle', place: 'yard', onStage: true }) as unknown as NpcPose;
const toasts = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'toast' ? [c.text] : []));

interface Rig {
  people: PeopleState;
  runner: RunnerSave;
  story: StorySave;
  step(tp: TimePoint, at: { x: number; z: number }, inputs?: StoryInput[], extra?: Partial<StoryCtx>): BeatsOut;
}

function rig(rescue: RescueState | null = null): Rig {
  const people = livePeople(newPeople());
  for (const d of CAST) people.trust[d.id] = 40;
  setFlag(people, mission('firstrun'), 8);
  const runner: RunnerSave = { passedOn: 6, best: 24, forecast: 0 };
  const story: StorySave = { ...newStory(), rescue };
  const beats = [...makeRescueBeats(), maptubeBeat()];
  return {
    people, runner, story,
    step(tp, at, inputs = [], extra = {}) {
      const cell = worldToCell(at.x, at.z);
      const player: StoryPlayer = { x: at.x, z: at.z, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) };
      const c: StoryCtx = {
        seed: SEED, world, tp, dt: 1, people, runner, zone: sectorOfCell(cell), story, run: {} as RunState, walls: wallsFor(tp), player,
        poses: [], husks: [], seenBy: () => false, talking: null, book: {}, ...extra,
      };
      return runBeats(beats, c, inputs);
    },
  };
}

const rescueIn = (phase: RescueState['phase']): RescueState => ({ day: DAY, ivo: IVO_CELL, cache: CACHE_CELL, slab: CACHE_CELL, phase });

/** Ivo left on DAY: the player walks home with him still pinned. */
function left(): Rig {
  const r = rig(rescueIn('pinned'));
  r.step(day(DAY, 400), yard);
  expect(r.story.rescue).toBeNull();
  return r;
}

describe('Ivo hurt', () => {
  test('left: the next dawn says he was found at his gate, once; the day after he lies at the healer\'s, and the day after that nowhere special', () => {
    const r = left();
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(r.people.story.flags[F.hurt]).toBe(DAY);
    const dawn = r.step(dawnOf(DAY), yard, [{ kind: 'dawn', cycle: DAY }]);
    expect(toasts(dawn.cues).filter((t) => t === IVO_FOUND)).toHaveLength(1);
    expect(toasts(r.step(dawnOf(DAY + 1), yard, [{ kind: 'dawn', cycle: DAY + 1 }]).cues)).not.toContain(IVO_FOUND);
    expect(r.step(day(DAY, 500), yard).stage).toEqual([]);
    for (const t of [10, 300]) {
      expect(r.step(day(DAY + 1, t), yard).stage).toEqual([{ id: 'ivo', role: { kind: 'hold', spot: placeSpot('healer', 2), motion: 'lie' } }]);
    }
    expect(r.step(day(DAY + 2), yard).stage).toEqual([]);
  });

  test('lost: the dawn that tells it also says he was found, in the same step', () => {
    const r = rig(rescueIn('lost'));
    const out = r.step(dawnOf(DAY), yard, [{ kind: 'dawn', cycle: DAY }]);
    expect(out.cues.some((c) => c.kind === 'scene' && c.id === 'dawnLost')).toBe(true);
    expect(toasts(out.cues)).toEqual([IVO_FOUND]);
    expect(isAlive(r.people, 'ivo')).toBe(true);
  });

  test('his own way home: no hurt, no healer\'s, no word of a gate; his map tube in the cache', () => {
    const r = rig(rescueIn('cached'));
    r.step(dawnOf(DAY), yard, [{ kind: 'dawn', cycle: DAY }]);
    r.step(dawnOf(DAY + 1), yard, [{ kind: 'dawn', cycle: DAY + 1 }]);
    const out = r.step(dawnOf(DAY + 2), yard, [{ kind: 'dawn', cycle: DAY + 2 }]);
    expect(toasts(out.cues)).toEqual([OWN_WAY]);
    expect(hasFlag(r.people, F.hurt)).toBe(false);
    expect(r.story.tube).toEqual({ cell: CACHE_CELL, carried: false });
    expect(r.step(day(DAY + 3), yard).stage).toEqual([]);
    expect(missionStatus('maptube', r.people.story.flags, DAY + 3)).toBe('open');
  });
});

describe("Ivo's map tube", () => {
  const tubeAt = cellCenter(IVO_CELL);
  const nearTube = { x: tubeAt.x + TUBE_REACH - 0.1, z: tubeAt.z };
  const pellAt = { x: yard.x + 1, z: yard.z };
  const byPell = { x: pellAt.x + GIVE_REACH - 0.1, z: pellAt.z };

  test('the reaches and the steps', () => {
    expect([TUBE_REACH, GIVE_REACH, TUBE_STEPS]).toEqual([1.6, 2.2, [10, 14]]);
    expect(IVO_FOUND).toBe("At dawn the wayfinders found Ivo at his gate, badly hurt. Juno has him at the healer's.");
    expect(TUBE_TAKEN).toBe("You have Ivo's map tube. Take it to Pell at the Chart House.");
    expect(PELL_TUBE).toBe("Ivo's marks. Leave it with me tonight, and come to the Chart House in the morning. We'll read it together.");
  });

  test('it lies where he fell; it can be picked up only once the mission opens, within reach', () => {
    const r = left();
    expect(r.story.tube).toEqual({ cell: IVO_CELL, carried: false });
    // The day he was left: the mission opens the morning after.
    const before = r.step(day(DAY, 500), nearTube);
    expect(before.uses.filter((u) => u.use === 'tubeTake')).toEqual([]);
    expect(before.props).toEqual([{ id: 'tube', state: 'lying', x: tubeAt.x, z: tubeAt.z, yaw: 0 }]);
    const open = r.step(day(DAY + 1), nearTube);
    const take = open.uses.find((u) => u.use === 'tubeTake')!;
    expect(take).toMatchObject({ x: tubeAt.x, z: tubeAt.z, reach: TUBE_REACH, prompt: "Pick up Ivo's map tube", verb: 'Pick up' });
    expect(dist(nearTube, take)).toBeLessThanOrEqual(take.reach);
    expect(dist({ x: tubeAt.x + TUBE_REACH + 0.1, z: tubeAt.z }, take)).toBeGreaterThan(take.reach);
    // The guide points at it.
    expect(open.hud.target).toMatchObject({ x: tubeAt.x, z: tubeAt.z, label: "Ivo's map tube", mission: 'maptube' });
  });

  test('taken, then given to Pell: the mission is done, the tube gone, Pell speaks, her trust unchanged, her forecast the morning after', () => {
    const r = left();
    const taken = r.step(day(DAY + 1), nearTube, [{ kind: 'use', use: 'tubeTake' }]);
    expect(toasts(taken.cues)).toEqual([TUBE_TAKEN]);
    expect(r.story.tube).toEqual({ cell: IVO_CELL, carried: true });
    expect(taken.props.filter((p) => p.id === 'tube')).toEqual([]);
    expect(taken.uses.filter((u) => u.use === 'tubeTake')).toEqual([]);
    // Home to Pell: the guide points at her, and the give is offered at her.
    const poses = [pose('pell', pellAt)];
    const home = r.step(day(DAY + 1, 200), byPell, [], { poses });
    expect(home.hud.target).toMatchObject({ x: pellAt.x, z: pellAt.z, label: npcDef('pell').name, mission: 'maptube' });
    const give = home.uses.find((u) => u.use === 'tubeGive')!;
    expect(give).toMatchObject({ x: pellAt.x, z: pellAt.z, reach: GIVE_REACH, prompt: "Give Pell Ivo's map tube", verb: 'Give' });
    expect(dist(byPell, give)).toBeLessThanOrEqual(give.reach);
    const trust = r.people.trust.pell;
    const given = r.step(day(DAY + 1, 201), byPell, [{ kind: 'use', use: 'tubeGive' }], { poses });
    expect(r.people.story.flags[mission('maptube')]).toBe(DAY + 1);
    expect(r.story.tube).toBeNull();
    expect(given.cues).toContainEqual({ kind: 'say', who: 'pell', text: PELL_TUBE });
    expect(r.people.trust.pell).toBe(trust);
    expect(pellForecastDue(r.runner, r.people, DAY + 1)).toBe(false);
    expect(pellForecastDue(r.runner, r.people, DAY + 2)).toBe(true);
    // Done: no tube comes back, nothing is offered.
    const after = r.step(day(DAY + 2), nearTube, [], { poses });
    expect(r.story.tube).toBeNull();
    expect(after.uses).toEqual([]);
    expect(after.props).toEqual([]);
  });

  test('home: there is never a tube, and the mission never opens', () => {
    const r = rig();
    expect(completeMission(r.people, 'rescue', DAY, 'home')).toBe(true);
    for (const d of [DAY, DAY + 1, DAY + 5, DAY + 40]) {
      const out = r.step(day(d), nearTube);
      expect(missionStatus('maptube', r.people.story.flags, d), `day ${d}`).toBe('locked');
      expect(r.story.tube, `day ${d}`).toBeNull();
      expect(out.props, `day ${d}`).toEqual([]);
      expect(out.uses, `day ${d}`).toEqual([]);
      expect(out.stage, `day ${d}`).toEqual([]);
    }
  });

  test('a hurt save with no tube in the world gets one past the east gate, after one step', () => {
    const r = rig();
    expect(completeMission(r.people, 'rescue', DAY, 'hurt')).toBe(true);
    setFlag(r.people, F.hurt, DAY);
    r.step(day(DAY), yard);
    expect(r.story.tube).toBeNull(); // not open yet
    r.step(day(DAY + 1), yard);
    const cell = cellsOut(world, wallsFor(day(DAY + 1)), 'E', [10, 14], SEED, 'tube');
    expect(cell).not.toBeNull();
    expect(r.story.tube).toEqual({ cell, carried: false });
  });
});
