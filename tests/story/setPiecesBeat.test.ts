import { humanityOf } from '../../src/story/humanity';
import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, DIRS, EDGE_COUNT, cellCenter, edgeBetween, edgeCells, neighbor, worldToCell } from '../../src/core/grid';
import { createWorld, type World } from '../../src/core/world';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { APPROACH, SEAL_AFTER, newPieceRun, setPiecesBeat, type PieceRun } from '../../src/story/beats/setPieces';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { pieceSites, type PieceSite } from '../../src/story/setPieces';
import { ON_WALL, ROOM } from '../../src/story/beats/climb';
import type { PieceId } from '../../src/story/pieceIds';
import { S20_NOTES } from '../../src/story/script/s20';

// S20: the six set pieces in a run (story/beats/setPieces), driven step by step.

const W = createWorld(4);
const site = (id: PieceId): PieceSite => pieceSites(W).find((s) => s.id === id)!;
const day = (d: number, t = 3000): TimePoint => ({ day: d, phase: 'day', t });

function rig(dev: DevSave = newDev(), d = 2, world: World = W) {
  const run: PieceRun = newPieceRun();
  const beat = setPiecesBeat(run);
  const st = { walls: new Uint8Array(EDGE_COUNT), x: 0, z: 0, yaw: Math.PI, up: null as null | { y: number }, husks: [] as { id: number; x: number; z: number; mode: string }[], tp: day(d) };
  const said: string[] = [], logs: string[] = [], cues: StoryCue[] = [];
  const ctx = (dt: number): StoryCtx => ({
    seed: 7, world, tp: st.tp, dt, dev, walls: st.walls,
    player: { x: st.x, z: st.z, yaw: st.yaw, cell: worldToCell(st.x, st.z) },
    story: { climb: { up: st.up }, climbKept: { nowallPass: -1, flatPass: -1 } }, husks: st.husks,
  }) as unknown as StoryCtx;
  const step = (dt = 0.1, inputs: StoryInput[] = []): void => {
    const out: StoryCue[] = [];
    beat.step(ctx(dt), inputs, out);
    for (const c of out) {
      cues.push(c);
      if (c.kind === 'say' && c.who === 'dev') {
        said.push(c.id);
        appendEntry(dev, entryAt(dev, st.tp, 'said', c.id, 'b'));
      }
      if (c.kind === 'log') {
        logs.push(`${c.subject} ${c.place}`);
        appendEntry(dev, entryAt(dev, st.tp, c.log, c.subject, c.place));
      }
    }
  };
  const wait = (s: number, inputs: StoryInput[] = []): void => {
    for (let i = 0; i < Math.round(s * 10); i++) step(0.1, i === 0 ? inputs : []);
  };
  const at = (x: number, z: number, yaw = st.yaw): void => {
    Object.assign(st, { x, z, yaw });
  };
  return { run, beat, st, said, logs, cues, ctx, step, wait, at, dev };
}
/** `m` metres out from a piece the way it faces (forward = (sin yaw, -cos yaw)). */
const toward = (s: PieceSite, m: number): [number, number] => [s.x + Math.sin(s.yaw) * m, s.z - Math.cos(s.yaw) * m];
/** An edge's two cells, the one on the piece's side first. */
const sides = (s: PieceSite, e: number): [number, number] => {
  const [a, b] = edgeCells(e), pa = cellCenter(a), pb = cellCenter(b);
  return Math.hypot(pa.x - s.x, pa.z - s.z) <= Math.hypot(pb.x - s.x, pb.z - s.z) ? [a, b] : [b, a];
};
const use = (u: string): StoryInput => ({ kind: 'use', use: u }) as StoryInput;
const centre = (cell: number): [number, number] => {
  const p = cellCenter(cell);
  return [p.x, p.z];
};

