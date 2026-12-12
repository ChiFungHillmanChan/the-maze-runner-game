// The game's languages: English, 繁體中文 and 简体中文 (src/i18n holds the catalogs, the page translator and the
// glossary). English is the source and the key: every string the game shows is written in English in the code, and the
// catalogs (src/i18n/catalog/<lang>.json, matched to scripts/i18n-extract.mjs's inventory by tests/i18n) map each
// English string to its translation. `tr` translates at the point text is shown: an exact match, the same with its
// outer spaces kept, or a pattern (a key holding `{slot}`s, whose slots are filled by code) matched against the
// composed text, its slot values translated in turn. Text the catalog does not hold (a player's name, a number) is
// shown as it is. Pure: no DOM, so the story's modules may use it; it lives in src/core so the story and render chunks
// import nothing of index.

export type Lang = 'en' | 'zh-Hant' | 'zh-Hans' | 'ja' | 'ko' | 'es' | 'pt-BR' | 'fr' | 'de' | 'ru' | 'th' | 'tr' | 'pl';

export const LANGS: readonly Lang[] = ['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'ru', 'th', 'tr', 'pl'];

/** Each language in its own words: the Settings choice shows them so, whatever language is on. */
export const LANG_NAMES: Readonly<Record<Lang, string>> = {
  en: 'English', 'zh-Hant': '繁體中文', 'zh-Hans': '简体中文',
  ja: '日本語', ko: '한국어', es: 'Español', 'pt-BR': 'Português (Brasil)',
  fr: 'Français', de: 'Deutsch', ru: 'Русский', th: 'ไทย', tr: 'Türkçe', pl: 'Polski',
};

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as readonly string[]).includes(x);

interface Writing {
  /** Written closed up, no spaces between words, full-width punctuation (Chinese, Japanese). */
  closed: boolean;
  /** A quotation's marks. */
  quotes: readonly [string, string];
  /** The full stop put back after a key that had none. */
  stop: string;
  /** A list's separator, and the word before its last item. */
  sep: string;
  and: string;
  /** Clauses joined by code: a comma, a semicolon, a colon. */
  comma: string;
  semi: string;
  colon: string;
  /** System faces for the script, after the Latin ones, on a canvas. */
  faces: string;
}

const HANT_FACES = '"PingFang TC", "Hiragino Sans TC", "Microsoft JhengHei", "Noto Sans CJK TC", "Noto Sans TC"';
const SPACED = { closed: false, stop: '.', sep: ', ', comma: ', ', semi: '; ', colon: ': ', faces: HANT_FACES } as const;
const WIDE = { closed: true, stop: '。', sep: '、', comma: '，', semi: '；', colon: '：' } as const;
const latin = (quotes: readonly [string, string], and: string): Writing => ({ ...SPACED, quotes, and: ` ${and} ` });

