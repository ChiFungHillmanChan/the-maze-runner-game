import { afterEach, expect, test } from 'vitest';
import { LANG_NAMES, LANGS, detectLang, fill, hasWide, isWide, lang, listOf, misses, onLangChange, punct, setCatalog, setLang, tidy, tr, trf, useLang, type Lang } from '../../src/core/i18n';
import { CHAR_MS, WIDE_CHAR_MS, columns, finalText, planLine, wrapCaption } from '../../src/story/typer';
import { withName } from '../../src/story/names';

// The translation layer (src/i18n): English is the key; tr finds a string's translation exactly, with its outer spaces
// kept, or by a pattern whose slots code fills, and leaves what the catalog does not hold as it is.

afterEach(() => {
  useLang('en');
});

const CAT = {
  'Settings': '設定',
  'Walk away': '走開',
  'Day {day}': '第 {day} 天',
  'Talk to {name}': '和{name}交談',
  'Break {name} ({hits}/{strikes})': '打破{name}（{hits}/{strikes}）',
  'the pen gate': '圍欄門',
  'the pen fence': '圍欄',
  '{upper} is mended.': '{upper}修好了。',
  'Test #{n} started.': '測試 #{n} 開始。',
  "I think I lo{del:2}like it.": '我覺得我愛{del:1}喜歡它。',
  'newcomer': '新來的',
  'Hello, {name}.': '你好，{name}。',
};

