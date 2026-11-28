import * as THREE from 'three';
import { CONFIG } from '../../config';
import { DIRS, MID, N, SIDE_UNIT, cellCenter, cellIdx } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { mulberry32 } from '../../render/gfx/paint/noise';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import { ivyGeo, ivyMaterial, ivyReach } from '../../render/maze/farIvy';
import { mistMaterial } from '../../render/maze/mist';
import { fixtureLayout, wallOn, zoneOf } from '../../render/maze/pure/layout';
import { CAP_H, PLINTH_OUT, wallGeo } from '../../render/maze/shapes';
import { canyonAware, layoutTexture, mazeMaterials, type LayoutTexture } from '../../render/maze/stone';
import type { Exhibit } from '../exhibit';

// The maze look page's ivy exhibit (stage 3 Task 9): the far ivy and the mist sheets in the mockup's corridor (the fixture
// layout), seen as the mockup's corridor view sees it (maze-afternoon.jpg, maze-dusk.jpg): from [0.35, 1.7, 3.2] down the
// corridor, 0.22 rad up. The fixture's 32 walls in the maze's stone (one instanced draw, in their zone's tint), the flags, the
// fixture's five ivied faces as curtains (three hanging, from 7, 23 and 33 m away; two climbing, one in the eye's own cell and
// one 19 m off), each as far as its face's reach (ivyReach on the fixture's seed) and today's width (IVY_W 2.6 m at the
// face's scale), and the mist sheets. The near hanging face's curtain starts 13.7 m up, above this view's top edge.
//
// The sheets stand in for Task 8's NearDetail, not yet on this branch: its rule (two a cell, along the way the cell runs,
// 3 m wide, 1.3 to 1.9 m high, their middles 0.55 to 1.05 m up) in the fixture's open cells within the Detail distance's
// reach of the eye's cell (1, 2 or 3 cells), on an instanced quad in mistMaterial; none at fx low (a count, not a program).

const EYE: readonly [number, number, number] = [0.35, 1.7, 3.2];
/** The mockup's corridor view: yaw 0.035 rad left, pitch 0.22 rad up. */
const YAW = 0.035, PITCH = 0.22;
/** The walls run a cell and a wall's thickness, short of overlapping their neighbours' ends by 3 cm (as the near exhibit's). */
const WALL_LEN = CONFIG.CELL + CONFIG.WALL_T - 0.03;
/** From a cell's middle to its wall's face. */
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
/** Today's ivy patch width at scale 1 (maze.ts's IVY_W). */
const IVY_W = 2.6;
/** How far a hanging curtain stands off its face (under the coping), and a climbing one (clear of the plinth). */
const HANG_OFF = 0.04, CLIMB_OFF = PLINTH_OUT + 0.03;
/** The fixture's open cells (pure/layout.ts's fixtureLayout): the corridor, the dead end to the west, the branch to the east. */
const OPEN: readonly (readonly [number, number])[] = [
  ...Array.from({ length: 10 }, (_, i) => [MID, MID - 7 + i] as const),
  [MID - 1, MID - 3], [MID - 2, MID - 3], [MID + 1, MID - 7], [MID + 2, MID - 7], [MID + 3, MID - 7],
];
const SHEETS_PER_CELL = 2;
const REACH = { near: 1, medium: 2, far: 3 } as const;

/** Where the eye looks: 20 m along the mockup's yaw and pitch. */
function target(): [number, number, number] {
  const dx = -Math.sin(YAW) * Math.cos(PITCH), dy = Math.sin(PITCH), dz = -Math.cos(YAW) * Math.cos(PITCH);
  return [EYE[0] + dx * 20, EYE[1] + dy * 20, EYE[2] + dz * 20];
}

/** A layout map's holder, freed with the group (disposeObjects frees whatever has a dispose()). */
class LayoutOwner extends THREE.Object3D {
  constructor(readonly layout: LayoutTexture) {
    super();
    this.name = 'ivy:layout';
  }

  dispose(): void {
    this.layout.dispose();
  }
}

/** The grid index of a world coordinate. */
const gridOf = (v: number): number => MID + Math.round(v / CONFIG.CELL);

