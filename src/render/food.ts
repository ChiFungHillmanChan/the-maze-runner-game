import * as THREE from 'three';
import { BASE_PROPS, toWorld } from '../core/baseLayout';
import type { Stores } from '../people/state';
import { propYaw } from './base';
import { Shape, tube } from './cropPlants';
import type { PropId, Props } from './propsFile';
import { fitModel } from './propsFit';
import type { PropsAtlas } from './propsLoad';

// Food you can see (base detail part 5, §5.2): the harvest standing in baskets at the store, one a crop in the stores
// (stores.crops) up to BASKETS, against the cookhouse's east wall where the store is (people/duties `store`); and the
// meals as bowls on the serving table at its front's west corner (people/duties `serve`), one a meal (stores.meals) up
// to BOWLS. The serving table stands there for them. Each is one instanced draw, its count set only when the stores'
// change; the table casts a shadow, the baskets and bowls (small, at a wall's foot and on a table) only take them.
//
// The basket of vegetables, the bowl and the table are code-built placeholders until their Tripo models are baked:
// useProps swaps each to its model in the props file (`basketVeg`, `bowl`, `tableSmall`) on the atlas's own material.

/** The most baskets the store shows, and bowls the table. */
export const BASKETS = 8;
export const BOWLS = 6;

const COOK = BASE_PROPS.find((p) => p.id === 'cookhouse')!;
const YAW = propYaw(COOK);
/** The serving table: its middle in the cookhouse's frame (along its front, out from its middle), its size and its top's height. */
export const TABLE = { along: COOK.w / 2 - 0.75, out: COOK.d / 2 + 0.5, w: 1.2, d: 0.62, top: 0.78 } as const;

/** Where each basket stands, in the order they fill: against the east wall (along −w/2), from its middle out, half a metre apart. */
export const BASKET_SPOTS: readonly { x: number; z: number }[] = [0.25, -0.25, 0.75, -0.75, 1.25, -1.25, 1.75, -1.75].map((out) =>
  toWorld(COOK, -(COOK.w / 2 + 0.32), out));
/** Where each bowl stands on the table, in the order they fill: two rows of three. */
export const BOWL_SPOTS: readonly { x: number; z: number }[] = [
  [0, 0.12], [-0.36, 0.12], [0.36, 0.12], [0, -0.14], [-0.36, -0.14], [0.36, -0.14],
].map(([a, o]) => toWorld(COOK, TABLE.along + a, TABLE.out + o));

const c = (hex: number): readonly [number, number, number] => {
  const k = new THREE.Color(hex);
  return [k.r, k.g, k.b];
};
const WICKER = c(0x9a7444);
const WICKER_DARK = c(0x6e5030);
const WOOD = c(0x8a6038);
const WOOD_DARK = c(0x5e4026);
const STEW = c(0x9a5a2a);
const CARROT = c(0xd8701e);
const TOPS = c(0x5a8a32);
const ONION = c(0xc89a5a);
const CABBAGE = c(0x8ab070);
const SQUASH = c(0xd8781e);
const TABLE_TOP = c(0x9c7a52);
const TABLE_LEG = c(0x6a4e32);

const M = new THREE.Matrix4();

/**
 * A willow basket about 0.45 m across, heaped with the harvest: carrots with their tops, onions, a cabbage and a small
 * squash. PLACEHOLDER (code-built) until the Tripo model is baked: `basketVeg` in the props file.
 */
