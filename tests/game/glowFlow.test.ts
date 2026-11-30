import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { glowStart, rootPulse, type GlowFigure } from '../../src/core/glow';
import { GlowFlow, type GlowParts } from '../../src/game/glowFlow';
import { HUSK_LOOKS } from '../../src/people/husks';
import { ROOT_GLOW } from '../../src/render/husk/glowLayer';
import type { StorySound } from '../../src/story/ids';
import type { GlowView } from '../../src/ui/glowMarks';

const SEED = 7;
const glowDays = (from: number): number[] => {
  const out: number[] = [];
  for (let d = from; out.length < 2; d++) if (glowStart(SEED, d) !== null) out.push(d);
  return out;
};
const [D, NEXT] = glowDays(1);
const S = glowStart(SEED, D)!;
const HUSKS = [{ id: 0, x: 1, z: 2, heading: 0 }, { id: 13, x: 5, z: 6, heading: 1 }];

function rig(over: Partial<{ hasMap: boolean; filming: boolean }> = {}) {
  const sets: { level: number; figures: GlowFigure[]; eye: unknown }[] = [];
  const sounds: StorySound[] = [];
  const mat = new THREE.MeshStandardMaterial();
  const ivy = [new THREE.Mesh(new THREE.BufferGeometry(), mat), new THREE.Mesh(new THREE.BufferGeometry(), mat)];
  const eye = { x: 0, y: 1.7, z: 0 };
  const ui: { glow: GlowView | null } = { glow: null };
  const state = { tp: { day: D, phase: 'night', t: S + 10 } as TimePoint, filming: over.filming ?? false };
  const parts: GlowParts = {
    seed: SEED, timePoint: () => state.tp, husks: () => HUSKS, ivy, eye: () => eye, ui,
    layer: { set: (level, figures, e) => void sets.push({ level, figures: figures.map((f) => ({ ...f })), eye: e }) },
    audio: { story: (id) => void sounds.push(id) }, hasMap: () => over.hasMap ?? true, seconds: () => 3.25, filming: () => state.filming,
  };
  return { flow: new GlowFlow(parts), sets, sounds, mat, eye, ui, state };
}

const FIGURES: GlowFigure[] = [
  { x: 1, z: 2, heading: 0, size: HUSK_LOOKS.you.size },
  { x: 5, z: 6, heading: 1, size: HUSK_LOOKS.sol.size },
];

describe('GlowFlow (stage 4 Task 8)', () => {
  test('in the glow: the layer, the UI and the roots hear level 1 and the figures', () => {
    const r = rig();
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)).toEqual({ level: 1, figures: FIGURES, eye: r.eye });
    expect(r.ui.glow).toEqual({ level: 1, marks: FIGURES, onMap: true });
    expect(r.mat.emissiveIntensity).toBeCloseTo(ROOT_GLOW * rootPulse(1, 3.25), 9);
  });

  test('the sound plays once a glow, and once more on the next glow night', () => {
    const r = rig();
    for (let i = 0; i < 100; i++) {
      r.state.tp = { day: D, phase: 'night', t: S + 3 + i * 0.1 };
      r.flow.draw(0.1, 0.1);
    }
    expect(r.sounds).toEqual(['glow']);
    r.state.tp = { day: NEXT, phase: 'night', t: glowStart(SEED, NEXT)! + 5 };
    r.flow.draw(0.1, 0.1);
    r.flow.draw(0.1, 0.1);
    expect(r.sounds).toEqual(['glow', 'glow']);
  });

  test('before it: level 0, no UI glow and no sound', () => {
    const r = rig();
    r.state.tp = { day: D, phase: 'night', t: S - 1 };
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)!.level).toBe(0);
    expect(r.ui.glow).toBeNull();
    expect(r.sounds).toEqual([]);
  });

  test('without a map the marks are off the map (Review Focus 5)', () => {
    const r = rig({ hasMap: false });
    r.flow.draw(0.016, 0.016);
    expect(r.ui.glow?.onMap).toBe(false);
  });

  test('while a scene films: level 0 to the layer, and no UI glow', () => {
    const r = rig({ filming: true });
    r.flow.draw(0.016, 0.016);
    expect(r.sets.at(-1)!.level).toBe(0);
    expect(r.ui.glow).toBeNull();
    expect(r.sounds).toEqual([]);
  });

  test('dispose turns it all off', () => {
    const r = rig();
    r.flow.draw(0.016, 0.016);
    r.flow.dispose();
    expect(r.sets.at(-1)!.level).toBe(0);
    expect(r.mat.emissiveIntensity).toBe(0);
    expect(r.ui.glow).toBeNull();
  });
});
