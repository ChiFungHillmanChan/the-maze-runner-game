import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DIRS, cellCenter, edgeOfSide, neighbor } from '../../src/core/grid';
import { bfsDistances } from '../../src/core/pathfind';
import { segmentClear } from '../../src/core/los';
import { rngFor } from '../../src/core/rng';
import { isYard } from '../../src/core/sectors';
import { wallsForState } from '../../src/core/shiftWalls';
import { createWorld, type World } from '../../src/core/world';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { Heard } from '../../src/story/heard';
import { MAX_UP, NoteTrail, behindNote, readNotes, type HungNote } from '../../src/story/mazeNotes';
import { BEHIND, NOTE_ORDER, S22, isKits } from '../../src/story/script/s22maze';
import { pieceSites } from '../../src/story/setPieces';

// S22, the maze's notes: which hangs where, and that a text is met once in a game.

const W = createWorld(7);
const wallsOf = (w: World): Uint8Array => wallsForState(w, w.states[0], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] }) as Uint8Array;
const gate = (w: World): number => {
  for (let c = 0; ; c++) if (!isYard(c)) for (const d of DIRS) if (edgeOfSide(c, d) === w.base.gateEdges.N) return c;
};

/** A walk of `steps` cells from the north gate that reads every note it comes to, as game/mazeNotes logs them. */
function walk(w: World, trail: NoteTrail, dev: DevSave, heard: Heard, steps: number, seed: number, on?: (cell: number, up: readonly HungNote[], before: readonly HungNote[]) => void): number {
  const walls = wallsOf(w), rng = rngFor(seed, 'reader');
  let c = gate(w), came = -1, before: readonly HungNote[] = [];
  for (let i = 0; i < steps; i++) {
    const up = trail.near(c, walls);
    on?.(c, up, before);
    before = up;
    const here = up.find((n) => n.cell === c);
    if (here && trail.take(here)) {
      appendEntry(dev, entryAt(dev, { day: 1, phase: 'day', t: 100 }, 'note', here.id, String(here.cell)));
      heard.add(here.text);
    }
    const ways = DIRS.map((d) => ({ n: neighbor(c, d), e: edgeOfSide(c, d) })).filter((x) => x.e >= 0 && walls[x.e] === 0 && !isYard(x.n));
    const fwd = ways.filter((x) => x.n !== came), to = rng.pick(fwd.length > 0 ? fwd : ways);
    came = c;
    c = to.n;
  }
  return c;
}

describe('the words', () => {
  test('short enough for three rows, two hands, each once', () => {
    const all = Object.entries(S22);
    expect(new Set(all.map(([, t]) => t)).size).toBe(all.length);
    for (const [id, t] of all) {
      expect(t.length, t).toBeLessThanOrEqual(66);
      expect(t.startsWith('// '), t).toBe(!isKits(id as keyof typeof S22));
    }
    expect(NOTE_ORDER).not.toContain(BEHIND);
    expect(NOTE_ORDER[0]).toBe('maze.todo');
    expect(NOTE_ORDER.at(-1)).toBe('maze.last');
  });
});

