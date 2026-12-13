import * as THREE from 'three';
import { WALKIN_HOUSES } from '../../core/baseLayout';
import { GONE_HUT } from '../../core/houseRooms';
import type { Aware } from '../gfx/aware';
import type { GraphicsValues } from '../gfx/settings';
import { windowGlow } from './pure/glow';
import { curtainsDrawn, fireLevel, flicker, lampLevel } from './pure/roomLight';
import type { HouseDoors, Comer } from './doors';
import type { HouseGlass } from './glass';
import { HOUSES, LIGHTS_PER_HOUSE, APERTURES, interiorDay, type InteriorShared } from './interior';
import { lifeOfBeds, lifeOfKitchen, type LifePose } from './life';
import { PROBE_GRIDS } from './pure/probeGrid';
import { sampleRoomLight } from './roomLight';
import { ROOM_FORMS, lightsOf } from './rooms';

// The walk-in houses' life each frame (base detail parts 6.3, 6.4, 6.6 and 6.8): which rooms are drawn (in the camera's
// view and within 30 m on High, 20 m on Medium, 15 m on Low), their fires and lamps by the cycle's time (flickering), the
// huts' curtains, the glass's glow by each room's light, the day's light inside from the sky, the doors' swing, and the
// rooms' life (part 6b: render/base/life, the blankets over whoever lies in bed and the bell rope's hanging). It
// writes numbers into uniforms and instance matrices it was given: nothing per frame is made.

/** How far a room is drawn from the camera, by the graphics' detail (High far, Medium medium, Low near). */
export const ROOM_DRAW: Readonly<Record<GraphicsValues['detail'], number>> = { far: 30, medium: 20, near: 15 };
/** The lamp's and the fire's strengths at full. */
const LAMP = 1.4;
const FIRE = 2.2;

/** What the houses hear each frame. */
export interface HouseFrame {
  /** The camera drawing the frame, its matrices current. */
  readonly camera: THREE.Camera;
  /** Seconds into the cycle (people/routine cycleSeconds). */
  readonly cycle: number;
  /** Real seconds, for the fire's flicker. */
  readonly seconds: number;
  readonly dt: number;
  /** Who may open a door: the first `n` of `comers`. */
  readonly comers: readonly Comer[];
  readonly n: number;
  /** The people as the sim poses them: who lies in which bed, who pulls the bell rope, who chops (render/base/life). */
  readonly people: readonly LifePose[];
  /** Your meal's vegetables are on your board: past its first chop (game/duties). False by default. */
  readonly yourBoard?: boolean;
}

const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _cam = new THREE.Vector3();

export class HouseLife implements Aware {
  private reach = ROOM_DRAW.far;
  private skyGlow = 0;
  private readonly day = new THREE.Color();
  private readonly fires: (THREE.Vector3 | null)[];
  private readonly lamps: (THREE.Vector3 | null)[];
  private readonly centres: THREE.Vector3[];
  /** Each room's reach round its middle (its half diagonal and a little): the distance and the view are measured to it. */
  private readonly radii: number[];
  /** Whether any room is shown this frame (render/base/houseView hides the rooms' meshes while none is). */
  anyShown = false;
  /** Each house's lamp and fire level, as last set (for the glass and the tests). */
  readonly lit = new Array<number>(HOUSES).fill(0);
  readonly shown = new Array<boolean>(HOUSES).fill(false);

  constructor(private readonly shared: InteriorShared, private readonly dimU: { value: number }, private readonly glass: HouseGlass, readonly doors: HouseDoors) {
    this.fires = ROOM_FORMS.map((r) => lightsOf(r).fire);
    this.lamps = ROOM_FORMS.map((r) => lightsOf(r).lamp);
    this.centres = ROOM_FORMS.map((r) => new THREE.Vector3(0, 1.5, 0).applyMatrix4(r.frame));
    this.radii = ROOM_FORMS.map((r) => Math.hypot(r.ix, r.iz, 1.5) + 0.3);
    this.fires.forEach((f, h) => {
      const l = shared.uLamp.value;
      if (f) l[h * LIGHTS_PER_HOUSE].set(f.x, f.y, f.z, 0);
      const lamp = this.lamps[h];
      if (lamp) l[h * LIGHTS_PER_HOUSE + 1].set(lamp.x, lamp.y, lamp.z, 0);
    });
  }

