// The walk-in houses' form (base detail part 6), in each house's own frame: x along its front (to the right, seen from
// outside facing it), z out of it, 0 at its middle, y up from the ground. Pure numbers: what render/base/houses builds the
// walls round, and what core/baseLayout turns into the world's wall boxes (collision, sight, name tags, the camera). It
// imports nothing from the layout, so the layout can import it.

/** The eleven walk-in houses' kinds. The shelter is not one: it is open at its front and keeps its own three walls. */
export const WALKIN_KINDS = ['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut'] as const;
export type WalkInKind = (typeof WALKIN_KINDS)[number];
export const isWalkIn = (kind: string): kind is WalkInKind => (WALKIN_KINDS as readonly string[]).includes(kind);

/** The walls' outer face stands this far inside the footprint (the plinth stands proud of it, to the footprint's edge and 0.02 m past). */
export const WALL_INSET = 0.1;
/** The walls' thickness, outer face to inner face. */
export const WALL_T = 0.2;
/** The bell tower's stone shaft is thicker. */
export const TOWER_WALL_T = 0.35;
/** Every house's floor, inside its walls: figures stand on it with no height system. */
export const FLOOR_Y = 0.02;
/** The top of a door's threshold: flush with the floor (≤ 0.03 m). */
export const SILL_Y = 0.03;
/** The stone plinth's height, outside: the walls' frame stands on it. */
export const PLINTH_H = 0.55;
/** A single door's opening head over the ground (the old 0.15 m threshold and a 2.05 m leaf); the workshop's double door is taller. */
export const DOOR_HEAD = 2.2;

export type Side = 'front' | 'back' | 'left' | 'right';
export const SIDES: readonly Side[] = ['front', 'back', 'left', 'right'];

/** A window on a wall: its pane's middle `u` along the wall (to the right seen from outside) and `y` up, `w` × `h`. */
export interface WinForm {
  readonly side: Side;
  readonly u: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** A box of flowers under it (outside). */
  readonly flowers?: boolean;
  /** Hinged shutters either side of it (outside). */
  readonly shutters?: boolean;
}

/** The door in the middle of the front: its clear width (both leaves together), its leaves and its opening's head. */
export interface DoorForm {
  readonly w: number;
  readonly leaves: 1 | 2;
  readonly head: number;
}

/** One house's form: its walls' height over the plinth, its roof's rise, its door, windows, wall thickness and floor. */
export interface HouseForm {
  readonly wallH: number;
  readonly rise: number;
  readonly door: DoorForm;
  readonly windows: readonly WinForm[];
  readonly wallT: number;
  readonly floor: 'planks' | 'flags';
  /** The room's ceiling, for the camera's cap: the eaves (plinth + wallH), or the bell tower's ground room's ceiling. */
  readonly ceiling: number;
  /** A chimney astride the ridge at this end (1 the right end seen from the front): its hearth stands under it. */
  readonly chimney?: 1 | -1;
}

/** The bell tower's ground room's ceiling, with its ladder's hatch. */
export const TOWER_CEILING = 3.1;

/**
 * Every walk-in kind's form. Door widths are clear widths, every one ≥ 1.1 m so people (radius 0.35) and the chase
 * camera pass (the huts' were 0.95 m). Windows are today's (render/base/houses' approved look C).
 */
export const HOUSE_FORMS: Readonly<Record<WalkInKind, HouseForm>> = {
  cookhouse: {
    wallH: 2.85, rise: 2.4, door: { w: 1.3, leaves: 1, head: DOOR_HEAD }, wallT: WALL_T, floor: 'flags', ceiling: PLINTH_H + 2.85, chimney: 1,
    windows: [
      { side: 'front', u: -3.2, y: 1.75, w: 1.0, h: 0.9, flowers: true, shutters: true },
      { side: 'front', u: 3.2, y: 1.75, w: 1.0, h: 0.9, flowers: true, shutters: true },
      { side: 'left', u: 0, y: 1.75, w: 1.0, h: 0.9 },
    ],
  },
  healer: {
    wallH: 2.45, rise: 2.0, door: { w: 1.1, leaves: 1, head: DOOR_HEAD }, wallT: WALL_T, floor: 'planks', ceiling: PLINTH_H + 2.45,
    windows: [{ side: 'front', u: -2.6, y: 1.75, w: 0.9, h: 0.9, flowers: true, shutters: true }],
  },
  workshop: {
    wallH: 3.05, rise: 2.4, door: { w: 2.6, leaves: 2, head: 2.7 }, wallT: WALL_T, floor: 'planks', ceiling: PLINTH_H + 3.05,
    windows: [{ side: 'left', u: 0, y: 1.75, w: 1.2, h: 0.9 }, { side: 'right', u: 0, y: 1.75, w: 1.2, h: 0.9 }],
  },
  chartHouse: {
    wallH: 3.05, rise: 2.2, door: { w: 1.2, leaves: 1, head: DOOR_HEAD }, wallT: WALL_T, floor: 'planks', ceiling: PLINTH_H + 3.05, chimney: -1,
    windows: [{ side: 'front', u: -2.8, y: 1.75, w: 0.8, h: 1.5, shutters: true }, { side: 'left', u: 0, y: 1.75, w: 1.0, h: 0.9 }],
  },
  bellTower: {
    wallH: 9.05, rise: 0, door: { w: 1.1, leaves: 1, head: DOOR_HEAD }, wallT: TOWER_WALL_T, floor: 'flags', ceiling: TOWER_CEILING, windows: [],
  },
  hut: {
    wallH: 2.2, rise: 1.6, door: { w: 1.1, leaves: 1, head: DOOR_HEAD }, wallT: WALL_T, floor: 'planks', ceiling: PLINTH_H + 2.2,
    windows: [{ side: 'front', u: 1.45, y: 1.75, w: 0.7, h: 0.7, flowers: true }],
  },
};

