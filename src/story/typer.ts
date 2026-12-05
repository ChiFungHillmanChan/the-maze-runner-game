// The dev's typing (beta spec §17.1; script S1's markup): a caption is typed, not shown, about 28 characters a second,
// with pauses on "…" and commas, `{p}` and `{p2}` pauses, and edits: `{del:N}` types the last N characters away again
// (~40 ms each), which is how a text-only narrator shows feeling. `{name}`, `{n}`, `{day}`, `{zone}`, `{husk}` and
// `{person}` are filled in (a mark with no fill stays as written). A line is planned once into its steps, each the text
// on show from a moment on; the caption and its key clicks read the plan by the real milliseconds since the line began.
// Chinese types at half the speed per character, and wraps by width (wrapCaption). Pure.

import { hasWide, isWide } from '../core/i18n';

/** Milliseconds per typed character: about 28 a second. */
export const CHAR_MS = 1000 / 28;
/**
 * A Chinese (CJK) character: half as fast, about 14 a second. One holds about what a short English word does, so a
 * translated line takes about as long to type, and to read, as the English.
 */
export const WIDE_CHAR_MS = CHAR_MS * 2;
/** The pause after a "…" (S1: 300 ms on its own) and after a comma. */
export const ELLIPSIS_MS = 300;
export const COMMA_MS = 150;
/** `{p}` and `{p2}`. */
export const P_MS = 600;
export const P2_MS = 1200;
/** One backspace of `{del:N}`. */
export const DEL_MS = 40;
/**
 * `{next}`: a page of the caption ends. It stays up its reading time (PAGE_PER_CHAR ms a column, PAGE_MIN_MS at least),
 * then the caption clears and the next page types (owner 2026-12-05: the storybook lines, each page two rows at most).
 */
export const PAGE_MIN_MS = 1200;
export const PAGE_PER_CHAR = 40;

/** The longest line a caption holds (§17.1: 56 characters, two lines at most). */
export const CAPTION_COLS = 56;
export const CAPTION_ROWS = 2;

/** What a key does: types a letter, a space, or takes the last letter back. The clicks differ by it. */
export type KeyKind = 'key' | 'space' | 'back';

/** One step of a typed line: from `at` ms on, `text` is on show; `key` made it. */
export interface TypeStep {
  at: number;
  text: string;
  key: KeyKind;
}

export interface TypePlan {
  steps: readonly TypeStep[];
  /** When the last step comes (ms): the line is typed from then on. */
  length: number;
  /** The line as it reads typed: its pages in order, a space between. */
  final: string;
  /** The last page as it reads typed: what stays up once the line is done. */
  last: string;
}

export type Fills = Readonly<Record<string, string | number>>;

const MARK = /\{(p2?|next|del:(\d+)|[a-z]+)\}/g;

/**
 * `text` (script markup) as the steps that type it, with `fills` filled in. The first character shows at 0 ms; each
 * character after it CHAR_MS later, more after a "…" or a comma; a pause mark waits; a deletion takes back one character
 * every DEL_MS.
 */
export function planLine(text: string, fills: Fills = {}): TypePlan {
  const steps: TypeStep[] = [];
  let shown = '', t = 0, last = 0;
  const pages: string[] = [];
  const type = (s: string): void => {
    for (const c of s) {
      shown += c;
      steps.push({ at: t, text: shown, key: c === ' ' ? 'space' : 'key' });
      last = t;
      t += (isWide(c) ? WIDE_CHAR_MS : CHAR_MS) + (c === '…' ? ELLIPSIS_MS : c === ',' || c === '，' || c === '、' ? COMMA_MS : 0);
    }
  };
  let at = 0;
  for (const m of text.matchAll(MARK)) {
    type(text.slice(at, m.index));
    at = m.index + m[0].length;
    const mark = m[1]!;
    if (mark === 'next') {
      if (shown === '') continue;
      pages.push(shown);
      t = last + Math.max(PAGE_MIN_MS, columns(shown) * PAGE_PER_CHAR);
      shown = '';
      steps.push({ at: t, text: '', key: 'space' });
      last = t;
      t += CHAR_MS;
    } else if (mark === 'p') t += P_MS;
    else if (mark === 'p2') t += P2_MS;
    else if (m[2] !== undefined) {
      const chars = [...shown];
      for (let i = 0; i < Number(m[2]) && chars.length > 0; i++) {
        chars.pop();
        shown = chars.join('');
        steps.push({ at: t, text: shown, key: 'back' });
        last = t;
        t += DEL_MS;
      }
    } else type(Object.hasOwn(fills, mark) ? String(fills[mark]) : m[0]);
  }
  type(text.slice(at));
  if (shown !== '' || pages.length === 0) pages.push(shown);
  return { steps, length: last, final: pages.join(' '), last: pages.at(-1)! };
}

