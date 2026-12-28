import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { BEDROLL_ANCHOR, BASE_PROPS } from '../../src/core/baseLayout';
import { DIRS, MID, N, SIDE_UNIT, WALL_FACE, cellCenter, cellIdx, edgeOfSide, worldToCell } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import { killNpc } from '../../src/people/lives';
import { newRunner } from '../../src/people/runner';
import { livePeople, newPeople, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryRules, StoryUse, PropView } from '../../src/story/beat';
import { CLIMB, CLIMB_DOWN, FALL_OOB, GRIP, KIT_FALL, KIT_LEDGE, KIT_SLIP, KIT_START, REACH_FOR, WALK_LOG, climbBeat } from '../../src/story/beats/climb';
import { FOOT, RAISE, RAISED_MARKS, ROUTE, kitRoute, lookAt, routeFoot, topOf, type Route } from '../../src/story/climbRoute';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { PatchRegistry, recordBuild, runBuild } from '../../src/story/patches';
import { S9_CLIMB } from '../../src/story/script/s9climb';
import { CLIMB_UI } from '../../src/story/script/s18';
import { newStory, type StorySave } from '../../src/story/state';
import { STACK } from '../../src/story/stacks';
import { copyClimb, readClimb } from '../../src/story/climbSave';
import { WEST, benchHandler, spotOf } from '../../src/story/sunset';
import { DUSK_REACTIONS } from '../../src/story/script/s4';
import { VIEW_HALF_ANGLE } from '../../src/game/interact';
import { WHITE_RING, stepTop } from '../../src/story/tops';

const SEED = 4242;
let shared: World | null = null;
const theWorld = (): World => (shared ??= createWorld(SEED));
const H = CONFIG.WALL_H;

/** Five, or `n`, P1 fixes in `dev` on nights 1..n (a walk on a finished top each day, the night's first build). */
function fixes(dev: DevSave, n: number): void {
  for (let d = 1; d <= n; d++) {
    // Steps 1 to 4 on a finished top; the fifth on a white-model wall (§9.3).
    if (d >= 5) appendEntry(dev, entryAt(dev, { day: d, phase: 'day', t: 100 }, 'wall', 'white', undefined, 1));
    else appendEntry(dev, entryAt(dev, { day: d, phase: 'day', t: 100 }, 'climb', 'e1', undefined, 1));
    const { note, changed } = runBuild(dev, { seed: SEED, day: d, build: 1, registry: new PatchRegistry() });
    recordBuild(dev, note, changed);
  }
}

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  rules: Partial<StoryRules>;
  props: readonly PropView[];
}

/**
 * The beat alone over a real world, stepped as Game steps it: held on the perch, walked on the tops of the rules'
 * height, put where a `place` says, and every `log` written to the dev's memory.
 */
