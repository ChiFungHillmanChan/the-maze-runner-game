import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pose, PoseKey } from '../../../src/render/husk/pure/motion';

// The approved motion mockup (docs/superpowers/specs/2026-11-29-husk-motion/mockup-motion.html), its rig run from its own
// text as the page runs it: the POSE section (its RIG and POSE_LIMITS), the small maths, the figure (huskC re-rigged into
// parts, PIV, CORE_AT) and the rig (JOINT_OF, buildRig, applyPose), with THREE and BufferGeometryUtils passed in. CORE_COLOR,
// which the rig's core reads, is the page's own (its renderer section).

export const MOCKUP_MOTION = 'docs/superpowers/specs/2026-11-29-husk-motion/mockup-motion.html';

type V3 = [number, number, number];
type Side = (s: number) => V3;
/** One part's two meshes, as huskC().build() gives them (a part may have no root). */
export type MockupParts = Record<string, { stone?: THREE.BufferGeometry; root?: THREE.BufferGeometry }>;
export interface MockupRig {
  readonly root: THREE.Group;
  readonly sinkG: THREE.Group;
  readonly J: Record<string, THREE.Group>;
  readonly core: THREE.Mesh;
  readonly pieces: { obj: THREE.Object3D; home: THREE.Object3D }[];
}
export interface MotionMockup {
  readonly PIV: { pelvis: V3; waist: V3; neck: V3; hip: Side; knee: Side; ankle: Side; shoulder: Side; elbow: Side };
  readonly JOINT_OF: Record<string, string>;
  readonly CORE_AT: V3;
  readonly TILE_STONE: number;
  readonly TILE_ROOT: number;
  readonly RIG: Record<string, number>;
  readonly POSE_LIMITS: Record<PoseKey, [number, number]>;
  readonly POSE_KEYS: PoseKey[];
  huskC(): MockupParts;
  buildRig(parts: MockupParts, mats: Record<'stone' | 'root', THREE.Material>): MockupRig;
  applyPose(rig: MockupRig, pose: Pose): void;
}

const html = readFileSync(MOCKUP_MOTION, 'utf8');

/** The page's text from the line `open` begins to the line `close` begins. */
function section(open: string, close: string): string {
  const from = html.indexOf(open), to = html.indexOf(close, from);
  if (from < 0 || to < 0) throw new Error(`the motion mockup has no section ${open}`);
  return html.slice(from, to);
}

export function loadMotionMockup(): MotionMockup {
  const code = [
    section('// ---- POSE: port target', '// ---- END POSE'),
    section('// ---- Small maths and noise', '// ---- PAINT:'),
    section('// ---- The figure: huskC', '// ---- Renderer, scene, lights'),
    section('// ---- The rig: one mesh per part', '// ---- The maze corridor'),
  ].join('\n');
  const run = new Function('THREE', 'mergeGeometries', 'mergeVertices', `const CORE_COLOR = new THREE.Color(0xbfff9a);
${code}
return { PIV, JOINT_OF, CORE_AT, TILE_STONE, TILE_ROOT, RIG, POSE_LIMITS, POSE_KEYS, huskC, buildRig, applyPose };`);
  return run(THREE, mergeGeometries, mergeVertices) as MotionMockup;
}
