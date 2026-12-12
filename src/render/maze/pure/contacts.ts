/** Squared ground distance to the box, including its two end faces. A point inside is at distance zero. */
export function pieceDistanceSq(
  p: { x: number; z: number; alongX: boolean; halfLen: number; halfT: number }, x: number, z: number,
): number {
  const dx = Math.max(0, Math.abs(p.x - x) - (p.alongX ? p.halfLen : p.halfT));
  const dz = Math.max(0, Math.abs(p.z - z) - (p.alongX ? p.halfT : p.halfLen));
  return dx * dx + dz * dz;
}
