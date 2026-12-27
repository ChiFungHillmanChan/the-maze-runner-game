import { tr } from '../core/i18n';
import { pieceTemplate } from './pieceIds';
import type { Phase, TimePoint } from '../core/clock';
import { clockLabel } from '../core/hours';
import { rngFor } from '../core/rng';
import {
  CYCLE, DUSK_PRIORITY, PHASE_START, absOf, duskReactions, lunchReactions, metaReactions, wallAtLunch, type DevSave, type LogEntry,
} from './devlog';
import type { HumanityStage } from './humanity';
import { ENDING_IDS, type BookId, type EndingId } from './ids';
import { S2, type S2Id } from './script/s2';
import { LUNCH_CLOSERS, LUNCH_OPENERS, LUNCH_REACTIONS, type StageLines, type StagePools } from './script/s3';
import { BUILD_CALLS, DUSK_OPENERS, DUSK_REACTIONS, EDIT_REMARKS, NIGHT_LINES } from './script/s4';
import { CAUGHT_DUSK, CAUGHT_LINES, CAUGHT_TWICE, NEXT_LINE, REPEAT_LINES } from './script/s6';
import { META_LINES } from './script/s16';
import { COOP_CAP, S5 } from './script/s5';
import { AFTER_CHOICE, AFTER_COOP_FIRST, NIGHT_TALK, NIGHT_TALK_DONE, lastNightLine } from './script/s7night';
import { fillMarks, finalText, type Fills } from './typer';
import { liveTemplate } from './liveIds';
import { threadTemplate } from './thread';
import { oldDevLine, wordingNow, type Wording } from './script/oldDevLines';
import { lineKey, type HeardSave, type HeardView } from './heard';

// What the dev says, and when (beta spec §15, §16, §17.1, §17.15; script S2, S3, S4, S6, S16): the composer. It picks
// the lines of each moment from the dev log (story/devlog) and Humanity's stage, by the script's tables: lunch (S3), dusk
// (S4: opener, up to two reactions in S4.0's order, an editing remark), the build call, the night's two lines, the
// waking after a catch (S6.3) and the meta reactions (S16, low priority, once a run). A line is said once a game: every
// choice here is among the lines not heard yet (story/heard), and a moment with none left says nothing. Every line said
// goes into the log as a `said` entry (game/devVoice): its id as the subject, its stage and fills as the place; that is
// the journal's Log tab, read back by devHistory. Pure.

/** A small glyph beside the caption (§17.1): the fork and bowl at lunch, the editor at dusk; none at night. */
export type Glyph = 'lunch' | 'editor' | null;

/** A line for the caption: its id (a script id, or `<slot>.<i>` for a pool's), its markup, fills, glyph and stage. */
export interface DevLine {
  id: string;
  text: string;
  fills: Fills;
  glyph: Glyph;
  stage: HumanityStage;
}

const STAGE_ORDER: readonly HumanityStage[] = ['b', 'o', 's', 'k'];
const isEnding = (x: string | undefined): x is EndingId => (ENDING_IDS as readonly string[]).includes(x ?? '');

/** The stage's line of `lines`, else the nearest lower stage's (S1); null when no stage at or below has one. */
export function stageLine(lines: StageLines, stage: HumanityStage): string | null {
  for (let i = STAGE_ORDER.indexOf(stage); i >= 0; i--) {
    const l = lines[STAGE_ORDER[i]!];
    if (l !== undefined) return l;
  }
  return null;
}

/** The pools by slot: what `<slot>.<i>` reads (a stage's pool, or one pool for every stage). */
const POOLS: Readonly<Record<string, StagePools | readonly string[]>> = {
  'lunch.open': LUNCH_OPENERS, 'lunch.close': LUNCH_CLOSERS, 'dusk.open': DUSK_OPENERS, 'dusk.build': BUILD_CALLS, 'dusk.edit': EDIT_REMARKS,
  caught: CAUGHT_LINES, 'caught.dusk': CAUGHT_DUSK,
};

