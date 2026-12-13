import { WALKIN_HOUSES } from '../../../core/baseLayout';
import { HOUSE_FORMS, roomBox, sideFrame } from '../../../core/houseForm';

// Local coordinates let the six huts share a bake. All three sources store linear RGB
// transfer coefficients for a unit source. Their actual strengths come from the live sky and lamps.
export const CHANNELS = 9;
export const PROBE_GRIDS = WALKIN_HOUSES.map(p => {
  const f = HOUSE_FORMS[p.kind], { x1: ix, z1: iz } = roomBox(p.kind, p.w, p.d);
  const nx = 1 + Math.ceil(2 * ix), ny = 1 + Math.ceil(f.ceiling), nz = 1 + Math.ceil(2 * iz);
  const windows = f.windows.map(w => {
    const s = sideFrame(w.side, ix, iz);
    return { x: s.ox + s.ux * w.u, y: w.y, z: s.oz + s.uz * w.u, nx: -s.nx, nz: -s.nz, w: w.w, h: w.h, door: false };
  });
  const openings = [...windows, { x: 0, y: f.door.head / 2, z: iz, nx: 0, nz: -1, w: f.door.w, h: f.door.head, door: true }];
  return { p, ix, iz, top: f.ceiling, nx, ny, nz, windows, openings };
});
export type ProbeGrid = typeof PROBE_GRIDS[number];
