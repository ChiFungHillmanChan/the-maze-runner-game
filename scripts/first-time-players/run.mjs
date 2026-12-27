#!/usr/bin/env node
// First-time players: simulated people who play the real game of this checkout from New Game. What it is for, how to
// read it and what it cannot tell: docs/testing/first-time-players.md.
//
//   node scripts/first-time-players/run.mjs --smoke [name]         free: no API, fixed rules in place of the model
//   node scripts/first-time-players/run.mjs <name> --players 40    the test itself: needs TYPESAFE_API_KEY
//
// Options: --players n (40; smoke 8), --minutes n of play each (30; smoke 5), --long-minutes n for one player in
// --long-every (90 and 5; smoke none), --at-once n players side by side (6; smoke 3), --port n (5231), --seed n one maze
// for everybody, --yield-to <pattern> start nobody while a program with such a name runs, --chrome <path> (or CHROME).
//
// It writes output/first-time-players/<name>/: run.json (the settings, time and calls), results.jsonl (one player a
// line) and log/<player>.jsonl (each decision). The same name again goes on with the players not done yet.
// Save slot 3 only, on a throwaway Chrome profile.
//
// Ends with 0 when all is done, 1 when a player failed (in the smoke: also on any error in the game, or when its clock
// stopped, or the dev said a line twice), 2 for a wrong command, 4 when the API will not go on (no credits left, or no good key).
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { saidTwice } from './analyse.mjs';
import { launch, NOT_OURS, openGame, ROOT, RUNS, serve, sleep } from './browser.mjs';
import { jev, MODEL, Stopped, usage } from './jev.mjs';
import { mazeSeed, persona } from './persona.mjs';
import { play } from './player.mjs';
import { rules } from './rules.mjs';

const wrong = (message) => { console.error(message); process.exit(2); };
const PER_CHROME = 6;
/** Real time one player may take before the run gives them up. */
const PLAYER_MINUTES = 25;
/** The game's clock may stand still this long, in seconds of play with nothing open, before it counts as stopped. */
const CLOCK_STOPPED = 60;

function options() {
  const text = ['players', 'minutes', 'long-minutes', 'long-every', 'at-once', 'port', 'seed', 'yield-to', 'chrome'];
  let args;
  try {
    args = parseArgs({ allowPositionals: true, options: { smoke: { type: 'boolean' }, ...Object.fromEntries(text.map((k) => [k, { type: 'string' }])) } });
  } catch (e) { wrong(e.message); }
  const { values: v, positionals } = args, smoke = v.smoke === true;
  const number = (key, otherwise, least = 1) => {
    if (v[key] === undefined) return otherwise;
    const n = Number(v[key]);
    return Number.isInteger(n) && n >= least ? n : wrong(`--${key} takes a whole number from ${least}, not "${v[key]}"`);
  };
  if (positionals.length > 1) wrong(`one name for the run, not ${positionals.length}`);
  const name = positionals[0] ?? (smoke ? `smoke-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}` : wrong('give the run a name, or --smoke for the free check'));
  if (!/^\w[\w.-]*$/.test(name) || name === 'baseline') wrong('a run\'s name is letters, digits, - . _ (and not "baseline")');
  const folder = join(RUNS, name), file = join(folder, 'run.json');
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (before && smoke) wrong(`there is a run called ${name} already: a smoke starts fresh, so give it another name`);
  if (before && before.mind !== 'jev') wrong(`${name} was a smoke run: give this one another name`);
  // A run started again keeps its own settings, so that all its players had the same test. Only more players may be asked for.
  const asked = {
    players: number('players', before?.players ?? (smoke ? 8 : 40)), minutes: number('minutes', before?.minutes ?? (smoke ? 5 : 30)),
    longMinutes: number('long-minutes', before?.longMinutes ?? 90), longEvery: number('long-every', before?.longEvery ?? (smoke ? 0 : 5), 0), seed: number('seed', before?.seed ?? null, 0),
  };
  for (const k of ['minutes', 'longMinutes', 'longEvery', 'seed']) if (before && asked[k] !== before[k]) wrong(`${name} was started with ${k} ${before[k]}: keep it, or give the new run another name`);
  const port = number('port', 5231);
  if (NOT_OURS.includes(port)) wrong(`port ${port} belongs to other work on this project: choose another`);
  let yieldTo = null;
  try { if (v['yield-to']) yieldTo = new RegExp(v['yield-to'], 'i'); } catch { wrong('--yield-to is not a pattern'); }
  return {
    ...asked, name, folder, file, before, smoke, yieldTo, atOnce: number('at-once', smoke ? 3 : 6), port,
    chrome: v.chrome ?? process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  };
}

