import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, livePeople, newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { DOOR_FLAG, DOOR_SPOT, doorBeat, doorChoice, doorDue, doorPick, doorTalk } from '../../src/story/beats/door';
import { Heard } from '../../src/story/heard';
import { S2 } from '../../src/story/script/s2';
import { S9 } from '../../src/story/script/s9';

// Rook by your door on day 1 (design 2026-12-26, Design 3).

const NOON: TimePoint = { day: 1, cycle: 0, phase: 'day', t: 300, u: 0 } as unknown as TimePoint;

function rig() {
  const beat = doorBeat(), people = livePeople(newPeople()), heard = new Heard();
  const st = { x: 20, z: 11.2, tp: NOON, mayTalk: true, talking: null as string | null, rook: { ...DOOR_SPOT } };
  const ctx = (): StoryCtx => ({
    tp: st.tp, dt: 0.1, people, heard, player: { x: st.x, z: st.z }, talking: st.talking, mayTalk: st.mayTalk,
    poses: [{ id: 'rook', onStage: true, ...st.rook } as unknown as NpcPose],
  }) as unknown as StoryCtx;
  const step = (): StoryCue[] => {
    const out: StoryCue[] = [];
    beat.step(ctx(), [], out);
    return out;
  };
  const near = (): void => void Object.assign(st, { x: DOOR_SPOT.x, z: DOOR_SPOT.z + 2 });
  return { beat, people, heard, st, ctx, step, near };
}

describe('the talk at the door (story/beats/door)', () => {
  test('Rook waits out from your door, and speaks first once you are near and the dev is done', () => {
    const r = rig();
    expect(r.beat.stage!(r.ctx())).toEqual([{ id: 'rook', role: { kind: 'hold', spot: DOOR_SPOT, motion: 'idle' } }]);
    expect(r.step()).toEqual([]); // in your room
    r.near();
    r.st.mayTalk = false;
    expect(r.step()).toEqual([]);
    r.st.mayTalk = true;
    r.st.rook = { x: 21, z: -29, yaw: 0 };
    expect(r.step()).toEqual([]); // not there yet
    r.st.rook = { ...DOOR_SPOT };
    expect(r.step()).toEqual([{ kind: 'talk', npc: 'rook' }]);
    expect(r.step()).toEqual([]); // once: closed with no answer, he does not press it
  });

  test('two lines and two answers; the dev answers the choice once he may speak', () => {
    const v = doorTalk();
    expect(v.lines).toEqual([S9['rook.door1'], S9['rook.door2']]);
    expect(v.replies.map((x) => x.text)).toEqual(['Show me the people.', "Where's the button?"]);
    expect([0, 1, 2].map((i) => doorPick(v, i))).toEqual(['people', 'button', null]);
    expect(doorPick({ ...v, node: 'rules' }, 0)).toBeNull();
    for (const [choice, id] of [['people', 'open.people'], ['button', 'open.button']] as const) {
      const r = rig();
      r.step();
      setFlag(r.people, DOOR_FLAG[choice], 1);
      expect(doorChoice(r.people, 1)).toBe(choice);
      r.st.mayTalk = false;
      expect(r.step()).toEqual([]);
      r.st.mayTalk = true;
      expect(r.step()).toEqual([{ kind: 'say', who: 'dev', id, text: S2[id] }]);
      expect(r.step()).toEqual([]);
    }
  });

  test('a save with the choice made is not answered again', () => {
    const r = rig();
    setFlag(r.people, DOOR_FLAG.button, 1);
    setFlag(r.people, 'met.rook', 1);
    r.near();
    expect([r.step(), r.step()]).toEqual([[], []]);
    expect(r.beat.stage!(r.ctx())).toEqual([]);
  });

  test('due on day 1 by day, until he is met or the lines were heard in this game', () => {
    const people = livePeople(newPeople()), heard = new Heard();
    expect(doorDue(NOON, people, heard)).toBe(true);
    expect(doorDue({ ...NOON, phase: 'dusk' }, people, heard)).toBe(false);
    expect(doorDue({ ...NOON, day: 2 }, people, heard)).toBe(false);
    setFlag(people, 'met.rook', 1);
    expect(hasFlag(people, 'met.rook') && doorDue(NOON, people, heard)).toBe(false);
    heard.add(...doorTalk().lines);
    expect(doorDue(NOON, livePeople(newPeople()), heard)).toBe(false);
  });
});