export function basketVeg(): THREE.BufferGeometry {
  const sh = new Shape();
  const n = 10, rings = [[0.15, 0], [0.2, 0.12], [0.22, 0.2]] as const, idx: number[][] = [];
  for (const [r, y] of rings) {
    const row: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      row.push(sh.vert(Math.cos(a) * r, y, Math.sin(a) * r, i % 2 ? WICKER : WICKER_DARK));
    }
    idx.push(row);
  }
  for (let k = 0; k + 1 < idx.length; k++) for (let i = 0; i < n; i++) sh.quad(idx[k][i], idx[k][(i + 1) % n], idx[k + 1][(i + 1) % n], idx[k + 1][i]);
  const mid = sh.vert(0, 0, 0, WICKER_DARK);
  for (let i = 0; i < n; i++) sh.tri(mid, idx[0][(i + 1) % n], idx[0][i]);
  // The rim, a little thicker.
  const rim: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) rim.push(new THREE.Vector3(Math.cos((i / n) * Math.PI * 2) * 0.22, 0.2, Math.sin((i / n) * Math.PI * 2) * 0.22));
  tube(sh, rim, 0.012, 0.012, 3, WICKER_DARK, WICKER_DARK);
  // The heap: a cabbage, a squash, onions, carrots lying across with their tops.
  sh.at(M.makeTranslation(-0.05, 0.2, 0.04));
  sh.solid(new THREE.IcosahedronGeometry(0.085, 1), CABBAGE);
  sh.at(M.makeTranslation(0.09, 0.19, -0.05));
  sh.solid(new THREE.IcosahedronGeometry(0.07, 0).scale(1.1, 0.8, 1), SQUASH);
  for (const [x, z] of [[0.1, 0.08], [-0.1, -0.09], [0.02, -0.12]] as const) {
    sh.at(M.makeTranslation(x, 0.2, z));
    sh.solid(new THREE.IcosahedronGeometry(0.04, 0), ONION);
  }
  sh.home();
  for (const [x, z, a] of [[0.0, 0.0, 0.4], [0.03, 0.06, -0.3], [-0.04, -0.03, 1.2]] as const) {
    const d = new THREE.Vector3(Math.cos(a), 0.1, Math.sin(a)), at = new THREE.Vector3(x, 0.27, z);
    tube(sh, [at.clone().addScaledVector(d, -0.09), at.clone().addScaledVector(d, 0.06)], 0.018, 0.004, 4, CARROT, CARROT);
    tube(sh, [at.clone().addScaledVector(d, -0.09), at.clone().addScaledVector(d, -0.16).add(new THREE.Vector3(0, 0.05, 0))], 0.012, 0.002, 3, TOPS, TOPS);
  }
  return sh.geometry(0);
}

/**
 * A carved wooden bowl about 0.16 m across with a stew in it. PLACEHOLDER (code-built) until the Tripo model is baked:
 * `bowl` in the props file (the bowl already baked for the hands).
 */
export function bowl(): THREE.BufferGeometry {
  const sh = new Shape();
  const n = 12, prof = [[0.035, 0], [0.065, 0.025], [0.08, 0.055], [0.072, 0.058]] as const, rows: number[][] = [];
  for (const [r, y] of prof) {
    const row: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      row.push(sh.vert(Math.cos(a) * r, y, Math.sin(a) * r, y > 0.05 ? WOOD : WOOD_DARK));
    }
    rows.push(row);
  }
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < n; i++) sh.quad(rows[k][i], rows[k][(i + 1) % n], rows[k + 1][(i + 1) % n], rows[k + 1][i]);
  const foot = sh.vert(0, 0, 0, WOOD_DARK), stew = sh.vert(0, 0.05, 0, STEW);
  const top: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    top.push(sh.vert(Math.cos(a) * 0.071, 0.05, Math.sin(a) * 0.071, STEW));
  }
  for (let i = 0; i < n; i++) {
    sh.tri(foot, rows[0][(i + 1) % n], rows[0][i]);
    sh.tri(stew, top[i], top[(i + 1) % n]);
  }
  return sh.geometry(0);
}

/** The serving table: a plank top on four legs. PLACEHOLDER (code-built) until the Tripo model is baked: `tableSmall` in the props file. */
export function servingTable(): THREE.BufferGeometry {
  const sh = new Shape();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: readonly [number, number, number]): void => {
    sh.at(M.makeTranslation(x, y, z));
    sh.solid(new THREE.BoxGeometry(w, h, d), col);
  };
  box(TABLE.w, 0.05, TABLE.d, 0, TABLE.top - 0.025, 0, TABLE_TOP);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.06, TABLE.top - 0.05, 0.06, sx * (TABLE.w / 2 - 0.08), (TABLE.top - 0.05) / 2, sz * (TABLE.d / 2 - 0.08), TABLE_LEG);
  box(TABLE.w - 0.2, 0.04, 0.03, 0, 0.18, 0, TABLE_LEG);
  return sh.geometry(0);
}

