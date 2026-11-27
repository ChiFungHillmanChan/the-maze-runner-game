// A pure twin (no three, no DOM) of three 0.187's ACES filmic tone mapping (tonemapping_pars_fragment) and its sRGB
// transfer (colorspace_pars_fragment), with the inverse of the tone mapping. The tests check the GLSL against it, and the
// shaders that hold a display colour (unlit.ts) take their constants from it.

/** three's ACESInputMat and ACESOutputMat, row by row (three writes them transposed, as GLSL's mat3 takes columns). */
export const ACES_IN: readonly (readonly number[])[] = [
  [0.59719, 0.35458, 0.04823],
  [0.07600, 0.90834, 0.01566],
  [0.02840, 0.13383, 0.83777],
];
export const ACES_OUT: readonly (readonly number[])[] = [
  [1.60475, -0.53108, -0.07367],
  [-0.10208, 1.10813, -0.00605],
  [-0.00327, -0.07276, 1.07602],
];
/** RRTAndODTFit: (v (v + A) - B) / (v (C v + D) + E). */
export const FIT = { A: 0.0245786, B: 0.000090537, C: 0.983729, D: 0.4329510, E: 0.238081 } as const;
/** three's exposure is divided by this before the input matrix ("a brighter viewing environment"). */
export const EXPOSURE_BASE = 0.6;

type Mat3 = readonly (readonly number[])[];

/** The inverse of a 3 x 3 matrix, by cofactors. */
export function invert3(m: Mat3): number[][] {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

export const ACES_IN_INV: Mat3 = invert3(ACES_IN);
export const ACES_OUT_INV: Mat3 = invert3(ACES_OUT);

const mul = (m: Mat3, x: number, y: number, z: number, out: number[]): number[] => {
  out[0] = m[0][0] * x + m[0][1] * y + m[0][2] * z;
  out[1] = m[1][0] * x + m[1][1] * y + m[1][2] * z;
  out[2] = m[2][0] * x + m[2][1] * y + m[2][2] * z;
  return out;
};

const fit = (v: number): number => (v * (v + FIT.A) - FIT.B) / (v * (FIT.C * v + FIT.D) + FIT.E);
/** The fit's inverse for an output y in [0, 1]: the root of (C y - 1) v² + (D y - A) v + (E y + B) = 0 that is the fit's. */
const fitInverse = (y: number): number => {
  const a = FIT.C * y - 1, b = FIT.D * y - FIT.A, c = FIT.E * y + FIT.B;
  return (-b - Math.sqrt(Math.max(b * b - 4 * a * c, 0))) / (2 * a);
};
const sat = (x: number): number => Math.min(1, Math.max(0, x));

/** three's ACESFilmicToneMapping of the linear colour `rgb` at `exposure`, into `out` (linear, 0..1). */
export function acesFilmic(rgb: readonly number[], exposure: number, out: number[]): number[] {
  const k = exposure / EXPOSURE_BASE;
  mul(ACES_IN, rgb[0] * k, rgb[1] * k, rgb[2] * k, out);
  const x = fit(out[0]), y = fit(out[1]), z = fit(out[2]);
  mul(ACES_OUT, x, y, z, out);
  out[0] = sat(out[0]);
  out[1] = sat(out[1]);
  out[2] = sat(out[2]);
  return out;
}

/**
 * The scene colour that acesFilmic, at `exposure`, turns into the linear display colour `rgb` (each channel 0..1), into
 * `out`. The display channels are clamped to 0..1 first, as nothing past them can be shown.
 */
export function acesFilmicInverse(rgb: readonly number[], exposure: number, out: number[]): number[] {
  mul(ACES_OUT_INV, rgb[0], rgb[1], rgb[2], out);
  const x = fitInverse(sat(out[0])), y = fitInverse(sat(out[1])), z = fitInverse(sat(out[2]));
  mul(ACES_IN_INV, x, y, z, out);
  const k = EXPOSURE_BASE / exposure;
  out[0] *= k;
  out[1] *= k;
  out[2] *= k;
  return out;
}

/** three's sRGBTransferOETF on one channel: linear to display. */
export function srgbEncode(x: number): number {
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** 0.41666 - 0.055;
}

/** three's sRGBTransferEOTF on one channel: display to linear. */
export function srgbDecode(x: number): number {
  return x <= 0.04045 ? x * 0.0773993808 : (x * 0.9478672986 + 0.0521327014) ** 2.4;
}

/** Rec. 709 luma of a display colour, as the shots tool measures it. */
export function luma(rgb: readonly number[]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** A row-major matrix as a GLSL mat3 literal, which takes columns: three's own way of writing its ACES matrices. */
export function glslMat3(m: Mat3): string {
  const col = (j: number): string => `vec3( ${m.map((row) => row[j].toFixed(8)).join(', ')} )`;
  return `mat3( ${col(0)}, ${col(1)}, ${col(2)} )`;
}
