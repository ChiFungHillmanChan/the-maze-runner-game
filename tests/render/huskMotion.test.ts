import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  ankleAt, blendWeight, clampPose, copyPose, crossfade, cycleLength, fingertipAt, huskPose, huskPoseRaw, newPose, P, packPose, POSE_KEYS,
  POSE_LEN, POSE_LIMITS, RIG, RISE_HANDS, STATES, type MotionState, type Pose, type PoseKey, type Vec,
} from '../../src/render/husk/pure/motion';
import {
  DROP_GAME, DROP_REMAP, HuskMotion, remapTime, SPOT_GAME, SPOT_REMAP, stateClock, stateLength, TURN_REACH,
} from '../../src/render/husk/pure/motionDriver';

const MOCKUP = 'docs/superpowers/specs/2026-11-29-husk-motion/mockup-motion.html';
const ALL = Object.keys(STATES) as MotionState[];
const SEEDS = [0.3, 3.71];
/** The channels in radians (the rest are metres or 0..1). */
const RAD: readonly PoseKey[] = POSE_KEYS.filter((k) => k !== 'bob' && k !== 'fwd' && k !== 'crack' && k !== 'sink');

type Fn = (...a: unknown[]) => unknown;
interface Mockup {
  huskPose: (state: string, t: number, gait: number, speed: number, seed: number, out: object) => Pose;
  huskPoseRaw: Fn; fingertipAt: (o: object, s: number, out: number[]) => number[]; cycleLength: (s: string, v: number) => number;
  crossfade: (a: object, b: object, w: number, out: object) => Pose; blendWeight: (t: number, d: number) => number;
  copyPose: (a: object, out: object) => Pose; newPose: () => Pose;
  STATES: unknown; RIG: unknown; POSE_LIMITS: unknown; RISE_HANDS: unknown; POSE_KEYS: string[];
}
const html = readFileSync(MOCKUP, 'utf8');
/** The mockup's POSE section, run as the page runs it. */
function loadMockup(): Mockup {
  const from = html.indexOf('// ---- POSE: port target'), to = html.indexOf('// ---- END POSE');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  return new Function(`${html.slice(from, to)}
return { huskPose, huskPoseRaw, fingertipAt, cycleLength, crossfade, blendWeight, copyPose, newPose, STATES, RIG, POSE_LIMITS, RISE_HANDS, POSE_KEYS };`)() as Mockup;
}
const M = loadMockup();

/** The largest gap between two poses over the given channels. */
function gap(a: Pose, b: Pose, keys: readonly PoseKey[] = POSE_KEYS): number {
  let g = 0;
  for (const k of keys) g = Math.max(g, Math.abs(a[k] - b[k]));
  return g;
}

describe('parity with the mockup', () => {
  test('the tables are the mockup\'s, number for number', () => {
    expect(POSE_KEYS).toEqual(M.POSE_KEYS);
    expect(RIG).toEqual(M.RIG);
    expect(POSE_LIMITS).toEqual(M.POSE_LIMITS);
    expect(STATES).toEqual(M.STATES);
    expect(RISE_HANDS).toEqual(M.RISE_HANDS);
    for (const s of ALL) for (const v of [0, 1, 2.5, 5.5, -3]) expect(cycleLength(s, v)).toBe(M.cycleLength(s, v));
    expect(Object.keys(RIG)).toEqual(['hipY', 'hipX', 'thigh', 'shin', 'ankleY', 'legReach', 'waistUp', 'shoulderUp', 'neckUp',
      'shoulderX', 'shoulderBack', 'armOut', 'upper', 'fore', 'upperRest', 'foreRest', 'headRest', 'bury']);
  });

  test('every state, over t, gait 0..3 cycles, speeds 0, 1, 2.5, 5.5 and seeds 0.3, 3.71: all 20 channels within 1e-9', () => {
    const ours = newPose(), theirs = M.newPose(), tipA = [0, 0, 0], tipB = [0, 0, 0];
    let worst = 0, where = '', n = 0;
    for (const state of ALL) {
      const dur = STATES[state].dur, len = dur > 0 ? dur : 8, steps = dur > 0 ? 80 : 100;
      for (let i = 0; i <= steps; i++) {
        const t = (len * i) / steps;
        for (let j = 0; j <= 30; j++) {
          const gait = j * 0.1;
          for (const speed of [0, 1, 2.5, 5.5]) for (const seed of SEEDS) {
            huskPose(state, t, gait, speed, seed, ours);
            M.huskPose(state, t, gait, speed, seed, theirs);
            n++;
            for (const k of POSE_KEYS) {
              const d = Math.abs(ours[k] - theirs[k]);
              if (!(d <= worst)) { worst = d; where = `${state} t ${t} gait ${gait} v ${speed} seed ${seed} ${k}`; }
            }
            for (const s of [-1, 1]) {
              fingertipAt(ours, s, tipA);
              M.fingertipAt(theirs, s, tipB);
              for (let c = 0; c < 3; c++) {
                const d = Math.abs(tipA[c] - tipB[c]);
                if (!(d <= worst)) { worst = d; where = `${state} t ${t} gait ${gait} v ${speed} seed ${seed} fingertip ${s} ${c}`; }
              }
            }
          }
        }
      }
    }
    expect(n).toBeGreaterThan(300_000);
    expect(worst, where).toBeLessThanOrEqual(1e-9);
  });

  test('crossfade and blendWeight are the mockup\'s', () => {
    const a = huskPose('patrol', 1.3, 0.4, 2.5, 0.3, newPose()), b = huskPose('chase', 0.7, 1.9, 5.5, 0.3, newPose());
    for (const w of [0, 0.25, 0.5, 0.9, 1]) expect(crossfade(a, b, w, newPose())).toEqual(M.crossfade(a, b, w, M.newPose()));
    for (const [t, d] of [[0, 0.25], [0.1, 0.25], [0.3, 0.25], [0.2, 0], [-1, 0.4]]) expect(blendWeight(t, d)).toBe(M.blendWeight(t, d));
  });
});

