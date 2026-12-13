import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeParts, part } from './props';

const TAU = 2 * Math.PI;
const MARBLE = 0xd6cfc0;
type Cut = [x: number, y: number, z: number, shade?: number];

/** Sections run from the foot up, starting on +z and going round towards +x.
 * The cut ends have their own normals, so a fracture doesn't round into the shaft. */
function carving(tint: number, sides: number, rows: number,
  sample: (row: number, i: number, a: number) => Cut, faceted = false): THREE.BufferGeometry {
  const p: number[] = [], rgb: number[] = [], indices: number[] = [];
  const color = new THREE.Color(tint);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < sides; i++) {
      const [x, y, z, shade = 1] = sample(j, i, i * TAU / sides);
      p.push(x, y, z);
      rgb.push(color.r * shade, color.g * shade, color.b * shade);
      if (j === 0) continue;
      const a = (j - 1) * sides + i, b = (j - 1) * sides + (i + 1) % sides;
      indices.push(a, b, b + sides, a, b + sides, a + sides);
    }
  }
  for (const j of [0, rows - 1]) {
    const start = p.length / 3;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < sides; i++) {
      const k = (j * sides + i) * 3;
      p.push(p[k], p[k + 1], p[k + 2]);
      rgb.push(rgb[k], rgb[k + 1], rgb[k + 2]);
      x += p[k]; y += p[k + 1]; z += p[k + 2];
      const a = start + i, b = start + (i + 1) % sides;
      indices.push(start + sides, j ? a : b, j ? b : a);
    }
    p.push(x / sides, y / sides, z / sides);
    rgb.push(color.r, color.g, color.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geo.setIndex(indices);
  if (faceted) {
    const flat = geo.toNonIndexed();
    flat.computeVertexNormals();
    return flat;
  }
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

/** A continuous surface from chin to crown. Section measurements are metres.
 * Extra stations through the front locate the nose, lids, cheeks and mouth. */
function fallenHead(): THREE.BufferGeometry {
  // Height, half breadth, front depth, ridge, inner and outer eye, cheek.
  const profile = [
    [-.435, .108, .221, .005, .002, 0, 0],
    [-.367, .197, .313, .016, .013, .007, 0],
    [-.283, .264, .328, .015, .012, .008, 0],
    [-.242, .285, .342, .045, .039, .019, 0],
    [-.223, .297, .339, .018, .013, .004, -.006],
    [-.198, .305, .348, .038, .042, .015, -.004],
    [-.155, .315, .351, .006, .009, .001, .006],
    [-.127, .319, .354, .080, .023, .024, .012],
    [-.089, .333, .363, .128, .081, .025, .022],
    [-.049, .343, .358, .092, .04, .003, .026],
    [-.008, .347, .356, .073, .015, -.026, .016],
    [ .023, .35,  .344, .068, .01, .002, .004],
    [ .043, .35,  .343, .061, .003, -.022, -.009],
    [ .069, .352, .351, .054, .003, .002, .001],
    [ .098, .356, .355, .041, .014, -.029, -.016],
    [ .139, .361, .368, .025, .031, .045, .029],
    [ .202, .353, .365, .015, .01, .004, .006],
    [ .298, .315, .32, .005, 0, 0, 0],
    [ .391, .208, .21, 0, 0, 0, 0],
  ];
  const angles = [0, .126, .268, .458, .715, 1.13, 1.57, 2.34, Math.PI];
  const sides = (angles.length - 1) * 2;
  const face = carving(MARBLE, sides, profile.length, (j, i) => {
    const k = Math.min(i, sides - i), a = angles[k] * (i > sides / 2 ? -1 : 1);
    const [y, w, depth, ridge, inner, outer, cheek] = profile[j];
    const relief = [ridge, inner, (inner + outer) / 2, outer, cheek][k] ?? 0;
    const eyelid = k >= 2 && k <= 4 && j >= 10 && j <= 14;
    const crease = (eyelid && j === 12) || (j === 4 && k < 4);
    const shade = crease ? .38 : (eyelid && j === 14) || (j === 7 && k === 1) ? .56 : 1;
    const rise = eyelid && k === 3 ? -.012 : j === 4 && k === 3 ? .007 : 0;
    return [w * Math.sin(a), y + rise, depth * Math.cos(a) + relief, shade];
  });
  // A carved cap of swept locks. The hairline dips at the temples and turns under at the nape.
  const hair = carving(0xb9ac97, 20, 5, (j, i, a) => {
    const t = j / 4, angle = a + t * .55;
    const valley = i % 2 === 0;
    const y = [.016, .176, .331, .421, .475][j] + (1 - t) ** 2 * (.237 * Math.cos(a) + .024 * Math.sin(4 * a));
    const radius = [.383, .403, .333, .216, .082][j] * (valley ? .92 : 1);
    return [Math.sin(angle) * radius, y, Math.cos(angle) * radius * 1.04, valley ? .55 : 1];
  });
  const ears = mergeParts([-1, 1].map(side => part(new THREE.SphereGeometry(1, 6, 4), 0xc8bda8,
    [side * .347, -.04, .042], [0, 0, -side * .18], [.049, .104, .065])));
  const head = mergeGeometries([face, hair, ears])!;
  head.rotateZ(-.49).rotateY(-.16).rotateX(-.23);
  // The contact at the chin and the original footprint's two exposed limits.
  head.computeBoundingBox();
  const bounds = head.boundingBox!;
  return head.translate(1.222 - bounds.max.x, -bounds.min.y, 1.18 - bounds.max.z);
}

const clippedSquare = [[1, .82], [1, -.82], [.88, -1], [-.88, -1], [-1, -.82], [-1, .82], [-.88, 1], [.88, 1]];

/** Projecting mouldings and a recessed course on a plinth with clipped corners. */
export function pedestal(x: number, width: number, height: number, depth: number, tint: number): THREE.BufferGeometry {
  const bands = [[0, .98, .65], [.09, .98, .85], [.155, .9, 1.1], [.178, .87, .74],
    [.815, .87, .94], [.843, .9, .58], [.912, 1, .77], [.961, 1, 1], [1, .95, 1.14]];
  return carving(tint, 8, bands.length, (j, i) => {
    const [h, scale, shade] = bands[j], [u, v] = clippedSquare[i];
    return [x + u * width * scale / 2, h * height, (1 + v * scale) * depth / 2, shade];
  }, true);
}

/** Individually cut voussoirs. The keystone sits proud of its neighbours, two
 * courses still cling to it on the broken side. */
export function archStones(): THREE.BufferGeometry {
  const span = Math.PI / 11;
  const wedges = Array.from({ length: 8 }, (_, index) => {
    const key = index === 2, center = Math.PI / 2 + span * (index - 2);
    const depth = key ? .81 : .73 + .023 * Math.cos(7 * index);
    return carving(key ? 0xccc4b3 : 0xbab3a5, 4, 3, (j, i) => {
      const chamfer = j === 2 ? .034 : 0;
      const side = i < 2 ? -1 : 1, outside = i === 1 || i === 2;
      const r = outside ? (key ? 1.215 : 1.15) - chamfer : (key ? .49 : .55) + chamfer;
      const a = center + side * (span / 2 - .004 - chamfer / r);
      const tone = [.48, .68, 1 + .078 * Math.cos(5 * index)][j];
      return [r * Math.cos(a), 4.08 + r * Math.sin(a), [0, depth - .044, depth][j], tone];
    }, true);
  });
  const pier = (x: number, height: number, courses: number) =>
    Array.from({ length: courses }, (_, k) => carving(0xbab3a5, 8, 4, (j, i) => {
      const [u, v] = clippedSquare[i], scale = [.92, 1, 1, .93][j];
      const y = height * (k + [0, .047, .959, .995][j]) / courses;
      const tone = [.48, .89, 1.02, 1.12][j] + .085 * Math.sin(k * 5 + x);
      return [x + .35 * u * scale, y, (.35 + .011 * Math.sin(k * 8 + x)) * (1 + v * scale), tone];
    }, true));
  return mergeGeometries([...wedges, ...pier(-.85, 3.8, 5), ...pier(.85, 2, 3)])!;
}

/** Keep the original five-sided base. The flanks taper unevenly under a broken crown. */
export function menhir(x: number, h: number, z: number, tilt: number): THREE.BufferGeometry {
  const shape = carving(0x535962, 5, 6, (j, i, a) => {
    const seam = Math.cos(3 * i + h * 11), edge = Math.sin(7 * i + h * 4);
    const t = [0, .24, .53, .79, .93, 1][j];
    const r = .42 - t * .2 + (j > 1 ? .026 * seam : 0) - (j === 5 ? .083 : 0);
    const y = (t - .5) * h + (j === 5 ? edge * .1 : j === 4 ? -.085 * seam : 0);
    return [r * Math.sin(a), y, r * Math.cos(a), 1 + seam * .116 + (j === 5 ? .26 : 0)];
  }, true);
  shape.rotateZ(tilt).rotateY(.4 * x).translate(x, h / 2 + .06, z);
  // Sink the feet into the paving. Keep the lower shafts close to plumb and
  // carry most of the lean above head height, clear of the walkable lane.
  const p = shape.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < .12) p.setY(i, 0);
    else {
      const t = Math.min(1, (p.getY(i) - .06) / h);
      p.setX(i, p.getX(i) + h * t * (1 - t) * Math.sin(tilt));
    }
  }
  shape.computeVertexNormals();
  return shape;
}

