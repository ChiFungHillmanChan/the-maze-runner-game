import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE } from '../../src/core/grid';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { newPlayer } from '../../src/game/player';
import { RunnerSystem, type RunnerHost } from '../../src/game/runner';
import { setFlag, livePeople, newPeople } from '../../src/people/state';
import { becomeRunner, newRunner } from '../../src/people/runner';
import { COURSE } from '../../src/people/runnerPlaces';
import type { TestEvent } from '../../src/people/runnerTest';
import { PeopleSim } from '../../src/people/sim';
import { F, mission, type SceneId } from '../../src/story/ids';
import type { StoryInput } from '../../src/story/beat';
import { earlyFlash, fastPass, offerTest, passScenes } from '../../src/story/testHooks';

const T = CONFIG.RUNNER_TEST;

describe('offerTest', () => {
  test("Phase 3's post offers the test once Mara has set it, and still after a pass; before that it stays bare", () => {
    const world = createWorld(1);
    const people = livePeople(newPeople());
    const runner = newRunner();
    const player = { ...newPlayer(YARD_CENTRE), x: COURSE.post.x, z: COURSE.post.z };
    const host: RunnerHost = {
      seed: 1, world, memory: new MapMemory(), run: newRun(), scene: new THREE.Group(), runner, people, player,
      crowd: { sim: new PeopleSim(1) }, notify: () => {}, setRunLine: () => {}, timeScale: () => 1,
      journalOpen: () => false, audio: { pickup: () => {} },
    };
    const sys = new RunnerSystem(host);
    sys.canOfferTest = () => offerTest(people.story.flags);
    const tp: TimePoint = { day: T.day, phase: 'day', t: 100 };
    const posts = () => sys.anchors(tp).filter((a) => a.target.kind === 'runnerTest');

    expect(posts()).toEqual([]);
    setFlag(people, F.test, T.day);
    expect(posts().map((a) => a.target)).toEqual([{ kind: 'runnerTest', again: false }]);
    becomeRunner(runner, T.day, T.limit - 1);
    expect(posts().map((a) => a.target)).toEqual([{ kind: 'runnerTest', again: true }]);
  });

  test('either of the two flags opens it: Mara\'s, or the mission\'s own (Alt+T, an old save)', () => {
    expect(offerTest({})).toBe(false);
    expect(offerTest({ [F.rules]: 1, [F.fast]: 2 })).toBe(false);
    expect(offerTest({ [F.test]: 6 })).toBe(true);
    expect(offerTest({ [mission('test')]: 6 })).toBe(true);
  });
});

describe('earlyFlash', () => {
  const slam = (inBase: boolean): StoryInput => ({ kind: 'slam', inBase });
  const pass: StoryInput = { kind: 'test', e: { kind: 'pass', seconds: 20 } };
  const flag: StoryInput = { kind: 'test', e: { kind: 'flag', n: 1 } };

  test('a slam in the base with no name brings the flash; one in the maze, or with a name, does not', () => {
    expect(earlyFlash(false, [slam(true)])).toBe(true);
    expect(earlyFlash(false, [slam(false)])).toBe(false);
    expect(earlyFlash(true, [slam(true)])).toBe(false);
    expect(earlyFlash(false, [])).toBe(false);
    expect(earlyFlash(false, [{ kind: 'dawn', cycle: 1 }, slam(true)])).toBe(true);
  });

  test('a slam and a pass in one step belong to the pass: the flash plays once', () => {
    expect(earlyFlash(false, [slam(true), pass])).toBe(false);
    expect(earlyFlash(false, [pass, slam(true)])).toBe(false);
    // A test event that is not a pass leaves the slam its own.
    expect(earlyFlash(false, [slam(true), flag])).toBe(true);
  });
});

describe('passScenes', () => {
  test('a pass with no name plays nameFlash then welcome; with a name, testPass', () => {
    expect(passScenes(false)).toEqual<SceneId[]>(['nameFlash', 'welcome']);
    expect(passScenes(true)).toEqual<SceneId[]>(['testPass']);
  });
});

describe('fastPass', () => {
  test('a pass under STORY.fastTest is fast; a slower pass or a fail is not', () => {
    const fast = CONFIG.STORY.fastTest;
    const pass = (seconds: number): TestEvent => ({ kind: 'pass', seconds });
    expect(fastPass(pass(fast - 1))).toBe(true);
    expect(fastPass(pass(fast))).toBe(true);
    expect(fastPass(pass(fast + 0.1))).toBe(false);
    expect(fastPass(pass(T.limit - 1))).toBe(false);
    expect(fastPass({ kind: 'fail', reason: 'slow', seconds: 1 })).toBe(false);
    expect(fastPass({ kind: 'go' })).toBe(false);
    expect(fastPass({ kind: 'flag', n: 1 })).toBe(false);
  });
});
