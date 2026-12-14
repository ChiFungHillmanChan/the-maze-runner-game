import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { BODY_IDS, type BodyId } from '../../src/people/bodies';
import { REACH, TASK_BEATS, TASK_SECONDS, TASK_STROKES, strokeSeconds, strokeTime } from '../../src/people/work';
import type { CharacterKit } from '../../src/render/characters';
import { roundClip } from '../../src/render/clips';
import { loadKit } from './playerHead';
import { ARM_BONES, front, headClearance, middle, play, posedBody, step, sweep, vertex, type Sample } from './workPose';

// The work motions' gate: every one of the sixteen real bodies of the committed kit, posed in each clip with the
// people's proportions on, thirty samples a second over a whole loop, and measured (tests/render/workPose). Lengths are
// metres in the figure's own frame: its feet at the origin, facing +z, its right hand on −x.
//
// The head's volume is not a sphere and not one convex hull: it is the head's own triangles cut into level layers 4 cm
// thick, each the convex hull of what lies in it. Every head vertex is inside it on every body, so nothing that passes
// through the head can miss it; and it is not loose: measured against the heads' real triangles, the layers' side faces
// stand off them by 0 to 4 mm at the median and 3.4 cm at most for nineteen faces in twenty (7.7 cm at worst, in the
// hollow beside one nose), where one hull stood 10 cm and more off the chin and the chest of a long-haired head.

const WORKS = ['tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart'] as const;
type Work = (typeof WORKS)[number];
/** The works built over Idle, standing: their feet stay where Idle has them. */
const STANDING: readonly Work[] = ['bench', 'pound', 'scan', 'ring', 'chart'];
/** Each motion lasts one go of the task of its name (people/work): a step of whole goes ends as the figure straightens. */
const SECONDS: Readonly<Record<Work, number>> = TASK_SECONDS;

/** No vertex of a fist or a forearm comes nearer the head than this. */
const HEAD_CLEAR = 0.03;
/** A fist or a forearm sinks no deeper into the trunk than Idle's own worst on that body, and this. */
const TRUNK_SLACK = 0.01;
/**
 * The feet's vertices stray no further than Idle's own do, and this (a tenth of a millimetre): a clip is sampled at
 * other instants of Idle's sway than Idle is. Measured, the worst clip strays 0.00000 m further than Idle (scan), and
 * ring, whose knees give, 0.0009 m less.
 */
const FEET_SLACK = 0.0001;
/**
 * ring's fists at the top of the pull. The brief asked 1.7 m. No body's arms reach it in front of the face: a shoulder
 * is 1.06 to 1.14 m up and an arm 0.62 to 0.66 m long to the fist's middle, and the forearms must pass a face that
 * stands 0.2 m in front of the head's centre with 3 cm to spare. Searching the arm's four turns for the highest fists
 * that keep the gate, with the shoulders shrugged and the head tipped back, found 1.64 m on the tallest bodies with the
 * arm unrolled (1.70 m only with the arm rolled 39 degrees out, the head 31 back and 3.2 cm of clearance left). The clip
 * takes the unrolled pose. Measured, the lower of the two fists at its highest: Worker_Female 1.527; Worker_Male 1.570;
 * Casual_Male, Doctor_Male and Suit_Male 1.575; the other eleven bodies 1.633 to 1.634.
 */
const RING_TOP = 1.52;

interface Reading {
  headWeight: number;
  idle: Sample[];
  chop: Sample[];
  works: Record<Work, Sample[]>;
}

let kit: CharacterKit;
const readings = new Map<BodyId, Reading>();

beforeAll(() => {
  kit = loadKit();
  const idle = kit.clips.get('idle')!;
  for (const body of BODY_IDS) {
    const f = posedBody(kit, body, idle);
    const works = Object.fromEntries(WORKS.map((w) => [w, sweep(f, kit.clips.get(w)!)])) as Record<Work, Sample[]>;
    readings.set(body, { headWeight: f.headWeight, idle: sweep(f, idle), chop: sweep(f, kit.clips.get('chop')!), works });
  }
}, 900_000);

