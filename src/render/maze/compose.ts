import * as THREE from 'three';
import { CONFIG } from '../../config';
import { DIRS, SIDE_UNIT, cellCenter, gridIndex, type Dir } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { chunkedInstances } from '../chunks';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { ivyGeo, ivyMaterial, ivyReach } from './farIvy';
import { mistMaterial } from './mist';
import { NearDetail } from './nearDetail';
import { WALL_BITS, fixtureLayout, zoneOf, type IvyFace, type MazeLayout } from './pure/layout';
import { CAP_H, PLINTH_OUT, wallGeo } from './shapes';
import { canyonAware, layoutTexture, mazeMaterials, stoneDepthMaterial, type MazeMaterials } from './stone';

// The maze in look C, composed (stage 3 Task 11). mazeLook is what maze.ts takes for a run (Task 14): the run's layout map,
// the maze's materials on it (Task 7), the far ivy's card and material (Task 9) and the near detail (Task 8), which owns the
// map and hears the canyon. composeCorridor builds the approved mockup's corridor (the fixture layout) with it, as maze.ts
// will build the maze: the static walls dressed (cap and plinth in the wall's own draw), chunked, each tinted as its zone and
// a thickness apart from its collinear neighbours; the far ivy chunked; the flags; and the near detail in the group. It is
// the look page's corridor exhibits and Auto's test corridor (Task 13). Built once, never per frame; nothing in it is a light.

/**
 * The calls stage 3 adds wherever the player stands on High: the ledger in the plan's Global Constraints. The near detail's
 * five kinds (rocks, plinth stones, grass tufts, plants, ivy leaves), two of them casting (rocks and leaves), and the mist
 * sheets: 5 + 2 + 1. Caps and plinths are the walls' own draw; the curtains are a chunk's, as today's ivy.
 */
export const MAZE_ADDED_CALLS_HIGH = 8;

export interface MazeLook {
  readonly layout: MazeLayout;
  readonly materials: MazeMaterials;
  readonly ivy: { readonly geo: THREE.BufferGeometry; readonly material: THREE.MeshStandardMaterial };
  /** Aware of the sky (through its canyon), the graphics values and the eye; add it to the maze's group. */
  readonly near: NearDetail;
  /**
   * The static walls' shadow (stoneDepthMaterial): each fixed wall's customDepthMaterial, so a plinth that stands back
   * behind a bare face casts from where it stands (F-8). Riding pieces keep three's own.
   */
  readonly wallDepth: THREE.MeshDepthMaterial;
}

/**
 * One run's look on `layout`, on `s`'s texture sets (the session's by default): its own layout map, materials, curtain
 * material and near detail every call, on the session's textures. The near detail frees the map (and the walls' shadow
 * material) with itself. Until told the graphics values the near detail draws nothing; until told the sky the canyon is
 * the afternoon's.
 */
export function mazeLook(layout: MazeLayout, s: Surfaces = sessionSurfaces()): MazeLook {
  const map = layoutTexture(layout), materials = mazeMaterials(s, map), wallDepth = stoneDepthMaterial(map);
  const ivy = { geo: ivyGeo(), material: ivyMaterial(s, map) };
  const owned = { dispose: () => { map.dispose(); wallDepth.dispose(); } };
  const near = canyonAware(new NearDetail(layout, {
    rocks: materials.rock, stones: materials.stones, tufts: materials.tuft, plants: materials.plant, leaves: materials.leaf,
    mist: mistMaterial(s.set('mazenoise').map),
  }, owned));
  return Object.freeze({ layout, materials, ivy: Object.freeze(ivy), near, wallDepth });
}

/** The corridor: a group with its look. */
export class MazeCorridor extends THREE.Group {
  constructor(readonly look: MazeLook) {
    super();
    this.name = 'mazeCorridor';
  }
}

/** A cell's side: a face kept bare, as a page's, a hide spot's or the exit's is in a run. */
export interface Face { readonly cell: number; readonly side: Dir }

/** A static wall as maze.ts's: a cell and a wall's thickness long, its ends 3 cm short of overlapping a neighbour's end. */
const WALL_LEN = CONFIG.CELL + CONFIG.WALL_T - 0.03;
/** maze.ts's thicknesses: collinear neighbours alternate between these, 1 cm apart, so their overlaps share no face. */
const NUDGE = 0.005;
const STATIC_T = [CONFIG.WALL_T, CONFIG.WALL_T - 2 * NUDGE] as const;
/** From a cell's middle to its wall's face. */
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
/** Today's ivy patch width at scale 1 (maze.ts's IVY_W): a curtain's width, at its face's scale (M10). */
const IVY_W = 2.6;
/** How far a hanging curtain stands off its face (under the coping), and a climbing one (clear of the plinth). */
const HANG_OFF = 0.04, CLIMB_OFF = PLINTH_OUT + 0.03;
/** A bare face's bit is its wall's shifted left four (pure/layout.ts). */
const BARE_SHIFT = 4;

/** What composeCorridor may change in the fixture: faces kept bare, and one zone for every maze cell. */
export interface CorridorOpts {
  /** Faces kept bare, as a run keeps a page's or a hide spot's: the plinth stands back, nothing in front, no ivy on it. */
  readonly bare?: readonly Face[];
  /**
   * Every maze cell in this zone (a SECTORS index; the layout map's zone byte holds it plus one), the Yard's kept: the walls'
   * tint and the stone's moss both follow it. Left out, each cell keeps the fixture's own zone.
   */
  readonly zone?: number;
}