function rig(o: { day?: number; phase?: TimePoint['phase']; t?: number; ladder?: number; story?: StorySave; people?: PeopleState } = {}) {
  const world = theWorld(), dev = newDev(), people = o.people ?? livePeople(newPeople()), story = o.story ?? newStory();
  if (o.ladder) fixes(dev, o.ladder);
  const beat = climbBeat(), foot = routeFoot();
  const r = {
    world, dev, people, story, beat,
    tp: { day: o.day ?? Math.max(1, (o.ladder ?? 0) + 1), phase: o.phase ?? 'day', t: o.t ?? 100 } as TimePoint,
    player: { x: foot.x, z: foot.z, yaw: 0, pitch: 0, coarse: false },
    poses: [] as StoryCtx['poses'],
    working: false,
    /** Walls held up (1) or gone (0) whatever the world says: a stretch that failed at 03:00. */
    forced: new Map<number, 0 | 1>(),
    last: null as Out | null,
    all: [] as StoryCue[],
    step(inputs: StoryInput[] = [], dt = 0.1): Out {
      const rules = r.last?.rules;
      if (rules?.perch) Object.assign(r.player, { x: rules.perch.x, z: rules.perch.z });
      if (rules?.top) stepTop({ layout: world, pose: [], raised: rules.top.raised, pads: rules.top.pads }, r.player, rules.top.y);
      const cell = worldToCell(r.player.x, r.player.z);
      const walls = wallsAt(world, r.tp, { coreDoorOpen: false, gatesHeld: false }).slice();
      for (const [e, v] of r.forced) walls[e] = v;
      const c: StoryCtx = {
        seed: SEED, world, tp: r.tp, dt, people, runner: newRunner(), zone: null, story, run: newRun(), dev,
        walls,
        player: { ...r.player, cell, crouched: false, sprinting: false, hidden: false, inBase: false },
        poses: r.poses, husks: [], seenBy: () => false, talking: null, working: r.working, book: {},
      };
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      for (const cue of cues) {
        if (cue.kind === 'place') Object.assign(r.player, { x: cue.spot.x, z: cue.spot.z, yaw: cue.spot.yaw }, cue.level ? { pitch: 0 } : {});
        if (cue.kind === 'log') appendEntry(dev, entryAt(dev, r.tp, cue.log, cue.subject, cue.place, cue.n ?? 1));
      }
      r.all.push(...cues);
      r.last = { cues, uses: beat.uses!(c), rules: { ...beat.rules!(c) }, props: beat.props!(c) };
      return r.last;
    },
    use(kind: StoryInput & { kind: 'use' } extends infer U ? U extends { use: infer K } ? K : never : never): Out {
      return r.step([{ kind: 'use', use: kind }]);
    },
    /** Seconds of steps. */
    wait(secs: number): void {
      for (let t = 0; t < secs; t += 0.1) r.step();
    },
    /** Climbs `route` from the hold held now to its rim (or hold `to`), as a player does: the look on the next hold, rests on ledges. */
    climb(route: Route, from = 0, to = topOf(route)): void {
      r.wait(1);
      for (let at = from; at < to; at++) {
        Object.assign(r.player, lookAt(at, at + 1, route));
        r.step([], 0);
        expect(r.last!.uses.map((u) => u.use), `at ${at}`).toEqual(['wallReach']);
        if (route.ledges.includes(at)) r.wait(ROUTE.rest + 0.2);
        r.use('wallReach');
        r.wait(1);
      }
    },
    /** Turns the look about the face (as a player looks for the hold) until `kind` is offered; false when it never is. */
    seek(kind: StoryUse['use'], yaw0: number): boolean {
      for (let dy = 0; dy <= 1; dy += 0.1) {
        for (const yaw of [yaw0 - dy, yaw0 + dy]) {
          for (let pitch = -1.5; pitch <= 1.5; pitch += 0.1) {
            Object.assign(r.player, { yaw, pitch });
            if (r.step([], 0).uses.some((u) => u.use === kind)) return true;
          }
        }
      }
      return false;
    },
    logs: (): string[] => dev.log.map((e) => [e.kind, e.subject, e.place].filter((x) => x !== undefined).join(' ')),
  };
  return r;
}

const says = (text: string, who: 'kit' | 'mara' | null = 'kit'): StoryCue => ({ kind: 'say', who, text });