const least = (s: readonly Sample[], of: (x: Sample) => number): number => s.reduce((m, x) => Math.min(m, of(x)), Infinity);
const most = (s: readonly Sample[], of: (x: Sample) => number): number => s.reduce((m, x) => Math.max(m, of(x)), -Infinity);

/** Runs `check` on one work's samples on every body, with a name for a failure's message. */
function onEveryBody(work: Work, check: (s: Sample[], at: string, r: Reading) => void): void {
  expect(readings.size).toBe(16);
  for (const [body, r] of readings) check(r.works[work], `${work} on ${body}`, r);
}

/** The furthest any vertex of the feet gets from where the clip's first frame has it. */
function strayed(s: readonly Sample[]): number {
  let far = 0;
  for (const x of s) {
    for (let i = 0; i < x.feet.length; i += 3) {
      far = Math.max(far, Math.hypot(x.feet[i] - s[0].feet[i], x.feet[i + 1] - s[0].feet[i + 1], x.feet[i + 2] - s[0].feet[i + 2]));
    }
  }
  return far;
}

test('in the kit, each work motion lasts what it should, holds a sample every thirtieth of a second, and ends on its first key', () => {
  for (const work of WORKS) {
    const clip = kit.clips.get(work)!;
    expect(clip.duration, work).toBe(SECONDS[work]);
    for (const t of clip.tracks) {
      const size = t.getValueSize();
      expect(Array.from(t.values.subarray(t.values.length - size)), `${work} ${t.name}`).toEqual(Array.from(t.values.subarray(0, size)));
    }
    for (const r of readings.values()) expect(r.works[work].length, work).toBe(Math.round(SECONDS[work] * 30));
  }
});

test('every head is rigid: the Head bone alone moves its vertices, so one volume built in Idle serves every pose', () => {
  for (const [body, r] of readings) expect(r.headWeight, body).toBe(1);
});

test('no fist or forearm comes within 3 cm of the head, in any work motion, on any body', () => {
  for (const work of WORKS) onEveryBody(work, (s, at) => expect(least(s, (x) => x.clear), at).toBeGreaterThanOrEqual(HEAD_CLEAR));
});

test('the story chop keeps its feet planted, raises both hands and clears the trunk and head', () => {
  for (const [body, r] of readings) {
    expect(least(r.chop, (x) => x.clear), body).toBeGreaterThanOrEqual(HEAD_CLEAR);
    expect(most(r.chop, (x) => x.depth), body).toBeLessThanOrEqual(most(r.idle, (x) => x.depth) + TRUNK_SLACK);
    expect(strayed(r.chop), body).toBeLessThanOrEqual(strayed(r.idle) + FEET_SLACK);
    expect(most(r.chop, (x) => Math.min(x.fistL.y, x.fistR.y)), body).toBeGreaterThan(1.65);
    expect(least(r.chop, (x) => Math.max(x.fistL.y, x.fistR.y)), body).toBeLessThan(0.8);
    expect(most(r.chop, (x) => x.fistL.distanceTo(x.fistR)), body).toBeLessThan(0.21);
  }
});

test('even between chop keys the fingers stay apart and the arms clear the close-up face', () => {
  const point = new THREE.Vector3();
  const clip = kit.clips.get('chop')!;
  for (const body of BODY_IDS) {
    const f = posedBody(kit, body, kit.clips.get('idle')!, true);
    play(f, clip);
    let clear = Infinity, gap = Infinity;
    for (let i = 0; i < clip.duration * 120; i++) {
      step(f, i / 120);
      clear = Math.min(clear, headClearance(f));
      let left = Infinity, right = -Infinity;
      for (const k of f.by.get('FistL')!) left = Math.min(left, vertex(f, k, point).x);
      for (const k of f.by.get('FistR')!) right = Math.max(right, vertex(f, k, point).x);
      gap = Math.min(gap, left - right);
    }
    expect(clear, body).toBeGreaterThanOrEqual(HEAD_CLEAR);
    expect(gap, body).toBeGreaterThan(0);
  }
});

test('no fist or forearm sinks into the trunk more than 1 cm deeper than Idle lets it, on that body', () => {
  for (const work of WORKS) {
    onEveryBody(work, (s, at, r) => expect(most(s, (x) => x.depth), at).toBeLessThanOrEqual(most(r.idle, (x) => x.depth) + TRUNK_SLACK));
  }
});

