import { HOUSE_FORMS, roomBox, type LocalBox, type WalkInKind } from './houseForm';

// The walk-in houses' rooms (base detail part 6.5, as the beta peoples them): what stands in each and where, in the
// house's own frame (x along its front, to the right seen from outside; z out of it; y up), and the named spots part 6b
// puts people at (each hut's beds by hut slot, the cookhouse's hearth, the healer's worktable and cots, the workshop's
// bench and Hollis's cot, the bell rope). Pure numbers: render/base/rooms draws them (code-built placeholders until a
// Tripo model is baked), core/baseLayout makes the big ones solid. Lived in rather than staged: a mug left out, a blanket
// half off.

/**
 * What can stand in a room. Most are a props-file object (render/propsFile PROP_IDS) that replaces its placeholder once
 * baked; the rest are code-built only (FURNITURE_MODEL has no entry for them).
 */
export type FurnitureKind =
  | 'bed' | 'bedBare' | 'tableLong' | 'tableSmall' | 'bench' | 'stool' | 'chair' | 'chest' | 'shelfJars' | 'barrel'
  | 'hangingHerbs' | 'herbRack' | 'basinStand' | 'lantern' | 'workbench' | 'toolWall' | 'sawhorse' | 'grindstone'
  | 'ropeCoil' | 'scrollRack' | 'writingDesk' | 'pegsClothes' | 'waterJug' | 'mug' | 'book' | 'cookPot' | 'bread'
  | 'vegPile' | 'choppingBoard' | 'pan' | 'grainSack' | 'basketVeg' | 'mortar' | 'knife' | 'ladle' | 'hammer'
  | 'seedBag' | 'bowl' | 'rug' | 'candle' | 'chart' | 'ladder' | 'bellRope' | 'potChain' | 'unfinishedChair'
  | 'shavings' | 'towels' | 'curtain' | 'onions' | 'plank';

/** The props-file object a kind is drawn as once baked (render/propsFile PROP_IDS); the rest stay code-built. */
export const FURNITURE_MODEL: Partial<Readonly<Record<FurnitureKind, string>>> = {
  bed: 'cot', tableLong: 'tableLong', tableSmall: 'tableSmall', bench: 'bench', stool: 'stool', chair: 'chair', chest: 'chest',
  shelfJars: 'shelfJars', barrel: 'barrel', hangingHerbs: 'hangingHerbs', herbRack: 'herbRack', basinStand: 'basinStand',
  lantern: 'lantern', workbench: 'workbench', toolWall: 'toolWall', sawhorse: 'sawhorse', grindstone: 'grindstone',
  ropeCoil: 'ropeCoil', scrollRack: 'scrollRack', writingDesk: 'writingDesk', pegsClothes: 'pegsClothes', waterJug: 'waterJug',
  mug: 'mug', book: 'book', cookPot: 'cookPot', bread: 'bread', vegPile: 'vegPile', choppingBoard: 'choppingBoard', pan: 'pan',
  grainSack: 'grainSack', basketVeg: 'basketVeg', mortar: 'mortar', knife: 'knife', ladle: 'ladle', hammer: 'hammer',
  seedBag: 'seedBag', bowl: 'bowl',
};

