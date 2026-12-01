import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { anchorOf, cellCenter, SIDE_UNIT } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { HUSK_HOLDS, huskOf, ownerOf, type HuskOwner } from '../../src/people/husks';
import { cameFlag, lost } from '../../src/people/lives';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import type { Beat, HuskView, StageCall, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { FREE_RULES } from '../../src/story/beat';
import { makeBeats, runBeats, type BeatsOut } from '../../src/story/beats';
import {
  AGREED, MISSED_TOAST, REFUSED, RESOLVE_MAX, RESOLVE_SECONDS, SAY_MIN, SAY_SECONDS, STAND_LINES, STAND_PROMPTS, WALK_OUT_SECONDS, YOU_FREE,
  makeExitBeats, sayFor,
} from '../../src/story/beats/exit';
import { recordEnding, withFreed, type EndingsBook } from '../../src/story/book';
import { exitSites, newTally, standLayout, standTargets, type StandLayout } from '../../src/story/exitStand';
import { aimAt, aimRay, type ShotTarget } from '../../src/story/gun';
import { mission } from '../../src/story/ids';
import { readFor, resolveAt, sceneEnd } from '../../src/story/scene';
import { ACT34_SCENES } from '../../src/story/scenes/act34';
import { gateLines, insideGate } from '../../src/story/sites';
import { heldLine, peopleCards, peopleRows } from '../../src/ui/peopleTab';
import { newStory, type StorySave } from '../../src/story/state';

// The exit night (stage 6, Decisions 15 to 23): the start at dusk, the walk with everyone, the door, the stand with
// twenty bullets, and the arithmetic end to end.

const DAY = 42;
const world = createWorld(1);
const EYE = CONFIG.PLAYER.eye;
const COLUMN: NpcId[] = CAST.map((d) => d.id);
const CHEST = 1.2;

const pose = (id: NpcId, i: number): NpcPose => {
  const s = placeSpot('campfire', i);
  return { id, x: s.x, z: s.z, yaw: s.yaw, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true };
};

interface Rig {
  ctx: StoryCtx;
  beats: Beat[];
  story: StorySave;
  seen: Set<NpcId>;
  /** One frame with these inputs: what the beats say. */
  run(...inputs: StoryInput[]): BeatsOut;
}

/** On day DAY by daylight, in the base, the council done the day before (final.day DAY), everyone come and at the fire. */
function rig(trust: Partial<Record<NpcId, number>> = {}): Rig {
  const people = newPeople();
  for (const id of ['code', 'exit', 'box', 'council'] as const) setFlag(people, mission(id), DAY - 1);
  for (const d of CAST) if (d.arrivesOn !== undefined) setFlag(people, cameFlag(d.id), 10);
  for (const [id, v] of Object.entries(trust)) people.trust[id as NpcId] = v;
  const story = newStory();
  story.final = { day: DAY, live: false, column: [], taken: [] };
  const seen = new Set<NpcId>();
  const ctx = {
    seed: 1, world, tp: { day: DAY, phase: 'day', t: 100 }, dt: 0.1, people, story, run: newRun(), talking: null, husks: [] as HuskView[],
    book: {}, poses: CAST.map((d, i) => pose(d.id, i)), seenBy: (id: NpcId) => seen.has(id),
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
  } as unknown as StoryCtx;
  const beats = makeExitBeats();
  return { ctx, beats, story, seen, run: (...inputs) => runBeats(beats, ctx, inputs) };
}

const kinds = <K extends StoryCue['kind']>(cues: readonly StoryCue[], kind: K) => cues.filter((c): c is Extract<StoryCue, { kind: K }> => c.kind === kind);
const scenes = (cues: readonly StoryCue[]) => kinds(cues, 'scene').map((c) => c.id);
const atDusk = (r: Rig, day = DAY): void => { r.ctx.tp = { day, phase: 'dusk', t: 0 }; };

/** Live at dusk: the start has run, the jamming is over. */
function live(trust?: Partial<Record<NpcId, number>>): Rig {
  const r = rig(trust);
  atDusk(r);
  r.run({ kind: 'clock', e: { type: 'phase', phase: 'dusk', day: DAY } });
  r.run({ kind: 'sceneDone', id: 'finalStart', skipped: false });
  return r;
}

const layoutOf = (column: readonly NpcId[] = COLUMN): StandLayout =>
  standLayout(world.exit, 1, [0, ...column.map((id) => huskOf(id))].sort((a, b) => a - b), column);

/** Through the door and handed back on the stand's spot, armed. */
function armed(trust?: Partial<Record<NpcId, number>>): Rig & { layout: StandLayout } {
  const r = live(trust);
  r.run({ kind: 'panel', result: 'win' });
  const place = kinds(r.run({ kind: 'sceneDone', id: 'ending', skipped: false }).cues, 'place')[0];
  r.ctx.player.x = place.spot.x;
  r.ctx.player.z = place.spot.z;
  r.ctx.player.yaw = place.spot.yaw;
  return Object.assign(r, { layout: layoutOf(r.story.final!.column) });
}

/** The look from the stand's spot at (x, z), `y` m up: a fire input. */
function fireAt(r: Rig, x: number, z: number, y = CHEST): StoryInput {
  const dx = x - r.ctx.player.x, dz = z - r.ctx.player.z;
  return { kind: 'fire', yaw: Math.atan2(dx, -dz), pitch: Math.atan2(y - EYE, Math.hypot(dx, dz)) };
}
const husk = (r: Rig & { layout: StandLayout }, id: number): StoryInput => {
  const h = r.layout.husks.find((q) => q.id === id)!;
  return fireAt(r, h.x, h.z);
};
const SKY: StoryInput = { kind: 'fire', yaw: 0, pitch: 1.2 };

/** `seconds` of frames of 0.1 s; the cues of all of them. */
function wait(r: Rig, seconds: number): StoryCue[] {
  const cues: StoryCue[] = [];
  r.ctx.dt = 0.1;
  for (let t = 0; t < seconds - 1e-9; t += 0.1) cues.push(...r.run().cues);
  return cues;
}
const callOf = (out: BeatsOut, id: NpcId): StageCall | undefined => out.stage.find((c) => c.id === id);

/**
 * Frames of 0.1 s until the stand's ending is cued (an `end`, or ending 10's `ending`) or `max` s have passed: every
 * cue, with the seconds it came at. The ending waits for the last line said to be read (SP-3), so it has no one time.
 */
function played(r: Rig, max = 180): { at: number; cue: StoryCue }[] {
  const got: { at: number; cue: StoryCue }[] = [];
  r.ctx.dt = 0.1;
  for (let i = 1; i <= max * 10; i++) {
    const cues = r.run().cues;
    for (const cue of cues) got.push({ at: i / 10, cue });
    if (cues.some((c) => c.kind === 'end' || c.kind === 'ending')) break;
  }
  return got;
}
const toEnd = (r: Rig): StoryCue[] => played(r).map((p) => p.cue);

describe('the start', () => {
  test('at dusk on day 42 in the base it cues finalStart at the fire, and the column is the 19 in cast order', () => {
    const r = rig();
    atDusk(r);
    const out = r.run({ kind: 'clock', e: { type: 'phase', phase: 'dusk', day: DAY } });
    const [cue] = kinds(out.cues, 'scene');
    expect(cue.id).toBe('finalStart');
    expect(cue.site?.campfire).toEqual(placeSpot('campfire', 0));
    expect(cue.site?.crowd).toEqual(COLUMN);
    expect(r.story.final).toEqual({ day: DAY, live: true, column: COLUMN, taken: [] });
    expect(COLUMN).toHaveLength(19);
    expect(JSON.stringify(out.cues)).not.toContain('finalSave');
  });

  test('a newcomer not come, or someone dead, does not follow; someone asleep does', () => {
    const r = rig();
    setFlag(r.ctx.people, cameFlag('tove'), DAY + 3);
    setFlag(r.ctx.people, 'dead.fen', 20);
    r.ctx.poses = r.ctx.poses.map((p) => (p.id === 'kit' ? { ...p, activity: 'sleep' as const } : p));
    r.ctx.tp = { day: DAY, phase: 'night', t: 10 };
    r.run();
    expect(r.story.final!.column).toEqual(COLUMN.filter((id) => id !== 'tove' && id !== 'fen'));
  });

  test('while live the night and the gates are held and the exit is live, with no noise; before it the world is free', () => {
    expect(rig().run().rules).toEqual(FREE_RULES);
    const r = live();
    const { rules } = r.run();
    expect(rules).toMatchObject({ holdNight: true, gatesHeld: true, exitLive: true, noisy: false, sleep: false });
  });

  test('at that dusk out of the base: the missed toast, and the night is the next day', () => {
    const r = rig();
    r.ctx.player.inBase = false;
    atDusk(r);
    const out = r.run();
    expect(kinds(out.cues, 'toast')).toEqual([{ kind: 'toast', text: MISSED_TOAST }]);
    expect(r.story.final).toEqual({ day: DAY + 1, live: false, column: [], taken: [] });
    expect(scenes(out.cues)).toEqual([]);
  });

  test('dueAt: not by daylight, not at dawn, not the day before; the first frame in the night of a later day starts it', () => {
    const r = rig();
    for (const tp of [{ day: DAY - 1, phase: 'dusk' }, { day: DAY, phase: 'day' }, { day: DAY, phase: 'dawn' }] as const) {
      r.ctx.tp = { ...tp, t: 5 };
      expect(r.run().cues, JSON.stringify(tp)).toEqual([]);
    }
    expect(r.story.final!.live).toBe(false);
    r.ctx.tp = { day: DAY + 2, phase: 'night', t: 3 };
    expect(scenes(r.run().cues)).toEqual(['finalStart']);
    expect(scenes(r.run().cues)).toEqual([]);
  });

  test('the walk: everyone in the column behind you, the guide on the exit door, and the beams once finalStart is over', () => {
    const r = rig();
    atDusk(r);
    r.run();
    expect(r.run().props.filter((p) => p.id === 'timber')).toEqual([]);
    const out = r.run({ kind: 'sceneDone', id: 'finalStart', skipped: true });
    expect(out.stage).toEqual(COLUMN.map((id, index) => ({ id, role: { kind: 'column', index } })));
    const at = anchorOf(world.exit.cell, world.exit.side);
    expect(out.hud.target).toMatchObject({ x: at.x, z: at.z, label: 'exit door', mission: 'final' });
    const beams = r.run().props.filter((p) => p.id === 'timber');
    expect(beams).toHaveLength(gateLines().length);
    for (const g of gateLines()) expect(beams.some((b) => Math.hypot(b.x - insideGate(g, 0).x, b.z - insideGate(g, 0).z) < 1e-9)).toBe(true);
  });

  test('no death on the way: a Husk on the last of the column takes nobody (Review Focus 2)', () => {
    const r = live();
    const last = r.ctx.poses.find((p) => p.id === COLUMN.at(-1))!;
    r.ctx.husks = [{ id: 7, x: last.x, z: last.z, mode: 'chase' }];
    const out = r.run();
    expect(kinds(out.cues, 'removeHusk')).toEqual([]);
    expect(lost(r.ctx.people)).toEqual([]);
    expect(Object.keys(r.ctx.people.story.flags).filter((f) => f.startsWith('dead.'))).toEqual([]);
    expect(r.story.final!.taken).toEqual([]);
  });
});

describe('the door', () => {
  test('the panel cues the twenty Husks standing as the layout has them, then the ending at the door, and sets m.final', () => {
    const r = live();
    const out = r.run({ kind: 'panel', result: 'win' });
    expect(out.cues.map((c) => c.kind)).toEqual(['husks', 'scene']);
    const [stand] = kinds(out.cues, 'husks');
    expect(stand.stand).toHaveLength(20);
    expect(stand.stand).toEqual(layoutOf().husks);
    const [ending] = kinds(out.cues, 'scene');
    expect(ending.id).toBe('ending');
    expect(ending.site).toEqual(exitSites(world.exit));
    expect(hasFlag(r.ctx.people, mission('final'))).toBe(true);
    expect(r.run().props.find((p) => p.id === 'beyond')?.state).toBe('on');
    expect(r.run().props.filter((p) => p.id === 'timber')).toEqual([]);
    // A wrong code, or an unfinished panel, opens nothing.
    const w = live();
    expect(w.run({ kind: 'panel', result: 'wrong' }, { kind: 'panel', result: 'incomplete' }).cues).toEqual([]);
  });

  test('the stand: placed on the spot, armed, 20 bullets, and the one use is to ask everyone not to fire', () => {
    const r = live();
    r.run({ kind: 'panel', result: 'win' });
    const out = r.run({ kind: 'sceneDone', id: 'ending', skipped: false });
    expect(kinds(out.cues, 'place')).toEqual([{ kind: 'place', spot: layoutOf().you }]);
    const now = r.run();
    expect(now.rules).toMatchObject({ pace: 0, armed: true, sprint: false, holdNight: true });
    expect(now.hud.gun?.bullets).toBe(20);
    expect(now.hud.gun?.targets.filter((t) => t.kind === 'husk')).toHaveLength(20);
    expect(now.uses).toEqual([{ use: 'lowerGun', x: layoutOf().you.x, z: layoutOf().you.z, reach: 3, priority: 10, ...STAND_PROMPTS.lowerGun }]);
    expect(now.uses[0].prompt).toBe('Ask everyone not to fire');
    // The people hold their block places, idle.
    for (const p of layoutOf().people) expect(callOf(now, p.id)?.role).toEqual({ kind: 'hold', spot: { x: p.x, z: p.z, yaw: p.yaw }, motion: 'idle' });
  });
});

describe('the shots', () => {
  test("a hit on Husk 4 sounds the shot and sinks it; Cass walks out, and is hidden once 12 s have passed out of sight", () => {
    const r = armed();
    const out = r.run(husk(r, 4));
    expect(kinds(out.cues, 'sound')).toEqual([{ kind: 'sound', id: 'shot', at: { x: r.ctx.player.x, z: r.ctx.player.z } }]);
    expect(kinds(out.cues, 'huskDown')).toEqual([{ kind: 'huskDown', id: 4 }]);
    const after = r.run();
    expect(after.hud.gun?.bullets).toBe(19);
    expect(callOf(after, 'cass')?.role.kind).toBe('guide');
    expect(after.hud.gun?.targets.some((t) => t.kind === 'husk' && t.id === 4)).toBe(false);
    expect(after.hud.gun?.targets.some((t) => t.kind === 'person' && t.id === 'cass')).toBe(false);
    r.seen.add('cass');
    wait(r, WALK_OUT_SECONDS + 0.1);
    expect(callOf(r.run(), 'cass')?.role.kind).toBe('guide');
    r.seen.delete('cass');
    expect(callOf(r.run(), 'cass')?.role).toEqual({ kind: 'hidden' });
    r.seen.add('cass');
    expect(callOf(r.run(), 'cass')?.role).toEqual({ kind: 'hidden' });
  });

  test('a walker is not yet hidden before 12 s, unseen or not', () => {
    const r = armed();
    r.run(husk(r, 4));
    wait(r, WALK_OUT_SECONDS - 1);
    expect(callOf(r.run(), 'cass')?.role.kind).toBe('guide');
  });

  test('a shot at a person cuts to black and sinks their Husk; they are hidden from that step, never shown falling (Review Focus 2)', () => {
    const r = armed();
    const rook = r.layout.people[0];
    expect(rook.id).toBe('rook');
    const motions = new Set<string>();
    const watch = (out: BeatsOut) => {
      const call = callOf(out, 'rook');
      if (!call) return;
      motions.add(call.role.kind === 'hold' ? (call.role.motion ?? 'idle') : call.role.kind);
    };
    watch(r.run());
    const out = r.run(fireAt(r, rook.x, rook.z));
    watch(out);
    expect(kinds(out.cues, 'cut')).toEqual([{ kind: 'cut' }]);
    expect(kinds(out.cues, 'huskDown')).toEqual([{ kind: 'huskDown', id: 1 }]);
    expect(callOf(out, 'rook')?.role).toEqual({ kind: 'hidden' });
    for (let i = 0; i < 30; i++) watch(r.run());
    expect([...motions].every((m) => m === 'idle' || m === 'walk' || m === 'hidden')).toBe(true);
    expect(lost(r.ctx.people)).toEqual([]);
  });

  test('every one of the twenty can be hit, aimed at its centre chest high from the stand (Review Focus 4)', () => {
    const layout = layoutOf();
    const targets: ShotTarget[] = standTargets(newTally(), layout).filter((t) => t.kind === 'husk');
    expect(targets).toHaveLength(20);
    const { you } = layout;
    for (const h of layout.husks) {
      const dx = h.x - you.x, dz = h.z - you.z;
      const ray = aimRay(you.x, you.z, Math.atan2(dx, -dz), Math.atan2(CHEST - EYE, Math.hypot(dx, dz)));
      expect(aimAt(ray, targets), `Husk ${h.id}`).toMatchObject({ kind: 'husk', id: h.id });
    }
  });

  test('your own Husk down: the toast, and Walk out on offer', () => {
    const r = armed();
    const out = r.run(husk(r, 0));
    expect(kinds(out.cues, 'toast')).toEqual([{ kind: 'toast', text: YOU_FREE }]);
    expect(r.run().uses.map((u) => [u.use, u.prompt, u.verb])).toEqual([['walkOut', 'Walk out', 'Walk out']]);
  });

  test('a shot with your Husk standing offers nothing: Stay behind comes only once every other Husk is down (SP-2, SL-8)', () => {
    const r = armed();
    r.run(husk(r, 5));
    expect(r.run().uses).toEqual([]);
    r.run(SKY);
    expect(r.run().uses).toEqual([]);
    // Nothing ends the stand with bullets in the gun and Husks standing.
    expect(kinds(wait(r, RESOLVE_SECONDS + 1), 'end')).toEqual([]);
    expect(r.run().hud.gun?.bullets).toBe(18);
  });

  test('every other Husk down, yours standing, a bullet in hand: Stay behind, and let them go', () => {
    const r = armed();
    for (let id = 1; id < 19; id++) r.run(husk(r, id));
    expect(r.run().uses).toEqual([]);
    r.run(husk(r, 19));
    const now = r.run();
    expect(now.hud.gun?.bullets).toBe(1);
    expect(now.uses.map((u) => [u.use, u.prompt, u.verb])).toEqual([['stayBehind', 'Stay behind, and let them go', 'Stay']]);
  });
});

describe('what the stand waits for, on the HUD (SL-7)', () => {
  const line = (r: Rig): string | null => r.run().hud.objective;

  test('from the first frame it says to shoot a Husk', () => {
    expect(line(armed())).toBe(STAND_LINES.shoot);
  });

  test('after a refused ask there is no use, and the HUD still says what to do', () => {
    const r = armed({ mara: 60, ivo: 60, cass: 60, oren: 40 });
    r.run({ kind: 'use', use: 'lowerGun' });
    const now = r.run();
    expect(now.uses).toEqual([]);
    expect(now.hud.objective).toBe(STAND_LINES.refused);
    expect(STAND_LINES.refused).toMatch(/shoot/i);
    // Once a shot is fired the refusal is behind you.
    r.run(husk(r, 3));
    expect(line(r)).toBe(STAND_LINES.shoot);
  });

  test('your own Husk down: free the others or walk out', () => {
    const r = armed();
    r.run(husk(r, 0));
    expect(line(r)).toBe(STAND_LINES.free);
  });

  test('only your own Husk left, a bullet in hand: shoot it or stay; with someone shot, there is no staying', () => {
    const r = armed();
    for (let id = 1; id < 20; id++) r.run(husk(r, id));
    expect(line(r)).toBe(STAND_LINES.last);
    const k = armed();
    const rook = k.layout.people[0]; // the front of the block: nobody stands between you
    k.run(fireAt(k, rook.x, rook.z));
    for (let id = 2; id < 20; id++) k.run(husk(k, id));
    const now = k.run();
    expect(now.hud.gun?.bullets).toBe(1);
    expect(now.uses).toEqual([]);
    expect(now.hud.objective).toBe(STAND_LINES.lastAfterShot);
  });

  test('every state of the stand has a line, and none says a banned word', () => {
    for (const text of Object.values(STAND_LINES)) {
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/runner|cage/i);
    }
  });
});

