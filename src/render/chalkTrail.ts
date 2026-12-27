import * as THREE from 'three';
import { npcDef } from '../people/cast';
import type { Chalk } from '../story/lostName';
import type { MakeCanvas } from './floatNotes';

// Kit's chalk on the maze's floor (S23; story/lostName): an arrow at the gate, at each turn and wherever there is a
// choice, her name by the first, and a ring round the thing it leads to. On the ground and not on the walls: every
// place has a floor in plain sight, and the ivy hides what is on a wall. One draw for the arrows, whose room is made
// with the run's scene (so no program links mid-walk) and holds every maze's; they darken with the day.

const CHALK = '#e9e7df';
/** An arrow's length and breadth, the ring's width and the name's, in metres (a cell's floor is 3.4 m wide). */
export const ARROW = { long: 2.3, wide: 1.5 } as const;
const RING = 1.9, NAME = 0.8;
/** The most arrows a maze's chalk has: 72 is the most in 40 mazes over three days each. */
export const MAX_ARROWS = 160;
/** Over the ground, under the footprints (render/guideTrail PRINT_LIFT). */
const LIFT = 0.015;
const PX = 128;

const domCanvas: MakeCanvas | null =
  typeof document === 'undefined' ? null : (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** A hand-drawn line: gone over three times, never quite the same way, and rubbed off in places. */
function stroke(g: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], width: number, rand: () => number): void {
  g.lineCap = g.lineJoin = 'round';
  for (let pass = 0; pass < 3; pass++) {
    g.globalAlpha = 0.55;
    g.lineWidth = width * (0.7 + 0.4 * rand());
    g.beginPath();
    points.forEach(([x, y], i) => {
      const jx = x + (rand() - 0.5) * width * 0.5, jy = y + (rand() - 0.5) * width * 0.5;
      if (i === 0) g.moveTo(jx, jy);
      else g.lineTo(jx, jy);
    });
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** Rubs grains out of what is drawn, as stone does. */
function grain(g: CanvasRenderingContext2D, w: number, h: number, rand: () => number): void {
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < (w * h) / 90; i++) {
    g.globalAlpha = 0.25 + 0.5 * rand();
    g.fillRect(rand() * w, rand() * h, 1 + 2 * rand(), 1 + 2 * rand());
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
}

/** The same hand every time (a small LCG): the look is never the run's randomness. */
function hand(): () => number {
  let s = 20261227;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

export class ChalkTrailView {
  readonly group = new THREE.Group();
  private readonly arrows: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly name: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly textures: THREE.Texture[] = [];
  private shown: Chalk | null = null;

  constructor(scene: THREE.Object3D, makeCanvas: MakeCanvas | null = domCanvas) {
    const rand = hand();
    const material = (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.MeshBasicMaterial => {
      const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const canvas = makeCanvas?.(Math.round(w * PX), Math.round(h * PX)), g = canvas?.getContext('2d');
      if (!canvas || !g) return m;
      g.strokeStyle = g.fillStyle = CHALK;
      draw(g, canvas.width, canvas.height);
      grain(g, canvas.width, canvas.height, rand);
      m.map = new THREE.CanvasTexture(canvas);
      m.map.colorSpace = THREE.SRGBColorSpace;
      m.map.anisotropy = 8; // read along the floor
      this.textures.push(m.map);
      return m;
    };
    // Flat on the ground, their tops ahead: north at yaw 0.
    const flat = (w: number, h: number): THREE.PlaneGeometry => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2) as THREE.PlaneGeometry;
    this.arrows = new THREE.InstancedMesh(flat(ARROW.wide, ARROW.long), material(ARROW.wide, ARROW.long, (g, w, h) => {
      const t = w * 0.1;
      stroke(g, [[w / 2, h - t], [w / 2, h * 0.5], [w / 2, t * 1.3]], t, rand);
      stroke(g, [[t, h * 0.36], [w / 2, t * 1.2], [w - t, h * 0.36]], t, rand);
    }), MAX_ARROWS);
    this.arrows.count = 0;
    this.arrows.frustumCulled = false; // its bounds are the instances', all over the maze
    this.ring = new THREE.Mesh(flat(RING, RING), material(RING, RING, (g, w) => {
      const r = w * 0.42, round = Array.from({ length: 41 }, (_, i): [number, number] => {
        const a = (i / 38) * 2 * Math.PI, k = r * (0.95 + 0.07 * Math.sin(3 * a));
        return [w / 2 + k * Math.sin(a), w / 2 - k * Math.cos(a)];
      });
      stroke(g, round, w * 0.055, rand);
    }));
    this.name = new THREE.Mesh(flat(NAME, NAME / 2), material(NAME, NAME / 2, (g, w, h) => {
      g.font = `italic 600 ${Math.round(h * 0.86)}px 'EB Garamond', serif`; // her hand on the walls (render/mazeNotes)
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(npcDef('kit').name, w / 2, h / 2);
    }));
    this.group.name = 'chalkTrail';
    this.group.visible = false;
    for (const m of [this.arrows, this.ring, this.name]) {
      m.name = 'chalk';
      m.renderOrder = -1; // under the footprints
      this.group.add(m);
    }
    scene.add(this.group);
  }

  /** Shows `chalk` (a new one only when it changes) or, with null, none, at `light` of full day. */
  update(chalk: Chalk | null, light: number): void {
    for (const m of [this.arrows, this.ring, this.name]) m.material.color.setScalar(light);
    if (chalk === this.shown) return;
    this.shown = chalk;
    this.group.visible = chalk !== null;
    if (!chalk) return;
    const n = Math.min(chalk.arrows.length, MAX_ARROWS), at = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const a = chalk.arrows[i];
      this.arrows.setMatrixAt(i, at.makeRotationY(0 - a.yaw).setPosition(a.x, LIFT, a.z));
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
    this.ring.position.set(chalk.ring.x, LIFT, chalk.ring.z);
    const first = chalk.arrows[0], side = ARROW.wide / 2 + NAME / 2 - 0.1;
    this.name.position.set(first.x + Math.cos(first.yaw) * side, LIFT, first.z + Math.sin(first.yaw) * side);
    this.name.rotation.y = 0 - first.yaw;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.arrows.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of [this.arrows, this.ring, this.name]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