/** Each kind's size, w along its own x, d along its own z, h up (metres). */
export const FURNITURE_SIZE: Readonly<Record<FurnitureKind, readonly [number, number, number]>> = {
  bed: [1.95, 0.9, 0.55], bedBare: [1.95, 0.9, 0.5], tableLong: [3.0, 0.9, 0.76], tableSmall: [0.9, 0.6, 0.74], bench: [2.6, 0.32, 0.45],
  stool: [0.34, 0.34, 0.46], chair: [0.46, 0.46, 0.95], chest: [0.8, 0.45, 0.5], shelfJars: [1.6, 0.4, 1.8], barrel: [0.6, 0.6, 0.9],
  hangingHerbs: [0.9, 0.2, 0.5], herbRack: [1.2, 0.5, 1.6], basinStand: [0.6, 0.45, 0.9], lantern: [0.2, 0.2, 0.34],
  workbench: [2.4, 0.8, 0.9], toolWall: [2.0, 0.1, 1.0], sawhorse: [1.0, 0.5, 0.62], grindstone: [0.9, 0.6, 1.0], ropeCoil: [0.5, 0.5, 0.14],
  scrollRack: [1.2, 0.4, 1.4], writingDesk: [1.2, 0.6, 0.76], pegsClothes: [1.0, 0.25, 0.8], waterJug: [0.18, 0.18, 0.3], mug: [0.09, 0.09, 0.1],
  book: [0.22, 0.16, 0.05], cookPot: [0.45, 0.45, 0.38], bread: [0.3, 0.16, 0.1], vegPile: [0.5, 0.4, 0.2], choppingBoard: [0.5, 0.3, 0.04],
  pan: [0.5, 0.28, 0.06], grainSack: [0.5, 0.4, 0.7], basketVeg: [0.5, 0.4, 0.35], mortar: [0.16, 0.16, 0.14], knife: [0.3, 0.05, 0.03],
  ladle: [0.35, 0.1, 0.06], hammer: [0.32, 0.12, 0.04], seedBag: [0.3, 0.25, 0.3], bowl: [0.18, 0.18, 0.08], rug: [1.6, 1.0, 0.012],
  candle: [0.07, 0.07, 0.16], chart: [1.9, 1.1, 0.006], ladder: [0.5, 0.12, 3.1], bellRope: [0.04, 0.04, 2.3], potChain: [0.05, 0.05, 1.1],
  unfinishedChair: [0.46, 0.46, 0.6], shavings: [0.9, 0.7, 0.02], towels: [0.5, 0.1, 0.4], curtain: [0.5, 0.06, 1.0], onions: [0.4, 0.15, 0.6],
  plank: [2.2, 0.22, 0.04],
};

/** Whether a kind stops a body: the big furniture (beds, tables, benches, shelves, barrels and the like). Its box is the layout's. */
const SOLID: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'bed', 'bedBare', 'tableLong', 'tableSmall', 'bench', 'shelfJars', 'barrel', 'herbRack', 'workbench', 'scrollRack', 'writingDesk', 'chest', 'grindstone',
]);
export const isSolidFurniture = (k: FurnitureKind): boolean => SOLID.has(k);

/** One thing in a room: its kind, its middle (x, z) on the floor (or `y` up), turned `rot` about the vertical, its size. */
export interface RoomItem {
  readonly kind: FurnitureKind;
  readonly x: number;
  readonly z: number;
  /** Radians about y, counter-clockwise seen from above (three's), its own +x turned toward −z for a quarter turn. */
  readonly rot: number;
  /** The height its foot stands at: the floor's for most, a table's top for what stands on it, a wall's for what hangs. */
  readonly y: number;
  readonly size: readonly [number, number, number];
  /** A spot people are put at (part 6b), named for what it is: `bed.0`, `hearth`, `worktable`, `cot.hollis`. */
  readonly spot?: string;
  /** For a bed: its blanket thrown back, or tucked (`made`). For a curtain: which side it gathers to. */
  readonly variant?: number;
  /** A colour for the cloth (a blanket, a rug, a curtain), 0xRRGGBB. */
  readonly tint?: number;
}

const Q = Math.PI / 2;
const it = (kind: FurnitureKind, x: number, z: number, rot = 0, o: Partial<Pick<RoomItem, 'y' | 'size' | 'spot' | 'variant' | 'tint'>> = {}): RoomItem =>
  ({ kind, x, z, rot, y: o.y ?? 0, size: o.size ?? FURNITURE_SIZE[kind], ...(o.spot ? { spot: o.spot } : {}), ...(o.variant !== undefined ? { variant: o.variant } : {}), ...(o.tint !== undefined ? { tint: o.tint } : {}) });

/** A table's top, for what is set on it. */
const ON_SMALL = FURNITURE_SIZE.tableSmall[2];
const ON_LONG = FURNITURE_SIZE.tableLong[2];

/**
 * The hearths, in the house's frame: the cookhouse's big one against its right end under the chimney (its raised slab
 * reaching `slab` m into the room, its firebox open toward −x), and the Chart House's small fireplace standing under its
 * chimney at the left end, open toward +x. render/base/rooms builds them; their boxes are solid.
 */