/** A props model as it stands: its foot (its bounds' bottom, middle) at the origin. Copied. */
function standing(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  out.computeBoundingBox();
  const b = out.boundingBox!;
  out.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

const PLACE = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const AT = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

/** The parts of the food view, by name: what each draws, its placeholder, and the props model it swaps to. */
const ITEMS = [
  { name: 'storeBaskets', prop: 'basketVeg', shape: basketVeg, cap: BASKETS },
  { name: 'serveBowls', prop: 'bowl', shape: bowl, cap: BOWLS },
  { name: 'serveTable', prop: 'tableSmall', shape: servingTable, cap: 1 },
] as const satisfies readonly { name: string; prop: PropId; shape: () => THREE.BufferGeometry; cap: number }[];

/**
 * The food at the store and on the serving table, and the table: three instanced meshes (`storeBaskets`, `serveBowls`,
 * `serveTable`). update(stores) shows a basket a crop and a bowl a meal, up to the caps, changing a count only when it
 * changes.
 */
export class FoodView extends THREE.Group {
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  readonly baskets: THREE.InstancedMesh;
  readonly bowls: THREE.InstancedMesh;
  readonly table: THREE.InstancedMesh;
  private readonly modelled = new Set<PropId>();

  constructor() {
    super();
    this.name = 'food';
    const [baskets, bowls, table] = ITEMS.map((it) => {
      const m = new THREE.InstancedMesh(it.shape(), this.material, it.cap);
      m.name = it.name;
      m.receiveShadow = true;
      this.add(m);
      return m;
    });
    this.baskets = baskets;
    this.bowls = bowls;
    this.table = table;
    BASKET_SPOTS.forEach((s, i) => baskets.setMatrixAt(i, PLACE.compose(AT.set(s.x, 0, s.z), Q.setFromAxisAngle(UP, YAW + i * 1.7), ONE)));
    BOWL_SPOTS.forEach((s, i) => bowls.setMatrixAt(i, PLACE.compose(AT.set(s.x, TABLE.top, s.z), Q.setFromAxisAngle(UP, i * 2.3), ONE)));
    const t = toWorld(COOK, TABLE.along, TABLE.out);
    table.setMatrixAt(0, PLACE.compose(AT.set(t.x, 0, t.z), Q.setFromAxisAngle(UP, YAW), ONE));
    table.castShadow = true;
    for (const m of [baskets, bowls, table]) m.computeBoundingSphere();
    baskets.count = bowls.count = 0;
    baskets.visible = bowls.visible = false;
  }

  /** A basket a crop in the stores (up to BASKETS), a bowl a meal (up to BOWLS); only a change touches a count. */
  update(stores: Readonly<Pick<Stores, 'crops' | 'meals'>>): void {
    const b = Math.min(BASKETS, Math.max(0, stores.crops)), m = Math.min(BOWLS, Math.max(0, stores.meals));
    if (this.baskets.count !== b) {
      this.baskets.count = b;
      this.baskets.visible = b > 0; // none: no draw at all
    }
    if (this.bowls.count !== m) {
      this.bowls.count = m;
      this.bowls.visible = m > 0;
    }
  }

  /** Whether `id` is drawn from the props file. */
  modelledAs(id: PropId): boolean {
    return this.modelled.has(id);
  }

  /**
   * The props file is in: each of the basket, the bowl and the table it holds a model of is drawn with it from now on,
   * on the atlas's material, stood on its foot (the table fitted to the serving table's box; its placeholder's geometry
   * freed). What it lacks stays a placeholder.
   */
  useProps(props: Props, atlas: PropsAtlas): void {
    ITEMS.forEach((it, k) => {
      const g = props.geometry.get(it.prop);
      if (!g || this.modelled.has(it.prop)) return;
      const mesh = [this.baskets, this.bowls, this.table][k];
      mesh.geometry.dispose();
      // The table is fitted to the serving table's box, its top at TABLE.top where the bowls stand; the basket and the
      // bowl stand at their own size.
      mesh.geometry = it.prop === 'tableSmall' ? fitModel(g, [TABLE.w, TABLE.d, TABLE.top], 'surface') : standing(g);
      mesh.material = atlas.material;
      mesh.boundingSphere = null;
      const n = mesh.count;
      mesh.count = it.cap;
      mesh.computeBoundingSphere();
      mesh.count = n;
      this.modelled.add(it.prop);
    });
  }

  /** Frees the three geometries (the models' are copies) and its own material (the atlas's is the session's). */
  dispose(): void {
    for (const m of [this.baskets, this.bowls, this.table]) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
  }
}
