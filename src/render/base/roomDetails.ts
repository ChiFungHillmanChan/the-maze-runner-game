import { BOARDS, GONE_HUT, HEARTH_TOP, HEARTHS, HUT_SLEEPERS, POT, type RoomItem } from '../../core/houseRooms';
import { FLOOR_Y } from '../../core/houseForm';
import type { RoomForm, itemFrame } from './rooms';
import { MAP_LINES } from './houses';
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
  for (let i = 0; i < 19; i++) {
    const a = i * 2.4, r = Math.sqrt((i + 1) / 19);
    s.box('glass', x + .74 + .32 * r * Math.cos(a), top + .009, .63 * r * Math.sin(a),
      .074 + .017 * (i % 4), .045 + .019 * (i % 3), .09, { rot: [.1, a, .18], color: i % 3 ? 0x642913 : 0xe16b29 });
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

/** A tied roll lying on its side, including its cut end. */
function roll(s: Solid, x: number, y: number, z: number, length: number, r: number, color: number): void {
  const across = Math.PI / 2, h = y + r;
  s.cyl('plaster', x, h - length / 2, z, r, length, 12, { color, rot: [across, 0, 0] });
  for (const dz of [-length / 2, length / 2, 0]) {
    s.cyl('plaster', x, h - .011, z + dz, dz ? r * .62 : r + .004, .022, 12,
      { color: dz ? 0x836343 : CLAY, rot: [across, 0, 0] });
  }
  s.box('plaster', x + r * .56, h + .5 * r, z, r * 1.45, .012, .029, { color: CLAY, rot: [0, .6, -.41] });
}

/** In the chart's tilted frame, over its existing paper. No interior paths from the generated maze. */
function sectors(s: Solid, paper: RoomItem): void {
  const [w, d, h] = paper.size;
  for (const [x0, y0, x1, y1] of MAP_LINES) {
    const dx = x1 - x0, dz = (y0 - y1) * .86;
    s.box('plaster', (x0 + x1) / 2, h + .005, -(y0 + y1) * .43, Math.hypot(dx, dz), .002, .021,
      { color: 0x583623, turnY: -Math.atan2(dz, dx) });
  }
  for (const x of [-.32, .32]) for (const side of [-1, 1])
    s.box('plaster', x + side * .008, h + .002, 0, .016, .001, d - .02, { color: side > 0 ? 0xb79367 : 0xffedc8 });
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - .083), z = side * (d / 2 - .084);
    s.cyl('plaster', x, h + .002, z, .081, .009, 10, { color: 0x957249 });
    s.cyl('plaster', x, h + .011, z, .068, .045, 8, { color: IRON, top: .046 });
    s.cyl('plaster', x, h + .056, z, .035, .014, 8, { color: 0xc79b51 });
  }
  roll(s, -w / 2 - .114, 0, .055, .76, .066, LINEN);
}

function workshop(s: Solid, items: readonly RoomItem[]): void {
  const bench = items.find(i => i.spot === 'workbench')!, rack = items.find(i => i.kind === 'toolWall')!;
  const y = bench.y + bench.size[2], x = bench.x - .54, z = bench.z + .21;
  s.box('wood', x, y, z, .99, .069, .197, { color: 0xffd69b, turnY: .026 });
  for (const side of [-1, 1]) {
    const cx = x + side * .36;
    s.box('plaster', cx, y - .125, z + .194, .047, .29, .042, { color: IRON });
    s.box('plaster', cx, y + .101, z + .105, .061, .048, .207, { color: IRON });
    s.cyl('plaster', cx, y + .07, z + .038, .023, .17, 8, { color: 0xc69765 });
  }
  s.box('wood', rack.x, rack.y + rack.size[2], rack.z + .029, 2.43, .067, .204, { color: 0xf3c986 });
  for (let j = 0; j < 8; j++) {
    const px = rack.x - .86 + j * .245, py = rack.y + .87;
    s.box('plaster', px + .03, py - .123, rack.z + .059, .048, .14, .009, { color: 0x463525, rot: [0, 0, .44] });
    s.cyl('wood', px, py - .071, rack.z + .11, .024, .16, 7, { rot: [1.38, 0, 0], color: 0xffd699 });
  }
  const horse = items.find(i => i.kind === 'sawhorse')!, wheel = items.find(i => i.kind === 'grindstone')!;
  // Fine broken strokes follow the boards between the three standing positions.
  const path = [[bench.x + .8, bench.z + 1], [horse.x + .15, horse.z + .8], [wheel.x - .9, wheel.z]];
  for (let i = 1; i < path.length; i++) for (let j = 0; j < 29; j++) {
    const u = j / 29, [ax, az] = path[i - 1], [bx, bz] = path[i];
    const px = ax + u * (bx - ax) + .19 * Math.sin(7 * j), pz = az + u * (bz - az) + .23 * Math.cos(j * 4);
    s.box('wood', px, FLOOR_Y + .002, pz, .021 + .009 * (j % 3), .001, .18 + (j % 4) * .053,
      { color: j % 2 ? 0xc39969 : 0xb38862, turnY: .1 * Math.cos(j * 2) });
  }
  for (const heap of items.filter(i => i.kind === 'shavings')) {
    for (let j = 0; j < 9; j++) {
      const px = heap.x + .35 * Math.cos(j * 4), pz = heap.z + .27 * Math.sin(j * 7);
      const curl = (n: number, edge: number) => point(px + .028 * Math.sin(n * .8),
        FLOOR_Y + .032 - .028 * Math.cos(n * .8), pz + .008 * n + edge);
      for (let k = 0; k < 9; k++) s.quad('plaster',
        [curl(k, 0), curl(k, .026), curl(k + 1, .026), curl(k + 1, 0)], { color: j % 2 ? 0xd3974f : 0xe8c486 });
    }
  }
}