describe('the pose stays in bounds', () => {
  test('unclamped, every channel is finite and inside POSE_LIMITS over a dense sweep of every state, speed and seed', () => {
    const o = newPose();
    let bad = '';
    for (const state of ALL) {
      const dur = STATES[state].dur, len = dur > 0 ? dur + 0.5 : 8;
      for (const speed of [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5.5]) for (const seed of SEEDS) {
        for (let t = 0; t <= len; t += 1 / 120) {
          huskPoseRaw(state, t, (t * speed) / cycleLength(state, speed) + 0.37 * seed, speed, seed, o);
          for (const k of POSE_KEYS) {
            const v = o[k], [lo, hi] = POSE_LIMITS[k];
            if (!Number.isFinite(v) || v < lo || v > hi) bad ||= `${state} t ${t.toFixed(3)} v ${speed} seed ${seed}: ${k} ${v}`;
          }
        }
      }
    }
    expect(bad).toBe('');
  });

  test('clamped, a channel out of bounds or not finite comes back inside', () => {
    const o = huskPose('patrol', 0, 0, 0, 0.3, newPose());
    for (const k of POSE_KEYS) {
      const [lo, hi] = POSE_LIMITS[k];
      expect(o[k]).toBeGreaterThanOrEqual(lo);
      expect(o[k]).toBeLessThanOrEqual(hi);
    }
  });

  test('clampPose, copyPose and crossfade, written field by field, each cover every one of the 20 channels', () => {
    // They name each channel rather than loop over POSE_KEYS (a computed-key write boxes each double in V8), so a channel
    // added to the Pose and missed in one of them fails here.
    const ramp = (base: number): Pose => {
      const o = newPose();
      POSE_KEYS.forEach((k, i) => (o[k] = base + i * 0.01));
      return o;
    };
    for (const k of POSE_KEYS) {
      const [lo, hi] = POSE_LIMITS[k], mid = (lo + hi) / 2;
      for (const [v, want] of [[hi + 1, hi], [lo - 1, lo], [NaN, 0], [Infinity, 0], [-Infinity, 0], [mid, mid]] as const) {
        const o = newPose();
        for (const j of POSE_KEYS) o[j] = (POSE_LIMITS[j][0] + POSE_LIMITS[j][1]) / 2;
        o[k] = v;
        const before = { ...o };
        clampPose(o);
        for (const j of POSE_KEYS) expect(o[j], `${k} = ${v}: ${j}`).toBe(j === k ? want : before[j]);
      }
    }
    const a = ramp(0.1), b = ramp(0.6);
    expect(copyPose(a, newPose())).toEqual(a);
    const mixed = crossfade(a, b, 0.25, newPose());
    for (const k of POSE_KEYS) expect(mixed[k], k).toBeCloseTo(a[k] + (b[k] - a[k]) * 0.25, 12);
  });
});