const poolOf = (slot: string, stage: HumanityStage): readonly string[] => {
  const p = POOLS[slot]!;
  return Array.isArray(p) ? p : (p as StagePools)[stage];
};

/**
 * An index of `slot`'s `pool`, among the lines not heard in this game (and `allowed`, when given: the lines a moment can
 * say); null when every one was. Seeded by the run's seed and how many are left, so one run says the same as it replays.
 */
export function pickPool(slot: string, pool: readonly string[], seed: number, heard: HeardView, allowed?: readonly number[]): number | null {
  const free = pool.flatMap((t, i) => ((allowed === undefined || allowed.includes(i)) && !heard.has(t) ? [i] : []));
  return free.length === 0 ? null : rngFor(seed, 'dev.pool', slot, free.length).pick(free);
}

/** What the composer reads: the dev's memory, the run's seed, the stage, and how a subject is printed. */
export interface VoiceCtx {
  dev: DevSave;
  seed: number;
  stage: HumanityStage;
  /** A subject's printed name ({person}, {husk}): story/patches defaultNameOf unless a later lane prints plates. */
  nameOf(subject: string): string;
  /** What was heard in this game: a line is said once. */
  heard: HeardView;
}

const line = (c: VoiceCtx, id: string, text: string, glyph: Glyph, fills: Fills = {}): DevLine => ({ id, text, fills, glyph, stage: c.stage });

/** A pool's line for this moment, `<slot>.<i>`; none when all of it was heard. */
function fromPool(c: VoiceCtx, slot: string, glyph: Glyph, fills: Fills = {}): DevLine[] {
  const pool = poolOf(slot, c.stage);
  const i = pickPool(slot, pool, c.seed, c.heard);
  return i === null ? [] : [line(c, `${slot}.${i}`, pool[i]!, glyph, fills)];
}

/** `lines` without those heard in this game. */
const unheard = (c: VoiceCtx, lines: readonly DevLine[]): DevLine[] => lines.filter((l) => !c.heard.has(l.text));

/** Whether line `id` has been said this pass (a Back to Day 1 starts a pass). */
export function saidThisPass(dev: Pick<DevSave, 'log' | 'pass'>, id: string): boolean {
  return dev.log.some((e) => e.p === dev.pass && e.kind === 'said' && e.subject === id);
}

/** An S2 line (the opening's), with the glyph of when it is said: the fork through day 1's lunch hour, the editor at dusk. */
export function openLine(c: VoiceCtx, id: S2Id, fills: Fills = {}): DevLine {
  const glyph: Glyph = id === 'open.dusk1' || id === 'open.build1' ? 'editor' : id === 'open.black' || id === 'open.idle2' || id === 'open.idle3' ? null : 'lunch';
  return line(c, id, S2[id], glyph, fills);
}

/** Fills of a reaction: {person} and {husk} print its subject, {n} its count. */
function reactionFills(c: VoiceCtx, subject: string | undefined, n: number | undefined): Fills {
  const out: Record<string, string | number> = {};
  if (subject !== undefined) out.person = out.husk = c.nameOf(subject);
  if (n !== undefined) out.n = n;
  return out;
}

/** The S16 reactions due since yesterday, as lines (once a run each: a line said is never due again, story/devlog metaReactions). */
function metaLines(c: VoiceCtx, day: number, glyph: Glyph): DevLine[] {
  const due = [...new Set([...(day > 1 ? metaReactions(c.dev, day - 1) : []), ...metaReactions(c.dev, day)])];
  return due.flatMap((id) => {
    const t = Object.hasOwn(META_LINES, id) ? stageLine(META_LINES[id as keyof typeof META_LINES], c.stage) : null;
    return t === null ? [] : [line(c, id, t, glyph)];
  });
}

/** Reactions a moment says: up to two, and one when a beat of the thread is told at that moment (story/thread). */
export const MAX_REACTIONS = 2;
const reactions = (c: VoiceCtx, lines: readonly DevLine[], beat: boolean): DevLine[] => unheard(c, lines).slice(0, beat ? 1 : MAX_REACTIONS);

