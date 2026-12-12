import * as THREE from 'three';
import { CORE_AT, CORE_R, type V3 } from '../husk/pure/frame';
import { part, type Part } from '../props';
import { tube } from '../propTube';
import type { Glow, Look } from '../storyProps';

const HUSK_STONE = 0x939d9a, HUSK_BONE = 0xb9bfbd, HUSK_ROOT = 0x443f38, HUSK_CRACK = 0x1a2422;
const HUSK_SEAM = 0x5de568, HUSK_CORE = 0xa6ff9b;
const SLEEP_GLOW: Glow = { size: 0.58, x: -0.125, y: 0.42, z: -0.11, color: HUSK_CORE, opacity: 0.34 };
const STIR_GLOW: Glow = { ...SLEEP_GLOW, size: 0.72, opacity: 0.64 };

function body() {
  const parts: Part[] = [];
  const stone = (at: V3, size: V3, color = HUSK_STONE, turn: V3 = [0, 0, 0]): void => {
    parts.push(part(new THREE.IcosahedronGeometry(1), color, at, turn, size));
  };
  const strand = (color: number, radius: number, end: number, ...pts: V3[]): void => {
    parts.push({ geo: tube(pts, radius, end, 5), color });
  };
  return { parts, stone, strand };
}

/** The long cleft in the stone mask, shared with the casts in the tanks. Faces -z, centred on at. */
export function huskMask(at: V3, tilt = 0, roll = 0): Part[] {
  const face = [
    part(new THREE.IcosahedronGeometry(1), HUSK_CRACK, [0, 0, 0], [0, 0, 0], [0.124, 0.187, 0.11]),
    part(new THREE.IcosahedronGeometry(1), HUSK_BONE, [-0.054, 0.015, -0.018], [0, 0, 0.06], [0.09, 0.19, 0.121]),
    part(new THREE.IcosahedronGeometry(1), 0xd5d9d6, [0.065, -0.006, -0.022], [0, 0, -0.035], [0.075, 0.177, 0.123]),
    { geo: tube([[-0.002, 0.15, -0.052], [0.015, 0.04, -0.112], [0, -0.01, -0.122], [0.01, -0.15, -0.059]], 0.012, 0.005), color: HUSK_SEAM },
  ];
  for (const p of face) p.geo.rotateX(tilt).rotateZ(roll).translate(...at);
  return face;
}

/**
 * The walking Husk's tall cleft stone, core, tendrils and three long fingers, curled up, its back towards the wall
 * (+z). The trunk lies on the cradle's pad. The roots go through it to the ground as this also plays without a bed.
 * Stirring lifts the mask and uncurls one hand.
 */
