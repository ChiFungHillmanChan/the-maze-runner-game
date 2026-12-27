import { afterEach, describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT } from '../../src/core/grid';
import { ARM, PIVOT_Y, chaseDown } from '../../src/game/chase';
import { ToolSystem, type ToolHost } from '../../src/game/deleteTool';
import type { InputFrame } from '../../src/game/input';
import type { PlayerState } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import type { NpcId } from '../../src/people/cast';
import { deletedFlag, type HuskOwner } from '../../src/people/husks';
import { rosterOf } from '../../src/people/roster';
import { hasFlag, newPeople } from '../../src/people/state';
import type { HuskView } from '../../src/story/beat';
import { NOBODY_LEFT, TOOL_SHOTS, deleteName, newTool, takeTool } from '../../src/story/deleteTool';
import { GUN_RANGE, type Ray } from '../../src/story/gun';
import type { BookId } from '../../src/story/ids';
import { TOOL_UI } from '../../src/story/script/s18tools';
import { deletedNow, scrub, setDeleted } from '../../src/ui/scrub';

// The delete tool in hand (beta stage 10, game/deleteTool): raised and lowered, aimed, fired, and what a hit deletes.

/** No maze walls: the base's own buildings (BASE_SOLIDS) are all that stand. */
const OPEN = new Uint8Array(EDGE_COUNT);
/** Open ground in the base's yard, looking down -z (yaw 0): nothing built 10 m ahead or 5 m behind. */
const PLAYER = { x: 3, z: 0, yaw: 0, pitch: 0 };

interface Rig {
  host: ToolHost;
  sys: ToolSystem;
  husks: HuskView[];
  poses: { id: NpcId; x: number; z: number }[];
  sunk: number[];
  logged: [string, string][];
  endings: BookId[];
  sounds: number;
  told: string[];
  refreshed: number;
  blocked: boolean;
  step(input?: Partial<InputFrame>, day?: number): void;
}

function rig(taken = true): Rig {
  const tool = newTool();
  if (taken) takeTool(tool);
  const owners = new Map<number, HuskOwner>([[1, 'cass'], [10, 'you']]);
  const r: Rig = {
    husks: [], poses: [], sunk: [], logged: [], endings: [], sounds: 0, told: [], refreshed: 0, blocked: false,
    host: undefined as unknown as ToolHost, sys: undefined as unknown as ToolSystem, step: () => {},
  };
  r.host = {
    tool, people: newPeople(), player: { ...PLAYER } as PlayerState, timePoint: () => ({ day: 2, phase: 'day', t: 10 }),
    night: {
      views: () => r.husks, lookOf: () => ({ size: 1 }), sinkAway: (id) => {
        r.sunk.push(id);
        r.husks = r.husks.filter((h) => h.id !== id);
      }, walls: OPEN,
    },
    ownerOf: (id) => owners.get(id) ?? null, poses: () => r.poses, isUnnamed: (id) => id === 'ewan',
    log: (kind, subject) => void r.logged.push([kind, subject]), rosterChanged: () => void r.refreshed++,
    sound: () => void r.sounds++, reachEnding: (id) => void r.endings.push(id), blocked: () => r.blocked,
    uiRoot: {} as HTMLElement, touch: () => false, notify: (text) => void r.told.push(text),
  };
  r.sys = new ToolSystem(r.host);
  r.step = (input = {}, day = 2) => {
    const tp: TimePoint = { day, phase: 'day', t: 10 };
    const f = { dt: 0.1, tp, jumped: false, player: r.host.player, target: null, input: { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false, pause: false, pen: false, ...input } } as StepFrame;
    r.sys.step(f);
  };
  return r;
}

afterEach(() => setDeleted([]));

describe('carrying it', () => {
  test('X raises and lowers it once taken; never before, and never while play holds it down', () => {
    const none = rig(false);
    none.step({ tool: true });
    expect(none.sys.raised).toBe(false);
    const r = rig();
    r.step({ tool: true });
    expect(r.sys.raised).toBe(true);
    r.step({ tool: true });
    expect(r.sys.raised).toBe(false);
    r.step({ tool: true });
    r.blocked = true; // a talk, a scene, a panel: down it goes, and X does nothing
    r.step({ tool: true });
    expect(r.sys.raised).toBe(false);
    r.blocked = false;
    r.step();
    expect(r.sys.raised).toBe(false);
  });

  test('a click while lowered fires nothing; raised, it spends a shot whether or not it hits', () => {
    const r = rig();
    r.step({ fire: true });
    expect([r.host.tool.shots, r.sounds]).toEqual([TOOL_SHOTS, 0]);
    r.step({ tool: true });
    r.step({ fire: true });
    expect([r.host.tool.shots, r.sounds, r.logged]).toEqual([TOOL_SHOTS - 1, 1, []]);
    expect(r.told).toEqual([TOOL_UI.miss]); // and says why nothing happened (blind play, round 5)
    r.host.tool.shots = 0;
    r.step({ fire: true });
    expect([r.host.tool.shots, r.sounds, r.told.length]).toEqual([0, 1, 1]); // empty: no shot, no sound, no word
  });
});

