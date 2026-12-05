import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { BEDROLL_ANCHOR } from '../../src/core/baseLayout';
import { cellIdx, worldToCell, MID } from '../../src/core/grid';
import { shiftPoseAt } from '../../src/core/timeline';
import { shiftWallCenter } from '../../src/core/wallBoxes';
import { createWorld, type World } from '../../src/core/world';
import { flyStep, startJump } from '../../src/game/jump';
import { newPlayer } from '../../src/game/player';
import { newRunner } from '../../src/people/runner';
import { livePeople, newPeople } from '../../src/people/state';
import { newRun } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import type { StoryCtx, StoryCue, StoryInput, StoryRules } from '../../src/story/beat';
import { climbBeat } from '../../src/story/beats/climb';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { newStory } from '../../src/story/state';
import { STACK, stackAt } from '../../src/story/stacks';
import { landingTop, overGap, stepTop, topAt, type TopWorld } from '../../src/story/tops';
import { gapSite, nowhereSite, runSite } from './jumpSites';

// The jump on the wall tops (beats/climb, story/tops): a flight is the story's to land. While you are in the air
// nothing holds you or falls you; where you come down, the nearest top within CONFIG.JUMP.landReach m, from landBelow m
// under to landAbove m over where you jumped from, takes you at its height, and a gap crossed is `jumpgap`; with none
// there it is the fall a slid-away top is (OUT OF BOUNDS from up there, your room, `fell`).

const SEED = 4242;
let shared: World | null = null;
const theWorld = (): World => (shared ??= createWorld(SEED));
const H = CONFIG.WALL_H, J = CONFIG.JUMP;

/** The tops as the beat builds them at `tp`, unraised, with `pads`. */
const topsOf = (world: World, tp: TimePoint, pads: TopWorld['pads'] = []): TopWorld => ({ layout: world, pose: shiftPoseAt(world, tp), raised: false, pads });

/**
 * The climb beat alone over a real world, stepped as Game steps it: on a top, walked onto the tops of the rules' height
 * (with the shift walls where the clock has them), except in the air; put where a `place` says; every `log` kept.
 */
function rig(tp: TimePoint = { day: 1, phase: 'day', t: 100 }) {
  const world = theWorld(), dev = newDev(), people = livePeople(newPeople()), story = newStory(), beat = climbBeat();
  const r = {
    world, dev, story, beat, tp,
    player: Object.assign(newPlayer(0), { x: 0, z: 0, yaw: 0, pitch: 0 }),
    rules: {} as Partial<StoryRules>,
    all: [] as StoryCue[],
    step(inputs: StoryInput[] = [], dt = 1 / 30, air = false): StoryCue[] {
      const top = r.rules.top;
      if (top && !air) stepTop({ layout: world, pose: shiftPoseAt(world, r.tp), raised: top.raised, pads: top.pads }, r.player, top.y);
      const c: StoryCtx = {
        seed: SEED, world, tp: r.tp, dt, people, runner: newRunner(), zone: null, story, run: newRun(), dev,
        walls: wallsAt(world, r.tp, { coreDoorOpen: false, gatesHeld: false }),
        player: { x: r.player.x, z: r.player.z, yaw: r.player.yaw, pitch: r.player.pitch, coarse: false, cell: worldToCell(r.player.x, r.player.z), crouched: false, sprinting: false, hidden: false, inBase: false },
        poses: [], husks: [], seenBy: () => false, talking: null, book: {},
      };
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      for (const cue of cues) {
        if (cue.kind === 'place') Object.assign(r.player, { x: cue.spot.x, z: cue.spot.z, yaw: cue.spot.yaw });
        if (cue.kind === 'log') appendEntry(dev, entryAt(dev, r.tp, cue.log, cue.subject, cue.place, cue.n ?? 1));
      }
      r.all.push(...cues);
      r.rules = { ...beat.rules!(c) };
      return cues;
    },
    /** Up on a top at (x, z), `y` m: as a reload on one puts you (story.climb.up). */
    upAt(x: number, z: number, y: number = H): void {
      Object.assign(r.player, { x, z }); // as a load has you: where the save says
      story.climb.up = { x, z, y, sit: false };
      r.step();
      r.step();
      expect(r.rules.top).toMatchObject({ y });
    },
    /**
     * A jump as Game makes it: take-off (`jump`), the flight (`flying` each step, no walk onto the tops, the clock running
     * on), and the landing (`landed`, where you came down and the height you left). The cues of the whole jump.
     */
    jump(yaw: number, sprint: boolean, dt = 1 / 30): StoryCue[] {
      const from = r.all.length, y0 = r.rules.top?.y ?? 0;
      r.player.yaw = yaw;
      r.step([{ kind: 'jump' }], 0);
      const f = startJump(r.player, { forward: 1, strafe: 0 }, sprint, r.rules.top !== undefined);
      for (;;) {
        const s = flyStep(r.player, f, null, dt);
        r.tp = { ...r.tp, t: r.tp.t + dt };
        if (s.landed) {
          r.step([{ kind: 'landed', x: r.player.x, z: r.player.z, y0 }], dt, true);
          return r.all.slice(from);
        }
        r.step([{ kind: 'flying' }], dt, true);
      }
    },
    logs: (): string[] => dev.log.map((e) => [e.kind, e.subject, e.n].filter((x) => x !== undefined).join(' ')),
  };
  return r;
}

