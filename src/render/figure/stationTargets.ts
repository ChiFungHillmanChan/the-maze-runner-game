import { Vector3 } from 'three';
import { HOUSE_FORMS, WALL_INSET, type WalkInKind } from '../../core/houseForm';
import { BOARDS, POT, roomItems, type RoomItem } from '../../core/houseRooms';
import { MAP_LINES, chartSheet } from '../base/houses';
import { ROOM_FORMS, itemFrame } from '../base/rooms';

// All anchors are in metres in the world. In particular the plank, rack and bed are turned inside a turned house.
function furnishing(house: WalkInKind, matches: (item: RoomItem) => boolean) {
  const form = ROOM_FORMS.find(r => r.prop.kind === house)!;
  const item = roomItems(form.prop.id, house).find(matches)!;
  const frame = itemFrame(form, item);
  const [w, d, h] = item.size;
  return { w, d, h, at: (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(frame) };
}

const shelf = furnishing('cookhouse', i => i.kind === 'shelfJars');
const board = furnishing('cookhouse', i => i.kind === 'choppingBoard' && i.x === BOARDS[1].x && i.z === BOARDS[1].z);
const pot = furnishing('cookhouse', i => i.kind === 'cookPot' && i.x === POT.x && i.z === POT.z);
const table = furnishing('cookhouse', i => i.spot === 'diningTable');
const bench = furnishing('workshop', i => i.kind === 'workbench');
const wood = furnishing('workshop', i => i.kind === 'plank');
const wheel = furnishing('workshop', i => i.kind === 'grindstone');
const mortar = furnishing('healer', i => i.kind === 'mortar');
const rack = furnishing('healer', i => i.kind === 'herbRack');
const cot = furnishing('healer', i => i.spot === 'cot.1');

const chart = ROOM_FORMS.find(r => r.prop.kind === 'chartHouse')!;
const win = HOUSE_FORMS.chartHouse.windows.find(w => w.side === 'front')!;
const sill = (x: number) => new Vector3(win.u + x, win.y - win.h / 2 - .09, chart.prop.d / 2 - WALL_INSET + .16).applyMatrix4(chart.frame);
const [sw, se, , nw] = chartSheet();
const across = new Vector3().subVectors(se, sw).normalize();
const line = MAP_LINES[2]; // the low horizontal line, within reach
const trace = new Vector3().lerpVectors(sw, nw, .5).addScaledVector(across, .48);
trace.y += line[1];

export const TARGET = {
  shelf: shelf.at(.14, shelf.h * .63, shelf.d / 2),
  board: board.at(.13, board.h, board.d * .27),
  steady: board.at(-.12, board.h + .06, board.d * .25),
  stew: pot.at(0, pot.h - .05, 0),
  // A clear spot at the near end of the tabletop, away from its three permanent bowls.
  serve: table.at(table.w / 2 - .1, table.h, -.13),
  table: table.at(0, table.h, 0),
  fit: bench.at(.95, bench.h + .05, bench.d / 2 - .08),
  brace: bench.at(.63, bench.h + .05, bench.d / 2 - .08),
  sawFrom: wood.at(.34, wood.h + .055, wood.d * .42),
  sawTo: wood.at(.34, wood.h + .055, -wood.d * .42),
  clamp: wood.at(-.04, wood.h + .055, wood.d * .26),
  wheel: wheel.at(0, wheel.h * .91, -wheel.d * .35),
  mix: mortar.at(0, mortar.h + .06, 0),
  steadyRim: mortar.at(mortar.w / 2, mortar.h - .02, -.025),
  herbs: rack.at(-.27, rack.h - .39, -.04),
  cover: cot.at(cot.w / 2 - .04, cot.h, -.13),
  patient: cot.at(-cot.w * .28, cot.h + .24, 0),
  draft: sill(.13),
  paper: sill(-.12),
  trace, across,
};
