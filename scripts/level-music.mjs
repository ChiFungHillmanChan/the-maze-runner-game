#!/usr/bin/env node
// Levels one sound file (a piece of the base music, or with --mono a Husk roar) to an even loudness and encodes it as AAC .m4a, with macOS afconvert (no ffmpeg):
//
//   node scripts/level-music.mjs <in> <out.m4a> [--lufs -20] [--tp -1.5] [--max 125] [--fade 2] [--kbps 96] [--start 0] [--mono]
//
// <in> is anything afconvert reads (mp3, flac, wav, aac...; not Ogg Vorbis, which CoreAudio cannot open: decode it to
// wav or flac first). The steps:
//   1. decode to a float WAV at the source's own rate (mono is doubled to stereo; with --mono, for a sound effect placed
//      in the world, a stereo source is mixed down to one channel instead and the file is written mono);
//   2. measure integrated loudness (ITU-R BS.1770-4 / EBU R128, scripts/loudness.mjs) and true peak;
//   3. keep [--start, --start + --max) s of it, with a 10 ms fade-in and, if the end was cut, an equal-power
//      fade-out of --fade s (a piece that ends by itself inside the window keeps its own ending);
//   4. apply one gain to reach --lufs, capped so the true peak stays at or under --tp (there is no limiter; if the
//      cap binds, the loudness reached is reported as it is);
//   5. encode (afconvert AAC, --kbps), decode the result again and measure that: the encoder moves peaks.
// It prints one JSON line (the summary) and writes only <out.m4a> and a temp folder it removes at the end.
// Node built-ins only.

import { execFileSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { integratedLoudness, samplePeak, truePeak } from './loudness.mjs';

const FADE_IN_SEC = 0.01;

/** A reported failure: thrown (not process.exit, which would skip main's `finally` and leak the temp folder). */
class LevelError extends Error {}

function fail(message) {
  throw new LevelError(message);
}

/** Options and the two positional arguments. */
function parseArgs(argv) {
  const opts = { lufs: -20, tp: -1.5, max: 125, fade: 2, kbps: 96, start: 0 };
  const pos = [];
  let mono = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mono') mono = true;
    else if (a.startsWith('--')) {
      const key = a.slice(2);
      if (!(key in opts)) fail(`unknown option ${a}`);
      const v = Number(argv[++i]);
      if (!Number.isFinite(v)) fail(`${a} needs a number`);
      opts[key] = v;
    } else pos.push(a);
  }
  if (pos.length !== 2) fail('usage: node scripts/level-music.mjs <in> <out.m4a> [--lufs -20] [--tp -1.5] [--max 125] [--fade 2] [--kbps 96] [--start 0] [--mono]');
  if (opts.max <= 0 || opts.fade < 0 || opts.start < 0 || opts.kbps <= 0) fail('--max and --kbps must be above 0, --fade and --start not below 0');
  const input = resolve(pos[0]), output = resolve(pos[1]);
  if (extname(output).toLowerCase() !== '.m4a') fail(`the output must end in .m4a (got ${pos[1]})`);
  if (input === output || (existsSync(output) && existsSync(input) && realpathSync(input) === realpathSync(output))) {
    fail('the output is the input file: it would be overwritten');
  }
  return { opts, mono, input, output };
}

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    fail(`${cmd} failed: ${String(e.stderr || e.message).trim().split('\n').slice(-3).join(' | ')}`);
  }
}

function isOgg(file) {
  const fd = openSync(file, 'r');
  try {
    const b = Buffer.alloc(4);
    readSync(fd, b, 0, 4, 0);
    return b.toString('latin1') === 'OggS';
  } finally {
    closeSync(fd);
  }
}

/** The source's sample rate from afinfo ("Data format: 2 ch, 44100 Hz, ..."). */
function sourceRate(file) {
  const m = /(\d+) ch,\s+(\d+(?:\.\d+)?) Hz/.exec(run('afinfo', [file]));
  if (!m) fail('afinfo could not read the sample rate (is it an audio file afconvert can open?)');
  return Math.round(Number(m[2]));
}

