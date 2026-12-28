import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { newRun } from '../../src/core/rules';
import { TRUCK_HOME, jamPose, seatOf, wrapAngle, type TruckAct, type TruckPose } from '../../src/core/truck';
import { createWorld } from '../../src/core/world';
import { liveBoxSource, type BoxSource, type WallBox } from '../../src/game/collision';
import type { InputFrame } from '../../src/game/input';
import { findInteraction } from '../../src/game/interact';
import { newPlayer, stepPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import {
  BARRED, CLOSING, CLOSING_OUT, HAUL_DONE_TOAST, HAUL_LOADED_TOAST, JAMMED, LIO_AGAIN, LIO_DUSK, LIO_GATE, LIO_LESSON, LIO_PASS, LIO_RIDE,
  LOOK_BROKEN, NO_ROOM, POST_DONE, TruckSystem, YOU_DRIVE, type TruckHost,
} from '../../src/game/truck';
import { chaseCam, type TruckState } from '../../src/game/truckDrive';
import { npcDef, type NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople } from '../../src/people/state';
import { wreckArrive } from '../../src/people/wrecks';
import type { StagePose } from '../../src/story/director';
import { missionStatus } from '../../src/story/missions';
import { HAUL_CRATES, HAUL_IN, HAUL_LOADED, HAUL_NEAR, HAUL_REACH, HAUL_STORE } from '../../src/story/truck';

// The truck in the run (stage 9, Task 6): the use's acts, your driving, getting out, the gate trap and the bar, night,
// the gates closing, reversing, Lio's rides and his stop short of a gate, people, the ram, the lure, the lesson, the
// jump, dawn, the camera and the look.

const W = createWorld(1);
const DT = 1 / 30;
const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
const DAY3 = at(3, 'day', 100);
const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});
const pose = (id: NpcId, x: number, z: number, o: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: npcDef(id).work, onStage: true, ...o });
/** Lio here: on stage, at work, by the truck. */
const LIO_HERE = (): NpcPose => pose('lio', -30, 40);
const near = (a: { x: number; z: number }, x: number, z: number, digits = 6): void => {
  expect(a.x).toBeCloseTo(x, digits);
  expect(a.z).toBeCloseTo(z, digits);
};

interface RigOpts {
  flags?: Record<string, number>;
  tp?: TimePoint;
  poses?: NpcPose[];
  /** Boxes added to the live ones everywhere. */
  extra?: WallBox[];
}

function rig(o: RigOpts = {}) {
  const people = livePeople(newPeople());
  Object.assign(people.story.flags, o.flags ?? {});
  let tp = o.tp ?? DAY3;
  const sim = o.poses ?? [];
  const seen = new Set<NpcId>();
  let staged: readonly StagePose[] | null = null;
  const stage = vi.fn((_layer: 'drive', poses: readonly StagePose[] | null) => void (staged = poses));
  const extra = o.extra ?? [];
  const player = newPlayer(0);
  player.x = -20;
  player.z = 20;
  const scene = new THREE.Scene();
  const host: TruckHost = {
    world: W, scene, people, player,
    crowd: {
      // As PeopleSystem.poses: the sim's, with the staged where they are staged (on stage unless hidden).
      get poses() {
        const all = new Map<NpcId, NpcPose>(sim.map((p) => [p.id, p]));
        for (const s of staged ?? []) all.set(s.id, pose(s.id, s.x, s.z, { yaw: s.yaw, onStage: s.hidden !== true }));
        return [...all.values()];
      },
      inView: (id) => seen.has(id),
      stage,
    },
    timePoint: () => tp,
    boxes: (): BoxSource => {
      const live = liveBoxSource(W, tp, 1);
      return extra.length === 0 ? live : (x, z) => [...live(x, z), ...extra];
    },
    ram: vi.fn((_x: number, _z: number, _r: number): readonly string[] => []),
    lure: vi.fn(),
    die: vi.fn(),
    say: vi.fn(),
    notify: vi.fn(),
    touch: { setDriving: vi.fn() },
    audio: { story: vi.fn() },
    journalOpen: () => false,
  };
  const sys = new TruckSystem(host);
  /** One full StepFrame at the rig's time. */
  const frame = (input: InputFrame = keys()): StepFrame => ({ dt: DT, tp, jumped: false, input, player, target: null });
  const steps = (n: number, input: InputFrame = keys()): void => {
    for (let i = 0; i < n; i++) sys.step(frame(input));
  };
  const use = (act: TruckAct): boolean => sys.use({ kind: 'truck', act, prompt: '', verb: '' }, frame());
  /** `n` steps of the move call Game uses, each followed by the truck's step; the player's places after each. */
  const walk = (n: number, input: InputFrame): { x: number; z: number }[] => {
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i < n; i++) {
      stepPlayer(player, input, host.boxes(), DT);
      sys.step(frame(input));
      out.push({ x: player.x, z: player.z });
    }
    return out;
  };
  /** Stands the player at (x, z) facing `yaw`, and lets one still step pass so it is where they stood last. */
  const standAt = (x: number, z: number, yaw: number): void => {
    player.x = x;
    player.z = z;
    player.yaw = yaw;
    sys.step(frame());
  };
  return {
    host, sys, player, people, stage, seen, frame, steps, use, walk, standAt,
    setTp: (t: TimePoint) => void (tp = t),
    get tp() { return tp; },
  };
}
type Rig = ReturnType<typeof rig>;