describe('the arithmetic, end to end (Review Focus 1)', () => {
  const endOf = (cues: readonly StoryCue[]) => kinds(cues, 'end');

  test('twenty hits and no miss: ending 1, everyone out, m.end set', () => {
    const r = armed();
    for (const h of r.layout.husks) r.run(husk(r, h.id));
    const before = wait(r, RESOLVE_SECONDS - 0.5);
    expect(endOf(before)).toEqual([]);
    expect(hasFlag(r.ctx.people, mission('end'))).toBe(false);
    const cues = toEnd(r);
    expect(endOf(cues)).toEqual([{ kind: 'end', n: 1, ending: { out: COLUMN, stayed: [], lost: [] } }]);
    expect(hasFlag(r.ctx.people, mission('end'))).toBe(true);
    // Once: nothing more, and the world is free again.
    expect(endOf(wait(r, 2))).toEqual([]);
    expect(r.run().rules).toEqual(FREE_RULES);
  });

  test('a miss at the sky, then Husks 1 to 19: ending 4, you stay', () => {
    const r = armed();
    r.run(SKY);
    for (let id = 1; id < 20; id++) r.run(husk(r, id));
    const [end] = endOf(toEnd(r));
    expect(end.n).toBe(4);
    expect(end.ending.out).toEqual(COLUMN);
  });

  test('asking with the four wayfinders at 60: Mara agrees, ending 3, and nobody goes', () => {
    const r = armed({ mara: 60, ivo: 60, cass: 60, oren: 60 });
    const out = r.run({ kind: 'use', use: 'lowerGun' });
    expect(kinds(out.cues, 'say')).toEqual([{ kind: 'say', who: 'mara', text: AGREED }]);
    const [end] = endOf(wait(r, RESOLVE_SECONDS + 0.2));
    expect(end.n).toBe(3);
    expect(end.ending).toEqual({ out: [], stayed: COLUMN, lost: [] });
  });

  test('with Oren at 40 she refuses, the choice is gone, and the stand goes on', () => {
    const r = armed({ mara: 60, ivo: 60, cass: 60, oren: 40 });
    const out = r.run({ kind: 'use', use: 'lowerGun' });
    expect(kinds(out.cues, 'say')).toEqual([{ kind: 'say', who: 'mara', text: REFUSED }]);
    const now = r.run();
    expect(now.uses).toEqual([]);
    expect(now.rules.armed).toBe(true);
    expect(endOf(wait(r, RESOLVE_SECONDS + 1))).toEqual([]);
    r.run(husk(r, 3));
    expect(r.run().hud.gun?.bullets).toBe(19);
  });

  test('every other Husk down, then Stay behind with the last bullet kept: ending 4, and everyone else out', () => {
    const r = armed();
    for (let id = 1; id < 20; id++) r.run(husk(r, id));
    r.run({ kind: 'use', use: 'stayBehind' });
    const [end] = endOf(toEnd(r));
    expect(end.n).toBe(4);
    expect(end.ending).toEqual({ out: COLUMN, stayed: [], lost: [] });
  });

  test('a miss, your Husk and eighteen others: ending 2, with Hollis stranded and eighteen walking out', () => {
    const r = armed();
    r.run(SKY);
    for (let id = 0; id < 19; id++) r.run(husk(r, id));
    const [end] = endOf(toEnd(r));
    expect(end.n).toBe(2);
    expect(end.ending).toEqual({ out: COLUMN.filter((id) => id !== 'hollis'), stayed: ['hollis'], lost: [] });
  });

  test('twenty misses: nobody is freed, so no exit ending: the Husks come, and it is ending 10 at the nearest one (SL-4)', () => {
    const r = armed();
    for (let i = 0; i < 20; i++) r.run(SKY);
    const before = r.run();
    expect(before.hud.objective).toBe(STAND_LINES.empty);
    expect(before.hud.gun ?? null).toBeNull();
    expect(before.uses).toEqual([]);
    const cues = wait(r, RESOLVE_SECONDS + 0.2);
    expect(endOf(cues)).toEqual([]);
    const endings = kinds(cues, 'ending');
    expect(endings).toHaveLength(1);
    expect(endings[0].n).toBe(10);
    // Filmed at the Husk nearest you, which faces you.
    const { you } = r.layout;
    const dist = (h: { x: number; z: number }) => Math.hypot(h.x - you.x, h.z - you.z);
    const nearest = [...r.layout.husks].sort((a, b) => dist(a) - dist(b))[0];
    expect(endings[0].site?.site).toMatchObject({ x: nearest.x, z: nearest.z });
    // The run is not won: no `end`, m.end is not set, and the night stays held until the reload from the dawn before.
    expect(hasFlag(r.ctx.people, mission('end'))).toBe(false);
    const after = wait(r, 2);
    expect(kinds(after, 'ending')).toEqual([]);
    expect(endOf(after)).toEqual([]);
    expect(r.run().rules).toMatchObject({ pace: 0, holdNight: true, sleep: false });
  });

  test('people shot and the rest missed, every Husk standing: ending 10 too', () => {
    const r = armed();
    const rook = r.layout.people[0];
    r.run(fireAt(r, rook.x, rook.z));
    for (let i = 0; i < 19; i++) r.run(SKY);
    const cues = wait(r, RESOLVE_SECONDS + 0.2);
    expect(endOf(cues)).toEqual([]);
    expect(kinds(cues, 'ending').map((c) => c.n)).toEqual([10]);
  });

  test('your own Husk freed and all nineteen people shot: ending 2 with nobody in the column, and all nineteen lost', () => {
    const r = armed();
    for (const p of r.layout.people) r.run(fireAt(r, p.x, p.z));
    expect(r.run().hud.gun?.bullets).toBe(1);
    r.run(husk(r, 0));
    const [end] = endOf(wait(r, RESOLVE_SECONDS + 0.2));
    expect(end.n).toBe(2);
    expect(end.ending).toEqual({ out: [], stayed: [], lost: COLUMN });
  });

  test('hits on 0 to 17, then Walk out, with 7 and 12 in the book: ending 8', () => {
    const r = armed();
    let book: EndingsBook = recordEnding({}, 7, 5).book;
    book = recordEnding(book, 12, 6).book;
    r.ctx.book = book;
    for (let id = 0; id < 18; id++) r.run(husk(r, id));
    r.run({ kind: 'use', use: 'walkOut' });
    const [end] = endOf(toEnd(r));
    expect(end.n).toBe(8);
    expect(end.ending.stayed).toEqual(COLUMN.filter((id) => huskOf(id) >= 18));
  });

  test('the same without 7 and 12 in the book is ending 2', () => {
    const r = armed();
    for (let id = 0; id < 18; id++) r.run(husk(r, id));
    r.run({ kind: 'use', use: 'walkOut' });
    expect(endOf(toEnd(r))[0].n).toBe(2);
  });
});

