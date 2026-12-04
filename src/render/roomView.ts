import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PlacedItem } from '../core/keep';
import type { EndingId } from '../story/ids';
import { SHELF_BOARDS, SHELF_DEPTH, SHELF_THICK, cellToWorld, spotOf } from '../story/room';
import { Shape } from './grey/shape';

// Your room, drawn (beta stage 13, spec §13, §17.13): the shelter's four shelves, the keepsakes found standing on them,
// the logs put down on its floor, and a keepsake's close-up. Small models of a few primitives each, coloured per
// vertex, merged: the boards and the still keepsakes are one mesh, the two that move (the frozen log shakes, the piece of
// wall floats) one each, the logs one. The close-up is the keepsake again, in front of the camera over a dim shell
// drawn after everything else, turning. All of it is one group, 'room'; the houses' baked mesh is not touched.

const WOOD = 0x8a6a48, WOOD_DARK = 0x5e4630, STONE = 0x9a948a, STONE_DARK = 0x6e6a62, PAPER = 0xefe6d2, GREY_PLATE = 0x8b8b86;
const PLATE_LIGHT = 0xc9c6bd, INK = 0x2b2b30;

/** Each keepsake as a few primitives on its own origin (its foot at y 0, its front toward +z), about 0.25 m across. */
function keepsakeShape(id: EndingId, s: Shape): Shape {
  switch (id) {
    case 'nowall': return s.box(0, 0, 0, 0.22, 0.15, 0.12, STONE).box(0, 0.07, 0.061, 0.22, 0.012, 0.002, STONE_DARK).box(0.03, 0, 0.061, 0.012, 0.07, 0.002, STONE_DARK);
    case 'sunset': return s.box(0, 0, 0, 0.19, 0.14, 0.015, WOOD_DARK, { rx: -0.2 }).box(0, 0.014, 0.012, 0.16, 0.11, 0.004, 0xf0a060, { rx: -0.2 }).ball(0, 0.05, 0.01, 0.025, 0xffe1a0, 0.6);
    case 'crash': return s.cyl(0, 0.06, 0, 0.055, 0.06, 0.24, 0x6b4a2e, 'x').cyl(0.121, 0.06, 0, 0.05, 0.05, 0.004, 0xd9c4a0, 'x').cyl(-0.121, 0.06, 0, 0.05, 0.05, 0.004, 0xd9c4a0, 'x');
    case 'write': return s.box(0.02, 0, -0.02, 0.13, 0.17, 0.004, PAPER, { rx: -0.15 }).box(0, 0, 0.02, 0.18, 0.05, 0.012, GREY_PLATE);
    case 'swap': return s.cyl(0, 0, 0, 0.045, 0.04, 0.1, 0xe8e4da).box(0.055, 0.025, 0, 0.02, 0.05, 0.012, 0xe8e4da).box(0, 0.002, 0.041, 0.04, 0.012, 0.002, 0xff5cb4);
    case 'double': return s.box(0, 0, 0, 0.2, 0.06, 0.014, GREY_PLATE, { rx: -0.3 }).box(-0.02, 0.018, 0.009, 0.12, 0.022, 0.002, INK, { rx: -0.3 });
    case 'bin': return s.cyl(0, 0, 0, 0.065, 0.05, 0.13, 0x7f8fa6, 'y', 12).ball(0.01, 0.145, 0, 0.03, PAPER);
    case 'out': return s.box(0, 0, 0, 0.19, 0.02, 0.19, 0xb4b6ba).box(0, 0.02, 0, 0.19, 0.002, 0.006, 0xa0a2a7).box(0, 0.02, 0, 0.006, 0.002, 0.19, 0xa0a2a7);
    case 'stay': return s.box(0, 0, 0, 0.13, 0.13, 0.13, 0xbfe8ff);
    case 'first': return s.box(0, 0, 0, 0.13, 0.013, 0.13, 0x2a2a35).box(0, 0.013, 0.02, 0.09, 0.002, 0.06, PAPER).box(0, 0.013, -0.045, 0.06, 0.002, 0.035, 0x9aa0aa);
    case 'white': return s.box(0, 0, 0, 0.15, 0.2, 0.004, 0xfbfbf8, { rx: -0.2 });
    case 'ship': return s.box(0, 0, 0, 0.16, 0.2, 0.045, 0x4a6fa5).box(0, 0.15, 0.023, 0.16, 0.03, 0.002, PAPER).ball(-0.035, 0.08, 0.024, 0.018, 0xf2c48d, 0.4).ball(0.035, 0.08, 0.024, 0.018, 0xf2c48d, 0.4);
    case 'all': return s.box(0, 0.012, 0, 0.17, 0.004, 0.13, PAPER).cyl(0, 0.025, -0.07, 0.025, 0.025, 0.2, 0xd9c9a4, 'x').cyl(0, 0.025, 0.07, 0.025, 0.025, 0.2, 0xd9c9a4, 'x');
    case 'coop': return s.box(0, 0.08, 0, 0.13, 0.02, 0.13, 0x3a3f4a).box(0, 0.1, -0.058, 0.13, 0.13, 0.016, 0x3a3f4a).cyl(0, 0, 0, 0.008, 0.008, 0.08, 0x23262c).box(0, 0, 0, 0.12, 0.008, 0.012, 0x23262c).box(0, 0, 0, 0.012, 0.008, 0.12, 0x23262c);
    case 'strike': return s.ball(0, 0.035, 0, 0.06, 0x232323, 0.6).ball(0.04, 0.03, 0.02, 0.035, 0x2e2a28, 0.6);
    case 'clear': return s.box(0, 0, 0, 0.2, 0.06, 0.014, PLATE_LIGHT, { rx: -0.3 });
    case 'idle': return s.cyl(0, 0.07, 0, 0.055, 0.055, 0.035, 0xb84a3a, 'z', 14).cyl(0, 0.07, 0.018, 0.045, 0.045, 0.002, 0xf4ecdc, 'z', 14).ball(-0.04, 0.125, 0, 0.022, 0xc9a24a).ball(0.04, 0.125, 0, 0.022, 0xc9a24a).box(-0.03, 0, 0, 0.012, 0.025, 0.012, INK).box(0.03, 0, 0, 0.012, 0.025, 0.012, INK);
    case 'axed': return s.box(0, 0, 0, 0.2, 0.14, 0.02, 0xd8b36a, { rx: -0.2 }).box(-0.05, 0.13, -0.025, 0.08, 0.025, 0.02, 0xc79f57, { rx: -0.2 });
    case 'scare': return s.box(0, 0, 0, 0.17, 0.004, 0.11, PAPER).box(0, 0.004, 0, 0.16, 0.002, 0.008, 0xc23b3b, { ry: 0.12 });
    case 'dc': return s.box(0, 0, 0, 0.14, 0.1, 0.08, STONE).box(0, 0.05, 0.041, 0.14, 0.01, 0.002, STONE_DARK).box(0, -0.06, 0, 0.1, 0.002, 0.06, 0x2b2b2b);
  }
}

