import type { NpcId } from '../../people/cast';

// These are tied to identity. Two people sharing a body still have
// different features even when their clothes or dyes change.
type Level = -2 | -1 | 0 | 1 | 2;
type Profile = readonly [bridge: Level, brow: Level, mouthWidth: Level, lipHeight: Level];
const profiles: Record<NpcId, Profile> = {
  rook:   [ 2, -2,  2, -2],
  mara:   [-1,  1,  0,  1],
  ivo:    [ 1, -1, -1, -1],
  cass:   [ 0,  2,  1,  2],
  oren:   [ 2,  0, -1,  0],
  pell:   [ 1,  1, -2,  0],
  juno:   [ 2,  1,  1, -1],
  bram:   [ 1, -2,  2,  1],
  tamsin: [-2,  0,  1,  1],
  ewan:   [ 0, -1,  2,  0],
  fen:    [-1, -1,  0, -1],
  kit:    [-2,  2, -1,  0],
  sol:    [ 0,  0,  1, -1],
  dace:   [ 2,  2, -2, -2],
  lio:    [ 1,  0,  0,  2],
  wren:   [ 1, -2,  2, -1],
  tove:   [-2, -1, -1, -1],
  arlo:   [-1,  1,  2,  0],
  hollis: [-1,  0,  0,  1],
};
const neutral: Profile = [0, 0, 0, 0];

/** One exact integer in the fourth component of the expression attribute.
 * Each choice occupies three bits, decoded in the vertex shader. */
export function faceProfile(name: string): number {
  const [bridge, brow, width, height] = Object.hasOwn(profiles, name) ? profiles[name as NpcId] : neutral;
  return bridge + 2 + 8 * (brow + 2) + 64 * (width + 2) + 512 * (height + 2);
}
