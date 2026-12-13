import { FLOOR_Y, HOUSE_FORMS, type Side, type WalkInKind } from '../../../core/houseForm';

/** Shared by the interior mesh and the contact atlas. u runs to the right as seen from outside. */
export const POST = .16;
interface Span { readonly u0: number; readonly u1: number; readonly y0: number; readonly y1: number }

export function insideWall(kind: WalkInKind, side: Side, half: number, top: number) {
  const f = HOUSE_FORMS[kind], door = f.door.w / 2;
  const holes: Span[] = f.windows.filter(w => w.side === side).map(w => ({
    u0: w.u - w.w / 2, u1: w.u + w.w / 2, y0: w.y - w.h / 2, y1: w.y + w.h / 2,
  }));
  if (side === 'front') holes.push({ u0: -door, u1: door, y0: 0, y1: f.door.head });
  const beams: (Span & { depth: number })[] = [];
  const beam = (u0: number, u1: number, y0: number, y1: number, depth: number) => beams.push({ u0, u1, y0, y1, depth });
  beam(-half, half, top - .18, top, .11);
  if (side === 'front') {
    beam(-half, -door - .15, FLOOR_Y, FLOOR_Y + .12, .03);
    beam(door + .15, half, FLOOR_Y, FLOOR_Y + .12, .03);
  } else beam(-half, half, FLOOR_Y, FLOOR_Y + .12, .03);
  // A post about every 1.8 m, clear of the openings.
  const n = Math.max(1, Math.round(2 * half / 1.8));
  for (let i = 1; i < n; i++) {
    const u = -half + i * 2 * half / n;
    if (holes.every(h => u + POST / 2 < h.u0 - .06 || u - POST / 2 > h.u1 + .06))
      beam(u - POST / 2, u + POST / 2, FLOOR_Y, top - .18, .05);
  }
  for (const h of holes) {
    beam(h.u0 - .1, h.u1 + .1, h.y1, h.y1 + .14, .05);
    if (h.y0 > .1) beam(h.u0 - .06, h.u1 + .06, h.y0 - .05, h.y0, .12);
  }
  return { holes, beams };
}
