import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import type { SoundPos } from '../../src/audio/audio';
import { clockJumped, type TimePoint } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { AFTER_AXE, AXE_SECONDS, BURN_SECONDS, BreakSystem, type BreakHost } from '../../src/game/breaks';
import type { InputFrame } from '../../src/game/input';
import { findInteraction, talkAnchors, type Interaction, type UseAnchor } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import { BASE_BREAKABLES, breakable, burntFlag, lookOf, setBroken, type Breakable } from '../../src/people/breakables';
import { npcDef, type NpcId } from '../../src/people/cast';
import { ownPace } from '../../src/people/gait';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople, type PeopleState } from '../../src/people/state';
import { BreakablesView } from '../../src/render/breakables';
import type { StagePose } from '../../src/story/director';
import { rootBreakables } from '../../src/story/rootWalls';
import { SALVAGE_TOAST, wreckCell } from '../../src/story/wreckSite';

// The run system of breaking (stage 8, Task 6): strikes, who sees, the firebrand, the axes, the ram, ignite, Ewan at
// work and his dawn mend, the wreck, and the view.

const SEED = 3;
const WORLD = createWorld(SEED);
const DT = 0.1;
const GATE = breakable('pen.gate');
const HUT3 = breakable('door.hut3');
const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});
const pose = (id: NpcId, x: number, z: number, o: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: npcDef(id).work, onStage: true, ...o });
/** Everyone's trust in the rig's people at the start: mid-way, so a loss shows (some start at 0, the floor). */
const MID = 50;
const start = (_id: NpcId): number => MID;
/** A new run's people, everyone at MID trust. */
const fresh = (): PeopleState => {
  const st = livePeople(newPeople());
  for (const id of Object.keys(st.trust) as NpcId[]) st.trust[id] = MID;
  return st;
};

interface RigOpts {
  /** Beta stage 07: the axe in the player's hand (BreakHost.axe). */
  axe?: 'bram' | 'cass';
  people?: PeopleState;
  poses?: NpcPose[];
  remembers?: NpcId[];
  swings?: number;
  seen?: NpcId[];
  roots?: readonly Breakable[];
  /** Beta 15a: who is in the base (BreakHost.inBase); none: everyone (an old rig). */
  inBase?: NpcId[];
  /** Beta 15d: P10's strength on house doors (BreakHost.strikesScale). */
  houseScale?: number;
  /** The days whose night's build fixed the doors (BreakHost.doorsFixed). */
  doorsFixed?: number[];
  /** The houses whose door stands open now (BreakHost.doorOpen). */
  ajar?: Set<string>;
}

