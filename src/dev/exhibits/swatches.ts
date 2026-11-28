import * as THREE from 'three';
import { OAK, PLANK_BAND, baseMaterials, type BaseMaterials } from '../../render/base/materials';
import { SLOTS, Solid, type Slot } from '../../render/base/solid';
import type { Exhibit } from '../exhibit';

// The base's building surfaces, side by side: six 2.4 m panels in a row, left to right plaster, wood, tile, thatch, stone
// and glass, each a wall with a 0.2 m oak beam across it (cut from one plank, as the houses' beams are) and a 0.5 m
// sphere in front. Tile and thatch are roofs, so theirs is a slab pitched at 40° from the ground, v up the slope as on
// a roof, with no beam: upright, tiles read as brickwork. Built with the solid kit, so the walls and beams carry the game's UVs in metres; the spheres' UVs are
// in metres too. On the session's texture sets (baseMaterials, asked for as the exhibit is built, never at import), so
// the page shows them as the game will. `closeUp(slot)` is the same row seen from 3 m in front of one panel, near
// enough to read its joints, grain, courses or straws (the swatch-<slot> exhibits).

/** A panel's side, the gap between panels, a wall's thickness, the beam's side and the sphere's diameter, in metres. */
const PANEL = 2.4, GAP = 0.25, WALL = 0.2, BEAM = 0.2, BALL = 0.5;
/** The beam's foot, and how far in front of the wall the sphere stands. */
const BEAM_Y = 1.2, BALL_Z = 1.1;
/** A roof slab's pitch and thickness (the solid kit's roof slab's), and how far back its middle stands. */
const PITCH = THREE.MathUtils.degToRad(40), SLAB = 0.14, SLAB_Z = -0.4;
const ROOFS: ReadonlySet<Slot> = new Set<Slot>(['tile', 'thatch']);

/** Each panel's centre along x, in SLOTS order. */
export const PANEL_X: Readonly<Record<Slot, number>> = Object.fromEntries(
  SLOTS.map((slot, i) => [slot, (i - (SLOTS.length - 1) / 2) * (PANEL + GAP)]),
) as Record<Slot, number>;

/**
 * A sphere of diameter `d` with UVs in metres (v pole to pole), its girth a whole number of copies of a texture that
 * covers `metres` a copy so its seam meets itself, and a white colour for the vertex colours.
 */
function ball(d: number, metres: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(d / 2, 48, 24), uv = g.getAttribute('uv');
  const round = Math.max(1, Math.round((Math.PI * d) / metres)) * metres;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, (uv.getY(i) * Math.PI * d) / 2);
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  return g;
}

/** The row: each slot's wall, its oak beam and its sphere. */
function buildRow(m: BaseMaterials): THREE.Group {
  const root = new THREE.Group();
  const solid = new Solid().at(new THREE.Matrix4());
  for (const slot of SLOTS) {
    const x = PANEL_X[slot];
    if (ROOFS.has(slot)) {
      // Turned about x so its top leans back to face the eye, its foot just above the ground, its v up the slope.
      const mid = (PANEL / 2) * Math.sin(PITCH) + (SLAB / 2) * Math.cos(PITCH) + 0.02;
      solid.box(slot, x, mid - SLAB / 2, SLAB_Z, PANEL, SLAB, PANEL, { rot: [PITCH, 0, 0] });
    } else {
      solid.box(slot, x, 0, 0, PANEL, PANEL, WALL);
      solid.box('wood', x, BEAM_Y, WALL / 2 + BEAM / 2, PANEL, BEAM, BEAM, { band: PLANK_BAND, color: OAK });
    }
    const repeat = m[slot].map?.repeat.x ?? 0;
    const s = new THREE.Mesh(ball(BALL, repeat > 0 ? 1 / repeat : 1), m[slot]);
    s.position.set(x, BALL / 2, BALL_Z);
    s.name = `swatch:${slot}`;
    s.castShadow = s.receiveShadow = slot !== 'glass';
    root.add(s);
  }
  root.add(...solid.meshes(m));
  return root;
}

/** One panel seen from 3 m, a little to its right so the light rakes its relief: the swatch-<slot> exhibits. */
export function closeUp(slot: Slot): Exhibit {
  const x = PANEL_X[slot];
  return { name: `swatch-${slot}`, eye: [x + 0.5, 1.5, 3], target: [x, 1, 0], build: () => buildRow(baseMaterials()) };
}

const exhibit: Exhibit = {
  name: 'swatches',
  eye: [0, 1.7, 7.5],
  target: [0, 1.3, 0],
  build: () => buildRow(baseMaterials()),
};
export default exhibit;