// Spec 6.2: "Their most important memory stays inside their Husk. They get it back only when their Husk is shot at the
// exit." So each person says what theirs held as it goes down (people/husks HUSK_HOLDS), and the book hears whose it was.
describe('what each Husk held, said as it goes down (SP-3)', () => {
  const says = (cues: readonly StoryCue[]) => kinds(cues, 'say');
  const freed = (cues: readonly StoryCue[]): HuskOwner[] => kinds(cues, 'freed').map((c) => c.who);
  type Said = { at: number; cue: Extract<StoryCue, { kind: 'say' }> };
  const saidIn = (all: readonly { at: number; cue: StoryCue }[]): Said[] => all.filter((p): p is Said => p.cue.kind === 'say');
  /**
   * A stand shot at `gap` s a Husk, in the layout's order, in frames of 0.1 s, and played on to its ending: every cue
   * with the seconds it came at, and when the last shot was fired.
   */
  function shotEvery(r: Rig & { layout: StandLayout }, gap: number): { all: { at: number; cue: StoryCue }[]; lastShot: number } {
    const all: { at: number; cue: StoryCue }[] = [];
    const every = Math.round(gap * 10), ids = r.layout.husks.map((h) => h.id);
    r.ctx.dt = 0.1;
    let frame = 0;
    for (let i = 0; i < ids.length; i++) {
      for (const cue of r.run(husk(r, ids[i])).cues) all.push({ at: frame / 10, cue });
      frame++;
      for (let k = 1; k < every && i < ids.length - 1; k++, frame++) for (const cue of r.run().cues) all.push({ at: frame / 10, cue });
    }
    const lastShot = (frame - 1) / 10;
    for (const p of played(r, 60)) all.push({ at: lastShot + p.at, cue: p.cue });
    return { all, lastShot };
  }

  test("a hit on Husk 4: Cass says what hers held, in that frame, and the book is told it is hers", () => {
    const r = armed();
    const out = r.run(husk(r, 4));
    expect(says(out.cues)).toEqual([{ kind: 'say', who: 'cass', text: HUSK_HOLDS.cass }]);
    expect(freed(out.cues)).toEqual(['cass']);
    // Once: nothing of it again.
    const later = wait(r, readFor(HUSK_HOLDS.cass) + 2);
    expect(says(later)).toEqual([]);
    expect(freed(later)).toEqual([]);
  });

  test('your own Husk: your line has no speaker, beside the toast that says you can walk out', () => {
    const r = armed();
    const out = r.run(husk(r, 0));
    expect(says(out.cues)).toEqual([{ kind: 'say', who: null, text: HUSK_HOLDS.you }]);
    expect(freed(out.cues)).toEqual(['you']);
    expect(kinds(out.cues, 'toast')).toEqual([{ kind: 'toast', text: YOU_FREE }]);
  });

  test('a person shot says nothing and is not in the book: their Husk only went down with them; nor does a miss', () => {
    const r = armed();
    const rook = r.layout.people[0];
    const shot = r.run(fireAt(r, rook.x, rook.z));
    expect(kinds(shot.cues, 'cut')).toHaveLength(1);
    const miss = r.run(SKY);
    const cues = [...shot.cues, ...miss.cues, ...wait(r, 10)];
    expect(says(cues)).toEqual([]);
    expect(freed(cues)).toEqual([]);
  });

  test('sayFor: a line holds the strip about 3.5 s with one waiting, less for each more, and never under 1.5 s', () => {
    expect([1, 2, 3, 4, 5, 6, 19].map(sayFor)).toEqual([3.5, 3, 2.5, 2, 1.5, 1.5, 1.5]);
    expect([SAY_SECONDS, SAY_MIN]).toEqual([3.5, 1.5]);
    expect(RESOLVE_MAX).toBe(8);
    expect(RESOLVE_MAX).toBeGreaterThan(RESOLVE_SECONDS);
  });

  test('three Husks in three frames: the book hears each at once, and each line takes the strip only when the one before has had its time', () => {
    const r = armed();
    const shots = [4, 2, 16].map((id) => r.run(husk(r, id)).cues);
    expect(shots.map(freed)).toEqual([['cass'], ['mara'], ['wren']]);
    expect(shots.map((c) => says(c).map((l) => l.who))).toEqual([['cass'], [], []]);
    const rest = saidIn(played(r, 30));
    expect(rest.map((p) => p.cue)).toEqual([
      { kind: 'say', who: 'mara', text: HUSK_HOLDS.mara }, { kind: 'say', who: 'wren', text: HUSK_HOLDS.wren },
    ]);
    // Cass's was said 0.2 s before these frames began (two more shots of 0.1 s each). Two waited on it, then one on Mara's.
    expect(rest[0].at + 0.2).toBeGreaterThanOrEqual(sayFor(2) - 1e-6);
    expect(rest[0].at + 0.2).toBeLessThan(sayFor(2) + 0.2);
    expect(rest[1].at - rest[0].at).toBeGreaterThanOrEqual(sayFor(1) - 1e-6);
    expect(rest[1].at - rest[0].at).toBeLessThan(sayFor(1) + 0.2);
  });

  test('slow shooting, a Husk every 8 s: every line is said as its Husk goes down and stays up its whole reading time', () => {
    const r = armed();
    const { all, lastShot } = shotEvery(r, 8);
    const lines = saidIn(all), order = r.layout.husks.map((h) => h.id);
    expect(lines.map((l) => l.cue.text)).toEqual(order.map((id) => HUSK_HOLDS[ownerOf(id)!]));
    expect(lines.map((l) => l.at)).toEqual(order.map((_, i) => i * 8)); // each in its shot's own frame: nothing waits
    for (let i = 1; i < lines.length; i++) expect(lines[i].at - lines[i - 1].at).toBeGreaterThanOrEqual(readFor(lines[i - 1].cue.text));
    // The ending waits for the last of them to be read through, which is within the cap.
    const end = all.at(-1)!;
    expect(end.cue).toMatchObject({ kind: 'end', n: 1 });
    const last = lines.at(-1)!;
    expect(end.at - lastShot).toBeGreaterThanOrEqual(Math.max(RESOLVE_SECONDS, readFor(last.cue.text)) - 1e-6);
    expect(end.at - lastShot).toBeLessThan(Math.max(RESOLVE_SECONDS, readFor(last.cue.text)) + 0.2);
    expect(end.at - lastShot).toBeLessThanOrEqual(RESOLVE_MAX + 1e-6);
  });

  test('a Husk every 4 s: still every line, each as its Husk goes down, with about 3.5 s or more on the strip', () => {
    const r = armed();
    const lines = saidIn(shotEvery(r, 4).all), order = r.layout.husks.map((h) => h.id);
    expect(lines.map((l) => l.cue.text)).toEqual(order.map((id) => HUSK_HOLDS[ownerOf(id)!]));
    for (let i = 1; i < lines.length; i++) expect(lines[i].at - lines[i - 1].at).toBeGreaterThanOrEqual(SAY_SECONDS - 1e-6);
    // None waits more than the half second the line before it is still owed.
    expect(lines.map((l, i) => l.at - i * 4).every((late) => late >= 0 && late <= 0.5 + 1e-6)).toBe(true);
  });

  test('twenty shots in forty seconds: the lines keep pace, none is up under 1.5 s, and the ending starts within the cap', () => {
    const r = armed();
    const { all, lastShot } = shotEvery(r, 2);
    expect(freed(all.map((p) => p.cue))).toEqual(r.layout.husks.map((h) => ownerOf(h.id)));
    expect(lastShot).toBeCloseTo(38, 5);
    const lines = saidIn(all), order = r.layout.husks.map((h) => h.id);
    // In the order shot, with no line twice; most are said, and no line lags its shot by more than a few lines' time.
    expect(lines.map((l) => l.cue.text)).toEqual(order.slice(0, lines.length).map((id) => HUSK_HOLDS[ownerOf(id)!]));
    expect(lines.length).toBeGreaterThanOrEqual(17);
    for (let i = 0; i < lines.length; i++) expect(lines[i].at - i * 2, `line ${i}`).toBeLessThanOrEqual(10);
    for (let i = 1; i < lines.length; i++) expect(lines[i].at - lines[i - 1].at, `line ${i}`).toBeGreaterThanOrEqual(SAY_MIN - 1e-6);
    const end = all.at(-1)!;
    expect(end.cue).toMatchObject({ kind: 'end', n: 1, ending: { out: COLUMN, stayed: [], lost: [] } });
    expect(end.at - lastShot).toBeGreaterThanOrEqual(RESOLVE_SECONDS - 1e-6);
    expect(end.at - lastShot).toBeLessThanOrEqual(RESOLVE_MAX + 0.1 + 1e-6);
    // The last line said had its least time before the ending, and nothing is said after it.
    expect(end.at - lines.at(-1)!.at).toBeGreaterThanOrEqual(SAY_MIN - 1e-6);
    expect(says(wait(r, 20))).toEqual([]);
  });

  test('all twenty in two seconds: the ending still starts within the cap, and a line never shown is on its People card all the same', () => {
    const r = armed();
    const first = r.layout.husks.map((h) => r.run(husk(r, h.id)).cues);
    const all = [...first.flat().map((cue) => ({ at: 0, cue })), ...played(r, 60)];
    const end = all.at(-1)!;
    expect(end.cue).toMatchObject({ kind: 'end', n: 1 });
    expect(end.at).toBeGreaterThanOrEqual(RESOLVE_SECONDS - 1e-6);
    expect(end.at).toBeLessThanOrEqual(RESOLVE_MAX + 0.1 + 1e-6);
    const shown = saidIn(all).map((l) => l.cue.text);
    expect(shown.length).toBeGreaterThanOrEqual(4);
    expect(shown.length).toBeLessThan(20);
    expect(new Set(shown).size).toBe(shown.length);
    expect(says(wait(r, 20))).toEqual([]);
    // Every freed person was told to the book as their Husk went down, shown or not: the book is what the People tab reads.
    const book = withFreed({}, freed(all.map((p) => p.cue)));
    expect(book.freed).toHaveLength(20);
    const unshown = r.layout.husks.map((h) => ownerOf(h.id)!).filter((o) => !shown.includes(HUSK_HOLDS[o]));
    expect(unshown.length).toBeGreaterThan(0);
    interface El { className: string; textContent: string; kids: El[] }
    const doc = {
      createElement: () => {
        const e: El = { className: '', textContent: '', kids: [] };
        return Object.assign(e, { setAttribute: () => {}, appendChild: (c: El) => (e.kids.push(c), c), append: (...cs: El[]) => void e.kids.push(...cs) });
      },
    } as unknown as Document;
    for (const d of CAST) setFlag(r.ctx.people, `met.${d.id}`, 1);
    const cards = peopleCards(doc, peopleRows(r.ctx.people, DAY), book.freed) as unknown as El[];
    const held = cards.flatMap((c) => c.kids.filter((k) => k.className.includes('journal-person-held')).map((k) => k.textContent));
    for (const o of unshown) expect(held, o).toContain(heldLine(o));
    expect(held).toHaveLength(20);
  });

  test('one Husk and Walk out: the line is read within the wait, so the ending comes at RESOLVE_SECONDS as before', () => {
    const r = armed();
    r.run(husk(r, 0));
    r.run({ kind: 'use', use: 'walkOut' });
    const all = played(r);
    expect(all.at(-1)).toMatchObject({ cue: { kind: 'end', n: 2 } });
    expect(all.at(-1)!.at).toBeGreaterThanOrEqual(RESOLVE_SECONDS - 1e-6);
    expect(all.at(-1)!.at).toBeLessThan(RESOLVE_SECONDS + 0.15);
  });

  // Spec 8: Mara's real name is learnt only through the wrong password and the false-name mission after it ("None of
  // these appear on a first play"). The stand is a first play's to see, so nothing of it says the name.
  test("nothing at the stand gives Mara's real name: every line said, every toast, the HUD and the prompts, with every Husk shot", () => {
    const r = armed();
    expect(hasFlag(r.ctx.people, mission('falsename'))).toBe(false);
    const shown: string[] = [];
    const note = (out: BeatsOut): void => {
      for (const c of out.cues) if (c.kind === 'say' || c.kind === 'toast') shown.push(c.text);
      if (out.hud.objective) shown.push(out.hud.objective);
      for (const u of out.uses) shown.push(u.prompt, u.verb);
    };
    note(r.run());
    for (const h of r.layout.husks) note(r.run(husk(r, h.id)));
    r.ctx.dt = 0.1;
    for (let i = 0; i < 1200; i++) note(r.run());
    expect(shown).toContain(HUSK_HOLDS.mara);
    for (const text of shown) expect(text).not.toMatch(/lena/i);
  });

  test("Mara's refusal is read before the first Husk's line: a shot straight after it does not cover it", () => {
    const r = armed({ mara: 60, ivo: 60, cass: 60, oren: 40 });
    expect(says(r.run({ kind: 'use', use: 'lowerGun' }).cues)).toEqual([{ kind: 'say', who: 'mara', text: REFUSED }]);
    expect(says(r.run(husk(r, 3)).cues)).toEqual([]);
    const next = played(r, 10).filter((p) => p.cue.kind === 'say');
    expect(next.map((p) => p.cue)).toEqual([{ kind: 'say', who: 'ivo', text: HUSK_HOLDS.ivo }]);
    expect(next[0].at + 0.1).toBeGreaterThanOrEqual(readFor(REFUSED) - 1e-6);
    expect(next[0].at + 0.1).toBeLessThan(readFor(REFUSED) + 0.2);
  });

  // NF-3, the stand's half: a person shot says nothing more. The cut that ends them takes the line that was being said
  // off the strip (Game's `cut`), so the beat counts that line as over: it held the strip for its whole reading time.
  test("Mara shot as her refusal is up: her words hold the strip no longer, the next Husk's line is up in the step it goes down, and nothing of hers is said after (NF-3)", () => {
    const r = armed({ mara: 60, ivo: 60, cass: 60, oren: 40 });
    r.ctx.dt = 0.1;
    expect(says(r.run({ kind: 'use', use: 'lowerGun' }).cues)).toEqual([{ kind: 'say', who: 'mara', text: REFUSED }]);
    const mara = r.layout.people.find((p) => p.id === 'mara')!;
    expect(r.run(fireAt(r, mara.x, mara.z)).cues.filter((c) => c.kind !== 'sound')).toEqual([{ kind: 'cut' }, { kind: 'huskDown', id: huskOf('mara') }]);
    // Her line had most of its reading time still to run. The next Husk down says its line at once, not after it.
    expect(readFor(REFUSED)).toBeGreaterThan(1);
    expect(says(r.run(husk(r, huskOf('ivo'))).cues)).toEqual([{ kind: 'say', who: 'ivo', text: HUSK_HOLDS.ivo }]);
    // On to the ending: every line after the shot is a Husk's, and none is hers.
    for (const h of r.layout.husks) if (h.id !== huskOf('ivo') && h.id !== huskOf('mara')) r.run(husk(r, h.id));
    const after = saidIn(played(r, 30)).map((l) => l.cue.who);
    expect(after.length).toBeGreaterThan(0);
    expect(after).not.toContain('mara');
  });

  test("a Husk's line is up, another waits, and somebody is shot: the one waiting takes the strip in that step, after the cut, so the cut does not take it down too (NF-3)", () => {
    const r = armed();
    r.ctx.dt = 0.1;
    expect(says(r.run(husk(r, huskOf('ivo'))).cues)).toEqual([{ kind: 'say', who: 'ivo', text: HUSK_HOLDS.ivo }]);
    expect(says(r.run(husk(r, huskOf('cass'))).cues)).toEqual([]); // Ivo's is being read: hers waits its turn
    const rook = r.layout.people[0];
    const shot = r.run(fireAt(r, rook.x, rook.z)).cues.filter((c) => c.kind === 'cut' || c.kind === 'say');
    expect(shot).toEqual([{ kind: 'cut' }, { kind: 'say', who: 'cass', text: HUSK_HOLDS.cass }]);
    // And hers has its own time from there: the next one down waits for it as for any line.
    expect(says(r.run(husk(r, huskOf('oren'))).cues)).toEqual([]);
  });
});

