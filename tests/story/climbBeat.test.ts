import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { killNpc } from '../../src/people/lives';
import { livePeople, newPeople, setFlag, snapshotPeople, type PeopleState } from '../../src/people/state';
import type { PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../../src/story/beat';
import {
  CLIMB, CLIMB_DOWN, GRIP, KIT_CHALK, KIT_DUSK, KIT_FALL, KIT_LEDGE, KIT_SLIP, KIT_START, REACH_FOR, WINDED, climbBeat,
} from '../../src/story/beats/climb';
import { FOOT, ROUTE, TOP, kitWatch, lookAt, perchOf, routeMarks } from '../../src/story/climbRoute';
import { GARDEN_SPOT } from '../../src/story/deep';
import { climbSite } from '../../src/story/deepSites';
import { F, mission } from '../../src/story/ids';

// Kit's route (ending 14, spec 10.3: "The climb itself is a short playable route that Kit shows you, at one fixed place
// on a wall."): one toast once Kit remembers, then by day the climb at her spot by the north gate, mark by mark, with
// Kit calling it from the foot. The rim is the ending.

const site = climbSite();
const climb: StoryInput = { kind: 'use', use: 'climbWall' };
const ENDING: StoryCue = { kind: 'ending', n: 14, site: { site: climbSite(), garden: GARDEN_SPOT } };
const says = (text: string, who: 'kit' | null = 'kit'): StoryCue => ({ kind: 'say', who, text });

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  rules: Partial<StoryRules>;
  hud: Partial<StoryHud>;
  stage: readonly StageCall[];
  props: readonly PropView[];
}

/**
 * The beat over a run's people, stepped as the game steps it: the player is held on the perch the beat's rules gave at
 * its last step (Game does that), and a `place` cue puts them where it says.
 */