/** Reads a float WAV (format 3, or extensible with a float sub-format) into per-channel Float32Arrays. */
function readFloatWav(file) {
  const buf = readFileSync(file);
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') fail('afconvert did not write a WAV');
  let pos = 12, fmt = null, data = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('latin1', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') {
      let tag = buf.readUInt16LE(body);
      if (tag === 0xfffe) tag = buf.readUInt16LE(body + 24); // sub-format's first two bytes
      fmt = { tag, channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      data = { start: body, size: Math.min(size, buf.length - body) };
      break;
    }
    pos = body + size + (size & 1);
  }
  if (!fmt || !data) fail('the decoded WAV has no fmt or data chunk');
  if (fmt.tag !== 3 || fmt.bits !== 32) fail(`the decoded WAV is not 32-bit float (tag ${fmt.tag}, ${fmt.bits} bits)`);
  const frames = Math.floor(data.size / (4 * fmt.channels));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < fmt.channels; c++) channels[c][i] = buf.readFloatLE(data.start + (i * fmt.channels + c) * 4);
  }
  return { channels, rate: fmt.rate };
}

function writeFloatWav(file, channels, rate) {
  const n = channels[0].length, nch = channels.length;
  const dataBytes = n * nch * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'latin1'); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1'); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(nch, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * nch * 4, 28); buf.writeUInt16LE(nch * 4, 32); buf.writeUInt16LE(32, 34);
  buf.write('data', 36, 'latin1'); buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < nch; c++) buf.writeFloatLE(channels[c][i], 44 + (i * nch + c) * 4);
  writeFileSync(file, buf);
}

const round = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v === -Infinity ? '-inf' : null);

