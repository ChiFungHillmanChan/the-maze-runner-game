import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { PagePlacement } from '../../src/core/pages';
import { MID, cellCenter, cellIdx, worldToCell, type Dir } from '../../src/core/grid';
import { isPermanentWall, landmarkSpot, permanentSides, type Corner } from '../../src/core/placements';
import { SECTORS } from '../../src/core/sectors';
import { createWorld, type World } from '../../src/core/world';
import { LANDMARK_FOOTPRINT } from '../../src/core/placements';
import { landmarkBox, type WallBox } from '../../src/game/collision';
import { buildLandmark, buildLandmarks } from '../../src/render/landmarks';
import { chunkOfCell, chunkOfPoint } from '../../src/render/chunks';
import { hideRecessMaterial, SHADE_KEY } from '../../src/render/gfx/hideRecess';
import { flatGain, PROJECT_UV_KEY } from '../../src/render/gfx/projectUv';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { EXIT_DOOR, buildBurrows, buildExit, buildHideSpots, buildPage, partsMaterial } from '../../src/render/props';
import { makeTextures } from '../../src/render/textures';

const W = createWorld(7);
const tex = makeTextures();
/** Every landmark kind the zones use, once each. */
const KINDS = [...new Set(SECTORS.flatMap((s) => s.landmarks.map((l) => l.kind)))];
const UNIT: Record<Dir, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
/** Distance from a cell centre to the face of the wall on one of its sides. */
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;

const box = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
};
/** How far `p` lies from the centre of `cell` toward `side`. */
const alongSide = (p: { x: number; z: number }, cell: number, side: Dir) => {
  const c = cellCenter(cell);
  const [nx, nz] = UNIT[side];
  return (p.x - c.x) * nx + (p.z - c.z) * nz;
};
const centreOf = (b: THREE.Box3) => b.getCenter(new THREE.Vector3());
const reservedFaces = (w: World) => new Set([...w.pages, ...w.hideSpots, w.exit].map((f) => `${f.cell}${f.side}`));

