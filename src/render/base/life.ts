import * as THREE from 'three';
import { BOARDS, MATTRESS_TOP, POT, roomItems, type RoomItem } from '../../core/houseRooms';
import { CAST, type NpcId } from '../../people/cast';
import { bedOf, type PlaceId } from '../../people/places';
import { buildItem } from './furniture';
import { MEAL_TIMES } from '../../people/mealTimes';
import { LIFE_SLOTS } from './interior';
import { fireLevel } from './pure/roomLight';
import { Build, ROOM_FORMS, bake, itemFrame, type RoomForm } from './rooms';
import { Solid } from './solid';

// The rooms' things that come and go with the people's life (base detail part 6b), code-built, in one geometry drawn
// with the interior material (one draw, casting nothing): a blanket over each bed someone lies in, the chopped
// vegetables on each chopping board while they are being cut, the stew in the pot and in the dining table's bowls, and
// the bell rope hanging through its hole while nobody pulls it. Each piece's vertices carry its life slot (aLife, the
// slot + 1); render/base/houseLife says each frame which slots are drawn (interior uLife). Built once, at load.

/** Each bed people lie in, by the place beside it and that place's slot (people/places): its blanket's life slot is its place here. */
export const LIFE_BEDS: readonly { readonly place: PlaceId; readonly slot: number; readonly house: string; readonly spot: string }[] = [
  ...['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6'].flatMap((house) =>
    [0, 1, 2].map((slot) => ({ place: `${house as 'hut1'}Beds` as PlaceId, slot, house, spot: `bed.${slot}` }))),
  { place: 'workshopCot', slot: 0, house: 'workshop', spot: 'cot.hollis' },
  { place: 'healerCots', slot: 0, house: 'healer', spot: 'cot.0' },
  { place: 'healerCots', slot: 1, house: 'healer', spot: 'cot.1' },
];

/** The other life slots, after the beds': the vegetables on your board and the cook's, the stew in the pot and the bowls, the hanging rope. */
export const LIFE = {
  board0: LIFE_BEDS.length,
  board1: LIFE_BEDS.length + 1,
  pot: LIFE_BEDS.length + 2,
  bowls: LIFE_BEDS.length + 3,
  rope: LIFE_BEDS.length + 4,
} as const;
const USED = LIFE_BEDS.length + 5;
if (USED > LIFE_SLOTS) throw new Error(`the rooms' life needs ${USED} slots, the interior has ${LIFE_SLOTS}`);

/** The life slot of the bed at `place`'s `slot`, or −1 for none. */
export function bedLife(place: PlaceId, slot: number): number {
  return LIFE_BEDS.findIndex((b) => b.place === place && b.slot === slot);
}

/** The blanket slot of each person's own bed (people/places bedOf), by their place in CAST; −1 for none. */
export const SLEEP_LIFE: readonly number[] = CAST.map((d) => {
  const b = bedOf(d.hut, d.hutSlot);
  return bedLife(b.place, b.slot);
});
/** The hurt's cot (people/routine HURT_AT). */
export const HURT_LIFE = bedLife('healerCots', 1);

/** The blanket's wool shade under the lamp, and the sheet turned down over it. */
const LINEN = 0xe8e0cc;
const STEW = 0x7a4a24;
/** Carrots, greens and onion, in pieces. */
const PIECES = [0xd88a3a, 0x7a9a4a, 0xe8dcb0, 0xb04a3a];

