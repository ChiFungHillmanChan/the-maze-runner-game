import * as THREE from 'three';
import { AXE_SPOT, CASE_SPOT } from '../story/beats/lift';
import { CHAIN_AT, LIFT_CONTACT, LIFT_DURATION, type AxeId, type LiftAction } from '../story/lift';
import { PLAYER_PALETTE, type PlayerFigure } from './playerFigure';
import { mergeParts, part, partsMaterial, type Part } from './props';

const Y = new THREE.Vector3(0, 1, 0);
const nearScale = 0.36;
const { clamp, smoothstep } = THREE.MathUtils;
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const oval = (x: number, y: number, z: number) => new THREE.SphereGeometry(1, 10, 7).scale(x, y, z);

/** The two story looks share the same hand frame in both views. The missing texture is part of Bram's story. */
function tool(item: AxeId): THREE.BufferGeometry {
  const bram = item === 'bram', top = bram ? .51 : .35, bottom = bram ? -.16 : -.12;
  const wood = bram ? 0x98663c : 0xbf3225, light = bram ? 0xbe8b54 : 0xe7603b;
  const parts: Part[] = [
    part(new THREE.CylinderGeometry(.025, .022, top - bottom, 9), wood, [0, (top + bottom) / 2, 0]),
    part(new THREE.CylinderGeometry(.024, .029, .024, 9), light, [0, bottom, 0]),
  ];
  for (let i = 0; i < 9; i++) {
    const a = i * 2 * Math.PI / 9;
    const h = (top - .21) * (.6 + .4 * Math.sin(3 * a + 1));
    parts.push(part(box(.004, h, .001), i % 2 ? light : bram ? 0x795437 : 0x973124,
      [.023 * Math.sin(a), .1 + h / 2, .023 * Math.cos(a)], [0, a, 0]));
  }
  for (let i = -4; i <= 4; i++) {
    parts.push(part(new THREE.CylinderGeometry(.025, .026, .021, 10), i % 2 ? 0x49382c : 0x594336, [0, i * .021, 0], [0, 0, .07]));
  }
  for (const y of [-.097, .097, top - .077]) {
    parts.push(part(new THREE.CylinderGeometry(.026, .026, .009, 10), bram ? 0xb48852 : 0xe7be78, [0, y, 0]));
  }
  if (bram) {
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      parts.push(part(box(.117, .069, .053), x === y ? 0xff5cb4 : 0x111114, [x * .0585, top + y * .0345, 0]));
    }
    parts.push(part(box(.009, .138, .046), 0xd991b7, [.12, top, 0]));
  } else {
    parts.push(
      part(box(.17, .083, .046), 0x899298, [.031, top, 0]),
      part(box(.105, .015, .048), 0xc3cfd0, [.053, top + .046, 0]),
      part(box(.093, .014, .045), 0x576976, [.068, top - .042, 0]),
      part(box(.022, .12, .045), 0xdce4e0, [.119, top, 0], [0, 0, .06]),
      part(box(.047, .093, .055), 0xb93123, [-.025, top, 0]),
      part(new THREE.CylinderGeometry(.009, .009, .059, 8), 0xc8bb9c, [-.025, top, 0], [Math.PI / 2, 0, 0]),
    );
  }
  return mergeParts(parts);
}

/** Fingers and thumb wrap the grip. The sleeve has its own pivot so the wrist stays connected through the arc. */
function fist(): THREE.BufferGeometry {
  const skin = PLAYER_PALETTE.skin;
  const parts = [
    part(oval(.061, .067, .041), skin, [-.024, -.002, .035]),
    part(oval(.046, .052, .044), 0xb78059, [-.069, -.013, .027]),
  ];
  for (let i = 0; i < 4; i++) {
    const y = .043 - i * .029, size = 1 - .055 * i;
    parts.push(
      part(oval(.021, .0155, .041 * size), skin, [.034, y, .008], [.055, .12, -.08]),
      part(oval(.035 * size, .014, .016), i === 3 ? 0xb78059 : 0xc99570, [.007, y, -.031], [0, .21, -.04]),
    );
  }
  parts.push(
    part(oval(.034, .028, .034), skin, [-.035, .035, -.017]),
    part(oval(.043, .02, .02), 0xd6a67c, [-.005, .031, -.051], [0, .05, -.56]),
    part(oval(.011, .009, .003), 0xe4b890, [.019, .017, -.068], [0, .1, -.56]),
  );
  return mergeParts(parts);
}