export const HEARTHS = {
  cookhouse: { x0: 4.15, x1: 5.7, z0: -1.05, z1: 1.05, slab: 3.7, h: 1.55, open: -1 },
  chartHouse: { x0: -4.7, x1: -3.15, z0: -0.55, z1: 0.55, slab: -2.8, h: 1.1, open: 1 },
} as const;
/** The raised hearth slab's top, which the pot and the pan stand on. */
export const HEARTH_TOP = 0.3;

/** The blankets' colours: wool in madder, woad, undyed and moss. */
export const BLANKETS: readonly number[] = [0x9a4a3a, 0x4a5a7a, 0xc8b898, 0x6a7a4a, 0x7a5a6a, 0xa88a4a];
/** The huts' curtains: undyed linen, a little warm. */
const LINEN = 0xd8ccb0;

/**
 * Each hut's beds: whose slot each is (people/cast hutSlot, of the beta's ten: people/roster ROSTER_START) and how it
 * lies. A bed nobody of the ten sleeps in is stripped to its straw and a folded blanket; hut3 was the gone's (Ivo's,
 * Oren's and Ewan's) and is left as they left it: beds made, no candle lit.
 */
export const HUT_SLEEPERS: Readonly<Record<string, readonly (string | null)[]>> = {
  hut1: ['rook', 'pell', 'kit'],
  hut2: ['mara', null, null],
  hut3: ['ivo', 'oren', 'ewan'],
  hut4: [null, 'tamsin', null],
  hut5: ['sol', 'tove', null],
  hut6: ['dace', 'lio', null],
};
/** The hut left as its people left it: nobody lights its candle. */
export const GONE_HUT = 'hut3';

/** Each sleeper's one or two things (my call, no new lore: the tools of their own work, which their lines speak of). */
const BELONGINGS: Readonly<Record<string, readonly FurnitureKind[]>> = {
  rook: ['book'], pell: ['book', 'book'], kit: ['book'], mara: ['mortar', 'towels'], tamsin: ['ladle', 'bowl'],
  sol: ['seedBag'], tove: ['mug'], lio: ['hammer'], dace: ['book'], ivo: ['mug'], oren: ['book'], ewan: ['hammer'],
};

/**
 * A hut, 5 × 4.5 m (inside 4.4 × 3.9): two beds along the back wall, head to the corners, a chest in the gap between
 * their feet; the third along the left wall with its chest at its foot; the small table under the front window with a
 * candle, a jug and stools; pegs with clothes and a chest on the right wall; a rug; the lamp hung from the middle; the
 * curtains inside the window. The door's leaf swings in on its left (hinge at x −0.55), so the front-left is kept clear.
 */
function hut(id: string): RoomItem[] {
  const sleepers = HUT_SLEEPERS[id] ?? [null, null, null], gone = id === GONE_HUT;
  const beds: readonly (readonly [number, number, number])[] = [[-1.22, -1.5, 0], [-1.75, 0.08, -Q], [1.22, -1.5, Math.PI]];
  const chests: readonly (readonly [number, number, number])[] = [[0, -1.53, Q], [-1.75, 1.32, 0], [1.97, -0.6, Q]];
  const out: RoomItem[] = [];
  beds.forEach(([x, z, rot], slot) => {
    const who = sleepers[slot];
    const tint = BLANKETS[(id.charCodeAt(3) + slot * 2) % BLANKETS.length];
    // A bed slept in: the blanket thrown back on one, tucked on another; in the gone's hut every one is made.
    out.push(it(who ? 'bed' : 'bedBare', x, z, rot, { spot: `bed.${slot}`, variant: gone || (slot + id.length) % 2 === 0 ? 0 : 1, tint }));
    const [cx, cz, cr] = chests[slot];
    out.push(it('chest', cx, cz, cr));
    for (const [k, kind] of (who ? BELONGINGS[who] ?? [] : []).entries()) {
      // Set on the chest's lid, side by side.
      const off = (k - 0.5) * 0.24, along = Math.abs(Math.sin(cr)) > 0.5;
      out.push(it(kind, cx + (along ? 0 : off), cz + (along ? off : 0), cr + 0.3 * k, { y: FURNITURE_SIZE.chest[2] }));
    }
  });
  out.push(
    it('tableSmall', 1.5, 1.42, 0, { spot: 'table' }),
    it('stool', 1.28, 0.86, 0.3), it('stool', 1.98, 0.9, -0.2), it('stool', 0.72, 1.5, 0.6),
    it('candle', 1.72, 1.5, 0, { y: ON_SMALL, variant: gone ? 0 : 1 }),
    it('waterJug', 1.25, 1.55, 0, { y: ON_SMALL }),
    it('mug', 1.5, 1.28, 0.4, { y: ON_SMALL }),
    it('pegsClothes', 2.07, 0.55, -Q, { y: 1.05 }),
    it('rug', 0.05, 0.05, 0.08, { tint: 0x8a5a40 }),
    it('lantern', 0, -0.2, 0, { y: 1.95, spot: 'lamp' }),
    it('curtain', 1.27, 1.88, 0, { y: 1.33, variant: -1, tint: LINEN, size: [0.4, 0.05, 0.9] }),
    it('curtain', 1.63, 1.88, 0, { y: 1.33, variant: 1, tint: LINEN, size: [0.4, 0.05, 0.9] }),
  );
  return out;
}

