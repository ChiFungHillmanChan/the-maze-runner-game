import * as THREE from 'three';
import { BASE_PROPS, footprint, roomAt } from '../../core/baseLayout';
import { worldToCell } from '../../core/grid';
import { FLOOR_Y } from '../../core/houseForm';
import { isYard } from '../../core/sectors';
import type { Feet } from '../footfall';

const hatch = footprint(BASE_PROPS.find(p => p.kind === 'cage')!);

/** One soft pool per body and a tighter one per planted foot, all tiers, one draw. */
export class ContactShadows {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly strength: THREE.InstancedBufferAttribute;
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

  constructor(figures: number) {
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(3 * figures), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aStrength', this.strength);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: `
        attribute float aStrength;
        varying vec3 vContact;
        void main() {
          vContact = vec3(position.xz, aStrength);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec3 vContact;
        void main() {
          float falloff = max(0., 1. - dot(vContact.xy, vContact.xy));
          gl_FragColor = vec4(0., 0., 0., vContact.z * falloff * falloff);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, 3 * figures);
    this.mesh.name = 'figureContacts';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; // Only figures already in view are submitted.
    this.begin();
  }

  begin(): void {
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  addFigure(root: THREE.Object3D, feet: Feet, opacity: number): void {
    const { x, y, z } = root.position;
    if (opacity <= 0 || Math.abs(y) > 0.03) return;
    const cell = worldToCell(x, z);
    if (cell < 0 || (x > hatch.minX - 0.5 && x < hatch.maxX + 0.5 && z > hatch.minZ - 0.5 && z < hatch.maxZ + 0.5)) return;
    // Ground, yard paths and raised interior floors. Leave elevated platforms to the sun shadow.
    const inside = roomAt(x, z) >= 0;
    const floor = inside ? FLOOR_Y + 0.004 : isYard(cell) ? 0.009 : 0.004;
    const strength = opacity * (inside ? 1 : 0.68);
    const yaw = root.rotation.y;
    this.ellipse(x, floor, z, yaw, 0.54, 0.42, strength * 0.28);
    for (let i = 0; i < feet.length; i++) {
      const foot = feet[i];
      if (!foot) continue;
      const at = foot.getWorldPosition(this.at);
      // The rig's local +Y runs from heel to toe. Move the contact from
      // the ankle to the centre of the sole, even while the hips turn.
      const m = foot.matrixWorld.elements, dx = m[4], dz = m[6];
      const flat = dx * dx + dz * dz > 0.001;
      const heading = flat ? Math.atan2(dx, dz) : yaw;
      const height = at.y + (flat ? 0.09 * m[5] : 0);
      const weight = 1 - THREE.MathUtils.smoothstep(height, 0.03, 0.27);
      if (weight > 0) this.ellipse(at.x + dx * 0.09, floor, at.z + dz * 0.09, heading,
        0.115 + 0.045 * (1 - weight), 0.215, strength * weight * 0.68);
    }
  }

  private ellipse(x: number, y: number, z: number, yaw: number, rx: number, rz: number, strength: number): void {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, this.matrix.makeRotationY(yaw).scale(this.size.set(rx, 1, rz)).setPosition(x, y, z));
    this.strength.setX(i, strength);
  }

  end(): void {
    if (!this.mesh.count) return;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = this.strength.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