/** A BreakSystem on seed SEED from `tp`, played as Game plays it: anchors, the use target, use, step and draw. */
function rig(start: TimePoint, o: RigOpts = {}) {
  const people = o.people ?? fresh();
  const sim = o.poses ?? [];
  const sounds = { tool: [] as [string, SoundPos][], story: [] as [string, SoundPos | undefined][] };
  const toasts: string[] = [];
  const stages: (readonly StagePose[] | null)[] = [];
  const seen = new Set<NpcId>(o.seen ?? []);
  const scene = new THREE.Group();
  const player = newPlayer(0);
  let tp = start, journal = false, swings = o.swings ?? 0, staged: readonly StagePose[] | null = null, poseReads = 0;
  const host: BreakHost = {
    seed: SEED, world: WORLD, scene, people, player,
    crowd: {
      sim: { poses: sim },
      // As PeopleSystem.poses: the sim's, with the staged where they are staged.
      get poses() {
        poseReads++;
        const all = new Map<NpcId, NpcPose>(sim.map((p) => [p.id, p]));
        for (const s of staged ?? []) all.set(s.id, pose(s.id, s.x, s.z, { yaw: s.yaw }));
        return [...all.values()];
      },
      inView: (id) => seen.has(id),
      stage: (_layer, poses) => {
        staged = poses;
        stages.push(poses);
      },
    },
    timePoint: () => tp,
    brand: { count: () => swings, spend: () => void (swings = Math.max(0, swings - 1)) },
    remembers: (id) => (o.remembers ?? []).includes(id),
    audio: {
      tool: (kind, pos) => void sounds.tool.push([kind, pos]),
      story: (id, pos) => void sounds.story.push([id, pos]),
    },
    notify: (text) => void toasts.push(text),
    journalOpen: () => journal,
    roots: o.roots,
    ...(o.axe ? { axe: () => o.axe! } : {}),
    ...(o.inBase ? { inBase: (id: NpcId) => o.inBase!.includes(id) } : {}),
    ...(o.doorsFixed ? { doorsFixed: (day: number) => o.doorsFixed!.includes(day) } : {}),
    ...(o.ajar ? { doorOpen: (prop: string) => o.ajar!.has(prop) } : {}),
    ...(o.houseScale ? { strikesScale: (kind: string) => (kind === 'house' ? o.houseScale! : 1) } : {}),
  };
  const sys = new BreakSystem(host);
  const run = newRun();
  /** The use target where the player stands and faces now. */
  const target = (): Interaction | null => findInteraction(player, WORLD, run, tp, sys.anchors(tp));
  /** One frame of DT on the clock (or a jump to `to`), pressing Use on the target when `press`. */
  const frame = (press = false, to?: TimePoint): StepFrame => {
    const from = tp;
    tp = to ?? { ...tp, t: tp.t + DT };
    const aim = target();
    const f: StepFrame = { dt: DT, tp, jumped: clockJumped(from, tp, DT), input: keys({ interact: press }), player, target: aim };
    if (press && aim) sys.use(aim, f);
    sys.step(f);
    sys.draw(DT);
    return f;
  };
  const frames = (n: number, press = false): void => {
    for (let i = 0; i < n; i++) frame(press);
  };
  /** Stands the player at (x, z) facing `yaw`. */
  const stand = (x: number, z: number, yaw: number): void => {
    player.x = x;
    player.z = z;
    player.yaw = yaw;
  };
  /** `n` strikes, 0.35 s of steps apart. */
  const strikes = (n: number): void => {
    for (let i = 0; i < n; i++) {
      frame(true);
      frames(3);
    }
  };
  return {
    sys, host, people, sounds, toasts, stages, scene, player, frame, frames, stand, strikes, target,
    tp: () => tp, swings: () => swings, journal: (on: boolean) => void (journal = on), seen,
    lastStage: () => stages[stages.length - 1] ?? null,
    /** How often everyone's poses as shown were asked for (each asking builds a map and a list in PeopleSystem). */
    poseReads: () => poseReads,
    tools: (kind: string) => sounds.tool.filter(([k]) => k === kind).length,
    stories: (id: string) => sounds.story.filter(([k]) => k === id).length,
  };
}

type Rig = ReturnType<typeof rig>;
const atGate = (r: Rig): void => r.stand(GATE.spot.x, GATE.spot.z, GATE.spot.yaw);
const breakTarget = (r: Rig): Extract<Interaction, { kind: 'break' }> => {
  const t = r.target();
  expect(t?.kind).toBe('break');
  return t as Extract<Interaction, { kind: 'break' }>;
};

describe('the strike (Review Focus 4)', () => {
  test('the anchor at the pen gate: strike, priority -1', () => {
    const r = rig(at(5, 'day', 150));
    atGate(r);
    const mine = r.sys.anchors(r.tp()).filter((a: UseAnchor) => a.target.kind === 'break' && a.target.id === 'pen.gate');
    expect(mine).toHaveLength(1);
    expect(mine[0].priority).toBe(-1);
    expect(breakTarget(r)).toEqual({ kind: 'break', id: 'pen.gate', act: 'strike', prompt: 'Break the pen gate', verb: 'Break' });
  });

  test('five strikes break it, with five chops, one timber, the toast and chips', () => {
    const r = rig(at(5, 'day', 150));
    atGate(r);
    r.strikes(2);
    expect(breakTarget(r).prompt).toBe('Break the pen gate (2/5)');
    r.strikes(3);
    expect(r.people.story.flags['broke.pen.gate']).toBe(5);
    expect(r.tools('chop')).toBe(5);
    expect(r.stories('timber')).toBe(1);
    expect(r.toasts).toEqual(["You broke the pen gate. Fen won't thank you for it."]);
    expect(r.people.trust.fen).toBe(start('fen') - 8);
    expect(r.sys.debris.alive).toBeGreaterThan(0);
  });

  test('too fast: five uses with no step between break nothing', () => {
    const r = rig(at(5, 'day', 150));
    atGate(r);
    const f = r.frame();
    const t = breakTarget(r);
    for (let i = 0; i < 5; i++) r.sys.use(t, f);
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('intact');
    expect(r.tools('chop')).toBe(1);
  });
});