test('the standing works keep the feet where Idle has them', () => {
  for (const work of STANDING) onEveryBody(work, (s, at, r) => expect(strayed(s), at).toBeLessThanOrEqual(strayed(r.idle) + FEET_SLACK));
});

test('tend: both fists come within 0.30 m of the ground, and the loop starts standing as tall as Idle within 5 cm', () => {
  onEveryBody('tend', (s, at, r) => {
    expect(least(s, (x) => x.fistR.y), at).toBeLessThanOrEqual(0.3);
    expect(least(s, (x) => x.fistL.y), at).toBeLessThanOrEqual(0.3);
    expect(Math.abs(s[0].top - r.idle[0].top), at).toBeLessThanOrEqual(0.05);
  });
});

test('gather: a fist comes within 0.30 m of the ground; in the hold both are 0.85 to 1.25 m up, 0.15 m or more in front of the chest', () => {
  onEveryBody('gather', (s, at) => {
    expect(Math.min(least(s, (x) => x.fistR.y), least(s, (x) => x.fistL.y)), at).toBeLessThanOrEqual(0.3);
    // The hold: from the arms' coming up (1.4 s in) to their letting down (2.65 s).
    const hold = s.filter((x) => x.time >= 1.4 && x.time <= 2.65);
    expect(hold.length, at).toBeGreaterThanOrEqual(37);
    for (const fist of ['fistR', 'fistL'] as const) {
      expect(least(hold, (x) => x[fist].y), at).toBeGreaterThanOrEqual(0.85);
      expect(most(hold, (x) => x[fist].y), at).toBeLessThanOrEqual(1.25);
      expect(least(hold, (x) => x[fist].z - x.chest), at).toBeGreaterThanOrEqual(0.15);
    }
  });
});

test('bench: both fists stay 0.9 to 1.35 m up and 0.25 to 0.55 m in front of the hips, the whole loop', () => {
  onEveryBody('bench', (s, at) => {
    for (const fist of ['fistR', 'fistL'] as const) {
      expect(least(s, (x) => x[fist].y), at).toBeGreaterThanOrEqual(0.9);
      expect(most(s, (x) => x[fist].y), at).toBeLessThanOrEqual(1.35);
      expect(least(s, (x) => x[fist].z - x.hips.z), at).toBeGreaterThanOrEqual(0.25);
      expect(most(s, (x) => x[fist].z - x.hips.z), at).toBeLessThanOrEqual(0.55);
    }
  });
});

test('pound: the right fist rises to 1.25 m or more, 0.18 m or more to the right of the head, and strikes at 0.9 to 1.3 m, 0.25 m or more in front', () => {
  onEveryBody('pound', (s, at) => {
    const high = s.reduce((m, x) => (x.fistR.y > m.fistR.y ? x : m));
    const low = s.reduce((m, x) => (x.fistR.y < m.fistR.y ? x : m));
    expect(high.fistR.y, at).toBeGreaterThanOrEqual(1.25);
    // The figure's right is −x.
    expect(high.head.x - high.fistR.x, at).toBeGreaterThanOrEqual(0.18);
    expect(low.fistR.y, at).toBeGreaterThanOrEqual(0.9);
    expect(low.fistR.y, at).toBeLessThanOrEqual(1.3);
    expect(low.fistR.z - low.hips.z, at).toBeGreaterThanOrEqual(0.25);
    // And beside the head at no sample is it in front of the face: above the chin it keeps to the side.
    for (const x of s) if (x.fistR.y > 1.3) expect(x.head.x - x.fistR.x, `${at} at ${x.time.toFixed(2)}`).toBeGreaterThanOrEqual(0.18);
  });
});

test('scan: the head swings 35 degrees or more to each side, and 60 at most', () => {
  onEveryBody('scan', (s, at) => {
    const left = most(s, (x) => x.yaw), right = -least(s, (x) => x.yaw);
    for (const swing of [left, right]) {
      expect(swing, at).toBeGreaterThanOrEqual(35);
      expect(swing, at).toBeLessThanOrEqual(60);
    }
  });
});

