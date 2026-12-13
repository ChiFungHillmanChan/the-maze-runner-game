import type { KV } from '../core/save';
import { ENDING_IDS, SCENE_IDS, type EndingId, type SceneId } from '../story/ids';

// Browser-wide discoveries, separate from run state. Remember the text of pages 1–6 by number only.
// Never remember a player's typed page, count old pages towards the terminal, or carry a route's flags.
export const REPLAY_KEY = 'shiftwall.routes.v1';
const ending = (x: unknown): x is EndingId => (ENDING_IDS as readonly unknown[]).includes(x);
export type HintLevel = 0 | 1 | 2 | 3;
export interface ReplayChoice { pin: EndingId | null; quick: boolean }
interface Discoveries extends ReplayChoice {
  levels: Partial<Record<EndingId, HintLevel>>;
  previous: number | null;
  scenes: SceneId[];
  pages: number[];
}

function read(kv: KV | null): Discoveries {
  let raw: Partial<Discoveries> = {};
  try { raw = JSON.parse(kv?.getItem(REPLAY_KEY) ?? '{}') ?? {}; } catch { /* damaged or blocked */ }
  const levels: Discoveries['levels'] = {};
  for (const id of ENDING_IDS) {
    const n = raw.levels?.[id];
    if (n === 1 || n === 2 || n === 3) levels[id] = n;
  }
  const previous = raw.previous;
  return {
    levels, pin: ending(raw.pin) ? raw.pin : null, quick: raw.quick === true,
    previous: typeof previous === 'number' && Number.isInteger(previous) && previous >= 0 && previous <= 0xffffffff ? previous : null,
    scenes: SCENE_IDS.filter((id) => Array.isArray(raw.scenes) && raw.scenes.includes(id)),
    pages: [1, 2, 3, 4, 5, 6].filter((n) => Array.isArray(raw.pages) && raw.pages.includes(n)),
  };
}

export class ReplayProfile {
  private kv: KV | null = null;
  private data = read(null);
  version = 0;
  load(kv: KV | null): void {
    this.kv = kv;
    this.data = read(kv);
    this.version++;
  }
  get previous(): number | null { return this.data.previous; }
  get pin(): EndingId | null { return this.data.pin; }
  get quick(): boolean { return this.data.quick; }
  get pages(): readonly number[] { return this.data.pages; }
  level(id: EndingId): HintLevel { return this.data.levels[id] ?? 0; }
  cycle(id: EndingId, hide = false): void {
    this.data.levels[id] = hide ? 0 : ([1, 2, 3, 0] as const)[this.level(id)];
    this.save();
  }
  toggle(id: EndingId): void {
    this.data.pin = this.pin === id ? null : id;
    this.save();
  }
  start(choice: ReplayChoice): void {
    this.data.pin = choice.pin;
    if (choice.pin && this.level(choice.pin) === 0) this.data.levels[choice.pin] = 1;
    this.data.quick = choice.quick;
    this.save();
  }
  reached(seed: number, id: string): void {
    this.data.previous = seed;
    if (this.pin === id) this.data.pin = null;
    this.save();
  }
  rememberPages(pages: readonly boolean[]): void {
    const found = pages.flatMap((held, i) => held && i < 6 && !this.data.pages.includes(i + 1) ? [i + 1] : []);
    if (!found.length) return;
    this.data.pages.push(...found);
    this.save();
  }
  skip(id: SceneId): boolean { return this.quick && this.data.scenes.includes(id); }
  watched(id: SceneId): void {
    if (this.data.scenes.includes(id)) return;
    this.data.scenes.push(id);
    this.save();
  }
  private save(): void {
    this.version++;
    try {
      const old = read(this.kv);
      for (const id of old.scenes) if (!this.data.scenes.includes(id)) this.data.scenes.push(id);
      for (const page of old.pages) if (!this.data.pages.includes(page)) this.data.pages.push(page);
      this.data.pages.sort((a, b) => a - b);
      this.kv?.setItem(REPLAY_KEY, JSON.stringify(this.data));
    } catch { /* private browsing keeps the current session */ }
  }
}

export const replay = new ReplayProfile();