describe("the player's axe (beta stage 07, §8.2): fewer strikes, and invisible to people", () => {
  test('the gate in two strikes with Bram\'s axe: nobody charged, owners or onlookers', () => {
    const r = rig(at(5, 'day', 150), { axe: 'bram', poses: [pose('cass', GATE.spot.x + 2, GATE.spot.z, {})] });
    let strokes = 0;
    r.host.toolStroke = () => { strokes++; };
    atGate(r);
    r.strikes(1);
    expect(strokes).toBe(1);
    expect(breakTarget(r).prompt).toBe('Break the pen gate (1/2)');
    r.strikes(1);
    expect(strokes).toBe(2);
    expect(r.people.story.flags['broke.pen.gate']).toBe(5);
    expect(r.toasts).toEqual(['You broke the pen gate.']);
    for (const id of ['fen', 'cass'] as const) expect(r.people.trust[id], id).toBe(start(id));
  });

  test('a house door is no axe\'s: the hand\'s eight strikes, and charged as ever', () => {
    const r = rig(at(5, 'day', 150), { axe: 'cass' });
    r.stand(HUT3.spot.x, HUT3.spot.z, HUT3.spot.yaw);
    r.strikes(7);
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('intact');
    r.strikes(1);
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('broken');
    expect(r.people.trust.ivo).toBe(start('ivo') - 8);
  });
});

describe("P10's patch (beta 15d): doors made stronger", () => {
  test('one fix: a house door takes twelve strikes, the prompt counts to twelve', () => {
    const r = rig(at(5, 'day', 150), { houseScale: 1.5 });
    r.stand(HUT3.spot.x, HUT3.spot.z, HUT3.spot.yaw);
    r.strikes(11);
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('intact');
    r.strikes(1);
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('broken');
  });
});

describe('an open door (the first-time players, 2026-12-26: every open door said "Break")', () => {
  const ajar3 = (o: RigOpts = {}) => {
    const ajar = new Set(['hut3']), r = rig(at(5, 'day', 150), { ajar, ...o });
    r.stand(HUT3.spot.x, HUT3.spot.z, HUT3.spot.yaw);
    return { r, ajar };
  };

  test('standing, it is neither offered nor struck; shut again, it is', () => {
    const { r, ajar } = ajar3({ swings: 1 });
    expect(r.target()).toBeNull();
    ajar.clear();
    const shut = breakTarget(r);
    expect(shut).toMatchObject({ id: 'door.hut3', act: 'strike' });
    // It opened between the prompt and the press: the press does nothing.
    ajar.add('hut3');
    for (let i = 0; i < 40; i++) r.sys.use(shut, r.frame());
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('intact');
    expect(r.sounds.tool).toEqual([]);
    // The pen's gate has no leaf to stand open.
    atGate(r);
    expect(breakTarget(r).id).toBe('pen.gate');
  });

  test("crouched, it breaks as a shut one does, in the same words; standing up stops it; the brand's crouch still sets alight", () => {
    const { r } = ajar3(), broken: string[] = [];
    r.host.onBroken = (piece, by) => void broken.push(`${piece.id} ${by}`);
    r.player.crouched = true;
    expect(breakTarget(r)).toEqual({ kind: 'break', id: 'door.hut3', act: 'strike', prompt: `Break ${HUT3.name}`, verb: 'Break' });
    r.strikes(4);
    r.player.crouched = false;
    expect(r.target()).toBeNull();
    r.strikes(8);
    expect(r.tools('chop')).toBe(4);
    r.player.crouched = true;
    r.strikes(8);
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('broken');
    expect(broken).toEqual(['door.hut3 you']);

    const lit = ajar3({ swings: 1 }).r;
    expect(lit.target()).toBeNull();
    lit.player.crouched = true;
    expect(breakTarget(lit)).toMatchObject({ id: 'door.hut3', act: 'burn' });
  });

  test('someone at the door is offered before it, standing or crouched', () => {
    const { r } = ajar3(), { x, z } = r.player;
    const kit = pose('kit', x + (HUT3.at.x - x) * 0.9, z + (HUT3.at.z - z) * 0.9);
    const offered = (): Interaction | null => findInteraction(r.player, WORLD, newRun(), r.tp(), [...r.sys.anchors(r.tp()), ...talkAnchors([kit])]);
    expect(offered()).toEqual({ kind: 'talk', npc: 'kit' });
    r.player.crouched = true;
    expect(r.sys.anchors(r.tp())).toHaveLength(1);
    expect(offered()).toEqual({ kind: 'talk', npc: 'kit' });
  });
});

