import { lang, tr } from '../core/i18n';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { edgeCenter, edgeIsVertical } from '../core/grid';
import type { MazeMeshes, WallRef } from './maze';
import { DEV_PINK, checkerTexture, ringMaterials, type RingLook } from './ringLooks';

// The world's edits as they look (beta stage 08, spec §3.2, §7.1, §10.2, §17): a hole (the wall gone, a ghost of it in
// the missing-texture checker, flickering), a door-tool door (the wall gone, a doorway in the wall's own look with its
// opening outlined in the dev's pink), a sealed shortcut (a plain grey wall where there was none), the pink stretch (the
// outer wall flickering pink), a stretch the dev textured (P2: the stone laid over the white model), and the notes on
// the walls: Juno's, Arlo's and the `// TODO` cell's sign. Rebuilt only when what it shows changes (its key); each
// drawn frame only the flicker moves. Game's world system feeds it (game/worldSystem).

/** A text plate on a wall: its words and where it hangs (the face's centre, facing into the corridor). */
export interface WallPlate {
  text: string;
  x: number;
  z: number;
  yaw: number;
  /** In the dev's pink (the `// TODO` sign), else cream. */
  pink: boolean;
  /** Its middle's height, metres. */
  y: number;
}

/** What the world shows: walls by edge (fixed) and by outer side (core/wallEdits sideKey). */
export interface WorldLookState {
  holes: { edges: readonly number[]; sides: readonly number[] };
  doors: { edges: readonly number[]; sides: readonly number[] };
  seals: readonly number[];
  pink: { sides: readonly number[]; on: boolean };
  /** Wall ids (story/worldSave) the dev textured: `e<edge>`, `b<cell><side>` as sideKeys already split here. */
  textured: { edges: readonly number[]; sides: readonly number[] };
  plates: readonly WallPlate[];
}

/** The doorway the tool cuts: this wide and high, metres. */
export const DOOR_W = 1.6, DOOR_H = 2.6;
/** The pink outline's width, and how far proud of the face it stands. */
const FRAME = 0.08;
const H = CONFIG.WALL_H, LEN = CONFIG.CELL + CONFIG.WALL_T - 0.03, T = CONFIG.WALL_T;
/** A sealed shortcut's wall: plain, a grey the dev's patch has. */
const SEAL_GREY = 0x8c8c90;
const GONE = new THREE.Matrix4().makeScale(0, 0, 0);
const PLATE_H = 0.5, PLATE_PX = 40;

export type MakeCanvas = (w: number, h: number) => HTMLCanvasElement;
const domCanvas: MakeCanvas | null =
  typeof document === 'undefined' ? null : (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** A box of the given size centred at (x, y, 0), with aPart 0 (a wall's face, for the stone's shader). */
function box(w: number, h: number, d: number, x: number, y: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, 0);
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
  return g;
}

/** A wall's shape with the door cut out of it: two jambs and the lintel, from a metre under the floor to the top. */
export function doorwayGeometry(): THREE.BufferGeometry {
  const jw = (LEN - DOOR_W) / 2, jx = DOOR_W / 2 + jw / 2;
  return mergeGeometries([
    box(jw, H + 1, T, -jx, (H - 1) / 2),
    box(jw, H + 1, T, jx, (H - 1) / 2),
    box(DOOR_W, H - DOOR_H, T, 0, (H + DOOR_H) / 2),
  ]);
}

/** How far the pink frame stands proud of each face, and into the opening (beta 15c: never in a plane of the doorway's). */
const PROUD = 0.02;

/**
 * The opening's pink outline on both faces: its two sides and its top, standing a hair proud of each face and a hair
 * into the opening, so none of its faces lies in a plane of the jambs' or the lintel's (they fought for the same pixels).
 */
export function frameGeometry(): THREE.BufferGeometry {
  const d = T + 2 * PROUD, x = DOOR_W / 2 + FRAME / 2 - PROUD, top = DOOR_H - PROUD;
  return mergeGeometries([
    box(FRAME, top, d, -x, top / 2),
    box(FRAME, top, d, x, top / 2),
    box(DOOR_W + 2 * FRAME - 2 * PROUD, FRAME, d, 0, top + FRAME / 2),
  ]);
}

