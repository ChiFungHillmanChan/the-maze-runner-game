#!/usr/bin/env node
// Makes the dev's spoken lines (a test, owner 2026-12-05): ElevenLabs text to speech, one MP3 per piece of words and one
// per fill value (story/voicePlan says how a line is cut), into public/voice/dev/<key>.mp3, with manifest.json listing
// the clips made. A clip already there is kept, so a rerun only makes what is new; --count prints what it would make
// and spends nothing.
//
//   node scripts/dev-voice.mjs --count
//   node scripts/dev-voice.mjs --max-chars=4000  # abort before contacting the service if over budget
//   node scripts/dev-voice.mjs --stale      # the clips no line says any more; --manifest rewrites manifest.json
//   node scripts/dev-voice.mjs            # needs ELEVENLABS_API_KEY_2 (or ELEVENLABS_API_KEY) in the environment or .env
//
// The voice is "George" (JBFqnCBsd6RMkjVDRZzb), the trailer's narrator, with no treatment. The key is never printed.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(root, 'public/voice/dev');
const VOICE = 'JBFqnCBsd6RMkjVDRZzb';
const MODEL = 'eleven_multilingual_v2';
const FORMAT = 'mp3_44100_64';
const SETTINGS = { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true };
const PARALLEL = 3;

const { module: lines } = await runnerImport(resolve(root, 'scripts/devVoiceLines.ts'), { configFile: false, root });
const { module: plan } = await runnerImport(resolve(root, 'src/story/voicePlan.ts'), { configFile: false, root });
const jobs = lines.devVoiceJobs();

// A sample value per fill, so a piece of words is spoken knowing what comes either side of it.
const SAMPLE = { person: 'Mara', husk: 'Ivo', n: 'three', zone: 'Mossdeep', day: 'three', name: 'Remy' };
const sayOf = (p) => (p.kind === 'text' ? p.say : SAMPLE[p.fill] ?? 'it');

/** Every clip: its key, what it says, and the words around it. */
const clips = new Map();
for (const t of jobs.templates) {
  const pieces = t.pieces ?? [];
  pieces.forEach((p, i) => {
    if (p.kind !== 'text') return;
    const key = plan.textKey(p.say);
    if (clips.has(key)) return;
    const before = pieces.slice(0, i).map(sayOf).join(' ');
    const after = pieces.slice(i + 1).map(sayOf).join(' ');
    clips.set(key, { key, text: p.say, before, after });
  });
}
for (const w of jobs.words) {
  const key = plan.fillKey(w.value, w.possessive);
  if (clips.has(key)) continue;
  const number = /^\d+$/.test(w.say);
  clips.set(key, { key, text: w.say, before: number ? 'It talked to Mara' : 'It talked to', after: number ? 'times.' : w.possessive ? 'door.' : 'three times.' });
}

const all = [...clips.values()];
const todo = all.filter((c) => !existsSync(resolve(OUT, `${c.key}.mp3`)));
const chars = todo.reduce((n, c) => n + c.text.length, 0);
const uncut = jobs.templates.filter((t) => t.pieces === null).map((t) => t.template);
console.log(`${jobs.templates.length} lines, ${all.length} clips (${todo.length} to make, ${chars} characters)`);
if (uncut.length > 0) console.log(`not voiced (an edit eats a fill): ${uncut.length}\n  ${uncut.join('\n  ')}`);

function writeManifest() {
  const made = readdirSync(OUT).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort();
  writeFileSync(resolve(OUT, 'manifest.json'), `${JSON.stringify({ voice: 'George', clips: made })}\n`);
  return made.length;
}

if (process.argv.includes('--stale')) {
  // The clips no line says any more (a line rewritten): their keys, one a line, to remove by hand.
  const stale = readdirSync(OUT).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).filter((k) => !clips.has(k));
  console.log(stale.join('\n'));
  process.exit(0);
}
if (process.argv.includes('--manifest')) {
  console.log(`manifest: ${writeManifest()} clips`);
  process.exit(0);
}
if (process.argv.includes('--count')) process.exit(0);

const [limit, extra] = process.argv.slice(2);
if (extra !== undefined || (limit !== undefined && !/^--max-chars=\d+$/.test(limit))) {
  throw new Error('Expected --max-chars=N, --count, --manifest or --stale');
}
if (limit) {
  const max = Number(limit.split('=')[1]);
  if (!Number.isSafeInteger(max) || max < 0 || chars > max) throw new Error(`Refusing ${chars} characters with ${limit}`);
}

function apiKey() {
  const env = process.env.ELEVENLABS_API_KEY_2 ?? process.env.ELEVENLABS_API_KEY;
  if (env) return env;
  const file = resolve(root, '.env');
  const alt = resolve(root, '../../.env'); // a worktree under .worktrees/ reads the main checkout's
  for (const f of [file, alt]) {
    if (!existsSync(f)) continue;
    const m = /^ELEVENLABS_API_KEY_2=(.+)$/m.exec(readFileSync(f, 'utf8'));
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  throw new Error('no ElevenLabs key: set ELEVENLABS_API_KEY_2');
}

const KEY = apiKey();
mkdirSync(OUT, { recursive: true });

async function make(c, tries = 4) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=${FORMAT}`, {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text: c.text, model_id: MODEL, voice_settings: SETTINGS, previous_text: c.before || undefined, next_text: c.after || undefined }),
  });
  if (res.status === 429 && tries > 0) {
    await new Promise((r) => setTimeout(r, 3000));
    return make(c, tries - 1);
  }
  if (!res.ok) throw new Error(`"${c.text}": ${res.status} ${(await res.text()).slice(0, 200)}`);
  writeFileSync(resolve(OUT, `${c.key}.mp3`), Buffer.from(await res.arrayBuffer()));
}

let done = 0, failed = 0;
const queue = [...todo];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    try {
      await make(c);
      done++;
    } catch (e) {
      failed++;
      console.error(String(e.message ?? e));
      if (/quota|401|payment/i.test(String(e.message))) queue.length = 0;
    }
    if ((done + failed) % 25 === 0) console.log(`${done + failed}/${todo.length}`);
  }
}));
console.log(`made ${done}, failed ${failed}; manifest lists ${writeManifest()} clips`);
process.exit(failed > 0 ? 1 : 0);
