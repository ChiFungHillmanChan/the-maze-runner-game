import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { DIRS, MID, SIDE_UNIT, WALL_FACE, cellCenter, cellIdx, edgeCells, edgeOfSide, neighbor, type Dir } from '../core/grid';
import { wallsAt } from '../core/timeline';
import type { Game } from '../game/Game';
import { ringLookOf, type RingLook } from '../render/ringLooks';
import { CHAIN_AT } from '../story/lift';
import { worldSpots } from '../story/worldSpots';
import { pinkStretch } from '../story/worldEdits';
import { climbOver, frames, jump, offTop } from './shots';

// The world's shots (beta stage 08): each ring's look, a 03:00 hole, the pink stretch, the `// TODO` cell and a
// door-tool door, first person by day (the hole at 03:00). Shot only when named (?only=world-...): never in the
// default run, so the run's views and their order stay as they were.

export const WORLD_VIEWS = [
  'world-ring-stone', 'world-ring-missing', 'world-ring-checker', 'world-ring-white', 'world-hole', 'world-pink', 'world-todo', 'world-door',
  'world-top-beacons', 'world-top-sit', 'world-lift',
] as const;
export type WorldView = (typeof WORLD_VIEWS)[number];

type View = (game: Game) => Promise<(() => Promise<void>) | void>;

const DAY: TimePoint = { day: 2, phase: 'day', t: CONFIG.DAY * 0.45 };
const THREE_AM: TimePoint = { day: 2, phase: 'night', t: CONFIG.WAVE_TIMES[2] + 25 }; // after the 03:00 build's run

const yawOf = (d: Dir): number => Math.atan2(SIDE_UNIT[d][0], -SIDE_UNIT[d][1]);

/** Stands in `cell` facing its side `d`, as far back from that face as the cell allows (or from the cell behind, when open). */
function face(game: Game, tp: TimePoint, cell: number, d: Dir, pitch = 0.12): void {
  const walls = wallsAt(game.world, tp, game.run), [ux, uz] = SIDE_UNIT[d];
  const back = DIRS[(DIRS.indexOf(d) + 2) % 4], e = edgeOfSide(cell, back), behind = neighbor(cell, back);
  const from = e >= 0 && walls[e] === 0 && behind >= 0 ? behind : cell, c = cellCenter(from);
  const off = from === cell ? WALL_FACE - 1.6 : 0;
  Object.assign(game.player, { x: c.x + ux * off, z: c.z + uz * off, yaw: yawOf(d), pitch });
}

/** Whether a hide spot's vines or a page hang on `cell`'s side `d`, or on the same wall from the other side. */
function dressed(game: Game, cell: number, d: Dir): boolean {
  const other = neighbor(cell, d), back = DIRS[(DIRS.indexOf(d) + 2) % 4];
  const on = (c: number, s: Dir): boolean =>
    game.world.hideSpots.some((h) => h.cell === c && h.side === s) || game.world.pages.some((p) => !p.held && p.cell === c && p.side === s);
  return on(cell, d) || (other >= 0 && on(other, back));
}

/**
 * A cell near ring `ring` on the east axis with a bare fixed wall on a side (no vines, no page), and that side; with
 * `look`, only a wall that wears it (render/ringLooks: the missing ring's checker is a seeded 12 % of its walls).
 */
function walledAt(game: Game, ring: number, look?: RingLook): { cell: number; side: Dir; edge: number } {
  for (let k = 0; k < 12; k++) {
    for (const dy of [k, -k]) {
      const cell = cellIdx(MID + ring, MID + dy);
      for (const d of DIRS) {
        const e = edgeOfSide(cell, d);
        if (e < 0 || game.world.fixed[e] !== 1 || dressed(game, cell, d)) continue;
        if (look === undefined || ringLookOf(...edgeCells(e), game.world.seed, e) === look) return { cell, side: d, edge: e };
      }
    }
  }
  throw new Error(`no bare fixed wall near ring ${ring}${look ? ` in the ${look} look` : ''}`);
}

