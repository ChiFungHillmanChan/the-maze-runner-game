import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { TREES } from '../../src/core/baseLayout';
import { worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { FELL_ORDER } from '../../src/people/duties';
import { rescuedFlag } from '../../src/people/husks';
import { dropFromRoster, rosterOf } from '../../src/people/roster';
import { livePeople, newPeople } from '../../src/people/state';
import type { HuskView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryUse, StoryUseKind, PropView } from '../../src/story/beat';
import { AXE_SPOT, CASE_SPOT, liftBeat } from '../../src/story/beats/lift';
import { BOTTOM } from '../../src/story/cutBeds';
import { newDev, type DevSave } from '../../src/story/devlog';
import { CHAIN_AT, LIFT, LIFT_OUT, LIFT_SPOT, TRIP_AT, newLiftRun, type LiftRun } from '../../src/story/lift';
import { patchLine } from '../../src/story/patches';
import { HUD_AXE, LIFT_TOAST } from '../../src/story/script/s18lift';
import { S9 } from '../../src/story/script/s9';
import { newStory } from '../../src/story/state';

// The lift above ground (beta stage 07, spec §8.1–§8.3, §8.6): the axes, the glass, the chain, the button and the rides,
// the trips, and the rescue at the top.

const world = createWorld(1);
const use = (kind: StoryUseKind): StoryInput => ({ kind: 'use', use: kind });
const DAY: TimePoint = { day: 3, phase: 'day', t: 100 };

interface Out {
  cues: StoryCue[];
  hud: Partial<StoryHud>;
  uses: readonly StoryUse[];
  props: readonly PropView[];
}

function rig(tp: TimePoint = DAY, dev: DevSave = newDev(), lift: LiftRun = newLiftRun()) {
  const people = livePeople(newPeople());
  const story = newStory();
  const r = {
    people, story, lift, dev, tp,
    at: { x: 0, z: 30 } as { x: number; z: number },
    husks: [] as HuskView[],
    step(dt = 0.1, ...inputs: StoryInput[]): Out {
      const cell = worldToCell(r.at.x, r.at.z);
      const c = {
        seed: 1, world, tp: r.tp, dt, people, story, run: {} as RunState, book: {}, dev: r.dev,
        player: { x: r.at.x, z: r.at.z, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: true },
        poses: [], husks: r.husks, seenBy: () => false, talking: null,
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, hud: beat.hud?.(c) ?? {}, uses: beat.uses?.(c) ?? [], props: beat.props?.(c) ?? [] };
    },
    run(n: number, dt = 0.1): StoryCue[] {
      const all: StoryCue[] = [];
      for (let i = 0; i < n; i++) all.push(...r.step(dt).cues);
      return all;
    },
  };
  const beat = liftBeat(lift);
  return r;
}

describe('the axes (§8.2, §8.3)', () => {
  test('Bram\'s axe at the woodpile: taken, logged, his name learned, and held on the HUD', () => {
    const r = rig();
    r.at = { ...AXE_SPOT };
    expect(r.step().uses.map((u) => u.use)).toContain('axeTake');
    expect(r.step(0.1, use('axeTake')).cues).toEqual([
      { kind: 'log', log: 'axe', subject: 'bram' }, { kind: 'learn', source: 'bram.axe' },
      { kind: 'liftAction', event: { action: 'take', item: 'bram' } },
    ]);
    expect(r.step(0.1, use('axeTake')).cues).toEqual([]);
    const out = r.step();
    expect(out.props.find(p => p.id === 'axe')?.state).toBe('empty');
    expect(out.uses.map((u) => u.use)).not.toContain('axeTake');
    expect(out.hud).toEqual({ items: HUD_AXE.bram });
    expect(r.story.lift.axes).toEqual(['bram']);
  });

  test('the glass breaks only with an axe (Tamsin −8 and her line), then the fire axe is taken', () => {
    const r = rig();
    r.at = { ...CASE_SPOT };
    expect(r.step().uses.map((u) => u.use)).not.toContain('glassBreak');
    r.story.lift.axes = ['bram'];
    const before = r.people.trust.tamsin;
    const cues = r.step(0.1, use('glassBreak')).cues;
    expect(cues).toContainEqual({ kind: 'liftAction', event: { action: 'glass' } });
    expect(cues).toContainEqual({ kind: 'log', log: 'glass' });
    expect(cues).toContainEqual({ kind: 'say', who: 'tamsin', text: S9['tamsin.glass'] });
    expect(r.people.trust.tamsin).toBe(before - 8);
    expect(r.step().uses.map((u) => u.use)).toContain('fireAxeTake');
    expect(r.step(0.1, use('fireAxeTake')).cues).toEqual([
      { kind: 'log', log: 'axe', subject: 'cass' }, { kind: 'liftAction', event: { action: 'take', item: 'cass' } },
    ]);
    expect(r.step().hud).toEqual({ items: HUD_AXE.cass });
  });

  test('an axe fells the next tree: two logs to the stores', () => {
    const r = rig();
    r.story.lift.axes = ['bram'];
    const t = TREES[FELL_ORDER[0]];
    r.at = { x: t.x + t.r + 0.5, z: t.z };
    const logs = r.people.stores.logs;
    expect(r.step(0.1, use('treeFell')).cues).toContainEqual({ kind: 'toast', text: LIFT_TOAST.logs });
    expect([r.people.felled, r.people.stores.logs]).toEqual([1, logs + 2]);
  });
});

describe('the chain (§8.2, §8.3)', () => {
  test('Rook, cut, has nothing to say about it: his voice came to a player the night he was removed (blind play, round 7)', () => {
    const r = rig();
    r.at = { ...CHAIN_AT };
    r.story.lift.axes = ['bram'];
    dropFromRoster(r.people, 'rook', 1, 'rule');
    const heard = Array.from({ length: LIFT.strikes }, () => r.step(0.1, use('chainCut')).cues).flat();
    expect(heard).toContainEqual({ kind: 'log', log: 'chain1' });
    expect(heard.some((q) => q.kind === 'say')).toBe(false);
  });

  test('no axe: chained shut; Bram\'s axe cuts the first chain in five, Rook −8 and his line', () => {
    const r = rig();
    r.at = { ...CHAIN_AT };
    expect(r.step(0.1, use('chainCut')).cues).toEqual([{ kind: 'toast', text: LIFT_TOAST.chained }]);
    r.story.lift.axes = ['bram'];
    const rook = r.people.trust.rook;
    for (let i = 1; i < LIFT.strikes; i++) {
      expect(r.step(0.1, use('chainCut')).cues).toEqual([{ kind: 'liftAction', event: { action: 'chain', thick: false } }]);
    }
    expect(r.step().uses.find((u) => u.use === 'chainCut')?.prompt).toBe(`Cut the chain (${LIFT.strikes - 1}/${LIFT.strikes})`);
    const cut = r.step(0.1, use('chainCut')).cues;
    expect(cut).toContainEqual({ kind: 'liftAction', event: { action: 'release', thick: false } });
    expect(cut).toContainEqual({ kind: 'log', log: 'chain1' });
    expect(cut).toContainEqual({ kind: 'say', who: 'rook', text: S9['rook.chain'] });
    expect(r.people.trust.rook).toBe(rook - 8);
    expect(r.story.lift.chain).toBe('none');
    expect(r.step().uses.map((u) => u.use)).not.toContain('chainCut');
  });

  test('the thick chain: Bram\'s axe bounces off; the fire axe cuts it (chain2)', () => {
    const r = rig();
    r.at = { ...CHAIN_AT };
    r.story.lift.chain = 'thick';
    r.story.lift.axes = ['bram'];
    const blocked = r.step(0.1, use('chainCut')).cues;
    expect(blocked).toContainEqual({ kind: 'toast', text: LIFT_TOAST.thick });
    expect(blocked).toContainEqual({ kind: 'liftAction', event: { action: 'blocked', thick: true } });
    expect(r.lift.strikes).toBe(0);
    r.story.lift.axes = ['bram', 'cass'];
    let cues: StoryCue[] = [];
    for (let i = 0; i < LIFT.strikes; i++) cues = r.step(0.1, use('chainCut')).cues;
    expect(cues).toContainEqual({ kind: 'log', log: 'chain2' });
    expect(cues).toContainEqual({ kind: 'liftAction', event: { action: 'release', thick: true } });
    expect(r.story.lift).toMatchObject({ chain: 'none', thickCut: true });
  });
});

describe('the rides (§8.1)', () => {
  test('the scene owns the fade and motor sound, and hands back at the bottom', () => {
    const r = rig();
    r.story.lift.chain = 'none';
    r.at = { ...LIFT_SPOT };
    expect(r.step().uses.map((u) => u.use)).toContain('liftDown');
    const cues = r.step(0.1, use('liftDown')).cues;
    expect(cues).toEqual([
      { kind: 'place', spot: { ...BOTTOM, yaw: 0 } }, { kind: 'scene', id: 'liftDown' },
    ]);
    expect(r.lift.riding).toBe('down');
    r.at = { ...BOTTOM };
    r.step(0.1, { kind: 'sceneDone', id: 'liftDown', skipped: false });
    expect([r.lift.motion.at, r.lift.riding]).toEqual(['bottom', null]);
    // ↑ from the bottom, and its end at the top, out of the door.
    expect(r.step().uses.map((u) => u.use)).toEqual(['liftUp']);
    expect(r.step(0.1, use('liftUp')).cues).toContainEqual({ kind: 'place', spot: { ...LIFT_OUT } });
    r.at = { ...LIFT_OUT };
    r.step(0.1, { kind: 'sceneDone', id: 'liftUp', skipped: false });
    expect([r.lift.motion.at, r.lift.riding]).toEqual(['top', null]);
  });

  test('no button (P14): "There\'s no button."', () => {
    const dev = newDev();
    dev.notes.push({ day: 2, build: 1, lines: [patchLine('patch.button', {}, { rule: 'P14' })] });
    const r = rig(DAY, dev);
    r.story.lift.chain = 'none';
    r.at = { ...LIFT_SPOT };
    expect(r.step(0.1, use('liftDown')).cues).toEqual([{ kind: 'toast', text: LIFT_TOAST.nobutton }]);
    expect(r.lift.motion.at).toBe('top');
  });

  test('left at the bottom it comes back up after 60 s on its own', () => {
    const r = rig();
    r.lift.motion.at = 'bottom';
    r.at = { x: 0, z: 30 };
    r.run((LIFT.back + LIFT.way) * 10 + 5);
    expect(r.lift.motion.at).toBe('top');
  });

  test('while you are below in _cut/ the empty car waits at the bottom for you: a day rescue from a far bed rides up (beta 15a)', () => {
    const r = rig();
    r.lift.motion.at = 'bottom';
    r.at = { ...BOTTOM };
    r.run((LIFT.back + LIFT.way) * 30);
    expect(r.lift.motion.at).toBe('bottom');
    r.lift.followers = ['juno'];
    r.step(0.1, use('liftUp'));
    r.at = { ...LIFT_OUT };
    expect(r.step(0.1, { kind: 'sceneDone', id: 'liftUp', skipped: false }).cues).toContainEqual({ kind: 'arrive', id: 'juno' });
    // Gone up above by another way: it comes back up on its own.
    const s = rig();
    s.lift.motion.at = 'bottom';
    s.at = { ...BOTTOM };
    s.run(LIFT.back * 10 * 2);
    s.at = { x: 0, z: 30 };
    s.run(LIFT.way * 10 + 5);
    expect(s.lift.motion.at).toBe('top');
  });

  test('standing on the car\'s spot while it is chained shut (a closed box: no way in), no trip takes you', () => {
    const r = rig({ day: 2, phase: 'day', t: TRIP_AT.tove - 0.05 });
    r.at = { ...LIFT_SPOT };
    r.step();
    r.tp = { day: 2, phase: 'day', t: TRIP_AT.tove + 0.05 };
    expect(r.run(2)).not.toContainEqual({ kind: 'scene', id: 'liftDown' });
    expect(r.step().uses.map((u) => u.use)).not.toContain('liftDown');
  });

  test('standing in the car as a spawn trip sets off, you ride along', () => {
    const r = rig({ day: 2, phase: 'day', t: TRIP_AT.tove - 0.05 });
    r.story.lift.chain = 'none';
    r.at = { ...LIFT_SPOT };
    r.step();
    r.tp = { day: 2, phase: 'day', t: TRIP_AT.tove + 0.05 };
    const cues = r.run(2);
    expect(cues).toContainEqual({ kind: 'scene', id: 'liftDown' });
    expect(r.lift.motion.cargo).toEqual({ kind: 'tove' });
  });
});

describe('rescue (§7.5, §8.6, P17)', () => {
  test('a Husk following you at the car is taken down, and comes up restored to a free slot; chained, it cannot get in', () => {
    const shut = rig({ day: 3, phase: 'night', t: 60 });
    shut.husks = [{ id: 0, x: LIFT_SPOT.x, z: LIFT_SPOT.z + 1, mode: 'called' }];
    expect(shut.step().cues.map((q) => q.kind)).not.toEqual(expect.arrayContaining([expect.stringMatching(/sinkHusk|lead/)]));
    const r = rig({ day: 3, phase: 'night', t: 60 });
    r.story.lift.chain = 'none';
    // Beside you at the door it is out of the car's reach: it is led in, and not from across the Yard.
    r.husks = [{ id: 0, x: LIFT_SPOT.x + 1.6, z: LIFT_SPOT.z + 3, mode: 'called' }, { id: 1, x: LIFT_SPOT.x, z: LIFT_SPOT.z + LIFT.huskSees + 1, mode: 'called' }];
    expect(r.step().cues.filter((q) => q.kind === 'lead' || q.kind === 'sinkHusk')).toEqual([{ kind: 'lead', id: 0, at: LIFT_SPOT }]);
    r.husks = [{ id: 0, x: LIFT_SPOT.x, z: LIFT_SPOT.z + 1, mode: 'called' }];
    const out = r.step().cues;
    expect(out).toContainEqual({ kind: 'sinkHusk', id: 0 });
    r.husks = [];
    rosterOf(r.people).slots[3] = { who: null, since: 2 };
    const later = r.run((LIFT.way * 2 + LIFT.dwell) * 10 + 5);
    expect(later).toContainEqual({ kind: 'arrive', id: 'ivo' });
    expect(later).toContainEqual({ kind: 'log', log: 'rescue', subject: 'ivo', place: 'roster' });
    expect(r.people.story.flags[rescuedFlag('ivo')]).toBe(3);
  });

  test('with the roster full they wait (P17\'s reserve note); Remy (NPC_10) by the same rules (beta 15e)', () => {
    const r = rig();
    r.story.lift.chain = 'none';
    r.husks = [{ id: 9, x: LIFT_SPOT.x, z: LIFT_SPOT.z + 1, mode: 'called' }, { id: 1, x: LIFT_SPOT.x, z: LIFT_SPOT.z - 1, mode: 'called' }];
    r.step();
    r.husks = [];
    const later = r.run((LIFT.way * 2 + LIFT.dwell) * 20 + 10);
    expect(later).toContainEqual({ kind: 'log', log: 'rescue', subject: 'you', place: 'reserve' });
    expect(later).toContainEqual({ kind: 'log', log: 'rescue', subject: 'cass', place: 'reserve' });
    expect(later).toContainEqual({ kind: 'arrive', id: 'remy' }); // CastSystem.arrive: the wait, or the reserves
    expect(later).not.toContainEqual({ kind: 'arrive', id: 'you' });
    expect(r.people.story.flags[rescuedFlag('you')]).toBeDefined();
  });

  test('beta 15e: Remy restored with a slot free takes it: the arrive cue names him, the log says roster', () => {
    const r = rig();
    r.story.lift.chain = 'none';
    rosterOf(r.people).slots[3] = { who: null, since: 2 };
    r.husks = [{ id: 9, x: LIFT_SPOT.x, z: LIFT_SPOT.z + 1, mode: 'called' }];
    r.step();
    r.husks = [];
    const later = r.run((LIFT.way * 2 + LIFT.dwell) * 20 + 10);
    expect(later).toContainEqual({ kind: 'arrive', id: 'remy' });
    expect(later).toContainEqual({ kind: 'log', log: 'rescue', subject: 'you', place: 'roster' });
  });

  test('followers from _cut/ ride up with you and are restored at the top', () => {
    const r = rig();
    r.lift.motion.at = 'bottom';
    r.lift.followers = ['juno'];
    r.at = { ...BOTTOM };
    r.step(0.1, use('liftUp'));
    r.at = { ...LIFT_OUT };
    const cues = r.step(0.1, { kind: 'sceneDone', id: 'liftUp', skipped: false }).cues;
    expect(cues).toContainEqual({ kind: 'arrive', id: 'juno' });
    expect(r.lift.followers).toEqual([]);
  });
});

describe('the props', () => {
  test('the axe in its block, the case, and the chain on the door, above ground only', () => {
    const r = rig();
    expect(r.step().props.map((p) => `${p.id}:${p.state}`)).toEqual(['axe:block', 'fireCase:whole.axe', 'chain:thin']);
    r.at = { ...BOTTOM };
    expect(r.step().props).toEqual([]);
  });
});