/** Keepsake `id`'s geometry on its own origin; shaded: its light baked in (the close-up, drawn unlit), else plain (the shelf, lit). */
export function keepsakeGeometry(id: EndingId, shaded: boolean): THREE.BufferGeometry {
  const s = new Shape();
  s.shaded = shaded;
  return keepsakeShape(id, s).build();
}

/** The two keepsakes that move on the shelf: the frozen log shakes, the piece of wall floats. */
const MOVING: ReadonlySet<EndingId> = new Set(['crash', 'dc']);
/** The dc piece floats this high over its spot, and bobs this much. */
const FLOAT_Y = 0.07, BOB = 0.015;
/** A placed log: its length and radius. */
const LOG_LEN = 0.9, LOG_R = 0.11;
/** The close-up: its keepsake this far before the camera, at this size, over a dim shell this big. */
const CLOSE_AT = 0.7, CLOSE_SCALE = 1.6, SHELL_R = 0.5, SHELL_DIM = 0.72, TURN_SPEED = 0.6;

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1);
const Y = new THREE.Vector3(0, 1, 0), E = new THREE.Euler();

export class RoomView {
  private readonly group = new THREE.Group();
  private readonly lit = new THREE.MeshLambertMaterial({ vertexColors: true });
  /** The close-up's: unlit (its light baked in), and transparent only so it is drawn after the dim shell (renderOrder). */
  private readonly glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 1 });
  private still: THREE.Mesh | null = null;
  private readonly moving: { id: EndingId; mesh: THREE.Mesh }[] = [];
  private logs: THREE.Mesh | null = null;
  private close: { mesh: THREE.Mesh; shell: THREE.Mesh; turn: number } | null = null;
  private shelfKey = '';
  private placedKey = '';

  constructor(private readonly parent: THREE.Object3D) {
    this.group.name = 'room';
    parent.add(this.group);
  }

  /** The keepsakes on the shelves: rebuilt only when the shelf changes. */
  setShelf(shelf: readonly EndingId[]): void {
    const key = shelf.join();
    if (key === this.shelfKey && this.still) return;
    this.shelfKey = key;
    this.clearShelf();
    const parts: THREE.BufferGeometry[] = [];
    for (const b of SHELF_BOARDS) {
      const g = new Shape();
      g.shaded = false;
      g.box(0, -SHELF_THICK, 0, b.length, SHELF_THICK, SHELF_DEPTH, WOOD);
      for (const end of [-1, 1]) g.box(end * (b.length / 2 - 0.08), -SHELF_THICK - 0.12, -SHELF_DEPTH / 2 + 0.02, 0.03, 0.12, 0.04, WOOD_DARK);
      parts.push(g.build().applyMatrix4(M.compose(P.set(b.x, b.y + SHELF_THICK, b.z), Q.setFromAxisAngle(Y, b.ry), S1)));
    }
    for (const id of shelf) {
      const s = spotOf(id);
      if (MOVING.has(id)) {
        const mesh = new THREE.Mesh(keepsakeGeometry(id, false), this.lit);
        mesh.position.set(s.x, s.y + (id === 'dc' ? FLOAT_Y : 0), s.z);
        mesh.rotation.y = s.ry;
        mesh.castShadow = true;
        this.group.add(mesh);
        this.moving.push({ id, mesh });
        continue;
      }
      parts.push(keepsakeGeometry(id, false).applyMatrix4(M.compose(P.set(s.x, s.y, s.z), Q.setFromAxisAngle(Y, s.ry), S1)));
    }
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    this.still = new THREE.Mesh(merged ?? new THREE.BufferGeometry(), this.lit);
    this.still.castShadow = this.still.receiveShadow = true;
    this.group.add(this.still);
  }

  /** The logs put down in the room: rebuilt only when they change. */
  setPlaced(placed: readonly PlacedItem[]): void {
    const key = placed.map((p) => `${p.item}:${p.gx},${p.gz},${p.turn}`).join(';');
    if (key === this.placedKey) return;
    this.placedKey = key;
    if (this.logs) {
      this.group.remove(this.logs);
      this.logs.geometry.dispose();
      this.logs = null;
    }
    if (placed.length === 0) return;
    const parts = placed.map((p) => {
      const g = new Shape();
      g.shaded = false;
      g.cyl(0, LOG_R, 0, LOG_R, LOG_R * 1.05, LOG_LEN, 0x6b4a2e, 'x', 9);
      g.cyl(LOG_LEN / 2 + 0.002, LOG_R, 0, LOG_R * 0.92, LOG_R * 0.92, 0.004, 0xcfb48a, 'x', 9);
      g.cyl(-LOG_LEN / 2 - 0.002, LOG_R, 0, LOG_R * 0.92, LOG_R * 0.92, 0.004, 0xcfb48a, 'x', 9);
      const w = cellToWorld(p.gx, p.gz);
      return g.build().applyMatrix4(M.compose(P.set(w.x, 0.04, w.z), Q.setFromAxisAngle(Y, -p.turn * (Math.PI / 2)), S1));
    });
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    this.logs = new THREE.Mesh(merged ?? new THREE.BufferGeometry(), this.lit);
    this.logs.castShadow = this.logs.receiveShadow = true;
    this.group.add(this.logs);
  }

  /** The close-up of keepsake `id` (null puts it away): the keepsake before the camera over a dim shell, turning. */
  closeUp(id: EndingId | null): void {
    if (this.close) {
      this.group.remove(this.close.mesh, this.close.shell);
      this.close.mesh.geometry.dispose();
      this.close.shell.geometry.dispose();
      (this.close.shell.material as THREE.Material).dispose();
      this.close = null;
    }
    if (id === null) return;
    const geo = keepsakeGeometry(id, true);
    geo.computeBoundingBox();
    const c = geo.boundingBox!.getCenter(new THREE.Vector3());
    geo.translate(-c.x, -c.y, -c.z); // turns about its own middle
    const mesh = new THREE.Mesh(geo, this.glow);
    const shellMat = new THREE.MeshBasicMaterial({ color: 0x07080b, transparent: true, opacity: SHELL_DIM, side: THREE.BackSide, depthTest: false, depthWrite: false });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(SHELL_R, 16, 10), shellMat);
    shell.renderOrder = 998;
    mesh.renderOrder = 999;
    shell.frustumCulled = mesh.frustumCulled = false;
    mesh.scale.setScalar(CLOSE_SCALE);
    this.group.add(shell, mesh);
    this.close = { mesh, shell, turn: 0 };
  }

  /** Each drawn frame: the frame's real seconds `dt`, the run's `seconds`; the close-up follows `camera`. */
  frame(camera: THREE.Camera, dt: number, seconds: number): void {
    for (const m of this.moving) {
      if (m.id === 'crash') m.mesh.rotation.z = Math.sin(seconds * 37) * 0.025 * (Math.sin(seconds * 0.9) > 0.6 ? 1 : 0);
      else m.mesh.position.y = spotOf('dc').y + FLOAT_Y + Math.sin(seconds * 1.7) * BOB;
    }
    const c = this.close;
    if (!c) return;
    c.turn += dt * TURN_SPEED;
    camera.updateMatrixWorld();
    const at = P.set(0, 0, -CLOSE_AT).applyMatrix4(camera.matrixWorld);
    c.mesh.position.copy(at);
    c.shell.position.setFromMatrixPosition(camera.matrixWorld);
    c.mesh.quaternion.copy(camera.getWorldQuaternion(Q)).multiply(Q2.setFromEuler(E.set(0.35, c.turn, 0)));
  }

  dispose(): void {
    this.closeUp(null);
    this.clearShelf();
    this.setPlaced([]);
    this.parent.remove(this.group);
    this.lit.dispose();
    this.glow.dispose();
  }

  private clearShelf(): void {
    if (this.still) {
      this.group.remove(this.still);
      this.still.geometry.dispose();
      this.still = null;
    }
    for (const m of this.moving) {
      this.group.remove(m.mesh);
      m.mesh.geometry.dispose();
    }
    this.moving.length = 0;
  }
}

/** The room's look as game/roomSystem is told it (RoomLook): a RoomView under `parent`, its close-up following `camera`. */
export function roomLook(parent: THREE.Object3D, camera: () => THREE.Camera) {
  const v = new RoomView(parent);
  return {
    setShelf: (shelf: readonly EndingId[]) => v.setShelf(shelf),
    setPlaced: (placed: readonly PlacedItem[]) => v.setPlaced(placed),
    closeUp: (id: EndingId | null) => v.closeUp(id),
    frame: (dt: number, seconds: number) => v.frame(camera(), dt, seconds),
    dispose: () => v.dispose(),
  };
}