/** Sets her pose and puts the player in the seat of the current mode, so step 1's jump rule leaves the drive be. */
function put(sys: TruckSystem, p: Partial<TruckState> & TruckPose): void {
  Object.assign(sys.pose, { speed: 0 }, p);
  if (!sys.seated) return;
  const s = seatOf(sys.pose, sys.mode === 'riding' ? 'passenger' : 'driver');
  sys.host.player.x = s.x;
  sys.host.player.z = s.z;
}

const lastCall = <T extends unknown[]>(fn: { mock: { calls: T[] } }): T | undefined => fn.mock.calls[fn.mock.calls.length - 1];
const said = (r: Rig, text: string): number => (r.host.say as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c[1] === text).length;
const toasts = (r: Rig, text: string): number => (r.host.notify as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c[0] === text).length;

describe('anchors (Review Focus 2)', () => {
  test('before the parts are in, a look says what she needs, under any other use there', () => {
    const r = rig();
    const a = r.sys.anchors(at(3, 'day', 100));
    expect(a.map((k) => k.target)).toEqual([{ kind: 'truck', act: 'broken', prompt: 'The truck', verb: 'Look' }]);
    expect(a[0]!.priority).toBeLessThan(0);
    expect(r.sys.use(a[0]!.target, r.frame())).toBe(true);
    expect(toasts(r, LOOK_BROKEN)).toBe(1);
  });

  test('none the day of the fix, look from the next morning', () => {
    expect(rig({ flags: { 'm.truck': 3 } }).sys.anchors(at(3, 'day', 100))).toEqual([]);
    const a = rig({ flags: { 'm.truck': 3 } }).sys.anchors(at(4, 'day', 100));
    expect(a).toHaveLength(1);
    near(a[0]!, -32, 42.6);
    expect(a[0]!.reach).toBe(3);
    expect(a[0]!.priority).toBe(1);
    expect(a[0]!.target).toEqual({ kind: 'truck', act: 'look', prompt: 'The truck', verb: 'Look' });
  });

  test('ride with Lio here; look with him asleep or too far', () => {
    const act = (poses: NpcPose[], flags: Record<string, number> = { 'm.truck': 3 }, tp = at(4, 'day', 100)) => {
      const a = rig({ flags, poses }).sys.anchors(tp)[0]?.target;
      return a?.kind === 'truck' ? a.act : null;
    };
    expect(act([LIO_HERE()])).toBe('ride');
    expect(act([pose('lio', -30, 40, { activity: 'sleep' })])).toBe('look');
    expect(act([pose('lio', -32, 75)])).toBe('look');
    expect(act([LIO_HERE()], { 'm.truck': 3, 'rode.lio': 4 })).toBe('lesson');
    expect(act([LIO_HERE()], { 'm.truck': 3 }, at(4, 'dusk', 10))).toBe('look');
    expect(act([], { 'm.drivelesson': 6 }, at(7, 'night', 30))).toBe('drive');
  });
});

