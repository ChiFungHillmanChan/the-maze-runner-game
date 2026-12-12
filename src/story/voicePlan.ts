// The dev's spoken voice (owner, 2026-12-05: "make voice"; a test on its own branch): how a typed line becomes clips. A
// line's template (script markup, English) is said as it reads once typed (its {del:N} edits done, its pauses gone), cut
// where a fill goes: the words between are one clip each, and a fill's value ({person}'s "Mara", {n}'s 3) is a clip of
// its own, so ten names and a hundred numbers cover every line without a clip per name. A clip's file is named by a hash
// of what it says (voiceKey), so the generator (scripts/dev-voice.mjs) and the game agree without a list of ids. Pure.

import { fillMarks, finalText } from './typer';

/** The fills a dev line has, which the voice says as a word of their own. */
export const FILL_KINDS = ['person', 'husk', 'n', 'zone', 'day', 'name'] as const;

/** A piece of a line: words said as one clip, or the place a fill's word goes. */
export type VoicePiece = { kind: 'text'; say: string } | { kind: 'fill'; fill: string; possessive?: boolean };

const OPEN = '\u0001', CLOSE = '\u0002';
const SENTINEL = /\u0001([a-z]+)\u0002/g;

/** 32-bit FNV-1a of `s`, as 8 hex digits: a clip's file name. */
export function voiceKey(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Text as the voice is asked to say it: `#` as "number", `_cut/` as "cut", the space tidied. */
export function spokenText(s: string): string {
  return s
    .replace(/\{p2?\}/g, ' ')
    .replace(/#/g, 'number ')
    .replace(/_cut\//g, 'cut')
    .replace(/\bTODO(s?)\b/g, 'to-do$1')
    .replace(/\bMTR\b/g, 'M T R')
    .replace(/\bMAZE!!/g, 'Maze!')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether `s` has anything to say (a letter or a digit): a piece of only punctuation is not a clip. */
export const sayable = (s: string): boolean => /[\p{L}\p{N}]/u.test(s);

/**
 * `template`'s pieces in order, or null when it cannot be cut (an edit takes back part of a fill's word). Leading
 * punctuation left by a fill (`{husk}. Twice now.`) is dropped from the words after it.
 */
export function voicePieces(template: string): VoicePiece[] | null {
  const marks = fillMarks(template);
  const fills = Object.fromEntries(marks.map((k) => [k, `${OPEN}${k}${CLOSE}`]));
  const final = finalText(template, fills);
  const pieces: VoicePiece[] = [];
  let last = 0;
  for (const m of final.matchAll(SENTINEL)) {
    pushText(pieces, final.slice(last, m.index), pieces.length > 0);
    last = m.index! + m[0].length;
    // "{person}'s door": the name's own clip says "Mara's", so the words after it start at "door".
    const possessive = /^['’]s\b/.test(final.slice(last));
    if (possessive) last += 2;
    pieces.push(possessive ? { kind: 'fill', fill: m[1]!, possessive } : { kind: 'fill', fill: m[1]! });
  }
  pushText(pieces, final.slice(last), pieces.length > 0);
  const broken = pieces.some((p) => p.kind === 'text' && (p.say.includes(OPEN) || p.say.includes(CLOSE)));
  return broken ? null : pieces;
}

function pushText(out: VoicePiece[], raw: string, afterFill: boolean): void {
  let s = spokenText(raw);
  if (afterFill) s = s.replace(/^[.,;:!?]+\s*/, '');
  if (sayable(s)) out.push({ kind: 'text', say: s });
}

/** A fill's value as the voice says it: a test number `007` as 7, a Husk's plate `NPC_07` as "N P C 7". */
export function spokenFill(value: string): string {
  if (/^NPC_\d+$/.test(value)) return value.replace(/^NPC_0*(\d+)$/, 'N P C $1');
  if (/^\d+$/.test(value)) return String(Number(value));
  return value;
}

/** The clip key of a fill's value: the same for `007` and `7`; `possessive` for its "'s" form ("Mara's"). */
export const fillKey = (value: string | number, possessive = false): string =>
  voiceKey(`fill:${spokenFill(String(value))}${possessive ? "'s" : ''}`);

/** The clip key of a piece of words. */
export const textKey = (say: string): string => voiceKey(`text:${say}`);

/** A deleted name (ui/scrub's blank squares): said as a short silence, not as a word. */
const SCRUBBED = /^[□⬜■\s]+$/;

/** One step of a spoken line: a clip, or a silence (s) where a deleted name was. */
export type VoiceStep = { clip: string } | { gap: number };

/**
 * The clips that say `template` with `fills`, in order, given which clips exist (`has`); null when any is missing (the
 * line is then only typed). A fill with no value at all also makes it null. A value `deleted` says is gone (the delete
 * tool's, ui/scrub) is half a second of silence where the name was.
 */
export function voiceSteps(
  template: string, fills: Readonly<Record<string, string | number>>, has: (key: string) => boolean, deleted: (value: string) => boolean = () => false,
): VoiceStep[] | null {
  const pieces = voicePieces(template);
  if (pieces === null || pieces.length === 0) return null;
  const steps: VoiceStep[] = [];
  for (const p of pieces) {
    if (p.kind === 'text') {
      const key = textKey(p.say);
      if (!has(key)) return null;
      steps.push({ clip: key });
      continue;
    }
    const v = fills[p.fill];
    if (v === undefined) return null;
    if (typeof v === 'string' && deleted(v)) {
      steps.push({ gap: 0.5 });
      continue;
    }
    const key = fillKey(v, p.kind === 'fill' && p.possessive === true);
    if (!has(key)) return null;
    steps.push({ clip: key });
  }
  return steps;
}
