import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { tpAt } from '../../src/core/hours';
import { DIRS, SIDE_UNIT, canPass, cellCenter, edgeOfSide, neighbor, type Dir } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { wallsForState } from '../../src/core/shiftWalls';
import { createWorld } from '../../src/core/world';
import { MazeWalk, NOSE_FOR, READ_FOR, lightOf } from '../../src/game/mazeWalk';
import type { StepFrame } from '../../src/game/system';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { Heard } from '../../src/story/heard';
import type { LiveTrigger } from '../../src/story/script/s19live';
import { S22 } from '../../src/story/script/s22maze';

// The walk through the maze (S22): what is read, and what the dev is told of.

const W = createWorld(7);
const WALLS = wallsForState(W, W.states[0], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] });
const yawOf = (d: Dir): number => Math.atan2(SIDE_UNIT[d][0], 0 - SIDE_UNIT[d][1]);
const BACK: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

function rig() {
  const player = { x: 0, z: 0, yaw: 0 }, dev = newDev(), heard = new Heard(), told: string[] = [];
  const st = { hidden: false, away: false, husks: [] as { x: number; z: number }[], target: null as StepFrame['target'], tp: tpAt(1, '13:00') };
  const w = new MazeWalk({
    scene: new THREE.Group(), world: W, player, walls: () => WALLS, dev: () => dev, heard,
    log: (kind, subject, place) => void appendEntry(dev, entryAt(dev, st.tp, kind, subject, place)),
    notice: (t: LiveTrigger, s?: string) => void told.push(s ? `${t}:${s}` : t),
    hidden: () => st.hidden, husks: () => st.husks, away: () => st.away,
  });
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 20); i++) w.step({ dt: 0.05, tp: st.tp, jumped: false, input: {} as StepFrame['input'], player: player as StepFrame['player'], target: st.target });
  };
  const at = (cell: number, look: Dir = 'N'): void => {
    const c = cellCenter(cell);
    player.x = c.x;
    player.z = c.z;
    player.yaw = yawOf(look);
    run(0.05);
  };
  return { player, dev, heard, told, st, w, run, at };
}

const outer = (c: number): boolean => !isYard(c) && !W.landmarks.some((l) => l.cell === c) && !W.notes.some((n) => n.cell === c);
const ways = (c: number): Dir[] => DIRS.filter((d) => canPass(WALLS, c, d));
const cellWith = (n: number, from = 0): number => {
  for (let c = from; ; c++) if (outer(c) && ways(c).length === n) return c;
};

describe('reading a note', () => {
  // A place with a corner two or three cells back, so its words are up before it is seen.
  const spot = W.notes.find((n) => {
    const back = BACK[n.side], b = neighbor(n.cell, back);
    return DIRS.some((d) => d !== back && d !== n.side && canPass(WALLS, b, d) && outer(neighbor(b, d)));
  })!;
  const back = BACK[spot.side], front = neighbor(spot.cell, back);
  const round = neighbor(front, DIRS.find((d) => d !== back && d !== spot.side && canPass(WALLS, front, d) && outer(neighbor(front, d)))!);

  test('takes a look at it, and is written down once, for good', () => {
    const r = rig();
    r.at(round);
    expect(r.w.notes.some((n) => n.cell === spot.cell)).toBe(true);
    const id = r.w.notes.find((n) => n.cell === spot.cell)!.id;
    r.at(front, back); // the other way
    r.run(READ_FOR * 2);
    expect(r.dev.log.filter((e) => e.kind === 'note' && e.place === String(spot.cell))).toEqual([]);
    r.at(front, spot.side);
    r.run(READ_FOR / 2);
    expect(r.dev.log.some((e) => e.kind === 'note' && e.place === String(spot.cell))).toBe(false);
    r.run(READ_FOR);
    r.run(5);
    expect(r.dev.log.filter((e) => e.kind === 'note' && e.place === String(spot.cell))).toMatchObject([{ subject: id }]);
    expect(r.heard.has(S22[id])).toBe(true);
    expect(r.told.filter((t) => t.startsWith('note'))).toHaveLength(1);
    expect(r.told).not.toContain('nose'); // it is being read
  });

  test('seen from afar and passed by, it hangs where it was seen when you come back', () => {
    const r = rig();
    r.at(round);
    const id = r.w.notes.find((n) => n.cell === spot.cell)!.id;
    r.at(front, spot.side); // looked at, not long enough to read
    expect(r.dev.log.filter((e) => e.kind === 'note')).toEqual([]);
    const c = cellCenter(spot.cell);
    for (let cell = 0, n = 0; n < 60; cell += 97) {
      if (!outer(cell) || Math.hypot(cellCenter(cell).x - c.x, cellCenter(cell).z - c.z) < 120) continue;
      n++;
      r.at(cell);
      expect(r.w.notes.filter((k) => k.id === id && k.cell !== spot.cell)).toEqual([]);
    }
    r.at(front, back);
    expect(r.w.notes.find((n) => n.cell === spot.cell)?.id).toBe(id);
  });
});