describe('the Two Doors', () => {
  test('a prediction on the way in, from day 2 only', () => {
    const s = site('doors'), d1 = rig(newDev(), 1);
    d1.at(...centre(s.cell));
    d1.wait(1);
    expect(d1.said).toEqual([]);
    const r = rig();
    r.at(...centre(s.cell));
    r.wait(1);
    expect(r.said[0]).toMatch(/^piece\.doors\.predict\./);
  });

  test('the right door: logged, then sealed live behind you', () => {
    const s = site('doors'), r = rig();
    const [near, far] = sides(s, s.edges[1]!);
    r.at(...centre(near));
    r.wait(1);
    r.at(...centre(far));
    r.wait(0.2);
    expect(r.logs).toEqual(['doors right']);
    expect(r.said.at(-1)).toMatch(/^piece\.doors\.right\./);
    expect(r.run.closed).toEqual([]);
    r.wait(SEAL_AFTER + 0.2);
    expect(r.run.closed).toEqual([s.edges[1]]);
    expect(r.said.at(-1)).toMatch(/^piece\.doors\.seal\./);
  });

  test('walked past without choosing: the piece ends, and the live narrator gets the floor back', () => {
    const s = site('doors'), r = rig();
    r.at(s.x, s.z);
    r.wait(0.5);
    expect(r.run.active).toBe('doors');
    r.at(s.x + 30, s.z);
    r.wait(0.3);
    expect(r.run.active).toBeNull();
    r.at(s.x, s.z);
    r.wait(0.5);
    expect(r.run.active).toBeNull(); // once a day: not started again
  });

  test('once a day; a later day says again', () => {
    const s = site('doors'), r = rig();
    const [near, far] = sides(s, s.edges[0]!);
    r.at(...centre(near));
    r.wait(1);
    r.at(...centre(far));
    r.wait(0.5);
    expect(r.logs).toEqual(['doors left']);
    r.at(0, 0);
    r.wait(0.5);
    r.at(...centre(s.cell));
    r.wait(1);
    expect(r.said.filter((id) => id.startsWith('piece.doors.predict'))).toHaveLength(1);
    r.st.tp = day(3);
    r.at(0, 0);
    r.wait(0.5);
    r.at(...centre(s.cell));
    r.wait(1);
    expect(r.said.at(-1)).toMatch(/^piece\.doors\.again\./);
  });
});

describe('the Button', () => {
  test('the fifth press becomes a hello, heard once and remembered when asked to speak', () => {
    const r = rig(), s = site('promptMark');
    r.at(...toward(site('button'), 1));
    for (let i = 0; i < 7; i++) r.wait(0.3, [use('pieceButton')]);
    expect(r.said.filter((id) => id.includes('.press5.'))).toHaveLength(1);
    expect(r.logs.filter((l) => l === 'button press')).toHaveLength(7);
    r.at(s.x, s.z, 0);
    r.wait(0.6);
    r.step(0.1, [{ kind: 'jump' }]);
    r.wait(17);
    expect(r.said).toContain('piece.promptMark.heard.0');
    expect(r.said.some((id) => id.includes('.noMic.'))).toBe(false);
  });
  test('presses climb, each logged', () => {
    const s = site('button'), r = rig();
    r.at(...toward(s, 1));
    r.wait(0.5);
    expect(r.beat.uses!(r.ctx(0))).toEqual([expect.objectContaining({ use: 'pieceButton', prompt: 'Press the button' })]);
    for (let i = 0; i < 3; i++) r.wait(0.5, [use('pieceButton')]);
    expect(r.logs).toEqual(['button press', 'button press', 'button press']);
    expect(r.said.filter((id) => /press\d/.test(id)).map((id) => id.split('.')[2])).toEqual(['press1', 'press2', 'press3']);
  });

  test('on the far side of a wall it is not met: no word about it, and the narrator keeps the floor', () => {
    const s = site('button'), r = rig(), walls = new Uint8Array(EDGE_COUNT);
    const near = DIRS.map((d) => neighbor(s.cell, d)).find((c) => c >= 0 && Math.hypot(cellCenter(c).x - s.x, cellCenter(c).z - s.z) <= APPROACH)!;
    walls[edgeBetween(s.cell, near)] = 1;
    r.st.walls = walls;
    r.at(...centre(near));
    r.wait(2);
    expect([r.said, r.run.active]).toEqual([[], null]);
    r.st.walls = new Uint8Array(EDGE_COUNT); // the way to it open: it is in sight
    r.wait(1);
    expect([r.said.length, r.run.active]).toEqual([1, 'button']);
  });

  test('left alone near it for 20 s: thank you', () => {
    const s = site('button'), r = rig();
    r.at(...toward(s, 3));
    r.wait(21);
    expect(r.said.some((id) => id.startsWith('piece.button.thanks.'))).toBe(true);
  });

  test('removed after its fix: the bare post', () => {
    const s = site('button'), dev = newDev();
    dev.notes.push({ day: 2, build: 1, lines: [{ id: 'patch.piece.button', text: 'x', rule: 'P23' }] } as never);
    const r = rig(dev, 3);
    expect(r.beat.props!(r.ctx(0)).find((p) => p.id === 'button')?.state).toBe('removed');
    r.at(...toward(s, 1));
    expect(r.beat.uses!(r.ctx(0)), 'no button to press: its note').toEqual([expect.objectContaining({ prompt: 'Read the note' })]);
    r.wait(0.5, [use('pieceButton')]);
    expect(r.said.at(-1)).toMatch(/^piece\.button\.removed\./);
    expect(r.logs).toEqual([]);
  });
});