/** How each language writes what code glues together. */
const WRITING: Readonly<Record<Lang, Writing>> = {
  en: latin(['“', '”'], 'and'),
  'zh-Hant': { ...WIDE, quotes: ['「', '」'], and: '和', faces: HANT_FACES },
  'zh-Hans': { ...WIDE, quotes: ['“', '”'], and: '和', faces: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC"' },
  ja: { ...WIDE, comma: '、', semi: '、', quotes: ['「', '」'], and: 'と', faces: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans CJK JP", "Noto Sans JP"' },
  ko: { ...SPACED, quotes: ['“', '”'], and: ', ', faces: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "Noto Sans KR"' },
  th: { ...SPACED, quotes: ['“', '”'], stop: '', sep: ' ', and: ' และ ', comma: ' ', semi: ' ', faces: '"Thonburi", "Leelawadee UI", "Noto Sans Thai"' },
  es: latin(['«', '»'], 'y'),
  'pt-BR': latin(['“', '”'], 'e'),
  fr: { ...latin(['« ', ' »'], 'et'), semi: ' ; ', colon: ' : ' },
  de: latin(['„', '“'], 'und'),
  ru: latin(['«', '»'], 'и'),
  tr: latin(['“', '”'], 've'),
  pl: latin(['„', '”'], 'i'),
};

/**
 * The language on's joins for text code puts together: between sentences, a list, a comma, a semicolon, a colon, and
 * the full stop a sentence ends on (none in Thai).
 */
export function punct(): { space: string; sep: string; comma: string; semi: string; colon: string; stop: string } {
  const w = WRITING[current];
  return { space: w.closed ? '' : ' ', sep: w.sep, comma: w.comma, semi: w.semi, colon: w.colon, stop: w.stop };
}

/** Each language's own browser tag, first part: a browser naming it picks it. */
const BY_PREFIX: ReadonlyArray<readonly [RegExp, Lang]> = [
  [/^en\b/, 'en'], [/^ja\b/, 'ja'], [/^ko\b/, 'ko'], [/^es\b/, 'es'], [/^pt\b/, 'pt-BR'], [/^fr\b/, 'fr'],
  [/^de\b/, 'de'], [/^ru\b/, 'ru'], [/^th\b/, 'th'], [/^tr\b/, 'tr'], [/^pl\b/, 'pl'],
];

/**
 * The language a first start picks from the browser's list (navigator.languages), first match wins: Chinese written
 * in traditional characters (zh-Hant, zh-TW, zh-HK, zh-MO) → 繁; simplified (zh-Hans, zh-CN, zh-SG, plain zh) → 简;
 * any Portuguese → Português (Brasil); each other language we have by its own tag (ja, ko, es, fr, de, ru, th, tr, pl,
 * any region); a language we don't have is skipped; nothing matched → English.
 */
export function detectLang(languages: readonly string[]): Lang {
  for (const raw of languages) {
    const l = raw.toLowerCase();
    if (/^zh\b/.test(l)) {
      if (/-hans\b/.test(l)) return 'zh-Hans'; // the script, where named, decides
      if (/-hant\b|-tw\b|-hk\b|-mo\b/.test(l)) return 'zh-Hant';
      return 'zh-Hans';
    }
    const hit = BY_PREFIX.find(([re]) => re.test(l));
    if (hit) return hit[1];
  }
  return 'en';
}

export type Catalog = Readonly<Record<string, string>>;

/** A key's marks that code fills: `{name}`, `{0}`… (not the typed captions' `{p}`, `{p2}` and `{del:N}`). */
const SLOT = /\{(\w+)\}/g;
const TYPING = /\{(?:p2?|del:\d+)\}/;
const isSlot = (name: string): boolean => name !== 'p' && name !== 'p2';

interface Pattern {
  re: RegExp;
  slots: string[];
  /** The longest literal piece: a text without it cannot match. */
  needle: string;
  value: string;
  /** How much of the key is literal: the more, the more specific. */
  weight: number;
}

interface Loaded {
  map: Map<string, string>;
  patterns: Pattern[];
  /** Every translation: text already translated is left alone. */
  values: Set<string>;
  cache: Map<string, string>;
}

const CACHE_MAX = 4000;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(cat: Catalog): Loaded {
  const map = new Map<string, string>();
  const patterns: Pattern[] = [];
  const values = new Set<string>();
  for (const [en, value] of Object.entries(cat)) {
    if (typeof value !== 'string' || value === '') continue;
    map.set(en, value);
    values.add(value);
    if (TYPING.test(en)) continue;
    const parts = en.split(SLOT);
    // parts: literal, slot, literal, slot, … literal
    if (parts.length < 3) continue;
    const slots: string[] = [];
    let re = '^';
    let literal = '';
    let needle = '';
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        re += escape(parts[i]!);
        literal += parts[i]!;
        if (parts[i]!.length > needle.length) needle = parts[i]!;
      } else if (isSlot(parts[i]!)) {
        slots.push(parts[i]!);
        re += '([\\s\\S]+?)';
      } else re += escape(`{${parts[i]}}`);
    }
    if (slots.length === 0 || !/[A-Za-z]/.test(literal)) continue; // a key of slots alone would match anything
    // Too loose to trust on text it was not written for: two slots side by side ("{listed} in {1}{zoneLetter}"), or a
    // key that starts with a slot and has fewer than four letters of its own ("{0} in {mss}" would take "The ring in
    // the middle…"; "{0} with {name}" is kept).
    if (/\}\{/.test(en.replace(TYPING, '')) || (/^\{/.test(en) && literal.replace(/[^A-Za-z]/g, '').length < 4)) continue;
    patterns.push({ re: new RegExp(`${re}$`), slots, needle, value, weight: literal.length });
  }
  patterns.sort((a, b) => b.weight - a.weight);
  return { map, patterns, values, cache: new Map() };
}

let current: Lang = 'en';
let loaded: Loaded | null = null;
const catalogs = new Map<Lang, Loaded>();
const listeners = new Set<(l: Lang) => void>();

/** The language on now. */
export function lang(): Lang {
  return current;
}

/** Puts a catalog in place for `l` (tests, and setLang once loaded); it is used at once if `l` is on. */
export function setCatalog(l: Lang, cat: Catalog): void {
  const c = compile(cat);
  catalogs.set(l, c);
  if (l === current) loaded = l === 'en' ? null : c;
}

/** The catalogs, each its own chunk: English loads none. */
const LOADERS = import.meta.glob<Catalog>('../i18n/catalog/*.json', { import: 'default' });

/** The language last asked for: a catalog that arrives after the player has picked another is kept, not turned on. */
let wanted: Lang = 'en';

/**
 * Loads `l`'s catalog (once), turns it on and tells every listener. English needs nothing. A catalog that does not
 * arrive (offline, or a page older than the last deploy asking for a chunk that is gone) leaves the language as it was;
 * picking it again tries again.
 */
export async function setLang(l: Lang): Promise<void> {
  wanted = l;
  if (l !== 'en' && !catalogs.has(l)) {
    const load = LOADERS[`../i18n/catalog/${l}.json`];
    let cat: Catalog;
    try {
      cat = load ? await load() : {};
    } catch (err) {
      console.warn(`i18n: the ${l} catalog did not load`, err);
      return;
    }
    setCatalog(l, cat);
    if (wanted !== l) return; // a later pick (English, or a catalog already here) won while this one loaded
  }
  const changed = l !== current;
  current = l;
  loaded = l === 'en' ? null : catalogs.get(l) ?? null;
  if (changed) for (const fn of listeners) fn(l);
}

/** Turns `l` on with whatever catalog it has, synchronously (tests). */
export function useLang(l: Lang): void {
  wanted = l;
  const changed = l !== current;
  current = l;
  loaded = l === 'en' ? null : catalogs.get(l) ?? null;
  if (changed) for (const fn of listeners) fn(l);
}

/** Called after every change of language; returns the unsubscribe. */
export function onLangChange(fn: (l: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const LATIN = /[A-Za-z]/;

function translate(c: Loaded, s: string, depth: number): string {
  const exact = c.map.get(s);
  if (exact !== undefined) return exact;
  if (!LATIN.test(s) || c.values.has(s)) return s;
  const cached = c.cache.get(s);
  if (cached !== undefined) return cached;
  let out = s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  const core = m[2]!;
  const hit = core !== s ? c.map.get(core) : undefined;
  const wrapped = hit === undefined && depth > 0 ? unwrap(c, core, depth) : null;
  if (hit !== undefined) out = m[1] + hit + m[3];
  else if (wrapped !== null) out = m[1] + wrapped + m[3];
  else {
    for (const p of c.patterns) {
      if (!core.includes(p.needle)) continue;
      const got = p.re.exec(core);
      // A slot never spans two sentences ("You broke {n}." must not swallow the sentence code glued after it), unless
      // what it holds is a key of its own ("Aim. {AIMING}", where AIMING is two sentences).
      if (!got || got.slice(1).some((v) => SENTENCE.test(v.trim()) && !c.map.has(v))) continue;
      const fills: Record<string, string> = {};
      p.slots.forEach((name, i) => {
        const v = got[i + 1]!;
        fills[name] = depth > 0 ? slotValue(c, v, depth - 1, name) : v;
      });
      out = m[1] + tidy(fill(p.value, fills)) + m[3];
      break;
    }
    // Sentences glued by code ("You broke the pen gate." + " Bram saw you."): the longest run of them a key holds,
    // from the first on, then the next run, and so on; a sentence no key holds stays as it is.
    if (out === s && depth > 0) {
      const parts = core.split(SENTENCE);
      if (parts.length > 1) {
        const each: string[] = [];
        let changed = false;
        for (let i = 0; i < parts.length;) {
          let k = parts.length;
          let got: string | null = null;
          for (; k > i; k--) {
            if (k - i === parts.length) continue; // the whole is what missed
            got = sentences(c, parts.slice(i, k).join(' '), depth - 1);
            if (got !== null) break;
          }
          if (got === null) {
            each.push(parts[i]!);
            i++;
          } else {
            each.push(got);
            changed = true;
            i = k;
          }
        }
        if (changed) out = m[1] + tidy(each.join(' ')) + m[3];
      }
    }
  }
  if (out === s && depth === 2) miss(s);
  if (c.cache.size >= CACHE_MAX) c.cache.clear();
  c.cache.set(s, out);
  return out;
}

/**
 * A key that code wrapped, or null: in straight or curly quotes (a Husk's old line shown as a quote), or with a count
 * after it ("Cut the chain (2/5)"). The quotes become the language's own, the count's brackets full width.
 */
function unwrap(c: Loaded, core: string, depth: number): string | null {
  const quoted = /^["“]([\s\S]+)["”]$/.exec(core);
  if (quoted) {
    const t = translate(c, quoted[1]!, depth - 1);
    const [open, close] = WRITING[current].quotes;
    return t === quoted[1] ? null : `${open}${t}${close}`;
  }
  const counted = /^([\s\S]*\S) \((\d+\s*\/\s*\d+)\)$/.exec(core);
  if (counted) {
    const t = translate(c, counted[1]!, depth - 1);
    return t === counted[1] ? null : WRITING[current].closed ? `${t}（${counted[2]}）` : `${t} (${counted[2]})`;
  }
  return null;
}

/**
 * A run of sentences as a key holds it, or null: as written, or without the full stop code put after a key that has
 * none (the stop is then the language's own).
 */
function sentences(c: Loaded, run: string, depth: number): string | null {
  const t = translate(c, run, depth);
  if (t !== run) return t;
  if (!run.endsWith('.')) return null;
  const bare = run.slice(0, -1);
  const u = translate(c, bare, depth);
  return u !== bare ? `${u}${WRITING[current].stop}` : null;
}

/**
 * A slot's value translated: first as the word for that slot ("second [nth]": a word code fills in takes the form its
 * sentence needs, "jede zweite Nacht" but "cada dos noches"), then as it is, or else with its first letter's case turned
 * (code capitalises a phrase it puts at a sentence's start: "The pen fence is mended." from "the pen fence").
 */
function slotValue(c: Loaded, v: string, depth: number, slot: string): string {
  const own = c.map.get(`${v} [${slot}]`);
  if (own !== undefined) return own;
  const t = translate(c, v, depth);
  if (t !== v) return t;
  const first = v.charAt(0);
  const turned = (first === first.toUpperCase() ? first.toLowerCase() : first.toUpperCase()) + v.slice(1);
  return turned !== v ? c.map.get(turned) ?? v : v;
}

/** Where code glues one sentence to the next: after a full stop, `!` or `?` (and a closing quote), before the next. */
const SENTENCE = /(?<=[.!?…]["'”’)]?)\s+(?=\S)/;
const WIDE_RUN = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u3000-\\u303f\\uff00-\\uffef';
const BETWEEN_WIDE = new RegExp(`([${WIDE_RUN}])[ \\t]+(?=[${WIDE_RUN}])`, 'gu');
const AFTER_STOP = /([。！？，、：；」』）》])[ \t]+/g;

/**
 * Chinese or Japanese text glued from pieces by code written for English: the spaces English puts between words and
 * sentences dropped where they would sit between two wide characters or after full-width punctuation. A space beside
 * a Latin word or a number stays (「按 E 交談」). Every other language keeps its spaces (Korean and Thai use them too).
 */
export function tidy(text: string): string {
  return WRITING[current].closed ? text.replace(BETWEEN_WIDE, '$1').replace(AFTER_STOP, '$1') : text;
}

/** `a`, `a and b`, `a, b and c` in English; 「a、b和c」 in Chinese; each language's own list. */
export function listOf(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  const { sep, and } = WRITING[current];
  return `${items.slice(0, -1).join(sep)}${and}${items[items.length - 1]}`;
}

/**
 * Text that reached `tr` in Chinese and found no translation: what a play-through in Chinese still shows in English.
 * Only text of two words or more counts, not a lone word (a name), a number or a key. A dev build exposes it
 * (src/i18n/dom.ts) for the browser checks; capped, so a long session cannot grow it without end.
 */
export const misses = new Set<string>();
function miss(s: string): void {
  if (misses.size < 2000 && /[a-z]{2,} [a-z]{2,}/i.test(s)) misses.add(s.trim());
}

/** `en` in the language on now: itself in English, or where the catalog does not hold it. */
export function tr(en: string): string {
  if (loaded === null || en === '') return en;
  return translate(loaded, en, 2);
}

/**
 * `en` where one English word means two things (the trust level "Close", the button "Close"): the catalog's
 * `<en> [<context>]` when it holds one, else tr(en). The context's key is listed in src/i18n/extra.json.
 */
export function trIn(context: string, en: string): string {
  if (loaded === null) return en;
  const key = `${en} [${context}]`;
  const t = tr(key);
  return t !== key ? t : tr(en);
}

/** `{slot}` marks filled from `fills`; a mark with no fill stays as written. */
export function fill(text: string, fills: Readonly<Record<string, string | number>>): string {
  return text.replace(SLOT, (all, name: string) => (Object.hasOwn(fills, name) ? String(fills[name]) : all));
}

/** `en` translated, then its `{slot}`s filled. */
export function trf(en: string, fills: Readonly<Record<string, string | number>>): string {
  return fill(tr(en), fills);
}

/**
 * The system faces for the language on, after the game's Latin ones (which hold none of its script), for text painted
 * on a canvas; the page's CSS picks the same by <html lang> (tokens.css). Latin and Cyrillic need none.
 */
export function cjkFaces(): string {
  return WRITING[current].faces;
}

/** Whether a character is CJK (Han, kana, Hangul, CJK punctuation and full-width forms): two columns wide. */
export function isWide(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return (
    (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0x303e) || (c >= 0x3040 && c <= 0x33ff) ||
    (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xa000 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) ||
    (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x20000 && c <= 0x3fffd)
  );
}

/** Whether `text` holds any CJK character. */
export function hasWide(text: string): boolean {
  for (const ch of text) if (isWide(ch)) return true;
  return false;
}