describe("Kit's route by the ladder (spec §9.3)", () => {
  test("from day 1: Kit says her line once you come by, and the Use at her chalk is the first reach, logged as a climb begun", () => {
    const r = rig();
    expect(r.step().cues).toEqual([says(S9_CLIMB['kit.chalk1'])]);
    expect(r.step().cues).toEqual([]);
    expect(r.last!.uses).toContainEqual(expect.objectContaining({ use: 'climbWall', ...CLIMB }));
    const out = r.use('climbWall');
    expect(out.cues).toEqual([says(KIT_START), { kind: 'log', log: 'wall', subject: 'kit' }]);
    expect(out.rules.perch).toBeDefined();
    expect(r.logs()).toEqual(['wall kit']);
  });

  test("the climb is offered to whoever stands at the wall and looks up at the marks, and to nobody with their back to it", () => {
    // Blind play, 2026-12-27: its place was the foot, 1.2 m out, so it showed only once the player turned away.
    const r = rig(), foot = routeFoot(), face = kitRoute().marks[0].z;
    const offered = (x: number, z: number, yaw: number): boolean => {
      Object.assign(r.player, { x, z, yaw });
      const u = r.step([], 0).uses.find((k) => k.use === 'climbWall' && k.prompt === CLIMB.prompt);
      if (!u) return false;
      const dx = u.x - x, dz = u.z - z, d = Math.hypot(dx, dz);
      return d <= u.reach && (dx * Math.sin(yaw) - dz * Math.cos(yaw)) / d >= Math.cos(VIEW_HALF_ANGLE);
    };
    const near = face + CONFIG.PLAYER.radius;
    for (const x of [foot.x - 1, foot.x, foot.x + 1]) for (const z of [near, foot.z, foot.z + 0.8]) {
      expect(offered(x, z, 0), `at ${x}, ${z}`).toBe(true);
      expect(offered(x, z, Math.PI), `back to it at ${x}, ${z}`).toBe(false);
    }
    expect(offered(foot.x + 3, foot.z, 0)).toBe(false);
  });

  test("nobody who has been up her route is asked to try it: climbed by night, when she says nothing, it is behind them by day", () => {
    const r = rig({ day: 2, phase: 'night', t: 60 });
    expect(r.step().cues).toEqual([]);
    r.use('climbWall');
    const day = rig({ day: 3, story: r.story }); // the next morning, back at the foot
    expect(day.step().cues).toEqual([]);
  });

  test("Kit's line for a step is said once a run, across a reload: the step she announced rides on the story's climb block (beta 15a)", () => {
    const r = rig();
    expect(r.step().cues).toEqual([says(S9_CLIMB['kit.chalk1'])]);
    expect(r.story.climb.kit).toBe(0);
    const again = rig({ story: r.story }); // a load: a new beat on the saved story
    expect(again.step().cues).toEqual([]);
    expect(readClimb(JSON.parse(JSON.stringify(r.story.climb))).kit).toBe(0);
    expect(copyClimb(r.story.climb).kit).toBe(0);
    expect(readClimb({ kit: 9.5 }).kit).toBeUndefined();
  });

  test('a clean climb puts you on the north wall\'s top: the rules hold you up there at 30 m, and nothing is held on a perch', () => {
    const r = rig();
    r.step();
    r.use('climbWall');
    const cues = r.all.length;
    r.climb(kitRoute());
    expect(r.all.slice(cues).filter((c) => c.kind === 'say')).toEqual([says(KIT_LEDGE), says(KIT_LEDGE)]);
    expect(r.last!.rules.perch).toBeUndefined();
    expect(r.last!.rules.top).toMatchObject({ y: H, sit: false, raised: false });
    expect(r.player.z).toBeCloseTo(kitRoute().base.z - CONFIG.WALL_T / 2);
    expect(r.story.climb.up).toMatchObject({ y: H, sit: false });
  });

  test('a Use on a wrong mark is a fumble Kit calls; nothing else moves', () => {
    const r = rig();
    r.step();
    r.use('climbWall');
    r.wait(1);
    Object.assign(r.player, lookAt(0, 2));
    r.step([], 0);
    expect(r.last!.uses).toEqual([]);
    expect(r.step([{ kind: 'use', use: 'wallStray' }]).cues).toEqual([says(KIT_SLIP)]);
  });

  test('raised: Kit has added two marks to the 32 m rim, and says so', () => {
    const r = rig({ ladder: 1 });
    expect(r.step().cues).toEqual([says(S9_CLIMB['kit.chalk2'])]);
    expect(r.last!.props[0]).toMatchObject({ id: 'route', state: 'raised' });
    r.use('climbWall');
    r.climb(kitRoute(true));
    expect(topOf(kitRoute(true))).toBe(RAISED_MARKS);
    expect(r.last!.rules.top).toMatchObject({ y: H + RAISE, raised: true });
  });

  test('raised by the 21:00 build with you on it: you hold the new marks where you hang, and climb on over the 32 m rim', () => {
    // Blind play, 2026-12-27: on day 2's card, up at 21:00, the climber kept the old marks, came to the old rim 2 m under
    // the new one, and hung there for good: no reach, no grip running out, nothing but Quit to title.
    // Held low, on the way, at the last mark, and in the last reach for the old rim.
    for (const [at, reaching] of [[2, false], [5, false], [ROUTE.marks - 1, false], [ROUTE.marks - 1, true]] as const) {
      const r = rig({ day: 1, phase: 'dusk', t: 100 }), old = kitRoute(), now = kitRoute(true);
      r.step();
      r.use('climbWall');
      r.climb(old, 0, at);
      if (reaching) {
        Object.assign(r.player, lookAt(at, at + 1, old));
        r.use('wallReach');
        r.wait(ROUTE.reach / 2);
      }
      const y = r.last!.rules.perch!.y;
      fixes(r.dev, 1);
      r.wait(1.2);
      const held = r.last!.rules.perch!.y;
      expect(held, `from mark ${at}${reaching ? ', reaching' : ''}`).toBeLessThanOrEqual(y + 1e-6);
      expect(y - held).toBeLessThan((now.rim - ROUTE.first) / RAISED_MARKS);
      const hold = now.perches.findIndex((p) => Math.abs(p.y - held) < 1e-6) - 1;
      expect(hold).toBeGreaterThanOrEqual(0);
      r.climb(now, hold);
      expect(r.last!.rules.perch).toBeUndefined();
      expect(r.last!.rules.top).toMatchObject({ y: H + RAISE });
    }
  });

  test('nobody hangs under a rim for good: where there is no top to climb out onto, the grip runs out', () => {
    const r = rig(), foot = routeFoot(), edge = edgeOfSide(worldToCell(foot.x, foot.z), 'N');
    r.step();
    r.use('climbWall');
    r.climb(kitRoute(), 0, ROUTE.marks - 1);
    r.forced.set(edge, 1);
    r.world.fixed[edge] = 0;
    try {
      Object.assign(r.player, lookAt(ROUTE.marks - 1, ROUTE.marks));
      r.use('wallReach');
      r.wait(ROUTE.grip + 2);
    } finally {
      r.world.fixed[edge] = 1;
    }
    expect(r.last!.rules.perch).toBeUndefined();
    expect(r.all).toContainEqual({ kind: 'oob' });
  });

  test('a stretch that fails at 03:00 with you on it sets you down at its foot: nobody hangs on a wall that is not there', () => {
    const r = rig({ phase: 'night', t: 10 }), foot = routeFoot();
    r.step();
    r.use('climbWall');
    r.climb(kitRoute(), 0, 6);
    r.all.length = 0;
    r.forced.set(edgeOfSide(worldToCell(foot.x, foot.z), 'N'), 0);
    r.step();
    r.step();
    expect(r.last!.rules.perch).toBeUndefined();
    expect(r.all.filter((q) => q.kind === 'cut' || q.kind === 'place')).toEqual([
      { kind: 'cut', atOnce: true }, { kind: 'place', spot: { x: foot.x, z: foot.z, yaw: foot.yaw }, level: true },
    ]);
    expect(r.all).not.toContainEqual({ kind: 'oob' });
  });

  test('spikes (step 2): the rim takes every second of grip without gloves, and the fall from it is OUT OF BOUNDS', () => {
    const r = rig({ ladder: 2 });
    r.step();
    r.use('climbWall');
    r.climb(kitRoute(true));
    expect(r.last!.rules.top).toBeUndefined();
    expect(r.all.slice(-3)).toEqual([{ kind: 'oob' }, expect.objectContaining({ kind: 'place', level: true }), { kind: 'log', log: 'fell' }]);
    expect(Math.hypot(r.player.x - BEDROLL_ANCHOR.x, r.player.z - BEDROLL_ANCHOR.z)).toBeLessThan(0.01);
  });

  test('with Mara\'s gloves (two cloth) the spikes are nothing', () => {
    const r = rig({ ladder: 2 });
    r.poses = [{ id: 'mara', x: r.player.x + 1, z: r.player.z, yaw: 0 } as StoryCtx['poses'][number]];
    r.step();
    expect(r.last!.uses).toContainEqual(expect.objectContaining({ use: 'askGloves', ...CLIMB_UI.gloves }));
    expect(r.use('askGloves').cues).toEqual([says(S9_CLIMB['mara.gloves_give'], 'mara')]);
    expect([r.story.climb.gloves, r.people.stores.cloth]).toEqual([true, 0]);
    r.use('climbWall');
    r.climb(kitRoute(true));
    expect(r.last!.rules.top).toMatchObject({ y: H + RAISE });
  });

  test('without cloth Mara asks for two, and is not asked again that day', () => {
    const r = rig({ ladder: 2 });
    r.people.stores.cloth = 1;
    r.poses = [{ id: 'mara', x: r.player.x + 1, z: r.player.z, yaw: 0 } as StoryCtx['poses'][number]];
    r.step();
    expect(r.use('askGloves').cues).toEqual([says(S9_CLIMB['mara.gloves_ask'], 'mara')]);
    expect(r.last!.uses.map((u) => u.use)).not.toContain('askGloves');
  });

  test('the air wall (step 3): by day you hang at the rim; at 03:00 it fails and you are over', () => {
    const r = rig({ ladder: 3, phase: 'night', t: 10 });
    r.story.climb.gloves = true;
    r.step();
    r.use('climbWall');
    r.climb(kitRoute(true));
    expect(r.last!.rules.perch).toBeDefined();
    expect(r.last!.rules.top).toBeUndefined();
    r.wait(5); // the rim holds: no grip goes there
    expect(r.last!.rules.perch).toBeDefined();
    r.tp = { ...r.tp, t: CONFIG.WAVE_TIMES[2] };
    r.step();
    expect(r.last!.rules.top).toMatchObject({ y: H + RAISE });
  });

  test("the chalk wiped (step 4): Kit's route is gone, and Kit points you at the white walls", () => {
    const r = rig({ ladder: 4 });
    expect(r.step().cues).toEqual([says(S9_CLIMB['kit.smooth'])]);
    expect(r.last!.uses.map((u) => u.use)).not.toContain('climbWall');
    expect(r.last!.props.filter((p) => p.id === 'route')).toEqual([]);
  });

  // Beta stage 11 (§12.1): the day after the fifth fix is flat all day, opened by its morning's scene; its dusk is No
  // Walls. (Before stage 11 the ending came on that morning's first step.)
  test('No Walls: the day after the fifth fix is flat, its morning a scene, and its dusk the ending, once a pass', () => {
    const r = rig({ ladder: 5 });
    // Its camera starts and ends at your eye (the scene's `site` anchor, your spot): with no `site` it could not be placed
    // and was skipped in the run (beta stage 14).
    const { x, z, yaw } = r.player;
    expect(r.step().cues).toEqual([{ kind: 'scene', id: 'nowall.morning', site: { site: { x, z, yaw }, crowd: expect.any(Array) } }]);
    expect(r.story.climbKept.flatPass).toBe(r.dev.pass);
    expect(r.step().cues).not.toContainEqual({ kind: 'scene', id: 'nowall.morning' });
    expect(r.story.climbKept.nowallPass).toBe(-1);
    r.tp = { ...r.tp, phase: 'dusk' };
    expect(r.step().cues).toEqual([{ kind: 'ending', id: 'nowall' }]);
    expect(r.story.climbKept.nowallPass).toBe(r.dev.pass);
    expect(r.step().cues).not.toContainEqual({ kind: 'ending', id: 'nowall' });
  });
});

