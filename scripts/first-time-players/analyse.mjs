#!/usr/bin/env node
// Turns a run's players into numbers. What each one means: docs/testing/first-time-players.md.
//
//   node scripts/first-time-players/analyse.mjs <run name> [--out <file>]
//
// Reads output/first-time-players/<run name>/ and writes summary.json there (or to --out), and prints it as a table.
// Every measure comes with the range chance alone would give it (about 95%), from the number of players behind it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = resolve(HERE, '..', '..', 'output', 'first-time-players');
export const BASELINE = resolve(HERE, '..', '..', 'docs', 'testing', 'first-time-players-baseline.json');

/**
 * How hard to take the model's "would they quit now?". Taken as it stands it empties any game in minutes, so it is
 * scaled: the same players were asked the same question about the first ten minutes of a game people are known to stay
 * with, and these are the scales at which 95%, 85% and 70% of them stay to its tenth minute. Measured for jev-1.16.0 on
 * 2026-12-26: another model needs new ones.
 */
export const QUIT_SCALE = { mild: 0.024023, middle: 0.07993, hard: 0.191864 };

const sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => sum(a) / a.length;
/** `error` is the standard error; few players make the range wider (close to Student's t). */
const near = (value, error, n) => { const half = n > 1 ? 1.96 * (1 + 1.21 / (n - 1)) * error : 0; return { value, low: value - half, high: value + half, n }; };
const NONE = { value: null, low: null, high: null, n: 0 };

/** How many of the players it is true for (Wilson's interval, which holds at 0 of n too). */
function share(list) {
  const n = list.length, z = 1.96;
  if (!n) return NONE;
  const p = list.filter(Boolean).length / n, d = 1 + z * z / n, middle = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return { value: p, low: Math.max(0, middle - half), high: Math.min(1, middle + half), n };
}
/** The mean of one number per player. */
function average(list) {
  if (!list.length) return NONE;
  const m = mean(list);
  return near(m, Math.sqrt(sum(list.map((x) => (x - m) ** 2)) / (list.length - 1) / list.length), list.length);
}
/** All of a over all of b, where each player brings a pair [a, b]: players who bring more count more. */
function ratio(pairs) {
  const used = pairs.filter(([, b]) => b > 0), n = used.length, all = sum(used.map(([, b]) => b));
  if (!n) return NONE;
  const r = sum(used.map(([a]) => a)) / all;
  return near(r, Math.sqrt(sum(used.map(([a, b]) => (a - r * b) ** 2)) * n / (n - 1)) / all, n);
}
function median(list) {
  const s = [...list].sort((a, b) => a - b), n = s.length;
  if (!n) return NONE;
  const at = (i) => s[Math.max(0, Math.min(n - 1, Math.floor(i)))], half = 0.98 * Math.sqrt(n);
  return { value: at(n / 2), low: at(n / 2 - half), high: at(n / 2 + half), n };
}

const WEEK = 5400; // 90 minutes: the players who can get through the whole week
const lasted = (players, seconds) => players.filter((p) => p.cap >= seconds);
const firstAt = (p, is) => p.rep.ledger.find(is)?.at ?? null;
/** 18:00 on day 1, in seconds of play. Runs from before 2026-12-27 have no mark of their own; there it is when the 18:00 task was judged. */
const sixOclock = (p) => p.rep.firsts.six ?? firstAt(p, (e) => e.day === 1 && (e.k === 'todo' || e.k === 'ignored') && e.s === 'todo.1.b');
/** The people talked to by then. Tove is the player's own name; "unnamed" is somebody not on the cast list. */
const metBy = (p, seconds) => new Set(p.rep.ledger.filter((e) => e.k === 'talk' && e.at <= seconds && !/unnamed|tove/.test(e.s)).map((e) => e.s)).size;
/** The first landmark, Husk or set piece. */
const firstSpecial = (p) => Math.min(p.rep.firsts.landmark ?? Infinity, p.rep.firsts.husk ?? Infinity, firstAt(p, (e) => e.k === 'setpiece') ?? Infinity);
/** The chance that this player is still playing at `seconds`. */
const stillThere = (p, seconds, scale) => {
  let stays = 1, before = null;
  for (const [t, quit] of p.track) {
    if (t > seconds) break;
    stays *= (1 - Math.min(0.98, quit)) ** (scale * (before === null ? 20 : Math.min(120, t - before)) / 60);
    before = t;
  }
  return stays;
};
/** Per day, how many of the dev's captions and slips this player was shown, and how many of them word for word again in the same game. */
const repeatsByDay = (p, counts = () => true) => {
  const seen = new Set(), days = {};
  for (const [, , day, words] of p.rep.said) {
    if (!counts(words)) continue;
    const d = days[day] ??= [0, 0];
    d[1]++;
    if (seen.has(words)) d[0]++;
    seen.add(words);
  }
  return days;
};

