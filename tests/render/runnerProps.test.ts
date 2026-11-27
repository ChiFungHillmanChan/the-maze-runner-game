import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_WALL_FACE, toWorld } from '../../src/core/baseLayout';
import { YARD_CENTRE } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { liveBoxSource } from '../../src/game/collision';
import { newPlayer, stepPlayer } from '../../src/game/player';
import { CHART_BOARD, COURSE } from '../../src/people/runnerPlaces';
import { runnerProps } from '../../src/render/runnerProps';

const T = CONFIG.RUNNER_TEST;
const mesh = runnerProps();
const pos = mesh.geometry.getAttribute('position');
/** Every vertex of the merged mesh, in the world (the mesh stands untransformed in the scene). */
const verts = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
/** The box round the vertices within `r` m of (x, z) across the ground, or null with none there. */
function columnAt(x: number, z: number, r: number): THREE.Box3 | null {
  const near = verts.filter((v) => Math.hypot(v.x - x, v.z - z) <= r);
  return near.length ? new THREE.Box3().setFromPoints(near) : null;
}

describe('runnerProps', () => {
  test('the course and the board are one mesh: one draw', () => {
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(Array.isArray(mesh.material)).toBe(false);
    expect(mesh.geometry.groups.length).toBeLessThanOrEqual(1);
    expect(mesh.children).toHaveLength(0);
    // It holds the start post, standing at COURSE.post...
    const start = columnAt(COURSE.post.x, COURSE.post.z, 0.5);
    expect(start).not.toBeNull();
    expect(start!.max.y).toBeGreaterThan(1);
    // ...the pale band on the east wall's face, across the line and at the face...
    const band = verts.filter((v) => v.x > COURSE.wallX);
    expect(band.length).toBeGreaterThan(0);
    const b = new THREE.Box3().setFromPoints(band);
    expect(b.min.z).toBeLessThan(COURSE.line);
    expect(b.max.z).toBeGreaterThan(COURSE.line);
    expect(b.max.x).toBeGreaterThanOrEqual(BASE_WALL_FACE);
    // ...and the board on the Chart House's east face: out of the face toward CHART_BOARD but short of it, centred on
    // the face's middle, at a reading height.
    const house = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
    const face = toWorld(house, house.w / 2, 0);
    const reach = Math.hypot(CHART_BOARD.x - face.x, CHART_BOARD.z - face.z);
    const n = { x: (CHART_BOARD.x - face.x) / reach, z: (CHART_BOARD.z - face.z) / reach };
    const local = verts.map((v) => {
      const dx = v.x - face.x, dz = v.z - face.z;
      return { out: dx * n.x + dz * n.z, across: dz * n.x - dx * n.z, y: v.y };
    });
    const board = local.filter((l) => l.out > -1e-6 && l.out < reach && Math.abs(l.across) < 2);
    expect(board.length).toBeGreaterThan(0);
    const across = board.map((l) => l.across), ys = board.map((l) => l.y);
    expect((Math.min(...across) + Math.max(...across)) / 2).toBeCloseTo(0, 9);
    expect(Math.max(...board.map((l) => l.out))).toBeLessThan(reach / 2);
    expect(Math.min(...ys)).toBeGreaterThan(0.5);
    expect(Math.max(...ys)).toBeLessThan(CONFIG.PLAYER.eye + 1);
  });

  test('each pair of posts stands halfWidth either side of the line at its x', () => {
    for (const fx of COURSE.flags) {
      // Everything standing within a metre of the pair's x is the pair itself: two posts, nothing between them.
      const here = verts.filter((v) => Math.abs(v.x - fx) < 1);
      for (const v of here) expect(Math.abs(Math.abs(v.z - COURSE.line) - T.halfWidth), `x ${fx}`).toBeLessThan(0.5);
      for (const side of [-1, 1]) {
        const post = columnAt(fx, COURSE.line + side * T.halfWidth, 0.5);
        expect(post, `x ${fx} side ${side}`).not.toBeNull();
        expect((post!.min.x + post!.max.x) / 2).toBeCloseTo(fx, 9);
        expect((post!.min.z + post!.max.z) / 2).toBeCloseTo(COURSE.line + side * T.halfWidth, 9);
        expect(post!.min.y).toBeCloseTo(0, 9); // standing on the ground
        expect(post!.max.y).toBeGreaterThan(1); // and up where a runner sees it
      }
    }
  });

  test('none of it is solid: a player walks straight through a post', () => {
    const world = createWorld(1);
    const boxes = liveBoxSource(world, { day: T.day, phase: 'day', t: CONFIG.DAY / 2 }, 1);
    // The north post of each pair, and the start post (the south posts stand closer to the wall than a player can).
    for (const at of [...COURSE.flags.map((x) => ({ x, z: COURSE.line - T.halfWidth })), COURSE.post]) {
      const p = { ...newPlayer(YARD_CENTRE), x: at.x - 1, z: at.z, yaw: Math.PI / 2 };
      const ahead = { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false };
      for (let i = 0; i < 30; i++) stepPlayer(p, ahead, boxes, 1 / 60);
      expect(p.x).toBeCloseTo(at.x - 1 + 30 * (CONFIG.PLAYER.walk / 60), 9);
      expect(p.z).toBeCloseTo(at.z, 9);
    }
  });
});