/** The pot on the hearth slab, in the cookhouse's frame: near its front edge, where whoever stirs it can reach (part 6b). */
export const POT = { x: 4.3, z: 0 } as const;
/** The chopping boards on the chopping table, in the cookhouse's frame: yours, then the cook's. */
export const BOARDS: readonly { readonly x: number; readonly z: number }[] = [{ x: 1.5, z: -2.35 }, { x: 2.65, z: -2.35 }];

/**
 * The cookhouse, 12 × 8 m (inside 11.4 × 7.4): the big hearth on the right end under the chimney, its pot on a chain and
 * a pan by it; the chopping table between it and the front-right window with board, knife, vegetables and bread; shelves
 * of jars and sacks of grain on the back wall; the long table with its benches and bowls in the middle; the pantry corner
 * (back left) with barrels, sacks and baskets, where the store moves inside; herbs and onions hung from the beams.
 */
function cookhouse(): RoomItem[] {
  return [
    it('cookPot', POT.x, POT.z, 0, { y: HEARTH_TOP, spot: 'hearth' }),
    it('potChain', POT.x, POT.z, 0, { y: 0.7 }),
    it('pan', 3.98, 0.82, 0.5, { y: HEARTH_TOP }),
    it('tableLong', 2.4, -2.4, 0, { size: [2.0, 0.8, 0.86], spot: 'choppingTable' }),
    // Two boards: the near one is yours (people/duties chopTable), the far one the cook's (people/work).
    it('choppingBoard', BOARDS[0].x, BOARDS[0].z, 0.1, { y: 0.86 }),
    it('choppingBoard', BOARDS[1].x, BOARDS[1].z, -0.08, { y: 0.86 }),
    it('knife', 1.9, -2.25, 0.6, { y: 0.9 }),
    it('vegPile', 3.15, -2.55, 0, { y: 0.86 }),
    it('bread', 1.95, -2.62, 0.2, { y: 0.86 }),
    it('shelfJars', -1.6, -3.48, 0), it('shelfJars', 0.4, -3.48, 0),
    it('tableLong', -1.6, 0.35, 0, { spot: 'diningTable' }),
    it('bench', -1.6, -0.45, 0), it('bench', -1.6, 1.15, 0),
    it('bowl', -2.6, 0.3, 0, { y: ON_LONG }), it('bowl', -1.5, 0.15, 0, { y: ON_LONG }), it('bowl', -0.5, 0.5, 0, { y: ON_LONG }), it('mug', -1.0, 0.55, 0, { y: ON_LONG }),
    it('barrel', -5.25, -3.25, 0, { spot: 'pantry' }), it('barrel', -4.6, -3.25, 0), it('barrel', 5.2, 3.2, 0),
    it('grainSack', -5.3, -2.45, 0.3), it('grainSack', -5.3, -1.9, -0.2), it('grainSack', -3.7, -3.35, 0.1),
    it('basketVeg', -4.4, -2.55, 0.4), it('basketVeg', -3.9, -2.85, -0.3),
    it('hangingHerbs', 3.2, -1.0, 0, { y: 2.25 }), it('onions', 2.2, -1.0, 0, { y: 2.2 }), it('hangingHerbs', -1.6, -1.0, 0, { y: 2.3 }),
    it('ladle', 3.95, -0.95, 0, { y: 0.9 }),
    it('lantern', -1.6, 0.35, 0, { y: 2.3, spot: 'lamp' }),
    it('waterJug', -2.2, 0.55, 0, { y: ON_LONG }),
  ];
}