/** A blanket pulled up over whoever lies in bed `b` (its own frame: head at −x, render/base/furniture bed), the sheet turned down at their shoulders. */
function blanket(s: Solid, b: RoomItem): void {
  const [w, d] = b.size, tint = b.tint ?? 0x8a6a4a;
  // The top clears both arms and the knees. Continue the same surface round the edges, following
  // the hanging fold with the stripe, and tuck the short ends back in under the covering.
  const x0 = -w / 2 + .5, len = w - .52;
  const rows = [0, 0, .024, .089, .114, .132, .31, .46, .58, .71, .86, 1, 1];
  // Rise above the mattress in metres, sampled along the settled lie clip on all 16 bodies.
  // The shoulders and the bent knee stand proud even when the arms are tucked in.
  const heights = [0, .522, .514, .479, .456, .458, .401, .423, .47, .458, .224, .189, 0];
  const widths = [-1, -.98, -.94, -.8, -.47, 0, .47, .8, .94, .98, 1];
  const at = (i: number, j: number) => {
    const t = rows[i], u = widths[j], side = Math.abs(u), drop = side === 1;
    const tuck = i === 0 || i === rows.length - 1;
    const crease = Math.sin(29 * t + 3 * u), turned = i >= 2 && i <= 4;
    const x = x0 + len * t + (1 - t) * (.024 * u + .014 * Math.cos(6 * u));
    const z = u * (d / 2 - .012 + (drop ? .009 * crease : 0));
    const drape = side <= .8 ? .153 * side * side : side < .96 ? .175 : .256;
    const y = drop ? .316 + .056 * t + .025 * crease : tuck ? .478 :
      MATTRESS_TOP + Math.max(.147, heights[i] - drape) + .01 * crease + (turned ? .025 : 0);
    return { x, y, z };
  };
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < widths.length - 1; j++) {
    const color = i === 1 || i === 2 || i === 4 || j === 1 || j === widths.length - 3 ? LINEN : tint;
    s.quad('plaster', [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)], { color });
  }
  const pillow = (i: number, j: number) => {
    const u = (i - 2) / 2, v = (j - 3) / 3, edge = Math.max(Math.abs(u), Math.abs(v));
    return { x: -w / 2 + .24 + .224 * u, y: .55 + .118 * edge * (1 - edge ** 5), z: v * .36 };
  };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++)
    s.quad('plaster', [pillow(i, j), pillow(i, j + 1), pillow(i + 1, j + 1), pillow(i + 1, j)], { color: LINEN });
}

/** Chopped vegetables on a board at (x, z) of the cookhouse's frame, on the table's top (0.86 m) and the board (0.04 m). */
function pieces(s: Solid, x: number, z: number): void {
  for (let k = 0; k < 14; k++) {
    const a = k * 2.399, r = 0.035 + 0.13 * Math.sqrt(k / 14);
    s.box('plaster', x + Math.cos(a) * r * 1.4, 0.9, z + Math.sin(a) * r * 0.8, 0.035, 0.022, 0.03, { color: PIECES[k % PIECES.length], rot: [0, a, 0] });
  }
}

/** Where a house is among the rooms. */
const formOf = (id: string): RoomForm => {
  const r = ROOM_FORMS.find((q) => q.prop.id === id);
  if (!r) throw new Error(`${id} is not a walk-in house`);
  return r;
};
const itemOf = (r: RoomForm, test: (i: RoomItem) => boolean): RoomItem => {
  const i = roomItems(r.prop.id, r.prop.kind).find(test);
  if (!i) throw new Error(`${r.prop.id} has no such thing`);
  return i;
};

/** One piece, built by `make` in `frame` (house `r`'s, or an item's in it), into `b` at life slot `slot`. */
function piece(b: Build, r: RoomForm, frame: THREE.Matrix4, slot: number, make: (s: Solid) => void): void {
  const s = new Solid();
  s.at(frame);
  s.tag = r.index;
  make(s);
  b.absorb(s.geometry('wood'), 1, 0, undefined, slot + 1);
  b.absorb(s.geometry('plaster'), 0, 0, undefined, slot + 1);
  b.absorb(s.geometry('stone'), 0, 0, undefined, slot + 1);
}