/** An axis-aligned box in a house's own frame: x along its front, z out of it. */
export interface LocalBox {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** Half the outer walls' size, W along the front and D across, for a footprint `w` × `d` (along its front, across it). */
export const outerHalf = (w: number, d: number): { W: number; D: number } => ({ W: w / 2 - WALL_INSET, D: d / 2 - WALL_INSET });

/** The room inside a house `w` × `d`: from inner face to inner face. */
export function roomBox(kind: WalkInKind, w: number, d: number): LocalBox {
  const { W, D } = outerHalf(w, d), t = HOUSE_FORMS[kind].wallT;
  return { x0: -(W - t), x1: W - t, z0: -(D - t), z1: D - t };
}

/** [a, b] less every cut, as the pieces left (none shorter than 1 mm). */
function less(a: number, b: number, cuts: readonly (readonly [number, number])[]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [c0, c1] of cuts) out = out.flatMap(([p0, p1]): [number, number][] => (c1 <= p0 || c0 >= p1 ? [[p0, p1]] : [[p0, Math.min(p1, c0)], [Math.max(p0, c1), p1]]));
  return out.filter(([p0, p1]) => p1 - p0 > 1e-3);
}

/**
 * A house's walls as boxes on the ground, in its own frame, from the footprint's edge to the walls' inner face, the door
 * left out of the front (its clear width) and, with `windows`, each window's width left out of its wall too: the walls
 * that stop a body (no windows cut) or a look (windows cut: you see through glass). Corners belong to the front and back.
 */
export function wallBoxes(kind: WalkInKind, w: number, d: number, windows: boolean): LocalBox[] {
  const f = HOUSE_FORMS[kind], hw = w / 2, hd = d / 2, { W, D } = outerHalf(w, d), t = f.wallT, ix = W - t, iz = D - t;
  const cuts = (side: Side): [number, number][] => {
    const out: [number, number][] = side === 'front' ? [[-f.door.w / 2, f.door.w / 2]] : [];
    if (windows) for (const win of f.windows) if (win.side === side) out.push([win.u - win.w / 2, win.u + win.w / 2]);
    return out;
  };
  const out: LocalBox[] = [];
  // The front and back run the whole width (u to the right seen from outside: +x on the front, −x on the back).
  for (const [a, b] of less(-hw, hw, cuts('front'))) out.push({ x0: a, x1: b, z0: iz, z1: hd });
  for (const [a, b] of less(-hw, hw, cuts('back'))) out.push({ x0: -b, x1: -a, z0: -hd, z1: -iz });
  // The ends between them (u to the right seen from outside: −z on the right end, +z on the left).
  for (const [a, b] of less(-iz, iz, cuts('right'))) out.push({ x0: ix, x1: hw, z0: -b, z1: -a });
  for (const [a, b] of less(-iz, iz, cuts('left'))) out.push({ x0: -hw, x1: -ix, z0: a, z1: b });
  return out;
}

/** A wall's frame: where u = 0 on its outer face is, its unit along u, and its unit out of it, in the house's frame (x, z). */
export function sideFrame(side: Side, W: number, D: number): { ox: number; oz: number; ux: number; uz: number; nx: number; nz: number } {
  switch (side) {
    case 'front': return { ox: 0, oz: D, ux: 1, uz: 0, nx: 0, nz: 1 };
    case 'back': return { ox: 0, oz: -D, ux: -1, uz: 0, nx: 0, nz: -1 };
    case 'right': return { ox: W, oz: 0, ux: 0, uz: -1, nx: 1, nz: 0 };
    case 'left': return { ox: -W, oz: 0, ux: 0, uz: 1, nx: -1, nz: 0 };
  }
}