function main() {
  const { opts, mono, input, output } = parseArgs(process.argv.slice(2));
  statSync(input); // throws a clear ENOENT for a bad path
  if (isOgg(input)) {
    fail('Ogg Vorbis is not readable by macOS CoreAudio (afconvert). Decode this file to WAV or FLAC with an Ogg decoder first, then run this script on that.');
  }
  const work = mkdtempSync(join(tmpdir(), 'level-music-'));
  try {
    // 1. decode
    const decoded = join(work, 'source.wav');
    run('afconvert', [input, decoded, '-f', 'WAVE', '-d', `LEF32@${sourceRate(input)}`]);
    const src = readFloatWav(decoded);
    let ch = src.channels;
    if (ch.length !== 1 && ch.length !== 2) fail(`${ch.length} channels: only mono and stereo are handled`);
    if (mono) ch = ch.length === 1 ? ch : [ch[0].map((v, i) => (v + ch[1][i]) / 2)]; // --mono: one channel, the mean
    else if (ch.length === 1) ch = [ch[0], Float32Array.from(ch[0])]; // mono: the same on both
    const rate = src.rate;

    // 2. measure the source
    const srcSeconds = ch[0].length / rate;
    const srcLufs = integratedLoudness(ch, rate);
    const srcTp = truePeak(ch, rate);

    // 3. trim: [start, start + max), a 10 ms fade-in, and a fade-out when the end was cut
    const a = Math.min(ch[0].length, Math.round(opts.start * rate));
    const wantEnd = a + Math.round(opts.max * rate);
    const cutAtEnd = wantEnd < ch[0].length;
    const b = Math.min(ch[0].length, wantEnd);
    if (b <= a) fail('--start is past the end of the piece');
    const trimmed = ch.map((c) => c.slice(a, b));
    const n = b - a;
    const fadeIn = Math.min(n, Math.round(FADE_IN_SEC * rate));
    const fadeOut = cutAtEnd ? Math.min(n, Math.round(opts.fade * rate)) : 0;
    for (const c of trimmed) {
      for (let i = 0; i < fadeIn; i++) c[i] *= Math.sin((Math.PI / 2) * (i / fadeIn)); // equal-power
      for (let i = 0; i < fadeOut; i++) c[n - fadeOut + i] *= Math.cos((Math.PI / 2) * ((i + 1) / fadeOut));
    }
    const preLufs = integratedLoudness(trimmed, rate);
    const preTp = truePeak(trimmed, rate);

    // 4. gain: to the target loudness, but never past the true-peak ceiling
    if (!Number.isFinite(preLufs)) fail('the kept part is silent (under the -70 LUFS gate)');
    const wantGain = opts.lufs - preLufs;
    const capGain = opts.tp - preTp;
    const capBound = capGain < wantGain;

    // 5. encode, then decode the m4a and measure what a player will get (the encoder moves peaks)
    const encoded = join(work, 'out.m4a');
    const encodePass = (gain, tag) => {
      const g = 10 ** (gain / 20);
      const scaled = trimmed.map((c) => c.map((v) => v * g));
      const leveled = join(work, `leveled-${tag}.wav`);
      const redecoded = join(work, `out-${tag}.wav`);
      writeFloatWav(leveled, scaled, rate);
      // `aac@rate` keeps the source's own rate: without it afconvert picks 32 kHz at this bit rate and drops what is above ~14 kHz.
      // -s 1 is average bit rate: it lands on --kbps (-s 3, true VBR, ran about a quarter over it); -q 127 the best quality
      run('afconvert', [leveled, encoded, '-f', 'm4af', '-d', `aac@${rate}`, '-b', String(Math.round(opts.kbps * 1000)), '-s', '1', '-q', '127']);
      run('afconvert', [encoded, redecoded, '-f', 'WAVE', '-d', `LEF32@${rate}`]);
      const out = readFloatWav(redecoded);
      const pass = { gainDb: round(gain), lufs: round(integratedLoudness(out.channels, out.rate)), tpDbtp: round(truePeak(out.channels, out.rate)), bytes: statSync(encoded).size };
      return { pass, out };
    };
    let gainDb = Math.min(wantGain, capGain);
    let { pass, out } = encodePass(gainDb, 'a');
    const passes = [pass];
    // Hard ceiling after the encode: if the AAC overshoots --tp, take the overshoot (and 0.1 dB) off the gain, once.
    if (Number.isFinite(pass.tpDbtp) && pass.tpDbtp > opts.tp) {
      gainDb -= pass.tpDbtp - opts.tp + 0.1;
      ({ pass, out } = encodePass(gainDb, 'b'));
      passes.push(pass);
    }
    const outLufs = pass.lufs;
    const outTp = pass.tpDbtp;
    const bytes = pass.bytes;
    const seconds = out.channels[0].length / out.rate;

    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(encoded, output);

    const summary = {
      file: input.split('/').pop(),
      rate,
      source: { seconds: round(srcSeconds, 1), lufs: round(srcLufs), tpDbtp: round(srcTp), samplePeakDbfs: round(samplePeak(ch)) },
      kept: { startSec: opts.start, fadeOutSec: cutAtEnd ? opts.fade : 0, lufs: round(preLufs), tpDbtp: round(preTp) },
      gainDb: round(gainDb),
      tpCapBound: capBound,
      passes,
      target: { lufs: opts.lufs, tpDbtp: opts.tp },
      out: { lufs: outLufs, tpDbtp: outTp, tpOverCeiling: Number.isFinite(outTp) && outTp > opts.tp },
      seconds: round(seconds, 1),
      kbps: opts.kbps,
      actualKbps: round((bytes * 8) / seconds / 1000, 1),
      bytes,
    };
    console.log(JSON.stringify(summary));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

try {
  main();
} catch (e) {
  console.error(`level-music: ${e instanceof LevelError ? e.message : e?.message ?? e}`);
  process.exitCode = 1;
}
