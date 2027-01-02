#!/usr/bin/env node
// Records real play of the game with its real UI and sound, a frame at a time, on a machine with no graphics card.
//
//   node video/rec.mjs --take <name> [--preset high] [--fps 30]
//
// The player's hands are scripts/smoke.mjs's own (G and S there: real keys, real clicks, the mouse's travel). This file
// takes that script up to its main part, puts the page on video/vt.js's clock, and runs one take of video/takes.mjs.
// It writes video/out/<take>.mp4 (picture and the game's own sound), and stills to look at in video/out/<take>/.
// Needs Chrome (CHROME, or --chrome) and ffmpeg with libx264 on the PATH. Save slot 3 on a throwaway profile, as the smoke.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '..');
const arg = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const take = arg('take'), preset = arg('preset', 'high'), fps = Number(arg('fps', 30));
if (!take) { console.error('rec: --take <name> is needed'); process.exit(2); }
const out = join(HERE, 'out');
mkdirSync(join(out, take), { recursive: true });

let src = readFileSync(join(ROOT, 'scripts/smoke.mjs'), 'utf8');
const swap = (from, to) => { if (!src.includes(from)) throw new Error(`rec: smoke.mjs no longer has: ${from}`); src = src.replaceAll(from, to); };
const MAIN = '/** What must never be in the player\'s text';
if (!src.includes(MAIN)) throw new Error('rec: smoke.mjs no longer has its main part where it was');
src = src.slice(0, src.indexOf(MAIN));
// The script's own waits run on the page's clock: a second of waiting is a second of the game.
swap('const sleep = (ms) => new Promise((r) => setTimeout(r, ms));', 'const sleep = (ms) => globalThis.__rec.sleep(ms);');
swap('Date.now()', 'globalThis.__rec.now()');
swap('const BIG = { w: 1512, h: 945 };', 'const BIG = { w: 1280, h: 720 };');
swap('deviceScaleFactor: 1, mobile: false, screenWidth', 'deviceScaleFactor: 1.5, mobile: false, screenWidth');
swap("'--force-device-scale-factor=1', 'about:blank'", "'--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', 'about:blank'");

const main = `
const { spawn: run } = await import('node:child_process');
const TAKES = (await import(${JSON.stringify(join(HERE, 'takes.mjs'))})).TAKES;
if (!TAKES[${JSON.stringify(take)}]) throw new Error('no take ' + ${JSON.stringify(take)} + ': there are ' + Object.keys(TAKES).join(', '));
mkdirSync(opts.out, { recursive: true });
await startServer();
const S = await openSession();
S.R = { name: ${JSON.stringify(take)}, did: [], problems: [], notes: [], shortcuts: [], stopped: null };
const G = player(S);
await S.send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(${JSON.stringify(join(HERE, 'vt.js'))}, 'utf8') });
const rec = globalThis.__rec;
rec.attach(S, run);
let code = 0;
const graphics = JSON.stringify({ choice: ${JSON.stringify(preset)}, firstRunDone: true });
try {
  await TAKES[${JSON.stringify(take)}]({ S, G, rec, sleep, fresh: (endings = null, more = {}) => fresh(endings, { [KEYS.graphics]: graphics, ...more }), q, PLAYING, SLIP, KEYS, BIG });
  await rec.finish();
} catch (e) {
  code = 1;
  console.error('TAKE FAILED', e.stack);
  console.error(S.consoleLog.text.split('\\n').slice(-30).join('\\n'));
  await rec.still('failed').catch(() => {});
}
console.log('did:', JSON.stringify(S.R.did), 'shortcuts:', JSON.stringify(S.R.shortcuts), 'page errors:', JSON.stringify(S.errors.slice(0, 5)));
rec.stop();
cleanup();
process.exit(code);
`;

