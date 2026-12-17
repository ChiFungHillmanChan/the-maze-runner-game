import { PHASE_START, absOf, buildTime, logRev, type DevSave, type LogEntry } from './devlog';
import { humanityOf, type HumanityStage } from './humanity';
import { MESSAGE_IDS, MESSAGES, REPLIES, type MessageId } from './script/s8';
import { plainLine } from './script/s9';

// The board's messages (beta spec §5, S8): one of five slips a day, logged as a `message` with the slip's id and, as
// its place, the Humanity stage the dev reads it at (the stage when it was left). The dev's reply (S8.2, by that stage)
// is stuck under it from that day's dusk on (at once if it is left at dusk or later). "I'm human." or "Let me out."
// with no reply at that stage (Humanity under 10) is Too Soon instead: the ending comes at the next 21:00 (§12). Pure.

export interface LeftMessage {
  id: MessageId;
  day: number;
  /** When, in absOf seconds. */
  at: number;
  /** The stage the dev reads it at. */
  stage: HumanityStage;
}

const STAGES: readonly HumanityStage[] = ['b', 'o', 's', 'k'];
const isMessage = (s: string | undefined): s is MessageId => (MESSAGE_IDS as readonly (string | undefined)[]).includes(s);

/** Every message left this pass, oldest first. */
export function messagesLeft(d: DevSave): readonly LeftMessage[] {
  // Read twice a frame (the cast's step): kept until the log changes (devlog's logRev), its length or the pass does.
  const rev = logRev(d.log), kept = messagesKept.get(d.log);
  if (kept && kept.rev === rev && kept.length === d.log.length && kept.pass === d.pass) return kept.value;
  const value: readonly LeftMessage[] = Object.freeze(messagesWalk(d));
  messagesKept.set(d.log, { rev, length: d.log.length, pass: d.pass, value });
  return value;
}

const messagesKept = new WeakMap<readonly LogEntry[], { rev: number; length: number; pass: number; value: readonly LeftMessage[] }>();

function messagesWalk(d: DevSave): LeftMessage[] {
  return d.log.flatMap((e): LeftMessage[] => {
    if (e.p !== d.pass || e.kind !== 'message' || !isMessage(e.subject)) return [];
    const stage = (STAGES as readonly string[]).includes(e.place ?? '') ? (e.place as HumanityStage) : 'b';
    return [{ id: e.subject, day: e.day, at: absOf(e.day, e.tp), stage }];
  });
}

/** Whether a slip can be left on `day`: one a day. */
export function canLeave(d: DevSave, day: number): boolean {
  return !messagesLeft(d).some((m) => m.day === day);
}

/** The stage a message left now is read at: the dev's stage as the log stands. */
export function stageNow(d: DevSave): HumanityStage {
  return humanityOf(d).stage;
}

/** The dev's reply to `m` (S8.2), or null: Too Soon. */
export function replyOf(m: Pick<LeftMessage, 'id' | 'stage'>): string | null {
  return REPLIES[m.id][m.stage];
}

/** Whether `m` is Too Soon: "I'm human." or "Let me out." with no reply at its stage. */
export function isTooSoon(m: Pick<LeftMessage, 'id' | 'stage'>): boolean {
  return (m.id === 'human' || m.id === 'out') && replyOf(m) === null;
}

/** When the reply to `m` is up (absOf seconds): its day's dusk, or at once if it was left later. */
export function replyAt(m: LeftMessage): number {
  return Math.max(m.at, absOf(m.day, PHASE_START.dusk));
}

/** When Too Soon `m` ends the run: the first 21:00 build after it was left. */
export function tooSoonAt(m: LeftMessage): number {
  const same = buildTime(m.day, 1);
  return m.at < same ? same : buildTime(m.day + 1, 1);
}

/** The Too Soon message whose 21:00 falls in (from, to], or null. */
export function tooSoonDue(d: DevSave, from: number, to: number): LeftMessage | null {
  return messagesLeft(d).find((m) => isTooSoon(m) && tooSoonAt(m) > from && tooSoonAt(m) <= to) ?? null;
}

/**
 * The replies that come due in (`from`, `to`] (absOf seconds), oldest first: what the dev says at dusk to the messages
 * left (stage 03's caption reads it; the board pins the same reply). Too Soon's messages have none.
 */
export function messageReplies(d: DevSave, from: number, to: number): { message: LeftMessage; reply: string }[] {
  return messagesLeft(d).flatMap((m) => {
    const reply = replyOf(m), at = replyAt(m);
    return reply !== null && at > from && at <= to ? [{ message: m, reply }] : [];
  });
}

export interface MessageSlip {
  id: MessageId;
  text: string;
}

/** The five slips, in the board's order. */
export function slips(): MessageSlip[] {
  return MESSAGE_IDS.map((id) => ({ id, text: MESSAGES[id] }));
}

const plainOrNull = (s: string | null): string | null => (s === null ? null : plainLine(s));

export interface PinnedMessage {
  day: number;
  text: string;
  /** The dev's reply stuck under it, once up; null before, or for Too Soon. */
  reply: string | null;
}

/** The messages pinned on the Message tab at `now`, newest first, each with the reply once it is up (at most `max`). */
export function pinnedMessages(d: DevSave, now: number, max = 4): PinnedMessage[] {
  return messagesLeft(d).filter((m) => m.at <= now).reverse().slice(0, max).map((m) => ({
    day: m.day, text: MESSAGES[m.id], reply: now >= replyAt(m) ? plainOrNull(replyOf(m)) : null,
  }));
}
