import type { TimePoint } from '../core/clock';
import { rescuedFlag } from '../people/husks';
import { ROSTER_START, type RosterSave } from '../people/roster';
import { type DevSave, todayEvents } from './devlog';
import { humanityOf } from './humanity';
import type { EndingId } from './ids';
import { ladderStep } from './ladder';
import { AXED_BASE_SHARE, AXED_DAYS, STRIKE_NEED, inBaseShare, lastMode, strikers } from './lastNights';
import { cutStillHas, pickedChoice } from './nightSix';
import { TRACKER as T } from './script/routes';
import type { StorySave } from './state';
import { sunsetRun } from './sunset';

export interface RouteFacts {
  tp: TimePoint;
  dev: DevSave;
  story: StorySave;
  flags: Readonly<Record<string, number>>;
  roster: RosterSave;
  pages: readonly boolean[];
  begun: boolean;
}

export interface RouteStatus {
  day: number;
  /** A hard lock for this week. Others can still require preparation or a particular time. */
  blocked: Partial<Record<EndingId, string>>;
  later: EndingId[];
  counts: Partial<Record<EndingId, string>>;
}

export function routeProgress({ tp, dev, story, flags, roster, pages, begun }: RouteFacts): RouteStatus {
  const { day, phase } = tp;
  const h = humanityOf(dev), choice = pickedChoice(flags);
  const advance = phase === 'night' || phase === 'dawn';
  const current = todayEvents(dev, day);
  const blocked: RouteStatus['blocked'] = {};
  const later: EndingId[] = [];
  const first = todayEvents(dev, 1).find((e) => e.kind === 'sunset' && e.place === 'top')?.subject;
  const dusk = current.some((e) => e.kind === 'sunset');
  const due = advance || dusk ? day : day - 1;
  const streak = first ? sunsetRun(dev, due, first) : 0;
  if (streak < due || current.some((e) => e.kind === 'climb')) blocked.sunset = T.missed;
  if (story.climbKept.stackCap) blocked.crash = T.cap;
  if (h.knows) blocked.swap = T.known;
  else if (day >= 7) blocked.swap = T.again;
  if (begun || day > 1) blocked.idle = T.again;
  if (story.grey.sat) blocked.first = T.again;
  if (day < 5) later.push('swap');
  if (day < 7) later.push('bin', 'ship');
  if (day < 6) later.push('coop', 'all');
  if (lastMode(flags) !== 'release') blocked.bin = T.other;
  if (choice || day > 6) {
    if (choice !== 'all') blocked.all = choice ? T.other : T.again;
    if (choice !== 'coop') blocked.coop = choice ? T.other : T.again;
  }
  if (roster.cuts.length || roster.deleted.length || story.tool.deleted.length) blocked.all = T.lost;
  const supporters = strikers(flags, roster, day).length;
  // Cut residents can still be brought back before the last invitation window.
  if (ROSTER_START.filter((id) => !roster.deleted.includes(id)).length < STRIKE_NEED ||
    (day === 7 && phase !== 'day' && supporters < STRIKE_NEED)) blocked.strike = T.again;
  if (h.knows) blocked.scare = T.known;
  else if (h.n >= 10) later.push('scare');
  let quiet = 0;
  for (let n = advance ? day : day - 1; n > 0 && quiet < AXED_DAYS; n--) {
    if ((inBaseShare(dev, n) ?? 0) < AXED_BASE_SHARE || todayEvents(dev, n).some((e) => e.kind === 'todo')) break;
    quiet++;
  }
  if (!advance && current.some((e) => e.kind === 'todo')) quiet = 0;
  if (quiet + 7 - day + (!advance && !current.some((e) => e.kind === 'todo') ? 1 : 0) < AXED_DAYS) blocked.axed = T.again;
  const fixes = ladderStep(dev);
  if (fixes + Math.max(0, 7 - day - Number(advance)) < 5 || story.climbKept.nowallPass === dev.pass) blocked.nowall = T.again;
  const left = cutStillHas(roster, Object.hasOwn(flags, rescuedFlag('you')));
  return { day, blocked, later, counts: {
    nowall: `${fixes}/5`, sunset: `${streak}/7`, crash: `${Math.max(0, ...story.climb.stacks.map((s) => s.n))}/50`,
    write: `${pages.filter(Boolean).length + Number(story.lift.door)}/7`, first: `${story.grey.seen.length}/5`,
    all: `${Math.max(0, 10 - left)}/10`, coop: `${h.n}/15`, strike: `${supporters}/${STRIKE_NEED}`,
    clear: `${story.tool.deleted.length}/10`, axed: `${quiet}/${AXED_DAYS}`,
  } };
}
