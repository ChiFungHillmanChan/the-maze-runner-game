import * as THREE from 'three';
import { CONFIG } from '../../config';
import { MID } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { MAZE_SETS } from '../../render/gfx/paint/mazeSets';
import type { TexelSet } from '../../render/gfx/paint/pbr';
import { PAINT_FLAT } from '../../render/gfx/painters';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import { NearDetail, type NearMaterials } from '../../render/maze/nearDetail';
import { fixtureLayout, zoneOf } from '../../render/maze/pure/layout';
import { stoneTint } from '../../render/maze/pure/shade';
import { wallGeo } from '../../render/maze/shapes';
import type { Exhibit } from '../exhibit';

// The maze look page's near exhibit (stage 3 Task 8): the mockup's corridor (the fixture layout) in dressed walls as tall as
// the game's, and the near detail in it — rubble, plinth stones, tufts, plants, ivy leaves and mist sheets in the 7 × 7 cells
// round the eye, at the preset's Detail distance. The eye is the mockup's close view of the wall's foot (maze-close-wall-base:
// yaw 0.74, pitch -0.3, from [0.75, 1.15, -14.6]). The leaves wear Task 6's ivy leaf card, cut out; the walls, the floor, the
// rocks, stones, tufts and plants wear plain stand-ins until Task 7's sets (the walls in their zone's tint, as the rubble's
// instance colours), and the sheets are clear until the mist's material.

/** The walls run a cell and a wall's thickness, short of overlapping their neighbours' ends by 3 cm (as the shapes exhibit's). */
const WALL_LEN = CONFIG.CELL + CONFIG.WALL_T - 0.03;
const EYE: readonly [number, number, number] = [0.75, 1.15, -14.6];
const YAW = 0.74, PITCH = -0.3, TARGET_Y = 0.26;

/** Where the eye looks: along the mockup's yaw and pitch, down to TARGET_Y. */
function target(): [number, number, number] {
  const dx = -Math.sin(YAW) * Math.cos(PITCH), dy = Math.sin(PITCH), dz = -Math.cos(YAW) * Math.cos(PITCH), t = (TARGET_Y - EYE[1]) / dy;
  return [EYE[0] + dx * t, TARGET_Y, EYE[2] + dz * t];
}

/**
 * A stand-in frond for the plants: a tapering blade of leaflets, u across. A card's v carries its texture's own rows (the
 * Surfaces' DataTexture, flipY false: v = row / size), the tip at row 0, so at small v and the base at v = 1, as Task 6's
 * cards; plantGeo follows that rule from Task 7's fix on (until then its fronds stand upside down here, uncompensated).
 */
function frondAlpha(): THREE.DataTexture {
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const along = 1 - (y + 0.5) / S, half = 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, along * 1.15)), 0.8); // 0 the base, 1 the tip
    for (let x = 0; x < S; x++) {
      const u = Math.abs((x + 0.5) / S - 0.5), leaflet = half * (0.55 + 0.45 * Math.abs(Math.sin(along * Math.PI * 11)));
      const o = (y * S + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = u < 0.03 || u < leaflet ? 255 : 0;
    }
  }
  const t = new THREE.DataTexture(data, S, S); // flipY false: row 0 at v = 0
  t.needsUpdate = true;
  return t;
}

/** A set's mean colour (0..255 sRGB bytes) in linear light. */
function meanOf(flat: readonly number[]): THREE.Color {
  return new THREE.Color().setRGB(flat[0] / 255, flat[1] / 255, flat[2] / 255, THREE.SRGBColorSpace);
}

/**
 * The stand-in wall's colour: the wall set's mean times its zone's tint (M11, stoneTint), as the wall will wear it. The rocks
 * and the stones stand in as the rock set's mean, and their instance colours carry the same zone's tint (pure/kit.ts).
 */
export function wallColour(zone: number): THREE.Color {
  const flat = (MAZE_SETS.mazewall as TexelSet).flat, t = stoneTint(SECTORS[zone].wallColor, PAINT_FLAT.stone, flat, [0, 0, 0]);
  const c = meanOf(flat);
  return c.setRGB(c.r * t[0], c.g * t[1], c.b * t[2]);
}

const exhibit: Exhibit = {
  name: 'near',
  eye: EYE,
  target: target(),
  build() {
    const root = new THREE.Group();
    const { layout, walls } = fixtureLayout();
    const stone = new THREE.MeshStandardMaterial({ color: wallColour(zoneOf(layout, MID, MID) - 1), roughness: 0.92 });
    const rock = meanOf((MAZE_SETS.mazerock as TexelSet).flat);
    walls.forEach((w, i) => {
      const m = new THREE.Mesh(wallGeo(WALL_LEN, CONFIG.WALL_T, CONFIG.WALL_H, true), stone);
      m.name = `near:wall${i}`;
      m.position.set(w.x, 0, w.z);
      if (!w.alongX) m.rotation.y = Math.PI / 2;
      m.castShadow = m.receiveShadow = true;
      root.add(m);
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6f6a60, roughness: 0.95 }));
    floor.name = 'near:floor';
    floor.position.set(2, 0, -10);
    floor.receiveShadow = true;
    root.add(floor);

    const materials: NearMaterials = {
      rocks: new THREE.MeshStandardMaterial({ color: rock, roughness: 0.95 }),
      stones: new THREE.MeshStandardMaterial({ color: rock, roughness: 0.9 }),
      tufts: new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }),
      plants: new THREE.MeshStandardMaterial({ color: 0x55703a, alphaMap: frondAlpha(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }),
      leaves: new THREE.MeshStandardMaterial({ map: sessionSurfaces().set('mazeivyleaf').map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 }),
      mist: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    };
    root.add(new NearDetail(layout, materials));
    return root;
  },
};

export default exhibit;