describe('the Corridor', () => {
  test('three laps: the lines, then lap3 logged', () => {
    const s = site('corridor'), r = rig();
    for (let lap = 0; lap < 3; lap++) for (const c of [...s.ring!, s.ring![0]!]) {
      r.at(...centre(c));
      r.wait(0.3);
    }
    const slots = r.said.filter((id) => id.startsWith('piece.corridor.')).map((id) => id.split('.')[2]);
    expect(slots).toEqual(['enter', 'lap1', 'lap2', 'lap3']);
    expect(r.logs).toEqual(['corridor lap3']);
  });

  test('walking off it ends it', () => {
    const s = site('corridor'), r = rig();
    r.at(...centre(s.ring![0]!));
    r.wait(0.3);
    r.at(0, 0);
    r.wait(0.3);
    expect(r.said.at(-1)).toMatch(/^piece\.corridor\.leave\./);
  });
});

describe('the Floating Wall and the Desk', () => {
  test('landing on the floating wall; its note', () => {
    const p = site('floatWall').pad!, r = rig();
    r.st.up = { y: p.y };
    r.at(p.x, p.z);
    r.wait(0.3);
    expect(r.logs).toEqual(['floatWall landed']);
    expect(r.said.at(-1)).toMatch(/^piece\.floatWall\.landed\./);
    r.wait(0.3, [use('pieceNote')]);
    expect(r.cues).toContainEqual({ kind: 'toast', text: S20_NOTES.todoArt });
    expect(r.said.at(-1)).toMatch(/^piece\.floatWall\.note\./);
  });

  test("the desk: landed, then used: logged and put back down", () => {
    const p = site('desk').pad!, r = rig();
    r.st.up = { y: p.y };
    r.at(p.x, p.z);
    r.wait(0.3);
    expect(r.said.at(-1)).toMatch(/^piece\.desk\.landed\./);
    r.wait(0.3, [use('pieceDesk')]);
    expect(r.logs).toEqual(['desk landed', 'desk desk']); // landed: what its lastTime line remembers; desk: P26
    expect(r.said.at(-1)).toMatch(/^piece\.desk\.use\./);
    r.wait(3);
    expect(r.cues).not.toContainEqual({ kind: 'oob' }); // the "back you go" line is said first
    r.wait(4);
    expect(r.cues).toContainEqual({ kind: 'oob' });
    expect(r.cues).toContainEqual({ kind: 'place', spot: { ...ROOM }, level: true }); // back to your room, as a fall off the tops
  });

  test("on a pad the piece's Use outranks the wall top's Sit and Climb down, anchored at your feet", () => {
    for (const id of ['floatWall', 'desk'] as const) {
      const p = site(id).pad!, r = rig();
      r.st.up = { y: p.y };
      r.at(p.x + 0.7, p.z);
      const u = r.beat.uses!(r.ctx(0));
      expect(u, id).toHaveLength(1);
      expect(u[0]!.priority, id).toBeGreaterThan(ON_WALL.priority);
      expect([u[0]!.x, u[0]!.z], id).toEqual([p.x + 0.7, p.z]);
    }
  });
});