describe('what the dev is told', () => {
  test('a dead end walked into; a crossing the third time; a landmark the first', () => {
    const r = rig(), end = cellWith(1), cross = cellWith(3), other = cellWith(2);
    r.at(end);
    expect(r.told).toEqual(['deadend']);
    r.told.length = 0;
    for (let i = 0; i < 3; i++) {
      r.at(cross);
      r.at(other);
    }
    expect(r.told).toEqual(['circle']);
    r.told.length = 0;
    r.at(W.landmarks[0]!.cell);
    r.at(other);
    r.at(W.landmarks[0]!.cell);
    expect(r.told).toEqual(['landmark']);
  });

  test('a hide with nobody about; none with a Husk near', () => {
    const r = rig();
    r.at(cellWith(2));
    r.st.hidden = true;
    r.run(1);
    expect(r.told).toEqual(['hide']);
    r.st.hidden = false;
    r.run(1);
    r.st.husks = [{ x: r.player.x + 10, z: r.player.z }];
    r.st.hidden = true;
    r.run(1);
    expect(r.told).toEqual(['hide']);
  });

  test('a face against a wall, once until you move; not from the middle of the way, nor with something to use there', () => {
    const wallOf = (k: number): Dir | undefined => DIRS.find((d) => !ways(k).includes(d) && edgeOfSide(k, d) >= 0);
    let c = cellWith(2);
    while (wallOf(c) === undefined) c = cellWith(2, c + 1);
    const wall = wallOf(c)!, [ux, uz] = SIDE_UNIT[wall];
    const close = (r: ReturnType<typeof rig>): void => {
      r.at(c, wall);
      r.player.x += ux * 1.1;
      r.player.z += uz * 1.1;
    };
    const r = rig();
    r.at(c, wall);
    r.run(NOSE_FOR + 2);
    expect(r.told).toEqual([]);
    close(r);
    r.run(NOSE_FOR - 1);
    expect(r.told).toEqual([]);
    r.run(20);
    expect(r.told).toEqual(['nose']);
    const busy = rig();
    busy.st.target = {} as StepFrame['target'];
    close(busy);
    busy.run(NOSE_FOR + 2);
    expect(busy.told).toEqual([]);
  });

  test('nothing in camp, on a wall or in a talk', () => {
    const r = rig();
    r.st.away = true;
    r.at(cellWith(1));
    r.run(NOSE_FOR + 2);
    expect(r.told).toEqual([]);
  });
});

test('the notes go down with the day', () => {
  expect(lightOf(tpAt(1, '13:00'))).toBe(1);
  expect(lightOf(tpAt(1, '23:00'))).toBeLessThan(0.5);
  expect(lightOf(tpAt(1, '19:30'))).toBeGreaterThan(lightOf(tpAt(1, '23:00')));
});
