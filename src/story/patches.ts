import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import { CAST, npcDef, type NpcId } from '../people/cast';
import {
  MAX_NOTES, SHORTCUT_SEALS, TALK_MANY, buildTime, bySubject, entriesBetween, sleptMost, type DevSave, type LogEntry, type LogKind, type NoteLine,
  type PatchNote,
} from './devlog';
import type { HumanityStage } from './humanity';
import { S17, type S17Id } from './script/s17';

// The nightly patch (beta spec §4.1, §4.2, §7.1): at each build the dev applies the patch rules to the log, prints
// patch notes (S17, exactly) and changes the world. This module is the rules' table as data, a registry of handlers
// (rule id → handler) that later stages fill with their own, the default handlers that print what the log alone
// decides, and the build itself: the note `Patch 0.{day}.{build}`, the pink stretch's known issue when nothing was
// climbed, the KNOWN line last (NEXT after it on night 6), and the "patched tonight" set the 03:00 rule reads. Changing
// the world is the later stages' (they read the notes and the set, or wrap a default handler). Pure.

export type RuleId =
  | 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8' | 'P9' | 'P10'
  | 'P11' | 'P12' | 'P13' | 'P14' | 'P15' | 'P16' | 'P17' | 'P18' | 'P19' | 'P20' | 'P21'
  | 'P22' | 'P23' | 'P24' | 'P25' | 'P26';

export interface PatchRule {
  id: RuleId;
  /** The log kinds its "Log" column reads. */
  log: readonly LogKind[];
  /** Its note's S17 id (patch.climb.N for P1's five), or null: no note (P19, P20). */
  note: S17Id | null;
  /** 'first': it runs at the 21:00 build only (§4.1); 'every': at every build (P14's button, removed again each time). */
  builds: 'first' | 'every';
  /** §4.2's "Log" and "Tonight's patch" columns. */
  about: string;
}

const rule = (id: RuleId, log: readonly LogKind[], note: S17Id | null, about: string, builds: 'first' | 'every' = 'first'): PatchRule =>
  Object.freeze({ id, log: Object.freeze([...log]), note, builds, about });

/** §4.2, row by row. */
export const PATCH_RULES: readonly PatchRule[] = Object.freeze([
  rule('P1', ['climb', 'wall', 'texture'], 'patch.climb.1', 'Climbed a finished wall and walked on its top or crossed it (step 5: a white-model or root wall): next step of the climb ladder (§9.2) on all finished walls'),
  rule('P2', ['texture'], 'patch.texture', 'Climbed a white-model stretch: that stretch gets textures'),
  rule('P3', ['shortcut'], 'patch.shortcut', 'Took the same shortcut 3 times: sealed'),
  rule('P4', ['talk'], 'patch.lines', 'Talked to one person 10+ times in a day: they get 3 new lines'),
  rule('P5', ['talk'], 'patch.cut', 'A person had 0 interactions on 2 days in a row (day 3 on): they are cut and become a Husk (§7.4)'),
  rule('P6', ['hithusk'], 'patch.husk_speed', 'Hit or burned a Husk: Husks 10% faster (stacks to +30%)'),
  rule('P7', ['sleep'], 'patch.getup', 'Spent 60%+ of the day asleep in the base: TODO gets "Get up"'),
  rule('P8', ['door'], 'patch.door', 'Used the door tool: removes the door'),
  rule('P9', ['vault'], 'patch.vault', 'Entered a vault: vault windows shorter by 20%'),
  rule('P10', ['breakdoor'], 'patch.doors', 'Broke someone\'s house door: "Doors too weak"; owner trust −8'),
  rule('P11', ['truck'], 'patch.truck', 'Drove the truck into a wall: truck top speed −20%'),
  rule('P12', ['crash'], 'patch.stack', 'Crashed the game by stacking (§12 crash): max 50 items per cell, for this seed forever'),
  rule('P13', ['chain1'], 'patch.chain', 'Cut the lift chain: thick chain (§8.3)'),
  rule('P14', ['chain2'], 'patch.button', 'Cut the thick chain: the lift button removed, and re-removed at every build', 'every'),
  rule('P15', ['shaft'], 'patch.lid', 'Climbed the shaft: lid on the shaft top'),
  rule('P16', ['glass'], 'patch.glass', 'Broke the fire-axe glass: glass replaced'),
  rule('P17', ['rescue'], 'patch.restored', 'Rescued a Husk: roster change (§7.5)'),
  rule('P18', ['delete'], 'patch.deleted', 'Deleted a name with the delete tool: name removed everywhere'),
  rule('P19', ['sunset'], null, 'Sat on a wall top at sunset, no walking: nothing; day 3 on, a bench appears there and that spot is never patched again'),
  rule('P20', ['stack'], null, 'Stacked items toward a wall top (10+ on a cell): nothing; dusk line only'),
  rule('P21', ['ignored'], 'patch.retrain', 'S19.2: the dev gave up on a TODO the bot ignored: the bot is "retrained" (a note; nothing in the world changes)'),
  // S20, the set pieces (story/setPieces): each piece's fix, once a pass.
  rule('P22', ['setpiece'], 'patch.piece.doors', 'S20: took the right door: the second door goes'),
  rule('P23', ['setpiece'], 'patch.piece.button', 'S20: pressed the button 3+ times in a day: the button goes'),
  rule('P24', ['setpiece'], 'patch.piece.corridor', 'S20: walked the corridor loop three times: one ring edge sealed'),
  rule('P25', ['setpiece'], 'patch.piece.floatWall', 'S20: landed on the unfinished wall: it goes'),
  rule('P26', ['setpiece'], 'patch.piece.desk', "S20: reached the dev's desk and used it: the desk moves"),
]);