  sky(s: Parameters<NonNullable<Aware['sky']>>[0]): void {
    interiorDay(s, this.day);
    this.shared.uDayCol.value.copy(this.day);
    this.shared.uSun.value.set(s.sunDir.x, s.sunDir.y, s.sunDir.z);
    this.shared.uSunCol.value.setHex(s.sunColor).multiplyScalar(s.isMoon ? 0 : .58 * s.sunIntensity * (1 - s.night));
    this.skyGlow = windowGlow(s);
    this.glass.uniforms.uGlow.value = this.skyGlow;
    // What the glass catches of the sky: its colour, dimmed.
    this.glass.uniforms.uSkyCol.value.setHex(s.background).multiplyScalar(0.55);
    this.dimU.value = 1;
    this.glass.uniforms.uDim.value = 1;
  }

  dim(k: number): void {
    this.dimU.value = k;
    this.glass.uniforms.uDim.value = k;
  }

  graphics(v: Readonly<GraphicsValues>): void {
    this.reach = ROOM_DRAW[v.detail];
    this.shared.uDetail.value = v.fx === 'high' ? 1 : 0;
  }

  /** Absolute linear RGB light on a moving body. Returns its indoor blend weight. */
  sampleLight(x: number, y: number, z: number, out: THREE.Color): number {
    const weight = sampleRoomLight(this.shared, x, y, z, out);
    out.multiplyScalar(this.dimU.value);
    return weight;
  }

  /** One frame. */
  update(f: HouseFrame): void {
    const cam = f.camera;
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    cam.getWorldPosition(_cam);
    const lamps = this.shared.uLamp.value, show = this.shared.uShow.value, drawn = this.shared.uDrawn.value, lit = this.glass.uniforms.uLit.value;
    const curtains = curtainsDrawn(f.cycle);
    this.doors.step(f.dt, f.comers, f.n);
    let any = false;
    for (let h = 0; h < HOUSES; h++) {
      const p = WALKIN_HOUSES[h], c = this.centres[h];
      _sphere.center.copy(c);
      const rad = (_sphere.radius = this.radii[h]);
      const near = c.distanceToSquared(_cam) < (this.reach + rad) * (this.reach + rad);
      const on = near && _frustum.intersectsSphere(_sphere);
      show[h] = on ? 1 : 0;
      this.shown[h] = on;
      any ||= on;
      const fire = this.fires[h] ? fireLevel(p.kind, f.cycle) * flicker(f.seconds, h * 1.7) : 0;
      const lamp = this.lamps[h] ? lampLevel(p.kind, p.id, GONE_HUT, f.cycle) : 0;
      lamps[h * LIGHTS_PER_HOUSE].w = FIRE * fire;
      lamps[h * LIGHTS_PER_HOUSE + 1].w = LAMP * lamp * (this.fires[h] ? 1 : flicker(f.seconds * 0.3, h) * 0.1 + 0.9);
      drawn[h] = p.kind === 'hut' ? curtains : 0;
      const openings = PROBE_GRIDS[h].openings;
      for (let k = 0; k < openings.length; k++) {
        this.shared.uFace.value[h * APERTURES + k].w = openings[k].door ? this.doors.openingOf(h) : 1 - drawn[h];
      }
      this.lit[h] = Math.min(1, Math.max(fire, lamp));
      lit[h] = 0.22 * this.lit[h] * (p.kind === 'hut' ? 1 - 0.5 * curtains : 1);
    }
    this.anyShown = any;
    lifeOfBeds(f.people, this.shared.uLife.value);
    lifeOfKitchen(f.people, f.cycle, f.yourBoard === true, this.shared.uLife.value);
  }
}
