import * as THREE from 'three';
import { BASE_PROPS, toWorld, type BaseKind, type BaseProp } from '../../core/baseLayout';
import { HOUSE_KINDS, addHouse, glassAware } from '../../render/base/houses';
import { baseMaterials } from '../../render/base/materials';
import { Solid } from '../../render/base/solid';
import { makeAware } from '../../render/gfx/aware';
import type { Exhibit } from '../exhibit';

// The base's houses (Task 6), every one at its own place on the page's ground: one Solid, its meshes on the session's
// texture sets (baseMaterials, asked for as the exhibit is built, never at import), the windows and lamps lit from the
// sky by glassAware. This view stands on the campfire side looking at the cookhouse; houses-<view> are the same houses
// from elsewhere (housesFrom).

/** The first prop of a kind. */
export const propOf = (kind: BaseKind): BaseProp => BASE_PROPS.find((p) => p.kind === kind)!;

/** Every house on one Solid, one mesh a slot, made aware of the sky through its glass. */
export function buildHouses(): THREE.Group {
  const m = baseMaterials(), s = new Solid();
  for (const p of BASE_PROPS) if ((HOUSE_KINDS as readonly string[]).includes(p.kind)) addHouse(s, p);
  const root = makeAware(new THREE.Group(), glassAware(m));
  root.name = 'houses';
  root.add(...s.meshes(m));
  return root;
}

/** The houses seen from `eye`, looking at `target`. */
export const housesFrom = (name: string, eye: readonly [number, number, number], target: readonly [number, number, number]): Exhibit =>
  ({ name, eye, target, build: buildHouses });

/** A point `along` a prop's front and `out` of it (0 at its middle, d / 2 at its front face), `y` up, as [x, y, z]. */
export function inFrontOf(p: BaseProp, along: number, out: number, y: number): [number, number, number] {
  const w = toWorld(p, along, out);
  return [w.x, y, w.z];
}

const cook = propOf('cookhouse');
export default housesFrom('houses', [8, 1.7, 8], [cook.x, 2.5, cook.z]);