/**
 * Lunch on `day` (S3; days 2–7 at 12:30): an opener, one or two morning reactions (story/devlog lunchReactions, highest
 * first), the S16 lines due after them (low priority), and a closer, all with the fork glyph, each only if it was not
 * heard. Day 1 has none of its own: its 12:30 is S2's open.backtowork. With a `beat` of the thread to follow, that beat is
 * the closer.
 */
export function lunchLines(c: VoiceCtx, day: number, beat = false): DevLine[] {
  if (day <= 1) return beat ? [] : unheard(c, [openLine(c, 'open.backtowork')]);
  const found = lunchReactions(c.dev, day).flatMap((r) => {
    if (r.id === 'wall' && c.stage === 'b' && !wallAtLunch(c.dev, day)) return []; // it stands at the board by now
    const t = stageLine(LUNCH_REACTIONS[`lunch.${r.id}`], c.stage);
    return t === null ? [] : [line(c, `lunch.${r.id}`, t, 'lunch', reactionFills(c, r.subject, r.n))];
  });
  const metas = metaLines(c, day, 'lunch');
  const told = found.length === 1 && found[0]!.id === 'lunch.none' && metas.length > 0 ? metas : [...found, ...metas];
  return [...fromPool(c, 'lunch.open', 'lunch'), ...reactions(c, told, beat), ...(beat ? [] : fromPool(c, 'lunch.close', 'lunch'))];
}

/** What a later lane hands dusk (DevVoice.duskExtra): tonight's cut (lane 04), yesterday's zero (lane 04), the bench (lane 05). */
export interface DuskExtra {
  /** The person cut at tonight's build (P5): `dusk.cut`, said first. */
  cut?: string;
  /** A person with no interaction today (day 2 on): `dusk.cut_warn`, after S4.0's reactions. */
  cutWarn?: string;
  /** The first day-3+ sunset at the same spot (the bench): `dusk.sunset3` in place of `dusk.sunset`. */
  sunset3?: boolean;
}

/** The log the dusk of `day` reads: since the last reading (yesterday's 18:00; day 1 from its start) up to today's 18:00. */
export function duskWindow(day: number): { from: number; to: number } {
  return { from: day <= 1 ? 0 : absOf(day - 1, PHASE_START.dusk), to: absOf(day, PHASE_START.dusk) };
}

/** Where `dusk.cut_warn` sits among S4.0's reactions (S4.0 leaves it out): just after talkmany, as S4.2 lists it. */
const CUT_WARN_RANK = DUSK_PRIORITY.indexOf('talkmany') + 0.5;

/**
 * Dusk on `day` (S4; 18:00): the opener (S2's open.dusk1 on day 1), up to two reactions (the log since the last dusk in
 * S4.0's order, story/devlog duskReactions, with the later lanes' extras; then the S16 lines due; `dusk.none` when there
 * is nothing), and one editing remark, with the editor glyph, each only if it was not heard. `zone` fills the remark's
 * {zone}. With a `beat` of the thread to follow, that beat is told in place of the remark.
 */
export function duskLines(c: VoiceCtx, day: number, zone: string, extra: DuskExtra = {}, beat = false): DevLine[] {
  const opener = day <= 1 && !c.heard.has(S2['open.dusk1']) ? [openLine(c, 'open.dusk1')] : fromPool(c, 'dusk.open', 'editor');
  const { from, to } = duskWindow(day);
  const found: { id: string; rank: number; subject?: string; n?: number }[] = [];
  if (extra.cut !== undefined) found.push({ id: 'dusk.cut', rank: -1, subject: extra.cut });
  if (extra.cutWarn !== undefined) found.push({ id: 'dusk.cut_warn', rank: CUT_WARN_RANK, subject: extra.cutWarn });
  for (const r of duskReactions(c.dev, from, to)) {
    if (r.id === 'none') continue;
    const id = r.id === 'sunset' && extra.sunset3 === true && stageLine(DUSK_REACTIONS['dusk.sunset3'], c.stage) !== null ? 'sunset3' : r.id;
    found.push({ ...r, id: `dusk.${id}`, rank: DUSK_PRIORITY.indexOf(r.id) });
  }
  const said: DevLine[] = [];
  const react = (id: string, subject?: string, n?: number): void => {
    const t = Object.hasOwn(DUSK_REACTIONS, id) ? stageLine(DUSK_REACTIONS[id as keyof typeof DUSK_REACTIONS], c.stage) : null;
    if (t !== null) said.push(line(c, id, t, 'editor', reactionFills(c, subject, n)));
  };
  for (const f of found.sort((a, b) => a.rank - b.rank)) react(f.id, f.subject, f.n);
  said.push(...metaLines(c, day, 'editor'));
  if (said.length === 0) react('dusk.none');
  return [...opener, ...reactions(c, said, beat), ...(beat ? [] : fromPool(c, 'dusk.edit', 'editor', { zone }))];
}