/** The tags a patch line may open with (S1). */
export const PATCH_TAGS = ['FIXED', 'ADDED', 'REMOVED', 'KNOWN', 'NEXT', 'EMPTIED', 'ERROR', 'RESTORED'] as const;
export type PatchTag = (typeof PATCH_TAGS)[number];

/** The tag a printed line opens with, or null (the `No changes.` line has none). */
export function tagOf(text: string): PatchTag | null {
  const first = text.split(' ', 1)[0];
  return (PATCH_TAGS as readonly string[]).includes(first) ? (first as PatchTag) : null;
}

/** `template` with each `{key}` of `fills` filled in; a key with no fill stays as it is. */
export function fill(template: string, fills: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(fills, k) ? String(fills[k]) : m));
}

/** A line a handler prints, with the ids of what it changed tonight (the 03:00 rule's list, §7.1). */
export interface PatchLine extends NoteLine {
  changed: readonly string[];
}

/** A line of S17 `id`, filled, for rule `rule`; `mine` when the player caused it (the slip's pink underline). */
export function patchLine(id: S17Id, fills: Readonly<Record<string, string | number>>, o: { rule?: RuleId; mine?: boolean; changed?: readonly string[] } = {}): PatchLine {
  const line: PatchLine = { id, text: fill(S17[id], fills), mine: o.mine ?? o.rule !== undefined, changed: o.changed ?? [] };
  if (o.rule !== undefined) line.rule = o.rule;
  return line;
}

/** What a handler reads at a build. */
export interface PatchCtx {
  readonly seed: number;
  readonly day: number;
  readonly build: 1 | 2 | 3;
  /** The log the rules read: build 1's since the last 21:00 build (the dev's day), build 2's and 3's since this night's 21:00. This pass only. */
  readonly span: readonly LogEntry[];
  /** The whole memory, for what came before (read only). */
  readonly dev: Readonly<DevSave>;
  /** This pass's notes of earlier builds, oldest first: how many times a rule has fired so far. */
  readonly notes: readonly PatchNote[];
  readonly stage: HumanityStage;
  /** The name a subject is printed as ({person}, {husk}). */
  nameOf(subject: string): string;
  /** What later stages hand their handlers (the roster, the bench spot, …). */
  readonly extra: Readonly<Record<string, unknown>>;
}

/** A rule's handler: the lines it prints at this build (none: it did not fire). */
export type PatchHandler = (ctx: PatchCtx) => readonly PatchLine[];

/** The window's entries of kind `k`. */
const ofKind = (ctx: PatchCtx, k: LogKind): LogEntry[] => ctx.span.filter((e) => e.kind === k);
/** The lines rule `id` printed in the notes before this build. */
const firedBefore = (ctx: PatchCtx, id: RuleId): number => ctx.notes.reduce((s, n) => s + n.lines.filter((l) => l.rule === id).length, 0);
/** The subjects of `entries`, each once, in order. */
const subjects = (entries: readonly LogEntry[]): string[] => [...new Set(entries.flatMap((e) => (e.subject === undefined ? [] : [e.subject])))];
/** One line when any entry of kind `k` is in the window. */
const onAny = (k: LogKind, id: S17Id, rule: RuleId, changed: (e: LogEntry[]) => string[]): PatchHandler => (ctx) => {
  const es = ofKind(ctx, k);
  return es.length > 0 ? [patchLine(id, {}, { rule, changed: changed(es) })] : [];
};

