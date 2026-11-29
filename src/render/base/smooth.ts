import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Smooth shading for the low-poly shapes the fields and the goats are cut from. A polyhedron, a box or a cone built by
// three.js carries a normal for each face (a facet look); the standard material without flatShading shows those as they
// are. smoothed() gives the shape its vertices' own normals instead: the average of the faces that meet there, so the
// light rolls over it. It changes no position and no triangle.

/**
 * `geo`'s vertices merged where they coincide and their normals computed from the faces round each, as a non-indexed
 * geometry with a `uv` of zeros (a part of a merged mesh needs one, and the merge needs every part to agree on it). The
 * input is left as it was.
 */
export function smoothed(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const bare = geo.clone();
  for (const name of Object.keys(bare.attributes)) if (name !== 'position') bare.deleteAttribute(name);
  const merged = mergeVertices(bare, 1e-5);
  merged.computeVertexNormals();
  const out = merged.toNonIndexed();
  out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count * 2), 2));
  return out;
}
