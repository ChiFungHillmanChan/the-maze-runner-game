import * as THREE from 'three';

// Auto's test's two parts after stage 2's grass and tree (R6-9's lever, stage 1b ledger 479): what the game's yard draws
// that the test's scene did not, so the test's time tracks the game's on Medium (R6-9: 1.0 to 1.3 times it).
// - The card layer (buildProbeCards): a stand of crowns of cut-out cards down the test's corridor, the forest's edge as
//   the yard sees it. They are the test's own tree's cards and their material (buildTree's foliage: alpha-to-coverage
//   over an alpha test, writing depth, casting and taking shadows), so they are drawn the way the game's leaves are, by
//   the program the tree already builds, and they thin with Detail distance with the tree's cards.
// - The sheet (buildProbeSheet): one blended quad standing across the view, writing no depth, casting and taking no
//   shadow, as the fire's haze and smoke and the corridors' mist are blended in the game.
// Each is a part of its own, named, made once with the scene and freed with it (buildProbeScene), so a later part (the
// Husk herd) joins the scene the same way. Nothing here runs per frame.

/** The card layer's name in the probe's scene. */
export const PROBE_CARDS = 'probe:cards';
/** The sheet's name in the probe's scene. */
export const PROBE_SHEET = 'probe:sheet';

/**
 * Where the card layer's crowns stand, each at its foot on the ground ([x, z], m): down the corridor's middle (the camera
 * stands at (4, 30) looking down -z between the slab columns at x = 0 and x = 8), from 8 m in front of the eye, past the
 * tree, a step of STAND.dz apart, a little to either side in turn, each turned its own way: a forest edge seen close, the
 * crowns overlapping on the screen as the yard's do, so their cut-out cards are drawn layer on layer. Sized by R6-9's
 * first calibration (on High, 4 times smoothed, where alpha to coverage costs, they add about 1.8 ms of chip time on
 * this M5; on Medium nothing measurable): see PROBE_LOOK.
 */
const STAND = { crowns: 24, x: [2.5, 5.5], z0: 22, dz: 1.5, turn: 2.4 } as const;
export const CARD_STAND: readonly (readonly [x: number, z: number])[] = Array.from({ length: STAND.crowns }, (_, i) => [STAND.x[i % STAND.x.length], STAND.z0 - i * STAND.dz] as const);

/**
 * The sheet: SHEET.width x SHEET.height m standing on the ground 4 m in front of the camera's eye (z = SHEET.z), across the
 * corridor, facing it, so it covers the view from the ground up, about four fifths of the screen: one layer standing in
 * for all of the yard's blended ones (the fire's haze, flames and sparks, the walls' dust, the paths' glow) where they
 * stand together. Its colour a grey haze, as thin as the game's (SHEET.opacity). Sized by R6-9's first calibration.
 */
const SHEET = { x: 4, z: 26, width: 30, height: 8, opacity: 0.3, color: 0xb8c0c8 } as const;

/**
 * The card layer over `leaves`, the test's tree's cards: an instance a crown of CARD_STAND, sharing the tree's card
 * geometry (its draw range, which Detail distance sets) and its material (its card, the probe's own or the painted one).
 * Coloured white per instance as the tree's cards are, so the program is the tree's; given a culling sphere round every
 * crown's reach (the tree's), so three never computes one, and culled off, as every mesh of the test is (R15j).
 */
export function buildProbeCards(leaves: THREE.InstancedMesh): THREE.InstancedMesh {
  const cards = new THREE.InstancedMesh(leaves.geometry, leaves.material, CARD_STAND.length);
  cards.name = PROBE_CARDS;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0), white = new THREE.Color(1, 1, 1), reach = new THREE.Sphere(), all = new THREE.Sphere();
  CARD_STAND.forEach(([x, z], i) => {
    cards.setMatrixAt(i, m.compose(p.set(x, 0, z), q.setFromAxisAngle(up, i * STAND.turn), one));
    cards.setColorAt(i, white);
    reach.copy(leaves.boundingSphere!).applyMatrix4(m);
    if (i === 0) all.copy(reach);
    else all.union(reach);
  });
  cards.boundingSphere = all;
  cards.castShadow = cards.receiveShadow = true;
  cards.frustumCulled = false;
  return cards;
}

/** The sheet, over `map` (the probe's own: the slabs' noise), blended and writing no depth, culled off (R15j). */
export function buildProbeSheet(map: THREE.Texture): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({
    map, color: SHEET.color, transparent: true, opacity: SHEET.opacity, depthWrite: false, fog: true, side: THREE.FrontSide,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(SHEET.width, SHEET.height), material);
  sheet.name = PROBE_SHEET;
  sheet.position.set(SHEET.x, SHEET.height / 2, SHEET.z);
  sheet.castShadow = sheet.receiveShadow = false;
  sheet.frustumCulled = false;
  return sheet;
}
