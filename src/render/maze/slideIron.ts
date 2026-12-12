import * as THREE from 'three';
import { CONFIG } from '../../config';
import { cellIdx, gridIndex, inBounds } from '../../core/grid';
import { makeAware } from '../gfx/aware';
import { hash2 } from '../gfx/paint/noise';
import { sessionSurfaces } from '../gfx/surfaces';
import type { Slider } from '../maze';
import { mergeParts, part, type Part } from '../props';
import { pieceDistanceSq } from './pure/contacts';
import { PLINTH_H, PLINTH_OUT } from './shapes';

/** Development comparison switch. Read once at build so it costs nothing in play. */
export function plainWalls(): boolean {
  return import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('plainWalls');
}

/** The two worn strips on the groove map are 0.78–0.92 of the way from the centre to either edge. Give them a
 * bevel and a running face, all in the track's original draw. The low channel stays just above the flags. */
export function trackGeometry(length: number, width: number, plain: boolean): THREE.BufferGeometry {
  const profile = [-1, -0.92, -0.89, -0.81, -0.78, 0.78, 0.81, 0.89, 0.92, 1];
  const g = new THREE.PlaneGeometry(length, width, 1, plain ? 1 : profile.length - 1).rotateX(-Math.PI / 2);
  if (plain) return g;
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  const color = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) {
    const d = profile[i >> 1], raised = Math.abs(d) === 0.81 || Math.abs(d) === 0.89;
    // A cold burnished running edge against the rusty bevel. The two outer rows double
    // as Low's flat track and stay neutral.
    const wear = Math.abs(d) === 0.89 ? 2.15 : 1.62;
    if (raised) color.setXYZ(i, wear, wear, wear * 1.07);
    else if (Math.abs(d) === 0.92) color.setXYZ(i, 0.68, 0.56, 0.5);
    else color.setXYZ(i, 1, 1, 1);
    p.setXYZ(i, p.getX(i), raised ? 0.024 : 0, d * width / 2);
    uv.setY(i, (1 - d) / 2);
  }
  g.setAttribute('color', color);
  g.computeVertexNormals();
  return g;
}

/** Every chunk uses the same track. The last two triangles span its outer edges, for Low. A live quality
 * switch changes only the draw range, keeping the vertex layout and the program used at warmup. */
export function trackDetail(chunk: THREE.InstancedMesh): void {
  const g = chunk.geometry, profile = g.index!, end = g.getAttribute('position').count - 2;
  g.setIndex([...profile.array, 0, end, 1, end, end + 1, 1]);
  g.setDrawRange(0, profile.count);
  makeAware(chunk, {
    graphics(v) {
      if (v.detail === 'near') g.setDrawRange(profile.count, 6);
      else g.setDrawRange(0, profile.count);
    },
  });
}

const PIN_X = 1.24;

/** Two sliding pins on each face. Each sits in a dark shoe with a worn brass edge at the plinth and a hex
 * head at eye height. Keep clear of the ends where perpendicular walls can meet this one. */
function ironGeometry(halfT: number): THREE.BufferGeometry {
  const parts: Part[] = [], toe = halfT + PLINTH_OUT;
  const iron = 0x423b34, edge = 0xb1aa99, bronze = 0xc69658;
  for (const x of [-PIN_X, PIN_X]) for (const side of [-1, 1]) {
    const plate = (w: number, h: number, depth: number, y: number, z: number, color: number) =>
      parts.push(part(new THREE.BoxGeometry(w, h, depth), color, [x, y, side * z]));
    const bolt = (y: number, z: number, radius: number) => parts.push(part(
      new THREE.CylinderGeometry(radius * 0.82, radius, 0.026, 6), bronze, [x, y, side * z], [side * Math.PI / 2, 0, 0],
    ));
    plate(0.15, 1.35, 0.038, 0.98, halfT, iron);
    plate(0.066, 1.1, 0.018, 1.02, halfT + 0.022, edge);
    // The shoulder lines up with the plinth. A recessed shoe and a bright lip read as
    // one sliding catch, away from both the chevrons and the ground-level track.
    plate(0.225, 0.095, 0.064, 0.521, halfT + 0.015, iron);
    plate(0.18, 0.026, 0.016, 0.552, halfT + 0.051, bronze);
    plate(0.22, 0.18, 0.05, 1.51, halfT + 0.017, iron);
    bolt(1.51, halfT + 0.05, 0.055);
    plate(0.28, 0.33, 0.065, PLINTH_H / 2, toe - 0.014, iron);
    plate(0.31, 0.035, 0.08, 0.12, toe - 0.01, bronze);
    bolt(0.26, toe + 0.028, 0.045);
  }
  const g = mergeParts(parts, true);
  // Project fine pitting in local metres. Even narrow strips have the same grain as the collars and bolts.
  const uv = g.getAttribute('uv'), p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const u = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
    const v = Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) : p.getY(i);
    uv.setXY(i, u * 1.4, v * 1.4);
  }
  return g;
}

/** The leading pin exposes an amber inlay. On both faces the points head toward local +x. The instance
 * rotates to the destination so a player on the other side sees the correct reverse image. */