describe('on a top (spec §9.4)', () => {
  /** Up Kit's route onto the north wall's top. */
  const upTop = (o: Parameters<typeof rig>[0] = {}) => {
    const r = rig(o);
    r.step();
    r.use('climbWall');
    r.climb(kitRoute());
    return r;
  };

  test('a walk on a finished top is a climb the dev sees (P1), once an ascent', () => {
    const r = upTop();
    r.player.yaw = Math.PI / 2;
    for (let i = 0; i < 30; i++) {
      r.player.x += 0.1;
      r.step();
    }
    expect(r.logs().filter((l) => l.startsWith('climb'))).toHaveLength(1);
    expect(WALK_LOG).toBeLessThan(3);
  });

  test('Sit faces west and holds you; Stand gets you up; saved as you are', () => {
    const r = upTop();
    expect(r.last!.uses).toEqual([expect.objectContaining({ use: 'topSit', ...CLIMB_UI.sit })]);
    r.use('topSit');
    expect(r.player.yaw).toBe(WEST);
    expect(r.last!.rules).toMatchObject({ pace: 0, top: { sit: true } });
    expect(r.last!.uses).toEqual([expect.objectContaining({ use: 'topStand', ...CLIMB_UI.stand })]);
    expect(r.story.climb.up).toMatchObject({ sit: true });
    r.use('topStand');
    expect(r.last!.rules.top).toMatchObject({ sit: false });
  });

  test('looking down over a side offers the way down; down the other side of a finished wall is a crossing (P1)', () => {
    const r = upTop();
    Object.assign(r.player, { yaw: 0, pitch: -1 }); // over the north side, out of the base
    r.step();
    expect(r.last!.uses).toEqual([expect.objectContaining({ use: 'wallDown', ...CLIMB_DOWN })]);
    r.use('wallDown');
    expect(r.last!.rules.perch).toBeDefined();
    const route = { at: topOf(kitRoute()) };
    for (let at = route.at; at >= 0; at--) {
      r.step();
      r.use('wallDown');
      r.wait(1);
    }
    r.step();
    expect(r.last!.rules).toEqual({});
    expect(r.player.z).toBeLessThan(kitRoute().base.z - CONFIG.WALL_T);
    expect(r.logs()).toContain(`climb e${edgeOfSide(worldToCell(r.player.x, r.player.z), 'S')}`);
  });

  test("down the yard's side beside Kit's marks it is her stones that answer, the next one lit: a look at each did nothing for over a minute (blind play, round 7)", () => {
    for (const off of [-1.5, 0, 1.5]) {
      const r = upTop();
      r.player.x += off;
      Object.assign(r.player, { yaw: Math.PI, pitch: -1 });
      r.step();
      r.use('wallDown');
      const route = kitRoute();
      for (let at = topOf(route); at >= 0; at--) {
        Object.assign(r.player, lookAt(at, at - 1, route));
        r.step();
        expect(r.last!.uses, `from mark ${at}, ${off} m off`).toEqual([expect.objectContaining({ use: 'wallDown' })]);
        expect(r.last!.props.find((p) => p.id === 'route')!.state).toBe(at > 1 ? `next${at - 1}` : 'chalked');
        r.use('wallDown');
        r.wait(1);
      }
      r.step();
      expect(r.last!.rules).toEqual({});
    }
  });

  test('on a bare face any look well down is the way down, at every hold: there is no stone to look at', () => {
    const r = upTop();
    Object.assign(r.player, { yaw: 0, pitch: -1 }); // the far side, where nothing is drawn
    r.step();
    r.use('wallDown');
    for (let at = topOf(kitRoute()); at >= 0; at--) {
      for (const [yaw, pitch] of [[Math.PI, -1.48], [Math.PI - 0.9, -0.7], [Math.PI + 0.9, -0.7]]) {
        Object.assign(r.player, { yaw, pitch });
        r.step();
        expect(r.last!.uses, `hold ${at}, ${yaw.toFixed(1)} ${pitch}`).toEqual([expect.objectContaining({ use: 'wallDown' })]);
      }
      r.use('wallDown');
      r.wait(1);
    }
  });

  test('wherever on the top the way down is offered, it is climbed: at a wall end over the open gate too', () => {
    // A top reaches 0.3 m past its last cell, over the gate's: the wall at the foot there is none, and one press put a
    // player on the ground 30 m below in a blink (blind play, round 6).
    let offered = 0;
    for (const dir of [-1, 1]) for (const yaw of [0, Math.PI]) {
      const walk = upTop();
      for (let i = 0; i < 90; i++) {
        walk.player.x += dir * 0.1;
        walk.step();
        const r = upTop();
        Object.assign(r.player, { x: walk.player.x, z: walk.player.z, yaw, pitch: -0.35 });
        r.step();
        if (!r.last!.uses.some((u) => u.use === 'wallDown')) continue;
        offered++;
        r.use('wallDown');
        r.step();
        r.step();
        expect(r.last!.rules.perch?.y, `${walk.player.x.toFixed(1)} ${yaw.toFixed(1)}`).toBeGreaterThan(25);
      }
    }
    expect(offered).toBeGreaterThan(200);
  });

  test('the save is the truth: a top taken out of it from outside lets go of you, no fall, no log', () => {
    const r = upTop();
    r.step();
    expect(r.story.climb.up).not.toBeNull();
    const logs = r.logs().length;
    r.story.climb.up = null;
    const out = r.step();
    expect(out.rules).toEqual({});
    expect(out.cues).toEqual([]);
    expect(r.logs()).toHaveLength(logs);
  });

  test('a reload on a top is on that top, sitting if you sat', () => {
    const story = newStory();
    const foot = routeFoot();
    story.climb.up = { x: foot.x, z: kitRoute().base.z - CONFIG.WALL_T / 2, y: H, sit: true };
    const r = rig({ story });
    const out = r.step();
    expect(out.cues).toEqual([{ kind: 'place', spot: { x: foot.x, z: story.climb.up.z, yaw: WEST } }]);
    expect(out.rules.top).toMatchObject({ y: H, sit: true });
  });

  test('a sunset on a top: logged at the spot; the seventh dusk in a row there is Sunset', () => {
    const r = upTop({ day: 7, phase: 'day' });
    r.use('topSit');
    const spot = spotOf(r.player.x, r.player.z);
    for (let d = 1; d <= 6; d++) appendEntry(r.dev, entryAt(r.dev, { day: d, phase: 'dusk', t: 620 }, 'sunset', spot, 'top', 1));
    r.tp = { day: 7, phase: 'dusk', t: 620 };
    r.wait(31);
    expect(r.logs()).toContain(`sunset ${spot} top`);
    expect(r.all).toContainEqual({ kind: 'ending', id: 'sunset' });
  });

  test('the third dusk in a row at one high spot: the dev says dusk.sunset3 then, before the build gives the bench (S4; beta 15a)', () => {
    const third = (day: number, before: number, base = 5, bench = false) => {
      const r = upTop({ day, phase: 'day' });
      r.dev.base = base;
      r.use('topSit');
      const spot = spotOf(r.player.x, r.player.z);
      for (let d = day - before; d < day; d++) appendEntry(r.dev, entryAt(r.dev, { day: d, phase: 'dusk', t: 620 }, 'sunset', spot, 'top', 1));
      if (bench) {
        const registry = new PatchRegistry();
        registry.set('P19', benchHandler);
        const { note, changed } = runBuild(r.dev, { seed: SEED, day: day - 1, build: 1, registry });
        recordBuild(r.dev, note, changed);
      }
      r.tp = { day, phase: 'dusk', t: 620 };
      r.wait(31);
      return r.all.filter((c) => c.kind === 'say' && c.who === 'dev');
    };
    expect(third(3, 2)).toEqual([{ kind: 'say', who: 'dev', id: 'dusk.sunset3', text: DUSK_REACTIONS['dusk.sunset3'].o }]);
    expect(third(3, 2, 15)).toEqual([{ kind: 'say', who: 'dev', id: 'dusk.sunset3', text: DUSK_REACTIONS['dusk.sunset3'].k }]);
    expect(third(3, 1)).toEqual([]); // the second dusk: no bench yet
    expect(third(3, 2, 0)).toEqual([]); // the Bot has no line (S4's "—")
    expect(third(4, 3, 5, true)).toEqual([]); // the bench given already this pass
  });
});