describe('driving and getting out', () => {
  test('drive: the seat, the touch controls, and 30 steps of throttle', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 } });
    r.player.x = -34;
    r.player.z = 42.6;
    r.player.yaw = Math.PI / 2;
    const aim = findInteraction(r.player, W, newRun(), r.tp, r.sys.anchors(r.tp));
    expect(aim).toMatchObject({ kind: 'truck', act: 'drive' });
    r.player.crouched = true;
    expect(r.sys.use(aim!, r.frame())).toBe(true);
    expect(r.sys.seated).toBe(true);
    expect(r.player.crouched).toBe(false);
    expect(r.player.yaw).toBe(0);
    near(r.player, -32.5, 42.6);
    expect(r.host.touch.setDriving).toHaveBeenLastCalledWith(true);
    r.steps(30, keys({ forward: 1 }));
    expect(r.sys.pose.z).toBeCloseTo(44 - 1.55, 6);
    near(r.player, -32.5, 42.6 - 1.55);
    const out = r.sys.anchors(r.tp);
    expect(out).toHaveLength(1);
    expect(out[0]!.priority).toBe(10);
    expect(out[0]!.target).toEqual({ kind: 'truck', act: 'out', prompt: 'Get out', verb: 'Get out' });
  });

  test("P11's patch (beta 15d): her top speed 20% lower, her speed after a long throttle with it", () => {
    const top = (keep: number): number => {
      const r = rig({ flags: { 'm.drivelesson': 3 } });
      if (keep !== 1) r.host.topSpeed = () => keep;
      Object.assign(r.player, { x: -34, z: 42.6, yaw: Math.PI / 2 });
      r.sys.use(findInteraction(r.player, W, newRun(), r.tp, r.sys.anchors(r.tp))!, r.frame());
      r.player.yaw = Math.PI; // facing south, into the open yard
      r.steps(200, keys({ forward: 1 }));
      return Math.abs(r.sys.pose.speed);
    };
    const full = top(1);
    expect(full).toBeGreaterThan(0);
    expect(top(0.8)).toBeCloseTo(full * 0.8, 3);
  });

  test('out at home sets you down by your door', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 } });
    r.use('drive');
    r.use('out');
    near(r.player, -34, 42.6);
    expect(r.sys.seated).toBe(false);
    expect(r.host.touch.setDriving).toHaveBeenLastCalledWith(false);
  });

  test('with a box over both doors and the tail, you stay in', () => {
    const box = (minX: number, maxX: number, minZ: number, maxZ: number): WallBox => ({ minX, maxX, minZ, maxZ, line: 'x', moving: false });
    const r = rig({ flags: { 'm.drivelesson': 3 }, extra: [box(-35, -29, 42, 43.2), box(-33, -31, 47.2, 48)] });
    r.use('drive');
    r.use('out');
    expect(r.sys.seated).toBe(true);
    expect(toasts(r, NO_ROOM)).toBe(1);
  });

  test('the parked truck is solid', () => {
    const r = rig();
    r.player.x = -31;
    r.player.z = 44;
    r.steps(1);
    near(r.player, -30.25, 44);
  });

  test('a jump ends the drive where it put you', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 } });
    r.use('drive');
    r.player.x += 5;
    const moved = { x: r.player.x, z: r.player.z };
    r.steps(1);
    expect(r.sys.seated).toBe(false);
    near(r.player, moved.x, moved.z);
  });
});

/** A rig on DAY3 driven into the north gate: she jams. */
function jammed(): Rig {
  const r = rig({ flags: { 'm.drivelesson': 2 } });
  r.use('drive');
  put(r.sys, { x: 0, z: -66.2, yaw: 0, speed: 7 });
  for (let i = 0; i < 30 && r.sys.jammed === null; i++) r.steps(1, keys({ forward: 1 }));
  return r;
}

const EAST: [number, number, number] = [73, 0, -Math.PI / 2];
const SOUTH: [number, number, number] = [0, 73, 0];