describe('witnesses (Review Focus 2)', () => {
  const hut3 = (tp: TimePoint, cass: Partial<NpcPose>) => {
    const r = rig(tp, { poses: [pose('cass', 12, 48, cass)] });
    r.stand(HUT3.spot.x, HUT3.spot.z, HUT3.spot.yaw);
    r.strikes(8);
    expect(lookOf(r.people.story.flags, 'door.hut3')).toBe('broken');
    for (const id of ['ivo', 'oren', 'ewan'] as const) expect(r.people.trust[id], id).toBe(start(id) - 8);
    return r;
  };

  test('Cass at work in sight loses 4, the owners 8 each', () => {
    const r = hut3(at(5, 'day', 150), {});
    expect(r.people.trust.cass).toBe(start('cass') - 4);
    expect(r.toasts).toHaveLength(1);
    expect(r.toasts[0].endsWith(' Cass saw you.')).toBe(true);
  });

  test('at night, Cass asleep sees nothing', () => {
    const r = hut3(at(5, 'night', 50), { activity: 'sleep' });
    expect(r.people.trust.cass).toBe(start('cass'));
    expect(r.toasts[0]).not.toContain('saw you');
  });
});

describe('fire (Review Focus 4)', () => {
  test('standing with a brand, the strike prompt says to crouch', () => {
    const r = rig(at(5, 'day', 150), { swings: 6 });
    atGate(r);
    expect(breakTarget(r)).toMatchObject({ act: 'strike', prompt: 'Break the pen gate (crouch to set it alight)' });
  });

  test('crouched: set it alight, the cost at once, burnt after BURN_SECONDS with no second cost', () => {
    const r = rig(at(5, 'day', 150), { swings: 6 });
    atGate(r);
    r.player.crouched = true;
    expect(breakTarget(r)).toEqual({ kind: 'break', id: 'pen.gate', act: 'burn', prompt: 'Set the pen gate alight', verb: 'Burn' });
    r.frame(true);
    expect(r.swings()).toBe(5);
    expect(r.stories('fire')).toBe(1);
    expect(r.people.trust.fen).toBe(start('fen') - 8);
    r.frames(58); // 5.9 s burnt so far
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('intact');
    expect(r.sys.fire.shown).toBe(true);
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.id === 'pen.gate')).toBe(false);
    r.frames(2); // 6.1 s
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('burnt');
    expect(r.sys.fire.shown).toBe(false);
    expect(r.people.trust.fen).toBe(start('fen') - 8);
    expect(r.toasts).toEqual(["You set the pen gate alight. Fen won't thank you for it."]);
  });

  test('no brand, no burn', () => {
    const r = rig(at(5, 'day', 150), { swings: 0 });
    r.player.crouched = true;
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.act === 'burn')).toBe(false);
  });

  test('a burn still going at dawn is finished before the save', () => {
    const r = rig(at(5, 'day', 150), { swings: 2 });
    atGate(r);
    r.player.crouched = true;
    r.frame(true);
    r.sys.onDawn(5);
    expect(r.people.story.flags[burntFlag('pen.gate')]).toBe(5);
    expect(r.sys.fire.shown).toBe(false);
  });
});