export class WorldLooksView {
  readonly group = new THREE.Group();
  private key = '';
  /** The instances stood down, with the matrix each had. */
  private readonly hidden = new Map<WallRef, THREE.Matrix4>();
  private readonly ghost: THREE.MeshBasicMaterial;
  private readonly pinkMat: THREE.MeshBasicMaterial;
  private readonly sealMat: THREE.MeshStandardMaterial;
  private readonly frameMat: THREE.MeshBasicMaterial;
  private readonly doorGeo = doorwayGeometry();
  private readonly frameGeo = frameGeometry();
  private owned: THREE.Object3D[] = [];
  private pinkOn = false;

  constructor(private readonly maze: MazeMeshes, scene: THREE.Object3D, private readonly makeCanvas: MakeCanvas | null = domCanvas) {
    this.group.name = 'worldLooks';
    this.ghost = new THREE.MeshBasicMaterial({ map: checkerTexture(), transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
    this.pinkMat = new THREE.MeshBasicMaterial({ color: DEV_PINK, transparent: true, opacity: 0.5, depthWrite: false });
    this.sealMat = Object.assign(ringMaterials().missing.clone(), { name: 'worldSeal' });
    this.sealMat.color.setHex(SEAL_GREY);
    this.frameMat = new THREE.MeshBasicMaterial({ color: DEV_PINK });
    scene.add(this.group);
  }

  /** The key a state is drawn under: it changes only when what is drawn does. */
  static keyOf(s: WorldLookState): string {
    const j = (a: readonly number[]): string => a.join(',');
    return [j(s.holes.edges), j(s.holes.sides), j(s.doors.edges), j(s.doors.sides), j(s.seals), j(s.pink.sides), s.pink.on ? 1 : 0,
      j(s.textured.edges), j(s.textured.sides), s.plates.map((p) => p.text).join('|')].join(';');
  }

  /** Shows `s` (rebuilt when its key is new); `seconds` drives the flicker. */
  update(s: WorldLookState, seconds: number): void {
    const key = WorldLooksView.keyOf(s);
    if (key !== this.key) this.build(s, key);
    // The flicker: the ghosts breathe; the pink stretch stutters on and off, a broken light's way.
    this.ghost.opacity = 0.3 + 0.15 * Math.sin(seconds * 7);
    const stutter = Math.sin(seconds * 13) + Math.sin(seconds * 3.1) > 0.4;
    this.pinkMat.opacity = this.pinkOn ? (stutter ? 0.55 : 0.12) : 0;
  }

  private ref(edge: number | null, side: number | null): WallRef | undefined {
    return edge !== null ? this.maze.walls.edge.get(edge) : this.maze.walls.side.get(side!);
  }

  private hide(r: WallRef): void {
    if (this.hidden.has(r)) return;
    const was = new THREE.Matrix4();
    r.mesh.getMatrixAt(r.index, was);
    this.hidden.set(r, was);
    r.mesh.setMatrixAt(r.index, GONE);
    r.mesh.instanceMatrix.needsUpdate = true;
  }

  private restoreAll(): void {
    for (const [r, m] of this.hidden) {
      r.mesh.setMatrixAt(r.index, m);
      r.mesh.instanceMatrix.needsUpdate = true;
    }
    this.hidden.clear();
  }

  /** `mat`'s instances of `geo` at each matrix, tinted `tint` (white with none); nothing for none. */
  private instances(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: readonly THREE.Matrix4[], name: string, tint?: THREE.Color): void {
    if (matrices.length === 0) return;
    const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
    mesh.name = name;
    matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (tint) mesh.setColorAt(i, tint);
    });
    mesh.castShadow = mesh.receiveShadow = !(mat as THREE.MeshBasicMaterial).transparent;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    this.owned.push(mesh);
  }

  private lookMaterial(look: RingLook): THREE.Material {
    const m = ringMaterials();
    return look === 'stone' ? this.maze.walls.look.materials.wall : look === 'missing' ? m.missing : look === 'checker' ? m.checker : m.white;
  }

