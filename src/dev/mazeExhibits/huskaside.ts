import { THREE_AT, corridorWith, facing, huskRegions, standHusks, type V3 } from '../huskExhibit';
import { CORE_AT } from '../../render/husk/pure/frame';
import type { Exhibit } from '../exhibit';
import figures from './figures';

// threehusk's 10 m look C Husk alone, from the figures' eye, the view turned so its core stands ASIDE off the view axis:
// off the axis the core's sphere is an ellipse on the screen and the halo's hole follows it (H6), so Task 8 judges the
// disc rule here as well as dead ahead (stage 5 ruling 1, ledger 57). Its regions are threehusk's 10 m ones.

/** How far off the view axis the core stands. */
export const ASIDE = Math.PI / 6;

const EYE = figures.eye, AT = THREE_AT[0];
const yaw = facing(EYE, AT.x, AT.z, AT.extra), c = Math.cos(yaw), s = Math.sin(yaw);
/** The core's centre, as huskRegions has it: CORE_AT turned with the figure. */
const CORE: V3 = [AT.x + CORE_AT[0] * c + CORE_AT[2] * s, CORE_AT[1], AT.z - CORE_AT[0] * s + CORE_AT[2] * c];

/** The view axis: the way to the core turned ASIDE about the vertical's normal to it, toward the screen's right. */
function target(): V3 {
  const u = CORE.map((v, i) => v - EYE[i]), n = Math.hypot(u[0], u[1], u[2]);
  for (let i = 0; i < 3; i++) u[i] /= n;
  // t = normalize(u × up): horizontal, normal to u, to the eye's right
  const tl = Math.hypot(u[2], u[0]), t = [-u[2] / tl, 0, u[0] / tl];
  const along = (i: number): number => EYE[i] + 12 * (Math.cos(ASIDE) * u[i] + Math.sin(ASIDE) * t[i]);
  return [along(0), along(1), along(2)];
}

const huskaside: Exhibit = {
  name: 'huskaside', eye: EYE, target: target(), regions: huskRegions(EYE, AT, '10'),
  build: corridorWith((root) => { standHusks(root, EYE, [AT]); }),
};
export default huskaside;
