import * as THREE from 'three';
import { expect, test } from 'vitest';
import { keepsakeGeometry, roomLook, RoomView } from '../../src/render/roomView';
import { ENDING_IDS } from '../../src/story/ids';
import { cellToWorld, spotOf } from '../../src/story/room';

// Beta stage 13: your room drawn: the shelves, a keepsake on its spot for each ending found (two of them moving), the
// logs put down, and a keepsake's close-up before the camera over a dim shell.

const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => void ((o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh)));
  return out;
};

test('every keepsake has a model of a few primitives, about a quarter metre across, standing on its foot', () => {
  for (const id of ENDING_IDS) {
    const g = keepsakeGeometry(id, false);
    g.computeBoundingBox();
    const b = g.boundingBox!, size = b.getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.y, size.z), id).toBeGreaterThan(0.08);
    expect(Math.max(size.x, size.y, size.z), id).toBeLessThan(0.32);
    expect(b.min.y, id).toBeGreaterThan(-0.07); // dc's shadow sits a little under its floating foot
    expect(g.getAttribute('color').count, id).toBe(g.getAttribute('position').count);
    g.dispose();
  }
});

test('the shelves alone, then the found keepsakes: still ones merged, the frozen log and the floating wall apart', () => {
  const scene = new THREE.Scene();
  const v = new RoomView(scene);
  v.setShelf([]);
  const room = scene.getObjectByName('room')!;
  expect(meshes(room)).toHaveLength(1); // the boards
  v.setShelf(['sunset', 'crash', 'dc', 'nowall']);
  const ms = meshes(room);
  expect(ms).toHaveLength(3);
  const crash = ms.find((m) => Math.abs(m.position.x - spotOf('crash').x) < 1e-9 && Math.abs(m.position.z - spotOf('crash').z) < 1e-9)!;
  expect(crash).toBeDefined();
  const dc = ms.find((m) => m !== crash && m.position.lengthSq() > 0)!;
  const y0 = dc.position.y;
  v.frame(new THREE.PerspectiveCamera(), 0.1, 1.0);
  expect(dc.position.y).not.toBe(y0); // it bobs
  v.setShelf(['sunset', 'crash', 'dc', 'nowall']); // the same shelf: nothing rebuilt
  expect(meshes(room)).toEqual(ms);
  v.dispose();
  expect(scene.getObjectByName('room')).toBeUndefined();
});

test('logs put down lie on their cells; none put down, none drawn', () => {
  const scene = new THREE.Scene();
  const v = new RoomView(scene);
  v.setShelf([]);
  v.setPlaced([{ item: 'log', gx: 0, gz: -2, turn: 1 }, { item: 'log', gx: 1, gz: -1, turn: 0 }]);
  const room = scene.getObjectByName('room')!;
  expect(meshes(room)).toHaveLength(2);
  const logs = meshes(room)[1];
  logs.geometry.computeBoundingBox();
  const b = logs.geometry.boundingBox!;
  const w = cellToWorld(0, -2);
  expect(b.containsPoint(new THREE.Vector3(w.x, 0.1, w.z))).toBe(true);
  v.setPlaced([]);
  expect(meshes(room)).toHaveLength(1);
});

test('the close-up: the keepsake before the camera over a dim shell, drawn after the room, turning; put away, gone', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(20, 1.6, 12);
  scene.add(camera);
  const look = roomLook(scene, () => camera);
  look.setShelf(['first']);
  look.closeUp('first');
  look.frame(0.5, 0.5);
  const room = scene.getObjectByName('room')!;
  const [shell, k] = meshes(room).filter((m) => m.renderOrder > 0).sort((a, b) => a.renderOrder - b.renderOrder);
  expect(shell.position.distanceTo(camera.position)).toBeLessThan(1e-6);
  expect(k.position.distanceTo(camera.position)).toBeCloseTo(0.7, 5);
  expect((shell.material as THREE.Material).depthTest).toBe(false);
  expect((k.material as THREE.Material).transparent).toBe(true); // sorted after the shell
  const q = k.quaternion.clone();
  look.frame(0.5, 1.0);
  expect(k.quaternion.angleTo(q)).toBeGreaterThan(0.1);
  look.closeUp(null);
  expect(meshes(room).filter((m) => m.renderOrder > 0)).toEqual([]);
  look.dispose();
});
