import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ALL_NOTES, AXED_FOLDER, CLEAR_NOTES, CUT_BAR, SHIP_NOTES, STRIKE_ERROR, UNINSTALL } from '../../src/story/script/s5b';
import { S18B } from '../../src/story/script/s18b';
import { S2 } from '../../src/story/script/s2';
import { NEXT_LINE, REPEAT_LINES } from '../../src/story/script/s6';
import { wakeLine } from '../../src/story/beats/open';
import { B_ENDINGS } from '../../src/story/endingSites';
import { newStory } from '../../src/story/state';
import { AFTER_CHOICE, AFTER_COOP_FIRST, LAST_NIGHT, LAST_NIGHT_KNOWS, NIGHT_TALK, lastNightLine } from '../../src/story/script/s7night';

// Beta stage 12 quotes the script exactly (roadmap rule 1): S5.2's texts for its endings, S7.3–S7.5, and its S18 rows.

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
/** The part of the script from heading `from` up to the next heading of its level or above. */
const section = (from: string): string => {
  const at = SCRIPT.indexOf(from);
  if (at < 0) throw new Error(`no ${from}`);
  const rest = SCRIPT.slice(at + from.length);
  const next = rest.search(/\n#{2,3} /);
  return next < 0 ? rest : rest.slice(0, next);
};
/** The table row for `id` in `text`: its last cell. */
const row = (text: string, id: string): string => {
  const m = text.match(new RegExp(`^\\| ${id.replace(/\./g, '\\.')} \\| (.+) \\|$`, 'm'));
  if (!m) throw new Error(`no row ${id}`);
  return m[1];
};
const ticks = (r: string): string[] => [...r.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const quotes = (r: string): string[] => [...r.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

describe('endings-b quotes the script', () => {
  test("S5.2: the Stay and Dev endings' screen texts", () => {
    const s52 = section('### S5.2');
    expect(ticks(row(s52, 'ship.notes'))[0]).toBe(SHIP_NOTES.replace('{n}', '11'));
    expect(ticks(row(s52, 'all.notes'))).toEqual([ALL_NOTES]);
    expect(ticks(row(s52, 'clear.notes'))).toEqual([CLEAR_NOTES]);
    expect(ticks(row(s52, 'strike.error'))).toEqual([STRIKE_ERROR]);
    expect(ticks(row(s52, 'bin.bar'))).toEqual([CUT_BAR]);
    expect(ticks(row(s52, 'scare.window'))).toEqual([UNINSTALL.title, UNINSTALL.body, UNINSTALL.bar]);
    expect(ticks(row(s52, 'axed.folder'))).toEqual([AXED_FOLDER.name, AXED_FOLDER.modified]);
  });

  test('S7.3: the line after each choice, and coop\'s first-seen extra', () => {
    const s73 = section('### S7.3');
    for (const c of ['all', 'white', 'ship'] as const) expect(quotes(row(s73, c)), c).toEqual([AFTER_CHOICE[c]]);
    expect(quotes(row(s73, 'coop'))).toEqual([AFTER_CHOICE.coop, AFTER_COOP_FIRST]);
    expect(row(s73, 'coop')).toContain('(first seen)');
  });

  test("S7.4: the six exchanges, each the dev's line, three replies and three answers ((same) is the first again)", () => {
    const s74 = section('### S7.4');
    const blocks = s74.split(/\n\d\. \*\*/).slice(1);
    expect(blocks).toHaveLength(NIGHT_TALK.length);
    NIGHT_TALK.forEach((x, i) => {
      const lines = blocks[i].split('\n');
      const dev = lines.find((l) => l.includes('- Dev:'))!, replies = lines.find((l) => l.includes('- Replies:'))!;
      const answers = lines.find((l) => l.includes('- Answers:'))!;
      expect(quotes(dev), x.id).toEqual([x.dev]);
      expect(quotes(replies), x.id).toEqual([...x.replies]);
      const said = quotes(answers.replace(/"([^"]*)'that's it\?'([^"]*)"/, '"$1\'that\'s it?\'$2"'));
      if (answers.includes('(same)')) expect([said[0], said[0], said[1]], x.id).toEqual([...x.answers]);
      else expect(said, x.id).toEqual([...x.answers]);
    });
  });

  test("S7.5: night 7's line by stage, and k after \"You decide.\"", () => {
    const s75 = section('### S7.5');
    for (const st of ['b', 'o', 's'] as const) expect(quotes(row(s75, st)), st).toEqual([LAST_NIGHT[st]]);
    const k = s75.split('\n').find((l) => l.startsWith('| k (chose'))!;
    expect(quotes(k)).toEqual(['You decide.', LAST_NIGHT_KNOWS]);
    expect([lastNightLine('b'), lastNightLine('k')]).toEqual([LAST_NIGHT.b, LAST_NIGHT_KNOWS]);
  });

  test("S18: the editor's rows, added by endings-b", () => {
    expect(row(SCRIPT, 'editor.sit')).toMatch(new RegExp(`^\`${S18B['editor.sit']}\` · verb \`${S18B['editor.sit.verb']}\` .*added by endings-b\\)$`));
    expect(ticks(row(SCRIPT, 'editor.title'))).toEqual([S18B['editor.title']]);
    expect(ticks(row(SCRIPT, 'editor.tools'))).toEqual([S18B['editor.wall'], S18B['editor.door'], S18B['editor.undo'], S18B['editor.done']]);
    expect(ticks(row(SCRIPT, 'editor.stand'))).toEqual([S18B['editor.stand']]);
    expect(quotes(row(SCRIPT, 'editor.hint'))).toEqual([S18B['editor.hint']]);
    expect(quotes(row(SCRIPT, 'editor.noexit'))).toEqual([S18B['editor.noexit']]);
    for (const id of ['editor.sit', 'editor.title', 'editor.tools', 'editor.stand', 'editor.hint', 'editor.noexit']) {
      expect(row(SCRIPT, id), id).toContain('added by endings-b');
    }
  });
});

describe("S6.1 and S6.2 reach the player after each of stage 12's endings (the next waking's line, story/beats/open)", () => {
  const after = (opener: (typeof B_ENDINGS)[number], times: number, idles = 0) => wakeLine({ ...newStory(), opener, idles }, false, times);

  test.each(B_ENDINGS.filter((id) => id !== 'idle'))('%s: its S6.1 line the first time, then S6.2 (A Week Late has none)', (id) => {
    expect(after(id, 1)).toMatchObject({ id: `next.${id}`, text: NEXT_LINE[id] });
    if (id === 'late') return expect(after(id, 3)).toMatchObject({ id: 'next.late' });
    expect(after(id, 2)).toMatchObject({ id: `again.${id}.2`, text: REPEAT_LINES[id][0] });
    expect(after(id, 5)).toMatchObject({ id: `again.${id}.3`, text: REPEAT_LINES[id][1] });
  });

  test("No Response: its waking says open.idle2, then open.idle3 (S6.1's row points at S2)", () => {
    expect([2, 3, 4].map((n) => after('idle', 1, n)!.text)).toEqual([S2['open.idle2'], S2['open.idle3'], S2['open.idle3']]);
  });
});
