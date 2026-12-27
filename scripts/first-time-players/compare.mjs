#!/usr/bin/env node
// Two runs side by side.
//
//   node scripts/first-time-players/compare.mjs <run A> <run B>
//
// A run is its name, "baseline" (docs/testing/first-time-players-baseline.json), or a summary file. A * marks a change
// bigger than chance alone would give (about 95%), by the number of players on both sides. With some 30 measures, one or
// two get a * by luck: look for changes that agree with each other.
import { show, summaryOf } from './analyse.mjs';

const names = process.argv.slice(2);
if (names.length !== 2) { console.error('usage: node scripts/first-time-players/compare.mjs <run A> <run B>'); process.exit(2); }
let a, b;
try { [a, b] = names.map(summaryOf); } catch (e) { console.error(e.message); process.exit(1); }

const cut = (s) => (s.length > 18 ? s.slice(0, 17) + '…' : s).padStart(20);
console.log(`${''.padEnd(44)}${cut(names[0])}${cut(names[1])}${'change'.padStart(12)}`);
console.log(`${'players (90 minutes)'.padEnd(44)}${cut(`${a.players} (${a.weekPlayers})`)}${cut(`${b.players} (${b.weekPlayers})`)}`);
for (const m of a.measures) {
  const o = b.measures.find((x) => x.key === m.key);
  if (!o) continue;
  let change = '-';
  if (m.value !== null && o.value !== null) {
    const d = o.value - m.value, chance = d > 0 ? Math.hypot(m.high - m.value, o.value - o.low) : Math.hypot(m.value - m.low, o.high - o.value);
    change = `${d > 0 ? '+' : ''}${m.unit === '%' ? `${(100 * d).toFixed(1)} pt` : show(d, m.unit)}${Math.abs(d) > chance ? ' *' : '  '}`;
  }
  console.log(`${m.label.padEnd(44)}${show(m.value, m.unit).padStart(20)}${show(o.value, m.unit).padStart(20)}${change.padStart(14)}`);
}