const exhibit: Exhibit = {
  name: 'ivy',
  eye: EYE,
  target: target(),
  build({ values }) {
    const root = new THREE.Group();
    const { layout, walls, ivy } = fixtureLayout(), lt = layoutTexture(layout), s = sessionSurfaces();
    root.add(new LayoutOwner(lt));
    const M = mazeMaterials(s, lt);
    const o = new THREE.Object3D();

    // The walls, one draw, each in its zone's tint.
    const tint = M.tint(SECTORS[zoneOf(layout, MID, MID) - 1].wallColor, new THREE.Color());
    const wallMesh = new THREE.InstancedMesh(wallGeo(WALL_LEN, CONFIG.WALL_T, CONFIG.WALL_H, true), M.wall, walls.length);
    walls.forEach((w, i) => {
      o.position.set(w.x, 0, w.z);
      o.rotation.set(0, w.alongX ? 0 : Math.PI / 2, 0);
      o.updateMatrix();
      wallMesh.setMatrixAt(i, o.matrix);
      wallMesh.setColorAt(i, tint);
    });
    wallMesh.name = 'ivy:walls';
    wallMesh.castShadow = wallMesh.receiveShadow = true;
    wallMesh.computeBoundingSphere();
    root.add(wallMesh);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 48).rotateX(-Math.PI / 2), M.floor);
    floor.name = 'ivy:floor';
    floor.position.set(2, 0, -10);
    floor.receiveShadow = true;
    root.add(floor);

    // The curtains: one card a face, hung under the coping as far as the face drops, or turned over and climbing.
    const curtains = new THREE.InstancedMesh(ivyGeo(), ivyMaterial(s, lt), ivy.length);
    ivy.forEach((f, i) => {
      const c = cellCenter(f.cell), [ux, uz] = SIDE_UNIT[f.side], alongX = f.side === 'N' || f.side === 'S';
      const out = FACE - (f.hanging ? HANG_OFF : CLIMB_OFF);
      o.position.set(c.x + ux * out + (alongX ? f.slide : 0), f.hanging ? CONFIG.WALL_H - CAP_H : 0, c.z + uz * out + (alongX ? 0 : f.slide));
      o.rotation.set(0, Math.atan2(-ux, -uz), f.hanging ? 0 : Math.PI); // facing into the cell; a climbing one turned over
      o.scale.set(IVY_W * f.scale, ivyReach(f.cell * 4 + DIRS.indexOf(f.side), f.hanging, layout.seed), 1);
      o.updateMatrix();
      curtains.setMatrixAt(i, o.matrix);
    });
    o.scale.set(1, 1, 1);
    curtains.name = 'ivy:curtains';
    curtains.castShadow = false;
    curtains.receiveShadow = true;
    curtains.computeBoundingSphere();
    root.add(curtains);

    // The mist sheets, as Task 8's NearDetail lays them, round the eye's cell.
    const ex = gridOf(EYE[0]), ez = gridOf(EYE[2]), reach = REACH[values.detail];
    const near = OPEN.filter(([x, z]) => Math.max(Math.abs(x - ex), Math.abs(z - ez)) <= reach);
    const sheets = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mistMaterial(s.set('mazenoise').map), OPEN.length * SHEETS_PER_CELL);
    near.forEach(([x, z], ci) => {
      const R = mulberry32(cellIdx(x, z) + N * N), c = cellCenter(cellIdx(x, z));
      const alongZ = !wallOn(layout, x, z, 'N') || !wallOn(layout, x, z, 'S');
      for (let i = 0; i < SHEETS_PER_CELL; i++) {
        const along = ((i / (SHEETS_PER_CELL - 1)) * 2 - 1) * 0.95 + (R() - 0.5) * 0.4, across = (R() - 0.5) * 0.6;
        o.position.set(c.x + (alongZ ? across : along), 0.55 + 0.5 * R(), c.z + (alongZ ? along : across));
        o.rotation.set(0, 0, 0);
        o.scale.set(3, 1.3 + 0.6 * R(), 1);
        o.updateMatrix();
        sheets.setMatrixAt(ci * SHEETS_PER_CELL + i, o.matrix);
      }
    });
    sheets.count = values.fx === 'low' ? 0 : near.length * SHEETS_PER_CELL;
    sheets.name = 'ivy:mist';
    sheets.frustumCulled = false; // the shader moves the quads
    root.add(sheets);

    return canyonAware(root);
  },
};

export default exhibit;
