import { describe, expect, test } from 'vitest';
import { tpAt } from '../../src/core/hours';
import { lineTemplate } from '../../src/story/devLines';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { DEFAULT_HANDLERS, PATCH_RULES, type PatchCtx } from '../../src/story/patches';
import { PIECE_IDS, PIECE_RULE, pieceLine } from '../../src/story/pieceIds';
import { S17 } from '../../src/story/script/s17';
import { FIX_LINES } from '../../src/story/script/s19live';
import { S20, S20_SCREEN } from '../../src/story/script/s20';
import { CAPTION_ROWS, captionPages, wrapCaption } from '../../src/story/typer';
import { voicePieces } from '../../src/story/voicePlan';
import { Heard } from '../../src/story/heard';

// S20, the set pieces' lines, their log and their patch rules (P22–P26).

const strings = (x: unknown): string[] =>
  typeof x === 'string' ? [x] : x !== null && typeof x === 'object' ? Object.values(x).flatMap(strings) : [];

describe('the S20 table', () => {
  test('every line fits two caption rows, only {p}/{p2}, and can be voiced', () => {
    for (const t of strings(S20)) {
      const pages = captionPages(t, {});
      expect(pages.length, t).toBeLessThanOrEqual(3);
      for (const page of pages) expect(wrapCaption(page).length, page).toBeLessThanOrEqual(CAPTION_ROWS);
      expect(t.replace(/\{(?:p2?|next)\}/g, ''), t).not.toMatch(/[{}]/);
      expect(voicePieces(t), t).not.toBeNull();
    }
    expect(Object.keys(S20.promptMark)).toEqual(expect.arrayContaining(Object.keys(S20_SCREEN)));
  });

  test('every piece has again and lastTime; every fixed piece its fixed line', () => {
    for (const id of PIECE_IDS) {
      expect(S20[id].again, id).toBeDefined();
      expect(S20[id].lastTime, id).toBeDefined();
      if (PIECE_RULE[id] && id !== 'button') expect(S20[id].fixed, id).toBeDefined();
    }
    expect(S20.button.removed).toBeDefined();
  });

  test('pieceLine names its pool line, and lineTemplate reads it back', () => {
    const heard = new Heard();
    const l = pieceLine(heard, 3, 'k', 'doors', 'predict')!;
    expect(l.id).toMatch(/^piece\.doors\.predict\.\d$/);
    expect(lineTemplate(l.id, 'k')).toBe(l.text);
    expect(lineTemplate('piece.button.press3.0', 'k')).toBe(S20.button.press3!.b[0]); // k falls back to b
    expect(lineTemplate('piece.nope.x.0', 'b')).toBeNull();
    heard.add(...S20.doors.predict!.b, ...(S20.doors.predict!.k ?? []), ...S20.promptMark.jump!.b);
    expect(pieceLine(heard, 3, 'k', 'doors', 'predict')).toBeNull();
    expect(pieceLine(heard, 3, 'b', 'promptMark', 'jump')).not.toBeNull(); // an instruction, asked for
  });
});

function ctxOf(dev: DevSave): PatchCtx {
  return { day: 2, build: 1, span: dev.log, dev, notes: dev.notes, stage: 'b', nameOf: (s: string) => s, extra: {} } as unknown as PatchCtx;
}
const log = (dev: DevSave, subject: string, place: string): void => void appendEntry(dev, entryAt(dev, tpAt(2, '12:00'), 'setpiece', subject, place));

describe('P22–P26', () => {
  test('each fires on its act and prints its note', () => {
    const cases: [string, string, string, string][] = [
      ['P22', 'doors', 'right', 'REMOVED  Second door.'],
      ['P24', 'corridor', 'lap3', 'FIXED    Corridor looped.'],
      ['P25', 'floatWall', 'landed', 'REMOVED  Unfinished wall.'],
      ['P26', 'desk', 'desk', 'FIXED    Bot reached dev area. Desk moved.'],
    ];
    for (const [rule, id, place, text] of cases) {
      const dev = newDev();
      expect(DEFAULT_HANDLERS[rule as 'P22']!(ctxOf(dev))).toEqual([]);
      log(dev, id, place);
      const lines = DEFAULT_HANDLERS[rule as 'P22']!(ctxOf(dev));
      expect(lines.map((l) => [l.rule, l.text]), rule).toEqual([[rule, text]]);
    }
  });

  test('the button goes after three presses in a day, not two', () => {
    const dev = newDev();
    log(dev, 'button', 'press');
    log(dev, 'button', 'press');
    expect(DEFAULT_HANDLERS.P23!(ctxOf(dev))).toEqual([]);
    log(dev, 'button', 'press');
    expect(DEFAULT_HANDLERS.P23!(ctxOf(dev)).map((l) => l.text)).toEqual(['REMOVED  Button.']);
  });

  test('the left door, or once fixed, fires nothing', () => {
    const dev = newDev();
    log(dev, 'doors', 'left');
    expect(DEFAULT_HANDLERS.P22!(ctxOf(dev))).toEqual([]);
    log(dev, 'doors', 'right');
    const fired = { day: 1, build: 1, lines: [{ rule: 'P22', text: 'x', id: 'x' }] };
    expect(DEFAULT_HANDLERS.P22!({ ...ctxOf(dev), notes: [fired] } as unknown as PatchCtx)).toEqual([]);
  });

  test('the rules are in the table with notes and fix lines', () => {
    for (const r of ['P22', 'P23', 'P24', 'P25', 'P26']) {
      const rule = PATCH_RULES.find((x) => x.id === r);
      expect(rule?.log, r).toEqual(['setpiece']);
      expect(S17[rule!.note!], r).toBeDefined();
      expect(FIX_LINES[r], r).toBeDefined();
    }
  });
});