/** The text on show `ms` into the plan, and whether the line is fully typed. */
export function typedAt(plan: TypePlan, ms: number): { text: string; done: boolean } {
  const s = plan.steps;
  if (s.length === 0 || ms < s[0]!.at) return { text: '', done: s.length === 0 };
  let lo = 0, hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid]!.at <= ms) lo = mid;
    else hi = mid - 1;
  }
  return { text: s[lo]!.text, done: ms >= plan.length };
}

/** The keys struck after `from` ms and up to `to` ms: the clicks a frame plays. */
export function keysBetween(plan: TypePlan, from: number, to: number): KeyKind[] {
  const out: KeyKind[] = [];
  for (const s of plan.steps) if (s.at > from && s.at <= to) out.push(s.key);
  return out;
}

/** `text` as it reads once typed: pauses gone, deletions made, fills in. What instant text and the Log tab show. */
export function finalText(text: string, fills: Fills = {}): string {
  return planLine(text, fills).final;
}

/** `text`'s caption pages (`{next}` ends one), each as it reads typed with `fills` in: what must fit CAPTION_ROWS. */
export function captionPages(text: string, fills: Fills = {}): string[] {
  return text.split('{next}').map((page) => planLine(page, fills).final).filter((page) => page !== '');
}

/** Punctuation that never starts a line, and that never ends one (Chinese line-breaking rules). */
const CLOSING = new Set([...'。，、！？；：）」』〕】》〉…—.,!?;:)]}%']);
const OPENING = new Set([...'（「『〔【《〈([{']);

/** How many columns `s` takes: a CJK character two, anything else one. */
export function columns(s: string): number {
  let n = 0;
  for (const ch of s) n += isWide(ch) ? 2 : 1;
  return n;
}

/**
 * `text` broken into lines of at most `cols` characters at spaces (a word longer than `cols` gets a line of its own).
 * Text with Chinese in it is measured in columns (a CJK character takes two) and may break between any two CJK
 * characters, though never before closing punctuation or after opening punctuation, which hang on rather than move.
 */
export function wrapCaption(text: string, cols = CAPTION_COLS): string[] {
  if (hasWide(text)) return wrapWide(text, cols);
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line === '') line = word;
    else if (line.length + 1 + word.length <= cols) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line !== '' || lines.length === 0) lines.push(line);
  return lines;
}

/** The fill marks a line holds, each once, in the order they first come: what the Log keeps of a line (story/devLines). */
export function fillMarks(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(MARK)) if (m[2] === undefined && m[1] !== 'p' && m[1] !== 'p2' && m[1] !== 'next' && !out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** wrapCaption for text holding CJK: units are Latin words and single CJK characters, punctuation glued to its side. */
function wrapWide(text: string, cols: number): string[] {
  // Each unit, and whether a space came before it.
  const units: { s: string; space: boolean }[] = [];
  let word = '';
  let space = false;
  const flush = (): void => {
    if (word === '') return;
    units.push({ s: word, space });
    word = '';
    space = false;
  };
  for (const ch of text) {
    if (ch === ' ') {
      flush();
      space = true;
    } else if (isWide(ch) || CLOSING.has(ch) || OPENING.has(ch)) {
      flush();
      units.push({ s: ch, space });
      space = false;
    } else word += ch;
  }
  flush();
  // Closing punctuation joins the unit before it; opening punctuation the unit after it.
  const glued: { s: string; space: boolean }[] = [];
  let open = '';
  let openSpace = false;
  for (const u of units) {
    if (CLOSING.has([...u.s][0]!) && [...u.s].length === 1 && !u.space && glued.length > 0 && open === '') glued[glued.length - 1]!.s += u.s;
    else if (OPENING.has(u.s)) {
      if (open === '') openSpace = u.space;
      open += u.s;
    } else {
      glued.push(open !== '' ? { s: open + u.s, space: openSpace } : u);
      open = '';
    }
  }
  if (open !== '') glued.push({ s: open, space: openSpace });
  const lines: string[] = [];
  let line = '';
  for (const u of glued) {
    if (line === '') line = u.s;
    else {
      const next = (u.space ? ' ' : '') + u.s;
      if (columns(line) + columns(next) <= cols) line += next;
      else {
        lines.push(line);
        line = u.s;
      }
    }
  }
  if (line !== '' || lines.length === 0) lines.push(line);
  return lines;
}