describe('the gate trap (Review Focus 4)', () => {
  test('the jam: wedged in the gate, you on the maze side, the base barred', () => {
    const r = jammed();
    expect(r.sys.jammed).toBe('N');
    const j = jamPose('N');
    near(r.sys.pose, j.x, j.z);
    expect(r.sys.pose.yaw).toBeCloseTo(j.yaw, 9);
    expect(r.sys.pose.speed).toBe(0);
    expect(r.sys.mode).toBe('parked');
    near(r.player, 0, -73);
    expect(r.player.yaw).toBeCloseTo(Math.PI, 9);
    expect(r.host.notify).toHaveBeenCalledWith(JAMMED('N'));
    expect(r.sys.barred).toBe(true);
    expect(r.host.touch.setDriving).toHaveBeenLastCalledWith(false);
  });

  test('her own gateway is plugged', () => {
    const r = jammed();
    for (const x of [1.5, 0, -1.5]) {
      r.standAt(x, -73, Math.PI);
      const path = r.walk(90, keys({ forward: 1 }));
      for (const p of path) expect(p.z).toBeLessThanOrEqual(-70);
      expect(Math.max(...path.map((p) => p.z))).toBeGreaterThan(-72.6); // up against her nose
    }
  });

  test('no way back in: every gate refuses the walk, nothing frees her, and a jump is not a walk', () => {
    const r = jammed();
    (r.host.notify as ReturnType<typeof vi.fn>).mockClear();
    r.standAt(...EAST);
    const east = r.walk(90, keys({ forward: 1 }));
    for (const p of east) expect(p.x).toBeGreaterThan(70);
    expect(Math.min(...east.map((p) => p.x))).toBeLessThan(70.3); // up to the edge, and no further
    expect(toasts(r, BARRED)).toBe(1);
    expect(r.sys.anchors(r.tp)).toEqual([]);
    r.standAt(...SOUTH);
    const south = r.walk(90, keys({ forward: 1 }));
    for (const p of south) expect(p.z).toBeGreaterThan(70);
    expect(Math.min(...south.map((p) => p.z))).toBeLessThan(70.3);
    expect(r.sys.anchors(r.tp)).toEqual([]);
    expect(r.sys.jammed).toBe('N');
    near(r.sys.pose, jamPose('N').x, jamPose('N').z);
    r.standAt(...EAST);
    r.player.x = 60;
    r.steps(1);
    near(r.player, 60, 0);
  });

  test('the gates close on her: dragged in from inside, and you are still barred out', () => {
    const r = jammed();
    r.setTp(at(3, 'dusk', 46));
    r.steps(1);
    near(r.sys.pose, TRUCK_HOME.x, TRUCK_HOME.z);
    expect(r.sys.jammed).toBeNull();
    expect(r.host.notify).toHaveBeenCalledWith(CLOSING_OUT);
    expect(r.sys.barred).toBe(true);
    r.standAt(...EAST);
    for (const p of r.walk(90, keys({ forward: 1 }))) expect(p.x).toBeGreaterThan(70);
  });

  test('night kills you, once, from t 20', () => {
    const r = jammed();
    r.setTp(at(3, 'night', 19));
    r.steps(1);
    expect(r.host.die).not.toHaveBeenCalled();
    r.setTp(at(3, 'night', 20));
    r.steps(1);
    expect(r.host.die).toHaveBeenCalledTimes(1);
    r.steps(5);
    expect(r.host.die).toHaveBeenCalledTimes(1);
  });

  test('inside after a jump, night never kills you', () => {
    const r = jammed();
    r.standAt(...EAST);
    r.player.x = 60;
    r.steps(1);
    r.setTp(at(3, 'night', 25));
    r.steps(10);
    expect(r.host.die).not.toHaveBeenCalled();
  });

  test('the way out is the reload: a new system has her home and every gate open', () => {
    const r = jammed();
    const again = new TruckSystem(r.host);
    expect(again.jammed).toBeNull();
    expect(again.barred).toBe(false);
    expect(again.pose).toEqual({ ...TRUCK_HOME, speed: 0 });
    r.player.x = 73;
    r.player.z = 0;
    r.player.yaw = -Math.PI / 2;
    again.step(r.frame());
    for (let i = 0; i < 90; i++) {
      stepPlayer(r.player, keys({ forward: 1 }), r.host.boxes(), DT);
      again.step(r.frame(keys({ forward: 1 })));
    }
    expect(r.player.x).toBeLessThan(70);
  });

  test('dawn puts her home and lifts the bar', () => {
    const r = jammed();
    r.sys.onDawn(3);
    expect(r.sys.pose).toEqual({ ...TRUCK_HOME, speed: 0 });
    expect(r.sys.jammed).toBeNull();
    expect(r.sys.barred).toBe(false);
  });
});

describe('the base keeps her', () => {
  test('the gates closing drag a near truck home, and leave one 9 m out', () => {
    const r = rig();
    put(r.sys, { x: 0, z: -63, yaw: 0 });
    r.setTp(at(3, 'dusk', 45));
    r.steps(1);
    near(r.sys.pose, TRUCK_HOME.x, TRUCK_HOME.z);
    expect(r.host.notify).toHaveBeenCalledWith(CLOSING);
    const s = rig();
    put(s.sys, { x: 0, z: -61, yaw: 0 });
    s.setTp(at(3, 'dusk', 45));
    s.steps(1);
    near(s.sys.pose, 0, -61);
  });

  test('reversing never takes her out of the base', () => {
    const r = rig({ flags: { 'm.drivelesson': 2 } });
    r.use('drive');
    put(r.sys, { x: 0, z: -64, yaw: Math.PI, speed: -3 });
    r.steps(60, keys({ forward: -1 }));
    expect(r.sys.pose.z - 3).toBeGreaterThanOrEqual(-70 - 1e-9);
    expect(r.sys.jammed).toBeNull();
  });
});