const fell = [{ kind: 'oob' }, expect.objectContaining({ kind: 'place', level: true }), { kind: 'log', log: 'fell' }];

describe('landing (story/tops)', () => {
  test('the nearest top within reach of where you come down, in the height band; else none', () => {
    const w = topsOf(theWorld(), { day: 1, phase: 'day', t: 100 });
    const s = gapSite(w, 2);
    expect(landingTop(w, s.to.x, s.to.z, H)?.id[0]).toBe('e');
    const dx = (s.to.x - s.from.x) / 8, dz = (s.to.z - s.from.z) / 8; // a metre at a time along the jump
    expect(landingTop(w, s.from.x + 4 * dx, s.from.z + 4 * dz, H)).toBeNull(); // over the gap: 1.7 m from either end
    expect(landingTop(w, s.to.x, s.to.z, H + J.landBelow + 0.01)).toBeNull(); // from more than 2.5 m above it
    expect(landingTop(w, s.to.x, s.to.z, H + J.landBelow - 0.01)?.y).toBe(H);
    expect(landingTop(w, s.to.x, s.to.z, H - J.landAbove + 0.01)?.y).toBe(H); // a step up
    expect(landingTop(w, s.to.x, s.to.z, H - J.landAbove - 0.01)).toBeNull(); // too far up
    expect(overGap(w, s.from, s.to, H, H)).toBe(true);
  });

  test('a walk along one run of tops crosses no gap', () => {
    const w = topsOf(theWorld(), { day: 1, phase: 'day', t: 100 });
    const s = gapSite(w, 2);
    const back = { x: s.from.x - (s.to.x - s.from.x) / 8, z: s.from.z - (s.to.z - s.from.z) / 8 };
    expect(overGap(w, back, s.from, H, H)).toBe(topAt(w, back.x, back.z, H) === null);
  });
});

