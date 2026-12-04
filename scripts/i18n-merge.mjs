// Merges a translation round into the catalogs. A round is a folder with `in/<chunk>.json` (what the translators were
// given: [{ i, en, file, line }]) and `out/<chunk>.json` (their answers: { "<i>": ["<zh-Hant>", "<zh-Hans>"] or null }).
// An answer of null says the string is not text a player reads: its key goes into src/i18n/not-text.json. Answers for
// keys the inventory no longer holds are dropped; keys already in a catalog are overwritten by the round's answer.
// The catalogs are written sorted in inventory order, so a diff shows what changed where.
//
// Usage: node scripts/i18n-merge.mjs <round folder>

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract } from './i18n-extract.mjs';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/i18n-merge.mjs <round folder>');
  process.exit(2);
}

const catPath = (lang) => join(ROOT, 'src', 'i18n', 'catalog', `${lang}.json`);
const notTextPath = join(ROOT, 'src', 'i18n', 'not-text.json');
const read = (f, fallback) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : fallback);

const hant = read(catPath('zh-Hant'), {});
const hans = read(catPath('zh-Hans'), {});
const notText = new Set(read(notTextPath, []));

let answered = 0;
for (const name of readdirSync(join(dir, 'out')).filter((n) => /^[\w-]+\.json$/.test(n))) {
  const inp = read(join(dir, 'in', name), null);
  if (!inp) continue;
  const out = read(join(dir, 'out', name), {});
  for (const e of inp) {
    const v = out[String(e.i)];
    if (v === undefined) continue;
    const key = e.en.trim();
    answered++;
    if (v === null) {
      notText.add(key);
      delete hant[key];
      delete hans[key];
    } else {
      hant[key] = v[0].trim() === v[0] ? v[0] : v[0].trim();
      hans[key] = v[1].trim() === v[1] ? v[1] : v[1].trim();
      notText.delete(key);
    }
  }
}

// Not-text first (it shapes the inventory), then the catalogs in inventory order, unknown keys dropped.
writeFileSync(notTextPath, JSON.stringify([...notText].sort(), null, 1) + '\n');
const inv = extract(ROOT);
const keys = inv.map((e) => e.key);
const sorted = (cat) => Object.fromEntries(keys.filter((k) => k in cat).map((k) => [k, cat[k]]));
const h = sorted(hant), s = sorted(hans);
writeFileSync(catPath('zh-Hant'), JSON.stringify(h, null, 1) + '\n');
writeFileSync(catPath('zh-Hans'), JSON.stringify(s, null, 1) + '\n');
const missing = keys.filter((k) => !(k in h) || !(k in s));
console.log(`${answered} answers merged; inventory ${keys.length}; zh-Hant ${Object.keys(h).length}, zh-Hans ${Object.keys(s).length}; not-text ${notText.size}; missing ${missing.length}`);
for (const k of missing) console.log(`  missing: ${JSON.stringify(k).slice(0, 120)}`);