describe('planted contacts: nothing skates', () => {
  /** Runs `state` at v m/s, 60 fps, through the driver, and gives each limb's worst slip over the frames it is down. */
  function slips(state: MotionState, v: number, seed: number, at: (p: Pose, s: number, out: Vec) => Vec, groundY: number) {
    const m = new HuskMotion(seed), dt = 1 / 60, a = [0, 0, 0], b = [0, 0, 0], worst = [0, 0], down = [0, 0];
    m.play(state, true);
    for (let f = 0; f < 60; f++) m.update(dt, v * dt, 0); // up to speed in its stride
    for (let f = 0; f < 240; f++) {
      const before = [at(m.pose, -1, [0, 0, 0]), at(m.pose, 1, [0, 0, 0])];
      m.update(dt, v * dt, 0);
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        a[0] = before[i][0]; a[1] = before[i][1];
        at(m.pose, s, b);
        if (Math.abs(a[1] - groundY) < 1e-4 && Math.abs(b[1] - groundY) < 1e-4) {
          down[i]++;
          worst[i] = Math.max(worst[i], Math.abs(b[0] - a[0] + v * dt));
        }
      }
    }
    return { worst, down };
  }

  test.each([2.5, 2.0])('patrol at %s m/s: a planted foot\'s ankle moves back by exactly the distance moved', (v) => {
    for (const seed of SEEDS) {
      const { worst, down } = slips('patrol', v, seed, ankleAt, RIG.ankleY);
      expect(down[0]).toBeGreaterThan(80);
      expect(down[1]).toBeGreaterThan(80);
      expect(Math.max(...worst)).toBeLessThan(1e-3);
    }
  });

  test('chase at 5.5 m/s: a planted hand\'s fingertips, and a planted foot\'s ankle, move back by the distance moved', () => {
    for (const seed of SEEDS) {
      const hands = slips('chase', 5.5, seed, fingertipAt, 0);
      expect(hands.down[0]).toBeGreaterThan(60);
      expect(hands.down[1]).toBeGreaterThan(60);
      expect(Math.max(...hands.worst)).toBeLessThan(1e-3);
      const feet = slips('chase', 5.5, seed, ankleAt, RIG.ankleY);
      expect(feet.down[0]).toBeGreaterThan(60);
      expect(Math.max(...feet.worst)).toBeLessThan(1e-3);
    }
  });

  test('ankleAt is legIK\'s inverse: a standing pose puts both ankles at RIG.ankleY, sunk with the body', () => {
    const o = huskPose('spot', 0.5, 0, 0, 0.3, newPose()), out = [0, 0, 0];
    expect(ankleAt(o, -1, out)[0]).toBeCloseTo(0.12, 9);
    expect(out[1]).toBeCloseTo(RIG.ankleY, 9);
    expect(ankleAt(o, 1, out)[0]).toBeCloseTo(-0.1, 9);
    expect(out[1]).toBeCloseTo(RIG.ankleY, 9);
    expect(out[2]).toBeCloseTo(RIG.hipX, 9);
    const sunk = huskPose('sink', 3.0, 0, 0, 0.3, newPose());
    expect(ankleAt(sunk, -1, out)[1]).toBeCloseTo(RIG.ankleY - sunk.sink * RIG.bury, 9);
  });
});

describe('the packed pose', () => {
  test('P holds each channel\'s index in POSE_KEYS order, and packPose writes them there from an offset', () => {
    expect(POSE_KEYS.length).toBe(POSE_LEN);
    POSE_KEYS.forEach((k, i) => expect(P[k]).toBe(i));
    expect(Object.keys(P)).toEqual([...POSE_KEYS]);
    const o = huskPose('chase', 0.4, 0.3, 5.5, 3.71, newPose()), buf = new Float32Array(POSE_LEN * 3);
    expect(packPose(o, buf, POSE_LEN)).toBe(buf);
    for (const k of POSE_KEYS) expect(buf[POSE_LEN + P[k]]).toBe(Math.fround(o[k]));
    expect(buf[0]).toBe(0);
    expect(buf[2 * POSE_LEN]).toBe(0);
  });

  test('the driver rewrites its one packed array, and its one pose, every update', () => {
    const m = new HuskMotion(0.3), packed = m.packed, pose = m.pose;
    expect(packed.length).toBe(POSE_LEN);
    m.play('chase');
    for (let f = 0; f < 30; f++) {
      expect(m.update(1 / 60, 5.5 / 60, 0)).toBe(pose);
      expect(m.packed).toBe(packed);
      for (const k of POSE_KEYS) expect(packed[P[k]]).toBe(Math.fround(pose[k]));
    }
  });
});