/** The build call at 20:59 (S4.4; S2's open.build1 on day 1, the first time), with the editor glyph; null once all were heard. */
export function buildCall(c: VoiceCtx, day: number): DevLine | null {
  return day <= 1 && !c.heard.has(S2['open.build1']) ? openLine(c, 'open.build1') : fromPool(c, 'dusk.build', 'editor')[0] ?? null;
}

/** S4.5: at the 00:00 build (`2`), `night.00` for Suspicion and Knows; at the 05:00 hotfix (`dawn`), `night.dawn` for Knows; at 03:00 nothing. */
export function nightLine(c: VoiceCtx, at: 2 | 3 | 'dawn'): DevLine | null {
  const id = at === 2 && (c.stage === 's' || c.stage === 'k') ? 'night.00' : at === 'dawn' && c.stage === 'k' ? 'night.dawn' : null;
  return id === null || c.heard.has(NIGHT_LINES[id]) ? null : line(c, id, NIGHT_LINES[id], 'editor');
}

/**
 * The waking after a catch (S6.3), or null with no catch in this pass's log, or nothing left to say of one: `{husk}` is
 * the last catch's subject (the Husk's owner). The same Husk a second time this pass: `{husk}. Twice now.` (a third is
 * Stand-In, not a waking). A catch by something with no name (the truck's trap) says a line with no {husk} in it. One
 * that went back to `dusk`, not to the morning, says so first (CAUGHT_DUSK, in order).
 */
export function caughtLine(c: VoiceCtx, dusk = false): DevLine | null {
  const catches = c.dev.log.filter((e) => e.p === c.dev.pass && e.kind === 'caught');
  const last = catches[catches.length - 1];
  if (!last) return null;
  if (dusk) {
    const i = CAUGHT_DUSK.findIndex((t) => !c.heard.has(t));
    if (i >= 0) return line(c, `caught.dusk.${i}`, CAUGHT_DUSK[i]!, null);
  }
  const who = last.subject, named = who !== undefined && who !== 'other';
  const fills: Fills = named ? { husk: c.nameOf(who) } : {};
  if (named && catches.filter((e) => e.subject === who).length >= 2 && !c.heard.has(CAUGHT_TWICE)) return line(c, 'caught.twice', CAUGHT_TWICE, null, fills);
  const pool = dusk ? [] : CAUGHT_LINES[c.stage]; // they all name the morning
  const ok = pool.flatMap((t, i) => (named || !t.includes('{husk}') ? [i] : []));
  if (ok.length === 0) return c.heard.has(CAUGHT_LINES.b[0]!) ? null : line(c, 'caught.plain', CAUGHT_LINES.b[0]!, null);
  const i = pickPool('caught', pool, c.seed, c.heard, ok);
  return i === null ? null : line(c, `caught.${i}`, pool[i]!, null, fills);
}

/**
 * The waking's line after ending `id` (S6.1), or its repeat (S6.2) once it has been seen twice (`times`: the book's count
 * with this time in it): the 2nd time's line, then the 3rd+ line. `{n}` is the test number. No Response's own lines are
 * S2's (beats/open). Null for an ending with no line.
 */