const spoken = (words) => !/^Patch/.test(words);
/** What the dev said word for word twice in this player's game (the patch slips, which a day taken back prints again, are not said). */
export function saidTwice(p) {
  const seen = new Set(), twice = new Set();
  for (const [, , , words] of p.rep.said) if (spoken(words)) (seen.has(words) ? twice : seen).add(words);
  return [...twice];
}

/** The measures of a run's `players` (the lines of results.jsonl), as a list in the order they are read. */
export function measure(players) {
  const out = [], add = (key, label, unit, m, note = '') => out.push({ key, label, unit, ...m, ...(note && { note }) });
  const judged = players.filter((p) => p.mind !== 'rules'), week = lasted(players, WEEK);

  for (const [q, minutes] of [['q300', 5], ['q1800', 30], ['q5300', 90]]) add(`story${minutes}`, `Can explain the story at ${minutes} min`, '%', average(judged.filter((p) => p.marks[q]).map((p) => p.marks[q].explain)));
  const feeling = (at, from, to) => ratio(lasted(judged, to).map((p) => { const x = p.track.filter(([t]) => t >= from && t < to); return [sum(x.map((q) => q[at])), x.length]; }));
  add('why10', 'Knows why they are doing it, first 10 min', '0-1', feeling(3, 0, 600));
  for (const [key, from, to] of [['fun10', 0, 10], ['fun30', 10, 30], ['fun90', 30, 90]]) add(key, `Fun, ${from}-${to} min`, '0-4', feeling(4, from * 60, to * 60));
  const staying = lasted(judged, 1800), stay = (scale) => average(staying.map((p) => stillThere(p, 1800, scale)));
  const range = staying.length ? `${Math.round(100 * stay(QUIT_SCALE.hard).value)}% to ${Math.round(100 * stay(QUIT_SCALE.mild).value)}% by the harder and the milder scale` : '';
  add('playing30', 'Still playing at 30 min', '%', stay(QUIT_SCALE.middle), range);

  const reached = lasted(players, 600).filter((p) => sixOclock(p) !== null);
  add('met3', 'Met three people by 18:00 on day 1', '%', share(reached.map((p) => metBy(p, sixOclock(p)) >= 3)));
  add('maze', 'First step into the maze (those who went)', 'min', median(players.filter((p) => p.rep.firsts.maze !== undefined).map((p) => p.rep.firsts.maze / 60)));
  add('maze30', 'Been in the maze by 30 min', '%', share(lasted(players, 1800).map((p) => p.rep.firsts.maze <= 1810)));
  for (const m of [10, 30]) add(`special${m}`, `Seen anything special by ${m} min`, '%', share(lasted(players, m * 60).map((p) => firstSpecial(p) <= m * 60)));

  // A day's tasks are the ones any player of the run did or missed. Days 1 and 2 are judged at 30 minutes, the rest at 90.
  for (let day = 1; day <= 7; day++) {
    const of = day <= 2 ? lasted(players, 1800) : week, until = day <= 2 ? 1810 : Infinity, name = new RegExp(`^todo\\.${day}\\.`);
    const tasks = [...new Set(players.flatMap((p) => p.rep.ledger.filter((e) => (e.k === 'todo' || e.k === 'ignored') && name.test(e.s ?? '')).map((e) => e.s)))].sort();
    const did = (p, task) => p.rep.ledger.some((e) => e.k === 'todo' && e.s === task && e.at <= until);
    const note = tasks.length > 1 ? tasks.map((task) => `${task.slice(5)} ${of.length ? (100 * share(of.map((p) => did(p, task))).value).toFixed(1) : '-'}%`).join(', ') : '';
    add(`tasks${day}`, `Did all of day ${day}'s tasks, by ${day <= 2 ? 30 : 90} min`, '%', share(of.map((p) => tasks.length > 0 && tasks.every((task) => did(p, task)))), of.length ? note : '');
  }

  const talk = week.length ? week : players, days = talk.map((p) => repeatsByDay(p));
  for (let day = 1; day <= 7; day++) {
    const there = days.filter((d) => d[day]).map((d) => d[day]);
    add(`repeats${day}`, `Dev lines heard before, day ${day}`, '%', ratio(there), there.length ? `${Math.round(mean(there.map((d) => d[1])))} lines a player` : '');
  }
  const whole = (list) => ratio(list.map((d) => Object.values(d).reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0])));
  add('repeats', 'Dev lines heard before, all days', '%', whole(days));
  add('repeatsSpoken', 'The same, without the patch slips', '%', whole(talk.map((p) => repeatsByDay(p, spoken))));
  return out;
}