describe('falls (spec §9.1)', () => {
  test('a grip run out low on the wall lands you at the foot, Kit\'s word for it; high up it is OUT OF BOUNDS and your room', () => {
    const low = rig();
    low.step();
    low.use('climbWall');
    low.wait(25); // hanging on the first mark till the arms give
    expect(low.all).toContainEqual(says(KIT_FALL));
    expect(low.all).not.toContainEqual({ kind: 'oob' });
    expect(kitRoute().marks[0].y).toBeLessThan(FALL_OOB);

    const high = rig();
    high.step();
    high.use('climbWall');
    high.climb(kitRoute(), 0);
    Object.assign(high.player, { yaw: 0, pitch: -1 });
    high.step();
    high.use('wallDown'); // over the north side, held at the rim
    expect(Math.abs(high.player.yaw)).toBeCloseTo(Math.PI); // turned to face the wall
    expect(high.seek('wallDown', high.player.yaw)).toBe(true);
    high.use('wallDown');
    high.wait(1);
    high.wait(25); // hanging under the rim till the arms give
    expect(high.all).toContainEqual({ kind: 'oob' });
    expect(high.logs()).toContain('fell');
  });
});

describe('a white-model wall is climbable anywhere (spec §9.2)', () => {
  /** A cell of the white ring with a fixed wall on one side: where to stand, 0.6 m off it, facing it. */
  const whiteFace = (w: World): { x: number; z: number; yaw: number } => {
    for (let gx = MID + WHITE_RING + 1; gx < N - 1; gx++) {
      const c = cellIdx(gx, MID);
      for (const d of DIRS) {
        const e = edgeOfSide(c, d);
        if (e < 0 || w.fixed[e] !== 1) continue;
        const ctr = cellCenter(c), [ux, uz] = SIDE_UNIT[d];
        return { x: ctr.x + ux * (WALL_FACE - 0.6), z: ctr.z + uz * (WALL_FACE - 0.6), yaw: Math.atan2(ux, -uz) };
      }
    }
    throw new Error('no white wall');
  };

  test('a column of holds where you face it, its top textured that night (P2, by zone)', () => {
    const r = rig({ ladder: 4 });
    Object.assign(r.player, whiteFace(r.world));
    r.step();
    expect(r.last!.uses).toContainEqual(expect.objectContaining({ use: 'climbWall', ...CLIMB_UI.wall }));
    const face = r.player.yaw;
    r.use('climbWall');
    expect(r.logs().filter((l) => l.startsWith('wall'))).toEqual(['wall white']);
    r.wait(1);
    // The column's holds, found by the look as a player finds them, a rest at each hold (ledges or not, the grip holds).
    for (let i = 0; i < 20 && !r.last!.rules.top; i++) {
      expect(r.seek('wallReach', face), `hold ${i}`).toBe(true);
      r.use('wallReach');
      r.wait(1);
      if (r.last!.rules.top) break;
      r.wait(ROUTE.rest + 0.2);
    }
    expect(r.last!.rules.top).toMatchObject({ y: H });
    expect(r.logs().some((l) => /^texture e\d+ \w+/.test(l))).toBe(true);
  });
});