describe('the Prompt Mark', () => {
  test('every prompt obeyed: perfect compliance', () => {
    const s = site('promptMark'), r = rig();
    r.at(...toward(s, 3));
    r.wait(1);
    expect(r.said.at(-1)).toMatch(/^piece\.promptMark\.mark\./);
    r.at(s.x, s.z);
    r.wait(1);
    r.at(s.x, s.z, 0); // north
    r.wait(1);
    r.wait(1, [{ kind: 'jump' }]);
    r.wait(11);
    r.wait(7); // say something: no mic
    r.at(...toward(s, 10));
    r.wait(1);
    const slots = r.said.filter((id) => id.startsWith('piece.promptMark.')).map((id) => id.split('.')[2]);
    expect(slots).toEqual(['mark', 'good', 'north', 'good', 'jump', 'good', 'still', 'good', 'speak', 'noMic', 'leave', 'perfect']);
  });

  test('walking off mid-way: abandoned', () => {
    const s = site('promptMark'), r = rig();
    r.at(...toward(s, 3));
    r.wait(1);
    r.at(0, 0);
    r.wait(1);
    expect(r.said.at(-1)).toMatch(/^piece\.promptMark\.abandoned\./);
  });
});

describe('every piece', () => {
  test('quiet with a Husk near; a later pass says last time', () => {
    const s = site('button'), r = rig();
    r.st.husks = [{ id: 1, x: s.x + 3, z: s.z, mode: 'chase' }];
    r.at(...toward(s, 1));
    r.wait(2);
    expect(r.said).toEqual([]);
    const dev = newDev();
    appendEntry(dev, entryAt(dev, day(2), 'said', 'piece.button.near.0', 'b'));
    dev.pass = 1;
    const later = rig(dev);
    later.at(...toward(s, 1));
    later.wait(0.5);
    expect(later.said.at(-1)).toMatch(/^piece\.button\.near\./); // only heard about last time: nothing to remember
    const pressed = newDev();
    for (let i = 0; i < 3; i++) appendEntry(pressed, entryAt(pressed, day(2), 'setpiece', 'button', 'press'));
    pressed.pass = 1;
    const again = rig(pressed);
    again.at(...toward(s, 1));
    again.wait(0.5);
    expect(again.said.at(-1)).toMatch(/^piece\.button\.lastTime\./);
    again.wait(0.5, [use('pieceButton')]);
    expect(again.said.at(-1)).toBe('piece.button.pressAgain.0');
  });

  test("last time names only what was done: the left door last pass is no 'you took the right door'", () => {
    const s = site('doors'), dev = newDev();
    appendEntry(dev, entryAt(dev, day(2), 'setpiece', 'doors', 'left'));
    appendEntry(dev, entryAt(dev, day(2), 'said', 'piece.doors.left.0', 'b'));
    dev.pass = 1;
    const r = rig(dev);
    r.at(s.x, s.z);
    r.wait(0.5);
    expect(r.said.at(-1)).toMatch(/^piece\.doors\.predict\./);
  });
});