describe('a hit', () => {
  test('a person in sight: their name deleted for good, off the roster, flagged, logged, blanked on screen', () => {
    const r = rig();
    r.poses = [{ id: 'kit', x: 3, z: -5 }];
    r.step({ tool: true });
    r.step({ fire: true });
    expect(r.host.tool.deleted).toEqual([{ who: 'kit', day: 2 }]);
    expect(rosterOf(r.host.people).deleted).toEqual(['kit']);
    expect(hasFlag(r.host.people, deletedFlag('kit'))).toBe(true);
    expect(r.logged).toEqual([['delete', 'kit']]);
    expect(r.refreshed).toBeGreaterThan(0);
    expect(deletedNow()).toEqual(['Kit']);
    expect(scrub('Kit waves.')).toBe('□□□ waves.');
    // Shot again, they are no target: the shot is spent on nothing.
    r.step({ fire: true });
    expect(r.logged).toHaveLength(1);
  });

  test('a night Husk: its owner\'s name (Remy for NPC_10), and it sinks', () => {
    const r = rig();
    r.husks = [{ id: 10, x: 3.2, z: -8, mode: 'chase' }];
    r.step({ tool: true });
    r.step({ fire: true });
    expect([r.sunk, r.host.tool.deleted, r.logged]).toEqual([[10], [{ who: 'you', day: 2 }], [['delete', 'you']]]);
    expect(deletedNow()).toEqual(['Remy']);
  });

  test('the nearest in the ring; nothing behind you, past the range, or the unnamed character', () => {
    const r = rig();
    r.poses = [{ id: 'ewan', x: 3, z: -3 }, { id: 'mara', x: 3, z: 4 }, { id: 'sol', x: 3, z: -40 }, { id: 'kit', x: 3, z: -6 }, { id: 'rook', x: 3, z: -9 }];
    r.step({ tool: true });
    r.step({ fire: true });
    expect(r.host.tool.deleted.map((d) => d.who)).toEqual(['kit']);
  });

  test(`the ${NOBODY_LEFT}th name deleted is Nobody Left`, () => {
    const r = rig();
    for (const who of ['ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'fen', 'wren', 'arlo'] as const) deleteName(r.host.tool, who, 1);
    r.poses = [{ id: 'kit', x: 3, z: -5 }];
    r.step({ tool: true });
    expect(r.endings).toEqual([]);
    r.step({ fire: true });
    expect(r.endings).toEqual(['clear']);
  });

  test('a run that starts with names deleted (a rollback\'s morning) has them off the people block and blanked at once', () => {
    const tool = newTool();
    takeTool(tool);
    deleteName(tool, 'tamsin', 3);
    const r = rig();
    Object.assign(r.host.tool, tool);
    const sys = new ToolSystem(r.host);
    expect(rosterOf(r.host.people).deleted).toEqual(['tamsin']);
    expect(deletedNow()).toEqual(['Tamsin']);
    sys.dispose();
    expect(deletedNow()).toEqual([]);
  });
});

// Third person: the ring is the middle of a picture drawn from behind and over you, 13 degrees down.
describe('the ring in third person', () => {
  /** The player looks so that the ring, from the chase's camera behind them, is on the point `d` m ahead and `h` m up. */
  const ringOn = (r: Rig, d: number, h: number): void => {
    const DOWN = (CONFIG.CHASE.down * Math.PI) / 180, at = (pitch: number): Ray => {
      const down = chaseDown(pitch), flat = ARM * Math.cos(down);
      return { x: PLAYER.x, y: PIVOT_Y + ARM * Math.sin(down), z: PLAYER.z + flat, dx: 0, dy: 0 - Math.sin(down), dz: 0 - Math.cos(down) };
    };
    let lo = -1, hi = DOWN + 0.17;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2, k = at(mid);
      if (k.y + ((PLAYER.z - k.z - d) / k.dz) * k.dy < h) lo = mid;
      else hi = mid;
    }
    r.host.player.pitch = lo;
    r.host.ring = () => at(lo);
  };

  test('what the ring is on is what a shot hits, near and far, at the knee, the chest and the face', () => {
    for (const d of [1.5, 3, 5, 8, 12, 18]) {
      for (const h of [0.4, 1.2, 1.6]) {
        const r = rig();
        ringOn(r, d, h);
        r.poses = [{ id: 'kit', x: PLAYER.x, z: PLAYER.z - d }];
        r.step({ tool: true });
        r.step({ fire: true });
        expect(r.host.tool.deleted.map((k) => k.who), `${d} m off, the ring ${h} m up`).toEqual(['kit']);
      }
    }
  });

  test('over a head is a miss; nobody between the camera and you, nor past the range from you, is hit', () => {
    const r = rig();
    ringOn(r, 8, 2.4);
    r.poses = [{ id: 'kit', x: PLAYER.x, z: PLAYER.z - 8 }];
    r.step({ tool: true });
    r.step({ fire: true });
    ringOn(r, 10, 1.2);
    r.poses = [{ id: 'mara', x: PLAYER.x, z: PLAYER.z + 1.5 }, { id: 'sol', x: PLAYER.x, z: PLAYER.z - GUN_RANGE - 1 }];
    r.step({ fire: true });
    expect(r.host.tool.deleted).toEqual([]);
    expect(r.told).toEqual([TOOL_UI.miss, TOOL_UI.miss]);
  });
});

// Beta 15e: `_cut/`'s sleepers (the host's sleepers: story/sleeperShots) are targets too: a hit deletes the name for good.
describe('a sleeper below', () => {
  test("a sleeper in sight is hit: its name deleted, logged, counted toward Nobody Left; no night Husk sinks", () => {
    const r = rig();
    r.host.sleepers = () => [{ husk: 1, owner: 'cass', x: 3, z: -5 }];
    r.step({ tool: true });
    r.step({ fire: true });
    expect(r.host.tool.deleted).toEqual([{ who: 'cass', day: 2 }]);
    expect(hasFlag(r.host.people, deletedFlag('cass'))).toBe(true);
    expect(r.logged).toEqual([['delete', 'cass']]);
    r.step({ fire: true }); // gone from the targets: a deleted one is never hit again
    expect(r.host.tool.deleted.length).toBe(1);
  });
});