/** A run's whole summary, from its folder. */
export function summarise(folder) {
  const results = join(folder, 'results.jsonl'), settings = join(folder, 'run.json');
  if (!existsSync(results)) throw new Error(`no results in ${folder}`);
  const players = readFileSync(results, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)), run = existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')) : {};
  const round = (x) => (typeof x === 'number' ? +x.toFixed(4) : x);
  return {
    run, players: players.length, weekPlayers: lasted(players, WEEK).length, hoursPlayed: +(sum(players.map((p) => p.rep.play)) / 3600).toFixed(1),
    decisions: sum(players.map((p) => p.decisions)), brokenGames: players.filter((p) => p.rep.errCount > 0).length,
    measures: measure(players).map((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round(v)]))),
  };
}

/** The summary a name stands for: a run, "baseline", or a summary file. A run without one is worked out now. */
export function summaryOf(name) {
  if (name === 'baseline') return JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (name.endsWith('.json')) return JSON.parse(readFileSync(name, 'utf8'));
  return summarise(join(RUNS, name));
}

export const show = (value, unit) => (value === null || value === undefined ? '-' : unit === '%' ? `${(100 * value).toFixed(1)}%` : unit === 'min' ? `${value.toFixed(1)} min` : value.toFixed(2));

function main() {
  let args;
  try { args = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } }); } catch (e) { console.error(e.message); process.exit(2); }
  const [name, extra] = args.positionals;
  if (!name || extra) { console.error('usage: node scripts/first-time-players/analyse.mjs <run name> [--out <file>]'); process.exit(2); }
  const folder = join(RUNS, name);
  let s;
  try { s = summarise(folder); } catch (e) { console.error(e.message); process.exit(1); }
  const out = args.values.out ?? join(folder, 'summary.json');
  writeFileSync(out, JSON.stringify(s, null, 1) + '\n');
  console.log(`${name}: ${s.players} players, ${s.weekPlayers} of them for 90 minutes; ${s.hoursPlayed} hours played, ${s.decisions} decisions${s.brokenGames ? `; ${s.brokenGames} met an error in the game` : ''}\n`);
  for (const m of s.measures) console.log(`${m.label.padEnd(44)}${show(m.value, m.unit).padStart(9)}   ${(m.value === null ? 'no data in this run' : `${show(m.low, m.unit)} to ${show(m.high, m.unit)}, ${m.n} players`).padEnd(38)} ${m.note ?? ''}`.trimEnd());
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