/**
 * The healer's house, 10 × 7 m (inside 9.4 × 6.4): two cots on the back wall's right with blankets (the hurt person's
 * at the right end); the herb drying rack on the right end; shelves of jars and bottles on the back wall's left; the
 * worktable with mortar and pestle, a chair and the lamp; a basin stand with towels by the left end.
 */
function healer(): RoomItem[] {
  return [
    it('bed', 1.6, -2.15, -Q, { spot: 'cot.0', variant: 1, tint: 0xd8d0c0 }),
    it('bed', 3.4, -2.15, -Q, { spot: 'cot.1', variant: 0, tint: 0xd8d0c0 }),
    it('chest', 2.5, -2.95, 0, { size: [0.55, 0.4, 0.55] }),
    it('herbRack', 4.4, 0.6, Q),
    it('hangingHerbs', 2.5, 0.2, 0, { y: 2.0 }), it('hangingHerbs', 3.6, 0.2, 0, { y: 2.0 }),
    it('shelfJars', -3.0, -2.98, 0), it('shelfJars', -1.2, -2.98, 0),
    it('tableLong', -2.4, -0.6, 0, { size: [1.8, 0.8, 0.8], spot: 'worktable' }),
    it('mortar', -2.1, -0.55, 0, { y: 0.8 }), it('book', -2.9, -0.4, 0.2, { y: 0.8 }), it('bowl', -1.7, -0.75, 0, { y: 0.8 }),
    it('lantern', -2.6, -0.75, 0, { y: 0.8, spot: 'lamp' }),
    it('chair', -3.0, 0.2, Math.PI - 0.3),
    it('basinStand', -4.35, 1.2, -Q), it('towels', -4.62, 1.9, -Q, { y: 1.15 }),
    it('waterJug', -4.35, 0.55, 0),
  ];
}

/**
 * The workshop, 12 × 9 m (inside 11.4 × 8.2): the workbench with its vice on the back wall under the peg wall of tools;
 * a sawhorse with a plank, offcuts and shavings; barrels of nails and a coil of rope at the back right; the grindstone;
 * an unfinished chair; and Hollis's cot in the back-left corner, where he sleeps (the six huts are full of beds). The
 * double door's leaves swing in either side, so the front's middle is kept clear.
 */
function workshop(): RoomItem[] {
  return [
    it('workbench', 0.2, -3.62, 0, { spot: 'workbench' }),
    it('toolWall', 0.2, -4.05, 0, { y: 1.15 }),
    it('hammer', 0.6, -3.55, 0.3, { y: 0.9 }),
    it('sawhorse', -2.6, 0.2, 0.25), it('plank', -2.6, 0.2, 0.25, { y: 0.62 }),
    it('shavings', -2.2, 0.9, 0.4), it('shavings', 0.9, -2.7, 0),
    it('barrel', 5.1, -3.5, 0), it('barrel', 4.4, -3.55, 0), it('barrel', 5.15, -2.8, 0),
    it('ropeCoil', 4.1, -2.75, 0),
    it('grindstone', 3.6, 1.4, Q),
    it('unfinishedChair', 1.6, -1.6, 0.6),
    it('bed', -4.6, -3.55, 0, { spot: 'cot.hollis', variant: 1, tint: BLANKETS[3] }),
    it('chest', -5.4, -2.6, Q),
    it('lantern', 0.2, -1.4, 0, { y: 2.6, spot: 'lamp' }),
  ];
}

/**
 * The Chart House, 10 × 7 m (inside 9.4 × 6.4): the big map table with the chart and stools round it; map scrolls in
 * racks on the back wall; the desk with ink and quill (a book) and its chair at the right end; the lamp over the map; the
 * small fireplace under the chimney at the left end; the runners' gear on pegs.
 */
