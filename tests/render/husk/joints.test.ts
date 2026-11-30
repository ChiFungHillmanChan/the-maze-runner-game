import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CORE_AT } from '../../../src/render/husk/pure/frame';
import {
  JOINTS, JOINT_FLOATS, JOINT_LEN, JOINT_OF, PART, PART_PIVOT, PIV, POSED_FLOATS, composeJoints, coreAt, restJoints,
} from '../../../src/render/husk/pure/joints';
import { P, POSE_KEYS, POSE_LEN, POSE_LIMITS, newPose, packPose, type Pose } from '../../../src/render/husk/pure/motion';
import { loadMotionMockup, type MockupRig } from './motionMockup';

// The joints (lane huskrig): the mockup's buildRig and applyPose as numbers, each of the 13 parts' transform from figure
// rest space into the figure's posed space, held to the mockup's own three.js rig, run from its text.

const M = loadMotionMockup();

function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `n` poses inside POSE_LIMITS, seeded: each channel uniform over its range, every fifth one at a corner of the box. */
function poses(n: number, seed: number): Pose[] {
  const r = mulberry32(seed), out: Pose[] = [];
  for (let i = 0; i < n; i++) {
    const p = newPose();
    for (const k of POSE_KEYS) {
      const [lo, hi] = POSE_LIMITS[k];
      p[k] = i % 5 === 4 ? (r() < 0.5 ? lo : hi) : lo + (hi - lo) * r();
    }
    out.push(p);
  }
  return out;
}

/** The mockup's rig, built as the page builds it, on its own figure's parts. */
function mockupRig(): MockupRig {
  const mat = new THREE.MeshBasicMaterial();
  return M.buildRig(M.huskC(), { stone: mat, root: mat });
}

/** Part p's transform in the mockup's scene: its joint's matrixWorld times the inverse of its bind (its pivot at rest), rows [R | t]. */
function mockupPart(rig: MockupRig, part: string): number[] {
  const piv = rig.J[M.JOINT_OF[part]].userData.piv as number[];
  const m = rig.J[M.JOINT_OF[part]].matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(-piv[0], -piv[1], -piv[2]));
  const e = m.elements; // column-major
  return [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]];
}

describe('the tables', () => {
  test('13 parts in texel order, each on its joint as the mockup\'s JOINT_OF has it', () => {
    expect(JOINT_LEN).toBe(13);
    expect(JOINT_FLOATS).toBe(12);
    expect(POSED_FLOATS).toBe(13 * 12);
    expect(JOINTS).toEqual(['pelvis', 'torso', 'head', 'upperL', 'foreL', 'upperR', 'foreR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']);
    expect([...JOINTS].sort()).toEqual(Object.keys(M.JOINT_OF).sort());
    JOINTS.forEach((name, i) => expect(PART[name], name).toBe(i));
    expect(JOINT_OF).toEqual(M.JOINT_OF);
  });

  test('the pivots are the mockup\'s PIV, both sides, and each part\'s is its joint\'s; the core is frame.ts\'s', () => {
    expect([PIV.pelvis, PIV.waist, PIV.neck]).toEqual([M.PIV.pelvis, M.PIV.waist, M.PIV.neck]);
    for (const [s, X] of [[-1, 'L'], [1, 'R']] as const) {
      expect(PIV[`hip${X}`], X).toEqual(M.PIV.hip(s));
      expect(PIV[`knee${X}`], X).toEqual(M.PIV.knee(s));
      expect(PIV[`ankle${X}`], X).toEqual(M.PIV.ankle(s));
      expect(PIV[`shoulder${X}`], X).toEqual(M.PIV.shoulder(s));
      expect(PIV[`elbow${X}`], X).toEqual(M.PIV.elbow(s));
    }
    const rig = mockupRig();
    JOINTS.forEach((name, i) => {
      expect(Array.from(PART_PIVOT.subarray(i * 3, i * 3 + 3)), name).toEqual(rig.J[M.JOINT_OF[name]].userData.piv);
    });
    expect([...CORE_AT]).toEqual(M.CORE_AT);
  });
});

