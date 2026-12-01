import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { GLOW, glowStart, rootPulse, type GlowFigure } from '../../src/core/glow';
import { GlowFlow, type GlowParts } from '../../src/game/glowFlow';
import type { NpcId } from '../../src/people/cast';
import { HUSK_COUNT, HUSK_LOOKS, HUSK_OWNERS } from '../../src/people/husks';
import { ROOT_GLOW } from '../../src/render/husk/glowLayer';
import type { GlowView } from '../../src/ui/glowMarks';

const SEED = 7;
const glowDays = (from: number): number[] => {
  const out: number[] = [];
  for (let d = from; out.length < 2; d++) if (glowStart(SEED, d) !== null) out.push(d);
  return out;
};
const [D, NEXT] = glowDays(1);
const S = glowStart(SEED, D)!;
const HUSKS = [{ id: 9, x: 1, z: 2, heading: 0 }, { id: 2, x: 5, z: 6, heading: 1 }]; // NPC_10 (yours) and NPC_03 (Oren's)

function rig(over: Partial<{ hasMap: boolean; filming: boolean; extra: NpcId[]; husks: typeof HUSKS }> = {}) {
  const sets: { level: number; figures: GlowFigure[]; eye: unknown }[] = [];
  /** The drone as the engine was told it, frame by frame: the glow's own level, and whether a scene hushes it. */
  const drone: [level: number, hushed: boolean][] = [];
  const mat = new THREE.MeshStandardMaterial();
  const ivy = [new THREE.Mesh(new THREE.BufferGeometry(), mat), new THREE.Mesh(new THREE.BufferGeometry(), mat)];
  const eye = { x: 0, y: 1.7, z: 0 };
  const ui: { glow: GlowView | null } = { glow: null };
  const state = { tp: { day: D, phase: 'night', t: S + 10 } as TimePoint, filming: over.filming ?? false };
  const parts: GlowParts = {
    seed: SEED, timePoint: () => state.tp, husks: () => over.husks ?? HUSKS, extra: () => over.extra ?? [], ivy, eye: () => eye, ui,
    layer: { set: (level, figures, e) => void sets.push({ level, figures: figures.map((f) => ({ ...f })), eye: e }) },
    audio: { glow: (level, hushed) => void drone.push([level, hushed]) }, hasMap: () => over.hasMap ?? true, seconds: () => 3.25, filming: () => state.filming,
  };
  return { flow: new GlowFlow(parts), sets, drone, mat, eye, ui, state };
}

const FIGURES: GlowFigure[] = [
  { x: 1, z: 2, heading: 0, size: HUSK_LOOKS.you.size },
  { x: 5, z: 6, heading: 1, size: HUSK_LOOKS.oren.size },
];

describe('GlowFlow (stage 4 Task 8)', () => {
  // Beta 15c: a Husk of someone cut this run (story.husks.extra, ids from HUSK_COUNT) glowed at a stock Husk's size.
  test("an extra Husk glows at its owner's size: the run's cut, as the herd draws it (huskSystem's lookOf)", () => {
    const owner = (Object.keys(HUSK_LOOKS) as (keyof typeof HUSK_LOOKS)[]).find((k) => HUSK_LOOKS[k].size !== 1 && !(HUSK_OWNERS as readonly string[]).includes(k))! as NpcId;
    const r = rig({ extra: [owner], husks: [{ id: HUSK_COUNT, x: 3, z: 4, heading: 0.5 }] });
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)!.figures).toEqual([{ x: 3, z: 4, heading: 0.5, size: HUSK_LOOKS[owner as keyof typeof HUSK_LOOKS].size }]);
  });

  test('in the glow: the layer, the UI and the roots hear level 1 and the figures', () => {
    const r = rig();
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)).toEqual({ level: 1, figures: FIGURES, eye: r.eye });
    expect(r.ui.glow).toEqual({ level: 1, marks: FIGURES, onMap: true });
    expect(r.mat.emissiveIntensity).toBeCloseTo(ROOT_GLOW * rootPulse(1, 3.25), 9);
  });

  test('the drone is told the glow\'s level every frame, for as long as it lasts: up over 2 s, down over the last 3 (spec 7.2)', () => {
    const r = rig();
    const at = (t: number): [number, boolean] => {
      r.state.tp = { day: D, phase: 'night', t };
      r.flow.draw(0.1, 0.1);
      return r.drone.at(-1)!;
    };
    expect(at(S - 0.5)).toEqual([0, false]);
    expect(at(S + 1)).toEqual([0.5, false]); // halfway up
    expect(at(S + 10)).toEqual([1, false]);
    expect(at(S + 10)).toEqual([1, false]); // a talk holds the clock: the drone holds with it, however long
    expect(at(S + GLOW.seconds - 1.5)).toEqual([0.5, false]); // halfway down
    expect(at(S + GLOW.seconds)).toEqual([0, false]);
    expect(r.drone).toHaveLength(6); // once a frame, no more
    // And again on the next glow night.
    r.state.tp = { day: NEXT, phase: 'night', t: glowStart(SEED, NEXT)! + 5 };
    r.flow.draw(0.1, 0.1);
    expect(r.drone.at(-1)).toEqual([1, false]);
  });

  test('a glow cut short takes its sound with it: a sleep to dawn, and nothing plays into the morning (RN-3)', () => {
    const r = rig();
    r.flow.draw(0.1, 0.1);
    expect(r.drone.at(-1)).toEqual([1, false]);
    r.state.tp = { day: D + 1, phase: 'dawn', t: 0 }; // slept: the clock jumps
    r.flow.draw(0.1, 0.1);
    expect(r.drone.at(-1)).toEqual([0, false]);
    r.state.tp = { day: D + 1, phase: 'day', t: 30 };
    r.flow.draw(0.1, 0.1);
    expect(r.drone.at(-1)).toEqual([0, false]);
  });

  test('a scene hushes the drone while it films, and it comes back with the glow after, watched or skipped (RN-3)', () => {
    const r = rig();
    r.flow.draw(0.1, 0.1);
    r.state.filming = true;
    r.flow.draw(0.1, 0.1);
    expect(r.drone.at(-1)).toEqual([1, true]); // the glow's own level still: only hushed
    r.state.filming = false; // the scene's time stood still, so the glow goes on where it was
    r.flow.draw(0.1, 0.1);
    expect(r.drone.at(-1)).toEqual([1, false]);
    expect(r.ui.glow?.level).toBe(1);
  });

  test('before it: level 0, no UI glow and no drone', () => {
    const r = rig();
    r.state.tp = { day: D, phase: 'night', t: S - 1 };
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)!.level).toBe(0);
    expect(r.ui.glow).toBeNull();
    expect(r.drone).toEqual([[0, false]]);
  });

  test('without a map the marks are off the map (Review Focus 5)', () => {
    const r = rig({ hasMap: false });
    r.flow.draw(0.016, 0.016);
    expect(r.ui.glow?.onMap).toBe(false);
  });

  test('while a scene films: level 0 to the layer, no UI glow, and the drone hushed', () => {
    const r = rig({ filming: true });
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)!.level).toBe(0);
    expect(r.ui.glow).toBeNull();
    expect(r.drone).toEqual([[1, true]]);
  });

  test('dispose turns it all off', () => {
    const r = rig();
    r.flow.draw(0.016, 0.016);
    r.flow.dispose();
    expect(r.sets.at(-1)!.level).toBe(0);
    expect(r.mat.emissiveIntensity).toBe(0);
    expect(r.ui.glow).toBeNull();
    expect(r.drone.at(-1)).toEqual([0, false]); // and its drone stops: the engine outlives the run
  });
});