function chartHouse(): RoomItem[] {
  return [
    it('tableLong', 0.8, -0.3, 0, { size: [2.4, 1.4, 0.86], spot: 'mapTable' }),
    it('chart', 0.8, -0.3, 0.04, { y: 0.86 }),
    it('stool', -0.7, -0.4, 0.2), it('stool', 2.3, -0.1, -0.3), it('stool', 0.4, 0.75, 0.1), it('stool', 1.4, -1.3, 0.5),
    it('scrollRack', -1.2, -3.0, 0), it('scrollRack', 0.4, -3.0, 0), it('scrollRack', 2.0, -3.0, 0),
    it('writingDesk', 4.1, -1.6, -Q, { spot: 'desk' }),
    it('book', 4.15, -1.4, 0.3, { y: 0.76 }), it('candle', 4.2, -2.0, 0, { y: 0.76, variant: 1 }),
    it('chair', 3.45, -1.6, -Q),
    it('lantern', 0.8, -0.3, 0, { y: 2.45, spot: 'lamp' }),
    it('pegsClothes', 4.55, 1.4, -Q, { y: 1.1 }), it('ropeCoil', 4.25, 2.3, 0.2),
    it('rug', 0.8, -0.3, 0, { size: [3.2, 2.2, 0.012], tint: 0x6a4a3a }),
  ];
}

/** The bell tower's ground room (inside 3.6 m square): the ladder to the shut hatch, the bell rope down through its hole, a bench, a lantern, a coil of rope. */
function bellTower(): RoomItem[] {
  return [
    it('ladder', 0.85, -1.55, 0),
    it('bellRope', -0.2, -0.35, 0, { y: 0.8, spot: 'rope' }),
    it('bench', 1.55, 0.35, Q, { size: [1.6, 0.32, 0.45] }),
    it('lantern', 1.55, 0.7, 0, { y: 0.45, spot: 'lamp' }),
    it('ropeCoil', -1.3, -1.3, 0.3),
  ];
}

/** Every walk-in house's room, by prop id. */
export function roomItems(id: string, kind: WalkInKind): readonly RoomItem[] {
  switch (kind) {
    case 'hut': return hut(id);
    case 'cookhouse': return cookhouse();
    case 'healer': return healer();
    case 'workshop': return workshop();
    case 'chartHouse': return chartHouse();
    case 'bellTower': return bellTower();
  }
}

/** The box an item covers on the floor, in the house's frame: its w × d turned by its rot. */
export function itemBox(i: RoomItem): LocalBox {
  const [w, d] = i.size, c = Math.abs(Math.cos(i.rot)), s = Math.abs(Math.sin(i.rot)), hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2;
  return { x0: i.x - hx, x1: i.x + hx, z0: i.z - hz, z1: i.z + hz };
}

/** This high (m) or more, a piece of furniture stands between a talk's camera, at the eye, and a face. */
export const TALL = 1.1;

/** The solid furniture's boxes in a house's frame, `h` high (the floor's things only: what hangs or stands on a table is not). */
export function furnitureBoxes(id: string, kind: WalkInKind): (LocalBox & { h: number })[] {
  const out = roomItems(id, kind).filter((i) => isSolidFurniture(i.kind) && i.y < 0.05).map((i) => ({ ...itemBox(i), h: i.size[2] }));
  if (kind === 'cookhouse' || kind === 'chartHouse') {
    const h = HEARTHS[kind];
    out.push({ x0: Math.min(h.x0, h.slab), x1: Math.max(h.x1, h.slab), z0: h.z0, z1: h.z1, h: h.h });
  }
  return out;
}

/**
 * Where a house's warm light comes from (its fire or lamp), in its frame: one or two positions, each with its kind. The
 * hearth flickers; a lamp is steady. render/base/rooms passes them to the interior's shader as uniforms.
 */
