import { LOOP_UI } from '../../src/story/script/s18loop';
import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { SECTORS } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeBeats } from '../../src/story/beats/index';
import { mementosBeat } from '../../src/story/beats/mementos';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { learnedFlag, nameSpots } from '../../src/story/huskNames';
import { MEMENTOS, MEMENTOS_BACK, MEMENTO_KEEP, MEMENTO_STOP, mementoSpots } from '../../src/story/mementos';

// Beta 15d: TODO 4, the landmark mementos (story/mementos, beats/mementos).

const W = createWorld(5);
const SPOTS = mementoSpots(W);
const TAKE: StoryInput = { kind: 'use', use: 'mementoTake' };
const PUT: StoryInput = { kind: 'use', use: 'mementoPut' };

function rig(day = 4) {
  const beat = mementosBeat(), people = livePeople(newPeople()), dev: DevSave = newDev();
  const player = { x: 0, z: 0 };
  let t = 10;
  const tp = (): TimePoint => ({ day, phase: 'day', t });
  const ctx = (dt: number): StoryCtx => ({ world: W, people, dev, player, tp: tp(), dt }) as unknown as StoryCtx;
  /** You walk to (x, z) over `secs` game seconds (one step), then use `input` there. */
  const at = (p: { x: number; z: number }, input: StoryInput | null = null, secs = 1): StoryCue[] => {
    t += secs;
    player.x = p.x;
    player.z = p.z;
    const out: StoryCue[] = [];
    beat.step(ctx(secs), input ? [input] : [], out);
    for (const c of out) if (c.kind === 'log') appendEntry(dev, entryAt(dev, tp(), c.log, c.subject));
    return out;
  };
  /** Take memento `i` where it lies and put it back on its landmark. */
  const carry = (i: number): StoryCue[] => [...at(SPOTS[i].lies, TAKE), ...at(SPOTS[i].place, PUT)];
  return { beat, people, dev, player, at, carry, ctx };
}

describe('the landmark mementos', () => {
  test("six, one by a landmark of each zone; the three that are names' places stand where those names are", () => {
    expect(MEMENTOS.map((m) => [m.zone, m.landmark])).toEqual([[0, 'statue'], [1, 'fountain'], [2, 'arch'], [3, 'stones'], [4, 'tree'], [5, 'eye']]);
    for (const m of MEMENTOS) expect(SECTORS[m.zone].landmarks.map((l) => l.kind)).toContain(m.landmark);
    const names = nameSpots(W);
    MEMENTOS.forEach((m, i) => {
      if (m.source !== null) expect(SPOTS[i].place).toEqual({ x: names.find((s) => s.source === m.source)!.x, z: names.find((s) => s.source === m.source)!.z });
      expect(Math.hypot(SPOTS[i].lies.x - SPOTS[i].place.x, SPOTS[i].lies.z - SPOTS[i].place.z)).toBeLessThan(2);
    });
    expect(makeBeats().some((b) => b.id === 'mementos')).toBe(true);
  });

  test('one at a time: taken, its zone on the HUD and only its place offered; put back on its landmark, drawn there', () => {
    const r = rig(2);
    expect(r.beat.uses!(r.ctx(0)).filter((u) => u.use === 'mementoTake')).toHaveLength(6);
    r.at(SPOTS[2].lies, TAKE);
    expect(r.beat.hud!(r.ctx(0))).toEqual({ items: `Memento (${SECTORS[2].name})` });
    expect(r.beat.uses!(r.ctx(0))).toEqual([]); // the find first: the next press is not to undo it
    r.at(SPOTS[2].lies, null, MEMENTO_KEEP);
    expect(r.beat.uses!(r.ctx(0))).toEqual([expect.objectContaining({ use: 'mementoPut', x: SPOTS[2].place.x, z: SPOTS[2].place.z, prompt: 'Put the memento back' })]);
    expect(r.beat.props!(r.ctx(0)).map((p) => p.key)).not.toContain('memento.2');
    r.at(SPOTS[4].place, PUT); // not its landmark
    expect(r.beat.hud!(r.ctx(0))).toEqual({ items: `Memento (${SECTORS[2].name})` });
    expect(r.at(SPOTS[2].place, PUT)).toEqual([{ kind: 'toast', text: LOOP_UI.back }]);
    expect(r.beat.hud!(r.ctx(0))).toEqual({});
    expect(r.beat.props!(r.ctx(0)).find((p) => p.key === 'memento.2')).toMatchObject({ id: 'keepsake', x: SPOTS[2].place.x, z: SPOTS[2].place.z });
    expect(r.beat.uses!(r.ctx(0)).filter((u) => u.use === 'mementoTake')).toHaveLength(5);
  });

  test("taking one of the three that are names' places teaches the name, until learned", () => {
    const r = rig(2);
    expect(r.at(SPOTS[0].lies, TAKE)).toEqual([{ kind: 'learn', source: 'cass.statue' }]);
    r.at(SPOTS[0].place, PUT);
    expect(r.at(SPOTS[4].lies, TAKE)).toEqual([]);
    r.at(SPOTS[4].place, PUT);
    setFlag(r.people, learnedFlag('oren'), 2);
    expect(r.at(SPOTS[1].lies, TAKE)).toEqual([]);
  });

  test('on day 4, whose test it is, it goes back at once and the card counts it', () => {
    const r = rig(4);
    r.at(SPOTS[2].lies, TAKE);
    expect(r.beat.uses!(r.ctx(0)).map((u) => u.use)).toEqual(['mementoPut']);
    expect(r.at(SPOTS[2].place, PUT)).toEqual([]);
  });

  test('five back on day 4: the line done, and todo_fast with no stop on the way; with a stop, done alone', () => {
    const r = rig(4);
    const cues = [0, 1, 2, 3, 4].flatMap((i) => r.carry(i));
    expect(cues.filter((c) => c.kind === 'log')).toEqual([{ kind: 'log', log: 'todo', subject: 'todo.4.a' }, { kind: 'log', log: 'todo_fast', subject: 'todo.4.a' }]);
    const slow = rig(4);
    slow.carry(0);
    slow.at(SPOTS[0].place, null, MEMENTO_STOP + 1); // stood there
    const late = [1, 2, 3, 4].flatMap((i) => slow.carry(i));
    expect(late.filter((c) => c.kind === 'log')).toEqual([{ kind: 'log', log: 'todo', subject: 'todo.4.a' }]);
    expect(MEMENTOS_BACK).toBe(5);
  });

  test('not on another day; each morning they are knocked off again', () => {
    const r = rig(3);
    expect([0, 1, 2, 3, 4].flatMap((i) => r.carry(i)).filter((c) => c.kind === 'log')).toEqual([]);
    const day3 = rig(3);
    day3.carry(0);
    const next = day3.beat;
    const c4 = { ...day3.ctx(0), tp: { day: 4, phase: 'day', t: 5 } } as StoryCtx;
    expect(next.uses!(c4).filter((u) => u.use === 'mementoTake')).toHaveLength(6);
  });
});