describe('the driver', () => {
  /** Runs m for `secs` at fps, moving at v, and lists each state it enters with the time it did. */
  function run(m: HuskMotion, secs: number, fps: number, v = 0): [MotionState, number][] {
    const seen: [MotionState, number][] = [[m.state, 0]], dt = 1 / fps;
    for (let f = 1; f <= Math.round(secs * fps); f++) {
      m.update(dt, v * dt, 0);
      if (m.state !== seen[seen.length - 1][0]) seen.push([m.state, f * dt - m.t]);
    }
    return seen;
  }

  test('the stride clock advances by the distance moved over the stride\'s length, turning counted at 0.45 m a radian', () => {
    const m = new HuskMotion(0.3);
    let gait = 0;
    for (let f = 0; f < 200; f++) {
      const dt = 1 / 60 + (f % 7) * 0.001, moved = (f % 5) * 0.01, turned = f % 3 === 0 ? -0.05 : 0;
      const travel = moved + Math.abs(turned) * TURN_REACH;
      gait += travel / cycleLength('patrol', travel / dt);
      m.update(dt, moved, turned);
    }
    expect(m.gait).toBeCloseTo(gait, 12);
    m.update(0, 0.1, 0); // no time: speed 0, the stride still moves on
    expect(m.gait).toBeCloseTo(gait + 0.1 / cycleLength('patrol', 0), 12);
    m.update(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY); // nonsense from the sim moves nothing
    expect(m.gait).toBeCloseTo(gait + 0.1 / cycleLength('patrol', 0), 12);
    expect(POSE_KEYS.every((k) => Number.isFinite(m.pose[k]))).toBe(true);
  });

  test('one-shots chain on: spot, drop, chase; flush, stunned, patrol; rise, patrol (the mockup\'s lengths)', () => {
    const at = (s: MotionState, secs: number) => { const m = new HuskMotion(0.3, 'mockup'); m.play(s); return run(m, secs, 60); };
    const near = (seen: [MotionState, number][], want: [MotionState, number][]) => {
      expect(seen.map((x) => x[0])).toEqual(want.map((x) => x[0]));
      seen.forEach((x, i) => expect(x[1]).toBeCloseTo(want[i][1], 6));
    };
    near(at('spot', 3), [['spot', 0], ['drop', 2.0], ['chase', 2.45]]);
    near(at('flush', 4), [['flush', 0], ['stunned', 1.7], ['patrol', 3.6]]);
    near(at('rise', 3), [['rise', 0], ['patrol', 2.3]]);
    near(at('burn', 9), [['burn', 0], ['rise', 6.0], ['patrol', 8.3]]);
    near(at('sink', 6), [['sink', 0], ['rise', 3.6], ['patrol', 5.9]]);
    near(at('caught', 2), [['caught', 0], ['patrol', 1.7]]);
  });

  test.each([60, 144, 30, 23])('in the game, spot then drop then chase takes 1.2 s (at %s fps)', (fps) => {
    expect(SPOT_GAME).toBe(0.85);
    expect(DROP_GAME).toBe(0.35);
    expect(SPOT_GAME + DROP_GAME).toBeCloseTo(1.2, 12);
    const m = new HuskMotion(3.71);
    m.play('spot');
    const seen = run(m, 2, fps);
    expect(seen.map((x) => x[0])).toEqual(['spot', 'drop', 'chase']);
    expect(seen[1][1]).toBeCloseTo(SPOT_GAME, 9);
    expect(seen[2][1]).toBeCloseTo(1.2, 9);
  });

  test('a rise played at 2.3 / 2.0 chains on to patrol after 2.0 s, its clock running 1.15 times as fast', () => {
    const m = new HuskMotion(0.3);
    m.play('rise', true, 2.3 / 2.0);
    expect(stateLength('rise', 'game', 2.3 / 2.0)).toBeCloseTo(2.0, 12);
    m.update(1.0, 0, 0);
    expect(m.state).toBe('rise');
    expect(gap(m.pose, huskPose('rise', 1.15, 0, 0, 0.3, newPose()))).toBeLessThan(1e-12);
    const seen = run(m, 2, 60);
    expect(seen.map((x) => x[0])).toEqual(['rise', 'patrol']);
    expect(seen[1][1] + 1.0).toBeCloseTo(2.0, 9);
  });

  test('a crossfade cut mid-blend fades from where the pose stands: no joint moves more than 0.05 rad a frame', () => {
    for (const seed of SEEDS) {
      const m = new HuskMotion(seed), dt = 1 / 60;
      m.play('patrol', true);
      let worst = 0, last = { ...m.update(dt, 0, 0) };
      const go = (secs: number) => {
        for (let f = 0; f < Math.round(secs * 60); f++) { worst = Math.max(worst, gap(m.update(dt, 0, 0), last, RAD)); last = { ...m.pose }; }
      };
      go(0.5);
      m.play('sniff');
      go(1.2);
      m.play('investigate'); // 0.4 s blend
      go(0.2);
      // Cut halfway: a hand-over from investigate's own pose would leap; the frozen one does not.
      expect(gap(m.pose, huskPose('investigate', m.t, m.gait, 0, seed, newPose()), RAD)).toBeGreaterThan(0.2);
      m.play('patrol');
      go(0.2);
      m.play('search');
      m.play('patrol'); // cut on the frame it began
      go(1.0);
      expect(worst).toBeLessThan(0.05);
    }
  });

  test('the mockup\'s own driver (its setState, and the pose half of its step) gives the same pose every frame', () => {
    const from = html.indexOf('function setState(name, hard = false) {'), to = html.indexOf('\n}\n', from);
    expect(from).toBeGreaterThan(0);
    const fig = { state: 'patrol', t: 0, gait: 0, seed: 0.3 }, blend = { from: null as string | null, fromT: 0, frozen: false, t: 0, dur: 0 };
    const pose = M.newPose(), live = M.newPose(), fromPose = M.newPose();
    M.huskPose('patrol', 0, 0, 0, 0.3, pose);
    const setState = new Function('STATES', 'blend', 'copyPose', 'pose', 'fromPose', 'fig', 'enterState', 'updateCaption',
      `${html.slice(from, to + 2)}\nreturn setState;`)(M.STATES, blend, M.copyPose, pose, fromPose, fig, () => {}, () => {}) as (s: string, hard?: boolean) => void;
    /** The mockup's step, its pose lines only (no sim; v and w handed in; no chaining here). */
    const step = (dt: number, v: number, w: number) => {
      fig.t += dt;
      const vEq = Math.abs(v) + Math.abs(w) * 0.45;
      fig.gait += (vEq * dt) / M.cycleLength(fig.state, vEq);
      M.huskPose(fig.state, fig.t, fig.gait, vEq, fig.seed, live);
      blend.t += dt;
      if (blend.t < blend.dur) {
        if (!blend.frozen) M.huskPose(blend.from!, blend.fromT + blend.t, fig.gait, vEq, fig.seed, fromPose);
        M.crossfade(fromPose, live, M.blendWeight(blend.t, blend.dur), pose);
      } else M.copyPose(live, pose);
    };
    const m = new HuskMotion(0.3, 'mockup');
    const script: [number, MotionState | null, boolean, number, number][] = [
      // [frames, then play this (or nothing), hard, v, w]
      [40, 'investigate', false, 2.5, 0], [10, 'chase', false, 2.9, 0], [50, 'search', false, 5.5, 0.4], [130, 'flee', false, 0.8, 1.4],
      [20, 'sniff', true, 5.0, 0], [70, 'spot', false, 0, 0.3], [60, 'patrol', false, 0, 0], [45, 'caught', false, 2.2, 0], [30, null, false, 0, 0],
    ];
    let worst = 0;
    for (const [frames, next, hard, v, w] of script) {
      for (let f = 0; f < frames; f++) {
        const dt = 1 / 60 + ((f * 7) % 5) * 0.002;
        step(dt, v, w);
        m.update(dt, v * dt, w * dt);
        worst = Math.max(worst, gap(m.pose, pose));
      }
      if (next) { setState(next, hard); m.play(next, hard); }
    }
    expect(worst).toBeLessThan(1e-9);
  });
});

