// A small loudness meter: ITU-R BS.1770-4 integrated loudness (the EBU R128 / Tech 3341 gated measure) and 4x
// oversampled true peak. Pure functions over Float32Array channels, Node built-ins only (no dependencies); used by
// scripts/level-music.mjs and tested in tests/scripts/loudness.test.ts.
//
//   integratedLoudness(channels, sampleRate) -> LUFS (-Infinity if every block is under the -70 LUFS gate)
//   truePeak(channels, sampleRate)           -> dBTP (-Infinity for silence)
//   samplePeak(channels)                     -> dBFS
//
// Channels are taken as L and R (weight 1.0 each); a mono input is one channel of weight 1.0 (level-music.mjs
// duplicates mono to stereo first, which reads 3 dB louder, as playing it on both speakers does).

const BLOCK_SEC = 0.4;       // gating block length
const STEP_SEC = 0.1;        // hop: 75% overlap
const ABS_GATE = -70;        // LUFS
const REL_GATE = -10;        // LU below the absolute-gated mean
const OFFSET = -0.691;       // BS.1770 constant

/**
 * The two K-weighting biquads for an actual sample rate: stage 1 the head-related high shelf, stage 2 the RLB
 * high-pass (the standard's analogue prototypes, bilinear-transformed as libebur128 does; at 48 kHz they give the
 * standard's table to its printed digits).
 * @returns {{ b: number[], a: number[] }[]} each with a[0] = 1 (a = [1, a1, a2])
 */
export function kWeightingFilters(sampleRate) {
  // Stage 1: shelf
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  const K = Math.tan(Math.PI * f0 / sampleRate);
  const Vh = 10 ** (G / 20);
  const Vb = Vh ** 0.4996667741545416;
  const a0 = 1 + K / Q + K * K;
  const shelf = {
    b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0],
    a: [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0],
  };
  // Stage 2: high-pass
  const f1 = 38.13547087602444, Q1 = 0.5003270373238773;
  const K1 = Math.tan(Math.PI * f1 / sampleRate);
  const a10 = 1 + K1 / Q1 + K1 * K1;
  const rlb = {
    b: [1, -2, 1],
    a: [1, 2 * (K1 * K1 - 1) / a10, (1 - K1 / Q1 + K1 * K1) / a10],
  };
  return [shelf, rlb];
}

/** Energy (sum of squares of the K-weighted signal) of each 100 ms sub-block of one channel. */
function subBlockEnergies(x, sampleRate, sub) {
  const [s1, s2] = kWeightingFilters(sampleRate);
  const nSub = Math.floor(x.length / sub);
  const out = new Float64Array(nSub);
  // transposed direct form II, two stages, state in locals
  let z11 = 0, z12 = 0, z21 = 0, z22 = 0;
  const { b: b1, a: a1 } = s1, { b: b2, a: a2 } = s2;
  let idx = 0;
  for (let k = 0; k < nSub; k++) {
    let e = 0;
    for (let i = 0; i < sub; i++, idx++) {
      const v = x[idx];
      const y1 = b1[0] * v + z11;
      z11 = b1[1] * v - a1[1] * y1 + z12;
      z12 = b1[2] * v - a1[2] * y1;
      const y2 = b2[0] * y1 + z21;
      z21 = b2[1] * y1 - a2[1] * y2 + z22;
      z22 = b2[2] * y1 - a2[2] * y2;
      e += y2 * y2;
    }
    out[k] = e;
  }
  return out;
}

/**
 * Integrated loudness in LUFS: 400 ms blocks, 75% overlap, K-weighted, summed over channels (weight 1.0), then the
 * -70 LUFS absolute gate and the -10 LU relative gate. A signal shorter than one block is measured as one block.
 * @param {Float32Array[]} channels
 * @param {number} sampleRate
 */
export function integratedLoudness(channels, sampleRate) {
  const sub = Math.round(STEP_SEC * sampleRate);
  const perCh = channels.map((c) => subBlockEnergies(c, sampleRate, sub));
  const nSub = perCh.length ? perCh[0].length : 0;
  const per = Math.round(BLOCK_SEC / STEP_SEC); // 4 sub-blocks per block
  const blockLen = per * sub;
  // mean-square of each block, summed over channels
  const blocks = [];
  if (nSub >= per) {
    for (let j = 0; j + per <= nSub; j++) {
      let z = 0;
      for (const e of perCh) { let s = 0; for (let k = 0; k < per; k++) s += e[j + k]; z += s / blockLen; }
      blocks.push(z);
    }
  } else if (nSub > 0) {
    let z = 0;
    for (const e of perCh) { let s = 0; for (let k = 0; k < nSub; k++) s += e[k]; z += s / (nSub * sub); }
    blocks.push(z);
  }
  const lu = (z) => OFFSET + 10 * Math.log10(z);
  const absKept = blocks.filter((z) => z > 0 && lu(z) > ABS_GATE);
  if (!absKept.length) return -Infinity;
  const mean = (a) => a.reduce((s, z) => s + z, 0) / a.length;
  const relThreshold = lu(mean(absKept)) + REL_GATE;
  const kept = absKept.filter((z) => lu(z) > relThreshold);
  return kept.length ? lu(mean(kept)) : -Infinity;
}

