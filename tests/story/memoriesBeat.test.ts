import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter, worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard, sectorOfCell } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import type { NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import type { RunnerSave } from '../../src/people/runner';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { Beat, PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryPlayer, StoryUse } from '../../src/story/beat';
import { ASK_LEVEL, askToast, canAsk, carried, foundToast, memoriesBeat, rememberToast } from '../../src/story/beats/memories';
import type { MissionId } from '../../src/story/ids';
import { MEMORY_PEOPLE, memoryId, mission, remembers } from '../../src/story/ids';
import { fragmentCell, memoryDef } from '../../src/story/memories';
import { missionStatus } from '../../src/story/missions';
import { newStory, type StorySave } from '../../src/story/state';

// The memory beat (stage 5, Task 2): a person asks after a talk; their keepsake lies near the landmark the card names;
// you pick it up and give it back, and they remember. Tove's straight way, and Every name on the nineteenth.

const world = createWorld(1);
const DAY = 10;
const yard = cellCenter(YARD_CENTRE);
const at = (cell: number) => cellCenter(cell);
const TAMSIN_AT = at(fragmentCell(world, 'tamsin'));

const pose = (id: NpcId, p: { x: number; z: number }): NpcPose =>
  ({ id, x: p.x, z: p.z, yaw: 0, gait: 'still', activity: 'idle', place: 'yard', onStage: true }) as unknown as NpcPose;
const toasts = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'toast' ? [c.text] : []));

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  props: readonly PropView[];
  hud: Partial<StoryHud>;
}

interface Rig {
  people: PeopleState;
  story: StorySave;
  beat: Beat;
  /** Where the player stands. */
  player: { x: number; z: number };
  poses: NpcPose[];
  day: number;
  flags: Record<string, number>;
  ctx(): StoryCtx;
  step(inputs?: StoryInput[]): Out;
}

function rig(people: PeopleState = livePeople(newPeople()), fresh = true): Rig {
  if (fresh) {
    setFlag(people, mission('firstrun'), 3);
    people.trust.tamsin = 30;
  }
  const runner: RunnerSave = { passedOn: 6, best: 24, forecast: 0 };
  const r: Rig = {
    people, story: newStory(), beat: memoriesBeat(), player: { ...yard }, poses: [], day: DAY,
    get flags() { return people.story.flags; },
    ctx() {
      const cell = worldToCell(r.player.x, r.player.z);
      const tp: TimePoint = { day: r.day, phase: 'day', t: 100 };
      const player: StoryPlayer = { ...r.player, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) };
      return {
        seed: 1, world, tp, dt: 1, people, runner, zone: sectorOfCell(cell), story: r.story, run: {} as RunState, walls: {} as StoryCtx['walls'],
        player, poses: r.poses, husks: [], seenBy: () => false, talking: null, book: {},
      };
    },
    step(inputs = []) {
      const c = r.ctx();
      const cues: StoryCue[] = [];
      r.beat.step(c, inputs, cues);
      return { cues, uses: r.beat.uses!(c), props: r.beat.props!(c), hud: r.beat.hud!(c) };
    },
  };
  return r;
}

const talked = (npc: NpcId, scene = false, story = false): StoryInput[] => [{ kind: 'talkClosed', npc, scene, story }];
const TAKE: StoryInput[] = [{ kind: 'use', use: 'memoryTake' }];
const GIVE: StoryInput[] = [{ kind: 'use', use: 'memoryGive' }];