/** `layout` with every maze cell's zone byte `zone` + 1 (the Yard's 0 kept): new bytes, the layout given left as it was. */
function withZone(layout: MazeLayout, zone: number | undefined): MazeLayout {
  if (zone === undefined) return layout;
  if (!Number.isInteger(zone) || zone < 0 || zone >= SECTORS.length) throw new Error(`composeCorridor: no zone ${zone}`);
  const cells = layout.cells.slice();
  for (let i = 1; i < cells.length; i += 4) if (cells[i] !== 0) cells[i] = zone + 1;
  return { ...layout, cells };
}

/** `layout` with `faces` kept bare and no ivy on them: new bytes, the layout given left as it was. */
function withBare(layout: MazeLayout, faces: readonly Face[]): MazeLayout {
  if (faces.length === 0) return layout;
  const cells = layout.cells.slice(), ivy = layout.ivy.slice();
  for (const f of faces) {
    cells[f.cell * 4] |= WALL_BITS[f.side] << BARE_SHIFT;
    ivy[f.cell * 4 + DIRS.indexOf(f.side)] = 0;
  }
  return { ...layout, cells, ivy };
}

/** The zone of a wall at (x, z): the larger of its two cells' (0 in the Yard and off the grid). */
function wallZone(l: MazeLayout, x: number, z: number, alongX: boolean): number {
  const h = CONFIG.CELL / 2;
  return alongX
    ? Math.max(zoneOf(l, gridIndex(x), gridIndex(z - h)), zoneOf(l, gridIndex(x), gridIndex(z + h)))
    : Math.max(zoneOf(l, gridIndex(x - h), gridIndex(z)), zoneOf(l, gridIndex(x + h), gridIndex(z)));
}

/**
 * The mockup's corridor (the fixture layout) in look C on `s`'s sets (the session's by default), built as maze.ts will build
 * the maze: its 32 static walls chunked ('walls<chunk>'), each tinted as its zone; its curtains chunked ('ivy<chunk>'); the
 * flags ('floor'); and its look's near detail. `opts.bare` keeps faces bare; `opts.zone` puts every maze cell in one zone,
 * so the look page can stand the mockup's warm grey (SECTORS[0]) beside it and a run's zones keep their own. The group's
 * name is 'mazeCorridor'.
 */
export function composeCorridor(s: Surfaces = sessionSurfaces(), opts: CorridorOpts = {}): MazeCorridor {
  const bare = opts.bare ?? [];
  const fixture = fixtureLayout(), layout = withBare(withZone(fixture.layout, opts.zone), bare);
  const look = mazeLook(layout, s), group = new MazeCorridor(look);
  const kept = new Set(bare.map((f) => `${f.cell}${f.side}`));

  // The walls: one draw a chunk, a thickness apart from their collinear neighbours, tinted as their zone.
  const { walls } = fixture;
  const placed = chunkedInstances(wallGeo(WALL_LEN, CONFIG.WALL_T, CONFIG.WALL_H, true), look.materials.wall, walls.length, (i, o) => {
    const w = walls[i];
    o.position.set(w.x, 0, w.z);
    o.rotation.y = w.alongX ? 0 : Math.PI / 2;
    o.scale.z = STATIC_T[Math.abs(Math.round((w.alongX ? w.x : w.z) / CONFIG.CELL)) % 2] / CONFIG.WALL_T;
  }, { name: 'walls', castShadow: true, receiveShadow: true });
  const tints = new Map<number, THREE.Color>();
  const tintOf = (zone: number): THREE.Color => {
    let c = tints.get(zone);
    if (!c) tints.set(zone, (c = look.materials.tint(zone > 0 ? SECTORS[zone - 1].wallColor : 0xffffff, new THREE.Color())));
    return c;
  };
  placed.at.forEach(({ chunk, index }, i) => {
    const w = walls[i];
    placed.meshes[chunk].setColorAt(index, tintOf(wallZone(layout, w.x, w.z, w.alongX)));
  });
  for (const m of placed.meshes) m.customDepthMaterial = look.wallDepth;

  // The curtains: one card a face, hung under the coping as far as the face drops, or turned over and climbing (M10).
  const ivy: IvyFace[] = fixture.ivy.filter((f) => !kept.has(`${f.cell}${f.side}`));
  const curtains = chunkedInstances(look.ivy.geo, look.ivy.material, ivy.length, (i, o) => {
    const f = ivy[i], c = cellCenter(f.cell), [ux, uz] = SIDE_UNIT[f.side], alongX = f.side === 'N' || f.side === 'S';
    const out = FACE - (f.hanging ? HANG_OFF : CLIMB_OFF);
    o.position.set(c.x + ux * out + (alongX ? f.slide : 0), f.hanging ? CONFIG.WALL_H - CAP_H : 0, c.z + uz * out + (alongX ? 0 : f.slide));
    o.rotation.set(0, Math.atan2(-ux, -uz), f.hanging ? 0 : Math.PI); // facing into the cell; a climbing one turned over
    o.scale.set(IVY_W * f.scale, ivyReach(f.cell * 4 + DIRS.indexOf(f.side), f.hanging, layout.seed), 1);
  }, { name: 'ivy', receiveShadow: true });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 48).rotateX(-Math.PI / 2), look.materials.floor);
  floor.name = 'floor';
  floor.position.set(2, 0, -10);
  floor.receiveShadow = true;

  group.add(...placed.meshes, ...curtains.meshes, floor, look.near);
  return group;
}