// --- true peak -----------------------------------------------------------------------------------------------------

const OVERSAMPLE = 4;
const HALF = 16; // taps each side of the sample: a 32-tap kernel per phase

function besselI0(x) {
  let sum = 1, term = 1;
  for (let k = 1; k < 50; k++) { term *= (x / (2 * k)) ** 2; sum += term; if (term < 1e-16 * sum) break; }
  return sum;
}

/** Kaiser-windowed sinc, one 2*HALF-tap kernel per phase p = 1..3 (phase 0 is the sample itself). */
const KERNELS = (() => {
  const beta = 9;
  const norm = besselI0(beta);
  const kernels = [];
  for (let p = 1; p < OVERSAMPLE; p++) {
    const frac = p / OVERSAMPLE;
    const h = new Float64Array(2 * HALF);
    // output at n + frac uses x[n + k] for k = -HALF+1 .. HALF
    for (let i = 0; i < 2 * HALF; i++) {
      const k = i - HALF + 1;
      const t = k - frac;
      const sinc = Math.sin(Math.PI * t) / (Math.PI * t);
      const r = t / HALF;
      const w = Math.abs(r) >= 1 ? 0 : besselI0(beta * Math.sqrt(1 - r * r)) / norm;
      h[i] = sinc * w;
    }
    // unit gain at DC for each phase (the truncated sinc's sum is a little off 1; a flat signal must stay flat)
    const sum = h.reduce((a, v) => a + v, 0);
    for (let i = 0; i < h.length; i++) h[i] /= sum;
    kernels.push(h);
  }
  return kernels;
})();

/** Largest absolute sample over all channels, as dBFS. */
export function samplePeak(channels) {
  let m = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > m) m = v; }
  return m > 0 ? 20 * Math.log10(m) : -Infinity;
}

/**
 * True peak in dBTP: the largest absolute value of the 4x oversampled signal (the samples themselves, and three
 * interpolated points between each pair, from a 32-tap Kaiser-windowed sinc per phase). The input rate is not needed
 * for the maths; it is accepted so the call reads like integratedLoudness. Runs of near-silence are skipped (a
 * point between two samples cannot exceed the 32 around it by more than the kernel's gain, under 1.3x of their max).
 * @param {Float32Array[]} channels
 * @param {number} [_sampleRate]
 */
export function truePeak(channels, _sampleRate) {
  let best = 0;
  for (const x of channels) {
    const n = x.length;
    for (let i = 0; i < n; i++) { const v = Math.abs(x[i]); if (v > best) best = v; }
    // An interpolated point is a weighted sum of 32 neighbours with kernel L1 norm LMAX, so it is under LMAX * (their
    // peak); where that bound is below the best so far there is nothing to find. Check per 32-sample window.
    for (let start = 0; start < n; start += HALF) {
      let wmax = 0;
      const lo = Math.max(0, start - HALF), hi = Math.min(n, start + 2 * HALF);
      for (let i = lo; i < hi; i++) { const v = Math.abs(x[i]); if (v > wmax) wmax = v; }
      if (wmax * KERNEL_L1 <= best) continue;
      // only where the whole kernel lies inside the signal: zero-padding past the ends would add the ringing of an
      // abrupt start or stop (an artefact of the cut, not of the music)
      const end = Math.min(n - HALF, start + HALF);
      for (let i = Math.max(start, HALF - 1); i < end; i++) {
        for (let p = 0; p < KERNELS.length; p++) {
          const h = KERNELS[p];
          let acc = 0;
          for (let t = 0; t < 2 * HALF; t++) {
            acc += h[t] * x[i + t - HALF + 1];
          }
          const a = Math.abs(acc);
          if (a > best) best = a;
        }
      }
    }
  }
  return best > 0 ? 20 * Math.log10(best) : -Infinity;
}

const KERNEL_L1 = Math.max(...KERNELS.map((h) => h.reduce((s, v) => s + Math.abs(v), 0)));