/** A long belted garment with a heavy hanging hem and a mantle carried on one shoulder. */
function mantle(): THREE.BufferGeometry {
  // Height, half breadth, half depth, lateral displacement, pleat depth, tone.
  const rows = [
    [1.18, .57, .318, -.03, .066, .63], [1.25, .58, .323, -.03, .063, 1.16],
    [1.34, .56, .313, -.027, .059, .88], [2.06, .51, .302, .009, .051, .98],
    [2.67, .47, .308, .066, .026, 1], [2.96, .39, .255, .085, .021, .55],
    [3.02, .442, .296, .09, .01, .98], [3.13, .445, .294, .09, .009, 1.1],
    [3.17, .409, .273, .09, .027, .66], [3.51, .54, .335, .072, .047, 1],
    [3.84, .605, .326, .057, .034, .87], [4.025, .679, .304, .042, .026, 1.08],
    [4.13, .584, .265, .031, .013, .94], [4.24, .262, .218, .056, .01, .73],
  ];
  return carving(MARBLE, 16, rows.length, (j, i, a) => {
    const [y, w, d, dx, amplitude, shade] = rows[j];
    // Concentrate the folds on the front, where the light catches the hem.
    const pleat = Math.cos(7 * a + .42 * Math.sin(j * .72)), angle = a - .55 * Math.sin(a) + .02 * j;
    const vertical = j < 4 ? .048 * Math.sin(3 * a + .7) : j < 9 ? -.035 * Math.sin(a) : .125 * Math.sin(a);
    return [-.2 + dx + (w + amplitude * pleat) * Math.sin(angle), y + vertical,
      .494 + (d + amplitude * pleat) * Math.cos(angle), shade * (.89 + .17 * pleat)];
  });
}