function sleeperParts(stirring: boolean): Part[] {
  const { parts, stone, strand } = body();
  const lift = stirring ? 0.24 : 0;
  parts.push(...huskMask([-0.403, 0.27 + lift, -0.057], stirring ? 0.62 : 1.03, stirring ? 0.25 : 0.85));
  strand(HUSK_ROOT, 0.066, 0.05, [-0.26, 0.26, 0.14], [-0.334, 0.25 + lift * 0.65, 0.093], [-0.4, 0.27 + lift, -0.01]);

  // Shoulder girdle, spine, pelvic stone, and the core caught in a nest of ribs.
  stone([-0.063, 0.24, 0.125], [0.282, 0.16, 0.183], HUSK_CRACK, [0, -0.2, 0]);
  stone([-0.014, 0.235, -0.037], [0.177, 0.116, 0.126], HUSK_ROOT);
  stone([0.236, 0.23, 0.11], [0.208, 0.15, 0.155], HUSK_STONE, [0, 0.38, 0]);
  stone([-0.125, 0.35, -0.054], [0.085, 0.082, 0.088], HUSK_CORE);
  for (let i = 0; i < 4; i++) {
    const x = -0.23 + i * 0.092;
    strand(i % 2 ? HUSK_STONE : HUSK_BONE, 0.04, 0.014,
      [x, 0.215, 0.265], [x - 0.03, 0.34, 0.22], [x, 0.39, 0.104], [x + 0.03, 0.36, 0.026]);
  }
  for (const side of [-1, 1]) {
    const y = 0.235 + side * 0.081;
    // Double-jointed legs drawn in tightly against the trunk. The ankle roots sink towards the floor.
    const knee: V3 = [0.06 + side * 0.029, y, -0.19];
    const ankle: V3 = [0.399, y - 0.022, -0.328 + side * 0.047];
    strand(HUSK_STONE, 0.077, 0.053, [0.29, y, 0.085], knee);
    strand(HUSK_BONE, 0.057, 0.04, knee, ankle);
    stone(knee, [0.082, 0.079, 0.075]);
    stone(ankle, [0.077, 0.056, 0.101], HUSK_STONE, [0, -0.61, 0]);
    stone([0.449, ankle[1] - 0.012, ankle[2] - 0.072], [0.063, 0.038, 0.092], HUSK_BONE, [0, -0.7, 0]);
    strand(HUSK_ROOT, 0.021, 0.012, [0.232, y, -0.089], [0.181, y + 0.076, -0.065], [0.11, y, 0.013], [0.146, y - 0.054, -0.081], [0.084, y, -0.167]);
    strand(HUSK_ROOT, 0.026, 0.01, [0.318, y, -0.259], [0.359, y + 0.049, -0.305], [0.378, y, -0.388], [0.455, -0.022, -0.485]);

    // The two forearms fold round the core. A three-fingered hand hangs off each wrist.
    const shoulder: V3 = [-0.252, y, 0.105];
    const elbow: V3 = [-0.078, y - 0.035, -0.197];
    const wrist: V3 = [-0.298, y - 0.016, -0.3 - side * 0.04];
    stone(shoulder, [0.09, 0.078, 0.107]);
    strand(HUSK_STONE, 0.053, 0.046, shoulder, elbow);
    strand(HUSK_BONE, 0.048, 0.036, elbow, wrist);
    strand(HUSK_ROOT, 0.014, 0.01, [-0.21, y, wrist[2] + 0.079], [-0.238, y + 0.037, wrist[2] + 0.037], [-0.264, y, wrist[2] - 0.028], [-0.226, y - 0.066, wrist[2]], [-0.165, y - 0.023, -0.243]);
    stone(elbow, [0.048, 0.056, 0.059], HUSK_CRACK);
    stone(wrist, [0.067, 0.046, 0.051]);
    for (const finger of [-1, 0, 1]) {
      const z = wrist[2] + 0.04 * finger;
      const reach = side > 0 && stirring ? 0.13 : 0;
      strand(HUSK_BONE, 0.014, 0.005, [-0.324, wrist[1], z], [-0.425, y + reach, z + finger * 0.018], [-0.483, y - 0.075 + reach, z + finger * 0.029]);
    }
  }
  // Dark harness and uneven branches running across the limbs into the cradle.
  strand(HUSK_ROOT, 0.035, 0.018, [0.134, 0, -0.225], [0.174, 0.165, -0.131], [0.161, 0.34, -0.019], [0.153, 0.389, 0.127], [0.14, 0.305, 0.24], [0.207, 0, 0.43]);
  strand(HUSK_ROOT, 0.03, 0.015, [-0.5, 0, 0.25], [-0.385, 0.346, 0.17], [-0.249, 0.408, 0.11], [-0.188, 0.369, -0.116], [-0.124, 0.222, -0.23], [-0.21, 0, -0.396]);
  strand(HUSK_SEAM, 0.009, 0.004, [-0.081, 0.365, -0.026], [-0.025, 0.337, -0.05], [0.038, 0.316, -0.092], [0.096, 0.337, -0.184], [0.129, 0.354, -0.226], [0.229, 0.357, -0.26]);
  strand(HUSK_SEAM, 0.012, 0.005, [-0.13, 0.378, -0.095], [-0.095, 0.334, -0.18], [-0.208, 0.33, -0.288], [-0.292, 0.349, -0.342]);
  return parts;
}

/**
 * A name called correctly brings the same creature to its feet. Its face and core point down -z,
 * towards the person leading it. Keep the long arms and legs asymmetrical in the trailing pose.
 */
