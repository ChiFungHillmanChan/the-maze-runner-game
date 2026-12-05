import { CONFIG } from '../../src/config';
import { MID, N } from '../../src/core/grid';
import { topAt, topsNear, type TopWorld } from '../../src/story/tops';

// Places on a real world's wall tops to jump from, for the jump's tests (beats/climb, Game): a gap with a top across it,
// and a top with nothing where a jump comes down. Every edge's top is centred on a cell's side: a wall under row y's
// cell x at ((x - MID) C, (y + 0.5 - MID) C).

const C = CONFIG.CELL;
const at = (g: number): number => (g - MID) * C;

/** A take-off point on a top, where a jump `cells` cells the way `yaw` looks comes down, and that way. */
export interface JumpSite {
  from: { x: number; z: number };
  to: { x: number; z: number };
  yaw: number;
}

/** Every edge-centre take-off on a top that never moves, along x (east) or z (south), with its landing `cells` on. */
function* takeOffs(w: TopWorld, y: number, cells: number): Generator<JumpSite> {
  for (let gy = 8; gy < N - 8 - cells; gy++) {
    for (let gx = 8; gx < N - 8 - cells; gx++) {
      // East along a wall under row gy; south along a wall east of column gx.
      const east = { from: { x: at(gx), z: at(gy + 0.5) }, to: { x: at(gx + cells), z: at(gy + 0.5) }, yaw: Math.PI / 2 };
      const south = { from: { x: at(gx + 0.5), z: at(gy) }, to: { x: at(gx + 0.5), z: at(gy + cells) }, yaw: Math.PI };
      for (const s of [east, south]) if (topAt(w, s.from.x, s.from.z, y)?.id[0] === 'e') yield s;
    }
  }
}

/** A jump of `cells` cells off a fixed top over a gap (none a cell on) onto another fixed top's centre. */
export function gapSite(w: TopWorld, cells: number, y = CONFIG.WALL_H): JumpSite {
  for (const s of takeOffs(w, y, cells)) {
    const dx = (s.to.x - s.from.x) / cells, dz = (s.to.z - s.from.z) / cells;
    if (topAt(w, s.from.x + dx, s.from.z + dz, y) === null && topAt(w, s.to.x, s.to.z, y)?.id[0] === 'e') return s;
  }
  throw new Error(`no ${cells}-cell gap in this world`);
}

/** A jump of `cells` cells off a fixed top that comes down more than `clear` m from every top. */
export function nowhereSite(w: TopWorld, cells: number, clear = 2, y = CONFIG.WALL_H): JumpSite {
  for (const s of takeOffs(w, y, cells)) {
    const near = topsNear(w, s.to.x, s.to.z).some((t) => Math.max(Math.abs(s.to.x - t.x) - t.hx, Math.abs(s.to.z - t.z) - t.hz, 0) <= clear);
    if (!near) return s;
  }
  throw new Error(`no ${cells}-cell jump to nowhere in this world`);
}

/** A jump of `cells` cells along one unbroken run of fixed tops: a top under every half metre of the way. */
export function runSite(w: TopWorld, cells: number, y = CONFIG.WALL_H): JumpSite {
  for (const s of takeOffs(w, y, cells)) {
    const steps = cells * C * 2;
    let whole = true;
    for (let i = 1; i <= steps && whole; i++) {
      const u = i / steps;
      whole = topAt(w, s.from.x + (s.to.x - s.from.x) * u, s.from.z + (s.to.z - s.from.z) * u, y) !== null;
    }
    if (whole) return s;
  }
  throw new Error(`no ${cells}-cell run in this world`);
}