function sleeve(): THREE.BufferGeometry {
  const parts = [
    part(new THREE.CylinderGeometry(.096, .061, .79, 12), PLAYER_PALETTE.shirt, [0, .605, 0]),
    part(new THREE.CylinderGeometry(.045, .039, .17, 12), PLAYER_PALETTE.skin, [0, .063, 0]),
    part(new THREE.CylinderGeometry(.067, .056, .115, 12), 0x617483, [0, .19, 0]),
  ];
  for (const y of [.14, .238, .31]) {
    parts.push(part(new THREE.CylinderGeometry(.069, .067, .016, 12), 0x344351, [0, y, 0]));
  }
  return mergeParts(parts);
}

/** One world-space tool. In the chase it follows the hand bone. At the eye it moves in a short, scaled
 * camera space inside the player's clearance, still lit and depth-tested with the rest of the scene. */
export class LiftHand {
  readonly root = new THREE.Group();
  private readonly material = partsMaterial();
  private readonly models = { bram: tool('bram'), cass: tool('cass') };
  private readonly item = new THREE.Mesh(this.models.bram, this.material);
  private readonly palm = new THREE.Mesh(fist(), this.material);
  private readonly arm = new THREE.Mesh(sleeve(), this.material);
  private readonly target = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly start = new THREE.Quaternion();
  private readonly frame = new THREE.Matrix4();

  constructor(scene: THREE.Scene) {
    this.root.name = 'liftHand';
    this.item.name = 'heldStoryTool';
    this.root.visible = false;
    this.root.add(this.item, this.palm, this.arm);
    scene.add(this.root);
  }

  show(held: AxeId | null, action: LiftAction | null, t: number, camera: THREE.PerspectiveCamera,
    body: Pick<PlayerFigure, 'liftMatrix'> | null, stride: number, reduced: boolean): void {
    const { root, item, palm, arm } = this;
    root.visible = held !== null;
    if (!held) return;
    item.geometry = this.models[held];
    arm.visible = palm.visible = !body;
    const taking = action === 'take' && !reduced && t < .32;
    if (body) {
      root.position.set(0, 0, 0);
      root.quaternion.identity();
      root.scale.setScalar(1);
      if (!body.liftMatrix(this.frame)) { root.visible = false; return; }
      this.frame.decompose(item.position, item.quaternion, item.scale);
      if (taking) this.fromSource(held, t, false);
    } else {
      root.position.copy(camera.position);
      root.quaternion.copy(camera.quaternion);
      root.scale.setScalar(nearScale);
      item.scale.setScalar(1);
      this.eye(held, action, t, camera, reduced ? 0 : stride, reduced);
      const reach = taking ? this.fromSource(held, t, true) : 0;
      palm.position.copy(item.position);
      palm.quaternion.copy(item.quaternion);
      // Reach up from below, closing on the grip before the item moves away from its support.
      if (taking) palm.position.y -= 1.35 * (1 - smoothstep(t, 0, .13));
      arm.position.set(-.069, -.013, .027).applyQuaternion(palm.quaternion).add(palm.position);
      // The elbow moves out and forward with the hand, keeping the sleeve below the centre of the view.
      const delta = this.offset.set(.51 + .49 * reach, -.5 - .85 * reach, -.12 - .62 * reach).sub(arm.position);
      arm.scale.y = delta.length();
      arm.quaternion.setFromUnitVectors(Y, delta.normalize());
    }
  }

