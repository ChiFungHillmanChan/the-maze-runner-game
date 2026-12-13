import { cjkFaces, tr } from '../../core/i18n';
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { GREY_OPENING, GREY_ORIGIN, GREY_SPAN, GREY_WORLDS, isGray, type GreyShape, type GreyWay, type GreyWorldId } from '../../story/grey';
import { GREY_TEXT } from '../../story/script/s5grey';
import type { MakeCanvas } from '../floatNotes';
import { GREY_FOG } from './greySky';
import { GLOW, worldGeometry } from './greyWorlds';
import { Shape, greyBasic, noShadows } from './shape';
import { glassMaze } from './glassMaze';

// The grey zone, drawn (beta stage 09, spec §10.1): the endless grid floor, the outer wall seen from outside with its
// opening (pink-edged while it is open, the maze's dark through it; patched once it shuts), and the six small worlds,
// each in its glowing cube with its name and year over it. All of it is one group, 'grey', made the first time the eye is
// out there (a run that never goes out makes nothing) and shown only while it is (story/grey isGray). Unlit throughout:
// no light out there, no shadow cast or taken. The floor, wall and worlds take the grey's fog; the cubes' glow and the
// names do not, so the cubes are what you see far off. A handful of draws: the floor, four for the wall, three for each
// world (one for its diorama, near only), one for the names.

/** The floor's texture: one tile is FLOOR_TILE m, lines every 2 m, the tile's edge a stronger line. */
const FLOOR_TILE = 8;
/** The floor's square, following the eye in whole tiles (so its grid stays put): far past the fog every way. */
const FLOOR_SIZE = 640;
const TEX = 128;
const FLOOR_RGB = [0x8c, 0x8e, 0x93] as const, MINOR_RGB = [0xa0, 0xa2, 0xa7] as const, MAJOR_RGB = [0xb4, 0xb6, 0xba] as const;
/** The wall seen from outside: the white model's untextured white, its seams a grey line each stretch (CELL m). */
const WALL_WHITE = 0xe0e1e4, WALL_LINE = 0x8c8e93, PATCH_WHITE = 0xd2d3d6;
/** The maze's dark through the open opening, and the pink of the opening's edge (the dev's own pink). */
const THROUGH = 0x2a302c, PINK = 0xff5cb4;
const FRAME_T = 0.14;
/** A world's diorama is drawn only this near the eye: further out the fog has it all (the cube still shows). */
export const CONTENT_NEAR = GREY_FOG * 1.6;
/** The glow's fill: added light, faint. */
const FILL_OPACITY = 0.08;
/** The names: one row each in the atlas, the name over its last-modified line. */
const ATLAS_W = 1024, ROW_H = 112, NAME_PX = 52, DATE_PX = 30, PAD = 18;
/** A name's height over a 12 m world, metres (a smaller world's, less). */
const LABEL_H = 2.8;