describe('stacking (spec §9.2)', () => {
  const workshop = BASE_PROPS.find((p) => p.kind === 'workshop')!;

  test('a log from the workshop, put down where you stand: a stack the dev sees (P20)', () => {
    const r = rig();
    Object.assign(r.player, { x: workshop.x, z: workshop.z + workshop.d / 2 + 1 });
    r.step();
    expect(r.last!.uses).toContainEqual(expect.objectContaining({ use: 'stackTake', ...CLIMB_UI.take }));
    r.working = true;
    r.step();
    expect(r.last!.uses.map((u) => u.use)).not.toContain('stackTake'); // at a duty's work, no second load
    r.working = false;
    r.step();
    const logs = r.people.stores.logs;
    r.use('stackTake');
    expect([r.story.climb.carry, r.people.stores.logs]).toEqual(['log', logs - 1]);
    expect(r.last!.uses).toContainEqual(expect.objectContaining({ use: 'stackPlace', ...CLIMB_UI.place }));
    r.use('stackPlace');
    const cell = worldToCell(r.player.x, r.player.z);
    expect(r.story.climb.stacks).toEqual([{ cell, n: 1 }]);
    expect(r.logs()).toContain(`stack ${cell}`);
    expect(r.last!.props).toContainEqual(expect.objectContaining({ id: 'stack', key: `stack${cell}`, state: 'n1' }));
  });

  test('the 50th crashes the game (Not Responding) and sets the cap; with the cap it stands', () => {
    const r = rig();
    const cell = worldToCell(r.player.x, r.player.z);
    r.story.climb.stacks.push({ cell, n: STACK.crash - 1 });
    r.story.climb.carry = 'log';
    r.step();
    r.use('stackPlace');
    expect(r.all.slice(-2)).toEqual([{ kind: 'log', log: 'crash', place: String(cell) }, { kind: 'ending', id: 'crash' }]);
    expect(r.story.climbKept.stackCap).toBe(true);
    r.use('stackPlace');
    expect(r.story.climb.stacks[0].n).toBe(STACK.crash);
  });

  test('a tall stack is climbed like a wall, and its top holds you', () => {
    const r = rig();
    const cell = worldToCell(r.player.x, r.player.z) + 2;
    r.story.climb.stacks.push({ cell, n: 10 });
    const at = cellCenter(cell);
    Object.assign(r.player, { x: at.x + 1, z: at.z, yaw: -Math.PI / 2 });
    r.step();
    expect(r.last!.uses).toContainEqual(expect.objectContaining({ use: 'climbWall', ...CLIMB_UI.stack }));
    r.use('climbWall');
    expect(r.logs()).toEqual(['wall stack']);
  });
});

test('Kit\'s lines are hers while she lives; with Kit gone they are nobody\'s', () => {
  const people = livePeople(newPeople());
  killNpc(people, 'kit', 1);
  const r = rig({ people });
  expect(r.step().cues).toEqual([]);
  r.use('climbWall');
  expect(r.all).toContainEqual(says(KIT_START, null));
  void GRIP;
  void REACH_FOR;
  void FOOT;
});