function worldVertices(o: THREE.Object3D): THREE.Vector3[] {
  o.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

describe('landmarks', () => {
  const cell = cellIdx(MID, MID - 10);
  const c = cellCenter(cell);

  test('carvings share the exit projection and existing textures without splitting the mesh', () => {
    const material = (name: string) => {
      const mesh = buildLandmark(name, cell, 'N') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      expect(mesh.children).toHaveLength(0);
      expect(mesh.geometry.groups).toHaveLength(0);
      expect(mesh.material.vertexColors).toBe(true);
      return mesh.material;
    };
    const rock = material('statue'), wood = material('tree');
    for (const kind of ['arch', 'stones', 'sun', 'fountain']) expect(material(kind)).toBe(rock);
    for (const [mat, surface] of [[rock, 'mazerock'], [wood, 'bark']] as const) {
      const set = sessionSurfaces().set(surface);
      expect(mat.map).toBe(set.map);
      expect(mat.normalMap).toBe(set.normalMap);
      expect(mat.roughnessMap).toBe(set.roughnessMap);
      expect(mat.color.equals(flatGain(surface))).toBe(true);
    }
    expect(rock.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
    expect(wood.customProgramCacheKey()).toBe(partsMaterial().customProgramCacheKey());
    expect(material('bell').map).toBeNull();
    expect(material('eye')).toBe(material('bell'));
  });

  test('the bark grain follows the trunk and angled limbs before they are merged', () => {
    const tree = buildLandmark('tree', cell, 'N') as THREE.Mesh;
    const uv = tree.geometry.getAttribute('uv'), p = tree.geometry.getAttribute('position');
    expect(uv.count).toBe(p.count);
    // The first two vertices on a cylinder join its upper and lower rings at the same angle.
    for (const [i, length] of [[0, 3.2], [7 * 4 * 3, 1.7]]) {
      expect(Math.abs(uv.getX(i) - uv.getX(i + 1))).toBeCloseTo(length, 5);
      expect(uv.getY(i)).toBeCloseTo(uv.getY(i + 1), 5);
    }
  });

  test('8 builders, each 3-6 m tall, its own shape, standing against the wall inside the cell', () => {
    expect(KINDS).toHaveLength(8);
    const shapes = new Set<number>();
    for (const kind of KINDS) {
      const o = buildLandmark(kind, cell, 'N');
      const b = box(o);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(b.max.y).toBeGreaterThanOrEqual(3.8);
      expect(b.max.y).toBeLessThanOrEqual(6);
      // Back on the north face, no deeper than 1.25 m into the corridor, clear of the side walls' faces.
      expect(b.min.z).toBeGreaterThanOrEqual(c.z - FACE - 0.01);
      expect(b.max.z - (c.z - FACE)).toBeLessThanOrEqual(1.25);
      expect(b.min.x).toBeGreaterThanOrEqual(c.x - 1.3);
      expect(b.max.x).toBeLessThanOrEqual(c.x + 1.3);
      shapes.add(worldVertices(o).length);
    }
    expect(shapes.size).toBe(KINDS.length);
    expect(() => buildLandmark('teapot', cell, 'N')).toThrow();
  });

  test('every side turns the landmark to face into the cell', () => {
    for (const side of ['N', 'E', 'S', 'W'] as Dir[]) {
      const o = buildLandmark('statue', cell, side);
      const b = box(o);
      const near = Math.max(...worldVertices(o).map((v) => alongSide(v, cell, side)));
      expect(near).toBeLessThanOrEqual(FACE + 0.01);
      expect(near).toBeGreaterThan(FACE - 0.1);
      expect(worldToCell(centreOf(b).x, centreOf(b).z)).toBe(cell);
    }
  });

  test('in a corner, a landmark stays in its cell, still 3 m tall, and leaves the cell centre clear', () => {
    for (const kind of KINDS) for (const corner of ['NE', 'SE', 'SW', 'NW'] as Corner[]) {
      const o = buildLandmark(kind, cell, corner);
      const dir = new THREE.Vector3(o.position.x - c.x, 0, o.position.z - c.z).normalize();
      const verts = worldVertices(o);
      expect(Math.max(...verts.map((v) => v.y))).toBeGreaterThanOrEqual(3);
      for (const v of verts) {
        expect(Math.abs(v.x - c.x)).toBeLessThanOrEqual(FACE + 0.01);
        expect(Math.abs(v.z - c.z)).toBeLessThanOrEqual(FACE + 0.01);
        expect((v.x - c.x) * dir.x + (v.z - c.z) * dir.z).toBeGreaterThan(0.3);
      }
    }
  });

  test('each stands against a free permanent wall of its cell, or in a corner only when there is none', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const w = createWorld(seed);
      const reserved = reservedFaces(w);
      for (const { cell: cellId } of w.landmarks) {
        const spot = landmarkSpot(w, cellId);
        const free = permanentSides(w, cellId).filter((d) => !reserved.has(`${cellId}${d}`));
        if (spot.length === 2) expect(free).toEqual([]);
        else {
          expect(isPermanentWall(w, cellId, spot as Dir)).toBe(true);
          expect(reserved.has(`${cellId}${spot}`)).toBe(false);
        }
      }
    }
  }, 20_000); // thirty worlds: its own limit, so a busy machine does not time it out at the 5 s default

  test('each landmark is solid only where it stands below head height (ruling R7)', () => {
    /** The x/z bounds of `o`'s vertices below 2.2 m, grown by 2 cm. */
    const lowBounds = (o: THREE.Object3D) => {
      const low = worldVertices(o).filter((v) => v.y < 2.2);
      return {
        minX: Math.min(...low.map((v) => v.x)) - 0.02, maxX: Math.max(...low.map((v) => v.x)) + 0.02,
        minZ: Math.min(...low.map((v) => v.z)) - 0.02, maxZ: Math.max(...low.map((v) => v.z)) + 0.02,
      };
    };
    // Against a wall, the box may run back to the wall face: no player fits behind a figure anyway.
    const within = (b: WallBox, o: THREE.Object3D, spot: string) => {
      const l = lowBounds(o);
      if (spot === 'N') l.minZ = Math.min(l.minZ, c.z - FACE);
      if (spot === 'S') l.maxZ = Math.max(l.maxZ, c.z + FACE);
      if (spot === 'W') l.minX = Math.min(l.minX, c.x - FACE);
      if (spot === 'E') l.maxX = Math.max(l.maxX, c.x + FACE);
      expect(b.minX).toBeGreaterThanOrEqual(l.minX);
      expect(b.maxX).toBeLessThanOrEqual(l.maxX);
      expect(b.minZ).toBeGreaterThanOrEqual(l.minZ);
      expect(b.maxZ).toBeLessThanOrEqual(l.maxZ);
    };
    for (const kind of KINDS) {
      for (const spot of ['N', 'E', 'S', 'W', 'NE', 'SE', 'SW', 'NW'] as const) {
        within(landmarkBox(kind, cell, spot), buildLandmark(kind, cell, spot), spot);
      }
    }
  });

  test('M13: every builder is still the shape LANDMARK_FOOTPRINT was tuned on: a changed one fails here until re-checked', () => {
    // Each builder's parts below head height, standing on the north wall: along the face from x0 to x1, and depth into
    // the cell from the face (m). The footprints are cut from these by hand (a tree's roots stay walkable, say).
    const TUNED_ON: Record<string, [number, number, number]> = {
      statue: [-0.875, 1.222, 1.18], fountain: [-1.1, 1.1, 1.17], sun: [-0.675, 0.675, 0.8], arch: [-1.2, 1.208, 1.183],
      stones: [-1.097, 1.047, 1.135], tree: [-1.187, 1.187, 1.151], bell: [-1.14, 1.14, 1.095], eye: [-0.5, 0.5, 0.8],
    };
    expect(Object.keys(LANDMARK_FOOTPRINT).sort()).toEqual([...KINDS].sort());
    expect(Object.keys(TUNED_ON).sort()).toEqual(Object.keys(LANDMARK_FOOTPRINT).sort());
    for (const kind of KINDS) {
      const low = worldVertices(buildLandmark(kind, cell, 'N')).filter((v) => v.y < 2.2);
      const got = [Math.min(...low.map((v) => v.x)) - c.x, Math.max(...low.map((v) => v.x)) - c.x, Math.max(...low.map((v) => v.z)) - (c.z - FACE)];
      got.forEach((g, i) => expect(Math.abs(g - TUNED_ON[kind][i]), `${kind}: re-check LANDMARK_FOOTPRINT`).toBeLessThan(0.01));
    }
  });

  test('buildLandmarks puts each of the 18 landmarks, three per zone, in its cell', () => {
    const g = buildLandmarks(W);
    expect(g.children).toHaveLength(3 * SECTORS.length);
    g.children.forEach((o, i) => {
      const p = centreOf(box(o));
      expect(worldToCell(p.x, p.z)).toBe(W.landmarks[i].cell);
      expect(o.userData.mazeCell).toBe(W.landmarks[i].cell);
      for (const v of worldVertices(o)) expect(worldToCell(v.x, v.z)).toBe(W.landmarks[i].cell);
      expect(o.name).toBe(`landmark-${W.landmarks[i].kind}`);
    });
  });
});