describe('the axe', () => {
  const bram = () => pose('bram', 38, -5.57);

  test('the anchor asks Bram once he remembers, and strikes otherwise', () => {
    const r = rig(at(5, 'day', 150), { poses: [bram()], remembers: ['bram'] });
    atGate(r);
    expect(breakTarget(r)).toEqual({ kind: 'break', id: 'pen.gate', act: 'ask', prompt: 'Ask Bram to break the pen gate', verb: 'Ask' });
    const q = rig(at(5, 'day', 150), { poses: [bram()] });
    atGate(q);
    expect(breakTarget(q).act).toBe('strike');
  });

  test('asked: he walks over, chops, breaks it, pays nothing, and goes once unseen', () => {
    const r = rig(at(5, 'day', 150), { poses: [bram()], remembers: ['bram'] });
    atGate(r);
    r.frame(true);
    expect(r.toasts).toEqual(['Bram: Stand back.']);
    expect(r.lastStage()).toMatchObject([{ id: 'bram', motion: 'walk' }]);
    const walk = 6 / ownPace(npcDef('bram')); // 6 m at Bram's own pace (people/gait)
    r.frames(Math.round(walk / DT));
    const chop = r.lastStage()![0];
    expect(chop).toMatchObject({ id: 'bram', motion: 'chop' });
    expect(chop.x).toBeCloseTo(GATE.spot.x, 6);
    expect(chop.z).toBeCloseTo(GATE.spot.z, 6);
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('intact');
    r.frames(Math.round(AXE_SECONDS / DT));
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('broken');
    expect(r.toasts[1]).toBe("Bram broke the pen gate for you. Fen won't thank you for it.");
    expect(r.people.trust.bram).toBe(start('bram'));
    expect(r.people.trust.fen).toBe(start('fen') - 8);
    expect(r.tools('chop')).toBeGreaterThanOrEqual(3);
    expect(r.lastStage()).toMatchObject([{ id: 'bram', motion: 'idle' }]);
    r.frames(Math.round(AFTER_AXE / DT) + 1);
    expect(r.lastStage()).toBeNull();
  });
});

describe('the ram (Review Focus 5)', () => {
  test('breaks what a truck can, once', () => {
    const r = rig(at(5, 'day', 150));
    expect(r.sys.ram(38, -12.5, 1)).toEqual(['pen.gate']);
    expect(r.people.trust.fen).toBe(start('fen') - 8);
    expect(r.sys.ram(38, -12.5, 1)).toEqual([]);
    expect(r.sys.ram(-42, 12.5, 1)).toEqual(['door.healer']);
    expect(r.toasts[0]).toBe("The truck went through the pen gate. Fen won't thank you for it.");
  });
});

describe("a Husk's smash (beta stage 06's raid)", () => {
  test('breaks a whole fence or gate once, with the timber sound and chips, nobody charged and nothing said', () => {
    const r = rig(at(5, 'night', 120));
    expect(r.sys.smash('pen.gate')).toBe(true);
    expect(r.people.story.flags['broke.pen.gate']).toBe(5);
    expect(r.people.trust.fen).toBe(start('fen'));
    expect(r.toasts).toEqual([]);
    expect(r.sounds.story.map(([id]) => id)).toEqual(['timber']);
    expect(r.sys.smash('pen.gate')).toBe(false); // broken already
    expect(r.sys.smash('nowhere')).toBe(false);
  });
});

