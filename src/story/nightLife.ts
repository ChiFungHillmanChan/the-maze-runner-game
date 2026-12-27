// The dev's own night, aloud (S19.3; owner 2026-12-05: "at night, we can let dev talks like how he talks to human like
// (finally rest), wait bot havent sleep … and talk like fixing XXX, YYY"). After the 21:00 build call the dev is home
// and talks like a tired person: rest, then — if the bot has not gone to sleep — noticing it is still up, and still up
// at 01:00, and up all night at dawn. A sleep jumps the night, so the good night is said on the morning after (the
// narrator offers it on that wake). And as each build runs, what it is fixing: one line
// per patch rule in the build's notes, the bot's own doing first. Each night line is said once a night, read back from
// the dev log, and none is said twice in a game (story/heard). Pure.

import { tpAt } from '../core/hours';
import type { TimePoint } from '../core/clock';
import { absOf, ctOf, type DevSave, type PatchNote } from './devlog';
import { liveLine } from './liveIds';
import { saidOnDay, type Want } from './liveLines';
import type { HeardView } from './heard';
import type { HumanityStage } from './humanity';
import type { DevLine } from './devLines';
import { FIX_LINES } from './script/s19live';
import { chaseAsked } from './todos';

/** When each night line may come, on the night of its day (clock times). */
export const NIGHT_AT = { rest: '21:00', notAsleep: '22:30', stillUp: '01:00', dawnUp: '05:30' } as const;
/** Until when `stillUp` may come: its lines name the small hours, and a catch wakes the player at 05:00. */
const SMALL_HOURS = '03:00';
/** The most fix lines one build says. */
export const FIX_MAX = 3;

const at = (day: number, hhmm: string): number => absOf(day, ctOf(tpAt(day, hhmm)));

/** The night line due at `tp`, if any. The bot awake at `tp` (a sleep would have jumped the night). */
export function nightWant(tp: TimePoint, dev: DevSave): Want | null {
  const now = absOf(tp.day, ctOf(tp)), day = tp.day;
  if (now < at(day, NIGHT_AT.rest)) return null;
  const said = (id: string): boolean => saidOnDay(dev, `nightlife.${id}.`, day);
  // Sent out to be chased, the bot is not asked why it is not in bed (blind play, 2026-12-27).
  if (chaseAsked(dev, tp) && now >= at(day, NIGHT_AT.notAsleep)) return null;
  if (now >= at(day, NIGHT_AT.dawnUp)) return said('dawnUp') ? null : { kind: 'night', id: 'dawnUp' };
  if (now >= at(day, NIGHT_AT.stillUp)) return said('stillUp') || now >= at(day, SMALL_HOURS) ? null : { kind: 'night', id: 'stillUp' };
  if (now >= at(day, NIGHT_AT.notAsleep)) return said('notAsleep') ? null : { kind: 'night', id: 'notAsleep' };
  return said('rest') ? null : { kind: 'night', id: 'rest' };
}

/** A build's fix lines: one per patch rule in its notes not heard yet, the bot's own lines' rules first, FIX_MAX at most. */
export function fixLines(note: PatchNote, stage: HumanityStage, heard: HeardView): DevLine[] {
  const rules: string[] = [];
  const lines = [...note.lines].sort((a, b) => Number(b.mine) - Number(a.mine));
  for (const l of lines) if (l.rule && FIX_LINES[l.rule] && !rules.includes(l.rule)) rules.push(l.rule);
  return rules.map((r): DevLine => ({ id: `fix.${r}`, text: liveLine(FIX_LINES[r]!, stage), fills: {}, glyph: 'editor', stage }))
    .filter((l) => !heard.has(l.text)).slice(0, FIX_MAX);
}