/** S20: the presses in a day that get the button removed. */
export const BUTTON_PRESSES = 3;
/** A set piece's fix (S20): once a pass, when `fires` holds for the piece's `setpiece` entries in the window. */
const onPiece = (piece: string, fires: (es: LogEntry[]) => boolean, id: S17Id, rule: RuleId): PatchHandler => (ctx) => {
  const es = ofKind(ctx, 'setpiece').filter((e) => e.subject === piece);
  return firedBefore(ctx, rule) === 0 && es.length > 0 && fires(es) ? [patchLine(id, {}, { rule, changed: [`piece:${piece}`] })] : [];
};

/** The steps of the climb ladder (§9.3): five fixes, one a day at most. */
export const LADDER_STEPS = 5;
/** Husks get 10% faster per P6, to +30%: three fixes at most. */
export const HUSK_SPEED_STEPS = 3;

/**
 * The default handlers: every rule whose note the log alone decides. P5 (who is cut needs the roster), P19 and P20
 * (no note) have none here; their stages set theirs.
 */
export const DEFAULT_HANDLERS: Readonly<Partial<Record<RuleId, PatchHandler>>> = Object.freeze({
  P1: (ctx) => {
    // Steps 1 to 4: a finished wall's top walked or crossed. Step 5 (§9.3: "Climb a white-model wall or a root wall",
    // where Kit's step-4 line sends you): a white or root face climbed, or a white top reached (beta 15a).
    const step = firedBefore(ctx, 'P1') + 1;
    const es = step < LADDER_STEPS ? ofKind(ctx, 'climb')
      : [...ofKind(ctx, 'wall').filter((e) => e.subject === 'white' || e.subject === 'root'), ...ofKind(ctx, 'texture')];
    if (es.length === 0 || step > LADDER_STEPS) return [];
    return [patchLine(`patch.climb.${step}` as S17Id, {}, { rule: 'P1', changed: [`ladder.${step}`, ...subjects(es).map((s) => `wall:${s}`)] })];
  },
  P2: (ctx) => {
    const byZone = new Map<string, string[]>();
    for (const e of ofKind(ctx, 'texture')) {
      const zone = e.place ?? e.subject ?? '?';
      byZone.set(zone, [...(byZone.get(zone) ?? []), ...(e.subject === undefined ? [] : [e.subject])]);
    }
    return [...byZone].map(([zone, stretches]) =>
      patchLine('patch.texture', { zone }, { rule: 'P2', changed: [...new Set(stretches)].flatMap((s) => [`wall:${s}`, `texture:${s}`]) }));
  },
  P3: (ctx) => {
    const es = ofKind(ctx, 'shortcut');
    return Object.entries(bySubject(es, 'shortcut')).filter(([, n]) => n >= SHORTCUT_SEALS).map(([s]) => {
      const last = es.filter((e) => e.subject === s).pop()!;
      return patchLine('patch.shortcut', { zone: last.place ?? '?' }, { rule: 'P3', changed: [`shortcut:${s}`] });
    });
  },
  P4: (ctx) => Object.entries(bySubject(ctx.span, 'talk')).filter(([, n]) => n >= TALK_MANY).map(([id, n]) =>
    patchLine('patch.lines', { person: ctx.nameOf(id), n }, { rule: 'P4', changed: [`lines:${id}`] })),
  P6: (ctx) => (ofKind(ctx, 'hithusk').length > 0 && firedBefore(ctx, 'P6') < HUSK_SPEED_STEPS
    ? [patchLine('patch.husk_speed', {}, { rule: 'P6', changed: ['husk_speed'] })] : []),
  P7: (ctx) => (sleptMost(ctx.span) ? [patchLine('patch.getup', {}, { rule: 'P7', changed: ['todo.getup'] })] : []),
  P8: onAny('door', 'patch.door', 'P8', (es) => subjects(es).map((s) => `door:${s}`)),
  P9: onAny('vault', 'patch.vault', 'P9', () => ['vault']),
  P10: onAny('breakdoor', 'patch.doors', 'P10', () => ['doors']),
  P11: onAny('truck', 'patch.truck', 'P11', () => ['truck']),
  P21: onAny('ignored', 'patch.retrain', 'P21', () => ['retrain']),
  P22: onPiece('doors', (es) => es.some((e) => e.place === 'right'), 'patch.piece.doors', 'P22'),
  P23: onPiece('button', (es) => es.filter((e) => e.place === 'press').length >= BUTTON_PRESSES, 'patch.piece.button', 'P23'),
  P24: onPiece('corridor', (es) => es.some((e) => e.place === 'lap3'), 'patch.piece.corridor', 'P24'),
  P25: onPiece('floatWall', (es) => es.some((e) => e.place === 'landed'), 'patch.piece.floatWall', 'P25'),
  P26: onPiece('desk', (es) => es.some((e) => e.place === 'desk'), 'patch.piece.desk', 'P26'),
  // Not Responding ends the pass the crash is logged in (Back to day 1), so the fix prints at the next pass's first
  // build: a crash in the span, or in the pass just before this one (beta 15a). The cap itself is climbKept's.
  P12: (ctx) => ((ofKind(ctx, 'crash').length > 0 || ctx.dev.log.some((e) => e.kind === 'crash' && e.p === ctx.dev.pass - 1)) && firedBefore(ctx, 'P12') === 0
    ? [patchLine('patch.stack', {}, { rule: 'P12', changed: ['stack'] })] : []),
  P13: onAny('chain1', 'patch.chain', 'P13', () => ['chain']),
  P14: (ctx) => {
    const cut = ctx.build === 1 && ofKind(ctx, 'chain2').length > 0, before = firedBefore(ctx, 'P14') > 0;
    if (!cut && !before) return [];
    return [patchLine(before ? 'patch.button.again' : 'patch.button', {}, { rule: 'P14', mine: cut, changed: ['button'] })];
  },
  P15: onAny('shaft', 'patch.lid', 'P15', () => ['lid']),
  P16: onAny('glass', 'patch.glass', 'P16', () => ['glass']),
  P17: (ctx) => ofKind(ctx, 'rescue').filter((e) => e.subject !== undefined).map((e) =>
    patchLine(e.place === 'reserve' ? 'patch.restored.reserve' : 'patch.restored', { husk: ctx.nameOf(e.subject!) }, { rule: 'P17', changed: [`restored:${e.subject}`] })),
  P18: (ctx) => subjects(ofKind(ctx, 'delete')).map((s) =>
    patchLine('patch.deleted', { husk: ctx.nameOf(s) }, { rule: 'P18', changed: [`deleted:${s}`] })),
} satisfies Partial<Record<RuleId, PatchHandler>>);