/** A folded sash crossing from the waist to a small clasp at the high shoulder. */
function sash(): THREE.BufferGeometry {
  // Centre and half-width vector of each cross section as the cloth turns round the torso.
  const folds = [
    [-.53, 3.08, .535, .054, -.094, .05], [-.44, 3.155, .715, .055, -.137, .056],
    [-.233, 3.243, .793, .066, -.156, .012], [-.025, 3.39, .835, .108, -.13, -.008],
    [.102, 3.575, .806, .127, -.105, -.04], [.225, 3.804, .773, .129, -.077, -.059],
    [.29, 4.035, .696, .117, -.025, -.047], [.27, 4.204, .539, .095, .021, .014],
  ];
  const cloth = carving(0xcbbda5, 10, folds.length, (j, i, a) => {
    const [x, y, z, dx, dy, dz] = folds[j], w = Math.sin(a);
    const valley = i === 0;
    return [x + w * dx, y + w * dy, z + w * dz + (valley ? .029 : .087) * Math.cos(a), valley ? .61 : 1.06];
  });
  const clasp = mergeParts([part(new THREE.SphereGeometry(1, 7, 4), 0xc3ae86,
    [.249, 3.894, .81], [.12, .38, 0], [.106, .106, .047])]);
  return mergeGeometries([cloth, clasp])!;
}

export function statue(): THREE.BufferGeometry {
  const stone = pedestal(-.2, 1.35, 1.02, 1, 0x9e9480);
  // A darker centre on the neck, paler flakes at the outer break.
  const fracture = [0, -.059, -.04, -.086, -.055, -.025, -.041, -.076, -.068, -.023];
  const neck = carving(0xcabda9, 10, 3, (j, i, a) => {
    const r = [.245, .184, .196][j];
    return [-.141 + r * Math.sin(a), [4.045, 4.305, 4.54 + fracture[i]][j], .493 + r * Math.cos(a), [.71, .96, 1.24][j]];
  }, true);
  const feet = [-1, 1].map(side => carving(0xc7bfaf, 6, 3, (j, i, a) => {
    const r = [.173, .169, .12][j];
    return [-.2 + .253 * side + r * Math.sin(a), [1.01, 1.114, 1.41][j],
      .51 - side * .08 + r * 1.95 * Math.cos(a), [.65, 1.08, .79][j]];
  }));
  const arm = (side: number) => {
    const broken = side === 1;
    const rows = broken
      ? [[3.543, .911, .134], [3.69, .845, .152], [3.9, .73, .208], [4.09, .63, .195], [4.189, .573, .11]]
      : [[2.52, .678, .104], [2.83, .73, .126], [3.25, .745, .161], [3.359, .71, .19], [3.82, .595, .221], [4.016, .508, .126]];
    return carving(0xd1c6b3, 8, rows.length, (j, i, a) => {
      const [y, offset, r] = rows[j];
      return [-.2 + side * offset + r * Math.sin(a), y + (j === 0 ? fracture[i] : 0),
        .51 + .032 * Math.cos(j) + r * Math.cos(a), j === 0 ? .65 : j === 2 ? .83 : 1.03];
    });
  };
  return mergeGeometries([stone, ...feet, mantle(), sash(), arm(-1), arm(1), neck, fallenHead()])!;
}

/** Surface colour, applied once in the carving's own frame. Damp at the foot,
 * dirt sheltered in undercuts and pale bands in the dressed faces. */
export function patina(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), rgb = geometry.getAttribute('color');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const vein = Math.sin(17 * y + 4 * x + 1.9 * Math.sin(6 * x - 5 * z));
    const damp = Math.max(0, 1 - y * 1.72) * (.74 + .23 * vein);
    const tone = (1 + .071 * vein + .045 * Math.sin(29 * x + 33 * z)) * (1 + .32 * Math.min(0, n.getY(i)));
    rgb.setXYZ(i, rgb.getX(i) * tone * (1 - .58 * damp), rgb.getY(i) * tone * (1 - .49 * damp),
      rgb.getZ(i) * tone * (1 - .67 * damp));
  }
  return geometry;
}