describe("Lio's rides", () => {
  test('Lio never jams: he stops short of the gate and says so once', () => {
    const r = rig({ flags: { 'm.truck': 2 }, poses: [LIO_HERE()] });
    r.use('ride');
    expect(r.sys.mode).toBe('riding');
    put(r.sys, { x: 0, z: -40, yaw: 0 });
    r.player.yaw = 0;
    r.steps(450, keys({ forward: 1 }));
    const nose = r.sys.pose.z - 3;
    expect(nose).toBeGreaterThan(-64.5);
    expect(nose).toBeLessThan(-62);
    expect(r.sys.pose.speed).toBe(0);
    expect(r.sys.jammed).toBeNull();
    expect(said(r, LIO_GATE)).toBe(1);
  });

  test('Lio steers where you look', () => {
    const r = rig({ flags: { 'm.truck': 2 }, poses: [LIO_HERE()] });
    r.use('ride');
    r.player.yaw = -0.5;
    r.steps(90, keys({ forward: 1 }));
    expect(Math.abs(wrapAngle(-0.5 - r.sys.pose.yaw))).toBeLessThan(0.05);
    expect(r.player.yaw).toBe(-0.5);
  });

  test('the ride: beside Lio, the flag, dusk ends it, and Lio stands by his door till unseen', () => {
    const r = rig({ flags: { 'm.truck': 3 }, poses: [LIO_HERE()], tp: at(4, 'day', 100) });
    r.use('ride');
    near(r.player, -31.5, 42.6);
    expect(r.stage).toHaveBeenLastCalledWith('drive', [
      { id: 'lio', x: expect.closeTo(-32.5, 9), z: expect.closeTo(42.6, 9), yaw: 0, motion: 'sit', hidden: true },
    ]);
    expect(r.people.story.flags['rode.lio']).toBe(4);
    expect(said(r, LIO_RIDE)).toBe(1);
    r.setTp(at(4, 'dusk', 5));
    r.steps(1);
    expect(said(r, LIO_DUSK)).toBe(1);
    expect(r.sys.seated).toBe(false);
    near(r.player, -30, 42.6);
    expect(r.stage).toHaveBeenLastCalledWith('drive', [
      { id: 'lio', x: expect.closeTo(-34, 9), z: expect.closeTo(42.6, 9), yaw: expect.closeTo(Math.PI / 2, 9), motion: 'idle' },
    ]);
    r.steps(1);
    expect(r.stage).toHaveBeenLastCalledWith('drive', null);
  });

  test('Lio stays by the door while he is seen', () => {
    const r = rig({ flags: { 'm.truck': 3 }, poses: [LIO_HERE()], tp: at(4, 'day', 100) });
    r.use('ride');
    r.use('out');
    r.seen.add('lio');
    r.steps(3);
    expect(lastCall(r.stage)?.[1]).not.toBeNull();
    r.seen.delete('lio');
    r.steps(1);
    expect(r.stage).toHaveBeenLastCalledWith('drive', null);
  });
});

describe('people stop her', () => {
  test('Cass in front: you stop short, once; backing away is never stopped', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 }, poses: [pose('cass', -32, 40.8)] });
    r.use('drive');
    r.steps(30, keys({ forward: 1 }));
    expect(r.sys.pose.z).toBe(44);
    expect(r.sys.pose.speed).toBe(0);
    expect(toasts(r, 'You stop short of Cass.')).toBe(1);
    r.steps(10, keys({ forward: -1 }));
    expect(r.sys.pose.z).toBeGreaterThan(44);
  });
});

