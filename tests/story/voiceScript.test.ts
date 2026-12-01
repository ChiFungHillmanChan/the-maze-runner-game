import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { DUSK_PRIORITY, LUNCH_PRIORITY, META_TRIGGERS } from '../../src/story/devlog';
import type { HumanityStage } from '../../src/story/humanity';
import { LUNCH_CLOSERS, LUNCH_OPENERS, LUNCH_REACTIONS, type StagePools } from '../../src/story/script/s3';
import { BUILD_CALLS, DUSK_OPENERS, DUSK_REACTIONS, EDIT_REMARKS, NIGHT_LINES } from '../../src/story/script/s4';
import { META_LINES } from '../../src/story/script/s16';
import { S18V } from '../../src/story/script/s18v';

// Stage 03's line tables (S3, S4, S16, its S18 rows) are the script's, word for word (beta roadmap rule 1).

const MD = readFileSync(new URL('../../docs/superpowers/specs/2026-12-01-beta-build-script.md', import.meta.url), 'utf8');
const STAGES: readonly HumanityStage[] = ['b', 'o', 's', 'k'];

/** The script's text from heading `head` up to the next heading of any level. */
function section(head: string): string {
  const at = MD.indexOf(`${head}\n`);
  expect(at, head).toBeGreaterThanOrEqual(0);
  const rest = MD.slice(at + head.length + 1);
  const next = rest.search(/^#{2,3} /m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** The cells of the row whose first cell is `key`, in `text`. */
function row(text: string, key: string): string[] {
  const line = text.split('\n').find((l) => l.startsWith(`| ${key} |`));
  expect(line, key).toBeDefined();
  return line!.split(' | ').map((c) => c.replace(/^\| ?| ?\|$/g, ''));
}

const quoted = (cell: string): string[] => [...cell.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);

function pools(head: string, table: StagePools): void {
  const s = section(head);
  for (const st of STAGES) expect(quoted(row(s, st)[1]!), `${head} ${st}`).toEqual(table[st]);
}

test("S3's openers, reactions and closers are the script's", () => {
  pools('### S3.1 Openers', LUNCH_OPENERS);
  pools('### S3.3 Closers', LUNCH_CLOSERS);
  const s = section('### S3.2 Morning reactions');
  for (const [id, lines] of Object.entries(LUNCH_REACTIONS)) {
    const cells = row(s, id);
    STAGES.forEach((st, i) => expect(quoted(cells[2 + i]!), `${id} ${st}`).toEqual([(lines as Record<string, string>)[st]]));
  }
  // Every reaction story/devlog can pick has its line.
  for (const r of LUNCH_PRIORITY) expect(Object.hasOwn(LUNCH_REACTIONS, `lunch.${r}`), r).toBe(true);
});

test("S4's openers, reactions, remarks, build calls and night lines are the script's", () => {
  pools('### S4.1 Openers', DUSK_OPENERS);
  pools('### S4.4 The build call (at 20:59)', BUILD_CALLS);
  const s = section('### S4.2 Event reactions');
  for (const [id, lines] of Object.entries(DUSK_REACTIONS)) {
    const cells = row(s, id);
    STAGES.forEach((st, i) => {
      const want = (lines as Partial<Record<HumanityStage, string>>)[st];
      const got = quoted(cells[2 + i]!);
      if (want === undefined) expect(cells[2 + i], `${id} ${st}`).toBe('—');
      else expect(got[got.length - 1], `${id} ${st}`).toBe(want); // dusk.chain1's k cell has its note first
    });
  }
  for (const r of DUSK_PRIORITY) expect(Object.hasOwn(DUSK_REACTIONS, `dusk.${r}`), r).toBe(true);
  expect(quoted(section('### S4.3 Editing remarks (one per dusk, pool, all stages)'))).toEqual(EDIT_REMARKS);
  const night = section('### S4.5 Night (no narration, except these)');
  for (const [id, text] of Object.entries(NIGHT_LINES)) expect(quoted(row(night, id)[2]!), id).toEqual([text]);
});

test("S16's lines are the script's, and each has its trigger", () => {
  const s = section('## S16 Meta reactions (logged; said at the next lunch or dusk, low priority, once per run each)');
  for (const [id, lines] of Object.entries(META_LINES)) {
    const cells = row(s, id);
    expect([quoted(cells[2]!), quoted(cells[3]!)], id).toEqual([[lines.b], [lines.k]]);
    expect(Object.hasOwn(META_TRIGGERS, id), id).toBe(true);
  }
  expect(Object.keys(META_LINES).sort()).toEqual(Object.keys(META_TRIGGERS).sort());
});

test("stage 03's S18 rows are the script's", () => {
  const s = section('## S18 UI strings');
  for (const [id, text] of Object.entries(S18V)) {
    const cell = row(s, id)[1]!;
    expect(cell.includes(`\`${text}\``) || cell.includes(`"${text}"`), id).toBe(true);
  }
});