function healer(s: Solid, items: readonly RoomItem[]): void {
  const chest = items.find(i => i.kind === 'chest')!, top = chest.y + chest.size[2];
  const x = chest.x, z = chest.z;
  for (let j = 0; j < 3; j++) s.box('plaster', x, top + j * .044, z, .47, .044, .31, { color: j === 1 ? 0xb3cebb : LINEN, turnY: .05 * j });
  towel(s, x, top + .135, z + .19, .34, .35, TEAL);
  band(s, x, top + .267, z, .181, .181, .71, 0xf1e4cb, -.126);
  band(s, x, top + .269, z, .183, .183, .89, TEAL);
  s.cyl('plaster', x, top + .15, z, .126, .083, 16, { color: 0x83aaa3, top: .153 });
  const rack = items.find(i => i.kind === 'herbRack')!;
  s.box('wood', rack.x, 2.33, rack.z, .063, .058, 1.76);
  for (const side of [-1, 1]) s.box('wood', rack.x + .16, 2.29, rack.z + side * .74, .32, .084, .064);
  for (let j = 0; j < 5; j++) {
    const pz = rack.z + j * .31 - .62, h = 2.1 + .045 * Math.sin(j * 3.9);
    s.cyl('plaster', rack.x, h, pz, .015, 2.37 - h, 5, { color: 0xcda56c });
    for (let k = 0; k < 5; k++) {
      const a = k * Math.PI * .4;
      s.cyl('plaster', rack.x + .045 * Math.sin(a), h - .248, pz + .045 * Math.cos(a), .038, .29, 5,
        { color: [0x73853f, 0xa1a454, 0x677a49, 0x978787, 0x94a260][k], top: .009, rot: [-.33, 0, 0], turnY: a });
    }
    s.cyl('plaster', rack.x, h - .01, pz, .044, .029, 7, { color: 0xd5b283 });
  }
  const bowl = items.find(i => i.kind === 'mortar')!;
  for (let i = 0; i < 18; i++) s.box('plaster', bowl.x + .164 * Math.sin(i * 2), bowl.y + .004, bowl.z + .15 * Math.cos(3 * i),
    .021, .005, .031 + .01 * (i % 3), { turnY: i * .84, color: i % 2 ? 0x53692d : 0x8c9947 });
}

function tower(s: Solid, items: readonly RoomItem[], top: number): void {
  const rung = items.find(i => i.kind === 'ladder')!, rope = items.find(i => i.spot === 'rope')!;
  const { x, z } = rung;
  for (let y = .28; y < rung.size[2] - .1; y += .3)
    s.cyl('wood', x, y - .085, z, .021, .17, 7, { color: 0xffda94, rot: [0, 0, -Math.PI / 2] });
  for (const dx of [-.36, .36]) {
    s.box('plaster', x + dx, top - .092, z + .4, .068, .066, .8, { color: IRON });
    for (const dz of [.11, .65]) s.cyl('plaster', x + dx, top - .111, z + dz, .026, .023, 7, { color: 0xc59a65 });
  }
  for (const [r, offset, color] of [[.23, .031, IRON], [.153, .061, 0x94623f], [.105, .073, 0x1e1916]])
    s.cyl('plaster', rope.x, top - offset, rope.z, r, .031, 14, { color });
  band(s, rope.x, FLOOR_Y + .004, rope.z + .54, .47, .333, .55, 0x937147);
}

/** The atlas cot includes rumpled straw, but no blanket. Made beds remain made when the kit arrives. */
function bedspread(s: Solid, bed: RoomItem): void {
  const [w, d, h] = bed.size, start = -w / 2 + (bed.variant ? .97 : .51);
  const cols = [start, start + .046, start + .16, start + .189, w / 2 - .163, w / 2 - .108, w / 2 - .034];
  const across = [-1, -.975, -.77, 0, .77, .975, 1];
  const at = (i: number, j: number) => {
    const side = across[j], outer = Math.abs(side);
    const y = outer === 1 ? .37 : h + .012 + (i === 1 ? .019 : 0) + .009 * (1 - outer) + .006 * Math.cos(i + j);
    return point(cols[i] + .009 * Math.cos(j + i), y, side * (d / 2 - .003));
  };
  for (let i = 0; i < cols.length - 1; i++) for (let j = 0; j < across.length - 1; j++) {
    const color = i === 1 || i === 4 ? LINEN : bed.tint;
    s.quad('plaster', [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)], { color });
  }
}

