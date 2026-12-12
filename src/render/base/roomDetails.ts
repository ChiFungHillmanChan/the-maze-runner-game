import { BOARDS, HEARTH_TOP, HEARTHS, POT, type RoomItem } from '../../core/houseRooms';
import { FLOOR_Y } from '../../core/houseForm';
import type { RoomForm } from './rooms';
import type { Solid } from './solid';

// Dressing lives in the room's own frame, in the same furniture span on both sides of atlas loading.
const point = (x: number, y: number, z: number) => ({ x, y, z });
const IRON = 0x413931, LINEN = 0xe8d9b2, CLAY = 0xb65736, TEAL = 0x4e918c;

/** A narrow ring, or the side of a pot between two different radii. */
function band(s: Solid, x: number, y: number, z: number, rx: number, rz: number, inner: number, color: number, rise = 0): void {
  const at = (i: number, scale: number, h: number) => point(x + rx * scale * Math.cos(i * Math.PI / 8), y + h, z + rz * scale * Math.sin(i * Math.PI / 8));
  for (let i = 0; i < 16; i++) {
    const a = at(i, 1, rise), b = at(i, inner, 0), c = at(i + 1, inner, 0), d = at(i + 1, 1, rise);
    s.quad('plaster', rise ? [d, c, b, a] : [a, b, c, d], { color });
  }
}

/** Woven linen. The last few centimetres turn over the table edge, the stripes follow each fold. */
function towel(s: Solid, x: number, y: number, z: number, w: number, drop: number, stripe: number): void {
  const rows = [0, .04, .08, .72, .79, .84, .89, 1];
  const at = (i: number, j: number) => {
    const t = i / 12, f = rows[j], fold = Math.sin(t * 17 + f * 2);
    return point(x + (t - .5) * w, y - Math.max(0, f - .08) * (drop + .02 * fold),
      z + (j === 0 ? -.25 : j === 1 ? -.02 : .009 + (.04 + .026 * fold) * f));
  };
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < 12; i++) {
    const color = j === 3 || j === 5 || i === 1 || i === 10 ? stripe : LINEN;
    s.quad('plaster', [at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j)], { color });
  }
}

function kitchen(s: Solid, items: readonly RoomItem[]): void {
  const hearth = HEARTHS.cookhouse, x = hearth.x0, top = HEARTH_TOP;
  band(s, POT.x, top + .003, POT.z, .35, .36, .49, 0x57412c);
  band(s, POT.x, top + .005, POT.z, .304, .29, .7, 0x382d24);
  // The fire's burnt oak and split clinkers break up the straight edge of the ember bed.
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4, r = Math.sqrt((i + 1) / 22);
    s.box('glass', x + .66 + .34 * r * Math.cos(a), top + .009, .63 * r * Math.sin(a),
      .12, .055 + .019 * (i % 3), .09, { rot: [.1, a, .18], color: i % 3 ? 0x763419 : 0xe16b29 });
  }
  const lintel = hearth.h - .24;
  s.box('plaster', x - .056, lintel - .009, 0, .174, .01, 1.51, { color: 0x221d1b });
  // Wrought hooks and a stone mantel, with crockery and a pair of copper pans hung off to one side.
  s.box('wood', x - .12, hearth.h, 0, .32, .088, 2.36, { color: 0xd9ad83 });
  for (const side of [-1, 1]) {
    s.box('plaster', x - .16, lintel, side * .92, .035, .25, .13, { color: IRON });
    for (const y of [lintel + .045, lintel + .2])
      s.cyl('plaster', x - .19, y - .014, side * .92, .026, .03, 6, { rot: [0, 0, Math.PI / 2], color: 0xc79555 });
  }
  for (let i = 0; i < 4; i++) {
    const z = -.86 + i * .215, y = hearth.h + .088, h = [.17, .235, .19, .14][i];
    s.cyl('plaster', x - .13, y, z, .073, h, 9, { color: [TEAL, CLAY, LINEN, 0x8d995f][i], top: .09 });
    s.cyl('plaster', x - .13, y + h, z, .092, .025, 9, { top: .065, color: 0x9b7047 });
  }
  // A rail at the rear wall above the chopping table, out of reach of both working arcs.
  const counter = items.find(i => i.spot === 'choppingTable')!, y = counter.y + counter.size[2];
  const rail = items.find(i => i.kind === 'shelfJars')!.z;
  s.box('wood', counter.x, 1.97, rail, 2.46, .108, .104, { color: 0xf3c78e });
  for (const dx of [-1.07, 1.07]) s.box('wood', counter.x + dx, 1.94, rail - .08, .085, .17, .25);
  for (let i = 0; i < 4; i++) {
    const u = counter.x - .92 + i * .54, h = 1.52 + .13 * (i % 2), radius = [.22, .16, .195, .145][i];
    s.box('plaster', u, h, rail + .08, .049, 2.03 - h, .03, { color: IRON });
    for (const [dz, size, color] of [[.09, 1, IRON], [.113, .93, 0xb6663a], [.12, .74, 0x7a422b]]) {
      s.cyl('plaster', u, h - .017, rail + dz, radius * size, .034, 16, { rot: [Math.PI / 2, 0, 0], color });
    }
  }
  band(s, BOARDS[1].x, y + .003, BOARDS[1].z, .34, .23, .5, 0xbd9566);
  for (const [index, board] of BOARDS.entries()) {
    // One leather loop on the player's board, two brass pins on Tamsin's.
    s.box('plaster', board.x + .1, y - .075, counter.z + counter.size[1] / 2, .19, .053, .012, { color: index ? CLAY : TEAL });
    for (let j = 0; j <= index; j++) s.box('plaster', board.x + .06 + j * .07, y - .061, counter.z + .41, .024, .024, .008, { color: LINEN });
  }
  const table = items.find(i => i.spot === 'diningTable')!;
  towel(s, table.x + .97, table.size[2] + .008, table.z + table.size[1] / 2, .39, .48, TEAL);
  // Dress the existing bowls, keeping the meal surfaces and Tamsin's handoff free.
  items.filter(i => i.kind === 'bowl').forEach((b, i) => {
    const radius = b.size[0] * [.58, .64, .54][i];
    band(s, b.x, b.y + .006, b.z, radius, radius, .56, [TEAL, LINEN, CLAY][i], .067);
    band(s, b.x, b.y + .074, b.z, radius, radius, .9, 0xe5b36f);
  });
  for (const b of items.filter(i => i.kind === 'bench')) {
    for (const sign of [-1, 1]) band(s, b.x + sign * b.size[0] * .38, FLOOR_Y + .003, b.z, .2, .185, .09, 0x634935);
  }
}

export function dressRoom(s: Solid, room: RoomForm, items: readonly RoomItem[]): void {
  if (room.prop.kind === 'cookhouse') kitchen(s, items);
}