describe('ignite', () => {
  test('burns what fire burns, once', () => {
    const r = rig(at(5, 'day', 150));
    expect(r.sys.ignite('door.healer')).toBe(true);
    expect(r.sys.ignite('door.healer')).toBe(false);
    expect(r.sys.ignite('nope')).toBe(false);
    expect(r.people.trust.juno).toBe(start('juno'));
    r.frames(Math.round(BURN_SECONDS / DT) + 1);
    expect(lookOf(r.people.story.flags, 'door.healer')).toBe('burnt');
    expect(r.sys.ignite('door.healer')).toBe(false);
  });
});

describe("stage 6's root walls", () => {
  const ROOTS = rootBreakables(WORLD);
  const ROOT1 = ROOTS[1];

  test('a root wall burns by ignite alone, for BURN_SECONDS, and costs nobody', () => {
    const everyone = fresh();
    const trust = { ...everyone.trust };
    const r = rig(at(20, 'day', 150), { people: everyone, roots: ROOTS, swings: 6 });
    expect(r.sys.ignite('root.1')).toBe(true);
    expect(r.sys.ignite('root.1')).toBe(false); // burning
    expect(r.stories('fire')).toBe(1);
    r.frames(Math.round(6.1 / DT));
    expect(BURN_SECONDS).toBe(6);
    expect(lookOf(r.people.story.flags, 'root.1')).toBe('burnt');
    expect(r.people.story.flags[burntFlag('root.1')]).toBe(20);
    expect(r.people.trust).toEqual(trust);
    expect(r.toasts).toEqual([]);
    expect(r.swings()).toBe(6); // the story spends the brand's swing, not the system
    expect(r.sys.ignite('root.1')).toBe(false); // burnt
  });

  test('no anchor, no ram, no mend and no use for a root wall', () => {
    const r = rig(at(20, 'day', 150), { roots: ROOTS, swings: 6 });
    r.player.crouched = true;
    r.stand(ROOT1.spot.x, ROOT1.spot.z, ROOT1.spot.yaw);
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.id.startsWith('root.'))).toBe(false);
    expect(r.sys.ram(ROOT1.at.x, ROOT1.at.z, 2)).toEqual([]);
    const f = r.frame();
    expect(r.sys.use({ kind: 'break', id: 'root.1', act: 'burn', prompt: '', verb: '' }, f)).toBe(true);
    expect(r.swings()).toBe(6); // Use names no root wall: nothing was lit
    expect(r.sys.ignite('root.1')).toBe(true);
  });

  test('a root burn still going at dawn is finished then, as fire', () => {
    const r = rig(at(20, 'night', 200), { roots: ROOTS });
    r.sys.ignite('root.2');
    r.sys.onDawn(20);
    expect(lookOf(r.people.story.flags, 'root.2')).toBe('burnt');
    expect(r.toasts.some((t) => /root/i.test(t))).toBe(false);
  });

  test('without host.roots, a root id is no piece', () => {
    const r = rig(at(20, 'day', 150));
    expect(r.sys.ignite('root.1')).toBe(false);
  });
});

