import { expect, test } from 'vitest';
import { YARD_CENTRE, cellCenter } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { killNpc } from '../../src/people/lives';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople, type PeopleState } from '../../src/people/state';
import type { StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryUse } from '../../src/story/beat';
import { ASK_HOLLIS, FOLLOW_GAP, HOLLIS_COMES, giveBackBeat } from '../../src/story/beats/giveBack';
import { makeBeats } from '../../src/story/beats/index';
import type { EndingsBook } from '../../src/story/book';
import { burrowStart, mouthAt } from '../../src/story/burrow';
import { newDeep, type DeepState } from '../../src/story/deep';
import { ENDINGS, type EndingNo } from '../../src/story/endings';

// Hollis comes with you (stage 10): with the other nineteen endings in the book he can be asked along, follows until
// the next dawn, and the guide points at the way down.

const world = createWorld(1);
const yard = cellCenter(YARD_CENTRE);
const hollisAt = { x: yard.x + 2, z: yard.z };
const ask: StoryInput = { kind: 'use', use: 'askHollis' };
const bookOf = (upTo: number): EndingsBook =>
  Object.fromEntries(ENDINGS.filter((e) => e.n <= upTo).map((e) => [e.n as EndingNo, { firstDay: 3, times: 1 }])) as EndingsBook;

const pose = (over: Partial<NpcPose> = {}): NpcPose =>
  ({ id: 'hollis', x: hollisAt.x, z: hollisAt.z, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true, ...over });

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  stage: readonly StageCall[];
  hud: Partial<StoryHud>;
}

function rig(book: EndingsBook = bookOf(19), gunOut?: () => boolean) {
  const people: PeopleState = livePeople(newPeople());
  const deep: DeepState = newDeep();
  const beat = giveBackBeat(deep, gunOut);
  const r = {
    people, deep, book,
    poses: [pose()] as NpcPose[],
    at: { x: hollisAt.x + 1, z: hollisAt.z },
    talking: null as StoryCtx['talking'],
    step(inputs: StoryInput[] = []): Out {
      const c = {
        seed: 1, world, tp: { day: 20, phase: 'day', t: 30 }, dt: 1, people, book: r.book, poses: r.poses, talking: r.talking,
        player: { x: r.at.x, z: r.at.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, uses: beat.uses!(c), stage: beat.stage!(c), hud: beat.hud!(c) };
    },
  };
  return r;
}

test('with the other nineteen in the book, Hollis can be asked, over his talk', () => {
  const r = rig();
  expect(r.step()).toEqual({
    cues: [], stage: [], hud: {},
    uses: [{ use: 'askHollis', x: hollisAt.x, z: hollisAt.z, reach: 2, priority: 1, prompt: ASK_HOLLIS.prompt, verb: ASK_HOLLIS.verb }],
  });
});

test('with eighteen, in a talk, with Hollis away, off stage or dead, he cannot', () => {
  expect(rig(bookOf(18)).step([ask])).toEqual({ cues: [], uses: [], stage: [], hud: {} });
  const talk = rig();
  talk.talking = 'hollis';
  expect(talk.step().uses).toEqual([]);
  for (const over of [{ activity: 'away' }, { onStage: false }] as Partial<NpcPose>[]) {
    const r = rig();
    r.poses = [pose(over)];
    expect(r.step([ask])).toEqual({ cues: [], uses: [], stage: [], hud: {} });
  }
  const gone = rig();
  gone.poses = [];
  expect(gone.step().uses).toEqual([]);
  const dead = rig();
  killNpc(dead.people, 'hollis', 19);
  expect(dead.step([ask])).toEqual({ cues: [], uses: [], stage: [], hud: {} });
});

test('asked, he says he knows the way and follows at 1.6 m, and the guide points at the way down', () => {
  const r = rig();
  const asked = r.step([ask]);
  expect(asked.cues).toEqual([{ kind: 'say', who: 'hollis', text: HOLLIS_COMES }]);
  expect(r.deep.withHollis).toBe(true);
  expect(FOLLOW_GAP).toBe(1.6);
  expect(asked.stage).toEqual([{ id: 'hollis', role: { kind: 'follow', spacing: 1.6 } }]);
  expect(asked.uses).toEqual([]);
  const m = mouthAt(world);
  expect(asked.hud).toEqual({ target: { x: m.x, z: m.z, label: 'The way down', mission: 'giveback' } });
  // A second ask is nothing: he is with you already.
  expect(r.step([ask]).cues).toEqual([]);
  // Below, the guide's way is the burrow's own.
  const b = burrowStart();
  r.at = { x: b.x, z: b.z };
  const below = r.step();
  expect([below.hud, below.stage.length]).toEqual([{}, 1]);
});

test('an ask from out of reach is nothing', () => {
  const r = rig();
  r.at = { x: hollisAt.x + 5, z: hollisAt.z };
  expect(r.step([ask]).cues).toEqual([]);
  expect(r.deep.withHollis).toBe(false);
});

test('the next dawn ends the follow, and he can be asked again', () => {
  const r = rig();
  r.step([ask]);
  const dawn = r.step([{ kind: 'dawn', cycle: 20 }]);
  expect(r.deep.withHollis).toBe(false);
  expect([dawn.stage, dawn.hud]).toEqual([[], {}]);
  expect(dawn.uses.map((u) => u.use)).toEqual(['askHollis']);
});

// NF-4: nobody offers ordinary talk to someone holding the stolen gun (SL-12), and Hollis is no exception.
test('with the stolen gun out Hollis is not asked along, and a press of it is nothing; with no gun out he is, as ever (NF-4)', () => {
  let gunOut = true;
  const r = rig(bookOf(19), () => gunOut);
  expect(r.step([ask])).toEqual({ cues: [], uses: [], stage: [], hud: {} });
  expect(r.deep.withHollis).toBe(false);
  gunOut = false;
  expect(r.step().uses.map((u) => u.use)).toEqual(['askHollis']);
  expect(r.step([ask]).cues).toEqual([{ kind: 'say', who: 'hollis', text: HOLLIS_COMES }]);
});

test('asked along before the gun was taken, he comes no further once it is out: no follow, and no guide to the way down (NF-4)', () => {
  let gunOut = false;
  const r = rig(bookOf(19), () => gunOut);
  r.step([ask]);
  expect(r.step().stage).toHaveLength(1);
  gunOut = true;
  expect(r.step()).toEqual({ cues: [], uses: [], stage: [], hud: {} });
  expect(r.deep.withHollis).toBe(false);
});

test('registration: the beat reads the stolen-gun line, so once the gun is taken Hollis is not asked (NF-4)', () => {
  const c = {
    seed: 1, world, tp: { day: 20, phase: 'day', t: 30 }, dt: 1, people: livePeople(newPeople()), book: bookOf(19), poses: [pose()], talking: null,
    player: { x: hollisAt.x + 1, z: hollisAt.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
  } as unknown as StoryCtx;
  const beats = makeBeats();
  const giveBack = beats.find((b) => b.id === 'deep.giveback')!;
  expect(giveBack.uses!(c).map((u) => u.use)).toEqual(['askHollis']);
  beats.find((b) => b.id === 'gun.line')!.step({} as StoryCtx, [{ kind: 'sceneDone', id: 'gunTaken', skipped: false }], []);
  expect(giveBack.uses!(c)).toEqual([]);
});