test('ring: both fists stay 0.25 m or more ahead of the head and within 0.25 m of each other, and travel 0.45 m or more between the chest and the top of their reach', () => {
  onEveryBody('ring', (s, at) => {
    expect(most(s, (x) => x.fistR.distanceTo(x.fistL)), at).toBeLessThanOrEqual(0.25);
    for (const fist of ['fistR', 'fistL'] as const) {
      expect(least(s, (x) => x[fist].z - x.head.z), at).toBeGreaterThanOrEqual(0.25);
      const top = most(s, (x) => x[fist].y), bottom = least(s, (x) => x[fist].y);
      expect(top - bottom, at).toBeGreaterThanOrEqual(0.45);
      expect(top, at).toBeGreaterThanOrEqual(RING_TOP);
      expect(bottom, at).toBeLessThanOrEqual(1.35);
    }
    // The pull down is quicker than the rise: the fists are falling for fewer samples than they are rising.
    const moves = s.map((x, k) => s[(k + 1) % s.length].fistR.y - x.fistR.y);
    expect(moves.filter((d) => d < -0.002).length, at).toBeLessThan(moves.filter((d) => d > 0.002).length);
  });
});

test('chart: the right fist stays 1.25 to 1.75 m up and 0.30 m or more in front of the chest', () => {
  onEveryBody('chart', (s, at) => {
    expect(least(s, (x) => x.fistR.y), at).toBeGreaterThanOrEqual(1.25);
    expect(most(s, (x) => x.fistR.y), at).toBeLessThanOrEqual(1.75);
    expect(least(s, (x) => x.fistR.z - x.chest), at).toBeGreaterThanOrEqual(0.3);
  });
});

/** The sample nearest `time` (a thirtieth of a second apart, so within a sixtieth of it). */
const near = (s: readonly Sample[], time: number): Sample => s[Math.min(s.length - 1, Math.round(time * 30))];

test('the beats of a task (people/work TASK_BEATS) are when its motion lands: the fist down, the rope down, a hand at the soil, a hand forward on the sill', () => {
  // pound: at each beat the right fist is back on the surface, and a tenth of a second before it was still coming down.
  onEveryBody('pound', (s, at) => {
    const low = least(s, (x) => x.fistR.y);
    expect(TASK_BEATS.pound).toHaveLength(2);
    for (const b of TASK_BEATS.pound) {
      expect(near(s, b).fistR.y - low, `${at} at ${b}`).toBeLessThan(0.02);
      expect(near(s, b - 0.1).fistR.y - low, `${at} before ${b}`).toBeGreaterThan(0.05);
    }
  });
  // ring: at the beat both fists are at the bottom of the pull, and a fifth of a second before they were well up it.
  onEveryBody('ring', (s, at) => {
    const [b] = TASK_BEATS.ring;
    for (const fist of ['fistL', 'fistR'] as const) {
      const low = least(s, (x) => x[fist].y);
      expect(near(s, b)[fist].y - low, `${at} ${fist}`).toBeLessThan(0.02);
      expect(near(s, b - 0.2)[fist].y - low, `${at} ${fist} before`).toBeGreaterThan(0.08);
    }
  });
  // tend: the hands reach to the soil in turn, the right at the first and third beats, the left at the second and fourth.
  onEveryBody('tend', (s, at) => {
    expect(TASK_BEATS.tend).toHaveLength(4);
    TASK_BEATS.tend.forEach((b, k) => {
      const fist = k % 2 === 0 ? 'fistR' : 'fistL', other = k % 2 === 0 ? 'fistL' : 'fistR';
      const low = least(s, (x) => x[fist].y);
      expect(near(s, b)[fist].y - low, `${at} ${fist} at ${b}`).toBeLessThan(0.03);
      // The other hand is drawn back then, higher than the one that reaches.
      expect(near(s, b)[other].y, `${at} ${other} at ${b}`).toBeGreaterThan(near(s, b)[fist].y);
    });
  });
  // bench: at each beat the right hand is at the far end of a stroke (about as far forward as it ever goes), and
  // half a stroke before and after (0.4 s: the strokes are 0.8 s apart) it is drawn back, the left hand forward.
  onEveryBody('bench', (s, at) => {
    const far = most(s, (x) => x.fistR.z);
    for (const b of TASK_BEATS.bench) {
      const z = near(s, b).fistR.z;
      expect(far - z, `${at} at ${b}`).toBeLessThan(0.03);
      for (const off of [-0.4, 0.4]) expect(z - near(s, b + off).fistR.z, `${at} at ${b} against ${off}`).toBeGreaterThan(0.02);
    }
  });
  // The quiet tasks have none.
  for (const task of ['gather', 'scan', 'chart', 'rest'] as const) expect(TASK_BEATS[task]).toEqual([]);
});

