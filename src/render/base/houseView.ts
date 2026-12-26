import * as THREE from 'three';
import { WALKIN_HOUSES } from '../../core/baseLayout';
import { makeAware } from '../gfx/aware';
import type { SurfaceSet, Surfaces } from '../gfx/surfaces';
import { HouseDoors } from './doors';
import type { HouseGlass } from './glass';
import { HouseLife, type HouseFrame } from './houseLife';
import { interiorMaterial, interiorShared, type InteriorShared } from './interior';
import { SLOT_SETS, type BaseMaterials } from './materials';
import { LIFE, buildLife } from './life';
import { buildSteam } from './steam';
import { SHELL_SLOTS, buildFurniture, buildShells } from './rooms';

/** The cookhouse's place among the walk-in houses: the steam's room. */
const COOKHOUSE = WALKIN_HOUSES.findIndex((p) => p.kind === 'cookhouse');

// The walk-in houses' insides and moving parts (base detail part 6a), as one group under the base's look: the rooms'
// shells (three draws, casting nothing), their furniture once the props file is in (the code-built placeholders and
// the file's models: two geometries, each drawn a house at a time, by its index's run, and only the houses shown, so a
// room out of reach costs nothing; casting nothing), the rooms' life (part 6b, render/base/life: one draw, casting
// nothing), the steam off the cookhouse pot (render/base/steam: one draw, only while that room is drawn), and the doors'
// leaves and the shutters (render/base/doors: one draw and one shadow call each). HouseLife runs them each frame. Built at load.

export class HouseView extends THREE.Group {
  readonly doors: HouseDoors;
  readonly life: HouseLife;
  readonly shells: readonly THREE.Mesh[];
  /** The rooms' life (render/base/life): blankets over sleepers, the cook's work, the hanging bell rope. One draw, built at load. */
  readonly living: THREE.Mesh;
  /** The steam off the cookhouse pot (render/base/steam): drawn only while the cookhouse's room is and its pot is on. One draw. */
  readonly steam: THREE.Mesh;
  /**
   * The furniture: the placeholders' meshes and the models', one a house that has any (its userData.house: its index),
   * all on one geometry each, a house's run its drawRange; each null until the props file is in (furnish).
   */
  placeholders: readonly THREE.Mesh[] | null = null;
  models: readonly THREE.Mesh[] | null = null;
  private readonly shared: InteriorShared = interiorShared();
  private readonly dimU = { value: 1 };
  private readonly wood: SurfaceSet;
  private atlasMat: THREE.MeshStandardMaterial | null = null;

  constructor(s: Surfaces, m: BaseMaterials, glass: HouseGlass) {
    super();
    this.name = 'houses';
    const shells = buildShells();
    this.shells = SHELL_SLOTS.map((slot) => {
      const set = s.set(SLOT_SETS[slot]), mesh = new THREE.Mesh(shells[slot], interiorMaterial(this.shared, set.map, set.metres, this.dimU, set, true));
      mesh.name = `rooms:${slot}`;
      mesh.castShadow = mesh.receiveShadow = false;
      return mesh;
    });
    this.wood = s.set(SLOT_SETS.wood);
    this.doors = new HouseDoors(m.wood);
    this.life = new HouseLife(this.shared, this.dimU, glass, this.doors);
    this.living = new THREE.Mesh(buildLife(), interiorMaterial(this.shared, this.wood.map, this.wood.metres, this.dimU, this.wood));
    this.living.name = 'rooms:life';
    this.living.castShadow = this.living.receiveShadow = false;
    this.steam = buildSteam();
    this.add(...this.shells, this.living, this.steam, this.doors);
    makeAware(this, this.life);
  }

  /** One frame (HouseLife.update). */
  update(f: HouseFrame): void {
    if (this.models && this.atlasMat) (this.models[0].material as THREE.ShaderMaterial).uniforms.uMap.value = this.atlasMat.map;
    this.life.update(f);
    const on = this.life.anyShown, shown = this.life.shown;
    for (const m of this.shells) m.visible = on;
    for (const set of [this.placeholders, this.models]) if (set) for (const m of set) m.visible = shown[m.userData.house as number];
    this.living.visible = on;
    const steaming = shown[COOKHOUSE] && this.shared.uLife.value[LIFE.pot] > 0.5;
    this.steam.visible = steaming;
    (this.steam.material as THREE.ShaderMaterial).uniforms.uOn.value = steaming ? 1 : 0;
  }

  /**
   * The props file is in: the rooms' things are drawn, each as the file's model where it holds the one its kind is drawn
   * as (on the file's atlas), else as its code-built placeholder. A second call rebuilds them. Not per frame.
   */
  furnish(models: ReadonlyMap<string, THREE.BufferGeometry> | null, atlas: THREE.MeshStandardMaterial | null): void {
    for (const old of [this.placeholders, this.models]) {
      if (!old) continue;
      this.remove(...old);
      for (const m of old) m.geometry.dispose(); // the runs share their buffers: freed with the first
      (old[0].material as THREE.Material).dispose();
    }
    this.placeholders = this.models = null;
    const f = buildFurniture(atlas ? models : null);
    if (f.placeholders) {
      this.placeholders = perHouse(f.placeholders, interiorMaterial(this.shared, this.wood.map, this.wood.metres, this.dimU, this.wood), f.spans.placeholders, 'rooms:things');
    }
    if (f.models && atlas) {
      this.atlasMat = atlas;
      this.models = perHouse(f.models, interiorMaterial(this.shared, atlas.map, 1, this.dimU), f.spans.models, 'rooms:models');
    }
    for (const set of [this.placeholders, this.models]) if (set) this.add(...set);
  }

  /** The door of the house `prop` (a BaseProp id) is broken or burnt, or whole again: its leaves hidden or hung. */
  setBroken(prop: string, broken: boolean): void {
    const h = WALKIN_HOUSES.findIndex((p) => p.id === prop);
    if (h >= 0) this.doors.setBroken(h, broken);
  }

  /** Whether the door of the house `prop` stands open (HouseDoors.isOpen). */
  doorOpen(prop: string): boolean {
    const h = WALKIN_HOUSES.findIndex((p) => p.id === prop);
    return h >= 0 && this.doors.isOpen(h);
  }
}

/**
 * A mesh a house with any of `g` (its run in `spans`, ROOM_FORMS order), named `<name>:<house>`, on `material`: each its
 * own geometry over `g`'s attributes and index (the same buffers, uploaded once), drawing its run alone (drawRange), its
 * bounds its run's. Casting nothing, hidden till shown.
 */
function perHouse(g: THREE.BufferGeometry, material: THREE.Material, spans: readonly (readonly [number, number])[], name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [], index = g.getIndex()!, pos = g.getAttribute('position'), p = new THREE.Vector3();
  spans.forEach(([start, count], h) => {
    if (count === 0) return;
    const run = new THREE.BufferGeometry();
    for (const [key, a] of Object.entries(g.attributes)) run.setAttribute(key, a);
    run.setIndex(index);
    run.setDrawRange(start, count);
    const box = new THREE.Box3();
    for (let k = start; k < start + count; k++) box.expandByPoint(p.fromBufferAttribute(pos, index.getX(k)));
    run.boundingBox = box;
    run.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(run, material);
    m.userData.house = h;
    m.name = `${name}:${h}`;
    m.castShadow = m.receiveShadow = false;
    m.visible = false;
    out.push(m);
  });
  return out;
}
