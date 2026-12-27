// Every line the dev can say, as the voice files are made from them (scripts/dev-voice.mjs). Read in Vite's module
// runner, like the bake scripts, so it walks the game's own script tables: S2 (the opening), S3 (lunch), S4 (dusk, the
// build call, the night), S5 (the endings' scenes and the co-op cap), S6 (next, again, caught), S7 (the last nights), S8.2
// (the replies to the board's messages), S16 (meta) and the tools' wrong-code line. Each template is cut where a fill
// goes ({person}, {husk}, {n}, {zone}): the words between are one clip each, and each value a fill can take is a clip of
// its own (story/voicePlan says how a line is put back together).

import { CAST } from '../src/people/cast';
import { HUSK_OWNERS, MAX_HUSKS, plateOf } from '../src/people/husks';
import { SECTORS } from '../src/core/sectors';
import { S2 } from '../src/story/script/s2';
import { LUNCH_CLOSERS, LUNCH_OPENERS, LUNCH_REACTIONS } from '../src/story/script/s3';
import { BUILD_CALLS, DUSK_OPENERS, DUSK_REACTIONS, EDIT_REMARKS, NIGHT_LINES } from '../src/story/script/s4';
import { COOP_CAP, S5 } from '../src/story/script/s5';
import { CAUGHT_DUSK, CAUGHT_LINES, CAUGHT_TWICE, NEXT_LINE, REPEAT_LINES } from '../src/story/script/s6';
import { AFTER_CHOICE, AFTER_COOP_FIRST, LAST_NIGHT, LAST_NIGHT_KNOWS, NIGHT_TALK, NIGHT_TALK_DONE } from '../src/story/script/s7night';
import { REPLIES } from '../src/story/script/s8';
import { META_LINES } from '../src/story/script/s16';
import { TOOL_UI } from '../src/story/script/s18tools';
import * as S19 from '../src/story/script/s19live';
import * as S20 from '../src/story/script/s20';
import * as S21 from '../src/story/script/s21thread';
import { huskName } from '../src/story/huskNames';
import { FILL_KINDS, spokenFill, voicePieces, type VoicePiece } from '../src/story/voicePlan';

/** Every string in `x`, however deep. */
function strings(x: unknown): string[] {
  if (typeof x === 'string') return [x];
  if (x === null || typeof x !== 'object') return [];
  return Object.values(x).flatMap(strings);
}

/** Every template the dev says, once each. */
export function devTemplates(): string[] {
  const all = [
    ...strings(S2), ...strings(LUNCH_OPENERS), ...strings(LUNCH_CLOSERS), ...strings(LUNCH_REACTIONS),
    ...strings(DUSK_OPENERS), ...strings(DUSK_REACTIONS), ...strings(EDIT_REMARKS), ...strings(BUILD_CALLS), ...strings(NIGHT_LINES),
    ...Object.values(S5).flatMap((e) => e.lines.map((l) => l.text)), COOP_CAP,
    ...strings(NEXT_LINE), ...strings(REPEAT_LINES), ...strings(CAUGHT_LINES), ...CAUGHT_DUSK, CAUGHT_TWICE,
    ...strings(AFTER_CHOICE), AFTER_COOP_FIRST, ...strings(LAST_NIGHT), LAST_NIGHT_KNOWS,
    ...NIGHT_TALK.flatMap((t) => [t.dev, ...t.answers]), NIGHT_TALK_DONE,
    ...strings(REPLIES), ...strings(META_LINES), TOOL_UI.wrong,
    ...strings(S19.LIVE), ...strings(S19.PROMPTS), ...strings(S19.NIGHT_LIFE), ...strings(S19.FIX_LINES), ...strings(S19.DOUBT), ...strings(S19.REPLIES), ...strings(S20.S20),
    ...strings(S21.THREAD), ...S21.THREAD_AGAIN, S21.THREAD_DRY,
  ];
  return [...new Set(all)];
}

/** Every value a fill can print, as the voice says it: the people's names, the Husks' names and plates, zones, numbers. */
export function fillValues(): string[] {
  const names = CAST.map((c) => c.name);
  const husks = HUSK_OWNERS.map((o) => huskName(o));
  const plates = Array.from({ length: MAX_HUSKS }, (_, i) => plateOf(i));
  const zones = SECTORS.map((s) => s.name);
  const numbers = Array.from({ length: 100 }, (_, i) => String(i));
  return [...new Set([...names, ...husks, ...plates, ...zones, ...numbers, 'Unnamed'])];
}

/** What the generator makes: each piece of each template, and each fill value's word. */
export function devVoiceJobs(): {
  templates: { template: string; pieces: VoicePiece[] | null }[]; words: { value: string; say: string; possessive: boolean }[]; kinds: readonly string[];
} {
  const words = fillValues().flatMap((value) => {
    const say = spokenFill(value);
    const plain = { value, say, possessive: false };
    return /^\d+$/.test(say) ? [plain] : [plain, { value, say: `${say}'s`, possessive: true }];
  });
  return {
    templates: devTemplates().map((template) => ({ template, pieces: voicePieces(template) })),
    words,
    kinds: FILL_KINDS,
  };
}
