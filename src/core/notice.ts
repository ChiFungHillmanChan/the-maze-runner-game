import type { KV } from './save';

// The content notice (spec 10.6): before the title, once per browser, a notice declares the game's violence and
// suicide content. Whether it has been seen sits under a key of its own, never part of a save or an export.

export const NOTICE_KEY = 'shiftwall.notice.v1';

/** Whether this browser has seen the content notice: false with no storage, or when reading it throws. */
export function noticeSeen(kv: KV | null): boolean {
  try {
    return kv?.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Marks it seen ('1'); never throws. With storage blocked it is not kept, so the notice shows on the next load. */
export function markNoticeSeen(kv: KV | null): void {
  try {
    kv?.setItem(NOTICE_KEY, '1');
  } catch {
    // Blocked or full: nothing is kept.
  }
}

/** Whether the notice comes before the title: not yet seen, and not a harness page. */
export function noticeFirst(seen: boolean, harness: boolean): boolean {
  return !seen && !harness;
}