test('pound grips the haft with both hands: at each of its beats the fists are 0.3 m apart or less', () => {
  // The left hand comes back onto the haft for every stroke (R16), the right near the haft's top (render/held GRIP). Only
  // pound: tend stays the crouched hands' work at the soil, sowing, watering and picking (R14).
  onEveryBody('pound', (s, at) => {
    for (const b of TASK_BEATS.pound) expect(near(s, b).fistR.distanceTo(near(s, b).fistL), `${at} at ${b}`).toBeLessThanOrEqual(0.3);
  });
});

test('where people stand to work (people/work REACH) is what the motions reach: hands meet the thing, and no head goes into it', () => {
  // The fists' foremost point in the motions done at a wall, a rail or a post, and at something standing out from a
  // wall; and the head's in the two that bend to the ground. Lengths forward of the figure's own middle.
  const idle = kit.clips.get('idle')!;
  const reach = (work: Work, bones: readonly string[]): { least: number; most: number } => {
    let lo = Infinity, hi = -Infinity;
    for (const body of BODY_IDS) {
      const f = posedBody(kit, body, idle), clip = kit.clips.get(work)!;
      let far = -Infinity;
      play(f, clip);
      for (let t = 0; t < clip.duration - 1e-6; t += 1 / 15) {
        step(f, t);
        for (const b of bones) far = Math.max(far, front(f, b));
      }
      lo = Math.min(lo, far);
      hi = Math.max(hi, far);
    }
    return { least: lo, most: hi };
  };
  const FISTS = ['FistL', 'FistR'];
  // At a wall, a rail or a post: every body's fists come within 0.2 m of its face, and none goes through it.
  for (const work of ['bench', 'pound'] as const) {
    const r = reach(work, FISTS);
    expect(r.most, work).toBeLessThanOrEqual(REACH.hand);
    expect(r.least, work).toBeGreaterThan(REACH.hand - 0.2);
  }
  // At a sill, a window box or the map board, which stand out 0.1 to 0.2 m from their wall: the fists reach to within
  // 0.25 m of the wall, and never through the wall itself.
  for (const work of ['bench', 'chart'] as const) {
    const r = reach(work, FISTS);
    expect(r.most, work).toBeLessThan(REACH.sill);
    expect(r.least, work).toBeGreaterThan(REACH.sill - 0.35);
  }
  // Bending to the foot of something solid: the head stays 0.1 m or more short of it, and the hands come down within
  // 0.75 m of it.
  for (const work of ['tend', 'gather'] as const) {
    expect(reach(work, ['Head']).most, work).toBeLessThanOrEqual(REACH.foot - 0.1);
    expect(reach(work, FISTS).least, work).toBeGreaterThan(REACH.foot - 0.75);
  }
});