describe('the ram and the lure (Review Focus 5)', () => {
  test('the ram at 2.5 m/s or more, ahead going forward and behind reversing', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 } });
    r.use('drive');
    put(r.sys, { ...TRUCK_HOME, speed: 3 });
    r.steps(1, keys({ forward: 1 }));
    expect(r.host.ram).toHaveBeenCalledTimes(1);
    expect(r.host.ram).toHaveBeenLastCalledWith(-32, expect.closeTo(r.sys.pose.z - 1.6, 9), 1.6);
    const s = rig({ flags: { 'm.drivelesson': 3 } });
    s.use('drive');
    put(s.sys, { ...TRUCK_HOME, speed: 2 });
    s.steps(1, keys({ forward: 1 }));
    expect(s.host.ram).not.toHaveBeenCalled();
    const b = rig({ flags: { 'm.drivelesson': 3 } });
    b.use('drive');
    put(b.sys, { ...TRUCK_HOME, speed: -3 });
    b.steps(1, keys({ forward: -1 }));
    expect(b.host.ram).toHaveBeenLastCalledWith(-32, expect.closeTo(b.sys.pose.z + 1.6, 9), 1.6);
  });

  test('the lure: at night while seated, every 6 s at the nearest gate, from the first step', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 }, tp: at(3, 'night', 10) });
    r.use('drive');
    r.steps(60);
    expect(r.host.lure).toHaveBeenCalledTimes(1);
    expect(r.host.lure).toHaveBeenCalledWith(0, 72, 60);
    r.steps(150);
    expect(r.host.lure).toHaveBeenCalledTimes(2);
    const d = rig({ flags: { 'm.drivelesson': 3 } });
    d.use('drive');
    d.steps(210);
    expect(d.host.lure).not.toHaveBeenCalled();
  });
});

describe('the lesson', () => {
  const lessonRig = (): Rig => {
    const r = rig({ flags: { 'm.truck': 2, 'rode.lio': 2 }, poses: [LIO_HERE()] });
    expect(missionStatus('drivelesson', r.people.story.flags, 3)).toBe('open');
    r.use('lesson');
    return r;
  };

  test('the posts in order, then back to the bay: passed', () => {
    const r = lessonRig();
    expect(r.sys.mode).toBe('lesson');
    expect(r.sys.view.posts.visible).toBe(true);
    expect(said(r, LIO_LESSON)).toBe(1);
    put(r.sys, { x: 30, z: 0, yaw: 0 });
    r.steps(1);
    expect(r.sys.lessonNext).toBe(0);
    const want = ['Post 1 of 3.', 'Post 2 of 3.', POST_DONE(3)];
    ([[0, 33], [30, 2], [2, -30]] as const).forEach(([x, z], i) => {
      put(r.sys, { x, z, yaw: 0 });
      r.steps(1);
      expect(r.sys.lessonNext).toBe(i + 1);
      expect(r.host.notify).toHaveBeenLastCalledWith(want[i]);
    });
    const trust = r.people.trust.lio;
    put(r.sys, { x: -32, z: 45, yaw: 0 });
    r.steps(1);
    expect(r.people.story.flags['m.drivelesson']).toBe(3);
    expect(r.people.trust.lio).toBe(trust + 10);
    expect(said(r, LIO_PASS)).toBe(1);
    expect(r.host.notify).toHaveBeenCalledWith(YOU_DRIVE);
    expect(r.sys.seated).toBe(false);
    expect(said(r, LIO_AGAIN)).toBe(0);
    r.sys.draw(0);
    expect(r.sys.view.posts.visible).toBe(false);
  });

  test('getting out mid-lesson is no pass', () => {
    const r = lessonRig();
    r.use('out');
    expect(r.people.story.flags['m.drivelesson']).toBeUndefined();
    expect(said(r, LIO_AGAIN)).toBe(1);
  });
});

describe('the camera and the look', () => {
  test('the chase camera while seated, none parked', () => {
    const r = rig({ flags: { 'm.drivelesson': 3 } });
    expect(r.sys.camera()).toBeNull();
    r.use('drive');
    r.player.pitch = 0.2;
    expect(r.sys.camera()).toEqual(chaseCam(r.sys.pose, r.player.yaw, r.player.pitch, r.host.boxes()));
  });

  test('fixed the morning after, with a windscreen that never glows; dispose takes her out', () => {
    const r = rig({ flags: { 'm.truck': 3 }, tp: at(4, 'day', 100) });
    expect(r.sys.view.body.getObjectByName('truck:glass')).toBeUndefined();
    r.sys.draw(0);
    const glass = r.sys.view.body.getObjectByName('truck:glass') as THREE.Mesh | undefined;
    expect(glass).toBeDefined();
    expect((glass!.material as THREE.MeshStandardMaterial).emissive.getHex()).toBe(0);
    expect(r.host.scene.getObjectByName('truck')).toBeDefined();
    r.sys.dispose();
    expect(r.host.scene.getObjectByName('truck')).toBeUndefined();
  });
});