function followerParts(): Part[] {
  const { parts, stone, strand } = body();
  parts.push(...huskMask([0, 2.328, -0.14], 0.31, -0.145));
  strand(HUSK_ROOT, 0.075, 0.052, [0, 1.88, 0], [0, 2.1, -0.025], [0, 2.289, -0.151]);
  stone([0, 1.527, 0], [0.24, 0.554, 0.167], HUSK_CRACK, [-0.13, 0, 0]);
  stone([0, 1.061, 0], [0.19, 0.151, 0.13]);
  stone(CORE_AT, [CORE_R, CORE_R, CORE_R], HUSK_CORE);
  for (const side of [-1, 1]) {
    const shoulder: V3 = [side * 0.238, 1.943, -0.036];
    const elbow: V3 = [side * 0.328, 1.286, 0.017 + side * 0.115];
    const wrist: V3 = [side * 0.258, 0.655, -0.112 + side * 0.085];
    const knee: V3 = [side * 0.137, 0.561, -0.063 - side * 0.061];
    const ankle: V3 = [side * 0.154, 0.086, 0.019 - side * 0.119];
    stone(shoulder, [0.104, 0.101, 0.139], HUSK_BONE);
    strand(HUSK_STONE, 0.065, 0.04, shoulder, elbow);
    stone(elbow, [0.065, 0.062, 0.072], HUSK_CRACK);
    strand(HUSK_BONE, 0.051, 0.037, elbow, wrist);
    stone(wrist, [0.056, 0.072, 0.066]);
    for (const finger of [-1, 0, 1]) {
      const x = wrist[0] + finger * 0.034;
      strand(HUSK_BONE, 0.018, 0.006, [x, 0.616, wrist[2]], [x + finger * 0.02, 0.467, wrist[2] - 0.017], [x + finger * 0.022, 0.325, wrist[2] - 0.085]);
    }
    strand(HUSK_STONE, 0.082, 0.058, [side * 0.107, 1.067, 0], knee);
    stone(knee, [0.081, 0.072, 0.071], HUSK_BONE);
    strand(HUSK_BONE, 0.066, 0.058, knee, ankle);
    stone([ankle[0], 0.065, ankle[2] - 0.025], [0.094, 0.076, 0.156]);
    // Pale ribs and roots wrapping the limbs, with one torn root trailing from the spine.
    for (let i = 0; i < 4; i++) {
      const y = 1.886 - i * 0.146, x = side * (0.211 - 0.016 * i);
      strand(HUSK_BONE, 0.042, 0.025, [0, y, 0.084], [x, y, -0.009], [x * 0.625, y - 0.113, -0.147], [side * 0.05, y - 0.105, -0.141]);
    }
    strand(HUSK_ROOT, 0.024, 0.012, [side * 0.13, 1.921, -0.123], [side * 0.304, 1.832, -0.066], [side * 0.227, 1.526, -0.019], elbow, [side * 0.376, 1.196, elbow[2]], wrist);
    strand(HUSK_ROOT, 0.021, 0.009, [side * 0.053, 1.136, -0.086], [side * 0.211, 0.86, -0.078], [side * 0.114, 0.66, knee[2] + 0.059], [side * 0.097, 0.495, knee[2] - 0.054], [side * 0.225, 0.315, ankle[2] - 0.034], ankle);
    strand(HUSK_ROOT, 0.031, 0.004, [0, 1.552, 0.078], [side * 0.179, 1.362, 0.197], [side * 0.197, 0.983, 0.23], [side * 0.161, 0.776, 0.269]);
    strand(HUSK_SEAM, 0.013, 0.004, CORE_AT, [side * 0.08, 1.797, -0.153], [side * 0.172, 1.829, -0.103], shoulder);
  }
  return parts;
}

export const SLEEPER_ASLEEP: Look = { parts: () => sleeperParts(false), glow: SLEEP_GLOW };
export const SLEEPER_STIRRING: Look = { parts: () => sleeperParts(true), glow: STIR_GLOW };
export const FOLLOWER: Look = {
  parts: followerParts,
  glow: { size: 0.79, y: CORE_AT[1], z: CORE_AT[2] - CORE_R, color: HUSK_CORE, opacity: 0.42 },
};