test('a round of strokes (people/work TASK_STROKES; render/clips roundClip) goes round with no jump, lands the work where the motion does, and keeps the hands off the head', () => {
  // Your own body at a duty plays this part for as long as you work (game/duties), a landing to each count.
  const idle = kit.clips.get('idle')!, a = new THREE.Vector3(), b = new THREE.Vector3();
  const BONES = [...ARM_BONES, 'Head', 'Torso', 'Hips'];
  for (const task of ['tend', 'bench', 'pound'] as const) {
    const s = TASK_STROKES[task], clip = kit.clips.get(task)!, length = s.to - s.from;
    // Inside the motion, and every landing in it one of the task's beats.
    expect(s.from).toBeGreaterThanOrEqual(0);
    expect(s.to).toBeLessThanOrEqual(TASK_SECONDS[task]);
    expect(s.first).toBeGreaterThanOrEqual(0);
    expect(s.first).toBeLessThan(length / s.lands);
    for (let k = 0; k < s.lands; k++) {
      const at = s.from + s.first + (k * length) / s.lands;
      expect(TASK_BEATS[task].some((beat) => Math.abs(beat - at) < 1e-9), `${task} landing ${k} at ${at}`).toBe(true);
      expect(s.from + strokeTime(task, k), `${task} landing ${k}`).toBeCloseTo(at, 9);
    }
    expect(strokeSeconds(task)).toBeCloseTo(length / s.lands, 12);
    const round = roundClip(clip, s.from, s.to);
    expect(round.duration).toBeCloseTo(length, 12);
    expect(round.tracks.map((t) => t.name)).toEqual(clip.tracks.map((t) => t.name));
    let open = 0, seam = 0, drift = 0, clear = Infinity;
    for (const body of BODY_IDS) {
      const f = posedBody(kit, body, idle);
      // The motion's own two ends of the round, which differ by the breath under the work.
      play(f, clip);
      const was = new Map<string, THREE.Vector3[]>();
      for (const bone of BONES) {
        step(f, s.from);
        middle(f, bone, a);
        step(f, s.to);
        open = Math.max(open, middle(f, bone, b).distanceTo(a));
        was.set(bone, [0.25, 0.5, 0.75].map((u) => (step(f, s.from + u * length), middle(f, bone, new THREE.Vector3()))));
      }
      // The round's: the same pose at both ends, and nowhere further from the motion's own than its ends were apart.
      play(f, round);
      for (const bone of BONES) {
        step(f, 0);
        middle(f, bone, a);
        step(f, length - 1e-6);
        seam = Math.max(seam, middle(f, bone, b).distanceTo(a));
        [0.25, 0.5, 0.75].forEach((u, i) => {
          step(f, u * length);
          drift = Math.max(drift, middle(f, bone, b).distanceTo(was.get(bone)![i]));
        });
      }
      for (const x of sweep(f, round)) clear = Math.min(clear, x.clear);
    }
    // Measured: the ends 0.3 mm apart in tend, 21 mm in bench (the head, by the breath) and 3 mm in pound; the round's
    // seam 0 in all three, and its poses within 0.4, 16 and 3.3 mm of the motion's own.
    expect(open, `${task} ends`).toBeLessThan(0.025);
    expect(seam, `${task} seam`).toBeLessThan(0.0005);
    expect(drift, `${task} drift`).toBeLessThanOrEqual(Math.max(1.5 * open, 0.005));
    // No fist or forearm nearer the head than the motions' own gate allows.
    expect(clear, `${task} head`).toBeGreaterThanOrEqual(HEAD_CLEAR);
  }
}, 60_000);

test('strokeTime: so many landings into the work, the moment of the round to show', () => {
  // A landing at every whole count, `first` s into the round; between two, evenly on, and round again at its end.
  const P = TASK_STROKES.pound, T = TASK_STROKES.tend;
  expect(strokeTime('pound', 0)).toBeCloseTo(P.first, 12);
  expect(strokeTime('pound', 7)).toBeCloseTo(P.first, 9);
  expect(strokeTime('pound', 0.5)).toBeCloseTo(P.first + (P.to - P.from) / 2 - (P.to - P.from), 9); // past the end: round again
  // tend lands with each hand in turn: two landings to a round, so every other landing is the left hand's.
  expect(strokeTime('tend', 0)).toBe(0);
  expect(T.from + strokeTime('tend', 1)).toBeCloseTo(TASK_BEATS.tend[1], 12);
  expect(strokeTime('tend', 2)).toBe(0);
  expect(T.from + strokeTime('tend', 3.5)).toBeCloseTo((TASK_BEATS.tend[1] + TASK_BEATS.tend[2]) / 2, 12);
  for (const task of ['tend', 'bench', 'pound'] as const) {
    for (let n = 0; n < 9; n += 0.37) {
      expect(strokeTime(task, n)).toBeGreaterThanOrEqual(0);
      expect(strokeTime(task, n)).toBeLessThan(TASK_STROKES[task].to - TASK_STROKES[task].from);
    }
  }
});
