import { CONFIG } from '../config';
import { YARD_CENTRE } from '../core/grid';
import { activeShift, shiftPoseAt } from '../core/timeline';
import { shiftWallCenter } from '../core/wallBoxes';
import { createWorld } from '../core/world';
import { liveBoxSource, type BoxSource } from '../game/collision';
import { Locomotion } from '../game/locomotion';
import { newPlayer, type MoveInput } from '../game/player';

/** Repeatable controller drills for the console and tests. No live game, renderer or save slot is touched. */
export function motionReplay(hz: number, drill: 'corner' | 'hops' | 'blocked' | 'slide' = 'corner') {
  if (!Number.isInteger(hz) || hz < 10 || hz > 1000) throw new RangeError('Expected a frame rate between 10 and 1000');
  const m = new Locomotion(), p = newPlayer(YARD_CENTRE);
  const input: MoveInput = { forward: 1, strafe: 0, sprint: true, crouch: false, lookDX: 0, lookDY: 0 };
  const wall = [{ minX: -50, maxX: 50, minZ: -1, maxZ: -CONFIG.PLAYER.radius, line: 'x' as const, moving: false }];
  let boxes: BoxSource = () => [];
  const world = drill === 'slide' ? createWorld(20261126) : null;
  if (world) Object.assign(p, { x: 175.3, z: 202, yaw: Math.PI / 2 });
  if (drill === 'blocked') boxes = () => wall;
  if (drill === 'corner') boxes = () => [{ line: 'z', minX: 8, maxX: 8.6, minZ: -30, maxZ: 30, moving: false }];
  const count = hz * (world ? CONFIG.SHIFT_DURATION : 6);
  return Array.from({ length: count }, (_, i) => {
    const t = i / hz;
    const tp = { day: 1, phase: 'night' as const, t: (i + 1) / hz };
    if (world) {
      boxes = liveBoxSource(world, tp, 1);
      input.forward = 0;
    } else if (drill === 'corner') {
      input.lookDX = t === 1 ? Math.PI / 2 : 0;
      input.jump = t === 3;
      input.strafe = t >= 2 && t < 4 ? 1 : 0;
      input.forward = Number(t < 4);
      input.sprint = t < 4;
    } else if (drill === 'hops') input.jump = i > 0 && i % hz === 0;
    m.step(p, input, boxes, 1 / hz, 1, false, true);
    const f = m.flight;
    const wallZ = world ? shiftWallCenter(world.shiftWalls[14], shiftPoseAt(world, tp)[14]).z : null;
    return {
      tick: m.ticks, time: tp.t, x: p.x, z: p.z, height: f?.h ?? 0, speed: f ? Math.hypot(f.vx, f.vz) : m.speed,
      stamina: p.stamina, noisy: p.noisy, nx: m.normalX, nz: m.normalZ, launch: m.launched, land: m.landed,
      impact: m.impact, airPhase: f ? f.t / f.duration : null, wave: world ? activeShift(tp) : -1, wallZ,
    };
  });
}