// --- the clock and the camera, shared with the script above ------------------------------------------------------------
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dt = 1000 / fps;
const rec = globalThis.__rec = {
  t: 0, on: false, S: null, waits: [], recording: null, parts: [], stats: { n: 0, step: 0, shot: 0 }, skip: 1,
  now: () => (rec.on ? rec.t : Date.now()),
  sleep: (ms) => (rec.on ? new Promise((r) => rec.waits.push({ at: rec.t + Math.max(ms, 1), r })) : realSleep(ms)),
  attach(S, run) { rec.S = S; rec.on = true; rec.spawn = run; rec.pump = rec.loop(); },
  stop() { rec.on = false; },
  /** Called before every frame with the seconds since the camera started and the step's length (ms); set by a take to steer. */
  each: null,
  async loop() {
    const S = rec.S;
    while (rec.on) {
      const a = Date.now();
      const recording = rec.recording;
      // Off camera the game goes on in longer steps (the most it takes in one is 0.1 s), to get there sooner.
      const d = recording ? dt : dt * rec.skip;
      if (rec.each) await rec.each(recording ? recording.n * dt / 1000 : 0, d);
      let r = null;
      try { r = await S.eval(`window.__vt ? __vt.step(${d}) : null`); } catch { /* between two pages */ }
      if (!r) await realSleep(20);
      rec.t += d;
      if (r?.errors?.length) console.error('  page clock:', r.errors.slice(0, 3).join(' | ').slice(0, 600));
      const b = Date.now();
      if (recording && recording === rec.recording) {
        const { data } = await S.send('Page.captureScreenshot', { format: 'jpeg', quality: 96, captureBeyondViewport: false });
        const buf = Buffer.from(data, 'base64');
        if (!recording.ff.stdin.write(buf)) await new Promise((ok) => recording.ff.stdin.once('drain', ok));
        if (recording.n % fps === 0) writeFileSync(join(out, take, `${recording.name}-${String(recording.n / fps).padStart(2, '0')}s.jpg`), buf);
        recording.n++;
        rec.stats.n++; rec.stats.step += b - a; rec.stats.shot += Date.now() - b;
        if (recording.n % 30 === 0) console.log(`  frame ${recording.n}  step ${(rec.stats.step / rec.stats.n).toFixed(0)} ms, picture ${(rec.stats.shot / rec.stats.n).toFixed(0)} ms`);
      }
      const due = rec.waits.filter((w) => w.at <= rec.t);
      rec.waits = rec.waits.filter((w) => w.at > rec.t);
      for (const w of due) w.r();
      await realSleep(due.length ? 12 : 1); // the hands get to press before the next frame
    }
  },
  async still(name) {
    const { data } = await rec.S.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
    writeFileSync(join(out, take, `${name}.jpg`), Buffer.from(data, 'base64'));
    console.log(`  still ${name}`);
  },
  /** The camera on: every frame from here is kept, none left out, until cut(). */
  async roll(name = take) {
    const ff = rec.spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-',
      '-vf', 'scale=1920:1080:in_range=pc:out_range=tv:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-color_range', 'tv',
      join(out, take, `${name}.silent.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
    const from = ((await rec.S.eval('__vt.audio.ms ?? 0')) ?? 0) / 1000;
    rec.recording = { name, ff, n: 0, from };
    console.log(`  roll  ${name}`);
  },
  async cut() {
    const r = rec.recording;
    rec.recording = null;
    await realSleep(50);
    r.ff.stdin.end();
    await new Promise((ok) => r.ff.on('close', ok));
    rec.parts.push(r);
    console.log(`  cut   ${r.name}: ${r.n} frames, ${(r.n / fps).toFixed(1)} s`);
  },
  /** The sound of each part, joined to its picture. */
  async finish() {
    if (rec.recording) await rec.cut();
    rec.on = false;
    await rec.pump;
    for (const p of rec.parts) {
      const silent = join(out, take, `${p.name}.silent.mp4`), raw = join(out, take, `${p.name}.f32`), file = join(out, `${p.name}.mp4`);
      const b64 = await rec.S.eval(`__vt.audio.ctx ? __vt.take(${p.from}, ${p.from + p.n / fps}) : ''`);
      writeFileSync(raw, Buffer.from(b64, 'base64'));
      await new Promise((ok, no) => rec.spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', raw,
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', file], { stdio: 'inherit' }).on('close', (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())));
      console.log(`  made  ${file}`);
    }
  },
};

// The joined script stands beside smoke.mjs, so its own idea of the repo's root holds.
const joined = join(ROOT, 'scripts', `.rec-${take}.mjs`);
writeFileSync(joined, src + main);
process.on('exit', () => rmSync(joined, { force: true }));
process.argv = [process.argv[0], joined, '--out', join(out, take), '--port', arg('port', '5187'), ...(arg('chrome') ? ['--chrome', arg('chrome')] : [])];
await import(joined);