describe('asking', () => {
  test('Tamsin asks when a talk with her closes: the flag, her line and the toast, once', () => {
    const r = rig();
    expect(ASK_LEVEL).toBe(1);
    expect(canAsk(r.ctx(), 'tamsin')).toBe(true);
    const { cues } = r.step(talked('tamsin'));
    expect(r.flags['ask.tamsin']).toBe(DAY);
    expect(cues).toEqual([
      { kind: 'say', who: 'tamsin', text: memoryDef('tamsin').ask },
      { kind: 'toast', text: "Tamsin asked for your help. It's on the board." },
    ]);
    expect(askToast('Tamsin')).toBe("Tamsin asked for your help. It's on the board.");
    expect(missionStatus('memtamsin', r.flags, DAY)).toBe('open');
    expect(r.step(talked('tamsin')).cues).toEqual([]);
  });

  test.each<[string, (r: Rig) => void]>([
    ['before the first run', (r) => { delete r.flags[mission('firstrun')]; }],
    ['while she only half knows you (trust 24)', (r) => { r.people.trust.tamsin = 24; }],
    ['while trust is low (Mend fences)', (r) => {
      for (const id of ['rook', 'bram', 'kit'] as const) { setFlag(r.people, `met.${id}`, 2); r.people.trust[id] = 5; }
    }],
    ['with three memory cards open', (r) => { for (const id of ['rook', 'mara', 'ivo']) setFlag(r.people, `ask.${id}`, 5); }],
    ['when the newcomer\'s request makes three', (r) => {
      setFlag(r.people, 'came.tove', 5);
      setFlag(r.people, 'ask.rook', 5);
      setFlag(r.people, 'ask.mara', 5);
    }],
  ])('nobody asks %s', (_why, spoil) => {
    const r = rig();
    spoil(r);
    expect(r.step(talked('tamsin')).cues).toEqual([]);
    expect(r.flags['ask.tamsin']).toBeUndefined();
  });

  test('a talk with someone who has no memory to find asks nothing', () => {
    const r = rig();
    const before = { ...r.flags };
    r.step([{ kind: 'talkClosed', npc: 'nobody' as NpcId, scene: false, story: false }]);
    expect(r.flags).toEqual(before);
  });

  // BS-3: Rook's keepsake line stood over the council's first words, and its toast showed inside the scene.
  const ASKS: StoryCue[] = [
    { kind: 'say', who: 'tamsin', text: memoryDef('tamsin').ask },
    { kind: 'toast', text: "Tamsin asked for your help. It's on the board." },
  ];

  test('a talk that closes into a scene asks nothing; the next talk that closes in ordinary play asks (BS-3)', () => {
    const r = rig();
    // A scene was filming or waiting as the talk closed: one its own reply asked for plays next.
    expect(r.step(talked('tamsin', true)).cues).toEqual([]);
    expect(r.flags['ask.tamsin']).toBeUndefined();
    expect(r.step(talked('tamsin')).cues).toEqual(ASKS);
    expect(r.flags['ask.tamsin']).toBe(DAY);
  });

  test('nor does a talk whose close an earlier beat answered with a scene in this very step, as the council is (BS-3)', () => {
    const r = rig();
    const council: StoryCue = { kind: 'scene', id: 'council' };
    const cues: StoryCue[] = [council];
    r.beat.step(r.ctx(), talked('tamsin'), cues);
    expect(cues).toEqual([council]);
    expect(r.flags['ask.tamsin']).toBeUndefined();
    expect(r.step(talked('tamsin')).cues).toEqual(ASKS);
  });

  test('nor does a talk the story itself opened, a scene\'s own; the one after it asks (BS-3)', () => {
    const r = rig();
    // An earlier beat opens the talk as its scene ends (Rook's answer after the council, Ivo under the stone).
    const opened: StoryCue[] = [{ kind: 'talk', npc: 'tamsin' }];
    r.beat.step(r.ctx(), [], opened);
    expect(opened).toHaveLength(1);
    expect(r.step().cues).toEqual([]); // the talk is open: frames go by
    expect(r.step(talked('tamsin', false, true)).cues).toEqual([]); // it closes, and says the story opened it
    expect(r.flags['ask.tamsin']).toBeUndefined();
    expect(r.step(talked('tamsin')).cues).toEqual(ASKS);
  });

  test("a story's talk that could not open swallows nothing: the next talk with them that closes in ordinary play asks (NG-6)", () => {
    const r = rig();
    // The story asks for a talk with her, and it is refused (she lies hurt, is off stage, or a talk is open): none
    // opens, so none of the story's closes. The beat keeps no mark of the asking.
    r.beat.step(r.ctx(), [], [{ kind: 'talk', npc: 'tamsin' }]);
    expect(r.step().cues).toEqual([]);
    expect(r.step(talked('tamsin')).cues).toEqual(ASKS);
    expect(r.flags['ask.tamsin']).toBe(DAY);
  });
});