/** The named chests already carry BELONGINGS. Only add details that go with those objects. */
function home(s: Solid, id: string, items: readonly RoomItem[]): void {
  const people = HUT_SLEEPERS[id], gone = id === GONE_HUT;
  const chests = items.filter(i => i.kind === 'chest');
  // A patch pinned over the draft beside the back post, its stitching catching the lamp.
  const px = gone ? .38 : [-1.48, .76, .38, -.71, 1.24, -1.05][Number(id.slice(-1)) - 1];
  const thread = gone ? 0xbfa97f : [TEAL, 0xa47649, LINEN, CLAY, 0x889860, 0x916441][Number(id.slice(-1)) - 1];
  s.box('plaster', px, 1.034, -1.927, .52, .35, .028, { color: gone ? 0xd3c0a0 : 0xbba281, rot: [0, 0, .052] });
  for (const dx of [-.21, .21]) for (const dy of [0, .071, .142, .213])
    s.box('plaster', px + dx, 1.087 + dy + dx * .05, -1.908, .061, .012, .012, { color: thread, rot: [0, 0, -.27] });
  if (gone) return;
  const table = items.find(i => i.spot === 'table')!, y = table.y + table.size[2];
  const lid = chests[0].size[2];
  if (people.includes('pell') || people.includes('dace')) {
    const book = items.find(i => i.kind === 'book')!, h = book.y + book.size[2];
    // A leaf curling back toward the spine. The runner's second volume holds a folded slip.
    for (const side of [-1, 1]) for (let j = 0; j < 5; j++) {
      const t = j / 5, angle = side * (.42 - t * .86);
      s.box('plaster', book.x + side * (.015 + .027 * j), h + .012 + .017 * Math.sin(t * Math.PI),
        book.z, .03, .005, .162, { color: LINEN, rot: [0, 0, angle] });
    }
    if (people.includes('pell')) {
      const b = items.filter(i => i.kind === 'book')[1];
      s.box('plaster', b.x, lid + .028, b.z + .048, .14, .011, .172, { color: 0xe1c689, turnY: .14 });
      for (let j = 0; j < 4; j++) band(s, table.x + .22 + .011 * j, y + .007 + .004 * j, table.z - .125, .124, .083, .86, 0xaa7845);
    } else {
      const chest = chests[2];
      roll(s, chest.x, lid, chest.z, .54, .099, 0x779b98);
      s.box('plaster', chest.x - .091, lid + .04, chest.z, .026, .104, .064, { color: LINEN, rot: [0, 0, -.27] });
      band(s, chest.x - .33, FLOOR_Y + .003, chest.z, .135, .22, .22, 0x593e2c);
    }
  } else if (people.includes('mara')) {
    const bowl = items.find(i => i.kind === 'mortar')!, bundle = items.find(i => i.kind === 'towels')!;
    band(s, bowl.x, lid + .005, bowl.z, .139, .117, .76, 0x70503a);
    towel(s, bundle.x, lid + .113, bundle.z + .145, .226, .236, TEAL);
  } else if (people.includes('tamsin')) {
    const bowl = items.find(i => i.kind === 'bowl')!;
    band(s, bowl.x, bowl.y + .084, bowl.z, .098, .094, .82, TEAL);
    for (let j = 0; j < 3; j++) band(s, table.x + .236, y + .004 + .003 * j, table.z - .122, .132 - j * .034, .132 - j * .034, .78, 0x653522);
    towel(s, table.x + .01, y + .006, table.z + .3, .265, .31, CLAY);
  } else if (people.includes('sol')) {
    const sack = items.find(i => i.kind === 'seedBag')!;
    band(s, sack.x, sack.y + .245, sack.z, .083, .075, .72, 0x916941, .022);
    for (let j = 0; j < 23; j++) s.box('plaster', Math.sin(j * 7) * .36, FLOOR_Y + .002, 1.76 - j * .03,
      .038, .007, .026 + (j % 3) * .019, { color: j % 2 ? 0x563c29 : 0x997452, turnY: j * .73 });
  }
}

export function dressRoom(s: Solid, room: RoomForm, items: readonly RoomItem[], frame: typeof itemFrame): void {
  for (const i of items) if (i.kind === 'bed') bedspread(s.at(frame(room, i)), i);
  s.at(room.frame);
  switch (room.prop.kind) {
    case 'cookhouse': return kitchen(s, items);
    case 'workshop': return workshop(s, items);
    case 'healer': return healer(s, items);
    case 'bellTower': return tower(s, items, room.top);
    case 'chartHouse': {
      const paper = items.find(i => i.kind === 'chart')!;
      return sectors(s.at(frame(room, paper)), paper);
    }
    case 'hut': return home(s, room.prop.id, items);
  }
}