describe('props', () => {
  test('pages hang on their wall face at about 1.5 m, with a glow', () => {
    for (const pp of W.pages) {
      if (pp.cell < 0) continue; // a held page is in no cell (Task 16): the next test
      const o = buildPage(pp, tex);
      const p = centreOf(box(o));
      expect(alongSide(p, pp.cell, pp.side)).toBeCloseTo(FACE, 1);
      expect(p.y).toBeCloseTo(1.5, 1);
      const paper = o.getObjectByName('paper') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      expect(paper.material.emissive.getHex()).not.toBe(0);
      expect(paper.material.emissiveIntensity).toBeGreaterThan(0);
    }
  });

  test('a held page draws nothing', () => {
    // Built by hand, so this holds before and after pages 1-2 are held in the world itself.
    const held = { ...W.pages[0], cell: -1, held: true } as PagePlacement;
    const o = buildPage(held, tex);
    expect(o.name).toBe('page1');
    let meshes = 0;
    o.traverse((m) => { if (m instanceof THREE.Mesh) meshes++; });
    expect(meshes).toBe(0);
    expect(o.visible).toBe(false);
    expect(Number.isNaN(o.position.x + o.position.z)).toBe(false); // nowhere in particular, but never NaN
  });

  test('hide spots: a recess and a vine curtain per spot, on its wall face, instanced per chunk', () => {
    const g = buildHideSpots(W.hideSpots, tex);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    for (const kind of ['hideRecess', 'hideVines']) {
      const meshes = (g.children as THREE.InstancedMesh[]).filter((o) => o.name.startsWith(kind));
      expect(meshes.length).toBeGreaterThan(1);
      expect(meshes.reduce((n, mesh) => n + mesh.count, 0)).toBe(W.hideSpots.length);
      const geo = new Set(meshes.map((o) => o.geometry)), mat = new Set(meshes.map((o) => o.material));
      expect([geo.size, mat.size]).toEqual([1, 1]); // shared: one geometry and one material for the kind
      // Each instance stands on the wall face of the one hide spot in its cell that it faces, and in its mesh's chunk.
      const found = new Set<number>();
      for (const mesh of meshes) {
        expect(mesh.isInstancedMesh).toBe(true);
        expect(mesh.boundingSphere).not.toBeNull();
        const chunks = new Set<number>();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          p.setFromMatrixPosition(m);
          chunks.add(chunkOfPoint(p.x, p.z));
          expect(mesh.boundingSphere!.containsPoint(p)).toBe(true);
          const h = W.hideSpots.find((s) => s.cell === worldToCell(p.x, p.z) && alongSide(p, s.cell, s.side) > FACE - 0.2)!;
          expect(h).toBeDefined();
          // Instance matrices are float32: a few hundred metres out, that is good to about 3e-5 m.
          expect(alongSide(p, h.cell, h.side)).toBeLessThanOrEqual(FACE + 1e-4);
          expect(found.has(h.id)).toBe(false);
          found.add(h.id);
        }
        expect(chunks.size).toBe(1);
      }
      expect(found.size).toBe(W.hideSpots.length);
    }
    expect(g.children.length).toBe(2 * new Set(W.hideSpots.map((h) => chunkOfCell(h.cell))).size);
  });

  test('hide vines overlap in three separate layers and soften their crowns with the original map', () => {
    const g = buildHideSpots(W.hideSpots, tex);
    const vines = g.children.find((o) => o.name.startsWith('hideVines')) as THREE.InstancedMesh;
    const material = vines.material as THREE.MeshStandardMaterial, geo = vines.geometry;
    expect(geo.index!.count).toBe(18);
    expect(material.map).toBe(tex.vine);
    expect(material.transparent).toBe(false);
    const p = geo.getAttribute('position'), uv = geo.getAttribute('uv'), heights = new Set<number>();
    let far = 0.012; // front of the stone recess
    for (let layer = 0; layer < 3; layer++) {
      let next = far;
      for (let i = 4 * layer; i < 4 * layer + 4; i++) {
        expect(p.getZ(i)).toBeGreaterThan(far);
        expect(Math.abs(p.getX(i))).toBeLessThan(1);
        if (uv.getY(i) === 1) heights.add(p.getY(i));
        next = Math.max(next, p.getZ(i));
      }
      far = next;
    }
    expect(heights.size).toBe(6);
    const program = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(program as never, null as never);
    expect(program.fragmentShader).toContain('sampledDiffuseColor.g');
    expect(program.fragmentShader).not.toContain('texture2D(');
    expect(program.fragmentShader.indexOf('float crown')).toBeGreaterThan(program.fragmentShader.indexOf('#include <map_fragment>'));
    expect(program.fragmentShader.indexOf('float crown')).toBeLessThan(program.fragmentShader.indexOf('#include <alphatest_fragment>'));
  });

  test("hide spots in look C: the recess is the walls' stone in 'shade', lit and shadowed as its wall, never the flat black of before", () => {
    const g = buildHideSpots(W.hideSpots, tex);
    const recess = (g.children as THREE.InstancedMesh[]).filter((o) => o.name.startsWith('hideRecess'));
    const ref = hideRecessMaterial('shade');
    expect(recess.length).toBeGreaterThan(1);
    for (const mesh of recess) {
      const m = mesh.material as THREE.Material;
      expect(m.type).toBe(ref.type); // lit: no longer a MeshBasicMaterial that every light passes by
      expect(m.customProgramCacheKey()).toBe(ref.customProgramCacheKey()); // the riding stone's program, kept for the recess
      expect(m.customProgramCacheKey().endsWith(SHADE_KEY)).toBe(true);
      expect(mesh.receiveShadow).toBe(true); // in the wall's shade where the wall is (gfx/hideRecess)
      expect(mesh.geometry.getAttribute('aPart')).toBeDefined(); // the stone program's layout from the build's warm draw on
    }
    ref.dispose();
  });

  test('exit: a tall door on the outer wall, dials dark until lit, sinking as it opens', () => {
    const e = buildExit(W.exit);
    const b = box(e);
    expect(b.max.y).toBeGreaterThan(6);
    expect(alongSide(centreOf(b), W.exit.cell, W.exit.side)).toBeGreaterThan(FACE - 0.5);
    e.setLit(false);
    expect(e.dials.material.emissiveIntensity).toBe(0);
    e.setLit(true);
    expect(e.dials.material.emissiveIntensity).toBeGreaterThan(0);
    e.setOpen(1);
    expect(box(e.door).max.y).toBeLessThanOrEqual(0.01);
    e.setOpen(0);
    expect(box(e.door).max.y).toBeGreaterThan(6);
  });

  test('the outer lock appears for the ending, stops at maze corners and leaves the opening clear', () => {
    const edge = CONFIG.GRID * CONFIG.CELL / 2;
    for (const side of ['N', 'W'] as const) {
      const e = buildExit({ ...W.exit, cell: cellIdx(0, 0), side });
      const facade = e.getObjectByName('exitFacade') as THREE.Mesh;
      expect(facade.visible).toBe(false);
      e.setOpen(1);
      e.showBeyond(true);
      expect(facade.visible).toBe(true);
      const b = box(e);
      expect(b.min[side === 'N' ? 'x' : 'z']).toBeGreaterThanOrEqual(-edge - 1e-5);
      const gate = new THREE.Raycaster();
      e.updateMatrixWorld(true);
      for (const x of [0, EXIT_DOOR.w / 2 - 0.01, -EXIT_DOOR.w / 2 + 0.01]) {
        for (const y of [0.1, 1.6, EXIT_DOOR.h - 0.01]) {
          gate.set(e.localToWorld(new THREE.Vector3(x, y, 1)), new THREE.Vector3(0, 0, -1).transformDirection(e.matrixWorld));
          expect(gate.intersectObjects([facade, e.getObjectByName('exitFrame')!, e.getObjectByName('exitLamps')!])).toHaveLength(0);
        }
      }
    }
  });

  test("exit: the door's light plane makes way for the world beyond it in the ending, and the wash of light stays (Task 18)", () => {
    const e = buildExit(W.exit);
    const shown = (name: string) => e.getObjectByName(name)!.visible;
    expect(shown('exitDaylight')).toBe(false);
    e.setOpen(1);
    expect([shown('exitDaylight'), shown('exitFlood')]).toEqual([true, true]); // sky-white where the door stood
    const wash = () => (e.getObjectByName('exitFlood') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity;
    const full = wash();
    e.showBeyond(true);
    expect([shown('exitDaylight'), shown('exitFlood')]).toEqual([false, true]); // the slope is seen through the opening
    // The light still spills in, but thin enough for the slope and the sky to read through it.
    expect(wash()).toBeGreaterThan(0);
    expect(wash()).toBeLessThanOrEqual(full / 2);
    e.setOpen(0.5);
    expect(shown('exitDaylight')).toBe(false); // still the slope while the ending shows it
    e.showBeyond(false);
    expect(shown('exitDaylight')).toBe(true);
    e.setOpen(1);
    expect(wash()).toBe(full);
    e.setOpen(0);
    e.showBeyond(true);
    expect([shown('exitDaylight'), shown('exitFlood')]).toEqual([false, false]); // a shut door shows nothing of either
  });
});