describe('the fragment', () => {
  const asked = (): Rig => {
    const r = rig();
    setFlag(r.people, 'ask.tamsin', DAY);
    return r;
  };

  test('lies at its cell centre as a flat keepsake, with a take use there', () => {
    const r = asked();
    const { props, uses } = r.step();
    expect(props).toEqual([{ id: 'keepsake', key: 'tamsin', state: 'flat', x: TAMSIN_AT.x, z: TAMSIN_AT.z, yaw: 0 }]);
    expect(uses).toContainEqual({
      use: 'memoryTake', x: TAMSIN_AT.x, z: TAMSIN_AT.z, reach: 1.6, priority: 2, prompt: 'Pick up the red shop sign', verb: 'Pick up',
    });
  });

  test('nothing lies out before anyone asks', () => {
    const r = rig();
    const { props, uses } = r.step();
    expect(props).toEqual([]);
    expect(uses).toEqual([]);
  });

  test('taking it at the cell: held, the toast, and it is gone from the maze', () => {
    const r = asked();
    r.player = { ...TAMSIN_AT };
    const { cues, props, uses } = r.step(TAKE);
    expect(r.flags['held.tamsin']).toBe(DAY);
    expect(toasts(cues)).toEqual(["You found Tamsin's red shop sign. Take it back to the base."]);
    expect(foundToast('Tamsin', 'red shop sign')).toBe("You found Tamsin's red shop sign. Take it back to the base.");
    expect(props).toEqual([]);
    expect(uses.filter((u) => u.use === 'memoryTake')).toEqual([]);
    expect(carried(r.flags, 'tamsin')).toBe(true);
  });

  test('3 m off, the take does nothing', () => {
    const r = asked();
    r.player = { x: TAMSIN_AT.x + 3, z: TAMSIN_AT.z };
    expect(r.step(TAKE).cues).toEqual([]);
    expect(r.flags['held.tamsin']).toBeUndefined();
  });
});

describe('giving back', () => {
  const PX = yard.x + 2, PZ = yard.z + 1;
  const holding = (): Rig => {
    const r = rig();
    setFlag(r.people, 'ask.tamsin', DAY);
    setFlag(r.people, 'held.tamsin', DAY);
    return r;
  };

  test('with Tamsin on stage, the give use is at her pose; given 1 m off, she remembers', () => {
    const r = holding();
    r.poses = [pose('tamsin', { x: PX, z: PZ })];
    expect(r.step().uses).toContainEqual({
      use: 'memoryGive', x: PX, z: PZ, reach: 2.2, priority: 2, prompt: 'Give Tamsin the red shop sign', verb: 'Give',
    });
    r.player = { x: PX + 1, z: PZ };
    const { cues, uses } = r.step(GIVE);
    expect(r.flags['m.memtamsin']).toBe(DAY);
    expect(r.people.trust.tamsin).toBe(40);
    expect(cues).toEqual([
      { kind: 'say', who: 'tamsin', text: memoryDef('tamsin').back },
      { kind: 'toast', text: 'Tamsin remembers. Every pot makes one more meal.' },
    ]);
    expect(rememberToast('Tamsin', 'Every pot makes one more meal.')).toBe('Tamsin remembers. Every pot makes one more meal.');
    expect(remembers(r.flags, 'tamsin')).toBe(true);
    expect(uses.filter((u) => u.use === 'memoryGive')).toEqual([]);
  });

  test('off stage, no give use; 3 m off, the give does nothing', () => {
    const r = holding();
    expect(r.step().uses).toEqual([]);
    r.poses = [{ ...pose('tamsin', { x: PX, z: PZ }), onStage: false }];
    expect(r.step().uses).toEqual([]);
    r.poses = [pose('tamsin', { x: PX, z: PZ })];
    r.player = { x: PX + 3, z: PZ };
    expect(r.step(GIVE).cues).toEqual([]);
    expect(r.flags['m.memtamsin']).toBeUndefined();
    expect(r.people.trust.tamsin).toBe(30);
  });

  test('the nearest gets it: one give, to Juno, 1 m off, before Tamsin, 2 m off', () => {
    const r = holding();
    r.people.trust.juno = 30;
    setFlag(r.people, 'ask.juno', DAY);
    setFlag(r.people, 'held.juno', DAY);
    r.player = { ...yard };
    r.poses = [pose('tamsin', { x: yard.x + 2, z: yard.z }), pose('juno', { x: yard.x - 1, z: yard.z })];
    r.step(GIVE);
    expect(r.flags['m.memjuno']).toBe(DAY);
    expect(r.flags['m.memtamsin']).toBeUndefined();
  });

  test('a reload before the take puts the keepsake back; after the give it never comes back', () => {
    const r = rig();
    setFlag(r.people, 'ask.tamsin', DAY);
    const before = structuredClone(r.people);
    r.player = { ...TAMSIN_AT };
    r.step(TAKE);
    expect(r.step().props).toEqual([]);
    // The reload: a new beat over the flags as they were before the take.
    const again = rig(livePeople(before), false);
    expect(again.step().props.map((p) => p.key)).toEqual(['tamsin']);
    // The give, then nothing for Tamsin, whatever is stepped.
    r.poses = [pose('tamsin', yard)];
    r.player = { x: yard.x + 1, z: yard.z };
    r.step(GIVE);
    expect(r.flags['m.memtamsin']).toBe(DAY);
    r.player = { ...TAMSIN_AT };
    const out = r.step(TAKE);
    expect(out.cues).toEqual([]);
    expect(out.props).toEqual([]);
    expect(out.uses).toEqual([]);
    const reloaded = rig(livePeople(structuredClone(r.people)), false);
    reloaded.poses = [pose('tamsin', yard)];
    expect(reloaded.step().props).toEqual([]);
    expect(reloaded.step().uses).toEqual([]);
  });
});

