// The live lines' ids (S19, story/script/s19live): how a line said is named in the dev log's `said` entries, and read
// back (devLines lineTemplate: the journal's Log tab). A pool's line is `<slot>.<i>`, as S3/S4's pools are, so pickPool's
// memory works on them:
//   live.<trigger>.<tier>.<i>      a reaction (tier 1, 2 or 3)
//   prompt.<rung>.<todo>.<i>       a TODO's prompt or ladder rung (`todo` is the TodoId's key: 1a, getup, check)
//   prompt.request.<todo>          the Knows stage's request
//   nightlife.<id>.<i>             the dev's own night
//   fix.<rule>                     a build's fix line (P1–P21)
//   doubt.<i>                      the dev questioning itself
// Pure.

import type { HumanityStage } from './humanity';
import type { TodoId } from './todos';
import { DOUBT, FIX_LINES, LIVE, NIGHT_LIFE, PROMPTS, REPLIES, type ReplyId, type LiveLine, type LivePools, type LiveTrigger, type NightLifeId, type PromptLines } from './script/s19live';

const ORDER: readonly HumanityStage[] = ['b', 'o', 's', 'k'];

/** `p`'s pool at `stage`, else the nearest lower stage's (S1). */
export function livePool(p: LivePools, stage: HumanityStage): readonly string[] {
  for (let i = ORDER.indexOf(stage); i >= 0; i--) {
    const l = (p as Partial<Record<HumanityStage, readonly string[]>>)[ORDER[i]!];
    if (l !== undefined && l.length > 0) return l;
  }
  return p.b;
}

/** `l`'s line at `stage`, else the nearest lower stage's. */
export function liveLine(l: LiveLine, stage: HumanityStage): string {
  for (let i = ORDER.indexOf(stage); i >= 0; i--) {
    const t = (l as Partial<Record<HumanityStage, string>>)[ORDER[i]!];
    if (t !== undefined) return t;
  }
  return l.b;
}

/** A TODO's key in an id: `todo.1.a` → `1a`, `todo.getup` → `getup`. */
export const todoKey = (id: TodoId): string => id.slice('todo.'.length).replace('.', '');
const TODO_OF = new Map<string, TodoId>((Object.keys(PROMPTS) as TodoId[]).map((id) => [todoKey(id), id]));

/** The rungs of a prompt: what PromptLines holds, `request` aside. */
export type Rung = Exclude<keyof PromptLines, 'request'>;

/** The template of live id `id` at `stage`, or null for one that is not a live line. */
export function liveTemplate(id: string, stage: HumanityStage): string | null {
  if (Object.hasOwn(REPLIES, id)) return REPLIES[id as ReplyId];
  const parts = id.split('.');
  const i = Number(parts[parts.length - 1]);
  switch (parts[0]) {
    case 'live': {
      const t = LIVE[parts[1] as LiveTrigger]?.[Number(parts[2]) as 1 | 2 | 3];
      return t ? livePool(t, stage)[i] ?? null : null;
    }
    case 'prompt': {
      if (parts[1] === 'request') {
        const todo = TODO_OF.get(parts[2] ?? '');
        return todo ? PROMPTS[todo]?.request ?? null : null;
      }
      const todo = TODO_OF.get(parts[2] ?? '');
      const pools = todo ? PROMPTS[todo]?.[parts[1] as Rung] : undefined;
      return pools ? livePool(pools, stage)[i] ?? null : null;
    }
    case 'nightlife': {
      const p = NIGHT_LIFE[parts[1] as NightLifeId];
      return p ? livePool(p, stage)[i] ?? null : null;
    }
    case 'fix': {
      const l = FIX_LINES[parts[1] ?? ''];
      return l ? liveLine(l, stage) : null;
    }
    case 'doubt':
      return livePool(DOUBT, stage)[i] ?? null;
    default:
      return null;
  }
}