describe("her job: the wreck's haul (SP-7; spec 11.2)", () => {
  const WRECK = at(7, 'day', 100);
  const LOAD = { kind: 'truck', act: 'load', prompt: "Load the wreck's crates onto the truck", verb: 'Load' } as const;
  const UNLOAD = { kind: 'truck', act: 'unload', prompt: 'Unload the crates at the store', verb: 'Unload' } as const;
  const OUT = { kind: 'truck', act: 'out', prompt: 'Get out', verb: 'Get out' } as const;
  /** A stop by the crates and one by the store, clear of every building, each within HAUL_NEAR of its place and facing it. */
  const BY_CRATES: TruckPose = { x: HAUL_CRATES.x + 3, z: HAUL_CRATES.z + 8, yaw: 0 };
  const BY_STORE: TruckPose = { x: HAUL_STORE.x + 2, z: HAUL_STORE.z + 8, yaw: 0 };
  /** A wreck day with her mended on day 3 and the wreck's stores in; `more` flags on top (the lesson passed). */
  const wreck = (more: Record<string, number> = {}, poses: NpcPose[] = [LIO_HERE()]) => {
    const r = rig({ flags: { 'm.truck': 3, ...more }, poses, tp: WRECK });
    expect(wreckArrive(r.people, 7)).toBe(true);
    return r;
  };
  const aim = (r: Rig) => findInteraction(r.player, W, newRun(), r.tp, r.sys.anchors(r.tp));

  test('beside Lio: at the crates Use loads them from the seat, at the store Use unloads them, and nobody gets out for either', () => {
    const r = wreck();
    const stores = { ...r.people.stores }, trust = { ...r.people.trust };
    expect(Math.hypot(BY_CRATES.x - HAUL_CRATES.x, BY_CRATES.z - HAUL_CRATES.z)).toBeLessThanOrEqual(HAUL_NEAR);
    r.use('ride');
    // In her bay, far from the crates: the seat offers only the way out.
    expect(aim(r)).toEqual(OUT);
    put(r.sys, BY_CRATES);
    r.steps(1);
    expect(r.sys.anchors(r.tp).map((a) => [a.target, a.priority])).toEqual([[OUT, 10], [LOAD, 11]]);
    expect(r.sys.anchors(r.tp)[1]).toMatchObject({ x: HAUL_CRATES.x, z: HAUL_CRATES.z });
    // Looking at the crates the seat offers the load; looking away, the way out as ever.
    r.player.yaw = Math.PI;
    expect(aim(r)).toEqual(OUT);
    r.player.yaw = 0;
    expect(aim(r)).toEqual(LOAD);
    expect(r.sys.use(aim(r)!, r.frame())).toBe(true);
    expect(r.people.story.flags[HAUL_LOADED]).toBe(7);
    expect(toasts(r, HAUL_LOADED_TOAST)).toBe(1);
    expect(r.sys.mode).toBe('riding'); // Lio's drive goes on
    expect(aim(r)).toEqual(OUT); // loaded: nothing more to do here
    put(r.sys, BY_STORE);
    r.steps(1);
    expect(aim(r)).toEqual(UNLOAD);
    expect(r.sys.use(aim(r)!, r.frame())).toBe(true);
    expect(r.people.story.flags[HAUL_IN]).toBe(7);
    expect(toasts(r, HAUL_DONE_TOAST(['Lio', 'Rook']))).toBe(1);
    expect(r.people.stores).toEqual({ ...stores, seeds: stores.seeds + 1, cloth: stores.cloth + 1, herbs: stores.herbs + 1 });
    expect(r.people.trust).toEqual({ ...trust, lio: trust.lio + 10, rook: trust.rook + 10 });
    expect(r.sys.mode).toBe('riding');
    expect(aim(r)).toEqual(OUT);
    // A Use that comes late (the prompt's own frame) does nothing twice.
    expect(r.sys.use(UNLOAD, r.frame())).toBe(true);
    expect(toasts(r, HAUL_DONE_TOAST(['Lio', 'Rook']))).toBe(1);
    expect(r.people.stores.seeds).toBe(stores.seeds + 1);
  });

  test('on foot, with her parked by them: the Use is at the crates, then at the store, ahead of her cab', () => {
    const r = wreck({ 'm.drivelesson': 4 }, []);
    put(r.sys, BY_CRATES);
    // Out of reach of the crates: only her cab's.
    r.standAt(BY_CRATES.x - 2, BY_CRATES.z - 1.4, Math.PI / 2);
    expect(aim(r)).toMatchObject({ act: 'drive' });
    expect(r.sys.anchors(r.tp).at(-1)).toEqual({ x: HAUL_CRATES.x, z: HAUL_CRATES.z, reach: HAUL_REACH, priority: 2, target: LOAD });
    r.standAt(HAUL_CRATES.x, HAUL_CRATES.z + 2, 0); // facing the crates, two metres off
    expect(aim(r)).toEqual(LOAD);
    r.sys.use(aim(r)!, r.frame());
    expect(r.people.story.flags[HAUL_LOADED]).toBe(7);
    expect(aim(r)).toBeNull();
    put(r.sys, BY_STORE);
    r.standAt(HAUL_STORE.x + 2, HAUL_STORE.z, -Math.PI / 2); // facing the store, two metres off
    expect(aim(r)).toEqual(UNLOAD);
    r.sys.use(aim(r)!, r.frame());
    expect(r.people.story.flags[HAUL_IN]).toBe(7);
    expect(toasts(r, 'The crates are in the store, with one more of each thing than hands could carry. Lio and Rook are glad of it.')).toBe(1);
    expect(HAUL_DONE_TOAST(['Rook'])).toBe('The crates are in the store, with one more of each thing than hands could carry. Rook is glad of it.');
    expect(HAUL_DONE_TOAST([])).toBe('The crates are in the store, with one more of each thing than hands could carry.');
    expect(r.sys.anchors(r.tp).some((a) => a.target.kind === 'truck' && (a.target.act === 'load' || a.target.act === 'unload'))).toBe(false);
  });

  test('no Use for it with her away from the crates, at dusk, on a day with no wreck, or wedged in a gate', () => {
    const hauls = (r: Rig): boolean => r.sys.anchors(r.tp).some((a) => a.target.kind === 'truck' && (a.target.act === 'load' || a.target.act === 'unload'));
    const r = wreck({ 'm.drivelesson': 4 }, []);
    expect(hauls(r)).toBe(false); // in her bay
    put(r.sys, BY_CRATES);
    expect(hauls(r)).toBe(true);
    r.setTp(at(7, 'dusk', 1));
    expect(hauls(r)).toBe(false);
    expect(r.sys.use(LOAD, r.frame())).toBe(true);
    expect(r.people.story.flags[HAUL_LOADED]).toBeUndefined();
    r.setTp(at(8, 'day', 100));
    expect(hauls(r)).toBe(false);
    r.setTp(WRECK);
    r.sys.jammed = 'N';
    expect(r.sys.anchors(r.tp)).toEqual([]);
  });
});

