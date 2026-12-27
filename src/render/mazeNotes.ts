import * as THREE from 'three';
import { cjkFaces, onLangChange, tr } from '../core/i18n';
import type { MakeCanvas } from './floatNotes';
import { wrap, wrapUnits } from './gfx/wordPainter';
import { MAX_UP, type HungNote } from '../story/mazeNotes';

// The notes on the maze's walls (S22), drawn: a strip of the dev's mono on near-black, as over the wall tops
// (render/floatNotes), or Kit's chalk straight on the stone. MAX_UP planes and their canvases are made once, with the
// run's scene (so no program links mid-walk), and each is painted when its words change, far enough off or round a corner
// that nobody sees it happen (story/mazeNotes). They darken with the day.

const CREAM = '#efe6cf', CHALK = '#e9e7df', BACK = 'rgba(10, 10, 12, 0.85)';
/** A note's canvas, and its size on the wall in metres (a cell's face is 3.4 m wide). */
const W = 640, H = 200;
export const NOTE_W = 2.9;
const NOTE_H = (NOTE_W * H) / W;
/** The middle of a note, at the height of the eyes. */
export const NOTE_Y = 1.75;
const ROWS = 3, PAD = 16;

const domCanvas: MakeCanvas | null =
  typeof document === 'undefined' ? null : (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

interface Sheet {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  /** What it says now; null while it has never been used. */
  note: HungNote | null;
}

export class MazeNotesView {
  readonly group = new THREE.Group();
  private readonly sheets: Sheet[] = [];
  private shown: readonly HungNote[] | null = null;
  private offLang: () => void = () => {};

  constructor(scene: THREE.Object3D, makeCanvas: MakeCanvas | null = domCanvas) {
    this.group.name = 'mazeNotes';
    scene.add(this.group);
    if (!makeCanvas) return;
    // Only with something to repaint: the listener holds this view, its scene and so the whole run until it is disposed,
    // and a test file that builds hundreds of runs with no canvas, and disposes few, ran a hosted runner out of memory.
    this.offLang = onLangChange(() => {
      for (const s of this.sheets) if (s.note) this.paint(s, s.note);
    });
    const geo = new THREE.PlaneGeometry(NOTE_W, NOTE_H);
    for (let i = 0; i < MAX_UP; i++) {
      const canvas = makeCanvas(W, H), tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      mesh.name = 'mazeNote';
      mesh.visible = false;
      this.group.add(mesh);
      this.sheets.push({ mesh, canvas, tex, note: null });
    }
  }

  /** Shows `notes` (a new list only when they change), at `light` of full day. */
  update(notes: readonly HungNote[], light: number): void {
    for (const s of this.sheets) s.mesh.material.color.setScalar(light);
    if (notes === this.shown || this.sheets.length === 0) return;
    this.shown = notes;
    // A sheet that already says a note keeps it, so walking on repaints only what is new.
    const free = new Set(this.sheets), rest: HungNote[] = [];
    const put = (s: Sheet, n: HungNote): void => {
      free.delete(s);
      s.mesh.position.set(n.x, NOTE_Y, n.z);
      s.mesh.rotation.y = Math.atan2(n.nx, n.nz);
      s.mesh.visible = true;
    };
    for (const n of notes) {
      const s = this.sheets.find((k) => k.note?.id === n.id && free.has(k));
      if (s) put(s, n);
      else rest.push(n);
    }
    for (const n of rest) {
      const s = [...free][0];
      if (!s) break;
      this.paint(s, n);
      put(s, n);
    }
    for (const s of free) s.mesh.visible = false;
  }

  private paint(s: Sheet, n: HungNote): void {
    const g = s.canvas.getContext('2d');
    s.note = n;
    if (!g) return;
    const text = tr(n.text);
    const font = (px: number): string => (n.chalk ? `italic 600 ${px}px 'EB Garamond', ${cjkFaces()}, serif` : `${px}px 'JetBrains Mono', ui-monospace, Menlo, Consolas, ${cjkFaces()}, monospace`);
    // The largest hand that fits: three rows, across and down, with no word cut (Thai has few spaces).
    // Kit signs on a row of her own.
    const room = W - PAD * 2, units = wrapUnits(text), sign = n.chalk ? text.lastIndexOf('—') : -1;
    const parts = sign > 0 ? [text.slice(0, sign), text.slice(sign)] : [text];
    let px = n.chalk ? 60 : 44, rows: string[] = [];
    for (; px >= 20; px -= 4) {
      g.font = font(px);
      rows = parts.flatMap((t) => wrap(g, t, room));
      if (rows.length <= ROWS && rows.length * px * 1.25 <= H - PAD && units.every((u) => g.measureText(u.word).width <= room)) break;
    }
    g.clearRect(0, 0, W, H);
    const line = px * 1.25, high = rows.length * line + PAD, wide = Math.min(W, Math.max(...rows.map((r) => g.measureText(r).width)) + PAD * 2);
    const x0 = (W - wide) / 2, y0 = (H - high) / 2;
    if (!n.chalk) {
      g.fillStyle = BACK;
      g.fillRect(x0, y0, wide, high);
    }
    g.fillStyle = n.chalk ? CHALK : CREAM;
    g.textBaseline = 'middle';
    rows.forEach((r, i) => g.fillText(r, x0 + PAD, y0 + PAD / 2 + line * (i + 0.5)));
    s.tex.needsUpdate = true;
  }

  dispose(): void {
    this.offLang();
    this.group.removeFromParent();
    this.sheets[0]?.mesh.geometry.dispose();
    for (const s of this.sheets) {
      s.tex.dispose();
      s.mesh.material.dispose();
    }
  }
}
