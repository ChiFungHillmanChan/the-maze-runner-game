import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { npcDef, type NpcId } from '../people/cast';
import { HUSK_OWNERS } from '../people/husks';
import { ROSTER_START } from '../people/roster';
import type { DevSave } from './devlog';
import { humanityOf } from './humanity';
import { huskName } from './huskNames';
import { cleanName, tidyName } from './names';
import { inThreeAm } from './patches';
import { BACKGROUND_MAX } from './lift';

// The script terminal and the console in `_cut/`'s heart room (beta spec §10.3, §10.4, §17.6, §17.7; script S13). The
// terminal is the only place you type: a name and one line of background, with all six script pages. The console
// beside it takes no input but from 03:00 to 05:00, while the dev sleeps; from day 5 with Humanity 14 or less it then
// offers Take over (Swap). Once the dev knows you are human it is locked for good. Pure.

/** The script pages the terminal needs: the six of the build (page 7 is the one it prints). */
export const PAGES_NEEDED = CONFIG.PAGES;

/** What the terminal says to a name and a line (S13): its reply's id, and the written name and line on success. */
export type TerminalReply =
  | { id: 'term.locked'; found: number }
  | { id: 'term.empty' | 'term.taken' | 'term.cut' }
  | { id: 'term.ok' | 'term.rude'; name: string; line: string };

/** A few words the dev will not change his mind about (S13 term.rude). Lower case, matched as whole words. */
const RUDE: readonly string[] = Object.freeze([
  'fuck', 'fucker', 'fucking', 'shit', 'shitty', 'cunt', 'bitch', 'bastard', 'asshole', 'arse', 'arsehole', 'dick', 'dickhead',
  'cock', 'piss', 'prick', 'twat', 'wank', 'wanker', 'bollocks', 'crap', 'damn', 'slut', 'whore',
]);

/** Whether `text` has one of the RUDE words in it, as a word or the start of one. */
export function rude(text: string): boolean {
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.some((w) => RUDE.some((r) => w === r || (r.length >= 4 && w.startsWith(r))));
}

/** The ten people's names (the roster's start): "Name already in use." */
const TAKEN: ReadonlySet<string> = new Set(ROSTER_START.map((id) => npcDef(id).name.toLowerCase()));

/** The names `_cut/` holds: the ten Husks' (Remy among them) and each person cut this run. */
export function cutNames(extra: readonly NpcId[]): ReadonlySet<string> {
  return new Set([...HUSK_OWNERS.map((o) => huskName(o)), ...extra.map((id) => npcDef(id).name)].map((n) => n.toLowerCase()));
}

/** What the run reads to answer: the pages held (the first six count), and the people cut this run. */
export interface TerminalCtx {
  readonly pages: readonly boolean[];
  readonly extra: readonly NpcId[];
}

/** How many of the six pages are held. */
export const pagesFound = (pages: readonly boolean[]): number => pages.slice(0, PAGES_NEEDED).filter(Boolean).length;

/**
 * The terminal's answer to `rawName` and `rawLine` (§10.3, S13): locked without all six pages; a name it cannot take
 * (empty, or not a name: `term.empty`); one of the ten's (`term.taken`); one of `_cut/`'s (`term.cut`, which tells you
 * they are down here); a rude name or line (`term.rude`: the dev's sigh, and it is written anyway); else `term.ok`.
 */
export function terminalReply(rawName: string, rawLine: string, ctx: TerminalCtx): TerminalReply {
  const found = pagesFound(ctx.pages);
  if (found < PAGES_NEEDED) return { id: 'term.locked', found };
  const name = cleanName(rawName);
  if (name === null) return { id: 'term.empty' };
  const key = name.toLowerCase();
  if (TAKEN.has(key)) return { id: 'term.taken' };
  if (cutNames(ctx.extra).has(key)) return { id: 'term.cut' };
  const line = tidyName(rawLine).slice(0, BACKGROUND_MAX);
  return { id: rude(name) || rude(line) ? 'term.rude' : 'term.ok', name, line };
}

// ---- the console ----

/** What the console shows (S13): locked by day; open from 03:00 to 05:00; locked for good once the dev knows; too late after 05:00. */
export type ConsoleView = 'console.locked' | 'console.open' | 'console.knows' | 'console.toolate';

/** Take over's needs (§12.2 Swap): day 5 or later, and Humanity 14 or less. */
export const SWAP = Object.freeze({ fromDay: 5, maxHumanity: 14 });

/**
 * The console at `tp` (§10.4): `console.knows` once the dev knows you are human, whatever the hour; open from 03:00 to
 * 05:00; `console.toolate` in that night's dawn (it was open, and 05:00 has gone); else locked.
 */
export function consoleView(tp: TimePoint, dev: Pick<DevSave, 'base' | 'log'>): ConsoleView {
  if (humanityOf(dev).knows) return 'console.knows';
  if (inThreeAm(tp)) return 'console.open';
  return tp.phase === 'dawn' ? 'console.toolate' : 'console.locked';
}

/** Whether the open console offers Take over (§10.4): day 5 or later and Humanity 14 or less. */
export function takeOverOffered(tp: TimePoint, dev: Pick<DevSave, 'base' | 'log'>): boolean {
  return consoleView(tp, dev) === 'console.open' && tp.day >= SWAP.fromDay && humanityOf(dev).n <= SWAP.maxHumanity;
}