describe('burrows (M10)', () => {
  test('one shared, flat, unlit-free mark per burrow cell: instanced per chunk, lying on the floor at the cell centre', () => {
    const group = buildBurrows(W.burrows, tex);
    const meshes = group.children as THREE.InstancedMesh[];
    expect(meshes).toHaveLength(new Set(W.burrows.map(chunkOfCell)).size);
    expect(meshes.reduce((n, mesh) => n + mesh.count, 0)).toBe(W.burrows.length);
    expect(W.burrows).toHaveLength(CONFIG.HUSKS.perZone * SECTORS.length);
    const lights: THREE.Light[] = [];
    group.traverse((o) => { if (o instanceof THREE.Light) lights.push(o); });
    expect(lights).toEqual([]); // R12: no light is added
    const m = new THREE.Matrix4(), at = new THREE.Vector3();
    const placed = new Set<number>();
    for (const marks of meshes) {
      expect(marks).toBeInstanceOf(THREE.InstancedMesh);
      expect(marks.geometry).toBe(meshes[0].geometry);
      expect(marks.material).toBe(meshes[0].material);
      expect(marks.castShadow).toBe(false);
      expect(marks.boundingSphere).not.toBeNull();
      const chunks = new Set<number>();
      for (let i = 0; i < marks.count; i++) {
        marks.getMatrixAt(i, m);
        at.setFromMatrixPosition(m);
        expect(marks.boundingSphere!.containsPoint(at)).toBe(true);
        const cell = worldToCell(at.x, at.z);
        chunks.add(chunkOfCell(cell));
        expect(W.burrows).toContain(cell);
        expect(placed.has(cell)).toBe(false);
        placed.add(cell);
        const c = cellCenter(cell);
        expect([at.x, at.z]).toEqual([c.x, c.z]);
        expect(at.y).toBeGreaterThan(0);
        expect(at.y).toBeLessThan(0.02);
      }
      expect(chunks.size).toBe(1);
    }
    expect(placed.size).toBe(W.burrows.length);
    const marks = meshes[0];
    const geo = marks.geometry;
    geo.computeBoundingBox();
    const size = geo.boundingBox!.getSize(new THREE.Vector3());
    expect(size.y).toBeCloseTo(0); // flat on the floor
    expect(Math.max(size.x, size.z)).toBeLessThan(CONFIG.CELL - CONFIG.WALL_T); // inside the cell's walls
    const mat = marks.material as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial); // lit by the sky: readable by day, faint by moonlight
    expect(mat.map).toBe(tex.burrow);
    expect(marks.castShadow).toBe(false);
  });
});

describe('partsMaterial', () => {
  test('is a smooth, vertex-coloured standard material, so the runners\' and the story\'s props sit in the same light as the base', () => {
    const m = partsMaterial();
    expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(m.flatShading).toBe(false);
    expect(m.vertexColors).toBe(true);
    expect(m.side).toBe(THREE.DoubleSide);
  });
});