  private eye(held: AxeId, action: LiftAction | null, t: number, camera: THREE.PerspectiveCamera, stride: number, reduced: boolean): void {
    const { item, target, offset } = this, bram = held === 'bram';
    const lift = action === 'take' ? 1 - smoothstep(t, .33, LIFT_DURATION) : 0;
    const swing = action !== null && action !== 'take';
    const land = swing ? smoothstep(t, .095, LIFT_CONTACT) : 0;
    const wind = swing ? smoothstep(t, 0, .095) * (1 - land) : 0;
    const bounce = action === 'blocked' ? .45 : .16;
    const hit = land * (1 - smoothstep(t, .25, LIFT_DURATION))
      * (1 - bounce * smoothstep(t, LIFT_CONTACT, .32) * (1 - smoothstep(t, .32, .47)));
    const span = clamp(camera.aspect / 1.78, .32, 1);
    const amount = reduced ? .3 : 1;
    const tilt = bram ? -.24 : -.16;
    item.rotation.set(.09 - .2 * hit * amount, 2.23 + (.25 * lift + .16 * wind - .16 * hit) * amount,
      tilt + (.53 * wind - .12 * lift - (1.18 + tilt) * hit) * amount, 'YXZ');
    item.position.set((.56 + .075 * wind - .15 * lift * amount) * span,
      (bram ? -.376 : -.333) + (.09 * wind + .072 * lift) * amount + .012 * stride, -.75 + .009 * stride);
    if (hit <= 0) return;
    // Project the actual contact onto the foreground plane. Looking away never pulls an arm across the screen.
    const glass = action === 'glass', at = glass ? CASE_SPOT : CHAIN_AT;
    target.set(at.x, glass ? 1.3 : .6, at.z).sub(camera.position).applyQuaternion(this.inverse.copy(camera.quaternion).invert());
    if (action === 'work' || target.z > -.1) target.set(0, -.12, -1);
    target.multiplyScalar(1.08 / -target.z);
    target.x = clamp(target.x, -.4 * span, .38 * span);
    target.y = clamp(target.y, -.36, .27);
    offset.set(bram ? .12 : .13, bram ? .51 : .35, 0).applyQuaternion(item.quaternion);
    item.position.lerp(target.sub(offset), hit * amount);
  }

  /** For a pickup, the same prop leaves the block/case, then stays locked to the grip. */
  private fromSource(held: AxeId, t: number, eye: boolean): number {
    const bram = held === 'bram', at = bram ? AXE_SPOT : CASE_SPOT, { root, item, target, start } = this;
    target.set(at.x - (bram ? .21 : 0), bram ? .937 : 1.17, at.z);
    start.setFromEuler(bram ? BLOCK_ROTATION : CASE_ROTATION);
    if (eye) {
      const q = this.inverse.copy(root.quaternion).invert();
      target.sub(root.position).applyQuaternion(q).divideScalar(nearScale);
      start.premultiply(q);
    }
    const f = 1 - smoothstep(t, eye ? .12 : .07, eye ? .32 : LIFT_CONTACT);
    item.position.lerp(target, f);
    item.quaternion.slerp(start, f);
    // Match the source's projection at the smaller foreground scale. Enlarging the wrist or sleeve
    // as the hand reaches out would make the near end of the sleeve cover much of the screen.
    if (eye) item.position.divideScalar(1 + (1 / nearScale - 1) * f);
    return f;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.models.bram.dispose();
    this.models.cass.dispose();
    this.palm.geometry.dispose();
    this.arm.geometry.dispose();
    this.material.dispose();
  }
}

const BLOCK_ROTATION = new THREE.Euler(0, 0, -Math.PI + .55);
const CASE_ROTATION = new THREE.Euler(0, Math.PI, 0);
