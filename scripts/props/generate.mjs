// Make the props' raw 3D models with the Tripo service (text to model). This costs real credits.
//
//   node scripts/props/generate.mjs <id ...> --max-credits N
//   node scripts/props/generate.mjs --all --max-credits N
//
// - The service key comes from the environment (TRIPO_API_KEY), else from the repo root's .env. It is never printed.
// - --max-credits is required. The run stops before a task that could push its total spend past N.
// - The balance is logged before and after every task, so the true cost is measured, not assumed.
// - Each model lands in assets/props/raw/<id>.glb (with its preview <id>.webp); every task is appended to
//   assets/props/raw/ledger.json. That folder is ignored by git. Clean the files with `npm run props:clean`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const rawDir = join(root, 'assets', 'props', 'raw');
const ledgerPath = join(rawDir, 'ledger.json');
/** What one textured model costs (measured 2026-12-02); only used to refuse a task that could pass the cap. */
const ESTIMATE = 20;
const API = 'https://api.tripo3d.ai/v2/openapi';

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readKey() {
  const fromEnv = process.env.TRIPO_API_KEY;
  if (fromEnv) return fromEnv.trim();
  const envFile = join(root, '.env');
  if (!existsSync(envFile)) return undefined;
  return /^TRIPO_API_KEY=["']?([^"'\r\n]+)/m.exec(readFileSync(envFile, 'utf8'))?.[1];
}

const args = process.argv.slice(2);
const capAt = args.indexOf('--max-credits');
const cap = capAt >= 0 ? Number(args[capAt + 1]) : NaN;
if (!Number.isFinite(cap) || cap <= 0) fail('Refusing to run without --max-credits N (a positive number of credits).');
const wanted = args.filter((a, i) => !a.startsWith('--') && i !== capAt + 1);
const all = args.includes('--all');
if (!all && wanted.length === 0) fail('Name the props to make (ids), or pass --all.');

const entries = JSON.parse(readFileSync(join(here, 'prompts.json'), 'utf8'));
const jobs = all ? entries : wanted.map((id) => entries.find((e) => e.id === id) ?? fail(`No prompt for "${id}" in prompts.json.`));

const apiKey = readKey();
if (!apiKey) fail('No Tripo key: set TRIPO_API_KEY in the environment or in the repo root .env.');
const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const balance = async () => (await (await fetch(`${API}/user/balance`, { headers })).json()).data;

mkdirSync(rawDir, { recursive: true });
const ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : [];
const save = () => writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2));

const start = await balance();
console.log(`balance at start: ${start.balance} (frozen ${start.frozen}); cap for this run: ${cap} credits`);
let spent = 0;
for (const job of jobs) {
  if (spent + ESTIMATE > cap) {
    console.log(`STOP before ${job.id}: spent ${spent}, one more task could pass the cap of ${cap}`);
    break;
  }
  const before = await balance();
  const body = {
    type: 'text_to_model',
    prompt: job.prompt,
    negative_prompt: job.negative ?? 'text, logo, base plate, pedestal, ground, multiple objects',
    model_version: 'v3.1-20260211',
    texture: true,
    pbr: true,
  };
  const made = await (await fetch(`${API}/task`, { method: 'POST', headers, body: JSON.stringify(body) })).json();
  if (made.code !== 0) {
    console.log(`${job.id}: REFUSED ${JSON.stringify(made).slice(0, 300)}`);
    ledger.push({ id: job.id, refused: made, at: new Date().toISOString() });
    save();
    continue;
  }
  const task = made.data.task_id;
  let t;
  for (let i = 0; i < 180; i++) {
    await sleep(5000);
    t = (await (await fetch(`${API}/task/${task}`, { headers })).json()).data;
    if (['success', 'failed', 'cancelled', 'banned', 'expired'].includes(t.status)) break;
  }
  await sleep(3000);
  const after = await balance();
  const cost = before.balance - after.balance;
  spent += cost;
  const out = t.output ?? {};
  const files = {};
  for (const [kind, url] of Object.entries({ model: out.pbr_model ?? out.model, image: out.rendered_image })) {
    if (!url) continue;
    const ext = kind === 'model' ? 'glb' : url.split('?')[0].split('.').pop() || 'webp';
    const file = `${job.id}.${ext}`;
    writeFileSync(join(rawDir, file), Buffer.from(await (await fetch(url)).arrayBuffer()));
    files[kind] = file;
  }
  ledger.push({ id: job.id, task, status: t.status, cost, before: before.balance, after: after.balance, files, at: new Date().toISOString() });
  save();
  console.log(`${job.id}: ${t.status}  cost ${cost} credits  balance before ${before.balance} after ${after.balance}  ${files.model ? 'glb ok' : 'no glb'}`);
}
const end = await balance();
console.log(`balance at end: ${end.balance}; this run spent ${start.balance - end.balance} credits`);