function rig(flags: Record<string, number> = { [mission('memkit')]: 5 }, people: PeopleState = livePeople(newPeople())) {
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const beat = climbBeat();
  const r = {
    people, beat,
    player: { x: site.x, z: site.z, yaw: 0, pitch: 0 },
    talking: null as StoryCtx['talking'],
    last: null as Out | null,
    step(phase: TimePoint['phase'] = 'day', inputs: StoryInput[] = [], dt = 0.1): Out {
      const perch = r.last?.rules.perch;
      if (perch) Object.assign(r.player, { x: perch.x, z: perch.z });
      const c = {
        tp: { day: 6, phase, t: 30 }, dt, people, talking: r.talking,
        player: { ...r.player, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      for (const cue of cues) if (cue.kind === 'place') Object.assign(r.player, { x: cue.spot.x, z: cue.spot.z, yaw: cue.spot.yaw });
      r.last = { cues, uses: beat.uses!(c), rules: { ...beat.rules!(c) }, hud: beat.hud!(c), stage: beat.stage!(c), props: beat.props!(c) };
      return r.last;
    },
    /** The height the rules hold the eye above the ground now, or null off the wall. */
    lift: (): number | null => r.last?.rules.perch?.y ?? null,
    /** The climb's start at the foot, and its first reach run out: hanging at the first mark. */
    start(): Out {
      r.step();
      const out = r.step('day', [climb]);
      r.settle();
      return out;
    },
    /** Steps of a tenth of a second until the perch is still (the move is over), or the climb is; the cues on the way. */
    settle(): StoryCue[] {
      const cues: StoryCue[] = [];
      for (let i = 0; i < 40; i++) {
        const was = r.last?.rules.perch, x = was?.x, y = was?.y; // the perch is the climb's own, written in place
        const out = r.step();
        cues.push(...out.cues);
        const p = out.rules.perch;
        if (!p || (p.x === x && p.y === y)) break;
      }
      return cues;
    },
    /** The look turned from mark `from`'s perch onto place `to`, and what is then offered. */
    look(from: number, to: number): readonly StoryUse[] {
      Object.assign(r.player, lookAt(from, to));
      return r.step('day', [], 0).uses;
    },
    /** Looks from `from` at `to`, presses what is offered, and lets the move run out; the cues on the way. */
    go(from: number, to: number): StoryCue[] {
      const [use] = r.look(from, to);
      expect(use, `a use from ${from} toward ${to}`).toBeDefined();
      const cues = [...r.step('day', [{ kind: 'use', use: use.use }], 0).cues];
      cues.push(...r.settle());
      return cues;
    },
    /** On a ledge until the grip is full. */
    rest(): void {
      for (let i = 0; i < 100 && (r.last?.hud.meter?.value ?? 1) < 1; i++) r.step();
      expect(r.last?.hud.meter?.value).toBe(1);
    },
    /** A clean climb from mark `from` to mark `to`, resting on each ledge gained; the cues on the way. */
    up(from: number, to: number): StoryCue[] {
      const cues: StoryCue[] = [];
      for (let at = from; at < to; at++) {
        cues.push(...r.go(at, at + 1));
        if (ROUTE.ledges.includes(at + 1)) r.rest();
      }
      return cues;
    },
  };
  return r;
}

/** Off the wall: no rule holds you, no meter shows, and nobody is stood at the foot. */
function onTheGround(out: Out | null): void {
  expect([out?.rules, out?.hud, out?.stage]).toEqual([{}, {}, []]);
}

test('once Kit remembers, one toast names her route, and kit.chalk is set', () => {
  const r = rig();
  expect(r.step().cues).toEqual([{ kind: 'toast', text: KIT_CHALK }]);
  expect(r.people.story.flags[F.kitChalk]).toBe(6);
  expect(r.step().cues).toEqual([]);
  expect(r.step('night').cues).toEqual([]);
});

test("her chalk is on the wall from the step she remembers, by day and by night, on the wall or off it: the route's prop at the foot of its line, on the wall's face", () => {
  const r = rig();
  const chalk: PropView = { id: 'route', state: 'chalked', x: site.x, z: routeMarks()[0].z, yaw: 0 };
  expect(r.step().props).toEqual([chalk]);
  expect(r.step('night').props).toEqual([chalk]);
  r.step();
  expect(r.step('day', [climb]).props).toEqual([chalk]);
  expect(rig({}).step().props).toEqual([]); // before Kit remembers there is no route to see
});

test('by day the climb is offered at her spot; at dusk, at night (the exit night with them), in a talk, or before Kit remembers, it is not', () => {
  const r = rig();
  expect(r.step().uses).toEqual([{ use: 'climbWall', x: site.x, z: site.z, reach: 1.6, priority: 2, prompt: CLIMB.prompt, verb: CLIMB.verb }]);
  expect(r.step('dusk').uses).toEqual([]);
  expect(r.step('night').uses).toEqual([]);
  expect(r.step('dusk', [climb]).cues).toEqual([]); // and a press there starts nothing
  onTheGround(r.step('night', [climb]));
  r.talking = 'kit';
  expect(r.step().uses).toEqual([]);
  const none = rig({});
  expect(none.step('day', [climb])).toMatchObject({ cues: [], uses: [] });
  onTheGround(none.last);
  expect(none.people.story.flags[F.kitChalk]).toBeUndefined();
});

describe('the climb itself is a short playable route that Kit shows you (spec 10.3)', () => {
  test("the Use at her spot is no ending: it is the first reach. Kit calls the route from the foot, you are held on the wall with only the look your own, and the eye lifts to the first mark", () => {
    const r = rig();
    r.step();
    r.player.x = site.x + 0.9; // within reach of her spot, not on it
    const out = r.step('day', [climb, climb]);
    expect(out.cues).toEqual([says(KIT_START)]);
    expect(out.rules).toEqual({ pace: 0, sprint: false, sleep: false, perch: { x: site.x + 0.9, z: site.z, y: 0 } }); // from where you stood: no jump
    expect(out.uses).toEqual([]); // nothing to press while the reach runs
    expect(out.stage).toEqual([{ id: 'kit', role: { kind: 'hold', spot: kitWatch(), motion: 'idle' } }]);
    expect(out.hud).toEqual({ meter: { label: GRIP, value: 1 } });
    const lifts: number[] = [];
    for (let i = 0; i < 9; i++) lifts.push(r.step().rules.perch!.y);
    expect(lifts.every((y, i) => i === 0 || y > lifts[i - 1])).toBe(true);
    expect(r.last!.rules.perch).toEqual(perchOf(0));
    expect(r.last!.hud.meter!.value).toBeCloseTo(1 - ROUTE.reach / ROUTE.grip);
    // From across the yard the press is nothing.
    const far = rig();
    far.step();
    far.player.x = site.x + 5;
    expect(far.step('day', [climb]).cues).toEqual([]);
    onTheGround(far.last);
  });

  test('what the look is on is what Use does: the next mark up is "Reach for the mark", the one below "Climb down", and nothing else is offered; the use sits on your own perch, over every other', () => {
    const r = rig();
    r.start();
    r.up(0, 2);
    const p = perchOf(2);
    expect(r.look(2, 3)).toEqual([{ use: 'wallReach', x: p.x, z: p.z, reach: 0.5, priority: 9, prompt: REACH_FOR.prompt, verb: REACH_FOR.verb }]);
    expect(r.look(2, 1)).toEqual([{ use: 'wallDown', x: p.x, z: p.z, reach: 0.5, priority: 9, prompt: CLIMB_DOWN.prompt, verb: CLIMB_DOWN.verb }]);
    // A mark that is not the next reads as any reach does: telling them apart is the climb.
    expect(r.look(2, 4)).toEqual([{ use: 'wallStray', x: p.x, z: p.z, reach: 0.5, priority: 9, prompt: REACH_FOR.prompt, verb: REACH_FOR.verb }]);
    Object.assign(r.player, { yaw: 0, pitch: 0 });
    expect(r.step('day', [], 0).uses).toEqual([]); // the wall before your face
    Object.assign(r.player, { yaw: Math.PI, pitch: -0.3 });
    expect(r.step('day', [], 0).uses).toEqual([]); // the yard behind you
    expect([REACH_FOR, CLIMB_DOWN, CLIMB]).toEqual([
      { prompt: 'Reach for the mark', verb: 'Reach' }, { prompt: 'Climb down', verb: 'Down' }, { prompt: "Climb Kit's route", verb: 'Climb' },
    ]);
  });

  test('a clean climb: twelve reaches and two rests, Kit naming each ledge, and the rim is ending 14, cued once, as the one Use was: its movie and its book entry are as they were', () => {
    const r = rig();
    expect(r.start().cues).toEqual([says(KIT_START)]);
    expect(r.up(0, 3)).toEqual([says(KIT_LEDGE)]);
    expect(r.lift()).toBe(perchOf(3).y);
    expect(r.up(3, 7)).toEqual([says(KIT_LEDGE)]);
    expect(r.up(7, 10)).toEqual([]);
    expect(r.go(10, TOP)).toEqual([ENDING]);
    // Over the rim: held there for the ending, with nothing more to press, no grip to lose and nothing cued again.
    const after = r.step('day', [{ kind: 'use', use: 'wallReach' }, climb], 30);
    expect([after.cues, after.uses, after.hud]).toEqual([[], [], {}]);
    expect(after.rules.perch).toEqual(perchOf(TOP));
    expect(r.step('dusk').cues).toEqual([]); // the ending's, not the dusk's
  });

  test('the grip: it drains while you hang and a ledge fills it; let it run out and you fall. The fall is a cut to black, the ground at the foot, the whole climb lost and the route shut while you get your breath', () => {
    const r = rig();
    r.start();
    r.up(0, 5);
    const full = r.last!.hud.meter!.value;
    r.step('day', [], 3);
    expect(r.last!.hud.meter!.value).toBeCloseTo(full - 3 / ROUTE.grip);
    let out = r.step();
    for (let i = 0; i < 260 && out.rules.perch; i++) out = r.step();
    expect(out.cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: climbSite() }, says(KIT_FALL)]);
    onTheGround(out);
    expect(out.uses).toEqual([]);
    expect([r.player.x, r.player.z]).toEqual([site.x, site.z]);
    // Winded: nothing at the foot until the breath is back, and then the route from its first mark.
    expect(r.step('day', [climb], WINDED - 1)).toMatchObject({ cues: [], uses: [] });
    onTheGround(r.last);
    expect(r.step('day', [], 1).uses).toMatchObject([{ use: 'climbWall' }]);
    expect(r.step('day', [climb]).cues).toEqual([says(KIT_START)]);
    r.settle();
    expect([r.lift(), r.last!.hud.meter!.value > 0.9]).toEqual([perchOf(0).y, true]);
    expect(WINDED).toBe(20);
  });

  test('a reach for a mark that is not the next is a slip: a slide to the last ledge, or to the ground under the first, with Kit saying so; on the ground you may start again at once', () => {
    const r = rig();
    r.start();
    r.up(0, 5);
    expect(r.go(5, 7)).toEqual([says(KIT_SLIP)]);
    expect(r.lift()).toBe(perchOf(3).y);
    expect(r.go(3, 5)).toEqual([says(KIT_SLIP)]); // on the ledge there is nowhere to slip to
    expect(r.lift()).toBe(perchOf(3).y);
    const low = rig();
    low.start();
    low.up(0, 2);
    expect(low.go(2, 0)).toEqual([says(KIT_SLIP)]); // two down is no way down either
    onTheGround(low.last);
    expect(low.last!.uses).toMatchObject([{ use: 'climbWall' }]);
    expect([low.player.x, low.player.z]).toEqual([site.x, site.z]);
  });

  test('the way down: a mark at a time by a look at the one below, and from the first mark the ground; nothing is said, and nothing is lost', () => {
    const r = rig();
    r.start();
    r.up(0, 4);
    for (let at = 4; at > 0; at--) {
      expect(r.go(at, at - 1), `down from ${at}`).toEqual([]);
      expect(r.lift()).toBe(perchOf(at - 1).y);
    }
    expect(r.go(0, FOOT)).toEqual([]);
    onTheGround(r.last);
    expect(r.last!.uses).toMatchObject([{ use: 'climbWall' }]);
    expect([r.player.x, r.player.z]).toEqual([site.x, site.z]);
  });

  test('dusk on the wall: Kit calls you down, and you are put at the foot under a cut; night outside is none of the wall\'s business', () => {
    const r = rig();
    r.start();
    r.up(0, 6);
    const out = r.step('dusk');
    expect(out.cues).toEqual([{ kind: 'cut' }, { kind: 'place', spot: climbSite() }, says(KIT_DUSK)]);
    onTheGround(out);
    expect(r.step('night', [climb])).toMatchObject({ cues: [], uses: [] });
    onTheGround(r.last);
    expect(r.step('day').uses).toMatchObject([{ use: 'climbWall' }]); // the next day: no breath owed for a dusk
  });

  test('nothing of the wall is saved, and nobody dies on it: a reload mid-climb is the ground, with the route to climb again from its first mark', () => {
    const r = rig();
    r.step();
    const before = JSON.stringify(snapshotPeople(r.people));
    r.step('day', [climb]);
    r.settle();
    r.up(0, 6);
    r.step('day', [], 5);
    expect(r.lift()).toBe(perchOf(6).y);
    expect(JSON.stringify(snapshotPeople(r.people))).toBe(before); // no flag, no mission, no death: the climb is the beat's own
    // The reload: the save's people in a run of its own, with its own beats.
    const again = rig({}, livePeople(JSON.parse(before)));
    expect(again.step().cues).toEqual([]);
    onTheGround(again.last);
    expect(again.last!.uses).toMatchObject([{ use: 'climbWall' }]);
  });

  test('moved off the wall by anything else (a scene handing you back, the story placing you), the climb is over without a word', () => {
    const r = rig();
    r.start();
    r.up(0, 4);
    r.last = null; // nobody holds the player on the perch this step
    Object.assign(r.player, { x: site.x + 30, z: site.z + 40 });
    expect(r.step().cues).toEqual([]);
    onTheGround(r.last);
    expect(r.step('day', [{ kind: 'use', use: 'wallReach' }]).cues).toEqual([]); // and a late press is nothing
    onTheGround(r.last);
  });

  test("Kit's lines are hers while she lives; with Kit gone her chalk still stands, the lines are nobody's and nobody is stood at the foot", () => {
    const r = rig();
    r.step();
    killNpc(r.people, 'kit', 6);
    const out = r.step('day', [climb]);
    expect(out.cues).toEqual([says(KIT_START, null)]);
    expect(out.stage).toEqual([]);
    expect(out.rules.perch).toBeDefined();
  });

  test('the words: plain, and each says what to do next', () => {
    expect([KIT_START, KIT_LEDGE, KIT_SLIP, KIT_FALL, KIT_DUSK, GRIP]).toEqual([
      'Look at the next mark up, then reach for it. Rest where the stone juts out.',
      'Good. Shake your arms out before you go on.',
      'Not that one. The next mark up.',
      'You hung on too long. Get your breath, then try again.',
      "Light's going. Down you come.",
      'Grip',
    ]);
  });
});