test('the languages, each named in its own words', () => {
  expect(LANGS).toEqual(['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'ru', 'th', 'tr', 'pl']);
  expect(LANG_NAMES).toMatchObject({ en: 'English', 'zh-Hant': '繁體中文', 'zh-Hans': '简体中文', ja: '日本語', de: 'Deutsch' });
  for (const l of LANGS) expect(LANG_NAMES[l], l).toBeTruthy();
});

test("a first start's language comes from the browser's list, first match wins", () => {
  const cases: [string[], string][] = [
    [['zh-TW'], 'zh-Hant'], [['zh-HK'], 'zh-Hant'], [['zh-MO'], 'zh-Hant'], [['zh-Hant'], 'zh-Hant'], [['zh-Hant-TW'], 'zh-Hant'],
    [['zh-CN'], 'zh-Hans'], [['zh-SG'], 'zh-Hans'], [['zh-Hans'], 'zh-Hans'], [['zh-Hans-HK'], 'zh-Hans'], [['zh'], 'zh-Hans'],
    [['en-GB', 'zh-TW'], 'en'], [['fr', 'zh-TW'], 'fr'], [['ja', 'de'], 'ja'], [[], 'en'], [['ZH-tw'], 'zh-Hant'],
    [['pt-BR'], 'pt-BR'], [['pt-PT'], 'pt-BR'], [['pt'], 'pt-BR'], [['es-MX'], 'es'], [['de-AT'], 'de'], [['ko-KR'], 'ko'],
    [['ru-RU'], 'ru'], [['th-TH'], 'th'], [['tr-TR'], 'tr'], [['pl-PL'], 'pl'], [['fr-CA'], 'fr'],
    // A language we don't have is skipped, not taken for English.
    [['it-IT', 'de'], 'de'], [['nl', 'sv'], 'en'], [['trk'], 'en'],
  ];
  for (const [list, want] of cases) expect(detectLang(list), list.join(',')).toBe(want);
});

test('English is the identity, with or without a catalog', () => {
  setCatalog('zh-Hant', CAT);
  expect(lang()).toBe('en');
  expect(tr('Settings')).toBe('Settings');
  expect(tr('Day 3')).toBe('Day 3');
});

test('exact keys, and the same with its outer spaces kept', () => {
  setCatalog('zh-Hant', CAT);
  useLang('zh-Hant');
  expect(tr('Settings')).toBe('設定');
  expect(tr(' Walk away')).toBe(' 走開');
  expect(tr('  Settings\n')).toBe('  設定\n');
  expect(tr('Nobody wrote this')).toBe('Nobody wrote this');
  expect(tr('')).toBe('');
});

test('patterns: slots captured, each translated in turn; text already translated is left alone', () => {
  setCatalog('zh-Hant', CAT);
  useLang('zh-Hant');
  expect(tr('Day 12')).toBe('第 12 天');
  expect(tr('Talk to Mara')).toBe('和Mara交談');
  expect(tr('Break the pen gate (2/5)')).toBe('打破圍欄門（2/5）');
  // A slot capitalised by code at a sentence's start still finds its key.
  expect(tr('The pen fence is mended.')).toBe('圍欄修好了。');
  expect(tr('設定')).toBe('設定');
  // Keys holding a typed caption's markup are exact keys only.
  expect(tr("I think I lo{del:2}like it.")).toBe('我覺得我愛{del:1}喜歡它。');
  // Asked again, the same answer (from the cache).
  expect(tr('Day 12')).toBe('第 12 天');
});

test('trf translates, then fills; fill leaves a mark it has no value for', () => {
  setCatalog('zh-Hans', { 'Day {day}': '第 {day} 天' });
  useLang('zh-Hans');
  expect(trf('Day {day}', { day: 4 })).toBe('第 4 天');
  expect(fill('{a} and {b}', { a: 1 })).toBe('1 and {b}');
});

test('a change of language is heard; setLang with a loaded catalog switches', async () => {
  setCatalog('zh-Hant', CAT);
  const heard: string[] = [];
  const off = onLangChange((l) => heard.push(l));
  await setLang('zh-Hant');
  expect(tr('Settings')).toBe('設定');
  await setLang('zh-Hant'); // no change, nothing heard
  await setLang('en');
  off();
  await setLang('zh-Hant');
  expect(heard).toEqual(['zh-Hant', 'en']);
});

test("withName puts a person's line into the language before filling the name", () => {
  setCatalog('zh-Hant', CAT);
  expect(withName('Hello, {name}.', null)).toBe('Hello, newcomer.');
  useLang('zh-Hant');
  expect(withName('Hello, {name}.', 'Ash')).toBe('你好，Ash。');
  expect(withName('Hello, {name}.', null)).toBe('你好，新來的。');
});

test('CJK is wide; Chinese types at half speed, so a line takes about as long as its English', () => {
  expect(isWide('說')).toBe(true);
  expect(isWide('。')).toBe(true);
  expect(isWide('a')).toBe(false);
  expect(hasWide('Mara說')).toBe(true);
  expect(columns('Mara說。')).toBe(8);
  expect(WIDE_CHAR_MS).toBeCloseTo(2 * CHAR_MS);
  const p = planLine('好了吧');
  expect(p.steps.map((s) => s.text)).toEqual(['好', '好了', '好了吧']);
  expect(p.length).toBeCloseTo(2 * WIDE_CHAR_MS);
  // A Chinese comma pauses as an English one does.
  expect(planLine('好，走').steps[2]!.at - planLine('好，走').steps[1]!.at).toBeGreaterThan(WIDE_CHAR_MS);
});

test('{del:N} counts characters, not UTF-16 units, in Chinese too', () => {
  expect(finalText('我覺得我愛{del:1}喜歡它。')).toBe('我覺得我喜歡它。');
  expect(finalText('𠀀𠀁{del:1}x')).toBe('𠀀x'); // a character outside the BMP is one
});

test('wrapCaption breaks Chinese by width, never putting closing punctuation first on a line', () => {
  const line = '我覺得這個迷宮的牆每天晚上都在移動，可是沒有人記得它們原來在哪裡。';
  const rows = wrapCaption(line, 20);
  expect(rows.join('')).toBe(line);
  for (const r of rows) {
    expect(columns(r)).toBeLessThanOrEqual(22); // hanging punctuation may go one character over
    expect(/^[。，、！？」』）…：；]/.test(r), r).toBe(false);
  }
  expect(rows.length).toBeGreaterThan(1);
  // Latin names and spaces inside Chinese keep their places.
  expect(wrapCaption('Mara說：「好。」', 56)).toEqual(['Mara說：「好。」']);
  expect(wrapCaption('第 3 天', 56)).toEqual(['第 3 天']);
  // English wraps exactly as before.
  expect(wrapCaption('one two three four', 9)).toEqual(['one two', 'three', 'four']);
});

test('lists join the language’s way, and pieces glued for English lose the spaces Chinese has no use for', () => {
  expect(listOf([])).toBe('');
  expect(listOf(['Bram'])).toBe('Bram');
  expect(listOf(['Bram', 'Kit', 'Juno'])).toBe('Bram, Kit and Juno');
  expect(tidy('好。 再見')).toBe('好。 再見'); // English on: nothing changes
  setCatalog('zh-Hant', CAT);
  useLang('zh-Hant');
  expect(listOf(['Bram', 'Kit', 'Juno'])).toBe('Bram、Kit和Juno');
  expect(tidy('修好了。 Bram 很高興')).toBe('修好了。Bram 很高興');
  expect(tidy('第 3 天 走開')).toBe('第 3 天走開'); // a number keeps its spaces; two Chinese words lose theirs
});

test('sentences code glued together are translated one by one, and what no catalog holds is noted', () => {
  setCatalog('zh-Hant', { ...CAT, 'You broke {n}.': '你打破了{n}。', '{who} saw you.': '{who}看見你了。' });
  useLang('zh-Hant');
  expect(tr('You broke the pen gate. Bram saw you.')).toBe('你打破了圍欄門。Bram看見你了。');
  misses.clear();
  expect(tr('Nothing like this is held anywhere')).toBe('Nothing like this is held anywhere');
  expect(misses.has('Nothing like this is held anywhere')).toBe(true);
  expect(tr('Mara')).toBe('Mara');
  expect(misses.has('Mara')).toBe(false); // a name is not a miss
});

test('a slot named in capitals with an underscore matches, and may hold two sentences when they are a key', () => {
  setCatalog('zh-Hans', {
    'Get out. You stay in the seat': '下车。你会留在座位上',
    '{TRUCK_OUT}. The button says Get out': '{TRUCK_OUT}。按钮会显示“下车”',
    'You broke {n}.': '你弄坏了{n}。',
  });
  useLang('zh-Hans');
  expect(tr('Get out. You stay in the seat. The button says Get out')).toBe('下车。你会留在座位上。按钮会显示“下车”');
  // A capture that is not a key still never swallows the next sentence.
  expect(tr('You broke the gate. Bram saw you.')).not.toContain('你弄坏了the gate. Bram');
});

test('a key in quotes or with a count after it is translated, the quotes and brackets the language’s own', () => {
  setCatalog('zh-Hant', { "This map's wrong…": '這地圖不對……', 'Cut the chain': '砍斷鐵鏈' });
  useLang('zh-Hant');
  expect(tr('"This map\'s wrong…"')).toBe('「這地圖不對……」');
  expect(tr('Cut the chain (2/5)')).toBe('砍斷鐵鏈（2/5）');
  expect(tr('Nothing here (2/5)')).toBe('Nothing here (2/5)');
});

test('each language glues pieces its own way: lists, quotes, counts, full stops, spaces', () => {
  const cat = { "This map's wrong…": 'X', 'Cut the chain': 'Y', 'Get out': 'Z' };
  const seen = (l: Lang) => {
    setCatalog(l, cat);
    useLang(l);
    return [listOf(['A', 'B', 'C']), tr('"This map\'s wrong…"'), tr('Cut the chain (2/5)'), tr('Bram. Get out.'), punct().colon, punct().stop];
  };
  expect(seen('de')).toEqual(['A, B und C', '„X“', 'Y (2/5)', 'Bram. Z.', ': ', '.']);
  expect(seen('fr')).toEqual(['A, B et C', '« X »', 'Y (2/5)', 'Bram. Z.', ' : ', '.']);
  expect(seen('ja')).toEqual(['A、BとC', '「X」', 'Y（2/5）', 'Bram. Z。', '：', '。']);
  expect(seen('ko')).toEqual(['A, B, C', '“X”', 'Y (2/5)', 'Bram. Z.', ': ', '.']);
  // Thai ends a sentence with no stop and lists with spaces; each language its own quotes.
  expect(seen('th')).toEqual(['A B และ C', '“X”', 'Y (2/5)', 'Bram. Z', ': ', '']);
  expect(seen('es')).toEqual(['A, B y C', '«X»', 'Y (2/5)', 'Bram. Z.', ': ', '.']);
  expect(seen('ru')).toEqual(['A, B и C', '«X»', 'Y (2/5)', 'Bram. Z.', ': ', '.']);
  expect(seen('pl')).toEqual(['A, B i C', '„X”', 'Y (2/5)', 'Bram. Z.', ': ', '.']);
  expect(seen('zh-Hant')).toEqual(['A、B和C', '「X」', 'Y（2/5）', 'Bram. Z。', '：', '。']);
  // Korean and Thai keep the spaces between their words; Japanese, like Chinese, loses them.
  useLang('ko');
  expect(tidy('수리 완료. 좋아')).toBe('수리 완료. 좋아');
  useLang('th');
  expect(tidy('ซ่อม แล้ว')).toBe('ซ่อม แล้ว');
  useLang('ja');
  expect(tidy('直った。 よし')).toBe('直った。よし');
});
