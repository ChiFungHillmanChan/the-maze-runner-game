import { roleOf, type BodyTemplate } from '../src/render/characters';

/** Smooth patch, one at the middle, zero beyond the named half-width. */
function patch(distance: number, width: number): number {
  const t = Math.max(0, 1 - (distance / width) ** 2);
  return t * t;
}

/**
 * Shape the large folds on the existing rings of the T-pose. The shell is
 * roughly 0.6 metres per unit. Cloth and its trim share one displacement field,
 * so a split in normals or colour never tears the seam. Pin every join to skin
 * or footwear and leave the seat clear for a seated or sleeping pose.
 */
export function drape(t: BodyTemplate): void {
  const g = t.mesh.geometry, p = g.getAttribute('position'), part = g.getAttribute('part');
  const move = t.parts.map(name => ['shirt', 'trousers', 'accent'].includes(roleOf(name)));
  const pinned = new Set<string>();
  const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map(c => Math.round(c * 10000)).join(',');
  for (let i = 0; i < p.count; i++) {
    if (!move[part.getX(i)]) pinned.add(key(i));
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), side = Math.abs(x);
    if (!move[part.getX(i)] || y > 2.01 || y < .23 || side > 1.15 || pinned.has(key(i))) continue;

    // The weight of a shirt hangs from the shoulders and bunches over its belt.
    // Two ridges taper out as they cross the ribs, at different heights on each side.
    const ribs = patch(side - .21, .2) * patch(y - 1.575, .285);
    const waist = y + .29 * side - .09 * x + .06 * z;
    const tuck = .095 * patch(waist - 1.47, .1) - .078 * patch(waist - 1.585, .09);
    const hanging = .053 * patch(side + .08 * (y - 1.5) - .18, .085) * patch(y - 1.68, .38);
    const chest = ribs * tuck + hanging;

    // Anchor the sleeve around its elbow. The cloth is gathered on the inside
    // and falls in a softer arc below. Taper to zero before the wrist seam.
    const cap = patch(side - .409 - (y - 1.82) * .32, .101) * patch(y - 1.81, .17);
    const arm = patch(side - .79, .36) * patch(y - 1.87, .31);
    const along = side + .28 * z + .17 * (y - 1.87);
    const elbow = arm * (.21 * patch(along - .74, .12) - .13 * patch(along - .87, .09));

    // A little ease over the knee with a pinch just below it. Keep the trouser
    // cuff and the back of the thigh where the motion and the seat expect them.
    const knee = y - .21 * (side - .2);
    const leg = (.11 * patch(knee - .61, .13) - .1 * patch(knee - .48, .11)) * patch(side - .21, .21);
    p.setXYZ(i, x * (1 + chest) + (x - Math.sign(x) * .21) * leg,
      y - .025 * ribs - .016 * arm + (y - 1.87) * elbow - .011 * cap,
      z + (z + .04) * (chest + leg) + z * (.12 * cap + elbow));
  }
}