  private build(s: WorldLookState, key: string): void {
    this.key = key;
    this.restoreAll();
    this.clearOwned();
    const refs = (edges: readonly number[], sides: readonly number[]): WallRef[] => [
      ...edges.map((e) => this.ref(e, null)), ...sides.map((k) => this.ref(null, k)),
    ].filter((r): r is WallRef => r !== undefined);

    // P2: the stone laid over a textured stretch, tinted as the look tints a grey wall.
    const textured = refs(s.textured.edges, s.textured.sides);
    for (const r of textured) this.hide(r);
    const stone = this.maze.walls.look;
    this.instances(this.maze.walls.geo, stone.materials.wall, textured.map((r) => r.matrix), 'worldTextured', stone.materials.tint(0x8a8680, new THREE.Color()));

    const holes = refs(s.holes.edges, s.holes.sides);
    for (const r of holes) this.hide(r);
    this.instances(this.maze.walls.geo, this.ghost, holes.map((r) => r.matrix), 'worldHoles');

    // A door stands in its wall's own look; a hole over it wins.
    const doors = refs(s.doors.edges, s.doors.sides).filter((r) => !holes.includes(r));
    const byLook = new Map<RingLook, WallRef[]>();
    for (const r of doors) {
      this.hide(r);
      const lk = textured.includes(r) ? 'stone' : r.look;
      byLook.set(lk, [...(byLook.get(lk) ?? []), r]);
    }
    for (const [lk, rs] of byLook) this.instances(this.doorGeo, this.lookMaterial(lk), rs.map((r) => r.matrix), `worldDoors.${lk}`);
    this.instances(this.frameGeo, this.frameMat, doors.map((r) => r.matrix), 'worldDoorFrames');

    // A seal: a wall where the maze had none, placed as the static walls are on its edge.
    const sealM = s.seals.map((e) => sealMatrix(e));
    this.instances(this.maze.walls.geo, this.sealMat, sealM, 'worldSeals');

    // The pink stretch: a pink skin a hair over each of its walls, flickering while it is on.
    this.pinkOn = s.pink.on;
    const grow = new THREE.Matrix4().makeScale(1.002, 1.002, 1.08);
    // Made only while it shows: a run that never sees it compiles nothing for it.
    if (s.pink.on) this.instances(this.maze.walls.geo, this.pinkMat, refs([], s.pink.sides).map((r) => r.matrix.clone().multiply(grow)), 'worldPink');

    this.plates(s.plates);
  }

  private plates(plates: readonly WallPlate[]): void {
    if (!this.makeCanvas || plates.length === 0) return;
    for (const p of plates) {
      const canvas = this.makeCanvas(512, 64), g = canvas.getContext('2d');
      if (!g) continue;
      g.font = `${PLATE_PX}px ui-monospace, Menlo, Consolas, ${lang() === 'zh-Hans' ? '"PingFang SC", "Microsoft YaHei"' : '"PingFang TC", "Microsoft JhengHei"'}, monospace`;
      const text = tr(p.text); // painted once, in the language on when the plates go up
      const w = Math.min(512, Math.ceil(g.measureText(text).width) + 24);
      g.fillStyle = 'rgba(10, 10, 12, 0.85)';
      g.fillRect(0, 0, w, 64);
      g.fillStyle = p.pink ? '#ff5cb4' : '#efe6cf';
      g.textBaseline = 'middle';
      g.fillText(text, 12, 32);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.repeat.set(w / 512, 1);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry((PLATE_H * w) / 64, PLATE_H), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      // Off the face toward the corridor (the plate's yaw faces it: three's planes face +z, turned by yaw); the sign
      // stands clear of the old exit door's frame.
      const off = p.pink ? 0.8 : 0.04; // the exit frame's lintel stands 0.7 m out
      mesh.position.set(p.x + Math.sin(p.yaw) * off, p.y, p.z + Math.cos(p.yaw) * off);
      mesh.rotation.y = p.yaw;
      mesh.name = 'worldPlate';
      this.group.add(mesh);
      this.owned.push(mesh);
    }
  }

  private clearOwned(): void {
    for (const o of this.owned) {
      this.group.remove(o);
      if (o instanceof THREE.InstancedMesh) o.dispose();
      else if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.dispose();
      }
    }
    this.owned = [];
  }

  /** The meshes it made (for tests and the shots). */
  get made(): readonly THREE.Object3D[] {
    return this.owned;
  }

  dispose(): void {
    this.restoreAll();
    this.clearOwned();
    this.group.removeFromParent();
    for (const m of [this.ghost, this.pinkMat, this.sealMat, this.frameMat]) m.dispose();
    this.ghost.map?.dispose();
    this.doorGeo.dispose();
    this.frameGeo.dispose();
  }
}

/** The matrix a static wall on edge `e` stands at: its centre, turned along its line. */
function sealMatrix(e: number): THREE.Matrix4 {
  const c = edgeCenter(e), turn = edgeIsVertical(e) ? Math.PI / 2 : 0;
  return new THREE.Matrix4().makeRotationY(turn).setPosition(c.x, 0, c.z);
}