describe('Every name', () => {
  test('the give that brings back the nineteenth does it, once', () => {
    const r = rig();
    for (const npc of MEMORY_PEOPLE) if (npc !== 'tamsin') setFlag(r.people, mission(memoryId(npc)), 8);
    setFlag(r.people, 'ask.tamsin', DAY);
    setFlag(r.people, 'held.tamsin', DAY);
    r.poses = [pose('tamsin', yard)];
    r.player = { x: yard.x + 1, z: yard.z };
    const { cues } = r.step(GIVE);
    expect(r.flags['m.everyname']).toBe(DAY);
    expect(toasts(cues).filter((t) => t === 'Hidden mission: Every name')).toHaveLength(1);
    expect(toasts(r.step(GIVE).cues)).toEqual([]);
    expect(toasts(r.step().cues)).toEqual([]);
  });

  test('a run that starts with all nineteen never earns it', () => {
    const r = rig();
    for (const npc of MEMORY_PEOPLE) setFlag(r.people, mission(memoryId(npc)), 8);
    for (let i = 0; i < 3; i++) r.step(i === 1 ? GIVE : []);
    expect(r.flags['m.everyname']).toBeUndefined();
  });
});

describe('the pin\'s way', () => {
  const pinned = (pin: MissionId | null = 'memtamsin'): Rig => {
    const r = rig();
    setFlag(r.people, 'ask.tamsin', DAY);
    r.story.pin = pin;
    return r;
  };

  test('to the landmark the card names', () => {
    const r = pinned();
    const mark = world.landmarks.find((l) => l.zone === 1 && l.slot === 0)!;
    const c = at(mark.cell);
    expect(r.step().hud.target).toEqual({ x: c.x, z: c.z, label: 'the dry fountain', mission: 'memtamsin' });
  });

  test('once Tove remembers, straight to the keepsake', () => {
    const r = pinned();
    setFlag(r.people, 'm.memtove', 4);
    expect(r.step().hud.target).toEqual({ x: TAMSIN_AT.x, z: TAMSIN_AT.z, label: "Tamsin's red shop sign", mission: 'memtamsin' });
  });

  test('carried, to Tamsin in the Yard', () => {
    const r = pinned();
    setFlag(r.people, 'held.tamsin', DAY);
    const p = { x: yard.x + 2, z: yard.z };
    r.poses = [pose('tamsin', p)];
    expect(r.step().hud.target).toEqual({ x: p.x, z: p.z, label: 'Tamsin', mission: 'memtamsin' });
  });

  test('no pin, a main mission\'s pin, or a card not open: no target', () => {
    expect(pinned(null).step().hud.target).toBeUndefined();
    expect(pinned('firstrun').step().hud.target).toBeUndefined();
    expect(pinned('memjuno').step().hud.target).toBeUndefined();
  });
});