/** The registry later stages fill: rule id → handler. A new one holds the default handlers. */
export class PatchRegistry {
  private readonly handlers = new Map<RuleId, PatchHandler>();

  constructor(defaults = true) {
    if (defaults) for (const [id, h] of Object.entries(DEFAULT_HANDLERS)) this.handlers.set(id as RuleId, h);
  }

  /** Rule `id`'s handler from now on; null takes it away (the rule then prints nothing). */
  set(id: RuleId, handler: PatchHandler | null): void {
    if (handler) this.handlers.set(id, handler);
    else this.handlers.delete(id);
  }

  get(id: RuleId): PatchHandler | undefined {
    return this.handlers.get(id);
  }
}

/** The log kinds that count as having climbed something today: with none, the pink stretch is a known issue (§3.2). */
export const CLIMBED: readonly LogKind[] = Object.freeze(['wall', 'climb', 'texture', 'shaft']);

/** A subject's printed name: a person's (or a cut one's) name from the cast, else the subject with a capital (remy: Remy). */
export function defaultNameOf(subject: string): string {
  if (CAST.some((c) => c.id === subject)) return npcDef(subject as NpcId).name;
  return subject.charAt(0).toUpperCase() + subject.slice(1);
}

/** The zone whose outer stretch flickers pink this run, when the world (stage 08) names none: one per seed. */
export function defaultPinkZone(seed: number): string {
  return rngFor(seed, 'pink.stretch').pick(SECTORS).name;
}

export interface BuildOpts {
  seed: number;
  day: number;
  build: 1 | 2 | 3;
  registry: PatchRegistry;
  stage?: HumanityStage;
  nameOf?: (subject: string) => string;
  /** The pink stretch's zone (stage 08's world), else defaultPinkZone. */
  pinkZone?: string;
  /** The NEXT line goes last (night 6's first build by default; stage 12 may move it when 21:00 has no build). */
  next?: boolean;
  extra?: Readonly<Record<string, unknown>>;
}