function indicator(halfT: number): THREE.BufferGeometry {
  const parts: Part[] = [], h = 1.03;
  for (const side of [-1, 1]) {
    const at = (z: number) => side * (halfT + z);
    parts.push(part(new THREE.BoxGeometry(0.55, 0.27, 0.05), 0x815c36, [PIN_X, h, at(0.013)]));
    parts.push(part(new THREE.BoxGeometry(0.526, 0.246, 0.012), 0x241e19, [PIN_X, h, at(0.04)]));
    for (const x of [-0.153, 0, 0.153]) {
      // One strip folded at the middle row keeps the point free of overlapping faces.
      const stripe = new THREE.PlaneGeometry(0.055, 0.18, 1, 2), pos = stripe.getAttribute('position');
      for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + ((i >> 1) === 1 ? 0.044 : -0.044));
      parts.push(part(stripe, 0xffc65f, [PIN_X + x, h, at(0.049)], [side < 0 ? Math.PI : 0, 0, 0]));
    }
  }
  return mergeParts(parts, true);
}

/** A shift track owns its pivot, a unique grid corner. Within 4 cells of the eye we can therefore have at most
 * 9 × 9 of them. Even at the far rest, the wall reaches only 4.3 m from its pivot. */
const REACH = 4, SLOTS = (REACH * 2 + 1) ** 2;
const FAR = REACH * CONFIG.CELL - CONFIG.CELL - CONFIG.WALL_T / 2;

/** One batch for nearby catches and one for active direction indicators. Low draws only the latter. Fixed
 * pivots bound the eye query. In the outer two metres the iron recedes into the stone. */
export function slideIron(pieces: readonly Slider[], seed: number): THREE.Group {
  const grain = sessionSurfaces().set('mazerock'), halfT = pieces[0].halfT;
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.72, metalness: 0.37, map: grain.map, roughnessMap: grain.roughnessMap,
    normalMap: grain.normalMap, normalScale: new THREE.Vector2(0.3, 0.3),
  });
  material.color.setRGB(2.9, 3.1, 3.6);
  const mesh = new THREE.InstancedMesh(ironGeometry(halfT), material, SLOTS);
  // Reflective paint remains legible by moonlight, without a light or bloom pass.
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true, map: grain.map });
  paint.color.copy(material.color);
  const panel = new THREE.InstancedMesh(indicator(halfT), paint, SLOTS);
  panel.name = 'slideDirection';
  panel.frustumCulled = panel.visible = false;
  panel.count = 0;
  panel.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = 'slideIron';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);

  const pivots = new Map<number, Slider>();
  for (const p of pieces) {
    const x = gridIndex(p.x0 + p.dx / 2), z = gridIndex(p.z0 + p.dz / 2);
    pivots.set(cellIdx(x, z), p);
  }
  const ids = new Int32Array(SLOTS).fill(-1), o = new THREE.Object3D(), metal = new THREE.Color(), zone = new THREE.Color();
  const matrices = mesh.instanceMatrix.array;
  let enabled = false;
  return makeAware(new THREE.Group().add(mesh, panel), {
    graphics(v) {
      enabled = v.detail !== 'near';
      if (!enabled) { mesh.visible = false; mesh.count = 0; }
    },
    eye(x, z) {
      mesh.visible = false;
      mesh.count = 0;
      panel.visible = false;
      panel.count = 0;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const cx = gridIndex(x), cz = gridIndex(z);
      let changed = false, recolor = false;
      for (let dz = -REACH; dz <= REACH; dz++) for (let dx = -REACH; dx <= REACH; dx++) {
        if (!inBounds(cx + dx, cz + dz)) continue;
        const p = pivots.get(cellIdx(cx + dx, cz + dz));
        if (!p || (!enabled && !p.direction)) continue;
        const d = pieceDistanceSq(p, x, z);
        if (d >= FAR * FAR) continue;
        const depth = Math.fround(1 - 0.16 * Math.max(0, Math.sqrt(d) - (FAR - 2)));
        const y = Math.fround(p.y + p.lift);
        const width = 0.92 + 0.17 * hash2(p.id, 2, seed);
        if (p.direction) {
          o.position.set(p.x, y, p.z);
          o.rotation.y = p.alongX ? (p.direction > 0 ? 0 : Math.PI) : -p.direction * Math.PI / 2;
          o.scale.set(width, 1, depth * (0.81 + 0.19 * Math.min(1, p.lift / 0.028)));
          o.updateMatrix();
          panel.setMatrixAt(panel.count++, o.matrix);
        }
        if (!enabled) continue;
        const i = mesh.count++, k = i * 16;
        if (ids[i] !== p.id) {
          ids[i] = p.id;
          metal.setHex(0xffffff).lerp(zone.setHex(p.tone), 0.22).multiplyScalar(0.82 + 0.48 * hash2(p.id, 1, seed));
          mesh.setColorAt(i, metal);
          recolor = true;
        } else if (matrices[k + 12] === Math.fround(p.x) && matrices[k + 13] === y && matrices[k + 14] === Math.fround(p.z)
          && matrices[k + (p.alongX ? 10 : 8)] === depth) continue;
        o.position.set(p.x, y, p.z);
        o.rotation.y = p.alongX ? 0 : Math.PI / 2;
        o.scale.set(width, 1, depth);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        changed = true;
      }
      if (changed) mesh.instanceMatrix.needsUpdate = true;
      if (recolor) mesh.instanceColor!.needsUpdate = true;
      mesh.visible = mesh.count > 0;
      panel.visible = panel.count > 0;
      if (panel.visible) panel.instanceMatrix.needsUpdate = true;
    },
  });
}
