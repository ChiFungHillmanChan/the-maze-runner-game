import { expect, test } from 'vitest';
import { SHELTER } from '../../src/core/baseLayout';
import { ROOM_KEY, loadRoom, saveRoom, type PlacedItem } from '../../src/core/keep';
import type { KV } from '../../src/core/save';
import { findInteraction, type Interaction } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import { RoomSystem, type CloseUpPanel, type RoomLook } from '../../src/game/roomSystem';
import type { EndingId } from '../../src/story/ids';
import { cellToWorld, spotOf } from '../../src/story/room';
import { KEEPSAKES } from '../../src/story/script/s12';
import { newStory } from '../../src/story/state';

// Beta stage 13: your room in play: a keepsake looked at is offered (Look) and its close-up holds time; a log carried
// in is put down on the grid (+ the `room` log entry) and picked up again; all of it kept in the room's key.

function memKv(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) } as KV & { data: Map<string, string> };
}

function rig(shelf: EndingId[] = [], placed: PlacedItem[] = []) {
  const kv = memKv();
  saveRoom(kv, { shelf, placed });
  const player = newPlayer(0);
  player.x = SHELTER.x;
  player.z = SHELTER.z;
  const story = newStory();
  const calls: string[] = [];
  const looks: { shelf: string[]; placed: number; close: (EndingId | null)[] } = { shelf: [], placed: -1, close: [] };
  const look: RoomLook = {
    setShelf: (s) => void (looks.shelf = [...s]), setPlaced: (p) => void (looks.placed = p.length), closeUp: (id) => void looks.close.push(id),
    frame() {}, dispose: () => void calls.push('look.dispose'),
  };
  let open = false, done: (() => void) | null = null;
  const typed: number[] = [];
  const panel: CloseUpPanel = {
    get isOpen() {
      return open;
    },
    open: (id, onDone) => {
      open = true;
      done = onDone;
      calls.push(`open:${id}`);
    },
    tick: (ms) => void typed.push(ms),
    dispose() {},
  };
  const logs: [string, string?][] = [];
  const sys = new RoomSystem({
    player, story, kv, eye: () => ({ x: player.x, y: 1.6, z: player.z }), look, closeUp: () => panel, log: (k, s) => void logs.push([k, s]),
    release: () => void calls.push('release'), relock: () => void calls.push('relock'),
  });
  const close = () => {
    open = false;
    done?.();
  };
  return { kv, player, story, sys, calls, looks, logs, typed, close };
}

/** Faces the player at keepsake `id`'s middle from where they stand (eye 1.6 m up). */
function lookAt(p: ReturnType<typeof newPlayer>, id: EndingId): void {
  const s = spotOf(id), dx = s.x - p.x, dz = s.z - p.z;
  p.yaw = Math.atan2(dx, -dz);
  p.pitch = Math.atan2(s.y + 0.08 - 1.6, Math.hypot(dx, dz));
}

test('the room is loaded from its key, and its look told the shelf and the things put down', () => {
  const r = rig(['sunset', 'crash'], [{ item: 'log', gx: 0, gz: -1, turn: 0 }]);
  expect(r.looks.shelf).toEqual(['sunset', 'crash']);
  expect(r.looks.placed).toBe(1);
  expect(r.sys.state.shelf).toEqual(['sunset', 'crash']);
});

test('a keepsake looked at from inside the room is offered by its name; Use opens its close-up and holds time until it is put back', () => {
  const r = rig(['sunset', 'crash']);
  lookAt(r.player, 'sunset');
  const anchors = r.sys.anchors();
  expect(anchors).toHaveLength(1);
  const t = anchors[0].target as Extract<Interaction, { kind: 'story' }>;
  expect(t).toEqual({ kind: 'story', use: 'keepsake', prompt: KEEPSAKES.sunset.name, verb: 'Look' });
  expect(r.sys.anchors()[0].target).toBe(t); // the same target each step
  expect(r.sys.use(t)).toBe(true);
  expect(r.calls).toEqual(['release', 'open:sunset']);
  expect(r.looks.close).toEqual(['sunset']);
  expect(r.sys.holding()).toBe(true);
  expect(r.sys.anchors()).toEqual([]); // nothing more is offered while it is up
  r.sys.draw(0.016, 0.5);
  expect(r.typed).toEqual([500]);
  r.close();
  expect(r.sys.holding()).toBe(false);
  expect(r.looks.close).toEqual(['sunset', null]);
  expect(r.calls.at(-1)).toBe('relock');
});

test('the keepsake is the target findInteraction picks, over the bedroll and a stack\'s place', () => {
  const r = rig(['nowall']);
  lookAt(r.player, 'nowall');
  const extra = [...r.sys.anchors(), { x: r.player.x, z: r.player.z, reach: 1, priority: 1, target: { kind: 'story', use: 'stackPlace', prompt: '', verb: '' } as Interaction }];
  const world = { pages: [], hideSpots: [], exit: { cell: -1, side: 'N' } } as never;
  const t = findInteraction(r.player, world, { pages: [] } as never, { day: 1, phase: 'day', t: 100 } as never, extra);
  expect(t).toMatchObject({ kind: 'story', use: 'keepsake' });
});

test('outside the room, or looking away, nothing is offered', () => {
  const r = rig(['sunset']);
  lookAt(r.player, 'sunset');
  r.player.yaw += Math.PI;
  expect(r.sys.anchors()).toEqual([]);
  r.player.x = SHELTER.x + 10;
  lookAt(r.player, 'sunset');
  expect(r.sys.anchors()).toEqual([]);
});

test('a log carried into the room is put down on the grid ahead (kept, logged for Humanity), and picked up again', () => {
  const r = rig();
  r.player.yaw = 0; // facing out of the shelter
  r.player.pitch = -0.3;
  expect(r.sys.anchors()).toEqual([]); // nothing carried, nothing put down
  r.story.climb.carry = 'log';
  const [put] = r.sys.anchors();
  expect(put.target).toMatchObject({ kind: 'story', use: 'roomPlace', prompt: 'Put it in your room', verb: 'Put' });
  expect([put.x, put.z]).toEqual([cellToWorld(0, -2).x, cellToWorld(0, -2).z]);
  expect(r.sys.use(put.target)).toBe(true);
  expect(r.story.climb.carry).toBeNull();
  expect(loadRoom(r.kv).placed).toEqual([{ item: 'log', gx: 0, gz: -2, turn: 0 }]);
  expect(r.looks.placed).toBe(1);
  expect(r.logs).toEqual([['room', 'log']]);
  // Picked up again: carried, and the room's key holds none (the last one too).
  const [take] = r.sys.anchors();
  expect(take.target).toMatchObject({ use: 'roomTake', prompt: 'Pick it up', verb: 'Take' });
  expect(r.sys.use(take.target)).toBe(true);
  expect(r.story.climb.carry).toBe('log');
  expect(loadRoom(r.kv).placed).toEqual([]);
  expect(JSON.parse(r.kv.data.get(ROOM_KEY)!).placed).toEqual([]);
});

test('a put down where the cell is taken offers nothing; another system\'s use is not the room\'s', () => {
  const r = rig([], [{ item: 'log', gx: 0, gz: -2, turn: 0 }]);
  r.player.yaw = 0;
  r.story.climb.carry = 'log';
  expect(r.sys.anchors()).toEqual([]);
  expect(r.sys.use({ kind: 'story', use: 'stackPlace', prompt: '', verb: '' })).toBe(false);
  expect(r.sys.use({ kind: 'bedroll' } as Interaction)).toBe(false);
});