describe('the jump on the tops (beats/climb)', () => {
  test('the tops let you sprint now: their rules say so', () => {
    const r = rig();
    const s = gapSite(topsOf(r.world, r.tp), 3);
    r.upAt(s.from.x, s.from.z);
    expect(r.rules).toMatchObject({ sprint: true, top: { y: H } });
  });

  test('a sprint jump crosses a gap to the next top: 12 m, no fall in the air, the gap logged', () => {
    const r = rig();
    const s = gapSite(topsOf(r.world, r.tp), 3);
    r.upAt(s.from.x, s.from.z);
    const cues = r.jump(s.yaw, true);
    expect(cues.filter((c) => c.kind === 'oob' || c.kind === 'place')).toEqual([]); // nothing let go of you over the gap
    expect(Math.hypot(r.player.x - s.to.x, r.player.z - s.to.z)).toBeLessThan(1e-6);
    expect(r.rules.top).toMatchObject({ y: H });
    expect(r.logs()).toEqual(['jump 1', 'jumpgap 1']);
    r.step(); // on the top you came down on: it holds you, and the save has you there
    expect(r.rules.top).toMatchObject({ y: H });
    expect(r.story.climb.up).toMatchObject({ x: expect.closeTo(s.to.x, 6), z: expect.closeTo(s.to.z, 6), y: H });
  });

  test('in the air the save keeps where you jumped from: a reload mid-flight is on that top', () => {
    const r = rig();
    const s = gapSite(topsOf(r.world, r.tp), 3);
    r.upAt(s.from.x, s.from.z);
    r.player.yaw = s.yaw;
    r.step([{ kind: 'jump' }], 0);
    const f = startJump(r.player, { forward: 1, strafe: 0 }, true, true);
    for (let i = 0; i < 15; i++) {
      flyStep(r.player, f, null, 1 / 30);
      expect(r.step([{ kind: 'flying' }], 1 / 30, true)).toEqual([]);
    }
    expect(r.story.climb.up).toMatchObject({ x: s.from.x, z: s.from.z, y: H });
  });

  test('a walk jump is 8 m: two cells along one unbroken run of tops it is a jump and no gap', () => {
    const r = rig();
    const s = runSite(topsOf(r.world, r.tp), 2);
    r.upAt(s.from.x, s.from.z);
    r.jump(s.yaw, false);
    expect(Math.hypot(r.player.x - s.to.x, r.player.z - s.to.z)).toBeLessThan(1e-6);
    expect(r.rules.top).toMatchObject({ y: H });
    expect(r.logs()).toEqual(['jump 1']);
  });

  test('a jump to nowhere falls to your room (fell)', () => {
    const r = rig();
    const s = nowhereSite(topsOf(r.world, r.tp), 2);
    r.upAt(s.from.x, s.from.z);
    const cues = r.jump(s.yaw, false);
    expect(cues.slice(-3)).toEqual(fell);
    expect(r.rules.top).toBeUndefined();
    expect(r.story.climb.up).toBeNull();
    expect(Math.hypot(r.player.x - BEDROLL_ANCHOR.x, r.player.z - BEDROLL_ANCHOR.z)).toBeLessThan(0.01);
    expect(r.logs()).toEqual(['jump 1', 'fell 1']);
  });

  test('lands on the top that slid under: a shift wall that slides into place in the air takes you; before it came, nothing would', () => {
    // Night 1's first wave slides shift walls a cell along their line over SHIFT_DURATION s. Find one whose end place
    // is clear of every top as the wave starts, and a take-off 8 m from it on a fixed top: a walk jump that leaves while
    // nothing is there, and comes down 1 s later as the wall slides under.
    const world = theWorld(), y = H;
    const t0 = CONFIG.WAVE_TIMES[0];
    const tpAt = (t: number): TimePoint => ({ day: 1, phase: 'night', t });
    const before = shiftPoseAt(world, tpAt(t0)), after = shiftPoseAt(world, tpAt(t0 + CONFIG.SHIFT_DURATION));
    let found: { leave: number; from: { x: number; z: number }; yaw: number; to: { x: number; z: number } } | null = null;
    for (const sw of world.shiftWalls) {
      if (before[sw.id] === after[sw.id] || found) continue;
      const to = shiftWallCenter(sw, after[sw.id]);
      // Leave at the last moment nothing is there yet (a tenth of a second at a time), to come down a second later.
      let leave = -1;
      for (let t = t0; t + J.air <= t0 + CONFIG.SHIFT_DURATION; t += 0.1) {
        const now = landingTop(topsOf(world, tpAt(t)), to.x, to.z, y), then = landingTop(topsOf(world, tpAt(t + J.air)), to.x, to.z, y);
        if (now === null && then?.id === `s${sw.id}`) {
          leave = t;
          break;
        }
      }
      if (leave < 0) continue;
      // A take-off 8 m off on a fixed top, held there through the flight's second.
      for (let a = 0; a < 360 && !found; a += 2) {
        const yaw = (a * Math.PI) / 180, from = { x: to.x - Math.sin(yaw) * 8, z: to.z + Math.cos(yaw) * 8 };
        const held = [leave, leave + J.air].every((t) => topAt(topsOf(world, tpAt(t)), from.x, from.z, y)?.id[0] === 'e');
        if (held) found = { leave, from, yaw, to };
      }
    }
    expect(found).not.toBeNull();
    const { leave, from, yaw, to } = found!;
    const r = rig(tpAt(leave));
    r.upAt(from.x, from.z);
    r.tp = tpAt(leave);
    const cues = r.jump(yaw, false);
    expect(Math.hypot(r.player.x - to.x, r.player.z - to.z)).toBeLessThan(1e-6);
    expect(cues.filter((c) => c.kind === 'oob')).toEqual([]);
    expect(r.rules.top).toMatchObject({ y });
    // The same jump a beat earlier comes down before the wall is there: a fall.
    const early = rig(tpAt(leave - 1));
    early.upAt(from.x, from.z);
    early.tp = tpAt(leave - 1);
    expect(early.jump(yaw, false).slice(-3)).toEqual(fell);
  });

  test('lands on a top 2 m lower: a stack\'s pad two cells on takes you at its height, and the next step holds you there', () => {
    const r = rig();
    const a = cellIdx(Math.round(MID), Math.round(MID) + 3), b = a + 2; // two cells east
    r.story.climb.stacks.push({ cell: a, n: 10 }, { cell: b, n: 6 }); // 5 m and 3 m
    const pa = stackAt({ cell: a, n: 0 }), pb = stackAt({ cell: b, n: 0 });
    expect(pb.x - pa.x).toBeCloseTo(8);
    r.upAt(pa.x, pa.z, 10 * STACK.item);
    const cues = r.jump(Math.PI / 2, false);
    expect(cues.filter((c) => c.kind === 'oob' || c.kind === 'place')).toEqual([]);
    expect(r.rules.top).toMatchObject({ y: 6 * STACK.item });
    expect(r.logs()).toEqual(['jump 1', 'jumpgap 1']);
    r.step();
    r.step();
    expect(r.rules.top).toMatchObject({ y: 6 * STACK.item });
    expect(r.story.climb.up).toMatchObject({ y: 6 * STACK.item });
    // Up again from there, 2 m: no top takes a jump that high up (landAbove), so it falls, under 10 m: at your feet.
    const up = r.jump(-Math.PI / 2, false);
    expect(up.at(-1)).toMatchObject({ kind: 'place', level: true });
    expect(r.rules.top).toBeUndefined();
  });

  test('a jump on the ground is only logged: nothing holds you or falls you', () => {
    const r = rig();
    r.player.x = BEDROLL_ANCHOR.x + 3;
    r.player.z = BEDROLL_ANCHOR.z;
    const cues = r.jump(0, true);
    expect(cues).toEqual([{ kind: 'log', log: 'jump' }]);
    expect(r.rules).toEqual({});
  });

  test('jumps merge into one log entry a day', () => {
    const r = rig();
    for (let i = 0; i < 4; i++) r.jump(0, false);
    expect(r.logs()).toEqual(['jump 4']);
  });
});
