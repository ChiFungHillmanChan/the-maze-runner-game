import type { GreyGameId } from './grey';

// Only the five memories are saved. Every play starts from the beginning, with no penalty for leaving or missing.
export type GreyGame =
  | { id: 'jump'; ledge: number; charge: number; air: number }
  | { id: 'rally'; passed: number; lane: number; time: number; started: boolean }
  | { id: 'pal'; hearts: number }
  | { id: 'signal'; wires: number[] }
  | { id: 'untitled'; x: number; y: number; pieces: number };

export function makeGame(id: GreyGameId): GreyGame {
  switch (id) {
    case 'jump': return { id, ledge: 0, charge: 0, air: 0 };
    case 'rally': return { id, passed: 0, lane: 0, time: 0, started: false };
    case 'pal': return { id, hearts: 0 };
    case 'signal': return { id, wires: [1, 2, 3] };
    case 'untitled': return { id, x: 1, y: 2, pieces: 0 };
  }
}

// The power meter swings back and forth. A miss drops the bun back on the last safe platform.
export const HOPS = [.38, .68, .48, .75], MARGIN = .16, AIR_TIME = .62;
export const power = (charge: number): number => 1 - Math.abs(1 - charge % 2);
export const CONES = [0, -1, 1, 0, 1, -1, 0, 1], SECTOR_TIME = 1.5;
export const NEEDS = [0, 2, 1, 2]; // food, a stroke, a game, another stroke
export const BLOCKS = ['.......', '...##..', '..#....', '....##.', '.......'];
export const PIECES = [[1, 0], [5, 4], [6, 1]];
const STEPS = [[-1, 0], [0, -1], [0, 1], [1, 0]];

export function finished(g: GreyGame): boolean {
  switch (g.id) {
    case 'jump': return g.ledge === HOPS.length;
    case 'rally': return g.passed === CONES.length;
    case 'pal': return g.hearts === NEEDS.length;
    case 'signal': return g.wires.every(turns => turns === 0);
    case 'untitled': return g.pieces === (1 << PIECES.length) - 1;
  }
}

/** A button pressed, numbered left to right. False on a blocked move or the wrong care. */
export function arcadeAction(g: GreyGame, button: number): boolean {
  if (finished(g)) return false;
  switch (g.id) {
    case 'jump':
      if (button !== 0 || g.air > 0) return false;
      g.air = AIR_TIME;
      return true;
    case 'rally': {
      if (button !== 0 && button !== 1) return false;
      const next = g.lane + (button === 0 ? -1 : 1);
      if (Math.abs(next) > 1) return false;
      g.lane = next;
      g.started = true;
      return true;
    }
    case 'pal':
      if (button !== NEEDS[g.hearts]) return false;
      g.hearts++;
      return true;
    case 'signal':
      if (g.wires[button] === undefined) return false;
      g.wires[button] = (g.wires[button] + 1) % 4;
      return true;
    case 'untitled': {
      if (!STEPS[button]) return false;
      const x = g.x + STEPS[button][0], y = g.y + STEPS[button][1];
      if (BLOCKS[y]?.[x] !== '.') return false;
      g.x = x;
      g.y = y;
      const piece = PIECES.findIndex(([px, py]) => x === px && y === py);
      if (piece >= 0) g.pieces |= 1 << piece;
      return true;
    }
  }
}

/** Real seconds while the maze clock is held. A collision retries only the current gap or bend. */
export function arcadeTick(g: GreyGame, dt: number): 'advance' | 'miss' | undefined {
  if (finished(g)) return;
  if (g.id === 'jump') {
    if (g.air === 0) {
      g.charge = (g.charge + dt) % 2;
    } else if ((g.air = Math.max(0, g.air - dt)) === 0) {
      const landed = Math.abs(power(g.charge) - HOPS[g.ledge]) <= MARGIN;
      g.charge = 0;
      if (!landed) return 'miss';
      g.ledge++;
      return 'advance';
    }
  } else if (g.id === 'rally' && g.started) {
    g.time += dt;
    if (g.time >= SECTOR_TIME) {
      g.time -= SECTOR_TIME;
      if (g.lane === CONES[g.passed]) return 'miss';
      g.passed++;
      return 'advance';
    }
  }
}