const git = (...args) => { try { return execFileSync('git', ['-C', ROOT, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
/** Which game was played: the commit, and whether src had changes on top of it. */
const gameNow = () => (git('rev-parse', '--short=8', 'HEAD') || 'unknown') + (git('status', '--porcelain', '--', 'src') ? ' with changes' : '');

/** What went wrong in a player's game, in words. */
function problemsOf(result, errors) {
  const { rep } = result, out = [...result.problems, ...errors.map((e) => `error on the page: ${e.split('\n')[0]}`)];
  const thrown = {};
  for (const [e, n] of Object.entries(rep.gameErrs)) thrown[e.split('\n')[0]] = (thrown[e.split('\n')[0]] ?? 0) + n;
  for (const [e, n] of Object.entries(thrown)) out.push(`error in the game, ${n} times: ${e}`);
  if (rep.still.longest >= CLOCK_STOPPED) out.push(`the game's clock stood still for ${Math.round(rep.still.longest)} s at ${rep.still.at}`);
  if (rep.slots.some((k) => /slot[12]$/.test(k))) out.push('something was saved in slot 1 or 2');
  return out;
}

const opt = options();
const mind = opt.smoke ? rules : jev;
if (!opt.smoke && !process.env.TYPESAFE_API_KEY) wrong('TYPESAFE_API_KEY is not set. The test asks TypeSafe\'s API what each player does and feels, so it needs a key in that variable.\nWithout one, --smoke plays the same players by fixed rules, free.');

mkdirSync(join(opt.folder, 'log'), { recursive: true });
const resultsFile = join(opt.folder, 'results.jsonl');
const done = new Set(existsSync(resultsFile) ? readFileSync(resultsFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).persona.i) : []);
const waiting = Array.from({ length: opt.players }, (_, i) => i).filter((i) => !done.has(i));
const session = { from: new Date().toISOString(), game: gameNow(), atOnce: opt.atOnce, players: 0, minutes: 0, calls: 0, tokens: 0 };
const run = {
  name: opt.name, mind: mind.name, model: opt.smoke ? null : MODEL, players: opt.players, minutes: opt.minutes, longMinutes: opt.longMinutes, longEvery: opt.longEvery, seed: opt.seed,
  sessions: [...(opt.before?.sessions ?? []), session],
};
const last = opt.before?.sessions.at(-1);
if (last && last.game !== session.game) console.log(`Careful: the earlier players played ${last.game}, and this is ${session.game}. One run should be one game.`);
if (done.size) console.log(`${done.size} players are done already, ${waiting.length} to go.`);

const began = Date.now(), tries = {}, troubles = [], failed = [];
let repeats = 0;
let ended = null, away = false;
const keep = () => {
  Object.assign(session, { minutes: +((Date.now() - began) / 60000).toFixed(1), calls: usage.calls, tokens: usage.tokens });
  writeFileSync(opt.file, JSON.stringify(run, null, 1) + '\n');
};
const progress = () => { keep(); console.log(`${session.minutes} min: ${session.players} done, ${waiting.length} waiting, ${failed.length} failed${mind.judges ? `, ${usage.calls} calls, ${(usage.tokens / 1e6).toFixed(1)}M tokens` : ''}${away ? ' (waiting for another program)' : ''}`); };
const checkAway = () => { away = opt.yieldTo !== null && opt.yieldTo.test(execFileSync('ps', ['-axo', 'comm']).toString()); };

async function onePlayer(chrome, url, i) {
  const P = persona(i), log = join(opt.folder, 'log', `${i}.jsonl`);
  const long = opt.longEvery > 0 && Math.floor(i / 4) % opt.longEvery === 0; // by fours, so each type has its share
  const until = Date.now() + PLAYER_MINUTES * 60000;
  writeFileSync(log, '');
  let page = null;
  try {
    page = await openGame(chrome, url, P, opt.seed ?? mazeSeed(i));
    const result = await play(page, P, { cap: (long ? opt.longMinutes : opt.minutes) * 60, mind, log: (x) => appendFileSync(log, JSON.stringify(x) + '\n'), stop: () => ended !== null || Date.now() > until });
    if (!result) { if (ended) return; throw new Error(`took more than ${PLAYER_MINUTES} minutes`); }
    result.problems = problemsOf(result, page.errors);
    appendFileSync(resultsFile, JSON.stringify(result) + '\n');
    session.players++;
    const twice = opt.smoke ? saidTwice(result) : [];
    if (twice.length) { repeats += twice.length; console.log(`player ${i} (${P.type}, maze ${result.rep.seed}) heard the dev say again: ${twice.join(' | ')}`); }
    if (result.problems.length) { troubles.push(i); console.log(`player ${i} (${P.type}, maze ${result.rep.seed}): ${result.problems.join('; ')}`); }
    else if (opt.smoke) console.log(`player ${i} (${P.type}): ${(result.rep.play / 60).toFixed(1)} min, ${result.decisions} decisions, day ${result.rep.day}, met ${result.rep.met.length}, walked ${result.rep.stats.dist} m`);
  } catch (e) {
    if (e instanceof Stopped) { ended ??= e; return; }
    tries[i] = (tries[i] ?? 0) + 1;
    console.log(`player ${i} (${P.type}), try ${tries[i]}: ${String(e.message ?? e).slice(0, 400)}`);
    if (!opt.smoke && tries[i] < 3) waiting.push(i); else failed.push(i);
  } finally { await page?.close(); }
}
async function seat(chrome, url) {
  while (!ended && waiting.length) {
    if (away) { await sleep(5000); continue; }
    await onePlayer(chrome, url, waiting.shift());
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { keep(); console.log(opt.smoke ? 'Stopped.' : 'Stopped. The same command goes on with the players not done yet.'); process.exit(130); });
checkAway();
setInterval(checkAway, 20000).unref();
setInterval(progress, 60000).unref();
keep();
let status = 0;
try {
  while (away) { console.log('Another program is running: waiting for it to close.'); await sleep(20000); }
  if (waiting.length) {
    const { url } = await serve(opt.port);
    const chromes = await Promise.all(Array.from({ length: Math.ceil(Math.min(opt.atOnce, waiting.length) / PER_CHROME) }, () => launch(opt.chrome)));
    await Promise.all(Array.from({ length: Math.min(opt.atOnce, waiting.length) }, async (_, k) => { await sleep(k * 1500); await seat(chromes[Math.floor(k / PER_CHROME)], url); }));
  }
  progress();
  const where = relative(process.cwd(), opt.folder) || '.';
  if (ended) {
    console.log(`\n${ended.message} ${done.size + session.players} of ${opt.players} players are done and kept.`);
    console.log(ended.reason === 'credits' ? 'Add credits, then run the same command again: it goes on with the players not done yet.' : 'Put a good key in the variable, then run the same command again.');
    status = 4;
  } else if (opt.smoke) {
    const bad = failed.length + troubles.length;
    console.log(`\nSmoke ${bad || repeats ? 'FAILED' : 'passed'}: ${opt.players - bad} of ${opt.players} players got through ${opt.minutes} minutes with no crash and a running clock; the dev said ${repeats || 'no'} line${repeats === 1 ? '' : 's'} twice in one game. Written to ${where}`);
    status = bad || repeats ? 1 : 0;
  } else {
    console.log(`\nDone: ${done.size + session.players} of ${opt.players} players${failed.length ? `, ${failed.length} failed (${failed.join(', ')})` : ''}${troubles.length ? `, ${troubles.length} met an error in the game (${troubles.join(', ')})` : ''}. Next: node scripts/first-time-players/analyse.mjs ${opt.name}`);
    status = failed.length ? 1 : 0;
  }
} catch (e) { console.error(String(e.message ?? e)); status = 1; }
process.exit(status);