describe('giving them out', () => {
  test('in their order as you come near, MAX_UP at most, never two of one text, never in front of your eyes', () => {
    for (const seed of [1, 2, 3, 4]) {
      const dev = newDev(), heard = new Heard(), trail = new NoteTrail(W, dev, heard), walls = wallsOf(W), first: string[] = [];
      walk(W, trail, dev, heard, 400, seed, (cell, up, before) => {
        expect(up.length).toBeLessThanOrEqual(MAX_UP);
        expect(new Set(up.map((n) => n.id)).size).toBe(up.length);
        expect(new Set(up.map((n) => n.cell)).size).toBe(up.length);
        const p = cellCenter(cell);
        for (const n of up) {
          if (!first.includes(n.id)) first.push(n.id);
          if (before.some((b) => b.cell === n.cell && b.id === n.id) || readNotes(dev).get(n.cell) === n.id) continue;
          const q = cellCenter(n.cell);
          if (Math.hypot(p.x - q.x, p.z - q.z) < 30) expect(segmentClear(walls, p.x, p.z, q.x, q.z), `${n.id} came up in plain sight`).toBe(false);
        }
      });
      const read = dev.log.filter((e) => e.kind === 'note').map((e) => e.subject!);
      expect(read.length).toBeGreaterThan(5);
      expect(new Set(read).size).toBe(read.length);
      expect(first.slice(0, 3).sort()).toEqual([...NOTE_ORDER.slice(0, 3)].sort());
    }
  });

  test('one that was read stays there after a load, and its text is met nowhere else, a Reinstall and all', () => {
    const dev = newDev(), heard = new Heard();
    walk(W, new NoteTrail(W, dev, heard), dev, heard, 400, 9);
    const read = readNotes(dev);
    expect(read.size).toBeGreaterThan(2);
    const again = new NoteTrail(W, dev, heard);
    walk(W, again, structuredClone(dev), heard, 300, 10, (_c, up) => {
      for (const n of up) {
        const at = [...read].find(([, id]) => id === n.id);
        if (at) expect(n.cell).toBe(at[0]);
      }
    });
    const fresh = new NoteTrail(W, newDev(), heard);
    walk(W, fresh, newDev(), new Heard(), 200, 9, (_c, up) => {
      for (const n of up) expect([...read.values()]).not.toContain(n.id);
    });
  });

  test('one that was seen but not read keeps its wall however far you go, and is met on no other', () => {
    const dev = newDev(), heard = new Heard(), trail = new NoteTrail(W, dev, heard), walls = wallsOf(W);
    const from = W.notes[0].cell, far = bfsDistances(walls, [from]);
    const n = trail.near(from, walls)[0];
    trail.keep(n);
    let away = 0;
    for (let cell = 0; cell < far.length; cell += 7) {
      if (far[cell] < 60) continue;
      away++;
      for (const k of trail.near(cell, walls)) if (k.id === n.id) expect(k.cell).toBe(n.cell);
    }
    expect(away).toBeGreaterThan(50);
    expect(trail.near(from, walls).find((k) => k.cell === n.cell)?.id).toBe(n.id);
  });

  test('when all are read the walls are bare', () => {
    const dev = newDev(), heard = new Heard();
    heard.add(...Object.values(S22));
    walk(W, new NoteTrail(W, dev, heard), dev, heard, 100, 2, (_c, up) => expect(up).toEqual([]));
  });

  test('a note faces out from its wall, a hand off the stone', () => {
    const dev = newDev(), trail = new NoteTrail(W, dev, new Heard());
    walk(W, trail, dev, new Heard(), 60, 5, (_c, up) => {
      for (const n of up) {
        const c = cellCenter(n.cell);
        expect(Math.hypot(n.x - c.x, n.z - c.z)).toBeCloseTo(CONFIG.CELL / 2 - CONFIG.WALL_T / 2 - 0.05, 5);
        expect((c.x - n.x) * n.nx + (c.z - n.z) * n.nz).toBeGreaterThan(0);
      }
    });
  });
});

describe('behind the button', () => {
  test('its own comment, straight on through the hole, only once the wall is open', () => {
    // 7 and 25 have no wall that faces the hole: theirs hangs beside it.
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 25]) {
      const w = createWorld(seed), b = behindNote(w)!, s = pieceSites(w).find((p) => p.id === 'button')!;
      expect(b, `seed ${seed}`).not.toBeNull();
      const walls = wallsOf(w), trail = new NoteTrail(w, newDev(), new Heard());
      expect(trail.near(s.cell, walls).some((n) => n.id === BEHIND), `seed ${seed}, shut`).toBe(false);
      const open = walls.slice();
      open[b.edge] = 0;
      const up = trail.near(s.cell, open);
      expect(up.filter((n) => n.cell === b.note.cell).map((n) => n.id), `seed ${seed}, open`).toEqual([BEHIND]); // and nothing beside it
      for (const n of up) expect(edgeOfSide(n.cell, n.side), `seed ${seed}: a note on the wall that opens`).not.toBe(s.passage);
      const from = cellCenter(s.cell), to = cellCenter(b.note.cell);
      expect(Math.min(Math.abs(from.x - to.x), Math.abs(from.z - to.z)), `seed ${seed}`).toBeLessThan(0.01); // straight on, or the first cell in
      expect(segmentClear(open, from.x, from.z, to.x, to.z), `seed ${seed}`).toBe(true);
    }
  });
});