export interface RoomLight { readonly x: number; readonly y: number; readonly z: number; readonly fire: boolean }
export function roomLights(id: string, kind: WalkInKind): readonly RoomLight[] {
  const lamp = roomItems(id, kind).find((i) => i.spot === 'lamp');
  const out: RoomLight[] = [];
  const f = HOUSE_FORMS[kind];
  if (kind === 'cookhouse') out.push({ x: HEARTHS.cookhouse.x0 + 0.45, y: 0.6, z: 0, fire: true });
  else if (kind === 'chartHouse') out.push({ x: HEARTHS.chartHouse.x1 - 0.3, y: 0.45, z: 0, fire: true });
  if (lamp) out.push({ x: lamp.x, y: lamp.y + (lamp.y > 1.5 ? -0.1 : 0.25), z: lamp.z, fire: false });
  if (out.length === 0) out.push({ x: 0, y: f.ceiling - 0.5, z: 0, fire: false });
  return out;
}

/** The room's inside, from inner face to inner face (core/houseForm roomBox). */
export { roomBox };

/**
 * The walk graph's nodes inside each kind of house (part 6b; people/walkGraph), in its frame: the first just inside the
 * door (its pair outside is the door step, a way node already), the rest on the room's open floor. Each stands a
 * person's radius and more clear of the walls and the solid furniture, so people walk in at the door and round the
 * tables, never through them.
 */
export const ROOM_WAYS: Readonly<Record<WalkInKind, readonly (readonly [number, number])[]>> = {
  hut: [[0, 1.3], [0, 0]],
  cookhouse: [[0, 3.0], [2.6, -0.5], [-3.6, 2.3], [-4.5, 0], [-4.0, -1.9]],
  healer: [[0, 2.5], [0.3, -0.4], [-1.0, -1.75], [2.5, -0.6]],
  workshop: [[0, 3.4], [0.2, -1.2], [-3.4, -1.8]],
  chartHouse: [[0, 2.5], [-1.8, 1.6]],
  bellTower: [[0, 1.15]],
};

/** A bed's mattress top over the floor, where a sleeper lies (render/base/furniture bed: the straw's top). */
export const MATTRESS_TOP = 0.44;
/** How far from the bed's side its sleeper stands before lying down, and how far from its foot. */
const BESIDE_BED = 0.45;
const FOOT_IN = 0.3;
/** How far in from its foot a sleeper's feet lie (the figure's root: render/characters' lie ends a body's length forward). */
const FEET_IN = 0.18;

/** A bed's two places, in its house's frame: beside it (`stand`, facing it) and on it (`lie`, the feet, facing the pillow). */
export interface BedPlaces {
  readonly stand: { readonly x: number; readonly z: number; readonly toward: { readonly x: number; readonly z: number } };
  readonly lie: { readonly x: number; readonly z: number; readonly toward: { readonly x: number; readonly z: number } };
}

/**
 * Where the sleeper of the bed (or cot) named `spot` in house `id` stands and lies (part 6b): beside it on the side
 * toward the room's middle, a little toward its foot, facing it; and lying on it, feet at its foot, head on the pillow
 * (a bed's head is its own −x: render/base/furniture). Throws for a spot the room has not.
 */
export function bedPlaces(id: string, kind: WalkInKind, spot: string): BedPlaces {
  const b = roomItems(id, kind).find((i) => i.spot === spot && (i.kind === 'bed' || i.kind === 'bedBare'));
  if (!b) throw new Error(`${id} has no bed ${spot}`);
  // Its own axes in the house's frame (three's turn about y: own +x goes to (cos, −sin), own +z to (sin, cos)).
  const c = Math.cos(b.rot), s = Math.sin(b.rot), foot = { x: c, z: -s }, side = { x: s, z: c };
  const [w, d] = b.size;
  // The side toward the room's middle.
  const k = side.x * -b.x + side.z * -b.z >= 0 ? 1 : -1;
  const sx = b.x + side.x * k * (d / 2 + BESIDE_BED) + foot.x * FOOT_IN, sz = b.z + side.z * k * (d / 2 + BESIDE_BED) + foot.z * FOOT_IN;
  const fx = b.x + foot.x * (w / 2 - FEET_IN), fz = b.z + foot.z * (w / 2 - FEET_IN);
  return {
    stand: { x: sx, z: sz, toward: { x: b.x + foot.x * FOOT_IN, z: b.z + foot.z * FOOT_IN } },
    lie: { x: fx, z: fz, toward: { x: b.x - foot.x * w, z: b.z - foot.z * w } },
  };
}