/** The night of the demo deadline's warning (§4.1, §11): its first build's notes end with NEXT. */
export const NEXT_NIGHT = 6;

/**
 * Build `o.build` of day `o.day`'s night over `d` (not changed): each rule's handler in table order (at builds 2 and 3
 * only the rules that run at every build), then the pink stretch's line (build 1, nothing climbed in the window), then
 * `KNOWN` last, or `NEXT` after it on night 6's first build. A build that prints nothing is `No changes.` alone. With the
 * note, the ids of everything its lines changed, for the tonight set.
 */
export function runBuild(d: DevSave, o: BuildOpts): { note: PatchNote; changed: string[] } {
  const { day, build } = o;
  const from = build === 1 ? buildTime(day - 1, 1) : buildTime(day, 1);
  const span = entriesBetween(d, from, buildTime(day, build));
  const ctx: PatchCtx = {
    seed: o.seed, day, build, span, dev: d, stage: o.stage ?? 'b', nameOf: o.nameOf ?? defaultNameOf, extra: o.extra ?? {},
    notes: d.notes.filter((n) => buildTime(n.day, n.build) < buildTime(day, build)),
  };
  const lines: PatchLine[] = [];
  for (const r of PATCH_RULES) {
    if (build !== 1 && r.builds !== 'every') continue;
    const h = o.registry.get(r.id);
    if (h) lines.push(...h(ctx));
  }
  if (build === 1 && !span.some((e) => CLIMBED.includes(e.kind))) {
    lines.push(patchLine('patch.pink', { zone: o.pinkZone ?? defaultPinkZone(o.seed) }, { changed: ['pink'] }));
  }
  const next = o.next ?? (day === NEXT_NIGHT && build === 1);
  if (lines.length > 0) lines.push(patchLine('patch.known', {}));
  if (next) lines.push(patchLine('patch.next7', {}));
  if (lines.length === 0) lines.push(patchLine('patch.empty', {}));
  const changed = [...new Set(lines.flatMap((l) => l.changed))];
  const noteLines = lines.map((l): NoteLine => (l.rule === undefined ? { id: l.id, text: l.text, mine: l.mine } : { id: l.id, text: l.text, mine: l.mine, rule: l.rule }));
  return { note: { day, build, lines: noteLines }, changed };
}

/**
 * Stores a build's note in `d`: in place of one of the same day and build (the day played again after a rollback), else
 * in time order, keeping the newest MAX_NOTES; and the tonight set: build 1 starts the night's, builds 2 and 3 add to it.
 */
export function recordBuild(d: DevSave, note: PatchNote, changed: readonly string[]): void {
  const at = buildTime(note.day, note.build);
  d.notes = [...d.notes.filter((n) => buildTime(n.day, n.build) !== at), note].sort((a, b) => buildTime(a.day, a.build) - buildTime(b.day, b.build));
  if (d.notes.length > MAX_NOTES) d.notes = d.notes.slice(d.notes.length - MAX_NOTES);
  const t = d.tonight;
  d.tonight = note.build !== 1 && t?.day === note.day ? { day: note.day, ids: [...new Set([...t.ids, ...changed])] } : { day: note.day, ids: [...changed] };
}

/** The header of a note: `Patch 0.{day}.{build}`. */
export function noteHeader(note: Pick<PatchNote, 'day' | 'build'>): string {
  return fill(S17['patch.header'], { day: note.day, build: note.build });
}

/** What the dev changed in night `day`'s builds so far: the ids the 03:00 rule (§7.1) breaks from 03:00 to 05:00. */
export function patchedTonight(d: Pick<DevSave, 'tonight'>, day: number): readonly string[] {
  return d.tonight?.day === day ? d.tonight.ids : [];
}

/** Whether `tp` is in the 03:00 rule's window: night, from the third build (03:00) to the dawn (05:00). */
export function inThreeAm(tp: TimePoint): boolean {
  return tp.phase === 'night' && tp.t >= CONFIG.WAVE_TIMES[2];
}

/** How many lines rule `id` has printed this pass: how far its fix has gone (P1's ladder step, P6's +10%s). */
export function timesFired(d: Pick<DevSave, 'notes'>, id: RuleId): number {
  return d.notes.reduce((s, n) => s + n.lines.filter((l) => l.rule === id).length, 0);
}