describe('the scream pause (game timing)', () => {
  test('the remaps rise and join up, start and end where the mockup\'s spot and drop do', () => {
    for (const [k, dur] of [[SPOT_REMAP, STATES.spot.dur], [DROP_REMAP, STATES.drop.dur]] as const) {
      for (let i = 1; i < k.length; i++) {
        expect(k[i][0]).toBeGreaterThan(k[i - 1][0]);
        expect(k[i][1]).toBeGreaterThan(k[i - 1][1]);
      }
      expect(k[0][0]).toBe(0);
      expect(k[k.length - 1][1]).toBe(dur);
      let slope = 0;
      for (let i = 1; i < k.length; i++) slope = Math.max(slope, (k[i][1] - k[i - 1][1]) / (k[i][0] - k[i - 1][0]));
      for (const [g, mk] of k) expect(remapTime(k, g)).toBeCloseTo(mk, 12);
      const end = k[k.length - 1][0], h = 1e-4;
      let prev = remapTime(k, 0);
      for (let t = h; t <= end + 0.1; t += h) {
        const x = remapTime(k, t);
        expect(x).toBeGreaterThan(prev);
        expect(x - prev).toBeLessThanOrEqual(slope * h * (1 + 1e-6));
        prev = x;
      }
    }
    expect(SPOT_REMAP[0]).toEqual([0, 0.2]);
    for (const [g, mk] of SPOT_REMAP) expect(stateClock('spot', g, 'game', 1)).toBeCloseTo(mk, 12);
    expect(stateClock('spot', 0.2, 'game', 2)).toBeCloseTo(remapTime(SPOT_REMAP, 0.4), 12);
    expect(stateClock('spot', 0.3, 'mockup', 1)).toBe(0.3);
    expect(stateClock('drop', 0.35, 'game', 1)).toBeCloseTo(0.45, 12);
    expect(stateLength('spot', 'mockup', 1)).toBe(2.0);
    expect(stateLength('spot', 'game', 1)).toBe(0.85);
  });

  test('no joint jumps more than 0.05 rad between 60 fps frames across the knots and the hand-overs', () => {
    const dt = 1 / 60;
    let worst = 0, where = '';
    for (const seed of SEEDS) for (const lead of [0, 0.25, 0.5, 0.75]) {
      const m = new HuskMotion(seed);
      m.play('patrol', true);
      for (let f = 0; f < 30; f++) m.update(dt, 0, 0);
      m.update(lead * dt, 0, 0); // shifts where the knots fall within a frame
      let last = { ...m.pose }, clock = 0;
      // Patrol -> spot, the knots, spot -> drop, drop -> chase, and the chase's first steps.
      const marks = [...SPOT_REMAP.map((k) => k[0]), SPOT_GAME + DROP_GAME];
      m.play('spot');
      let v = 0;
      for (let f = 0; f < 90; f++) {
        if (m.state === 'chase') v = Math.min(5.5, v + 6 * dt);
        const before = clock;
        m.update(dt, v * dt, 0);
        clock += dt;
        for (const at of marks) {
          if (before <= at + 1e-9 && clock + 1e-9 >= at) {
            const g = gap(m.pose, last, RAD);
            if (g > worst) { worst = g; where = `seed ${seed} lead ${lead} at ${at}`; }
          }
        }
        last = { ...m.pose };
      }
      expect(m.state).toBe('chase');
    }
    expect(worst, where).toBeLessThan(0.05);
  });

  test('a Husk the sim stops dead mid-stride as it spots fades out of its stride: no snap to feet together', () => {
    // The sim stops it the frame it spots (moved 0); the walk it fades from keeps the speed it had (W-C3 saw hipR jump
    // 0.63 rad in that first frame when the walk was posed at 0 m/s, standing).
    const dt = 1 / 60;
    for (const seed of SEEDS) for (const frames of [47, 53, 61, 70]) { // stops at four points of the stride
      const m = new HuskMotion(seed);
      let last = { ...m.pose }, walk = 0;
      for (let f = 0; f < frames; f++) {
        m.update(dt, CONFIG.HUSK.patrol * dt, 0);
        if (f > 25) walk = Math.max(walk, gap(m.pose, last, RAD)); // its own most in a frame, once in its stride
        last = { ...m.pose };
      }
      m.play('spot');
      for (let f = 0; f < 50; f++) {
        m.update(dt, 0, 0);
        const g = gap(m.pose, last, RAD);
        if (f === 0) expect(g, `seed ${seed} after ${frames} frames: the first frame`).toBeLessThan(0.05);
        expect(g, `seed ${seed} after ${frames} frames, frame ${f} of the spot`).toBeLessThanOrEqual(walk);
        last = { ...m.pose };
      }
    }
  });

  test('the scream trembles at the mockup\'s rate in the game, not the remap\'s 3 times that (above what 60 fps can show)', () => {
    /** neckZ's sign changes a second over the scream, its shake full on (0.02 * shake: spot's), sampled at 1 kHz. */
    const rate = (timing: 'game' | 'mockup', from: number, to: number): number => {
      const m = new HuskMotion(0.3, timing), h = 1 / 1000;
      m.play('spot', true);
      let t = 0, prev = 0, changes = 0;
      while (t < to - 1e-9) {
        m.update(h, 0, 0);
        t += h;
        if (t < from) continue;
        if (prev !== 0 && Math.sign(m.pose.neckZ) !== Math.sign(prev)) changes++;
        prev = m.pose.neckZ;
      }
      return changes / (to - from);
    };
    // The scream with its shake full on: mockup 1.3 to 2.0 s, which the game's remap plays from about 0.62 to 0.85 s.
    const game = rate('game', 0.62, SPOT_GAME), mockup = rate('mockup', 1.3, STATES.spot.dur);
    expect(mockup).toBeGreaterThan(20); // it trembles: about 17 Hz at its strongest
    expect(Math.abs(game - mockup) / mockup).toBeLessThan(0.25);
    expect(game).toBeLessThan(60); // a 30 Hz tremble's sign changes: what a 60 fps screen can show at most
  });
});