describe('Ewan (Review Focus 3)', () => {
  const broken = (logs = 3): PeopleState => {
    const st = fresh();
    setBroken(st, 'pen.gate', 5, 'broken');
    st.stores.logs = logs;
    return st;
  };
  const ewan = () => pose('ewan', -12.3, 38);

  test('staged at the piece, chopping, the day after it broke', () => {
    const r = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()] });
    r.frame();
    const s = r.lastStage();
    expect(s).toHaveLength(1);
    expect(s![0]).toMatchObject({ id: 'ewan', yaw: 0, motion: 'chop' });
    expect(s![0].x).toBeCloseTo(38, 6);
    expect(s![0].z).toBeCloseTo(-11.57, 6);
  });

  test('his hammer knocks every MEND_KNOCK after he is staged, heard within MEND_HEAR', () => {
    const near = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()] });
    near.stand(GATE.at.x, GATE.at.z + 10, 0);
    near.frames(31);
    expect(near.tools('hammer')).toBe(2);
    const far = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()] });
    far.stand(GATE.at.x, GATE.at.z + 31, 0);
    far.frames(31);
    expect(far.tools('hammer')).toBe(0);
  });

  test('in view from the first step, he is never staged', () => {
    const r = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()], seen: ['ewan'] });
    r.frames(20);
    expect(r.stages.every((s) => s === null)).toBe(true);
  });

  test('the dawn: he mends it for a log', () => {
    const r = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()] });
    r.frame();
    r.sys.onDawn(6);
    expect(r.toasts).toEqual(['Ewan mended the pen gate overnight.']);
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('intact');
    expect(r.people.stores.logs).toBe(2);
  });

  test('the dawn in a beta run: Ewan a Husk (not in the base), nothing mended; brought back, he mends (beta 15a)', () => {
    const gone = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()], inBase: ['rook', 'mara'] });
    gone.frame();
    gone.sys.onDawn(6);
    expect(gone.toasts).toEqual([]);
    expect(lookOf(gone.people.story.flags, 'pen.gate')).not.toBe('intact');
    const back = rig(at(6, 'day', 100), { people: broken(), poses: [ewan()], inBase: ['ewan'] });
    back.frame();
    back.sys.onDawn(6);
    expect(back.toasts).toEqual(['Ewan mended the pen gate overnight.']);
  });

  test("the build's fix mends the doors it is about: every broken house door whole at that dawn, Ewan or no Ewan, nothing else", () => {
    const people = broken(0), flags = people.story.flags;
    setBroken(people, 'door.hut3', 6, 'broken');
    setBroken(people, 'door.hut4', 6, 'burnt');
    const r = rig(at(6, 'night', 100), { people, inBase: ['rook'], doorsFixed: [6] });
    r.sys.onDawn(5); // no such fix that night
    expect(lookOf(flags, 'door.hut3')).toBe('broken');
    r.sys.onDawn(6);
    expect([lookOf(flags, 'door.hut3'), lookOf(flags, 'door.hut4'), lookOf(flags, 'pen.gate')]).toEqual(['intact', 'intact', 'broken']);
    expect(r.toasts).toEqual([]); // the patch note has said it
  });

  test('no logs: nothing staged, nothing mended', () => {
    const r = rig(at(6, 'day', 100), { people: broken(0), poses: [ewan()] });
    r.frames(5);
    expect(r.stages.every((s) => s === null)).toBe(true);
    r.sys.onDawn(6);
    expect(lookOf(r.people.story.flags, 'pen.gate')).toBe('broken');
    expect(r.toasts).toEqual([]);
  });
});

describe('the wreck', () => {
  const cell = wreckCell(WORLD, SEED, 7)!;

  test('on day 7 it is there; six strikes give the salvage and cost nobody', () => {
    expect(cell).not.toBeNull();
    const c = cellCenter(cell);
    const r = rig(at(7, 'day', 150), { poses: [pose('cass', c.x + 3, c.z)] });
    r.stand(c.x, c.z, 0);
    expect(breakTarget(r)).toMatchObject({ id: 'wreck', act: 'strike' });
    const before = { ...r.people.stores }, trust = { ...r.people.trust };
    r.strikes(6);
    expect(r.people.stores.logs).toBe(before.logs + 2);
    expect(r.people.stores.cloth).toBe(before.cloth + 1);
    expect(r.toasts).toEqual([SALVAGE_TOAST]);
    expect(r.people.trust).toEqual(trust);
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.id === 'wreck')).toBe(false);
  });

  test('on day 6 there is none', () => {
    const r = rig(at(6, 'day', 150));
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.id === 'wreck')).toBe(false);
  });
});

