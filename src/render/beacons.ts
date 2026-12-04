import * as THREE from 'three';
import { FIVE, GREY_ENTRY, greyWorld } from '../story/grey';
import { GLOW } from './grey/greyWorlds';

// Off the Map's hint from the tops (beta spec §9.4: "From up there you see the whole maze: the outer ring turning white,
// grey beyond the outer wall, and small glowing cubes far away"; beta 15c). The five worlds' glowing cubes, each in its
// own glow, as if at infinity: drawn at a fixed bearing and a little over the horizon from the eye (as the moon is),
// BEACON_REACH of the way to the camera's far plane, each the size its cube is seen at from the grey's entry. The fog
// never takes them, and what stands between hides them. Shown only while you stand on a top (a wall's, a stack's), and
// never while a scene films or out in the grey, where the cubes themselves stand.

/** Degrees over the horizon the cubes stand: out past the outer wall, which is as high as the top you stand on. */
export const BEACON_UP = 0.8;
/** The share of the far plane they are drawn at: inside it, whatever the hour's fog. */
export const BEACON_REACH = 0.85;

const DEG = Math.PI / 180;

/** Each of the five: its bearing from the grey's entry (unit, on the ground: -z is north) and the angle its cube spans. */
export const BEACON_WAYS: readonly { id: (typeof FIVE)[number]; dx: number; dz: number; span: number; color: number }[] = FIVE.map((id) => {
  const w = greyWorld(id), dx = w.x - GREY_ENTRY.x, dz = w.z - GREY_ENTRY.z, d = Math.hypot(dx, dz);
  return { id, dx: dx / d, dz: dz / d, span: Math.atan(w.size / d), color: GLOW[id] };
});

/** Where each cube is drawn from `eye` under a far plane `far` m out: its centre and its side. Pure. */
export function beaconSpots(eye: { x: number; y: number; z: number }, far: number): { x: number; y: number; z: number; size: number }[] {
  const r = far * BEACON_REACH, up = Math.tan(BEACON_UP * DEG);
  return BEACON_WAYS.map((b) => ({ x: eye.x + b.dx * r, y: eye.y + up * r, z: eye.z + b.dz * r, size: 2 * r * Math.tan(b.span / 2) }));
}

export class Beacons {
  readonly group = new THREE.Group();
  private readonly cubes: THREE.Mesh[];

  constructor() {
    this.group.name = 'beacons';
    this.group.visible = false;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.cubes = BEACON_WAYS.map((b) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: b.color, fog: false, transparent: true, opacity: 0.85 }));
      m.name = `beacon-${b.id}`;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
  }

  /** Each drawn frame, once the camera is placed: shown at `eye` under the far plane `far` (as beaconSpots), or hidden. Allocates nothing. */
  place(eye: { x: number; y: number; z: number }, far: number, shown: boolean): void {
    this.group.visible = shown;
    if (!shown) return;
    const r = far * BEACON_REACH, up = Math.tan(BEACON_UP * DEG);
    for (let i = 0; i < this.cubes.length; i++) {
      const b = BEACON_WAYS[i]!, c = this.cubes[i]!;
      c.position.set(eye.x + b.dx * r, eye.y + up * r, eye.z + b.dz * r);
      c.scale.setScalar(2 * r * Math.tan(b.span / 2));
    }
  }
}