const domCanvas: MakeCanvas | null =
  typeof document === 'undefined' ? null : (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** `v` snapped down to whole floor tiles. */
const snap = (v: number): number => Math.floor(v / FLOOR_TILE) * FLOOR_TILE;

function gridTexture(): THREE.DataTexture {
  const data = new Uint8Array(TEX * TEX * 4), minor = TEX / (FLOOR_TILE / 2);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const major = x === 0 || x === TEX - 1 || y === 0 || y === TEX - 1;
      const c = major ? MAJOR_RGB : x % minor === 0 || y % minor === 0 ? MINOR_RGB : FLOOR_RGB;
      data.set([c[0], c[1], c[2], 255], (y * TEX + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, TEX, TEX);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.repeat.set(FLOOR_SIZE / FLOOR_TILE, FLOOR_SIZE / FLOOR_TILE);
  t.needsUpdate = true;
  return t;
}

/** The wall for one way through it, and what shows in its opening. */
interface WallSet {
  root: THREE.Group;
  frame: THREE.Mesh;
  through: THREE.Mesh;
  plug: THREE.Mesh;
}

/** The front face (the grey's side, toward -z) of the wall, a hair proud, where its lines and frame sit. */
const FACE_Z = GREY_ORIGIN.z - CONFIG.WALL_T / 2;

function wallSet(way: GreyWay, lineMat: THREE.LineBasicMaterial, frameMat: THREE.MeshBasicMaterial, wallMat: THREE.MeshBasicMaterial): WallSet {
  const { w, h } = GREY_OPENING[way], H = CONFIG.WALL_H, T = CONFIG.WALL_T, ox = GREY_ORIGIN.x, oz = GREY_ORIGIN.z;
  const l0 = ox - GREY_SPAN, l1 = ox - w / 2, r0 = ox + w / 2, r1 = ox + GREY_SPAN;
  const body = new Shape();
  body.shaded = false;
  body.box((l0 + l1) / 2, 0, oz, l1 - l0, H, T, WALL_WHITE).box((r0 + r1) / 2, 0, oz, r1 - r0, H, T, WALL_WHITE);
  if (h < H) body.box(ox, h, oz, w, H - h, T, WALL_WHITE);
  // The lines: the top and the foot along the face, a seam each stretch (on the hole's grid), the opening's edge.
  const pts: number[] = [], z = FACE_Z - 0.01;
  const seg = (x0: number, y0: number, x1: number, y1: number): void => void pts.push(x0, y0, z, x1, y1, z);
  seg(l0, H, l1, H);
  seg(r0, H, r1, H);
  seg(l0, 0.02, l1, 0.02);
  seg(r0, 0.02, r1, 0.02);
  const hw = GREY_OPENING.hole.w / 2;
  for (let x = ox + hw; x <= r1; x += CONFIG.CELL) seg(x, 0, x, H);
  for (let x = ox - hw; x >= l0; x -= CONFIG.CELL) seg(x, 0, x, H);
  if (h < H) seg(l1, h, r0, h);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.name = 'grey.wallLines';
  // The pink edge round the opening while it is open: two jambs and, for a door, its head.
  const f = new Shape();
  f.shaded = false;
  const fz = FACE_Z - FRAME_T / 2;
  f.box(l1 - FRAME_T / 2, 0, fz, FRAME_T, h, FRAME_T, 0xffffff).box(r0 + FRAME_T / 2, 0, fz, FRAME_T, h, FRAME_T, 0xffffff);
  if (h < H) f.box(ox, h, fz, w + FRAME_T * 2, FRAME_T, FRAME_T, 0xffffff);
  // The maze's dark through it: one face, toward the grey, so a camera in the opening looks through it, not at it.
  const t = new Shape(), p = new Shape();
  t.shaded = p.shaded = false;
  t.add(new THREE.PlaneGeometry(w, h), ox, h / 2, oz + T / 4, THROUGH, { ry: Math.PI });
  p.box(ox, 0, oz, w, h, T, PATCH_WHITE);
  const root = new THREE.Group();
  root.name = `grey.wall.${way}`;
  const wall = new THREE.Mesh(body.build(), wallMat), frame = new THREE.Mesh(f.build(), frameMat);
  const through = new THREE.Mesh(t.build(), wallMat), plug = new THREE.Mesh(p.build(), wallMat);
  wall.name = 'grey.wall';
  frame.name = 'grey.frame';
  through.name = 'grey.through';
  plug.name = 'grey.plug';
  root.add(wall, lines, frame, through, plug);
  return { root, frame, through, plug };
}

/** One world: its diorama (shown near), its cube's glowing edges and its faint fill. */
interface WorldParts {
  root: THREE.Group;
  content: THREE.Mesh;
  edges: THREE.LineSegments;
}

export class GreyView {
  readonly group = new THREE.Group();
  private built = false;
  private floor: THREE.Mesh | null = null;
  private readonly walls = new Map<GreyWay, WallSet>();
  private readonly worlds = new Map<GreyWorldId, WorldParts>();
  private labels: THREE.Mesh | null = null;
  private labelKey = '';
  private readonly lineMat = new THREE.LineBasicMaterial({ color: WALL_LINE, toneMapped: false });
  private readonly frameMat = greyBasic({ vertexColors: true, color: PINK, fog: false });
  private readonly wallMat = greyBasic({ vertexColors: true });
  private readonly contentMat = greyBasic({ vertexColors: true });
  private globe?: ReturnType<typeof glassMaze>;

  constructor(private readonly parent: THREE.Object3D, private readonly makeCanvas: MakeCanvas | null = domCanvas,
    private readonly outTime?: () => number | null) {
    this.group.name = 'grey';
    this.group.visible = false;
    parent.add(this.group);
  }

  /** The world's parts, once made (for tests and the shots). */
  world(id: GreyWorldId): Readonly<WorldParts> | null {
    return this.worlds.get(id) ?? null;
  }

  /** The names' mesh, once made (none without a page). */
  get names(): THREE.Mesh | null {
    return this.labels;
  }

  /**
   * The frame's look from the eye at `eye`: shown only while it is out there (made the first time), the floor under it,
   * the wall as `shape` has its opening, MAZE!! once it is there, the glow breathing on `seconds`.
   */
  update(eye: Readonly<{ x: number; y: number; z: number }>, shape: Readonly<GreyShape>, seconds: number): void {
    const on = isGray(eye.x, eye.z);
    this.group.visible = on;
    if (!on) return;
    if (!this.built) this.build();
    // Only the pullback between the two cuts in Off the Map. The usual floor and wall
    // come straight back on the downward cut or a skip, including after a seek.
    const t = this.outTime?.();
    const pulling = t != null && t >= 3.5 && t < 14;
    if (pulling) {
      if (!this.globe) {
        this.globe = glassMaze();
        this.group.add(this.globe.group);
      }
      this.globe.pose(t);
    }
    if (this.globe) this.globe.group.visible = pulling;
    this.floor!.visible = !pulling;
    this.floor!.position.set(snap(eye.x), 0, snap(eye.z));
    if (!this.walls.has(shape.way)) this.addWall(shape.way);
    for (const [way, set] of this.walls) {
      set.root.visible = !pulling && way === shape.way;
      set.frame.visible = set.through.visible = !shape.shut;
      set.plug.visible = shape.shut;
    }
    const beat = 0.5 + 0.5 * Math.sin(seconds * 2.2);
    this.frameMat.color.setHex(PINK).multiplyScalar(0.8 + 0.2 * beat);
    for (const w of GREY_WORLDS) {
      const parts = this.worlds.get(w.id)!;
      parts.root.visible = w.id !== 'maze' || shape.sixth;
      parts.content.visible = Math.hypot(eye.x - w.x, eye.z - w.z) < CONTENT_NEAR;
      (parts.edges.material as THREE.LineBasicMaterial).opacity = 0.7 + 0.3 * Math.sin(seconds * 1.3 + w.x * 0.05) ** 2;
    }
    const key = shape.sixth ? 'six' : 'five';
    if (this.makeCanvas && key !== this.labelKey) this.buildLabels(shape.sixth, key);
  }

  dispose(): void {
    this.group.removeFromParent();
    const seen = new Set<unknown>();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      }
    });
    for (const m of [this.lineMat, this.frameMat, this.wallMat, this.contentMat]) m.dispose();
    this.group.clear();
    this.walls.clear();
    this.worlds.clear();
    this.labels = null;
    this.globe = undefined;
  }

  private build(): void {
    this.built = true;
    const floorGeo = new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE).rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(floorGeo, greyBasic({ map: gridTexture() }));
    this.floor.name = 'grey.floor';
    this.floor.renderOrder = -1;
    this.group.add(this.floor);
    for (const w of GREY_WORLDS) {
      const root = new THREE.Group();
      root.name = `grey.world.${w.id}`;
      root.position.set(w.x, 0, w.z);
      const content = new THREE.Mesh(worldGeometry(w), this.contentMat);
      content.name = 'grey.diorama';
      const cube = new THREE.BoxGeometry(w.size, w.size, w.size).translate(0, w.size / 2, 0);
      const outline = new THREE.EdgesGeometry(cube);
      if (w.id === 'maze') {
        // A tall, four-sided arrow in the same fog-free draw as the cube. The name sits below it.
        const lines = Array.from(outline.getAttribute('position').array);
        for (const [x, z] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          lines.push(x * .36, 10, z * .36, x * .36, 32, z * .36);
          for (const y of [10, 13, 16]) lines.push(0, y, 0, x * 4, y + 4, z * 4);
        }
        outline.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
      }
      const edges = new THREE.LineSegments(outline,
        new THREE.LineBasicMaterial({ color: GLOW[w.id], transparent: true, opacity: 0.9, fog: false, toneMapped: false }));
      edges.name = 'grey.glowEdges';
      const fill = new THREE.Mesh(cube, greyBasic({
        color: GLOW[w.id], transparent: true, opacity: FILL_OPACITY, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      }));
      fill.name = 'grey.glowFill';
      root.add(content, edges, fill);
      this.group.add(root);
      this.worlds.set(w.id, { root, content, edges });
    }
    noShadows(this.group);
  }

  private addWall(way: GreyWay): void {
    const set = wallSet(way, this.lineMat, this.frameMat, this.wallMat);
    noShadows(set.root);
    this.walls.set(way, set);
    this.group.add(set.root);
  }

  /** The names over the worlds shown (the sixth's once it is there): one atlas, one mesh, made again only then. */
  private buildLabels(sixth: boolean, key: string): void {
    if (this.labels) {
      this.group.remove(this.labels);
      this.labels.geometry.dispose();
      const mat = this.labels.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    this.labelKey = key;
    const shown = GREY_WORLDS.filter((w) => w.id !== 'maze' || sixth);
    const canvas = this.makeCanvas!(ATLAS_W, shown.length * ROW_H);
    const g = canvas.getContext('2d')!;
    g.textBaseline = 'middle';
    const pos: number[] = [], uv: number[] = [], H = canvas.height;
    shown.forEach((w, row) => {
      const raw = GREY_TEXT[w.id], top = row * ROW_H;
      const t = { name: tr(raw.name), modified: tr(raw.modified) };
      g.font = `600 ${NAME_PX}px ui-monospace, Menlo, Consolas, ${cjkFaces()}, monospace`;
      const nameW = g.measureText(t.name).width;
      g.font = `${DATE_PX}px ui-monospace, Menlo, Consolas, ${cjkFaces()}, monospace`;
      const dateW = g.measureText(t.modified).width;
      const wide = Math.min(ATLAS_W, Math.ceil(Math.max(nameW, dateW)) + PAD * 2);
      g.fillStyle = 'rgba(28, 30, 34, 0.55)';
      g.fillRect(0, top, wide, ROW_H);
      g.fillStyle = '#f4f4f6';
      g.font = `600 ${NAME_PX}px ui-monospace, Menlo, Consolas, ${cjkFaces()}, monospace`;
      g.fillText(t.name, PAD, top + ROW_H * 0.36);
      g.fillStyle = '#c9cbd0';
      g.font = `${DATE_PX}px ui-monospace, Menlo, Consolas, ${cjkFaces()}, monospace`;
      g.fillText(t.modified, PAD, top + ROW_H * 0.76);
      // Facing south (+z), the way you come, over the cube's top.
      const hh = (LABEL_H * (w.size / 12)) / 2, hw = hh * (wide / ROW_H), y = w.size + 0.6 + hh;
      const corner = (sx: number, sy: number): void => void pos.push(w.x + hw * sx, y + hh * sy, w.z);
      corner(-1, -1); corner(1, -1); corner(1, 1); corner(-1, -1); corner(1, 1); corner(-1, 1);
      const u1 = wide / ATLAS_W, v0 = 1 - (top + ROW_H) / H, v1 = 1 - top / H;
      uv.push(0, v0, u1, v0, u1, v1, 0, v0, u1, v1, 0, v1);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.labels = new THREE.Mesh(geo, greyBasic({ map, transparent: true, depthWrite: false, fog: false }));
    this.labels.name = 'grey.names';
    this.labels.frustumCulled = false; // spread over the arc: one sphere round them all culls nothing anyway
    this.labels.renderOrder = 10;
    noShadows(this.labels);
    this.group.add(this.labels);
  }
}
