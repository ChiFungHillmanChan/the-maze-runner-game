import { beforeEach, describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { newRun } from '../../src/core/rules';
import type { NpcId } from '../../src/people/cast';
import { MEETING_PLACES, placeSpot } from '../../src/people/places';
import { WHISPERERS, type NpcPose } from '../../src/people/routine';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import type { Beat, StoryCtx, StoryCue } from '../../src/story/beat';
import { makeWhisperBeats, overheard } from '../../src/story/beats/whisper';
import { FRAGMENTS } from '../../src/story/fragments';
import { F, heard, mission } from '../../src/story/ids';
import { missionStatus } from '../../src/story/missions';
import { newStory } from '../../src/story/state';

const { range, seconds, fragments } = CONFIG.OVERHEAR;
/** The day these tests play on: Act 3's, once the whisperers' mission is open. */
const DAY = 20;
const MEET = placeSpot(MEETING_PLACES[0], 0);

const pose = (id: NpcId, i: number, over: Partial<NpcPose> = {}): NpcPose => {
  const s = placeSpot(MEETING_PLACES[0], i);
  return { id, x: s.x, z: s.z, yaw: s.yaw, gait: 'still', speed: 0, activity: 'meet', place: MEETING_PLACES[0], onStage: false, ...over };
};

interface Rig {
  ctx: StoryCtx;
  seen: Set<NpcId>;
  beats: Beat[];
  /** Steps `n` frames of `dt` seconds, with the given inputs, and returns every cue made. */
  run(n: number, dt?: number): StoryCue[];
}

/** A context for the whisperers: a day in the whisper window, Kit's tip given, the player crouched beside the meeting. */
function rig(): Rig {
  const people = newPeople();
  setFlag(people, mission('rescue'), 1);
  setFlag(people, F.tip, DAY);
  const seen = new Set<NpcId>();
  const ctx = {
    seed: 1, tp: { day: DAY, phase: 'night', t: 10 }, dt: 1, people,
    run: newRun(), story: newStory(), poses: WHISPERERS.map((id, i) => pose(id, i)),
    player: { x: MEET.x + 2, z: MEET.z, yaw: 0, cell: 0, crouched: true, sprinting: false, hidden: false, inBase: true },
    seenBy: (id: NpcId) => seen.has(id),
  } as unknown as StoryCtx;
  const beats = makeWhisperBeats();
  return {
    ctx, seen, beats,
    run(n, dt = 1) {
      const cues: StoryCue[] = [];
      ctx.dt = dt;
      for (let i = 0; i < n; i++) for (const b of beats) b.step(ctx, [], cues);
      return cues;
    },
  };
}

const flags = (r: Rig) => r.ctx.people.story.flags;
const heardCount = (r: Rig) => Array.from({ length: fragments }, (_, i) => heard(i + 1)).filter((f) => hasFlag(r.ctx.people, f)).length;
const toasts = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'toast').map((c) => (c as { text: string }).text);
const pages = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'page').map((c) => (c as { page: number }).page);
const meter = (r: Rig) => r.beats.map((b) => b.hud?.(r.ctx)).find((h) => h?.meter)?.meter ?? null;

let r: Rig;
beforeEach(() => { r = rig(); });

describe('overhearing', () => {
  test('ten crouched, unseen seconds near the meeting give one fragment', () => {
    const cues = r.run(seconds - 1);
    expect(heardCount(r)).toBe(0);
    cues.push(...r.run(1));
    expect(flags(r)[heard(1)]).toBe(DAY);
    expect(heardCount(r)).toBe(1);
    expect(toasts(cues)).toEqual(["You caught a few words. It's in your journal."]);
  });

  test.each([
    ['standing', (x: Rig) => { x.ctx.player.crouched = false; }],
    ['seen by one of them', (x: Rig) => { x.seen.add(WHISPERERS[1]); }],
    ['too far', (x: Rig) => { x.ctx.player.x = MEET.x + range + 1; }],
    ['hidden', (x: Rig) => { x.ctx.player.hidden = true; }],
    ['before Kit\'s tip', (x: Rig) => { delete x.ctx.people.story.flags[F.tip]; }],
    ['with no meeting on', (x: Rig) => { x.ctx.poses = x.ctx.poses.map((p) => ({ ...p, activity: 'work' as const })); }],
    ['while they are still walking up', (x: Rig) => { x.ctx.poses = x.ctx.poses.map((p) => ({ ...p, gait: 'walk' as const })); }],
  ])('%s gives none', (_why, spoil) => {
    spoil(r);
    const cues = r.run(seconds * 3);
    expect(heardCount(r)).toBe(0);
    expect(toasts(cues)).toEqual([]);
    expect(meter(r)?.value ?? 0).toBe(0);
  });

  test('one fragment a day', () => {
    r.run(seconds * 4);
    expect(heardCount(r)).toBe(1);
    r.ctx.tp = { ...r.ctx.tp, day: DAY + 1 };
    r.run(seconds);
    expect(heardCount(r)).toBe(2);
    expect(flags(r)[heard(2)]).toBe(DAY + 1);
  });

  test('the meter reads Listening, fills to a fragment and is kept through the meeting', () => {
    expect(meter(r)).toEqual({ label: 'Listening', value: 0 });
    r.run(seconds / 2);
    expect(meter(r)).toEqual({ label: 'Listening', value: 0.5 });
    // Standing up pauses it; it does not lose what was heard.
    r.ctx.player.crouched = false;
    r.run(seconds);
    expect(meter(r)?.value).toBe(0.5);
    r.ctx.player.crouched = true;
    r.run(seconds / 2);
    expect(heardCount(r)).toBe(1);
  });

  test('a meeting that ends starts the count again, and a fragment heard today leaves no meter', () => {
    r.run(seconds / 2);
    const meeting = r.ctx.poses;
    r.ctx.poses = meeting.map((p) => ({ ...p, activity: 'work' as const }));
    r.run(1);
    r.ctx.poses = meeting;
    expect(meter(r)?.value).toBe(0);
    r.run(seconds);
    expect(heardCount(r)).toBe(1);
    expect(meter(r)).toBeNull();
  });

  test('the meter is not shown to a player nowhere near the meeting', () => {
    r.ctx.player.x = MEET.x + range + 5;
    expect(meter(r)).toBeNull();
  });

  test('hearing fragments alone no longer completes whisper (stage 6)', () => {
    for (let n = 0; n < fragments; n++) {
      r.ctx.tp = { ...r.ctx.tp, day: DAY + n };
      r.run(seconds);
    }
    expect(heardCount(r)).toBe(fragments);
    expect(hasFlag(r.ctx.people, mission('whisper'))).toBe(false);
  });

  test('all six can be heard, and there is no seventh', () => {
    for (let n = 0; n < fragments + 2; n++) {
      r.ctx.tp = { ...r.ctx.tp, day: DAY + n };
      r.run(seconds);
    }
    expect(heardCount(r)).toBe(fragments);
    expect(hasFlag(r.ctx.people, heard(fragments + 1))).toBe(false);
  });

  test('the hud keeps the whisperers unnamed', () => {
    r.run(seconds / 2);
    for (const b of r.beats) {
      const text = JSON.stringify(b.hud?.(r.ctx) ?? {});
      for (const name of ['Dace', 'Lio', 'Wren']) expect(text).not.toContain(name);
    }
  });

  test('overheard lists the fragments a journal holds, in order', () => {
    expect(overheard({})).toEqual([]);
    const all = Object.fromEntries(FRAGMENTS.map((_, i) => [heard(i + 1), 1]));
    expect(overheard(all)).toEqual([...FRAGMENTS]);
    if (FRAGMENTS.length > 1) expect(overheard({ [heard(2)]: 1 })).toEqual([FRAGMENTS[1]]);
    expect(overheard({ [F.tip]: 1, [heard(fragments + 1)]: 1 })).toEqual([]);
  });
});