export function openerLine(c: VoiceCtx, id: BookId, times: number, test: string): DevLine | null {
  if (isEnding(id) && times >= 2) {
    const r = REPEAT_LINES[id];
    return line(c, `again.${id}.${times >= 3 ? 3 : 2}`, r[times >= 3 ? 1 : 0], null, { n: test });
  }
  const t = NEXT_LINE[id];
  return t === undefined ? null : line(c, `next.${id}`, t, null, { n: test });
}

/** The template line `id` says at `stage`, as devHistory reads a `said` entry back; null for an id it does not know. */
export function lineTemplate(id: string, stage: HumanityStage): string | null {
  if (Object.hasOwn(S2, id)) return S2[id as S2Id];
  if (Object.hasOwn(LUNCH_REACTIONS, id)) return stageLine(LUNCH_REACTIONS[id as keyof typeof LUNCH_REACTIONS], stage);
  if (Object.hasOwn(DUSK_REACTIONS, id)) return stageLine(DUSK_REACTIONS[id as keyof typeof DUSK_REACTIONS], stage);
  if (Object.hasOwn(META_LINES, id)) return stageLine(META_LINES[id as keyof typeof META_LINES], stage);
  if (Object.hasOwn(NIGHT_LINES, id)) return NIGHT_LINES[id as keyof typeof NIGHT_LINES];
  if (id === 'caught.twice') return CAUGHT_TWICE;
  if (id === 'caught.plain') return CAUGHT_LINES.b[0]!;
  const next = /^next\.([a-z]+)$/.exec(id);
  if (next) return NEXT_LINE[next[1] as BookId] ?? null;
  const again = /^again\.([a-z]+)\.([23])$/.exec(id);
  if (again && isEnding(again[1])) return REPEAT_LINES[again[1]][again[2] === '3' ? 1 : 0];
  // Beta stage 11: an ending scene's dev line, `end.<id>.<n>`: S5's line n of the ending.
  const end = /^end\.([a-z]+)\.(\d)$/.exec(id);
  if (end && Object.hasOwn(S5, end[1]!)) return S5[end[1] as BookId].lines[Number(end[2])]?.text ?? null;
  const pool = /^([a-z.]+)\.(\d+)$/.exec(id);
  if (pool && Object.hasOwn(POOLS, pool[1]!)) return poolOf(pool[1]!, stage)[Number(pool[2])] ?? null;
  return threadTemplate(id) ?? lastNightTemplate(id) ?? liveTemplate(id, stage) ?? pieceTemplate(id, stage); // S19: the live lines; S20: the set pieces
}

/** Beta stage 12's lines: an ending scene's (S5), S7.3 after the pick, S7.4's talk, S7.5 and S5.1 (game/lastNights). */
function lastNightTemplate(id: string): string | null {
  const end = /^end\.([a-z]+)\.(\d)$/.exec(id);
  if (end && Object.hasOwn(S5, end[1]!)) return S5[end[1] as BookId].lines[Number(end[2])]?.text ?? null;
  const after = /^n6\.after\.([a-z]+)$/.exec(id);
  if (after) return after[1] === 'first' ? AFTER_COOP_FIRST : Object.hasOwn(AFTER_CHOICE, after[1]!) ? AFTER_CHOICE[after[1] as keyof typeof AFTER_CHOICE] : null;
  const last = /^n7\.([bosk])$/.exec(id);
  if (last) return lastNightLine(last[1] as HumanityStage);
  if (id === 'coop.cap') return COOP_CAP;
  if (id === 'n7.talk.done') return NIGHT_TALK_DONE;
  const talk = /^n7\.talk\.([a-z]+)(?:\.([012]))?$/.exec(id);
  const x = talk && NIGHT_TALK.find((e) => e.id === talk[1]);
  if (x) return talk![2] === undefined ? x.dev : x.answers[Number(talk![2])]!;
  return null;
}