test('B opens its wall on press three. D unlocks a nearby shortcut on landing. Both stand through the day.', () => {
  const r = rig(), b = site('button');
  /** From the button's cell to the one behind its wall. */
  const over = (g: ReturnType<typeof rig>): void => {
    for (const cell of [b.cell, edgeCells(b.passage!).find((c) => c !== b.cell)!]) {
      const p = cellCenter(cell);
      g.at(p.x, p.z);
      g.wait(0.2);
    }
  };
  r.at(...toward(b, 1));
  for (let i = 0; i < 3; i++) {
    r.wait(0.3, [use('pieceButton')]);
    expect(r.beat.props!(r.ctx(0)).filter((p) => p.key?.startsWith('survey.button'))).toHaveLength(i + 1);
    expect(r.run.open).toEqual(i === 2 ? [b.passage] : []);
  }
  // Through the hole, to whoever knocked back: the dev owns up to it.
  over(r);
  expect(r.said.at(-1)).toBe('piece.button.through.0');
  const shut = rig();
  over(shut); // along the wall tops, say: it never opened
  expect(shut.said).not.toContain('piece.button.through.0');
  const s = site('floatWall');
  r.at(s.x, s.z);
  r.st.up = { y: s.pad!.y };
  r.wait(0.2);
  expect(r.run.open).toContain(s.passage);
  expect(r.cues).toContainEqual(expect.objectContaining({ kind: 'toast', text: expect.stringContaining('Fen') }));
  r.st.up = null;
  r.at(0, 0);
  r.st.tp = day(3);
  r.wait(0.2);
  expect(r.run.open).toEqual([]);
});

test('E rewards a deliberate jump during the stillness prompt, never accidental abandonment or farming', () => {
  const dev = newDev();
  for (const n of [2, 3]) {
    const s = site('promptMark'), r = rig(dev, n);
    r.at(s.x, s.z, 0);
    r.wait(0.5);
    r.wait(0.3, [{ kind: 'jump' }]);
    expect(r.run.prompt).toBe('still');
    r.wait(0.3, [{ kind: 'jump' }]);
    expect(r.logs).toContain('defy promptMark');
    expect(r.said.at(-1)).toBe('piece.promptMark.defy.0');
    expect(humanityOf(r.dev).n).toBe(1);
  }
});

test('the button\'s sign and the mark\'s screen face into their cell on every wall, not only the north and south ones', () => {
  const turned = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const world = createWorld(seed), r = rig(newDev(), 2, world);
    for (const [id, piece] of [['button', 'button'], ['screen', 'promptMark']] as const) {
      const s = pieceSites(world).find((q) => q.id === piece);
      if (!s) continue;
      const p = r.beat.props!(r.ctx(0)).find((q) => q.id === id)!;
      // The view turns a prop by rotation.y = yaw, which takes the look's front, -z, to (-sin yaw, -cos yaw).
      expect([-Math.sin(p.yaw), -Math.cos(p.yaw)], `${seed} ${id}`).toEqual([expect.closeTo(Math.sin(s.yaw), 6), expect.closeTo(-Math.cos(s.yaw), 6)]);
      turned.add(Math.round((Math.sin(s.yaw))));
    }
  }
  expect([...turned].sort()).toEqual([-1, 0, 1].sort()); // the seeds hold walls of each kind
});

test('in a maze with no room for a piece the day runs on: its place is bare, and the others play', () => {
  const noRing = createWorld(89), doors = pieceSites(noRing).find((s) => s.id === 'doors')!;
  const r = rig(newDev(), 2, noRing);
  r.wait(1);
  r.at(doors.x, doors.z);
  r.wait(0.5);
  expect(r.said).toEqual([expect.stringMatching(/^piece\.doors\.predict\./)]);
  expect(r.beat.uses!(r.ctx(0))).toEqual([]);
  expect(r.beat.props!(r.ctx(0)).map((p) => p.id)).toEqual(expect.arrayContaining(['button', 'screen', 'floatWall', 'desk']));

  // And with none of the six.
  const none: World = { ...W, fixed: new Uint8Array(EDGE_COUNT), vaults: Array.from({ length: CELL_COUNT }, (_, cell) => ({ ...W.vaults[0]!, cell, door: -1 })) };
  for (const rules of [[], ['P22', 'P23', 'P24', 'P25', 'P26']]) {
    const dev = newDev();
    dev.notes.push({ day: 2, build: 1, lines: rules.map((rule) => ({ id: 'patch.piece.doors', text: 'x', rule })) } as never);
    const q = rig(dev, 3, none);
    q.wait(1, [use('pieceButton'), use('pieceNote'), use('pieceDesk')]);
    expect(q.cues).toEqual([]);
    expect(q.beat.uses!(q.ctx(0))).toEqual([]);
    expect(q.beat.props!(q.ctx(0))).toEqual([]);
  }
});