/** The longest open run from `cell` by today's walls: the way to look down a corridor. */
function longWay(game: Game, tp: TimePoint, cell: number): Dir {
  const walls = wallsAt(game.world, tp, game.run);
  let best: Dir = 'N', bestN = -1;
  for (const d of DIRS) {
    let n = 0, c = cell;
    for (;;) {
      const e = edgeOfSide(c, d);
      if (e < 0 || walls[e] === 1 || n > 30) break;
      c = neighbor(c, d);
      n++;
    }
    if (n > bestN) [best, bestN] = [d, n];
  }
  return best;
}

const ring = (r: number): View => async (game) => {
  await jump(game, DAY);
  const cell = cellIdx(MID + r, MID);
  face(game, DAY, cell, longWay(game, DAY, cell), 0.25);
};

export function worldViews(): Record<WorldView, View> {
  return {
    'world-ring-stone': ring(20),
    'world-ring-missing': ring(44),
    // A checker wall of the missing ring, faced: a seeded 12 % of its walls, so a corridor's look may hold none.
    'world-ring-checker': async (game) => {
      const w = walledAt(game, 44, 'checker');
      await jump(game, DAY);
      face(game, DAY, w.cell, w.side);
    },
    'world-ring-white': ring(62),
    'world-hole': async (game) => {
      const w = walledAt(game, 44), dev = game.betaLog.dev, was = dev.tonight;
      await jump(game, THREE_AM); // its builds start tonight's set afresh (build 1), so the hole goes in after
      dev.tonight = { day: THREE_AM.day, ids: [`wall:e${w.edge}`] };
      game.night.lanternOn = true;
      face(game, THREE_AM, w.cell, w.side);
      return async () => {
        dev.tonight = was;
      };
    },
    'world-pink': async (game) => {
      const dev = game.betaLog.dev, notes = dev.notes;
      dev.notes = [...notes, { day: 1, build: 1, lines: [{ id: 'patch.pink', text: 'KNOWN', mine: false }] }];
      await jump(game, DAY);
      const st = pinkStretch(game.world, game.worldSys.pinkZone()), mid = st.find((p) => !dressed(game, p.cell, p.side)) ?? st[1];
      face(game, DAY, mid.cell, mid.side, 0.3);
      return async () => {
        dev.notes = notes;
      };
    },
    'world-todo': async (game) => {
      await jump(game, DAY);
      const t = worldSpots(game.world).todo;
      face(game, DAY, t.cell, t.side, 0.55);
    },
    // Beta 15c (spec §9.4): over the rim of Kit's route onto the top, looking north, where the grey's cubes glow far off.
    'world-top-beacons': async (game) => {
      await jump(game, DAY);
      await climbOver(game);
      Object.assign(game.player, { yaw: 0, pitch: 0.02 });
      await frames(4);
      return () => offTop(game);
    },
    // Beta 15c: sat on the top (topSit turns you west), looking a little down: the sitting body in both views.
    'world-top-sit': async (game) => {
      await jump(game, DAY);
      await climbOver(game);
      game.storySystem.use({ kind: 'story', use: 'topSit', prompt: '', verb: '' });
      await frames(4);
      game.player.pitch = -0.12;
      await frames(2);
      return () => offTop(game);
    },
    // Beta 15c: the lift's car at the top by day, its door's thin chain on (stage 07), from 3 m south, facing it.
    'world-lift': async (game) => {
      await jump(game, DAY);
      Object.assign(game.player, { x: CHAIN_AT.x + 0.8, z: CHAIN_AT.z + 3, yaw: 0, pitch: -0.08 });
      await frames(4);
    },
    'world-door': async (game) => {
      const w = walledAt(game, 20), doors = game.story.world.doors;
      game.story.world.doors = [`e${w.edge}`];
      await jump(game, DAY);
      face(game, DAY, w.cell, w.side);
      return async () => {
        game.story.world.doors = doors;
      };
    },
  };
}