const GLYPH_OF: readonly [RegExp, Glyph][] = [
  [/^lunch\.|^open\.(wake|moved|moved_late|people|button|board_hint|backtowork)$|^thread\.\d\.(wake|noon)/, 'lunch'],
  [/^dusk\.|^night\.|^open\.(dusk1|build1)$|^thread\.(\d\.(dusk|build)|again)/, 'editor'],
];
/** The glyph line `id` has beside it. */
export const glyphOf = (id: string): Glyph => GLYPH_OF.find(([re]) => re.test(id))?.[1] ?? null;

/** A log label's printable ASCII: anything else becomes `?`, and `|` (the fills' joint) a `/`. */
const labelText = (s: string): string => s.replace(/[^\x20-\x7e]/g, '?').replace(/\|/g, '/');

/** Keep the id for reaction counts. Only a rewritten slot marks the stage with its wording's number, e.g. `s2:Kit`. */
export function saidEntry(l: Pick<DevLine, 'id' | 'text' | 'fills' | 'stage'>): { subject: string; place: string } {
  const values = fillMarks(l.text).map((k) => (Object.hasOwn(l.fills, k) ? labelText(String(l.fills[k])) : `{${k}}`));
  const stage = `${l.stage}${wordingNow(l.id, l.stage)}`;
  const place = values.length > 0 ? `${stage}:${values.join('|')}` : stage;
  return { subject: l.id.slice(0, 40), place: place.slice(0, 40) };
}

/** A row of the journal's Log tab: when it was said, its words, its glyph. */
export interface LogRow {
  day: number;
  time: string;
  text: string;
  glyph: Glyph;
}

/** The time point of cycle second `ct` of `day`. */
function tpOf(day: number, ct: number): TimePoint {
  const phases: Phase[] = ['dawn', 'night', 'dusk', 'day'];
  for (const phase of phases) if (ct >= PHASE_START[phase]) return { day, phase, t: Math.min(ct, CYCLE) - PHASE_START[phase] };
  return { day, phase: 'day', t: 0 };
}

/** The template a `said` entry was said with, and its fills as written; null for one this composer cannot read back. */
export function saidTemplate(e: LogEntry): { template: string; values: string } | null {
  if (e.kind !== 'said' || e.subject === undefined) return null;
  const [st, values = ''] = (e.place ?? 'b').split(/:(.*)/s);
  const tag = /^([bosk])([23])?$/.exec(st!);
  const stage = (tag?.[1] ?? 'b') as HumanityStage;
  const original = oldDevLine(e.subject, stage, (tag?.[2] ?? '') as Wording);
  const template = original ?? lineTemplate(e.subject, stage);
  return template === null ? null : { template, values };
}

/** The memory of a save from before there was one (story/heard): every line its log says was said, one start a pass. */
export function heardFromLog(dev: Pick<DevSave, 'log' | 'pass'>): HeardSave {
  const keys = new Set<string>();
  for (const e of dev.log) {
    const s = saidTemplate(e);
    if (s) keys.add(lineKey(s.template));
  }
  return { v: 1, starts: dev.pass + 1, keys: [...keys] };
}

/** The line a `said` entry stands for, or null for one this composer cannot read back. */
function rowOf(e: LogEntry): LogRow | null {
  const s = saidTemplate(e);
  if (s === null) return null;
  const { template, values } = s;
  const fills: Record<string, string> = {};
  const parts = values === '' ? [] : values.split('|');
  fillMarks(template).forEach((k, i) => {
    if (parts[i] !== undefined) fills[k] = parts[i]!;
  });
  return { day: e.day, time: clockLabel(tpOf(e.day, e.tp)), text: finalText(tr(template), Object.fromEntries(Object.entries(fills).map(([k, v]) => [k, tr(v)]))), glyph: glyphOf(e.subject!) };
}

/** Everything the dev has said this run (every pass), oldest first: the journal's Log tab (§17.1). */
export function devHistory(dev: Pick<DevSave, 'log'>): LogRow[] {
  return dev.log.flatMap((e) => {
    const r = rowOf(e);
    return r ? [r] : [];
  });
}
