import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { PHASE_START, absOf, appendEntry, buildTime, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import {
  canLeave, isTooSoon, messageReplies, messagesLeft, pinnedMessages, replyAt, replyOf, slips, stageNow, tooSoonAt, tooSoonDue,
} from '../../src/story/messages';
import { MESSAGES } from '../../src/story/script/s8';

// Beta stage 04 (cast), task 8: the board's messages, the dev's replies and Too Soon (beta spec §5, §12, S8).

const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
const leave = (d: DevSave, tp: TimePoint, id: string, stage: string): void => void appendEntry(d, entryAt(d, tp, 'message', id, stage));

describe('leaving one', () => {
  test('five slips in order; one a day', () => {
    expect(slips().map((s) => s.text)).toEqual(["I'm human.", 'Let me out.', 'Who are you?', 'Why are there walls?', 'Thank you.']);
    const d = newDev();
    expect(canLeave(d, 1)).toBe(true);
    leave(d, at(1, 'day', 100), 'who', 'b');
    expect(canLeave(d, 1)).toBe(false);
    expect(canLeave(d, 2)).toBe(true);
    expect(messagesLeft(d)).toEqual([{ id: 'who', day: 1, at: absOf(1, 100), stage: 'b' }]);
    expect(stageNow(d)).toBe('b');
  });

  test('the reply by the stage it was read at; Too Soon for the two with none', () => {
    expect(replyOf({ id: 'who', stage: 'b' })).toBe('Who wrote this? Debug message?');
    expect(replyOf({ id: 'human', stage: 's' })).toBe('…I knew it.');
    expect([isTooSoon({ id: 'human', stage: 'o' }), isTooSoon({ id: 'out', stage: 'b' })]).toEqual([true, true]);
    expect([isTooSoon({ id: 'human', stage: 's' }), isTooSoon({ id: 'who', stage: 'b' })]).toEqual([false, false]);
  });
});

describe('when', () => {
  test('the reply is up from the dusk of its day, or at once when left later', () => {
    const d = newDev();
    leave(d, at(2, 'day', 100), 'walls', 's');
    const [m] = messagesLeft(d);
    expect(replyAt(m)).toBe(absOf(2, PHASE_START.dusk));
    expect(pinnedMessages(d, absOf(2, 200))).toEqual([{ day: 2, text: MESSAGES.walls, reply: null }]);
    expect(pinnedMessages(d, absOf(2, PHASE_START.dusk))).toEqual([{ day: 2, text: MESSAGES.walls, reply: "Because without walls there's no game. I think." }]);
    const late = newDev();
    leave(late, at(2, 'night', 10), 'thanks', 'k');
    expect(replyAt(messagesLeft(late)[0])).toBe(absOf(2, PHASE_START.night + 10));
  });

  test('Too Soon comes at the first 21:00 after it', () => {
    const d = newDev();
    leave(d, at(2, 'day', 100), 'out', 'b');
    const [m] = messagesLeft(d);
    expect(tooSoonAt(m)).toBe(buildTime(2, 1));
    expect(tooSoonDue(d, buildTime(2, 1) - 1, buildTime(2, 1))).toEqual(m);
    expect(tooSoonDue(d, buildTime(2, 1), buildTime(2, 1) + 5)).toBeNull();
    const after = newDev();
    leave(after, at(2, 'night', 100), 'human', 'o');
    expect(tooSoonAt(messagesLeft(after)[0])).toBe(buildTime(3, 1));
  });

  test('pinned newest first, at most four', () => {
    const d = newDev();
    for (const day of [1, 2, 3, 4, 5]) leave(d, at(day, 'day', 50), 'who', 'b');
    expect(pinnedMessages(d, absOf(6, 0)).map((p) => p.day)).toEqual([5, 4, 3, 2]);
  });
});

test('messageReplies: the replies due in a span, at dusk or at the leaving after it; none for Too Soon', () => {
  const d = newDev();
  appendEntry(d, entryAt(d, { day: 2, phase: 'day', t: 50 }, 'message', 'who', 'b'));
  appendEntry(d, entryAt(d, { day: 3, phase: 'day', t: 50 }, 'message', 'out', 'b'));
  const dusk2 = absOf(2, PHASE_START.dusk);
  expect(messageReplies(d, dusk2 - 1, dusk2).map((r) => [r.message.id, r.reply])).toEqual([['who', 'Who wrote this? Debug message?']]);
  expect(messageReplies(d, dusk2, absOf(4, 0))).toEqual([]); // "Let me out." at stage b is Too Soon
});