describe('composeJoints', () => {
  test('the rest pose (all zeros) is no move: every part\'s transform is the identity, and restJoints writes the same', () => {
    const pose = new Float32Array(POSE_LEN), out = new Float32Array(POSED_FLOATS), rest = new Float32Array(POSED_FLOATS);
    composeJoints(pose, 0, out, 0);
    restJoints(rest, 0);
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    for (let p = 0; p < JOINT_LEN; p++) {
      expect(Array.from(rest.subarray(p * 12, p * 12 + 12)), JOINTS[p]).toEqual(id);
      out.subarray(p * 12, p * 12 + 12).forEach((v, k) => expect(v, `${JOINTS[p]} ${k}`).toBeCloseTo(id[k], 6));
    }
  });

  test('200 seeded poses inside POSE_LIMITS: every part\'s transform is the mockup rig\'s matrixWorld × inverse(bind) within 1e-5', () => {
    const rig = mockupRig(), packed = new Float32Array(POSE_LEN * 3), out = new Float32Array(POSED_FLOATS + 7);
    let worst = 0, where = '';
    for (const [i, p] of poses(200, 7).entries()) {
      // The mockup reads the pose as it is; ours reads it packed in float32, at an offset.
      for (const k of POSE_KEYS) p[k] = Math.fround(p[k]);
      M.applyPose(rig, p);
      rig.root.updateMatrixWorld(true);
      packPose(p, packed, POSE_LEN * (i % 3));
      composeJoints(packed, POSE_LEN * (i % 3), out, 7);
      for (let k = 0; k < JOINT_LEN; k++) {
        const want = mockupPart(rig, JOINTS[k]);
        for (let c = 0; c < 12; c++) {
          const d = Math.abs(out[7 + k * 12 + c] - want[c]);
          if (!(d <= worst)) { worst = d; where = `pose ${i} ${JOINTS[k]} ${c}`; }
        }
      }
    }
    expect(worst, where).toBeLessThan(1e-5);
  });

  test('a vertex authored in figure rest space lands where the mockup\'s scene puts it: each part\'s own vertices, posed', () => {
    const rig = mockupRig(), packed = new Float32Array(POSE_LEN), out = new Float32Array(POSED_FLOATS), rest = M.huskC();
    const v = new THREE.Vector3();
    let worst = 0, where = '', n = 0;
    for (const [i, p] of poses(12, 11).entries()) {
      for (const k of POSE_KEYS) p[k] = Math.fround(p[k]);
      M.applyPose(rig, p);
      rig.root.updateMatrixWorld(true);
      packPose(p, packed, 0);
      composeJoints(packed, 0, out, 0);
      for (const { obj } of rig.pieces) {
        const name = obj.name.replace(/^part:/, ''), k = PART[name as keyof typeof PART];
        if (k === undefined) continue; // the core: coreAt's
        for (const [c, mesh] of (obj.children as THREE.Mesh[]).entries()) {
          const kind = c === 0 ? 'stone' : 'root'; // buildRig adds a part's stone, then its root
          const authored = rest[name][kind]!.getAttribute('position'), placed = mesh.geometry.getAttribute('position');
          for (let j = 0; j < authored.count; j += 7) {
            v.fromBufferAttribute(placed, j).applyMatrix4(mesh.matrixWorld); // the mockup's: its geometry moved by -piv, under the joint
            const x = authored.getX(j), y = authored.getY(j), z = authored.getZ(j), o = k * 12;
            const ours = [
              out[o] * x + out[o + 1] * y + out[o + 2] * z + out[o + 3],
              out[o + 4] * x + out[o + 5] * y + out[o + 6] * z + out[o + 7],
              out[o + 8] * x + out[o + 9] * y + out[o + 10] * z + out[o + 11],
            ];
            const d = Math.max(Math.abs(ours[0] - v.x), Math.abs(ours[1] - v.y), Math.abs(ours[2] - v.z));
            n++;
            if (!(d <= worst)) { worst = d; where = `pose ${i} ${name} ${kind} ${j}`; }
          }
        }
      }
    }
    expect(n).toBeGreaterThan(5000);
    expect(worst, where).toBeLessThan(1e-5);
  });

  test('the ankle keeps the foot level, clamped to ±1 rad as the mockup\'s: a foot\'s turn about x is the body\'s pitch less the hip\'s and the knee\'s', () => {
    const rig = mockupRig(), packed = new Float32Array(POSE_LEN), out = new Float32Array(POSED_FLOATS);
    for (const [hip, knee, pitch] of [[0.3, 0.2, 0.1], [2.5, 0.1, -0.5], [-1.2, 2.4, 1.3], [0, 0, 0]]) {
      const p = newPose();
      Object.assign(p, { hipL: hip, kneeL: knee, hipR: hip, kneeR: knee, bodyPitch: pitch });
      M.applyPose(rig, p);
      rig.root.updateMatrixWorld(true);
      packPose(p, packed, 0);
      composeJoints(packed, 0, out, 0);
      for (const part of ['footL', 'footR'] as const) {
        const want = mockupPart(rig, part), o = PART[part] * 12;
        want.forEach((w, c) => expect(out[o + c], `${part} ${hip} ${knee} ${pitch} ${c}`).toBeCloseTo(w, 5));
      }
    }
  });
});