/** Every piece of the rooms' life, in the world, its light and shade baked as the furniture's are. */
export function buildLife(): THREE.BufferGeometry {
  const b = new Build();
  LIFE_BEDS.forEach((bed, slot) => {
    const r = formOf(bed.house), item = itemOf(r, (i) => i.spot === bed.spot);
    piece(b, r, itemFrame(r, item), slot, (s) => blanket(s, item));
  });
  const cook = formOf('cookhouse');
  BOARDS.forEach((at, k) => piece(b, cook, cook.frame, k === 0 ? LIFE.board0 : LIFE.board1, (s) => pieces(s, at.x, at.z)));
  // The stew in the pot (its rim 0.38 m over the hearth's top) and in the dining table's bowls.
  const pot = itemOf(cook, (i) => i.spot === 'hearth');
  piece(b, cook, cook.frame, LIFE.pot, (s) => s.cyl('plaster', POT.x, pot.y + pot.size[2] - 0.05, POT.z, pot.size[0] / 2 - 0.025, 0.02, 12, { color: STEW }));
  const table = itemOf(cook, (i) => i.spot === 'diningTable');
  piece(b, cook, cook.frame, LIFE.bowls, (s) => {
    for (const bowl of roomItems('cookhouse', 'cookhouse').filter((i) => i.kind === 'bowl' && Math.abs(i.y - table.size[2]) < 0.01)) {
      s.cyl('plaster', bowl.x, bowl.y + bowl.size[2] - 0.025, bowl.z, bowl.size[0] / 2 - 0.02, 0.012, 9, { color: STEW });
    }
  });
  // The bell rope as the furniture draws it (render/base/furniture), hanging from the hole in the ground room's ceiling.
  const tower = formOf('bellTower'), rope = itemOf(tower, (i) => i.spot === 'rope');
  piece(b, tower, itemFrame(tower, rope), LIFE.rope, (s) => buildItem(s, rope));
  const g = b.geometry()!;
  bake(g, true);
  return g;
}

/** Who lies where this frame: the people as the sim poses them (id, place, activity, lift). */
export interface LifePose {
  readonly id: NpcId;
  readonly place: string;
  readonly activity: string;
  readonly lift?: number;
  readonly task?: string;
  readonly gait: string;
}

/** CAST's index of each id, for SLEEP_LIFE. */
const CAST_AT: ReadonlyMap<NpcId, number> = new Map(CAST.map((d, i) => [d.id, i]));

/**
 * Writes into `life` (interior uLife) the beds' blankets this frame: each bed someone lies in, asleep in their own or
 * hurt on the healer's cot, shown, every other folded; and the bell rope hanging unless someone is at the rope's pull.
 * The kitchen's slots are left as they are. Makes nothing: it runs every frame.
 */
export function lifeOfBeds(poses: readonly LifePose[], life: number[]): void {
  for (let i = 0; i < LIFE_BEDS.length; i++) life[i] = 0;
  let ringing = false;
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    if (p.task === 'ring' && p.gait === 'still') ringing = true;
    if (p.lift === undefined) continue;
    const slot = p.activity === 'hurt' ? HURT_LIFE : SLEEP_LIFE[CAST_AT.get(p.id) ?? -1] ?? -1;
    if (slot >= 0) life[slot] = 1;
  }
  life[LIFE.rope] = ringing ? 0 : 1;
}

/**
 * Writes into `life` the kitchen this frame: the vegetables on your board while you are past the first chop of a meal
 * (`yourBoard`, game/duties), on the cook's while she chops at it (pound in the cookhouse, people/work kitchen); the stew
 * in the pot while the hearth is kept up (render/base/pure/roomLight fireLevel, from the dawn to after supper), and in the
 * dining table's bowls through the meals (people/mealTimes). Makes nothing: it runs every frame.
 */
export function lifeOfKitchen(poses: readonly LifePose[], cycle: number, yourBoard: boolean, life: number[]): void {
  let chopping = false;
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    if (p.place === 'cookhouse' && p.activity === 'work' && p.task === 'pound' && p.gait === 'still') chopping = true;
  }
  life[LIFE.board0] = yourBoard ? 1 : 0;
  life[LIFE.board1] = chopping ? 1 : 0;
  life[LIFE.pot] = fireLevel('cookhouse', cycle) > 0.5 ? 1 : 0;
  let meal = 0;
  for (let i = 0; i < MEAL_TIMES.length; i++) if (cycle >= MEAL_TIMES[i][0] && cycle < MEAL_TIMES[i][1]) meal = 1;
  life[LIFE.bowls] = meal;
}
