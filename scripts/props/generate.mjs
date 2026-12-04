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
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runJobs } from './tripoRun.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const rawDir = join(root, 'assets', 'props', 'raw');
/** What one textured model costs (measured 2026-12-02); only used to refuse a task that could pass the cap. */
const ESTIMATE = 20;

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

// The loop lives in tripoRun.mjs: it records each task's id at once, stops on any error or timeout, checks every download,
// and will not start while the ledger holds an unresolved row for a prop asked for.
const result = await runJobs({ jobs, headers, cap, estimate: ESTIMATE, rawDir, sleep });
console.log(`this run spent ${result.spent} credits`);
// A cap stop is a normal end; an error or a pending task needs a human to look at assets/props/raw/ledger.json.
process.exit(result.stopped === 'error' || result.stopped === 'pending' ? 1 : 0);