describe('coreAt', () => {
  test('the chest\'s core under the pose: the mockup\'s core mesh\'s world place, within 1e-5, read from a packed pose at an offset', () => {
    const rig = mockupRig(), packed = new Float32Array(POSE_LEN * 2), at = [0, 0, 0], w = new THREE.Vector3();
    for (const p of poses(60, 3)) {
      for (const k of POSE_KEYS) p[k] = Math.fround(p[k]);
      M.applyPose(rig, p);
      rig.root.updateMatrixWorld(true);
      packPose(p, packed, POSE_LEN);
      coreAt(packed, POSE_LEN, at);
      rig.core.getWorldPosition(w);
      expect(Math.max(Math.abs(at[0] - w.x), Math.abs(at[1] - w.y), Math.abs(at[2] - w.z))).toBeLessThan(1e-5);
    }
    // At rest it is CORE_AT.
    coreAt(new Float32Array(POSE_LEN), 0, at);
    at.forEach((v, i) => expect(v).toBeCloseTo(CORE_AT[i], 6));
  });
});

describe('nothing is allocated per call', () => {
  test('10 000 calls write their 156 numbers and nothing else: not the pose, not out outside its block', () => {
    const pose = new Float32Array(POSE_LEN * 4), out = new Float32Array(POSED_FLOATS * 3), core = new Float64Array(5);
    const r = mulberry32(5);
    for (let i = 0; i < pose.length; i++) pose[i] = (r() - 0.5) * 2;
    const before = Float32Array.from(pose);
    out.fill(Number.NaN);
    core.fill(Number.NaN);
    for (let i = 0; i < 10_000; i++) {
      composeJoints(pose, POSE_LEN * 2, out, POSED_FLOATS);
      coreAt(pose, POSE_LEN, core.subarray(1, 4));
    }
    expect(Array.from(pose)).toEqual(Array.from(before));
    for (let i = 0; i < out.length; i++) {
      const inside = i >= POSED_FLOATS && i < 2 * POSED_FLOATS;
      expect(Number.isNaN(out[i]), `${i}`).toBe(!inside);
    }
    expect([Number.isNaN(core[0]), Number.isNaN(core[4])]).toEqual([true, true]);
    expect(Array.from(core.subarray(1, 4)).every(Number.isFinite)).toBe(true);
  });

  test('joints.ts: everything between `// ---- per call` and `// ---- end of per call` makes no array, object, closure or string (the repo\'s scan)', () => {
    const src = readFileSync('src/render/husk/pure/joints.ts', 'utf8');
    const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const name of ['function composeJoints(', 'function coreAt(', 'function restJoints(', 'function body(', 'function place(', 'function turnX(', 'function turnY(', 'function turnZ(', 'function unbind(']) {
      expect(code, name).toContain(name);
    }
    for (const re of [
      /\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|subarray)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/,
      /\breturn\s*[[{]/, /[=(,:?]\s*\[/, /[=(,:?]\s*\{/, /\b(?:of|in)\s*[[{]/,
    ]) expect(code).not.toMatch(re);
    // Pure: no three, no DOM.
    expect(src).not.toMatch(/from 'three'|document\.|window\./);
  });

  test('joints.ts: the per-call code reads no field of an object (P, RIG, PIV, PART): their numbers are consts read at load', () => {
    // Chrome's V8 kept no type feedback for `P.<field>` on motion.ts' frozen export: body, leg and composeJoints dropped
    // out of optimised code about 40 times a minute, and unoptimised code boxes every double.
    const src = readFileSync('src/render/husk/pure/joints.ts', 'utf8');
    const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).toContain('function composeJoints(');
    // P.x, P?.x, P['x'], and a destructure of any of them.
    expect(code).not.toMatch(/\b(?:P|RIG|PIV|PART)\s*(?:\?\.|\.|\[)|\}\s*=\s*(?:P|RIG|PIV|PART)\b/);
  });

  test('P\'s channels are the ones composeJoints reads: every one but crack', () => {
    const src = readFileSync('src/render/husk/pure/joints.ts', 'utf8');
    for (const k of POSE_KEYS) expect(src.includes(`P.${k}`), k).toBe(k !== 'crack');
    expect(P.crack).toBe(18);
  });
});
