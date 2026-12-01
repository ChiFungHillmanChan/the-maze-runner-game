import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { killNpc } from '../../src/people/lives';
import { livePeople, newPeople, setFlag, snapshotPeople, type PeopleState } from '../../src/people/state';
import type { PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../../src/story/beat';
import {
  CLIMB, CLIMB_DOWN, GRIP, KIT_CHALK, KIT_DUSK, KIT_FALL, KIT_LEDGE, KIT_SLIP, KIT_START, REACH_FOR, WINDED, climbBeat,
} from '../../src/story/beats/climb';
import { FOOT, ROUTE, TOP, kitWatch, lookAt, perchOf, routeMarks } from '../../src/story/climbRoute';
import { climbSite } from '../../src/story/deepSites';
import { F, mission } from '../../src/story/ids';

// Kit's route (spec 10.3: "The climb itself is a short playable route that Kit shows you, at one fixed place on a
// wall."): one toast once Kit remembers, then by day the climb at her spot by the north gate, mark by mark, with Kit
// calling it from the foot. The rim is a high spot to rest on (the old line's ending 14 there retired: beta stage 01).

const site = climbSite();
const climb: StoryInput = { kind: 'use', use: 'climbWall' };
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
    player: { x: site.x, z: site.z, yaw: 0, pitch: 0, coarse: false },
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
      for (const cue of cues) {
        if (cue.kind === 'place') Object.assign(r.player, { x: cue.spot.x, z: cue.spot.z, yaw: cue.spot.yaw }, cue.level ? { pitch: 0 } : {});
      }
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

test("her chalk is on the wall from the step she remembers, by day and by night: the route's prop at the foot of its line, on the wall's face; on the wall the next mark is the lit one (NG-1)", () => {
  const r = rig();
  const chalk = (state: string): PropView[] => [{ id: 'route', state, x: site.x, z: routeMarks()[0].z, yaw: 0 }];
  expect(r.step().props).toEqual(chalk('chalked'));
  expect(r.step('night').props).toEqual(chalk('chalked'));
  expect(rig({}).step().props).toEqual([]); // before Kit remembers there is no route to see
  // On the wall: the mark to reach for next, from the first reach's start (the mark after the one it is to) to the rim.
  r.step();
  expect(r.step('day', [climb]).props).toEqual(chalk('next1'));
  r.settle();
  expect(r.last!.props).toEqual(chalk('next1'));
  for (let at = 0; at < TOP - 1; at++) {
    const [use] = r.look(at, at + 1);
    expect(r.step('day', [{ kind: 'use', use: use.use }], 0).props, `reaching from ${at}`).toEqual(chalk(`next${at + 2}`)); // already the one after
    r.settle();
    if (ROUTE.ledges.includes(at + 1)) r.rest();
  }
  expect(r.last!.props).toEqual(chalk(`next${TOP}`)); // the rim
  r.go(TOP - 1, TOP);
  expect(r.last!.props).toEqual(chalk('chalked')); // over the rim: nothing more to reach for
  // And the way down lights the mark above where you are going.
  const d = rig();
  d.start();
  d.up(0, 3);
  d.go(3, 2);
  expect(d.last!.props).toEqual(chalk('next3'));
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
    // NG-1: a mark that is not the next is never offered, up or down.
    expect(r.look(2, 4)).toEqual([]);
    expect(r.look(2, 0)).toEqual([]);
    Object.assign(r.player, { yaw: 0, pitch: 0 });
    expect(r.step('day', [], 0).uses).toEqual([]); // the wall before your face
    Object.assign(r.player, { yaw: Math.PI, pitch: -0.3 });
    expect(r.step('day', [], 0).uses).toEqual([]); // the yard behind you
    expect([REACH_FOR, CLIMB_DOWN, CLIMB]).toEqual([
      { prompt: 'Reach for the mark', verb: 'Reach' }, { prompt: 'Climb down', verb: 'Down' }, { prompt: "Climb Kit's route", verb: 'Climb' },
    ]);
  });

  test('a clean climb: twelve reaches and two rests, Kit naming each ledge, and the rim cues nothing: you rest there, grip kept, and may climb down', () => {
    const r = rig();
    expect(r.start().cues).toEqual([says(KIT_START)]);
    expect(r.up(0, 3)).toEqual([says(KIT_LEDGE)]);
    expect(r.lift()).toBe(perchOf(3).y);
    expect(r.up(3, 7)).toEqual([says(KIT_LEDGE)]);
    expect(r.up(7, 10)).toEqual([]);
    expect(r.go(10, TOP)).toEqual([]);
    // On the rim: nothing more to reach for, no grip lost, nothing cued.
    const grip = r.last!.hud.meter!.value;
    const after = r.step('day', [{ kind: 'use', use: 'wallReach' }, climb], 30);
    expect([after.cues, after.uses]).toEqual([[], []]);
    expect(after.hud.meter!.value).toBe(grip);
    expect(after.rules.perch).toEqual(perchOf(TOP));
    // The way down is offered while the look is on the mark below, and taken it puts you a mark down.
    expect(r.look(TOP, TOP - 1).map((u) => u.verb)).toEqual([CLIMB_DOWN.verb]);
    // And dusk brings you down, as anywhere on the wall.
    expect(r.step('dusk').cues).toEqual([{ kind: 'cut', atOnce: true }, { kind: 'place', spot: climbSite(), level: true }, says(KIT_DUSK)]);
  });

  test('the grip: it drains while you hang and a ledge fills it; let it run out and you fall. The fall is a cut to black, the ground at the foot, the whole climb lost and the route shut while you get your breath', () => {
    const r = rig();
    r.start();
    r.up(0, 5);
    const full = r.last!.hud.meter!.value;
    r.step('day', [], 3);
    expect(r.last!.hud.meter!.value).toBeCloseTo(full - 3 / ROUTE.grip);
    let out = r.step();
    expect(r.player.pitch).toBeGreaterThan(1); // hanging, the look is steeply up at the mark it reached for
    for (let i = 0; i < 260 && out.rules.perch; i++) out = r.step();
    // NG-3: the black is up at once, so the drop to the ground is never on show, and you land looking level.
    expect(out.cues).toEqual([{ kind: 'cut', atOnce: true }, { kind: 'place', spot: climbSite(), level: true }, says(KIT_FALL)]);
    onTheGround(out);
    expect(out.uses).toEqual([]);
    expect([r.player.x, r.player.z, r.player.yaw, r.player.pitch]).toEqual([site.x, site.z, site.yaw, 0]);
    // Winded: nothing at the foot until the breath is back, and then the route from its first mark.
    expect(r.step('day', [climb], WINDED - 1)).toMatchObject({ cues: [], uses: [] });
    onTheGround(r.last);
    expect(r.step('day', [], 1).uses).toMatchObject([{ use: 'climbWall' }]);
    expect(r.step('day', [climb]).cues).toEqual([says(KIT_START)]);
    r.settle();
    expect([r.lift(), r.last!.hud.meter!.value > 0.9]).toEqual([perchOf(0).y, true]);
    expect(WINDED).toBe(20);
  });

  /** A Use pressed on the wall with nothing offered, as Game sends it (game/climb MISSED_REACH), with no time passing. */
  const MISSED: StoryInput = { kind: 'use', use: 'wallStray' };

  test('NG-1: after every reach, with the look left where the reach before it put it (on the mark two up, 10 degrees off), nothing is offered, by mouse or by thumb; only a turn to the next mark lights Reach', () => {
    for (const coarse of [false, true]) {
      const r = rig();
      r.player.coarse = coarse;
      r.start();
      for (let k = 1; k < TOP; k++) {
        r.go(k - 1, k); // the look is on mark k from below, and stays there
        if (ROUTE.ledges.includes(k)) r.rest();
        expect(r.step('day', [], 0).uses, `hanging at ${k}, coarse ${coarse}`).toEqual([]);
        expect(r.lift()).toBe(perchOf(k).y);
      }
    }
  });

  test('NG-1: a Use on a wrong mark keeps your place: Kit says "Not that one", two seconds of grip go and nothing else; on no mark at all a Use is nothing', () => {
    const r = rig();
    r.start();
    r.up(0, 5);
    for (const wrong of [7, 3]) {
      expect(r.look(5, wrong)).toEqual([]);
      const grip = r.last!.hud.meter!.value;
      expect(r.step('day', [MISSED], 0).cues, `on mark ${wrong}`).toEqual([says(KIT_SLIP)]);
      expect(r.last!.hud.meter!.value).toBeCloseTo(grip - ROUTE.fumble / ROUTE.grip);
      for (let i = 0; i < 12; i++) expect(r.step().cues).toEqual([]); // no slide follows
      expect([r.lift(), r.last!.rules.perch]).toEqual([perchOf(5).y, perchOf(5)]);
    }
    // The look on the bare wall, or out over the yard: the press is nothing, and costs nothing.
    for (const look of [{ yaw: 0, pitch: 0 }, { yaw: Math.PI, pitch: -0.3 }]) {
      Object.assign(r.player, look);
      const grip = r.step('day', [], 0).hud.meter!.value;
      expect(r.step('day', [MISSED], 0).cues).toEqual([]);
      expect(r.last!.hud.meter!.value).toBe(grip);
    }
    // On the next mark the press Game would send is the reach itself; a stray one beside it changes nothing.
    r.look(5, 6);
    expect(r.step('day', [MISSED], 0).cues).toEqual([]);
    // On a ledge too: no slide, and the ledge fills the grip again.
    r.up(5, 7);
    r.look(7, 9);
    expect(r.step('day', [MISSED], 0).cues).toEqual([says(KIT_SLIP)]);
    expect(r.lift()).toBe(perchOf(7).y);
    r.rest();
  });

  test('NG-1: the grip is the one way to fall: fumbled for until the arms give, the fall is the same cut to the foot', () => {
    const r = rig();
    r.start();
    r.up(0, 2);
    r.look(2, 4);
    let out = r.last!;
    for (let i = 0; i < 12 && out.rules.perch; i++) out = r.step('day', [MISSED], 0.1);
    expect(out.cues.slice(-3)).toEqual([{ kind: 'cut', atOnce: true }, { kind: 'place', spot: climbSite(), level: true }, says(KIT_FALL)]);
    onTheGround(out);
    expect([r.player.x, r.player.z]).toEqual([site.x, site.z]);
  });

  test('NG-1: the whole route by a player who only ever turns toward the lit mark and presses Use whenever Reach is offered: twelve reaches to the rim, never told "Not that one", never down a mark, by mouse and by thumb', () => {
    for (const coarse of [false, true]) {
      const r = rig();
      r.player.coarse = coarse;
      r.step();
      let out = r.step('day', [climb]);
      const said: string[] = out.cues.flatMap((c) => (c.kind === 'say' ? [c.text] : []));
      let reaches = 1, high = 0, ended = false; // ended: the rim gained
      const TURN = 2.5, DT = 0.05; // radians a second, as a slow drag turns the look
      for (let i = 0; i < 2400 && !ended; i++) {
        const perch = out.rules.perch!;
        expect(perch.y, `step ${i}`).toBeGreaterThanOrEqual(high - 1e-9);
        high = Math.max(high, perch.y);
        // Toward the lit mark, from where the eye is now.
        const lit = /^next(\d+)$/.exec(out.props[0].state);
        if (lit) {
          const m = routeMarks()[Number(lit[1])];
          const dx = m.x - perch.x, dy = m.y - (perch.y + CONFIG.PLAYER.eye), dz = m.z - perch.z;
          const yaw = Math.atan2(dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
          r.player.yaw += Math.max(-TURN * DT, Math.min(TURN * DT, yaw - r.player.yaw));
          r.player.pitch += Math.max(-TURN * DT, Math.min(TURN * DT, pitch - r.player.pitch));
        }
        const offered = out.uses.find((u) => u.verb === REACH_FOR.verb);
        if (offered) reaches++;
        out = r.step('day', offered ? [{ kind: 'use', use: offered.use }] : [], DT);
        for (const c of out.cues) {
          if (c.kind === 'say') said.push(c.text);
        }
        if (out.rules.perch && out.rules.perch.y === perchOf(TOP).y && r.last!.uses.length === 0) ended = true;
      }
      expect([ended, reaches, said], `coarse ${coarse}`).toEqual([true, 12, [KIT_START, KIT_LEDGE, KIT_LEDGE]]);
      expect(out.rules.perch).toEqual(perchOf(TOP)); // and there, at the rim
    }
  });

  test("NG-5: a step makes nothing: the use offered, the grip's meter, Kit's staging, the perch and the lit route are the same objects from step to step, on the wall and at its foot", () => {
    const r = rig();
    // At the foot, by day: the route's start is one use, kept.
    const ground = [r.step(), r.step()];
    expect(ground[0].uses).toMatchObject([{ use: 'climbWall' }]);
    expect([ground[1].uses === ground[0].uses, ground[1].props === ground[0].props, ground[1].hud === ground[0].hud, ground[1].stage === ground[0].stage])
      .toEqual([true, true, true, true]);
    r.start();
    // Hanging, the look on the next mark: "Reach" is offered step after step.
    r.look(0, 1);
    const a = r.step('day', [], 0.05), grip = a.hud.meter!.value, b = r.step('day', [], 0.05);
    expect(a.uses).toMatchObject([{ use: 'wallReach', x: site.x, z: site.z }]);
    expect([b.uses === a.uses, b.uses[0] === a.uses[0]]).toEqual([true, true]);
    expect([b.hud === a.hud, b.hud.meter === a.hud.meter]).toEqual([true, true]);
    expect(b.hud.meter!.value).toBeCloseTo(grip - 0.05 / ROUTE.grip, 9); // one meter, written to as the grip drains
    expect([b.stage === a.stage, b.stage[0] === a.stage[0], b.props === a.props, b.rules.perch === a.rules.perch]).toEqual([true, true, true, true]);
    // The way down is its own use, kept as well; and with nothing looked at, the one empty list.
    const down = [r.look(0, FOOT), r.step('day', [], 0).uses];
    expect(down[0]).toMatchObject([{ use: 'wallDown', x: site.x, z: site.z }]);
    expect(down[1]).toBe(down[0]);
    expect(down[0]).not.toBe(a.uses);
    Object.assign(r.player, { yaw: Math.PI, pitch: 0 });
    expect(r.step('day', [], 0).uses).toBe(r.step('day', [], 0).uses);
    // In a reach, too: the perch is the same object all the way up, and so is the meter.
    r.look(0, 1);
    const moving = r.step('day', [{ kind: 'use', use: 'wallReach' }], 0.1);
    expect([moving.rules.perch === a.rules.perch, moving.hud.meter === a.hud.meter, moving.stage === a.stage]).toEqual([true, true, true]);
    // Another run's beat has its own meter and perch: nothing of a climb is shared between two.
    const other = rig();
    other.start();
    expect([other.last!.hud.meter === a.hud.meter, other.last!.rules.perch === a.rules.perch]).toEqual([false, false]);
    expect(other.last!.hud.meter!.value).not.toBe(a.hud.meter!.value);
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
    expect(out.cues).toEqual([{ kind: 'cut', atOnce: true }, { kind: 'place', spot: climbSite(), level: true }, says(KIT_DUSK)]);
    expect(r.player.pitch).toBe(0);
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

  test('NG-4: the wall does not ask where you stand: the game holds you on the perch before the story steps, so the climb ends by the grip, by dusk, by its own way down or at the rim, and by nothing else', () => {
    const r = rig();
    r.start();
    r.up(0, 4);
    const perch = { ...r.last!.rules.perch! }, grip = r.last!.hud.meter!.value;
    r.last = null; // this one step nobody holds the player on the perch: the beat is handed a player 50 m off
    Object.assign(r.player, { x: site.x + 30, z: site.z + 40 });
    const out = r.step();
    expect(out.cues).toEqual([]);
    expect(out.rules).toEqual({ pace: 0, sprint: false, sleep: false, perch }); // on the wall still, where you hung
    expect(out.hud.meter!.label).toBe(GRIP);
    expect(out.hud.meter!.value).toBeCloseTo(grip - 0.1 / ROUTE.grip, 9); // and the grip runs on as it did
    // Held again at the next step, as the game holds (the rig's own step does it), the climb goes on.
    expect(r.look(4, 5)).toMatchObject([{ use: 'wallReach' }]);
    expect([r.player.x, r.player.z]).toEqual([site.x, site.z]);
    r.go(4, 5);
    expect(r.lift()).toBeCloseTo(perchOf(5).y, 9);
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
