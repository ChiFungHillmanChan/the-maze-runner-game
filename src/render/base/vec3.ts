/** A point or vector in metres. */
export type Vec3 = { readonly x: number; readonly y: number; readonly z: number };

/** A flat face's four corners, bottom-left, bottom-right, top-right, top-left seen from the front: counter-clockwise from outside, so its normal (BR - BL x TL - BL) points out. */
export type Quad = readonly [Vec3, Vec3, Vec3, Vec3];