describe('the scenes', () => {
  test("ending's lines are Mara's and Rook's three, and it hands back on the stand's spot", () => {
    const s = ACT34_SCENES.ending!;
    expect(s.lines.map((l) => [l.who, l.text])).toEqual([
      ['mara', 'Here. Twenty.'],
      ['rook', 'Every one you hit, one of us walks.'],
      ['mara', 'Know them by what they wear. Then take your time.'],
    ]);
    expect(s.cast.map((c) => c.who)).toEqual(['mara', 'rook']);
    expect(s.crowd).toBeUndefined();
    const site = exitSites(world.exit);
    const you = layoutOf().you;
    const anchors = { player: you, npc: () => you, place: placeSpot, site };
    const end = sceneEnd(s, anchors);
    expect(end.x).toBeCloseTo(you.x);
    expect(end.z).toBeCloseTo(you.z);
    expect(Math.cos(end.yaw - you.yaw)).toBeCloseTo(1);
    // The camera stands at your eye there, looking out.
    const eye = resolveAt(s.camera[0].eye, anchors);
    expect(Math.hypot(eye.x - you.x, eye.z - you.z)).toBeLessThan(1e-9);
    expect(s.length).toBe(10);
  });

  test('no council or finalStart line speaks of the code, rule three, the trap or the core', () => {
    for (const id of ['council', 'finalStart'] as const) for (const l of ACT34_SCENES[id]!.lines) expect(l.text, id).not.toMatch(/code|rule three|trap|core/i);
  });

  test('the exit side of the door: the ending is filmed facing out of it', () => {
    const [ux, uz] = SIDE_UNIT[world.exit.side];
    const c = cellCenter(world.exit.cell);
    const { exit } = exitSites(world.exit);
    expect(exit!.x).toBeCloseTo(c.x + (ux * CONFIG.CELL) / 2);
    expect(exit!.z).toBeCloseTo(c.z + (uz * CONFIG.CELL) / 2);
    expect(Math.sin(exit!.yaw)).toBeCloseTo(ux);
  });
});

test('the exit beats are among the story\'s beats', () => {
  expect(makeBeats().map((b) => b.id)).toEqual(expect.arrayContaining(['exit.start', 'exit.door']));
});