describe('nothing is allocated per call', () => {
  /** Every stretch between a file's markers, comments out. */
  const stretches = (file: string, open: string, close: string): string => {
    const src = readFileSync(file, 'utf8'), parts: string[] = [];
    for (let from = src.indexOf(open); from >= 0; from = src.indexOf(open, from + 1)) {
      const to = src.indexOf(close, from);
      expect(to).toBeGreaterThan(from);
      parts.push(src.slice(from, to));
    }
    expect(parts.length).toBeGreaterThan(0);
    return parts.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  };
  // The repo's scan (tests/render/husk/glow.test.ts): no new, closure, array or object literal, spread, string or
  // hypot; and, which it misses, a literal iterated (`of [-1, 1]`).
  const ALLOC = [
    /\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/,
    /\breturn\s*[[{]/, /[=(,:?]\s*\[/, /[=(,:?]\s*\{/, /\b(?:of|in)\s*[[{]/,
  ];
  const noAlloc = (code: string): void => {
    for (const re of ALLOC) expect(code).not.toMatch(re);
  };

  test('the scan catches each per-call allocation the mockup had, so a slip back to its form fails', () => {
    for (const site of ['for (const s of [-1, 1])', 'const smin = (p, q) =>', 'const look = (i) =>', 'const wrap = (a) =>', 'Math.hypot(df, dy)']) {
      expect(html, site).toContain(site);
      expect(ALLOC.some((re) => re.test(site)), site).toBe(true);
    }
  });

  test('motion.ts: everything between `// ---- per call` and `// ---- end of per call`, which holds every per-frame function', () => {
    const code = stretches('src/render/husk/pure/motion.ts', '// ---- per call', '// ---- end of per call');
    for (const name of ['function huskPose(', 'function huskPoseRaw(', 'function crossfade(', 'function blendWeight(', 'function copyPose(',
      'function cycleLength(', 'function fingertipAt(', 'function ankleAt(', 'function packPose(', 'function walk(', 'function crawl(',
      'function flush(', 'function headJerk(', 'function armIK(', 'function smin(', 'function headLook(', 'function wrapPi(']) {
      expect(code, name).toContain(name);
    }
    noAlloc(code);
  });

  test('motion.ts makes its scratch once, before the per-call code, and only newPose builds a pose', () => {
    const src = readFileSync('src/render/husk/pure/motion.ts', 'utf8');
    const per = src.indexOf('// ---- per call');
    expect(src.lastIndexOf('newPose()')).toBeLessThan(per);
  });

  test('motionDriver.ts: play, update and the clocks they read, between `// ---- the update path` markers', () => {
    const code = stretches('src/render/husk/pure/motionDriver.ts', '// ---- the update path', '// ---- end of the update path');
    for (const name of ['update(', 'play(', 'cut(', 'remapTime(', 'stateLength(', 'stateClock(']) expect(code, name).toContain(name);
    noAlloc(code);
  });
});