describe('the pages they hold', () => {
  test.each([
    ['page.dace', 1], ['confront.dace', 1], ['page.wren', 2], ['confront.wren', 2],
  ])('a %s flag gives page %i once', (flag, page) => {
    setFlag(r.ctx.people, flag, DAY);
    const cues = r.run(1);
    expect(pages(cues)).toEqual([page]);
    expect(toasts(cues)).toHaveLength(1);
    expect(pages(r.run(3))).toEqual([]);
  });

  test('both flags for one holder still give one page, and the two holders give their own', () => {
    for (const f of [F.pageDace, F.confrontDace, F.pageWren]) setFlag(r.ctx.people, f, DAY);
    expect(pages(r.run(2)).sort()).toEqual([1, 2]);
  });

  test('a page the run already holds is not given again', () => {
    r.ctx.run.pages[0] = true;
    setFlag(r.ctx.people, F.pageDace, DAY);
    expect(pages(r.run(1))).toEqual([]);
  });

  test('the toast names nobody', () => {
    setFlag(r.ctx.people, F.confrontDace, DAY);
    setFlag(r.ctx.people, F.confrontWren, DAY);
    for (const t of toasts(r.run(1))) for (const name of ['Dace', 'Lio', 'Wren']) expect(t).not.toContain(name);
  });
});

describe('the whisperers end on both pages, as trust or confront', () => {
  const outcome = (o: 'trust' | 'confront') => `${mission('whisper')}.${o}`;

  test('one page is not enough: page.dace alone leaves whisper open', () => {
    setFlag(r.ctx.people, F.pageDace, DAY);
    r.run(2);
    expect(hasFlag(r.ctx.people, mission('whisper'))).toBe(false);
  });

  test('both pages given for trust complete it that day, as trust', () => {
    setFlag(r.ctx.people, F.pageDace, DAY);
    r.run(1);
    r.ctx.tp = { ...r.ctx.tp, day: DAY + 2 };
    setFlag(r.ctx.people, F.pageWren, DAY + 2);
    r.run(1);
    expect(flags(r)[mission('whisper')]).toBe(DAY + 2);
    expect(hasFlag(r.ctx.people, outcome('trust'))).toBe(true);
    expect(hasFlag(r.ctx.people, outcome('confront'))).toBe(false);
  });

  test('a page confronted out of either holder makes it confront', () => {
    for (const f of [F.confrontDace, F.pageDace, F.pageWren]) setFlag(r.ctx.people, f, DAY);
    r.run(1);
    expect(flags(r)[mission('whisper')]).toBe(DAY);
    expect(hasFlag(r.ctx.people, outcome('confront'))).toBe(true);
    expect(hasFlag(r.ctx.people, outcome('trust'))).toBe(false);
  });
});

describe('the code', () => {
  test('code completes once all six pages are held, and not before', () => {
    setFlag(r.ctx.people, mission('whisper'), DAY);
    r.ctx.run.pages.fill(true, 0, CONFIG.PAGES - 1);
    r.run(1);
    expect(hasFlag(r.ctx.people, mission('code'))).toBe(false);
    r.ctx.run.pages[CONFIG.PAGES - 1] = true;
    r.run(1);
    expect(flags(r)[mission('code')]).toBe(DAY);
    expect(missionStatus('code', flags(r), DAY)).toBe('done');
  });
});
