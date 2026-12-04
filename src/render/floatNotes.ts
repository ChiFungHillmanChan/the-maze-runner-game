import { lang, tr } from '../core/i18n';
import * as THREE from 'three';
import type { FloatNote } from '../story/floatNotes';

// The floating dev notes (beta spec §9.4, script S11), drawn: each a strip of mono text on near-black hung in the air
// where story/floatNotes puts it, facing the base's centre, and read right from behind as well (a back face of its own). All of them are one mesh, one draw, on one canvas atlas,
// made the first time they are shown (you first stand on a top) and remade only when the notes change (the bench's
// note comes, The First Game's): a run that never climbs makes nothing. No fog on them: they are the dev's layer, not
// the world's. Hidden whenever you are not on a top.

/** The dev's layer: cream mono on near-black, the pink for the pink stretch's note. */
const CREAM = '#efe6cf', PINK = '#ff5cb4', BACK = 'rgba(10, 10, 12, 0.78)';
/** The atlas: one row a note. */
const ATLAS_W = 1024, ROW_H = 48, FONT_PX = 30, PAD = 12;
/** A note's height in the air, metres; its width follows its text. */
export const NOTE_H = 2.4;

export type MakeCanvas = (w: number, h: number) => HTMLCanvasElement;
/** The page's canvas; none without a page (a headless run): then no note is ever made. */
const domCanvas: MakeCanvas | null =
  typeof document === 'undefined' ? null : (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

export class FloatNotesView {
  private mesh: THREE.Mesh | null = null;
  private key = '';

  constructor(private readonly scene: THREE.Object3D, private readonly makeCanvas: MakeCanvas | null = domCanvas) {}

  /** The mesh, once made (for tests and the shots). */
  get object(): THREE.Mesh | null {
    return this.mesh;
  }

  /**
   * Shows the notes (`notes`, read only when `key` is new: the notes change only with it) while `visible`, and hides
   * them otherwise. Hidden, nothing is made.
   */
  update(visible: boolean, key: string, notes: () => readonly FloatNote[]): void {
    if (!visible || !this.makeCanvas) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (!this.mesh || key !== this.key) this.build(notes(), key);
    this.mesh!.visible = true;
  }

  private build(notes: readonly FloatNote[], key: string): void {
    this.dispose();
    this.key = key;
    const canvas = this.makeCanvas!(ATLAS_W, Math.max(1, notes.length) * ROW_H);
    const g = canvas.getContext('2d')!;
    g.font = `${FONT_PX}px ui-monospace, Menlo, Consolas, ${lang() === 'zh-Hans' ? '"PingFang SC", "Microsoft YaHei"' : '"PingFang TC", "Microsoft JhengHei"'}, monospace`;
    g.textBaseline = 'middle';
    const pos: number[] = [], uv: number[] = [], H = canvas.height;
    notes.forEach((n, row) => {
      const text = tr(n.text); // painted once, in the language on when the notes are built
      const w = Math.min(ATLAS_W, Math.ceil(g.measureText(text).width) + PAD * 2), top = row * ROW_H;
      g.fillStyle = BACK;
      g.fillRect(0, top, w, ROW_H);
      g.fillStyle = n.pink ? PINK : CREAM;
      g.fillText(text, PAD, top + ROW_H / 2);
      // Facing the centre: its normal toward (0, 0), or south over the centre itself.
      const d = Math.hypot(n.x, n.z), nx = d > 1 ? -n.x / d : 0, nz = d > 1 ? -n.z / d : 1;
      const rx = nz, rz = -nx, hw = (NOTE_H * (w / ROW_H)) / 2, hh = NOTE_H / 2;
      const u1 = w / ATLAS_W, v0 = 1 - (top + ROW_H) / H, v1 = 1 - top / H;
      const corner = (sx: number, sy: number): void => void pos.push(n.x + rx * hw * sx, n.y + hh * sy, n.z + rz * hw * sx);
      // Two triangles: bottom-left, bottom-right, top-right; bottom-left, top-right, top-left. Front: facing the centre.
      corner(-1, -1); corner(1, -1); corner(1, 1); corner(-1, -1); corner(1, 1); corner(-1, 1);
      // Back: the same quad wound the other way with its left and right swapped, so its text reads left to right from
      // behind too. One double-sided quad read mirrored there (the final picture pass: a note over a wall top read
      // "deeS" from the side away from the centre).
      corner(1, -1); corner(-1, -1); corner(-1, 1); corner(1, -1); corner(-1, 1); corner(1, 1);
      for (let side = 0; side < 2; side++) uv.push(0, v0, u1, v0, u1, v1, 0, v0, u1, v1, 0, v1);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, toneMapped: false });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'floatNotes';
    this.mesh.frustumCulled = false; // spread over the whole maze: one sphere round them all culls nothing anyway
    this.mesh.renderOrder = 10;
    this.scene.add(this.mesh);
  }

  dispose(): void {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.map?.dispose();
    mat.dispose();
    this.mesh = null;
  }
}