describe('what a step costs (RN-9)', () => {
  test('out of reach of every piece, nothing is offered and nothing is built for it: no search of the people, the one empty list', () => {
    const r = rig(at(7, 'day', 150), { poses: [pose('bram', 38, -5.57)], remembers: ['bram'], swings: 2 });
    r.stand(300, 300, 0); // out in the maze, on a wreck day, with an axe-holder who remembers and a brand in hand
    const reads = r.poseReads();
    const none = r.sys.anchors(r.tp());
    expect(none).toEqual([]);
    expect(r.sys.anchors(r.tp())).toBe(none); // the same list every step: no new one
    expect(r.poseReads()).toBe(reads); // nobody was looked for
    r.frames(5);
    expect(r.poseReads()).toBe(reads);
  });

  test('in reach, only the pieces in reach are offered, and the one Use finds is the one it found before', () => {
    const r = rig(at(5, 'day', 150), { poses: [pose('bram', 38, -5.57)], remembers: ['bram'] });
    atGate(r);
    const offered = r.sys.anchors(r.tp());
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.length).toBeLessThan(BASE_BREAKABLES.length);
    for (const a of offered) expect(Math.hypot(a.x - r.player.x, a.z - r.player.z)).toBeLessThanOrEqual(a.reach);
    expect(breakTarget(r)).toEqual({ kind: 'break', id: 'pen.gate', act: 'ask', prompt: 'Ask Bram to break the pen gate', verb: 'Ask' });
    // On the very edge of its reach it is still offered, as findInteraction would take it: the same test, not a tighter one.
    r.stand(GATE.at.x, GATE.at.z + GATE.reach, Math.PI);
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.id === 'pen.gate')).toBe(true);
    r.stand(GATE.at.x, GATE.at.z + GATE.reach + 0.01, Math.PI);
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'break' && a.target.id === 'pen.gate')).toBe(false);
  });

  test('the people staged at work are handed over in one list, refilled each step, and null when there are none', () => {
    const r = rig(at(5, 'day', 150), { poses: [pose('bram', 38, -5.57)], remembers: ['bram'] });
    r.frames(3);
    expect(r.stages.every((s) => s === null)).toBe(true);
    atGate(r);
    r.frame(true); // Bram is asked
    r.frames(20);
    const lists = new Set(r.stages.filter((s) => s !== null));
    expect(lists.size).toBe(1); // twenty-one steps, one list
    expect(r.lastStage()).toMatchObject([{ id: 'bram' }]);
  });
});

describe('the journal and the view', () => {
  test('no anchors while the journal is open', () => {
    const r = rig(at(5, 'day', 150));
    r.journal(true);
    expect(r.sys.anchors(r.tp())).toEqual([]);
  });

  test('the root is in the scene; the view is applied as the system is made and not again until something changes', () => {
    const apply = vi.spyOn(BreakablesView.prototype, 'apply');
    const r = rig(at(5, 'day', 150));
    expect(r.scene.getObjectByName('breakables')).toBe(r.sys.root);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.results[0].value).toBe(true);
    r.frame();
    r.frame();
    expect(apply).toHaveBeenCalledTimes(1);
    r.sys.ram(38, -12.5, 1);
    r.frame();
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.results[1].value).toBe(true);
    r.sys.dispose();
    expect(r.scene.getObjectByName('breakables')).toBeUndefined();
    apply.mockRestore();
  });

  test("before the first step the pen's gate and fences are drawn: a run that starts paused or under a fade never shows the pen open (RN-4)", () => {
    const drawn = (r: Rig, name: string): number => {
      const m = r.sys.view.getObjectByName(name) as THREE.Mesh;
      return m.visible ? (m.geometry.getAttribute('position')?.count ?? 0) : 0;
    };
    const r = rig(at(5, 'day', 150)); // no frame: the run is paused, or its first frames are under the dawn's fade
    const whole = drawn(r, 'breakPieces:wood');
    expect(whole).toBeGreaterThan(0);
    expect(drawn(r, 'breakWreck:wood')).toBe(0); // day 5: no wreck yet
    r.frame();
    expect(drawn(r, 'breakPieces:wood')).toBe(whole); // the first step changes nothing: no pop
    // A saved run comes back as it was left: the gate broken, and from day 7 the wreck in its cell.
    const people = fresh();
    setBroken(people, 'pen.gate', 6, 'broken');
    const later = rig(at(7, 'day', 150), { people });
    expect(drawn(later, 'breakPieces:wood')).toBeGreaterThan(0);
    expect(drawn(later, 'breakPieces:wood')).not.toBe(whole);
    expect(drawn(later, 'breakWreck:wood')).toBeGreaterThan(0);
  });
});