describe('GM-13: where you stood last is kept in place', () => {
  const lastOf = (sys: TruckSystem): { x: number; z: number } | null => (sys as unknown as { last: { x: number; z: number } | null }).last;

  test('a step makes no new object for it, parked or seated: one is made at the first step, and each step after writes its two fields', () => {
    const r = rig({ flags: { 'm.drivelesson': 2 } });
    expect(lastOf(r.sys)).toBeNull(); // nowhere yet: the bar and the keep-out have nothing to put you back to
    r.steps(1);
    const kept = lastOf(r.sys)!;
    expect(kept).toEqual({ x: -20, z: 20 });
    const stood: ({ x: number; z: number } | null)[] = [];
    for (const [x, z] of [[-18, 21], [-16, 22], [-14, 23]] as const) {
      r.player.x = x;
      r.player.z = z;
      r.steps(1);
      stood.push(lastOf(r.sys));
      expect(kept).toEqual({ x, z });
    }
    // Seated, with her under way: the seat's place, in the same object.
    r.use('drive');
    const seat = lastOf(r.sys);
    for (let i = 0; i < 30; i++) {
      r.steps(1, keys({ forward: 1 }));
      stood.push(lastOf(r.sys));
    }
    expect(r.sys.pose.speed).toBeGreaterThan(0);
    expect(stood.slice(0, 3).every((l) => l === kept)).toBe(true);
    expect(stood.slice(3).every((l) => l === seat)).toBe(true);
    expect(seat).toEqual({ x: r.player.x, z: r.player.z });
  });
});
